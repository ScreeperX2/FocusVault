pub mod ipc_server;
pub mod network_guard;
pub mod process_blocker;
pub mod proxy;
pub mod vault;
pub mod watchdog;

use std::ffi::OsString;
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, RwLock};
use std::time::{Duration, Instant};

use chrono::Local;
use focusvault_shared::ipc::DesktopAlertPayload;
use focusvault_shared::schedule::{evaluate_schedule, SessionAlertEvent, SessionAlertTracker};
use focusvault_shared::usage::{MonitorEvent, MonitorEventKind};
use focusvault_shared::{SERVICE_NAME, WATCHDOG_TASK_NAME};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE};
use windows::Win32::System::Threading::{
    CreateMutexW, GetExitCodeProcess, OpenMutexW, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    SYNCHRONIZATION_SYNCHRONIZE,
};
use windows_service::service::{
    ServiceControl, ServiceControlAccept, ServiceExitCode, ServiceState, ServiceStatus,
    ServiceType,
};
use windows_service::service_control_handler::{
    self, ServiceControlHandlerResult, ServiceStatusHandle,
};
use windows_service::{define_windows_service, service_dispatcher};

use crate::ipc_server::{spawn_ipc_server, DaemonSharedContext};
use crate::network_guard::{NetworkGuard, NetworkGuardStatus};
use crate::process_blocker::{
    build_prestart_alert, build_session_ended_alert, build_session_started_alert,
    enforce_process_blocks, spawn_toast_fallback,
};
use crate::proxy::{spawn_forward_proxy, ProxySharedState};
use crate::vault::{ensure_today_record, VaultManager};
use crate::watchdog::{ensure_watchdog_task_registered, is_watchdog_task_present, run_watchdog_tick};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const STILL_ACTIVE_CODE: u32 = 259;
pub const DAEMON_MUTEX_NAME: &str = "Local\\FocusVaultDaemonMutex_v1";
pub const GUARDIAN_MUTEX_NAME: &str = "Local\\FocusVaultGuardianMutex_v1";

struct NamedMutexGuard(HANDLE);
impl Drop for NamedMutexGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

fn acquire_named_mutex(name: &str) -> Option<NamedMutexGuard> {
    let name_w: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        let Ok(handle) = CreateMutexW(None, true, PCWSTR(name_w.as_ptr())) else {
            return None;
        };
        if GetLastError() == ERROR_ALREADY_EXISTS {
            let _ = CloseHandle(handle);
            return None;
        }
        Some(NamedMutexGuard(handle))
    }
}

pub fn is_named_mutex_held(name: &str) -> bool {
    let name_w: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        if let Ok(handle) = OpenMutexW(SYNCHRONIZATION_SYNCHRONIZE, false, PCWSTR(name_w.as_ptr()))
        {
            let _ = CloseHandle(handle);
            return true;
        }
        false
    }
}

define_windows_service!(ffi_service_main, focusvault_service_main);

pub fn run_watchdog() -> i32 {
    run_watchdog_tick()
}

pub fn run_console(dev_local: bool) {
    println!(
        "FocusVault / AppBlocker Daemon starting in console mode (dev_local={})...",
        dev_local
    );
    let shutdown = Arc::new(AtomicBool::new(false));
    run_daemon_core(dev_local, false, false, shutdown, None);
}

/// Runs silently in the background (auto-spawned by AppBlocker.exe if LocalSystem service
/// is not yet installed), paired with a twin guardian process.
/// Protected by an OS-level named mutex so two daemons can never compete on the IPC pipe.
pub fn run_daemon_bg() {
    let Some(_mutex_guard) = acquire_named_mutex(DAEMON_MUTEX_NAME) else {
        return;
    };
    let shutdown = Arc::new(AtomicBool::new(false));
    run_daemon_core(false, false, true, shutdown, None);
}

/// Twin guardian process: monitors the background daemon PID every 2 seconds and
/// respawns `AppBlocker.exe --daemon-bg` within ~4 seconds if terminated via Task Manager.
pub fn run_guardian(mut target_daemon_pid: u32) {
    let Some(_mutex_guard) = acquire_named_mutex(GUARDIAN_MUTEX_NAME) else {
        return;
    };
    loop {
        std::thread::sleep(Duration::from_secs(2));
        if (target_daemon_pid == 0 || !is_pid_alive(target_daemon_pid))
            && !is_named_mutex_held(DAEMON_MUTEX_NAME)
        {
            std::thread::sleep(Duration::from_secs(2));
            if !is_named_mutex_held(DAEMON_MUTEX_NAME) {
                if let Ok(exe) = std::env::current_exe() {
                    if let Ok(child) = Command::new(exe)
                        .arg("--daemon-bg")
                        .creation_flags(CREATE_NO_WINDOW)
                        .spawn()
                    {
                        target_daemon_pid = child.id();
                    }
                }
            }
        }
    }
}

/// User-session UI guardian when backed by the LocalSystem service:
/// watches the visible UI PID and reopens AppBlocker.exe silently in the tray in ~4-5 seconds if End-Tasked.
pub fn run_ui_guardian(ui_pid: u32) {
    loop {
        std::thread::sleep(Duration::from_secs(1));
        if !is_pid_alive(ui_pid) {
            std::thread::sleep(Duration::from_secs(4));
            if let Ok(exe) = std::env::current_exe() {
                let _ = Command::new(exe).arg("--tray").spawn();
            }
            return;
        }
    }
}

pub fn run_service_entry() -> Result<(), String> {
    service_dispatcher::start(SERVICE_NAME, ffi_service_main).map_err(|e| {
        format!(
            "Failed to start Windows Service '{}': {:?}. Run as --console --dev-local for interactive testing.",
            SERVICE_NAME, e
        )
    })
}

fn focusvault_service_main(_arguments: Vec<OsString>) {
    let shutdown = Arc::new(AtomicBool::new(false));
    let shutdown_handler = Arc::clone(&shutdown);
    let study_active_flag = Arc::new(AtomicBool::new(false));
    let study_active_handler = Arc::clone(&study_active_flag);

    let event_handler = move |control_event| -> ServiceControlHandlerResult {
        match control_event {
            ServiceControl::Interrogate => ServiceControlHandlerResult::NoError,
            ServiceControl::Stop => {
                if study_active_handler.load(Ordering::Relaxed) {
                    ServiceControlHandlerResult::NotImplemented
                } else {
                    shutdown_handler.store(true, Ordering::Relaxed);
                    ServiceControlHandlerResult::NoError
                }
            }
            ServiceControl::Shutdown => {
                shutdown_handler.store(true, Ordering::Relaxed);
                ServiceControlHandlerResult::NoError
            }
            _ => ServiceControlHandlerResult::NotImplemented,
        }
    };

    let Ok(status_handle) = service_control_handler::register(SERVICE_NAME, event_handler) else {
        return;
    };

    let _ = set_service_state(&status_handle, ServiceState::StartPending, false);
    let _ = set_service_state(&status_handle, ServiceState::Running, true);

    run_daemon_core(
        false,
        true,
        false,
        shutdown,
        Some((&status_handle, study_active_flag)),
    );

    let _ = set_service_state(&status_handle, ServiceState::StopPending, false);
    let _ = set_service_state(&status_handle, ServiceState::Stopped, false);
}

fn set_service_state(
    handle: &ServiceStatusHandle,
    state: ServiceState,
    accept_stop: bool,
) -> windows_service::Result<()> {
    let controls = if accept_stop {
        ServiceControlAccept::STOP | ServiceControlAccept::SHUTDOWN
    } else if state == ServiceState::Running {
        ServiceControlAccept::SHUTDOWN
    } else {
        ServiceControlAccept::empty()
    };

    handle.set_service_status(ServiceStatus {
        service_type: ServiceType::OWN_PROCESS,
        current_state: state,
        controls_accepted: controls,
        exit_code: ServiceExitCode::Win32(0),
        checkpoint: 0,
        wait_hint: Duration::from_secs(5),
        process_id: None,
    })
}

fn run_daemon_core(
    dev_local: bool,
    is_service: bool,
    spawn_twin_guardian: bool,
    shutdown: Arc<AtomicBool>,
    service_ctx: Option<(&ServiceStatusHandle, Arc<AtomicBool>)>,
) {
    let vault = match VaultManager::initialize(dev_local, is_service) {
        Ok(v) => v,
        Err(e) => {
            eprintln!("Vault init error: {}", e);
            return;
        }
    };

    let initial_state = vault.load_state_or_recover();
    let initial_usage = vault.load_usage_or_init(initial_state.schedule.min_daily_minutes);
    let usage_db = Arc::new(RwLock::new(initial_usage));

    let watchdog_ok = if is_service {
        ensure_watchdog_task_registered() || is_watchdog_task_present()
    } else {
        spawn_twin_guardian
    };

    let proxy_shared = Arc::new(ProxySharedState {
        study_active: AtomicBool::new(false),
        proxy_ready: AtomicBool::new(false),
        end_label: RwLock::new("8:30 PM".to_string()),
        whitelist: RwLock::new(initial_state.whitelist.clone()),
        custom_lockdowns: RwLock::new(initial_state.custom_lockdowns.clone()),
        usage_db: Arc::clone(&usage_db),
    });

    let shared_ctx = Arc::new(DaemonSharedContext {
        state: RwLock::new(initial_state.clone()),
        usage_db: Arc::clone(&usage_db),
        vault,
        guard_status: RwLock::new(NetworkGuardStatus::default()),
        proxy_shared: Arc::clone(&proxy_shared),
        latest_alert: RwLock::new(None),
        alert_seq: AtomicU64::new(1),
        watchdog_active: AtomicBool::new(watchdog_ok),
        running_as_service: is_service,
        started_at: Instant::now(),
        cpu_pct_hundredths: AtomicU32::new(10),
        tracked_ui_pid: AtomicU32::new(0),
        ui_graceful_close: AtomicBool::new(false),
    });

    spawn_forward_proxy(Arc::clone(&proxy_shared), Arc::clone(&shutdown));
    spawn_ipc_server(Arc::clone(&shared_ctx), Arc::clone(&shutdown));

    let mut guardian_pid: u32 = 0;
    if spawn_twin_guardian {
        guardian_pid = spawn_guardian_process(std::process::id());
    }

    let mut net_guard = NetworkGuard::new();
    let mut tick_count: u64 = 0;
    let mut last_tick = Instant::now();
    let mut prev_study_active = false;
    let mut alert_tracker = SessionAlertTracker::new();
    let mut reopen_ui_at: Option<Instant> = None;

    while !shutdown.load(Ordering::Relaxed) {
        let tick_start = Instant::now();
        let elapsed_secs = last_tick.elapsed().as_secs().max(1);
        last_tick = tick_start;

        let now_local = Local::now();
        let snapshot_state = shared_ctx.state.read().unwrap().clone();
        let win_status = evaluate_schedule(&snapshot_state.schedule, now_local);
        let study_active = win_status.is_active;

        let end_label = win_status
            .active_window
            .as_ref()
            .map(|w| format!("{:02}:{:02}", w.end_minute / 60, w.end_minute % 60))
            .unwrap_or_else(|| "session end".to_string());

        if let Some((handle, ref flag)) = service_ctx {
            flag.store(study_active, Ordering::Relaxed);
            if study_active != prev_study_active {
                let _ = set_service_state(handle, ServiceState::Running, !study_active);
            }
        }
        prev_study_active = study_active;

        proxy_shared
            .study_active
            .store(study_active, Ordering::Relaxed);
        if let Ok(mut el) = proxy_shared.end_label.write() {
            *el = end_label.clone();
        }
        if let Ok(mut wl) = proxy_shared.whitelist.write() {
            *wl = snapshot_state.whitelist.clone();
        }
        if let Ok(mut cl) = proxy_shared.custom_lockdowns.write() {
            *cl = snapshot_state.custom_lockdowns.clone();
        }

        if let Some(alert) = alert_tracker.update(&win_status, now_local) {
            let desktop_alert = match &alert {
                SessionAlertEvent::PreStartWarning {
                    label,
                    start_minute,
                    minutes_left,
                } => build_prestart_alert(label, *start_minute, *minutes_left),
                SessionAlertEvent::SessionStarted { label, end_minute } => {
                    build_session_started_alert(label, *end_minute)
                }
                SessionAlertEvent::SessionEnded { label } => build_session_ended_alert(label),
            };
            publish_desktop_alert(&shared_ctx, desktop_alert, dev_local);
            if let Ok(mut db) = usage_db.write() {
                ensure_today_record(&mut db, snapshot_state.schedule.min_daily_minutes);
                let today_str = now_local.format("%Y-%m-%d").to_string();
                if let Some(day) = db.days.iter_mut().find(|d| d.date == today_str) {
                    let (target, rule_status, state_badge) = match alert {
                        SessionAlertEvent::PreStartWarning {
                            label,
                            minutes_left,
                            ..
                        } => (
                            label,
                            format!("Study lock starting in ~{}m", minutes_left),
                            "WARNING".to_string(),
                        ),
                        SessionAlertEvent::SessionStarted { label, end_minute } => (
                            label,
                            format!(
                                "Study lock engaged until {:02}:{:02}",
                                end_minute / 60,
                                end_minute % 60
                            ),
                            "LOCKED".to_string(),
                        ),
                        SessionAlertEvent::SessionEnded { label } => (
                            label,
                            "Study session ended cleanly".to_string(),
                            "ENDED".to_string(),
                        ),
                    };
                    day.push_event(MonitorEvent {
                        timestamp: now_local.format("%H:%M:%S").to_string(),
                        target,
                        kind: MonitorEventKind::SystemLock,
                        rule_status,
                        state_badge,
                    });
                }
            }
        }

        let (killed_apps, observed_procs, block_alert) = enforce_process_blocks(
            &snapshot_state.blocked_apps,
            &snapshot_state.custom_lockdowns,
            study_active,
            &end_label,
        );
        if let Some(alert_payload) = block_alert {
            publish_desktop_alert(&shared_ctx, alert_payload, dev_local);
        }

        if let Ok(mut db) = usage_db.write() {
            ensure_today_record(&mut db, snapshot_state.schedule.min_daily_minutes);
            let today_str = now_local.format("%Y-%m-%d").to_string();
            if let Some(day) = db.days.iter_mut().find(|d| d.date == today_str) {
                day.record_tick(now_local, elapsed_secs, study_active, &observed_procs);
                for killed in &killed_apps {
                    day.record_blocked_app(killed, now_local, &end_label);
                }
            }
        }

        if tick_count % 3 == 0 {
            let proxy_up = proxy_shared.proxy_ready.load(Ordering::Acquire);
            let status = if !dev_local {
                net_guard.sync_enforcement(
                    study_active && proxy_up,
                    is_service,
                    &snapshot_state.custom_lockdowns,
                )
            } else {
                NetworkGuardStatus {
                    proxy_enforced: study_active && proxy_up,
                    firewall_enforced: false,
                    doh_disabled: false,
                }
            };
            if let Ok(mut gs) = shared_ctx.guard_status.write() {
                *gs = status;
            }
        }

        if spawn_twin_guardian && tick_count % 2 == 0 {
            if (guardian_pid == 0 || !is_pid_alive(guardian_pid))
                && !is_named_mutex_held(GUARDIAN_MUTEX_NAME)
            {
                guardian_pid = spawn_guardian_process(std::process::id());
            }
            shared_ctx
                .watchdog_active
                .store(guardian_pid != 0 || is_named_mutex_held(GUARDIAN_MUTEX_NAME), Ordering::Relaxed);
        }

        // Anti-"End Task" UI recovery:
        // If registered UI PID disappears without graceful close (or while study window is active),
        // wait ~4 seconds and reopen AppBlocker.exe silently in the tray!
        if !is_service && !dev_local {
            let ui_pid = shared_ctx.tracked_ui_pid.load(Ordering::Relaxed);
            if ui_pid != 0 && !is_pid_alive(ui_pid) {
                let graceful = shared_ctx.ui_graceful_close.load(Ordering::Relaxed);
                shared_ctx.tracked_ui_pid.store(0, Ordering::Relaxed);
                if !graceful || study_active {
                    reopen_ui_at = Some(Instant::now() + Duration::from_millis(3500));
                }
            }
            if let Some(target_time) = reopen_ui_at {
                if Instant::now() >= target_time {
                    reopen_ui_at = None;
                    if let Ok(exe) = std::env::current_exe() {
                        let _ = Command::new(exe).arg("--tray").spawn();
                    }
                }
            }
        }

        if tick_count % 20 == 0 {
            if let Ok(db) = usage_db.read() {
                let _ = shared_ctx.vault.save_usage(&db);
            }
            shared_ctx.vault.ensure_integrity(&snapshot_state);
            if is_service && tick_count % 120 == 0 {
                let wd = is_watchdog_task_present();
                shared_ctx.watchdog_active.store(wd, Ordering::Relaxed);
                let _ = WATCHDOG_TASK_NAME;
            }
        }

        let work_us = tick_start.elapsed().as_micros() as u32;
        let est_hundredths = ((work_us as f64 / 1_500_000.0) * 100.0 * 100.0) as u32;
        shared_ctx
            .cpu_pct_hundredths
            .store(est_hundredths.min(10000), Ordering::Relaxed);

        tick_count = tick_count.wrapping_add(1);
        std::thread::sleep(Duration::from_millis(1500));
    }

    if let Ok(db) = usage_db.read() {
        let _ = shared_ctx.vault.save_usage(&db);
    }
    if !dev_local {
        net_guard.cleanup_on_shutdown();
    }
}

fn publish_desktop_alert(
    ctx: &DaemonSharedContext,
    mut alert: DesktopAlertPayload,
    dev_local: bool,
) {
    let next_seq = ctx.alert_seq.fetch_add(1, Ordering::AcqRel);
    alert.seq = next_seq;
    if let Ok(mut slot) = ctx.latest_alert.write() {
        *slot = Some(alert.clone());
    }
    if dev_local {
        return;
    }
    // If no tray UI instance is currently connected, spawn our custom frameless toast overlay directly
    let ui_pid = ctx.tracked_ui_pid.load(Ordering::Relaxed);
    if !ctx.running_as_service && (ui_pid == 0 || !is_pid_alive(ui_pid)) {
        spawn_toast_fallback(&alert);
    }
}

fn spawn_guardian_process(my_pid: u32) -> u32 {
    if let Ok(exe) = std::env::current_exe() {
        if let Ok(child) = Command::new(exe)
            .args(["--guardian", &my_pid.to_string()])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
        {
            return child.id();
        }
    }
    0
}

pub fn is_pid_alive(pid: u32) -> bool {
    if pid == 0 {
        return false;
    }
    unsafe {
        let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return false;
        };
        let mut code: u32 = 0;
        let ok = GetExitCodeProcess(handle, &mut code).is_ok();
        let _ = CloseHandle(handle);
        ok && code == STILL_ACTIVE_CODE
    }
}

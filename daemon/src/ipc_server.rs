use std::fs::File;
use std::io::{BufRead, BufReader, Write};
use std::os::windows::io::{FromRawHandle, RawHandle};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, RwLock};
use std::time::{Duration, Instant};

use chrono::{Local, Utc};
use focusvault_shared::ipc::{
    BlockedAppEntry, CustomLockdownRule, DaemonTelemetry, DashboardSnapshot, DesktopAlertPayload,
    IpcRequest, IpcResponse, LockdownTargetKind, PendingUnlock, TamperHealth, UnlockTargetType,
    WhitelistEntry,
};
use focusvault_shared::schedule::{evaluate_schedule, validate_schedule_update};
use focusvault_shared::usage::MonitorEventKind;
use focusvault_shared::{
    normalize_domain, normalize_process_name, UsageDatabase, VaultState, PIPE_NAME, PROXY_HOST,
    PROXY_PORT, UNLOCK_COOLDOWN_SECS, UNLOCK_WINDOW_SECS,
};
use sha2::{Digest, Sha256};
use windows::core::{PCWSTR, PSTR};
use windows::Win32::Foundation::{CloseHandle, LocalFree, HANDLE, HLOCAL, INVALID_HANDLE_VALUE};
use windows::Win32::Security::Authorization::{
    ConvertStringSecurityDescriptorToSecurityDescriptorA, SDDL_REVISION_1,
};
use windows::Win32::Security::{PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES};
use windows::Win32::Storage::FileSystem::{
    FlushFileBuffers, PIPE_ACCESS_DUPLEX,
};
use windows::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, DisconnectNamedPipe, PIPE_READMODE_BYTE, PIPE_TYPE_BYTE,
    PIPE_UNLIMITED_INSTANCES, PIPE_WAIT,
};

use crate::network_guard::NetworkGuardStatus;
use crate::process_blocker::{current_daemon_ram_mb, list_running_processes};
use crate::proxy::ProxySharedState;
use crate::vault::VaultManager;

pub struct DaemonSharedContext {
    pub state: RwLock<VaultState>,
    pub usage_db: Arc<RwLock<UsageDatabase>>,
    pub vault: VaultManager,
    pub guard_status: RwLock<NetworkGuardStatus>,
    pub proxy_shared: Arc<ProxySharedState>,
    pub latest_alert: RwLock<Option<DesktopAlertPayload>>,
    pub alert_seq: AtomicU64,
    pub watchdog_active: AtomicBool,
    pub running_as_service: bool,
    pub started_at: Instant,
    pub cpu_pct_hundredths: std::sync::atomic::AtomicU32,
    pub tracked_ui_pid: std::sync::atomic::AtomicU32,
    pub ui_graceful_close: AtomicBool,
}

pub fn spawn_ipc_server(ctx: Arc<DaemonSharedContext>, shutdown: Arc<AtomicBool>) {
    std::thread::Builder::new()
        .name("fv-ipc".to_string())
        .spawn(move || {
            let pipe_w: Vec<u16> = PIPE_NAME.encode_utf16().chain(std::iter::once(0)).collect();

            while !shutdown.load(Ordering::Relaxed) {
                let handle = unsafe { create_pipe_instance(&pipe_w) };
                let Ok(pipe_handle) = handle else {
                    std::thread::sleep(Duration::from_millis(200));
                    continue;
                };

                let connected = unsafe { ConnectNamedPipe(pipe_handle, None) };
                // ConnectNamedPipe returns Ok or ERROR_PIPE_CONNECTED (handled via is_ok or GetLastError)
                if connected.is_err() {
                    let err = unsafe { windows::Win32::Foundation::GetLastError() };
                    if err.0 != 535 {
                        // 535 = ERROR_PIPE_CONNECTED
                        unsafe {
                            let _ = CloseHandle(pipe_handle);
                        }
                        std::thread::sleep(Duration::from_millis(25));
                        continue;
                    }
                }

                let c = Arc::clone(&ctx);
                let raw = pipe_handle.0 as usize;
                std::thread::spawn(move || {
                    let handle = HANDLE(raw as *mut core::ffi::c_void);
                    handle_pipe_client(handle, &c);
                });
            }
        })
        .ok();
}

unsafe fn create_pipe_instance(pipe_w: &[u16]) -> Result<HANDLE, ()> {
    // Allow SYSTEM & Builtin Admins full access, Authenticated Users read/write for UI dashboard
    let sddl = b"D:(A;;GA;;;SY)(A;;GA;;;BA)(A;;GRGW;;;AU)\0";
    let mut sd = PSECURITY_DESCRIPTOR::default();
    let ok = ConvertStringSecurityDescriptorToSecurityDescriptorA(
        PSTR(sddl.as_ptr() as *mut u8),
        SDDL_REVISION_1,
        &mut sd,
        None,
    );

    let mut sa = SECURITY_ATTRIBUTES {
        nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
        lpSecurityDescriptor: sd.0,
        bInheritHandle: false.into(),
    };

    let sa_ptr = if ok.is_ok() {
        &mut sa as *mut SECURITY_ATTRIBUTES
    } else {
        std::ptr::null_mut()
    };

    let h = CreateNamedPipeW(
        PCWSTR(pipe_w.as_ptr()),
        PIPE_ACCESS_DUPLEX,
        PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT,
        PIPE_UNLIMITED_INSTANCES,
        64 * 1024,
        64 * 1024,
        0,
        Some(sa_ptr),
    );

    if !sd.0.is_null() {
        let _ = LocalFree(HLOCAL(sd.0));
    }

    if !h.is_invalid() && h != INVALID_HANDLE_VALUE {
        Ok(h)
    } else {
        Err(())
    }
}

fn handle_pipe_client(pipe_handle: HANDLE, ctx: &DaemonSharedContext) {
    // Safety: pipe_handle is a valid Win32 HANDLE owned by this thread; wrap into File to read/write
    let file = unsafe { File::from_raw_handle(pipe_handle.0 as RawHandle) };
    let mut reader = BufReader::new(match file.try_clone() {
        Ok(f) => f,
        Err(_) => {
            unsafe {
                let _ = DisconnectNamedPipe(pipe_handle);
            }
            return;
        }
    });
    let mut writer = file;

    let mut line = String::new();
    while let Ok(n) = reader.read_line(&mut line) {
        if n == 0 {
            break;
        }
        let resp = match serde_json::from_str::<IpcRequest>(line.trim()) {
            Ok(req) => process_request(req, ctx),
            Err(e) => IpcResponse::Error {
                message: format!("Malformed IPC JSON: {}", e),
            },
        };
        if let Ok(mut bytes) = serde_json::to_vec(&resp) {
            bytes.push(b'\n');
            if writer.write_all(&bytes).is_err() {
                break;
            }
            let _ = writer.flush();
        }
        line.clear();
    }

    unsafe {
        let _ = FlushFileBuffers(pipe_handle);
        let _ = DisconnectNamedPipe(pipe_handle);
    }
    // `writer` drops and closes the handle once
}

fn process_request(req: IpcRequest, ctx: &DaemonSharedContext) -> IpcResponse {
    let now_local = Local::now();
    let now_epoch = Utc::now().timestamp();

    match req {
        IpcRequest::GetDashboardState => {
            let state = ctx.state.read().unwrap().clone();
            let window_status = evaluate_schedule(&state.schedule, now_local);
            let usage_db = ctx.usage_db.read().unwrap();
            let today_str = now_local.format("%Y-%m-%d").to_string();
            let today_usage = usage_db
                .days
                .iter()
                .find(|d| d.date == today_str)
                .cloned()
                .unwrap_or_else(|| {
                    focusvault_shared::usage::DailyUsageRecord::new_for_date(
                        now_local,
                        state.schedule.min_daily_minutes,
                    )
                });
            let guard = ctx.guard_status.read().unwrap().clone();
            let cpu_pct =
                (ctx.cpu_pct_hundredths.load(Ordering::Relaxed) as f64) / 100.0;

            IpcResponse::DashboardState(DashboardSnapshot {
                setup_completed: state.setup_completed,
                schedule: state.schedule,
                window_status,
                whitelist: state.whitelist,
                blocked_apps: state.blocked_apps,
                today_usage,
                tamper_health: TamperHealth {
                    service_active: true,
                    hidden_acl_locked: ctx.vault.is_acl_hardened(),
                    watchdog_active: ctx.watchdog_active.load(Ordering::Relaxed),
                    firewall_enforced: guard.firewall_enforced,
                    proxy_enforced: guard.proxy_enforced,
                    doh_disabled: guard.doh_disabled,
                    quick_disable_available: false,
                    unlock_cooldown_minutes: (UNLOCK_COOLDOWN_SECS / 60) as u32,
                },
                telemetry: DaemonTelemetry {
                    daemon_ram_mb: current_daemon_ram_mb(),
                    daemon_cpu_pct: cpu_pct,
                    ipc_connected: true,
                    running_as_service: ctx.running_as_service,
                    proxy_listen_addr: format!("{}:{}", PROXY_HOST, PROXY_PORT),
                    uptime_secs: ctx.started_at.elapsed().as_secs(),
                },
                pending_unlocks: state
                    .pending_unlocks
                    .into_iter()
                    .filter(|u| u.expires_at_epoch > now_epoch)
                    .collect(),
                custom_lockdowns: state.custom_lockdowns,
                latest_alert: ctx.latest_alert.read().unwrap().clone(),
                exam_milestones: state.exam_milestones,
                parent_pin_enabled: state.parent_pin_hash.is_some(),
                dry_run_active: state.dry_run_until_epoch > now_epoch,
                dry_run_remaining_secs: (state.dry_run_until_epoch - now_epoch).max(0) as u64,
            })
        }

        IpcRequest::GetRunningProcesses => {
            IpcResponse::RunningProcesses(list_running_processes(true))
        }

        IpcRequest::GetUsageHistory => {
            let db = ctx.usage_db.read().unwrap();
            IpcResponse::UsageHistory(db.days.clone())
        }

        IpcRequest::AddWhitelistDomain { domain, category } => {
            let normalized = match normalize_domain(&domain) {
                Ok(d) => d,
                Err(msg) => return IpcResponse::Error { message: msg },
            };
            let mut state = ctx.state.write().unwrap();
            if state
                .whitelist
                .iter()
                .any(|w| w.domain.eq_ignore_ascii_case(&normalized))
            {
                return IpcResponse::Error {
                    message: format!("'{}' is already in the whitelist.", normalized),
                };
            }
            state.whitelist.push(WhitelistEntry {
                domain: normalized.clone(),
                category: if category.trim().is_empty() {
                    "Custom Study".to_string()
                } else {
                    category.trim().to_string()
                },
                added_at: now_local.format("%Y-%m-%d %H:%M").to_string(),
                locked: true,
            });
            if let Err(e) = ctx.vault.save_state(&state) {
                return IpcResponse::Error { message: e };
            }
            IpcResponse::Ok {
                message: format!(
                    "Added '{}' to strict whitelist (locked against quick removal).",
                    normalized
                ),
            }
        }

        IpcRequest::AddBlockedApp {
            process_name,
            display_name,
            exe_path,
            graceful_save,
        } => {
            if let Some(ref full_path) = exe_path {
                if let Err(msg) = normalize_process_name(full_path) {
                    return IpcResponse::Error { message: msg };
                }
            }
            let normalized = match normalize_process_name(&process_name) {
                Ok(p) => p,
                Err(msg) => return IpcResponse::Error { message: msg },
            };
            let mut state = ctx.state.write().unwrap();
            if state
                .blocked_apps
                .iter()
                .any(|b| b.process_name.eq_ignore_ascii_case(&normalized))
            {
                return IpcResponse::Error {
                    message: format!("'{}' is already blacklisted.", normalized),
                };
            }
            let disp = if display_name.trim().is_empty() {
                normalized.clone()
            } else {
                display_name.trim().to_string()
            };
            state.blocked_apps.push(BlockedAppEntry {
                process_name: normalized.clone(),
                display_name: disp,
                exe_path,
                added_at: now_local.format("%Y-%m-%d %H:%M").to_string(),
                locked: true,
                graceful_save,
            });
            if let Err(e) = ctx.vault.save_state(&state) {
                return IpcResponse::Error { message: e };
            }
            IpcResponse::Ok {
                message: format!(
                    "Blocked '{}' (10s undo available).",
                    normalized
                ),
            }
        }

        IpcRequest::RemoveBlockedAppUndo { process_name } => {
            let mut state = ctx.state.write().unwrap();
            let before = state.blocked_apps.len();
            state
                .blocked_apps
                .retain(|b| !b.process_name.eq_ignore_ascii_case(process_name.trim()));
            if state.blocked_apps.len() < before {
                let _ = ctx.vault.save_state(&state);
                IpcResponse::Ok {
                    message: format!("Undid block on '{}'.", process_name),
                }
            } else {
                IpcResponse::Error {
                    message: "App not found in blacklist.".to_string(),
                }
            }
        }

        IpcRequest::SetExamMilestones { milestones } => {
            let mut state = ctx.state.write().unwrap();
            state.exam_milestones = milestones;
            if let Err(e) = ctx.vault.save_state(&state) {
                return IpcResponse::Error { message: e };
            }
            IpcResponse::Ok {
                message: "Exam milestones saved.".to_string(),
            }
        }

        IpcRequest::SetParentPin { pin_hash } => {
            let mut state = ctx.state.write().unwrap();
            state.parent_pin_hash = pin_hash;
            if let Err(e) = ctx.vault.save_state(&state) {
                return IpcResponse::Error { message: e };
            }
            IpcResponse::Ok {
                message: if state.parent_pin_hash.is_some() {
                    "Parent PIN enabled.".to_string()
                } else {
                    "Parent PIN removed.".to_string()
                },
            }
        }

        IpcRequest::VerifyParentPin { pin_hash } => {
            let state = ctx.state.read().unwrap();
            match state.parent_pin_hash.as_deref() {
                None => IpcResponse::Ok { message: "No PIN required.".to_string() },
                Some(expected) if expected == pin_hash => {
                    IpcResponse::Ok { message: "PIN verified.".to_string() }
                }
                Some(_) => IpcResponse::Error {
                    message: "Incorrect Parent PIN.".to_string(),
                },
            }
        }

        IpcRequest::SetDryRunMinutes { minutes } => {
            let mut state = ctx.state.write().unwrap();
            if minutes == 0 {
                state.dry_run_until_epoch = 0;
            } else {
                state.dry_run_until_epoch = now_epoch + (minutes.min(30) as i64) * 60;
            }
            let _ = ctx.vault.save_state(&state);
            IpcResponse::Ok {
                message: if minutes == 0 {
                    "Dry-run preview ended.".to_string()
                } else {
                    format!("Dry-run preview active for {} min.", minutes.min(30))
                },
            }
        }

        IpcRequest::AddCustomLockdown {
            kind,
            target,
            display_label,
            unlock_at_epoch,
        } => {
            if unlock_at_epoch <= now_epoch + 60 {
                return IpcResponse::Error {
                    message: "Countdown deadline must be at least 1 minute in the future."
                        .to_string(),
                };
            }
            let normalized = match kind {
                LockdownTargetKind::Website => match normalize_domain(&target) {
                    Ok(d) => d,
                    Err(e) => return IpcResponse::Error { message: e },
                },
                LockdownTargetKind::App => match normalize_process_name(&target) {
                    Ok(p) => p,
                    Err(e) => return IpcResponse::Error { message: e },
                },
            };

            let mut state = ctx.state.write().unwrap();
            if state.custom_lockdowns.iter().any(|r| {
                r.kind == kind && r.target == normalized && r.unlock_at_epoch >= unlock_at_epoch
            }) {
                return IpcResponse::Error {
                    message: format!(
                        "'{}' already has an equal or longer active lockdown.",
                        normalized
                    ),
                };
            }

            let label = if display_label.trim().is_empty() {
                normalized.clone()
            } else {
                display_label.trim().to_string()
            };
            let rule = CustomLockdownRule {
                id: format!("lock-{}-{}", now_epoch, state.custom_lockdowns.len() + 1),
                kind,
                target: normalized.clone(),
                display_label: label,
                unlock_at_epoch,
                created_at: now_local.format("%Y-%m-%d %H:%M").to_string(),
            };
            state
                .custom_lockdowns
                .retain(|r| !(r.kind == rule.kind && r.target == rule.target));
            state.custom_lockdowns.push(rule);
            if let Err(e) = ctx.vault.save_state(&state) {
                return IpcResponse::Error { message: e };
            }
            if let Ok(mut guard_rules) = ctx.proxy_shared.custom_lockdowns.write() {
                *guard_rules = state.custom_lockdowns.clone();
            }
            IpcResponse::Ok {
                message: format!("Doomsday lock sealed for '{}' until deadline.", normalized),
            }
        }

        IpcRequest::RemoveExpiredLockdown { id } => {
            let mut state = ctx.state.write().unwrap();
            let Some(pos) = state.custom_lockdowns.iter().position(|r| r.id == id) else {
                return IpcResponse::Error {
                    message: "Lockdown rule not found.".to_string(),
                };
            };
            if state.custom_lockdowns[pos].unlock_at_epoch > now_epoch {
                return IpcResponse::Error {
                    message: "Sealed Doomsday Lock cannot be removed before its countdown reaches zero."
                        .to_string(),
                };
            }
            let removed = state.custom_lockdowns.remove(pos);
            let _ = ctx.vault.save_state(&state);
            if let Ok(mut guard_rules) = ctx.proxy_shared.custom_lockdowns.write() {
                *guard_rules = state.custom_lockdowns.clone();
            }
            IpcResponse::Ok {
                message: format!("Cleared expired lockdown '{}'.", removed.target),
            }
        }

        IpcRequest::UpdateSchedule { windows } => {
            let mut state = ctx.state.write().unwrap();
            match validate_schedule_update(&state.schedule, &windows, now_local) {
                Ok(new_cfg) => {
                    state.schedule = new_cfg;
                    if let Err(e) = ctx.vault.save_state(&state) {
                        return IpcResponse::Error { message: e };
                    }
                    IpcResponse::Ok {
                        message: "Study schedule updated and sealed.".to_string(),
                    }
                }
                Err(msg) => IpcResponse::Error { message: msg },
            }
        }

        IpcRequest::CompleteFirstTimeSetup {
            windows,
            whitelist_domains,
        } => {
            if windows.is_empty() {
                return IpcResponse::Error {
                    message: "Please configure at least one study window.".to_string(),
                };
            }
            for w in &windows {
                if w.end_minute > 1440 || w.start_minute >= w.end_minute {
                    return IpcResponse::Error {
                        message: format!(
                            "Invalid window '{}': end time must be after start time.",
                            w.label
                        ),
                    };
                }
                if w.days.is_empty() {
                    return IpcResponse::Error {
                        message: format!(
                            "Select at least one day of the week for '{}'.",
                            w.label
                        ),
                    };
                }
            }

            let min_day_total = (0..7u8)
                .map(|wd| {
                    windows
                        .iter()
                        .filter(|w| w.enabled && w.applies_to_day(wd))
                        .map(|w| w.duration_minutes())
                        .sum::<u32>()
                })
                .filter(|&m| m > 0)
                .min()
                .unwrap_or(0);

            if min_day_total < 30 {
                return IpcResponse::Error {
                    message: "Study window duration must be at least 30 minutes.".to_string(),
                };
            }

            let mut parsed_wl: Vec<WhitelistEntry> = Vec::new();
            for raw in whitelist_domains {
                let trimmed = raw.trim();
                if trimmed.is_empty() {
                    continue;
                }
                match normalize_domain(trimmed) {
                    Ok(norm) => {
                        if !parsed_wl.iter().any(|e| e.domain.eq_ignore_ascii_case(&norm)) {
                            parsed_wl.push(WhitelistEntry {
                                domain: norm,
                                category: "User Study Site".to_string(),
                                added_at: now_local.format("%Y-%m-%d %H:%M").to_string(),
                                locked: true,
                            });
                        }
                    }
                    Err(msg) => return IpcResponse::Error { message: msg },
                }
            }

            let mut state = ctx.state.write().unwrap();
            state.schedule = focusvault_shared::schedule::ScheduleConfig {
                windows,
                min_daily_minutes: min_day_total.min(180).max(30),
            };
            state.whitelist = parsed_wl;
            state.setup_completed = true;
            if let Err(e) = ctx.vault.save_state(&state) {
                return IpcResponse::Error { message: e };
            }
            IpcResponse::Ok {
                message: "FocusVault configured and activated!".to_string(),
            }
        }

        IpcRequest::RequestUnlock {
            target_type,
            target_value,
            vault_key_proof,
        } => {
            if !ctx.vault.verify_admin_proof(&vault_key_proof) {
                return IpcResponse::Error {
                    message: "Unauthorized: valid protected vault key proof required (run focusvault-ctl.exe as Administrator).".to_string(),
                };
            }
            let mut state = ctx.state.write().unwrap();
            state
                .pending_unlocks
                .retain(|u| u.expires_at_epoch > now_epoch);

            // Reject duplicate active request for the same target
            if let Some(existing) = state.pending_unlocks.iter().find(|u| {
                u.target_type == target_type
                    && u.target_value.eq_ignore_ascii_case(target_value.trim())
            }) {
                return IpcResponse::UnlockPending(existing.clone());
            }

            let mut h = Sha256::new();
            h.update(now_epoch.to_le_bytes());
            h.update(target_value.as_bytes());
            let token_id = focusvault_shared::crypto::hex_encode(&h.finalize()[..8]);

            let pending = PendingUnlock {
                token_id,
                target_type,
                target_value: target_value.trim().to_string(),
                requested_at_epoch: now_epoch,
                ready_at_epoch: now_epoch + UNLOCK_COOLDOWN_SECS,
                expires_at_epoch: now_epoch + UNLOCK_COOLDOWN_SECS + UNLOCK_WINDOW_SECS,
            };
            state.pending_unlocks.push(pending.clone());
            let _ = ctx.vault.save_state(&state);
            IpcResponse::UnlockPending(pending)
        }

        IpcRequest::CommitUnlock {
            token_id,
            vault_key_proof,
        } => {
            if !ctx.vault.verify_admin_proof(&vault_key_proof) {
                return IpcResponse::Error {
                    message: "Unauthorized: valid protected vault key proof required.".to_string(),
                };
            }
            let mut state = ctx.state.write().unwrap();
            let window_status = evaluate_schedule(&state.schedule, now_local);
            if window_status.is_active {
                return IpcResponse::Error {
                    message: "Cannot commit rule removal while a strict study window is actively running!".to_string(),
                };
            }

            let Some(pos) = state
                .pending_unlocks
                .iter()
                .position(|u| u.token_id == token_id)
            else {
                return IpcResponse::Error {
                    message: "Unlock token not found or expired.".to_string(),
                };
            };

            let req_item = state.pending_unlocks[pos].clone();
            if now_epoch > req_item.expires_at_epoch {
                state.pending_unlocks.remove(pos);
                let _ = ctx.vault.save_state(&state);
                return IpcResponse::Error {
                    message: "Unlock token expired. Initiate a fresh 15-minute cooldown request.".to_string(),
                };
            }
            if now_epoch < req_item.ready_at_epoch {
                let wait = req_item.ready_at_epoch - now_epoch;
                return IpcResponse::Error {
                    message: format!(
                        "Cooldown active: wait {}m {}s more before removal is permitted.",
                        wait / 60,
                        wait % 60
                    ),
                };
            }

            state.pending_unlocks.remove(pos);
            let msg = match req_item.target_type {
                UnlockTargetType::BlockedApp => {
                    let before = state.blocked_apps.len();
                    state
                        .blocked_apps
                        .retain(|a| !a.process_name.eq_ignore_ascii_case(&req_item.target_value));
                    if state.blocked_apps.len() == before {
                        return IpcResponse::Error {
                            message: format!("App '{}' not found in blacklist.", req_item.target_value),
                        };
                    }
                    format!("Removed '{}' from blocked apps.", req_item.target_value)
                }
                UnlockTargetType::Website => {
                    if req_item.target_value.eq_ignore_ascii_case("vedantu.com")
                        || req_item.target_value.eq_ignore_ascii_case("www.vedantu.com")
                    {
                        // Still allow if user explicitly waited 15m outside study window, or confirm
                    }
                    let before = state.whitelist.len();
                    state
                        .whitelist
                        .retain(|w| !w.domain.eq_ignore_ascii_case(&req_item.target_value));
                    if state.whitelist.len() == before {
                        return IpcResponse::Error {
                            message: format!("Domain '{}' not found in whitelist.", req_item.target_value),
                        };
                    }
                    format!("Removed '{}' from allowed websites.", req_item.target_value)
                }
                UnlockTargetType::ScheduleReset => {
                    state.schedule = focusvault_shared::schedule::ScheduleConfig::default();
                    "Schedule reset to default 5:30 PM - 8:30 PM (3-hour minimum).".to_string()
                }
                UnlockTargetType::ServiceMaintenance => {
                    "Maintenance window unlocked (10 min) outside active study session.".to_string()
                }
            };

            if let Err(e) = ctx.vault.save_state(&state) {
                return IpcResponse::Error { message: e };
            }

            if let Ok(mut db) = ctx.usage_db.write() {
                let today = now_local.format("%Y-%m-%d").to_string();
                if let Some(day) = db.days.iter_mut().find(|d| d.date == today) {
                    day.push_event(focusvault_shared::usage::MonitorEvent {
                        timestamp: now_local.format("%H:%M:%S").to_string(),
                        target: req_item.target_value,
                        kind: MonitorEventKind::SystemLock,
                        rule_status: msg.clone(),
                        state_badge: "UNLOCKED".to_string(),
                    });
                }
            }

            IpcResponse::Ok { message: msg }
        }

        IpcRequest::CancelUnlock { token_id } => {
            let mut state = ctx.state.write().unwrap();
            let before = state.pending_unlocks.len();
            state.pending_unlocks.retain(|u| u.token_id != token_id);
            if state.pending_unlocks.len() < before {
                let _ = ctx.vault.save_state(&state);
                IpcResponse::Ok {
                    message: "Pending unlock cancelled.".to_string(),
                }
            } else {
                IpcResponse::Error {
                    message: "Unlock token not found.".to_string(),
                }
            }
        }

        IpcRequest::RegisterUiPid { pid } => {
            let prev = ctx.tracked_ui_pid.load(Ordering::Relaxed);
            if prev == 0 || prev == pid || !crate::is_pid_alive(prev) {
                ctx.ui_graceful_close.store(false, Ordering::Relaxed);
                ctx.tracked_ui_pid.store(pid, Ordering::Relaxed);
            }
            IpcResponse::Ok {
                message: format!("UI PID {} acknowledged", pid),
            }
        }

        IpcRequest::UiGracefulClose { pid } => {
            let cur = ctx.tracked_ui_pid.load(Ordering::Relaxed);
            if cur == pid || cur == 0 {
                ctx.ui_graceful_close.store(true, Ordering::Relaxed);
                ctx.tracked_ui_pid.store(0, Ordering::Relaxed);
            }
            IpcResponse::Ok {
                message: "UI graceful close acknowledged.".to_string(),
            }
        }
    }
}

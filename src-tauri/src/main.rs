#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::ffi::OsString;
use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::os::windows::ffi::OsStringExt;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use focusvault_shared::ipc::{
    DashboardSnapshot, DesktopAlertPayload, ExamMilestone, IpcRequest, IpcResponse,
    LockdownTargetKind, RunningProcessInfo,
};
use focusvault_shared::schedule::ScheduleWindow;
use focusvault_shared::usage::DailyUsageRecord;
use focusvault_shared::{
    INSTALL_CORE_DIR, PIPE_NAME, PRIMARY_VAULT_DIR, SERVICE_NAME, SHADOW_VAULT_DIR,
    USER_PRIMARY_VAULT_DIR, WATCHDOG_TASK_NAME,
};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::System::Console::{AttachConsole, ATTACH_PARENT_PROCESS};
use windows::Win32::UI::Controls::Dialogs::{
    GetOpenFileNameW, OFN_FILEMUSTEXIST, OFN_NOCHANGEDIR, OFN_PATHMUSTEXIST, OPENFILENAMEW,
};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
static ALLOW_GRACEFUL_EXIT: AtomicBool = AtomicBool::new(false);

fn send_ipc_command(req: &IpcRequest) -> Result<IpcResponse, String> {
    let mut last_err = String::new();
    let mut pipe_opt = None;
    for _ in 0..8 {
        match OpenOptions::new().read(true).write(true).open(PIPE_NAME) {
            Ok(p) => {
                pipe_opt = Some(p);
                break;
            }
            Err(e) => {
                last_err = e.to_string();
                std::thread::sleep(Duration::from_millis(35));
            }
        }
    }
    let mut pipe = pipe_opt.ok_or_else(|| {
        format!(
            "Local protection guard starting ({}): {}",
            PIPE_NAME, last_err
        )
    })?;

    let mut payload = serde_json::to_vec(req).map_err(|e| e.to_string())?;
    payload.push(b'\n');
    pipe.write_all(&payload).map_err(|e| e.to_string())?;
    pipe.flush().map_err(|e| e.to_string())?;

    let mut reader = BufReader::new(pipe);
    let mut line = String::new();
    reader.read_line(&mut line).map_err(|e| e.to_string())?;
    serde_json::from_str::<IpcResponse>(line.trim())
        .map_err(|e| format!("Invalid IPC response: {}", e))
}

fn is_ipc_alive() -> bool {
    OpenOptions::new().read(true).write(true).open(PIPE_NAME).is_ok()
}

/// Ensures the offline local protection daemon is running automatically when the app opens.
fn ensure_local_daemon_running() {
    if is_ipc_alive() || focusvault_daemon::is_named_mutex_held(focusvault_daemon::DAEMON_MUTEX_NAME) {
        return;
    }

    // 1. If FocusVaultCore Windows Service is installed, start it
    let svc_start = Command::new("sc")
        .args(["start", SERVICE_NAME])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    if matches!(svc_start, Ok(o) if o.status.success()) {
        for _ in 0..10 {
            if is_ipc_alive() {
                return;
            }
            std::thread::sleep(Duration::from_millis(150));
        }
    }

    // Re-check mutex/IPC before spawning user-session daemon to prevent duplicates
    if is_ipc_alive() || focusvault_daemon::is_named_mutex_held(focusvault_daemon::DAEMON_MUTEX_NAME) {
        return;
    }

    // 2. Otherwise auto-launch silent user-session daemon + twin guardian immediately
    if let Ok(exe) = std::env::current_exe() {
        let _ = Command::new(exe)
            .arg("--daemon-bg")
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
        for _ in 0..15 {
            if is_ipc_alive() {
                return;
            }
            std::thread::sleep(Duration::from_millis(150));
        }
    }
}

#[tauri::command]
fn get_dashboard_state() -> Result<DashboardSnapshot, String> {
    if !is_ipc_alive() {
        ensure_local_daemon_running();
    }
    match send_ipc_command(&IpcRequest::GetDashboardState)? {
        IpcResponse::DashboardState(snap) => Ok(snap),
        IpcResponse::Error { message } => Err(message),
        _ => Err("Unexpected daemon response".to_string()),
    }
}

#[tauri::command]
fn get_running_processes() -> Result<Vec<RunningProcessInfo>, String> {
    match send_ipc_command(&IpcRequest::GetRunningProcesses)? {
        IpcResponse::RunningProcesses(list) => Ok(list),
        IpcResponse::Error { message } => Err(message),
        _ => Err("Unexpected daemon response".to_string()),
    }
}

#[tauri::command]
fn get_usage_history() -> Result<Vec<DailyUsageRecord>, String> {
    match send_ipc_command(&IpcRequest::GetUsageHistory)? {
        IpcResponse::UsageHistory(days) => Ok(days),
        IpcResponse::Error { message } => Err(message),
        _ => Err("Unexpected daemon response".to_string()),
    }
}

#[tauri::command]
fn add_whitelist_domain(domain: String, category: String) -> Result<String, String> {
    match send_ipc_command(&IpcRequest::AddWhitelistDomain { domain, category })? {
        IpcResponse::Ok { message } => Ok(message),
        IpcResponse::Error { message } => Err(message),
        _ => Err("Unexpected daemon response".to_string()),
    }
}

#[tauri::command]
fn add_blocked_app(
    process_name: String,
    display_name: String,
    exe_path: Option<String>,
    graceful_save: Option<bool>,
) -> Result<String, String> {
    match send_ipc_command(&IpcRequest::AddBlockedApp {
        process_name,
        display_name,
        exe_path,
        graceful_save: graceful_save.unwrap_or(false),
    })? {
        IpcResponse::Ok { message } => Ok(message),
        IpcResponse::Error { message } => Err(message),
        _ => Err("Unexpected daemon response".to_string()),
    }
}

#[tauri::command]
fn remove_blocked_app_undo(process_name: String) -> Result<String, String> {
    match send_ipc_command(&IpcRequest::RemoveBlockedAppUndo { process_name })? {
        IpcResponse::Ok { message } => Ok(message),
        IpcResponse::Error { message } => Err(message),
        _ => Err("Unexpected daemon response".to_string()),
    }
}

#[tauri::command]
fn set_exam_milestones(milestones: Vec<ExamMilestone>) -> Result<String, String> {
    match send_ipc_command(&IpcRequest::SetExamMilestones { milestones })? {
        IpcResponse::Ok { message } => Ok(message),
        IpcResponse::Error { message } => Err(message),
        _ => Err("Unexpected daemon response".to_string()),
    }
}

#[tauri::command]
fn set_parent_pin(pin_hash: Option<String>) -> Result<String, String> {
    match send_ipc_command(&IpcRequest::SetParentPin { pin_hash })? {
        IpcResponse::Ok { message } => Ok(message),
        IpcResponse::Error { message } => Err(message),
        _ => Err("Unexpected daemon response".to_string()),
    }
}

#[tauri::command]
fn verify_parent_pin(pin_hash: String) -> Result<String, String> {
    match send_ipc_command(&IpcRequest::VerifyParentPin { pin_hash })? {
        IpcResponse::Ok { message } => Ok(message),
        IpcResponse::Error { message } => Err(message),
        _ => Err("Unexpected daemon response".to_string()),
    }
}

#[tauri::command]
fn set_dry_run_minutes(minutes: u32) -> Result<String, String> {
    match send_ipc_command(&IpcRequest::SetDryRunMinutes { minutes })? {
        IpcResponse::Ok { message } => Ok(message),
        IpcResponse::Error { message } => Err(message),
        _ => Err("Unexpected daemon response".to_string()),
    }
}

#[tauri::command]
fn update_schedule(windows: Vec<ScheduleWindow>) -> Result<String, String> {
    match send_ipc_command(&IpcRequest::UpdateSchedule { windows })? {
        IpcResponse::Ok { message } => Ok(message),
        IpcResponse::Error { message } => Err(message),
        _ => Err("Unexpected daemon response".to_string()),
    }
}

#[tauri::command]
fn add_custom_lockdown(
    kind: LockdownTargetKind,
    target: String,
    display_label: String,
    unlock_at_epoch: i64,
) -> Result<String, String> {
    match send_ipc_command(&IpcRequest::AddCustomLockdown {
        kind,
        target,
        display_label,
        unlock_at_epoch,
    })? {
        IpcResponse::Ok { message } => Ok(message),
        IpcResponse::Error { message } => Err(message),
        _ => Err("Unexpected daemon response".to_string()),
    }
}

#[tauri::command]
fn remove_expired_lockdown(id: String) -> Result<String, String> {
    match send_ipc_command(&IpcRequest::RemoveExpiredLockdown { id })? {
        IpcResponse::Ok { message } => Ok(message),
        IpcResponse::Error { message } => Err(message),
        _ => Err("Unexpected daemon response".to_string()),
    }
}

#[tauri::command]
fn show_desktop_toast(app: tauri::AppHandle, alert: DesktopAlertPayload) -> Result<(), String> {
    let bytes = serde_json::to_vec(&alert).map_err(|e| e.to_string())?;
    let hex_payload = focusvault_shared::crypto::hex_encode(&bytes);
    spawn_or_update_toast_window(&app, &hex_payload, false);
    Ok(())
}

fn spawn_or_update_toast_window(app: &tauri::AppHandle, hex_payload: &str, exit_after_hide: bool) {
    let toast_url = format!(
        "index.html#toast={}{}",
        hex_payload,
        if exit_after_hide { "&standalone=1" } else { "" }
    );
    if let Some(existing) = app.get_webview_window("fv-toast") {
        let _ = existing.eval(&format!("window.location.hash = '#toast={}'", hex_payload));
        let _ = existing.show();
        return;
    }

    let (x_pos, y_pos) = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| {
            let scale = m.scale_factor();
            let sw = m.size().width as f64 / scale;
            let sh = m.size().height as f64 / scale;
            ((sw - 440.0).max(20.0), (sh - 210.0).max(20.0))
        })
        .unwrap_or((900.0, 560.0));

    if let Ok(win) = tauri::WebviewWindowBuilder::new(
        app,
        "fv-toast",
        tauri::WebviewUrl::App(toast_url.into()),
    )
    .title("FocusVault Alert")
    .inner_size(420.0, 168.0)
    .position(x_pos, y_pos)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(false)
    .resizable(false)
    .visible(true)
    .build()
    {
        let _ = win.set_skip_taskbar(true);
    }
}

#[tauri::command]
fn complete_first_time_setup(
    app: tauri::AppHandle,
    windows: Vec<ScheduleWindow>,
    whitelist_domains: Vec<String>,
    enable_autostart: bool,
) -> Result<String, String> {
    let msg = match send_ipc_command(&IpcRequest::CompleteFirstTimeSetup {
        windows,
        whitelist_domains,
    })? {
        IpcResponse::Ok { message } => message,
        IpcResponse::Error { message } => return Err(message),
        _ => return Err("Unexpected daemon response".to_string()),
    };

    let mgr = app.autolaunch();
    if enable_autostart {
        let _ = mgr.enable();
    } else {
        let _ = mgr.disable();
    }

    Ok(msg)
}

#[tauri::command]
fn browse_exe_file() -> Option<String> {
    unsafe {
        let mut file_buf = [0u16; 520];
        let filter: Vec<u16> = "Executable Files (*.exe)\0*.exe\0All Files (*.*)\0*.*\0\0"
            .encode_utf16()
            .collect();
        let title: Vec<u16> = "Select Application Executable to Block\0"
            .encode_utf16()
            .collect();

        let mut ofn = OPENFILENAMEW {
            lStructSize: std::mem::size_of::<OPENFILENAMEW>() as u32,
            lpstrFilter: PCWSTR(filter.as_ptr()),
            lpstrFile: PWSTR(file_buf.as_mut_ptr()),
            nMaxFile: file_buf.len() as u32,
            lpstrTitle: PCWSTR(title.as_ptr()),
            Flags: OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR,
            ..Default::default()
        };

        if GetOpenFileNameW(&mut ofn).as_bool() {
            let end = file_buf
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(file_buf.len());
            Some(
                OsString::from_wide(&file_buf[..end])
                    .to_string_lossy()
                    .into_owned(),
            )
        } else {
            None
        }
    }
}

#[tauri::command]
fn get_autostart_enabled(app: tauri::AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
fn set_autostart_enabled(app: tauri::AppHandle, enabled: bool) -> Result<bool, String> {
    if !enabled {
        if let Ok(IpcResponse::DashboardState(snap)) =
            send_ipc_command(&IpcRequest::GetDashboardState)
        {
            if snap.window_status.is_active {
                return Err(
                    "Auto-start cannot be disabled while a strict study session is active."
                        .to_string(),
                );
            }
        }
    }
    let mgr = app.autolaunch();
    if enabled {
        mgr.enable().map_err(|e| e.to_string())?;
    } else {
        mgr.disable().map_err(|e| e.to_string())?;
    }
    mgr.is_enabled().map_err(|e| e.to_string())
}
#[tauri::command]
fn graceful_close_ui(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_skip_taskbar(true);
        let _ = win.hide();
    }
    Ok(())
}

#[tauri::command]
fn hide_to_tray(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_skip_taskbar(true);
        let _ = win.hide();
    }
    Ok(())
}

#[tauri::command]
fn show_main_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_skip_taskbar(true);
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
    Ok(())
}

/// One-click UAC elevation to install AppBlocker.exe as the hardened LocalSystem Windows Service.
#[tauri::command]
fn install_system_service() -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe_w: Vec<u16> = exe
        .to_string_lossy()
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    let verb_w: Vec<u16> = "runas\0".encode_utf16().collect();
    let args_w: Vec<u16> = "--install-self\0".encode_utf16().collect();

    unsafe {
        let res = ShellExecuteW(
            None,
            PCWSTR(verb_w.as_ptr()),
            PCWSTR(exe_w.as_ptr()),
            PCWSTR(args_w.as_ptr()),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        );
        if (res.0 as isize) <= 32 {
            return Err("UAC elevation was cancelled or failed.".to_string());
        }
    }
    Ok("Elevated service setup started. Accept the Windows UAC prompt to enable LocalSystem hardening.".to_string())
}

fn run_install_self() -> i32 {
    let Ok(exe_src) = std::env::current_exe() else {
        return 1;
    };
    let core_dir = Path::new(INSTALL_CORE_DIR);
    let primary_vault = Path::new(PRIMARY_VAULT_DIR);
    let shadow_vault = Path::new(SHADOW_VAULT_DIR);

    for d in [core_dir, primary_vault, shadow_vault] {
        if let Err(e) = fs::create_dir_all(d) {
            eprintln!("Failed to create {:?}: {}", d, e);
            return 1;
        }
    }

    // Migrate user-mode vault files (rules/schedule/usage) if present
    let user_vault = Path::new(USER_PRIMARY_VAULT_DIR);
    if user_vault.exists() {
        for fname in ["fvkey.dat", "fvstate.bin", "fvusage.bin"] {
            let src = user_vault.join(fname);
            let dst = primary_vault.join(fname);
            if src.exists() && !dst.exists() {
                let _ = fs::copy(&src, &dst);
                let _ = fs::copy(&src, shadow_vault.join(fname));
            }
        }
    }

    // Stop any running user-session --daemon-bg / --guardian before starting service
    let _ = Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            "Get-CimInstance Win32_Process -Filter \"Name='AppBlocker.exe'\" | Where-Object { $_.CommandLine -match '--daemon-bg|--guardian' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    let _ = Command::new("sc")
        .args(["stop", SERVICE_NAME])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    std::thread::sleep(Duration::from_millis(800));

    let core_bin = core_dir.join("AppBlocker.exe");
    if let Err(e) = fs::copy(&exe_src, &core_bin) {
        eprintln!("Failed copying AppBlocker.exe to {:?}: {}", core_bin, e);
        return 1;
    }

    if let Some(parent) = exe_src.parent() {
        let dll_src = parent.join("WebView2Loader.dll");
        if dll_src.exists() {
            let _ = fs::copy(&dll_src, core_dir.join("WebView2Loader.dll"));
        }
    }

    // Lock NTFS ACLs
    let _ = Command::new("icacls")
        .args([
            INSTALL_CORE_DIR,
            "/inheritance:r",
            "/grant:r",
            "*S-1-5-18:(OI)(CI)F",
            "*S-1-5-32-544:(OI)(CI)RX",
            "*S-1-5-11:(OI)(CI)RX",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    for v in [PRIMARY_VAULT_DIR, SHADOW_VAULT_DIR] {
        let _ = Command::new("icacls")
            .args([
                v,
                "/inheritance:r",
                "/grant:r",
                "*S-1-5-18:(OI)(CI)F",
                "*S-1-5-32-544:(OI)(CI)RX",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        let _ = Command::new("attrib")
            .args(["+H", "+S", v])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }

    let bin_arg = format!("\"{}\" --service", core_bin.to_string_lossy());
    let exists = Command::new("sc")
        .args(["query", SERVICE_NAME])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false);

    if exists {
        let _ = Command::new("sc")
            .args(["config", SERVICE_NAME, "binPath=", &bin_arg, "start=", "auto", "obj=", "LocalSystem"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    } else {
        let _ = Command::new("sc")
            .args([
                "create",
                SERVICE_NAME,
                "binPath=",
                &bin_arg,
                "start=",
                "auto",
                "DisplayName=",
                "FocusVault Core Protection Service",
                "obj=",
                "LocalSystem",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }

    let _ = Command::new("sc")
        .args([
            "failure",
            SERVICE_NAME,
            "reset=",
            "0",
            "actions=",
            "restart/500/restart/500/restart/500",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    let _ = Command::new("sc")
        .args([
            "sdset",
            SERVICE_NAME,
            "D:(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;SY)(A;;CCLCSWRPLOCRRC;;;BA)(A;;CCLCSWLOCRRC;;;IU)",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    let wd_action = format!("\"{}\" --watchdog-tick", core_bin.to_string_lossy());
    let _ = Command::new("schtasks")
        .args([
            "/Create",
            "/TN",
            WATCHDOG_TASK_NAME,
            "/TR",
            &wd_action,
            "/SC",
            "MINUTE",
            "/MO",
            "1",
            "/RU",
            "SYSTEM",
            "/RL",
            "HIGHEST",
            "/F",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    let _ = Command::new("sc")
        .args(["start", SERVICE_NAME])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    let _ = PathBuf::from(INSTALL_CORE_DIR);
    0
}

fn attach_parent_console() {
    unsafe {
        let _ = AttachConsole(ATTACH_PARENT_PROCESS);
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();

    if args.iter().any(|a| a == "--service") {
        if let Err(e) = focusvault_daemon::run_service_entry() {
            attach_parent_console();
            eprintln!("{}", e);
            std::process::exit(1);
        }
        return;
    }

    if args.iter().any(|a| a == "--daemon-bg") {
        focusvault_daemon::run_daemon_bg();
        return;
    }

    if let Some(pos) = args.iter().position(|a| a == "--guardian") {
        let pid = args.get(pos + 1).and_then(|s| s.parse::<u32>().ok()).unwrap_or(0);
        focusvault_daemon::run_guardian(pid);
        return;
    }

    if let Some(pos) = args.iter().position(|a| a == "--ui-guardian") {
        let pid = args.get(pos + 1).and_then(|s| s.parse::<u32>().ok()).unwrap_or(0);
        focusvault_daemon::run_ui_guardian(pid);
        return;
    }

    if args.iter().any(|a| a == "--install-self") {
        std::process::exit(run_install_self());
    }

    if args.iter().any(|a| a == "--watchdog-tick") {
        std::process::exit(focusvault_daemon::run_watchdog());
    }

    if args.iter().any(|a| a == "--console") {
        attach_parent_console();
        let dev_local = args.iter().any(|a| a == "--dev-local");
        focusvault_daemon::run_console(dev_local);
        return;
    }

    if args.get(1).map(|s| s.as_str()) == Some("ctl") {
        attach_parent_console();
        std::process::exit(focusvault_ctl::run_ctl_cli(&args[2..]));
    }

    if args.iter().any(|a| a == "--help" || a == "-h") {
        attach_parent_console();
        println!(
            "AppBlocker.exe (FocusVault Unified Binary - 100% Offline)\n\n\
             Modes:\n\
               AppBlocker.exe                   Launch Dashboard & auto-start offline guard\n\
               AppBlocker.exe --service         Run as FocusVaultCore LocalSystem Service\n\
               AppBlocker.exe --daemon-bg       Run detached local background guard\n\
               AppBlocker.exe --install-self    Elevated one-click system service setup\n\
               AppBlocker.exe --watchdog-tick   Run companion watchdog check\n\
               AppBlocker.exe --console         Run daemon interactively (--dev-local)\n\
               AppBlocker.exe ctl <command>     Run elevated 15-min unlock control CLI"
        );
        return;
    }

    if let Some(pos) = args.iter().position(|a| a == "--toast") {
        if let Some(hex_payload) = args.get(pos + 1).cloned() {
            tauri::Builder::default()
                .setup(move |app| {
                    spawn_or_update_toast_window(app.handle(), &hex_payload, true);
                    std::thread::spawn(|| {
                        std::thread::sleep(Duration::from_secs(16));
                        std::process::exit(0);
                    });
                    Ok(())
                })
                .run(tauri::generate_context!())
                .expect("error while running FocusVault toast");
            return;
        }
    }

    let start_in_tray = args.iter().any(|a| a == "--minimized" || a == "--tray");

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let launched_for_tray = argv.iter().any(|a| a == "--minimized" || a == "--tray");
            if !launched_for_tray {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.set_skip_taskbar(true);
                    let _ = win.show();
                    let _ = win.unminimize();
                    let _ = win.set_focus();
                }
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--tray"]),
        ))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .setup(move |app| {
            // Only the primary surviving UI instance starts/registers with the daemon,
            // preventing duplicate single-instance exits from triggering a reopen loop!
            std::thread::spawn(move || {
                ensure_local_daemon_running();
                let my_pid = std::process::id();
                for _ in 0..10 {
                    if send_ipc_command(&IpcRequest::RegisterUiPid { pid: my_pid }).is_ok() {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(200));
                }
                if let Ok(IpcResponse::DashboardState(snap)) =
                    send_ipc_command(&IpcRequest::GetDashboardState)
                {
                    if snap.telemetry.running_as_service {
                        if let Ok(exe) = std::env::current_exe() {
                            let _ = Command::new(exe)
                                .args(["--ui-guardian", &my_pid.to_string()])
                                .creation_flags(CREATE_NO_WINDOW)
                                .spawn();
                        }
                    }
                }
            });

            if let Some(win) = app.get_webview_window("main") {
                let _ = win.set_skip_taskbar(true);
                if start_in_tray {
                    let _ = win.hide();
                } else {
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }

            let show_item =
                MenuItem::with_id(app, "show", "Open FocusVault", true, None::<&str>)?;
            let update_item =
                MenuItem::with_id(app, "check_updates", "Check for Updates", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &update_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("focusvault-tray")
                .menu(&menu)
                .tooltip("FocusVault — Study Lock (100% Offline)")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.set_skip_taskbar(true);
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                        }
                    }
                    "check_updates" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.set_skip_taskbar(true);
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                        }
                        let _ = app.emit("focusvault://check-updates", ());
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(win) = app.get_webview_window("main") {
                            let is_vis = win.is_visible().unwrap_or(false);
                            if is_vis {
                                let _ = win.hide();
                            } else {
                                let _ = win.set_skip_taskbar(true);
                                let _ = win.show();
                                let _ = win.unminimize();
                                let _ = win.set_focus();
                            }
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _ = tray_builder.build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if !ALLOW_GRACEFUL_EXIT.load(Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = window.set_skip_taskbar(true);
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_dashboard_state,
            get_running_processes,
            get_usage_history,
            add_whitelist_domain,
            add_blocked_app,
            remove_blocked_app_undo,
            set_exam_milestones,
            set_parent_pin,
            verify_parent_pin,
            set_dry_run_minutes,
            update_schedule,
            complete_first_time_setup,
            browse_exe_file,
            graceful_close_ui,
            hide_to_tray,
            show_main_window,
            install_system_service,
            get_autostart_enabled,
            set_autostart_enabled,
            add_custom_lockdown,
            remove_expired_lockdown,
            show_desktop_toast,
        ])
        .run(tauri::generate_context!())
        .expect("error while running AppBlocker UI");
}

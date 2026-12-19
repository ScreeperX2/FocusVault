use std::path::Path;
use std::process::Command;

use focusvault_shared::{INSTALL_CORE_DIR, SERVICE_NAME, WATCHDOG_TASK_NAME};

use crate::vault::VaultManager;

/// Runs a single companion watchdog pass (invoked by Windows Task Scheduler every 1 minute
/// or on-demand) to verify the `FocusVaultCore` service is running and vault config is intact.
pub fn run_watchdog_tick() -> i32 {
    // 1. Verify vault files & self-heal if primary was deleted/tampered
    if let Ok(vault) = VaultManager::initialize(false, true) {
        let state = vault.load_state_or_recover();
        vault.ensure_integrity(&state);
    }

    // 2. Ensure FocusVaultCore service exists, is auto-start, and is running
    let query = Command::new("sc").args(["query", SERVICE_NAME]).output();
    if let Ok(out) = query {
        let stdout = String::from_utf8_lossy(&out.stdout);
        if !stdout.contains("RUNNING") {
            let _ = Command::new("sc").args(["config", SERVICE_NAME, "start=", "auto"]).output();
            let _ = Command::new("sc").args(["start", SERVICE_NAME]).output();
        }
    }

    0
}

/// Ensures the companion Windows Scheduled Task (`FocusVaultWatchdogGuard`) is registered under SYSTEM.
pub fn ensure_watchdog_task_registered() -> bool {
    let exe_path = std::env::current_exe()
        .unwrap_or_else(|_| Path::new(INSTALL_CORE_DIR).join("AppBlocker.exe"));
    let action = format!("\"{}\" --watchdog-tick", exe_path.to_string_lossy());

    // Check if task already exists
    let check = Command::new("schtasks")
        .args(["/Query", "/TN", WATCHDOG_TASK_NAME])
        .output();
    if matches!(check, Ok(o) if o.status.success()) {
        return true;
    }

    let create = Command::new("schtasks")
        .args([
            "/Create",
            "/TN",
            WATCHDOG_TASK_NAME,
            "/TR",
            &action,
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
        .output();

    matches!(create, Ok(o) if o.status.success())
}

pub fn is_watchdog_task_present() -> bool {
    Command::new("schtasks")
        .args(["/Query", "/TN", WATCHDOG_TASK_NAME])
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

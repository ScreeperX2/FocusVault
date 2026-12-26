use std::collections::HashSet;
use std::ffi::OsString;
use std::os::windows::ffi::OsStringExt;
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::sync::atomic::{AtomicI64, Ordering};

use chrono::Utc;
use focusvault_shared::crypto::hex_encode;
use focusvault_shared::ipc::{
    BlockedAppEntry, CustomLockdownRule, DesktopAlertKind, DesktopAlertPayload, LockdownTargetKind,
    RunningProcessInfo,
};
use windows::core::PWSTR;
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
use windows::Win32::System::Threading::{
    GetCurrentProcess, OpenProcess, QueryFullProcessImageNameW, TerminateProcess,
    PROCESS_NAME_FORMAT, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE,
};

static LAST_TOAST_EPOCH: AtomicI64 = AtomicI64::new(0);

/// Enumerates running processes via Win32 Toolhelp32 snapshot.
pub fn list_running_processes(include_paths: bool) -> Vec<RunningProcessInfo> {
    let mut list = Vec::new();
    let mut seen_names = HashSet::new();

    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return list;
        };

        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };

        if Process32FirstW(snapshot, &mut entry).is_ok() {
            loop {
                let name = utf16_z_to_string(&entry.szExeFile);
                let pid = entry.th32ProcessID;
                if pid > 4 && !name.is_empty() {
                    let lower = name.to_ascii_lowercase();
                    if seen_names.insert(lower.clone()) {
                        let exe_path = if include_paths {
                            query_process_path(pid)
                        } else {
                            None
                        };
                        list.push(RunningProcessInfo {
                            pid,
                            name,
                            exe_path,
                        });
                    }
                }
                if Process32NextW(snapshot, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snapshot);
    }

    list.sort_by(|a, b| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()));
    list
}

/// Scans all running processes using Toolhelp32 and terminates any blacklisted `.exe`
/// or active 24/7 timed Doomsday Lock app rule. Also returns unique observed user process names.
pub fn enforce_process_blocks(
    blocked: &[BlockedAppEntry],
    custom_lockdowns: &[CustomLockdownRule],
    is_study_active: bool,
    end_label: &str,
) -> (Vec<String>, Vec<String>, Option<DesktopAlertPayload>) {
    let mut terminated = Vec::new();
    let mut observed_unique = HashSet::new();

    let blocked_set: HashSet<String> = blocked
        .iter()
        .map(|b| b.process_name.to_ascii_lowercase())
        .collect();

    let now_epoch = Utc::now().timestamp();
    let custom_app_set: HashSet<String> = custom_lockdowns
        .iter()
        .filter(|r| r.kind == LockdownTargetKind::App && r.unlock_at_epoch > now_epoch)
        .map(|r| r.target.to_ascii_lowercase())
        .collect();

    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return (terminated, Vec::new(), None);
        };

        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };

        if Process32FirstW(snapshot, &mut entry).is_ok() {
            loop {
                let pid = entry.th32ProcessID;
                let proc_name = utf16_z_to_string(&entry.szExeFile);
                if pid > 4 && !proc_name.is_empty() {
                    let lower = proc_name.to_ascii_lowercase();
                    if is_trackable_user_process(&lower) {
                        observed_unique.insert(lower.clone());
                    }

                    let should_kill = (is_study_active && blocked_set.contains(&lower))
                        || custom_app_set.contains(&lower);
                    if should_kill && terminate_pid(pid) {
                        terminated.push(lower);
                    }
                }
                if Process32NextW(snapshot, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snapshot);
    }

    let alert = terminated
        .first()
        .and_then(|first_killed| build_blocked_app_alert(first_killed, end_label));

    let observed: Vec<String> = observed_unique.into_iter().collect();
    (terminated, observed, alert)
}

/// Returns current daemon working set memory in megabytes.
pub fn current_daemon_ram_mb() -> f64 {
    unsafe {
        let mut pmc = PROCESS_MEMORY_COUNTERS {
            cb: std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
            ..Default::default()
        };
        if GetProcessMemoryInfo(
            GetCurrentProcess(),
            &mut pmc,
            std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
        )
        .is_ok()
        {
            (pmc.WorkingSetSize as f64) / (1024.0 * 1024.0)
        } else {
            0.0
        }
    }
}

fn terminate_pid(pid: u32) -> bool {
    unsafe {
        let Ok(handle) = OpenProcess(PROCESS_TERMINATE, false, pid) else {
            return false;
        };
        let ok = TerminateProcess(handle, 1).is_ok();
        let _ = CloseHandle(handle);
        ok
    }
}

fn query_process_path(pid: u32) -> Option<String> {
    unsafe {
        let handle: HANDLE =
            OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = [0u16; 512];
        let mut len = buf.len() as u32;
        let res = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_FORMAT(0),
            PWSTR(buf.as_mut_ptr()),
            &mut len,
        );
        let _ = CloseHandle(handle);
        if res.is_ok() && len > 0 {
            Some(OsString::from_wide(&buf[..len as usize]).to_string_lossy().into_owned())
        } else {
            None
        }
    }
}

fn utf16_z_to_string(buf: &[u16]) -> String {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    OsString::from_wide(&buf[..end])
        .to_string_lossy()
        .into_owned()
}

fn is_trackable_user_process(lower: &str) -> bool {
    !matches!(
        lower,
        "svchost.exe"
            | "conhost.exe"
            | "csrss.exe"
            | "smss.exe"
            | "services.exe"
            | "lsass.exe"
            | "wininit.exe"
            | "winlogon.exe"
            | "fontdrvhost.exe"
            | "dwm.exe"
            | "sihost.exe"
            | "ctfmon.exe"
            | "dllhost.exe"
            | "runtimebroker.exe"
            | "taskhostw.exe"
            | "backgroundtaskhost.exe"
            | "searchindexer.exe"
            | "audiodg.exe"
            | "spoolsv.exe"
            | "wmiprvse.exe"
            | "registry"
            | "memory compression"
    )
}

fn format_12h(minute_of_day: u16) -> String {
    let h24 = (minute_of_day / 60) % 24;
    let m = minute_of_day % 60;
    let ampm = if h24 >= 12 { "PM" } else { "AM" };
    let h12 = if h24 % 12 == 0 { 12 } else { h24 % 12 };
    format!("{}:{:02} {}", h12, m, ampm)
}

pub fn build_prestart_alert(label: &str, start_minute: u16, minutes_left: u64) -> DesktopAlertPayload {
    let start_str = format_12h(start_minute);
    DesktopAlertPayload {
        seq: 0,
        kind: DesktopAlertKind::PreStart,
        badge: format!("STARTS IN {} MIN", minutes_left),
        title: "Study Lock Starting Soon".to_string(),
        subtitle: format!("{} · {}", label, start_str),
        message: format!(
            "Wrap up open games or non-study tabs — strict blocking locks in at {}.",
            start_str
        ),
        auto_close_secs: 10,
    }
}

pub fn build_session_started_alert(label: &str, end_minute: u16) -> DesktopAlertPayload {
    let end_str = format_12h(end_minute);
    DesktopAlertPayload {
        seq: 0,
        kind: DesktopAlertKind::Started,
        badge: "SESSION LOCKED".to_string(),
        title: "Focus Lock Engaged".to_string(),
        subtitle: format!("{} · Until {}", label, end_str),
        message: format!(
            "Strict blocking is now active until {}. All blocked apps and sites will return automatically when the session ends.",
            end_str
        ),
        auto_close_secs: 8,
    }
}

pub fn build_session_ended_alert(label: &str) -> DesktopAlertPayload {
    DesktopAlertPayload {
        seq: 0,
        kind: DesktopAlertKind::Ended,
        badge: "SESSION COMPLETE".to_string(),
        title: "Study Session Finished".to_string(),
        subtitle: label.to_string(),
        message: "Great session! All scheduled app & website locks have been released."
            .to_string(),
        auto_close_secs: 9,
    }
}

fn build_blocked_app_alert(app_name: &str, end_label: &str) -> Option<DesktopAlertPayload> {
    let now_epoch = Utc::now().timestamp();
    let prev = LAST_TOAST_EPOCH.load(Ordering::Relaxed);
    if now_epoch - prev < 6 {
        return None;
    }
    LAST_TOAST_EPOCH.store(now_epoch, Ordering::Relaxed);

    Some(DesktopAlertPayload {
        seq: 0,
        kind: DesktopAlertKind::Blocked,
        badge: "APP SEALED".to_string(),
        title: format!("{} Blocked", app_name),
        subtitle: format!("Locked until {}", end_label),
        message: "This application is sealed by FocusVault and will unlock automatically when its timer ends."
            .to_string(),
        auto_close_secs: 6,
    })
}

/// Fallback toast launcher used ONLY when the tray UI is not running in this session.
pub fn spawn_toast_fallback(alert: &DesktopAlertPayload) {
    let Ok(bytes) = serde_json::to_vec(alert) else {
        return;
    };
    let hex_payload = hex_encode(&bytes);
    if let Ok(exe) = std::env::current_exe() {
        let _ = Command::new(exe)
            .args(["--toast", &hex_payload])
            .creation_flags(0x0800_0000)
            .spawn();
    }
}

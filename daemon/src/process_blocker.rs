use std::collections::HashSet;
use std::ffi::OsString;
use std::os::windows::ffi::OsStringExt;
use std::sync::atomic::{AtomicI64, Ordering};

use focusvault_shared::ipc::{BlockedAppEntry, RunningProcessInfo};
use windows::core::PWSTR;
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
use windows::Win32::System::RemoteDesktop::{
    WTSGetActiveConsoleSessionId, WTSSendMessageW, WTS_CURRENT_SERVER_HANDLE,
};
use windows::Win32::System::Threading::{
    GetCurrentProcess, OpenProcess, QueryFullProcessImageNameW, TerminateProcess,
    PROCESS_NAME_FORMAT, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE,
};
use windows::Win32::UI::WindowsAndMessaging::{
    MB_ICONINFORMATION, MB_ICONWARNING, MB_OK, MB_SETFOREGROUND, MB_TOPMOST, MESSAGEBOX_RESULT,
    MESSAGEBOX_STYLE,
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

/// Scans all running processes using Toolhelp32 and terminates any blacklisted `.exe`.
/// Also returns unique observed user process names for daily PC usage logging.
pub fn enforce_process_blocks(
    blocked: &[BlockedAppEntry],
    is_study_active: bool,
    end_label: &str,
) -> (Vec<String>, Vec<String>) {
    let mut terminated = Vec::new();
    let mut observed_unique = HashSet::new();

    let blocked_set: HashSet<String> = blocked
        .iter()
        .map(|b| b.process_name.to_ascii_lowercase())
        .collect();

    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return (terminated, Vec::new());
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

                    if is_study_active && blocked_set.contains(&lower) {
                        if terminate_pid(pid) {
                            terminated.push(lower);
                        }
                    }
                }
                if Process32NextW(snapshot, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snapshot);
    }

    if let Some(first_killed) = terminated.first() {
        notify_blocked_app(first_killed, end_label);
    }

    let observed: Vec<String> = observed_unique.into_iter().collect();
    (terminated, observed)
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

/// Sends a 5-minute pre-start warning message so the user can wrap up before locks engage.
pub fn notify_session_prestart(label: &str, start_minute: u16, minutes_left: u64) {
    let h24 = (start_minute / 60) % 24;
    let m = start_minute % 60;
    let ampm = if h24 >= 12 { "PM" } else { "AM" };
    let h12 = if h24 % 12 == 0 { 12 } else { h24 % 12 };
    let title = format!("FocusVault — Starting in {} Min", minutes_left);
    let body = format!(
        "Study session '{}' starts in ~{} minute(s) at {}:{:02} {}.\n\nSave your work and finish any non-study tabs before FocusVault engages strict blocking.",
        label, minutes_left, h12, m, ampm
    );
    send_desktop_popup(title, body, MB_OK | MB_ICONINFORMATION | MB_TOPMOST, 15);
}

/// Sends a completion message whenever a study lock session finishes.
pub fn notify_session_ended(label: &str) {
    let title = "FocusVault — Session Ended".to_string();
    let body = format!(
        "Your study session '{}' has finished.\n\nStrict app & website locks are now relaxed until your next scheduled window.",
        label
    );
    send_desktop_popup(title, body, MB_OK | MB_ICONINFORMATION | MB_TOPMOST, 15);
}

/// Sends a non-blocking native Windows notification to the active desktop session
/// (rate-limited to avoid flooding if an app auto-respawns).
fn notify_blocked_app(app_name: &str, end_label: &str) {
    let now_epoch = chrono::Utc::now().timestamp();
    let prev = LAST_TOAST_EPOCH.load(Ordering::Relaxed);
    if now_epoch - prev < 6 {
        return;
    }
    LAST_TOAST_EPOCH.store(now_epoch, Ordering::Relaxed);

    let title = "FocusVault — Study Lock Active".to_string();
    let body = format!(
        "{} is blocked during your strict study session until {}. Stay focused on your board exam preparation!",
        app_name, end_label
    );
    send_desktop_popup(title, body, MB_OK | MB_ICONWARNING | MB_SETFOREGROUND, 6);
}

fn send_desktop_popup(title: String, body: String, style: MESSAGEBOX_STYLE, timeout_secs: u32) {
    std::thread::spawn(move || unsafe {
        let session_id = WTSGetActiveConsoleSessionId();
        if session_id == 0xFFFF_FFFF {
            return;
        }
        let mut title_w: Vec<u16> = title.encode_utf16().collect();
        let mut body_w: Vec<u16> = body.encode_utf16().collect();
        let title_bytes = (title_w.len() * 2) as u32;
        let body_bytes = (body_w.len() * 2) as u32;
        let mut response = MESSAGEBOX_RESULT::default();

        let _ = WTSSendMessageW(
            WTS_CURRENT_SERVER_HANDLE,
            session_id,
            PWSTR(title_w.as_mut_ptr()),
            title_bytes,
            PWSTR(body_w.as_mut_ptr()),
            body_bytes,
            style,
            timeout_secs,
            &mut response,
            false,
        );
    });
}

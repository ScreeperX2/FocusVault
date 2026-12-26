pub mod crypto;
pub mod ipc;
pub mod schedule;
pub mod usage;

use chrono::Local;
use serde::{Deserialize, Serialize};

use crate::ipc::{BlockedAppEntry, CustomLockdownRule, ExamMilestone, LockdownTargetKind, PendingUnlock, WhitelistEntry};
use crate::schedule::ScheduleConfig;
use crate::usage::DailyUsageRecord;

pub const PIPE_NAME: &str = r"\\.\pipe\FocusVaultIPC";
pub const SERVICE_NAME: &str = "FocusVaultCore";
pub const SERVICE_DISPLAY_NAME: &str = "FocusVault Core Protection Service";
pub const WATCHDOG_TASK_NAME: &str = "FocusVaultWatchdogGuard";
pub const PROXY_HOST: &str = "127.0.0.1";
pub const PROXY_PORT: u16 = 18492;
pub const UNLOCK_COOLDOWN_SECS: i64 = 900; // 15 minutes
pub const UNLOCK_WINDOW_SECS: i64 = 600; // 10 minutes after cooldown to execute

/// Deeply hidden protected directories (never %appdata%, %localappdata%, Documents, or UI folder).
pub const PRIMARY_VAULT_DIR: &str =
    r"C:\ProgramData\Microsoft\Windows\SystemCaches\fv-core\{8F4B92E1-3C7A-4D19-9A6E-5B2F1D0E4C7A}";
pub const SHADOW_VAULT_DIR: &str =
    r"C:\Program Files\Common Files\System\fv-shadow\{E31A7C04-9B2D-4F81-8E55-1A9D3C7B6F20}";
pub const USER_PRIMARY_VAULT_DIR: &str =
    r"C:\ProgramData\fv-core\{8F4B92E1-3C7A-4D19-9A6E-5B2F1D0E4C7A}";
pub const INSTALL_CORE_DIR: &str = r"C:\Program Files\Common Files\System\FocusVaultCore";

pub const VAULT_STATE_FILENAME: &str = "fvstate.bin";
pub const VAULT_KEY_FILENAME: &str = "fvkey.dat";
pub const USAGE_LOG_FILENAME: &str = "fvusage.bin";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultState {
    pub version: u32,
    #[serde(default = "default_setup_completed_true")]
    pub setup_completed: bool,
    pub schedule: ScheduleConfig,
    pub whitelist: Vec<WhitelistEntry>,
    pub blocked_apps: Vec<BlockedAppEntry>,
    pub pending_unlocks: Vec<PendingUnlock>,
    #[serde(default)]
    pub custom_lockdowns: Vec<CustomLockdownRule>,
    #[serde(default)]
    pub exam_milestones: Vec<ExamMilestone>,
    #[serde(default)]
    pub parent_pin_hash: Option<String>,
    #[serde(default)]
    pub dry_run_until_epoch: i64,
    #[serde(default)]
    pub last_seen_utc_epoch: i64,
}

fn default_setup_completed_true() -> bool {
    true
}

impl VaultState {
    /// Clean, unlocked state for brand-new installs (no hardcoded schedule or websites).
    pub fn new_first_run() -> Self {
        Self {
            version: 3,
            setup_completed: false,
            schedule: ScheduleConfig {
                windows: Vec::new(),
                min_daily_minutes: 60,
            },
            whitelist: Vec::new(),
            blocked_apps: Vec::new(),
            pending_unlocks: Vec::new(),
            custom_lockdowns: Vec::new(),
            exam_milestones: Vec::new(),
            parent_pin_hash: None,
            dry_run_until_epoch: 0,
            last_seen_utc_epoch: 0,
        }
    }
}

impl Default for VaultState {
    fn default() -> Self {
        let now = Local::now().format("%Y-%m-%d %H:%M").to_string();
        Self {
            version: 3,
            setup_completed: true,
            schedule: ScheduleConfig::default(),
            whitelist: vec![
                WhitelistEntry {
                    domain: "vedantu.com".to_string(),
                    category: "Video & Auth".to_string(),
                    added_at: now.clone(),
                    locked: true,
                },
                WhitelistEntry {
                    domain: "www.vedantu.com".to_string(),
                    category: "Lecture Portal".to_string(),
                    added_at: now.clone(),
                    locked: true,
                },
                WhitelistEntry {
                    domain: "*.vedantu.com".to_string(),
                    category: "CDN & Live Class".to_string(),
                    added_at: now.clone(),
                    locked: true,
                },
                WhitelistEntry {
                    domain: "*.vdnt.in".to_string(),
                    category: "Vedantu Media Assets".to_string(),
                    added_at: now.clone(),
                    locked: true,
                },
                WhitelistEntry {
                    domain: "vdnt.in".to_string(),
                    category: "Vedantu Shortlinks".to_string(),
                    added_at: now.clone(),
                    locked: true,
                },
                WhitelistEntry {
                    domain: "*.s3.ap-southeast-1.amazonaws.com".to_string(),
                    category: "Vedantu Video & Session Storage".to_string(),
                    added_at: now.clone(),
                    locked: true,
                },
                WhitelistEntry {
                    domain: "fonts.googleapis.com".to_string(),
                    category: "Vedantu UI Fonts".to_string(),
                    added_at: now.clone(),
                    locked: true,
                },
                WhitelistEntry {
                    domain: "fonts.gstatic.com".to_string(),
                    category: "Vedantu UI Fonts".to_string(),
                    added_at: now.clone(),
                    locked: true,
                },
                WhitelistEntry {
                    domain: "cdn.jsdelivr.net".to_string(),
                    category: "Vedantu Static Scripts".to_string(),
                    added_at: now.clone(),
                    locked: true,
                },
                WhitelistEntry {
                    domain: "storage.googleapis.com".to_string(),
                    category: "Vedantu Lecture Assets".to_string(),
                    added_at: now.clone(),
                    locked: true,
                },
                WhitelistEntry {
                    domain: "accounts.google.com".to_string(),
                    category: "Vedantu Google Sign-In".to_string(),
                    added_at: now,
                    locked: true,
                },
            ],
            blocked_apps: Vec::new(),
            pending_unlocks: Vec::new(),
            custom_lockdowns: Vec::new(),
            exam_milestones: Vec::new(),
            parent_pin_hash: None,
            dry_run_until_epoch: 0,
            last_seen_utc_epoch: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct UsageDatabase {
    pub days: Vec<DailyUsageRecord>,
}

/// Normalizes a domain or wildcard pattern (e.g., strips scheme/path/port, lowercases).
pub fn normalize_domain(raw: &str) -> Result<String, String> {
    let mut s = raw.trim().to_ascii_lowercase();
    if let Some(rest) = s.strip_prefix("https://") {
        s = rest.to_string();
    } else if let Some(rest) = s.strip_prefix("http://") {
        s = rest.to_string();
    }
    if let Some((host, _)) = s.split_once('/') {
        s = host.to_string();
    }
    if let Some((host, _)) = s.split_once(':') {
        s = host.to_string();
    }
    s = s.trim_end_matches('.').to_string();
    if s.is_empty() || s.contains(char::is_whitespace) || !s.contains('.') {
        return Err("Enter a valid domain such as vedantu.com or *.vedantu.com".to_string());
    }
    Ok(s)
}

/// Checks if `host` (without port) matches any pattern in the whitelist.
/// Always allows loopback (`localhost`, `127.0.0.1`, `[::1]`) for local IPC/UI only if needed,
/// while strict external web traffic must match the whitelist.
pub fn is_domain_whitelisted(host: &str, whitelist: &[WhitelistEntry]) -> bool {
    let clean = host
        .trim()
        .trim_end_matches('.')
        .to_ascii_lowercase();

    for entry in whitelist {
        let pattern = entry.domain.trim().to_ascii_lowercase();
        if let Some(suffix) = pattern.strip_prefix("*.") {
            if clean == suffix || clean.ends_with(&format!(".{}", suffix)) {
                return true;
            }
        } else if clean == pattern {
            return true;
        }
    }
    false
}

/// Checks if `host` matches any active user-created 24/7 timed Doomsday Lock website rule.
pub fn is_custom_website_blocked(
    host: &str,
    rules: &[CustomLockdownRule],
    now_epoch: i64,
) -> bool {
    let clean = host.trim().trim_end_matches('.').to_ascii_lowercase();
    if clean.is_empty() {
        return false;
    }
    rules.iter().any(|r| {
        if r.kind != LockdownTargetKind::Website || r.unlock_at_epoch <= now_epoch {
            return false;
        }
        let target = r.target.trim().trim_end_matches('.').to_ascii_lowercase();
        let root = target.strip_prefix("*.").unwrap_or(target.as_str());
        clean == root || clean.ends_with(&format!(".{}", root))
    })
}

/// Normalizes a Windows executable process name to lowercase `<name>.exe`.
pub fn normalize_process_name(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let filename = trimmed
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(trimmed)
        .trim()
        .to_ascii_lowercase();
    if filename.is_empty() {
        return Err("Process name cannot be empty".to_string());
    }
    // Guard against blocking critical Windows / FocusVault processes
    const PROTECTED: &[&str] = &[
        "system",
        "smss.exe",
        "csrss.exe",
        "wininit.exe",
        "services.exe",
        "lsass.exe",
        "svchost.exe",
        "winlogon.exe",
        "dwm.exe",
        "explorer.exe",
        "taskmgr.exe",
        "appblocker.exe",
        "focusvault-daemon.exe",
        "focusvault-ui.exe",
        "focusvault-ctl.exe",
    ];
    let normalized = if filename.ends_with(".exe") {
        filename
    } else {
        format!("{}.exe", filename)
    };
    if PROTECTED.contains(&normalized.as_str()) {
        return Err(format!(
            "'{}' is a protected system/FocusVault process and cannot be blacklisted.",
            normalized
        ));
    }
    Ok(normalized)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn test_domain_whitelist_matching() {
        let state = VaultState::default();
        assert!(is_domain_whitelisted("vedantu.com", &state.whitelist));
        assert!(is_domain_whitelisted("www.vedantu.com", &state.whitelist));
        assert!(is_domain_whitelisted("live.vedantu.com", &state.whitelist));
        assert!(is_domain_whitelisted("cdn1.vdnt.in", &state.whitelist));
        assert!(!is_domain_whitelisted("youtube.com", &state.whitelist));
        assert!(!is_domain_whitelisted("evilvedantu.com", &state.whitelist));
        assert!(!is_domain_whitelisted("vedantu.com.evil.org", &state.whitelist));
    }

    #[test]
    fn test_crypto_roundtrip_and_tamper_detection() {
        let key = [0x42u8; 32];
        let nonce = [0x11u8; 16];
        let data = b"{\"secret\":123}";
        let mut sealed = crypto::seal_bytes(&key, nonce, data);
        let unsealed = crypto::unseal_bytes(&key, &sealed).expect("should unseal");
        assert_eq!(unsealed, data);

        // Flip 1 bit in ciphertext -> must fail HMAC
        let last = sealed.len() - 1;
        sealed[last] ^= 0x01;
        assert!(crypto::unseal_bytes(&key, &sealed).is_err());
    }

    #[test]
    fn test_schedule_cannot_shorten_active_session() {
        let cfg = ScheduleConfig::default(); // 17:30 - 20:30
        let now_inside = Local.with_ymd_and_hms(2026, 12, 18, 18, 15, 0).unwrap();

        // Trying to move end earlier to 18:30 (still 1h? or 15:00-18:30) must fail if it ends before 20:30
        let shorter = vec![schedule::ScheduleWindow {
            id: "w1".into(),
            label: "Shortened".into(),
            start_minute: 15 * 60,
            end_minute: 18 * 60 + 20,
            enabled: true,
            days: schedule::default_all_days(),
        }];
        assert!(schedule::validate_schedule_update(&cfg, &shorter, now_inside).is_err());

        // Extending end time to 21:00 while keeping active session covered is allowed
        let extended = vec![schedule::ScheduleWindow {
            id: "w1".into(),
            label: "Extended".into(),
            start_minute: 17 * 60 + 30,
            end_minute: 21 * 60,
            enabled: true,
            days: schedule::default_all_days(),
        }];
        assert!(schedule::validate_schedule_update(&cfg, &extended, now_inside).is_ok());
    }

    #[test]
    fn test_first_run_is_empty_and_unlocked() {
        let fresh = VaultState::new_first_run();
        assert!(!fresh.setup_completed);
        assert!(fresh.schedule.windows.is_empty());
        assert!(fresh.whitelist.is_empty());
        let status = schedule::evaluate_schedule(&fresh.schedule, Local::now());
        assert!(!status.is_active);
    }

    #[test]
    fn test_legacy_vault_defaults_setup_completed_true() {
        let legacy_json = r#"{"version":3,"schedule":{"windows":[],"min_daily_minutes":180},"whitelist":[],"blocked_apps":[],"pending_unlocks":[]}"#;
        let parsed: VaultState = serde_json::from_str(legacy_json).expect("should deserialize legacy");
        assert!(parsed.setup_completed);
        assert!(parsed.custom_lockdowns.is_empty());
    }

    #[test]
    fn test_custom_website_lockdown_matching() {
        let rules = vec![CustomLockdownRule {
            id: "l1".into(),
            kind: LockdownTargetKind::Website,
            target: "instagram.com".into(),
            display_label: "Instagram".into(),
            unlock_at_epoch: 2000,
            created_at: "2026-12-25".into(),
        }];
        assert!(is_custom_website_blocked("instagram.com", &rules, 1500));
        assert!(is_custom_website_blocked("www.instagram.com", &rules, 1500));
        assert!(!is_custom_website_blocked("instagram.com", &rules, 2500));
        assert!(!is_custom_website_blocked("vedantu.com", &rules, 1500));
    }
}

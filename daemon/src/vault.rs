use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};

use chrono::Local;
use focusvault_shared::crypto::{generate_nonce, hex_encode, hmac_sha256, seal_bytes, unseal_bytes};
use focusvault_shared::usage::DailyUsageRecord;
use focusvault_shared::{
    UsageDatabase, VaultState, PRIMARY_VAULT_DIR, SHADOW_VAULT_DIR, USAGE_LOG_FILENAME,
    USER_PRIMARY_VAULT_DIR, VAULT_KEY_FILENAME, VAULT_STATE_FILENAME,
};

static NONCE_COUNTER: AtomicU64 = AtomicU64::new(1);

pub struct VaultManager {
    primary_dir: PathBuf,
    shadow_dir: PathBuf,
    master_key: [u8; 32],
    acl_hardened: bool,
}

impl VaultManager {
    pub fn initialize(dev_local: bool, is_service: bool) -> Result<Self, String> {
        let (primary_dir, shadow_dir) = if dev_local {
            let base = std::env::current_dir()
                .map_err(|e| format!("Failed to get cwd: {}", e))?
                .join(".fv-dev-vault");
            (base.join("primary"), base.join("shadow"))
        } else if is_service {
            (
                PathBuf::from(PRIMARY_VAULT_DIR),
                PathBuf::from(SHADOW_VAULT_DIR),
            )
        } else {
            let local_app = std::env::var("LOCALAPPDATA")
                .map(PathBuf::from)
                .unwrap_or_else(|_| PathBuf::from(r"C:\ProgramData"));
            (
                PathBuf::from(USER_PRIMARY_VAULT_DIR),
                local_app
                    .join("Microsoft")
                    .join("CLR_v4.0")
                    .join("{E31A7C04-9B2D-4F81-8E55-1A9D3C7B6F20}"),
            )
        };

        fs::create_dir_all(&primary_dir)
            .map_err(|e| format!("Failed to create primary vault dir {:?}: {}", primary_dir, e))?;
        fs::create_dir_all(&shadow_dir)
            .map_err(|e| format!("Failed to create shadow vault dir {:?}: {}", shadow_dir, e))?;

        let acl_hardened = if is_service {
            let ok1 = harden_directory_acl(&primary_dir);
            let ok2 = harden_directory_acl(&shadow_dir);
            ok1 && ok2
        } else {
            let _ = Command::new("attrib")
                .args(["+H", "+S", &primary_dir.to_string_lossy()])
                .output();
            let _ = Command::new("attrib")
                .args(["+H", "+S", &shadow_dir.to_string_lossy()])
                .output();
            false
        };

        let master_key = load_or_create_master_key(&primary_dir, &shadow_dir)?;

        Ok(Self {
            primary_dir,
            shadow_dir,
            master_key,
            acl_hardened,
        })
    }

    pub fn is_acl_hardened(&self) -> bool {
        self.acl_hardened
    }

    /// Expected proof string computed by an elevated `focusvault-ctl.exe` that can read `fvkey.dat`.
    pub fn verify_admin_proof(&self, proof_hex: &str) -> bool {
        let expected = hex_encode(&hmac_sha256(&self.master_key, b"FV_UNLOCK_AUTH_V1"));
        constant_time_eq(expected.as_bytes(), proof_hex.trim().as_bytes())
    }

    pub fn load_state_or_recover(&self) -> VaultState {
        let p_path = self.primary_dir.join(VAULT_STATE_FILENAME);
        let s_path = self.shadow_dir.join(VAULT_STATE_FILENAME);

        if let Ok(mut state) = self.read_sealed::<VaultState>(&p_path) {
            if migrate_vault_state(&mut state) {
                let _ = self.save_state(&state);
            } else {
                let _ = self.write_sealed(&s_path, &state);
            }
            return state;
        }

        if let Ok(mut state) = self.read_sealed::<VaultState>(&s_path) {
            let _ = migrate_vault_state(&mut state);
            let _ = self.save_state(&state);
            return state;
        }

        let default_state = VaultState::new_first_run();
        let _ = self.save_state(&default_state);
        default_state
    }

    pub fn save_state(&self, state: &VaultState) -> Result<(), String> {
        let p_path = self.primary_dir.join(VAULT_STATE_FILENAME);
        let s_path = self.shadow_dir.join(VAULT_STATE_FILENAME);
        self.write_sealed(&p_path, state)?;
        let _ = self.write_sealed(&s_path, state);
        Ok(())
    }

    pub fn load_usage_or_init(&self, goal_minutes: u32) -> UsageDatabase {
        let p_path = self.primary_dir.join(USAGE_LOG_FILENAME);
        let s_path = self.shadow_dir.join(USAGE_LOG_FILENAME);

        let mut db = self
            .read_sealed::<UsageDatabase>(&p_path)
            .or_else(|_| self.read_sealed::<UsageDatabase>(&s_path))
            .unwrap_or_default();

        ensure_today_record(&mut db, goal_minutes);
        db
    }

    pub fn save_usage(&self, db: &UsageDatabase) -> Result<(), String> {
        let p_path = self.primary_dir.join(USAGE_LOG_FILENAME);
        let s_path = self.shadow_dir.join(USAGE_LOG_FILENAME);
        self.write_sealed(&p_path, db)?;
        let _ = self.write_sealed(&s_path, db);
        Ok(())
    }

    /// Re-verifies that primary vault files weren't deleted/corrupted; restores from shadow if needed.
    pub fn ensure_integrity(&self, live_state: &VaultState) {
        let p_path = self.primary_dir.join(VAULT_STATE_FILENAME);
        let s_path = self.shadow_dir.join(VAULT_STATE_FILENAME);
        if self.read_sealed::<VaultState>(&p_path).is_err() {
            let _ = self.write_sealed(&p_path, live_state);
        }
        if self.read_sealed::<VaultState>(&s_path).is_err() {
            let _ = self.write_sealed(&s_path, live_state);
        }
    }

    fn read_sealed<T: serde::de::DeserializeOwned>(&self, path: &Path) -> Result<T, String> {
        let bytes = fs::read(path).map_err(|e| format!("Read failed {:?}: {}", path, e))?;
        let plain = unseal_bytes(&self.master_key, &bytes)?;
        serde_json::from_slice(&plain).map_err(|e| format!("JSON parse failed: {}", e))
    }

    fn write_sealed<T: serde::Serialize>(&self, path: &Path, val: &T) -> Result<(), String> {
        let plain = serde_json::to_vec(val).map_err(|e| format!("Serialize error: {}", e))?;
        let ctr = NONCE_COUNTER.fetch_add(1, Ordering::Relaxed);
        let sealed = seal_bytes(&self.master_key, generate_nonce(ctr), &plain);
        let tmp = path.with_extension("tmp");
        fs::write(&tmp, &sealed).map_err(|e| format!("Write tmp failed {:?}: {}", tmp, e))?;
        if path.exists() {
            let _ = fs::remove_file(path);
        }
        fs::rename(&tmp, path).map_err(|e| format!("Rename failed {:?}: {}", path, e))
    }
}

fn migrate_vault_state(state: &mut VaultState) -> bool {
    let mut changed = false;
    if state.version < 2 {
        let defaults = VaultState::default();
        for entry in defaults.whitelist {
            if !state
                .whitelist
                .iter()
                .any(|w| w.domain.eq_ignore_ascii_case(&entry.domain))
            {
                state.whitelist.push(entry);
            }
        }
        state.version = 2;
        changed = true;
    }
    if state.version < 3 {
        // Ensure clean default schedule: 5:30-8:30 PM Daily + 2:30-4:30 PM Sat & Sun,
        // removing accidental oversized Extra Revision Blocks while preserving whitelist & blocked apps.
        state.schedule = focusvault_shared::schedule::ScheduleConfig::default();
        state.version = 3;
        changed = true;
    }
    changed
}

pub fn ensure_today_record(db: &mut UsageDatabase, goal_minutes: u32) {
    let now = Local::now();
    let today = now.format("%Y-%m-%d").to_string();
    if !db.days.iter().any(|d| d.date == today) {
        db.days.insert(0, DailyUsageRecord::new_for_date(now, goal_minutes));
        // Retain up to 90 days of daily PC usage logs
        if db.days.len() > 90 {
            db.days.truncate(90);
        }
    } else if let Some(first) = db.days.iter_mut().find(|d| d.date == today) {
        first.goal_minutes = goal_minutes;
    }
}

fn load_or_create_master_key(primary: &Path, shadow: &Path) -> Result<[u8; 32], String> {
    let p_key = primary.join(VAULT_KEY_FILENAME);
    let s_key = shadow.join(VAULT_KEY_FILENAME);

    for candidate in [&p_key, &s_key] {
        if let Ok(bytes) = fs::read(candidate) {
            if bytes.len() == 32 {
                let mut key = [0u8; 32];
                key.copy_from_slice(&bytes);
                // Ensure both copies exist
                if !p_key.exists() {
                    let _ = fs::write(&p_key, key);
                }
                if !s_key.exists() {
                    let _ = fs::write(&s_key, key);
                }
                return Ok(key);
            }
        }
    }

    // Generate 256-bit key from entropy sources (OS time, PID, performance counter)
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    hasher.update(nanos.to_le_bytes());
    hasher.update(std::process::id().to_le_bytes());
    hasher.update(format!("{:?}{:?}", primary, shadow).as_bytes());
    let key: [u8; 32] = hasher.finalize().into();

    fs::write(&p_key, key).map_err(|e| format!("Failed writing key {:?}: {}", p_key, e))?;
    let _ = fs::write(&s_key, key);
    Ok(key)
}

/// Restricts folder ACLs to SYSTEM (Full Control) and Built-in Administrators (Read/Execute only for key proof, no standard user access).
pub fn harden_directory_acl(dir: &Path) -> bool {
    let path_str = match dir.to_str() {
        Some(s) => s,
        None => return false,
    };

    // Strip inherited permissions and grant only SYSTEM:(OI)(CI)F and BUILTIN\Administrators:(OI)(CI)R
    // Plus hide system attribute (+H +S) so casual browsing doesn't reveal it.
    let _ = Command::new("attrib")
        .args(["+H", "+S", path_str])
        .output();

    let status = Command::new("icacls")
        .args([
            path_str,
            "/inheritance:r",
            "/grant:r",
            "*S-1-5-18:(OI)(CI)F",       // NT AUTHORITY\SYSTEM
            "*S-1-5-32-544:(OI)(CI)RX",  // BUILTIN\Administrators (Read/Execute, not casual Delete)
        ])
        .output();

    matches!(status, Ok(out) if out.status.success())
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

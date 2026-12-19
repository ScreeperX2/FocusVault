use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::time::Duration;

use chrono::{Local, TimeZone};
use focusvault_shared::crypto::{hex_encode, hmac_sha256};
use focusvault_shared::ipc::{IpcRequest, IpcResponse, UnlockTargetType};
use focusvault_shared::{
    PIPE_NAME, PRIMARY_VAULT_DIR, SHADOW_VAULT_DIR, USER_PRIMARY_VAULT_DIR, VAULT_KEY_FILENAME,
};

pub fn run_ctl_cli(args: &[String]) -> i32 {
    if args.is_empty() {
        print_help();
        return 1;
    }

    let dev_local = args.iter().any(|a| a == "--dev-local");
    let cmd = args[0].as_str();

    match cmd {
        "status" => {
            cmd_status();
            0
        }
        "request-unlock" => {
            let target_type = parse_target_type(&get_flag(args, "--type").unwrap_or_default());
            let target = get_flag(args, "--target").unwrap_or_default();
            let Some(tt) = target_type else {
                eprintln!("Invalid --type. Expected: app | website | schedule-reset | maintenance");
                return 1;
            };
            if target.trim().is_empty()
                && tt != UnlockTargetType::ScheduleReset
                && tt != UnlockTargetType::ServiceMaintenance
            {
                eprintln!("--target is required for app or website unlock.");
                return 1;
            }
            let Some(proof) = load_admin_proof(dev_local) else {
                return 2;
            };
            match send_ipc(&IpcRequest::RequestUnlock {
                target_type: tt,
                target_value: target,
                vault_key_proof: proof,
            }) {
                Ok(IpcResponse::UnlockPending(p)) => {
                    let ready_dt = Local.timestamp_opt(p.ready_at_epoch, 0).unwrap();
                    let exp_dt = Local.timestamp_opt(p.expires_at_epoch, 0).unwrap();
                    println!("Unlock cooldown initiated.");
                    println!("  Token ID   : {}", p.token_id);
                    println!("  Target     : {:?} -> {}", p.target_type, p.target_value);
                    println!("  Ready At   : {} (15-minute cooldown)", ready_dt.format("%H:%M:%S"));
                    println!("  Expires At : {}", exp_dt.format("%H:%M:%S"));
                    println!(
                        "\nRun after cooldown: AppBlocker.exe ctl commit-unlock --token {}",
                        p.token_id
                    );
                    0
                }
                Ok(IpcResponse::Error { message }) => {
                    eprintln!("Error: {}", message);
                    1
                }
                other => {
                    eprintln!("Unexpected response: {:?}", other);
                    1
                }
            }
        }
        "commit-unlock" => {
            let Some(token) = get_flag(args, "--token") else {
                eprintln!("Missing --token <TOKEN_ID>");
                return 1;
            };
            let Some(proof) = load_admin_proof(dev_local) else {
                return 2;
            };
            match send_ipc(&IpcRequest::CommitUnlock {
                token_id: token,
                vault_key_proof: proof,
            }) {
                Ok(IpcResponse::Ok { message }) => {
                    println!("SUCCESS: {}", message);
                    0
                }
                Ok(IpcResponse::Error { message }) => {
                    eprintln!("REJECTED: {}", message);
                    1
                }
                other => {
                    eprintln!("Unexpected response: {:?}", other);
                    1
                }
            }
        }
        "wait-and-unlock" => {
            let target_type = parse_target_type(&get_flag(args, "--type").unwrap_or_default());
            let target = get_flag(args, "--target").unwrap_or_default();
            let Some(tt) = target_type else {
                eprintln!("Invalid --type. Expected: app | website | schedule-reset | maintenance");
                return 1;
            };
            let Some(proof) = load_admin_proof(dev_local) else {
                return 2;
            };
            let pending = match send_ipc(&IpcRequest::RequestUnlock {
                target_type: tt,
                target_value: target,
                vault_key_proof: proof.clone(),
            }) {
                Ok(IpcResponse::UnlockPending(p)) => p,
                Ok(IpcResponse::Error { message }) => {
                    eprintln!("Error: {}", message);
                    return 1;
                }
                other => {
                    eprintln!("Unexpected response: {:?}", other);
                    return 1;
                }
            };

            println!(
                "Token {} created. Enforcing mandatory 15-minute cooldown...",
                pending.token_id
            );
            loop {
                let now = chrono::Utc::now().timestamp();
                if now >= pending.ready_at_epoch {
                    break;
                }
                let rem = pending.ready_at_epoch - now;
                print!("\rRemaining cooldown: {:02}m {:02}s   ", rem / 60, rem % 60);
                let _ = std::io::stdout().flush();
                std::thread::sleep(Duration::from_secs(1));
            }
            println!("\nCooldown elapsed. Committing unlock...");
            match send_ipc(&IpcRequest::CommitUnlock {
                token_id: pending.token_id,
                vault_key_proof: proof,
            }) {
                Ok(IpcResponse::Ok { message }) => {
                    println!("SUCCESS: {}", message);
                    0
                }
                Ok(IpcResponse::Error { message }) => {
                    eprintln!("REJECTED: {}", message);
                    1
                }
                other => {
                    eprintln!("Unexpected response: {:?}", other);
                    1
                }
            }
        }
        "cancel-unlock" => {
            let Some(token) = get_flag(args, "--token") else {
                eprintln!("Missing --token <TOKEN_ID>");
                return 1;
            };
            match send_ipc(&IpcRequest::CancelUnlock { token_id: token }) {
                Ok(IpcResponse::Ok { message }) => {
                    println!("{}", message);
                    0
                }
                Ok(IpcResponse::Error { message }) => {
                    eprintln!("Error: {}", message);
                    1
                }
                other => {
                    eprintln!("Unexpected response: {:?}", other);
                    1
                }
            }
        }
        _ => {
            print_help();
            1
        }
    }
}

fn cmd_status() {
    match send_ipc(&IpcRequest::GetDashboardState) {
        Ok(IpcResponse::DashboardState(snap)) => {
            println!("=== FocusVault / AppBlocker Daemon Status ===");
            println!(
                "Study Window Active : {}",
                if snap.window_status.is_active {
                    "YES (STRICTLY LOCKED)"
                } else {
                    "NO (Standby)"
                }
            );
            println!("Daemon RAM          : {:.2} MB", snap.telemetry.daemon_ram_mb);
            println!("Whitelist Entries   : {}", snap.whitelist.len());
            println!("Blocked Apps        : {}", snap.blocked_apps.len());
            println!("Pending Unlocks     : {}", snap.pending_unlocks.len());
            let now = chrono::Utc::now().timestamp();
            for u in snap.pending_unlocks {
                let rem = (u.ready_at_epoch - now).max(0);
                println!(
                    "  - [{}] {:?} '{}' | cooldown remaining: {:02}m {:02}s",
                    u.token_id, u.target_type, u.target_value, rem / 60, rem % 60
                );
            }
        }
        Ok(IpcResponse::Error { message }) => eprintln!("Error: {}", message),
        Err(e) => eprintln!("IPC connection failed ({}): {}", PIPE_NAME, e),
        _ => {}
    }
}

fn load_admin_proof(dev_local: bool) -> Option<String> {
    let candidates = if dev_local {
        let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
        vec![
            cwd.join(".fv-dev-vault").join("primary").join(VAULT_KEY_FILENAME),
            cwd.join(".fv-dev-vault").join("shadow").join(VAULT_KEY_FILENAME),
        ]
    } else {
        let local_shadow = std::env::var("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from(r"C:\ProgramData"))
            .join("Microsoft")
            .join("CLR_v4.0")
            .join("{E31A7C04-9B2D-4F81-8E55-1A9D3C7B6F20}")
            .join(VAULT_KEY_FILENAME);
        vec![
            PathBuf::from(PRIMARY_VAULT_DIR).join(VAULT_KEY_FILENAME),
            PathBuf::from(SHADOW_VAULT_DIR).join(VAULT_KEY_FILENAME),
            PathBuf::from(USER_PRIMARY_VAULT_DIR).join(VAULT_KEY_FILENAME),
            local_shadow,
        ]
    };

    for path in &candidates {
        if let Ok(bytes) = fs::read(path) {
            if bytes.len() == 32 {
                let mut key = [0u8; 32];
                key.copy_from_slice(&bytes);
                return Some(hex_encode(&hmac_sha256(&key, b"FV_UNLOCK_AUTH_V1")));
            }
        }
    }

    eprintln!(
        "ACCESS DENIED: Could not read protected vault key from:\n  {}\n  {}\nRun this command from an Elevated Administrator terminal!",
        PRIMARY_VAULT_DIR, SHADOW_VAULT_DIR
    );
    None
}

fn send_ipc(req: &IpcRequest) -> Result<IpcResponse, String> {
    let mut pipe = OpenOptions::new()
        .read(true)
        .write(true)
        .open(PIPE_NAME)
        .map_err(|e| format!("Failed to open {}: {}", PIPE_NAME, e))?;

    let mut payload = serde_json::to_vec(req).map_err(|e| e.to_string())?;
    payload.push(b'\n');
    pipe.write_all(&payload).map_err(|e| e.to_string())?;
    pipe.flush().map_err(|e| e.to_string())?;

    let mut reader = BufReader::new(pipe);
    let mut line = String::new();
    reader.read_line(&mut line).map_err(|e| e.to_string())?;
    serde_json::from_str(line.trim()).map_err(|e| format!("Invalid daemon response: {}", e))
}

fn parse_target_type(s: &str) -> Option<UnlockTargetType> {
    match s.trim().to_ascii_lowercase().as_str() {
        "app" => Some(UnlockTargetType::BlockedApp),
        "website" | "domain" => Some(UnlockTargetType::Website),
        "schedule-reset" | "schedule" => Some(UnlockTargetType::ScheduleReset),
        "maintenance" | "service" => Some(UnlockTargetType::ServiceMaintenance),
        _ => None,
    }
}

fn get_flag(args: &[String], flag: &str) -> Option<String> {
    args.windows(2)
        .find(|w| w[0] == flag)
        .map(|w| w[1].clone())
}

fn print_help() {
    println!(
        "FocusVault / AppBlocker Elevated Control CLI\n\
         Requires Administrator privileges to read the protected vault key.\n\n\
         Commands:\n\
           AppBlocker.exe ctl status\n\
           AppBlocker.exe ctl request-unlock --type <app|website|schedule-reset|maintenance> --target <name>\n\
           AppBlocker.exe ctl commit-unlock  --token <TOKEN_ID>\n\
           AppBlocker.exe ctl wait-and-unlock --type <app|website|schedule-reset|maintenance> --target <name>\n\
           AppBlocker.exe ctl cancel-unlock  --token <TOKEN_ID>\n\n\
         Options:\n\
           --dev-local    Use workspace .fv-dev-vault for local non-service testing"
    );
}

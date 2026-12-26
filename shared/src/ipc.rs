use serde::{Deserialize, Serialize};

use crate::schedule::{ActiveWindowStatus, ScheduleConfig, ScheduleWindow};
use crate::usage::DailyUsageRecord;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhitelistEntry {
    pub domain: String,
    pub category: String,
    pub added_at: String,
    pub locked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BlockedAppEntry {
    pub process_name: String,
    pub display_name: String,
    pub exe_path: Option<String>,
    pub added_at: String,
    pub locked: bool,
    #[serde(default)]
    pub graceful_save: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExamMilestone {
    pub id: String,
    pub subject: String,
    pub date_iso: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum UnlockTargetType {
    Website,
    BlockedApp,
    ScheduleReset,
    ServiceMaintenance,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PendingUnlock {
    pub token_id: String,
    pub target_type: UnlockTargetType,
    pub target_value: String,
    pub requested_at_epoch: i64,
    pub ready_at_epoch: i64,
    pub expires_at_epoch: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TamperHealth {
    pub service_active: bool,
    pub hidden_acl_locked: bool,
    pub watchdog_active: bool,
    pub firewall_enforced: bool,
    pub proxy_enforced: bool,
    pub doh_disabled: bool,
    pub quick_disable_available: bool,
    pub unlock_cooldown_minutes: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DaemonTelemetry {
    pub daemon_ram_mb: f64,
    pub daemon_cpu_pct: f64,
    pub ipc_connected: bool,
    pub running_as_service: bool,
    pub proxy_listen_addr: String,
    pub uptime_secs: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum LockdownTargetKind {
    Website,
    App,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CustomLockdownRule {
    pub id: String,
    pub kind: LockdownTargetKind,
    pub target: String,
    pub display_label: String,
    pub unlock_at_epoch: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum DesktopAlertKind {
    PreStart,
    Started,
    BreakStarted,
    Ended,
    Blocked,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesktopAlertPayload {
    pub seq: u64,
    pub kind: DesktopAlertKind,
    pub badge: String,
    pub title: String,
    pub subtitle: String,
    pub message: String,
    pub auto_close_secs: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RunningProcessInfo {
    pub pid: u32,
    pub name: String,
    pub exe_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DashboardSnapshot {
    pub setup_completed: bool,
    pub schedule: ScheduleConfig,
    pub window_status: ActiveWindowStatus,
    pub whitelist: Vec<WhitelistEntry>,
    pub blocked_apps: Vec<BlockedAppEntry>,
    pub today_usage: DailyUsageRecord,
    pub tamper_health: TamperHealth,
    pub telemetry: DaemonTelemetry,
    pub pending_unlocks: Vec<PendingUnlock>,
    #[serde(default)]
    pub custom_lockdowns: Vec<CustomLockdownRule>,
    #[serde(default)]
    pub latest_alert: Option<DesktopAlertPayload>,
    #[serde(default)]
    pub exam_milestones: Vec<ExamMilestone>,
    #[serde(default)]
    pub parent_pin_enabled: bool,
    #[serde(default)]
    pub dry_run_active: bool,
    #[serde(default)]
    pub dry_run_remaining_secs: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "cmd", content = "payload")]
pub enum IpcRequest {
    GetDashboardState,
    GetRunningProcesses,
    GetUsageHistory,
    AddWhitelistDomain {
        domain: String,
        category: String,
    },
    AddBlockedApp {
        process_name: String,
        display_name: String,
        exe_path: Option<String>,
        #[serde(default)]
        graceful_save: bool,
    },
    RemoveBlockedAppUndo {
        process_name: String,
    },
    SetExamMilestones {
        milestones: Vec<ExamMilestone>,
    },
    SetParentPin {
        pin_hash: Option<String>,
    },
    VerifyParentPin {
        pin_hash: String,
    },
    SetDryRunMinutes {
        minutes: u32,
    },
    UpdateSchedule {
        windows: Vec<ScheduleWindow>,
    },
    CompleteFirstTimeSetup {
        windows: Vec<ScheduleWindow>,
        whitelist_domains: Vec<String>,
    },
    AddCustomLockdown {
        kind: LockdownTargetKind,
        target: String,
        display_label: String,
        unlock_at_epoch: i64,
    },
    RemoveExpiredLockdown {
        id: String,
    },
    /// Elevated CLI-only unlock initiation (requires secret key proof from protected vault path)
    RequestUnlock {
        target_type: UnlockTargetType,
        target_value: String,
        vault_key_proof: String,
    },
    /// Elevated CLI-only unlock execution after 15-minute cooldown expires
    CommitUnlock {
        token_id: String,
        vault_key_proof: String,
    },
    CancelUnlock {
        token_id: String,
    },
    RegisterUiPid {
        pid: u32,
    },
    UiGracefulClose {
        pid: u32,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "status", content = "data")]
pub enum IpcResponse {
    DashboardState(DashboardSnapshot),
    RunningProcesses(Vec<RunningProcessInfo>),
    UsageHistory(Vec<DailyUsageRecord>),
    UnlockPending(PendingUnlock),
    Ok { message: String },
    Error { message: String },
}

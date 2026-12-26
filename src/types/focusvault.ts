export type NavTab = "dashboard" | "schedule" | "blocked" | "lockdown" | "audio" | "engine";

export interface ExamMilestone {
  id: string;
  subject: string;
  date_iso: string;
}

export interface ScheduleWindow {
  id: string;
  label: string;
  start_minute: number;
  end_minute: number;
  enabled: boolean;
  days: number[];
}

export interface ScheduleConfig {
  windows: ScheduleWindow[];
  min_daily_minutes: number;
}

export interface ActiveWindowStatus {
  is_active: boolean;
  active_window: ScheduleWindow | null;
  remaining_seconds: number;
  seconds_until_next: number;
  next_window: ScheduleWindow | null;
  total_scheduled_minutes: number;
}

export interface WhitelistEntry {
  domain: string;
  category: string;
  added_at: string;
  locked: boolean;
  graceful_save?: boolean;
}

export interface BlockedAppEntry {
  process_name: string;
  display_name: string;
  exe_path: string | null;
  added_at: string;
  locked: boolean;
  graceful_save?: boolean;
}

export interface TimelineBucket {
  label: string;
  minute_of_day: number;
  focus_score: number;
  active_seconds: number;
  allowed_hits: number;
  blocked_hits: number;
}

export interface AppUsageStat {
  process_name: string;
  active_secs: number;
  last_seen: string;
  times_blocked: number;
}

export type MonitorEventKind = "AllowedSite" | "DroppedSite" | "BlockedApp" | "SystemLock";

export interface MonitorEvent {
  timestamp: string;
  target: string;
  kind: MonitorEventKind;
  rule_status: string;
  state_badge: string;
}

export interface DailyUsageRecord {
  date: string;
  session_id: string;
  first_seen_at: string;
  last_seen_at: string;
  total_pc_active_secs: number;
  study_window_completed_secs: number;
  goal_minutes: number;
  blocked_app_events: number;
  blocked_site_events: number;
  allowed_site_requests: number;
  timeline_buckets: TimelineBucket[];
  app_usage: AppUsageStat[];
  recent_events: MonitorEvent[];
}

export interface TamperHealth {
  service_active: boolean;
  hidden_acl_locked: boolean;
  watchdog_active: boolean;
  firewall_enforced: boolean;
  proxy_enforced: boolean;
  doh_disabled: boolean;
  quick_disable_available: boolean;
  unlock_cooldown_minutes: number;
}

export interface DaemonTelemetry {
  daemon_ram_mb: number;
  daemon_cpu_pct: number;
  ipc_connected: boolean;
  running_as_service: boolean;
  proxy_listen_addr: string;
  uptime_secs: number;
}

export interface PendingUnlock {
  token_id: string;
  target_type: "Website" | "BlockedApp" | "ScheduleReset" | "ServiceMaintenance";
  target_value: string;
  requested_at_epoch: number;
  ready_at_epoch: number;
  expires_at_epoch: number;
}

export interface RunningProcessInfo {
  pid: number;
  name: string;
  exe_path: string | null;
}

export type LockdownTargetKind = "Website" | "App";

export interface CustomLockdownRule {
  id: string;
  kind: LockdownTargetKind;
  target: string;
  display_label: string;
  unlock_at_epoch: number;
  created_at: string;
}

export type DesktopAlertKind =
  | "PreStart"
  | "Started"
  | "BreakStarted"
  | "Ended"
  | "Blocked";

export interface DesktopAlertPayload {
  seq: number;
  kind: DesktopAlertKind;
  badge: string;
  title: string;
  subtitle: string;
  message: string;
  auto_close_secs: number;
}

export interface DashboardSnapshot {
  setup_completed: boolean;
  schedule: ScheduleConfig;
  window_status: ActiveWindowStatus;
  whitelist: WhitelistEntry[];
  blocked_apps: BlockedAppEntry[];
  today_usage: DailyUsageRecord;
  tamper_health: TamperHealth;
  telemetry: DaemonTelemetry;
  pending_unlocks: PendingUnlock[];
  custom_lockdowns?: CustomLockdownRule[];
  latest_alert?: DesktopAlertPayload | null;
  exam_milestones?: ExamMilestone[];
  parent_pin_enabled?: boolean;
  dry_run_active?: boolean;
  dry_run_remaining_secs?: number;
}

export function formatMinutes12h(minuteOfDay: number): string {
  const h24 = Math.floor(minuteOfDay / 60) % 24;
  const m = minuteOfDay % 60;
  const ampm = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${ampm}`;
}

export function formatMinutesWindow(startMin: number, endMin: number): string {
  const sH24 = Math.floor(startMin / 60);
  const sM = startMin % 60;
  const sH12 = sH24 % 12 === 0 ? 12 : sH24 % 12;
  const eH24 = Math.floor(endMin / 60);
  const eM = endMin % 60;
  const eH12 = eH24 % 12 === 0 ? 12 : eH24 % 12;
  const eAmPm = eH24 >= 12 ? "PM" : "AM";
  return `${sH12}:${String(sM).padStart(2, "0")} – ${eH12}:${String(eM).padStart(2, "0")} ${eAmPm}`;
}

export function formatHMS(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatDurationHuman(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m`;
}

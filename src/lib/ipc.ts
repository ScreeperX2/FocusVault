import { SUPPORT_URL } from "./constants";
import {
  DashboardSnapshot,
  DailyUsageRecord,
  DesktopAlertPayload,
  ExamMilestone,
  LockdownTargetKind,
  RunningProcessInfo,
  ScheduleWindow,
} from "../types/focusvault";

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export async function minimizeWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  await tauriInvoke<void>("hide_to_tray");
}

export async function toggleMaximizeWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().toggleMaximize();
}

export async function showMainWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  await tauriInvoke<void>("show_main_window");
}

export async function closeWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  await tauriInvoke<void>("hide_to_tray");
}

export async function installSystemService(): Promise<string> {
  if (!isTauriRuntime()) return "Not running inside Tauri.";
  return tauriInvoke<string>("install_system_service");
}

export async function getAutostartEnabled(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return tauriInvoke<boolean>("get_autostart_enabled");
}

export async function setAutostartEnabled(enabled: boolean): Promise<boolean> {
  if (!isTauriRuntime()) return enabled;
  return tauriInvoke<boolean>("set_autostart_enabled", { enabled });
}

export async function fetchDashboardState(): Promise<{
  snapshot: DashboardSnapshot;
  connected: boolean;
  error?: string;
}> {
  if (isTauriRuntime()) {
    try {
      const snapshot = await tauriInvoke<DashboardSnapshot>("get_dashboard_state");
      return { snapshot, connected: true };
    } catch (err) {
      return {
        snapshot: createStandbyFallback(),
        connected: false,
        error: String(err),
      };
    }
  }
  return {
    snapshot: createStandbyFallback(),
    connected: false,
    error: "Running in browser preview mode (Tauri IPC inactive)",
  };
}

export async function fetchRunningProcesses(): Promise<RunningProcessInfo[]> {
  if (!isTauriRuntime()) {
    return [
      { pid: 4120, name: "chrome.exe", exe_path: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" },
      { pid: 8324, name: "discord.exe", exe_path: "C:\\Users\\Student\\AppData\\Local\\Discord\\app\\Discord.exe" },
      { pid: 9912, name: "Steam.exe", exe_path: "C:\\Program Files (x86)\\Steam\\Steam.exe" },
      { pid: 12044, name: "Code.exe", exe_path: "C:\\Program Files\\Microsoft VS Code\\Code.exe" },
    ];
  }
  return tauriInvoke<RunningProcessInfo[]>("get_running_processes");
}

export async function fetchUsageHistory(): Promise<DailyUsageRecord[]> {
  if (!isTauriRuntime()) {
    return [createStandbyFallback().today_usage];
  }
  return tauriInvoke<DailyUsageRecord[]>("get_usage_history");
}

export async function addWhitelistDomain(domain: string, category: string): Promise<string> {
  return tauriInvoke<string>("add_whitelist_domain", { domain, category });
}

export async function addBlockedApp(
  processName: string,
  displayName: string,
  exePath: string | null,
  gracefulSave = false
): Promise<string> {
  return tauriInvoke<string>("add_blocked_app", {
    processName,
    displayName,
    exePath,
    gracefulSave,
  });
}

export async function removeBlockedAppUndo(processName: string): Promise<string> {
  return tauriInvoke<string>("remove_blocked_app_undo", { processName });
}

export async function setExamMilestones(milestones: ExamMilestone[]): Promise<string> {
  return tauriInvoke<string>("set_exam_milestones", { milestones });
}

export async function setParentPin(pinHash: string | null): Promise<string> {
  return tauriInvoke<string>("set_parent_pin", { pinHash });
}

export async function verifyParentPin(pinHash: string): Promise<string> {
  return tauriInvoke<string>("verify_parent_pin", { pinHash });
}

export async function setDryRunMinutes(minutes: number): Promise<string> {
  return tauriInvoke<string>("set_dry_run_minutes", { minutes });
}

export async function updateSchedule(windows: ScheduleWindow[]): Promise<string> {
  return tauriInvoke<string>("update_schedule", { windows });
}

export async function addCustomLockdown(
  kind: LockdownTargetKind,
  target: string,
  displayLabel: string,
  unlockAtEpoch: number
): Promise<string> {
  return tauriInvoke<string>("add_custom_lockdown", {
    kind,
    target,
    displayLabel,
    unlockAtEpoch,
  });
}

export async function removeExpiredLockdown(id: string): Promise<string> {
  return tauriInvoke<string>("remove_expired_lockdown", { id });
}

export async function showDesktopToast(alert: DesktopAlertPayload): Promise<void> {
  if (!isTauriRuntime()) return;
  await tauriInvoke<void>("show_desktop_toast", { alert });
}

export async function completeFirstTimeSetup(
  windows: ScheduleWindow[],
  whitelistDomains: string[],
  enableAutostart: boolean
): Promise<string> {
  return tauriInvoke<string>("complete_first_time_setup", {
    windows,
    whitelistDomains,
    enableAutostart,
  });
}

export async function openSupportLink(): Promise<void> {
  if (isTauriRuntime()) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(SUPPORT_URL);
    return;
  }
  window.open(SUPPORT_URL, "_blank", "noopener,noreferrer");
}

export async function browseExeFile(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return tauriInvoke<string | null>("browse_exe_file");
}

function createStandbyFallback(): DashboardSnapshot {
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const curMin = now.getHours() * 60 + now.getMinutes();
  const startMin = 17 * 60 + 30;
  const endMin = 20 * 60 + 30;
  const isActive = curMin >= startMin && curMin < endMin;
  const curTotal = curMin * 60 + now.getSeconds();
  const remaining = isActive ? Math.max(0, endMin * 60 - curTotal) : 0;
  const untilNext = isActive
    ? 0
    : startMin * 60 > curTotal
      ? startMin * 60 - curTotal
      : 86400 - curTotal + startMin * 60;

  const todayJs = now.getDay(); // 0=Sun..6=Sat
  const todayMon0 = todayJs === 0 ? 6 : todayJs - 1;
  const isWeekend = todayMon0 === 5 || todayMon0 === 6;

  return {
    setup_completed: true,
    schedule: {
      windows: [
        {
          id: "primary-board-session",
          label: "Evening Board Exam Focus",
          start_minute: startMin,
          end_minute: endMin,
          enabled: true,
          days: [0, 1, 2, 3, 4, 5, 6],
        },
        {
          id: "weekend-afternoon-batch",
          label: "Weekend Extra Batch",
          start_minute: 14 * 60 + 30,
          end_minute: 16 * 60 + 30,
          enabled: true,
          days: [5, 6],
        },
      ],
      min_daily_minutes: 180,
    },
    window_status: {
      is_active: isActive,
      active_window: isActive
        ? {
            id: "primary-board-session",
            label: "Evening Board Exam Focus",
            start_minute: startMin,
            end_minute: endMin,
            enabled: true,
            days: [0, 1, 2, 3, 4, 5, 6],
          }
        : null,
      remaining_seconds: remaining,
      seconds_until_next: untilNext,
      next_window: isActive
        ? null
        : {
            id: "primary-board-session",
            label: "Evening Board Exam Focus",
            start_minute: startMin,
            end_minute: endMin,
            enabled: true,
            days: [0, 1, 2, 3, 4, 5, 6],
          },
      total_scheduled_minutes: isWeekend ? 300 : 180,
    },
    whitelist: [
      { domain: "vedantu.com", category: "Video & Auth", added_at: todayStr, locked: true },
      { domain: "www.vedantu.com", category: "Lecture Portal", added_at: todayStr, locked: true },
      { domain: "*.vedantu.com", category: "CDN & Live Class", added_at: todayStr, locked: true },
      { domain: "*.vdnt.in", category: "Vedantu Media Assets", added_at: todayStr, locked: true },
    ],
    blocked_apps: [
      {
        process_name: "discord.exe",
        display_name: "Discord",
        exe_path: null,
        added_at: todayStr,
        locked: true,
      },
    ],
    today_usage: {
      date: todayStr,
      session_id: `FV-${todayStr}`,
      first_seen_at: "08:00:00",
      last_seen_at: now.toTimeString().slice(0, 8),
      total_pc_active_secs: 0,
      study_window_completed_secs: 0,
      goal_minutes: 180,
      blocked_app_events: 0,
      blocked_site_events: 0,
      allowed_site_requests: 0,
      timeline_buckets: [
        { label: "17:30", minute_of_day: 1050, focus_score: 0, active_seconds: 0, allowed_hits: 0, blocked_hits: 0 },
        { label: "18:00", minute_of_day: 1080, focus_score: 0, active_seconds: 0, allowed_hits: 0, blocked_hits: 0 },
        { label: "18:30", minute_of_day: 1110, focus_score: 0, active_seconds: 0, allowed_hits: 0, blocked_hits: 0 },
        { label: "19:00", minute_of_day: 1140, focus_score: 0, active_seconds: 0, allowed_hits: 0, blocked_hits: 0 },
        { label: "19:30", minute_of_day: 1170, focus_score: 0, active_seconds: 0, allowed_hits: 0, blocked_hits: 0 },
        { label: "20:00", minute_of_day: 1200, focus_score: 0, active_seconds: 0, allowed_hits: 0, blocked_hits: 0 },
        { label: "20:30", minute_of_day: 1230, focus_score: 0, active_seconds: 0, allowed_hits: 0, blocked_hits: 0 },
      ],
      app_usage: [],
      recent_events: [],
    },
    tamper_health: {
      service_active: false,
      hidden_acl_locked: false,
      watchdog_active: false,
      firewall_enforced: false,
      proxy_enforced: false,
      doh_disabled: false,
      quick_disable_available: false,
      unlock_cooldown_minutes: 15,
    },
    telemetry: {
      daemon_ram_mb: 0,
      daemon_cpu_pct: 0,
      ipc_connected: false,
      running_as_service: false,
      proxy_listen_addr: "127.0.0.1:18492",
      uptime_secs: 0,
    },
    pending_unlocks: [],
    custom_lockdowns: [],
    latest_alert: null,
  };
}

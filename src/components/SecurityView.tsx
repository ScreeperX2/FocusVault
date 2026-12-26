import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Coffee,
  Cpu,
  ExternalLink,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Zap,
} from "lucide-react";
import {
  getAutostartEnabled,
  installSystemService,
  openSupportLink,
  setAutostartEnabled,
} from "../lib/ipc";
import { DashboardSnapshot, formatDurationHuman } from "../types/focusvault";

interface SecurityViewProps {
  snapshot: DashboardSnapshot;
  onCheckUpdates: () => Promise<void>;
  checkingUpdates: boolean;
  updateStatusMsg: string | null;
}

export const SecurityView: React.FC<SecurityViewProps> = ({
  snapshot,
  onCheckUpdates,
  checkingUpdates,
  updateStatusMsg,
}) => {
  const { tamper_health, telemetry, window_status } = snapshot;
  const [uacStatus, setUacStatus] = useState<string | null>(null);
  const [autostartOn, setAutostartOn] = useState(false);
  const [autostartMsg, setAutostartMsg] = useState<string | null>(null);

  useEffect(() => {
    void getAutostartEnabled()
      .then(setAutostartOn)
      .catch(() => {});
  }, []);

  const handleToggleAutostart = async () => {
    setAutostartMsg(null);
    try {
      const next = await setAutostartEnabled(!autostartOn);
      setAutostartOn(next);
      setAutostartMsg(
        next
          ? "Auto-start enabled: FocusVault will start silently in the Windows System Tray at login."
          : "Auto-start disabled."
      );
    } catch (err) {
      setAutostartMsg(String(err));
    }
  };

  const handleInstallService = async () => {
    try {
      const msg = await installSystemService();
      setUacStatus(msg);
    } catch (err) {
      setUacStatus(String(err));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">
            System &amp; Security
          </h1>
          <p className="text-xs text-stone-400">
            Engine telemetry, startup tray behavior, updates, and anti-tamper protections
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={checkingUpdates}
            onClick={() => void onCheckUpdates()}
            className="px-3.5 py-2 rounded-xl text-xs font-medium text-stone-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 flex items-center gap-1.5 transition disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-amber-300 ${checkingUpdates ? "animate-spin" : ""}`}
            />
            {checkingUpdates ? "Checking..." : "Check for Updates"}
          </button>

          {telemetry.ipc_connected && !telemetry.running_as_service && (
            <button
              type="button"
              onClick={() => void handleInstallService()}
              className="px-4 py-2 rounded-xl text-xs font-bold text-[#0b0a08] bg-gradient-to-r from-amber-300 via-amber-400 to-orange-500 hover:from-amber-200 hover:to-orange-400 shadow-[0_0_20px_-4px_rgba(245,158,11,0.45)] flex items-center gap-1.5 transition"
            >
              <ShieldCheck className="w-4 h-4" />
              Harden as LocalSystem Service (UAC)
            </button>
          )}
        </div>
      </div>

      {updateStatusMsg && (
        <div className="glass-panel rounded-xl px-4 py-2.5 text-xs text-amber-200 border-amber-400/35">
          {updateStatusMsg}
        </div>
      )}

      {uacStatus && (
        <div className="glass-panel rounded-xl px-4 py-2.5 text-xs text-amber-200 border-amber-400/35">
          {uacStatus}
        </div>
      )}

      {/* Windows Login Silent Tray Auto-Start Toggle */}
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-white">
            Start Silently in Windows System Tray at Login
          </div>
          <div className="text-xs text-stone-400 mt-0.5">
            Launches automatically with <code className="text-amber-300">--tray</code> so no main window flashes on startup.
            {window_status.is_active && " (Locked while study session is active)"}
          </div>
          {autostartMsg && (
            <div className="text-[11px] text-amber-300 mt-1">{autostartMsg}</div>
          )}
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={autostartOn}
          onClick={() => void handleToggleAutostart()}
          className={`relative w-12 h-6 rounded-full transition-colors border ${
            autostartOn
              ? "bg-amber-500/85 border-amber-300/60"
              : "bg-stone-900 border-white/15"
          }`}
        >
          <span
            className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${
              autostartOn ? "translate-x-6" : "translate-x-1"
            }`}
          />
        </button>
      </div>

      {/* Moved Engine Telemetry KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-semibold tracking-[0.12em] text-stone-400 uppercase">
              Whitelist Mode
            </div>
            <div className="mt-1 text-2xl font-bold text-white">STRICT</div>
            <div className="mt-0.5 text-[11px] text-stone-400">
              All non-whitelisted sites dropped
            </div>
          </div>
          <div className="w-9 h-9 rounded-full border border-amber-400/35 bg-amber-400/10 flex items-center justify-center text-amber-300">
            <CheckCircle2 className="w-4 h-4" />
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-semibold tracking-[0.12em] text-stone-400 uppercase">
              Daemon RAM
            </div>
            <div className="mt-1 text-2xl font-bold text-white tabular-nums">
              {telemetry.ipc_connected
                ? `${telemetry.daemon_ram_mb.toFixed(1)} MB`
                : "— MB"}
            </div>
            <div className="mt-0.5 text-[11px] text-stone-400 tabular-nums">
              Idle CPU ~{telemetry.daemon_cpu_pct.toFixed(1)}% · Uptime{" "}
              {formatDurationHuman(telemetry.uptime_secs)}
            </div>
          </div>
          <div className="w-9 h-9 rounded-full border border-amber-400/35 bg-amber-400/10 flex items-center justify-center text-amber-300">
            <Zap className="w-4 h-4" />
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-semibold tracking-[0.12em] text-stone-400 uppercase">
              Local Proxy Filter
            </div>
            <div className="mt-1 text-lg font-bold text-white font-mono">
              {telemetry.proxy_listen_addr}
            </div>
            <div className="mt-0.5 text-[11px] text-stone-400">
              {tamper_health.proxy_enforced ? "Enforcing study lock" : "Standby ready"}
            </div>
          </div>
          <div className="w-9 h-9 rounded-full border border-amber-400/35 bg-amber-400/10 flex items-center justify-center text-amber-300">
            <Cpu className="w-4 h-4" />
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-semibold tracking-[0.12em] text-stone-400 uppercase">
              Service Mode
            </div>
            <div className="mt-1 text-lg font-bold text-white">
              {telemetry.running_as_service ? "LocalSystem" : "User Guard"}
            </div>
            <div className="mt-0.5 text-[11px] text-stone-400">
              100% Offline Local Engine
            </div>
          </div>
          <div className="w-9 h-9 rounded-full border border-orange-400/35 bg-orange-400/10 flex items-center justify-center text-orange-300">
            <Lock className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Moved Tamper Protection Details */}
      <div className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Tamper Protection</h2>
          <ShieldAlert className="w-4 h-4 text-amber-300" />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <div className="flex justify-between text-[10px] font-semibold tracking-wider text-stone-300 uppercase mb-1.5">
              <span>Windows Service</span>
              <span className="text-amber-300">
                {telemetry.running_as_service ? "HARDENED" : "USER GUARD"}
              </span>
            </div>
            <div className="h-2 rounded-full bg-stone-900 overflow-hidden">
              <div
                className={`h-full rounded-full bg-gradient-to-r from-amber-300 to-orange-500 ${
                  telemetry.running_as_service ? "w-full" : "w-2/3"
                }`}
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between text-[10px] font-semibold tracking-wider text-stone-300 uppercase mb-1.5">
              <span>Hidden Config ACL</span>
              <span className="text-amber-300">
                {tamper_health.hidden_acl_locked ? "SYSTEM LOCK" : "HMAC SEALED"}
              </span>
            </div>
            <div className="h-2 rounded-full bg-stone-900 overflow-hidden">
              <div
                className={`h-full rounded-full bg-gradient-to-r from-amber-400 to-amber-500 ${
                  tamper_health.hidden_acl_locked ? "w-full" : "w-3/4"
                }`}
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between text-[10px] font-semibold tracking-wider text-stone-300 uppercase mb-1.5">
              <span>Watchdog Guard</span>
              <span className="text-orange-300">
                {tamper_health.watchdog_active ? "ARMED" : "STANDBY"}
              </span>
            </div>
            <div className="h-2 rounded-full bg-stone-900 overflow-hidden">
              <div
                className={`h-full rounded-full bg-gradient-to-r from-amber-300 via-orange-500 to-rose-500 ${
                  tamper_health.watchdog_active ? "w-11/12" : "w-1/3"
                }`}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-white/5">
          <span className="px-3 py-1 rounded-lg bg-stone-950/85 border border-white/10 text-xs text-stone-300">
            Quick Disable: <strong className="text-white">NONE</strong>
          </span>
          <span className="px-3 py-1 rounded-lg bg-stone-950/85 border border-white/10 text-xs text-stone-300 tabular-nums">
            Unlock Cooldown:{" "}
            <strong className="text-white">
              {tamper_health.unlock_cooldown_minutes} min
            </strong>
          </span>
          <span className="px-3 py-1 rounded-lg bg-stone-950/85 border border-white/10 text-xs text-stone-300">
            Firewall / WFP:{" "}
            <strong className="text-white">
              {tamper_health.firewall_enforced ? "Active" : "Standby"}
            </strong>
          </span>
          <span className="px-3 py-1 rounded-lg bg-stone-950/85 border border-white/10 text-xs text-stone-300">
            DoH Override:{" "}
            <strong className="text-white">
              {tamper_health.doh_disabled ? "Locked Off" : "Standby"}
            </strong>
          </span>
        </div>
      </div>

      <div className="glass-panel-subtle rounded-2xl p-4 flex items-start gap-3">
        <Terminal className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
        <div className="text-[11px] text-stone-400 leading-relaxed">
          <strong className="text-stone-200">Schedule &amp; Anti-End-Task Policy:</strong>{" "}
          Custom schedules can only be deleted{" "}
          <strong className="text-stone-200">after the session has ended</strong>, and all
          blocked apps &amp; websites return automatically once a lock finishes. FocusVault
          stays hidden in the system tray and respawns if killed in Task Manager. To remove
          a locked rule outside study hours via CLI, run as{" "}
          <strong className="text-stone-200">Administrator</strong>:{" "}
          <code className="px-1.5 py-0.5 rounded bg-stone-950 text-amber-300 font-mono">
            AppBlocker.exe ctl wait-and-unlock --type app --target discord.exe
          </code>
        </div>
      </div>

      {/* Support / Buy Me a Coffee About Footer */}
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 border border-amber-400/20">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300">
            <Coffee className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-semibold text-white">
              FocusVault by Screeper
            </div>
            <div className="text-xs text-slate-400">
              Free, open-source &amp; 100% offline. Enjoying distraction-free study sessions?
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void openSupportLink()}
          className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-950 bg-gradient-to-r from-amber-300 to-yellow-400 hover:from-amber-200 hover:to-yellow-300 shadow-[0_0_18px_-4px_rgba(251,191,36,0.5)] flex items-center gap-1.5 transition"
        >
          <Coffee className="w-3.5 h-3.5" />
          <span>Support / Buy Me a Coffee</span>
          <ExternalLink className="w-3 h-3 opacity-75" />
        </button>
      </div>
    </div>
  );
};

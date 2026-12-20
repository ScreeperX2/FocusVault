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
          <p className="text-xs text-slate-400">
            Engine telemetry, startup tray behavior, updates, and anti-tamper protections
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={checkingUpdates}
            onClick={() => void onCheckUpdates()}
            className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 flex items-center gap-1.5 transition disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-cyan-300 ${checkingUpdates ? "animate-spin" : ""}`}
            />
            {checkingUpdates ? "Checking..." : "Check for Updates"}
          </button>

          {telemetry.ipc_connected && !telemetry.running_as_service && (
            <button
              type="button"
              onClick={() => void handleInstallService()}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 shadow-[0_0_20px_-4px_rgba(56,189,248,0.45)] flex items-center gap-1.5 transition"
            >
              <ShieldCheck className="w-4 h-4" />
              Harden as LocalSystem Service (UAC)
            </button>
          )}
        </div>
      </div>

      {updateStatusMsg && (
        <div className="glass-panel rounded-xl px-4 py-2.5 text-xs text-cyan-200 border-cyan-400/35">
          {updateStatusMsg}
        </div>
      )}

      {uacStatus && (
        <div className="glass-panel rounded-xl px-4 py-2.5 text-xs text-cyan-200 border-cyan-400/35">
          {uacStatus}
        </div>
      )}

      {/* Windows Login Silent Tray Auto-Start Toggle */}
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-white">
            Start Silently in Windows System Tray at Login
          </div>
          <div className="text-xs text-slate-400 mt-0.5">
            Launches automatically with <code className="text-cyan-300">--tray</code> so no main window flashes on startup.
            {window_status.is_active && " (Locked while study session is active)"}
          </div>
          {autostartMsg && (
            <div className="text-[11px] text-cyan-300 mt-1">{autostartMsg}</div>
          )}
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={autostartOn}
          onClick={() => void handleToggleAutostart()}
          className={`relative w-12 h-6 rounded-full transition-colors border ${
            autostartOn
              ? "bg-cyan-500/80 border-cyan-300/60"
              : "bg-slate-800 border-white/15"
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
            <div className="text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
              Whitelist Mode
            </div>
            <div className="mt-1 text-2xl font-bold text-white">STRICT</div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              All non-whitelisted sites dropped
            </div>
          </div>
          <div className="w-9 h-9 rounded-full border border-cyan-400/35 bg-cyan-400/10 flex items-center justify-center text-cyan-300">
            <CheckCircle2 className="w-4 h-4" />
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
              Daemon RAM
            </div>
            <div className="mt-1 text-2xl font-bold text-white tabular-nums">
              {telemetry.ipc_connected
                ? `${telemetry.daemon_ram_mb.toFixed(1)} MB`
                : "— MB"}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
              Idle CPU ~{telemetry.daemon_cpu_pct.toFixed(1)}% · Uptime{" "}
              {formatDurationHuman(telemetry.uptime_secs)}
            </div>
          </div>
          <div className="w-9 h-9 rounded-full border border-cyan-400/35 bg-cyan-400/10 flex items-center justify-center text-cyan-300">
            <Zap className="w-4 h-4" />
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
              Local Proxy Filter
            </div>
            <div className="mt-1 text-lg font-bold text-white font-mono">
              {telemetry.proxy_listen_addr}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              {tamper_health.proxy_enforced ? "Enforcing study lock" : "Standby ready"}
            </div>
          </div>
          <div className="w-9 h-9 rounded-full border border-cyan-400/35 bg-cyan-400/10 flex items-center justify-center text-cyan-300">
            <Cpu className="w-4 h-4" />
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
              Service Mode
            </div>
            <div className="mt-1 text-lg font-bold text-white">
              {telemetry.running_as_service ? "LocalSystem" : "User Guard"}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              100% Offline Local Engine
            </div>
          </div>
          <div className="w-9 h-9 rounded-full border border-fuchsia-400/35 bg-fuchsia-400/10 flex items-center justify-center text-fuchsia-300">
            <Lock className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Moved Tamper Protection Details */}
      <div className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Tamper Protection</h2>
          <ShieldAlert className="w-4 h-4 text-cyan-300" />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <div className="flex justify-between text-[10px] font-semibold tracking-wider text-slate-300 uppercase mb-1.5">
              <span>Windows Service</span>
              <span className="text-cyan-300">
                {telemetry.running_as_service ? "HARDENED" : "USER GUARD"}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-800/90 overflow-hidden">
              <div
                className={`h-full rounded-full bg-gradient-to-r from-cyan-400 to-blue-500 ${
                  telemetry.running_as_service ? "w-full" : "w-2/3"
                }`}
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between text-[10px] font-semibold tracking-wider text-slate-300 uppercase mb-1.5">
              <span>Hidden Config ACL</span>
              <span className="text-cyan-300">
                {tamper_health.hidden_acl_locked ? "SYSTEM LOCK" : "HMAC SEALED"}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-800/90 overflow-hidden">
              <div
                className={`h-full rounded-full bg-gradient-to-r from-teal-400 to-cyan-400 ${
                  tamper_health.hidden_acl_locked ? "w-full" : "w-3/4"
                }`}
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between text-[10px] font-semibold tracking-wider text-slate-300 uppercase mb-1.5">
              <span>Watchdog Guard</span>
              <span className="text-violet-300">
                {tamper_health.watchdog_active ? "ARMED" : "STANDBY"}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-800/90 overflow-hidden">
              <div
                className={`h-full rounded-full bg-gradient-to-r from-cyan-400 via-violet-500 to-fuchsia-500 ${
                  tamper_health.watchdog_active ? "w-11/12" : "w-1/3"
                }`}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-white/5">
          <span className="px-3 py-1 rounded-lg bg-slate-900/80 border border-white/10 text-xs text-slate-300">
            Quick Disable: <strong className="text-white">NONE</strong>
          </span>
          <span className="px-3 py-1 rounded-lg bg-slate-900/80 border border-white/10 text-xs text-slate-300 tabular-nums">
            Unlock Cooldown:{" "}
            <strong className="text-white">
              {tamper_health.unlock_cooldown_minutes} min
            </strong>
          </span>
          <span className="px-3 py-1 rounded-lg bg-slate-900/80 border border-white/10 text-xs text-slate-300">
            Firewall / WFP:{" "}
            <strong className="text-white">
              {tamper_health.firewall_enforced ? "Active" : "Standby"}
            </strong>
          </span>
          <span className="px-3 py-1 rounded-lg bg-slate-900/80 border border-white/10 text-xs text-slate-300">
            DoH Override:{" "}
            <strong className="text-white">
              {tamper_health.doh_disabled ? "Locked Off" : "Standby"}
            </strong>
          </span>
        </div>
      </div>

      <div className="glass-panel-subtle rounded-2xl p-4 flex items-start gap-3">
        <Terminal className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" />
        <div className="text-[11px] text-slate-400 leading-relaxed">
          <strong className="text-slate-200">Tray &amp; Anti-End-Task Protection:</strong>{" "}
          FocusVault stays hidden from the Windows taskbar and runs in the system
          tray. If force-terminated in Task Manager, the background watchdog
          reopens it automatically. To remove a locked rule outside study hours,
          run in an Administrator prompt:{" "}
          <code className="px-1.5 py-0.5 rounded bg-slate-900 text-cyan-300 font-mono">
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

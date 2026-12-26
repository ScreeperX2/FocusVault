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
  setDryRunMinutes,
  setParentPin,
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
  const [pinInput, setPinInput] = useState("");
  const [pinMsg, setPinMsg] = useState<string | null>(null);

  const hashPin = async (raw: string): Promise<string> => {
    const enc = new TextEncoder().encode(`fv-pin-v1:${raw}`);
    const buf = await crypto.subtle.digest("SHA-256", enc);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  };

  const handleSavePin = async () => {
    const cleaned = pinInput.trim();
    if (!/^\d{4,6}$/.test(cleaned)) {
      setPinMsg("Enter a 4 to 6 digit numeric PIN.");
      return;
    }
    try {
      const h = await hashPin(cleaned);
      const msg = await setParentPin(h);
      setPinInput("");
      setPinMsg(msg);
    } catch (err) {
      setPinMsg(String(err));
    }
  };

  const handleClearPin = async () => {
    try {
      const msg = await setParentPin(null);
      setPinMsg(msg);
    } catch (err) {
      setPinMsg(String(err));
    }
  };

  const handleExportRecoverySheet = () => {
    const now = new Date().toLocaleString();
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>FocusVault Emergency Recovery Sheet</title>
<style>body{font-family:Segoe UI,sans-serif;max-width:680px;margin:40px auto;color:#111;line-height:1.6}
h1{border-bottom:2px solid #f59e0b;padding-bottom:8px}.box{background:#f9fafb;border:1px solid #d1d5db;padding:16px;border-radius:10px;margin:16px 0}
code{background:#111;color:#fbbf24;padding:2px 6px;border-radius:4px}</style></head>
<body><h1>FocusVault — Emergency Recovery Sheet</h1>
<p>Generated: <strong>${now}</strong></p>
<div class="box"><h3>Legitimate Uninstall / Reset Outside Study Hours</h3>
<p>Open an elevated <strong>Administrator</strong> terminal and run:</p>
<p><code>AppBlocker.exe ctl wait-and-unlock --type app --target &lt;app.exe&gt;</code></p>
<p>Wait for the 15-minute anti-impulse cooldown, then confirm removal.</p></div>
<div class="box"><h3>Windows Safe Mode</h3>
<p>FocusVault never deletes Windows files or blocks Safe Mode. If you ever need to remove it in an emergency, boot into Safe Mode and stop the <code>FocusVaultCore</code> service.</p></div>
<p style="font-size:12px;color:#666">Keep this printed sheet offline. FocusVault stores zero data in the cloud.</p></body></html>`;
    const blob = new Blob([html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "FocusVault-Emergency-Recovery.html";
    a.click();
    URL.revokeObjectURL(url);
  };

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
              ? "bg-amber-500/85 border-amber-300/65"
              : "bg-stone-800 border-white/15"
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
          <div className="w-9 h-9 rounded-full border border-amber-400/35 bg-amber-500/10 flex items-center justify-center text-amber-300">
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
          <div className="w-9 h-9 rounded-full border border-amber-400/35 bg-amber-500/10 flex items-center justify-center text-amber-300">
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
          <div className="w-9 h-9 rounded-full border border-orange-400/35 bg-orange-500/10 flex items-center justify-center text-orange-300">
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
          <div className="w-9 h-9 rounded-full border border-amber-400/35 bg-amber-500/10 flex items-center justify-center text-amber-300">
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
            <div className="h-2 rounded-full bg-stone-900/90 overflow-hidden">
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
            <div className="h-2 rounded-full bg-stone-900/90 overflow-hidden">
              <div
                className={`h-full rounded-full bg-gradient-to-r from-yellow-400 to-amber-500 ${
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
            <div className="h-2 rounded-full bg-stone-900/90 overflow-hidden">
              <div
                className={`h-full rounded-full bg-gradient-to-r from-amber-400 via-orange-500 to-red-500 ${
                  tamper_health.watchdog_active ? "w-11/12" : "w-1/3"
                }`}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-white/5">
          <span className="px-3 py-1 rounded-lg bg-stone-950/80 border border-white/10 text-xs text-stone-300">
            Quick Disable: <strong className="text-white">NONE</strong>
          </span>
          <span className="px-3 py-1 rounded-lg bg-stone-950/80 border border-white/10 text-xs text-stone-300 tabular-nums">
            Unlock Cooldown:{" "}
            <strong className="text-white">
              {tamper_health.unlock_cooldown_minutes} min
            </strong>
          </span>
          <span className="px-3 py-1 rounded-lg bg-stone-950/80 border border-white/10 text-xs text-stone-300">
            Firewall / WFP:{" "}
            <strong className="text-white">
              {tamper_health.firewall_enforced ? "Active" : "Standby"}
            </strong>
          </span>
          <span className="px-3 py-1 rounded-lg bg-stone-950/80 border border-white/10 text-xs text-stone-300">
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
          <strong className="text-stone-200">Schedule &amp; Anti-End-Task Protection:</strong>{" "}
          FocusVault stays hidden from the Windows taskbar and runs silently in the system
          tray. Active study sessions cannot be shortened or cancelled mid-run—custom extra
          schedules can only be deleted or edited <strong>after the session ends</strong>, and all
          blocked apps &amp; websites unlock automatically when the schedule finishes. To remove a
          sealed app outside study hours, run in an Administrator prompt:{" "}
          <code className="px-1.5 py-0.5 rounded bg-stone-950 text-amber-300 font-mono">
            AppBlocker.exe ctl wait-and-unlock --type app --target discord.exe
          </code>
        </div>
      </div>

      {/* Parent PIN + Dry-Run Preview + Recovery Sheet */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div className="glass-panel rounded-2xl p-4 space-y-2.5">
          <div className="text-xs font-bold text-white">Parent PIN Lock</div>
          <div className="flex gap-1.5">
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ""))}
              placeholder="4–6 digits"
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg text-xs bg-stone-950 border border-white/10 text-white font-mono"
            />
            <button
              type="button"
              onClick={() => void handleSavePin()}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-400 text-[#0b0a08] hover:bg-amber-300"
            >
              Set
            </button>
            {snapshot.parent_pin_enabled && (
              <button
                type="button"
                onClick={() => void handleClearPin()}
                className="px-2.5 py-1.5 rounded-lg text-xs bg-white/10 text-stone-200 hover:bg-rose-500/20"
              >
                Off
              </button>
            )}
          </div>
          <div className="text-[10px] text-amber-300">
            {pinMsg || (snapshot.parent_pin_enabled ? "PIN active" : "Optional (currently off)")}
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 space-y-2.5">
          <div className="text-xs font-bold text-white">5-Min Dry-Run Preview</div>
          <button
            type="button"
            onClick={() =>
              void setDryRunMinutes(snapshot.dry_run_active ? 0 : 5)
            }
            className="w-full py-1.5 px-3 rounded-lg text-xs font-bold bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border border-amber-400/35 transition"
          >
            {snapshot.dry_run_active ? "Stop Dry-Run" : "Start 5-Min Dry Run"}
          </button>
          <div className="text-[10px] text-stone-400">
            Shows preview toasts instead of killing apps
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 space-y-2.5">
          <div className="text-xs font-bold text-white">Recovery Sheet</div>
          <button
            type="button"
            onClick={handleExportRecoverySheet}
            className="w-full py-1.5 px-3 rounded-lg text-xs font-semibold bg-white/[0.08] hover:bg-white/[0.15] text-stone-100 border border-white/15 transition"
          >
            Export Recovery HTML
          </button>
          <div className="text-[10px] text-stone-400">
            Printable offline emergency guide
          </div>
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

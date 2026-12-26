import React, { useEffect, useState } from "react";
import {
  Ban,
  Flame,
  FolderOpen,
  Globe,
  Lock,
  Plus,
  Trash2,
} from "lucide-react";
import {
  addCustomLockdown,
  browseExeFile,
  removeExpiredLockdown,
} from "../lib/ipc";
import { DashboardSnapshot, LockdownTargetKind } from "../types/focusvault";
import { AmberWarningModal } from "./AmberWarningModal";

interface LockdownViewProps {
  snapshot: DashboardSnapshot;
  onRefresh: () => Promise<void>;
}

function defaultFutureDateStr(daysAhead: number): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export const LockdownView: React.FC<LockdownViewProps> = ({
  snapshot,
  onRefresh,
}) => {
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [kind, setKind] = useState<LockdownTargetKind>("Website");
  const [target, setTarget] = useState("");
  const [displayLabel, setDisplayLabel] = useState("");
  const [dateStr, setDateStr] = useState(() => defaultFutureDateStr(7));
  const [timeStr, setTimeStr] = useState("23:59");
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    kind: LockdownTargetKind;
    target: string;
    label: string;
    unlockAtEpoch: number;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const customRules = snapshot.custom_lockdowns ?? [];

  const handlePickExe = async () => {
    const path = await browseExeFile();
    if (!path) return;
    const base = path.split(/[\\/]/).pop() || path;
    setKind("App");
    setTarget(base);
    setDisplayLabel(base.replace(/\.exe$/i, ""));
  };

  const handleQuickPreset = (daysAhead: number) => {
    setDateStr(defaultFutureDateStr(daysAhead));
    setTimeStr("23:59");
  };

  const handleRequestSeal = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const trimmed = target.trim();
    if (!trimmed) {
      setFeedback({
        type: "err",
        text:
          kind === "Website"
            ? "Enter a website domain (e.g. instagram.com or reddit.com)."
            : "Enter an executable name (e.g. discord.exe or valorant.exe).",
      });
      return;
    }

    const parsedMs = new Date(`${dateStr}T${timeStr || "23:59"}:00`).getTime();
    if (Number.isNaN(parsedMs)) {
      setFeedback({ type: "err", text: "Select a valid unlock date and time." });
      return;
    }
    const unlockAtEpoch = Math.floor(parsedMs / 1000);
    if (unlockAtEpoch <= nowSec + 60) {
      setFeedback({
        type: "err",
        text: "Deadline must be at least 1 minute in the future.",
      });
      return;
    }

    setPendingConfirm({
      kind,
      target: trimmed,
      label: displayLabel.trim() || trimmed,
      unlockAtEpoch,
    });
  };

  const handleConfirmSeal = async () => {
    if (!pendingConfirm) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const msg = await addCustomLockdown(
        pendingConfirm.kind,
        pendingConfirm.target,
        pendingConfirm.label,
        pendingConfirm.unlockAtEpoch
      );
      setTarget("");
      setDisplayLabel("");
      setFeedback({ type: "ok", text: msg });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: "err", text: String(err) });
    } finally {
      setSubmitting(false);
      setPendingConfirm(null);
    }
  };

  const handleClearExpired = async (id: string) => {
    try {
      const msg = await removeExpiredLockdown(id);
      setFeedback({ type: "ok", text: msg });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: "err", text: String(err) });
    }
  };

  const formatCountdownParts = (untilEpoch: number) => {
    const remaining = Math.max(0, untilEpoch - nowSec);
    return {
      remaining,
      days: Math.floor(remaining / 86400),
      hours: Math.floor((remaining % 86400) / 3600),
      mins: Math.floor((remaining % 3600) / 60),
      secs: remaining % 60,
    };
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">
            Doomsday Lock (Timed Blackout)
          </h1>
          <p className="text-xs text-stone-400">
            Seal any distracting website or desktop app 24/7 until an exact target
            date and time. Cannot be undone until the Doomsday clock hits zero.
          </p>
        </div>

        <span className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-400/35 flex items-center gap-1.5 tabular-nums">
          <Flame className="w-3.5 h-3.5" />
          {customRules.filter((r) => r.unlock_at_epoch > nowSec).length} Active
          Countdown{customRules.filter((r) => r.unlock_at_epoch > nowSec).length === 1 ? "" : "s"}
        </span>
      </div>

      {/* Custom Timed Lockdown Builder */}
      <form
        onSubmit={handleRequestSeal}
        className="glass-panel rounded-2xl p-5 space-y-4 border border-amber-400/25"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Create Timed Countdown Lock
            </h2>
            <p className="text-[11px] text-stone-400">
              Blocks the target 24/7 across browsers &amp; Windows processes until
              your chosen unlock date &amp; time.
            </p>
          </div>

          <div className="inline-flex rounded-xl bg-stone-950/80 p-1 border border-white/10">
            <button
              type="button"
              onClick={() => setKind("Website")}
              className={`px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
                kind === "Website"
                  ? "bg-amber-500/25 text-amber-200 border border-amber-400/40"
                  : "text-stone-400 hover:text-stone-200"
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              Website
            </button>
            <button
              type="button"
              onClick={() => setKind("App")}
              className={`px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
                kind === "App"
                  ? "bg-orange-500/25 text-orange-200 border border-orange-400/40"
                  : "text-stone-400 hover:text-stone-200"
              }`}
            >
              <Ban className="w-3.5 h-3.5" />
              App (.exe)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4 space-y-1">
            <label className="text-[11px] font-medium text-stone-300">
              {kind === "Website" ? "Website Domain" : "Process / Executable Name"}
            </label>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder={
                  kind === "Website"
                    ? "e.g. instagram.com"
                    : "e.g. valorant.exe"
                }
                className="w-full px-3 py-2 rounded-xl text-xs bg-stone-950/75 border border-white/10 text-white placeholder:text-stone-500 focus:outline-none focus:border-amber-400/50 font-mono"
              />
              {kind === "App" && (
                <button
                  type="button"
                  onClick={() => void handlePickExe()}
                  title="Browse .exe"
                  className="px-2.5 py-2 rounded-xl text-xs bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-amber-300 shrink-0"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="md:col-span-2 space-y-1">
            <label className="text-[11px] font-medium text-stone-300">
              Label (Optional)
            </label>
            <input
              type="text"
              value={displayLabel}
              onChange={(e) => setDisplayLabel(e.target.value)}
              placeholder="e.g. Social Media"
              className="w-full px-3 py-2 rounded-xl text-xs bg-stone-950/75 border border-white/10 text-white placeholder:text-stone-500 focus:outline-none focus:border-amber-400/50"
            />
          </div>

          <div className="md:col-span-2 space-y-1">
            <label className="text-[11px] font-medium text-stone-300">
              Unlock Date
            </label>
            <input
              type="date"
              value={dateStr}
              min={defaultFutureDateStr(0)}
              onChange={(e) => setDateStr(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl text-xs bg-stone-950/75 border border-white/10 text-white tabular-nums focus:outline-none focus:border-amber-400/50"
            />
          </div>

          <div className="md:col-span-2 space-y-1">
            <label className="text-[11px] font-medium text-stone-300">
              Unlock Time
            </label>
            <input
              type="time"
              value={timeStr}
              onChange={(e) => setTimeStr(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl text-xs bg-stone-950/75 border border-white/10 text-white tabular-nums focus:outline-none focus:border-amber-400/50"
            />
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              className="w-full py-2 px-3 rounded-xl text-xs font-bold text-[#0b0a08] bg-gradient-to-r from-amber-300 via-amber-400 to-orange-500 hover:from-amber-200 hover:to-orange-400 shadow-[0_0_20px_-4px_rgba(245,158,11,0.5)] flex items-center justify-center gap-1.5 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              Seal Countdown
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
          <span className="text-stone-400">Quick durations:</span>
          {[
            { label: "24 Hours", days: 1 },
            { label: "7 Days", days: 7 },
            { label: "30 Days", days: 30 },
            { label: "90 Days", days: 90 },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => handleQuickPreset(preset.days)}
              className="px-2.5 py-0.5 rounded-lg bg-white/[0.05] hover:bg-amber-500/15 text-stone-300 hover:text-amber-200 border border-white/10 hover:border-amber-400/35 transition"
            >
              +{preset.label}
            </button>
          ))}
        </div>
      </form>

      {feedback && (
        <div
          className={`glass-panel rounded-xl px-4 py-2.5 text-xs ${
            feedback.type === "ok"
              ? "border-amber-400/40 text-amber-200"
              : "border-rose-400/40 text-rose-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Active Timed Countdown Cards */}
      {customRules.length === 0 ? (
        <div className="glass-panel-subtle rounded-2xl p-8 text-center space-y-2 border border-amber-400/15">
          <Flame className="w-8 h-8 text-amber-400/75 mx-auto" />
          <div className="text-sm font-semibold text-white">
            No Timed Countdown Locks Sealed Yet
          </div>
          <p className="text-xs text-stone-400 max-w-md mx-auto">
            Add any distracting website (e.g.{" "}
            <code className="text-amber-300">instagram.com</code>) or app (
            <code className="text-amber-300">discord.exe</code>) above with your
            chosen unlock date &amp; time.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {customRules.map((rule) => {
            const c = formatCountdownParts(rule.unlock_at_epoch);
            const expired = c.remaining === 0;
            const unlockDateStr = new Date(
              rule.unlock_at_epoch * 1000
            ).toLocaleString();
            return (
              <div
                key={rule.id}
                className="glass-panel rounded-2xl p-4 flex flex-col justify-between gap-4 border border-amber-400/30 relative overflow-hidden"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-400/30">
                        {rule.kind === "Website" ? "24/7 Website" : "24/7 App"}
                      </span>
                      <span className="text-xs font-bold text-white truncate">
                        {rule.display_label}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-amber-200/90 mt-1 truncate">
                      {rule.target}
                    </div>
                    <div className="text-[10px] text-stone-400 mt-0.5">
                      Unlocks automatically: {unlockDateStr}
                    </div>
                  </div>

                  {expired ? (
                    <button
                      type="button"
                      onClick={() => void handleClearExpired(rule.id)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-amber-200 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      Clear
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-stone-950/90 text-amber-300 border border-amber-400/30 shrink-0">
                      <Lock className="w-3 h-3" />
                      SEALED
                    </span>
                  )}
                </div>

                {/* Avengers Doomsday-Style Ticking Digital Countdown */}
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { value: String(c.days).padStart(2, "0"), label: "DAYS" },
                    { value: String(c.hours).padStart(2, "0"), label: "HRS" },
                    { value: String(c.mins).padStart(2, "0"), label: "MIN" },
                    { value: String(c.secs).padStart(2, "0"), label: "SEC" },
                  ].map((unit) => (
                    <div
                      key={unit.label}
                      className="rounded-xl bg-stone-950/85 border border-amber-400/25 px-2.5 py-2 text-center"
                    >
                      <div className="text-lg font-extrabold text-amber-300 tabular-nums font-mono leading-none">
                        {unit.value}
                      </div>
                      <div className="text-[9px] font-bold tracking-[0.16em] text-stone-500 mt-1">
                        {unit.label}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <AmberWarningModal
        open={Boolean(pendingConfirm)}
        title="Seal Doomsday Countdown Lock?"
        description={`You are about to permanently lock "${pendingConfirm?.target ?? ""}" 24/7 until ${
          pendingConfirm
            ? new Date(pendingConfirm.unlockAtEpoch * 1000).toLocaleString()
            : ""
        }.`}
        bulletNotes={[
          "Do at your own risk: this countdown cannot be cancelled or shortened once sealed.",
          "Your PC must wait until the exact date and time above for the lock to lift automatically.",
          "Once the timer reaches 00:00:00:00, normal access restores cleanly and you can clear the record.",
        ]}
        confirmLabel="Seal Countdown Lock"
        busy={submitting}
        onConfirm={() => void handleConfirmSeal()}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
};

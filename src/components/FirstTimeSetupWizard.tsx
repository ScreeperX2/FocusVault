import React, { useState } from "react";
import {
  CalendarClock,
  Globe,
  Plus,
  Rocket,
  ShieldCheck,
  X,
} from "lucide-react";
import { completeFirstTimeSetup } from "../lib/ipc";
import { ScheduleWindow } from "../types/focusvault";

interface FirstTimeSetupWizardProps {
  onActivated: () => Promise<void>;
}

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function minuteToTimeInput(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function timeInputToMinute(val: string): number {
  const [hStr, mStr] = val.split(":");
  return Number(hStr || 0) * 60 + Number(mStr || 0);
}

export const FirstTimeSetupWizard: React.FC<FirstTimeSetupWizardProps> = ({
  onActivated,
}) => {
  const [label, setLabel] = useState("Daily Study Session");
  const [startMinute, setStartMinute] = useState(17 * 60 + 30);
  const [endMinute, setEndMinute] = useState(20 * 60 + 30);
  const [days, setDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);

  const [domainInput, setDomainInput] = useState("");
  const [domains, setDomains] = useState<string[]>([]);
  const [enableAutostart, setEnableAutostart] = useState(true);

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const toggleDay = (dIdx: number) => {
    setDays((prev) =>
      prev.includes(dIdx)
        ? prev.filter((d) => d !== dIdx)
        : [...prev, dIdx].sort((a, b) => a - b)
    );
  };

  const handleAddDomain = () => {
    const cleaned = domainInput.trim().toLowerCase();
    if (!cleaned) return;
    if (!domains.includes(cleaned)) {
      setDomains((prev) => [...prev, cleaned]);
    }
    setDomainInput("");
  };

  const handleRemoveDomain = (target: string) => {
    setDomains((prev) => prev.filter((d) => d !== target));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (endMinute <= startMinute) {
      setError("End time must be after start time.");
      return;
    }
    if (days.length === 0) {
      setError("Select at least one day of the week.");
      return;
    }

    const pendingTyped = domainInput.trim().toLowerCase();
    const finalDomains =
      pendingTyped && !domains.includes(pendingTyped)
        ? [...domains, pendingTyped]
        : domains;

    const windows: ScheduleWindow[] = [
      {
        id: "primary-study-session",
        label: label.trim() || "Daily Study Session",
        start_minute: startMinute,
        end_minute: endMinute,
        enabled: true,
        days,
      },
    ];

    setSaving(true);
    try {
      await completeFirstTimeSetup(windows, finalDomains, enableAutostart);
      await onActivated();
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  const durationMins = Math.max(0, endMinute - startMinute);

  return (
    <div className="flex-1 overflow-y-auto fv-scroll p-6 flex items-center justify-center">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="glass-panel rounded-3xl max-w-2xl w-full p-6 md:p-7 space-y-6 border border-cyan-400/25 shadow-[0_0_50px_-12px_rgba(56,189,248,0.35)]"
      >
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-400/25 via-blue-500/20 to-fuchsia-500/25 border border-cyan-300/40 flex items-center justify-center text-cyan-300 shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold tracking-wider uppercase bg-cyan-500/15 text-cyan-300 border border-cyan-400/30 mb-1.5">
              First-Time Setup · Unlocked
            </div>
            <h1 className="text-xl font-bold text-white tracking-tight">
              Welcome to FocusVault
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Nothing is blocked yet. Choose your daily study window, allowed
              websites, and startup preference before activating the study lock.
            </p>
          </div>
        </div>

        {/* 1. Daily Study Window */}
        <div className="glass-panel-subtle rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <CalendarClock className="w-4 h-4 text-cyan-300" />
              <span>1. Daily Study Window</span>
            </div>
            <span className="text-[11px] text-cyan-300 tabular-nums font-medium">
              {durationMins} min ({(durationMins / 60).toFixed(1).replace(/\.0$/, "")}h)
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Session Name</label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-xs bg-slate-900/75 border border-white/10 text-white focus:outline-none focus:border-cyan-400/50"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Start Time</label>
              <input
                type="time"
                value={minuteToTimeInput(startMinute)}
                onChange={(e) => setStartMinute(timeInputToMinute(e.target.value))}
                className="w-full px-3 py-2 rounded-xl text-xs bg-slate-900/75 border border-white/10 text-white tabular-nums focus:outline-none focus:border-cyan-400/50"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">End Time</label>
              <input
                type="time"
                value={minuteToTimeInput(endMinute)}
                onChange={(e) => setEndMinute(timeInputToMinute(e.target.value))}
                className="w-full px-3 py-2 rounded-xl text-xs bg-slate-900/75 border border-white/10 text-white tabular-nums focus:outline-none focus:border-cyan-400/50"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {DAY_LABELS.map((dLabel, dIdx) => {
                const selected = days.includes(dIdx);
                return (
                  <button
                    key={dLabel}
                    type="button"
                    onClick={() => toggleDay(dIdx)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition ${
                      selected
                        ? "bg-cyan-500/20 text-cyan-200 border border-cyan-400/40"
                        : "bg-slate-900/60 text-slate-500 border border-white/5 hover:text-slate-300"
                    }`}
                  >
                    {dLabel}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 text-[10px]">
              <button
                type="button"
                onClick={() => setDays([0, 1, 2, 3, 4, 5, 6])}
                className="px-2 py-0.5 rounded bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 border border-white/10"
              >
                Daily
              </button>
              <button
                type="button"
                onClick={() => setDays([0, 1, 2, 3, 4])}
                className="px-2 py-0.5 rounded bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 border border-white/10"
              >
                Weekdays
              </button>
            </div>
          </div>
        </div>

        {/* 2. Allowed Websites */}
        <div className="glass-panel-subtle rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Globe className="w-4 h-4 text-cyan-300" />
            <span>2. Allowed Websites (Whitelist)</span>
          </div>
          <p className="text-[11px] text-slate-400">
            Only domains added here will remain accessible during your study window
            (leave empty to block all browsing during study hours).
          </p>

          <div className="flex gap-2">
            <input
              type="text"
              value={domainInput}
              onChange={(e) => setDomainInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddDomain();
                }
              }}
              placeholder="e.g. khanacademy.org, *.wikipedia.org"
              className="flex-1 px-3 py-2 rounded-xl text-xs bg-slate-900/75 border border-white/10 text-white placeholder:text-slate-500 font-mono focus:outline-none focus:border-cyan-400/50"
            />
            <button
              type="button"
              onClick={handleAddDomain}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold text-cyan-200 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 flex items-center gap-1 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </div>

          {domains.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {domains.map((d) => (
                <span
                  key={d}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono bg-cyan-500/15 text-cyan-200 border border-cyan-400/30"
                >
                  {d}
                  <button
                    type="button"
                    onClick={() => handleRemoveDomain(d)}
                    aria-label={`Remove ${d}`}
                    className="text-slate-400 hover:text-white"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* 3. Auto-Start Toggle */}
        <div className="glass-panel-subtle rounded-2xl p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-white">
              3. Silent Auto-Start in System Tray
            </div>
            <div className="text-[11px] text-slate-400">
              Start automatically on Windows login without flashing the dashboard window.
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={enableAutostart}
            onClick={() => setEnableAutostart((v) => !v)}
            className={`relative w-12 h-6 rounded-full transition-colors border shrink-0 ${
              enableAutostart
                ? "bg-cyan-500/80 border-cyan-300/60"
                : "bg-slate-800 border-white/15"
            }`}
          >
            <span
              className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${
                enableAutostart ? "translate-x-6" : "translate-x-1"
              }`}
            />
          </button>
        </div>

        {error && (
          <div className="rounded-xl px-3.5 py-2.5 text-xs bg-rose-500/15 border border-rose-400/35 text-rose-200">
            {error}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-cyan-500 via-blue-600 to-fuchsia-600 hover:from-cyan-400 hover:to-fuchsia-500 shadow-[0_0_24px_-4px_rgba(56,189,248,0.55)] flex items-center gap-2 transition disabled:opacity-50"
          >
            <Rocket className="w-4 h-4" />
            {saving ? "Activating..." : "Save & Activate FocusVault"}
          </button>
        </div>
      </form>
    </div>
  );
};

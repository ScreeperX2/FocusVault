import React, { useEffect, useState } from "react";
import {
  CalendarClock,
  Lock,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { updateSchedule } from "../lib/ipc";
import {
  DashboardSnapshot,
  ScheduleWindow,
  formatMinutesWindow,
} from "../types/focusvault";

interface ScheduleViewProps {
  snapshot: DashboardSnapshot;
  onRefresh: () => Promise<void>;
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

function getTodayMon0(): number {
  const d = new Date().getDay();
  return d === 0 ? 6 : d - 1;
}

export const ScheduleView: React.FC<ScheduleViewProps> = ({
  snapshot,
  onRefresh,
}) => {
  const [windows, setWindows] = useState<ScheduleWindow[]>(
    snapshot.schedule.windows
  );
  const [dirty, setDirty] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!dirty) {
      setWindows(snapshot.schedule.windows);
    }
  }, [snapshot.schedule.windows, dirty]);

  const todayMon0 = getTodayMon0();
  const todayMinutes = windows
    .filter(
      (w) =>
        w.enabled &&
        ((w.days?.length ?? 0) === 0 || w.days.includes(todayMon0))
    )
    .reduce((acc, w) => acc + Math.max(0, w.end_minute - w.start_minute), 0);

  const minReq = snapshot.schedule.min_daily_minutes || 180;
  const isActiveLock = snapshot.window_status.is_active;
  const activeId = snapshot.window_status.active_window?.id;

  const handleTimeChange = (
    idx: number,
    field: "start_minute" | "end_minute",
    val: string
  ) => {
    const mins = timeInputToMinute(val);
    setDirty(true);
    setWindows((prev) =>
      prev.map((w, i) => (i === idx ? { ...w, [field]: mins } : w))
    );
  };

  const toggleDay = (idx: number, dayIdx: number) => {
    setDirty(true);
    setWindows((prev) =>
      prev.map((w, i) => {
        if (i !== idx) return w;
        const cur = w.days?.length ? w.days : [0, 1, 2, 3, 4, 5, 6];
        const next = cur.includes(dayIdx)
          ? cur.filter((d) => d !== dayIdx)
          : [...cur, dayIdx].sort((a, b) => a - b);
        return { ...w, days: next };
      })
    );
  };

  const setDayPreset = (idx: number, days: number[]) => {
    setDirty(true);
    setWindows((prev) => prev.map((w, i) => (i === idx ? { ...w, days } : w)));
  };

  const handleRemoveWindow = (idx: number) => {
    setDirty(true);
    setWindows((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleAddWindow = () => {
    setDirty(true);
    setWindows((prev) => [
      ...prev,
      {
        id: `session-${Date.now()}`,
        label: "Extra Revision Block",
        start_minute: 21 * 60,
        end_minute: 22 * 60,
        enabled: true,
        days: [0, 1, 2, 3, 4, 5, 6],
      },
    ]);
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const msg = await updateSchedule(windows);
      await onRefresh();
      setDirty(false);
      setFeedback({ type: "ok", text: msg });
    } catch (err) {
      setFeedback({ type: "err", text: String(err) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">
            Schedule Manager
          </h1>
          <p className="text-xs text-slate-400">
            Configure daily &amp; weekend study windows (minimum {minReq} min / 3
            hours per day)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 ${
              todayMinutes >= minReq
                ? "bg-cyan-500/15 text-cyan-300 border border-cyan-400/35"
                : "bg-rose-500/15 text-rose-300 border border-rose-400/35"
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span className="tabular-nums">
              Today ({DAY_LABELS[todayMon0]}):{" "}
              {(todayMinutes / 60).toFixed(1).replace(/\.0$/, "")}h /{" "}
              {(minReq / 60).toFixed(0)}h min
            </span>
          </div>
        </div>
      </div>

      {isActiveLock && (
        <div className="glass-panel rounded-2xl p-4 border-fuchsia-400/35 flex items-start gap-3">
          <Lock className="w-5 h-5 text-fuchsia-300 shrink-0 mt-0.5" />
          <div className="text-xs text-slate-200 leading-relaxed">
            <strong className="text-white">Active Session Lock Engaged:</strong>{" "}
            A study window is currently running. You may extend its end time,
            but schedule edits{" "}
            <span className="text-fuchsia-300 font-semibold">
              cannot shorten or cancel
            </span>{" "}
            the ongoing session.
          </div>
        </div>
      )}

      {/* Today's 24-Hour Timeline Preview */}
      <div className="glass-panel rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-white">
            Today&apos;s Lock Coverage ({DAY_LABELS[todayMon0]})
          </span>
          <span className="text-slate-400 tabular-nums">00:00 → 24:00</span>
        </div>
        <div className="relative h-5 rounded-full bg-slate-900/90 border border-white/10 overflow-hidden">
          {windows
            .filter(
              (w) =>
                w.enabled &&
                w.end_minute > w.start_minute &&
                ((w.days?.length ?? 0) === 0 || w.days.includes(todayMon0))
            )
            .map((w) => {
              const leftPct = (w.start_minute / 1440) * 100;
              const widthPct = ((w.end_minute - w.start_minute) / 1440) * 100;
              return (
                <div
                  key={w.id}
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  title={`${w.label}: ${formatMinutesWindow(w.start_minute, w.end_minute)}`}
                  className="absolute top-0 bottom-0 rounded-full bg-gradient-to-r from-cyan-400 via-blue-500 to-fuchsia-500 shadow-[0_0_14px_rgba(56,189,248,0.6)]"
                />
              );
            })}
        </div>
      </div>

      {/* Window Editor Cards */}
      <div className="space-y-3">
        {windows.map((w, idx) => {
          const days = w.days?.length ? w.days : [0, 1, 2, 3, 4, 5, 6];
          const isThisActive = isActiveLock && w.id === activeId;
          const canRemove = windows.length > 1 && !isThisActive;

          return (
            <div key={w.id} className="glass-panel rounded-2xl p-4 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                <div className="md:col-span-4 flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300 shrink-0">
                    <CalendarClock className="w-4 h-4" />
                  </div>
                  <input
                    type="text"
                    value={w.label}
                    onChange={(e) => {
                      setDirty(true);
                      setWindows((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, label: e.target.value } : item
                        )
                      );
                    }}
                    className="w-full bg-slate-900/60 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400/50"
                  />
                </div>

                <div className="md:col-span-3 flex items-center gap-2">
                  <label className="text-[11px] text-slate-400">Start</label>
                  <input
                    type="time"
                    value={minuteToTimeInput(w.start_minute)}
                    onChange={(e) =>
                      handleTimeChange(idx, "start_minute", e.target.value)
                    }
                    className="bg-slate-900/70 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white tabular-nums focus:outline-none focus:border-cyan-400/50"
                  />
                </div>

                <div className="md:col-span-3 flex items-center gap-2">
                  <label className="text-[11px] text-slate-400">End</label>
                  <input
                    type="time"
                    value={minuteToTimeInput(w.end_minute)}
                    onChange={(e) =>
                      handleTimeChange(idx, "end_minute", e.target.value)
                    }
                    className="bg-slate-900/70 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white tabular-nums focus:outline-none focus:border-cyan-400/50"
                  />
                </div>

                <div className="md:col-span-2 flex items-center justify-end gap-2">
                  <span className="inline-block px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-[11px] text-cyan-200 tabular-nums">
                    {Math.max(0, w.end_minute - w.start_minute)} min
                  </span>
                  {canRemove && (
                    <button
                      type="button"
                      onClick={() => handleRemoveWindow(idx)}
                      title="Remove inactive window"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 border border-transparent hover:border-rose-400/30 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Active Days Selector */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {DAY_LABELS.map((dLabel, dIdx) => {
                    const selected = days.includes(dIdx);
                    return (
                      <button
                        key={dLabel}
                        type="button"
                        onClick={() => toggleDay(idx, dIdx)}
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
                    onClick={() => setDayPreset(idx, [0, 1, 2, 3, 4, 5, 6])}
                    className="px-2 py-0.5 rounded bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 border border-white/10"
                  >
                    Daily
                  </button>
                  <button
                    type="button"
                    onClick={() => setDayPreset(idx, [5, 6])}
                    className="px-2 py-0.5 rounded bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 border border-white/10"
                  >
                    Sat &amp; Sun
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {feedback && (
        <div
          className={`glass-panel rounded-xl px-4 py-2.5 text-xs ${
            feedback.type === "ok"
              ? "border-cyan-400/40 text-cyan-200"
              : "border-rose-400/40 text-rose-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={handleAddWindow}
          className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-200 bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 flex items-center gap-1.5 transition"
        >
          <Plus className="w-3.5 h-3.5 text-cyan-300" />
          Add Secondary Study Window
        </button>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="px-5 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 shadow-[0_0_20px_-4px_rgba(56,189,248,0.5)] flex items-center gap-1.5 transition disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? "Sealing Vault..." : "Save & Seal Schedule"}
        </button>
      </div>
    </div>
  );
};

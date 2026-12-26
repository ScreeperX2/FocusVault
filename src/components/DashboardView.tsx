import React, { useEffect, useMemo, useState } from "react";
import { Calendar, ChevronRight, Clock, Lock, Plus, Trash2, X } from "lucide-react";
import { setExamMilestones } from "../lib/ipc";
import {
  DashboardSnapshot,
  ExamMilestone,
  formatHMS,
  formatMinutes12h,
  formatMinutesWindow,
} from "../types/focusvault";

interface DashboardViewProps {
  snapshot: DashboardSnapshot;
  connected: boolean;
  onRefresh: () => Promise<void>;
}

const DEFAULT_MILESTONES: ExamMilestone[] = [];

export const DashboardView: React.FC<DashboardViewProps> = ({
  snapshot,
  connected,
  onRefresh,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [milestoneIdx, setMilestoneIdx] = useState(0);
  const [editorOpen, setEditorOpen] = useState(false);
  const [newSubject, setNewSubject] = useState("");
  const [newDate, setNewDate] = useState("2027-02-18");
  const [hoveredPt, setHoveredPt] = useState<number | null>(null);
  const { window_status, schedule, today_usage } = snapshot;

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const milestones = useMemo(() => {
    const list =
      snapshot.exam_milestones && snapshot.exam_milestones.length > 0
        ? snapshot.exam_milestones
        : DEFAULT_MILESTONES;
    return [...list].sort((a, b) => a.date_iso.localeCompare(b.date_iso));
  }, [snapshot.exam_milestones]);

  const activeMilestone = milestones.length > 0 ? milestones[milestoneIdx % milestones.length] : null;
  const milestoneMs = activeMilestone ? new Date(`${activeMilestone.date_iso}T00:00:00`).getTime() : nowMs;
  const boardRemainingSec = activeMilestone ? Math.max(0, Math.floor((milestoneMs - nowMs) / 1000)) : 0;
  const boardDaysLeft = Math.floor(boardRemainingSec / 86400);
  const boardDayHMS = formatHMS(boardRemainingSec % 86400);

  const primaryWin =
    window_status.active_window ??
    window_status.next_window ??
    schedule.windows[0];

  const studyWindowLabel = primaryWin
    ? formatMinutesWindow(primaryWin.start_minute, primaryWin.end_minute)
    : "5:00 – 8:00 PM";

  const endTimeLabel = primaryWin
    ? formatMinutes12h(primaryWin.end_minute)
    : "8:00 PM";

  const nextStartLabel = window_status.next_window
    ? formatMinutes12h(window_status.next_window.start_minute)
    : "5:00 PM";

  const handleAddMilestone = async () => {
    if (!newSubject.trim() || !newDate) return;
    const next: ExamMilestone[] = [
      ...milestones,
      { id: `ex-${Date.now()}`, subject: newSubject.trim(), date_iso: newDate },
    ].sort((a, b) => a.date_iso.localeCompare(b.date_iso));
    await setExamMilestones(next);
    setNewSubject("");
    await onRefresh();
  };

  const handleRemoveMilestone = async (id: string) => {
    const next = milestones.filter((m) => m.id !== id);
    await setExamMilestones(next);
    setMilestoneIdx(0);
    await onRefresh();
  };

  const chartPoints = useMemo(() => {
    const buckets =
      today_usage.timeline_buckets.length >= 2
        ? today_usage.timeline_buckets
        : [
            { label: "17:00", focus_score: 0, blocked_hits: 0 },
            { label: "17:30", focus_score: 0, blocked_hits: 0 },
            { label: "18:00", focus_score: 0, blocked_hits: 0 },
            { label: "18:30", focus_score: 0, blocked_hits: 0 },
            { label: "19:00", focus_score: 0, blocked_hits: 0 },
            { label: "19:30", focus_score: 0, blocked_hits: 0 },
            { label: "20:00", focus_score: 0, blocked_hits: 0 },
          ];
    const w = 880;
    const h = 215;
    const padX = 34;
    const padTop = 24;
    const padBottom = 30;
    const usableW = w - padX * 2;
    const usableH = h - padTop - padBottom;

    const pts = buckets.map((b, i) => {
      const x = padX + (i / Math.max(1, buckets.length - 1)) * usableW;
      const score = b.focus_score || 0;
      const val = Math.max(6, Math.min(100, score || (i === 0 ? 12 : 8)));
      const y = padTop + (1 - val / 100) * usableH;
      return {
        x,
        y,
        label: b.label,
        score,
        blockedHits: "blocked_hits" in b ? (b.blocked_hits ?? 0) : 0,
      };
    });

    let lineD = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const cx = (p0.x + p1.x) / 2;
      lineD += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    const areaD = `${lineD} L ${pts[pts.length - 1].x} ${h - padBottom} L ${pts[0].x} ${h - padBottom} Z`;
    return { w, h, padBottom, pts, lineD, areaD };
  }, [today_usage.timeline_buckets]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">
            Dashboard
          </h1>
          {!connected && (
            <p className="text-[11px] text-amber-300/90 mt-0.5">
              Starting local guard...
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          {snapshot.dry_run_active && (
            <span className="px-3 py-1 rounded-full text-[11px] font-bold bg-sky-500/20 text-sky-200 border border-sky-400/40 tabular-nums">
              DRY RUN · {Math.ceil((snapshot.dry_run_remaining_secs ?? 0) / 60)}m
            </span>
          )}
          <div
            className={`px-4 py-1.5 rounded-full text-xs font-semibold tracking-wide flex items-center gap-1.5 ${
              window_status.is_active
                ? "fv-pill-locked font-bold"
                : "glass-panel text-amber-200 border-amber-400/35"
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>
              {window_status.is_active ? "STRICTLY LOCKED" : "STANDBY ARMED"}
            </span>
          </div>
        </div>
      </div>

      {/* 3 Clean Hero KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="glass-panel rounded-2xl p-5 flex items-center justify-between gap-3 min-w-0">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold tracking-[0.12em] text-stone-400 uppercase">
              {window_status.is_active ? "Remaining Time" : "Next Session Starts In"}
            </div>
            <div className="mt-1.5 text-2xl xl:text-3xl font-bold text-white tabular-nums tracking-tight">
              {window_status.is_active
                ? formatHMS(window_status.remaining_seconds)
                : formatHMS(window_status.seconds_until_next)}
            </div>
            <div className="mt-1 text-xs text-stone-400 truncate">
              {window_status.is_active
                ? `Study session ends at ${endTimeLabel}`
                : `Scheduled lock begins at ${nextStartLabel}`}
            </div>
          </div>
          <div className="w-10 h-10 rounded-full border border-amber-400/35 bg-amber-500/10 flex items-center justify-center text-amber-300 shrink-0">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-5 flex items-center justify-between gap-3 min-w-0">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold tracking-[0.12em] text-stone-400 uppercase">
              Daily Study Window
            </div>
            <div className="mt-1.5 text-xl xl:text-2xl font-bold text-white tabular-nums tracking-tight whitespace-nowrap">
              {studyWindowLabel}
            </div>
            <div className="mt-1 text-xs text-stone-400 truncate">
              {(window_status.total_scheduled_minutes / 60).toFixed(1).replace(/\.0$/, "")} Hours daily focus ·{" "}
              {snapshot.blocked_apps.length} blocked apps
            </div>
          </div>
          <div className="w-10 h-10 rounded-full border border-orange-400/35 bg-orange-500/10 flex items-center justify-center text-orange-300 shrink-0">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        {/* Clickable Exam Milestones Card */}
        <div
          className="glass-panel rounded-2xl p-5 flex items-center justify-between gap-2 min-w-0 border border-amber-400/30 hover:border-amber-400/55 transition cursor-pointer"
          onClick={() => {
            if (milestones.length > 0) {
              setMilestoneIdx((i) => (i + 1) % milestones.length);
            } else {
              setEditorOpen(true);
            }
          }}
          title={milestones.length > 0 ? "Click to cycle through exam dates" : "Click to add an exam date"}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.12em] text-amber-300 uppercase">
              <span className="truncate">{activeMilestone ? activeMilestone.subject : "Exam Countdown"}</span>
              {milestones.length > 0 && <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-75" />}
            </div>
            <div className="mt-1.5 text-xl xl:text-2xl font-bold text-white tabular-nums tracking-tight whitespace-nowrap">
              {activeMilestone && boardRemainingSec > 0
                ? `${boardDaysLeft}d : ${boardDayHMS}`
                : activeMilestone
                  ? "0d : 00:00:00"
                  : "Add Date"}
            </div>
            <div className="mt-1 text-xs text-amber-200/90 font-medium truncate">
              {activeMilestone
                ? `${activeMilestone.date_iso} · ${milestoneIdx + 1}/${milestones.length}`
                : "Click calendar to configure"}
            </div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setEditorOpen(true);
            }}
            title="Edit exam dates"
            className="w-10 h-10 rounded-full border border-amber-400/40 bg-amber-500/15 hover:bg-amber-500/25 flex items-center justify-center text-amber-300 shrink-0 transition"
          >
            <Calendar className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Interactive Study Session Activity Chart */}
      <div className="glass-panel rounded-2xl p-5">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Study Session Activity
            </h2>
            <p className="text-[11px] text-stone-400">
              {today_usage.session_id}
            </p>
          </div>
          <div className="text-[11px] text-amber-300/95 font-medium tabular-nums">
            {hoveredPt !== null
              ? `${chartPoints.pts[hoveredPt].label} · Focus ${chartPoints.pts[hoveredPt].score}% · ${chartPoints.pts[hoveredPt].blockedHits} blocked`
              : `${today_usage.blocked_app_events} distractions stopped today`}
          </div>
        </div>

        <div className="w-full overflow-hidden">
          <svg
            viewBox={`0 0 ${chartPoints.w} ${chartPoints.h}`}
            className="w-full h-56"
            role="img"
            aria-label="Study Session Activity Chart"
          >
            <defs>
              <linearGradient id="fvLineGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#fde047" />
                <stop offset="50%" stopColor="#f59e0b" />
                <stop offset="100%" stopColor="#ea580c" />
              </linearGradient>
              <linearGradient id="fvAreaGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.24" />
                <stop offset="55%" stopColor="#f59e0b" stopOpacity="0.14" />
                <stop offset="100%" stopColor="#ea580c" stopOpacity="0.03" />
              </linearGradient>
              <filter id="fvGlow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="3.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {[36, 82, 128, 174].map((y) => (
              <line
                key={y}
                x1="24"
                y1={y}
                x2={chartPoints.w - 24}
                y2={y}
                stroke="rgba(148,163,184,0.08)"
                strokeWidth="1"
              />
            ))}
            {chartPoints.pts.map((p) => (
              <line
                key={p.label}
                x1={p.x}
                y1="16"
                x2={p.x}
                y2={chartPoints.h - chartPoints.padBottom}
                stroke="rgba(148,163,184,0.06)"
                strokeWidth="1"
              />
            ))}

            <path d={chartPoints.areaD} fill="url(#fvAreaGrad)" />
            <path
              d={chartPoints.lineD}
              fill="none"
              stroke="url(#fvLineGrad)"
              strokeWidth="3"
              strokeLinecap="round"
              filter="url(#fvGlow)"
            />

            {chartPoints.pts.map((p, idx) => (
              <g
                key={p.label}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredPt(idx)}
                onMouseLeave={() => setHoveredPt(null)}
              >
                <circle cx={p.x} cy={p.y} r="14" fill="transparent" />
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={hoveredPt === idx ? "6.5" : "4.5"}
                  fill={idx > 4 ? "#ea580c" : idx > 2 ? "#f97316" : "#fbbf24"}
                  filter="url(#fvGlow)"
                />
                <circle cx={p.x} cy={p.y} r="2" fill="#ffffff" />
                <text
                  x={p.x}
                  y={chartPoints.h - 8}
                  textAnchor="middle"
                  fill={hoveredPt === idx ? "#fcd34d" : "#78716c"}
                  fontSize="11"
                >
                  {p.label}
                </text>
              </g>
            ))}
          </svg>
        </div>
      </div>

      {/* Exam Dates Editor Modal */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditorOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#100d0a] border border-amber-400/35 p-5 space-y-4 shadow-[0_24px_60px_rgba(0,0,0,0.85)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">Exam Paper Dates</h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-1 rounded-lg text-stone-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={newSubject}
                onChange={(e) => setNewSubject(e.target.value)}
                placeholder="Subject (e.g. Maths 1)"
                className="flex-1 min-w-0 px-3 py-2 rounded-xl text-xs bg-stone-950 border border-white/10 text-white focus:outline-none focus:border-amber-400/50"
              />
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="px-2.5 py-2 rounded-xl text-xs bg-stone-950 border border-white/10 text-white tabular-nums focus:outline-none focus:border-amber-400/50"
              />
              <button
                type="button"
                onClick={() => void handleAddMilestone()}
                className="px-3 py-2 rounded-xl text-xs font-bold text-[#0b0a08] bg-amber-400 hover:bg-amber-300 flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>

            <div className="space-y-1.5 max-h-64 overflow-y-auto fv-scroll pr-1">
              {milestones.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-stone-950/80 border border-white/5 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-stone-100">{m.subject}</span>
                    <span className="ml-2 text-amber-300 font-mono text-[11px]">
                      {m.date_iso}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRemoveMilestone(m.id)}
                    className="p-1 rounded-lg text-stone-500 hover:text-rose-300 hover:bg-rose-500/15"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

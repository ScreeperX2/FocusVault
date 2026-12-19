import React, { useMemo, useState } from "react";
import { Clock, Lock, Search } from "lucide-react";
import {
  DashboardSnapshot,
  formatHMS,
  formatMinutes12h,
  formatMinutesWindow,
} from "../types/focusvault";

interface DashboardViewProps {
  snapshot: DashboardSnapshot;
  connected: boolean;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  snapshot,
  connected,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const { window_status, schedule, today_usage } = snapshot;

  const primaryWin =
    window_status.active_window ??
    window_status.next_window ??
    schedule.windows[0];

  const studyWindowLabel = primaryWin
    ? formatMinutesWindow(primaryWin.start_minute, primaryWin.end_minute)
    : "5:30 – 8:30 PM";

  const endTimeLabel = primaryWin
    ? formatMinutes12h(primaryWin.end_minute)
    : "8:30 PM";

  const nextStartLabel = window_status.next_window
    ? formatMinutes12h(window_status.next_window.start_minute)
    : "5:30 PM";

  const monitorRows = useMemo(() => {
    const rows: {
      target: string;
      type: string;
      ruleStatus: string;
      state: "ALLOWED" | "DROPPED" | "BLOCKED";
    }[] = [];

    for (const wl of snapshot.whitelist.slice(0, 4)) {
      rows.push({
        target: wl.domain,
        type: "Whitelist",
        ruleStatus:
          wl.domain === "vedantu.com"
            ? "Video & Auth (*.vedantu.com)"
            : wl.domain === "www.vedantu.com"
              ? "Lecture stream permitted"
              : `${wl.category} active`,
        state: "ALLOWED",
      });
    }

    rows.push({
      target: "All Other Sites",
      type: "Proxy Filter",
      ruleStatus: window_status.is_active
        ? `Blocked across all browsers (${today_usage.blocked_site_events} dropped)`
        : "Armed for next study window",
      state: "DROPPED",
    });

    for (const app of snapshot.blocked_apps) {
      rows.push({
        target: app.process_name,
        type: "App Blocker",
        ruleStatus: window_status.is_active
          ? `Terminated until ${endTimeLabel}`
          : `Blacklisted (${studyWindowLabel})`,
        state: "BLOCKED",
      });
    }

    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.target.toLowerCase().includes(q) ||
        r.type.toLowerCase().includes(q) ||
        r.ruleStatus.toLowerCase().includes(q) ||
        r.state.toLowerCase().includes(q)
    );
  }, [
    snapshot.whitelist,
    snapshot.blocked_apps,
    window_status.is_active,
    today_usage.blocked_site_events,
    endTimeLabel,
    studyWindowLabel,
    searchQuery,
  ]);

  const chartPoints = useMemo(() => {
    const buckets =
      today_usage.timeline_buckets.length >= 2
        ? today_usage.timeline_buckets
        : [
            { label: "17:30", focus_score: 0 },
            { label: "18:00", focus_score: 0 },
            { label: "18:30", focus_score: 0 },
            { label: "19:00", focus_score: 0 },
            { label: "19:30", focus_score: 0 },
            { label: "20:00", focus_score: 0 },
            { label: "20:30", focus_score: 0 },
          ];
    const w = 880;
    const h = 185;
    const padX = 34;
    const padTop = 20;
    const padBottom = 28;
    const usableW = w - padX * 2;
    const usableH = h - padTop - padBottom;

    const pts = buckets.map((b, i) => {
      const x = padX + (i / Math.max(1, buckets.length - 1)) * usableW;
      const val = Math.max(6, Math.min(100, b.focus_score || (i === 0 ? 12 : 8)));
      const y = padTop + (1 - val / 100) * usableH;
      return { x, y, label: b.label };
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
      {/* Top Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">
            Dashboard
          </h1>
          <p className="text-xs text-slate-400">
            Distraction-Free Board Exam Focus Lock
            {!connected && " · Starting local guard..."}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search rules, status..."
              className="w-56 pl-8 pr-3 py-1.5 rounded-xl text-xs bg-slate-900/60 border border-sky-300/15 text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50 backdrop-blur-md"
            />
          </div>

          <div
            className={`px-4 py-1.5 rounded-full text-xs font-semibold tracking-wide flex items-center gap-1.5 ${
              window_status.is_active
                ? "fv-pill-locked text-white"
                : "glass-panel text-cyan-200 border-cyan-400/30"
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>
              {window_status.is_active ? "STRICTLY LOCKED" : "STANDBY ARMED"}
            </span>
          </div>
        </div>
      </div>

      {/* 2 Clean Hero KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="glass-panel rounded-2xl p-5 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
              {window_status.is_active ? "Remaining Time" : "Next Session Starts In"}
            </div>
            <div className="mt-1.5 text-3xl font-bold text-white tabular-nums tracking-tight">
              {window_status.is_active
                ? formatHMS(window_status.remaining_seconds)
                : formatHMS(window_status.seconds_until_next)}
            </div>
            <div className="mt-1 text-xs text-slate-400">
              {window_status.is_active
                ? `Study session ends at ${endTimeLabel}`
                : `Scheduled lock begins at ${nextStartLabel}`}
            </div>
          </div>
          <div className="w-11 h-11 rounded-full border border-cyan-400/35 bg-cyan-400/10 flex items-center justify-center text-cyan-300">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-5 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
              Daily Study Window
            </div>
            <div className="mt-1.5 text-3xl font-bold text-white tabular-nums tracking-tight">
              {studyWindowLabel}
            </div>
            <div className="mt-1 text-xs text-slate-400">
              {(window_status.total_scheduled_minutes / 60).toFixed(1).replace(/\.0$/, "")} Hours daily focus ·{" "}
              {snapshot.blocked_apps.length} blocked apps
            </div>
          </div>
          <div className="w-11 h-11 rounded-full border border-cyan-400/35 bg-cyan-400/10 flex items-center justify-center text-cyan-300">
            <Clock className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Full-Width Study Session Progress Chart */}
      <div className="glass-panel rounded-2xl p-5">
        <div className="flex items-center justify-between mb-2">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Study Session Activity
            </h2>
            <p className="text-[11px] text-slate-400">
              Session timeline ({today_usage.session_id})
            </p>
          </div>
          <div className="text-[11px] text-cyan-300/90 font-medium tabular-nums">
            {today_usage.allowed_site_requests} allowed ·{" "}
            {today_usage.blocked_site_events + today_usage.blocked_app_events}{" "}
            blocked
          </div>
        </div>

        <div className="w-full overflow-hidden">
          <svg
            viewBox={`0 0 ${chartPoints.w} ${chartPoints.h}`}
            className="w-full h-44"
            role="img"
            aria-label="Study Session Activity Chart"
          >
            <defs>
              <linearGradient id="fvLineGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#22d3ee" />
                <stop offset="55%" stopColor="#6366f1" />
                <stop offset="100%" stopColor="#e879f9" />
              </linearGradient>
              <linearGradient id="fvAreaGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.22" />
                <stop offset="55%" stopColor="#6366f1" stopOpacity="0.14" />
                <stop offset="100%" stopColor="#d946ef" stopOpacity="0.04" />
              </linearGradient>
              <filter id="fvGlow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="3.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {[36, 76, 116, 156].map((y) => (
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
              <g key={p.label}>
                <circle
                  cx={p.x}
                  cy={p.y}
                  r="4.5"
                  fill={idx > 4 ? "#e879f9" : idx > 2 ? "#60a5fa" : "#22d3ee"}
                  filter="url(#fvGlow)"
                />
                <circle cx={p.x} cy={p.y} r="2" fill="#ffffff" />
                <text
                  x={p.x}
                  y={chartPoints.h - 6}
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize="11"
                >
                  {p.label}
                </text>
              </g>
            ))}
          </svg>
        </div>
      </div>

      {/* Full-Width Active Block & Whitelist Monitor */}
      <div className="glass-panel rounded-2xl p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-white">
            Active Block &amp; Whitelist Monitor
          </h2>
          <span className="text-[11px] text-slate-400">
            {snapshot.whitelist.length} allowed · {snapshot.blocked_apps.length}{" "}
            blocked apps
          </span>
        </div>

        <div className="overflow-x-auto max-h-60 overflow-y-auto fv-scroll">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10 text-[10px] font-semibold tracking-[0.1em] text-slate-400 uppercase">
                <th className="py-2 pr-3">Target</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Rule Status</th>
                <th className="py-2 text-right">State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-xs">
              {monitorRows.map((row, idx) => (
                <tr
                  key={`${row.target}-${idx}`}
                  className="hover:bg-white/[0.03] transition-colors"
                >
                  <td className="py-2.5 pr-3 font-medium text-slate-100 font-mono text-[11px]">
                    {row.target}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-300">{row.type}</td>
                  <td className="py-2.5 pr-3 text-slate-400">
                    {row.ruleStatus}
                  </td>
                  <td className="py-2.5 text-right">
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-semibold tracking-wider border ${
                        row.state === "ALLOWED"
                          ? "bg-cyan-500/15 text-cyan-300 border-cyan-400/35"
                          : row.state === "DROPPED"
                            ? "bg-indigo-500/20 text-indigo-300 border-indigo-400/35"
                            : "bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-400/35"
                      }`}
                    >
                      {row.state}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

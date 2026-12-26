import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Ban,
  Calendar,
  Clock,
  Globe,
  ShieldCheck,
} from "lucide-react";
import { fetchUsageHistory } from "../lib/ipc";
import {
  DailyUsageRecord,
  DashboardSnapshot,
  formatDurationHuman,
} from "../types/focusvault";

interface UsageViewProps {
  snapshot: DashboardSnapshot;
}

export const UsageView: React.FC<UsageViewProps> = ({ snapshot }) => {
  const [history, setHistory] = useState<DailyUsageRecord[]>([
    snapshot.today_usage,
  ]);
  const [selectedDate, setSelectedDate] = useState<string>(
    snapshot.today_usage.date
  );

  useEffect(() => {
    let active = true;
    void fetchUsageHistory()
      .then((days) => {
        if (!active || days.length === 0) return;
        setHistory(days);
        if (!days.some((d) => d.date === selectedDate)) {
          setSelectedDate(days[0].date);
        }
      })
      .catch(() => {
        if (active) setHistory([snapshot.today_usage]);
      });
    return () => {
      active = false;
    };
  }, [snapshot.today_usage, selectedDate]);

  const activeRecord = useMemo(() => {
    return (
      history.find((d) => d.date === selectedDate) ?? snapshot.today_usage
    );
  }, [history, selectedDate, snapshot.today_usage]);

  const maxAppSecs = Math.max(
    1,
    ...activeRecord.app_usage.map((a) => a.active_secs)
  );

  const studyGoalSecs = (activeRecord.goal_minutes || 180) * 60;
  const studyGoalPct = Math.min(
    100,
    Math.round((activeRecord.study_window_completed_secs / studyGoalSecs) * 100)
  );

  const handleExportWeeklyDigest = () => {
    const recent = history.slice(0, 7);
    const totalStudyMins = Math.round(
      recent.reduce((s, d) => s + d.study_window_completed_secs, 0) / 60
    );
    const totalBlocked = recent.reduce(
      (s, d) => s + d.blocked_app_events + d.blocked_site_events,
      0
    );
    const rows = recent
      .map(
        (d) =>
          `<tr><td>${d.date}</td><td>${formatDurationHuman(d.study_window_completed_secs)}</td><td>${d.blocked_app_events}</td><td>${d.blocked_site_events}</td></tr>`
      )
      .join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>FocusVault Weekly Report</title>
<style>body{font-family:Segoe UI,sans-serif;max-width:720px;margin:36px auto;color:#111}
h1{border-bottom:2px solid #f59e0b;padding-bottom:8px}
table{width:100%;border-collapse:collapse;margin-top:16px}
th,td{padding:8px 10px;border-bottom:1px solid #ddd;text-align:left}</style></head>
<body><h1>FocusVault — Weekly Focus Digest</h1>
<p>Total study time (last ${recent.length} days): <strong>${totalStudyMins} min</strong> · Distractions blocked: <strong>${totalBlocked}</strong></p>
<table><thead><tr><th>Date</th><th>Study Completed</th><th>App Kills</th><th>Sites Dropped</th></tr></thead><tbody>${rows}</tbody></table>
<p style="font-size:12px;color:#666;margin-top:20px">100% offline report generated locally by FocusVault.</p></body></html>`;
    const blob = new Blob([html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `FocusVault-Weekly-Report-${snapshot.today_usage.date}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Header + Daily Session Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">
            Daily PC Usage &amp; Session Logs
          </h1>
        </div>

        <button
          type="button"
          onClick={handleExportWeeklyDigest}
          className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border border-amber-400/35 transition"
        >
          Export Weekly Digest
        </button>

        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {history.map((day) => {
            const isSelected = day.date === activeRecord.date;
            return (
              <button
                key={day.date}
                type="button"
                onClick={() => setSelectedDate(day.date)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 transition tabular-nums shrink-0 ${
                  isSelected
                    ? "glass-nav-active text-white"
                    : "glass-panel-subtle text-stone-400 hover:text-stone-100"
                }`}
              >
                <Calendar className="w-3.5 h-3.5 text-amber-300" />
                <span>{day.date}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Session Metadata Banner + Focus Streak Heatmap */}
      <div className="glass-panel rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-white">Focus Streak Heatmap</span>
          <span className="text-amber-300 tabular-nums text-[11px]">
            {history.filter((d) => d.study_window_completed_secs >= 1800).length} days ≥ 30m
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {Array.from({ length: 28 }).map((_, idx) => {
            const day = history[27 - idx];
            const mins = day ? day.study_window_completed_secs / 60 : 0;
            const shade =
              mins >= 180
                ? "bg-amber-400"
                : mins >= 90
                  ? "bg-amber-500/70"
                  : mins >= 30
                    ? "bg-amber-600/45"
                    : "bg-stone-800/80";
            return (
              <div
                key={idx}
                title={day ? `${day.date}: ${Math.round(mins)}m study` : "No record"}
                className={`w-4 h-4 rounded-[4px] border border-white/5 ${shade}`}
              />
            );
          })}
        </div>
      </div>

      {/* Session Metadata Banner */}
      <div className="glass-panel rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5">
          <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-300 font-mono font-semibold">
            {activeRecord.session_id}
          </span>
          <span className="text-stone-300">
            Session started{" "}
            <strong className="text-white tabular-nums">
              {activeRecord.first_seen_at}
            </strong>{" "}
            · Last activity{" "}
            <strong className="text-white tabular-nums">
              {activeRecord.last_seen_at}
            </strong>
          </span>
        </div>

        <span className="text-stone-400 tabular-nums">
          {history.length} daily session {history.length === 1 ? "log" : "logs"}{" "}
          archived
        </span>
      </div>

      {/* 4 Daily KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-semibold tracking-[0.12em] text-stone-400 uppercase">
              Total PC Active Time
            </div>
            <div className="mt-1 text-2xl font-bold text-white tabular-nums">
              {formatDurationHuman(activeRecord.total_pc_active_secs)}
            </div>
            <div className="mt-0.5 text-[11px] text-stone-400">
              Observed on {activeRecord.date}
            </div>
          </div>
          <div className="w-9 h-9 rounded-full border border-amber-400/35 bg-amber-500/10 flex items-center justify-center text-amber-300">
            <Clock className="w-4 h-4" />
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-semibold tracking-[0.12em] text-stone-400 uppercase">
              Study Lock Completed
            </div>
            <div className="mt-1 text-2xl font-bold text-white tabular-nums">
              {formatDurationHuman(activeRecord.study_window_completed_secs)}
            </div>
            <div className="mt-0.5 text-[11px] text-amber-300 tabular-nums">
              {studyGoalPct}% of {activeRecord.goal_minutes / 60}h daily goal
            </div>
          </div>
          <div className="w-9 h-9 rounded-full border border-amber-400/35 bg-amber-500/10 flex items-center justify-center text-amber-300">
            <ShieldCheck className="w-4 h-4" />
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-semibold tracking-[0.12em] text-stone-400 uppercase">
              Blocked App Kills
            </div>
            <div className="mt-1 text-2xl font-bold text-white tabular-nums">
              {activeRecord.blocked_app_events}
            </div>
            <div className="mt-0.5 text-[11px] text-stone-400">
              Terminations during study lock
            </div>
          </div>
          <div className="w-9 h-9 rounded-full border border-rose-400/35 bg-rose-500/10 flex items-center justify-center text-rose-300">
            <Ban className="w-4 h-4" />
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-semibold tracking-[0.12em] text-stone-400 uppercase">
              Dropped Sites
            </div>
            <div className="mt-1 text-2xl font-bold text-white tabular-nums">
              {activeRecord.blocked_site_events}
            </div>
            <div className="mt-0.5 text-[11px] text-stone-400 tabular-nums">
              {activeRecord.allowed_site_requests} whitelisted requests
            </div>
          </div>
          <div className="w-9 h-9 rounded-full border border-orange-400/35 bg-orange-500/10 flex items-center justify-center text-orange-300">
            <Globe className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* App Usage Breakdown + Daily Event Stream */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 glass-panel rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-amber-300" />
              Per-Application Daily Activity
            </h2>
            <span className="text-[11px] text-stone-400 tabular-nums">
              {activeRecord.app_usage.length} executables tracked
            </span>
          </div>

          {activeRecord.app_usage.length === 0 ? (
            <div className="py-10 text-center text-xs text-stone-400">
              No process telemetry recorded yet for {activeRecord.date}. Start{" "}
              <code className="text-amber-300">focusvault-daemon</code> to begin
              live daily PC usage logging.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-72 overflow-y-auto fv-scroll pr-1">
              {activeRecord.app_usage.slice(0, 20).map((app) => {
                const widthPct = Math.max(
                  4,
                  Math.round((app.active_secs / maxAppSecs) * 100)
                );
                return (
                  <div
                    key={app.process_name}
                    className="glass-panel-subtle rounded-xl p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-stone-100 font-medium">
                        {app.process_name}
                      </span>
                      <div className="flex items-center gap-2 tabular-nums">
                        {app.times_blocked > 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/20 text-rose-300 border border-rose-400/30">
                            {app.times_blocked} blocked
                          </span>
                        )}
                        <span className="text-amber-300 font-semibold">
                          {formatDurationHuman(app.active_secs)}
                        </span>
                        <span className="text-[10px] text-stone-500">
                          {app.last_seen}
                        </span>
                      </div>
                    </div>
                    <div className="h-1.5 rounded-full bg-stone-900/90 overflow-hidden">
                      <div
                        style={{ width: `${widthPct}%` }}
                        className="h-full rounded-full bg-gradient-to-r from-amber-300 via-amber-500 to-orange-600"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Daily Event Log */}
        <div className="lg:col-span-5 glass-panel rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">
              Session Audit Log
            </h2>
            <span className="text-[11px] text-stone-400">
              {activeRecord.date}
            </span>
          </div>

          {activeRecord.recent_events.length === 0 ? (
            <div className="py-10 text-center text-xs text-stone-400">
              No block or whitelist stream events recorded for this session yet.
            </div>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto fv-scroll pr-1">
              {activeRecord.recent_events.map((ev, idx) => (
                <div
                  key={`${ev.timestamp}-${ev.target}-${idx}`}
                  className="glass-panel-subtle rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] text-stone-100 truncate">
                      {ev.target}
                    </div>
                    <div className="text-[10px] text-stone-400 truncate">
                      {ev.timestamp} · {ev.rule_status}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                      ev.state_badge === "ALLOWED"
                        ? "bg-amber-500/15 text-amber-300 border-amber-400/35"
                        : ev.state_badge === "DROPPED"
                          ? "bg-orange-500/15 text-orange-300 border-orange-400/35"
                          : "bg-rose-500/20 text-rose-300 border-rose-400/35"
                    }`}
                  >
                    {ev.state_badge}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

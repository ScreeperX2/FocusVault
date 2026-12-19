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

  return (
    <div className="space-y-4">
      {/* Header + Daily Session Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">
            Daily PC Usage &amp; Session Logs
          </h1>
          <p className="text-xs text-slate-400">
            A fresh session record is automatically initialized every calendar day
          </p>
        </div>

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
                    : "glass-panel-subtle text-slate-400 hover:text-slate-200"
                }`}
              >
                <Calendar className="w-3.5 h-3.5 text-cyan-300" />
                <span>{day.date}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Session Metadata Banner */}
      <div className="glass-panel rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5">
          <span className="px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-400/35 text-cyan-300 font-mono font-semibold">
            {activeRecord.session_id}
          </span>
          <span className="text-slate-300">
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

        <span className="text-slate-400 tabular-nums">
          {history.length} daily session {history.length === 1 ? "log" : "logs"}{" "}
          archived
        </span>
      </div>

      {/* 4 Daily KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
              Total PC Active Time
            </div>
            <div className="mt-1 text-2xl font-bold text-white tabular-nums">
              {formatDurationHuman(activeRecord.total_pc_active_secs)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              Observed on {activeRecord.date}
            </div>
          </div>
          <div className="w-9 h-9 rounded-full border border-cyan-400/35 bg-cyan-400/10 flex items-center justify-center text-cyan-300">
            <Clock className="w-4 h-4" />
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
              Study Lock Completed
            </div>
            <div className="mt-1 text-2xl font-bold text-white tabular-nums">
              {formatDurationHuman(activeRecord.study_window_completed_secs)}
            </div>
            <div className="mt-0.5 text-[11px] text-cyan-300 tabular-nums">
              {studyGoalPct}% of {activeRecord.goal_minutes / 60}h daily goal
            </div>
          </div>
          <div className="w-9 h-9 rounded-full border border-cyan-400/35 bg-cyan-400/10 flex items-center justify-center text-cyan-300">
            <ShieldCheck className="w-4 h-4" />
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
              Blocked App Kills
            </div>
            <div className="mt-1 text-2xl font-bold text-white tabular-nums">
              {activeRecord.blocked_app_events}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              Terminations during study lock
            </div>
          </div>
          <div className="w-9 h-9 rounded-full border border-fuchsia-400/35 bg-fuchsia-400/10 flex items-center justify-center text-fuchsia-300">
            <Ban className="w-4 h-4" />
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
              Dropped Sites
            </div>
            <div className="mt-1 text-2xl font-bold text-white tabular-nums">
              {activeRecord.blocked_site_events}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
              {activeRecord.allowed_site_requests} whitelisted requests
            </div>
          </div>
          <div className="w-9 h-9 rounded-full border border-indigo-400/35 bg-indigo-400/10 flex items-center justify-center text-indigo-300">
            <Globe className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* App Usage Breakdown + Daily Event Stream */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 glass-panel rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-cyan-300" />
              Per-Application Daily Activity
            </h2>
            <span className="text-[11px] text-slate-400 tabular-nums">
              {activeRecord.app_usage.length} executables tracked
            </span>
          </div>

          {activeRecord.app_usage.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No process telemetry recorded yet for {activeRecord.date}. Start{" "}
              <code className="text-cyan-300">focusvault-daemon</code> to begin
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
                      <span className="font-mono text-slate-100 font-medium">
                        {app.process_name}
                      </span>
                      <div className="flex items-center gap-2 tabular-nums">
                        {app.times_blocked > 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-400/30">
                            {app.times_blocked} blocked
                          </span>
                        )}
                        <span className="text-cyan-300 font-semibold">
                          {formatDurationHuman(app.active_secs)}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {app.last_seen}
                        </span>
                      </div>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800/90 overflow-hidden">
                      <div
                        style={{ width: `${widthPct}%` }}
                        className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-blue-500 to-fuchsia-500"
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
            <span className="text-[11px] text-slate-400">
              {activeRecord.date}
            </span>
          </div>

          {activeRecord.recent_events.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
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
                    <div className="font-mono text-[11px] text-slate-100 truncate">
                      {ev.target}
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {ev.timestamp} · {ev.rule_status}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                      ev.state_badge === "ALLOWED"
                        ? "bg-cyan-500/15 text-cyan-300 border-cyan-400/35"
                        : ev.state_badge === "DROPPED"
                          ? "bg-indigo-500/20 text-indigo-300 border-indigo-400/35"
                          : "bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-400/35"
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

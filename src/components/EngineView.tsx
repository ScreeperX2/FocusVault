import React, { useMemo, useState } from "react";
import { Activity, Cpu, Globe, Search, ShieldCheck } from "lucide-react";
import { DashboardSnapshot, formatMinutes12h, formatMinutesWindow } from "../types/focusvault";
import { SecurityView } from "./SecurityView";
import { UsageView } from "./UsageView";
import { WhitelistView } from "./WhitelistView";

type EngineSubTab = "overview" | "rules" | "whitelist" | "logs";

interface EngineViewProps {
  snapshot: DashboardSnapshot;
  onRefresh: () => Promise<void>;
  onCheckUpdates: () => Promise<void>;
  checkingUpdates: boolean;
  updateStatusMsg: string | null;
}

export const EngineView: React.FC<EngineViewProps> = ({
  snapshot,
  onRefresh,
  onCheckUpdates,
  checkingUpdates,
  updateStatusMsg,
}) => {
  const [subTab, setSubTab] = useState<EngineSubTab>("overview");
  const [searchQuery, setSearchQuery] = useState("");
  const { window_status, schedule, today_usage } = snapshot;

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

  const monitorRows = useMemo(() => {
    const rows: {
      target: string;
      type: string;
      ruleStatus: string;
      state: "ALLOWED" | "DROPPED" | "BLOCKED";
    }[] = [];

    for (const wl of snapshot.whitelist) {
      rows.push({
        target: wl.domain,
        type: "Whitelist",
        ruleStatus: wl.category,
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

  return (
    <div className="space-y-4">
      {/* Sub-navigation for all technical modules */}
      <div className="glass-panel rounded-2xl p-2 flex flex-wrap items-center gap-1.5">
        {[
          { id: "overview" as const, label: "System & Proxy", icon: ShieldCheck },
          { id: "rules" as const, label: "Active Block Table", icon: Cpu },
          { id: "whitelist" as const, label: "Allowed Websites", icon: Globe },
          { id: "logs" as const, label: "PC Usage Logs", icon: Activity },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition ${
                active
                  ? "glass-nav-active text-amber-200"
                  : "text-stone-400 hover:text-stone-100 hover:bg-white/[0.04]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {subTab === "overview" && (
        <SecurityView
          snapshot={snapshot}
          onCheckUpdates={onCheckUpdates}
          checkingUpdates={checkingUpdates}
          updateStatusMsg={updateStatusMsg}
        />
      )}

      {subTab === "rules" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-white tracking-tight">
                Active Block &amp; Whitelist Table
              </h1>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search rules, status..."
                className="w-56 pl-8 pr-3 py-1.5 rounded-xl text-xs bg-stone-950/75 border border-amber-400/20 text-stone-100 placeholder:text-stone-500 focus:outline-none focus:border-amber-400/60"
              />
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-5">
            <div className="overflow-x-auto max-h-[460px] overflow-y-auto fv-scroll">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-[10px] font-semibold tracking-[0.1em] text-stone-400 uppercase">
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
                      className="hover:bg-amber-500/[0.04] transition-colors"
                    >
                      <td className="py-2.5 pr-3 font-medium text-stone-100 font-mono text-[11px]">
                        {row.target}
                      </td>
                      <td className="py-2.5 pr-3 text-stone-300">{row.type}</td>
                      <td className="py-2.5 pr-3 text-stone-400">
                        {row.ruleStatus}
                      </td>
                      <td className="py-2.5 text-right">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-semibold tracking-wider border ${
                            row.state === "ALLOWED"
                              ? "bg-amber-500/15 text-amber-300 border-amber-400/35"
                              : row.state === "DROPPED"
                                ? "bg-orange-500/15 text-orange-300 border-orange-400/35"
                                : "bg-rose-500/20 text-rose-300 border-rose-400/35"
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
      )}

      {subTab === "whitelist" && (
        <WhitelistView snapshot={snapshot} onRefresh={onRefresh} />
      )}

      {subTab === "logs" && <UsageView snapshot={snapshot} />}
    </div>
  );
};

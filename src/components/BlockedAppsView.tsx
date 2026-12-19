import React, { useEffect, useMemo, useState } from "react";
import {
  Ban,
  FolderOpen,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Terminal,
} from "lucide-react";
import {
  addBlockedApp,
  browseExeFile,
  fetchRunningProcesses,
} from "../lib/ipc";
import { DashboardSnapshot, RunningProcessInfo } from "../types/focusvault";

interface BlockedAppsViewProps {
  snapshot: DashboardSnapshot;
  onRefresh: () => Promise<void>;
}

export const BlockedAppsView: React.FC<BlockedAppsViewProps> = ({
  snapshot,
  onRefresh,
}) => {
  const [procInput, setProcInput] = useState("");
  const [displayInput, setDisplayInput] = useState("");
  const [exePathInput, setExePathInput] = useState<string | null>(null);
  const [runningProcs, setRunningProcs] = useState<RunningProcessInfo[]>([]);
  const [procSearch, setProcSearch] = useState("");
  const [loadingProcs, setLoadingProcs] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const loadProcs = async () => {
    setLoadingProcs(true);
    try {
      const list = await fetchRunningProcesses();
      setRunningProcs(list);
    } catch {
      // ignore offline
    } finally {
      setLoadingProcs(false);
    }
  };

  useEffect(() => {
    void loadProcs();
  }, []);

  const filteredProcs = useMemo(() => {
    const q = procSearch.trim().toLowerCase();
    const blockedSet = new Set(
      snapshot.blocked_apps.map((b) => b.process_name.toLowerCase())
    );
    return runningProcs
      .filter((p) => !blockedSet.has(p.name.toLowerCase()))
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          (p.exe_path?.toLowerCase().includes(q) ?? false)
      )
      .slice(0, 24);
  }, [runningProcs, procSearch, snapshot.blocked_apps]);

  const handleBrowse = async () => {
    const selected = await browseExeFile();
    if (!selected) return;
    const base = selected.split(/[\\/]/).pop() || selected;
    setProcInput(base);
    setDisplayInput(base.replace(/\.exe$/i, ""));
    setExePathInput(selected);
  };

  const handleBlock = async (
    processName: string,
    displayName: string,
    exePath: string | null
  ) => {
    if (!processName.trim()) return;
    setFeedback(null);
    try {
      const msg = await addBlockedApp(
        processName.trim(),
        displayName.trim() || processName.trim(),
        exePath
      );
      setProcInput("");
      setDisplayInput("");
      setExePathInput(null);
      setFeedback({ type: "ok", text: msg });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: "err", text: String(err) });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">
            Blocked Apps
          </h1>
          <p className="text-xs text-slate-400">
            Polled every 1.5s via Win32 Toolhelp32 and immediately terminated during active study windows
          </p>
        </div>

        <span className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-400/35 flex items-center gap-1.5">
          <Ban className="w-3.5 h-3.5" />
          {snapshot.blocked_apps.length} Blacklisted
        </span>
      </div>

      {/* Add Process Form + Browse */}
      <div className="glass-panel rounded-2xl p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-4 space-y-1">
          <label className="text-[11px] font-medium text-slate-300">
            Executable / Process Name
          </label>
          <input
            type="text"
            value={procInput}
            onChange={(e) => setProcInput(e.target.value)}
            placeholder="e.g. discord.exe or steam.exe"
            className="w-full px-3 py-2 rounded-xl text-xs bg-slate-900/70 border border-white/10 text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50 font-mono"
          />
        </div>

        <div className="md:col-span-4 space-y-1">
          <label className="text-[11px] font-medium text-slate-300">
            Display Label
          </label>
          <input
            type="text"
            value={displayInput}
            onChange={(e) => setDisplayInput(e.target.value)}
            placeholder="e.g. Discord / Steam Client"
            className="w-full px-3 py-2 rounded-xl text-xs bg-slate-900/70 border border-white/10 text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50"
          />
        </div>

        <div className="md:col-span-2">
          <button
            type="button"
            onClick={() => void handleBrowse()}
            className="w-full py-2 px-3 rounded-xl text-xs font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center gap-1.5 transition"
          >
            <FolderOpen className="w-3.5 h-3.5 text-cyan-300" />
            Browse .exe
          </button>
        </div>

        <div className="md:col-span-2">
          <button
            type="button"
            onClick={() =>
              void handleBlock(procInput, displayInput, exePathInput)
            }
            className="w-full py-2 px-3 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-fuchsia-500 to-indigo-600 hover:from-fuchsia-400 hover:to-indigo-500 flex items-center justify-center gap-1.5 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            Block App
          </button>
        </div>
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

      {/* Two-Column: Current Blacklist & Live Process Picker */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 glass-panel rounded-2xl p-4 space-y-3">
          <h2 className="text-sm font-semibold text-white">
            Locked App Blacklist
          </h2>
          {snapshot.blocked_apps.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              No apps blacklisted yet. Pick from running processes or add an `.exe` above.
            </div>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto fv-scroll pr-1">
              {snapshot.blocked_apps.map((app) => (
                <div
                  key={app.process_name}
                  className="glass-panel-subtle rounded-xl px-3 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">
                      {app.display_name}{" "}
                      <span className="font-mono text-[11px] text-fuchsia-300">
                        ({app.process_name})
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {app.exe_path || `Added ${app.added_at}`}
                    </div>
                  </div>

                  <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800/90 text-slate-300 border border-white/10">
                    <Lock className="w-3 h-3 text-fuchsia-400" />
                    SEALED
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 glass-panel rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">
              Running Process Picker
            </h2>
            <button
              type="button"
              onClick={() => void loadProcs()}
              className="px-2.5 py-1 rounded-lg text-[11px] text-slate-300 bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 flex items-center gap-1"
            >
              <RefreshCw
                className={`w-3 h-3 ${loadingProcs ? "animate-spin" : ""}`}
              />
              Refresh
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={procSearch}
              onChange={(e) => setProcSearch(e.target.value)}
              placeholder="Filter running processes..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs bg-slate-900/70 border border-white/10 text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50"
            />
          </div>

          <div className="space-y-1.5 max-h-60 overflow-y-auto fv-scroll pr-1">
            {filteredProcs.map((p) => (
              <div
                key={`${p.pid}-${p.name}`}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-900/45 border border-white/[0.06] hover:border-cyan-400/25 transition"
              >
                <div className="min-w-0">
                  <div className="text-xs font-mono text-slate-100 truncate">
                    {p.name}
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">
                    PID {p.pid}
                    {p.exe_path ? ` · ${p.exe_path}` : ""}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void handleBlock(
                      p.name,
                      p.name.replace(/\.exe$/i, ""),
                      p.exe_path
                    )
                  }
                  className="shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-fuchsia-500/20 hover:bg-fuchsia-500/35 text-fuchsia-200 border border-fuchsia-400/30 transition"
                >
                  + Block
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="glass-panel-subtle rounded-2xl p-4 flex items-start gap-3">
        <Terminal className="w-4 h-4 text-fuchsia-300 shrink-0 mt-0.5" />
        <div className="text-[11px] text-slate-400 leading-relaxed">
          <strong className="text-slate-200">No Quick Unblock:</strong> To
          remove an app outside study hours, run in an{" "}
          <strong className="text-slate-200">Administrator</strong> prompt:{" "}
          <code className="px-1.5 py-0.5 rounded bg-slate-900 text-cyan-300 font-mono">
            AppBlocker.exe ctl wait-and-unlock --type app --target discord.exe
          </code>
        </div>
      </div>
    </div>
  );
};

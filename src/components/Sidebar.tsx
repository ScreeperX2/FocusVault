import React from "react";
import {
  Ban,
  CalendarClock,
  Cpu,
  Flame,
  Headphones,
  LayoutDashboard,
} from "lucide-react";
import focusVaultLogo from "../assets/focusvault-logo.png";
import { NOISE_PROFILES, NoiseKind } from "../lib/ambientAudio";
import { DaemonTelemetry, NavTab } from "../types/focusvault";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  telemetry: DaemonTelemetry;
  activeNoise: NoiseKind | null;
  onOpenPalette: () => void;
}

const NAV_ITEMS: {
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "schedule", label: "Schedule Manager", icon: CalendarClock },
  { id: "blocked", label: "Blocked Apps", icon: Ban },
  { id: "lockdown", label: "App Unblock Countdown", icon: Flame },
  { id: "audio", label: "Focus Audio", icon: Headphones },
  { id: "engine", label: "Engine", icon: Cpu },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  telemetry,
  activeNoise,
  onOpenPalette,
}) => {
  const playingProfile = NOISE_PROFILES.find((p) => p.id === activeNoise) ?? null;
  return (
    <aside className="w-64 shrink-0 glass-sidebar flex flex-col justify-between p-4 select-none">
      <div>
        <div className="flex items-center gap-3 px-2 pt-1 pb-6">
          <img
            src={focusVaultLogo}
            alt="FocusVault"
            className="w-10 h-10 rounded-xl shadow-[0_0_20px_-4px_rgba(245,158,11,0.38)] border border-white/10 shrink-0"
          />
          <div>
            <div className="text-sm font-bold tracking-wider text-white">
              FOCUSVAULT
            </div>
            <div className="text-[11px] text-stone-400">Study Lock v1.5</div>
          </div>
        </div>

        <div className="px-2 mb-2 text-[10px] font-semibold tracking-[0.14em] text-stone-500 uppercase">
          Menu
        </div>
        <nav className="space-y-1.5" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-all text-left ${
                  isActive
                    ? "glass-nav-active text-white"
                    : "text-stone-400 hover:text-stone-100 hover:bg-white/[0.04] border border-transparent"
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? "text-amber-300" : "text-stone-400"
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div
          className="mt-3 px-3 py-1.5 text-[10px] font-semibold tracking-[0.12em] uppercase text-stone-500/80 select-none pointer-events-none"
          aria-label="Copyright notice"
        >
          {String.fromCharCode(169, 32, 50, 48, 50, 54, 32, 83, 99, 114, 101, 101, 112, 101, 114)}
        </div>
      </div>

      {/* Bottom Status + Audio + Quick Search Hint */}
      <div className="space-y-2">
        {playingProfile && (
          <button
            type="button"
            onClick={() => onSelectTab("audio")}
            className="w-full glass-panel-subtle rounded-xl px-3 py-2 flex items-center justify-between text-[11px] border border-amber-400/30 hover:border-amber-400/50 transition"
          >
            <span className="flex items-center gap-2 text-amber-200 truncate">
              <Headphones className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="truncate">{playingProfile.name}</span>
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse shrink-0" />
          </button>
        )}

        <button
          type="button"
          onClick={onOpenPalette}
          className="w-full glass-panel-subtle rounded-xl px-3 py-2 flex items-center justify-between text-[11px] text-stone-400 hover:text-stone-200 transition"
        >
          <span>Quick Jump</span>
          <kbd className="px-1.5 py-0.5 rounded bg-stone-950 border border-white/10 text-[9px] font-mono text-amber-300/90">
            Ctrl+K
          </kbd>
        </button>

        <div className="glass-panel-subtle rounded-xl px-3 py-2.5 flex items-center justify-between text-[11px]">
          <div className="flex items-center gap-2 text-stone-300">
            <span
              className={`w-2 h-2 rounded-full ${
                telemetry.ipc_connected
                  ? "bg-amber-400 shadow-[0_0_8px_#f59e0b]"
                  : "bg-orange-400 shadow-[0_0_8px_#fb923c]"
              }`}
            />
            <span>
              {telemetry.ipc_connected
                ? telemetry.running_as_service
                  ? "System Service"
                  : "Tray Guard Active"
                : "Starting Guard..."}
            </span>
          </div>
          <span className="text-[10px] text-stone-500">Offline</span>
        </div>
      </div>
    </aside>
  );
};

import React from "react";
import {
  Activity,
  Ban,
  CalendarClock,
  Flame,
  Globe,
  LayoutDashboard,
  ShieldAlert,
} from "lucide-react";
import focusVaultLogo from "../assets/focusvault-logo.png";
import { DaemonTelemetry, NavTab } from "../types/focusvault";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  telemetry: DaemonTelemetry;
}

const NAV_ITEMS: {
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "schedule", label: "Schedule Manager", icon: CalendarClock },
  { id: "whitelist", label: "Allowed Websites", icon: Globe },
  { id: "blocked", label: "Blocked Apps", icon: Ban },
  { id: "lockdown", label: "Doomsday Lock", icon: Flame },
  { id: "usage", label: "Usage", icon: Activity },
  { id: "security", label: "System & Security", icon: ShieldAlert },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  telemetry,
}) => {
  return (
    <aside className="w-60 shrink-0 glass-sidebar flex flex-col justify-between p-4 select-none">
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
            <div className="text-[11px] text-stone-400">Study Lock v1.3</div>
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
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-all ${
                  isActive
                    ? "glass-nav-active text-white"
                    : "text-stone-400 hover:text-stone-100 hover:bg-white/[0.04] border border-transparent"
                }`}
              >
                <Icon
                  className={`w-4 h-4 ${
                    isActive ? "text-amber-300" : "text-stone-400"
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Minimal Tray & Offline Status Pill */}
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
    </aside>
  );
};

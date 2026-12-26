import React, { useEffect, useState } from "react";
import {
  Ban,
  CalendarClock,
  Cpu,
  Flame,
  Headphones,
  LayoutDashboard,
  Search,
} from "lucide-react";
import { NavTab } from "../types/focusvault";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onSelectTab: (tab: NavTab) => void;
}

const COMMANDS: {
  id: NavTab;
  label: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "dashboard", label: "Dashboard", keywords: "home countdown board exam chart", icon: LayoutDashboard },
  { id: "schedule", label: "Schedule Manager", keywords: "timetable slots study hours", icon: CalendarClock },
  { id: "blocked", label: "Blocked Apps", keywords: "exe blacklist terminate", icon: Ban },
  { id: "lockdown", label: "App Unblock Countdown", keywords: "doomsday timer seal", icon: Flame },
  { id: "audio", label: "Focus Audio", keywords: "brown pink white violet rain noise sound", icon: Headphones },
  { id: "engine", label: "Engine", keywords: "proxy ram cpu whitelist usage logs security pin", icon: Cpu },
];

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  onSelectTab,
}) => {
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const matches = COMMANDS.filter(
    (c) =>
      !q ||
      c.label.toLowerCase().includes(q) ||
      c.keywords.toLowerCase().includes(q)
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center pt-24 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick navigation"
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#100d0a] border border-amber-400/35 shadow-[0_24px_60px_rgba(0,0,0,0.85)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-white/10">
          <Search className="w-4 h-4 text-amber-300 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to tab..."
            className="w-full bg-transparent text-sm text-white placeholder:text-stone-500 focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 rounded bg-stone-900 border border-white/10 text-[10px] text-stone-400 font-mono">
            ESC
          </kbd>
        </div>

        <div className="p-2 space-y-1">
          {matches.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  onClose();
                }}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-xs font-medium text-stone-200 hover:text-white hover:bg-amber-500/15 transition"
              >
                <Icon className="w-4 h-4 text-amber-300 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
          {matches.length === 0 && (
            <div className="px-3 py-4 text-center text-xs text-stone-500">
              No matching section.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

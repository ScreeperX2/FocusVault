import React from "react";
import { Coffee, Minus, ShieldCheck, Square, X } from "lucide-react";
import {
  closeWindow,
  minimizeWindow,
  openSupportLink,
  toggleMaximizeWindow,
} from "../lib/ipc";

export const TitleBar: React.FC = () => {
  return (
    <header
      data-tauri-drag-region
      className="h-9 flex items-center justify-between px-3.5 border-b border-sky-300/10 bg-[#070c18]/90 backdrop-blur-md select-none shrink-0"
    >
      <div className="flex items-center gap-2 pointer-events-none">
        <div className="w-5 h-5 rounded-md bg-gradient-to-br from-cyan-400/25 to-fuchsia-500/25 border border-cyan-400/35 flex items-center justify-center">
          <ShieldCheck className="w-3.5 h-3.5 text-cyan-300" />
        </div>
        <span className="text-xs font-medium tracking-wide text-slate-300">
          FocusVault
        </span>
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => void openSupportLink()}
          aria-label="Buy Me a Coffee"
          title="Support / Buy Me a Coffee"
          className="px-2 h-6 mr-1 rounded-md flex items-center gap-1 text-[11px] font-medium text-amber-300/90 hover:text-amber-200 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/25 transition"
        >
          <Coffee className="w-3 h-3" />
          <span className="hidden sm:inline">Support</span>
        </button>
        <button
          type="button"
          onClick={() => void minimizeWindow()}
          aria-label="Hide to system tray"
          title="Hide to System Tray"
          className="w-8 h-6 rounded flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-white/10 transition"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void toggleMaximizeWindow()}
          aria-label="Maximize window"
          className="w-8 h-6 rounded flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-white/10 transition"
        >
          <Square className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={() => void closeWindow()}
          aria-label="Hide to system tray"
          title="Hide to System Tray — keeps FocusVault running silently"
          className="w-8 h-6 rounded flex items-center justify-center text-slate-400 hover:text-white hover:bg-cyan-500/40 transition"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
};

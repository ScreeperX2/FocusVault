import React from "react";
import { ArrowRight, Download, Sparkles, X } from "lucide-react";
import { AvailableUpdateInfo } from "../lib/updater";

interface UpdateModalProps {
  updateInfo: AvailableUpdateInfo;
  installing: boolean;
  progressPct: number;
  error: string | null;
  onInstall: () => void;
  onLater: () => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  updateInfo,
  installing,
  progressPct,
  error,
  onInstall,
  onLater,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fv-update-title"
    >
      <div className="glass-panel rounded-2xl max-w-md w-full p-5 space-y-4 border border-amber-400/35 shadow-[0_0_40px_-8px_rgba(245,158,11,0.45)]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400/25 to-orange-500/25 border border-amber-400/40 flex items-center justify-center text-amber-300">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="fv-update-title"
                className="text-base font-bold text-white tracking-tight"
              >
                Update Available
              </h2>
              <div className="flex items-center gap-1.5 text-xs text-amber-300 font-mono mt-0.5">
                <span>v{updateInfo.currentVersion}</span>
                <ArrowRight className="w-3 h-3 text-stone-400" />
                <span className="font-semibold text-orange-300">
                  v{updateInfo.version}
                </span>
              </div>
            </div>
          </div>

          {!installing && (
            <button
              type="button"
              onClick={onLater}
              aria-label="Remind me later"
              className="p-1 rounded-lg text-stone-400 hover:text-white hover:bg-white/10 transition"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="glass-panel-subtle rounded-xl p-3 max-h-40 overflow-y-auto fv-scroll text-xs text-stone-300 whitespace-pre-wrap leading-relaxed">
          {updateInfo.notes}
        </div>

        {installing && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-amber-200 tabular-nums">
              <span>Downloading &amp; verifying signature...</span>
              <span>{progressPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-stone-950 border border-white/10 overflow-hidden">
              <div
                style={{ width: `${Math.max(4, progressPct)}%` }}
                className="h-full rounded-full bg-gradient-to-r from-amber-300 via-amber-500 to-orange-600 transition-all duration-200"
              />
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl px-3 py-2 text-xs bg-rose-500/15 border border-rose-400/35 text-rose-200">
            Update failed: {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            disabled={installing}
            onClick={onLater}
            className="px-3.5 py-2 rounded-xl text-xs font-medium text-stone-300 bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 transition disabled:opacity-40"
          >
            Remind Me Later
          </button>

          <button
            type="button"
            disabled={installing}
            onClick={onInstall}
            className="px-4 py-2 rounded-xl text-xs font-bold text-[#0b0a08] bg-gradient-to-r from-amber-300 via-amber-400 to-orange-500 hover:from-amber-200 hover:to-orange-400 shadow-[0_0_20px_-4px_rgba(245,158,11,0.55)] flex items-center gap-1.5 transition disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            {installing ? "Installing..." : "Download & Install Now"}
          </button>
        </div>
      </div>
    </div>
  );
};

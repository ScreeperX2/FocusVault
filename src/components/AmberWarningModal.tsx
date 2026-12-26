import React from "react";
import { AlertTriangle, Lock, X } from "lucide-react";

interface AmberWarningModalProps {
  open: boolean;
  title: string;
  description: string;
  bulletNotes: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const AmberWarningModal: React.FC<AmberWarningModalProps> = ({
  open,
  title,
  description,
  bulletNotes,
  confirmLabel = "Confirm & Lock Now",
  cancelLabel = "Go Back",
  busy = false,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="fv-warn-title"
      aria-describedby="fv-warn-desc"
    >
      <div className="glass-panel rounded-2xl max-w-md w-full p-5 space-y-4 border border-amber-400/45 shadow-[0_0_44px_-8px_rgba(245,158,11,0.55)]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/45 flex items-center justify-center text-amber-300 shrink-0 shadow-[0_0_16px_-4px_rgba(245,158,11,0.45)]">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[10px] font-bold tracking-[0.14em] uppercase text-amber-300">
                Do At Your Own Risk · Irreversible Lock
              </div>
              <h2
                id="fv-warn-title"
                className="text-base font-bold text-white tracking-tight mt-0.5"
              >
                {title}
              </h2>
            </div>
          </div>

          {!busy && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Cancel confirmation"
              className="p-1 rounded-lg text-stone-400 hover:text-white hover:bg-white/10 transition"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <p id="fv-warn-desc" className="text-xs text-stone-200 leading-relaxed">
          {description}
        </p>

        {bulletNotes.length > 0 && (
          <ul className="glass-panel-subtle rounded-xl p-3 space-y-1.5 text-[11px] text-stone-300 border border-amber-400/20">
            {bulletNotes.map((note, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span>{note}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-3.5 py-2 rounded-xl text-xs font-medium text-stone-300 bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 transition disabled:opacity-40"
          >
            {cancelLabel}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="px-4 py-2 rounded-xl text-xs font-bold text-[#0b0a08] bg-gradient-to-r from-amber-300 via-amber-400 to-orange-500 hover:from-amber-200 hover:to-orange-400 shadow-[0_0_22px_-4px_rgba(245,158,11,0.6)] flex items-center gap-1.5 transition disabled:opacity-50"
          >
            <Lock className="w-3.5 h-3.5" />
            {busy ? "Sealing..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

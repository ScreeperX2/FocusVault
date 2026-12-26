import React, { useEffect, useState } from "react";
import { AlertTriangle, Lock, ShieldAlert, X } from "lucide-react";

interface AmberWarningModalProps {
  open: boolean;
  title: string;
  confirmLabel: string;
  riskStatement: string;
  assuranceStatement: string;
  /** Optional multi-step permission prompts for risky Windows/utility/browser targets */
  extraSteps?: string[];
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const AmberWarningModal: React.FC<AmberWarningModalProps> = ({
  open,
  title,
  confirmLabel,
  riskStatement,
  assuranceStatement,
  extraSteps = [],
  busy = false,
  onConfirm,
  onCancel,
}) => {
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    if (open) {
      setStepIdx(0);
    }
  }, [open, title]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const totalSteps = Math.max(1, extraSteps.length);
  const isMultiStep = extraSteps.length > 1;
  const isFinalStep = stepIdx >= totalSteps - 1;
  const isCritical = isMultiStep;

  const activeText = isMultiStep ? extraSteps[stepIdx] : riskStatement;

  const handlePrimaryClick = () => {
    if (!isFinalStep) {
      setStepIdx((prev) => prev + 1);
      return;
    }
    onConfirm();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="fv-warn-title"
    >
      <div
        className={`rounded-2xl max-w-sm w-full p-5 space-y-3.5 border shadow-[0_18px_48px_rgba(0,0,0,0.85)] bg-[#100d0a] ${
          isCritical ? "border-rose-500/50" : "border-amber-400/40"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                isCritical
                  ? "bg-rose-500/15 border-rose-400/45 text-rose-300"
                  : "bg-amber-500/15 border-amber-400/40 text-amber-300"
              }`}
            >
              {isCritical ? (
                <ShieldAlert className="w-4 h-4" />
              ) : (
                <AlertTriangle className="w-4 h-4" />
              )}
            </div>
            <div>
              <div
                className={`text-[10px] font-bold tracking-[0.14em] uppercase ${
                  isCritical ? "text-rose-300" : "text-amber-300"
                }`}
              >
                {isMultiStep
                  ? `Safety Check · Step ${stepIdx + 1} of ${totalSteps}`
                  : "Do At Your Own Risk"}
              </div>
              <h2
                id="fv-warn-title"
                className="text-sm font-bold text-white tracking-tight mt-0.5"
              >
                {title}
              </h2>
            </div>
          </div>

          {!busy && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Cancel"
              className="p-1 rounded-lg text-stone-400 hover:text-white hover:bg-white/10 transition"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="space-y-2 text-xs leading-relaxed">
          <p className="text-stone-200">{activeText}</p>
          {isFinalStep && (
            <p className="text-amber-300/90 text-[11px] font-medium">
              {assuranceStatement}
            </p>
          )}
        </div>

        {isMultiStep && (
          <div className="flex items-center gap-1.5">
            {Array.from({ length: totalSteps }).map((_, i) => (
              <div
                key={i}
                className={`h-1 flex-1 rounded-full transition-colors ${
                  i <= stepIdx ? "bg-rose-400" : "bg-stone-800"
                }`}
              />
            ))}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-3.5 py-2 rounded-xl text-xs font-medium text-stone-300 bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 transition disabled:opacity-40"
          >
            Cancel
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={handlePrimaryClick}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition disabled:opacity-50 ${
              isCritical
                ? "text-white bg-gradient-to-r from-rose-500 to-orange-600 hover:from-rose-400 hover:to-orange-500 shadow-[0_0_20px_-4px_rgba(244,63,94,0.5)]"
                : "text-[#0b0a08] bg-gradient-to-r from-amber-300 via-amber-400 to-orange-500 hover:from-amber-200 hover:to-orange-400 shadow-[0_0_20px_-4px_rgba(245,158,11,0.55)]"
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            {busy
              ? "Sealing..."
              : isFinalStep
                ? confirmLabel
                : `Continue (${stepIdx + 1}/${totalSteps})`}
          </button>
        </div>
      </div>
    </div>
  );
};

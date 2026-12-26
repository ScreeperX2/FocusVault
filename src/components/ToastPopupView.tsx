import React, { useEffect, useState } from "react";
import { Bell, Coffee, Flame, Lock, ShieldCheck, X } from "lucide-react";
import focusVaultLogo from "../assets/focusvault-logo.png";
import { DesktopAlertPayload } from "../types/focusvault";

function decodeHexJson(hexStr: string): DesktopAlertPayload | null {
  try {
    const clean = hexStr.trim();
    if (!clean || clean.length % 2 !== 0) return null;
    const bytes = new Uint8Array(clean.length / 2);
    for (let i = 0; i < clean.length; i += 2) {
      bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16);
    }
    const text = new TextDecoder().decode(bytes);
    return JSON.parse(text) as DesktopAlertPayload;
  } catch {
    return null;
  }
}

export const ToastPopupView: React.FC = () => {
  const [payload, setPayload] = useState<DesktopAlertPayload | null>(null);
  const [remainingSecs, setRemainingSecs] = useState(8);

  const syncFromHash = () => {
    const rawHash = window.location.hash || "";
    const match = rawHash.match(/#toast=([0-9a-fA-F]+)/);
    if (match?.[1]) {
      const decoded = decodeHexJson(match[1]);
      if (decoded) {
        setPayload(decoded);
        setRemainingSecs(Math.max(4, decoded.auto_close_secs || 8));
      }
    }
  };

  useEffect(() => {
    syncFromHash();
    const onHashChange = () => syncFromHash();
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const hideToast = async () => {
    if (window.location.hash.includes("standalone=1")) {
      window.close();
      return;
    }
    try {
      const { getCurrentWebviewWindow } = await import(
        "@tauri-apps/api/webviewWindow"
      );
      await getCurrentWebviewWindow().hide();
    } catch {
      window.close();
    }
  };

  useEffect(() => {
    if (!payload) return;
    const interval = window.setInterval(() => {
      setRemainingSecs((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          void hideToast();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [payload]);

  if (!payload) return null;

  const totalSecs = Math.max(4, payload.auto_close_secs || 8);
  const pct = Math.max(0, Math.min(100, (remainingSecs / totalSecs) * 100));

  const Icon =
    payload.kind === "BreakStarted"
      ? Coffee
      : payload.kind === "Ended"
        ? ShieldCheck
        : payload.kind === "PreStart"
          ? Bell
          : payload.kind === "Started"
            ? Lock
            : Flame;

  return (
    <div className="h-screen w-screen bg-transparent p-2 flex items-end justify-end select-none">
      <div className="w-full h-full rounded-2xl bg-[#0e0c09]/95 border border-amber-400/45 shadow-[0_12px_36px_-6px_rgba(245,158,11,0.45)] p-4 flex flex-col justify-between relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-10 -right-10 w-32 h-32 rounded-full bg-amber-500/20 blur-2xl"
        />

        <div className="flex items-start justify-between gap-2.5 relative z-10">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-400/25 to-orange-600/25 border border-amber-400/45 flex items-center justify-center shrink-0 relative">
              <img
                src={focusVaultLogo}
                alt="FocusVault"
                className="w-6 h-6 rounded-md"
              />
              <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-[#0e0c09] border border-amber-400/60 flex items-center justify-center text-amber-300">
                <Icon className="w-2.5 h-2.5" />
              </span>
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-full text-[9px] font-bold tracking-[0.14em] uppercase bg-amber-500/20 text-amber-300 border border-amber-400/40">
                  {payload.badge}
                </span>
                <span className="text-[10px] text-stone-400 truncate">
                  {payload.subtitle}
                </span>
              </div>
              <h1 className="text-sm font-bold text-white tracking-tight mt-1 truncate">
                {payload.title}
              </h1>
              <p className="text-[11px] text-stone-300 leading-snug line-clamp-2 mt-0.5">
                {payload.message}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void hideToast()}
            aria-label="Dismiss alert"
            className="p-1 rounded-lg text-stone-400 hover:text-white hover:bg-white/10 transition shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="relative z-10 pt-2">
          <div className="h-1 rounded-full bg-stone-800 overflow-hidden">
            <div
              style={{ width: `${pct}%` }}
              className="h-full rounded-full bg-gradient-to-r from-amber-300 via-amber-500 to-orange-600 transition-all duration-1000 linear"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

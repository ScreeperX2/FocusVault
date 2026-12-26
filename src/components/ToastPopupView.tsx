import React, { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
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
  const [alert, setAlert] = useState<DesktopAlertPayload | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const hex = params.get("payload");
    return hex ? decodeHexJson(hex) : null;
  });
  const [progress, setProgress] = useState(100);
  const timerRef = useRef<number | null>(null);

  const dismiss = () => {
    if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
      void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => {
        void getCurrentWindow().close().catch(() => {
          void getCurrentWindow().hide();
        });
      });
    }
  };

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.documentElement.style.backgroundColor = "transparent";
    document.body.style.background = "transparent";
    document.body.style.backgroundColor = "transparent";

    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return;
    }

    // Reveal frameless window only after 2 paints so WebView2 never flashes white
    let raf2 = 0;
    const raf = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => {
          void getCurrentWindow().show();
        });
      });
    });

    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      unlisten = await listen<DesktopAlertPayload>("focusvault://toast-data", (ev) => {
        if (ev.payload) {
          setAlert(ev.payload);
          setProgress(100);
        }
      });
    });
    return () => {
      window.cancelAnimationFrame(raf);
      if (raf2) window.cancelAnimationFrame(raf2);
      if (unlisten) unlisten();
    };
  }, []);

  useEffect(() => {
    if (!alert) return;
    const totalMs = Math.max(4, alert.auto_close_secs || 8) * 1000;
    const startedAt = Date.now();
    if (timerRef.current) window.clearInterval(timerRef.current);

    timerRef.current = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const pct = Math.max(0, 100 - (elapsed / totalMs) * 100);
      setProgress(pct);
      if (elapsed >= totalMs) {
        if (timerRef.current) window.clearInterval(timerRef.current);
        dismiss();
      }
    }, 80);

    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [alert]);

  if (!alert) {
    return null;
  }

  const accent =
    alert.kind === "Blocked"
      ? {
          dot: "bg-rose-400",
          pill: "text-rose-300 bg-rose-500/15 border-rose-400/35",
          border: "border-rose-500/35",
          bar: "from-rose-400 to-orange-500",
        }
      : alert.kind === "BreakStarted" || alert.kind === "Ended"
        ? {
            dot: "bg-amber-300",
            pill: "text-amber-200 bg-amber-500/15 border-amber-400/35",
            border: "border-amber-400/35",
            bar: "from-amber-200 to-amber-500",
          }
        : {
            dot: "bg-orange-400",
            pill: "text-amber-200 bg-orange-500/15 border-orange-400/35",
            border: "border-amber-500/35",
            bar: "from-amber-300 via-amber-500 to-orange-600",
          };

  return (
    <div className="h-screen w-screen p-3 bg-transparent flex items-stretch justify-stretch select-none overflow-hidden">
      <div
        className={`relative flex-1 rounded-[22px] bg-[#0e0c09] border ${accent.border} shadow-[0_12px_32px_rgba(0,0,0,0.82)] px-4 py-3.5 flex flex-col justify-between overflow-hidden`}
      >
        {/* Top Row: Status Pill & Dismiss */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-2 h-2 rounded-full shrink-0 ${accent.dot}`} />
            <span
              className={`px-2 py-0.5 rounded-full text-[9px] font-bold tracking-[0.14em] uppercase border shrink-0 ${accent.pill}`}
            >
              {alert.badge}
            </span>
          </div>

          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss notification"
            className="p-1 rounded-lg text-stone-400 hover:text-white hover:bg-stone-800/80 transition shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Main Content: Emblem + Crisp Title & One-Line Subtitle */}
        <div className="flex items-center gap-3.5 my-1 min-w-0">
          <img
            src={focusVaultLogo}
            alt="FocusVault"
            className="w-10 h-10 rounded-xl border border-amber-500/25 shrink-0"
          />
          <div className="min-w-0 flex-1 space-y-0.5">
            <h1 className="text-[15px] font-semibold text-white tracking-tight truncate leading-snug">
              {alert.title}
            </h1>
            <p className="text-xs text-stone-300 truncate leading-normal">
              {alert.subtitle}
            </p>
          </div>
        </div>

        {/* Thin Bottom Progress Bar */}
        <div className="h-[3px] rounded-full bg-stone-900 overflow-hidden">
          <div
            style={{ width: `${progress}%` }}
            className={`h-full rounded-full bg-gradient-to-r ${accent.bar} transition-[width] duration-75`}
          />
        </div>
      </div>
    </div>
  );
};

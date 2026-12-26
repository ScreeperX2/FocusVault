import React, { useCallback, useEffect, useRef, useState } from "react";
import { AmbientAudioView } from "./components/AmbientAudioView";
import { BlockedAppsView } from "./components/BlockedAppsView";
import { CommandPalette } from "./components/CommandPalette";
import { DashboardView } from "./components/DashboardView";
import { EngineView } from "./components/EngineView";
import { FirstTimeSetupWizard } from "./components/FirstTimeSetupWizard";
import { LockdownView } from "./components/LockdownView";
import { ScheduleView } from "./components/ScheduleView";
import { Sidebar } from "./components/Sidebar";
import { TitleBar } from "./components/TitleBar";
import { ToastPopupView } from "./components/ToastPopupView";
import { UpdateModal } from "./components/UpdateModal";
import { ambientAudio, NOISE_PROFILES, NoiseKind } from "./lib/ambientAudio";
import { fetchDashboardState, showDesktopToast, showMainWindow } from "./lib/ipc";
import { AvailableUpdateInfo, checkForAppUpdate } from "./lib/updater";
import { DashboardSnapshot, NavTab } from "./types/focusvault";

export const App: React.FC = () => {
  const isToastWindow =
    typeof window !== "undefined" && window.location.hash.startsWith("#toast=");
  if (isToastWindow) {
    return <ToastPopupView />;
  }

  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [connected, setConnected] = useState(false);

  const [updateInfo, setUpdateInfo] = useState<AvailableUpdateInfo | null>(
    null
  );
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateStatusMsg, setUpdateStatusMsg] = useState<string | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [activeNoise, setActiveNoise] = useState<NoiseKind | null>(null);
  const [audioVolume, setAudioVolume] = useState(0.45);
  const [sleepMinutes, setSleepMinutes] = useState<number | null>(null);
  const [sleepRemainingSecs, setSleepRemainingSecs] = useState<number | null>(null);
  const [sessionNoisePromptOpen, setSessionNoisePromptOpen] = useState(false);

  const handleToggleNoise = useCallback(
    (kind: NoiseKind) => {
      if (ambientAudio.getActive() === kind) {
        ambientAudio.stop();
        setActiveNoise(null);
        setSleepRemainingSecs(null);
      } else {
        ambientAudio.play(kind, true);
        setActiveNoise(kind);
        setSleepRemainingSecs(sleepMinutes !== null ? sleepMinutes * 60 : null);
      }
    },
    [sleepMinutes]
  );

  const handleStopNoise = useCallback(() => {
    ambientAudio.stop();
    setActiveNoise(null);
    setSleepRemainingSecs(null);
  }, []);

  const handleSetSleepMinutes = useCallback((mins: number | null) => {
    setSleepMinutes(mins);
    if (ambientAudio.getActive()) {
      setSleepRemainingSecs(mins !== null ? mins * 60 : null);
    }
  }, []);

  useEffect(() => {
    if (!activeNoise || sleepRemainingSecs === null) return;
    if (sleepRemainingSecs <= 0) {
      handleStopNoise();
      return;
    }
    const t = window.setTimeout(() => {
      setSleepRemainingSecs((prev) => (prev !== null ? Math.max(0, prev - 1) : null));
    }, 1000);
    return () => window.clearTimeout(t);
  }, [activeNoise, sleepRemainingSecs, handleStopNoise]);

  useEffect(() => {
    if (!activeNoise || !snapshot) return;
    const { is_active, remaining_seconds } = snapshot.window_status;
    if (is_active && remaining_seconds > 0 && remaining_seconds <= 150) {
      ambientAudio.fadeOutForSessionEnd(remaining_seconds);
    } else if (is_active && remaining_seconds === 0) {
      handleStopNoise();
    }
  }, [activeNoise, snapshot, handleStopNoise]);

  const handleVolumeChange = useCallback((vol: number) => {
    setAudioVolume(vol);
    ambientAudio.setVolume(vol);
  }, []);

  useEffect(() => {
    if (isToastWindow) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === "Escape") {
        setPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isToastWindow]);

  const refreshSeqRef = useRef(0);
  const lastAlertSeqRef = useRef<number>(0);

  const refreshState = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    const res = await fetchDashboardState();
    // Ignore stale responses that resolved out of order
    if (seq === refreshSeqRef.current) {
      setSnapshot(res.snapshot);
      setConnected(res.connected);
      const latest = res.snapshot.latest_alert;
      if (latest && latest.seq > lastAlertSeqRef.current) {
        if (lastAlertSeqRef.current === 0) {
          lastAlertSeqRef.current = latest.seq;
        } else {
          lastAlertSeqRef.current = latest.seq;
          void showDesktopToast(latest);
          if (latest.kind === "Started") {
            void showMainWindow();
            setSessionNoisePromptOpen(true);
          }
        }
      }
    }
  }, []);

  const runUpdateCheck = useCallback(async (silent: boolean) => {
    setCheckingUpdates(true);
    if (!silent) {
      setUpdateStatusMsg(null);
    }
    try {
      const found = await checkForAppUpdate();
      if (found) {
        setUpdateInfo(found);
        setUpdateError(null);
        setUpdateStatusMsg(`Update v${found.version} is ready to install.`);
      } else if (!silent) {
        setUpdateStatusMsg("You are already running the latest version.");
      }
    } catch (err) {
      if (!silent) {
        setUpdateStatusMsg(`Update check skipped: ${String(err)}`);
      }
    } finally {
      setCheckingUpdates(false);
    }
  }, []);

  useEffect(() => {
    void refreshState();
    const timer = window.setInterval(() => {
      void refreshState();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [refreshState]);

  useEffect(() => {
    // Silent startup update check
    const t = window.setTimeout(() => {
      void runUpdateCheck(true);
    }, 2500);

    let unlisten: (() => void) | undefined;
    if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
      void import("@tauri-apps/api/event").then(async ({ listen }) => {
        unlisten = await listen("focusvault://check-updates", () => {
          setActiveTab("engine");
          void runUpdateCheck(false);
        });
      });
    }

    return () => {
      window.clearTimeout(t);
      if (unlisten) unlisten();
    };
  }, [runUpdateCheck]);

  const handleInstallUpdate = async () => {
    if (!updateInfo) return;
    setInstallingUpdate(true);
    setUpdateError(null);
    setDownloadProgress(0);
    try {
      await updateInfo.install((pct) => setDownloadProgress(pct));
    } catch (err) {
      setUpdateError(String(err));
      setInstallingUpdate(false);
    }
  };

  if (!snapshot) {
    return (
      <div className="h-screen w-screen fv-ambient-bg flex items-center justify-center text-xs text-slate-400">
        Initializing FocusVault...
      </div>
    );
  }

  return (
    <div className="h-screen w-screen fv-ambient-bg flex flex-col overflow-hidden rounded-none border border-amber-400/15">
      <TitleBar />
      {connected && !snapshot.setup_completed ? (
        <FirstTimeSetupWizard onActivated={refreshState} />
      ) : (
        <div className="flex flex-1 min-h-0">
          <Sidebar
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            telemetry={snapshot.telemetry}
            activeNoise={activeNoise}
            onOpenPalette={() => setPaletteOpen(true)}
          />
          <main className="flex-1 overflow-y-auto fv-scroll p-5">
            <div className="max-w-[1320px] mx-auto">
              {activeTab === "dashboard" && (
                <DashboardView
                  snapshot={snapshot}
                  connected={connected}
                  onRefresh={refreshState}
                />
              )}
              {activeTab === "schedule" && (
                <ScheduleView snapshot={snapshot} onRefresh={refreshState} />
              )}
              {activeTab === "blocked" && (
                <BlockedAppsView snapshot={snapshot} onRefresh={refreshState} />
              )}
              {activeTab === "lockdown" && (
                <LockdownView snapshot={snapshot} onRefresh={refreshState} />
              )}
              {activeTab === "audio" && (
                <AmbientAudioView
                  activeNoise={activeNoise}
                  volume={audioVolume}
                  sleepMinutes={sleepMinutes}
                  sleepRemainingSecs={sleepRemainingSecs}
                  onToggleNoise={handleToggleNoise}
                  onStop={handleStopNoise}
                  onVolumeChange={handleVolumeChange}
                  onSetSleepMinutes={handleSetSleepMinutes}
                />
              )}
              {activeTab === "engine" && (
                <EngineView
                  snapshot={snapshot}
                  onRefresh={refreshState}
                  onCheckUpdates={() => runUpdateCheck(false)}
                  checkingUpdates={checkingUpdates}
                  updateStatusMsg={updateStatusMsg}
                />
              )}
            </div>
          </main>
        </div>
      )}

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onSelectTab={setActiveTab}
      />

      {sessionNoisePromptOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Choose a study noise"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#100d0a] border border-amber-400/40 shadow-[0_20px_56px_rgba(0,0,0,0.88)] p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[10px] font-bold tracking-[0.16em] uppercase text-amber-300">
                  Session Started
                </div>
                <h2 className="text-base font-bold text-white mt-0.5">
                  Pick a focus noise?
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSessionNoisePromptOpen(false)}
                className="px-2 py-1 rounded-lg text-xs text-stone-400 hover:text-white hover:bg-white/10 transition"
                aria-label="Skip"
              >
                Skip
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {NOISE_PROFILES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    ambientAudio.play(p.id, true);
                    setActiveNoise(p.id);
                    setSleepRemainingSecs(sleepMinutes !== null ? sleepMinutes * 60 : null);
                    setSessionNoisePromptOpen(false);
                  }}
                  className="px-3 py-2.5 rounded-xl bg-stone-950/90 hover:bg-amber-500/20 border border-white/10 hover:border-amber-400/45 text-left transition"
                >
                  <div className="text-xs font-bold text-white">{p.name.replace(" / Red Noise", "")}</div>
                  <div className="text-[10px] text-amber-300/85 mt-0.5">{p.formula}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {updateInfo && (
        <UpdateModal
          updateInfo={updateInfo}
          installing={installingUpdate}
          progressPct={downloadProgress}
          error={updateError}
          onInstall={() => void handleInstallUpdate()}
          onLater={() => setUpdateInfo(null)}
        />
      )}
    </div>
  );
};

export default App;

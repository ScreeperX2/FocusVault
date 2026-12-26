import React from "react";
import { Headphones, Pause, Play, Square, Volume2 } from "lucide-react";
import { NOISE_PROFILES, NoiseKind } from "../lib/ambientAudio";

interface AmbientAudioViewProps {
  activeNoise: NoiseKind | null;
  volume: number;
  onToggleNoise: (kind: NoiseKind) => void;
  onStop: () => void;
  onVolumeChange: (vol: number) => void;
}

export const AmbientAudioView: React.FC<AmbientAudioViewProps> = ({
  activeNoise,
  volume,
  onToggleNoise,
  onStop,
  onVolumeChange,
}) => {
  const activeProfile = NOISE_PROFILES.find((p) => p.id === activeNoise) ?? null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-white tracking-tight">
          Focus Audio
        </h1>

        <div className="glass-panel rounded-2xl px-4 py-2 flex items-center gap-3">
          <Volume2 className="w-4 h-4 text-amber-300 shrink-0" />
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(volume * 100)}
            onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
            aria-label="Master ambient volume"
            className="w-28 accent-amber-400 cursor-pointer"
          />
          <span className="text-xs font-mono text-amber-200 tabular-nums w-9 text-right">
            {Math.round(volume * 100)}%
          </span>
        </div>
      </div>

      {/* Persistent Playback Banner */}
      {activeProfile && (
        <div className="glass-panel rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border border-amber-400/35">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300">
              <Headphones className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold text-white flex items-center gap-2">
                <span>Playing: {activeProfile.name}</span>
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
              </div>
              <div className="text-[11px] text-amber-200/80">
                Keeps playing smoothly even when minimized to system tray
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onStop}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold text-stone-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center gap-1.5 transition"
          >
            <Square className="w-3 h-3 fill-current" />
            Stop
          </button>
        </div>
      )}

      {/* Roomy 2-Column Soundscape Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {NOISE_PROFILES.map((profile) => {
          const isPlaying = activeNoise === profile.id;
          return (
            <div
              key={profile.id}
              className={`glass-panel rounded-2xl p-5 flex flex-col justify-between gap-4 transition-all border ${
                isPlaying
                  ? "border-amber-400/50 shadow-[0_0_28px_-10px_rgba(245,158,11,0.5)]"
                  : "border-white/[0.08] hover:border-amber-400/30"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-[0.14em] bg-gradient-to-r ${profile.accent} text-amber-100 border border-white/10`}
                    >
                      {profile.tagline}
                    </span>
                  </div>
                  <h2 className="text-base font-bold text-white tracking-tight pt-1">
                    {profile.name}
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => onToggleNoise(profile.id)}
                  aria-label={isPlaying ? `Pause ${profile.name}` : `Play ${profile.name}`}
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center transition shrink-0 ${
                    isPlaying
                      ? "bg-gradient-to-br from-amber-300 to-orange-500 text-[#0b0a08] shadow-[0_0_20px_-4px_rgba(245,158,11,0.65)]"
                      : "bg-white/[0.06] hover:bg-amber-500/20 text-amber-200 border border-white/10 hover:border-amber-400/35"
                  }`}
                >
                  {isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </button>
              </div>

              <div className="space-y-2">
                <p className="text-xs text-stone-300 leading-relaxed">
                  {profile.effect}
                </p>
                <div className="text-[11px] font-medium text-amber-300/90">
                  Best for: {profile.bestFor}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

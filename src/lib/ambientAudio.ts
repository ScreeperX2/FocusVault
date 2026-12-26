export type NoiseKind = "white" | "pink" | "brown" | "green";

export interface NoiseProfile {
  id: NoiseKind;
  name: string;
  formula: string;
  tagline: string;
  effect: string;
  bestFor: string;
  accent: string;
}

export const NOISE_PROFILES: NoiseProfile[] = [
  {
    id: "white",
    name: "White Noise",
    formula: "Equal energy / freq",
    tagline: "Crisp uniform spectrum",
    effect: "Masks sudden voices, traffic, and alerts evenly across every audible frequency.",
    bestFor: "Solving tough math problems & ignoring chatter",
    accent: "from-stone-200/20 to-stone-500/20",
  },
  {
    id: "pink",
    name: "Pink Noise",
    formula: "1/f filter",
    tagline: "Softer, rain-like",
    effect: "Equal energy per octave — smooths harsh highs and supports steady memory retention.",
    bestFor: "Remembering notes, definitions & long chapters",
    accent: "from-rose-400/20 to-amber-500/20",
  },
  {
    id: "brown",
    name: "Brown / Red Noise",
    formula: "1/f² integration",
    tagline: "Deep rumble / waterfall",
    effect: "Heavy low-frequency warmth that quiets racing thoughts and masks deep ambient noise.",
    bestFor: "Deep textbook reading & calming stress",
    accent: "from-amber-500/25 to-orange-700/20",
  },
  {
    id: "green",
    name: "Green Noise",
    formula: "Bandpass @ 500 Hz",
    tagline: "Nature / background hum",
    effect: "Centered around 500 Hz like distant wind and foliage — soothing without fatigue.",
    bestFor: "Writing answers, diagrams & calm steady study",
    accent: "from-emerald-400/20 to-amber-500/15",
  },
];

const SAMPLE_RATE = 44100;
const LOOP_SECONDS = 6;
const EAR_SAFE_FADE_IN_SECS = 150; // 2.5 minutes gentle fade-in

class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private current: NoiseKind | null = null;
  private volume = 0.45;
  private fadingOutForSessionEnd = false;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      this.ctx = new AC({ sampleRate: SAMPLE_RATE });
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private buildBuffer(ctx: AudioContext, kind: NoiseKind): AudioBuffer {
    const length = ctx.sampleRate * LOOP_SECONDS;
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const out = buffer.getChannelData(ch);

      if (kind === "white") {
        // Equal energy per frequency: y[n] = U(-1, 1)
        for (let i = 0; i < length; i++) {
          out[i] = (Math.random() * 2 - 1) * 0.24;
        }
      } else if (kind === "pink" || kind === "green") {
        // Paul Kellet 1/f pink filter
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.085;
          b6 = white * 0.115926;
          out[i] = pink;
        }
      } else {
        // Brown / Red Noise: 1/f² leaky integration filter
        let last = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          last = (last + 0.02 * white) / 1.02;
          out[i] = last * 3.1;
        }
      }

      // Click-free equal-power crossfade across the loop seam
      const fade = 1024;
      for (let i = 0; i < fade; i++) {
        const t = i / fade;
        const a = Math.cos(t * Math.PI * 0.5);
        const b = Math.sin(t * Math.PI * 0.5);
        out[length - fade + i] = out[length - fade + i] * a + out[i] * b;
      }
    }

    return buffer;
  }

  play(kind: NoiseKind, gentleFadeIn = true): void {
    this.stopImmediate();
    const ctx = this.ensureContext();
    const src = ctx.createBufferSource();
    src.buffer = this.buildBuffer(ctx, kind);
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    if (kind === "green") {
      // Bandpass centered at 500 Hz for natural ambient hum
      filter.type = "bandpass";
      filter.frequency.value = 500;
      filter.Q.value = 0.85;
    } else if (kind === "brown") {
      filter.type = "lowpass";
      filter.frequency.value = 420;
    } else {
      filter.type = "allpass";
    }

    src.connect(filter);
    filter.connect(this.masterGain!);

    const now = ctx.currentTime;
    const gain = this.masterGain!.gain;
    gain.cancelScheduledValues(now);
    if (gentleFadeIn) {
      // Start softly so ears adjust over 2.5 minutes without fatigue
      gain.setValueAtTime(Math.min(0.015, this.volume), now);
      gain.linearRampToValueAtTime(this.volume, now + EAR_SAFE_FADE_IN_SECS);
    } else {
      gain.setValueAtTime(0.001, now);
      gain.linearRampToValueAtTime(this.volume, now + 0.6);
    }

    src.start();
    this.source = src;
    this.current = kind;
    this.fadingOutForSessionEnd = false;
  }

  fadeOutForSessionEnd(durationSecs: number): void {
    if (!this.ctx || !this.masterGain || !this.source || this.fadingOutForSessionEnd) {
      return;
    }
    this.fadingOutForSessionEnd = true;
    const now = this.ctx.currentTime;
    const gain = this.masterGain.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(Math.max(0.0001, gain.value), now);
    gain.linearRampToValueAtTime(0, now + Math.max(2, durationSecs));
  }

  stop(fadeSecs = 0.65): void {
    if (!this.ctx || !this.masterGain || !this.source) {
      this.stopImmediate();
      return;
    }
    const srcToStop = this.source;
    const now = this.ctx.currentTime;
    const gain = this.masterGain.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(Math.max(0.0001, gain.value), now);
    gain.linearRampToValueAtTime(0, now + fadeSecs);
    this.source = null;
    this.current = null;
    this.fadingOutForSessionEnd = false;
    window.setTimeout(() => {
      try {
        srcToStop.stop();
        srcToStop.disconnect();
      } catch {
        // ignore
      }
    }, Math.ceil(fadeSecs * 1000) + 80);
  }

  private stopImmediate(): void {
    if (this.source) {
      try {
        this.source.stop();
        this.source.disconnect();
      } catch {
        // ignore
      }
      this.source = null;
    }
    this.current = null;
    this.fadingOutForSessionEnd = false;
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx && !this.fadingOutForSessionEnd) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.08);
    }
  }

  getActive(): NoiseKind | null {
    return this.current;
  }

  getVolume(): number {
    return this.volume;
  }
}

export const ambientAudio = new AmbientAudioEngine();

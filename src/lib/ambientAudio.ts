export type NoiseKind = "brown" | "pink" | "white" | "violet" | "blue" | "rain";

export interface NoiseProfile {
  id: NoiseKind;
  name: string;
  tagline: string;
  effect: string;
  bestFor: string;
  accent: string;
}

export const NOISE_PROFILES: NoiseProfile[] = [
  {
    id: "brown",
    name: "Brown Noise",
    tagline: "Deep warm rumble",
    effect: "Lowers cortisol & silences sharp background distractions with a waterfall-like bass.",
    bestFor: "Deep reading & calm focus",
    accent: "from-amber-500/25 to-orange-700/20",
  },
  {
    id: "pink",
    name: "Pink Noise",
    tagline: "Balanced soft static",
    effect: "Equal energy per octave — smooths out room noise and supports memory retention.",
    bestFor: "Long revision & note-taking",
    accent: "from-rose-400/20 to-amber-500/20",
  },
  {
    id: "white",
    name: "White Noise",
    tagline: "Crisp full-spectrum mask",
    effect: "Masks sudden voices, traffic, and phone pings uniformly across every frequency.",
    bestFor: "Noisy rooms & test practice",
    accent: "from-stone-200/20 to-stone-500/20",
  },
  {
    id: "violet",
    name: "Violet (Purple) Noise",
    tagline: "High-clarity airy hiss",
    effect: "Gentle upper-frequency shimmer that cuts mental fog and keeps alertness sharp.",
    bestFor: "Late-night alertness & quick review",
    accent: "from-violet-400/25 to-fuchsia-500/15",
  },
  {
    id: "blue",
    name: "Blue Noise",
    tagline: "Light crisp focus tone",
    effect: "Bright, smooth acoustic texture that counters drowsiness without harshness.",
    bestFor: "Flashcards & formula drills",
    accent: "from-sky-400/20 to-amber-400/15",
  },
  {
    id: "rain",
    name: "Soft Rain",
    tagline: "Organic filtered rainfall",
    effect: "Slowly undulating ambient rain layer — zero lyrics, zero beats, pure calm.",
    bestFor: "Exam prep & stress relief",
    accent: "from-amber-300/20 to-teal-500/15",
  },
];

class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private lfo: OscillatorNode | null = null;
  private current: NoiseKind | null = null;
  private volume = 0.45;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private buildBuffer(ctx: AudioContext, kind: NoiseKind): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * 4; // seamless 4s loop
    const buffer = ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const out = buffer.getChannelData(ch);
      let lastOut = 0;
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      let prevWhite = 0;

      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        if (kind === "white") {
          out[i] = white * 0.28;
        } else if (kind === "brown") {
          lastOut = (lastOut + 0.02 * white) / 1.02;
          out[i] = lastOut * 2.8;
        } else if (kind === "pink" || kind === "rain") {
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
          b6 = white * 0.115926;
          out[i] = kind === "rain" ? pink * 1.15 : pink;
        } else if (kind === "violet") {
          const diff = white - prevWhite;
          prevWhite = white;
          out[i] = diff * 0.14;
        } else if (kind === "blue") {
          const blue = (white - prevWhite * 0.5) * 0.19;
          prevWhite = white;
          out[i] = blue;
        }
      }

      // Crossfade loop seam (first/last 256 samples) so zero pop ever occurs
      const fade = 256;
      for (let i = 0; i < fade; i++) {
        const t = i / fade;
        out[length - fade + i] = out[length - fade + i] * (1 - t) + out[i] * t;
      }
    }

    return buffer;
  }

  play(kind: NoiseKind): void {
    this.stop();
    const ctx = this.ensureContext();
    const src = ctx.createBufferSource();
    src.buffer = this.buildBuffer(ctx, kind);
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    if (kind === "rain") {
      filter.type = "bandpass";
      filter.frequency.value = 950;
      filter.Q.value = 0.45;
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.14;
      lfoGain.gain.value = 260;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
      this.lfo = lfo;
    } else if (kind === "brown") {
      filter.type = "lowpass";
      filter.frequency.value = 520;
    } else if (kind === "violet" || kind === "blue") {
      filter.type = "highpass";
      filter.frequency.value = 420;
    } else {
      filter.type = "allpass";
    }

    src.connect(filter);
    filter.connect(this.masterGain!);
    src.start();

    this.source = src;
    this.current = kind;
  }

  stop(): void {
    if (this.source) {
      try {
        this.source.stop();
        this.source.disconnect();
      } catch {
        // ignore already stopped
      }
      this.source = null;
    }
    if (this.lfo) {
      try {
        this.lfo.stop();
        this.lfo.disconnect();
      } catch {
        // ignore
      }
      this.lfo = null;
    }
    this.current = null;
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.04);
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

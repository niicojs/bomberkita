import { loadMuted, saveMuted } from '../core/storage.ts';

export type SfxName =
  | 'ui'
  | 'join'
  | 'error'
  | 'tick'
  | 'go'
  | 'start'
  | 'bomb'
  | 'explosion'
  | 'powerup'
  | 'death'
  | 'emote'
  | 'victory'
  | 'defeat';

export type MusicScene = 'menu' | 'battle' | 'results';

/* -------------------------------------------------------------------------- */
/*                              Notes & partitions                            */
/* -------------------------------------------------------------------------- */

const NOTE_OFFSETS: Record<string, number> = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
};

function noteToMidi(note: string): number {
  const match = /^([A-G][#b]?)(-?\d)$/.exec(note);
  if (!match) return 60;
  const offset = NOTE_OFFSETS[match[1] ?? 'C'] ?? 0;
  const octave = Number(match[2] ?? '4');
  return 12 * (octave + 1) + offset;
}

function parseSeq(sequence: string): Array<number | null> {
  return sequence
    .trim()
    .split(/\s+/)
    .map((token) => (token === '.' ? null : noteToMidi(token)));
}

function frequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

interface Track {
  bpm: number;
  lead: Array<number | null>;
  bass: Array<number | null>;
  arp: Array<number | null>;
  drums: 'menu' | 'battle';
}

const MENU_TRACK: Track = {
  bpm: 104,
  lead: parseSeq(`
    E5 . G5 . C6 . B5 . A5 . E5 . C5 . E5 .
    F5 . A5 . C6 . A5 . G5 . D5 . B4 . D5 .
  `),
  bass: parseSeq(`
    C3 . C3 . G2 . C3 . A2 . A2 . E3 . A2 .
    F2 . F2 . C3 . F2 . G2 . G2 . D3 . G2 B2
  `),
  arp: parseSeq(`
    . . E4 G4 . . C5 E4 . . E4 A4 . . C5 E4
    . . F4 A4 . . C5 F4 . . D4 G4 . . B4 D4
  `),
  drums: 'menu',
};

const BATTLE_TRACK: Track = {
  bpm: 132,
  lead: parseSeq(`
    A4 . C5 . E5 . A5 G5 E5 . C5 . A4 . C5 E5
    F5 . E5 . C5 . A4 C5 D5 . B4 . G4 . B4 D5
  `),
  bass: parseSeq(`
    A2 A3 A2 A3 A2 A3 A2 A3 F2 F3 F2 F3 F2 F3 F2 F3
    C3 C4 C3 C4 C3 C4 C3 C4 G2 G3 G2 G3 G2 G3 G2 G3
  `),
  arp: parseSeq(`
    A3 E4 A4 C5 A3 E4 A4 C5 F3 C4 F4 A4 F3 C4 F4 A4
    C4 G4 C5 E5 C4 G4 C5 E5 G3 D4 G4 B4 G3 D4 G4 B4
  `),
  drums: 'battle',
};

const TRACKS: Record<MusicScene, Track> = {
  menu: MENU_TRACK,
  battle: BATTLE_TRACK,
  results: MENU_TRACK,
};

/* -------------------------------------------------------------------------- */
/*                              Sound Manager                                 */
/* -------------------------------------------------------------------------- */

class SoundManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private leadSend: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = loadMuted();
  private scene: MusicScene = 'menu';
  private unlocked = false;

  private schedulerTimer: number | null = null;
  private nextStepTime = 0;
  private step = 0;

  constructor() {
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend().catch(() => undefined);
      else if (this.unlocked) void this.ctx.resume().catch(() => undefined);
    });
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    saveMuted(muted);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.02);
    }
  }

  toggleMuted(): boolean {
    const next = !this.muted;
    this.setMuted(next);
    if (!next) this.unlock();
    return next;
  }

  /** À appeler sur un geste utilisateur (clic, touche) pour débloquer l'audio. */
  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.unlocked = true;
    if (ctx.state === 'suspended' && !document.hidden) void ctx.resume().catch(() => undefined);
    if (this.schedulerTimer === null) this.startScheduler();
  }

  setScene(scene: MusicScene): void {
    if (this.scene === scene) return;
    this.scene = scene;
    if (!this.ctx) return;
    this.step = 0;
    this.nextStepTime = this.ctx.currentTime + 0.08;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 1;
      master.connect(ctx.destination);
      this.master = master;

      // Bus musique avec filtre doux + delay pour le lead.
      const musicBus = ctx.createGain();
      musicBus.gain.value = 0.8;
      const musicFilter = ctx.createBiquadFilter();
      musicFilter.type = 'lowpass';
      musicFilter.frequency.value = 5200;
      musicBus.connect(musicFilter);
      musicFilter.connect(master);
      this.musicBus = musicBus;

      const leadSend = ctx.createGain();
      leadSend.gain.value = 1;
      leadSend.connect(musicBus);
      this.leadSend = leadSend;
      const delay = ctx.createDelay(0.6);
      delay.delayTime.value = 0.29;
      const feedback = ctx.createGain();
      feedback.gain.value = 0.22;
      const wet = ctx.createGain();
      wet.gain.value = 0.16;
      leadSend.connect(delay);
      delay.connect(feedback);
      feedback.connect(delay);
      delay.connect(wet);
      wet.connect(musicBus);

      const sfxBus = ctx.createGain();
      sfxBus.gain.value = 0.7;
      sfxBus.connect(master);
      this.sfxBus = sfxBus;

      return ctx;
    } catch {
      return null;
    }
  }

  private getNoise(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;
    return buffer;
  }

  /* ------------------------------------------------------------------ */
  /*                             Synthèse SFX                            */
  /* ------------------------------------------------------------------ */

  private tone(
    freq: number,
    start: number,
    duration: number,
    options: {
      type?: OscillatorType;
      gain?: number;
      slideTo?: number;
      bus?: AudioNode;
      attack?: number;
    } = {},
  ): void {
    const ctx = this.ctx;
    const bus = options.bus ?? this.sfxBus;
    if (!ctx || !bus) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = options.type ?? 'square';
    osc.frequency.setValueAtTime(Math.max(20, freq), start);
    if (options.slideTo !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.slideTo), start + duration);
    }
    const peak = Math.max(0.0001, options.gain ?? 0.2);
    const attack = options.attack ?? 0.006;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(bus);
    osc.start(start);
    osc.stop(start + duration + 0.03);
  }

  private noise(
    start: number,
    duration: number,
    options: {
      gain?: number;
      type?: BiquadFilterType;
      freqStart?: number;
      freqEnd?: number;
      q?: number;
      bus?: AudioNode;
    } = {},
  ): void {
    const ctx = this.ctx;
    const bus = options.bus ?? this.sfxBus;
    if (!ctx || !bus) return;
    const source = ctx.createBufferSource();
    source.buffer = this.getNoise(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = options.type ?? 'lowpass';
    filter.Q.value = options.q ?? 0.8;
    const f0 = options.freqStart ?? 1200;
    const f1 = options.freqEnd ?? f0;
    filter.frequency.setValueAtTime(Math.max(30, f0), start);
    if (f1 !== f0)
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, f1), start + duration);
    const gain = ctx.createGain();
    const peak = Math.max(0.0001, options.gain ?? 0.15);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
    source.start(start);
    source.stop(start + duration + 0.03);
  }

  sfx(name: SfxName): void {
    const ctx = this.ctx;
    if (!ctx || !this.unlocked) return;
    const t = ctx.currentTime + 0.005;

    switch (name) {
      case 'ui':
        this.tone(720, t, 0.055, { type: 'square', gain: 0.1 });
        this.tone(1040, t + 0.045, 0.07, { type: 'square', gain: 0.09 });
        return;
      case 'join':
        [68, 72, 76, 79].forEach((midi, index) => {
          this.tone(frequency(midi), t + index * 0.07, 0.16, { type: 'triangle', gain: 0.2 });
          this.tone(frequency(midi + 12), t + index * 0.07, 0.12, { type: 'square', gain: 0.05 });
        });
        return;
      case 'error':
        this.tone(220, t, 0.14, { type: 'square', gain: 0.12, slideTo: 160 });
        this.tone(150, t + 0.13, 0.2, { type: 'square', gain: 0.11, slideTo: 95 });
        return;
      case 'tick':
        this.tone(760, t, 0.075, { type: 'square', gain: 0.16 });
        return;
      case 'go':
        [84, 88, 91, 96].forEach((midi) => {
          this.tone(frequency(midi), t, 0.34, { type: 'square', gain: 0.085 });
        });
        this.noise(t, 0.25, { type: 'highpass', freqStart: 3000, gain: 0.05 });
        return;
      case 'start':
        this.tone(330, t, 0.32, { type: 'triangle', gain: 0.22, slideTo: 990 });
        [76, 81, 88].forEach((midi) => {
          this.tone(frequency(midi), t + 0.3, 0.42, { type: 'square', gain: 0.085 });
        });
        return;
      case 'bomb':
        this.tone(170, t, 0.16, { type: 'sine', gain: 0.42, slideTo: 48 });
        this.noise(t, 0.07, { type: 'lowpass', freqStart: 700, freqEnd: 180, gain: 0.12 });
        this.tone(520, t, 0.04, { type: 'square', gain: 0.06 });
        return;
      case 'explosion': {
        const pitch = 0.9 + Math.random() * 0.25;
        this.noise(t, 0.46, {
          type: 'lowpass',
          freqStart: 2200 * pitch,
          freqEnd: 160,
          gain: 0.42,
        });
        this.tone(115 * pitch, t, 0.4, { type: 'sine', gain: 0.52, slideTo: 34 });
        this.noise(t + 0.03, 0.22, { type: 'bandpass', freqStart: 520, freqEnd: 200, gain: 0.18 });
        this.tone(240, t, 0.12, { type: 'sawtooth', gain: 0.08, slideTo: 70 });
        return;
      }
      case 'powerup':
        [84, 88, 91, 96].forEach((midi, index) => {
          this.tone(frequency(midi), t + index * 0.055, 0.14, {
            type: 'triangle',
            gain: 0.22,
          });
          this.tone(frequency(midi), t + index * 0.055, 0.08, { type: 'square', gain: 0.04 });
        });
        return;
      case 'death':
        this.tone(520, t, 0.5, { type: 'sawtooth', gain: 0.12, slideTo: 110 });
        this.tone(260, t + 0.05, 0.45, { type: 'square', gain: 0.07, slideTo: 62 });
        this.noise(t, 0.18, { type: 'lowpass', freqStart: 900, freqEnd: 200, gain: 0.1 });
        return;
      case 'emote':
        this.tone(560, t, 0.09, { type: 'sine', gain: 0.18, slideTo: 920 });
        return;
      case 'victory': {
        const fanfare: Array<[number, number, number]> = [
          [72, 0, 0.14],
          [76, 0.14, 0.14],
          [79, 0.28, 0.14],
          [84, 0.42, 0.2],
          [79, 0.64, 0.12],
          [84, 0.78, 0.65],
          [88, 0.78, 0.65],
          [91, 0.78, 0.65],
        ];
        for (const [midi, offset, dur] of fanfare) {
          this.tone(frequency(midi), t + offset, dur, { type: 'triangle', gain: 0.22 });
          this.tone(frequency(midi), t + offset, dur * 0.8, { type: 'square', gain: 0.055 });
        }
        return;
      }
      case 'defeat': {
        const notes: Array<[number, number]> = [
          [64, 0],
          [60, 0.17],
          [57, 0.34],
          [53, 0.51],
          [45, 0.72],
        ];
        for (const [midi, offset] of notes) {
          this.tone(frequency(midi), t + offset, 0.24, { type: 'triangle', gain: 0.2 });
          this.tone(frequency(midi - 12), t + offset, 0.24, { type: 'square', gain: 0.05 });
        }
        return;
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /*                              Musique boucle                         */
  /* ------------------------------------------------------------------ */

  private startScheduler(): void {
    const ctx = this.ctx;
    if (!ctx || this.schedulerTimer !== null) return;
    this.step = 0;
    this.nextStepTime = ctx.currentTime + 0.12;
    this.schedulerTimer = window.setInterval(() => this.pump(), 55);
  }

  private pump(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const track = TRACKS[this.scene];
    const stepDuration = 60 / track.bpm / 4;
    if (this.nextStepTime < ctx.currentTime - 0.1) {
      this.nextStepTime = ctx.currentTime + 0.04;
    }
    while (this.nextStepTime < ctx.currentTime + 0.22) {
      this.playStep(track, this.step, this.nextStepTime, stepDuration);
      this.nextStepTime += stepDuration;
      this.step = (this.step + 1) % track.lead.length;
    }
  }

  private playStep(track: Track, step: number, time: number, stepDuration: number): void {
    const musicBus = this.musicBus;
    const leadSend = this.leadSend;
    if (!this.ctx || !musicBus || !leadSend) return;

    const lead = track.lead[step];
    if (lead !== null && lead !== undefined) {
      this.tone(frequency(lead), time, stepDuration * 1.7, {
        type: 'square',
        gain: 0.058,
        bus: leadSend,
        attack: 0.012,
      });
    }

    const bass = track.bass[step];
    if (bass !== null && bass !== undefined) {
      this.tone(frequency(bass), time, stepDuration * 1.55, {
        type: 'triangle',
        gain: 0.14,
        bus: musicBus,
        attack: 0.01,
      });
    }

    const arp = track.arp[step];
    if (arp !== null && arp !== undefined) {
      this.tone(frequency(arp), time, stepDuration * 0.85, {
        type: 'triangle',
        gain: 0.055,
        bus: musicBus,
      });
    }

    // Batterie.
    const position = step % 16;
    if (track.drums === 'menu') {
      if (position % 8 === 0) {
        this.tone(120, time, 0.11, { type: 'sine', gain: 0.2, slideTo: 46, bus: musicBus });
      }
      if (position % 8 === 4) {
        this.noise(time, 0.06, { type: 'bandpass', freqStart: 1700, gain: 0.035, bus: musicBus });
      }
      if (position % 2 === 0) {
        this.noise(time, 0.025, { type: 'highpass', freqStart: 6500, gain: 0.018, bus: musicBus });
      }
    } else {
      if (position % 8 === 0 || position % 8 === 6) {
        this.tone(150, time, 0.1, { type: 'sine', gain: 0.24, slideTo: 48, bus: musicBus });
      }
      if (position % 8 === 4) {
        this.noise(time, 0.09, {
          type: 'bandpass',
          freqStart: 1900,
          freqEnd: 1200,
          gain: 0.085,
          bus: musicBus,
        });
      }
      if (position % 2 === 0) {
        this.noise(time, 0.03, { type: 'highpass', freqStart: 7000, gain: 0.028, bus: musicBus });
      }
      if (step === 0) {
        this.noise(time, 0.32, {
          type: 'highpass',
          freqStart: 5000,
          freqEnd: 2500,
          gain: 0.05,
          bus: musicBus,
        });
      }
    }
  }
}

export const sound = new SoundManager();

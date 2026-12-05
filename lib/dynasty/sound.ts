export type SoundPreferences = {
  enabled: boolean;
  commentary: boolean;
  effects: number;
  music: number;
  ambience: number;
};
export type Cue =
  | 'tap'
  | 'confirm'
  | 'advance'
  | 'signed'
  | 'missed'
  | 'champion'
  | 'reveal'
  | 'win'
  | 'loss'
  | 'trophy';
/** Sound is on from the first tap, like a console game; the header mute turns it off. */
export const DEFAULT_SOUND: SoundPreferences = {
  enabled: true,
  commentary: true,
  effects: 0.5,
  music: 0.2,
  ambience: 0,
};
export function soundPreferences(value: unknown): SoundPreferences {
  const p = (value && typeof value === 'object' ? value : {}) as Partial<SoundPreferences>;
  const volume = (n: unknown, fallback: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : fallback;
  return {
    enabled: p.enabled === undefined ? DEFAULT_SOUND.enabled : p.enabled === true,
    commentary: p.commentary === undefined ? DEFAULT_SOUND.commentary : p.commentary === true,
    effects: volume(p.effects, DEFAULT_SOUND.effects),
    music: volume(p.music, DEFAULT_SOUND.music),
    ambience: volume(p.ambience, DEFAULT_SOUND.ambience),
  };
}
export class GameSound {
  private prefs: SoundPreferences = DEFAULT_SOUND;
  private listeners = new Set<() => void>();
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private effectGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private ambient: AudioBufferSourceNode | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private voices = new Set<OscillatorNode>();
  private bar = 0;
  private hydrated = false;
  private lastCue = -1;
  getSnapshot = () => this.prefs;
  getServerSnapshot = () => DEFAULT_SOUND;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  hydrate() {
    if (this.hydrated || typeof window === 'undefined') return;
    this.hydrated = true;
    try {
      this.prefs = soundPreferences(JSON.parse(localStorage.getItem('cfb-sound-v1') || 'null'));
    } catch {}
    this.emit();
    document.addEventListener('visibilitychange', this.visibility);
    window.addEventListener('pagehide', this.hide);
    document.addEventListener('pointerdown', this.gesture, { capture: true });
    document.addEventListener('keydown', this.gesture, { capture: true });
  }
  private emit() {
    for (const fn of this.listeners) fn();
  }
  private gesture = () => {
    if (this.prefs.enabled && !document.hidden) this.unlock();
  };
  private visibility = () => {
    if (document.hidden) this.pause();
    else if (this.prefs.enabled && this.context) {
      void this.context
        .resume()
        .then(() => this.background())
        .catch(() => {});
    }
  };
  private hide = () => this.pause();
  private pause() {
    for (const o of this.voices)
      try {
        o.stop();
      } catch {}
    this.voices.clear();
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.stopAmbience();
    if (this.context?.state === 'running') void this.context.suspend().catch(() => {});
  }
  set(values: Partial<SoundPreferences>) {
    const previous = this.prefs;
    this.prefs = soundPreferences({ ...this.prefs, ...values });
    try {
      localStorage.setItem('cfb-sound-v1', JSON.stringify(this.prefs));
    } catch {}
    this.apply();
    if (this.prefs.enabled) {
      this.unlock();
      if (this.timer && previous.music === 0 && this.prefs.music > 0) this.pad();
    } else this.pause();
    this.emit();
  }
  unlock() {
    if (typeof window === 'undefined' || !this.prefs.enabled || document.hidden) return;
    try {
      if (!this.context) {
        const C =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!C) return;
        this.context = new C();
        this.master = this.context.createGain();
        this.master.gain.value = 0.3;
        this.master.connect(this.context.destination);
        this.effectGain = this.context.createGain();
        this.musicGain = this.context.createGain();
        this.ambientGain = this.context.createGain();
        for (const g of [this.effectGain, this.musicGain, this.ambientGain]) g.connect(this.master);
        this.apply();
      }
      void this.context
        .resume()
        .then(() => this.background())
        .catch(() => {});
    } catch {
      /* Audio is optional: game actions never depend on device support. */
    }
  }
  private apply() {
    if (!this.context) return;
    const t = this.context.currentTime;
    this.effectGain?.gain.setTargetAtTime(this.prefs.enabled ? this.prefs.effects : 0, t, 0.035);
    this.musicGain?.gain.setTargetAtTime(this.prefs.enabled ? this.prefs.music : 0, t, 0.15);
    this.ambientGain?.gain.setTargetAtTime(this.prefs.enabled ? this.prefs.ambience : 0, t, 0.3);
    if (this.prefs.ambience === 0) this.stopAmbience();
  }
  private tone(
    freq: number,
    start: number,
    length: number,
    volume: number,
    group: GainNode,
    type: OscillatorType = 'sine',
    cutoff = 0,
  ) {
    const c = this.context!;
    const o = c.createOscillator(),
      g = c.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(volume, start + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, start + length);
    // Sawtooth stabs go through a lowpass so they read as brass, not a buzzer.
    let filter: BiquadFilterNode | null = null;
    try {
      if (cutoff && c.createBiquadFilter) {
        filter = c.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = cutoff;
      }
    } catch {
      filter = null;
    }
    if (filter) {
      o.connect(filter);
      filter.connect(g);
    } else o.connect(g);
    g.connect(group);
    this.voices.add(o);
    o.start(start);
    o.stop(start + length + 0.03);
    o.onended = () => {
      this.voices.delete(o);
      o.disconnect();
      filter?.disconnect();
      g.disconnect();
    };
  }
  play(cue: Cue) {
    const c = this.context;
    if (
      !this.prefs.enabled ||
      !c ||
      c.state !== 'running' ||
      document.hidden ||
      !this.effectGain ||
      this.prefs.effects === 0
    )
      return;
    const now = c.currentTime;
    if (now - this.lastCue < 0.06) return;
    this.lastCue = now;
    const fx = this.effectGain!;
    // Each cue is a short orchestration: brass-like stabs, a kick, crowd noise and a cymbal.
    const brass = (notes: number[], at: number, len: number, vol = 0.16) =>
      notes.forEach((n, i) => {
        this.tone(n, now + at + i * 0.02, len, vol, fx, 'sawtooth', 2400);
        this.tone(n / 2, now + at + i * 0.02, len, vol * 0.5, fx, 'triangle');
      });
    switch (cue) {
      case 'tap':
        this.tone(1250, now, 0.05, 0.05, fx, 'triangle');
        this.noise(now, 0.04, 0.05, 'highpass', 3500);
        break;
      case 'confirm':
        this.tone(660, now, 0.12, 0.12, fx, 'triangle');
        this.tone(990, now + 0.07, 0.18, 0.1, fx, 'triangle');
        break;
      case 'advance':
        this.noise(now, 0.45, 0.12, 'bandpass', 900, 3200);
        brass([294, 440], 0.12, 0.35, 0.1);
        break;
      case 'reveal':
        this.kick(now, 0.5);
        this.noise(now, 0.9, 0.08, 'highpass', 6000);
        this.tone(440, now + 0.05, 0.6, 0.08, fx, 'triangle');
        break;
      case 'signed':
        this.kick(now, 0.7);
        brass([392, 494, 587], 0.06, 0.55, 0.13);
        this.tone(784, now + 0.18, 0.5, 0.08, fx, 'triangle');
        break;
      case 'missed':
        this.tone(330, now, 0.3, 0.12, fx, 'triangle');
        this.tone(262, now + 0.16, 0.45, 0.12, fx, 'triangle');
        break;
      case 'win':
        this.crowd(now, 2.4, 0.22);
        brass([392, 494, 587], 0.05, 0.3, 0.12);
        brass([523, 659, 784], 0.32, 0.6, 0.14);
        break;
      case 'loss':
        this.crowd(now, 1.4, 0.08, 500);
        this.tone(220, now + 0.05, 0.6, 0.1, fx, 'triangle');
        this.tone(196, now + 0.35, 0.8, 0.1, fx, 'triangle');
        break;
      case 'trophy':
        this.kick(now, 0.8);
        this.noise(now + 0.02, 1.6, 0.12, 'highpass', 5000);
        this.crowd(now, 3, 0.2);
        brass([349, 440, 523], 0.05, 0.25, 0.13);
        brass([392, 494, 587], 0.3, 0.25, 0.13);
        brass([523, 659, 784, 1047], 0.55, 1.1, 0.15);
        break;
      case 'champion':
        this.kick(now, 1);
        this.kick(now + 0.55, 1);
        this.noise(now + 0.55, 2.4, 0.14, 'highpass', 4500);
        this.crowd(now, 4.5, 0.28);
        brass([392, 494, 587], 0.05, 0.22, 0.14);
        brass([392, 494, 587], 0.3, 0.22, 0.14);
        brass([523, 659, 784, 1047], 0.55, 1.6, 0.16);
        break;
    }
  }
  /** A filtered noise burst: crowd, cymbals and whooshes. Optional on minimal audio stacks. */
  private noise(
    start: number,
    length: number,
    volume: number,
    type: BiquadFilterType,
    freq: number,
    sweepTo?: number,
  ) {
    const c = this.context!;
    try {
      const b = c.createBuffer(1, Math.ceil(c.sampleRate * length), c.sampleRate),
        d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = c.createBufferSource(),
        f = c.createBiquadFilter(),
        g = c.createGain();
      src.buffer = b;
      f.type = type;
      f.frequency.setValueAtTime(freq, start);
      if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, start + length);
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(volume, start + Math.min(0.08, length / 4));
      g.gain.exponentialRampToValueAtTime(0.0001, start + length);
      src.connect(f);
      f.connect(g);
      g.connect(this.effectGain!);
      src.start(start);
      src.stop(start + length + 0.05);
      src.onended = () => {
        src.disconnect();
        f.disconnect();
        g.disconnect();
      };
    } catch {
      /* Noise is decoration; the tones still play. */
    }
  }
  /** A stadium roar that swells and fades. */
  private crowd(start: number, length: number, volume: number, freq = 1100) {
    this.noise(start, length, volume, 'bandpass', freq * 0.7, freq * 1.3);
  }
  /** A bass drum hit. */
  private kick(start: number, volume: number) {
    const c = this.context!;
    const o = c.createOscillator(),
      g = c.createGain();
    o.type = 'sine';
    o.frequency.value = 120;
    o.frequency.setValueAtTime?.(140, start);
    o.frequency.exponentialRampToValueAtTime?.(45, start + 0.25);
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(volume * 0.5, start + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 0.4);
    o.connect(g);
    g.connect(this.effectGain!);
    this.voices.add(o);
    o.start(start);
    o.stop(start + 0.45);
    o.onended = () => {
      this.voices.delete(o);
      o.disconnect();
      g.disconnect();
    };
  }
  private background() {
    if (!this.context || !this.prefs.enabled || document.hidden || this.context.state !== 'running')
      return;
    if (this.prefs.ambience > 0 && !this.ambient) this.startAmbience();
    if (this.timer) return;
    this.pad();
    this.timer = setInterval(() => {
      if (this.context?.state === 'running' && !document.hidden) {
        if (this.prefs.music > 0) this.pad();
        if (this.prefs.ambience > 0 && !this.ambient) this.startAmbience();
      }
    }, 6000);
  }
  private pad() {
    if (!this.context || !this.musicGain || !this.prefs.music) return;
    const chords = [
        [130.81, 164.81, 196],
        [110, 130.81, 164.81],
        [87.31, 130.81, 174.61],
        [98, 146.83, 196],
      ],
      chord = chords[this.bar++ % chords.length],
      now = this.context.currentTime;
    chord.forEach((n, i) => this.tone(n, now + i * 0.12, 5.8, 0.055, this.musicGain!, 'triangle'));
    this.tone(chord[0] * 2, now + 2, 2.8, 0.035, this.musicGain);
  }
  private startAmbience() {
    const c = this.context;
    if (!c || !this.ambientGain) return;
    const b = c.createBuffer(1, c.sampleRate * 4, c.sampleRate),
      data = b.getChannelData(0);
    let smoothed = 0;
    for (let i = 0; i < data.length; i++) {
      smoothed = (smoothed + (Math.random() * 2 - 1) * 0.025) / 1.025;
      data[i] = smoothed * 1.5;
    }
    const source = c.createBufferSource(),
      filter = c.createBiquadFilter();
    source.buffer = b;
    source.loop = true;
    filter.type = 'lowpass';
    filter.frequency.value = 850;
    source.connect(filter);
    filter.connect(this.ambientGain);
    source.start();
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
    };
    this.ambient = source;
  }
  private stopAmbience() {
    if (this.ambient) {
      try {
        this.ambient.stop();
      } catch {}
      this.ambient = null;
    }
  }
}
export const gameSound = new GameSound();

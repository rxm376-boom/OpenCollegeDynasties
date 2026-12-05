// The live game's sounds: a hit, a kick and the whistle made in the browser, and the crowd from a
// real stadium recording (public/audio/crowd.mp3, credited in public/audio/CREDITS.md), heard
// under the whole game and roaring on a big play. Quiet until the person has touched the page
// (browsers start audio only then), and as loud as the game's Sound setting.
import { gameSound } from '../../../lib/dynasty/sound';

let ctx: AudioContext | null = null;
let effects: GainNode;
/** The game's Sound setting as a gain: off is silent, the effects volume as designed at half. */
const volume = () => {
  const p = gameSound.getSnapshot();
  return p.enabled ? p.effects * 2 : 0;
};
export function liveAudioContext() {
  if (typeof window === 'undefined') return null;
  try {
    const Audio =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Audio) return null;
    if (!ctx) {
      const a = new Audio();
      effects = a.createGain();
      effects.gain.value = gameSound.getSnapshot().enabled ? 1 : 0;
      effects.connect(a.destination);
      gameSound.subscribe(() => {
        effects.gain.setTargetAtTime(gameSound.getSnapshot().enabled ? 1 : 0, a.currentTime, 0.01);
      });
      ctx = a;
    }
    if (ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}
function noise(a: AudioContext, seconds: number) {
  const b = a.createBuffer(1, Math.ceil(a.sampleRate * seconds), a.sampleRate),
    d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = a.createBufferSource();
  s.buffer = b;
  return s;
}
function burst(freq: number, q: number, gain: number, seconds: number, attack = 0.005) {
  const a = liveAudioContext(),
    v = volume();
  if (!a || !v) return;
  gain *= v;
  const s = noise(a, seconds),
    f = a.createBiquadFilter(),
    g = a.createGain(),
    t = a.currentTime;
  f.type = 'lowpass';
  f.frequency.value = freq;
  f.Q.value = q;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  s.connect(f).connect(g).connect(effects);
  s.start();
}
export const sound = {
  /** A hit, louder with its force (0 to 1). */
  hit(force = 0.5) {
    burst(380 + force * 300, 1.2, 0.18 + force * 0.35, 0.18);
  },
  /** A kick: a sharper crack on a perfect strike. */
  kick(perfect = false) {
    burst(perfect ? 2400 : 1400, 2, perfect ? 0.5 : 0.35, 0.12, 0.002);
  },
  whistle() {
    const a = liveAudioContext(),
      v = volume();
    if (!a || !v) return;
    const o = a.createOscillator(),
      g = a.createGain(),
      t = a.currentTime;
    o.frequency.value = 2900;
    o.type = 'triangle';
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.08 * v, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(g).connect(effects);
    o.start();
    o.stop(t + 0.4);
  },
  /** The crowd's roar on a big play (0 to 1): the home crowd's full roar, or the visitors' few
   *  fans, muffled across the stadium. */
  crowd(level = 0.5, mix = 1) {
    const a = liveAudioContext();
    if (!a || !volume()) return;
    void recording(a).then((buf) => {
      const v = volume();
      if (!buf || !v || document.hidden) return;
      const src = a.createBufferSource(),
        f = a.createBiquadFilter(),
        g = a.createGain(),
        t = a.currentTime,
        peak = (0.12 + level * 0.55) * v * mix;
      src.buffer = buf;
      // a different stretch of the crowd each time, a touch faster or slower
      src.playbackRate.value = 0.94 + Math.random() * 0.12;
      f.type = 'lowpass';
      f.frequency.value = 1400 + level * 12000;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.35);
      g.gain.setValueAtTime(peak, t + 1.2);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
      src.connect(f).connect(g).connect(effects);
      src.start(t, LOOP_START + Math.random() * 8, 3.6);
    });
  },
  /** The crowd under the game, from 0 (silent) to 1 (as loud as the stands get). It eases to a
   *  new level over a second, so a big play's roar rides on top of it. */
  stands(level: number, mix = 1) {
    stands.on = true;
    const v = volume();
    if (Math.abs(level - stands.level) < 0.01 && v * mix === stands.volume) return;
    stands.level = level;
    stands.volume = v * mix;
    const a = liveAudioContext();
    if (!a) return;
    if (!stands.node) {
      if (stands.loading) return;
      stands.loading = true;
      void recording(a).then((buf) => {
        stands.loading = false;
        // the game may have gone while the recording loaded
        if (!buf || !stands.on) return;
        stands.node = standsNode(a, buf);
        stands.apply(a);
      });
      return;
    }
    stands.apply(a);
  },
  /** The game is over or gone: the crowd fades out. */
  standsOff() {
    const n = stands.node;
    stands.node = null;
    stands.on = false;
    stands.level = stands.volume = 0;
    if (!n || !ctx) return;
    n.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
    window.setTimeout(n.stop, 2000);
  },
};

/** Where the recording loops: it holds a 12-second loop with its start repeated after its end,
 *  so the loop sits inside the file clear of any silence the decoder adds at either end. */
const LOOP_START = 0.2,
  LOOP_END = 12.2;
let crowdFile: Promise<AudioBuffer | null> | null = null;
/** The stadium recording, fetched and decoded once. Null where the device can't fetch it
 *  (offline before it was ever loaded): the game plays on without its crowd. */
function recording(a: AudioContext) {
  return (crowdFile ??= fetch('/audio/crowd.mp3')
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(Error(String(r.status)))))
    .then((b) => a.decodeAudioData(b))
    .catch(() => null));
}

type Stands = { gain: AudioParam; tone: AudioParam; stop: () => void };
const stands = {
  node: null as Stands | null,
  /** A game is up: the crowd belongs under it. */
  on: false,
  loading: false,
  level: 0,
  volume: 0,
  /** A quiet crowd is a murmur from across the stadium; a loud one is the full roar. */
  apply(a: AudioContext) {
    const n = this.node;
    if (!n) return;
    const t = a.currentTime;
    n.gain.setTargetAtTime(this.level * 0.5 * this.volume, t, 0.45);
    n.tone.setTargetAtTime(500 + this.level ** 1.5 * 11500, t, 0.45);
  },
};
function standsNode(a: AudioContext, buf: AudioBuffer): Stands {
  const src = a.createBufferSource(),
    f = a.createBiquadFilter(),
    g = a.createGain();
  src.buffer = buf;
  src.loop = true;
  src.loopStart = LOOP_START;
  src.loopEnd = LOOP_END;
  f.type = 'lowpass';
  f.frequency.value = 500;
  g.gain.value = 0;
  src.connect(f).connect(g).connect(effects);
  src.start(0, LOOP_START);
  return {
    gain: g.gain,
    tone: f.frequency,
    stop: () => {
      src.stop();
      g.disconnect();
    },
  };
}

/** A short buzz on contact, a catch or a kick, where the browser allows it. */
export function buzz(ms = 25) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* no haptics here */
  }
}

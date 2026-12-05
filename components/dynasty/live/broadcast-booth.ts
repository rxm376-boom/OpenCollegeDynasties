import { gameSound } from '../../../lib/dynasty/sound';
import { liveAudioContext } from './sound';

type Catalog = Record<string, string[]>;
export type FactContext = {
  prefix: string;
  facts: ReadonlySet<string>;
  current?: () => boolean;
};
export type BroadcastCue = {
  topic: string;
  priority: number;
  analysis?: string;
  variants?: string[];
  color?: boolean;
  analysisVariants?: string[];
  current?: () => boolean;
  context?: FactContext;
  analysisContext?: FactContext;
  maxDelayMs?: number;
  followUp?: BroadcastCue;
  graceMs?: number;
};
type Queued = BroadcastCue & {
  expires: number;
  deadline?: number;
  color?: boolean;
  room?: boolean;
};
/** An archived take is eligible only when every fact in its context is present. */
export function matchingTakes(catalog: Catalog, context: FactContext): string[] {
  const result = new Set<string>();
  for (const [topic, files] of Object.entries(catalog)) {
    if (
      topic.startsWith(context.prefix) &&
      topic
        .slice(context.prefix.length)
        .split('+')
        .every((fact) => context.facts.has(fact))
    )
      for (const file of files) result.add(file);
  }
  return [...result];
}
type Playing = { source: AudioBufferSourceNode; gain: GainNode; endsAt: number };
const callGraceMs = 2400;
const analysisCooldownMs = 3500;
const analysisWindowMs = 10000;
const roomGapMs = 1900;
const topicCooldownMs = 18000;
const volume = () => {
  const prefs = gameSound.getSnapshot();
  return prefs.enabled && prefs.commentary ? Math.min(1.25, prefs.effects * 1.7) : 0;
};

/** Plays commentary one line at a time and keeps the next call and analysis current. */
export class BroadcastBooth {
  private catalog?: Promise<Catalog>;
  private readonly cache = new Map<string, Promise<AudioBuffer | null>>();
  private readonly recent: string[] = [];
  private readonly lastTopic = new Map<string, number>();
  private roomTopics: readonly string[] = [];
  private quietSince = Infinity;
  private pending?: Queued;
  private analysis?: Queued;
  private playing?: Playing;
  private loading = false;
  private sequence = 0;
  private active = false;
  private closed = false;
  private lastColor = -Infinity;
  private callsSinceColor = 0;
  private unsubscribe: () => void;

  constructor(
    private readonly bankUrl: string,
    private readonly studioTakes: Catalog = {},
  ) {
    this.unsubscribe = gameSound.subscribe(() => {
      const level = volume();
      if (level === 0) this.clear();
      else if (this.playing)
        this.playing.gain.gain.setTargetAtTime(
          level,
          this.playing.source.context.currentTime,
          0.025,
        );
    });
    document.addEventListener('pointerdown', this.unlock, true);
    document.addEventListener('keydown', this.unlock, true);
    document.addEventListener('visibilitychange', this.visibility);
  }

  private unlock = () => {
    if (volume() && !document.hidden) liveAudioContext();
  };

  private visibility = () => {
    if (document.hidden) this.update(false);
  };

  get speaking() {
    return !!this.playing;
  }

  /** Room reads are Ziggy clips suitable for this moment, in order of relevance. */
  update(active: boolean, roomTopics: readonly string[] = []) {
    const audible = active && !document.hidden;
    if (this.active && !audible) this.clear();
    const now = performance.now();
    if (audible && !this.active) this.quietSince = now;
    this.active = audible;
    this.roomTopics = roomTopics;
    if (
      audible &&
      !this.playing &&
      !this.loading &&
      (this.pending ||
        (this.analysis && now - this.lastColor >= analysisCooldownMs) ||
        (roomTopics.length && now - this.quietSince >= roomGapMs))
    )
      void this.speak();
  }

  offer(cue: BroadcastCue) {
    if (!this.active || this.closed || !volume()) return false;
    const now = performance.now();
    if (cue.color && (this.playing || now - this.lastColor < analysisCooldownMs)) return false;
    const voice = this.playing;
    const remaining = voice ? Math.max(0, voice.endsAt - voice.source.context.currentTime) : 0;
    // Hold one relevant live call behind the current voice, with time to play after it ends.
    const deadline = now + (cue.maxDelayMs ?? Infinity);
    if (!this.pending || now >= this.pending.expires || cue.priority >= this.pending.priority)
      this.pending = {
        ...cue,
        deadline,
        expires: Math.min(deadline, now + remaining * 1000 + (cue.graceMs ?? callGraceMs)),
      };
    void this.speak();
    return true;
  }

  offerAnalysis(context: FactContext, priority: number) {
    if (!this.active || this.closed || !volume() || context.current?.() === false) return;
    const now = performance.now();
    if (!this.analysis || this.analysis.expires <= now || priority >= this.analysis.priority) {
      this.analysis = {
        context,
        topic: context.prefix,
        priority,
        color: true,
        expires: now + analysisWindowMs,
      };
      void this.speak();
    }
  }

  private takeNext(now: number) {
    if (this.pending && (now >= this.pending.expires || this.pending.current?.() === false))
      this.pending = undefined;
    if (
      this.analysis &&
      (now >= this.analysis.expires || this.analysis.context?.current?.() === false)
    )
      this.analysis = undefined;
    if (
      this.analysis &&
      now - this.lastColor >= analysisCooldownMs &&
      (!this.pending || this.pending.priority < 4 || this.callsSinceColor >= 2)
    ) {
      const next = this.analysis;
      this.analysis = undefined;
      return next;
    }
    if (this.pending) {
      const next = this.pending;
      this.pending = undefined;
      return next;
    }
    if (this.analysis || now - this.quietSince < roomGapMs || !this.roomTopics.length) return;
    const topic = this.roomTopics.find(
      (candidate) => now - (this.lastTopic.get(candidate) ?? -Infinity) >= topicCooldownMs,
    );
    // Also back off when all the relevant clips were heard recently.
    this.quietSince = now;
    if (topic) return { topic, priority: 0, color: true, room: true, expires: now + roomGapMs };
  }

  private async speak() {
    if (this.playing || this.loading || !this.active || !volume()) return;
    const context = liveAudioContext();
    if (context?.state !== 'running') return;
    const line = this.takeNext(performance.now());
    if (!line) return;
    this.loading = true;
    const ticket = this.sequence;
    try {
      this.catalog ??= fetch(this.bankUrl + 'cues.json')
        .then((response) => (response.ok ? (response.json() as Promise<Catalog>) : {}))
        .catch(() => ({}));
      const catalog = await this.catalog;
      const choices = [...new Set([line.topic, ...(line.variants ?? [])])]
        .map((topic) => this.studioTakes[topic] ?? catalog[topic] ?? [])
        .filter((files) => files.length > 0);
      const fresh = choices
        .map((files) => files.filter((file) => !this.recent.includes(file)))
        .filter((files) => files.length > 0);
      const archived = line.context ? matchingTakes(catalog, line.context) : [];
      const available = archived.filter((file) => !this.recent.includes(file));
      const pools = fresh.length ? fresh : choices;
      const takes =
        available.length && (!pools.length || Math.random() < 0.85)
          ? available
          : (pools[Math.floor(Math.random() * pools.length)] ?? archived);
      const take = takes[Math.floor(Math.random() * takes.length)];
      const buffer = take && (await this.load(context, take));
      if (
        !take ||
        !buffer ||
        ticket !== this.sequence ||
        !this.active ||
        context.state !== 'running' ||
        !volume() ||
        line.current?.() === false ||
        line.context?.current?.() === false ||
        (line.room && (this.pending || !this.roomTopics.includes(line.topic))) ||
        performance.now() >= line.expires
      )
        return;
      this.recent.push(take);
      if (this.recent.length > 24) this.recent.shift();
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = buffer;
      gain.gain.value = volume();
      source.connect(gain).connect(context.destination);
      const delay = line.color ? 0.27 : 0.08;
      const start = context.currentTime + delay;
      this.playing = { source, gain, endsAt: start + buffer.duration };
      const now = performance.now();
      this.lastTopic.set(line.topic, now);
      if (this.pending)
        this.pending.expires = Math.min(
          this.pending.deadline ?? Infinity,
          Math.max(
            this.pending.expires,
            now + (delay + buffer.duration) * 1000 + (this.pending.graceMs ?? callGraceMs),
          ),
        );
      if (line.color) {
        this.lastColor = now;
        this.callsSinceColor = 0;
      } else this.callsSinceColor++;
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
        if (this.playing?.source !== source) return;
        this.playing = undefined;
        this.quietSince = performance.now();
        // Keep an eligible analysis read even when another Nova call is already waiting.
        if (
          (line.analysis || line.analysisVariants?.length || line.analysisContext) &&
          (!this.analysis ||
            this.quietSince >= this.analysis.expires ||
            line.priority >= this.analysis.priority)
        )
          this.analysis = {
            topic: line.analysis ?? line.analysisVariants?.[0] ?? line.analysisContext!.prefix,
            context: line.analysisContext,
            variants: line.analysisVariants,
            color: true,
            priority: line.priority,
            expires: this.quietSince + analysisWindowMs,
          };
        if (line.followUp) this.offer(line.followUp);
        else void this.speak();
      };
      source.start(start);
    } finally {
      this.loading = false;
      void this.speak();
    }
  }

  private load(context: AudioContext, file: string) {
    let data = this.cache.get(file);
    if (data) return data;
    data = fetch(this.bankUrl + file)
      .then((response) => {
        if (!response.ok) throw Error(String(response.status));
        return response.arrayBuffer();
      })
      .then((bytes) => context.decodeAudioData(bytes))
      .catch(() => {
        this.cache.delete(file);
        return null;
      });
    this.cache.set(file, data);
    if (this.cache.size > 20) this.cache.delete(this.cache.keys().next().value!);
    return data;
  }

  private stopVoice() {
    const voice = this.playing;
    this.playing = undefined;
    if (!voice) return;
    const now = voice.source.context.currentTime;
    voice.gain.gain.setTargetAtTime(0, now, 0.018);
    voice.source.stop(now + 0.08);
  }

  private clear() {
    this.sequence++;
    this.pending = undefined;
    this.analysis = undefined;
    this.quietSince = performance.now();
    this.stopVoice();
  }

  dispose() {
    this.closed = true;
    this.active = false;
    this.clear();
    this.unsubscribe();
    document.removeEventListener('pointerdown', this.unlock, true);
    document.removeEventListener('keydown', this.unlock, true);
    document.removeEventListener('visibilitychange', this.visibility);
  }
}

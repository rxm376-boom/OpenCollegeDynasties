import type { AnimationClip } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { basketballFinishBankForClip, basketballFinishPhases } from './basketball-binding';

async function unpack(response: Response) {
  const data = await response.arrayBuffer();
  const bytes = new Uint8Array(data);
  // Static servers may send Content-Encoding: gzip and decompress the file for fetch.
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return data;
  if (typeof DecompressionStream !== 'undefined')
    return new Response(
      new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')),
    ).arrayBuffer();
  const { gunzipSync } = await import('three/addons/libs/fflate.module.js');
  return Uint8Array.from(gunzipSync(bytes)).buffer;
}

/** A single court or preview owns its requested tracks and releases them with its scene. */
export class BasketballFinishBank {
  readonly clips = new Map<string, AnimationClip>();
  private readonly abort = new AbortController();
  private readonly banks = new Map<string, Promise<void>>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly performances = new Map<string, boolean>();
  private readonly failed = new Map<string, number>();

  load(id: string, priority: RequestPriority = 'auto') {
    let request = this.pending.get(id);
    if (request) return request;
    const phases = basketballFinishPhases[id];
    if (!phases) return Promise.reject(new Error('Unknown basketball finish ' + id));
    const urls = new Set(phases.map(({ clip }) => basketballFinishBankForClip[clip]));
    request = Promise.all(Array.from(urls, (url) => this.loadBank(url, priority)))
      .then(() => {
        for (const { clip } of phases)
          if (!this.clips.has(clip) || !this.clips.has(clip + '-mirror'))
            throw new Error('Incomplete finish bank for ' + clip);
      })
      .catch((error) => {
        this.failed.set(id, performance.now());
        this.pending.delete(id);
        throw error;
      });
    this.pending.set(id, request);
    return request;
  }

  private loadBank(url: string, priority: RequestPriority) {
    let bank = this.banks.get(url);
    if (bank) return bank;
    bank = fetch(url, { signal: this.abort.signal, priority })
      .then(async (response) => {
        if (!response.ok) throw new Error('Basketball finish animations unavailable');
        const data = await new GLTFLoader().parseAsync(await unpack(response), '');
        if (this.abort.signal.aborted) return;
        for (const clip of data.animations) this.clips.set(clip.name, clip);
      })
      .catch((error) => {
        this.banks.delete(url);
        throw error;
      });
    this.banks.set(url, bank);
    return bank;
  }

  warm(id?: string) {
    if (
      !id ||
      this.pending.has(id) ||
      performance.now() - (this.failed.get(id) ?? -Infinity) < 3000
    )
      return;
    return this.load(id, 'low').catch(() => {});
  }

  has(id: string) {
    return !!basketballFinishPhases[id]?.every(
      ({ clip }) => this.clips.has(clip) && this.clips.has(clip + '-mirror'),
    );
  }

  /** Hold the chosen performance through release, landing and any outgoing blend. */
  plays(id: string, player: string, instance: number, since: number) {
    const key = JSON.stringify([player, since, instance, id]);
    const previous = this.performances.get(key);
    if (previous !== undefined) return previous;
    // Another player's warmup can already have supplied this take's complete shard.
    const ready = this.has(id);
    if (!ready) this.warm(id);
    this.performances.set(key, ready);
    if (this.performances.size > 256)
      this.performances.delete(this.performances.keys().next().value!);
    return ready;
  }

  dispose() {
    this.abort.abort();
    this.clips.clear();
    this.banks.clear();
    this.pending.clear();
    this.failed.clear();
    this.performances.clear();
  }
}

// Copies a universe file from one player's device to another's, never through storage. Both
// open the universe room (worker/universe-share.ts) for a league and the file's
// fingerprint: a device with the file waits there (`UniverseSeed`), and a device that needs it
// (`copyUniverse`) is introduced to one. The two then talk directly over a WebRTC data channel
// (free public STUN servers find the way); when a network blocks that, the same bytes pass
// through the room. The file travels gzip-compressed, and the copy must match the fingerprint.
import { ICE } from './live/link';
import { fileKey, UNIVERSE_LIMITS, validateUniverse, type UniverseFile } from './universe';

/** Where a universe is shared: a league, with its invite code for invited players. */
export type ShareAddress = { league: string; code?: string };
export type CopyStatus = { state: 'waiting' } | { state: 'copying'; progress: number };
type Socket = Pick<WebSocket, 'send' | 'close' | 'readyState' | 'bufferedAmount'> & {
  onopen: ((e: unknown) => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code?: number }) => void) | null;
};
/** Opens the room's connection; tests pass their own. */
export type Opener = (url: string) => Socket;
const openSocket: Opener = (url) => new WebSocket(url) as unknown as Socket;

const DIRECT_CHUNK = 16 * 1024,
  RELAY_CHUNK = 192 * 1024,
  /** How long a device waits for the direct link before it sends through the room. */
  DIRECT_WAIT = 8000;

export function shareUrl(a: ShareAddress, key: string, have: boolean, origin = location) {
  const proto = origin.protocol === 'https:' ? 'wss:' : 'ws:',
    q = new URLSearchParams({
      league: a.league,
      ...(a.code ? { code: a.code } : {}),
      key,
      have: have ? '1' : '0',
    });
  return `${proto}//${origin.host}/api/universe-share/live?${q}`;
}

async function gzip(text: string) {
  const s = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
/** Unpacks a copy, stopping once it grows past the largest universe a file may hold. */
async function gunzip(bytes: Uint8Array) {
  const reader = new Blob([bytes as BlobPart])
      .stream()
      .pipeThrough(new DecompressionStream('gzip'))
      .getReader(),
    parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > UNIVERSE_LIMITS.text) {
      void reader.cancel();
      throw Error('too big');
    }
    parts.push(value);
  }
  return new TextDecoder().decode(await new Blob(parts as BlobPart[]).arrayBuffer());
}
function toBase64(bytes: Uint8Array) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const later = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A room message: the room's own (`{t:'pair'}`), or another device's, sent as `<from>\n<json>`. */
function readMessage(data: unknown): { from?: string; msg: Record<string, unknown> } | null {
  if (typeof data !== 'string' || data === 'pong') return null;
  const cut = data.indexOf('\n');
  try {
    return cut > 0 && data[0] !== '{'
      ? { from: data.slice(0, cut), msg: JSON.parse(data.slice(cut + 1)) }
      : { msg: JSON.parse(data) };
  } catch {
    return null;
  }
}

/** Keeps a room connection open, reconnecting after drops, until closed. */
class RoomLink {
  ws: Socket | null = null;
  private closed = false;
  private wait = 1000;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private ping: ReturnType<typeof setInterval> | undefined;
  constructor(
    private url: string,
    private open: Opener,
    private onMessage: (m: { from?: string; msg: Record<string, unknown> }) => void,
    private onDrop: () => void,
  ) {
    this.connect();
  }
  private connect() {
    if (this.closed) return;
    const ws = this.open(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.wait = 1000;
      this.ping = setInterval(() => ws.readyState === 1 && ws.send('ping'), 20000);
    };
    ws.onmessage = (e) => {
      const m = readMessage(e.data);
      if (m) this.onMessage(m);
    };
    ws.onclose = () => {
      clearInterval(this.ping);
      if (this.ws === ws) this.ws = null;
      if (this.closed) return;
      this.onDrop();
      this.timer = setTimeout(() => this.connect(), this.wait);
      this.wait = Math.min(this.wait * 2, 15000);
    };
  }
  /** Sends to another device through the room. */
  to(peer: string, msg: Record<string, unknown>) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ ...msg, to: peer }));
  }
  /** Waits while the room's connection has a lot still to send. */
  async drain() {
    while (this.ws && this.ws.readyState === 1 && this.ws.bufferedAmount > 2 * RELAY_CHUNK)
      await later(30);
  }
  close() {
    this.closed = true;
    clearTimeout(this.timer);
    clearInterval(this.ping);
    this.ws?.close();
  }
}

type Sending = { pc?: RTCPeerConnection; stop?: boolean };

/** A device that has the universe, giving copies to devices that ask, until closed. */
export class UniverseSeed {
  private link: RoomLink;
  private packed: Promise<Uint8Array>;
  private peers = new Map<string, Sending>();
  constructor(address: ShareAddress, file: UniverseFile, open: Opener = openSocket, url?: string) {
    this.packed = gzip(JSON.stringify(file));
    this.link = new RoomLink(
      url ?? shareUrl(address, fileKey(file), true),
      open,
      (m) => this.message(m),
      () => this.dropAll(),
    );
  }
  private message({ from, msg }: { from?: string; msg: Record<string, unknown> }) {
    if (!from) {
      if (msg.t === 'gone') this.drop(String(msg.peer));
      else if (msg.t === 'pair') this.peers.set(String(msg.peer), {});
      return;
    }
    const peer = this.peers.get(from);
    if (!peer) return;
    if (msg.t === 'hello') void this.serve(from, peer, !!msg.direct);
    else if (msg.t === 'rtc') void this.signal(peer, msg);
  }
  private drop(id: string) {
    const p = this.peers.get(id);
    if (!p) return;
    p.stop = true;
    p.pc?.close();
    this.peers.delete(id);
  }
  private dropAll() {
    for (const id of [...this.peers.keys()]) this.drop(id);
  }
  private async signal(p: Sending, msg: Record<string, unknown>) {
    try {
      const sdp = msg.sdp as RTCSessionDescriptionInit | undefined;
      if (sdp?.type === 'answer') await p.pc?.setRemoteDescription(sdp);
      else if (msg.ice) await p.pc?.addIceCandidate(msg.ice as RTCIceCandidateInit);
    } catch {
      // a stale answer or candidate: the copy goes through the room
    }
  }
  /** Sends the file to one device: directly when the link comes up, through the room otherwise. */
  private async serve(id: string, p: Sending, direct: boolean) {
    const bytes = await this.packed,
      channel = direct ? await this.directLink(id, p) : null;
    if (p.stop) return;
    if (channel) {
      try {
        channel.send(JSON.stringify({ t: 'meta', size: bytes.length }));
        channel.bufferedAmountLowThreshold = 256 * 1024;
        for (let i = 0; i < bytes.length && !p.stop; i += DIRECT_CHUNK) {
          if (channel.bufferedAmount > 1024 * 1024)
            await new Promise((r) => (channel.onbufferedamountlow = r));
          channel.send(bytes.slice(i, i + DIRECT_CHUNK));
        }
        channel.send(JSON.stringify({ t: 'done' }));
        return;
      } catch {
        // the link broke: start again through the room
      }
    }
    p.pc?.close();
    this.link.to(id, { t: 'meta', size: bytes.length, relay: true });
    for (let i = 0; i < bytes.length && !p.stop; i += RELAY_CHUNK) {
      await this.link.drain();
      this.link.to(id, { t: 'chunk', d: toBase64(bytes.subarray(i, i + RELAY_CHUNK)) });
    }
    if (!p.stop) this.link.to(id, { t: 'done' });
  }
  private async directLink(id: string, p: Sending) {
    if (typeof RTCPeerConnection === 'undefined') return null;
    const pc = new RTCPeerConnection({ iceServers: ICE });
    p.pc = pc;
    pc.onicecandidate = (e) => {
      if (e.candidate) this.link.to(id, { t: 'rtc', ice: e.candidate.toJSON() });
    };
    const dc = pc.createDataChannel('universe', { ordered: true });
    dc.binaryType = 'arraybuffer';
    const opened = new Promise<boolean>((resolve) => {
      dc.onopen = () => resolve(true);
      setTimeout(() => resolve(false), DIRECT_WAIT);
    });
    try {
      await pc.setLocalDescription(await pc.createOffer());
      this.link.to(id, { t: 'rtc', sdp: pc.localDescription });
    } catch {
      return null;
    }
    return (await opened) ? dc : null;
  }
  close() {
    this.dropAll();
    this.link.close();
  }
}

/**
 * Copies the universe with fingerprint `key` from a device that has it. `status` hears whether it
 * is waiting for such a device to come online or copying. Resolves to the checked file.
 */
export function copyUniverse(
  address: ShareAddress,
  key: string,
  status: (s: CopyStatus) => void,
  open: Opener = openSocket,
  url?: string,
): { done: Promise<UniverseFile>; cancel: () => void } {
  let peer = '',
    pc: RTCPeerConnection | null = null,
    size = 0,
    got = 0,
    parts: Uint8Array[] = [],
    finished = false,
    link: RoomLink | null = null;
  const reset = () => {
    pc?.close();
    pc = null;
    peer = '';
    parts = [];
    size = got = 0;
  };
  const done = new Promise<UniverseFile>((resolve, reject) => {
    const finish = (r: { file?: UniverseFile; error?: Error }) => {
      if (finished) return;
      finished = true;
      reset();
      link?.close();
      if (r.file) resolve(r.file);
      else reject(r.error);
    };
    async function complete() {
      const bytes = new Uint8Array(got);
      let at = 0;
      for (const p of parts) {
        bytes.set(p, at);
        at += p.length;
      }
      try {
        const raw = JSON.parse(await gunzip(bytes)) as UniverseFile;
        if (fileKey(raw) !== key) throw Error('mismatch');
        finish({ file: validateUniverse(raw) });
      } catch (e) {
        if ((e as Error).message === 'too big') tooBig();
        else finish({ error: Error('The copied universe didn’t match. Try again.') });
      }
    }
    function tooBig() {
      finish({
        error: Error('This universe is bigger than the game accepts, so it wasn’t copied.'),
      });
    }
    function data(msg: Record<string, unknown> | Uint8Array) {
      if (msg instanceof Uint8Array) {
        parts.push(msg);
        got += msg.length;
      } else if (msg.t === 'meta') {
        parts = [];
        got = 0;
        size = Number(msg.size) || 0;
        if (size > UNIVERSE_LIMITS.gzip) return tooBig();
      } else if (msg.t === 'chunk' && typeof msg.d === 'string') {
        const bytes = fromBase64(msg.d);
        parts.push(bytes);
        got += bytes.length;
      } else if (msg.t === 'done') return void complete();
      // a sender that keeps going past what it promised, or past the cap, is cut off
      if (got > UNIVERSE_LIMITS.gzip || (size && got > size)) return tooBig();
      if (size) status({ state: 'copying', progress: Math.min(1, got / size) });
    }
    async function offer(sdp: RTCSessionDescriptionInit) {
      if (typeof RTCPeerConnection === 'undefined') return;
      pc?.close();
      const from = peer,
        next = new RTCPeerConnection({ iceServers: ICE });
      pc = next;
      next.onicecandidate = (e) => {
        if (e.candidate && peer === from) link?.to(from, { t: 'rtc', ice: e.candidate.toJSON() });
      };
      next.ondatachannel = (e) => {
        e.channel.binaryType = 'arraybuffer';
        e.channel.onmessage = (m) => {
          if (peer !== from) return;
          if (typeof m.data === 'string') {
            try {
              data(JSON.parse(m.data));
            } catch {
              // not a copy message
            }
          } else data(new Uint8Array(m.data as ArrayBuffer));
        };
      };
      try {
        await next.setRemoteDescription(sdp);
        await next.setLocalDescription(await next.createAnswer());
        link?.to(from, { t: 'rtc', sdp: next.localDescription });
      } catch {
        // the copy comes through the room
      }
    }
    link = new RoomLink(
      url ?? shareUrl(address, key, false),
      open,
      ({ from, msg }) => {
        if (finished) return;
        if (!from) {
          if (msg.t === 'wait') status({ state: 'waiting' });
          else if (msg.t === 'pair') {
            reset();
            peer = String(msg.peer);
            status({ state: 'copying', progress: 0 });
            link!.to(peer, { t: 'hello', direct: typeof RTCPeerConnection !== 'undefined' });
          } else if (msg.t === 'gone' && msg.peer === peer) {
            reset();
            status({ state: 'waiting' });
          }
          return;
        }
        if (from !== peer) return;
        if (msg.t === 'rtc') {
          const sdp = msg.sdp as RTCSessionDescriptionInit | undefined;
          if (sdp?.type === 'offer') void offer(sdp);
          else if (msg.ice)
            void pc?.addIceCandidate(msg.ice as RTCIceCandidateInit).catch(() => {});
        } else data(msg);
      },
      () => {
        reset();
        status({ state: 'waiting' });
      },
    );
  });
  return {
    done,
    cancel: () => {
      finished = true;
      reset();
      link?.close();
    },
  };
}

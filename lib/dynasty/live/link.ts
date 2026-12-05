// The connection between two devices playing online (versus.ts). A small room per game
// (worker/game-room.ts) introduces them; they then talk directly over WebRTC data channels found
// with free public STUN servers. Inputs go on a channel that never waits for a lost packet
// (unordered, no resends: the next packet carries them again, netplay.ts); everything else goes on
// an ordered, reliable one. Until the direct link is up, or when a network blocks it, the room
// relays the same messages. A message too big for one packet (a game record for a device that
// catches up) goes in pieces. The home device makes the offer.
import type { Sport } from '../calendar';
import type { QuickLobbyMessage } from './quick-lobby';
import type { Wire } from './versus';

/** What the room keeps for a game: the start both devices build it from. */
export type RoomState = { you: string; peers: string[]; start: unknown };
export type LinkState = 'connecting' | 'relay' | 'direct' | 'offline';
type Events = {
  room: (s: RoomState) => void;
  start: (start: unknown) => void;
  lobby?: (lobby: QuickLobbyMessage) => void;
  peer: (seat: string, on: boolean) => void;
  message: (msg: Wire) => void;
  link: (link: LinkState) => void;
  /** The room refused this device (two people already, a seat taken, signed out). */
  refused: (reason: string) => void;
};
export const ICE: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
];
/** The largest message sent whole; bigger ones go in pieces this size. */
const PIECE = 48_000;

/** Where a room lives: a league game, or a quick game's code and this device's seat. */
export type RoomAddress =
  | { league: string; game: string; home: string; away: string }
  | { code: string; seat: 'home' | 'away'; token: string; sport?: Sport };
/** A new quick game's code (six letters and digits, none easily mistaken for another). */
export function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
    b = new Uint8Array(6);
  crypto.getRandomValues(b);
  return [...b].map((x) => letters[x % letters.length]).join('');
}
/** This device's hold on a quick game seat, kept for the tab so a reload rejoins the game. */
export function seatToken(code: string, seat: 'home' | 'away') {
  const key = 'cfb-quick:' + code + ':' + seat;
  try {
    const held = sessionStorage.getItem(key);
    if (held) return held;
  } catch {
    // private windows
  }
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  const token = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  try {
    sessionStorage.setItem(key, token);
  } catch {
    // private windows
  }
  return token;
}
export function roomUrl(a: RoomAddress) {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:',
    q = new URLSearchParams(
      'league' in a
        ? a
        : { code: a.code, seat: a.seat, token: a.token, sport: a.sport ?? 'football', lobby: '1' },
    );
  return `${proto}//${location.host}/api/rooms/live?${q}`;
}

type Piece = { t: 'piece'; id: string; i: number; n: number; d: string };

export class Link {
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private game: RTCDataChannel | null = null;
  private fast: RTCDataChannel | null = null;
  private closed = false;
  private wait = 1000;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private ping: ReturnType<typeof setInterval> | undefined;
  private pieces = new Map<string, string[]>();
  state: LinkState = 'connecting';
  constructor(
    private url: string,
    private on: Events,
    /** This device makes the direct-link offer (the home seat). */
    private offers: boolean,
  ) {
    this.connect();
  }
  private setState(s: LinkState) {
    if (this.state === s) return;
    this.state = s;
    this.on.link(s);
  }
  private direct() {
    return this.game?.readyState === 'open';
  }
  private connect() {
    if (this.closed) return;
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.wait = 1000;
      if (!this.direct()) this.setState('relay');
      this.ping = setInterval(() => ws.readyState === 1 && ws.send('ping'), 20000);
    };
    ws.onmessage = (e) => {
      if (e.data === 'pong') return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      if (msg.t === 'room') {
        const s = msg as unknown as RoomState;
        this.on.room(s);
        if (s.peers.length) void this.call();
      } else if (msg.t === 'quick-lobby') this.on.lobby?.(msg as QuickLobbyMessage);
      else if (msg.t === 'start') this.on.start(msg.start);
      else if (msg.t === 'peer') {
        this.on.peer(String(msg.seat), !!msg.on);
        if (msg.on) void this.call();
        else this.hangUp();
      } else if (msg.t === 'rtc') void this.signal(msg);
      else this.got(msg);
    };
    ws.onclose = (e) => {
      clearInterval(this.ping);
      if (this.ws === ws) this.ws = null;
      if (this.closed) return;
      if (e.code === 4000) return this.refuse('This game is open on another device.');
      if (!this.direct()) this.setState('offline');
      this.timer = setTimeout(() => this.connect(), this.wait);
      this.wait = Math.min(this.wait * 2, 10000);
    };
    ws.onerror = () => {
      // a refused upgrade (403, 401) closes without telling why: ask once, plainly
      if (ws.readyState === WebSocket.CLOSED && this.state === 'connecting')
        void fetch(this.url.replace(/^ws/, 'http'))
          .then(async (r) => (r.status === 403 || r.status === 401 ? r.text() : ''))
          .then((reason) => reason && this.refuse(reason))
          .catch(() => {});
    };
  }
  private refuse(reason: string) {
    this.closed = true;
    this.on.refused(reason);
    this.close();
  }
  /** A message from the other device, whole or in pieces. */
  private got(msg: Record<string, unknown>) {
    if (msg.t !== 'piece') return this.on.message(msg as unknown as Wire);
    const p = msg as unknown as Piece;
    if (!Number.isInteger(p.n) || p.n < 1 || p.n > 400 || !Number.isInteger(p.i)) return;
    const got = this.pieces.get(p.id) ?? new Array<string>(p.n);
    got[p.i] = String(p.d);
    this.pieces.set(p.id, got);
    if (got.filter((x) => x !== undefined).length < p.n) return;
    this.pieces.delete(p.id);
    try {
      this.on.message(JSON.parse(got.join('')));
    } catch {
      // not a whole message
    }
  }
  /** Sends a game message: directly when the link is up, through the room otherwise. */
  send(msg: Wire) {
    const text = JSON.stringify(msg);
    if (text.length <= PIECE) return this.put(text, msg.t === 'in');
    const id = [...crypto.getRandomValues(new Uint8Array(6))].map((x) => x.toString(36)).join(''),
      n = Math.ceil(text.length / PIECE);
    for (let i = 0; i < n; i++)
      this.put(
        JSON.stringify({ t: 'piece', id, i, n, d: text.slice(i * PIECE, (i + 1) * PIECE) }),
        false,
      );
  }
  private put(text: string, fast: boolean) {
    const ch = fast && this.fast?.readyState === 'open' ? this.fast : this.game;
    if (ch?.readyState === 'open')
      try {
        ch.send(text);
        return;
      } catch {
        // falls back to the room
      }
    if (this.ws?.readyState === 1) this.ws.send(text);
  }
  quickLobby(action: 'quick-lock' | 'quick-loaded' | 'quick-cancel') {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: action }));
  }

  /** The game's start, kept by the room for a device that comes in later or reloads. */
  start(start: unknown) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: 'start', start }));
  }
  close() {
    this.closed = true;
    clearTimeout(this.timer);
    clearInterval(this.ping);
    this.hangUp();
    this.ws?.close();
  }

  // ---- the direct link ------------------------------------------------------------------------
  private peerConnection() {
    if (typeof RTCPeerConnection === 'undefined') return null;
    this.hangUp();
    const pc = new RTCPeerConnection({ iceServers: ICE });
    this.pc = pc;
    pc.onicecandidate = (e) => {
      if (e.candidate && this.ws?.readyState === 1)
        this.ws.send(JSON.stringify({ t: 'rtc', ice: e.candidate.toJSON() }));
    };
    pc.onconnectionstatechange = () => {
      if (['failed', 'closed', 'disconnected'].includes(pc.connectionState) && this.pc === pc)
        this.setState(this.ws?.readyState === 1 ? 'relay' : 'offline');
    };
    pc.ondatachannel = (e) => this.channel(e.channel);
    return pc;
  }
  private channel(dc: RTCDataChannel) {
    if (dc.label === 'inputs') {
      this.fast = dc;
    } else {
      this.game = dc;
      dc.onopen = () => this.setState('direct');
      dc.onclose = () => {
        if (this.game === dc) this.setState(this.ws?.readyState === 1 ? 'relay' : 'offline');
      };
    }
    dc.onmessage = (e) => {
      try {
        this.got(JSON.parse(e.data));
      } catch {
        // not a game message
      }
    };
  }
  private async call() {
    if (!this.offers) return;
    const pc = this.peerConnection();
    if (!pc) return;
    this.channel(pc.createDataChannel('game', { ordered: true }));
    this.channel(pc.createDataChannel('inputs', { ordered: false, maxRetransmits: 0 }));
    try {
      await pc.setLocalDescription(await pc.createOffer());
      this.ws?.send(JSON.stringify({ t: 'rtc', sdp: pc.localDescription }));
    } catch {
      // stays on the relay
    }
  }
  private async signal(msg: Record<string, unknown>) {
    try {
      const sdp = msg.sdp as RTCSessionDescriptionInit | undefined;
      if (sdp?.type === 'offer') {
        const pc = this.peerConnection();
        if (!pc) return;
        await pc.setRemoteDescription(sdp);
        await pc.setLocalDescription(await pc.createAnswer());
        this.ws?.send(JSON.stringify({ t: 'rtc', sdp: pc.localDescription }));
      } else if (sdp?.type === 'answer') await this.pc?.setRemoteDescription(sdp);
      else if (msg.ice) await this.pc?.addIceCandidate(msg.ice as RTCIceCandidateInit);
    } catch {
      // a stale offer or candidate: the relay carries the game
    }
  }
  private hangUp() {
    const pc = this.pc,
      dcs = [this.game, this.fast];
    this.pc = this.game = this.fast = null;
    try {
      for (const dc of dcs) dc?.close();
      pc?.close();
    } catch {
      // already closed
    }
    if (this.state === 'direct') this.setState(this.ws?.readyState === 1 ? 'relay' : 'offline');
  }
}

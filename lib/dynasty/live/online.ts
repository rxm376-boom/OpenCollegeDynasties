// One online game on this device (docs/LIVE_GAME.md, online head to head): the link to the other
// device (link.ts), the game's start, and the match protocol (versus.ts) over the sport's flow.
// The screens read it and drive its play; it keeps the protocol's clocks running in between.
//
// - **The start.** The home device builds the game from its own world (`build`) and hands it to
//   the room, which keeps it; the away device, or any device that reloads, builds the same game
//   from the room's copy. Each device then makes the sport's flow from it.
// - **Picking schools.** A quick game first has each person pick their own school at once
//   (`team` messages, before any start); the home device builds the game once both are ready.
// - **Hidden.** While the page is hidden nothing runs here, so the other device sees this one
//   away (versus.ts) rather than a game that stopped moving.
import type * as FB from '../football';
import type { Input } from './core';
import { FootballFlow } from './football-versus';
import type { GameOptions } from './hoops-game';
import { HoopsFlow } from './hoops-versus';
import { Link, type LinkState, type RoomAddress, roomUrl } from './link';
import type { Sim } from './netplay';
import { QUICK_CONNECT_MS, type QuickLobbyMessage } from './quick-lobby';
import { Versus, type Flow, type Wire } from './versus';

/** What both devices build the game from: the room keeps it. */
export type Start =
  | {
      sport: 'football';
      match: FB.Match;
      /** Each player's jersey number. */
      numbers: Record<string, number>;
    }
  | {
      sport: 'hoops';
      opts: GameOptions;
      /** A neutral floor's event, for its arena. */
      ev?: string;
    };

/** A school pick before a quick game: each person's own, and whether they're set. */
export type Pick = { school: string; ready: boolean };
type Team = { t: 'team' } & Pick;

/** The people's schools in a start (home first). */
export function startSchools(s: Start): [string, string] {
  return s.sport === 'football'
    ? [s.match.home, s.match.away]
    : [s.opts.home.school, s.opts.away.school];
}

/** The sport's flow for a start, played again from a record when there is one. */
export function flowOf(s: Start, record?: unknown): Flow {
  const people = startSchools(s);
  if (s.sport === 'football') {
    const numberOf = (id: string) => s.numbers[id] ?? 0,
      match = structuredClone(s.match);
    return record === undefined
      ? new FootballFlow(match, people, numberOf)
      : FootballFlow.from(match, people, numberOf, record);
  }
  const opts = { ...s.opts, people };
  return record === undefined ? new HoopsFlow(opts) : HoopsFlow.from(opts, record);
}

/** What a screen hears from the game as it plays. */
export type Hooks = {
  onTick?: (frame: unknown, events: unknown[], again: boolean) => void;
  onRewind?: (tick: number) => void;
  onStretch?: (sim: Sim) => void;
  onEnded?: () => void;
  onSync?: () => void;
};

type Options = {
  address: RoomAddress;
  /** This device's seat: the home device builds the start and makes the direct-link offer. */
  home: boolean;
  /** Builds the start, on the home device; with picks, from both people's schools. */
  build?: (home?: string, away?: string) => Promise<Start> | Start;
  /** Each person picks their own school first (a quick game). */
  picking?: boolean;
  rated?: boolean;
};

export class OnlineGame {
  readonly link: Link;
  versus: Versus | null = null;
  start: Start | null = null;
  linkState: LinkState = 'connecting';
  /** The other device is in the room. */
  peer = false;
  /** Why the room turned this device away, or why the game couldn't start. */
  refused = '';
  /** School picks before a quick game: this person's and the other's. */
  mine: Pick = { school: '', ready: false };
  theirs: Pick | null = null;
  hooks: Hooks = {};
  /** Times this device played the game again from the other's record (it came back to it). */
  syncs = 0;
  /** The versus game's schools: this device's and the other's. */
  me = '';
  them = '';
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval>;
  private building = false;
  private closed = false;
  private loaded = false;
  private released = false;
  private pendingStart: Start | null = null;
  private lobby: QuickLobbyMessage | null = null;
  private roomOffset = 0;
  private connectUntil = Date.now() + QUICK_CONNECT_MS;
  private version = 0;

  constructor(private o: Options) {
    this.link = new Link(
      roomUrl(o.address),
      {
        room: (s) => {
          this.peer = s.peers.length > 0;
          if (s.start) this.got(s.start as Start);
          else if (o.home && !o.picking) void this.build();
          if (o.picking) {
            if (this.peer && !this.start) this.sendTeam();
            if (this.pendingStart && !this.lobby?.loadUntil) this.link.quickLobby('quick-lock');
            this.sendQuickStart();
            if (this.loaded) this.link.quickLobby('quick-loaded');
          }
          this.versus?.hello();
          this.changed();
        },
        start: (s) => this.got(s as Start),
        lobby: (s) => {
          if (!o.picking) return;
          this.lobby = s;
          this.roomOffset = s.now - Date.now();
          this.tryBuild();
          this.sendQuickStart();
          this.lobbyTick();
          this.changed();
        },
        peer: (_, on) => {
          this.peer = on;
          if (!on && !this.start) this.theirs = null;
          if (on) {
            if (o.picking && !this.start) this.sendTeam();
            this.begin();
            this.versus?.hello();
          }
          this.changed();
        },
        message: (msg) => {
          const m = msg as Wire | Team;
          if (m.t === 'team') {
            if (!o.picking || this.start || !this.peer || typeof m.school !== 'string') return;
            this.theirs = { school: m.school, ready: m.ready === true };
            this.tryBuild();
            return this.changed();
          }
          this.versus?.receive(m);
        },
        link: (l) => {
          this.linkState = l;
          // messages may have crossed while the link changed: both sides say where they are
          if (l === 'direct' || l === 'relay') this.versus?.hello();
          this.changed();
        },
        refused: (reason) => {
          this.refused = reason;
          this.changed();
        },
      },
      o.home,
    );
    // the protocol's clocks between screen frames (the lobby, a sheet up, a slow frame)
    this.timer = setInterval(() => {
      this.lobbyTick();
      if (typeof document !== 'undefined' && document.hidden) return;
      if (!this.quickHeld) this.versus?.tick();
      // a countdown on screen moves each second
      this.changed();
    }, 250);
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  /** Changes whenever anything on screen may have: for useSyncExternalStore. */
  snapshot = () => this.version;
  private changed() {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  get quickCountdown() {
    return this.lobby?.startsAt ? this.secondsUntil(this.lobby.startsAt) : null;
  }
  get quickPickLeft() {
    return this.lobby?.pickUntil && !this.lobby.loadUntil
      ? this.secondsUntil(this.lobby.pickUntil)
      : null;
  }
  get quickPreparing() {
    return this.building || !!this.lobby?.loadUntil;
  }
  get quickHeld() {
    return !!this.o.picking && !this.released;
  }
  get quickProblem() {
    if (!this.quickHeld) return '';
    if (this.lobby?.canceled) return 'The lobby closed before the game started.';
    if (this.lobby?.startsAt) return '';
    if (this.lobby?.loadUntil && !this.secondsUntil(this.lobby.loadUntil))
      return 'The game took too long to load.';
    if (this.quickPickLeft === 0) return 'Time ran out to choose schools.';
    if ((this.o.rated || !this.o.home) && !this.lobby?.pickUntil && Date.now() >= this.connectUntil)
      return 'Your opponent did not connect in time.';
    return '';
  }
  private secondsUntil(deadline: number) {
    return Math.max(0, Math.ceil((deadline - (Date.now() + this.roomOffset)) / 1000));
  }
  assetsReady() {
    if (!this.quickHeld || this.loaded) return;
    this.loaded = true;
    this.link.quickLobby('quick-loaded');
  }
  cancelQuickLobby() {
    if (this.o.picking) this.link.quickLobby('quick-cancel');
  }
  private lobbyTick() {
    if (
      !this.quickHeld ||
      !this.peer ||
      !this.loaded ||
      this.quickCountdown !== 0 ||
      this.quickProblem ||
      (typeof document !== 'undefined' && document.hidden)
    )
      return;
    this.begin();
    if (!this.versus) return;
    this.released = true;
    if (this.versus.stop?.kind === 'ready' && this.versus.mineToDecide) this.versus.decide({});
  }

  /** This person's pick (a quick game), sent to the other device. */
  pick(school: string, ready: boolean) {
    if (this.quickPreparing || this.quickProblem) return;
    this.mine = { school, ready };
    this.sendTeam();
    this.tryBuild();
    this.changed();
  }
  private sendTeam() {
    this.link.send({ t: 'team', ...this.mine } as unknown as Wire);
  }
  private tryBuild() {
    const a = this.mine,
      b = this.theirs;
    if (
      !this.o.home ||
      this.start ||
      !this.peer ||
      this.quickProblem ||
      this.quickPickLeft === null ||
      !a.ready ||
      !b?.ready ||
      !a.school ||
      !b.school ||
      a.school === b.school
    )
      return;
    this.link.quickLobby('quick-lock');
    void this.build(a.school, b.school);
  }
  private async build(home?: string, away?: string) {
    if (this.building || this.start || !this.o.build) return;
    this.building = true;
    try {
      const s = await this.o.build(home, away);
      if (this.closed) return;
      if (this.o.picking) {
        this.pendingStart = s;
        this.sendQuickStart();
      } else {
        this.link.start(s);
        this.got(s);
      }
    } catch (e) {
      this.refused = (e as Error).message;
      this.changed();
    }
  }

  private sendQuickStart() {
    if (this.peer && this.pendingStart && this.lobby?.loadUntil && !this.quickProblem)
      this.link.start(this.pendingStart);
  }

  /** The game's start, from the room or built here. */
  private got(s: Start) {
    if (this.start) return;
    this.start = s;
    this.pendingStart = null;
    const [home, away] = startSchools(s);
    this.me = this.o.home ? home : away;
    this.them = this.o.home ? away : home;
    this.begin();
    this.changed();
  }
  /** The game from its start once both devices are here: the flow, and the protocol over the
   *  link (nobody's clock runs on a person who never came). A device that comes in after the
   *  game began catches up from the other's record (versus.ts hello). */
  private begin() {
    const s = this.start;
    if (!s || !this.peer || this.versus) return;
    if (this.quickProblem) return;
    // a basketball person's sheet shows their own changes at once (hoops-versus.ts preview)
    const make = (record?: unknown) => {
      const f = flowOf(s, record);
      if (f instanceof HoopsFlow) f.me = this.me;
      return f;
    };
    this.versus = new Versus({
      flow: make(),
      me: this.me,
      them: this.them,
      send: (msg) => this.link.send(msg),
      rebuild: (record) => make(record),
      onChange: () => this.changed(),
      onTick: (f, e, again) => this.hooks.onTick?.(f, e, again),
      onRewind: (t) => this.hooks.onRewind?.(t),
      onStretch: (sim) => this.hooks.onStretch?.(sim),
      onEnded: () => this.hooks.onEnded?.(),
      onSync: () => {
        this.syncs++;
        this.hooks.onSync?.();
      },
    });
    this.versus.hello(true);
    this.changed();
  }

  /** One screen frame of play: see Versus.frame. */
  frame(ticks: number, sample: (tick: number) => Input) {
    return this.quickHeld ? 0 : (this.versus?.frame(ticks, sample) ?? 0);
  }

  /** This person leaves: their staff takes their school on the other device. */
  leave() {
    this.versus?.leave();
    this.close();
  }
  close() {
    this.closed = true;
    clearInterval(this.timer);
    this.link.close();
  }
}

export { type RoomAddress };

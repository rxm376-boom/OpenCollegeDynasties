// The live football game as it runs on the page (docs/LIVE_GAME.md, controls and camera): the
// frame loop, the devices, the camera rig, the 3D field and the broadcast's order of shots
// between snaps. It is a plain object, not a React component: the loop runs sixty times a second
// and owns its own state (the engine plays the snaps on the game's live worker, live-link.ts, off
// the page), and the screen (live-football.tsx) renders a snapshot of what it shows (`ui`) and
// calls its methods. Everything that decides is in lib/dynasty/live/ and tested there.
import * as E from '../../../lib/dynasty/engine';
import * as FB from '../../../lib/dynasty/football';
import {
  LiveFootballGame,
  attackOf,
  footballHost,
  snapFrames,
  staffAccepts,
  staffRunoff,
  staffSaves,
  tryAgain,
  tryPoints,
  type FootballWarm,
  type GameJob,
  type SnapEnd,
  type SnapRecord,
} from '../../../lib/dynasty/live/football-game';
import { LiveLink } from '../../../lib/dynasty/live/live-link';
import FootballWorker from '../../../lib/dynasty/live/football-worker?worker';
import { PlayedFrames } from '../../../lib/dynasty/live/played-frames';
import type { OnlineGame } from '../../../lib/dynasty/live/online';
import { stepSelect } from './pad-focus';
import type { FootballFlow } from '../../../lib/dynasty/live/football-versus';
import type { Versus } from '../../../lib/dynasty/live/versus';
import { FootballLive } from '../../../lib/dynasty/live/football-engine';
import { FootballReel, footballStance } from '../../../lib/dynasty/live/football-reel';
import {
  Rig,
  DEFAULT_CAMERA,
  cameraUnit,
  fit,
  huddlePose,
  outside,
  pickShot,
  replayPose,
  type CameraSettings,
  type CameraUnit,
  type Moment,
  type Pose,
  type SlotInfo,
} from '../../../lib/dynasty/live/football-camera';
import {
  Controls,
  cycle as cycleSlot,
  pickToward,
  menuItems,
  hotRouteCmd,
  toScreen,
  roleOf,
  type Menu,
  type Role,
} from '../../../lib/dynasty/live/football-controls';
import {
  packageFor,
  highlights,
  decisive,
  flagOutcome,
  flagChoices,
  saveChoices,
  type FlagChoice,
  type Angle,
  type Package,
} from '../../../lib/dynasty/live/football-director';
import {
  FOUL_NAME as FB_FOUL_NAME,
  type Penalty,
  HOT_ROUTES,
  type Frame,
  type LiveEvent,
} from '../../../lib/dynasty/live/football';
import { pace } from '../../../lib/dynasty/live/run';
import { HAND_TO_STAFF, TICK, TICK_HZ } from '../../../lib/dynasty/live/core';
import { rest } from '../../../lib/dynasty/live/tape';
import { playOf } from '../../../lib/dynasty/playbook';
import { schoolColors } from '../../../lib/dynasty/school-colors';
import { schoolAbbr } from '../../../lib/dynasty/logos';
import { FIELD, toField } from '../../../lib/dynasty/broadcast';
import { campusSpec, brandOf } from '../campus/from-world';
import {
  FieldScene,
  footballRenderDefaults,
  type FieldDiagnostics,
  type Quality,
} from './field-scene';
import { FootballBroadcastAudio, footballRoomTopics } from './football-broadcast-audio';
import { footballFeedback, type FootballFeedback } from './football-feedback';
import { huddleMarks, planFootballHuddle } from './football-huddle';
import { planTouchdown, TOUCHDOWN_SECONDS } from './football-touchdown';
import {
  COIN_TOSS_SECONDS,
  footballPregame,
  RUNOUT_SECONDS,
  TUNNEL_SECONDS,
} from './football-pregame';
import { keyboard, Gamepad, type Hooks } from './football-devices';
import { sound, buzz } from './sound';
import type { Icon, Marker } from './live-hud';
import { livePortrait } from './live-viewport';
import type { GraphicsController } from './graphics-quality';
import type { RenderFps } from './render-fps';

export type Stage =
  | 'open'
  | 'runout'
  | 'toss'
  | 'call'
  | 'play'
  | 'hold'
  | 'moment'
  | 'celebrate'
  | 'replay'
  | 'break'
  | 'half'
  | 'highlights'
  | 'final';
/** The shots any button skips. */
const SKIPPABLE: Stage[] = [
  'open',
  'runout',
  'hold',
  'moment',
  'celebrate',
  'replay',
  'break',
  'highlights',
];

export type Device = 'keyboard' | 'gamepad' | 'touch';
export type Hud = {
  icons: Icon[];
  markers: Marker[];
  clock: number;
  playClock: number | null;
  kick: Frame['kick'];
  role: Role;
};
export type Toss = {
  /** Online, `wait`: the other person calls the toss or picks after it. Overtime: the visitors'
   *  call (`ot-call`), offense or defense first (`ot-choose`), and who has the ball first
   *  (`ot-first`, in `receive`). */
  step: 'call' | 'choose' | 'goal' | 'kickoff' | 'wait' | 'ot-call' | 'ot-choose' | 'ot-first';
  won?: boolean;
  receive?: string;
};
/** An online game's state over the field: whom the screen waits on, and the other person's. */
export type OnlineUi = {
  /** The other person's school while this screen waits on their choice. */
  waitOn: string | null;
  /** Seconds left for this person's choice (0 when it isn't theirs). */
  left: number;
  /** Seconds until the other person's staff takes over while they are away (0 when here). */
  away: number;
  /** The other person's staff has their school now. */
  solo: boolean;
  /** The other device took this person's school while they were away: the game went on. */
  gone: boolean;
};
export type MenuState = {
  kind: Menu;
  items: { label: string; cmd: number }[];
  at: number;
  hot: number;
};
export type CallState = { offense?: string; try?: 'two'; hurry?: boolean };
export type Ruling = {
  key: number;
  school: string;
  number: number | null;
  title: string;
  label: string;
  outcome: string;
};
export type ReplayState = {
  angle: Angle | 'free';
  speed: number;
  paused: boolean;
  controls: boolean;
};

/** What the screen shows: replaced whole whenever something on it changes. */
export type Ui = {
  ready: boolean;
  /** Work the screen waits on (a sim), named for the spinner. */
  wait: string | null;
  stage: Stage;
  hud: Hud;
  /** A kick swipe being made: the power it would give. */
  preview: number | null;
  menu: MenuState | null;
  toss: Toss;
  tossAnimating: boolean;
  call: CallState | null;
  /** The player card's athlete. */
  card: string | null;
  /** A flag on the last snap for the person to decide: the foul, each choice with what it leads
   *  to (accept or decline, and the 10-second runoff when it is theirs), and which one leaves
   *  their side better off (it has the focus). */
  flag: { title: string; choices: FlagChoice[]; best: number } | null;
  /** The call on the last flag, over the next shots: the foul, on whom, and what came of it. */
  ruling: Ruling | null;
  feedback: FootballFeedback | null;
  drive: Package['drive'];
  moment: Package['moment'];
  paused: boolean;
  sheet: 'pause' | 'adjust' | 'timeout' | null;
  replay: ReplayState | null;
  device: Device;
  camera: CameraSettings;
  /** Counts changes to the match (score, clock, downs) the screen reads straight from it. */
  version: number;
  /** Online only. */
  online: OnlineUi | null;
};

/** A snap's frames with each frame's events. */
type Playback = {
  frames: Frame[];
  /** Where each flag was thrown and the frame it was thrown on. */
  flags: { i: number; x: number; z: number }[];
  rec: SnapRecord;
  /** The tick in the frames list now, fractional. */
  t: number;
  from: number;
  to: number;
  angle: Angle | 'free';
  speed: number;
  /** Slow motion around the decisive tick, for the automatic package. */
  slow: [number, number] | null;
  paused: boolean;
  /** Stays on its last frame until Done (an instant replay with its controls). */
  hold: boolean;
  queue: { angle: Angle; from: number; to: number; slow: [number, number] | null }[];
  then: () => void;
  rig: Rig;
};

/** The moment's slow motion: from the play that made it (the crossing, the pick) on, so it shows
 *  what came after rather than the play the replay shows, and its speed. */
const MOMENT_BEFORE = 0,
  MOMENT_AFTER = 60,
  MOMENT_SPEED = 0.4;
/** A flag's choice ignores presses this long after it goes up (a thumb still on Tackle). */
const FLAG_GUARD_MS = 400;
/** Online, where the snaps play on the page: the slice of a frame between snaps given to the
 *  practice snaps (`FootballWarm`), ms. */
const PRACTICE_MS = 3;
/** Milliseconds a tick: how far the drawing has gone from one tick to the next. */
const TICK_MS = TICK * 1000;
/** Reduced motion: no motion blur in slow motion. */
const reduced =
  typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : null;
const calm = () => !!reduced?.matches;
/** How far the camera is from what it aims at: where depth of field focuses. */
const focusOf = (p: Pose) => Math.hypot(p.tx - p.x, p.ty - p.y, p.tz - p.z);
/** How far the camera is from a point: depth of field on the ball, not the grass ahead of it. */
const focusAt = (p: Pose, x: number, y: number, z: number) => Math.hypot(x - p.x, y - p.y, z - p.z);

const STORE = 'cd-live-camera';
const KEY_LABEL = ['1', '2', '3', '4', '5'],
  PAD_LABEL = ['A', 'B', 'X', 'Y', 'RB'];

function loadCamera(): CameraSettings {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) return { ...DEFAULT_CAMERA, ...(JSON.parse(raw) as Partial<CameraSettings>) };
  } catch {
    /* storage can be blocked */
  }
  return DEFAULT_CAMERA;
}
function saveCamera(c: CameraSettings) {
  try {
    localStorage.setItem(STORE, JSON.stringify(c));
  } catch {
    /* storage can be blocked */
  }
}
const quality = (): Quality => {
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  return coarse ? 'low' : (navigator.hardwareConcurrency ?? 4) >= 8 ? 'high' : 'medium';
};
/** A point pulled in to the frame's edge, for a marker or an icon. */
function clampEdge(
  x: number,
  y: number,
  w: number,
  h: number,
  pad: number,
  behind: boolean,
): [number, number] {
  let px = x,
    py = y;
  if (behind) {
    px = w - x;
    py = h - pad;
  }
  return [Math.max(pad, Math.min(w - pad, px)), Math.max(pad, Math.min(h - pad, py))];
}

export class FootballRuntime {
  private local: LiveFootballGame | null = null;
  /** The live worker this device's game plays its snaps on (none online, where the match
   *  protocol plays them here). */
  private link: LiveLink<Frame, LiveEvent, SnapEnd> | null = null;
  /** The snap under way as the worker has played it: its two newest frames, and when the newest
   *  came in (a frame's time), for drawing between them. */
  private live: { before: Frame; now: Frame; at: number } | null = null;
  /** Online: the practice snaps on the page (`FootballWarm`). */
  private practice: Iterator<unknown> | null = null;
  readonly controls = new Controls();
  readonly user: string;
  readonly them: string;
  ui: Ui;
  private listeners = new Set<() => void>();
  private scene: FieldScene | null = null;
  private renderQuality: Quality = 'medium';
  private diagnostics = footballRenderDefaults(this.renderQuality);
  private booth: FootballBroadcastAudio | null = null;
  private heardTimeout: FB.PlayEvent | undefined;
  private canvas: HTMLCanvasElement | null = null;
  private rig = new Rig();
  private cameraPreview: CameraUnit | null = null;
  private pad = new Gamepad();
  private playback: Playback | null = null;
  private stageAt = 0;
  returnControl = false;

  setAutopilot(on: boolean) {
    if (this.online) return;
    this.game.setAutopilot(this.user, on);
    this.returnControl = !on && this.game.autopilot;
    this.controls.clear();
    this.set({ menu: null, preview: null });
    this.changed();
  }
  private lastPick = '';
  private pkg: Package | null = null;
  private touchdown: ReturnType<typeof planTouchdown> = null;
  private lastFrame: Frame | null = null;
  private presented: Frame | null = null;
  private gathering: {
    plan: ReturnType<typeof planFootballHuddle>;
    seconds: number;
    joining: boolean;
  } | null = null;
  private pendingHuddle: { from: Frame; tick: number; swapSides: boolean } | null = null;
  private flashQb = 0;
  private tickPace = { acc: 0 };
  /** The offense's quarterback this snap, whose marker flashes when he throws. */
  private qbSlot = -1;
  private lastRec: SnapRecord | null = null;
  private snapEvents: LiveEvent[] = [];
  /** Frames already shown: the last snap and the snaps the highlights could pick, so a replay
   *  plays them instead of playing the snap again (other snaps rebuild from their inputs). */
  private played = new PlayedFrames<SnapRecord, Frame, LiveEvent>(snapFrames);
  private advance: () => void = () => {};
  private holdNext: () => void = () => {};
  private highlightDone: () => void = () => {};
  private halfStart = 0;
  private resumeStage: Stage = 'call';
  private orbit = { yaw: -0.8, pitch: 0.5, dist: 22 };
  private timers = new Set<number>();
  /** The kickoff's eleven against eleven, for the shots before the first snap. */
  private showFrame: Frame | null = null;
  private tossStarted: number | null = null;
  private onlineCallPending = false;

  constructor(
    readonly world: E.World,
    readonly match: FB.Match,
    /** Each player's jersey number. */
    readonly numberOf: (id: string) => number,
    touch: boolean,
    /** A scheduled game: the staffs can play the rest of it (Sim to Halftime, Sim to End). */
    private readonly scheduled = false,
    /** Online: the game is the match protocol's, played with the other person's device. */
    readonly online: OnlineGame | null = null,
  ) {
    this.user = online ? online.me : match.user;
    this.them = match.home === this.user ? match.away : match.home;
    if (!online) this.local = new LiveFootballGame(match, [this.user], numberOf);
    else this.listenOnline(online);
    this.ui = {
      ready: false,
      wait: null,
      stage: 'open',
      hud: {
        icons: [],
        markers: [],
        clock: match.clock,
        playClock: null,
        kick: null,
        role: 'watch',
      },
      preview: null,
      menu: null,
      toss: { step: 'call' },
      tossAnimating: false,
      call: null,
      card: null,
      flag: null,
      ruling: null,
      feedback: null,
      drive: null,
      moment: null,
      paused: false,
      sheet: null,
      replay: null,
      device: touch ? 'touch' : 'keyboard',
      camera: DEFAULT_CAMERA,
      version: 0,
      online: null,
    };
  }
  /** The game being played: this device's own, or online the match protocol's. */
  get game(): LiveFootballGame {
    return this.local ?? (this.versus.flow as FootballFlow).g;
  }
  private get versus(): Versus {
    return this.online!.versus!;
  }

  // ------------------------------------------------------------------------------------------
  // the snapshot the screen renders

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  snapshot = () => this.ui;
  private set(patch: Partial<Ui>) {
    this.ui = { ...this.ui, ...patch };
    for (const fn of this.listeners) fn();
  }
  private changed() {
    this.set({ version: this.ui.version + 1 });
  }
  private later(fn: () => void, ms: number) {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
  }
  private setStage(s: Stage) {
    const previous = this.ui.stage;
    this.stageAt = performance.now();
    if (s === 'celebrate') this.touchdown = null;
    if (s === 'break' || s === 'half' || s === 'final' || s === 'toss') this.gathering = null;
    if (s === 'toss' && previous !== 'toss') {
      this.tossStarted = null;
      this.onlineCallPending = false;
    }
    this.set({
      stage: s,
      tossAnimating: s === previous && this.ui.tossAnimating,
      ...(s === 'final'
        ? { sheet: null, paused: false, menu: null, call: null, flag: null }
        : s !== 'call' && this.ui.sheet === 'timeout'
          ? { sheet: null, paused: false }
          : {}),
    });
    if (s !== previous && (s === 'break' || s === 'half' || s === 'final'))
      this.booth?.period(s, this.game.m, () => this.ui.stage === s);
    if (s === 'call') {
      const event = this.game.m.events.at(-1);
      this.booth?.callSheet(
        this.game.m,
        () => this.ui.stage === 'call' && this.game.m.events.at(-1) === event,
      );
    }
    if (s === 'toss' && this.online) this.tossOnline();
  }

  /**
   * How loud the stands are now (0 to 1): as big as the crowd (a neutral site half full of each
   * side), roaring through the open and the run-out, up on a live play, hushed while the home
   * offense is at the line and loudest at the line on the visitors' third and fourth downs.
   */
  private standsLevel() {
    const m = this.game.m,
      st = this.ui.stage;
    if (this.ui.paused || st === 'highlights' || st === 'replay') return 0;
    const size = m.neutral ? 0.7 : 0.3 + 0.7 * Math.min(1, m.crowd / 100000),
      f = st === 'play' ? this.frameNow() : null,
      offense = this.game.snap?.setup.offense;
    if (st === 'open' || st === 'runout') return size;
    if (!f) return size * (st === 'final' ? 0.6 : 0.4);
    if (f.phase !== 'huddle' && f.phase !== 'set') return size * 0.75;
    if (offense === m.home || m.neutral) return size * 0.2;
    return size * (m.down >= 3 ? 1 : 0.75);
  }
  /** An athlete in the game, with his school. */
  athlete(id: string) {
    for (const s of [this.match.home, this.match.away]) {
      const a = this.match.teams[s].players.find((p) => p.id === id);
      if (a) return { ...a, school: s };
    }
    return null;
  }

  // ------------------------------------------------------------------------------------------
  // the page: the scene, the devices and the loop

  /** Builds the field on the canvas and starts the loop. Returns what tears it all down. */
  attach(canvas: HTMLCanvasElement, fps?: RenderFps, graphics?: GraphicsController) {
    let dead = false,
      raf = 0;
    const offs: (() => void)[] = [];
    this.canvas = canvas;
    const booth = new FootballBroadcastAudio();
    this.booth = booth;
    this.heardTimeout = this.game.m.events.at(-1);
    this.set({ camera: loadCamera() });
    if (!this.online) this.link = new LiveLink(new FootballWorker());
    void (async () => {
      const spec = this.match.neutral ? null : campusSpec(this.world, this.match.home);
      const brand = spec ? await brandOf(spec) : null;
      if (dead) return;
      this.renderQuality = quality();
      this.diagnostics = this.renderDefaults();
      const s = new FieldScene(canvas, spec, brand, this.renderQuality, fps, graphics);
      this.scene = s;
      s.profiles(
        [this.match.home, this.match.away].flatMap((school) =>
          this.game.m.teams[school].players.map(({ id, name, appearance }) => ({
            id,
            name,
            school,
            appearance,
          })),
        ),
      );
      const fit = () =>
        s.resize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio || 1);
      fit();
      const ro = new ResizeObserver(fit);
      ro.observe(canvas);
      offs.push(() => ro.disconnect());
      offs.push(keyboard(this.controls, this.hooks));
      // any other key skips a presentation shot (Enter reaches it through the hooks; Escape pauses)
      const skipKey = (e: KeyboardEvent) => {
        if (this.ui.device !== 'keyboard') this.set({ device: 'keyboard' });
        if (e.code === 'Escape' || e.code === 'Enter' || e.repeat) return;
        if (
          this.diagnostics.holdShot ||
          this.ui.sheet ||
          this.ui.replay?.controls ||
          this.ui.stage === 'hold'
        )
          return;
        if (SKIPPABLE.includes(this.ui.stage)) this.skip();
      };
      window.addEventListener('keydown', skipKey);
      offs.push(() => window.removeEventListener('keydown', skipKey));
      // the first snap's worth worked out behind the spinner, not on the first frames
      let warm = false;
      while (!warm) warm = this.game.warmNext();
      // and on the engine that plays the snaps the same worth and the first practice snap,
      // which compiles most of the live engine (`FootballWarm`); the rest go on after
      const g = this.game,
        job: FootballWarm = { seen: g.nextSeen(), practice: g.practiceSetups(), first: 1 };
      if (this.link) await this.link.warm(job);
      else {
        this.practice = footballHost.warm!(job);
        while (this.practice.next().value !== 'ready');
      }
      if (dead) return;
      this.stageAt = performance.now();
      this.set({ ready: true });
      // online, a game already under way (this device came back to it) skips the open
      if (this.online && (this.game.record.toss || this.versus.phase !== 'stop'))
        this.resumeOnline();
      let last = performance.now(),
        rotated = false;
      const drawFrame = (now: number) => {
        const elapsed = now - last;
        last = now;
        if (this.online?.quickHeld) {
          this.stageAt += elapsed;
          return;
        }
        const upright = livePortrait();
        const held = this.diagnostics.holdShot && !this.online;
        const stage = this.ui.stage;
        graphics?.beginFrame(
          now,
          stage === 'play' && !this.ui.paused && !this.ui.sheet && !upright && !document.hidden,
        );
        const betweenSnaps =
          stage === 'call' ||
          stage === 'hold' ||
          (stage === 'play' && this.frameNow()?.phase === 'huddle');
        booth.update(
          this.diagnostics.audio &&
            !held &&
            !upright &&
            !this.ui.paused &&
            !this.ui.wait &&
            !this.ui.replay?.controls &&
            stage !== 'highlights',
          betweenSnaps ? footballRoomTopics(this.game.m) : undefined,
        );
        if (upright !== rotated) {
          this.controls.clear();
          if (upright) {
            this.setPreview(null);
            if (!this.online) sound.standsOff();
          }
        }
        rotated = upright;
        if (!this.online && (upright || this.ui.paused || held)) this.stageAt += elapsed;
        if (upright && !this.online && stage !== 'final') return;
        if (held) {
          s.redrawHeld();
          return;
        }
        this.frame(s, now, Math.min(0.1, Math.max(0, elapsed / 1000)), upright, fps);
      };
      const loop = (now: number) => {
        raf = requestAnimationFrame(loop);
        if (fps) fps.capture(now, drawFrame);
        else drawFrame(now);
      };
      raf = requestAnimationFrame(loop);
    })();
    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      booth.dispose();
      this.booth = null;
      this.link?.dispose();
      this.link = null;
      this.live = null;
      this.practice = null;
      for (const off of offs) off();
      for (const id of this.timers) window.clearTimeout(id);
      this.timers.clear();
      this.controls.clear();
      sound.standsOff();
      this.scene?.dispose();
      this.scene = null;
      this.canvas = null;
    };
  }

  private frame(s: FieldScene, now: number, dt: number, upright: boolean, fps?: RenderFps) {
    const c = this.controls;
    if (this.online) {
      if (this.resynced) {
        this.resynced = false;
        this.resumeOnline();
      }
      const ended = this.ended;
      if (ended) {
        this.ended = null;
        return this.endSnapOnline(ended);
      }
    }
    if (
      (!upright || this.ui.stage === 'final') &&
      this.pad.poll(c, this.hooks, now) &&
      this.ui.device !== 'gamepad'
    )
      this.set({ device: 'gamepad' });
    if (this.diagnostics.audio) sound.stands(this.standsLevel(), this.booth?.speaking ? 0.58 : 1);
    const st = this.ui.stage,
      since = (now - this.stageAt) / 1000;
    if (st === 'open' || st === 'runout') this.booth?.opening();
    const lastEvent = this.game.m.events.at(-1);
    if (lastEvent?.type === 'timeout' && lastEvent.n !== this.heardTimeout?.n) {
      this.heardTimeout = lastEvent;
      this.booth?.timeout(this.game.m);
    }
    // between snaps the staffs work out what the next one's downs are worth, a table a frame
    // and the rest of the practice snaps, a slice a frame, so the engine's code is compiled
    // before the first snap that needs it
    if (st !== 'play') {
      this.game.warmNext();
      // (on the live worker the practice snaps go on by themselves)
      const p = this.practice,
        until = performance.now() + PRACTICE_MS;
      while (p && performance.now() < until)
        if (p.next().done) {
          this.practice = null;
          break;
        }
    }
    if (!this.ui.paused) {
      // the shots that time out on their own
      if (st === 'open' && since > 6) return this.setStage('runout');
      if (st === 'runout' && since > RUNOUT_SECONDS) return this.setStage('toss');
      if (st === 'toss' && this.ui.tossAnimating && this.coinSeconds(since) >= COIN_TOSS_SECONDS)
        this.set({ tossAnimating: false });
      // Once the opening toss is settled, the first call is the Special Teams play.
      if (
        st === 'toss' &&
        this.ui.toss.step === 'kickoff' &&
        !this.ui.tossAnimating &&
        (!this.online || this.versus.phase !== 'stretch')
      )
        return this.nextCall();
      if (this.game.autopilot && this.advanceAutopilot(st, since)) return;
      if (st === 'hold' && !this.ui.flag && since > (this.pkg?.hold ?? 1)) return this.holdNext();
      if ((st === 'moment' && since > 2.6) || (st === 'celebrate' && since > TOUCHDOWN_SECONDS))
        return this.advance();
      if (st === 'break' && since > 3.5) return this.nextCall();
    }
    if (st === 'replay' || st === 'highlights') return this.drawPlayback(s, dt);
    if (
      st === 'open' ||
      st === 'runout' ||
      st === 'toss' ||
      st === 'break' ||
      st === 'half' ||
      st === 'final'
    )
      return this.drawShow(s, st, since);

    const g = this.game;
    let alpha = 1;
    if (this.online) {
      // online the game never pauses: its snap plays through rollback with the other device
      const live = st === 'play' && !!g.snap && !this.ended,
        r = live ? pace(this.tickPace, dt) : { ticks: 0, alpha: 1 };
      alpha = r.alpha;
      const advanced = this.online.frame(r.ticks, (t) =>
        upright || this.ui.sheet === 'pause'
          ? rest(t, this.user)
          : this.sampleAt(g.engine.now, now, t),
      );
      fps?.simulation(advanced, live);
    }
    // the play clock keeps running while a pre-snap menu or the Adjust sheet is open
    else if (st === 'play' && g.snap && !this.ui.paused && this.link && this.live) {
      // the ticks the worker has played since the last frame, in order
      const got = this.link.take();
      fps?.simulation(got.ticks.length, true);
      for (const t of got.ticks) {
        this.live = { before: this.live.now, now: t.frame, at: now };
        this.liveFrames.push(t.frame);
        this.snapEvents.push(...t.events);
        this.react(t.events, t.frame, s);
      }
      if (got.end) {
        g.ran(got.end);
        return this.endSnap();
      }
      // the ticks due now, each with the person's input sampled for it, sent to be played (the
      // time of any the worker is too far behind to take is dropped: the game slows, never lags)
      const n = Math.min(pace(this.tickPace, dt).ticks, this.link.room),
        inputs = [];
      for (let i = 0; i < n; i++) inputs.push([this.sampleAt(this.live.now, now)]);
      this.link.step(inputs);
      // drawn a tick behind the newest frame, on toward it until the next comes in
      alpha = Math.min(1, (now - this.live.at) / TICK_MS);
    }
    const slow = st === 'moment' ? this.momentAt(since) : null;
    const f = slow?.now ?? this.frameNow() ?? this.lastFrame;
    if (!f) return this.drawShow(s, 'toss', since);
    if (st === 'play' && g.snap) this.booth?.beforeSnap(g.snap, f, g.m);
    const pending = this.pendingHuddle;
    if (pending && st === 'play') {
      // The engine publishes its line preview before its first huddle tick.
      // Keep the previous shot on screen until the first tick confirms where the snap starts.
      if (f.tick === pending.tick && f.phase !== 'huddle') return;
      this.pendingHuddle = null;
      if (f.phase === 'huddle')
        this.gathering = {
          plan: planFootballHuddle(pending.from, f.players, f, pending.swapSides),
          seconds: 0,
          joining: true,
        };
    }
    if (st === 'celebrate' && !this.touchdown && this.pkg?.moment) {
      const scorer = f.players.find((p) => p.id === this.pkg?.moment?.player);
      if (scorer)
        this.touchdown = planTouchdown(f, scorer.id, this.momentSide ?? (scorer.z > 0 ? -1 : 1));
    }
    const celebration = st === 'celebrate' ? this.touchdown?.(Math.max(0, since)) : undefined;
    const gathering = this.gathering;
    const preview = !!gathering && !gathering.joining && (st === 'hold' || st === 'call');
    const joining = !!gathering && gathering.joining && st === 'play' && f.phase === 'huddle';
    let huddle: Frame | null = null;
    if (gathering && (preview || joining)) {
      const seconds = gathering.seconds;
      huddle = preview
        ? gathering.plan.at(seconds, undefined, f.tick + seconds * TICK_HZ)
        : gathering.plan.at(seconds, f);
      if (!this.ui.paused) gathering.seconds += dt;
      if (joining && gathering.seconds >= gathering.plan.end) this.gathering = null;
    } else if (gathering?.joining && st === 'play') this.gathering = null;
    const drawn = celebration?.frame ?? huddle ?? f;
    const live = !this.online && st === 'play' ? this.live : null,
      before = slow?.before ?? (live ? live.before : (st === 'play' && g.engine.before) || f),
      side = this.mySide(),
      me = this.meIn(f);
    if (me >= 0 && side === 1 && f.phase === 'set') this.lastPick = f.players[me].id;
    // reading the defense is a pre-snap look only
    if (f.phase !== 'set') c.reading = false;
    if (c.takeSwitch()) this.rig.switching();
    let pose: Pose;
    if (this.cameraPreview) pose = this.previewPose(drawn, s.aspect);
    else if (st === 'moment' && this.pkg?.moment)
      pose = this.momentPose(f, this.pkg.moment.player, false, slow?.side);
    else if (celebration)
      pose = this.momentPose(
        drawn,
        celebration.subject,
        celebration.wide,
        celebration.wide ? this.momentSide : undefined,
      );
    else if (st === 'call') pose = this.callPose(f, dt);
    else
      pose = this.rig.update(
        this.moment(f, me, side, this.rec, g.autopilot),
        this.ui.camera,
        s.aspect,
        dt,
        f.phase === 'live',
      );
    const setup = this.rec?.setup;
    if (setup) s.lineup(setup);
    s.draw(
      st === 'celebrate' || huddle ? drawn : before,
      drawn,
      st === 'celebrate' || huddle ? 1 : (slow?.k ?? alpha),
      pose,
      {
        me,
        color: schoolColors(this.user).primary,
        key: !g.autopilot && side === 0 ? f.key : -1,
        ring: !this.cameraPreview && !g.autopilot && st === 'play',
        // sharp everywhere while the ball is live; the dead ball and the moment focus on the
        // subject
        focus:
          this.cameraPreview || st === 'play'
            ? undefined
            : st === 'hold'
              ? focusAt(pose, f.ball.x, f.ball.y, f.ball.z)
              : focusOf(pose),
        blur: !this.cameraPreview && !!slow?.moving && !calm(),
        touchdown: celebration?.marks,
      },
      st === 'celebrate' || huddle ? undefined : this.liveFrames.footFrame,
      huddle ? undefined : this.liveFrames.officialFrame,
      st === 'celebrate' || huddle ? undefined : this.liveFrames.gripFrame,
    );
    s.render();
    this.canvas?.style.setProperty('--whip', String(this.cameraPreview ? 0 : this.rig.blur));
    this.presented = drawn;
    this.lastFrame = f;
    this.updateHud(s, f, st === 'play' ? me : -1, side, pose, now);
  }

  // ------------------------------------------------------------------------------------------
  // who the person is on this snap

  private slotsOf(rec: SnapRecord | null): SlotInfo[] {
    if (!rec) return [];
    const out: SlotInfo[] = [];
    for (const side of [rec.setup.offense, rec.setup.defense])
      for (const l of rec.setup.lineups[side])
        out.push({ position: l.athlete.position, spot: l.spot });
    return out;
  }
  /** The snap being played, or the one just finished (for the hold and the call after it). */
  private get rec() {
    return this.game.snap ?? this.lastRec;
  }
  private mySide(rec = this.rec): 0 | 1 {
    return rec && rec.setup.offense === this.user ? 0 : 1;
  }
  private meIn(f: Frame, side = this.mySide()) {
    return this.game.autopilot
      ? -1
      : f.players.findIndex((p, i) => p.controlled && i < 11 === (side === 0));
  }
  private fieldRole(f: Frame, me: number, side: 0 | 1): Role {
    // The frame can report the quarterback as the carrier while he holds the ball in the pocket.
    if (
      me >= 0 &&
      me === this.qbSlot &&
      side === 0 &&
      f.phase === 'live' &&
      f.read === 'pocket' &&
      f.ball.state === 'held' &&
      f.ball.holder === me
    )
      return 'passer';
    return roleOf(f, me, side);
  }
  private moment(f: Frame, me: number, side: 0 | 1, rec = this.rec, watching = false): Moment {
    return {
      frame: f,
      me: Math.max(0, me),
      side,
      slots: this.slotsOf(rec),
      reading: this.controls.reading,
      watching,
      homeSide: -1,
    };
  }
  /** The newest frame of the game: online the match protocol plays it on this page's engine;
   *  otherwise it is the live worker's while a snap is under way. */
  private frameNow(): Frame | null {
    return (this.online ? null : this.live?.now) ?? this.game.engine.now ?? null;
  }
  /** Runs a game job (a sim, a game played again) while the page keeps drawing: every snap it
   *  plays on the live worker, or online a slice of a frame at a time here. False when the page
   *  went away first. */
  private async work(job: GameJob, gone: () => boolean) {
    if (this.link) return (await this.link.drive(job, gone)) !== null;
    const g = this.game;
    for (let s = job.next(); !s.done; ) {
      const until = performance.now() + 12;
      while (!s.done && performance.now() < until) {
        if (s.value) g.playOut(s.value);
        s = job.next();
      }
      await new Promise((go) => setTimeout(go, 0));
      if (gone()) return false;
    }
    return true;
  }
  /** The heading of the person's team: toward where it attacks on this snap. */
  private headingOf(attack: number, side: 0 | 1) {
    return side === 0 ? (attack > 0 ? 0 : Math.PI) : attack > 0 ? Math.PI : 0;
  }

  // ------------------------------------------------------------------------------------------
  // a snap: calls in, setup, the crane down into the view

  private colorsFor(offense: string) {
    const m = this.match,
      home = schoolColors(m.home).primary,
      // the visitors wear white
      away = '#f1f1f1';
    const c = (s: string) => (s === m.home ? home : away);
    this.scene?.colors(c(offense), c(offense === m.home ? m.away : m.home));
  }

  /** Every frame of the snap being played, for the moment's slow motion (packed: `FootballReel`). */
  private liveFrames = new FootballReel();
  /** The next snap's worth worked out on the worker too, while the shots between snaps run, so
   *  its first ticks don't wait on it. */
  private warmWorker() {
    if (this.link && this.game.m.phase !== 'final')
      void this.link.warm({ seen: this.game.nextSeen(), practice: [], first: 0 });
  }

  /** This person's input for a tick (the next after the newest frame, `fr`, unless online says
   *  another), from the devices as they are now. */
  private sampleAt(fr: Frame, now: number, tick = fr.tick + 1) {
    if (this.game.autopilot) {
      const input = rest(tick, this.user);
      if (fr.players.some((p) => p.controlled)) input.cmd = HAND_TO_STAFF;
      return input;
    }
    const c = this.controls,
      side = this.mySide(),
      me = this.meIn(fr);
    return c.sample(tick, this.user, fr, Math.max(0, me), side, this.rig.heading, now);
  }

  /** The next snap from the person's call (none when they aren't on the field). */
  private startSnap(call = '', hurry = false) {
    const g = this.game,
      person = g.personOn(),
      setup = g.play(person ? { [person]: call } : {});
    // the worker plays it from the same setup; the page has its first frame already
    this.link?.start(setup);
    this.snapBegan(setup, hurry);
  }
  /** A snap's first frame is up: the field, the person's player and the camera for it. */
  private snapBegan(setup: SnapRecord['setup'], hurry: boolean) {
    const g = this.game,
      f = g.engine.now;
    const from = this.presented;
    this.pendingHuddle =
      setup.huddle && this.gathering && from
        ? {
            from,
            tick: f.tick,
            swapSides: this.lastRec?.setup.offense !== setup.offense,
          }
        : null;
    this.gathering = null;
    this.presented = null;
    // a staff's timeout to ice the kick shows on the score bug
    this.changed();
    // nothing held or queued between snaps carries into this one
    this.controls.clear();
    this.colorsFor(setup.offense);
    this.scene?.reset();
    // on defense each snap starts on the last player picked there (the Mike the first time)
    const side = this.mySide();
    const want = side === 1 ? this.lastPick : '';
    if (want) {
      const slot = f.players.findIndex((p, i) => p.id === want && i < 11 === (side === 0));
      if (slot >= 0) this.controls.pick(slot);
    }
    const heading = this.headingOf(setup.attack, side);
    // Kickoff returns start at the receiving end so the camera is there at the strike.
    if (f.kind === 'kickoff' && side === 1 && this.scene) {
      const shot = pickShot(this.moment(f, this.meIn(f, side), side), this.ui.camera);
      const { pose, scale } = fit(shot, this.scene.aspect);
      this.rig.cut(pose, shot.heading, scale);
    } else if (hurry) this.rig.cut(huddlePose(f, heading), heading);
    else this.rig.craneFrom(huddlePose(f, heading), heading);
    this.lastFrame = f;
    this.live = { before: f, now: f, at: performance.now() };
    this.liveFrames.reset(f);
    this.qbSlot = this.slotsOf(g.snap).findIndex((x, i) => i < 11 && x.position === 'QB');
    this.tickPace.acc = 0;
    this.snapEvents = [];
    this.heard.clear();
    this.set({ call: null, menu: null, preview: null, flag: null });
    this.setStage('play');
  }

  /** What the next snap needs from the person, or the staff's calls straight in. */
  private nextCall() {
    if (this.online) return this.nextCallOnline();
    const g = this.game,
      m = g.m;
    if (m.phase === 'final') return this.setStage('final');
    if (g.otPending) return this.overtimeToss();
    // the staffs manage the clock first; on defense the other sideline has called its play
    const ready = g.prepare();
    this.warmWorker();
    if (!g.personOn()) return this.startSnap();
    this.set({
      call: ready.offense ? { offense: ready.offense } : { hurry: this.ui.call?.hurry },
    });
    this.changed();
    this.gatherAfterPlay();
    this.setStage('call');
  }

  /** The person's call for their side. */
  choose(side: 'offense' | 'defense', id: string) {
    if (!id || this.ui.stage !== 'call') return;
    if (this.online) {
      // the call goes in sealed; the snap starts once both people have called
      this.hurry = side === 'offense' && !!this.ui.call?.hurry;
      this.set({ call: null });
      return this.versus.decide({ call: id });
    }
    if (side === 'offense') this.startSnap(id, !!this.ui.call?.hurry);
    else if (this.ui.call?.offense) this.startSnap(id);
  }
  /** The person's recent calls on this side, most recent first. */
  recentCalls(offense: boolean) {
    const recent = new Set<string>();
    for (let i = this.game.snaps.length - 1; i >= 0 && recent.size < 12; i--) {
      const r = this.game.snaps[i],
        call = r.calls?.[this.user];
      if (call && (r.setup.offense === this.user) === offense) recent.add(call);
    }
    return [...recent];
  }
  /** Two-point try instead of the kick: its call sheet. */
  goForTwo() {
    this.set({ call: { ...this.ui.call, try: 'two' } });
  }
  /** Back from the two-point sheet to the try's choice. */
  kickInstead() {
    this.set({ call: { ...this.ui.call, try: undefined } });
  }
  setHurry(hurry: boolean) {
    this.set({ call: { ...this.ui.call, hurry } });
  }

  // ------------------------------------------------------------------------------------------
  // after the whistle

  private endSnap() {
    const g = this.game,
      rec = g.snap!,
      events = this.snapEvents;
    this.snapEvents = [];
    this.lastRec = rec;
    this.keepPlayed(rec, events);
    this.live = null;
    this.controls.clear();
    // a flag the person's team chooses on (to take it, or the 10-second runoff it offers): the
    // hold waits on the call
    const pen = g.engine.result?.penalty,
      flag = g.flag,
      runoff = g.runoffChoice,
      save = flag || runoff ? null : g.runoffSave;
    if (pen && (flag || runoff || save)) {
      this.booth?.flag();
      this.holdNext = () => {};
      this.flagAt = performance.now();
      const play = g.engine.result!.event,
        school = flag?.choice ?? runoff?.school ?? save!.school;
      this.set({
        flag: {
          title: `${FB_FOUL_NAME[pen.foul]} on ${schoolAbbr(pen.on)}`,
          ...(save
            ? saveChoices(save, staffSaves(g.m, school, save.left))
            : flagChoices(
                g.m,
                play,
                pen,
                !!flag,
                runoff,
                {
                  accept: !flag || staffAccepts(g.m, school, play, pen.accept),
                  runoff: staffRunoff(g.m, school, runoff?.left),
                  kick: !!g.tryKick && !(tryAgain(g.m, school, pen.accept) > tryPoints(g.m, play)),
                },
                g.tryKick,
              )),
        },
        menu: null,
        preview: null,
      });
      this.setStage('hold');
      // the better choice has the focus, so a pad's A or Enter takes it
      this.later(
        () => document.querySelector<HTMLButtonElement>('.live-flag .is-best')?.focus(),
        0,
      );
      this.settleFlag = (c) => this.settle(rec, events, c, !!c);
      return;
    }
    this.settle(rec, events);
  }
  /** When the flag's choice went up: presses in the first moment are the play's, not a choice. */
  private flagAt = 0;
  private settleFlag: (c?: FlagChoice) => void = () => {};
  /** Makes the choice on the flag on the last snap: its card's button at this place. */
  chooseFlag(at: number) {
    const c = this.ui.flag?.choices[at];
    if (!c || performance.now() - this.flagAt < FLAG_GUARD_MS) return;
    this.set({ flag: null });
    const go = this.settleFlag;
    this.settleFlag = () => {};
    go(c);
  }
  /** The finished snap onto the match, then the hold on it and whatever the play earned. */
  private settle(rec: SnapRecord, events: LiveEvent[], c?: FlagChoice, chose = false) {
    const g = this.game,
      before = { home: g.m.homeScore, away: g.m.awayScore },
      pen = g.engine.result?.penalty;
    g.finish(c?.accept, c?.runoff, c?.save, c?.kick);
    if (this.returnControl) {
      g.setAutopilot(this.user, false);
      this.returnControl = false;
    }
    this.booth?.snap(rec, events, before, g.m, chose, (id) => this.numberOf(id));
    this.warmWorker();
    this.showSnapFeedback(rec, events, before, pen);
    const p = packageFor(g.m, rec, events, before);
    this.pkg = p;
    if (p.card) this.showCard(p.card);
    if (this.diagnostics.audio && (p.moment || p.celebrate))
      sound.crowd(
        rec.setup.offense === this.match.home || p.celebrate?.side === 'defense' ? 1 : 0.2,
      );
    this.holdNext = () => this.runPackage(p, rec);
    this.set({ moment: p.moment, menu: null, preview: null });
    this.changed();
    // after the person's call on a flag the hold has been seen: straight on
    if (chose) return this.holdNext();
    if (!p.moment && !p.celebrate && !p.replay) this.gatherAfterPlay();
    this.setStage('hold');
  }
  /** Present the result once at the whistle or when a flag choice is settled. */
  private showSnapFeedback(
    rec: SnapRecord,
    events: readonly LiveEvent[],
    before: { home: number; away: number },
    penalty: Penalty | null | undefined,
  ) {
    if (!rec.event) return;
    const m = this.game.m;
    const feedback = footballFeedback(rec, events, before, m);
    const foul = penalty ?? rec.result?.after?.at(-1);
    let ruling: Ruling | null = null;
    if (foul) {
      const athlete = this.athlete(foul.player);
      const result =
        !penalty && m.phase === 'scrimmage'
          ? {
              ...rec.event,
              afterDown: m.down,
              afterDistance: m.distance,
              afterSpot: m.spot,
              afterPossession: m.possession,
            }
          : rec.event;
      ruling = {
        key: rec.event.n,
        school: foul.on,
        number: athlete ? this.numberOf(athlete.id) : null,
        title: FB_FOUL_NAME[foul.foul],
        label: `${!penalty || penalty.choice === null ? 'Enforced' : rec.onKick ? 'Accepted on the Kickoff' : rec.took ? 'Accepted' : 'Declined'}${rec.runoff ? ' + 10-Second Runoff' : rec.saved ? ' + Timeout, No Runoff' : ''}`,
        outcome: flagOutcome({ ...m, homeScore: before.home, awayScore: before.away }, result),
      };
    }
    this.set({ feedback, ruling });
    if (feedback) {
      const duration = feedback.kind === 'first-down' ? 1800 : 2600;
      this.later(() => {
        if (this.ui.feedback === feedback) this.set({ feedback: null });
      }, duration);
    }
    if (ruling)
      this.later(() => {
        if (this.ui.ruling === ruling) this.set({ ruling: null });
      }, 4000);
  }
  private showCard(id: string) {
    this.set({ card: id });
    this.later(() => {
      if (this.ui.card === id) this.set({ card: null });
    }, 4500);
  }

  /** The moment, the celebration, the replay, in order; then the next call. */
  private runPackage(p: Package, rec: SnapRecord) {
    this.holdNext = () => {};
    this.momentSide = undefined;
    const steps: (() => void)[] = [];
    if (p.moment) steps.push(() => this.setStage('moment'));
    if (p.celebrate) steps.push(() => this.setStage('celebrate'));
    // online a replay would eat the next call's time: the hold and the moment only
    if (p.replay && !this.online) {
      const r = p.replay;
      steps.push(() => {
        const span = 150,
          end = rec.inputs.length,
          at = Math.max(0, r.at - rec.setup.tick);
        this.startPlayback(
          rec,
          r.angles.slice(0, 3).map((angle, k) => ({
            angle,
            from: Math.max(0, at - (k === 0 ? span : 90)),
            to: Math.min(end, at + 50),
            slow: [at - 30, at + 30] as [number, number],
          })),
          () => this.advance(),
        );
        this.setStage('replay');
        this.booth?.replay(rec, () => this.ui.stage === 'replay' && this.lastRec === rec);
      });
    }
    let n = 0;
    this.advance = () => {
      if (n < steps.length) return steps[n++]();
      this.advance = () => {};
      if (p.drive) {
        const d = p.drive;
        this.set({ drive: d });
        this.later(() => {
          if (this.ui.drive === d) this.set({ drive: null });
        }, 4000);
      }
      this.afterPeriod();
    };
    this.advance();
  }

  /** The period ends before the next call once its clock has run out. */
  private afterPeriod() {
    if (this.online) return this.afterPeriodOnline();
    const m = this.game.m,
      q = m.quarter;
    if (this.game.endPeriod()) {
      this.changed();
      if (m.phase === 'final') return this.setStage('final');
      if (q === 2) return this.setStage('half');
      return this.setStage('break');
    }
    this.nextCall();
  }

  /** Any button skips a presentation shot. */
  skip() {
    const s = this.ui.stage;
    if (s === 'open') return this.setStage('runout');
    if (s === 'runout') return this.setStage('toss');
    if (s === 'hold') return this.holdNext();
    if (s === 'moment' || s === 'celebrate') return this.advance();
    if (s === 'replay' && !this.ui.replay?.controls) {
      const pb = this.playback;
      this.playback = null;
      this.set({ replay: null });
      return pb?.then();
    }
    if (s === 'break') return this.nextCall();
    if (s === 'highlights') {
      this.playback = null;
      this.set({ replay: null });
      return this.highlightDone();
    }
  }

  // ------------------------------------------------------------------------------------------
  // online: the match protocol decides what comes next; the screen follows it

  /** Online: a snap that ended, held until the next frame shows it. */
  private ended: {
    rec: SnapRecord;
    events: LiveEvent[];
    before: { home: number; away: number };
    pen: Penalty | null;
    quarter: number;
  } | null = null;
  /** Online: the snap waiting on a flag's choice, settled once it is made. */
  private flagWait: FootballRuntime['ended'] = null;
  /** Online: the quarter of the last snap, for the break after it. */
  private snapQuarter = 1;
  /** Online: the stop the screen last followed, and whether the last call went hurry-up. */
  private seenK = -1;
  private hurry = false;
  /** The online call stop where we asked for a timeout, and the stop its review belongs to. */
  private timeoutRequest: { stop: number; step: number } | null = null;
  private timeoutReviewAt: number | null = null;
  /** Online: the game was played again from the other device's record. */
  private resynced = false;
  /** Online: the events already heard this snap, so a tick played again after a rewind doesn't
   *  sound twice. */
  private heard = new Set<string>();

  private listenOnline(o: OnlineGame) {
    o.hooks = {
      onStretch: () => {
        const g = this.game;
        this.snapBegan(g.snap!.setup, this.hurry);
        this.hurry = false;
      },
      onTick: (frame, events) => {
        const f = frame as Frame,
          evs = events as LiveEvent[];
        this.liveFrames.push(f);
        this.snapEvents.push(...evs);
        const fresh = evs.filter((e) => {
          const { id, ...rest } = e,
            key = JSON.stringify(rest);
          void id;
          if (this.heard.has(key)) return false;
          this.heard.add(key);
          return true;
        });
        if (fresh.length && this.scene) this.react(fresh, f, this.scene);
      },
      onRewind: (tick) => {
        this.liveFrames.keepBefore(tick);
        this.snapEvents = this.snapEvents.filter((e) => e.tick < tick);
      },
      onEnded: () => {
        const g = this.game,
          m = g.m;
        this.ended = {
          rec: g.snap!,
          events: this.snapEvents,
          before: { home: m.homeScore, away: m.awayScore },
          pen: g.engine.result?.penalty ?? null,
          quarter: m.quarter,
        };
      },
      onSync: () => {
        this.resynced = true;
      },
    };
    o.subscribe(() => this.onlineChanged());
  }
  /** The protocol moved: what the screen shows of it, and the stop it is on now. */
  private onlineChanged() {
    const v = this.online?.versus;
    if (!v) return;
    const next: OnlineUi = {
      waitOn: v.waiting && !v.solo ? this.them : null,
      left: v.left,
      away: v.awayLeft,
      solo: v.solo,
      gone: v.gone,
    };
    const was = this.ui.online;
    if (
      !was ||
      was.waitOn !== next.waitOn ||
      was.left !== next.left ||
      was.away !== next.away ||
      was.solo !== next.solo ||
      was.gone !== next.gone
    )
      this.set({ online: next });
    if (v.gone && this.ui.stage !== 'final') {
      this.set({ call: null, flag: null, menu: null, sheet: null });
      return this.setStage('final');
    }
    if (this.ui.sheet === 'timeout' && (v.k !== this.timeoutReviewAt || !v.mineToDecide))
      this.resume();
    if (v.k === this.seenK) return;
    this.seenK = v.k;
    const request = this.timeoutRequest;
    if (request && request.stop !== v.k) this.timeoutRequest = null;
    const st = this.ui.stage;
    // a flag's choice made (here or on the other device): the snap goes on the match
    const flag = this.flagWait;
    if (flag && !(v.phase === 'stop' && v.stop?.kind === 'flag')) {
      this.flagWait = null;
      this.set({ flag: null });
      return this.settleOnline(flag, true);
    }
    if (st === 'toss') return this.tossOnline();
    // a new call (after a timeout either side called): the call sheet again
    if (st === 'call') {
      this.nextCallOnline();
      const step = request && request.stop !== v.k ? this.game.record.steps[request.step] : null;
      if (
        step &&
        'timeout' in step &&
        step.timeout === this.user &&
        v.stop?.kind === 'call' &&
        v.mineToDecide
      )
        this.openTimeout(v.k);
    }
  }
  /** The coin toss as it stands: this person's to call or pick, or the other's. */
  private tossOnline() {
    const v = this.versus,
      g = this.game,
      stop = v.phase === 'stop' ? v.stop : null,
      mine = v.mineToDecide;
    const pending = stop?.kind === 'toss' || stop?.kind === 'ot-toss';
    if (this.onlineCallPending && !pending) this.startTossAnimation();
    this.onlineCallPending = pending;
    if (stop?.kind === 'ot-toss') return this.set({ toss: { step: mine ? 'ot-call' : 'wait' } });
    // (the side with the choice won the toss in the odd periods)
    if (stop?.kind === 'ot-pick')
      return this.set({
        toss: mine ? { step: 'ot-choose', won: g.m.otRound % 2 === 1 } : { step: 'wait' },
      });
    // overtime's choice made: who has the ball first, and on to its first call
    if (g.m.otRound) {
      if (this.ui.toss.step !== 'ot-first') {
        this.showFrame = null;
        this.changed();
        this.set({ toss: { step: 'ot-first', receive: g.m.otFirst } });
      }
      return;
    }
    if (stop?.kind === 'toss') return this.set({ toss: { step: mine ? 'call' : 'wait' } });
    if (stop?.kind === 'pick') {
      if (!mine) return this.set({ toss: { step: 'wait' } });
      if (this.ui.toss.step !== 'goal') this.set({ toss: { step: 'choose', won: true } });
      return;
    }
    if (g.record.toss && this.ui.toss.step !== 'kickoff') {
      this.changed();
      this.set({ toss: { step: 'kickoff', receive: g.m.openingReceiver } });
    }
  }
  /** Online, the screen picks up wherever the game stands: on opening, and after catching up. */
  private resumeOnline() {
    const g = this.game,
      v = this.versus;
    this.ended = this.flagWait = null;
    this.seenK = v.k;
    this.timeoutRequest = null;
    if (this.ui.sheet === 'timeout') this.resume();
    this.lastRec = g.snaps.filter((r) => r.result).at(-1) ?? null;
    this.lastFrame = g.engine.now ?? this.lastFrame;
    this.set({ flag: null, menu: null, call: null });
    this.changed();
    if (v.phase === 'over' || g.m.phase === 'final') return this.setStage('final');
    if (!g.record.toss) {
      this.setStage('toss');
      return this.tossOnline();
    }
    if (v.phase === 'stretch' && g.snap) return this.snapBegan(g.snap.setup, true);
    this.nextCallOnline();
  }
  /** The call: this person's sheet while theirs to make, else the wait on the other. */
  private nextCallOnline() {
    const g = this.game,
      v = this.versus;
    if (v.phase === 'over' || g.m.phase === 'final') return this.setStage('final');
    if (v.phase === 'stretch') return;
    if (v.stop?.kind === 'ot-toss' || v.stop?.kind === 'ot-pick') {
      this.setStage('toss');
      return this.tossOnline();
    }
    if (v.stop?.kind === 'call' && v.mineToDecide) {
      const ready = g.prepare();
      this.set({
        call: ready.offense ? { offense: ready.offense } : { hurry: this.ui.call?.hurry },
      });
    } else this.set({ call: null });
    this.changed();
    if (this.ui.stage !== 'call') {
      this.gatherAfterPlay();
      this.setStage('call');
    }
  }
  /** A snap over online: a flag's choice waits (on this person or the other), else it shows. */
  private endSnapOnline(e: NonNullable<FootballRuntime['ended']>) {
    const g = this.game,
      v = this.versus;
    this.snapEvents = [];
    this.lastRec = e.rec;
    // online a rewind can still correct the snap's frames: its replay rebuilds from the record
    this.keepPlayed(e.rec, null);
    this.snapQuarter = e.quarter;
    this.controls.clear();
    if (v.phase === 'stop' && v.stop?.kind === 'flag') {
      this.booth?.flag();
      this.flagWait = e;
      this.seenK = v.k;
      this.holdNext = () => {};
      const flag = g.flag;
      if (v.mineToDecide && flag) {
        this.flagAt = performance.now();
        this.set({
          flag: {
            title: `${FB_FOUL_NAME[flag.foul]} on ${schoolAbbr(flag.on)}`,
            ...flagChoices(g.m, g.engine.result!.event, flag, true, null, {
              accept: staffAccepts(g.m, flag.choice!, g.engine.result!.event, flag.accept),
              runoff: false,
            }),
          },
          menu: null,
          preview: null,
        });
        this.later(
          () => document.querySelector<HTMLButtonElement>('.live-flag .is-best')?.focus(),
          0,
        );
        this.settleFlag = (c) => {
          if (c) this.versus.decide({ accept: c.accept });
        };
      } else this.set({ flag: null, menu: null, preview: null });
      return this.setStage('hold');
    }
    this.settleOnline(e, false);
  }
  /** The finished snap, already on the match: the hold on it and whatever the play earned. */
  private settleOnline(e: NonNullable<FootballRuntime['ended']>, chose: boolean) {
    const g = this.game,
      rec = e.rec;
    this.booth?.snap(rec, e.events, e.before, g.m, chose, (id) => this.numberOf(id));
    this.snapQuarter = e.quarter;
    this.showSnapFeedback(rec, e.events, e.before, e.pen);
    const p = packageFor(g.m, rec, e.events, e.before);
    this.pkg = p;
    if (p.card) this.showCard(p.card);
    if (this.diagnostics.audio && (p.moment || p.celebrate))
      sound.crowd(
        rec.setup.offense === this.match.home || p.celebrate?.side === 'defense' ? 1 : 0.2,
      );
    this.holdNext = () => this.runPackage(p, rec);
    this.set({ moment: p.moment, menu: null, preview: null });
    this.changed();
    if (chose) return this.holdNext();
    if (!p.moment && !p.celebrate) this.gatherAfterPlay();
    this.setStage('hold');
  }
  /** After the snap's shots: a quarter's end, halftime, the final, or the next call. */
  private afterPeriodOnline() {
    const m = this.game.m;
    this.changed();
    if (this.versus.phase === 'over' || m.phase === 'final') return this.setStage('final');
    if (m.quarter !== this.snapQuarter)
      return this.setStage(this.snapQuarter === 2 ? 'half' : 'break');
    this.nextCallOnline();
  }

  // ------------------------------------------------------------------------------------------
  // replays and highlights

  /** A snap just ended: its live frames are kept for its replay, and only the snaps a replay or
   *  the highlights could still want stay kept. */
  private keepPlayed(rec: SnapRecord, events: LiveEvent[] | null) {
    if (events) this.played.keep(rec, this.liveFrames.all(), events);
    const snaps = this.game.snaps;
    this.played.only([rec, ...highlights(snaps, 0), ...highlights(snaps, this.halfStart)]);
  }

  private startPlayback(rec: SnapRecord, queue: Playback['queue'], then: () => void, hold = false) {
    const { frames, events } = this.played.of(rec),
      flags: Playback['flags'] = [];
    for (const e of events)
      if (e.t === 'flag') {
        const i = frames.findIndex((f) => f.tick === e.tick),
          f = frames[i];
        if (f)
          flags.push({
            i,
            x: f.players[e.on]?.x ?? f.ball.x,
            z: f.players[e.on]?.z ?? f.ball.z,
          });
      }
    const first = queue[0] ?? {
      angle: 'end-zone' as Angle,
      from: 0,
      to: frames.length - 1,
      slow: null,
    };
    this.playback = {
      frames,
      flags,
      rec,
      t: first.from,
      from: first.from,
      to: Math.min(frames.length - 1, first.to),
      angle: first.angle,
      speed: 1,
      slow: first.slow,
      paused: false,
      hold,
      queue: queue.slice(1),
      then,
      rig: new Rig(),
    };
    this.set({ replay: { angle: first.angle, speed: 1, paused: false, controls: hold } });
  }

  /** The last play again from the pause screen, with the free camera and the controls. */
  instantReplay() {
    // while a flag waits on the person, the flagged snap (not yet applied) is the last play
    const rec =
      this.ui.flag && this.lastRec ? this.lastRec : this.game.snaps.filter((r) => r.result).at(-1);
    if (!rec) return;
    this.resumeStage = this.ui.stage;
    this.startPlayback(
      rec,
      [{ angle: 'end-zone', from: 0, to: rec.inputs.length, slow: null }],
      () => this.setStage(this.resumeStage),
      true,
    );
    this.set({ sheet: null, paused: false });
    this.setStage('replay');
  }
  setReplayAngle(a: Angle | 'free') {
    const pb = this.playback;
    if (!pb || !this.ui.replay) return;
    pb.angle = a;
    pb.rig = new Rig();
    this.set({ replay: { ...this.ui.replay, angle: a } });
  }
  setReplaySpeed(v: number) {
    const pb = this.playback;
    if (!pb || !this.ui.replay) return;
    pb.speed = v;
    this.set({ replay: { ...this.ui.replay, speed: v } });
  }
  toggleReplay() {
    const pb = this.playback;
    if (!pb || !this.ui.replay) return;
    pb.paused = !pb.paused;
    // played to its end: play it again from the start
    if (!pb.paused && pb.t >= pb.to) {
      pb.t = pb.from;
      pb.rig = new Rig();
    }
    this.set({ replay: { ...this.ui.replay, paused: pb.paused } });
  }
  scrub(ticks: number) {
    const pb = this.playback;
    if (!pb || !this.ui.replay) return;
    pb.paused = true;
    pb.t = Math.max(pb.from, Math.min(pb.to, Math.round(pb.t) + ticks));
    pb.rig = new Rig();
    this.set({ replay: { ...this.ui.replay, paused: true } });
  }
  replayDone() {
    const pb = this.playback;
    this.playback = null;
    this.set({ replay: null });
    pb?.then();
  }
  /** Free camera: drag to orbit, wheel or pinch to zoom. */
  orbitBy(dx: number, dy: number) {
    const o = this.orbit;
    o.yaw += dx * 0.01;
    o.pitch = Math.max(0.08, Math.min(1.4, o.pitch + dy * 0.01));
  }
  zoomBy(k: number) {
    this.orbit.dist = Math.max(6, Math.min(80, this.orbit.dist * k));
  }

  /** The half's (or the game's) biggest plays, rebuilt from the saved snaps. */
  playHighlights(final: boolean) {
    const list = highlights(this.game.snaps, final ? 0 : this.halfStart),
      back = this.ui.stage;
    let i = 0;
    const next = () => {
      const r = list[i++];
      if (!r) {
        this.playback = null;
        this.set({ replay: null });
        return this.setStage(back);
      }
      const at = Math.max(0, decisive(this.played.of(r).events, r.event!) - r.setup.tick);
      this.startPlayback(
        r,
        [
          {
            angle: 'sideline',
            from: Math.max(0, at - 160),
            to: Math.min(r.inputs.length, at + 60),
            slow: [at - 20, at + 20],
          },
        ],
        next,
      );
    };
    this.highlightDone = () => this.setStage(back);
    this.setStage('highlights');
    next();
  }
  hasHighlights(final: boolean) {
    if (this.online) return false;
    return highlights(this.game.snaps, final ? 0 : this.halfStart).length > 0;
  }
  /** Out of halftime into the second half's kickoff. */
  secondHalf() {
    this.halfStart = this.game.snaps.length;
    this.nextCall();
  }

  // ------------------------------------------------------------------------------------------
  // the coin toss

  private advanceAutopilot(stage: Stage, since: number): boolean {
    if (stage === 'call') this.afterPeriod();
    else if (stage === 'hold' && this.ui.flag) {
      this.set({ flag: null });
      const settle = this.settleFlag;
      this.settleFlag = () => {};
      settle();
    } else if (stage === 'half' && since > 5) this.secondHalf();
    else if (stage === 'toss' && !this.ui.tossAnimating) {
      const step = this.ui.toss.step;
      if (step === 'call') this.callToss(true);
      else if (step === 'choose' || step === 'goal') this.chooseGoal(true);
      else if (step.startsWith('ot-')) this.kickoff();
      else return false;
    } else return false;
    return true;
  }

  private startTossAnimation() {
    this.tossStarted = (performance.now() - this.stageAt) / 1000;
    this.set({ tossAnimating: true });
  }

  private coinSeconds(since: number) {
    return this.tossStarted === null ? 0 : Math.max(0, since - this.tossStarted);
  }

  callToss(heads: boolean) {
    if (this.online) return this.versus.decide({ heads });
    this.startTossAnimation();
    if (this.game.tossWon(heads)) return this.set({ toss: { step: 'choose', won: true } });
    // the other captain defers: you receive the opening kick
    const { receiver } = this.game.toss({ heads });
    this.tossed(receiver, 'kickoff', false);
  }
  private tossed(receiver: string, step: Toss['step'], won: boolean) {
    this.changed();
    this.set({ toss: { step, won, receive: receiver } });
  }
  /** Receive or kick: the other captain picks the goal. Defer: he receives, you pick the goal. */
  chooseToss(pick: 'receive' | 'kick' | 'defer') {
    if (this.online && pick !== 'defer') return this.versus.decide({ pick });
    if (pick === 'defer')
      return this.set({
        toss: { step: 'goal', won: true, receive: this.them },
      });
    const { receiver } = this.game.toss({ heads: this.wonWith(), pick });
    this.tossed(receiver, 'kickoff', true);
  }
  /** Defend the left end: your team attacks toward +x in the first quarter. */
  chooseGoal(left: boolean) {
    if (this.online) return this.versus.decide({ pick: 'defer', left });
    const { receiver } = this.game.toss({ heads: this.wonWith(), pick: 'defer', left });
    this.tossed(receiver, 'kickoff', true);
  }
  /** The call that won the toss. */
  private wonWith() {
    return this.game.tossWon(true);
  }
  kickoff() {
    this.nextCall();
  }

  // ------------------------------------------------------------------------------------------
  // the overtime toss

  /** The visitors' call of the overtime toss, held while the winner (this person) chooses. */
  private otHeads: boolean | null = null;
  /** Overtime: the toss to call (a person with the visitors, before the first period) or the
   *  choice to make (a person whose school has it this period). */
  private overtimeToss() {
    const g = this.game;
    this.showFrame = null;
    this.changed();
    this.set({
      call: null,
      toss: g.otCaller ? { step: 'ot-call' } : { step: 'ot-choose', won: g.m.otRound % 2 === 1 },
    });
    this.setStage('toss');
  }
  callOvertime(heads: boolean) {
    if (this.online) return this.versus.decide({ heads });
    this.startTossAnimation();
    const g = this.game;
    if (g.otPicker(heads)) {
      this.otHeads = heads;
      return this.set({ toss: { step: 'ot-choose', won: true } });
    }
    this.overtimeChosen(g.overtime({ heads }));
  }
  chooseOvertime(pick: 'offense' | 'defense') {
    if (this.online) return this.versus.decide({ pick });
    const heads = this.otHeads;
    this.otHeads = null;
    this.overtimeChosen(this.game.overtime({ ...(heads !== null ? { heads } : {}), pick }));
  }
  private overtimeChosen(first: string) {
    this.changed();
    this.set({ toss: { step: 'ot-first', receive: first } });
  }

  // ------------------------------------------------------------------------------------------
  // pause, camera, the pre-snap menus

  pause() {
    this.controls.clear();
    // online the game plays on under the menu
    this.set({ paused: !this.online, sheet: 'pause' });
  }
  resume() {
    this.timeoutReviewAt = null;
    this.set({ paused: false, sheet: null });
  }
  renderDefaults() {
    return footballRenderDefaults(this.renderQuality);
  }
  setRenderDiagnostics(settings: FieldDiagnostics | null) {
    const next = settings ?? this.renderDefaults();
    if (next.holdShot !== this.diagnostics.holdShot) this.controls.clear();
    if ((!next.audio && this.diagnostics.audio) || (next.holdShot && !this.diagnostics.holdShot)) {
      this.booth?.update(false);
      sound.standsOff();
    }
    this.diagnostics = next;
    this.scene?.setDiagnostics(next, !!settings);
  }
  openAdjust() {
    this.controls.clear();
    this.set({ sheet: 'adjust', paused: !this.online && this.ui.paused });
  }
  closeSheet() {
    this.set({ sheet: null, paused: false });
  }
  setCamera(c: CameraSettings) {
    saveCamera(c);
    this.set({ camera: c });
  }
  cameraProfile(): CameraUnit {
    const frame = this.frameNow() ?? this.lastFrame;
    return frame ? cameraUnit(frame, this.mySide()) : 'kicking';
  }
  setCameraPreview = (profile: CameraUnit | null) => {
    this.cameraPreview = profile;
  };
  private previewPose(frame: Frame, aspect: number, rec = this.rec): Pose {
    const side = this.mySide(rec);
    const moment = this.moment(frame, this.meIn(frame, side), side, rec);
    return fit(pickShot(moment, this.ui.camera, this.cameraPreview ?? undefined), aspect).pose;
  }
  setPreview(p: number | null) {
    if (p !== this.ui.preview) this.set({ preview: p });
  }
  timeout() {
    if (!this.canTimeout()) return;
    if (this.online) {
      this.timeoutRequest = { stop: this.versus.k, step: this.game.record.steps.length };
      this.resume();
      this.versus.decide({ timeout: true });
      return;
    }
    this.game.timeout();
    this.openTimeout();
  }
  private openTimeout(stop: number | null = null) {
    this.timeoutReviewAt = stop;
    this.controls.clear();
    this.set({ sheet: 'timeout', paused: !this.online, version: this.ui.version + 1 });
  }
  canTimeout() {
    if (this.online) {
      const v = this.versus;
      return (
        this.ui.stage === 'call' &&
        v.mineToDecide &&
        v.stop?.kind === 'call' &&
        this.game.canTimeout(this.user)
      );
    }
    return !this.game.autopilot && this.ui.stage === 'call' && this.game.canTimeout();
  }
  /** A scheduled game can hand the rest of the half or the game to the staffs between snaps. */
  canSim(to: 'half' | 'end') {
    const m = this.game.m;
    return (
      this.scheduled &&
      !this.game.snap &&
      ['call', 'break', 'half'].includes(this.ui.stage) &&
      m.phase !== 'final' &&
      (to === 'end' || m.quarter <= 2)
    );
  }
  /** Both staffs play on, on the same engine, to halftime or to the final. */
  async sim(to: 'half' | 'end') {
    if (!this.canSim(to) || this.ui.wait) return;
    this.set({
      sheet: null,
      wait: to === 'half' ? 'Sim to Halftime' : 'Sim to End',
      call: null,
      drive: null,
      card: null,
      ruling: null,
      feedback: null,
    });
    if (!(await this.work(this.game.simming(to), () => !this.canvas))) return;
    this.lastRec = this.game.snaps.filter((r) => r.result).at(-1) ?? this.lastRec;
    this.lastFrame = this.frameNow() ?? this.lastFrame;
    this.set({ wait: null, paused: false });
    this.changed();
    if (this.game.m.phase === 'final') return this.setStage('final');
    this.setStage('half');
  }
  /** Instant replay is offered between snaps, never over another replay or the highlights. */
  hasReplay() {
    if (this.online) return false;
    return (
      this.game.snaps.some((r) => r.result) &&
      ['call', 'hold', 'break', 'half', 'final'].includes(this.ui.stage)
    );
  }
  /** The device the person last used, for the button labels and the phone's pad. */
  usedDevice(d: Device) {
    if (this.ui.device !== d) this.set({ device: d });
  }

  /** A pre-snap menu, as the person's side names it. */
  openMenu(kind: Menu) {
    const f = this.frameNow(),
      rec = this.game.snap;
    if (this.game.autopilot || this.ui.stage !== 'play' || !f || !rec || f.phase !== 'set') return;
    const off = this.mySide(rec) === 0;
    const real: Menu = off
      ? kind
      : ((
          { audible: 'line', hot: 'backers', motion: 'coverage', protect: 'blitz' } as Partial<
            Record<Menu, Menu>
          >
        )[kind] ?? kind);
    const audibles = (rec.setup.audibles ?? []).map((id) => ({ id, name: playOf(id)?.call ?? id }));
    this.controls.clear();
    this.set({
      menu: { kind: real, items: menuItems(real, f, audibles), at: 0, hot: -1 },
      sheet: null,
    });
  }
  pickMenu(i: number) {
    const m = this.ui.menu;
    if (!m) return false;
    if (m.hot >= 0) {
      if (i >= 0 && i < HOT_ROUTES.length) this.controls.command(hotRouteCmd(m.hot, i));
      this.set({ menu: null });
      return true;
    }
    const item = m.items[i];
    if (!item) return true;
    if (item.cmd < 0) {
      // a receiver picked for a hot route: his routes next
      const icon = -1 - item.cmd;
      this.set({
        menu: {
          ...m,
          hot: icon,
          at: 0,
          items: HOT_ROUTES.map((r, k) => ({ label: r[0].toUpperCase() + r.slice(1), cmd: k })),
        },
      });
      return true;
    }
    this.controls.command(item.cmd);
    this.set({ menu: null });
    return true;
  }
  closeMenu() {
    this.set({ menu: null });
  }

  /** What the keyboard and gamepad call for what isn't an engine input. */
  readonly hooks: Hooks = {
    pause: () =>
      this.ui.sheet || this.ui.stage === 'final' ? this.navigate('back') : this.pause(),
    menu: (m) => this.openMenu(m),
    menuKey: (key) => {
      if (this.ui.sheet) return false;
      const m = this.ui.menu;
      if (this.ui.flag) {
        // the flag's choice: Enter presses the focused button, a number key the button there
        if (typeof key === 'number' && key >= 1 && key <= this.ui.flag.choices.length) {
          this.chooseFlag(key - 1);
          return true;
        }
        return false;
      }
      if (!m) {
        // presentation shots: confirm skips
        if (key === 'confirm' && SKIPPABLE.includes(this.ui.stage) && !this.ui.replay?.controls) {
          this.skip();
          return true;
        }
        return false;
      }
      if (key === 'back') {
        this.closeMenu();
        return true;
      }
      if (key === 'up' || key === 'down') {
        const n = m.items.length || 1;
        this.set({ menu: { ...m, at: (m.at + (key === 'up' ? -1 : 1) + n) % n } });
        return true;
      }
      if (key === 'confirm') return this.pickMenu(m.at);
      return this.pickMenu(key - 1);
    },
    cycle: () => this.cycle(),
    pointAt: (sx, sy) => {
      const f = this.frameNow(),
        rec = this.game.snap;
      if (!f || !rec || this.ui.stage !== 'play') return;
      const me = this.meIn(f);
      if (me < 0) return;
      const slot = pickToward(f, me, this.mySide(rec), this.rig.heading, sx, sy);
      if (slot >= 0) this.controls.pick(slot);
    },
    kickPower: () => this.frameNow()?.kick?.power ?? 0,
    kickStage: () => (this.ui.stage === 'play' ? (this.frameNow()?.kick?.stage ?? null) : null),
    navigate: (key) => this.navigate(key),
    anyButton: () => {
      // a flag to accept or decline is a choice, not a shot to skip
      if (
        !SKIPPABLE.includes(this.ui.stage) ||
        this.ui.sheet ||
        this.ui.flag ||
        this.ui.replay?.controls
      )
        return false;
      this.skip();
      return true;
    },
  };
  /**
   * A gamepad off the field: the D-pad moves focus through the screen's buttons and fields in
   * order (the open sheet's, or the stage's panels), A presses the focused one, B backs out of a
   * sheet or a menu. During a live play the pad plays instead.
   */
  private navigate(key: 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back') {
    const offField = this.ui.stage !== 'play' || !!this.ui.sheet;
    if (!offField || typeof document === 'undefined') return false;
    const dialog =
      this.ui.sheet || this.ui.stage === 'final'
        ? [...document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]')].at(
            -1,
          )
        : undefined;
    if (key === 'back') {
      if (dialog)
        dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      else if (this.ui.sheet) this.closeSheet();
      else if (this.ui.call?.try === 'two') this.set({ call: { ...this.ui.call, try: undefined } });
      return true;
    }
    const root = dialog ?? this.canvas?.parentElement;
    if (!root) return false;
    const items = [
      ...root.querySelectorAll<HTMLElement>(
        'button:not(:disabled), select:not(:disabled), input[role="switch"]:not(:disabled)',
      ),
    ].filter((el) => el.offsetParent !== null && !el.closest('.touch-pad'));
    if (!items.length) return false;
    const at = items.indexOf(document.activeElement as HTMLElement),
      focused = items[at];
    // left and right step a focused list (a camera preset) through its options
    if ((key === 'left' || key === 'right') && stepSelect(focused, key === 'left' ? -1 : 1))
      return true;
    if (key === 'confirm') {
      if (at < 0) items[0].focus();
      else items[at].click();
      return true;
    }
    const step = key === 'up' || key === 'left' ? -1 : 1,
      next = at < 0 ? 0 : (at + step + items.length) % items.length;
    items[next].focus();
    items[next].scrollIntoView?.({ block: 'nearest' });
    return true;
  }
  /** The next player before the snap. */
  cycle() {
    const f = this.frameNow(),
      rec = this.game.snap;
    if (!f || !rec || this.ui.stage !== 'play') return;
    const side = this.mySide(rec),
      qb = this.slotsOf(rec).findIndex((x, i) => i < 11 && x.position === 'QB');
    this.controls.pick(cycleSlot(f, this.meIn(f), side, this.rig.heading, qb));
  }

  // ------------------------------------------------------------------------------------------
  // touch on the field

  /** A tap or click on the field skips a shot, switches players, or targets a receiver. */
  tapField(x: number, y: number) {
    if (SKIPPABLE.includes(this.ui.stage) && this.ui.stage !== 'hold' && !this.ui.replay?.controls)
      return this.skip();
    const s = this.scene,
      f = this.frameNow(),
      rec = this.game.snap;
    if (!s || !f || !rec || this.ui.stage !== 'play') return;
    const side = this.mySide(rec);
    if (f.phase !== 'set' && side === 0) {
      if (
        this.diagnostics.holdShot ||
        this.ui.sheet ||
        this.ui.menu ||
        this.fieldRole(f, this.meIn(f), side) !== 'passer'
      )
        return;
      const receivers = f.eligible.filter((slot) => slot >= 0 && !f.players[slot].down);
      const receiver = s.pickReceiver(x, y, receivers);
      if (receiver >= 0) {
        const n = f.eligible.indexOf(receiver) + 1;
        const target = `t${n}` as `t${1 | 2 | 3 | 4 | 5}`;
        const now = performance.now();
        this.controls.press(target, now);
        this.controls.release(target, now);
      }
      return;
    }
    // before the snap any of yours; on defense after it, any defender
    const slot = s.pick(x, y, side === 0 ? 0 : 11, side === 0 ? 11 : 22);
    if (slot >= 0) this.controls.pick(slot);
  }
  /** The screen direction to the nearest defender in front of the carrier, or null. */
  nearest(): [number, number] | null {
    const f = this.frameNow();
    if (!f) return null;
    const me = this.meIn(f);
    if (me < 0) return null;
    const p = f.players[me],
      them = this.mySide() === 0 ? [11, 22] : [0, 11];
    let best: [number, number] | null = null,
      far = 6;
    for (let i = them[0]; i < them[1]; i++) {
      const q = f.players[i],
        d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < far && d > 0 && !q.down) {
        far = d;
        const [sx, sy] = toScreen(q.x - p.x, q.z - p.z, this.rig.heading);
        best = [sx / d, sy / d];
      }
    }
    return best;
  }

  // ------------------------------------------------------------------------------------------
  // drawing

  private gatherAfterPlay() {
    const { m, homeFirst } = this.game;
    const rec = this.lastRec;
    const from = this.presented ?? this.frameNow();
    if (this.gathering || !rec || !from || m.phase !== 'scrimmage') return;
    const { offense } = this.game.sides();
    const attack = attackOf(m, offense, homeFirst);
    const x = toField(FB.liveSpot(m) + (m.mark ?? 0), attack);
    const z = Math.max(-FIELD.hash, Math.min(FIELD.hash, rec.endZ));
    const marks = huddleMarks(from, x, z, attack, rec.setup.offense !== offense);
    const ball: Frame['ball'] = {
      ...from.ball,
      y: 0.15,
      vx: 0,
      vy: 0,
      vz: 0,
      holder: -1,
      controller: -1,
      anchor: null,
      state: 'dead',
    };
    const view: Frame = { ...from, phase: 'over', ball, kick: null, paths: [] };
    this.gathering = { plan: planFootballHuddle(view, marks), seconds: 0, joining: false };
  }

  /** Sounds, shakes, flags and buzzes for a tick's events. */
  private react(events: LiveEvent[], f: Frame, s: FieldScene) {
    const me = this.meIn(f),
      rec = this.game.snap;
    for (const e of events) {
      if (rec) this.booth?.action(e, f, rec);
      if (e.t === 'big-hit' || e.t === 'tackle' || e.t === 'sack') {
        const on = f.players[e.on],
          near = me >= 0 && !!on && Math.hypot(on.x - f.players[me].x, on.z - f.players[me].z) < 15;
        const force = e.t === 'big-hit' ? 1 : e.t === 'sack' ? 0.7 : 0.35;
        if (near) this.rig.hit(force);
        if (this.diagnostics.audio) sound.hit(force);
        if (e.by === me || e.on === me) buzz(30);
      }
      if (e.t === 'kick') {
        this.booth?.kick(e.kind);
        if (this.diagnostics.audio) {
          sound.kick(f.kick?.grade === 'perfect');
          if (f.kick?.grade === 'perfect') sound.crowd(0.5);
        }
        buzz(20);
      }
      if (e.t === 'catch' && e.by === me) buzz(20);
      if (e.t === 'throw') this.flashQb = performance.now() + 700;
      if (e.t === 'whistle' && this.diagnostics.audio) sound.whistle();
      if (e.t === 'flag')
        s.throwFlag(f.players[e.on]?.x ?? f.ball.x, f.players[e.on]?.z ?? f.ball.z);
      if (e.t === 'touchdown' && this.diagnostics.audio) sound.crowd(1);
    }
  }

  /** Between snaps: a high shot over the huddle the next call cranes down from. */
  private callPose(f: Frame, dt: number): Pose {
    const { offense } = this.game.sides(),
      side: 0 | 1 = offense === this.user ? 0 : 1,
      heading = this.headingOf(attackOf(this.game.m, offense, this.game.homeFirst), side),
      goal = huddlePose(f, heading),
      p = this.rig.pose ?? goal,
      k = Math.min(1, dt * 2);
    const pose = { ...p };
    for (const key of ['x', 'y', 'z', 'tx', 'ty', 'tz', 'fov'] as const)
      pose[key] = p[key] + (goal[key] - p[key]) * k;
    pose.shake = 0;
    this.rig.cut(pose, heading);
    return pose;
  }

  /**
   * The moment's picture: the snap's frames from the play that made it, a second of them in slow
   * motion at 0.4 speed, then held there.
   */
  private momentAt(t: number) {
    const fr = this.liveFrames,
      at = this.pkg?.moment?.at,
      rec = this.lastRec;
    if (!fr.length || at === undefined || !rec) return null;
    const end = fr.length - 1,
      mid = Math.max(0, Math.min(end, at - rec.setup.tick)),
      from = Math.max(0, mid - MOMENT_BEFORE),
      to = Math.min(end, mid + MOMENT_AFTER),
      x = Math.min(to, from + t * 60 * MOMENT_SPEED),
      i = Math.floor(x),
      j = Math.min(end, i + 1);
    // the camera stays on one side of him for the whole shot: the side the play ends on
    const id = this.pkg?.moment?.player,
      last = fr.at(to).players.find((p) => p.id === id),
      side: -1 | 1 = last && last.z > 0 ? -1 : 1;
    this.momentSide = side;
    return { before: fr.at(i), now: fr.at(j), k: x - i, moving: x < to, side };
  }

  /** The side of the scorer the moment was shot from: the celebration stays on it. */
  private momentSide: -1 | 1 | undefined;
  /** A field-level shot of the player who made the play; a celebration pulls back a little. */
  private momentPose(f: Frame, id: string, wide = false, onSide?: -1 | 1): Pose {
    const slot = Math.max(
      0,
      f.players.findIndex((p) => p.id === id),
    );
    const p = f.players[slot],
      side = onSide ?? (p.z > 0 ? -1 : 1),
      d = wide ? 9 : 5;
    return {
      x: p.x + d * 0.4,
      y: wide ? 2.2 : 1.3,
      z: p.z + side * d,
      tx: p.x,
      ty: 1.5,
      tz: p.z,
      fov: wide ? 34 : 26,
      shake: 0,
    };
  }
  /** The kickoff's two units lined up, for the shots before the first snap. */
  private kickoffFrame() {
    if (this.showFrame) return this.showFrame;
    const g = this.game;
    try {
      const e = new FootballLive();
      e.start(g.setup({ offense: FB.LIVE_UNITS.kickoff[0], defense: FB.LIVE_UNITS.receive[0] }));
      this.colorsFor(g.sides().offense);
      this.showFrame = e.now;
    } catch {
      this.showFrame = null;
    }
    return this.showFrame;
  }
  /** The shots between snaps: the stadium open, the run-out, the toss, breaks and the final. */
  private drawShow(s: FieldScene, st: Stage, t: number) {
    const f = this.lastFrame ?? this.kickoffFrame();
    if (!f) return;
    const pregame =
      !this.cameraPreview && (st === 'open' || st === 'runout' || st === 'toss')
        ? footballPregame(f, st, t, this.game.sides().offense === this.match.home)
        : null;
    const coinSeconds =
      st === 'toss' ? this.coinSeconds(t) : st === 'runout' && t >= TUNNEL_SECONDS ? 0 : undefined;
    let pose: Pose;
    if (st === 'open' || st === 'break' || st === 'half' || st === 'final') {
      // a slow crane around the stadium
      const a = -0.6 + t * 0.07,
        r = st === 'open' ? 150 - Math.min(t, 6) * 8 : 130;
      pose = {
        x: Math.cos(a) * r,
        y: st === 'open' ? 70 - Math.min(t, 6) * 5 : 55,
        z: Math.sin(a) * r,
        tx: 0,
        ty: 0,
        tz: 0,
        fov: 40,
        shake: 0,
      };
    } else if (st === 'runout' && t < TUNNEL_SECONDS) {
      // field level as the team comes out of the tunnel
      pose = {
        x: -53 + t * 5.4,
        y: 2.15,
        z: -17.8,
        tx: -59 + t * 6.2,
        ty: 1.18,
        tz: -9,
        fov: 42,
        shake: 0,
      };
    } else {
      // Widen to catch the approach, then keep the referee visible between the captains.
      const shot = st === 'runout' ? Math.min(1, (t - TUNNEL_SECONDS) / 3.0) : 1;
      pose = {
        x: 0.35,
        y: 3.35 - shot * 0.65,
        z: -13.3 + shot * 5.1,
        tx: 0,
        ty: 1.08,
        tz: 0,
        fov: 41,
        shake: 0,
      };
    }
    const drawn = pregame?.frame ?? f;
    if (this.cameraPreview) pose = this.previewPose(f, s.aspect);
    s.draw(
      drawn,
      drawn,
      1,
      pose,
      {
        me: -1,
        color: schoolColors(this.user).primary,
        key: -1,
        ring: false,
        pregame: pregame ? { players: pregame.visible, coinSeconds } : undefined,
      },
      pregame?.history,
    );
    s.render();
  }

  /** A replay or a highlight: the recorded frames from an angle, at a speed. */
  private drawPlayback(s: FieldScene, dt: number) {
    const pb = this.playback;
    // (its frames not in yet: the picture holds)
    if (!pb) return;
    if (!pb.paused && !this.ui.paused) {
      const slow = pb.slow && pb.t >= pb.slow[0] && pb.t <= pb.slow[1] ? 0.35 : 1;
      pb.t += dt * 60 * pb.speed * slow;
    }
    if (pb.t >= pb.to) {
      const next = pb.queue.shift();
      if (next) {
        pb.t = next.from;
        pb.from = next.from;
        pb.to = Math.min(pb.frames.length - 1, next.to);
        pb.angle = next.angle;
        pb.slow = next.slow;
        pb.rig = new Rig();
        if (this.ui.replay) this.set({ replay: { ...this.ui.replay, angle: next.angle } });
      } else if (pb.hold) {
        pb.t = pb.to;
        if (!pb.paused) {
          pb.paused = true;
          if (this.ui.replay) this.set({ replay: { ...this.ui.replay, paused: true } });
        }
      } else {
        this.playback = null;
        this.set({ replay: null });
        return pb.then();
      }
    }
    const i = Math.max(0, Math.min(pb.frames.length - 1, Math.floor(pb.t))),
      j = Math.min(pb.frames.length - 1, i + 1),
      k = Math.max(0, Math.min(1, pb.t - i)),
      f0 = pb.frames[i],
      f1 = pb.frames[j];
    const side = this.mySide(pb.rec),
      me = this.meIn(f1, side);
    // a flag shows from the frame it was thrown
    const flag = pb.flags.find((x) => x.i <= pb.t);
    if (flag) s.throwFlag(flag.x, flag.z);
    else s.hideFlag();
    const pose = this.cameraPreview
        ? this.previewPose(f1, s.aspect, pb.rec)
        : this.anglePose(pb, f0, f1, k, me, side, s.aspect, pb.paused || this.ui.paused ? 0 : dt),
      slowNow = !!pb.slow && pb.t >= pb.slow[0] && pb.t <= pb.slow[1];
    s.lineup(pb.rec.setup);
    const replayFrame = (tick: number) => {
      const frame = pb.frames[tick - pb.frames[0].tick];
      return frame?.tick === tick ? frame : undefined;
    };
    s.draw(
      f0,
      f1,
      k,
      pose,
      {
        me,
        color: schoolColors(this.user).primary,
        key: -1,
        ring: !this.cameraPreview && me >= 0,
        // the wide angles are there to read every player: sharp everywhere
        focus:
          this.cameraPreview || pb.angle === 'all-22' || pb.angle === 'free'
            ? undefined
            : focusAt(pose, pose.tx, pose.ty, pose.tz),
        blur: !this.cameraPreview && !pb.paused && (slowNow || pb.speed < 1) && !calm(),
      },
      (tick, slot) => {
        const frame = replayFrame(tick);
        const player = frame?.players[slot];
        if (!player || !frame || player.move !== 'stance-two') return player;
        const { kind, eligible, ball } = frame;
        return {
          ...player,
          stance: footballStance(kind, eligible, ball.holder, ball.anchor, slot),
        };
      },
      (tick, index) => replayFrame(tick)?.officials[index],
      (tick) => replayFrame(tick)?.ball,
    );
    s.render();
  }
  private anglePose(
    pb: Playback,
    f: Frame,
    next: Frame,
    t: number,
    me: number,
    side: 0 | 1,
    aspect: number,
    dt: number,
  ): Pose {
    if (pb.angle !== 'yours' && pb.angle !== 'all-22')
      return replayPose(pb.angle, f, aspect, this.orbit, next, t);
    const all = { preset: 'all-22' as const, height: 3, distance: 3 };
    const settings =
      pb.angle === 'all-22'
        ? { ...this.ui.camera, offense: all, defense: all, kicking: all }
        : this.ui.camera;
    return pb.rig.update(
      this.moment(f, me, side, pb.rec),
      settings,
      aspect,
      dt,
      f.phase === 'live',
    );
  }

  /** The icons over the receivers, the edge markers, the clocks and the gauge. */
  private updateHud(s: FieldScene, f: Frame, me: number, side: 0 | 1, pose: Pose, now: number) {
    const role = this.ui.device === 'gamepad' ? roleOf(f, me, side) : this.fieldRole(f, me, side);
    const w = this.canvas?.clientWidth ?? 1,
      h = this.canvas?.clientHeight ?? 1;
    const icons: Icon[] = [];
    if (role === 'passer' || role === 'presnap-offense') {
      f.eligible.forEach((slot, n) => {
        if (slot < 0 || f.players[slot].down) return;
        const q = s.head(slot),
          edge = !q.inside;
        const [x, y] = edge ? clampEdge(q.x, q.y, w, h, 30, q.behind) : [q.x, q.y];
        icons.push({
          n: n + 1,
          x,
          y,
          edge,
          label: this.ui.device === 'gamepad' ? PAD_LABEL[n] : KEY_LABEL[n],
        });
      });
    }
    const markers: Marker[] = [];
    if (me >= 0) {
      const q = s.head(me);
      if (!q.inside) {
        const [x, y] = clampEdge(q.x, q.y, w, h, 20, q.behind);
        markers.push({ x, y, angle: Math.atan2(y - h / 2, x - w / 2), tone: 'mine' });
      }
      const shot = this.rig.shot;
      if (shot)
        for (const o of outside(
          pose,
          s.aspect,
          shot.subjects.filter((x) => x.weight !== 'nice'),
        )) {
          if (o.slot === me || o.slot === undefined) continue;
          const x = Math.max(20, Math.min(w - 20, ((o.sx + 1) / 2) * w)),
            y = Math.max(20, Math.min(h - 20, ((1 - o.sy) / 2) * h));
          const p = f.players[o.slot],
            d = Math.hypot(p.x - f.players[me].x, p.z - f.players[me].z),
            threat = o.slot < 11 !== (side === 0);
          markers.push({
            x,
            y,
            angle: Math.atan2(y - h / 2, x - w / 2),
            tone: threat ? (d < 5 ? 'threat' : 'near') : 'subject',
            // the quarterback's marker flashes the moment he throws
            flash: now < this.flashQb && o.slot === this.qbSlot,
          });
        }
      // a rusher the passer can't see: a marker at the bottom, by how close he is
      if (role === 'passer')
        for (let i = 11; i < 22; i++) {
          const p = f.players[i],
            q2 = s.head(i),
            d = Math.hypot(p.x - f.players[me].x, p.z - f.players[me].z);
          if (!q2.inside && d < 6 && !p.down)
            markers.push({
              x: Math.max(20, Math.min(w - 20, q2.x)),
              y: h - 18,
              angle: Math.PI / 2,
              tone: d < 3 ? 'threat' : 'near',
            });
        }
    }
    const old = this.ui.hud,
      next: Hud = {
        icons,
        markers,
        clock: f.clock,
        playClock: f.phase === 'set' ? Math.ceil(f.playClock) : null,
        // the gauge stays up after the strike while it flashes the grade
        kick: side === 0 && f.kick && (f.kick.stage !== 'struck' || f.kick.grade) ? f.kick : null,
        role,
      };
    if (
      old.icons.length === 0 &&
      next.icons.length === 0 &&
      old.markers.length === 0 &&
      next.markers.length === 0 &&
      Math.ceil(old.clock) === Math.ceil(next.clock) &&
      old.playClock === next.playClock &&
      old.kick === null &&
      next.kick === null &&
      old.role === next.role
    )
      return;
    this.set({ hud: next });
  }
}

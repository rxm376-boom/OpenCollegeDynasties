'use client';
// A live basketball game a person plays: the game runner (hoops-game.ts) strings the engine's
// stretches together, the person's devices become the engine's input each tick, the camera
// director frames live play, and the broadcast crew shoots everything around it. The game loop
// runs on the screen's frames at the engine's fixed 60 ticks a second, and the engine plays them
// on the game's live worker (live-link.ts), off the page; the HUD redraws a few times a second
// from the frames. Every tick's input goes through the game's tape, so the world
// can play the game again exactly (hoops-record.ts); nothing in it knows where it was opened from.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { HAND_TO_STAFF, TICK, type Input } from '../../../lib/dynasty/live/core';
import { R as HoopsRatings } from '../../../lib/dynasty/hoops/types';
import { resolveBasketballStyles } from '../../../lib/dynasty/hoops/player-styles';
import * as H from '../../../lib/dynasty/live/hoops';
import {
  HoopsCamera,
  isSidelineCamera,
  readSettings,
  type CameraSettings,
} from '../../../lib/dynasty/live/hoops-camera';
import type { Break, HoopsGame, SimTo } from '../../../lib/dynasty/live/hoops-game';
import type { Tape } from '../../../lib/dynasty/live/hoops-record';
import type { LiveLink, Tick } from '../../../lib/dynasty/live/live-link';
import { PoseHistory } from '../../../lib/dynasty/live/pose-history';
import { HoopsControls, teammateLabels } from '../../../lib/dynasty/live/hoops-input';
import { HoopsShow, fitFreeThrowPose, freeThrowPose } from '../../../lib/dynasty/live/hoops-show';
import type { Slot } from '../../../lib/dynasty/live/pad-input';
import * as K from '../../../lib/dynasty/live/hoops-run';
import { PoseBlend, yawOf, type Pose, type V3 } from '../../../lib/dynasty/live/view-camera';
import type { CampusSpec } from '../campus/spec';
import type { Brand } from '../campus/textures';
import { Notice } from '../overlay';
import type { CourtFrameHistory } from './basketball-presentation';
import { CourtView, DEFAULT_DIAGNOSTICS, type CourtDiagnostics } from './court-view';
import { GraphicsSettings, useGraphics } from './graphics-settings';
import { Devices } from './devices';
import { BasketballCameraSettings } from './pause-camera';
import { BasketballControlsSettings } from './pause-controls';
import { HoopsBroadcastAudio } from './hoops-broadcast-audio';
import { HoopsFeedback } from './hoops-feedback';
import { padOnLayer } from './pad-focus';
import {
  clockText,
  periodText,
  CallMenu,
  CourtControlGuide,
  CourtPlayFeedback,
  InboundCount,
  PlayerMarker,
  Scorebug,
  ShotMeter,
  ShowCaption,
  type FeedbackOnCourt,
  type TeamBug,
} from './hoops-hud';
import { BasketballBoxScore, basketballScoringLeader } from './hoops-box-score';
import { BreakMoment, PauseSheet, SubsStrip, TimeoutSheet } from './hoops-sheets';
import { LivePostgame } from './live-postgame';
import { confirmGameExit } from './pause-menu';
import { LiveMatchup } from './live-matchup';
import { TouchControls } from './touch-controls';
import {
  LiveFpsReadout,
  LivePauseButton,
  LiveViewport,
  livePortrait,
  useLiveFps,
  useLivePortrait,
} from './live-viewport';
import type { OnlineGame } from '../../../lib/dynasty/live/online';
import { ASK_SUBS, type Cmd, type HoopsFlow } from '../../../lib/dynasty/live/hoops-versus';
import { rest } from '../../../lib/dynasty/live/tape';
import '../styles/live-game.css';

const CAMERA_STORE = 'cfb.live.camera';
const CONTROL_GUIDE_STORE = 'cfb.live.basketball.control-guide';
function loadControlGuide() {
  try {
    return localStorage.getItem(CONTROL_GUIDE_STORE) !== 'false';
  } catch {
    return true;
  }
}
function loadCamera(): CameraSettings {
  try {
    return readSettings(JSON.parse(localStorage.getItem(CAMERA_STORE) ?? 'null'));
  } catch {
    return readSettings(null);
  }
}
function saveCamera(s: CameraSettings) {
  try {
    localStorage.setItem(CAMERA_STORE, JSON.stringify(s));
  } catch {
    // kept for this game only
  }
}

/** Whether the person plays by touch: the phone's controls show. */
const COARSE = '(pointer: coarse)';
const coarsePointer = () => matchMedia(COARSE).matches;
function onPointerChange(then: () => void) {
  const q = matchMedia(COARSE);
  q.addEventListener('change', then);
  return () => q.removeEventListener('change', then);
}

type Layer =
  | null
  | { kind: 'timeout'; title: string }
  | { kind: 'subs' }
  | { kind: 'pause' }
  | { kind: 'moment'; moment: 'half' | 'final' | 'overtime' }
  /** Online: waiting on the other person's choices at a stop. */
  | { kind: 'wait' };

const audioPaused = (layer: Layer) => layer?.kind === 'pause';

type Hud = {
  frame: H.HoopsFrame;
  feedback?: FeedbackOnCourt;
  meterAt: { x: number; y: number } | null;
  countAt: { x: number; y: number } | null;
  markers: {
    slot: number;
    number: number;
    label: string;
    at: { x: number; y: number };
    edge: boolean;
  }[];
  caption: string;
  opening?: boolean;
  offense: boolean;
  iconHeld?: boolean;
};

export function HoopsLiveGame({
  game,
  tape,
  link,
  side,
  spec,
  brand,
  teams,
  jerseys,
  names,
  introLabel,
  initialLoading,
  online,
  onQuit,
  onLeave,
  onLoadError,
  onFinal,
}: {
  game: HoopsGame;
  /** Every input the engine plays goes on it, stretch by stretch. */
  tape: Tape;
  /** The live worker the game plays its stretches on (a game on this device; online the match
   *  protocol plays them on the page). */
  link?: LiveLink<H.HoopsFrame, H.HoopsEvent, H.StretchResult>;
  /** The school the person plays. */
  side: string;
  /** The home school's venue, for the arena. */
  spec: CampusSpec;
  brand: Brand;
  teams: [TeamBug, TeamBug];
  /** The jersey each team wears on the floor, home then away. */
  jerseys?: [string, string];
  /** Each school's display name. */
  names: Record<string, string>;
  introLabel?: string;
  initialLoading?: ReactNode;
  /** Online against another person: the game is the match protocol's (online.ts), played with
   *  their device. There is no pause, only timeouts, and every choice at a stop goes to both. */
  online?: OnlineGame;
  /** Quit Game from the pause menu: the game stays unplayed, fresh the next time. */
  onQuit?: () => void;
  /** Online: this person leaves; their staff plays the rest on the other device. */
  onLeave?: () => void;
  onLoadError?: (message: string) => void;
  onFinal: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    wrap = useRef<HTMLDivElement>(null),
    resumeRef = useRef<(() => void) | null>(null);
  const home = side === game.home.school;
  const devices = useMemo(() => new Devices(), []);
  const controls = useMemo(() => new HoopsControls(side, home), [side, home]);
  const camera = useMemo(() => new HoopsCamera(loadCamera()), []);
  const cameraPreview = useRef(false);
  const previewCamera = useCallback(
    (active: boolean) => {
      cameraPreview.current = active;
      camera.cut();
    },
    [camera],
  );
  const show = useMemo(() => new HoopsShow([game.home.school, game.away.school]), [game]);
  const [settings, setSettings] = useState(camera.settings);
  const [keys, setKeys] = useState(devices.keys);
  const [showControlGuide, setShowControlGuide] = useState(loadControlGuide);
  const changeControlGuide = (show: boolean) => {
    setShowControlGuide(show);
    try {
      localStorage.setItem(CONTROL_GUIDE_STORE, String(show));
    } catch {
      // Kept for this game only.
    }
  };
  // a game picked up at a dead ball where a man of the person's had fouled out: he is replaced
  // first, so it opens on the subs
  const [waitSub] = useState(
    () =>
      game.stretches > 0 &&
      !game.autopilot &&
      game.subsOpen &&
      game.suggested.some((s) => s.team === side && s.why === 'fouled-out'),
  );
  const returnControl = useRef(false);
  const pausedLayer = useRef<Layer>(null);
  const [layer, setLayer] = useState<Layer>(waitSub ? { kind: 'subs' } : null);
  // the loop reads the open layer the frame it opens, before React draws it
  const layerRef = useRef<Layer>(layer);
  const open = (l: Layer) => {
    layerRef.current = l;
    setLayer(l);
  };
  const [hud, setHud] = useState<Hud | null>(null);
  const [playerLoad, setPlayerLoad] = useState<'loading' | 'ready' | 'failed'>('loading');
  const latestFrame = useRef<H.HoopsFrame | undefined>(undefined);
  const flow = online ? (online.versus!.flow as HoopsFlow) : null;
  // online the sheets' changes are this person's part of the stop: shown at once, sent at Done
  const sheetGame = useMemo(
    () =>
      flow
        ? (new Proxy(game, {
            get(t, k) {
              const cmd = ONLINE_CMD[k as string];
              if (cmd) return (...a: unknown[]) => flow.preview(cmd(a));
              const v = Reflect.get(t, k, t);
              return typeof v === 'function' ? v.bind(t) : v;
            },
          }) as HoopsGame)
        : game,
    [flow, game],
  );
  const [, tickOnline] = useState(0);
  useEffect(
    () => (online ? online.subscribe(() => tickOnline((n) => n + 1)) : undefined),
    [online],
  );
  // the staffs are playing on to this break (Sim to Halftime, Sim to End)
  const [simming, setSimming] = useState<SimTo | null>(game.simming);
  const simRef = useRef<((until: SimTo) => void) | null>(null);
  const [, redraw] = useState(0);
  const touch = useRef(false);
  const coarse = useSyncExternalStore(onPointerChange, coarsePointer, () => false);
  const upright = useLivePortrait();
  const [diagnostics] = useState(DEFAULT_DIAGNOSTICS);
  const diagnosticsRef = useRef(diagnostics);
  const graphics = useGraphics('basketball');
  const fps = useLiveFps(!!hud && !layer && !simming && !upright);

  /**
   * Online: the protocol strings the stretches together and plays each through rollback; the
   * screen follows it. Play runs on through every dead ball nobody stops for; a break or a
   * person's subs open the sheet, and Done sends what they did on it.
   */
  function playOnline(
    o: OnlineGame,
    view: CourtView,
    heightsOf: () => number[],
    broadcastAudio: HoopsBroadcastAudio,
    feedback: HoopsFeedback,
  ) {
    const el = canvas.current!,
      box = wrap.current!,
      f0 = flow!,
      engine = f0.engine;
    const pace: K.Pace = { acc: 0 };
    const history = new PoseHistory<H.HoopsFrame>();
    const frameAt: CourtFrameHistory = (tick) => history.frame(tick);
    if (!o.quickHeld) history.push(engine.now);
    let pose: Pose = { pos: [0, 9, 20], look: [0, 0, 0], fov: 40 },
      last = performance.now(),
      hudAt = 0,
      raf = 0,
      asked = false,
      seen = -1,
      held = new Set<Slot>(),
      prev = engine.now,
      shown = engine.now;
    const heard = new Set<string>(),
      blend = new PoseBlend();
    o.hooks = {
      onStretch: () => {
        if (f0.stretch) broadcastAudio.start(f0.stretch);
        view.lineup(heightsOf());
        prev = shown = engine.now;
        view.beginStretch(shown);
        history.rewind(shown.tick);
        history.push(shown);
        heard.clear();
        if (!f0.stretch?.from) camera.cut();
      },
      onRewind: (tick) => {
        feedback.rewind(tick);
        hudAt = -Infinity;
        broadcastAudio.rewind();
        history.rewind(tick);
        prev = shown = history.frame(tick - 1) ?? engine.now;
      },
      onEnded: () => {
        if (feedback.settle(engine.result?.next ?? null, performance.now())) hudAt = -Infinity;
      },
      onTick: (frame, events) => {
        prev = shown;
        shown = frame as H.HoopsFrame;
        history.push(shown);
        const fresh = (events as H.HoopsEvent[]).filter((e) => {
          const { id, ...rest } = e as H.HoopsEvent & { id: number },
            key = JSON.stringify(rest);
          void id;
          if (heard.has(key)) return false;
          heard.add(key);
          return true;
        });
        if (feedback.record(fresh, shown, performance.now())) hudAt = -Infinity;
        broadcastAudio.events(fresh, shown);
        for (const e of fresh) {
          if (e.t === 'dunk' || e.t === 'block') {
            camera.impact();
            devices.rumble(0.8, 160);
          } else if (e.t === 'steal') devices.rumble(0.5, 120);
          else if (e.t === 'release' && e.grade === 'perfect') devices.rumble(0.4, 90);
        }
      },
    };
    // Done on a sheet: this person's part of the stop
    resumeRef.current = () => {
      const v = o.versus;
      if (v?.mineToDecide) v.decide(f0.part());
      if (v?.waiting) open({ kind: 'wait' });
    };
    const size = () => {
      const r = box.getBoundingClientRect();
      view.resize(Math.max(1, r.width), Math.max(1, r.height), Math.min(2, devicePixelRatio));
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(box);
    devices.attach();
    /** The stop the game is on now: the sheet or moment it opens, or the wait on the other. */
    const follow = () => {
      const v = o.versus!;
      if (v.phase === 'over') {
        if ((layerRef.current as { moment?: string } | null)?.moment !== 'final')
          open({ kind: 'moment', moment: 'final' });
        return;
      }
      const l = layerRef.current;
      // the stop resolved (here at Done, there, or by its time): its layer goes
      if (v.phase !== 'stop' || v.k !== seen) {
        if (
          l &&
          (l.kind === 'wait' || l.kind === 'timeout' || l.kind === 'subs' || l.kind === 'moment')
        )
          open(null);
        if (v.phase !== 'stop') return;
      }
      if (v.k === seen) {
        // this person's time ran out on the sheet: what they did there went as their part
        if (l && l.kind !== 'wait' && l.kind !== 'pause' && !v.mineToDecide && v.waiting)
          open({ kind: 'wait' });
        return;
      }
      seen = v.k;
      const stop = v.stop!;
      if (!v.mineToDecide) return void (v.waiting && open({ kind: 'wait' }));
      if (stop.kind === 'subs') return open({ kind: 'subs' });
      const b = stop.info as Break;
      if (b.kind === 'timeout' || b.kind === 'media')
        open({
          kind: 'timeout',
          title: b.kind === 'media' ? 'Media Timeout' : `${names[b.team]} Timeout`,
        });
      else open({ kind: 'moment', moment: b.kind === 'half' ? 'half' : 'overtime' });
    };
    const drawFrame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (o.quickHeld || o.versus?.stop?.kind === 'ready') return;
      const v = o.versus!;
      follow();
      const snap = devices.read();
      touch.current = snap.device === 'touch';
      const was = held;
      held = snap.held;
      const pressed = (k: Slot) => held.has(k) && !was.has(k);
      const playing = v.phase === 'stretch' && !engine.result,
        busy = !view.prepared || !!layerRef.current || livePortrait();
      if (busy) {
        controls.hold(snap);
        if (snap.device === 'xbox' || snap.device === 'playstation') padOnLayer(pressed);
      } else if (playing) {
        controls.frame(snap, engine.now, yawOf(pose.pos, pose.look), dt);
        if (controls.wantsSubs) {
          // the stop for the subs comes at the next dead ball that lets anyone check in
          controls.wantsSubs = false;
          asked = true;
        }
        if (pressed('menu')) open({ kind: 'pause' });
      }
      const diagnostics = diagnosticsRef.current;
      view.setDiagnostics(diagnostics);
      graphics.controller.beginFrame(now, playing && !busy && !document.hidden);
      broadcastAudio.update(
        shown,
        !audioPaused(layerRef.current) && !livePortrait(),
        !playing,
        diagnostics.audio,
      );
      const { ticks, alpha } = playing ? K.pace(pace, dt) : { ticks: 0, alpha: 1 };
      const advanced = o.frame(ticks, (t) => {
        if (busy) return rest(t, side);
        const i = controls.input(snap, engine.now, t);
        if (asked && !i.call) {
          asked = false;
          i.call = ASK_SUBS;
        }
        return i;
      });
      fps.sampler.simulation(advanced, playing);
      const now2 = engine.now,
        cv = { frame: now2, me: controls.me(now2), team: side, aspect: view.aspect };
      latestFrame.current = now2;
      pose = camera.update(cv, dt);
      const ft = cameraPreview.current
        ? undefined
        : freeThrowPose(
            now2,
            (now2.shooting || now2.possession) === side,
            view.aspect,
            camera.settings,
          );
      const blended = cameraPreview.current
        ? pose
        : blend.update(ft ?? pose, ft ? 'free-throw' : 'play', dt);
      const drawn = ft ? fitFreeThrowPose(blended, now2, view.aspect) : blended;
      view.draw(
        prev,
        now2,
        playing ? alpha : 1,
        drawn,
        { controlled: playing && !busy ? cv.me : -1 },
        dt,
        frameAt,
      );
      if (now2.meter?.at === -1 || now - hudAt > 66) {
        hudAt = now;
        setHud({
          ...hudOf(now2, drawn, view, controls, snap.held.has('lb'), devices),
          feedback: projectFeedback(feedback, view, drawn, now),
        });
      }
    };
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      fps.sampler.capture(now, drawFrame);
    };
    raf = requestAnimationFrame(loop);
    let down: { x: number; y: number; t: number } | null = null;
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY, t: performance.now() };
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_SLOP) return;
      if (layerRef.current || !blend.last) return;
      const r = el.getBoundingClientRect(),
        slot = playerAt(engine.now, blend.last, view, e.clientX - r.left, e.clientY - r.top);
      if (slot >= 0) devices.click(slot, performance.now() - d.t > LONG_PRESS);
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      ro.disconnect();
      resumeRef.current = null;
      o.hooks = {};
      devices.detach();
      broadcastAudio.dispose();
      view.dispose();
    };
  }

  useEffect(() => {
    let alive = true;
    const el = canvas.current!,
      box = wrap.current!;
    /** The ten on the floor's heights by slot, in meters. */
    const heightsOf = () =>
      [...game.floor[game.home.school], ...game.floor[game.away.school]].map(
        (id) => game.player(id).ht * 0.0254,
      );
    const view = new CourtView(
      el,
      spec,
      brand,
      jerseys ?? [teams[0].color, teams[1].color],
      heightsOf(),
      fps.sampler,
      graphics.controller,
    );
    view.profiles(
      [game.home, game.away].flatMap((team) =>
        team.roster.map(({ player }) => ({
          id: player.id,
          name: player.name,
          school: team.school,
          height: player.ht * 0.0254,
          weight: player.wt,
          appearance: player.appearance,
          styles: resolveBasketballStyles(player.id, player.styles, player.r),
          dunkRating: player.r[HoopsRatings.DNK],
          layupRating: player.r[HoopsRatings.INS],
        })),
      ),
    );
    const broadcastAudio = new HoopsBroadcastAudio(spec.arena?.crowd ?? 0.74);
    const playerNames = new Map(
      [game.home, game.away].flatMap((team) =>
        team.roster.map(({ player }) => [player.id, player.name] as const),
      ),
    );
    const feedback = new HoopsFeedback(
      (id) => playerNames.get(id),
      [game.home.school, game.away.school],
      (school) => teams.find((team) => team.school === school)?.abbr,
    );
    void view.ready.then((ready) => {
      if (!alive) return;
      setPlayerLoad(ready ? 'ready' : 'failed');
      if (ready) online?.assetsReady();
      else onLoadError?.('The basketball player models didn’t finish loading.');
    });
    if (online) {
      const cleanup = playOnline(online, view, heightsOf, broadcastAudio, feedback);
      return () => {
        alive = false;
        cleanup();
      };
    }
    // a game on this device plays its stretches on its live worker
    const lk = link!;
    const history = new PoseHistory<H.HoopsFrame>();
    const frameAt: CourtFrameHistory = (tick) => history.frame(tick);
    const replayHistories = new WeakMap<H.HoopsFrame[], CourtFrameHistory>();
    const replayHistory = (frames: H.HoopsFrame[], footHistory: H.HoopsFrame[] = []) => {
      let lookup = replayHistories.get(frames);
      if (!lookup) {
        const byTick = new Map([...footHistory, ...frames].map((frame) => [frame.tick, frame]));
        lookup = (tick) => byTick.get(tick);
        replayHistories.set(frames, lookup);
      }
      return lookup;
    };
    /** A foul-out of the person's to replace before play goes on. */
    const mustSub = () => game.suggested.some((s) => s.team === side && s.why === 'fouled-out');
    const pace: K.Pace = { acc: 0 };
    let pose: Pose = { pos: [0, 9, 20], look: [0, 0, 0], fov: 40 },
      last = performance.now(),
      hudAt = 0,
      raf = 0,
      pending: Break | null = null,
      asked = false,
      /** The stretch under way: its setup, its two newest frames and when the newest came in
       *  (none until the worker has started it), and its result once it is over. */
      setup: H.StretchSetup | null = null,
      live: { before: H.HoopsFrame; now: H.HoopsFrame; at: number } | null = null,
      result: H.StretchResult | null = null,
      // the game opens on this stretch (the skycam, the lineups, the tip)
      opening = false,
      /** The frame on the floor now: the stretch's newest, or at a dead ball the last one's. */
      shown: H.HoopsFrame | null = null,
      // the staffs are playing on (`simOn`)
      simmingOn = false,
      held = new Set<Slot>();
    let inReplay = false;
    let foulShot: { frame: H.HoopsFrame; subject: number } | undefined;
    const offered = new Set<string>(),
      blend = new PoseBlend();
    resumeRef.current = () => {
      if (game.over) return;
      // a man fouled out at the break's dead ball: he is replaced before the next stretch
      if (!game.autopilot && game.subsOpen && mustSub()) open({ kind: 'subs' });
      else next();
    };

    const size = () => {
      const r = box.getBoundingClientRect();
      view.resize(Math.max(1, r.width), Math.max(1, r.height), Math.min(2, devicePixelRatio));
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(box);
    devices.attach();

    /** The next stretch, or the break the runner stopped for: the worker starts it. */
    const next = () => {
      setup = game.begin();
      live = result = null;
      lk.start(setup);
    };
    /** The stretch's first frame, from the worker. */
    const started = (f: H.HoopsFrame, now: number) => {
      if (setup) broadcastAudio.start(setup);
      view.beginStretch(f);
      live = { before: f, now: f, at: now };
      shown = f;
      latestFrame.current = f;
      history.rewind(f.tick);
      history.push(f);
      if (opening) {
        // the game open: the skycam, the lineups, then the tip
        opening = false;
        const names10: Record<number, string> = {};
        for (const p of f.players) {
          const l = [...setup!.lineups[game.home.school], ...setup!.lineups[game.away.school]][
            p.slot
          ];
          names10[p.slot] = `#${l.number} ${l.player.name}`;
        }
        show.open(f, names10, names[game.home.school]);
        show.tip();
        broadcastAudio.open();
        return;
      }
      view.lineup(heightsOf());
      if (!setup!.from) camera.cut();
    };
    /** A tick the worker played: the person's input on the tape, the crew's and the pad's cues. */
    const played = (t: Tick<H.HoopsFrame, H.HoopsEvent>, now: number) => {
      live = { before: live!.now, now: t.frame, at: now };
      shown = t.frame;
      latestFrame.current = t.frame;
      history.push(t.frame);
      if (t.inputs[0]) tape.take(t.inputs[0]);
      show.record(t.frame, t.events);
      if (feedback.record(t.events, t.frame, now)) hudAt = -Infinity;
      broadcastAudio.events(t.events, t.frame);
      for (const e of t.events) {
        if (e.t === 'dunk' || e.t === 'block') {
          camera.impact();
          devices.rumble(0.8, 160);
        } else if (e.t === 'steal') devices.rumble(0.5, 120);
        else if (e.t === 'release' && e.grade === 'perfect') devices.rumble(0.4, 90);
        else if (e.t === 'foul' && !foulShot) {
          const subject = e.on >= 0 ? e.on : e.by;
          if (subject >= 0) foulShot = { frame: t.frame, subject };
        }
      }
    };
    // a game picked up again starts at its dead ball; a foul-out of the person's is replaced
    // before it
    if (!waitSub) {
      opening = game.stretches === 0;
      next();
    }
    // Sim to Halftime or Sim to End: a stretch under way starts over under the staffs
    simRef.current = (until) => {
      feedback.clear();
      foulShot = undefined;
      game.sim(until);
      tape.drop();
      setSimming(game.simming);
      if (setup && !result) {
        lk.stop();
        live = null;
      }
    };
    /** The staffs play on, a stretch at a time on the worker, the scorebug keeping up, to the
     *  break the sim was played to. */
    const simOn = async () => {
      simmingOn = true;
      while (alive && game.simming && !pending && !layerRef.current) {
        const s = game.begin();
        setup = s;
        live = result = null;
        const ran = await lk.run({ setup: s, ticks: [] });
        if (!alive) return;
        if (!ran.end) throw Error('A stretch never reached a dead ball.');
        shown = ran.frame as H.HoopsFrame;
        latestFrame.current = shown;
        ended(ran.end);
      }
      simmingOn = false;
    };
    const ended = (r: H.StretchResult) => {
      const simmed = !!game.simming;
      if (simmed) tape.skip();
      else {
        tape.close();
        feedback.settle(r.next, performance.now());
        if (foulShot) {
          // Let a fouled shot finish in the live camera before going to the existing close-up.
          show.foul(foulShot.frame, foulShot.subject, '');
          foulShot = undefined;
        }
        hudAt = -Infinity;
        show.deadBall();
      }
      const brk = game.apply(setup!, r);
      if (returnControl.current) {
        game.setAutopilot(side, false);
        returnControl.current = false;
        changed();
      }
      setSimming(game.simming);
      // a sim plays on through every dead ball and break short of the one it was played to
      if (game.simming) return;
      if (brk) {
        if (!simmed) broadcastAudio.gameBreak(brk);
        pending = brk;
        if (brk.kind === 'half') show.pullOut('half', 'Halftime');
        else if (brk.kind === 'final') show.pullOut('final', 'Final');
        else if (brk.kind === 'overtime') show.pullOut('half', 'Overtime');
        return;
      }
      // the strip opens at a dead ball someone can check in at: a foul-out to replace, a new
      // suggestion from the staff, or the person asked for it during play
      const fresh = game.suggested.filter((s) => s.team === side && !offered.has(s.out + s.in));
      for (const s of fresh) offered.add(s.out + s.in);
      if (!game.autopilot && game.subsOpen && (asked || fresh.length || mustSub())) {
        asked = false;
        open({ kind: 'subs' });
        return;
      }
      next();
    };
    const openBreak = (b: Break) => {
      pending = null;
      if (game.autopilot && b.kind !== 'final') return resumeRef.current?.();
      if (b.kind === 'timeout' && b.team === side) open({ kind: 'timeout', title: 'Timeout' });
      else if (b.kind === 'media' || b.kind === 'timeout')
        open({ kind: 'timeout', title: b.kind === 'media' ? 'Media Timeout' : 'Timeout' });
      else
        open({
          kind: 'moment',
          moment: b.kind === 'final' ? 'final' : b.kind === 'half' ? 'half' : 'overtime',
        });
    };
    /** The floor as it stands, still (a dead ball, a sheet, the wait on the worker). */
    const still = (dt: number) => {
      if (shown) view.draw(shown, shown, 1, blend.last ?? pose, {}, dt, frameAt);
    };

    const drawFrame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!view.prepared) {
        const snap = devices.read();
        held = snap.held;
        controls.hold(snap);
        return;
      }
      const upright = livePortrait() && !game.over;
      const diagnostics = diagnosticsRef.current;
      view.setDiagnostics(diagnostics);
      graphics.controller.beginFrame(
        now,
        !!live &&
          !result &&
          !layerRef.current &&
          !show.now() &&
          !game.simming &&
          !upright &&
          !document.hidden,
      );
      broadcastAudio.update(
        shown,
        !upright && !diagnostics.holdShot && !audioPaused(layerRef.current) && !game.simming,
        !!pending || !!layerRef.current,
        diagnostics.audio,
      );
      if (upright) {
        controls.hold(devices.read());
        return;
      }
      if (diagnostics.holdShot) {
        controls.hold(devices.read());
        view.redrawHeld();
        return;
      }
      // what the worker played since the last frame: the stretch's first frame, its ticks in
      // order, and its result, given to the runner at once
      const got = lk.take();
      fps.sampler.simulation(
        got.ticks.length,
        !!live && !result && !layerRef.current && !show.now() && !game.simming,
      );
      if (got.first && setup) started(got.first, now);
      for (const t of got.ticks) played(t, now);
      if (got.end) {
        result = got.end;
        ended(result);
      }
      // nothing to draw until the first stretch is set (a foul-out replaced first)
      if (!setup) {
        devices.read();
        if (pending && !layerRef.current) openBreak(pending);
        return;
      }
      if (game.simming && !layerRef.current && !show.now() && !pending) {
        if (!simmingOn) void simOn();
        still(dt);
        if (shown && now - hudAt > 100) {
          hudAt = now;
          setHud({
            ...hudOf(shown, blend.last ?? pose, view, controls, false, devices),
            markers: [],
          });
        }
        return;
      }
      const snap = devices.read();
      touch.current = snap.device === 'touch';
      const was = held;
      held = snap.held;
      const pressed = (k: Slot) => held.has(k) && !was.has(k);
      if (!layerRef.current && pressed('menu') && shown) open({ kind: 'pause' });
      if (shown && cameraPreview.current && layerRef.current?.kind === 'pause') {
        controls.hold(snap);
        if (snap.device === 'xbox' || snap.device === 'playstation') padOnLayer(pressed);
        const cv = { frame: shown, me: controls.me(shown), team: side, aspect: view.aspect };
        const preview = camera.update(cv, dt);
        view.draw(shown, shown, 1, preview, {}, dt, frameAt);
        return;
      }
      // Other inputs can skip a shot. The pause menu holds the shot at its current frame.
      const clip = show.now();
      const replaying = clip?.clip.kind === 'replay';
      if (replaying !== inReplay) {
        inReplay = replaying;
        broadcastAudio.replay(replaying, () =>
          replaying ? show.now()?.clip === clip?.clip : !show.now(),
        );
      }
      if (clip) {
        controls.hold(snap);
        if (layerRef.current) {
          if (snap.device === 'xbox' || snap.device === 'playstation') padOnLayer(pressed);
        } else {
          if (([...held].some((k) => !was.has(k)) || snap.tapped) && clip.t > 0.25) show.skip();
          show.update(dt);
        }
        const c = show.now();
        if (c && shown) {
          let a = shown,
            b = shown,
            k = 1;
          let replayFrame: number | undefined;
          if (c.clip.frames && c.clip.at) {
            replayFrame = c.clip.at(c.t);
            const f = Math.floor(replayFrame);
            a = c.clip.frames[f];
            b = c.clip.frames[Math.min(c.clip.frames.length - 1, f + 1)];
            k = replayFrame - f;
          }
          const cameraPose =
            c.clip.what === 'open'
              ? arenaOpeningPose(spec, c.t, c.clip.seconds)
              : c.clip.pose(c.t, view.aspect, replayFrame);
          const p = blend.update(cameraPose, 'clip', dt, true);
          view.draw(
            a,
            b,
            k,
            p,
            {
              focus: p.focus,
              blur: c.clip.kind === 'replay',
              lineupTime:
                c.clip.what === 'open' || c.clip.what === 'lineup' ? c.elapsed : undefined,
            },
            dt,
            c.clip.frames ? replayHistory(c.clip.frames, c.clip.footHistory) : frameAt,
          );
          if (now - hudAt > 100) {
            hudAt = now;
            setHud({
              frame: shown,
              meterAt: null,
              countAt: null,
              markers: [],
              feedback:
                c.clip.what === 'foul' ? projectFeedback(feedback, view, p, now, true) : undefined,
              caption: c.clip.label ?? '',
              opening: c.clip.what === 'open',
              offense: controls.offense(shown),
            });
          }
          return;
        }
      }
      // the crew is done with a break's shots: the sheet or the moment comes up
      if (pending && !layerRef.current) openBreak(pending);
      if (layerRef.current) {
        controls.hold(snap);
        if (snap.device === 'xbox' || snap.device === 'playstation') padOnLayer(pressed);
        still(dt);
        return;
      }
      // the runner has this stretch (waiting on the next one), or the worker hasn't started it
      if (result || !live) {
        still(dt);
        return;
      }
      const f = live.now,
        watching = game.autopilot;
      if (watching) controls.hold(snap);
      else controls.frame(snap, f, yawOf(pose.pos, pose.look), dt);
      if (watching) asked = false;
      if (controls.wantsSubs) {
        // the strip comes up at the next dead ball that lets anyone check in
        controls.wantsSubs = false;
        asked = !watching;
      }
      // the ticks due now, each with the person's input sampled for it (as the engine reads it),
      // sent to be played; the time of any the worker is too far behind to take is dropped
      const n = Math.min(K.pace(pace, dt).ticks, lk.room),
        inputs: Input[][] = [];
      for (let i = 0; i < n; i++) {
        if (!watching)
          inputs.push([K.cleanInput({ ...controls.input(snap, f, f.tick + 1), side: tape.side })]);
        else if (f.players.some((p) => p.controlled))
          inputs.push([{ ...rest(f.tick + 1, side), cmd: HAND_TO_STAFF }]);
        else inputs.push([]);
      }
      lk.step(inputs);
      // drawn a tick behind the newest frame, on toward it until the next comes in
      const alpha = Math.min(1, (now - live.at) / TICK_MS),
        now2 = live.now,
        cv = {
          frame: now2,
          me: watching ? -1 : controls.me(now2),
          team: side,
          aspect: view.aspect,
        };
      pose = camera.update(cv, dt);
      // The free throw angle stays through the flight.
      const ft = freeThrowPose(
        now2,
        (now2.shooting || now2.possession) === side,
        view.aspect,
        camera.settings,
      );
      const blended = blend.update(ft ?? pose, ft ? 'free-throw' : 'play', dt);
      const drawn = ft ? fitFreeThrowPose(blended, now2, view.aspect) : blended;
      view.draw(live.before, now2, alpha, drawn, { controlled: cv.me }, dt, frameAt);
      if (now2.meter?.at === -1 || now - hudAt > 66) {
        hudAt = now;
        setHud({
          ...hudOf(now2, drawn, view, controls, snap.held.has('lb'), devices),
          feedback: projectFeedback(feedback, view, drawn, now),
        });
      }
    };
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      fps.sampler.capture(now, drawFrame);
    };
    raf = requestAnimationFrame(loop);

    // a click or a tap on a player: pass to him, or on defense take him; held, a lob
    let down: { x: number; y: number; t: number } | null = null;
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY, t: performance.now() };
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_SLOP) return;
      if (game.autopilot || layerRef.current || show.now() || !blend.last || !shown) return;
      const r = el.getBoundingClientRect(),
        slot = playerAt(shown, blend.last, view, e.clientX - r.left, e.clientY - r.top);
      if (slot >= 0) devices.click(slot, performance.now() - d.t > LONG_PRESS);
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      lk.stop();
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      ro.disconnect();
      resumeRef.current = null;
      devices.detach();
      broadcastAudio.dispose();
      view.dispose();
    };
    // the game is played once per mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = () => {
    const previous = pausedLayer.current;
    pausedLayer.current = null;
    if (previous && game.autopilot) resume();
    else open(previous);
    changed();
  };
  const changed = () => redraw((n) => n + 1);
  const changeAutopilot = (on: boolean) => {
    game.setAutopilot(side, on);
    returnControl.current = !on && game.autopilot;
    controls.menu = null;
    changed();
  };
  const watching = game.autopilot;
  const f = hud?.frame;
  const pauseFrame = layer?.kind === 'pause' ? (latestFrame.current ?? f) : undefined;
  const final = layer?.kind === 'moment' && layer.moment === 'final';
  const endedEarly = final && !game.over && !!online?.versus?.gone;
  const finalFrame = endedEarly ? (latestFrame.current ?? f) : undefined;
  const finalBox = final ? game.boxScore(finalFrame) : undefined;
  const leader = finalBox && game.over ? basketballScoringLeader(finalBox) : undefined;
  const exit = online ? onLeave : onQuit;
  const forward = () => {
    const a = f?.attack[side] ?? 1;
    // the rim is up the screen on the behind cameras; on the sideline ones it is across
    if (!isSidelineCamera(settings.camera)) return Math.PI / 2;
    return a > 0 !== settings.reverse ? 0 : Math.PI;
  };

  return (
    <LiveViewport
      className="court-game"
      ref={wrap}
      online={!!online}
      allowPortrait={final}
      onExit={exit && (() => void confirmGameExit(exit, !!online))}
    >
      <canvas ref={canvas} className="court-canvas" aria-label="Court" />
      {(playerLoad !== 'ready' || (!f && !layer)) && (
        <div className="court-loading-cover">
          {playerLoad === 'failed' ? (
            exit && (
              <Notice
                title="Couldn’t Load Players"
                message="The player models didn’t finish loading. Return to the matchup and try again."
                close={exit}
              />
            )
          ) : (
            (initialLoading ?? (
              <div className="court-wait" role="status">
                <span className="spinner" aria-hidden="true" />
                Heading to the Arena
              </div>
            ))
          )}
        </div>
      )}
      {fps.visible && <LiveFpsReadout sampler={fps.sampler} />}
      {f && (
        <div className="court-hud">
          {!hud?.opening && (
            <Scorebug
              frame={f}
              teams={teams}
              timeouts={game.timeouts}
              arrow={game.arrow}
              scorePop={!layer && !simming ? hud?.feedback?.score : undefined}
            />
          )}
          <CourtPlayFeedback
            feedback={!layer && !simming ? hud?.feedback : undefined}
            teams={teams}
          />
          {!watching && f.meter && hud?.meterAt && (
            <ShotMeter timing={f.meter} tick={f.tick} at={hud.meterAt} />
          )}
          {showControlGuide &&
            !coarse &&
            devices.last !== 'touch' &&
            !watching &&
            !layer &&
            !simming &&
            !hud?.opening && (
              <CourtControlGuide
                offense={hud?.offense ?? true}
                device={devices.last}
                keys={keys}
                teammates={!!hud?.markers.length}
              />
            )}
          {!watching && f.inbound && f.inbound.count >= 0 && hud?.countAt && (
            <InboundCount seconds={(f.tick - f.inbound.count) / 60} at={hud.countAt} />
          )}
          {!watching &&
            !layer &&
            !simming &&
            !controls.menu &&
            hud?.markers.map((m) => {
              const named = showControlGuide || hud.iconHeld || coarse;
              if (!named && !(hud.offense && m.edge)) return null;
              return (
                <PlayerMarker
                  key={m.slot}
                  number={m.number}
                  label={named ? m.label : ''}
                  at={m.at}
                  edge={m.edge}
                  offense={hud.offense}
                  onPick={() => devices.click(m.slot)}
                />
              );
            })}
          {!watching && controls.menu && (
            <CallMenu
              menu={controls.menu}
              device={devices.last}
              keys={keys}
              onPick={(i) => controls.choose(i)}
            />
          )}
          {hud?.opening ? (
            <LiveMatchup
              sport="basketball"
              away={game.away.school}
              home={game.home.school}
              neutral={game.neutral}
              label={introLabel ?? (online ? 'Online Match' : undefined)}
            />
          ) : hud?.caption ? (
            <ShowCaption text={hud.caption} />
          ) : null}
          {simming && (
            <div className="court-sim" role="status">
              <span className="spinner" aria-hidden="true" />
              {simming === 'half' ? 'Simming to Halftime' : 'Simming to the Final'}
            </div>
          )}
        </div>
      )}
      {coarse && f && !watching && !upright && !layer && !simming && !diagnostics.holdShot && (
        <TouchControls
          state={devices.touch}
          offense={hud?.offense ?? true}
          forward={forward}
          callsOpen={!!controls.menu}
          onCalls={() => {
            if (controls.menu) controls.menu = null;
            else controls.open(hud?.offense ? 'set' : 'defense', f);
            changed();
          }}
        />
      )}
      {f &&
        (!layer ||
          (!online &&
            (layer.kind === 'subs' ||
              layer.kind === 'timeout' ||
              (layer.kind === 'moment' && layer.moment !== 'final')))) &&
        !simming &&
        !diagnostics.holdShot && (
          <LivePauseButton
            online={!!online}
            onClick={() => {
              pausedLayer.current = layerRef.current;
              open({ kind: 'pause' });
            }}
          />
        )}
      {layer?.kind === 'timeout' && (
        <TimeoutSheet
          game={sheetGame}
          side={side}
          title={layer.title}
          score={{
            home: game.home.school,
            away: game.away.school,
            homeScore: game.score[game.home.school],
            awayScore: game.score[game.away.school],
            period: periodText(game.period),
            clock: clockText(game.clock),
          }}
          online={!!online}
          left={online?.versus?.mineToDecide ? online.versus.left : undefined}
          close={() => resume()}
          changed={changed}
        />
      )}
      {layer?.kind === 'subs' && (
        <SubsStrip game={sheetGame} side={side} close={() => resume()} changed={changed} />
      )}
      {layer?.kind === 'pause' && (
        <PauseSheet
          game={game}
          side={side}
          frame={pauseFrame}
          score={{
            home: game.home.school,
            away: game.away.school,
            homeScore: (pauseFrame?.score ?? game.score)[game.home.school],
            awayScore: (pauseFrame?.score ?? game.score)[game.away.school],
            period: periodText(pauseFrame?.period ?? game.period),
            clock: clockText(pauseFrame?.clock ?? game.clock),
          }}
          idleHelp={game.idleHelp.includes(side)}
          autoSubs={game.autoSubs.includes(side)}
          autopilot={
            online
              ? undefined
              : {
                  on: watching && !returnControl.current,
                  returning: returnControl.current,
                  change: changeAutopilot,
                }
          }
          setIdleHelp={(on) => {
            game.help(side, on);
            changed();
          }}
          setAutoSubs={(on) => {
            game.staffSubsFor(side, on);
            changed();
          }}
          camera={
            <BasketballCameraSettings
              settings={settings}
              preview={previewCamera}
              change={(next) => {
                setSettings(next);
                camera.set(next);
                saveCamera(next);
              }}
            />
          }
          controls={
            <BasketballControlsSettings
              devices={devices}
              keys={keys}
              showGuide={showControlGuide}
              setShowGuide={changeControlGuide}
              change={(next) => {
                setKeys(next);
                devices.rebind(next);
              }}
            />
          }
          graphics={
            <GraphicsSettings
              value={graphics.value}
              change={graphics.change}
              showFps={fps.enabled}
              setShowFps={fps.change}
            />
          }
          close={close}
          firstHalf={game.period === 1}
          online={!!online}
          leave={online ? onLeave : undefined}
          sim={
            onQuit && !online
              ? (until) => {
                  open(null);
                  simRef.current?.(until);
                }
              : undefined
          }
          quit={online ? undefined : onQuit}
        />
      )}
      {layer?.kind === 'moment' &&
        (layer.moment === 'final' ? (
          <LivePostgame
            sport="mbb"
            school={side}
            teams={[
              {
                school: game.away.school,
                score: finalBox?.away.score ?? game.score[game.away.school],
              },
              {
                school: game.home.school,
                score: finalBox?.home.score ?? game.score[game.home.school],
              },
            ]}
            title={endedEarly ? 'Game Ended' : undefined}
            leader={leader}
            stats={<BasketballBoxScore game={game} frame={finalFrame} />}
            onContinue={onFinal}
          />
        ) : (
          <BreakMoment
            kind={layer.moment}
            game={game}
            side={side}
            names={names}
            onContinue={resume}
          />
        ))}
      {layer?.kind === 'wait' && online && (
        <div className="court-sim court-wait-on" role="status">
          <span className="spinner" aria-hidden="true" />
          {`Waiting on ${names[online.them] ?? online.them}`}
        </div>
      )}
      {online && !!online.versus?.awayLeft && (
        <div className="court-sim court-away" role="status">
          <b>{`${names[online.them] ?? online.them} Disconnected`}</b>
          <span>{`Their Staff Takes Over in ${online.versus.awayLeft}`}</span>
        </div>
      )}
      {online &&
        online.versus?.mineToDecide &&
        !!online.versus.left &&
        layer &&
        layer.kind !== 'timeout' &&
        layer.kind !== 'wait' && (
          <div className="court-stop-clock" role="timer">
            {online.versus.left}
          </div>
        )}
    </LiveViewport>
  );

  /** Back from a sheet or a moment: the next stretch starts. */
  function resume() {
    open(null);
    resumeRef.current?.();
  }
}

/** Milliseconds a tick: how far the drawing has gone from one tick to the next. */
const TICK_MS = TICK * 1000;
/** A tap moves less than this many pixels; one held longer than LONG_PRESS ms is a lob. */
const TAP_SLOP = 12,
  LONG_PRESS = 400,
  /** How near a tap has to land to a player's body on screen, in pixels. */
  TAP_REACH = 40;

/** Open from inside the bowl, facing the stands across the court. */
function arenaOpeningPose(spec: CampusSpec, seconds: number, duration: number): Pose {
  const { south, north } = spec.arena.zones;
  const side = south.upper >= north.upper ? 1 : -1;
  const t = Math.min(1, Math.max(0, seconds / duration));
  const eased = t * t * (3 - 2 * t);
  return {
    pos: [side * (11 - 7 * eased), 10.5 - 2.5 * eased, side * (25 - 2.5 * eased)],
    look: [0, 3.3, -2 * side],
    fov: 47,
  };
}

/** The player a click or tap at (x, y) on the canvas lands on: the nearest body within reach. */
function playerAt(f: H.HoopsFrame, pose: Pose, view: CourtView, x: number, y: number) {
  let best = -1,
    near = TAP_REACH;
  for (const p of f.players)
    for (const h of [0.4, 1.1, 1.9]) {
      const s = view.toScreen([p.x, p.y + h, p.z], pose);
      if (!s?.on) continue;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < near) {
        near = d;
        best = p.slot;
      }
    }
  return best;
}

/** Project only active marks, using the same pose and viewport as the live court. */
function projectFeedback(
  feedback: HoopsFeedback,
  view: CourtView,
  pose: Pose,
  now: number,
  foulShot = false,
): FeedbackOnCourt {
  const { score, defense, foul } = feedback.read(now);
  const rim = score && view.toScreen([score.attack * H.HOOP_X, H.RIM_HEIGHT, 0], pose);
  const spot = !foulShot && defense && view.toScreen(defense.at, pose);
  const { w, h } = view.size;
  const safePoint = (x: number, y: number, halfWidth: number) => ({
    x: Math.max(halfWidth, Math.min(w - halfWidth, x)),
    y: Math.max(98, Math.min(h - 48, y)),
  });
  // Put the plaque on the outside of the hoop whenever there is room there.
  const scoreOffset = rim && (rim.x < 124 || (rim.x >= w / 2 && rim.x < w - 124) ? 68 : -68);
  return {
    score: score && {
      ...score,
      screen: rim?.on && scoreOffset ? safePoint(rim.x + scoreOffset, rim.y - 14, 62) : undefined,
    },
    defense:
      defense && spot && spot.on
        ? { ...defense, screen: safePoint(spot.x, spot.y, 82) }
        : undefined,
    foul,
  };
}

/** What the HUD needs from a frame: where the meter and the count stand, and the markers. */
function hudOf(
  f: H.HoopsFrame,
  pose: Pose,
  view: CourtView,
  controls: HoopsControls,
  icon: boolean,
  devices: Devices,
): Hud {
  const head = (slot: number): V3 => {
    const p = f.players[slot];
    return [p.x, p.y + 2.4, p.z];
  };
  const meterAt = f.meter ? view.toScreen(head(f.meter.by), pose) : null;
  const countAt = f.inbound ? view.toScreen(head(f.inbound.by), pose) : null;
  const offense = controls.offense(f);
  const markers: Hud['markers'] = [];
  const canPick = f.phase === 'live' || (f.inbound && (!offense || f.inbound.count >= 0));
  const targets = canPick ? controls.targets(f) : [];
  const labels = targets.length ? teammateLabels(devices.last, devices.keys) : [];
  targets.forEach((slot, i) => {
    const s = view.toScreen(head(slot), pose);
    if (!s) return;
    const edge = !s.on;
    markers.push({
      slot,
      number: f.players[slot].number,
      label: labels[i] ?? '',
      at: edge ? clampToEdge(s, view.size) : { x: s.x, y: s.y },
      edge,
    });
  });
  return {
    frame: f,
    meterAt: meterAt ? { x: meterAt.x, y: meterAt.y } : null,
    countAt: countAt ? { x: countAt.x, y: countAt.y } : null,
    markers,
    caption: '',
    offense,
    iconHeld: icon,
  };
}
/** A marker for a man off the picture sits on its edge, a touch target in from it. */
function clampToEdge(s: { x: number; y: number }, { w, h }: { w: number; h: number }) {
  return { x: Math.max(28, Math.min(w - 28, s.x)), y: Math.max(28, Math.min(h - 28, s.y)) };
}

/** Online, what each of a sheet's changes to the game is as a command (hoops-versus.ts Cmd). */
const ONLINE_CMD: Record<string, ((a: unknown[]) => Cmd) | undefined> = {
  swap: (a) => ({ op: 'swap', out: String(a[1]), in: String(a[2]) }),
  call: (a) => ({ op: 'call', call: String(a[1]) }),
  help: (a) => ({ op: 'help', on: !!a[1] }),
  staffSubsFor: (a) => ({ op: 'subs', on: !!a[1] }),
  matchup: (a) => ({ op: 'matchup', defender: a[1] as H.Spot5, takes: a[2] as H.Spot5 }),
  guard: (a) => ({ op: 'guard', spot: a[1] as H.Spot5, how: a[2] as 'face' | 'sag' | 'normal' }),
};

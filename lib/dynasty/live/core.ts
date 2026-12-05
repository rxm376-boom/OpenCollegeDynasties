// The live game core: what both sports' live engines, the screen, the controls and online play
// share. A live engine plays a stretch of a game on a fixed tick with every player moving, and a
// person may control any player on their side. It never draws anything. The screen draws
// whatever the engine says each tick and never decides anything. Controls and online play only
// produce inputs. Football (football.ts) and basketball (hoops.ts) fill in their own moves,
// buttons, playbook and results on this one core (run.ts runs it). It is the shape every
// track builds against (docs/LIVE_GAME.md).
//
// Positions: x runs the length of the field or court with 0 at the middle, z runs across it with
// 0 the middle, y is height. Each sport names its unit (football yards, basketball meters, the
// ones its 3D scene already uses). Facing is radians in the x–z plane, 0 toward +x, turning
// toward +z.
//
// Determinism: the engine runs the same inputs to the same result on every device. It counts
// time in whole ticks, draws luck only from the stretch's seed, and uses det-math.ts for anything
// past + - * / and sqrt. That is what lets two devices play one game from inputs alone.

// ---------------------------------------------------------------------------------------------
// Time

/** Engine ticks per second. The engine only ever moves forward one whole tick at a time. */
export const TICK_HZ = 60;
/** Seconds in one tick. */
export const TICK = 1 / TICK_HZ;
/** Most ticks the screen runs in one frame to catch up after a stall, before it drops time. */
export const MAX_CATCH_UP = 8;

// ---------------------------------------------------------------------------------------------
// Authority. The engine owns movement, collisions, the ball, possession, when every action
// happens and how it turns out. The screen shows that state and nothing else: an animation never
// triggers anything in the game. Everything the engine needs to know about a move (when a throw
// leaves the hand, when a tackle can land, how far a juke carries the player, where the ball sits
// in his hands) is in the numeric motion data below, which the engine reads without loading a
// model. Animation clips are made to match it, so swapping box players for skinned ones never
// changes a result. Moves may share a clip; a different timing, reach or travel is its own move.

// ---------------------------------------------------------------------------------------------
// Moves and their motion data. The engine picks one move per player per tick; the screen plays
// the matching clip. Each sport's MOVES list is its clip list. All numbers are first targets in
// local ticks (60 a second) and in the sport's distance unit; they are set for good together
// with the animation clips.

/**
 * How a move plays:
 * - `loop` repeats while the engine keeps it, its cycle tied to speed (running, sliding, an
 *   engaged block). Its phase is PlayerFrame.cursor.
 * - `once` plays one time over `ticks` at rate 1.
 * - `pair` is a `once` move started on the same tick as its partner's move, from a checked
 *   alignment (see Align).
 */
export type MoveKind = 'loop' | 'once' | 'pair';

/** Named moments in a move, in local ticks. Each fires once per move instance. */
export type Marker =
  /** The ball leaves the hands (a throw, pitch, snap, pass or shot). */
  | 'release'
  /** The ball changes hands between two players (a handoff), checked anchor to anchor. */
  | 'transfer'
  /** Hands can take the ball (a catch, a rebound, a handoff's taker). */
  | 'secure'
  /** A foot or the body strikes: a kick's contact, a tackle's hit, a block's punch. */
  | 'contact'
  /** The ball hits the floor during a timed dribble move. */
  | 'bounce'
  /** Gathering the ball into a shot or a move. */
  | 'gather'
  /** Off the ground and back down. */
  | 'leave'
  | 'land'
  /** A plant foot: the cut or move can change direction from here. */
  | 'plant'
  /** An official's whistle goes, and his signal for the call is shown. */
  | 'whistle'
  | 'signal';

/** A point relative to the player's root: forward, up and to his right, in the sport's unit. */
export type Local = [forward: number, up: number, right: number];

/** Where the ball's centre sits in a player's hands, relative to his root. */
export type Anchor = {
  at: Local;
  hand: 'right' | 'left' | 'both';
};

/** A reach or body shape, live for a window of local ticks: a sphere around a local point. */
export type Reach = { from: number; to: number; at: Local; radius: number };

/** Root travel the move itself carries the player through (a juke's sidestep, a dive). */
export type Travel = {
  /** Points along the way, local tick and offset from where the move started. */
  path: [tick: number, forward: number, right: number][];
  /** How far collisions and the stick may push the root off this path. */
  slack: number;
};

/** How a pair or an engagement lines up before it may start. */
export type Align = {
  /** The partner's root relative to this player's root, and his facing relative to this one. */
  offset: Local;
  facing: number;
  /** How far off the offset and the facing may be, and the most closing speed, unit a second. */
  distance: number;
  angle: number;
  closing: number;
  /** Moves both players exit into when contact breaks before the end (a broken tackle). */
  broken?: [self: string, partner: string];
};

export type MoveDef = {
  kind: MoveKind;
  /** Length of a `once` or `pair` move in ticks at rate 1. For a loop, one cycle: at
   *  `cycleSpeed` for a moving loop, or always for a standing one. Every move has it. */
  ticks: number;
  /** A moving loop's speed (unit a second) at which one cycle takes `ticks`. Absent for a
   *  standing loop (a stance, idle, an engaged block held in place). */
  cycleSpeed?: number;
  /** Slowest and fastest playback the clip supports. The engine never asks for more. */
  rates: [number, number];
  /** Ticks to blend into this move from the one before. */
  blendIn: number;
  /** The partner's move for a `pair`, a key of the same MOVES list (the contract test checks). */
  partner?: string;
  /** Takes a side: left or right of the player's facing (PlayerFrame.dir). */
  sided: boolean;
  markers?: Partial<Record<Marker, number>>;
  /** Ball keyframes: at each local tick the ball's centre is exactly at that anchor (a key of
   *  the sport's ANCHORS). See the ball rules below for between keyframes. */
  ball?: [tick: number, anchor: string][];
  /** Reach and contact shapes: where hands or the body can touch the ball or a player. */
  reach?: Reach[];
  /** `stick` moves the root with the controller or the AI's steering; a Travel is set by the move. */
  root: 'stick' | Travel;
  /** Until this local tick the player's own input or AI may cancel the move. Contact from
   *  another player (a tackle, a block, a foul) can break any move at any tick. */
  cancelUntil: number;
  /** A range of local ticks the cursor may hold in while a button stays down (a held shot or a
   *  pump fake), at most `holdMax` ticks. */
  hold?: [number, number];
  holdMax?: number;
  /** A tick the move waits at on the floor until his legs have taken his run out (a jump shot's
   *  plant before he goes up off it). */
  stop?: number;
  /** Lining up for a pair, or for a loop that engages another player (a block, a screen). */
  align?: Align;
};

type Extra = Partial<
  Pick<
    MoveDef,
    | 'markers'
    | 'ball'
    | 'reach'
    | 'root'
    | 'cancelUntil'
    | 'hold'
    | 'holdMax'
    | 'stop'
    | 'align'
    | 'cycleSpeed'
    | 'rates'
    | 'blendIn'
    | 'ticks'
  >
>;
const BASE = { rates: [0.8, 1.25] as [number, number], blendIn: 6, root: 'stick' as const };

/** A loop: it can always be left, by input or contact. */
/** A loop. Standing loops default to a one-second cycle; moving loops name theirs. */
export const loop = (sided = false, x: Extra = {}): MoveDef => ({
  kind: 'loop',
  ticks: TICK_HZ,
  sided,
  ...BASE,
  cancelUntil: Infinity,
  ...x,
});
/** A one-time move: by default the player may not cancel it, though contact still can. */
export const once = (ticks: number, sided = false, x: Extra = {}): MoveDef => ({
  kind: 'once',
  ticks,
  sided,
  ...BASE,
  cancelUntil: 0,
  ...x,
});
export const pair = (ticks: number, partner: string, sided = false, x: Extra = {}): MoveDef => ({
  kind: 'pair',
  ticks,
  partner,
  sided,
  ...BASE,
  cancelUntil: 0,
  ...x,
});

// ---------------------------------------------------------------------------------------------
// The rules the engine keeps for every move

// - Ticks never reset during a game: `tick` counts from the opening kickoff or tip, and every
//   snap or stretch starts at the tick the last one ended on (its setup carries it). So `since`,
//   blends and cursors stay good across a stretch boundary, and nothing restarts mid-move.
// - Local tick: `cursor` in PlayerFrame. For a `once` or `pair` move at rate 1 it is
//   `tick - since`; loops, other rates and held phases are why it is published.
// - A `once` or `pair` move's cursor advances by its rate each tick, from 0 to `ticks`; in a
//   `hold` range it stands still while the button is down, up to `holdMax`.
// - A loop's cursor counts up for as long as the loop lasts and is never wrapped: its phase is
//   `cursor % ticks` and its cycle `floor(cursor / ticks)`. A standing loop advances 1 a tick.
//   A moving loop advances `speed / cycleSpeed` a tick; when that falls outside its rates the
//   engine changes loop (walk, jog, run, sprint), so feet never slide. Rates of neighbouring
//   loops overlap so there is always one that fits.
// - Markers fire once per move instance (`instance` in PlayerFrame), for a loop once per cycle.
// - Only the player's own input or AI can leave a move inside its `cancelUntil` window, or once
//   it has played out; contact from another player breaks any move at any tick. A move that
//   cannot start now does not start, so a required marker is never lost to another move.
// - Between `leave` and `land` the root flies the arc that time in the air gives under gravity
//   (y in PlayerFrame); a body knocked out of the air falls.
// - A move with a `secure` marker and a reach only takes the ball when it is inside the reach
//   then; a move with no reach takes it hand to hand.
// - On one tick the engine settles, in order: contact and cancellations, then releases and
//   transfers, then moves that finish. A cancelled move's pending markers never fire.
// - A pair starts only when Align holds; otherwise the engine picks another move or none. The
//   published roots stay the truth throughout: nothing is snapped into place on screen.
// - The engine applies the root travel and lift once. The screen never adds root motion from
//   a clip.
//
// The ball in hands:
// - At a keyframe's tick the ball's centre is exactly at that anchor. Between two keyframes it
//   moves from one anchor to the next in the player's own frame, eased (smoothstep on the
//   cursor), so it never jumps. Before a move's first keyframe it eases from where it sat when
//   the move began; after the last it stays there until the move ends. A keyframe on tick 0 is
//   where the move expects the ball: when it starts with the ball elsewhere, the ball eases
//   there by the next keyframe or the move's blend, whichever comes first.
// - A loop's keyframe (on tick 0) is where it keeps the ball every cycle, eased in from where
//   the ball sat over the loop's blend.
// - A move that releases the ball has a keyframe on its release tick: that is the release
//   point, and the ball leaves from it with the engine's velocity.
// - A transfer (a handoff) has a keyframe on the transfer tick in both moves, and with the two
//   players at their Align offset the two anchors are the same point (the contract test checks
//   it). Holder, controller and anchor change together on that tick.
// - Anchor points are in the sport's unit for a player of average size; the engine scales them
//   by the player's height, and the clips are made at average size too.

// ---------------------------------------------------------------------------------------------
// What the engine hands the screen every tick

/** A blend under way into the current move: the screen blends from that pose. The outgoing
 *  move's cursor, side, instance and velocity are where it stood when the new move began, so the
 *  screen can show exactly the pose it left (the same clip variant, on the same side, at the same
 *  place, with the same blend space weights). */
export type Blend<M extends string> = {
  from: M;
  cursor: number;
  /** The outgoing move's side (PlayerFrame.dir) and instance. */
  dir: -1 | 0 | 1;
  instance: number;
  /** The player's velocity as the new move began, unit a second, in his own frame: forward and
   *  to his right. A blend space weights the outgoing move's clips by it. */
  vel: [forward: number, right: number];
  start: number;
  ticks: number;
};

/** An official on one tick, the same shape in both sports. Officials have their own move list
 *  (each sport's OFFICIAL_MOVES) and their own body and clips; their moves start and blend like a
 *  player's (run.ts start), so a replay restores a signal mid-blend the same way. */
export type OfficialFrame<M extends string> = {
  x: number;
  z: number;
  facing: number;
  vx: number;
  vz: number;
  move: M;
  since: number;
  cursor: number;
  instance: number;
  blend: Blend<M> | null;
  /** -1 left, 1 right of facing, for a sided signal; 0 otherwise. */
  dir: -1 | 0 | 1;
  /** The way a pointing signal points (radians in the field, the ball's way out or the
   *  offense's goal), or null when the signal doesn't point. */
  aim: number | null;
};

/** One player on one tick. */
export type PlayerFrame<M extends string> = {
  /** The player's id. */
  id: string;
  /** The player's slot in the frame (each sport says how slots are numbered). */
  slot: number;
  /** Jersey number, for the screen. */
  number: number;
  x: number;
  z: number;
  /** Lift of the root above the playing surface: 0 when on the ground, more in a jump or a
   *  dive. Crouching, falling and lying down are the pose, not lift. */
  y: number;
  facing: number;
  /** Velocity a second, for speed blends and foot planting. */
  vx: number;
  vz: number;
  move: M;
  /** The tick this move started. */
  since: number;
  /** Where the move is, in its local ticks (fractional at rates other than 1). */
  cursor: number;
  /** Counts up with every new move this player starts in the stretch, so markers fire once. */
  instance: number;
  blend: Blend<M> | null;
  /** -1 left, 1 right of facing, for a sided move; 0 otherwise. */
  dir: -1 | 0 | 1;
  /** The slot of the other player in a pair or an engagement, or -1. */
  partner: number;
  /** This player controls the ball (BallFrame.controller), in his hands or on a dribble. */
  ball: boolean;
  /** The side's person is controlling this player. */
  controlled: boolean;
};

/** The ball on one tick. Its position is the truth whether it is free or in hands. */
export type BallFrame<S extends string> = {
  x: number;
  y: number;
  z: number;
  /** Velocity, unit a second. The screen works its spin out from this and the segment. */
  vx: number;
  vy: number;
  vz: number;
  /** The slot it is attached to, or -1 while free (in flight, loose, on the way down in a
   *  dribble). */
  holder: number;
  /** The slot controlling it, including while it is free on a dribble; otherwise -1. */
  controller: number;
  /** The anchor (a key of the sport's ANCHORS) it sits at while attached, or null. While
   *  attached, its position is the holder's root plus this anchor. */
  anchor: string | null;
  /** Changes on every release, attachment, bounce, deflection or reset. The screen never blends
   *  the ball across a change. */
  segment: number;
  state: S;
  /** Where a pass, shot or kick will come down, for the catch spot and the camera. */
  landX?: number;
  landZ?: number;
};

/** Everything on the field or court on one tick. Each sport adds its own fields. */
export type BaseFrame<M extends string, S extends string> = {
  tick: number;
  /** Seconds left on the game clock. */
  clock: number;
  players: PlayerFrame<M>[];
  ball: BallFrame<S>;
};

/** An event with its tick and an id unique in the game (the tick times 1000 plus its place on
 *  that tick), so a replay after a rewind can tell which sounds and graphics already played. A
 *  rewind replayed with other inputs can give an id to a different event: match id and kind. */
export type Stamped<E> = E & { id: number; tick: number };

// ---------------------------------------------------------------------------------------------
// What a person hands the engine

/** Release this school's controller for the rest of the current live stretch or snap. */
export const HAND_TO_STAFF = 0xffffff;

/**
 * One side's input for one tick. The stick is already in field terms: the screen turns it by the
 * camera before sending, so the engine never knows where the camera is. Whole numbers so the same
 * input means the same thing on every device and packs small for online play. Each sport names
 * its buttons as bits (football BUTTON, basketball HOOPS_BUTTON).
 */
export type Input = {
  /** The tick this input is for: the one the next step plays (the engine's now.tick + 1). An
   *  input for any other tick is ignored. */
  tick: number;
  /** The school this input is for. */
  side: string;
  /** Stick, -100 to 100 along x and along z. On a pass or throw it leads the ball that way. */
  sx: number;
  sz: number;
  /** The move direction, -100 to 100 along x and along z, in field terms like the stick: which
   *  way a move goes (a dribble move's flick, a finish's step, a post move). Every device turns
   *  its own gesture into it (a second stick, a key with the stick, a swipe), so the engine reads
   *  one kind of input whatever the device. 0, 0 when no move is under way. */
  mx: number;
  mz: number;
  /** Button bits held this tick. Presses are found by comparing with the tick before. */
  held: number;
  /** The slot the person wants to control, set when they tap a player; -1 for no change. A
   *  pick holds until the next one, a switch, or the ball changes sides (control follows the
   *  ball). The engine drops anything out of range: a stick past ±100 is clamped, fractions are
   *  rounded, buttons the sport doesn't have are ignored. */
  pick: number;
  /** A call the person made this tick, '' for none: the sport names its own (basketball
   *  `set:<id>`, `defense:<id>`, `coverage:<how>`, `pressure:<how>`, `pace:<how>`,
   *  `go-to:<spot>`). It is an input like the stick, so online play and a replay apply it on the
   *  same tick everywhere. Anything the sport doesn't know is dropped. */
  call: string;
  /** One command for this tick that isn't a button: a change before the snap (an audible, a hot
   *  route, a shift), as a whole number each sport defines (football `presnap`). 0 or missing for
   *  none; the engine ignores a command it doesn't know or can't take right now. */
  cmd?: number;
};

// ---------------------------------------------------------------------------------------------
// The engine as every track sees it

/**
 * A live engine plays one stretch (a football snap, a basketball run of play from a restart to
 * the next dead ball) from a setup to a result the sport's box score already understands.
 */
export interface LiveEngine<Setup, F, Ev, Result> {
  start(setup: Setup): void;
  /** Plays exactly one tick with every side's input for it. A person's side with no input for
   *  the tick holds still with no buttons down: their player stands, everyone else plays on.
   *  Online play supplies every side's input before it steps. The person's player only takes
   *  the stick and buttons: the play's rules (the snap, an inbound, catches, contact, the
   *  whistle) run for him as for everyone. */
  step(inputs: Input[]): void;
  /** The tick before and the tick just played: the screen draws between them, except across a
   *  move instance change, a ball segment change, a new stretch or a teleport, which it shows
   *  at the tick they happened. */
  readonly before: F;
  readonly now: F;
  /** What happened on the tick just played. */
  readonly events: Ev[];
  /** Set once the stretch is over. */
  readonly result: Result | null;
  /** The whole state, to rewind to for online play: positions, move cursors and instances,
   *  pending markers, blends, pairs, the ball's segment, the people's pads and everything the
   *  stretch kept from its setup. Restoring it into any engine of the sport, even a fresh one,
   *  and replaying the same inputs gives the same frames and the same event ids. */
  save(): unknown;
  restore(state: unknown): void;
}

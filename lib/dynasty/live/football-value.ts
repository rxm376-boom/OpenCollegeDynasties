/**
 * What a down is worth, as a staff (and its passer) reckons it: the points of the next score a
 * side can expect from a down and distance at a spot, its own for it and the other side's
 * against it. Worked out from the one general answer of how snaps go in each kind of situation
 * (`PRIOR`, the same for every staff from the first snap to the last: nothing from how today's
 * snaps went), each side's kicker's leg and its punter's, by playing the series out down by
 * down: a first down, the next down, a score, a kick, a punt or the ball over on downs. One
 * reckoning for every choice that weighs a down: the passer's throw, a flag taken or declined,
 * fourth down.
 */
import * as DM from '../det-math';
import * as FC from './football-contest';
import { CALM, density } from '../weather';
import {
  GAIN_BINS,
  USUAL,
  SITUATION_KINDS,
  binOf,
  situationOf,
  type Situation,
} from './football-film';
export { GAIN_BINS, binOf };

/** The field, goal line to goal line, the ground a first down takes, the downs a side has to
 *  make it, yards (NCAA). @rule */
export const YARDS = 100,
  TO_GAIN = 10,
  DOWNS = 4;
/** The spots a ball is snapped from, yards from the goal: the one to the ninety-nine. */
const SPOTS = YARDS - 1;
/** Where a touchback (off a punt, a turnover in the end zone) puts the ball, and a kickoff's
 *  (or a fair catch of one short of it): yards out from the receiving side's goal line. @rule */
export const TOUCHBACK_AT = 20,
  KICKOFF_TOUCHBACK = 25;
/** How deep behind the ball a place kick is held, yards. @play */
export const HOLD_DEPTH = 7;
/** How deep an end zone is, yards. @rule */
const END_ZONE = 10;
/** The yards to go the reckoning tells apart; longer is counted as this. @code */
const MOST_TO_GO = 20;
/** How many snaps a staff's general sense of each situation (`PRIOR`) stands on, as sure of it
 *  as that many: what its doubt of how often it makes it is (`goFor`). @measure */
export const KNOWN_SNAPS = 8;
/** The fewest seconds an offense takes from the whistle to its next snap with the clock
 *  running, hurrying with no huddle (the staff's clock, football.ts, and a carrier's sense of
 *  what the clock stopped saves, the live engine). @measure */
export const HURRY = 7;
/** About how long a snap takes from the snap to the whistle, seconds. @measure */
export const SNAP_TAKES = 6;
/** The seconds an offense takes between snaps at its own tempo, before the clock moves it
 *  (its game plan's: hurry, its usual, slow). @measure */
export const TEMPO_BETWEEN = { hurry: 24, plain: 29, slow: 35 } as const;
/** The share of a usual drive's snaps after which the clock waits for the next snap (a pass
 *  incomplete, a man out of bounds): the time between those snaps is off the clock. @measure */
export const CLOCK_WAITS = 1 / 3;
/** The seconds of game clock a usual drive takes with `between` seconds between its snaps: the
 *  snaps a usual drive runs (`usualDriveSnaps`), each the snap itself and, when the clock runs
 *  on after it (`CLOCK_WAITS`), the time to the next. The general answer, never the pace drives
 *  have taken today. */
export const usualDriveSeconds = (between: number) =>
  usualDriveSnaps() * (SNAP_TAKES + between * (1 - CLOCK_WAITS));
/** A touchdown with its kick. @rule */
export const TOUCHDOWN = 7;
/** A field goal, and a safety. @rule */
const FIELD_GOAL = 3,
  SAFETY = 2;
/** Where a field goal missed from inside the twenty, or a punt into the end zone, leaves the
 *  other side, yards from the goal it attacks. */
const AT_TWENTY = YARDS - TOUCHBACK_AT;
/** Where the other side starts after a score's kickoff (a touchback, the usual kickoff), yards
 *  from the goal it attacks. */
const KICKED_TO = YARDS - KICKOFF_TOUCHBACK;
/** Where a side kicks from after a safety (its own twenty), yards from the goal it attacks. */
const FREE_KICK_AT = YARDS - TOUCHBACK_AT;
/** A score does not end the game: the points, less what the other side's ball after the kick
 *  is worth to it. */
const scored = (u: Float64Array, points: number) => points - first(u, KICKED_TO);
/** A safety: two points to the other side, and its ball after the free kick (the scored-on
 *  side punting from its own twenty). */
const safety = (u: Float64Array, seen: SideSeen) =>
  -SAFETY - first(u, Math.min(SPOTS, YARDS - (FREE_KICK_AT - seen.punt)));
/** A missed field goal (the rule): the other side's ball at the spot it was snapped from, or at
 *  its twenty when that was inside the twenty; yards from the goal the other side attacks. */
export const missedFieldGoalAt = (toGoal: number) =>
  toGoal < TOUCHBACK_AT ? AT_TWENTY : YARDS - toGoal;
/** How far behind the line a field goal is kicked from: the snap and the end zone, yards. */
export const KICK_BACK = HOLD_DEPTH + END_ZONE;
/** How far behind the line a punter stands for a spread punt, yards. @play */
const PUNT_BACK = 14;

/** What a staff knows of one side's kickers (`worthOf`): every down and distance it values
 *  by the one general answer every staff goes by (`PRIOR`), never by how today's snaps went. */
export type SideSeen = {
  /** Its field goal odds a yard at a time from KICK_BACK yards on. */
  fg: number[];
  /** How far its punter's punt carries past the line, yards. */
  punt: number;
};
/** What a staff knows of a side's kicker and punter: the kicker's odds from every spot (with
 *  the ball `across` yards off the middle, on a hash) and how far the punter's grooved swing
 *  carries from fourteen yards back, in air of this density. */
export function sideOf(
  kicker: { power: number; accuracy: number },
  punter: number,
  air: number,
  across = 0,
  wind = 0,
): SideSeen {
  const fg = [0];
  for (let toGoal = 1; toGoal < YARDS; toGoal++)
    fg.push(FC.placeKickOdds(kicker.power, kicker.accuracy, toGoal + KICK_BACK, air, across, wind));
  return { fg, punt: FC.puntReach(punter, air, wind) * FC.GROOVE - PUNT_BACK };
}
/** Each side's worth of every down, distance and spot (`downWorth`). */
export type Worth = {
  table: Float64Array;
  /** The other side's. */
  them: Float64Array;
  seen: SideSeen;
  /** How its snaps go in each kind of situation (`oddsOf`). */
  odds: Record<Situation, number[]>;
};

/** A down, distance and spot's place on a table (to the nearest yard). */
const at = (down: number, toGo: number, toGoal: number) =>
  ((down - 1) * MOST_TO_GO + (Math.min(MOST_TO_GO, Math.max(1, Math.round(toGo))) - 1)) * SPOTS +
  (Math.min(SPOTS, Math.max(1, Math.round(toGoal))) - 1);
/** Where a first and ten (or goal to go) this far from the goal is on a table. */
const FIRST_AT = Array.from({ length: YARDS }, (_, toGoal) =>
  toGoal ? (Math.min(TO_GAIN, toGoal) - 1) * SPOTS + toGoal - 1 : 0,
);
/** A first and ten (or goal to go) this far from the goal, on a side's table. */
const first = (t: Float64Array, toGoal: number) =>
  t[at(1, Math.min(TO_GAIN, Math.max(1, toGoal)), toGoal)];

/** The staff's sense of a snap in each kind of situation before it has seen any: a real college
 *  snap there (`USUAL`), by gain and turned over. */
const PRIOR = USUAL;

/** How often a snap goes each way in each kind of situation: the one general answer every
 *  staff goes by (`PRIOR`), the same from the first snap to the last. */
const GENERAL = Object.fromEntries(SITUATION_KINDS.map((k) => [k, [...PRIOR[k]]])) as Record<
  Situation,
  number[]
>;
const oddsOf = () => GENERAL;

/** A field goal's odds from this far from the goal, on a side's leg. */
const kickOdds = (seen: SideSeen, toGoal: number) => seen.fg[toGoal] ?? 0;

/** Where a play that goes `gain` from a down leaves the side with the ball, in points, on its
 *  table `t` against the other side's `u`. */
function after(
  t: Float64Array,
  u: Float64Array,
  seen: SideSeen,
  down: number,
  toGo: number,
  toGoal: number,
  gain: number,
) {
  const left = toGoal - gain;
  if (left <= 0) return scored(u, TOUCHDOWN);
  if (left >= YARDS) return safety(u, seen);
  if (gain >= toGo) return first(t, left);
  if (down >= DOWNS) return -first(u, YARDS - left);
  return t[at(down + 1, toGo - gain, left)];
}

/** The fourth down choices on a side's table: going for it, the kick and the punt. */
function fourth(
  t: Float64Array,
  u: Float64Array,
  seen: SideSeen,
  all: Record<Situation, number[]>,
  toGo: number,
  toGoal: number,
) {
  const odds = all[situationOf(toGo, toGoal)];
  let go = 0;
  for (let i = 0; i < GAIN_BINS.length; i++)
    go += odds[i] * after(t, u, seen, DOWNS, toGo, toGoal, GAIN_BINS[i]);
  go += odds[GAIN_BINS.length] * -first(u, YARDS - toGoal);
  const make = kickOdds(seen, toGoal),
    kick =
      make > 0
        ? make * scored(u, FIELD_GOAL) - (1 - make) * first(u, missedFieldGoalAt(toGoal))
        : -Infinity,
    land = toGoal - seen.punt,
    punt = -first(u, land <= 0 ? AT_TWENTY : YARDS - land);
  return { go, kick, punt };
}

/** One side's table worked out on the other's as it stands. */
function play(t: Float64Array, u: Float64Array, seen: SideSeen, all: Record<Situation, number[]>) {
  for (let toGoal = 1; toGoal <= SPOTS; toGoal++)
    for (let down = DOWNS; down >= 1; down--)
      for (let toGo = 1; toGo <= Math.min(MOST_TO_GO, toGoal); toGo++) {
        let v: number;
        const odds = all[situationOf(toGo, toGoal)];
        if (down === DOWNS) {
          const f = fourth(t, u, seen, all, toGo, toGoal);
          v = Math.max(f.go, f.kick, f.punt);
        } else {
          // each gain as `after` has it, on the tables' places worked out once
          v = odds[GAIN_BINS.length] * -u[FIRST_AT[YARDS - toGoal]];
          const next = down * MOST_TO_GO * SPOTS,
            td = scored(u, TOUCHDOWN),
            sf = safety(u, seen);
          for (let i = 0; i < GAIN_BINS.length; i++) {
            const gain = GAIN_BINS[i],
              left = toGoal - gain;
            v +=
              odds[i] *
              (left <= 0
                ? td
                : left >= YARDS
                  ? sf
                  : gain >= toGo
                    ? t[FIRST_AT[left]]
                    : t[next + (Math.min(MOST_TO_GO, toGo - gain) - 1) * SPOTS + left - 1]);
          }
        }
        t[at(down, toGo, toGoal)] = v;
        // goal to go is as long as the field left, and anything longer reads as it
        if (toGo === toGoal)
          for (let g = toGoal + 1; g <= MOST_TO_GO; g++) t[at(down, g, toGoal)] = v;
      }
}

/** The last few reckonings, by what they were worked out from: each pair kept both ways round
 *  (`mirror` the other way's key), `KEPT` pairs in all. A pair goes as one, the one asked for
 *  longest ago, so the way round nobody has asked for lately stays as long as the other: a
 *  game's usual downs and today's stay while it goes on. */
const kept = new Map<string, { w: Worth; mirror: string }>();
const KEPT = 8; // @code: pairs kept
/** The pair kept under this key, made the last to go (both ways round); none, undefined. */
function touch(key: string) {
  const e = kept.get(key);
  if (!e) return undefined;
  const m = kept.get(e.mirror);
  kept.delete(key);
  kept.set(key, e);
  if (m && e.mirror !== key) {
    kept.delete(e.mirror);
    kept.set(e.mirror, m);
  }
  return e.w;
}
/** Rounds that settle the reckoning from nothing, for a side nobody has seen. */
const SETTLE = 12; // @code: rounds to settle
/** A staff's sense of the game before it has seen anything (`usual`), worked out once. */
let usual: [Float64Array, Float64Array] | null = null;
/** A side nobody has seen: two starters' kickers on a calm day. */
const unseen = () =>
  sideOf({ power: FC.SEEN_SKILL, accuracy: FC.SEEN_SKILL }, FC.SEEN_SKILL, density(CALM));
/** The usual game's tables, both sides' (`usual`). */
function usualTables() {
  if (!usual) {
    const side = unseen(),
      odds = oddsOf(),
      size = DOWNS * MOST_TO_GO * SPOTS;
    usual = [new Float64Array(size), new Float64Array(size)];
    settle(usual[0], usual[1], side, side, odds, odds, SETTLE);
  }
  return usual;
}
/** Both sides' tables played out on each other from these, a number of rounds. */
function settle(
  ta: Float64Array,
  tb: Float64Array,
  a: SideSeen,
  b: SideSeen,
  oa: Record<Situation, number[]>,
  ob: Record<Situation, number[]>,
  rounds: number,
) {
  // each side plays on the other's table as the round found it, so both orders of the same two
  // sides settle to the same pair (a reckoning kept both ways round is the one either would get)
  const was = new Float64Array(ta.length);
  for (let r = 0; r < rounds; r++) {
    was.set(ta);
    play(ta, tb, a, oa);
    play(tb, was, b, ob);
  }
}
/**
 * Both tables settled from these: each round moves them toward where they settle by about the
 * same share of what is left (the chance the ball changes hands without a score), so after two
 * rounds the rest of the way is taken in one step (as far again as the last round moved them,
 * over and over at that share), and a last round settles what that step left.
 */
type Settling = {
  ta: Float64Array;
  tb: Float64Array;
  a: SideSeen;
  b: SideSeen;
  oa: Record<Situation, number[]>;
  ob: Record<Situation, number[]>;
  was: Float64Array;
  moved: Float64Array;
  /** The round it is on (`settleStep`). */
  round: number;
};
/** Both sides' tables set out from the usual ones for these, ready to settle. */
function settling(a: SideSeen, b: SideSeen): Settling {
  const [ua, ub] = usualTables(),
    ta = Float64Array.from(ua),
    tb = Float64Array.from(ub),
    n = ta.length;
  return {
    ta,
    tb,
    a,
    b,
    oa: oddsOf(),
    ob: oddsOf(),
    was: new Float64Array(2 * n),
    moved: new Float64Array(2 * n),
    round: 0,
  };
}
/** One round of settling them (four in all); true once they are settled. */
function settleStep(j: Settling) {
  const { ta, tb, a, b, oa, ob, was, moved } = j,
    n = ta.length;
  settle(ta, tb, a, b, oa, ob, 1);
  switch (j.round++) {
    case 0:
      was.set(ta);
      was.set(tb, n);
      return false;
    case 1:
      for (let i = 0; i < n; i++) {
        moved[i] = ta[i] - was[i];
        moved[n + i] = tb[i] - was[n + i];
      }
      was.set(ta);
      was.set(tb, n);
      return false;
    case 2: {
      let across = 0,
        before = 0;
      for (let i = 0; i < n; i++) {
        const da = ta[i] - was[i],
          db = tb[i] - was[n + i];
        across += da * moved[i] + db * moved[n + i];
        before += moved[i] * moved[i] + moved[n + i] * moved[n + i];
        moved[i] = da;
        moved[n + i] = db;
      }
      const share = before > 0 ? Math.min(SHARE_MOST, Math.max(0, across / before)) : 0,
        on = share / (1 - share);
      for (let i = 0; i < n; i++) {
        ta[i] += moved[i] * on;
        tb[i] += moved[n + i] * on;
      }
      return false;
    }
    default:
      return true;
  }
}
/** The most of what is left a round is taken to leave (`settleStep`). */
const SHARE_MOST = 0.95; // @code: a round's most
/**
 * Both sides' worth, from what has been seen of each (`a` the side it is worked out for, `b`
 * the other): each side's table played out on the other's, a few rounds on from the staff's
 * sense of a game it has seen nothing of (two starters' kickers on a calm day, settled once), so
 * the same seen always comes to the same worth.
 */
export function worthOf(a: SideSeen, b: SideSeen): Worth {
  const key = JSON.stringify([a, b]),
    // the last one asked for is the last to go
    known = touch(key);
  if (known) return known;
  const j = pending.get(key) ?? settling(a, b);
  while (!settleStep(j));
  return settled(key, j);
}
/** A worth being worked out a round at a time (`warmWorth`), by its key. */
const pending = new Map<string, Settling>();
/** Both sides' worth from a settling, kept (`worthOf`). */
function settled(key: string, j: Settling) {
  pending.delete(key);
  const w: Worth = { table: j.ta, them: j.tb, seen: j.a, odds: j.oa },
    mirror = JSON.stringify([j.b, j.a]);
  // @code: the pair asked for longest ago goes, both ways round (its two keys)
  while (kept.size >= 2 * KEPT) {
    const old = kept.keys().next().value!;
    kept.delete(kept.get(old)!.mirror);
    kept.delete(old);
  }
  kept.set(key, { w, mirror });
  if (mirror !== key)
    kept.set(mirror, { w: { table: j.tb, them: j.ta, seen: j.b, odds: j.ob }, mirror: key });
  return w;
}
/**
 * One slice of working out both sides' worth from these ahead of when it is needed (between
 * snaps, a slice a frame): setting the tables out, then a round of settling them at a time.
 * True once it is worked out; `worthOf` finishes one left part done.
 */
export function warmWorth(a: SideSeen, b: SideSeen) {
  const key = JSON.stringify([a, b]);
  // (kept already: made the last to go, both ways round, for the snap about to ask for it)
  if (touch(key)) return true;
  const j = pending.get(key);
  if (!j) {
    while (pending.size >= KEPT) pending.delete(pending.keys().next().value!);
    pending.set(key, settling(a, b));
    return false;
  }
  if (!settleStep(j)) return false;
  settled(key, j);
  return true;
}

/** The staff's sense of a snap in a kind of situation before it has seen any (GAIN_BINS, then
 *  turned over). */
export const usualOdds = (k: Situation): readonly number[] => PRIOR[k];
/** What a down and distance this far from the goal is worth to the side with the ball. */
export const downWorth = (w: Worth, down: number, toGo: number, toGoal: number) =>
  toGoal <= 0
    ? scored(w.them, TOUCHDOWN)
    : w.table[at(Math.min(DOWNS, Math.max(1, down)), toGo, toGoal)];
/** What a play that goes `gain` from this down leaves the side with the ball. */
export const afterPlay = (w: Worth, down: number, toGo: number, toGoal: number, gain: number) =>
  after(w.table, w.them, w.seen, down, toGo, toGoal, gain);
/** What the ball turned over this far from the goal the side was attacking leaves it. */
export const turnoverWorth = (w: Worth, toGoal: number) =>
  -first(w.them, YARDS - Math.min(SPOTS, Math.max(1, toGoal)));
/** A fourth down's choices: going for it, the field goal and the punt. */
export const fourthChoices = (w: Worth, toGo: number, toGoal: number) =>
  fourth(w.table, w.them, w.seen, w.odds, toGo, toGoal);
/**
 * Going for it on fourth down as a staff feels it against the safe choice it gives up (`safe`,
 * the kick or the punt): each way the snap can go (`fourth`) by how much better or worse than
 * that it leaves the offense, the worse ones felt `aversion` times as much (a staff's nerve:
 * 1 weighs them evenly). Above `safe` when going is the better feeling. The ways the snap goes
 * are the general answer from here, or a call's own (`odds`: by GAIN_BINS, then turned over),
 * such as a fake's film; `seen` is how many snaps those odds stand on (KNOWN_SNAPS by default).
 *
 * A staff gives up the safe choice on how often it makes it at the low end of what those odds
 * could mean (one standard error of that share under it), not on its best guess.
 */
export function goFor(
  w: Worth,
  toGo: number,
  toGoal: number,
  safe: number,
  aversion: number,
  odds: ArrayLike<number> = w.odds[situationOf(Math.min(toGo, toGoal), toGoal)],
  seen = KNOWN_SNAPS,
) {
  const feel = (v: number) => (v >= safe ? v - safe : (v - safe) * aversion);
  toGo = Math.min(toGo, toGoal);
  let made = 0;
  for (let i = 0; i < GAIN_BINS.length; i++) if (GAIN_BINS[i] >= toGo) made += odds[i];
  const doubt = doubtOf(made, seen),
    // the ways it makes it, a share of them taken off; the ways it doesn't, that much more
    up = made > 0 ? (made - doubt) / made : 0,
    down = made < 1 ? (1 - made + doubt) / (1 - made) : 1;
  let go = safe;
  for (let i = 0; i < GAIN_BINS.length; i++)
    go +=
      odds[i] *
      (GAIN_BINS[i] >= toGo ? up : down) *
      feel(after(w.table, w.them, w.seen, DOWNS, toGo, toGoal, GAIN_BINS[i]));
  return go + odds[GAIN_BINS.length] * down * feel(-first(w.them, YARDS - toGoal));
}
/** How far under its best guess at a share of snaps a staff that has seen `seen` of them takes
 *  it to be (`goFor`): one standard error of that share, no more than the share itself. */
const doubtOf = (made: number, seen: number) =>
  Math.min(made, Math.sqrt((made * (1 - made)) / Math.max(1, seen)));
/** How often a snap makes at least this many yards from this far from the goal as a staff that
 *  gives up a sure thing for it takes it to: at the low end of what the snaps it has seen there
 *  could mean, as it goes for it on fourth down (`goFor`). */
export function surelyMade(w: Worth, toGo: number, toGoal: number) {
  const made = madeOdds(w, toGo, toGoal);
  return made - doubtOf(made, KNOWN_SNAPS);
}
/** How often a snap makes at least this many yards from this far from the goal, by the general
 *  answer (`PRIOR`). */
export function madeOdds(w: Worth, toGo: number, toGoal: number) {
  const odds = w.odds[situationOf(toGo, toGoal)];
  let p = 0;
  for (let i = 0; i < GAIN_BINS.length; i++) if (GAIN_BINS[i] >= toGo) p += odds[i];
  return p;
}

/** How a side's drives end, as a staff reckons them: the share that score a touchdown, and a
 *  field goal. */
/** How a side's drives end, as a share of them: a touchdown, a field goal; and the share of its
 *  onside kicks it gets back (`keep`), which it kicks when it still trails after a score with
 *  fewer than two drives left (the staffs' onside rule). */
export type Drives = { td: number; fg: number; keep?: number };
/** How much a usual drive's length (its snaps) spreads about its mean, as a share of the mean
 *  squared: what makes the count of drives a game has left uncertain (`winOdds`). */
let driveSpread = 0;
/** How many snaps a usual drive runs from a touchback, its mean (`usualDrive`). */
let driveSnaps = 0;
/** Where a usual drive starts, yards from the goal it attacks: a touchback's. */
const DRIVE_START = KICKED_TO;
let drive: Drives | null = null;
/**
 * A staff's general sense of how a drive ends, the same all game: the usual game's
 * series (`PRIOR` snaps, the usual tables' fourth-down choices) played out down by down from a
 * touchback, the share that end in a touchdown and in a field goal.
 */
export function usualDrive(): Drives {
  if (drive) return drive;
  const [t, u] = usualTables(),
    side = unseen(),
    size = DOWNS * MOST_TO_GO * SPOTS,
    td = new Float64Array(size),
    fg = new Float64Array(size),
    // the snaps the drive has left from here, their mean and the mean of their square
    m1 = new Float64Array(size),
    m2 = new Float64Array(size),
    firstAt = (toGoal: number) => at(1, Math.min(TO_GAIN, toGoal), toGoal);
  for (let r = 0; r < SETTLE; r++)
    for (let toGoal = 1; toGoal <= SPOTS; toGoal++)
      for (let down = DOWNS; down >= 1; down--)
        for (let toGo = 1; toGo <= Math.min(MOST_TO_GO, toGoal); toGo++) {
          const f = down === DOWNS ? fourth(t, u, side, PRIOR, toGo, toGoal) : null,
            odds = PRIOR[situationOf(toGo, toGoal)];
          let a = 0,
            b = 0,
            // this snap, then the rest from where it leaves the drive (none once it ends)
            c = 1,
            e = 1;
          const on = (w: number, k: number) => {
            a += w * td[k];
            b += w * fg[k];
            c += w * m1[k];
            e += w * (2 * m1[k] + m2[k]);
          };
          if (f && f.kick >= f.go && f.kick >= f.punt) b = kickOdds(side, toGoal);
          else if (!f || f.go >= f.punt)
            for (let i = 0; i < GAIN_BINS.length; i++) {
              const gain = GAIN_BINS[i],
                left = toGoal - gain;
              if (left <= 0) a += odds[i];
              else if (left >= YARDS) continue;
              else if (gain >= toGo) on(odds[i], firstAt(left));
              else if (down < DOWNS) on(odds[i], at(down + 1, toGo - gain, left));
            }
          const k = at(down, toGo, toGoal);
          td[k] = a;
          fg[k] = b;
          m1[k] = c;
          m2[k] = e;
          if (toGo === toGoal)
            for (let g = toGoal + 1; g <= MOST_TO_GO; g++) {
              td[at(down, g, toGoal)] = a;
              fg[at(down, g, toGoal)] = b;
              m1[at(down, g, toGoal)] = c;
              m2[at(down, g, toGoal)] = e;
            }
        }
  const k = firstAt(DRIVE_START);
  drive = { td: td[k], fg: fg[k] };
  driveSpread = (m2[k] - m1[k] * m1[k]) / (m1[k] * m1[k]);
  driveSnaps = m1[k];
  return drive;
}
/** The snaps a usual drive runs from a touchback (`usualDrive`'s series played out down by
 *  down): the general answer every staff knows, the same all game. */
export function usualDriveSnaps() {
  usualDrive();
  return driveSnaps;
}
/**
 * The odds a side wins from `lead` with `left` drives still to come (a share of one counts as
 * that share of the way to the next), the other side's first (`theirsNext`), each drive ending
 * as its side's `Drives` have it: a touchdown with its kick, a field goal, or nothing. Level at
 * the end is a coin's toss. `then`: the drives are this half's, and the game goes on after it
 * with that many more, the side receiving the second half's kickoff first, whoever had the
 * ball as the half ran out.
 */
export function winOdds(
  lead: number,
  left: number,
  mine: Drives,
  theirs: Drives,
  theirsNext = true,
  then?: { left: number; theirsNext: boolean },
) {
  // (each side's odds from a lead, drives to come and whose turn it is rest on nothing but how
  // the two sides' drives end and the half after: worked out once for those, whatever the
  // drives left or the lead asked about)
  const { seen, after } = drivesOdds(mine, theirs, then);
  const at = (l: number, n: number, theirTurn: boolean): number => {
    if (n <= 0 && then) {
      let v = after.get(l);
      if (v === undefined) after.set(l, (v = winOdds(l, then.left, mine, theirs, then.theirsNext)));
      return v;
    }
    if (n <= 0) return l > 0 ? 1 : l < 0 ? 0 : 0.5;
    const key = (l * (MOST_DRIVES + 1) + n) * 2 + (theirTurn ? 1 : 0),
      had = seen.get(key);
    if (had !== undefined) return had;
    const d = theirTurn ? theirs : mine,
      sign = theirTurn ? -1 : 1,
      // after a score, a side still behind with fewer than two drives left kicks onside, and
      // the drive after is its own again as often as it gets them back
      next = (after: number) => {
        const keep = sign * after < 0 && n - 1 < 2 ? (d.keep ?? 0) : 0,
          over = at(after, n - 1, !theirTurn);
        return keep ? keep * at(after, n - 1, theirTurn) + (1 - keep) * over : over;
      },
      v =
        d.td * next(l + sign * TOUCHDOWN) +
        d.fg * next(l + sign * FIELD_GOAL) +
        (1 - d.td - d.fg) * at(l, n - 1, !theirTurn);
    seen.set(key, v);
    return v;
  };
  // the count of drives left is only known to within the run of their lengths: as many as fit
  // in the time, each as long as a usual drive's snaps run (`driveSpread`), so its spread grows
  // with the drives to come (whose turn it is with the last of them is a guess far from the end)
  usualDrive();
  const n = Math.min(MOST_DRIVES, Math.max(0, left)),
    sd = Math.sqrt(n * driveSpread);
  if (sd < 1e-6) {
    const lo = Math.floor(n),
      part = n - lo,
      under = at(lead, lo, theirsNext);
    return part > 0 ? under + part * (at(lead, lo + 1, theirsNext) - under) : under;
  }
  let v = 0,
    sum = 0;
  for (let c = 0; c <= MOST_DRIVES; c++) {
    // the count's share: the normal curve's over the whole drives nearest it
    const z = (c - n) / sd,
      w = DM.exp(-0.5 * z * z);
    if (w < 1e-4) continue;
    v += w * at(lead, c, theirsNext);
    sum += w;
  }
  return v / sum;
}
/** The odds `winOdds` has worked out, kept by how the two sides' drives end and the half after
 *  (the same of those, the same odds). */
const ODDS = new Map<string, { seen: Map<number, number>; after: Map<number, number> }>();
export function drivesOdds(
  mine: Drives,
  theirs: Drives,
  then?: { left: number; theirsNext: boolean },
) {
  const key = `${mine.td}:${mine.fg}:${mine.keep ?? 0}:${theirs.td}:${theirs.fg}:${theirs.keep ?? 0}:${then ? `${then.left}:${then.theirsNext}` : ''}`;
  let had = ODDS.get(key);
  if (!had) {
    if (ODDS.size >= ODDS_KEPT) ODDS.clear();
    ODDS.set(key, (had = { seen: new Map(), after: new Map() }));
  }
  return had;
}
/** The most ways of the drives ending `winOdds` keeps its odds for at once. */
const ODDS_KEPT = 256; // @code: odds kept
/** The most drives a game has left that the reckoning looks through (it changes little past). */
const MOST_DRIVES = 24; // @code: drives looked through

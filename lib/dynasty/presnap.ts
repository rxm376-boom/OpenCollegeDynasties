// Pre-snap looks and adjustments: what each side shows before the snap, the group adjustments a
// coach can make, and how a staff reacts to the other side's look. Pure helpers.
import {
  FOOTBALL_PLAYS,
  FOOTBALL_DEFENSE,
  playOf,
  callOf,
  type Play,
  type Defense,
} from './playbook';

/** Offense: flip the play away from the formation's strength, motion, max protect, late change. */
export type OffAdjust = { flip?: boolean; motion?: boolean; protect?: boolean; late?: boolean };
/** Defense: shown safeties, show blitz, slide toward (1) or away from (-1) strength, walk a safety down (1) or back (-1), spy, late change. */
export type DefAdjust = {
  show?: 1 | 2;
  blitz?: boolean;
  slide?: 1 | -1;
  walk?: 1 | -1;
  spy?: boolean;
  late?: boolean;
};
export type Adjust = { o?: OffAdjust; d?: DefAdjust };
/** What the defense sees of the offense before the snap. */
export type OffLook = { personnel: string; formation: string; motion: boolean };
/** What the offense sees of the defense before the snap. The real coverage and rush stay hidden. */
export type DefLook = {
  personnel: string;
  front: string;
  shell: 1 | 2;
  box: number;
  blitz: boolean;
  slide: 0 | 1 | -1;
};
export type Tip = { text: string; call?: string; adjust?: OffAdjust & DefAdjust };

/** Compact text for a step's adjustments: offense letters, a slash, defense letters. */
export function encodeAdjust(a: Adjust) {
  const o = a.o || {},
    d = a.d || {};
  return (
    (o.flip ? 'f' : '') +
    (o.motion ? 'm' : '') +
    (o.protect ? 'p' : '') +
    (o.late ? 'l' : '') +
    '/' +
    (d.show ? String(d.show) : '') +
    (d.blitz ? 'b' : '') +
    (d.slide === 1 ? '>' : d.slide === -1 ? '<' : '') +
    (d.walk === 1 ? '+' : d.walk === -1 ? '-' : '') +
    (d.spy ? 'y' : '') +
    (d.late ? 'l' : '')
  );
}
export function validAdjust(s: unknown): s is string {
  return typeof s === 'string' && /^f?m?p?l?\/[12]?b?[<>]?[+-]?y?l?$/.test(s);
}
export function decodeAdjust(s = '/'): Adjust {
  const [o = '', d = ''] = s.split('/'),
    off: OffAdjust = {},
    def: DefAdjust = {};
  if (o.includes('f')) off.flip = true;
  if (o.includes('m')) off.motion = true;
  if (o.includes('p')) off.protect = true;
  if (o.includes('l')) off.late = true;
  if (d.includes('1')) def.show = 1;
  if (d.includes('2')) def.show = 2;
  if (d.includes('b')) def.blitz = true;
  if (d.includes('>')) def.slide = 1;
  if (d.includes('<')) def.slide = -1;
  if (d.includes('+')) def.walk = 1;
  if (d.includes('-')) def.walk = -1;
  if (d.includes('y')) def.spy = true;
  if (d.includes('l')) def.late = true;
  return { o: off, d: def };
}

/** The call after its group adjustments: walking a safety changes the box and the shell; a spy keeps contain. */
export function adjustedDefense(d: Defense, a?: DefAdjust): Defense {
  if (!a || (!a.walk && !a.spy)) return d;
  const walk = a.walk || 0;
  return {
    ...d,
    box: Math.max(4, Math.min(10, d.box + walk)),
    shell: Math.max(0, Math.min(4, d.shell - walk)),
    look: walk > 0 ? 1 : walk < 0 ? 2 : d.look,
    ...(a.spy && !d.contain ? { contain: true, rush: d.rush > 3 ? d.rush - 1 : d.rush } : {}),
  };
}
export const shellOf = (d: Pick<Defense, 'shell'>): 1 | 2 => (d.shell >= 2 ? 2 : 1);
export function offenseLook(p: Play, a?: OffAdjust): OffLook {
  return { personnel: p.personnel, formation: p.formation, motion: !!a?.motion };
}
export function defenseLook(call: Defense, a?: DefAdjust): DefLook {
  const d = adjustedDefense(call, a);
  return {
    personnel: d.personnel,
    // pressure fronts line up like their base front until a blitz is shown
    front: d.formation.replace(/ pressure$/, ''),
    // the safeties he sees: where they line up, unless the call shows something else
    shell: a?.show ?? d.look,
    box: d.box,
    blitz: !!a?.blitz,
    slide: a?.slide ?? 0,
  };
}

const play = (id: string) => playOf(id);
const scrimmage = (p: Play) => p.kind !== 'special';
const quick = (p: Play) => p.kind === 'pass' && ['quick', 'rpo', 'screen'].includes(p.family);
const shot = (p: Play) => p.kind === 'pass' && p.depth >= 14;
const shares = (a: { systems: Partial<Record<string, number>> }, b: typeof a) =>
  Object.keys(a.systems).some((s) => b.systems[s] !== undefined);
const BY_FORMATION = new Map<string, Play[]>();
for (const x of FOOTBALL_PLAYS)
  if (x.kind !== 'special' && !x.use)
    BY_FORMATION.set(x.formationId, [...(BY_FORMATION.get(x.formationId) ?? []), x]);
/** Up to four audibles from the same formation and call sheet: a run, a quick pass, a shot and a
 *  screen. */
export function audibles(p: Play): Play[] {
  if (!scrimmage(p)) return [];
  const same = (BY_FORMATION.get(p.formationId) ?? []).filter((x) => x.id !== p.id && shares(x, p)),
    picks = [
      same.find((x) => x.kind === 'run' && x.family !== 'option'),
      same.find((x) => quick(x) && x.family !== 'screen'),
      same.find(shot),
      same.find((x) => x.family === 'screen'),
    ];
  return picks.filter((x, i): x is Play => !!x && picks.indexOf(x) === i);
}
/** Checks stay in the same package: the players on the field can't change after the line-up. */
export function checks(d: Defense): Defense[] {
  return FOOTBALL_DEFENSE.filter(
    (x) =>
      x.personnel === d.personnel &&
      x.id !== d.id &&
      shares(x, d) &&
      x.structure !== 'goal-line' &&
      x.structure !== 'prevent',
  );
}
export const samePersonnel = (a: Play, b: Play) => a.personnel === b.personnel;
export const samePackage = (a: Defense, b: Defense) => a.personnel === b.personnel;

/** A staff's chance to act on what it sees: 0 for the weakest coordinator, 1 for the best. */
export const reads = (coach: number) => Math.max(0, Math.min(1, (coach - 40) / 55));
type Situation = { down: number; distance: number; spot: number };
const go = (roll: (() => number) | null, chance: number) => (roll ? roll() < chance : true);

/**
 * How the offense answers the defense's look. With a roll this is the staff's own reaction (the
 * computer coach, or Auto adjust); without one it is the tip shown to a coach.
 */
export function offenseReact(
  call: Play,
  look: DefLook,
  coach: number,
  s: Situation,
  roll: (() => number) | null,
): { call: Play; adjust: OffAdjust; tip?: string } {
  const q = reads(coach),
    adjust: OffAdjust = {};
  if (!scrimmage(call)) return { call, adjust };
  const options = audibles(call);
  let next = call,
    tip: string | undefined;
  const pass = options.find((x) => quick(x) && x.family !== 'screen') || options.find(quick),
    run = options.find((x) => x.kind === 'run'),
    screen = options.find((x) => x.family === 'screen') || pass;
  if (call.kind === 'run' && look.box >= 8 && pass && go(roll, 0.3 + q * 0.5)) {
    next = pass;
    tip = look.box + ' in the box. ' + pass.name + ' fits.';
  } else if (shot(call) && look.blitz && screen && go(roll, 0.25 + q * 0.5)) {
    next = screen;
    tip = 'They are showing blitz. ' + screen.name + ' beats it.';
  } else if (
    call.kind === 'pass' &&
    look.box <= 5 &&
    s.distance <= 6 &&
    run &&
    go(roll, 0.2 + q * 0.4)
  ) {
    next = run;
    tip = 'Only ' + look.box + ' in the box. ' + run.name + ' has room.';
  }
  if (!roll && tip) return { call: next, adjust, tip };
  if (
    next.kind === 'run' &&
    call === next &&
    look.slide === 1 &&
    next.side &&
    go(roll, 0.4 + q * 0.4)
  ) {
    adjust.flip = true;
    tip = 'The front slid to your strength. Flip the run away from it.';
    if (!roll) return { call: next, adjust, tip };
  }
  if (next.kind === 'pass' && look.blitz && next.depth >= 10 && go(roll, 0.3 + q * 0.4)) {
    adjust.protect = true;
    tip ??= 'Blitz look. Keep a back in to block.';
    if (!roll) return { call: next, adjust, tip };
  }
  // motion is a habit, not a tip
  if (roll && next.kind === 'pass' && !adjust.protect && roll() < 0.25 + q * 0.3)
    adjust.motion = true;
  return { call: next, adjust, tip };
}

/** How the defense answers the offense's look (personnel, formation and motion). */
export function defenseReact(
  call: Defense,
  look: OffLook,
  coach: number,
  s: Situation,
  roll: (() => number) | null,
): { call: Defense; adjust: DefAdjust; tip?: string } {
  const q = reads(coach),
    adjust: DefAdjust = {},
    options = checks(call);
  let next = call,
    tip: string | undefined;
  const spread = look.personnel === '10',
    // backs plus tight ends: three or more is heavy (12, 21, 22, 13 and the goal-line sets)
    heavy = Number(look.personnel[0]) + Number(look.personnel[1]) >= 3;
  if (spread && call.box >= 7) {
    const lighter = options
      .filter((x) => x.box < call.box)
      .sort((a, b) => a.box - b.box || b.shell - a.shell)[0];
    if (lighter && go(roll, 0.3 + q * 0.5)) {
      next = lighter;
      tip = 'Four receivers out wide. ' + lighter.name + ' covers them better.';
      if (!roll) return { call: next, adjust, tip };
    }
  }
  if (heavy && next.box <= 6 && go(roll, 0.3 + q * 0.5)) {
    adjust.walk = 1;
    tip ??= 'Heavy personnel. Walk a safety into the box.';
    if (!roll) return { call: next, adjust, tip };
  }
  if (s.down >= 3 && s.distance >= 7 && next.rush <= 4 && go(roll, 0.2 + q * 0.35)) {
    adjust.blitz = true;
    tip ??= 'Long yardage. Show blitz and drop out of it.';
    if (!roll) return { call: next, adjust, tip };
  }
  // disguises and slides are habits a staff has, not tips
  if (roll && roll() < 0.15 + q * 0.45) adjust.show = shellOf(next) === 2 ? 1 : 2;
  if (roll && !spread && roll() < 0.3 + q * 0.4) adjust.slide = 1;
  return { call: next, adjust, tip };
}

/** One line for a coach about the other side's look, with the change it suggests. */
export function tipFor(
  side: 'offense' | 'defense',
  callId: string,
  theirs: OffLook | DefLook,
  coach: number,
  s: Situation,
): Tip | null {
  if (side === 'offense') {
    const call = play(callId);
    if (!call) return null;
    const r = offenseReact(call, theirs as DefLook, coach, s, null);
    return r.tip
      ? { text: r.tip, ...(r.call !== call ? { call: r.call.id } : {}), adjust: r.adjust }
      : null;
  }
  const call = callOf(callId);
  if (!call) return null;
  const r = defenseReact(call, theirs as OffLook, coach, s, null);
  return r.tip
    ? { text: r.tip, ...(r.call !== call ? { call: r.call.id } : {}), adjust: r.adjust }
    : null;
}

// The playbook: every system's offensive plays and defensive calls built from the building
// blocks, plus the kicking units and the end-of-game plays.
import type { LiveCall, LivePlay, OffenseSpot } from '../live/football';
import { buildCall, FRONT, PRESSURE } from './defense';
import { FORMATION } from './formations';
import { build } from './offense';
import { PASS } from './passes';
import { RUN } from './runs';
import { SPECIAL_UNITS } from './special';
import { DEFENSE_SHEETS, OFFENSE_SHEETS, PRESSURE_SHARE } from './systems';

export { FORMATIONS, FORMATION } from './formations';
export { RUN_SCHEMES, RUN } from './runs';
export { PASS_CONCEPTS, PASS, PROTECTIONS, PROTECTION } from './passes';
export { FRONTS, FRONT, COVERAGES, COVERAGE, PRESSURES, PRESSURE, alignAgainst } from './defense';
export { SPECIAL_UNITS, SPECIAL } from './special';
export { ROUTES } from './routes';
export { OFFENSE_SHEETS, DEFENSE_SHEETS, SHORT_YARDAGE } from './systems';

/** Whether a concept id is a run (a scheme, maybe weak) or a pass, screen or run-pass option. */
/** How many formations a concept is drawn up in, against the count on the sheet. */
const SPREAD = 1.7;

export const isRun = (concept: string) => !!RUN[concept.replace(/-weak$/, '')];

function offense(): LivePlay[] {
  const plays = new Map<string, LivePlay>();
  for (const [system, sheet] of Object.entries(OFFENSE_SHEETS)) {
    const runs = sheet.calls.filter(([c]) => isRun(c)),
      passes = sheet.calls.filter(([c]) => !isRun(c));
    // each formation gets its share: a concept goes to the fitting formations used least so far
    const used = new Map<string, number>(sheet.formations.map((f) => [f, 0]));
    for (const group of [runs, passes]) {
      const built: [LivePlay, number][] = [];
      for (const [concept, weight, where = 4] of group) {
        if (!PASS[concept] && !isRun(concept)) throw Error('Unknown concept ' + concept);
        const list = Array.isArray(where) ? where : sheet.formations,
          fits = list
            .map((id) => {
              const f = FORMATION[id];
              if (!f) throw Error('Unknown formation ' + id);
              return build(f, concept);
            })
            .filter((p): p is LivePlay => !!p),
          made = Array.isArray(where)
            ? fits
            : fits
                .map((p, i) => ({ p, i, n: used.get(p.formation.id) ?? 0 }))
                .sort((a, b) => a.n - b.n || a.i - b.i)
                .slice(0, Math.round(where * SPREAD))
                .map((x) => x.p);
        for (const p of made) {
          used.set(p.formation.id, (used.get(p.formation.id) ?? 0) + 1);
          built.push([p, weight / made.length]);
        }
      }
      const total = built.reduce((n, [, w]) => n + w, 0);
      for (const [p, w] of built) {
        const play = plays.get(p.id) ?? p;
        play.systems[system] = (play.systems[system] ?? 0) + w / total;
        plays.set(p.id, play);
      }
    }
  }
  return [...plays.values(), ...endOfGame()];
}

/** Kneel and spike: every system's. */
function endOfGame(): LivePlay[] {
  const every = Object.fromEntries(Object.keys(OFFENSE_SHEETS).map((s) => [s, 0]));
  const make = (id: string, name: string, formation: string, qb: 'kneel' | 'spike'): LivePlay => {
    const f = FORMATION[formation],
      assignments: LivePlay['assignments'] = { QB: { do: qb } };
    for (const p of f.players)
      if (p.spot !== 'QB') assignments[p.spot as OffenseSpot] = { do: 'protect', rule: 'man' };
    return {
      id,
      name,
      call: name,
      side: 'offense',
      formation: f,
      assignments,
      concept: id,
      systems: { ...every },
    };
  };
  return [
    make('kneel', 'Kneel', 'victory', 'kneel'),
    make('spike', 'Spike', 'singleback-doubles', 'spike'),
  ];
}

function defense(): LiveCall[] {
  const calls = new Map<string, LiveCall>();
  for (const [system, sheet] of Object.entries(DEFENSE_SHEETS)) {
    const base: [LiveCall, number][] = [],
      pressure: [LiveCall, number][] = [],
      packages: [LiveCall, number][] = [];
    for (const [frontId, fw] of sheet.fronts) {
      const front = FRONT[frontId];
      if (!front) throw Error('Unknown front ' + frontId);
      if (front.only) {
        for (const c of front.only) {
          const call = buildCall(front, c);
          if (call) packages.push([call, fw]);
        }
        continue;
      }
      for (const [c, cw] of sheet.coverages) {
        const call = buildCall(front, c);
        if (call) base.push([call, fw * cw]);
      }
      for (const [p, pw] of sheet.pressures) {
        if (!PRESSURE[p]) throw Error('Unknown pressure ' + p);
        // a stunt rides on the coverage the staff plays most
        const call = buildCall(front, PRESSURE[p].coverage ?? sheet.coverages[0][0], p);
        if (call) pressure.push([call, fw * pw]);
      }
    }
    const add = (list: [LiveCall, number][], share: number) => {
      const total = list.reduce((n, [, w]) => n + w, 0);
      for (const [c, w] of list) {
        const call = calls.get(c.id) ?? c;
        call.systems[system] = (call.systems[system] ?? 0) + (share * w) / total;
        calls.set(c.id, call);
      }
    };
    add(base, 1 - PRESSURE_SHARE);
    add(pressure, PRESSURE_SHARE);
    add(packages, 1);
  }
  return [...calls.values()];
}

export const OFFENSE_PLAYS = offense();
export const DEFENSE_CALLS = defense();
export const UNITS = SPECIAL_UNITS;

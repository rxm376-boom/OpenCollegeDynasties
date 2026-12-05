// A team's overall, offense and defense ratings before its first game: what a player compares
// when picking a school. Football weighs its starters the way the season's strength does;
// basketball weighs its rotation by minutes. A universe file's own roster takes the place of the
// generated one.
import * as E from './engine';
import * as CAL from './calendar';
import * as HS from './hoops/season';
import * as HP from './hoops/players';
import * as HT from './hoops/types';
import * as UNI from './universe';

export type TeamRatings = { overall: number; offense: number; defense: number };

const OFFENSE = ['QB', 'RB', 'WR', 'TE', 'OL'],
  DEFENSE = ['DL', 'LB', 'CB', 'S'];

/** Each position's starters, weighted as the engine weighs them, over `players`. */
function footballUnits(players: { pos: string; ovr: number }[]): TeamRatings {
  const sorted = [...players].sort((a, b) => b.ovr - a.ovr),
    sum = (positions: string[]) => {
      let total = 0,
        weights = 0;
      for (const pos of positions) {
        const group = sorted.filter((p) => p.pos === pos);
        E.STARTER_WEIGHTS[pos].forEach((weight, i) => {
          total += (group[i]?.ovr ?? 20) * weight;
          weights += weight;
        });
      }
      return total / weights;
    };
  return {
    overall: Math.round(sum(Object.keys(E.STARTER_WEIGHTS))),
    offense: Math.round(sum(OFFENSE)),
    defense: Math.round(sum(DEFENSE)),
  };
}

const { R } = HT;
/** Basketball ratings that score, create and keep possessions, and those that stop them;
 * physical ratings and basketball IQ count half to each. */
const HOOPS_OFFENSE = [R.INS, R.DNK, R.PST, R.MID, R.THR, R.FT, R.PAS, R.HAN, R.ORB],
  HOOPS_DEFENSE = [R.DRB, R.PER, R.INT, R.STL, R.BLK],
  HOOPS_BOTH = [R.SPD, R.STR, R.VRT, R.STA, R.IQ];
/** A basketball rotation's overall, offense and defense, each player's weighted by his minutes
 * and in his position's terms. */
function hoopsUnits(players: HT.HPlayer[]): TeamRatings {
  let overall = 0,
    offense = 0,
    defense = 0;
  for (const { p, min } of HP.minutesFor(HP.rotation(players).slice(0, 10))) {
    const w = HP.POS_WEIGHTS[p.pos],
      part = (own: number[]) => {
        let v = 0,
          n = 0;
        for (const i of own) {
          v += w[i] * p.r[i];
          n += w[i];
        }
        for (const i of HOOPS_BOTH) {
          v += (w[i] / 2) * p.r[i];
          n += w[i] / 2;
        }
        return v / n;
      };
    overall += p.ovr * min;
    offense += part(HOOPS_OFFENSE) * min;
    defense += part(HOOPS_DEFENSE) * min;
  }
  return {
    overall: Math.round(overall / 200),
    offense: Math.round(offense / 200),
    defense: Math.round(defense / 200),
  };
}

const cache = new Map<string, TeamRatings>();

/** A school's opening ratings in one sport, from its base roster. */
export function teamRatings(sport: CAL.Sport, school: string): TeamRatings {
  const key = UNI.universeVersion() + ':' + sport + ':' + school;
  const known = cache.get(key);
  if (known) return known;
  let out: TeamRatings;
  if (sport === 'football') {
    out = footballUnits(
      E.baseFootballRoster(school).map((p) => ({ pos: p.position, ovr: p.ability })),
    );
  } else {
    out = hoopsUnits(HS.baseRoster(sport, school));
  }
  if (cache.size > 2000) cache.clear();
  cache.set(key, out);
  return out;
}

/** A group's ratings (a conference's): its members' averages. */
export function averageRatings(list: TeamRatings[]): TeamRatings {
  const avg = (k: keyof TeamRatings) =>
    Math.round(list.reduce((a, r) => a + r[k], 0) / Math.max(1, list.length));
  return { overall: avg('overall'), offense: avg('offense'), defense: avg('defense') };
}

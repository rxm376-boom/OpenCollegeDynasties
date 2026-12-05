// Basketball history beyond one line a season: the record book (single-season and career
// leaders), an archive of notable players who have left, and each program's history, combining
// the real tournament record since 2003 with the dynasty's own seasons and coaches.
import type { HAlum, HPlayer, HRecordBook, HSport, HSportState, HTenure } from './types';
import * as T from './types';
import { facts } from './data';

/** Record book categories: stat slots, plus rebounds and per-game scoring. */
export const REB = 100,
  PPG = 101;
export const RECORD_STATS: [number, string][] = [
  [T.PTS, 'Points'],
  [PPG, 'Points per game'],
  [REB, 'Rebounds'],
  [T.AST, 'Assists'],
  [T.STL, 'Steals'],
  [T.BLK, 'Blocks'],
  [T.TPM, 'Three-pointers'],
];
const KEEP = 10;
function value(line: number[], stat: number) {
  if (stat === REB) return line[T.ORB] + line[T.DRB];
  if (stat === PPG) return line[T.GP] >= 20 ? Math.round((line[T.PTS] / line[T.GP]) * 10) / 10 : 0;
  return line[stat];
}
function merge<X extends { stat: number; value: number }>(list: X[], add: X[]) {
  const out: X[] = [];
  for (const [stat] of RECORD_STATS)
    out.push(
      ...[...list, ...add]
        .filter((x) => x.stat === stat && x.value > 0)
        .sort((a, b) => b.value - a.value)
        .slice(0, KEEP),
    );
  return out;
}
const addLines = (a: number[] | undefined, b: number[]) => {
  const out = a ? [...a] : new Array(T.LINE_LENGTH).fill(0);
  for (let i = 0; i < T.LINE_LENGTH; i++) out[i] += b[i] ?? 0;
  return out;
};
export const careerLine = (p: HPlayer) => addLines(p.car, p.st);
const firstYear = (s: HSportState, p: HPlayer) =>
  s.year - Math.max(0, Math.round((p.car?.[T.GP] ?? 0) / 30));

/** Season's end: the year's leaders join the single-season list. */
export function seasonRecords(s: HSportState) {
  const book: HRecordBook = s.records ?? { season: [], career: [] },
    add: HRecordBook['season'] = [];
  for (const [stat] of RECORD_STATS) {
    const top = s.players
      .map((p) => ({ p, v: value(p.st, stat) }))
      .sort((a, b) => b.v - a.v)
      .slice(0, KEEP);
    for (const { p, v } of top)
      add.push({ stat, value: v, name: p.name, school: p.school, year: s.year });
  }
  book.season = merge(book.season, add);
  s.records = book;
}

/** Awards a player won, from the season records. */
function awardsOf(s: HSportState, id: string) {
  const out: string[] = [];
  for (const h of s.history) {
    for (const a of h.awards) if (a.pid === id) out.push(`${a.name} ${h.year}`);
    const aa = h.allAmerica.find((x) => x.pid === id);
    if (aa) out.push(`All-America (team ${aa.team}) ${h.year}`);
  }
  return out;
}
/** Players leaving the sport (or their school): career records, then the archive. */
export function farewell(
  s: HSportState,
  leaving: { p: HPlayer; why: HAlum['why'] }[],
  keepAll: (t: string) => boolean,
) {
  const book: HRecordBook = s.records ?? { season: [], career: [] },
    add: HRecordBook['career'] = [];
  const alumni: HAlum[] = [];
  for (const { p, why } of leaving) {
    const line = careerLine(p),
      years = `${firstYear(s, p)}–${s.year}`;
    if (why !== 'transfer')
      for (const [stat] of RECORD_STATS)
        add.push({ stat, value: value(line, stat), name: p.name, school: p.school, years });
    const awards = awardsOf(s, p.id);
    if (keepAll(p.school) || awards.length || line[T.PTS] >= 1500 || why === 'draft')
      alumni.push({
        id: p.id,
        name: p.name,
        pos: p.pos,
        school: p.school,
        years,
        line,
        awards,
        why,
      });
  }
  book.career = merge(book.career, add);
  s.records = book;
  s.alumni = [...(s.alumni || []), ...alumni].slice(-400);
}

/** A program's history: the real record since 2003, then the dynasty's seasons. */
export function programHistory(s: HSportState, school: string) {
  const f = facts(s.sport as HSport).teams[school],
    real = f
      ? { tradition: f[3], apps: f[4], wins: f[5], finalFours: f[6], titles: f[7] }
      : undefined;
  let apps = 0,
    wins = 0,
    finalFours = 0,
    titles = 0,
    w = 0,
    l = 0,
    confTitles = 0;
  for (const h of s.history) {
    const line = h.lines[school];
    if (!line) continue;
    w += line[0];
    l += line[1];
    if (line[4]) apps++;
    wins += line[5];
    if (h.finalFour.includes(school)) finalFours++;
    if (h.champion === school) titles++;
    if (Object.values(h.confChamps).some((c) => c.tourney === school)) confTitles++;
  }
  const prog = s.programs[school],
    c = prog?.coach,
    coaches: (HTenure & { current?: boolean })[] = [
      ...(prog?.coaches || []),
      ...(c
        ? [
            {
              name: c.name,
              school,
              from: c.since,
              to: s.year,
              w: c.sw ?? 0,
              l: c.sl ?? 0,
              t: c.st ?? 0,
              why: 'parted' as const,
              current: true,
            },
          ]
        : []),
    ];
  return {
    real,
    dynasty: { seasons: s.history.length, w, l, apps, wins, finalFours, titles, confTitles },
    coaches,
    alumni: (s.alumni || []).filter((a) => a.school === school).reverse(),
  };
}

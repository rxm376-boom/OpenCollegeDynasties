import type { Conference, World } from './engine';
import { gradeValue, grade, schoolFact } from './engine';
export const UNASSIGNED = '__unassigned';
export const CONFERENCE_COLORS = [
  '#234e42',
  '#244e79',
  '#894c38',
  '#655187',
  '#657937',
  '#9a6937',
  '#386c7e',
  '#823d5c',
  '#296b70',
  '#996719',
  '#5a6737',
  '#2d608a',
  '#784a59',
  '#305c57',
  '#865131',
  '#594878',
  '#447042',
  '#8d4646',
  '#316478',
  '#735626',
];
/** Presentation identity shared by the office, crest and alignment editor, including older saves. */
export type ConferenceIdentity = Pick<Conference, 'id' | 'name' | 'color' | 'logo'>;
export function conferenceColor(c: ConferenceIdentity) {
  if (c.color) return c.color;
  const slot = /^c?(\d+)$/.exec(c.id);
  const index = slot
    ? Number(slot[1])
    : Array.from(c.id || c.name).reduce((h, ch) => (31 * h + ch.charCodeAt(0)) >>> 0, 7);
  return CONFERENCE_COLORS[index % CONFERENCE_COLORS.length];
}
/** Basketball-only offices can represent a different conference from the football save's office. */
export function commissionerIdentity(w: World): ConferenceIdentity | undefined {
  if (!w.commissioner) return undefined;
  const hoops =
    w.commissioner.hoops &&
    w.hoops?.mbb?.conferences.find((c) => c.short === w.commissioner!.hoops);
  if (hoops) {
    const shared = w.conferences.find(
      (c) => c.id === hoops.football || c.name === hoops.short || c.name === hoops.name,
    );
    return shared ? { ...shared, name: hoops.name } : hoops;
  }
  return w.conferences.find((c) => c.id === w.commissioner!.conference);
}
export function conferenceStats(c: Conference) {
  const facts = c.teams.map(schoolFact),
    sum = (key: string) => {
      const values = facts
        .map((f) => (f as unknown as Record<string, unknown>)[key])
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      return {
        total: values.length ? values.reduce((n, v) => n + v, 0) : null,
        count: values.length,
      };
    };
  return {
    count: facts.length,
    states: [...new Set(facts.map((f) => f.state))].sort(),
    grade: facts.length
      ? grade(facts.reduce((n, f) => n + gradeValue(f.grade), 0) / facts.length)
      : '—',
    enrollment: sum('enrollment'),
    endowment: sum('endowment'),
    revenue: sum('athleticsRevenue'),
  };
}
export function moveSchool(
  cs: Conference[],
  school: string,
  destination: string,
  division?: string,
) {
  if (!schoolFact(school)) throw Error('Choose a school.');
  const target = cs.find((c) => c.id === destination);
  if (!target) throw Error('Choose a destination.');
  if (division && !target.groups?.some((g) => g.id === division))
    throw Error('Choose a destination division.');
  return cs.map((c) => {
    const teams = c.teams.filter((n) => n !== school);
    if (c.id === destination) teams.push(school);
    const groups = c.groups?.map((g) => ({ ...g, teams: g.teams.filter((n) => n !== school) }));
    if (c.id === destination && groups?.length) {
      const group =
        groups.find((g) => g.id === division) ||
        groups.slice().sort((a, b) => a.teams.length - b.teams.length)[0];
      group.teams.push(school);
    }
    return { ...c, teams, groups };
  });
}
export function stageUnassigned(cs: Conference[], schools: string[]) {
  let next = structuredClone(cs),
    free = next.find((c) => c.id === UNASSIGNED);
  if (!free) {
    free = { id: UNASSIGNED, name: 'Unassigned', tier: 'non-power', teams: [] };
    next.push(free);
  }
  for (const school of schools) next = moveSchool(next, school, UNASSIGNED);
  return next;
}

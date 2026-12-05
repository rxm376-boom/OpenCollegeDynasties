import competition, { type Picks } from './competition';
import type { ConferenceRule, ScheduleLock } from './schedule-rules';
import * as DM from './det-math';

/** A season as schedule edits see it (the engine's World['season']). */
type EGame = {
  id: string;
  home: string;
  away: string;
  week: number;
  kind: string;
  winner: string | null;
  pinned?: boolean;
  locked?: boolean;
  protectedWeek?: number;
};
type Playoff = {
  source?: string;
  rule?: string;
  seeds: string[];
  automatic?: string[];
  picks?: Picks;
};
type Change = { before: EGame; after: EGame };
type Entry = {
  label: string;
  previousEdited: boolean;
  at: string;
  changes: Change[];
  locksBefore: ScheduleLock[];
  rulesBefore: Record<string, ConferenceRule>;
  playoffBefore: Playoff | null;
  playoffAfter?: Playoff | null;
};
type ESeason = {
  games: EGame[];
  conferences: { id: string; name: string; tier?: string; teams: string[] }[];
  config: {
    weeks: number;
    year: number;
    baseYear: number;
    locks?: ScheduleLock[];
    conferenceRules?: Record<string, ConferenceRule>;
  };
  playoff?: Playoff | null;
  editHistory?: Entry[];
  manuallyEdited?: boolean;
};
type Season = { games: unknown[]; config: unknown; conferences: unknown[] };
export type EditOptions = {
  team?: string;
  opponent?: string;
  week?: number | string;
  venue?: string;
  pinned?: boolean;
};
export type EditPlan<T = Season> = { season: T; changes: Change[]; cleared: number; label: string };

const edits = ((S: typeof competition) => {
  'use strict';
  const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
  function validate(s: ESeason, reference?: ESeason) {
    const teams = new Set(s.conferences.flatMap((c) => c.teams)),
      slots = new Set<string>(),
      ids = new Set<string>(),
      counts: Record<string, number> = {},
      cc: Record<string, number> = {};
    for (const g of s.games) {
      if (
        !teams.has(g.home) ||
        !teams.has(g.away) ||
        g.home === g.away ||
        g.id !== S.pair(g.home, g.away) ||
        !Number.isInteger(g.week) ||
        g.week < 1 ||
        g.week > s.config.weeks ||
        ids.has(g.id)
      )
        throw Error('Invalid or repeated matchup.');
      ids.add(g.id);
      if (g.winner !== null && g.winner !== g.home && g.winner !== g.away)
        throw Error('Invalid winner.');
      for (const t of [g.home, g.away]) {
        const key = t + '|' + g.week;
        if (slots.has(key)) throw Error(t + ' would have two games in week ' + g.week + '.');
        slots.add(key);
        counts[t] = (counts[t] || 0) + 1;
        if (g.kind === 'conference') cc[t] = (cc[t] || 0) + 1;
      }
    }
    if (reference) {
      const a: Record<string, number> = {},
        b: Record<string, number> = {};
      for (const g of reference.games)
        for (const t of [g.home, g.away]) {
          a[t] = (a[t] || 0) + 1;
          if (g.kind === 'conference') b[t] = (b[t] || 0) + 1;
        }
      for (const t of teams)
        if ((counts[t] || 0) !== (a[t] || 0) || (cc[t] || 0) !== (b[t] || 0))
          throw Error('This edit would change a school’s total or conference game count.');
    }
    return true;
  }
  const fixedWeek = (s: ESeason, g: EGame) =>
    g.pinned ||
    g.protectedWeek ||
    (s.config.locks || []).some((l) => S.pair(l.home, l.away) === g.id && Number(l.week) > 0);
  function moveComponent(s: ESeason, index: number, target: number) {
    const g = s.games[index],
      original = g.week;
    if (target === original) return;
    const nodes = new Set([g.home, g.away]),
      indices = new Set([index]);
    let expanded = true;
    while (expanded) {
      expanded = false;
      s.games.forEach((x, i) => {
        if (
          (x.week === original || x.week === target) &&
          (nodes.has(x.home) || nodes.has(x.away)) &&
          !indices.has(i)
        ) {
          indices.add(i);
          nodes.add(x.home);
          nodes.add(x.away);
          expanded = true;
        }
      });
    }
    for (const i of indices)
      if (i !== index && fixedWeek(s, s.games[i]))
        throw Error(
          'Moving this game would also move the protected fixture ' +
            s.games[i].away +
            ' at ' +
            s.games[i].home +
            '. Choose a different week or unpin / unlock that fixture first.',
        );
    for (const i of indices) {
      const x = s.games[i];
      x.week = x.week === original ? target : original;
    }
  }
  function plan<T extends Season>(input: T, id: string, options: EditOptions = {}): EditPlan<T> {
    const season = input as unknown as ESeason;
    const original = season.games.findIndex((g) => g.id === id);
    if (original < 0) throw Error('Game not found.');
    const before = season.games[original],
      anchor = options.team || before.home;
    if (![before.home, before.away].includes(anchor)) throw Error('Choose a school in this game.');
    const oldOpponent = before.home === anchor ? before.away : before.home,
      opponent = options.opponent || oldOpponent,
      target = Number(options.week || before.week),
      host = options.venue === 'away' ? opponent : anchor;
    if (!Number.isInteger(target) || target < 1 || target > season.config.weeks)
      throw Error('Choose a week within this season.');
    const groups: Record<string, string> = Object.fromEntries(
      season.conferences.flatMap((c) => c.teams.map((t) => [t, c.id])),
    );
    if (!groups[opponent] || opponent === anchor)
      throw Error('Choose a different school from this season.');
    let next = copy(season),
      selected = next.games[original];
    if (opponent !== oldOpponent) {
      if (before.kind !== 'nonconference')
        throw Error('Conference opponents are fixed. You can edit their venue and week.');
      if (groups[anchor] === groups[opponent]) throw Error('Choose an out-of-conference opponent.');
      if (season.games.some((g) => g.id === S.pair(anchor, opponent)))
        throw Error('These schools already play each other this season.');
      const candidates = season.games
        .map((g, i) => ({ g, i }))
        .filter(
          ({ g, i }) =>
            i !== original &&
            g.kind === 'nonconference' &&
            !g.locked &&
            !g.pinned &&
            [g.home, g.away].includes(opponent),
        );
      let found: { trial: ESeason; cost: number } | null = null;
      for (const { g: other, i } of candidates) {
        const fourth = other.home === opponent ? other.away : other.home;
        if (
          new Set([anchor, oldOpponent, opponent, fourth]).size !== 4 ||
          groups[oldOpponent] === groups[fourth] ||
          season.games.some(
            (g, j) => j !== original && j !== i && g.id === S.pair(oldOpponent, fourth),
          )
        )
          continue;
        const rest = season.games.filter((_, j) => j !== original && j !== i),
          free = (t: string, w: number) =>
            !rest.some((g) => g.week === w && (g.home === t || g.away === t));
        if (!free(anchor, target) || !free(opponent, target)) continue;
        const choices = [
            ...new Set([
              other.week,
              before.week,
              ...Array.from({ length: season.config.weeks }, (_, i) => i + 1),
            ]),
          ],
          partnerWeek = choices.find((w) => free(oldOpponent, w) && free(fourth, w));
        if (!partnerWeek) continue;
        const trial = copy(season),
          newSelected: EGame = {
            ...before,
            id: S.pair(anchor, opponent),
            home: host,
            away: host === anchor ? opponent : anchor,
            week: target,
            winner: null,
          },
          partnerHome = other.home === fourth ? fourth : oldOpponent;
        trial.games[original] = newSelected;
        trial.games[i] = {
          ...other,
          id: S.pair(oldOpponent, fourth),
          home: partnerHome,
          away: partnerHome === fourth ? oldOpponent : fourth,
          week: partnerWeek,
          winner: null,
        };
        const cost = Number(partnerWeek !== other.week) * 10 + Math.abs(partnerWeek - other.week);
        if (!found || cost < found.cost) found = { trial, cost };
      }
      if (!found)
        throw Error(
          'No conflict-free two-game swap is available for that opponent in week ' +
            target +
            '. Try another week or opponent. Existing protected games and every school’s game count are preserved.',
        );
      next = found.trial;
      selected = next.games[original];
    } else {
      moveComponent(next, original, target);
      selected = next.games[original];
      selected.home = host;
      selected.away = host === anchor ? opponent : anchor;
    }
    if (options.pinned !== undefined) {
      if (options.pinned) selected.pinned = true;
      else delete selected.pinned;
    }
    const changes = next.games
      .map((g, i) => ({ before: season.games[i], after: g }))
      .filter((x) => JSON.stringify(x.before) !== JSON.stringify(x.after))
      .map(copy);
    if (!changes.length) throw Error('No changes selected.');
    // Regeneration constraints follow explicit edits to the chosen locked OOC game.
    next.config.locks = (next.config.locks || []).map((l) =>
      S.pair(l.home, l.away) === before.id
        ? { ...l, home: selected.home, away: selected.away, week: l.week ? selected.week : 0 }
        : l,
    );
    if (selected.protectedWeek) selected.protectedWeek = selected.week;
    for (const r of Object.values(next.config.conferenceRules || {}))
      for (const rivalry of r.protected || [])
        if (S.pair(rivalry.a, rivalry.b) === before.id) {
          if (rivalry.week) rivalry.week = selected.week;
          if (before.home !== selected.home) {
            const mirror = (((next.config.year - next.config.baseYear) % 2) + 2) % 2;
            rivalry.firstHome = mirror ? selected.away : selected.home;
          }
        }
    for (const change of changes)
      change.after = copy(next.games.find((g) => g.id === change.after.id)!);
    validate(next, season);
    return {
      season: next as unknown as T,
      changes,
      cleared: changes.filter((c) => c.before.winner && c.before.id !== c.after.id).length,
      label: anchor + ' · week ' + before.week + ' schedule edit',
    };
  }
  function link(s: ESeason) {
    if (s.playoff?.source === 'standings') {
      const f = S.selectField(s, s.playoff.rule);
      Object.assign(s.playoff, f);
      s.playoff.picks = S.bracket(f.seeds, s.playoff.picks || {}).picks;
    }
  }
  function apply<T extends Season>(original: T, p: EditPlan<T>): T {
    const s = original as unknown as ESeason,
      planned = p.season as unknown as ESeason;
    validate(planned, s);
    const next = copy(planned),
      entry: Entry = {
        label: p.label,
        previousEdited: !!s.manuallyEdited,
        at: new Date().toISOString(),
        changes: p.changes,
        locksBefore: copy(s.config.locks || []),
        rulesBefore: copy(s.config.conferenceRules || {}),
        playoffBefore: copy(s.playoff || null),
      };
    link(next);
    entry.playoffAfter = copy(next.playoff || null);
    next.editHistory = [...(s.editHistory || []), entry].slice(-10);
    next.manuallyEdited = true;
    next.games.sort((a, b) => a.week - b.week || DM.byText(a.home, b.home));
    return next as unknown as T;
  }
  function undo<T extends Season>(original: T): T {
    const s = original as unknown as ESeason;
    const history = s.editHistory || [],
      entry = history[history.length - 1];
    if (!entry) throw Error('No schedule edit to undo.');
    const next = copy(s);
    for (const c of entry.changes) {
      const i = next.games.findIndex((g) => g.id === c.after.id);
      if (i < 0 || next.games[i].week !== c.after.week || next.games[i].home !== c.after.home)
        throw Error('The schedule changed after this edit. Restore a saved version instead.');
      const winner = next.games[i].winner;
      next.games[i] = copy(c.before);
      if (c.before.id === c.after.id) next.games[i].winner = winner;
    }
    next.config.locks = copy(entry.locksBefore);
    if (entry.rulesBefore) next.config.conferenceRules = copy(entry.rulesBefore);
    if (JSON.stringify(s.playoff || null) === JSON.stringify(entry.playoffAfter))
      next.playoff = copy(entry.playoffBefore);
    else link(next);
    next.editHistory = history.slice(0, -1);
    next.manuallyEdited = !!entry.previousEdited;
    next.games.sort((a, b) => a.week - b.week || DM.byText(a.home, b.home));
    validate(next, s);
    return next as unknown as T;
  }
  function compare(a: ESeason, b: ESeason) {
    const mapA = new Map(a.games.map((g) => [g.id, g] as const)),
      mapB = new Map(b.games.map((g) => [g.id, g]));
    const added = b.games.filter((g) => !mapA.has(g.id)),
      removed = a.games.filter((g) => !mapB.has(g.id)),
      changed = b.games.filter(
        (g) =>
          mapA.has(g.id) &&
          JSON.stringify([g.week, g.home, g.winner]) !==
            JSON.stringify([mapA.get(g.id)!.week, mapA.get(g.id)!.home, mapA.get(g.id)!.winner]),
      );
    return {
      added,
      removed,
      changed,
      venue: changed.filter((g) => mapA.get(g.id)!.home !== g.home).length,
      weeks: changed.filter((g) => mapA.get(g.id)!.week !== g.week).length,
      results: changed.filter((g) => mapA.get(g.id)!.winner !== g.winner).length,
    };
  }
  return { validate, plan, apply, undo, compare };
})(competition);
export default edits;

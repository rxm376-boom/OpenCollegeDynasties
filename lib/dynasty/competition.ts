// Adapted from the existing tested competition engine; shared rules are retained.
import type { ConferenceRule, ScheduleLock } from './schedule-rules';
import * as DM from './det-math';
import { BASE_YEAR } from './universe';

type Conf = { id: string; name: string; tier?: string; teams: string[] };
export type ScheduleConfig = {
  year: number;
  baseYear: number;
  seed: string;
  games: number;
  conferenceGames: number;
  weeks: number;
  locks: ScheduleLock[];
  conferenceRules: Record<string, ConferenceRule>;
};
/** A matchup before it has a week and a host. */
type Edge = {
  a: string;
  b: string;
  kind?: string;
  locked?: boolean;
  fixedHost?: boolean;
  preferredHome?: string;
  fixedWeek?: number;
  venue?: string;
  guarantee?: boolean;
  protected?: boolean;
  groupGame?: string;
  firstHome?: string;
};
export type Fixture = {
  id: string;
  home: string;
  away: string;
  week: number;
  kind: string;
  locked: boolean;
  protected: boolean;
  groupGame: string;
  protectedWeek: number;
  neutral?: boolean;
  winner: string | null;
};
type SeasonGames = {
  games: { home: string; away: string; winner: string | null; kind: string }[];
  conferences: Conf[];
};
export type StandingRow = {
  team: string;
  conference: string;
  confId: string;
  tier?: string;
  w: number;
  l: number;
  cw: number;
  cl: number;
  played: number;
  scheduled: number;
  home: number;
  away: number;
  opponents: string[];
  pct: number;
  cpct: number;
  sos: number;
};
export type Picks = Record<string, { winner: string; pair: string }>;
export type BracketGame = {
  id: string;
  a: string | null;
  b: string | null;
  bye: boolean;
  winner: string | null;
  pair: string;
  sourceA: string;
  sourceB: string;
};
type Random = () => number;

const competition = (() => {
  'use strict';
  // Schedule building asks for the same pair keys many thousands of times.
  const pairKeys = new Map<string, Map<string, string>>();
  const pair = (a: string, b: string) => {
    let row = pairKeys.get(a);
    if (!row) pairKeys.set(a, (row = new Map()));
    let key = row.get(b);
    if (key === undefined) row.set(b, (key = [a, b].sort().join('|')));
    return key;
  };
  function hash(s: unknown) {
    let h = 2166136261;
    for (const c of String(s)) {
      h ^= c.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function rng(seed: unknown) {
    let a = hash(seed);
    return () => {
      a += 0x6d2b79f5;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle<T>(a: T[], r: Random) {
    a = [...a];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  const signature = (confs: Conf[]) =>
    JSON.stringify(
      confs
        .map((c) => ({ id: c.id, name: c.name, tier: c.tier, teams: [...c.teams].sort() }))
        .sort((a, b) => DM.byText(a.id, b.id)),
    );
  /** Pairs every school in the list (all but one when the count is odd) with allowed partners,
   * or null when no such pairing exists. */
  function matchUp(
    list: string[],
    ok: (a: string, b: string) => boolean,
  ): [string, string][] | null {
    const spare = list.length % 2;
    function go(rest: string[], skipped: number): [string, string][] | null {
      if (!rest.length) return [];
      const [a, ...others] = rest;
      for (let i = 0; i < others.length; i++)
        if (ok(a, others[i])) {
          const tail = go(
            others.filter((_, j) => j !== i),
            skipped,
          );
          if (tail) return [[a, others[i]], ...tail];
        }
      return skipped < spare ? go(others, skipped + 1) : null;
    }
    return go(list, 0);
  }
  function rounds(teams: string[]) {
    let a: (string | null)[] = [...teams];
    if (a.length % 2) a.push(null);
    const result: [string, string][][] = [];
    for (let i = 0; i < a.length - 1; i++) {
      const r: [string, string][] = [];
      for (let j = 0; j < a.length / 2; j++)
        if (a[j] && a[a.length - 1 - j]) r.push([a[j]!, a[a.length - 1 - j]!]);
      result.push(r);
      a = [a[0], a[a.length - 1], ...a.slice(1, -1)];
    }
    return result;
  }
  /**
   * Back-to-back open weeks a schedule gives the schools that have room to avoid them: a school
   * with no more open weeks than games can always space them out.
   */
  function doubleByes(colors: number[], edges: Edge[], teams: string[], weeks: number) {
    const busy: Record<string, boolean[]> = Object.fromEntries(
      teams.map((t) => [t, Array(weeks).fill(false)]),
    );
    colors.forEach((c, i) => {
      busy[edges[i].a][c] = true;
      busy[edges[i].b][c] = true;
    });
    let n = 0;
    for (const t of teams) {
      const open = busy[t].filter((x) => !x).length;
      if (!open || open > weeks - open) continue;
      for (let c = 1; c < weeks; c++) if (!busy[t][c] && !busy[t][c - 1]) n++;
    }
    return n;
  }
  /**
   * Breaks up back-to-back open weeks: a school's game moves into one of the two open weeks when
   * its opponent is free that week, and the move leaves neither school with a new pair.
   */
  function spreadByes(colors: number[], edges: Edge[], teams: string[], weeks: number) {
    const slots: Record<string, number[]> = Object.fromEntries(
      teams.map((t) => [t, Array(weeks).fill(-1)]),
    );
    colors.forEach((c, i) => {
      slots[edges[i].a][c] = i;
      slots[edges[i].b][c] = i;
    });
    const open = (t: string, c: number) => c >= 0 && c < weeks && slots[t][c] < 0,
      roomy = (t: string) => {
        const n = slots[t].filter((v) => v < 0).length;
        return n > 0 && n <= weeks - n;
      },
      // a school that can space its open weeks sits out d next to another open week
      pairs = (t: string, d: number) =>
        roomy(t) && open(t, d) && (open(t, d - 1) || open(t, d + 1)),
      place = (i: number, from: number, to: number) => {
        const { a, b } = edges[i];
        slots[a][from] = slots[b][from] = -1;
        slots[a][to] = slots[b][to] = i;
        colors[i] = to;
      };
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const t of teams) {
        for (let c = 1; c < weeks; c++) {
          if (!roomy(t) || !open(t, c) || !open(t, c - 1)) continue;
          search: for (const target of [c, c - 1])
            for (let d = 0; d < weeks; d++) {
              const i = slots[t][d];
              if (i < 0 || edges[i].fixedWeek) continue;
              const u = edges[i].a === t ? edges[i].b : edges[i].a;
              if (!open(u, target)) continue;
              place(i, d, target);
              // keep the move only when it leaves neither school a new pair of open weeks
              if (!pairs(t, d) && !pairs(u, d) && !(open(t, c) && open(t, c - 1))) {
                moved = true;
                break search;
              }
              place(i, target, d);
            }
        }
      }
      if (!moved) break;
    }
    return colors;
  }
  /** Spreads the games over the weeks, preferring a schedule with no back-to-back open weeks. */
  function edgeColor(edges: Edge[], teams: string[], weeks: number, random: Random) {
    let best: number[] | null = null,
      bestScore = Infinity;
    for (let tries = 0; tries < 12 && bestScore > 0; tries++) {
      const colors = colorOnce(edges, teams, weeks, random);
      if (!colors) break;
      const score = doubleByes(colors, edges, teams, weeks);
      if (score < bestScore) {
        best = colors;
        bestScore = score;
      }
    }
    if (best) return spreadByes(best, edges, teams, weeks).map((c) => c + 1);
    throw Error(
      'Could not fit these matchups into the selected weeks. Increase the season weeks or reduce locked games.',
    );
  }
  function colorOnce(edges: Edge[], teams: string[], weeks: number, random: Random) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const slots: Record<string, number[]> = Object.fromEntries(
          teams.map((t) => [t, Array(weeks).fill(-1)]),
        ),
        colors: number[] = Array(edges.length).fill(-1);
      let ok = true;
      const fixed = edges.map((e, i) => (e.fixedWeek ? i : -1)).filter((i) => i >= 0);
      const put = (i: number, c: number) => {
        const e = edges[i];
        colors[i] = c;
        slots[e.a][c] = i;
        slots[e.b][c] = i;
      };
      for (const i of fixed) {
        const e = edges[i],
          c = e.fixedWeek! - 1;
        if (slots[e.a][c] >= 0 || slots[e.b][c] >= 0) {
          ok = false;
          break;
        }
        put(i, c);
      }
      if (!ok) throw Error('A school has two locked games in the same week.');
      const pending = shuffle(
        edges.map((_, i) => i).filter((i) => !edges[i].fixedWeek),
        random,
      );
      for (const i of pending) {
        const { a, b } = edges[i],
          fa = shuffle(
            slots[a].map((v, c) => (v < 0 ? c : -1)).filter((c) => c >= 0),
            random,
          ),
          fb = shuffle(
            slots[b].map((v, c) => (v < 0 ? c : -1)).filter((c) => c >= 0),
            random,
          );
        let color = fa.find((c) => slots[b][c] < 0);
        if (color === undefined) {
          outer: for (const ca of fa)
            for (const cb of fb) {
              let node = a,
                next = cb,
                blocked = false;
              const path: number[] = [],
                visited = new Set([a]);
              while (slots[node][next] >= 0) {
                const ei = slots[node][next];
                if (edges[ei].fixedWeek) {
                  blocked = true;
                  break;
                }
                path.push(ei);
                node = edges[ei].a === node ? edges[ei].b : edges[ei].a;
                if (visited.has(node)) break;
                visited.add(node);
                next = next === ca ? cb : ca;
              }
              if (blocked || visited.has(b)) continue;
              for (const ei of path) {
                const e = edges[ei],
                  c = colors[ei];
                slots[e.a][c] = -1;
                slots[e.b][c] = -1;
              }
              for (const ei of path) put(ei, colors[ei] === ca ? cb : ca);
              color = cb;
              break outer;
            }
        }
        if (color === undefined) {
          ok = false;
          break;
        }
        put(i, color);
      }
      if (ok) return colors;
    }
    return null;
  }
  /**
   * Picks a host for every game so each school's conference home and away games differ by at
   * most one, then evens out each school's full home/away count with the nonconference games.
   * Locked and fixed-host games keep their host. Starting hosts are reshuffled by reversing a
   * chain of games (A hosts B, B hosts C becomes B hosts A, C hosts B), which moves one home game
   * from the first school to the last and leaves everyone between unchanged.
   */
  function orientHosts(edges: Edge[], teams: string[], seed: string) {
    const hosts = edges.map((e) => (e.locked || e.fixedHost ? e.preferredHome! : '')),
      home: Record<string, number> = Object.fromEntries(teams.map((t) => [t, 0])),
      other = (i: number, t: string) => (edges[i].a === t ? edges[i].b : edges[i].a);
    function linksOf(free: number[]) {
      const links: Record<string, number[]> = Object.fromEntries(teams.map((t) => [t, []]));
      for (const i of free) for (const t of [edges[i].a, edges[i].b]) links[t].push(i);
      return links;
    }
    // over: t hands one home game along games it hosts; under: t takes one back along games it
    // visits. The chain ends at the first school `fits` accepts.
    function move(
      links: Record<string, number[]>,
      t: string,
      over: boolean,
      fits: (x: string) => boolean,
    ) {
      const via = new Map<string, number>([[t, -1]]),
        queue = [t];
      for (let k = 0; k < queue.length; k++) {
        const x = queue[k];
        if (x !== t && fits(x)) {
          for (let y = x; y !== t; ) {
            const i = via.get(y)!,
              back = other(i, y);
            hosts[i] = over ? y : back;
            y = back;
          }
          home[t] += over ? -1 : 1;
          home[x] += over ? 1 : -1;
          return true;
        }
        for (const i of links[x]) {
          const y = other(i, x);
          if (!via.has(y) && (hosts[i] === x) === over) {
            via.set(y, i);
            queue.push(y);
          }
        }
      }
      return false;
    }
    /** Moves free games' hosts until every school is within [lo, hi], or no chain is left. */
    function balance(free: number[], lo: Record<string, number>, hi: Record<string, number>) {
      const links = linksOf(free);
      for (let progress = true; progress; ) {
        progress = false;
        for (const t of teams) {
          while (home[t] > hi[t] && move(links, t, true, (x) => home[x] < hi[x])) progress = true;
          while (home[t] < lo[t] && move(links, t, false, (x) => home[x] > lo[x])) progress = true;
        }
      }
      return teams.every((t) => home[t] >= lo[t] && home[t] <= hi[t]);
    }
    /**
     * When exact balance can't be had (FCS schools visit FBS schools for guarantee games, so the
     * FCS side as a whole hosts fewer), spread the shortfall: no school keeps two more extra home
     * games than one it could pass a game to.
     */
    function level(free: number[], target: Record<string, number>) {
      const links = linksOf(free),
        off = (x: string) => home[x] - target[x];
      for (let progress = true; progress; ) {
        progress = false;
        for (const t of teams)
          while (move(links, t, true, (x) => off(x) <= off(t) - 2)) progress = true;
      }
    }
    const bounds = (
      games: Record<string, number>,
    ): [Record<string, number>, Record<string, number>] => [
      Object.fromEntries(teams.map((t) => [t, Math.floor(games[t] / 2)])),
      Object.fromEntries(teams.map((t) => [t, Math.ceil(games[t] / 2)])),
    ];
    const free = (kind: (e: Edge) => boolean) =>
        edges.map((e, i) => (hosts[i] || !kind(e) ? -1 : i)).filter((i) => i >= 0),
      tally = (kind: (e: Edge) => boolean) => {
        const n: Record<string, number> = Object.fromEntries(teams.map((t) => [t, 0]));
        for (const e of edges) if (kind(e)) for (const t of [e.a, e.b]) n[t]++;
        return n;
      },
      start = (i: number) =>
        (hosts[i] = hash(pair(edges[i].a, edges[i].b) + seed) % 2 ? edges[i].a : edges[i].b);
    const isConf = (e: Edge) => e.kind === 'conference',
      confFree = free(isConf),
      otherFree = free((e) => !isConf(e));
    for (const [i, h] of hosts.entries()) if (h && isConf(edges[i])) home[h]++;
    confFree.forEach(start);
    for (const i of confFree) home[hosts[i]]++;
    balance(confFree, ...bounds(tally(isConf)));
    // Guarantee games and fixed-venue locks keep their host in the return year while every other
    // game swaps, so only the swapping games are evened out: each school is then balanced (to
    // within its odd game) in both years.
    const swaps = (e: Edge) => !e.guarantee && (!e.locked || e.venue === 'alternate');
    for (const [i, h] of hosts.entries()) if (h && !isConf(edges[i]) && swaps(edges[i])) home[h]++;
    otherFree.forEach(start);
    for (const i of otherFree) home[hosts[i]]++;
    const [lo, hi] = bounds(tally(swaps)),
      exact = balance(otherFree, lo, hi);
    if (!exact) level(otherFree, lo);
    return { hosts, exact };
  }
  function annualHosts(edges: Edge[], teams: string[], seed: string) {
    // Euler orientation balances the annual home games before the remaining schedule is oriented.
    const order = shuffle([...edges.keys()], rng(seed)),
      adj: Record<string, number[]> = Object.fromEntries(teams.map((t) => [t, []])),
      links = edges.map((e) => [e.a, e.b]);
    for (const i of order) for (const t of links[i]) adj[t].push(i);
    const odd = teams.filter((t) => adj[t].length % 2);
    for (let j = 0; j < odd.length; j += 2) {
      const i = links.length;
      links.push([odd[j], odd[j + 1]]);
      adj[odd[j]].push(i);
      adj[odd[j + 1]].push(i);
    }
    const used = new Set<number>(),
      hosts: Record<string, string> = {};
    for (const start of teams) {
      const stack = [start];
      while (stack.length) {
        const t = stack[stack.length - 1];
        while (adj[t].length && used.has(adj[t][adj[t].length - 1])) adj[t].pop();
        if (!adj[t].length) {
          stack.pop();
          continue;
        }
        const i = adj[t].pop()!;
        used.add(i);
        const [a, b] = links[i],
          other = a === t ? b : a;
        if (i < edges.length) hosts[pair(a, b)] = t;
        stack.push(other);
      }
    }
    return hosts;
  }
  function validateConferenceRule(
    c: Conf,
    rule: ConferenceRule | undefined,
    cfg: { games: number; weeks: number },
  ) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule))
      throw Error(c.name + ': invalid conference rule.');
    const n = c.teams.length;
    if (!Number.isInteger(rule.games) || rule.games < 0 || rule.games > Math.min(cfg.games, n - 1))
      throw Error(c.name + ': conference games must be 0–' + Math.min(cfg.games, n - 1) + '.');
    if (!['none', 'divisions', 'pods'].includes(rule.structure))
      throw Error(c.name + ': choose flat, divisions, or pods.');
    if (!Array.isArray(rule.protected) || rule.protected.length > (n * (n - 1)) / 2)
      throw Error(c.name + ': invalid rivalries.');
    const rivals = new Set<string>(),
      rivalWeeks = new Set<string>();
    for (const r of rule.protected) {
      if (
        !r ||
        !c.teams.includes(r.a) ||
        !c.teams.includes(r.b) ||
        r.a === r.b ||
        rivals.has(pair(r.a, r.b))
      )
        throw Error(c.name + ': choose two different member schools for each unique rivalry.');
      rivals.add(pair(r.a, r.b));
      if (!Number.isInteger(r.week) || r.week < 0 || r.week > cfg.weeks)
        throw Error(c.name + ': a rivalry week is outside the season.');
      if (r.week)
        for (const t of [r.a, r.b]) {
          const slot = t + '|' + r.week;
          if (rivalWeeks.has(slot))
            throw Error(c.name + ': ' + t + ' has two protected games in week ' + r.week + '.');
          rivalWeeks.add(slot);
        }
      if (r.firstHome && ![r.a, r.b].includes(r.firstHome))
        throw Error(c.name + ': invalid rivalry home school.');
    }
    if (rule.structure !== 'none') {
      if (!Array.isArray(rule.groups) || rule.groups.length < 2 || rule.groups.length > 8)
        throw Error(c.name + ': create 2–8 groups.');
      const assigned = new Set<string>(),
        ids = new Set<string>(),
        names = new Set<string>();
      for (const g of rule.groups) {
        if (
          !g ||
          typeof g.id !== 'string' ||
          !g.id ||
          g.id.length > 80 ||
          ids.has(g.id) ||
          typeof g.name !== 'string' ||
          !g.name.trim() ||
          g.name.length > 80 ||
          names.has(g.name.trim().toLowerCase()) ||
          !Array.isArray(g.teams) ||
          !g.teams.length
        )
          throw Error(c.name + ': groups need unique names and at least one school each.');
        ids.add(g.id);
        names.add(g.name.trim().toLowerCase());
        for (const t of g.teams) {
          if (!c.teams.includes(t) || assigned.has(t))
            throw Error(c.name + ': assign each school to exactly one group.');
          assigned.add(t);
        }
      }
      if (assigned.size !== n) throw Error(c.name + ': every member must belong to a group.');
    }
  }
  function conferenceMatchups(c: Conf, cfg: ScheduleConfig) {
    const rule = cfg.conferenceRules[c.id];
    validateConferenceRule(c, rule, cfg);
    if (!rule) return { edges: [], notes: [], targets: {} };
    const n = c.teams.length,
      k = rule.games,
      block = Math.floor((cfg.year - cfg.baseYear) / 2),
      order = shuffle([...c.teams].sort(), rng(cfg.seed + '|' + c.id)),
      mandatory = new Map<string, Edge>(),
      notes: string[] = [];
    function requirePair(a: string, b: string, extra: Partial<Edge> = {}) {
      const id = pair(a, b);
      mandatory.set(id, { ...(mandatory.get(id) || { a, b }), ...extra });
    }
    if (rule.structure !== 'none' && rule.playGroupAnnually !== false)
      for (const group of rule.groups)
        for (let i = 0; i < group.teams.length; i++)
          for (let j = i + 1; j < group.teams.length; j++)
            requirePair(group.teams[i], group.teams[j], { groupGame: rule.structure });
    for (const r of rule.protected)
      requirePair(r.a, r.b, {
        protected: true,
        fixedWeek: r.week || 0,
        firstHome: r.firstHome || '',
      });
    const required = [...mandatory.values()],
      annual = annualHosts(required, order, cfg.seed + '|annual|' + c.id);
    for (const e of required) {
      const base = e.firstHome || annual[pair(e.a, e.b)];
      e.preferredHome = base;
      e.fixedHost = true;
    }
    const targets: Record<string, number> = Object.fromEntries(order.map((t) => [t, k]));
    const requiredCount: Record<string, number> = Object.fromEntries(
      order.map((t) => [t, required.filter((e) => e.a === t || e.b === t).length]),
    );
    for (const t of order)
      if (requiredCount[t] > k)
        throw Error(
          c.name +
            ': ' +
            t +
            ' has ' +
            requiredCount[t] +
            ' annual group / rival opponents but only ' +
            k +
            ' conference games. Increase its conference target or change the annual guarantees.',
        );
    if ((n * k) % 2) {
      const candidates = order.filter((t) => requiredCount[t] < k);
      if (!candidates.length)
        throw Error(
          c.name +
            ': odd membership and an odd game target cannot be paired with these annual guarantees.',
        );
      const short =
        candidates[((block % candidates.length) + candidates.length) % candidates.length];
      targets[short] = k - 1;
      notes.push(
        c.name +
          ': ' +
          short +
          ' plays ' +
          (k - 1) +
          ' conference games; the other schools play ' +
          k +
          '. The short schedule rotates by two-year block.',
      );
    }
    // Balanced division quotas have a simple, useful feasibility test before graph search.
    if (rule.structure !== 'none' && rule.playGroupAnnually !== false && rule.groups.length === 2) {
      const cross = rule.groups.map((g) =>
        g.teams.reduce((sum, t) => sum + targets[t] - (g.teams.length - 1), 0),
      );
      if (cross[0] !== cross[1])
        throw Error(
          c.name +
            ': these unequal groups and game targets require different numbers of cross-group games (' +
            cross[0] +
            ' vs ' +
            cross[1] +
            '). Use balanced groups, a different target, or disable the annual group guarantee.',
        );
    }
    const rr = rounds(order),
      rank = new Map<string, number>();
    rr.forEach((es, i) => es.forEach(([a, b]) => rank.set(pair(a, b), i)));
    const start = rr.length ? (((block * k) % rr.length) + rr.length) % rr.length : 0,
      random = rng(cfg.seed + '|rules|' + c.id + '|' + block);
    let chosen: Edge[] | null = null;
    for (let attempt = 0; attempt < 400; attempt++) {
      const es = required.map((e) => ({ ...e })),
        seen = new Set(mandatory.keys()),
        degree: Record<string, number> = Object.fromEntries(
          order.map((t) => [t, requiredCount[t]]),
        );
      let failed = false;
      while (true) {
        const left = order.filter((t) => degree[t] < targets[t]);
        if (!left.length) {
          chosen = es;
          break;
        }
        const options = (t: string) => left.filter((u) => u !== t && !seen.has(pair(t, u)));
        const nodes = shuffle(left, random)
          .map((t) => ({ t, choices: options(t) }))
          .sort(
            (a, b) =>
              a.choices.length -
                (targets[a.t] - degree[a.t]) -
                (b.choices.length - (targets[b.t] - degree[b.t])) ||
              targets[b.t] - degree[b.t] - (targets[a.t] - degree[a.t]),
          );
        const { t, choices } = nodes[0];
        if (choices.length < targets[t] - degree[t]) {
          failed = true;
          break;
        }
        const candidates = shuffle(choices, random).sort(
          (a, b) =>
            targets[b] - degree[b] - (targets[a] - degree[a]) ||
            ((rank.get(pair(t, a))! - start + rr.length) % rr.length) -
              ((rank.get(pair(t, b))! - start + rr.length) % rr.length),
        );
        const u =
          attempt < 20
            ? candidates[0]
            : candidates[Math.floor(random() * Math.min(3, candidates.length))];
        seen.add(pair(t, u));
        degree[t]++;
        degree[u]++;
        es.push({ a: t, b: u });
      }
      if (chosen) break;
      if (!failed) break;
    }
    if (!chosen)
      throw Error(
        c.name +
          ': could not construct a conference schedule with these targets, groups, and rivals. Reduce annual guarantees, balance the groups, adjust the target, or try another seed.',
      );
    notes.push(
      c.name +
        ': ' +
        k +
        '-game target · ' +
        rule.protected.length +
        ' protected rivalries' +
        (rule.structure !== 'none' ? ' · ' + rule.groups.length + ' ' + rule.structure : ''),
    );
    return { edges: chosen, notes, targets };
  }

  function generate<C extends Conf>(conferences: C[], options: Partial<ScheduleConfig> = {}) {
    const cfg: ScheduleConfig = {
      year: BASE_YEAR,
      baseYear: BASE_YEAR,
      seed: 'college-football',
      games: 12,
      conferenceGames: 8,
      weeks: 14,
      locks: [],
      conferenceRules: {},
      ...options,
    };
    for (const [k, lo, hi] of [
      ['year', 1900, 2200],
      ['baseYear', 1900, 2200],
      ['games', 1, 16],
      ['conferenceGames', 0, 15],
      ['weeks', 1, 24],
    ] as const)
      if (!Number.isInteger(cfg[k]) || cfg[k] < lo || cfg[k] > hi)
        throw Error('Invalid ' + k + '.');
    if (cfg.games > cfg.weeks) throw Error('Season weeks must be at least the games per school.');
    if (cfg.conferenceGames > cfg.games) throw Error('Conference games cannot exceed total games.');
    const confs = conferences.filter((c) => c.teams.length),
      teams = confs.flatMap((c) => c.teams).sort(),
      homes: Record<string, string> = Object.fromEntries(
        confs.flatMap((c) => c.teams.map((t) => [t, c.id])),
      );
    if (new Set(teams).size !== teams.length)
      throw Error('A school is assigned to more than one conference.');
    if (teams.length < cfg.games + 1)
      throw Error(
        'At least ' + (cfg.games + 1) + ' assigned schools are needed for unique opponents.',
      );
    const delta = cfg.year - cfg.baseYear,
      block = Math.floor(delta / 2),
      mirror = ((delta % 2) + 2) % 2,
      random = rng(cfg.seed + '|' + block),
      edges: Edge[] = [],
      seen = new Set<string>(),
      counts: Record<string, number> = Object.fromEntries(teams.map((t) => [t, 0])),
      notes: string[] = [];
    // FBS vs FCS: most FBS schools buy one home game against an FCS school each season (a
    // guarantee game), and an FCS school plays at most two. The FBS school hosts.
    const fcsTeams = new Set(confs.filter((c) => c.tier === 'fcs').flatMap((c) => c.teams)),
      crossLevel = (a: string, b: string) => fcsTeams.has(a) !== fcsTeams.has(b),
      crossCap: Record<string, number> = Object.fromEntries(
        teams.map((t) => [
          t,
          fcsTeams.has(t) ? 2 : rng(cfg.seed + '|fcs|' + cfg.year + '|' + t)() < 0.88 ? 1 : 0,
        ]),
      ),
      cross: Record<string, number> = Object.fromEntries(teams.map((t) => [t, 0]));
    // The nonconference search asks "have these two met?" millions of times; a matrix by team
    // index answers it alongside `seen`.
    const at = new Map(teams.map((t, i) => [t, i])),
      met = new Uint8Array(teams.length * teams.length),
      mark = (a: string, b: string, v: number) => {
        const i = at.get(a),
          j = at.get(b);
        if (i === undefined || j === undefined) return;
        met[i * teams.length + j] = v;
        met[j * teams.length + i] = v;
      };
    function add(a: string, b: string, kind: string, extra: Partial<Edge> = {}) {
      const key = pair(a, b);
      if (a === b || seen.has(key)) throw Error('Duplicate matchup: ' + key);
      seen.add(key);
      mark(a, b, 1);
      counts[a]++;
      counts[b]++;
      if (crossLevel(a, b)) {
        cross[a]++;
        cross[b]++;
        if (!extra.locked)
          extra = {
            ...extra,
            fixedHost: true,
            guarantee: true,
            preferredHome: fcsTeams.has(a) ? b : a,
          };
      }
      edges.push({ a, b, kind, ...extra });
    }
    for (const c of confs) {
      if (cfg.conferenceRules && Object.prototype.hasOwnProperty.call(cfg.conferenceRules, c.id)) {
        const result = conferenceMatchups(c, cfg);
        for (const e of result.edges) add(e.a, e.b, 'conference', e);
        notes.push(...result.notes);
        continue;
      }
      const order = shuffle([...c.teams].sort(), rng(cfg.seed + '|' + c.id)),
        rr = rounds(order),
        k = Math.min(cfg.conferenceGames, c.teams.length - 1);
      if (c.teams.length < 2) continue;
      const start = (((block * k) % rr.length) + rr.length) % rr.length;
      for (let j = 0; j < k; j++)
        for (const [a, b] of rr[(start + j) % rr.length]) add(a, b, 'conference');
      // With odd membership each round leaves a school out; pair those schools with each other
      // so every member plays the target (all but one when the target is odd too).
      const short = order.filter((t) => counts[t] < k);
      const matched = short.length > 1 ? matchUp(short, (a, b) => !seen.has(pair(a, b))) : null;
      if (matched) for (const [a, b] of matched) add(a, b, 'conference');
      if (c.teams.length % 2 && k < rr.length && !matched)
        notes.push(
          c.name +
            ': ' +
            (k - 1) +
            '–' +
            k +
            ' conference games due to odd membership; remaining games are out of conference.',
        );
      if (k < cfg.conferenceGames)
        notes.push(c.name + ': conference target capped at ' + k + ' unique opponents.');
    }
    const lockedSlots = new Set<string>();
    for (const l of cfg.locks) {
      if (!teams.includes(l.home) || !teams.includes(l.away) || l.home === l.away)
        throw Error('Choose two different assigned schools for every locked game.');
      if (homes[l.home] === homes[l.away])
        throw Error('Locked out-of-conference games must cross conference boundaries.');
      const week = Number(l.week) || 0;
      if (week && (!Number.isInteger(week) || week < 1 || week > cfg.weeks))
        throw Error('Locked week is outside the season.');
      for (const t of [l.home, l.away])
        if (week) {
          const key = t + '|' + week;
          if (lockedSlots.has(key)) throw Error(t + ' has two locked games in week ' + week + '.');
          lockedSlots.add(key);
        }
      add(l.home, l.away, 'nonconference', {
        locked: true,
        preferredHome: l.home,
        fixedWeek: week,
        venue: l.venue || 'fixed',
      });
    }
    for (const t of teams)
      if (counts[t] > cfg.games) throw Error(t + ' has too many conference / locked games.');
    // Games per school. An odd number of schools can't all play an odd number of games, so one
    // school plays one fewer, as schools with an open date do; it rotates through the schools
    // year by year, never one whose conference and locked games already fill its schedule.
    const quota: Record<string, number> = Object.fromEntries(teams.map((t) => [t, cfg.games]));
    if ((teams.length * cfg.games) % 2) {
      const open = teams.filter((t) => counts[t] < cfg.games);
      if (!open.length)
        throw Error('Every school’s schedule is full, so none can take the odd open date.');
      const short = open[((delta % open.length) + open.length) % open.length];
      quota[short] = cfg.games - 1;
      notes.push(short + ' plays ' + (cfg.games - 1) + ' games: an odd number of schools.');
    }
    for (const t of teams)
      if (
        quota[t] - counts[t] >
        teams.filter((u) => homes[u] !== homes[t] && !seen.has(pair(t, u))).length
      )
        throw Error(
          t +
            ' does not have enough available out-of-conference opponents. Increase the conference target or add more conferences.',
        );
    const residual = teams.reduce((sum, t) => sum + quota[t] - counts[t], 0);
    for (const c of confs) {
      const need = c.teams.reduce((sum, t) => sum + quota[t] - counts[t], 0);
      if (need > residual - need)
        throw Error(
          c.name +
            ' needs more OOC games than the other conferences can supply. Increase its conference target or reduce another conference’s target.',
        );
    }
    const base = edges.length,
      baseCounts = { ...counts },
      baseCross = { ...cross },
      baseSeen = new Set(seen);
    let complete = false;
    for (let attempt = 0; attempt < 160; attempt++) {
      for (const e of edges.slice(base)) mark(e.a, e.b, 0);
      edges.length = base;
      seen.clear();
      for (const p of baseSeen) seen.add(p);
      Object.assign(counts, baseCounts);
      Object.assign(cross, baseCross);
      let failed = false;
      // open[i * n + j]: i and j could still meet (other conference, not met yet, room under the
      // FCS caps); options[i] counts the j among schools still short of games. Both update as
      // each game is added, instead of re-checking every pair of schools for every game.
      const n = teams.length,
        open = new Uint8Array(n * n),
        options = new Int32Array(n),
        short = teams.map((t) => counts[t] < quota[t]),
        fits = (t: string, u: string) =>
          !crossLevel(t, u) || (cross[t] < crossCap[t] && cross[u] < crossCap[u]);
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++)
          if (homes[teams[i]] !== homes[teams[j]] && !met[i * n + j] && fits(teams[i], teams[j])) {
            open[i * n + j] = open[j * n + i] = 1;
            if (short[j]) options[i]++;
            if (short[i]) options[j]++;
          }
      const close = (i: number, j: number) => {
        if (!open[i * n + j]) return;
        open[i * n + j] = open[j * n + i] = 0;
        if (short[j]) options[i]--;
        if (short[i]) options[j]--;
      };
      while (true) {
        const left = teams.filter((_, i) => short[i]);
        if (!left.length) {
          complete = true;
          break;
        }
        const ordered = shuffle(left, random)
          .map((t) => ({ t, count: options[at.get(t)!] }))
          .sort(
            (x, y) =>
              x.count - (quota[x.t] - counts[x.t]) - (y.count - (quota[y.t] - counts[y.t])) ||
              counts[x.t] - counts[y.t],
          );
        const { t } = ordered[0],
          ti = at.get(t)!,
          choices = left.filter((u) => open[ti * n + at.get(u)!]);
        if (!choices.length) {
          failed = true;
          break;
        }
        const ranked = shuffle(choices, random).sort(
          (a, b) => quota[b] - counts[b] - (quota[a] - counts[a]),
        );
        const u = ranked[0],
          ui = at.get(u)!;
        add(t, u, 'nonconference');
        close(ti, ui);
        // a school at its FCS cap can't take another cross-level game
        for (const x of [ti, ui])
          if (cross[teams[x]] >= crossCap[teams[x]])
            for (let j = 0; j < n; j++) if (crossLevel(teams[x], teams[j])) close(x, j);
        for (const x of [ti, ui])
          if (short[x] && counts[teams[x]] >= quota[teams[x]]) {
            for (let j = 0; j < n; j++) if (open[j * n + x]) options[j]--;
            short[x] = false;
          }
      }
      if (complete) break;
      if (!failed) break;
    }
    if (!complete)
      throw Error(
        'These conference targets / locked games leave no complete set of unique nonconference opponents. Reduce conference games, remove locked games, or change the seed.',
      );
    const weeks = edgeColor(edges, teams, cfg.weeks, rng(cfg.seed + '|weeks|' + block)),
      oriented = orientHosts(edges, teams, cfg.seed);
    if (!oriented.exact)
      notes.push(
        'Exact home/away balance could not be guaranteed for these settings or locked venues. Review each school’s home/away totals.',
      );
    const fixtures = edges
      .map((e, i): Fixture => {
        let home = oriented.hosts[i];
        let away = home === e.a ? e.b : e.a;
        // Locks keep their host unless the series alternates home and away each year; FBS
        // schools always host FCS guarantee games.
        if (mirror && !e.guarantee && (!e.locked || e.venue === 'alternate'))
          [home, away] = [away, home];
        return {
          id: pair(home, away),
          home,
          away,
          week: weeks[i],
          kind: e.kind!,
          locked: !!e.locked,
          protected: !!e.protected,
          groupGame: e.groupGame || '',
          protectedWeek: e.protected ? e.fixedWeek || 0 : 0,
          ...(e.venue === 'neutral' ? { neutral: true } : {}),
          winner: null,
        };
      })
      .sort((a, b) => a.week - b.week || DM.byText(a.home, b.home));
    if (cfg.locks.some((l) => (l.venue || 'fixed') !== 'alternate') && mirror) {
      const hc: Record<string, number> = Object.fromEntries(teams.map((t) => [t, 0]));
      fixtures.forEach((g) => hc[g.home]++);
      if (teams.some((t) => Math.abs(hc[t] - quota[t] / 2) > 0.5))
        notes.push('Locked venues take priority over exact home/away balance in the return year.');
    }
    return {
      config: cfg,
      conferences: JSON.parse(JSON.stringify(confs)) as C[],
      signature: signature(confs),
      games: fixtures,
      notes,
    };
  }
  function standings(season: SeasonGames): StandingRow[] {
    const rows: Record<string, StandingRow> = Object.fromEntries(
      season.conferences.flatMap((c) =>
        c.teams.map((t) => [
          t,
          {
            team: t,
            conference: c.name,
            confId: c.id,
            tier: c.tier,
            w: 0,
            l: 0,
            cw: 0,
            cl: 0,
            played: 0,
            scheduled: 0,
            home: 0,
            away: 0,
            opponents: [],
            pct: 0,
            cpct: 0,
            sos: 0,
          },
        ]),
      ),
    );
    for (const g of season.games) {
      const a = rows[g.home],
        b = rows[g.away];
      if (!a || !b) continue;
      a.scheduled++;
      b.scheduled++;
      a.home++;
      b.away++;
      if (g.winner !== g.home && g.winner !== g.away) continue;
      const w = rows[g.winner],
        l = rows[g.winner === g.home ? g.away : g.home];
      w.w++;
      l.l++;
      a.played++;
      b.played++;
      a.opponents.push(b.team);
      b.opponents.push(a.team);
      if (g.kind === 'conference') {
        w.cw++;
        l.cl++;
      }
    }
    for (const r of Object.values(rows)) {
      r.pct = r.played ? r.w / r.played : 0;
      r.cpct = r.cw + r.cl ? r.cw / (r.cw + r.cl) : 0;
      r.sos = r.opponents.length
        ? r.opponents.reduce((s, t) => s + rows[t].pct, 0) / r.opponents.length
        : 0;
    }
    // SOS uses all final row percentages (a separate pass avoids order dependence).
    for (const r of Object.values(rows))
      r.sos = r.opponents.length
        ? r.opponents.reduce((s, t) => s + rows[t].pct, 0) / r.opponents.length
        : 0;
    return Object.values(rows).sort(
      (a, b) => b.pct - a.pct || b.w - a.w || b.sos - a.sos || DM.byText(a.team, b.team),
    );
  }
  function conferenceStandings(season: SeasonGames, id: string) {
    return standings(season)
      .filter((r) => r.confId === id)
      .sort(
        (a, b) =>
          b.cpct - a.cpct ||
          b.cw - a.cw ||
          b.pct - a.pct ||
          b.sos - a.sos ||
          DM.byText(a.team, b.team),
      );
  }
  function selectField(season: SeasonGames, rule = 'power-plus-one') {
    const ranked = standings(season),
      champs = season.conferences.map((c) => conferenceStandings(season, c.id)[0]).filter(Boolean),
      chosen: string[] = [];
    let autos =
      rule === 'all-champions'
        ? champs
        : rule === 'power-plus-one'
          ? [
              ...champs.filter((r) => r.tier === 'power'),
              ...ranked
                .filter((r) => r.tier !== 'power' && champs.some((c) => c.team === r.team))
                .slice(0, 1),
            ]
          : [];
    autos = autos
      .sort(
        (a, b) =>
          ranked.findIndex((r) => r.team === a.team) - ranked.findIndex((r) => r.team === b.team),
      )
      .slice(0, 24);
    for (const r of [...autos, ...ranked])
      if (!chosen.includes(r.team) && chosen.length < 24) chosen.push(r.team);
    return {
      seeds: ranked.filter((r) => chosen.includes(r.team)).map((r) => r.team),
      automatic: autos.map((r) => r.team),
    };
  }
  function seedOrder(n: number) {
    let a = [1, 2];
    while (a.length < n) {
      const m = a.length * 2 + 1;
      a = a.flatMap((x) => [x, m - x]);
    }
    return a;
  }
  // Supported field sizes. Seeds beyond the field fill a power-of-two bracket as byes.
  const PLAYOFF_SIZES = [4, 8, 12, 16, 24];
  const slotsFor = (n: number) => DM.pow(2, Math.ceil(DM.log2(Math.max(2, n))));
  const roundCount = (n: number) => DM.log2(slotsFor(n));
  function roundNames(n: number) {
    const names = ['Championship', 'Semifinals', 'Quarterfinals', 'Round of 16', 'First round'],
      count = roundCount(n),
      rounds = names.slice(0, count).reverse();
    // A field with byes opens with a first round, as the 12-team playoff does.
    if (n < slotsFor(n) && count > 2) rounds[0] = 'First round';
    return rounds;
  }
  function bracket(seeds: string[], picks: Picks = {}) {
    const n = seeds.length;
    if (!PLAYOFF_SIZES.includes(n) || new Set(seeds).size !== n)
      throw Error('Choose ' + PLAYOFF_SIZES.join(', ') + ' different playoff schools.');
    const slots = slotsFor(n),
      count = roundCount(n),
      names = roundNames(n),
      order = seedOrder(slots),
      valid: Picks = {},
      rounds: BracketGame[][] = [];
    let inputs: (string | null)[] = order.map((s) => (s <= n ? seeds[s - 1] : null)),
      sources = order.map((s) => (s <= n ? 'Seed ' + s : 'Bye'));
    for (let r = 0; r < count; r++) {
      const games: BracketGame[] = [],
        next: (string | null)[] = [],
        labels: string[] = [];
      for (let j = 0; j < inputs.length; j += 2) {
        const a = inputs[j],
          b = inputs[j + 1],
          id = 'r' + r + 'g' + j / 2,
          bye = r === 0 && (!a || !b),
          fingerprint = pair(a || 'TBD', b || 'TBD');
        let winner: string | null = null;
        if (bye) winner = a || b;
        else if (a && b) {
          const p = picks[id];
          if (p && p.pair === fingerprint && [a, b].includes(p.winner)) {
            winner = p.winner;
            valid[id] = p;
          }
        }
        games.push({
          id,
          a,
          b,
          bye,
          winner,
          pair: fingerprint,
          sourceA: sources[j],
          sourceB: sources[j + 1],
        });
        next.push(winner);
        labels.push(
          bye
            ? 'Seed ' + (seeds.indexOf(winner!) + 1)
            : 'Winner ' + (r === 0 ? Math.floor(j / 4) + 1 : j / 2 + 1) + ' · ' + names[r],
        );
      }
      rounds.push(games);
      inputs = next;
      sources = labels;
    }
    return { rounds, picks: valid, champion: inputs[0], completed: Object.keys(valid).length };
  }
  function pickBracket(seeds: string[], picks: Picks, id: string, winner: string) {
    const b = bracket(seeds, picks),
      g = b.rounds.flat().find((g) => g.id === id);
    if (!g || !g.a || !g.b || ![g.a, g.b].includes(winner)) return b.picks;
    return bracket(seeds, { ...b.picks, [id]: { winner, pair: g.pair } }).picks;
  }
  function simulateBracket(
    seeds: string[],
    picks: Picks,
    random: Random = Math.random,
    chooseWinner: ((a: string, b: string) => string) | null = null,
  ) {
    let current = picks;
    for (let r = 0; r < roundCount(seeds.length); r++) {
      const b = bracket(seeds, current);
      for (const g of b.rounds[r])
        if (!g.bye && g.a && g.b && !g.winner)
          current = pickBracket(
            seeds,
            current,
            g.id,
            chooseWinner ? chooseWinner(g.a, g.b) : random() < 0.5 ? g.a : g.b,
          );
    }
    return current;
  }
  return {
    hash,
    rng,
    shuffle,
    pair,
    rounds,
    generate,
    standings,
    conferenceStandings,
    selectField,
    PLAYOFF_SIZES,
    roundCount,
    roundNames,
    bracket,
    pickBracket,
    simulateBracket,
    signature,
    validateConferenceRule,
    conferenceMatchups,
  };
})();
export default competition;

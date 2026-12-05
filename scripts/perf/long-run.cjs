// A long full-world run the way the browser plays it (FBS + FCS football, men's
// basketball, the user on autopilot, one calendar week per step), logging everything one run
// needs so nothing has to be re-run:
//   steps.jsonl    one row per step: season, label, seconds, split by what ran inside it, and
//                  the top functions from a CPU profile for any step over 2 s
//   seasons.jsonl  one row per season: step totals, postseason results (football title games,
//                  playoff field and bracket, bowls, FCS champion; basketball conference
//                  tournament winners, NCAA and NIT champions) and rating trends
//   worlds/        the world at the start of every season (year-NN.json.gz)
// It prints one SEASON line per season as it goes.
// Usage: node scripts/perf/long-run.cjs <outdir> <years> [seed]
const { execFileSync } = require('node:child_process'),
  fs = require('node:fs'),
  zlib = require('node:zlib'),
  path = require('node:path'),
  insp = require('node:inspector');
const dir = path.resolve('.sites-runtime/long-run');
execFileSync(
  process.execPath,
  [
    'node_modules/typescript/bin/tsc',
    ...['--module', 'commonjs', '--target', 'ES2022', '--esModuleInterop'],
    ...['--resolveJsonModule', '--skipLibCheck', '--outDir', dir, 'lib/dynasty/engine.ts'],
  ],
  { stdio: 'inherit' },
);
for (const f of fs.readdirSync('lib/dynasty').filter((name) => name.endsWith('.mjs')))
  fs.copyFileSync('lib/dynasty/' + f, dir + '/' + f);
fs.writeFileSync(dir + '/package.json', '{"type":"commonjs"}');
const E = require(dir + '/engine.js'),
  SE = require(dir + '/hoops/season.js'),
  DIV = require(dir + '/divisions.js'),
  FCS = require(dir + '/fcs.js');
const out = path.resolve(process.argv[2] || 'long-run-out'),
  years = Number(process.argv[3] || 20),
  seed = process.argv[4] || 'long-run-1';
fs.mkdirSync(out + '/worlds', { recursive: true });
const append = (f, row) => fs.appendFileSync(out + '/' + f, JSON.stringify(row) + '\n');

// ---- Timing: each named piece adds its wall time to the current step ----
let parts = {};
const add = (k, ms) => (parts[k] = (parts[k] || 0) + ms);
function wrap(mod, name, label, before) {
  const f = mod[name];
  mod[name] = function (...args) {
    before?.(...args);
    const k = label(...args),
      t = performance.now();
    try {
      return f.apply(this, args);
    } finally {
      add(k, performance.now() - t);
    }
  };
}
let football = null;
const hoops = {};
const name = (s) => s && s.split(' ').slice(0, 4).join(' ');
wrap(
  E,
  'advance',
  (w) => 'football ' + w.phase + (w.phase === 'regular' ? ' wk' + w.week : ''),
  (w) => {
    // The playoff is over when departures begin, so the season's results are complete.
    if (w.phase !== 'departures') return;
    const ps = w.postseason || {},
      b = E.bracket(w),
      game = (g) => ({
        name: g.name,
        winner: g.winner,
        loser: g.winner === g.home ? g.away : g.home,
        score: [g.homeScore, g.awayScore],
      });
    football = {
      champion: b.champion,
      field: w.field.slice(),
      playoff: b.rounds.map((r) =>
        r.filter((g) => g.a && g.b && !g.bye).map((g) => [g.winner, g.winner === g.a ? g.b : g.a]),
      ),
      titleGames: (ps.titleGames || []).map(game),
      bowls: (ps.bowls || []).map(game),
      fcsChampion: FCS.bracket(w).champion,
    };
  },
);
wrap(E, 'playBowls', () => 'football bowls');
wrap(E, 'playPlayoffRound', (w) => {
  const b = E.bracket(w),
    round = b.rounds.findIndex((r) => r.some((g) => g.a && g.b && !g.bye && !g.winner));
  return round >= 0 ? 'football playoff round ' + (round + 1) : 'football FCS playoff round';
});
wrap(
  SE,
  'runEvent',
  (ctx) => ctx.s.sport + ' ' + SE.currentEvent(ctx.s).key,
  (ctx) => {
    const s = ctx.s;
    if (SE.currentEvent(s).key !== 'rollover') return;
    const conf = (id) => (s.conferences.find((c) => String(c.id) === String(id)) || {}).name || id;
    hoops[s.sport] = {
      champion: s.post.ncaa?.champion,
      nit: s.post.nit?.champion,
      field: (s.post.field || []).map((f) => f.t),
      tournaments: Object.fromEntries(
        Object.entries(s.post.champions || {}).map(([c, t]) => [conf(c), t]),
      ),
    };
  },
);
let lastLabel = null,
  lastT = 0;
E.onProgress((text) => {
  const now = performance.now();
  if (lastLabel) add('· ' + lastLabel, now - lastT);
  lastLabel = text;
  lastT = now;
});

// ---- Rating trends, read at the start of each season ----
const stats = (xs) => {
  const a = xs.filter((x) => Number.isFinite(x)).sort((x, y) => x - y),
    q = (f) => a[Math.min(a.length - 1, Math.floor(f * a.length))];
  if (!a.length) return null;
  return {
    n: a.length,
    mean: Math.round((a.reduce((n, x) => n + x, 0) / a.length) * 10) / 10,
    p10: q(0.1),
    p50: q(0.5),
    p90: q(0.9),
    max: a[a.length - 1],
    min: a[0],
  };
};
let lastAbility = new Map(),
  lastHoops = new Map();
function ratings(w) {
  const fbs = (n) => !DIV.isFcsNow(w, n),
    players = w.players,
    byYear = {},
    gain = {};
  for (const p of players) (byYear[p.year] ??= []).push(p.ability);
  for (const p of players)
    if (lastAbility.has(p.id)) (gain[p.year] ??= []).push(p.ability - lastAbility.get(p.id));
  const departed = [...lastAbility.keys()].filter((id) => !players.some((p) => p.id === id));
  const row = {
    football: {
      players: stats(players.map((p) => p.ability)),
      fbsPlayers: stats(players.filter((p) => fbs(p.school)).map((p) => p.ability)),
      fcsPlayers: stats(players.filter((p) => !fbs(p.school)).map((p) => p.ability)),
      potential: stats(players.map((p) => p.potential)),
      byClass: Object.fromEntries(Object.entries(byYear).map(([y, a]) => [y, stats(a)])),
      gainByClass: Object.fromEntries(Object.entries(gain).map(([y, a]) => [y, stats(a)])),
      departed: departed.length,
      teams: stats(w.schools.filter((s) => fbs(s.name)).map((s) => E.strength(w, s.name))),
      fcsTeams: stats(w.schools.filter((s) => !fbs(s.name)).map((s) => E.strength(w, s.name))),
      recruits: stats(w.recruits.map((r) => r.rating)),
      recruitAbility: stats(w.recruits.map((r) => r.entryAbility)),
      recruitPotential: stats(w.recruits.map((r) => r.potential)),
      stars: [1, 2, 3, 4, 5].map((n) => w.recruits.filter((r) => r.stars === n).length),
    },
  };
  lastAbility = new Map(players.map((p) => [p.id, p.ability]));
  const s = w.hoops?.mbb;
  if (s) {
    const g = [];
    for (const p of s.players) if (lastHoops.has(p.id)) g.push(p.ovr - lastHoops.get(p.id));
    row.mbb = {
      players: stats(s.players.map((p) => p.ovr)),
      potential: stats(s.players.map((p) => p.pot)),
      gain: stats(g),
      recruits: stats((s.recruits || []).map((r) => r.ovr)),
    };
    for (const p of s.players) lastHoops.set(p.id, p.ovr);
  }
  return row;
}

// ---- CPU profile summary for slow steps ----
function topFunctions(p, rows = 12) {
  const byId = new Map(p.nodes.map((n) => [n.id, n])),
    parent = new Map(),
    spent = new Map(),
    total = new Map();
  for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
  p.samples.forEach((s, i) => spent.set(s, (spent.get(s) || 0) + (p.timeDeltas[i] || 0)));
  const key = (n) => n.callFrame.functionName + ' ' + n.callFrame.url.split('/').pop();
  for (const [id, t] of spent) {
    const seen = new Set();
    for (let c = id; c !== undefined; c = parent.get(c)) {
      const n = byId.get(c);
      if (!n.callFrame.functionName) continue;
      const k = key(n);
      if (seen.has(k)) continue;
      seen.add(k);
      total.set(k, (total.get(k) || 0) + t);
    }
  }
  return [...total]
    .filter(([k]) => !/long-run|calendar\.js|memo\.js|^act |^advance |^runWeek|^step /.test(k))
    .sort((a, b) => b[1] - a[1])
    .slice(0, rows)
    .map(([k, v]) => [k, Math.round(v / 1e4) / 100]);
}

const session = new insp.Session();
session.connect();
const post = (m, p) =>
  new Promise((res, rej) => session.post(m, p || {}, (e, r) => (e ? rej(e) : res(r))));

(async () => {
  const t0 = performance.now();
  let w = E.createWorld({
    name: 'Long run',
    user: 'Coral Gables',
    seed,
    fcs: true,
    sports: ['football', 'mbb'],
    delegate: true,
  });
  append('steps.jsonl', { season: w.year, label: 'dynasty start', sec: (performance.now() - t0) / 1000 });
  await post('Profiler.enable');
  await post('Profiler.setSamplingInterval', { interval: 1000 });
  const first = w.year;
  let season = { year: w.year, steps: {}, total: 0, slowest: [] },
    rating = ratings(w);
  const saveWorld = () =>
    fs.writeFileSync(
      `${out}/worlds/year-${String(w.year - first + 1).padStart(2, '0')}.json.gz`,
      zlib.gzipSync(JSON.stringify(w), { level: 1 }),
    );
  saveWorld();
  for (let i = 0; w.year < first + years; i++) {
    const year = w.year,
      label = `fb:${w.phase}${w.phase === 'regular' ? ' wk' + w.week : ''} cal:wk${w.calendar.week}`;
    parts = {};
    lastLabel = null;
    await post('Profiler.start');
    const t = performance.now();
    try {
      w = E.act(w, { type: 'advance', until: 'week' }, true);
    } catch (e) {
      console.log('ERROR', year, label, e.stack);
      saveWorld();
      process.exit(1);
    }
    const ms = performance.now() - t;
    if (lastLabel) add('· ' + lastLabel, performance.now() - lastT);
    const { profile } = await post('Profiler.stop'),
      split = Object.fromEntries(
        Object.entries(parts)
          .filter(([, v]) => v >= 50)
          .map(([k, v]) => [k, Math.round(v) / 1000]),
      ),
      sec = Math.round(ms) / 1000;
    // a step is named by what ran in it, so the same step lines up across seasons
    const what = Object.keys(parts)
      .filter((k) => !k.startsWith('·') && !/ games$/.test(k))
      .join(' + ');
    append('steps.jsonl', {
      season: year,
      i,
      label,
      what: what || 'basketball games',
      sec,
      split,
      ...(sec > 2 ? { top: topFunctions(profile) } : {}),
    });
    const key = what || 'basketball games';
    season.steps[key] = Math.round(((season.steps[key] || 0) + sec) * 1000) / 1000;
    season.total += sec;
    if (w.year !== year) {
      const r = {
        year,
        seconds: Math.round(season.total * 10) / 10,
        mb: Math.round(Buffer.byteLength(JSON.stringify(w)) / 1e5) / 10,
        steps: season.steps,
        football,
        hoops: { ...hoops },
        ratings: rating,
      };
      append('seasons.jsonl', r);
      rating = ratings(w);
      saveWorld();
      const top = Object.entries(season.steps)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([k, v]) => `${k} ${v.toFixed(1)}`)
        .join(', ');
      console.log(
        `SEASON ${year - first + 1}/${years} (${year}): ${r.seconds} s; slowest ${top}; ` +
          `CFP ${name(football?.champion)}, MBB ${name(hoops.mbb?.champion)}; ` +
          `player avg ${rating.football.players.mean}, FBS team median ${rating.football.teams.p50}`,
      );
      season = { year: w.year, steps: {}, total: 0 };
      football = null;
    }
  }
  console.log('DONE', Math.round((performance.now() - t0) / 1000), 's');
})();

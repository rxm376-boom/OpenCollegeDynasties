// Odd and edge setups the sim used to cut corners on: odd school counts, odd game counts, small
// and renamed conferences, neutral sites, short bowl pools, leagues added or dissolved in
// basketball, and full rosters on signing day. Each test fails on the shortcut it replaced.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
// modules load when a test first uses them, so each test stands or falls on its own
const lazy = (f) => new Proxy({}, { get: (_, k) => require('../' + out + '/' + f)[k] });
const PS = lazy('postseason.js');
const C = lazy('competition.js').default;
const SR = lazy('schedule-rules.js');
const GD = lazy('game-days.js');
const DIV = lazy('divisions.js');
const FCS = lazy('fcs.js');
const X = lazy('matchups.js');
const M = lazy('management.js');
const HPO = lazy('hoops/postseason.js');
const HS = lazy('hoops/schedule.js');
const CM = lazy('committee.js');

const initial = newWorld({ name: 'No shortcuts', user: 'Coral Gables', seed: 'no-shortcuts' });
// one delegated season, played to signing day, shared by the season-long checks
let season;
function playedSeason() {
  if (season) return season;
  let w = E.act(structuredClone(initial), { type: 'settings', delegate: true });
  while (!(w.phase === 'playoff' && E.bracket(w).champion))
    w = E.act(
      w,
      w.phase === 'playoff' ? { type: 'simulateRound' } : { type: 'advance', target: w.week + 1 },
    );
  const bowls = structuredClone(w.postseason.bowls),
    afterPlayoff = structuredClone(w);
  let transfers;
  while (w.phase !== 'final') {
    w = E.act(w, { type: 'advance' });
    if (w.phase === 'transfers') transfers = structuredClone(w);
  }
  season = { bowls, afterPlayoff, transfers, signing: w };
  return season;
}

const confs = (sizes) =>
  sizes.map((n, i) => ({
    id: 'c' + i,
    name: 'League ' + i,
    tier: 'non-power',
    teams: Array.from({ length: n }, (_, j) => `S${i}-${j}`),
  }));
const tally = (games) => {
  const n = {};
  for (const g of games) for (const t of [g.home, g.away]) n[t] = (n[t] || 0) + 1;
  return n;
};

test('an odd number of schools can play an odd number of games: one school a year has an open date', () => {
  const list = confs([5, 5, 5]),
    shorts = new Set();
  for (const year of [2026, 2027, 2028]) {
    const s = C.generate(list, { year, games: 11, conferenceGames: 4, weeks: 13, seed: 'odd' }),
      n = tally(s.games),
      counts = Object.values(n).sort((a, b) => a - b);
    assert.equal(Object.keys(n).length, 15);
    assert.equal(counts[0], 10, 'one school plays one fewer');
    assert.ok(
      counts.slice(1).every((c) => c === 11),
      'everyone else plays the full count',
    );
    shorts.add(Object.keys(n).find((t) => n[t] === 10));
  }
  assert.ok(shorts.size > 1, 'the open date moves from year to year');
});

test('football rosters are 105 under the House settlement, with no cap on a signing class', () => {
  assert.equal(initial.rosterLimit, 105);
  for (const sc of initial.schools) {
    const n = E.roster(initial, sc.name).length;
    assert.ok(n >= E.floorOf(initial, sc.name) && n <= initial.rosterLimit, sc.name + ' ' + n);
  }
  assert.ok(initial.players.length > 138 * 85, 'more players than 85-man rosters hold');
});

test('early signing day follows the first Wednesday of December, not a fixed season week', () => {
  // 2026: Dec 2 is in season week 15; 2029: Dec 5 falls a week later in that year's calendar
  assert.equal(SR.earlySigningWeek(2026, 20), 15);
  assert.equal(SR.earlySigningWeek(2029, 20), 16);
  // a short season still signs before its title games
  assert.equal(SR.earlySigningWeek(2026, 10), 11);
});

test('the football season is always 14 weeks, and every playoff size fits before the January final', () => {
  assert.equal(SR.SEASON_WEEKS, 14);
  for (const n of CM.options('playoffSize')) assert.ok(SR.maxSeasonWeeks(n) >= SR.SEASON_WEEKS, n);
  assert.equal(initial.season.config.weeks, 14);
  assert.equal(initial.settings.rules.weeks, undefined, 'season length is not a setting');
  const w = structuredClone(initial);
  w.settings.rules.weeks = 16;
  assert.throws(() => E.validateWorld(w));
});

test('football games spread across the week: opening Thursday, Labor Day, Thanksgiving Friday, November weeknights', () => {
  const games = initial.season.games,
    year = initial.year,
    { laborWeek, thanksgivingWeek } = GD.holidays(year),
    day = (g) => GD.dayOf(g);
  assert.ok(
    games.some((g) => g.week === 1 && day(g) === 3),
    'an opening Thursday',
  );
  assert.ok(
    games.some((g) => g.week === 1 && day(g) === 4),
    'an opening Friday',
  );
  assert.ok(
    games.some((g) => g.week === thanksgivingWeek && day(g) === 4),
    'games the day after Thanksgiving',
  );
  assert.ok(
    games.some((g) => day(g) === 1 || day(g) === 2),
    'November weeknight games',
  );
  assert.ok(games.filter((g) => day(g) === GD.SATURDAY).length > games.length * 0.75);
  // every school has at least five days between games
  const at = {};
  for (const g of games) for (const t of [g.home, g.away]) (at[t] ||= []).push(g.week * 7 + day(g));
  for (const [t, xs] of Object.entries(at)) {
    xs.sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= 5, t);
  }
  // Labor Day Monday: two schools coming off an open date play a nonconference game
  const conf = { a: 'c1', b: 'c2', c: 'c1', d: 'c2' },
    fixtures = [
      { home: 'a', away: 'c', week: laborWeek - 2, kind: 'conference', winner: null },
      { home: 'b', away: 'd', week: laborWeek - 2, kind: 'conference', winner: null },
      { home: 'a', away: 'b', week: laborWeek, kind: 'nonconference', winner: null },
      { home: 'c', away: 'd', week: laborWeek - 1, kind: 'conference', winner: null },
      { home: 'c', away: 'd', week: laborWeek, kind: 'conference', winner: null },
    ];
  GD.assignDays(fixtures, laborWeek + 1, {
    year,
    conferenceOf: (t) => ({ id: conf[t], power: false, fcs: false }),
    rivalry: () => false,
    random: () => 0.5,
  });
  assert.equal(fixtures[2].day, 0, 'the Labor Day game');
  assert.notEqual(fixtures[4].day, 0, 'not for a school that played two days before');
  // the dates move with the calendar: a year whose Labor Day sits in another season week
  const other = [2026, 2027, 2028, 2029, 2030, 2031].map((y) => GD.holidays(y).laborWeek);
  assert.ok(new Set(other).size > 1);
});

test('a neutral-site win counts as neutral in the rankings, and both schools sell its tickets', () => {
  let w = E.act(structuredClone(initial), { type: 'settings', delegate: true });
  w = E.act(w, { type: 'advance', target: 4 });
  const g = w.season.games.find((g) => g.winner === g.home && !g.neutral),
    rating = (w) => PS.committeeOrder(w, false, 'FBS', true).find((r) => r.team === g.home).rating;
  const before = rating(w),
    n = structuredClone(w);
  n.season.games.find((x) => x.id === g.id).neutral = true;
  assert.ok(rating(n) > before, 'a win away from home is worth more than a home win');
  // the gate: the bigger stadium and both fan bases, split between the two schools
  const fixture = w.season.games.find(
      (x) =>
        !x.winner &&
        E.venueSeats(E.schoolOf(w, x.away).venue) > E.venueSeats(E.schoolOf(w, x.home).venue) * 1.2,
    ),
    home = X.gateRevenue(w, fixture, true),
    site = X.gateRevenue(w, { ...fixture, neutral: true }, true);
  assert.ok(site.capacity > home.capacity);
  const m = structuredClone(w);
  m.season.games.find((x) => x.id === fixture.id).neutral = true;
  const away = M.gameRevenues(m, fixture.away).find((r) => r.game.id === fixture.id);
  assert.ok(away, 'the away school gets its share');
  assert.ok(away.tickets > 0);
});

test('a four-team playoff plays its semifinals at neutral sites; bigger fields open on campus', () => {
  assert.equal(E.playoffNeutral({ field: ['a', 'b', 'c', 'd'] }, 0), true);
  assert.equal(
    E.playoffNeutral({ field: Array.from({ length: 12 }, (_, i) => 't' + i) }, 0),
    false,
  );
  assert.equal(E.playoffNeutral({ field: Array.from({ length: 12 }, (_, i) => 't' + i) }, 1), true);
});

test('bowls are spread over late December and New Year, the biggest ones on Dec 31 to Jan 2', () => {
  const { bowls, afterPlayoff } = playedSeason();
  assert.ok(bowls.every((g) => Number.isInteger(g.at) && Number.isInteger(g.day)));
  const dates = new Set(bowls.map((g) => g.at * 7 + g.day));
  assert.ok(dates.size >= 6, dates.size + ' bowl dates');
  // no bowl on Christmas Eve or Christmas Day
  const start = +SR.yearStart(afterPlayoff.year),
    date = (g) => new Date(start + (g.at * 7 + g.day) * 864e5);
  for (const g of bowls) {
    const d = date(g);
    assert.ok(!(d.getUTCMonth() === 11 && [24, 25].includes(d.getUTCDate())), d.toISOString());
  }
  const top = bowls.filter((g) => {
    const d = date(g);
    return (
      (d.getUTCMonth() === 11 && d.getUTCDate() === 31) ||
      (d.getUTCMonth() === 0 && d.getUTCDate() <= 2)
    );
  });
  assert.ok(top.length >= 6, 'the New Year bowls');
});

test('a conference title game follows the office format: a small league can play one, a big one can drop it', () => {
  const w = structuredClone(initial),
    c = w.season.conferences.find((c) => c.tier !== 'power' && c.teams.length >= 8),
    office = w.conferences.find((x) => x.id === c.id),
    titled = () => w.postseason.titleGames.some((g) => g.conference === c.id);
  PS.scheduleTitleGames(w);
  assert.ok(titled(), 'a full conference plays its title game');
  office.office = { ...(office.office || {}), title: 'none' };
  PS.scheduleTitleGames(w);
  assert.ok(!titled(), 'an office that drops the game is heard');
  c.teams = c.teams.slice(0, 5);
  delete office.office;
  PS.scheduleTitleGames(w);
  assert.ok(!titled(), 'five teams and no office format: no title game');
  office.office = { title: 'top2' };
  PS.scheduleTitleGames(w);
  assert.ok(titled(), 'a five-team office that wants one plays it');
});

test('no school is independent: every one plays in a conference, and a removed one finds a new home', () => {
  const COMM = require('../' + out + '/commissioner.js'),
    full = newWorld({ name: 'Homes', user: 'Coral Gables', seed: 'homes', fcs: true });
  // the standard map puts every football school in a conference of four or more
  for (const s of full.schools)
    assert.ok(
      full.conferences.some((c) => c.teams.length >= 4 && c.teams.includes(s.name)),
      s.name,
    );
  // an FBS school never drops to the FCS, even when no FBS conference has a deal to offer
  const c = full.conferences.find((c) => c.tier !== 'power' && c.tier !== DIV.FCS_TIER),
    weak = c.teams[0];
  for (const x of full.conferences) if (x.tier !== DIV.FCS_TIER && x !== c) delete x.tv;
  const fbsHome = COMM.removalHome(full, c, weak);
  assert.ok(fbsHome && fbsHome !== c && fbsHome.tier !== DIV.FCS_TIER);
  // without the FCS, and with nowhere that has a deal or room, the smallest FBS conference takes him
  const w = structuredClone(initial),
    from = w.conferences.find((c) => c.tier !== 'power' && c.teams.length >= 8);
  for (const x of w.conferences) {
    delete x.tv;
    if (x !== from) while (x.teams.length < 24) x.teams.push('Pad ' + x.id + x.teams.length);
  }
  const home = COMM.removalHome(w, from, from.teams[0]);
  assert.ok(home && home !== from && home.tier !== DIV.FCS_TIER);
  assert.ok(w.conferences.every((x) => x === from || x.teams.length >= home.teams.length));
});

test('a commissioner is ranked among the conferences of its own division', () => {
  const COMM = require('../' + out + '/commissioner.js'),
    probe = newWorld({ name: 'FCS', user: 'Coral Gables', seed: 'rank-fcs', fcs: true }),
    id = probe.conferences.find((c) => c.tier === DIV.FCS_TIER && c.teams.length >= 6).id,
    w = newWorld({
      name: 'FCS',
      user: 'Coral Gables',
      seed: 'rank-fcs',
      fcs: true,
      commissioner: id,
    }),
    fcs = w.conferences.filter((c) => c.tier === DIV.FCS_TIER && c.teams.length).length;
  COMM.newSeason(w);
  const item = w.news.find((n) => /elcome to/.test(n.title));
  assert.ok(item);
  assert.match(item.detail, new RegExp(' of ' + fcs + ' FCS conferences'));
});

test('bowl eligibility counts one FCS win, and 5-7 teams fill places eligible teams cannot', () => {
  const conferences = [
      { id: 'a', name: 'A', tier: 'non-power', teams: ['T', ...'BCDEFGHI'.split('')] },
      { id: 'f', name: 'F', tier: DIV.FCS_TIER, teams: ['F1', 'F2'] },
    ],
    opp = ['F1', 'F2', ...'BCDEFGHI'.split('')],
    games = opp.map((o, i) => ({
      id: 'g' + i,
      home: 'T',
      away: o,
      week: i + 1,
      winner: i < 7 ? 'T' : o,
    }));
  const w = { season: { games, conferences }, conferences };
  // seven wins, two of them over FCS teams: only one counts, so six
  assert.deepEqual(PS.bowlRecord(w, 'T'), { wins: 6, losses: 3 });
  assert.equal(PS.bowlEligible(w, 'T'), true);
  games[6].winner = 'H';
  assert.equal(PS.bowlEligible(w, 'T'), false, 'five counted wins');
  // in a played season, every bowl team is eligible or a 5-7 team filling an open place
  const { bowls, afterPlayoff } = playedSeason();
  const eligible = afterPlayoff.schools
    .map((s) => s.name)
    .filter((t) => !afterPlayoff.field.includes(t) && PS.bowlEligible(afterPlayoff, t));
  const placed = new Set(bowls.flatMap((g) => [g.home, g.away]));
  for (const t of placed) {
    if (PS.bowlEligible(afterPlayoff, t)) continue;
    assert.equal(PS.bowlRecord(afterPlayoff, t).wins, PS.BOWL_ELIGIBLE_WINS - 1, t);
    assert.ok(
      eligible.every((e) => placed.has(e)),
      'fill teams only after every eligible team',
    );
  }
  assert.equal(placed.size % 2, 0);
  assert.ok(placed.size >= Math.min(eligible.length, PS.BOWL_COUNT * 2) - 1);
});

test('FCS automatic bids need six members; a five-team league plays for an at-large place', () => {
  const team = (n) => Array.from({ length: n }, (_, i) => 'x' + i);
  assert.equal(FCS.earnsAutoBid({ name: 'Small', teams: team(5) }), false);
  assert.equal(FCS.earnsAutoBid({ name: 'Six', teams: team(6) }), true);
});

test('basketball: seven members for an automatic bid, and the NCAA field is 68 however many leagues there are', () => {
  const conf = (id, n) => ({ id, teams: Array.from({ length: n }, (_, i) => id + i) });
  const bids = HPO.automaticBids([conf('six', 6), conf('seven', 7)], {
    six: 'six0',
    seven: 'seven0',
  });
  assert.deepEqual(Object.keys(bids), ['seven']);
  for (const leagues of [29, 31, 32, 33]) {
    const res = new Map(),
      confOf = new Map(),
      champions = {};
    for (let c = 0; c < leagues; c++)
      for (let i = 0; i < 10; i++) {
        const t = `L${c}-${i}`;
        confOf.set(t, 'L' + c);
        res.set(t, {
          t,
          w: 20 - i,
          l: 10 + i,
          net: 1 + c * 10 + i,
          rating: 0,
          q: [],
          sos: 0,
          score: 100 - c - i * 3,
        });
        if (i === 9) champions['L' + c] = t;
      }
    const { field } = HPO.selectField(champions, res, confOf);
    assert.equal(field.length, HPO.DEFAULT_FIELD_SIZE, leagues + ' leagues');
    assert.equal(field.filter((x) => x.auto).length, leagues);
    assert.equal(field.filter((x) => x.first4).length, 8);
  }
});

test('conference tournaments end on different nights, and none opens on the Monday', () => {
  const ends = new Set();
  for (let i = 0; i < 40; i++) {
    const c = { id: 'conf-' + i, teams: Array.from({ length: 8 + (i % 5) }, (_, j) => 't' + j) },
      rounds = Math.ceil(Math.log2(c.teams.length)),
      days = HPO.tournamentDays(c, rounds);
    assert.equal(days.length, rounds);
    assert.ok(days.every((d, k) => d >= 1 && d <= 6 && (k === 0 || d >= days[k - 1])));
    ends.add(days.at(-1));
  }
  assert.ok(ends.size >= 3, 'one-bid leagues finish on their own nights');
  const big = HPO.tournamentDays({ id: 'big', power: true, teams: Array(15).fill('x') }, 4);
  assert.ok(big.at(-1) >= 5, 'a power league plays its final on the weekend');
});

test('a basketball school can book every nonconference game its conference schedule leaves open', () => {
  const s = {
    conferences: [
      { teams: ['a', 'b'], games: 20 },
      { teams: ['c'], games: 16 },
    ],
  };
  assert.equal(HS.nonconferenceOpenings(s, 'a'), 9);
  assert.equal(HS.nonconferenceOpenings(s, 'c'), 13);
  assert.ok(HS.nonconferenceOpenings(s, 'c') > 4);
});

test('a school handed to the staff recruits like a CPU school and signs a real class', () => {
  const w = playedSeason().signing,
    signed = {};
  for (const p of w.recruits)
    if (p.status === 'signed') signed[p.commitment] = (signed[p.commitment] || 0) + 1;
  const cpu = w.schools
    .filter((s) => s.name !== w.user && !DIV.isFcsNow(w, s.name))
    .map((s) => signed[s.name] || 0)
    .sort((a, b) => a - b);
  const median = cpu[Math.floor(cpu.length / 2)];
  assert.ok((signed[w.user] || 0) >= median, signed[w.user] + ' signed; CPU median ' + median);
});

test('a full roster on enrollment day releases the signee to a school with room; he never vanishes', () => {
  const w = structuredClone(playedSeason().signing);
  // two signees of the user's, whatever the staff landed this season
  for (const p of w.recruits.filter((p) => p.status !== 'signed').slice(0, 2)) {
    p.status = 'signed';
    p.commitment = w.user;
    p.offers = [{ school: w.user, amount: 200000, years: 2 }];
  }
  const signed = w.recruits.filter((p) => p.commitment === w.user);
  assert.ok(signed.length >= 2, 'the user has signees');
  // fill the roster to the limit before the class arrives
  const mine = w.players.filter((p) => p.school === w.user),
    limit = DIV.rosterLimitOf(w, w.user);
  for (let i = 0; mine.length + i < limit; i++)
    w.players.push({ ...mine[i % mine.length], id: 'pad-' + i, name: 'Walk On ' + i });
  const after = E.act(w, { type: 'advance' });
  for (const p of signed) {
    const now = after.players.find((x) => x.id === p.id);
    assert.ok(now, p.name + ' enrolled somewhere');
    assert.notEqual(now.school, w.user);
  }
  assert.ok(after.news.some((n) => /released from his commitment/.test(n.title)));
  assert.ok(E.roster(after).length <= DIV.rosterLimitOf(after, after.user));
});

test('online basketball offices never borrow a football conference, for starters or joiners', () => {
  const sim = require('../' + out + '/league-sim.js'),
    slots = ['conf:h:Northeast Metro', 'conf:h:Pacific West'];
  let { world } = sim.simulateStep({
    op: 'start',
    leagueId: 'lg-offices',
    name: 'Offices',
    host: slots[0],
    humans: slots,
    sports: ['mbb'],
  });
  const football = new Set(initial.conferences.flatMap((c) => c.teams)),
    check = (w) => {
      for (const [id, short] of Object.entries(w.league.hoopsOffices)) {
        if (id === w.commissioner.conference) continue;
        const c = w.conferences.find((c) => c.id === id);
        assert.ok(c, short);
        assert.equal(c.teams.length, 0, short + ' has its own office, not a football league');
        assert.ok(c.teams.every((t) => !football.has(t)));
      }
    };
  check(world);
  const before = world.conferences.filter((c) => c.teams.length).map((c) => c.teams.join());
  world = sim.simulateStep({
    op: 'step',
    world,
    actions: [],
    humans: [...slots, 'conf:h:Deep South'],
    idle: [],
  }).world;
  check(world);
  assert.equal(Object.keys(world.league.hoopsOffices).length, 3);
  assert.deepEqual(
    world.conferences.filter((c) => c.teams.length).map((c) => c.teams.join()),
    before,
    'football conferences keep their members',
  );
});

test('re-signing an expiring player in the portal window takes a roster place like a transfer does', () => {
  const w = structuredClone(playedSeason().transfers),
    year = w.year,
    open = (p) => p.status === 'open' && p.player,
    S = w.schools
      .map((s) => s.name)
      .find(
        (n) =>
          n !== w.user &&
          w.transfers.filter((p) => open(p) && p.origin === n && p.player.end <= year + 1).length >=
            2,
      ),
    limit = DIV.rosterLimitOf(w, S);
  assert.ok(S);
  const own = w.transfers
      .filter((p) => open(p) && p.origin === S && p.player.end <= year + 1)
      .slice(0, 2),
    ownIds = new Set(own.map((p) => p.player.id)),
    outside = w.transfers
      .filter((p) => open(p) && p.origin !== S && p.origin !== w.user && p.player.end <= year + 1)
      .slice(0, 3);
  // S's only expiring players are the two in the portal; the rest of its roster is under contract
  // and stays out of the portal
  w.transfers = w.transfers.filter((p) => !(open(p) && p.origin === S && !ownIds.has(p.player.id)));
  for (const p of w.players)
    if (p.school === S && !ownIds.has(p.id)) p.end = Math.max(p.end, year + 3);
  let ps = w.players.filter((p) => p.school === S);
  const keep = ps.filter((p) => !ownIds.has(p.id)).slice(0, limit - 2);
  w.players = w.players.filter((p) => p.school !== S || ownIds.has(p.id) || keep.includes(p));
  ps = w.players.filter((p) => p.school === S);
  for (let i = 0; ps.length + i < limit; i++)
    w.players.push({ ...keep[0], id: 'pad-' + i, name: 'Walk On ' + i });
  for (const r of w.recruits)
    if (r.commitment === S) Object.assign(r, { commitment: null, status: 'open' });
  for (const p of w.transfers) p.offers = p.offers.filter((o) => o.school !== S);
  for (const p of [...own, ...outside]) {
    p.fee = 0;
    p.offers = [{ school: S, amount: 0, years: 1 }];
  }
  assert.equal(w.players.filter((p) => p.school === S).length, limit);
  // the user's staff stays out of this market
  w.settings.delegate = false;
  const after = E.act(w, { type: 'advance' });
  assert.ok(after.players.filter((p) => p.school === S).length <= limit, 'within the roster limit');
  E.validateWorld(after);
});

test('recruits weigh playing time: a loaded position room costs a school with the players who care', () => {
  const R = require('../' + out + '/recruiting.js'),
    w = structuredClone(initial),
    p = w.recruits
      .filter((r) => r.position === 'QB' && r.stars >= 4)
      .sort((a, b) => R.playingTimeTaste(b) - R.playingTimeTaste(a))[0],
    school = 'Coral Gables',
    o = { school, amount: 500000, years: 1 };
  const before = R.playingTime(w, p, school),
    fit = R.fitBreakdown(w, p, o).score,
    star = w.players.find((x) => x.school === school);
  assert.ok(R.playingTimeTaste(p) > 0.5);
  const crowded = structuredClone(w);
  for (let i = 0; i < 3; i++)
    crowded.players.push({ ...star, id: 'qb-' + i, position: 'QB', year: 0, ability: 99 });
  const after = R.playingTime(crowded, p, school);
  assert.ok(before > after, before + ' > ' + after);
  assert.ok(R.fitBreakdown(crowded, p, o).score < fit, 'the crowded room is a weaker fit');
  // a player who cares little about it barely notices
  const calm = w.recruits
    .filter((r) => r.position === 'QB' && r.stars >= 4)
    .sort((a, b) => R.playingTimeTaste(a) - R.playingTimeTaste(b))[0];
  const drop = (x) => R.fitBreakdown(w, x, o).score - R.fitBreakdown(crowded, x, o).score;
  assert.ok(drop(calm) < drop(p), 'priorities differ from player to player');
});

test('program prestige weighs history and recent results the same', () => {
  const R = require('../' + out + '/recruiting.js'),
    w = structuredClone(initial),
    [a, b] = w.schools.filter((s) => s.name !== w.user).slice(0, 2);
  Object.assign(a.attributes, { tradition: 95, recentSuccess: 40, appeal: 70 });
  Object.assign(b.attributes, { tradition: 40, recentSuccess: 95, appeal: 70 });
  // tied on brand, they sit next to each other on the curve
  assert.ok(Math.abs(R.programPrestige(w, a.name) - R.programPrestige(w, b.name)) <= 1);
});

test('basketball prestige weighs history and recent results the same, as football does', () => {
  const H = require('../' + out + '/hoops/season.js');
  // a blue blood off a poor year and a newcomer off a great one settle at the same prestige
  assert.equal(H.prestigeTarget(30, 90), H.prestigeTarget(90, 30));
  assert.equal(H.prestigeTarget(80, 40), 60);
});

test('basketball prestige holds its shape: the top only falls when results do', () => {
  const S = require('../' + out + '/hoops/season.js');
  const s = S.createSport('mbb', 'prestige-shape', 2026, 0),
    ctx = {
      s,
      h: { user: 'Connecticut', schools: [] },
      seed: 'prestige-shape',
      human: () => false,
      delegate: false,
      budget: () => false,
    },
    teams = Object.keys(s.programs),
    mean = (list) => list.reduce((n, x) => n + x, 0) / list.length,
    shape = () => {
      const p = teams.map((t) => s.programs[t].prestige).sort((a, b) => b - a),
        h = teams.map((t) => s.programs[t].tradition);
      return { top: mean(p.slice(0, 10)), bottom: mean(p.slice(-150)), history: mean(h) };
    },
    start = shape();
  for (const year = s.year; s.year < year + 3; ) S.runEvent(ctx);
  const after = shape();
  // the opening and every season after score results the same way: no slow squeeze of the top
  // toward the middle, and the bottom isn't lifted for nothing
  assert.ok(after.top > start.top - 3, `top 10 ${start.top.toFixed(1)} -> ${after.top.toFixed(1)}`);
  assert.ok(after.bottom < start.bottom + 3, `bottom ${start.bottom} -> ${after.bottom}`);
  // history leans toward results, but the sport's history as a whole doesn't drift
  assert.ok(Math.abs(after.history - start.history) < 0.5, 'history holds its level');
  assert.ok(
    teams.some((t) => s.programs[t].tradition % 1 !== 0),
    'history moves with results',
  );
});

test('setup shows each program an opening basketball grade by its standing in Division I', () => {
  const HD = require('../' + out + '/hoops/data.js'),
    G = require('../' + out + '/grades.js'),
    S = require('../' + out + '/hoops/season.js');
  const sport = 'mbb';
  const teams = Object.keys(HD.facts(sport).teams),
    rows = teams.map((t) => [
      HD.startingPrestige(sport, t),
      G.gradeValue(HD.startingGrade(sport, t)),
    ]);
  // every program is graded, nobody opens at A+, and the best programs open at A
  assert.ok(teams.every((t) => G.isGrade(HD.startingGrade(sport, t))));
  assert.ok(!teams.some((t) => HD.startingGrade(sport, t) === 'A+'));
  const best = rows.reduce((a, r) => (r[0] > a[0] ? r : a));
  assert.equal(best[1], G.gradeValue('A'));
  // a higher prestige never gets a lower grade; equal prestige gets the same grade
  for (const a of rows)
    for (const b of rows)
      if (a[0] >= b[0]) assert.ok(a[1] >= b[1], sport + ' grades follow prestige');
  // the grade and the game's opening prestige come from the same numbers
  const w = S.createSport(sport, 'grade-check', 2026, 0);
  for (const t of teams.slice(0, 40))
    if (w.programs[t]) assert.equal(w.programs[t].prestige, HD.startingPrestige(sport, t));
});

test('a conference grade is the average of its members', () => {
  const G = require('../' + out + '/grades.js');
  assert.equal(G.averageGrade(['A', 'C']), G.grade((90 + 66) / 2));
  assert.equal(G.averageGrade(['B', undefined, '—']), 'B');
  assert.equal(G.averageGrade([]), undefined);
});

test('a great running back gains real yards in the game sim, not a token yard', () => {
  const FB = require('../' + out + '/football.js'),
    base = structuredClone(initial),
    ypc = (w) => {
      let y = 0,
        n = 0;
      for (let i = 0; i < 60; i++) {
        const m = FB.simulateMatch(
          FB.startMatch(
            w,
            {
              id: 'ypc' + i,
              home: 'Akron',
              away: 'Toledo',
              week: 6,
              kind: 'regular',
              winner: null,
              neutral: true,
            },
            true,
          ),
        );
        for (const [, , pos, team, line] of Object.values(m.stats))
          if (team === 'Akron' && pos === 'RB') {
            n += line[5];
            y += line[6];
          }
      }
      return y / n;
    },
    star = structuredClone(base),
    rb = E.roster(star, 'Akron')
      .filter((p) => p.position === 'RB')
      .sort((a, b) => b.ability - a.ability)[0];
  rb.ratings = rb.ratings.map((x) => Math.min(99, x + 20));
  rb.ability = E.footballOverall(rb.position, rb.ratings);
  const gain = ypc(star) - ypc(base);
  assert.ok(gain >= 1, 'a 20-point better back adds at least a yard a carry: ' + gain.toFixed(2));
});

test('the team rating weighs positions by how much they move wins', () => {
  const w = structuredClone(initial),
    school = 'Akron',
    bump = (pos) => {
      const x = structuredClone(w),
        p = E.roster(x, school)
          .filter((p) => p.position === pos && !p.redshirt)
          .sort((a, b) => b.ability - a.ability)[0];
      p.ratings = p.ratings.map((x) => Math.min(99, x + 20));
      p.ability = E.footballOverall(p.position, p.ratings);
      return E.strength(x, school) - E.strength(w, school);
    };
  assert.ok(bump('QB') > bump('RB') && bump('RB') > bump('P'), 'QB, then RB, then punter');
  assert.ok(bump('QB') > 3 * bump('S'), 'a quarterback moves the rating far more than one safety');
});

test('most football classes hold one generational prospect, ready to start as a freshman', () => {
  let years = 0;
  for (let y = 2027; y < 2037; y++) {
    const c = E.generateRecruitingClass({ ...initial, year: y - 1 });
    if (
      c.some(
        (p) =>
          p.rating >= 99 && E.footballOverall(p.position, p.ratings) >= 86 && p.potential === 99,
      )
    )
      years++;
  }
  assert.ok(years >= 5 && years <= 10, years + ' of 10 classes');
});

test('basketball classes usually hold one prospect well above the rest of the top ten', () => {
  const HR = require('../' + out + '/hoops/recruiting.js');
  let years = 0;
  for (let y = 2026; y < 2036; y++) {
    const c = HR.makeClass('mbb', y, 400).sort((a, b) => b.ovr - a.ovr);
    if (c[0].ovr - c[9].ovr >= 6) years++;
  }
  assert.ok(years >= 5, years + ' of 10 classes');
});

test('every coach has a career arc of his own, not one retirement-age cliff', () => {
  const C = require('../' + out + '/careers.js'),
    starts = [];
  for (let i = 0; i < 200; i++) {
    const age = Array.from({ length: 50 }, (_, k) => 30 + k).find(
      (a) => C.careerDrift('c' + i, a) < 0,
    );
    starts.push(age);
  }
  assert.ok(starts.every((a) => a !== undefined));
  assert.ok(
    Math.max(...starts) - Math.min(...starts) >= 15,
    'decline begins anywhere from mid-50s to 70s',
  );
  // Each coach has his own growth path: some never improve, most a little, a few a lot.
  const paths = Array.from({ length: 200 }, (_, i) => C.careerPath('c' + i).path),
    share = (p) => paths.filter((x) => x === p).length / paths.length;
  assert.ok(share('none') > 0.2 && share('none') < 0.5, 'no growth ' + share('none'));
  assert.ok(share('some') > 0.35, 'some growth ' + share('some'));
  assert.ok(share('high') > 0.05 && share('high') < 0.25, 'high growth ' + share('high'));
  assert.ok(
    paths.every((p, i) => p !== 'none' || C.careerDrift('c' + i, 30) === 0),
    'a coach with no growth path does not improve with age',
  );
});

test('a stacked basketball team survives the first weekend of the National Tournament', () => {
  const S = require('../' + out + '/hoops/season.js'),
    SIM = require('../' + out + '/hoops/sim.js'),
    HR = require('../' + out + '/hoops/recruiting.js');
  const s = S.createSport('mbb', 'tourney-shock', 2026, 0),
    c = S.calibOf(s),
    roster = (t) => s.players.filter((p) => p.school === t),
    side = (t) => ({
      school: t,
      players: roster(t),
      order: s.programs[t].rotation,
      style: s.programs[t].style,
      game: s.programs[t].coach.game,
    }),
    // seeded the way the committee sees teams: by how strong they play
    strength = new Map(Object.keys(s.programs).map((t) => [t, SIM.teamRating(c, side(t))])),
    teams = Object.keys(s.programs).sort((a, b) => strength.get(b) - strength.get(a)),
    r = HR.rngFor('tourney-shock'),
    winRate = (a, b, n = 1500) => {
      let w = 0;
      for (let i = 0; i < n; i++) {
        const g = SIM.playGame(c, side(a), side(b), true, r, S.TOURNEY_SHOCK.mbb);
        if (g.hs > g.as) w++;
      }
      return w / n;
    };
  // a top seed against a 16 seed almost never loses, as in the real tournament
  assert.ok(winRate(teams[0], teams[229]) >= 0.97, '1 v 16');
  // and the best team still beats a 32nd-ranked second-round opponent most of the time, about
  // as often as a real 8-point favorite wins
  assert.ok(winRate(teams[0], teams[31]) >= 0.75, 'second round');
});

test('a top program beats a weak one by a lot, but not 98-10: big gaps level off and the bench plays', () => {
  const FB = require('../' + out + '/football.js'),
    w = structuredClone(initial),
    scores = [];
  for (let i = 0; i < 30; i++) {
    const m = FB.simulateMatch(
      FB.startMatch(w, {
        id: 'blowout' + i,
        home: 'Coral Gables',
        away: 'Lafayette Cajun',
        week: 1,
        kind: 'nonconference',
        winner: null,
      }),
    );
    scores.push([m.homeScore, m.awayScore]);
  }
  const avg = scores.reduce((a, s) => a + s[0], 0) / scores.length;
  // the favorite still wins big, the way real mismatches go
  assert.ok(scores.filter((s) => s[0] > s[1]).length >= 27, 'the better program wins');
  assert.ok(avg >= 35 && avg <= 60, 'average points ' + avg.toFixed(1));
  assert.ok(scores.filter((s) => s[0] >= 70).length <= 4, '70-point games are rare');
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}

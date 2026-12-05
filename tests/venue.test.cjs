// The Football Stadium and the Basketball Arena, built zone by zone with one model for both
// sports: what a build costs and closes, what it opens to, and how staff-run schools choose.
const { test } = require('node:test'),
  assert = require('node:assert/strict');
const dir = require('./dynasty-build.cjs')();
const E = require('../' + dir + '/engine.js'),
  V = require('../' + dir + '/venue.js'),
  VB = require('../' + dir + '/venue-build.js'),
  FANS = require('../' + dir + '/fans.js');
const base = newWorld({
  name: 'Venues',
  user: 'Durham',
  seed: 'venues',
  sports: ['football', 'mbb'],
});
const clone = () => structuredClone(base);

test('a venue build closes the seats below it and opens with its deck', () => {
  const w = clone(),
    s = E.schoolOf(w);
  s.cash = 1e9;
  const seats = V.seats(s.venue),
    q = E.venuePlan(w, 'football', w.user, 'east', 'deck');
  const after = E.act(w, { type: 'venueBuild', sport: 'football', slot: 'east', piece: 'deck' }),
    v = E.schoolOf(after).venue;
  assert.equal(V.seats(v), seats - q.closes, 'the end zone below the deck is closed');
  assert.equal(V.builtSeats(v), seats, 'the deck adds no seats until it opens');
  assert.equal(E.schoolOf(after).cash, s.cash - q.cost);
  // a season later it is still going up; once its season comes it opens with its seats
  const facilities = E.schoolOf(after).attributes.facilities;
  after.year = q.finish - 1;
  assert.equal(VB.openFootball(after, E.schoolOf(after)), null);
  after.year = q.finish;
  assert.equal(VB.openFootball(after, E.schoolOf(after)).piece, 'deck');
  assert.equal(V.seats(v), seats + q.seats);
  assert.equal(v.zones.east.deck, 1);
  assert.equal(v.opened, 1);
  assert.ok(E.schoolOf(after).attributes.facilities > facilities, 'an opening lifts facilities');
  E.validateWorld(after);
});

test('both sports build their venue through the one venue model', () => {
  const w = clone(),
    football = E.venuePlans(w, 'football', w.user),
    basketball = E.venuePlans(w, 'basketball', w.user);
  const pieces = (list) => list.map((p) => p.slot + ':' + p.piece).join(' ');
  assert.equal(pieces(football), pieces(basketball), 'the same zones and pieces');
  assert.equal(E.venueOf(w, 'football', w.user).sport, 'football');
  assert.equal(E.venueOf(w, 'basketball', w.user).sport, 'basketball');
  // one build at a time in each venue, and each sport's venue on its own
  E.schoolOf(w).cash = 1e9;
  const one = E.act(w, {
    type: 'venueBuild',
    sport: 'basketball',
    slot: 'concourse',
    piece: 'concourse',
  });
  assert.ok(E.venuePlan(one, 'basketball', one.user, 'lounge', 'lounge').blocked);
  assert.equal(E.venuePlan(one, 'football', one.user, 'east', 'deck').blocked, null);
});

test('a deck pays back only when the house is full, and staff-run schools build what pays first', () => {
  const w = clone(),
    v = E.schoolOf(w).venue,
    q = V.quote(v, 'east', 'deck', w.year, { budget: 100e6 }),
    seats = V.builtSeats(v),
    day = { games: 7, perFan: 80, budget: 100e6 };
  const at = (fill, away = 0) => ({ ...day, sold: seats * fill, wanted: seats * fill + away });
  // with empty seats today the new seats sit empty: the deck earns only its opening lift, and
  // even with boosters paying the most they can it never pays back within staff's patience
  assert.ok(VB.paybackOf(V.worth(v, q, at(0.8)), q.cost * 0.4, 0) > V.LIFE.deck / 2);
  assert.ok(V.worth(v, q, at(1, q.seats)) > V.worth(v, q, at(0.8)) + q.seats * 80 * 6);
  // a staff-run school starts the piece with the fastest payback it can afford
  const cpu = w.schools.find((s) => s.name !== w.user && !s.venue.build),
    open = E.venuePlans(w, 'football', cpu.name)
      .filter((p) => !p.blocked && p.payback && p.payback <= V.LIFE[p.piece] / 2)
      .sort((a, b) => a.payback - b.payback || a.cost - b.cost);
  const built = VB.cpuBuild(w, 'football', cpu.name, 1e9, 0);
  if (open.length) assert.equal(built.slot + built.piece, open[0].slot + open[0].piece);
  else assert.equal(built, null);
  assert.equal(VB.cpuBuild(w, 'football', cpu.name, 0, 0), null, 'no money, no build');
});

test('a worn zone costs demand, and only its first opening lifts the school', () => {
  const v = structuredClone(E.schoolOf(clone()).venue);
  for (const z of E.VENUE_ZONES) v.zones[z].age = 5;
  const fresh = V.demand(v);
  v.zones.south.age = 25;
  assert.ok(V.demand(v) < fresh, 'a sideline past ten seasons costs demand');
  v.zones.south.age = 9;
  assert.equal(V.demand(v), fresh, 'no zone wears before ten seasons');
  // a new student section lifts fans; moving it lifts nothing; a renovation lifts what had worn
  const build = (slot, piece, level = 1) => ({ slot, piece, level, cost: 1, finish: 2030 });
  const moved = { ...v, students: 'east', section: 1 },
    none = { ...v, students: null, section: 0 };
  assert.ok(V.openingLift(none, build('west', 'students')).fans > 0);
  assert.equal(V.openingLift(moved, build('west', 'students')).fans, 0);
  v.zones.north.age = 10;
  v.zones.east.age = 20;
  assert.ok(V.openingLift(v, build('east', 'renovation')).fans > 0);
  // a part not yet worn can't be renovated and would give nothing back
  assert.deepEqual(V.openingLift(v, build('north', 'renovation')), { facilities: 0, fans: 0 });
  assert.equal(
    V.quote(v, 'north', 'renovation', 2026, { budget: 1e8 }).blocked,
    'This part is still new.',
  );
  assert.equal(V.quote(v, 'east', 'renovation', 2026, { budget: 1e8 }).blocked, null);
  // a level that can never be built reads as fully built, whatever else blocks it
  v.zones.south.premium = 2;
  assert.equal(V.quote(v, 'south', 'premium', 2026, { budget: 1e8 }).blocked, 'Fully built.');
});

test('a game turns away the fans a full house can’t hold, and only they fill a new deck', () => {
  const w = clone(),
    s = E.schoolOf(w),
    v = s.venue,
    q = V.quote(v, 'east', 'deck', w.year, { budget: 100e6 }),
    seats = V.builtSeats(v),
    day = { games: 7, perFan: 80, budget: 100e6 };
  const full = V.worth(v, q, { ...day, sold: seats, wanted: seats });
  assert.ok(VB.paybackOf(full, q.cost * 0.4, 0) > V.LIFE.deck / 2, 'nobody turned away');
  // a few big games turning fans away fill the deck at those games only
  const each = [seats + q.seats, seats + q.seats, seats, seats, seats, seats, seats];
  assert.equal(
    V.worth(v, q, { ...day, sold: seats, wanted: seats, each }) - full,
    Math.round((q.seats * 2 * 80 * 7) / 7),
  );
  // the gate records them
  const g = w.season.games.find((x) => x.home === s.name && !x.neutral),
    gate = require('../' + dir + '/matchups.js').gateRevenue(w, g, true);
  assert.ok(Number.isInteger(gate.turnedAway) && gate.turnedAway >= 0);
  if (gate.turnedAway)
    assert.equal(gate.attendance, gate.capacity, 'only a full house turns fans away');
});

test('a save’s venue is checked: levels, zones and its build', () => {
  for (const mutate of [
    (w) => (E.schoolOf(w).venue.zones.east.deck = 3),
    (w) => (E.schoolOf(w).venue.students = 'south'),
    (w) => (E.schoolOf(w).venue.section = 3),
    (w) =>
      (E.schoolOf(w).venue.build = {
        slot: 'nowhere',
        piece: 'deck',
        level: 1,
        cost: 1,
        finish: w.year,
      }),
    (w) => delete E.schoolOf(w).venue,
  ]) {
    const w = clone();
    mutate(w);
    assert.throws(() => E.validateWorld(w));
  }
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}

test('boosters carry part of every build, and their season of raising money closes no seats', () => {
  const w = clone(),
    s = E.schoolOf(w);
  s.cash = 1e9;
  const q = E.venuePlan(w, 'football', w.user, 'east', 'deck'),
    seats = V.seats(s.venue);
  // payback counts the school's own share once boosters chip in
  assert.ok(q.donors > 0);
  assert.equal(q.payback, VB.paybackOf(q.worth, q.cost - q.donors, q.lost));
  const after = E.act(w, {
      type: 'venueBuild',
      sport: 'football',
      slot: 'east',
      piece: 'deck',
      campaign: true,
    }),
    v = E.schoolOf(after).venue;
  assert.equal(E.schoolOf(after).cash, s.cash - (q.cost - q.donors));
  assert.equal(V.seats(v), seats, 'raising money closes nothing');
  V.age(v);
  assert.equal(V.seats(v), seats - q.closes, 'the work starts the next season');
  E.validateWorld(after);
  // staff-run schools fund their builds the same way
  const cpu = w.schools.find((x) => x.name !== w.user && !x.venue.build),
    built = VB.cpuBuild(w, 'football', cpu.name, 1e9, 0);
  if (built) {
    const b = cpu.venue.build;
    assert.equal(built.cost, b.cost - (b.donors ?? 0));
  }
});

test('fans in both sports remember a season of pricey tickets, and staff weigh it', () => {
  assert.equal(V.priceWear(1), 0);
  assert.equal(V.priceWear(0.8), 0);
  assert.ok(V.priceWear(1.5) > V.priceWear(1.2));
  // the gate's best price loses to a cheaper one once the fans it drives off cost enough
  const options = [1, 1.6].map((price) => ({ price, ratio: price })),
    season = (price) => price * 100;
  assert.equal(V.staffPrice(options, season, 0), 1.6);
  assert.equal(V.staffPrice(options, season, 50), 1);
  // football fans feel the season's home price against a fair one
  const w = clone(),
    s = E.schoolOf(w),
    fair = FANS.fairTicket(w, s.name);
  s.ticket = fair;
  const even = FANS.nextChange(w, s.name, 0).change;
  s.ticket = Math.round(fair * 1.6);
  for (const g of w.season.games) delete g.ticketPrice;
  assert.ok(FANS.nextChange(w, s.name, 0).change < even);
});

test('a big brand sells out where a small one has room, and giants rarely grow', () => {
  const X = require('../' + dir + '/matchups.js');
  assert.equal(X.brandDraw(50), 0);
  assert.ok(X.brandDraw(90) > X.brandDraw(70));
  // a seat past 100,000 costs far more than one at a 90,000-seat stadium
  const w = clone(),
    v = structuredClone(E.schoolOf(w).venue),
    at = (seats) =>
      V.seatPrice({
        ...v,
        base: seats,
        zones: Object.fromEntries(E.VENUE_ZONES.map((z) => [z, { ...v.zones[z], deck: 0 }])),
      });
  assert.ok(at(110000) > at(90000) * 1.8);
});

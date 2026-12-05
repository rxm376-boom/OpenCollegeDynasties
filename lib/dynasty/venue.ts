// The Football Stadium and the Basketball Arena, built piece by piece. One model serves both
// sports: four zones around the field or court (two sides, two ends), each with its deck and its
// premium level, a student section on one end, and three venue-wide pieces (the video board, the
// concourse and the recruit lounge). A build takes one or two seasons; while a zone is being
// built its lower seats are closed. Prices, upkeep and effects are read from here by the gate,
// the books, recruiting visits and the 3D campus, so a venue has one source of truth.

export type VenueSport = 'football' | 'basketball';
export const ZONES = ['south', 'north', 'east', 'west'] as const;
/** Seasons a zone stands before it starts to wear. */
export const WEAR_FROM = 10;
export type Zone = (typeof ZONES)[number];
export const WIDE = ['board', 'concourse', 'lounge'] as const;
export type Wide = (typeof WIDE)[number];
export type Slot = Zone | Wide;
export type Piece = 'deck' | 'premium' | 'students' | 'renovation' | Wide;

export type ZoneState = { deck: number; premium: number; age: number };
export type VenueBuild = {
  slot: Slot;
  piece: Piece;
  /** The level the piece reaches when it opens (1 for students and renovations). */
  level: number;
  cost: number;
  /** The season it opens before. */
  finish: number;
  /** What a donor campaign covered. */
  donors?: number;
  /** Boosters are still raising the money: work, and closed seats, wait for the next season. */
  raising?: boolean;
};
export type Venue = {
  sport: VenueSport;
  /** Seats in the lower bowl all the way around, set when the school is founded. */
  base: number;
  zones: Record<Zone, ZoneState>;
  /** The end that holds the student section, if one is built, and how big it is (0 to 2). */
  students: Zone | null;
  section: number;
  board: number;
  concourse: number;
  lounge: number;
  build: VenueBuild | null;
  /** Builds opened so far: how boosters see that the venue grew. */
  opened: number;
};

export const SIDES: Zone[] = ['south', 'north'];
export const ENDS: Zone[] = ['east', 'west'];
export const isSide = (z: Zone) => z === 'south' || z === 'north';
export const isZone = (s: unknown): s is Zone => ZONES.includes(s as Zone);
export const isWide = (s: unknown): s is Wide => WIDE.includes(s as Wide);

export const MAX: Record<Piece, number> = {
  deck: 2,
  premium: 2,
  students: 2,
  renovation: 1,
  board: 3,
  concourse: 3,
  lounge: 3,
};

/** What each zone and piece is called on screen. */
export const ZONE_LABEL: Record<VenueSport, Record<Zone, string>> = {
  football: {
    south: 'South Sideline',
    north: 'North Sideline',
    east: 'East End Zone',
    west: 'West End Zone',
  },
  basketball: {
    south: 'South Sideline',
    north: 'North Sideline',
    east: 'East Baseline',
    west: 'West Baseline',
  },
};
export const VENUE_NAME: Record<VenueSport, string> = {
  football: 'Football Stadium',
  basketball: 'Basketball Arena',
};
export function pieceLabel(sport: VenueSport, zone: Slot, piece: Piece) {
  if (piece === 'deck') return 'Upper Deck';
  if (piece === 'premium') return isZone(zone) && isSide(zone) ? 'Suites' : 'Club Seats';
  if (piece === 'students') return 'Student Section';
  if (piece === 'renovation') return 'Renovation';
  if (piece === 'board') return sport === 'football' ? 'Video Board' : 'Center-Hung Board';
  if (piece === 'concourse') return 'Concourse';
  return 'Recruit Lounge';
}

// ---- Seats ------------------------------------------------------------------------------------
/** Each zone's share of the lower bowl. */
const ZONE_SHARE: Record<Zone, number> = { south: 0.3, north: 0.3, east: 0.2, west: 0.2 };
/** Seats one level of a deck adds to a zone: a side carries more than an end. */
export function deckSeats(v: Venue, z: Zone) {
  const share = isSide(z) ? 0.13 : 0.08,
    floor = v.sport === 'football' ? (isSide(z) ? 2500 : 1500) : isSide(z) ? 500 : 300;
  return Math.max(floor, Math.round((v.base * share) / 100) * 100);
}
/** Premium seats one level holds: suites on a side, club seats on an end. */
export function premiumSeats(v: Venue, z: Zone) {
  return Math.round((v.base * (isSide(z) ? 0.012 : 0.03)) / 10) * 10;
}
/** Seats a piece closes while it is built: the rows a deck ties in over, or the seats suites and
 * club seats are carved from. The rest of the zone stays open. */
export function closing(v: Venue, z: Zone, piece: Piece) {
  return piece === 'deck' ? deckSeats(v, z) : piece === 'premium' ? premiumSeats(v, z) : 0;
}
/** Seats closed right now for the build under way. */
export function closedSeats(v: Venue) {
  const b = v.build;
  return b && !b.raising && isZone(b.slot) ? closing(v, b.slot, b.piece) : 0;
}
/** Seats that sell now: the lower bowl and every deck, less any closed for a build. */
export function seats(v: Venue) {
  return v.base + ZONES.reduce((n, z) => n + v.zones[z].deck * deckSeats(v, z), 0) - closedSeats(v);
}
/** Seats once every build has opened. */
export const builtSeats = (v: Venue) => seats({ ...v, build: null });

// ---- Starting venue ---------------------------------------------------------------------------
/**
 * A school's venue on day one, from its seat count and how big a program it is. Big stadiums
 * already carry sideline decks and suites; every venue starts with a concourse and a board sized
 * to its program.
 */
export function startVenue(
  sport: VenueSport,
  totalSeats: number,
  appeal: number,
  name = '',
): Venue {
  const big = sport === 'football' ? totalSeats >= 60000 : totalSeats >= 12000,
    huge = sport === 'football' ? totalSeats >= 90000 : totalSeats >= 16000;
  // each zone has stood a different time, from the school's name: 2 to 22 seasons
  const zones = Object.fromEntries(
    ZONES.map((z) => [z, { deck: 0, premium: 0, age: 2 + (hash(name + ':' + z) % 21) }]),
  ) as Record<Zone, ZoneState>;
  const students = totalSeats >= (sport === 'football' ? 20000 : 4000);
  const v: Venue = {
    sport,
    base: totalSeats,
    zones,
    students: students ? 'east' : null,
    section: students ? 1 : 0,
    board: appeal >= 80 ? 3 : appeal >= 60 ? 2 : 1,
    // the concourse is sized to the program like the board; every venue opens with the standard
    // lounge, and building past it is the school's choice
    concourse: appeal >= 75 ? 2 : 1,
    lounge: 1,
    build: null,
    opened: 0,
  };
  if (big)
    for (const z of SIDES) {
      v.zones[z].deck = huge ? 2 : 1;
      v.zones[z].premium = huge ? 2 : 1;
    }
  // the lower bowl is what remains of the seat count once the decks are taken out
  for (let i = 0; i < 4; i++)
    v.base = Math.max(
      sport === 'football' ? 3000 : 1000,
      totalSeats - ZONES.reduce((n, z) => n + v.zones[z].deck * deckSeats(v, z), 0),
    );
  return v;
}

/** A small stable number from a name. */
function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

// ---- Prices, timing and upkeep ----------------------------------------------------------------
export type Terms = {
  /** The budget shares are priced from: football's recurring budget or basketball revenue. */
  budget: number;
  /** Tree discounts: a design-build office, a capital campaign, efficient operations. */
  sooner?: boolean;
  cheaper?: boolean;
  lean?: boolean;
  /** The second level of suites and club seats needs the premium-seating node. */
  premiumNode?: boolean;
};
/** Shares of the budget a level costs, for pieces that aren't priced per seat. */
const SHARE: Record<Exclude<Piece, 'deck'>, number> = {
  premium: 0.1,
  students: 0.03,
  renovation: 0.0,
  board: 0.04,
  concourse: 0.08,
  lounge: 0.06,
};
const roundTo = (n: number, step: number) => Math.max(step, Math.round(n / step) * step);
/** What one seat of a new deck costs: dearer as a venue grows, and far dearer once the venue
 * it makes is past the biggest there are (100,000 seats, or 20,000 for an arena). `added` is
 * the deck's seats. */
export function seatPrice(v: Venue, added = 0) {
  const now = builtSeats(v) + added,
    // past the biggest venues there are, every seat climbs higher above a bowl that is already
    // the tallest it can be, and the price climbs with it
    giant = v.sport === 'football' ? MEGA.football : MEGA.basketball,
    over = 1 + Math.max(0, now - giant) / (giant / 10);
  return (
    (v.sport === 'football' ? 4000 * (1 + Math.max(0, now - 50000) / 100000) : 12000 + now * 0.3) *
    over
  );
}
/** The size of the biggest venues: seats past it cost far more. */
const MEGA = { football: 100000, basketball: 20000 };
/** Seasons a piece takes: decks and premium levels two, everything else one. */
export const buildSeasons = (piece: Piece) => (piece === 'deck' || piece === 'premium' ? 2 : 1);

export type Quote = {
  slot: Slot;
  piece: Piece;
  level: number;
  cost: number;
  finish: number;
  /** Yearly upkeep the piece adds. */
  upkeep: number;
  /** Seasons it takes to build. */
  seasons: number;
  /** Seats it adds once open, and closes while it is built. */
  seats: number;
  closes: number;
  blocked: string | null;
};
/** The next level of a piece in a slot: its price, when it opens and why it can't be built. */
export function quote(v: Venue, slot: Slot, piece: Piece, year: number, t: Terms): Quote {
  const z = isZone(slot) ? slot : null,
    level =
      piece === 'renovation'
        ? 1
        : piece === 'students'
          ? // a new section or a move keeps its size; building on the one there makes it bigger
            v.students === z
            ? v.section + 1
            : Math.max(1, v.section)
          : z
            ? v.zones[z][piece as 'deck' | 'premium'] + 1
            : v[piece as Wide] + 1;
  let cost: number;
  if (piece === 'deck' && z) cost = deckSeats(v, z) * seatPrice(v, deckSeats(v, z));
  else if (piece === 'renovation' && z)
    cost =
      t.budget *
      0.3 *
      ZONE_SHARE[z] *
      (1 + builtSeats(v) / (v.sport === 'football' ? 100000 : 20000));
  else cost = t.budget * SHARE[piece as Exclude<Piece, 'deck'>] * level;
  cost = roundTo(cost * (t.cheaper ? 0.8 : 1), 50000);
  const seasons = Math.max(1, buildSeasons(piece) - (t.sooner ? 1 : 0));
  const blocked = (() => {
    // what can never be built here comes first, so the board can leave those rows out
    if (piece === 'deck' || piece === 'premium' || piece === 'students' || piece === 'renovation')
      if (!z) return 'Pick a part of the ' + VENUE_NAME[v.sport].toLowerCase() + '.';
    if (piece === 'students' && z && isSide(z)) return 'A student section goes on an end.';
    if (piece !== 'renovation' && level > MAX[piece]) return 'Fully built.';
    if (v.build) return 'A build is already under way.';
    if (piece === 'premium' && z && v.zones[z].premium >= 1 && !t.premiumNode)
      return 'Needs Premium Seating in the school tree.';
    if (piece === 'renovation' && z && v.zones[z].age <= WEAR_FROM)
      return 'This part is still new.';
    return null;
  })();
  return {
    slot,
    piece,
    level,
    cost,
    finish: year + seasons,
    seasons,
    upkeep: pieceUpkeep(v, piece, z && piece === 'deck' ? deckSeats(v, z) : 0, t),
    seats: piece === 'deck' && z ? deckSeats(v, z) : 0,
    closes: z ? closing(v, z, piece) : 0,
    blocked,
  };
}
/** Yearly upkeep of a seat, and of one premium or venue-wide level per seat in the venue. */
const SEAT_UPKEEP = { football: 55, basketball: 40 },
  LEVEL_UPKEEP = { football: 4, basketball: 8 };
function pieceUpkeep(v: Venue, piece: Piece, seatCount: number, t: Terms) {
  const k = t.lean ? 0.7 : 1;
  if (piece === 'deck') return Math.round(seatCount * SEAT_UPKEEP[v.sport] * k);
  if (piece === 'renovation' || piece === 'students') return 0;
  return roundTo(builtSeats(v) * LEVEL_UPKEEP[v.sport] * k, 10000);
}
/** What the venue costs to keep up each year: its seats and every premium and wide level. */
export function upkeep(v: Venue, lean = false) {
  const k = lean ? 0.7 : 1,
    seats = builtSeats(v),
    // premium levels, and every wide level past the first that any venue has
    levels =
      ZONES.reduce((n, z) => n + v.zones[z].premium, 0) +
      (v.board - 1) +
      (v.concourse - 1) +
      (v.lounge - 1);
  return Math.round((seats * SEAT_UPKEEP[v.sport] + levels * seats * LEVEL_UPKEEP[v.sport]) * k);
}

/** Starts a build. The caller has already taken the money. */
export function start(v: Venue, q: Quote, donors?: number, campaign = false) {
  if (q.blocked) throw Error(q.blocked);
  v.build = {
    slot: q.slot,
    piece: q.piece,
    level: q.level,
    cost: q.cost,
    finish: q.finish + (campaign ? 1 : 0),
    ...(donors ? { donors } : {}),
    ...(campaign ? { raising: true } : {}),
  };
}
/** Opens a finished build. Returns what opened, or null. */
export function open(v: Venue, year: number) {
  const b = v.build;
  if (!b || b.finish > year) return null;
  const z = isZone(b.slot) ? b.slot : null;
  if (b.piece === 'students' && z) {
    v.students = z;
    v.section = b.level;
  } else if (b.piece === 'renovation' && z) v.zones[z].age = 0;
  else if ((b.piece === 'deck' || b.piece === 'premium') && z) {
    v.zones[z][b.piece] = b.level;
    v.zones[z].age = 0;
  } else if (isWide(b.piece)) v[b.piece] = b.level;
  v.build = null;
  v.opened++;
  return b;
}
/** A year older: every zone wears, more slowly with a landmark venue. */
export function age(v: Venue, landmark = false) {
  for (const z of ZONES) v.zones[z].age += landmark ? 0.5 : 1;
  // a donor campaign's season of raising money is over: the work starts
  if (v.build?.raising) delete v.build.raising;
}
/** Builds opened and under way: grows each time the school starts building. */
export const progress = (v: Venue) => v.opened + (v.build ? 1 : 0);
/** The venue's average age, in seasons. */
export const meanAge = (v: Venue) => ZONES.reduce((n, z) => n + v.zones[z].age, 0) / ZONES.length;

// ---- Effects ----------------------------------------------------------------------------------
/** Demand an aging zone costs: nothing for its first ten seasons, then more each season, by the
 * zone's share of the house. */
export const wear = (v: Venue, z: Zone) =>
  ZONE_SHARE[z] * Math.max(0, v.zones[z].age - WEAR_FROM) * 0.004;
/** How worn a zone is, 0 until it is ten seasons old and 1 by twenty: what renovating it gives
 * back. */
export const wornShare = (v: Venue, z: Zone) =>
  Math.min(1, Math.max(0, v.zones[z].age - WEAR_FROM) / 10);
/** Ticket demand the venue adds: a student section and a bigger board fill seats; worn zones
 * lose some. A venue with one board, no student section and no worn zone adds nothing. */
export function demand(v: Venue) {
  return (
    STUDENT_DEMAND[v.section] + (v.board - 1) * 0.01 - ZONES.reduce((n, z) => n + wear(v, z), 0)
  );
}
/** Demand a student section adds, by its size. */
const STUDENT_DEMAND = [0, 0.015, 0.025];
/** What each fan spends beyond the ticket over a standard concourse. */
export const spendPerFan = (v: Venue) => (v.concourse - 1) * 3;
/** Premium seats' extra spend in a full house, per game: suites and club seats. */
export function premiumPerGame(v: Venue) {
  const [suite, club] = v.sport === 'football' ? [220, 75] : [120, 45];
  return ZONES.reduce(
    (n, z) => n + v.zones[z].premium * premiumSeats(v, z) * (isSide(z) ? suite : club),
    0,
  );
}
/** What the recruit lounge and a big student section add to an official visit's impression,
 * against a standard lounge and section. */
export const visitLift = (v: Venue) => v.lounge - 1 + Math.max(0, v.section - 1) * 0.5;
/**
 * What opening a build does to the school: facilities grade and fan support. A piece lifts the
 * school once, when it is new: moving the student section lifts nothing, and a renovation lifts
 * as much as the zone had worn.
 */
export function openingLift(v: Venue, b: VenueBuild) {
  const z = isZone(b.slot) ? b.slot : null,
    worn = z ? wornShare(v, z) : 0;
  if (b.piece === 'renovation')
    return { facilities: Math.round(3 * worn), fans: Math.round(3 * worn) };
  if (b.piece === 'students')
    return { facilities: 0, fans: v.students === z ? 1 : v.students ? 0 : 2 };
  return {
    facilities: b.piece === 'lounge' ? 2 : b.piece === 'deck' ? 1 : 0,
    fans: b.piece === 'deck' ? 2 : b.piece === 'board' ? 1 : 0,
  };
}

/** Seasons a piece earns before it needs doing again: the most a school waits for it to pay
 * back. A deck stands for a generation; a board or a lounge dates in a decade. */
export const LIFE: Record<Piece, number> = {
  deck: 30,
  premium: 20,
  students: 20,
  renovation: 20,
  board: 10,
  concourse: 15,
  lounge: 10,
};
/** What a season of one point of facilities grade and of fan support is worth to a program, as
 * a share of its budget: recruits and boosters notice both. */
const LIFT_VALUE = { facilities: 0.002, fans: 0.001 };
/** A season of home games: how many, the fans who came and who wanted a seat each game, what a
 * fan brings in, and what the school values a recruiting edge at. */
export type GameDays = {
  games: number;
  sold: number;
  wanted: number;
  /** Who wanted a seat at each game, when the schedule is known: a big game can turn fans away
   * in a season whose average house has room. */
  each?: number[];
  perFan: number;
  budget: number;
};
/** The fans who wanted a seat, game by game, or the season's average when that's all there is. */
const wants = (g: GameDays) => (g.each?.length ? g.each : [g.wanted]);
/** Fans a game gains on average from more demand or more seats, against the house today. */
function gain(v: Venue, g: GameDays, more: { demand?: number; seats?: number }) {
  const now = builtSeats(v),
    list = wants(g);
  return (
    list.reduce((n, x) => {
      const wanted = x + (more.demand ?? 0) * now;
      return n + Math.min(now + (more.seats ?? 0), wanted) - Math.min(now, x);
    }, 0) / list.length
  );
}
/** Gate a build costs while it closes seats: the fans who can't get in, every season it takes. */
export function closedLoss(v: Venue, q: Quote, g: GameDays) {
  if (!q.closes) return 0;
  const now = builtSeats(v),
    list = wants(g),
    lost =
      list.reduce((n, x) => n + Math.min(now, x) - Math.min(now - q.closes, x), 0) / list.length;
  return Math.round(lost * g.perFan * g.games * q.seasons);
}
/**
 * What a piece is worth a season once open, in dollars: fans turned away today who get a new
 * seat, premium spend at today's fill, the concourse, fans the board and students bring, and
 * what the lounge and a renovation do for recruiting and the program, less the upkeep it adds.
 * CPU schools build what pays back fastest, and the player sees the same number.
 */
export function worth(v: Venue, q: Quote, g: GameDays) {
  const z = isZone(q.slot) ? q.slot : null,
    fill = Math.min(1, g.sold / Math.max(1, builtSeats(v)));
  let fans = 0,
    money = 0;
  if (q.piece === 'deck') fans = gain(v, g, { seats: q.seats });
  else if (q.piece === 'premium' && z) {
    const [suite, club] = v.sport === 'football' ? [220, 75] : [120, 45];
    money = premiumSeats(v, z) * (isSide(z) ? suite : club) * fill;
  } else if (q.piece === 'concourse') money = g.sold * 3;
  else if (q.piece === 'board') fans = gain(v, g, { demand: 0.01 });
  else if (q.piece === 'students')
    fans =
      v.students && v.students !== z
        ? 0
        : gain(v, g, { demand: STUDENT_DEMAND[q.level] - STUDENT_DEMAND[v.section] });
  else if (q.piece === 'lounge') money = (g.budget * 0.006) / g.games;
  else if (q.piece === 'renovation' && z) fans = gain(v, g, { demand: wear(v, z) });
  // what its opening lift is worth to the program: prestige with recruits, and a bigger fan base
  const lift = openingLift(v, q),
    program = g.budget * (lift.facilities * LIFT_VALUE.facilities + lift.fans * LIFT_VALUE.fans);
  return Math.round((fans * g.perFan + money) * g.games + program - q.upkeep);
}

/**
 * What a piece adds once it opens, as a figure and what it counts: the board's row, the opening
 * news and the ribbon cutting all say the same thing. `v` is the venue before it opens.
 */
export function added(v: Venue, slot: Slot, piece: Piece, level: number) {
  const z = isZone(slot) ? slot : null,
    n = (x: number) => '+' + x.toLocaleString('en-US');
  if (piece === 'deck' && z) return { value: n(deckSeats(v, z)), caption: 'Seats' };
  if (piece === 'premium' && z) return { value: n(premiumSeats(v, z)), caption: 'Premium Seats' };
  if (piece === 'renovation') return { value: 'Like New', caption: 'Renovation' };
  if (piece === 'students' && v.students && v.students !== z)
    return { value: 'Moved', caption: 'Student Section' };
  return {
    value: `Level ${level}`,
    caption: pieceLabel(v.sport, slot, piece),
    level: { value: level, max: MAX[piece] },
  };
}

/** Every piece the player can build next, slot by slot. */
export function options(v: Venue, year: number, t: Terms) {
  const out: Quote[] = [];
  for (const z of ZONES) {
    out.push(quote(v, z, 'deck', year, t), quote(v, z, 'premium', year, t));
    if (!isSide(z)) out.push(quote(v, z, 'students', year, t));
    out.push(quote(v, z, 'renovation', year, t));
  }
  for (const p of WIDE) out.push(quote(v, p, p, year, t));
  return out;
}

// ---- Ticket prices ----------------------------------------------------------------------------
/** Fan support a season of tickets over a fair price costs, by how far over: the same in both
 * sports. `ratio` is the price against a fair price. */
export const priceWear = (ratio: number) => Math.max(0, ratio - 1) * 4;
/** Seasons a fan point lost to prices keeps costing the gate before fans come back. */
const PRICE_MEMORY = 3;
/**
 * The price staff set: the one with the best season of gate, less what the fans that price
 * drives off would have brought in. `season` is a price's season of gate; `perPoint` is what a
 * point of fan support brings in a season.
 */
export function staffPrice(
  options: { price: number; ratio: number }[],
  season: (price: number) => number,
  perPoint: number,
) {
  return options
    .map((o) => ({
      price: o.price,
      value: season(o.price) - priceWear(o.ratio) * perPoint * PRICE_MEMORY,
    }))
    .sort((a, b) => b.value - a.value)[0].price;
}

// A school's campus spec from the dynasty as it stands: its stadium and arena zone by zone, the
// other buildings from their levels, and the school's own colors, names and logo. The 3D builders
// read only the spec, so the Facilities screen, a build's preview and the broadcast agree.
import * as E from '../../../lib/dynasty/engine';
import { schoolAbbr } from '../../../lib/dynasty/logos';
import { schoolColors } from '../../../lib/dynasty/school-colors';
import { schoolFact as hoopsFact } from '../../../lib/dynasty/hoops/data';
import type { CampusSpec, StandZone, ZoneState } from './spec';
import type { Brand } from './textures';
import type { ShotName } from './picture';

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, Math.round(n)));
const level = (grade: number) => (grade >= 88 ? 3 : grade >= 72 ? 2 : 1);

/** The venue a build would leave: the piece opened at its next level. */
export function withBuild(
  v: E.Venue,
  slot: E.VenueSlot,
  piece: E.VenuePiece,
  level: number,
): E.Venue {
  const next: E.Venue = { ...v, zones: { ...v.zones }, build: null };
  if (piece === 'students' && E.isVenueZone(slot)) {
    next.students = slot;
    next.section = level;
  } else if ((piece === 'deck' || piece === 'premium') && E.isVenueZone(slot))
    next.zones[slot] = { ...v.zones[slot], [piece]: level, age: 0 };
  else if (piece === 'renovation' && E.isVenueZone(slot))
    next.zones[slot] = { ...v.zones[slot], age: 0 };
  else if (piece === 'board' || piece === 'concourse' || piece === 'lounge') next[piece] = level;
  return next;
}

/** The part of the venue a build is closing (a deck or premium level going up) or working on (a
 * one-season job). */
function sites(v: E.Venue) {
  const b = v.build,
    z = b && E.isVenueZone(b.slot) ? b.slot : null,
    big = !!b && (b.piece === 'deck' || b.piece === 'premium');
  return { building: big ? z : null, work: !big ? z : null };
}
function zonesOf(v: E.Venue) {
  const { building, work } = sites(v);
  return Object.fromEntries(
    E.VENUE_ZONES.map((z) => [
      z,
      {
        upper: v.zones[z].deck,
        premium: v.zones[z].premium,
        building: building === z,
        closed: building === z,
        work: work === z,
        age: Math.round(v.zones[z].age),
      },
    ]),
  ) as Record<StandZone, ZoneState>;
}
function stadiumOf(v: E.Venue, crowd: number): NonNullable<CampusSpec['stadium']> {
  return {
    lowerRows: clamp(18 + v.base / 1500, 22, 60),
    zones: zonesOf(v),
    students: v.students as StandZone | null,
    section: v.section,
    crowd: Math.round(crowd * 20) / 20,
    videoBoard: v.board,
    concourse: v.concourse,
    lounge: v.lounge,
    pressBox: v.zones.south.deck > 0,
  };
}
function arenaOf(v: E.Venue, crowd: number): CampusSpec['arena'] {
  return {
    lowerRows: clamp(10 + v.base / 700, 12, 26),
    zones: zonesOf(v),
    students: v.students as StandZone | null,
    section: v.section,
    building: sites(v).building,
    crowd: Math.round(crowd * 20) / 20,
    videoBoard: v.board,
    concourse: v.concourse,
    lounge: v.lounge,
  };
}
/** A standard arena for a school whose basketball has no venue in this dynasty. */
const BLANK_ARENA: CampusSpec['arena'] = {
  lowerRows: 18,
  zones: {
    south: { upper: 1, premium: 1 },
    north: { upper: 1, premium: 1 },
    east: { upper: 0, premium: 0 },
    west: { upper: 0, premium: 0 },
  },
  students: 'west',
  section: 1,
  building: null,
  crowd: 0.8,
  videoBoard: 2,
  concourse: 1,
  lounge: 1,
};

/**
 * The school's campus now, or with one venue swapped for what a build would leave (`preview`).
 */
export function campusSpec(
  w: E.World,
  school: string,
  preview?: { sport: E.VenueSport; venue: E.Venue },
): CampusSpec {
  const colors = schoolColors(school),
    s = w.schools.find((x) => x.name === school),
    football = preview?.sport === 'football' ? preview.venue : E.peekVenue(w, 'football', school),
    hoops = preview?.sport === 'basketball' ? preview.venue : E.peekVenue(w, 'basketball', school),
    st = w.hoops?.schools.find((x) => x.name === school);
  return {
    school: {
      name: school,
      abbr: schoolAbbr(school),
      nickname:
        (E.schoolFact(school) as { nickname?: string } | undefined)?.nickname ||
        hoopsFact(school)?.mascot ||
        school,
      primary: colors.primary,
      secondary: colors.secondary,
      logo: E.schoolLogo(school),
    },
    stadium: football ? stadiumOf(football, fillOf(w, 'football', school, football)) : null,
    arena: hoops ? arenaOf(hoops, fillOf(w, 'basketball', school, hoops)) : BLANK_ARENA,
    training: s ? level(s.attributes.facilities) : 1,
    strength: s?.strength ?? st?.strength ?? 0,
    practice: st?.practice ?? (s ? 1 : 0),
    academic: s ? level(s.attributes.academics ?? 64) : 1,
  };
}

/** Share of the venue's seats a home game fills: last season's crowd, or this season's so far. */
function fillOf(w: E.World, sport: E.VenueSport, school: string, v: E.Venue) {
  if (!E.hasVenue(w, sport, school)) return 0.8;
  const g = E.venueGameDays(w, sport, school);
  return Math.min(1, g.sold / Math.max(1, E.venueSeats(v)));
}

/**
 * A neutral floor for a tournament game or an early-season event: the standard arena, its court
 * in the event's own plain colors, no school's mark on it.
 */
export function neutralCampus(event: string): CampusSpec {
  return {
    school: {
      name: event,
      abbr: '',
      nickname: event,
      primary: '#1f2a44',
      secondary: '#c8ccd4',
      logo: '',
    },
    stadium: null,
    arena: BLANK_ARENA,
    training: 1,
    strength: 0,
    practice: 0,
    academic: 1,
  };
}

/** The school's brand for the textures, its logo drawn large once so it stays sharp. */
export async function brandOf(spec: CampusSpec): Promise<Brand> {
  let logo: HTMLImageElement | null = null;
  try {
    const img = new Image();
    img.src = spec.school.logo;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 1024;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, 1024, 1024);
    logo = new Image();
    logo.src = c.toDataURL();
    await logo.decode();
  } catch {
    logo = null;
  }
  return { ...spec.school, logo };
}

/** The home stadium for the broadcast: its decks, its lower bowl and the zone closed for a build.
 * A neutral site draws the standard stadium. */
export function stadiumShape(w: E.World, home: string, neutral = false) {
  const v = neutral ? null : E.peekVenue(w, 'football', home);
  if (!v) return undefined;
  const s = stadiumOf(v, 0);
  return {
    decks: {
      south: v.zones.south.deck,
      north: v.zones.north.deck,
      east: v.zones.east.deck,
      west: v.zones.west.deck,
    },
    rows: Math.round(s.lowerRows * 0.5),
    closed: (E.VENUE_ZONES.find((z) => s.zones[z].closed) ?? null) as StandZone | null,
  };
}

/** The shot a build is seen from: the part of the venue it goes on, or the venue whole. */
export function shotFor(sport: 'football' | 'basketball', slot: string, piece: string): ShotName {
  const zone = ['south', 'north', 'east', 'west'].includes(slot) ? slot : null;
  if (sport === 'football') {
    // the video board stands on the west end
    if (piece === 'board') return 'stadium-west';
    return zone ? (`stadium-${zone}` as ShotName) : 'stadium';
  }
  if (piece === 'board') return 'court';
  return zone ? (`court-${zone}` as ShotName) : 'arena';
}

import { active, origin } from './universe';

// Rivalry and tradition catalog: the curated rival pairs, which of them are played every year
// outside a conference, generic trophy names and the tradition list. Trophy and
// tradition names are made up on purpose; the game ships without licensed marks.

// Curated traditional pairings, not a claim that every pair is currently played annually. One list
// for every sport: a school's rivals are the same in football and basketball, and the last pairs
// are schools whose rivalry grew on the court. No school starts with more than three.
export const RIVAL_PAIRS: [string, string][] =
  `Hudson Military Academy|Chesapeake Naval Academy;Hudson Military Academy|Mountain Flight Academy;Chesapeake Naval Academy|Mountain Flight Academy;Akron|State of Kent;Alabama|Auburn Plains;Alabama|Tennessee;State of Boone|Georgia Southern;Arizona|State of Arizona;Arkansas|State of Louisiana;Arkansas|Texas;Auburn Plains|Georgia;Provo|Utah;Provo|State of Utah;State of Muncie|Northern Illinois;Waco|Fort Worth Christian;State of Boise|State of Fresno;State of Bowling Green|Toledo;Berkeley|Palo Alto;Central Michigan|Western Michigan;Central Michigan|Eastern Michigan;Eastern Michigan|Western Michigan;Cincinnati|Oxford Ohio;Cincinnati|Louisville;Upstate Carolina|South Carolina;Colorado|State of Colorado;Colorado|Nebraska;Durham|North Carolina;North Carolina|State of North Carolina;Winston-Salem|State of North Carolina;Miami International|Atlantic Florida;Florida|State of Florida;Florida|Georgia;Florida|Coral Gables;Coral Gables|State of Florida;Coral Gables|Virginia Poly;Georgia|Georgia Poly;Houston|Bayou City;Illinois|Evanston;Illinois|Wabash;Indiana|Wabash;Iowa|State of Iowa;Iowa|Minnesota;Iowa|Wisconsin;Kansas|State of Kansas;Kansas|Missouri;Kentucky|Louisville;State of Louisiana|Mississippi;Lafayette Cajun|Monroe;Louisiana Poly|Hattiesburg;Michigan|State of Michigan;Michigan|State of Ohio;South Bend|Southern California;South Bend|Palo Alto;Minnesota|Wisconsin;State of Mississippi|Mississippi;Nebraska|Oklahoma;Nevada|Las Vegas;New Mexico|State of New Mexico;North Texas|Dallas Methodist;Athens Ohio|Oxford Ohio;Oregon|State of Oregon;Oregon|Washington;State of Pennsylvania|Pittsburgh;State of Pennsylvania|State of Michigan;Dallas Methodist|Fort Worth Christian;State of San Diego|State of Fresno;South Alabama|Troy Alabama;South Florida|Orlando;Tennessee|West End;Texas|Texas Agricultural;Texas|Oklahoma;State of Texas|San Antonio;New Orleans Uptown|State of Louisiana;Birmingham|Hattiesburg;Westwood|Southern California;Massachusetts|Connecticut;Utah|State of Utah;Virginia|Virginia Poly;Western Kentucky|State of Murfreesboro;West Virginia|Pittsburgh;West Virginia|Virginia Poly;West Virginia|Maryland;Washington|State of Washington;Chesapeake Naval Academy|South Bend;Indiana|Kentucky;Cincinnati|Cincinnati Jesuit;Potomac Heights|Syracuse;Main Line|Philadelphia Jesuit;Spokane|Moraga;Spokane|Washington;Dayton|Cincinnati Jesuit`
    .split(';')
    .map((p) => p.split('|') as [string, string]);
export const pairKey = (a: string, b: string) => [a, b].sort().join('|');
/** Catalog pairs are school ids; a world pair key (active names) maps back to them. */
const idKey = (key: string) => pairKey(...(key.split('|').map(origin) as [string, string]));
const CURATED_IDS = new Set(RIVAL_PAIRS.map(([a, b]) => pairKey(a, b)));
export const isCurated = (key: string) => CURATED_IDS.has(idKey(key));
/** The curated pairs, in the active universe's names. */
export const curatedPairs = () => RIVAL_PAIRS.map(([a, b]) => [active(a), active(b)] as const);

/** The biggest series start hotter than the rest. */
const MARQUEE = new Set(
  `Michigan|State of Ohio;Alabama|Auburn Plains;Hudson Military Academy|Chesapeake Naval Academy;Texas|Oklahoma;Florida|Georgia;South Bend|Southern California;Florida|State of Florida;Upstate Carolina|South Carolina;Oregon|Washington;Westwood|Southern California;Texas|Texas Agricultural;State of Mississippi|Mississippi;Provo|Utah;Berkeley|Palo Alto;Georgia|Georgia Poly;Kansas|Missouri;Auburn Plains|Georgia;Alabama|Tennessee;Coral Gables|State of Florida;Oregon|State of Oregon`
    .split(';')
    .map((p) => pairKey(...(p.split('|') as [string, string]))),
);
/** Series played every year outside a conference before the dynasty starts. The scheduler keeps
 * them when the schools sit in different conferences, the same way rivalries split by
 * realignment are kept. */
const ANNUAL_IDS = new Set(
  `Florida|State of Florida;Georgia|Georgia Poly;Upstate Carolina|South Carolina;Kentucky|Louisville;Iowa|State of Iowa;South Bend|Southern California;South Bend|Palo Alto;Chesapeake Naval Academy|South Bend;Hudson Military Academy|Chesapeake Naval Academy;Hudson Military Academy|Mountain Flight Academy;Chesapeake Naval Academy|Mountain Flight Academy;Cincinnati|Oxford Ohio`
    .split(';')
    .map((p) => pairKey(...(p.split('|') as [string, string]))),
);

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
/**
 * Series with a traditional date. Most of the biggest rivalries close the regular season
 * (rivalry week), conference and nonconference alike; a few keep a fixed date in October or
 * September. Weeks count from the opening weekend; 'last' is the final regular-season week.
 * No school appears twice on one date, so these never collide with each other.
 */
const DATED: [string, number | 'last'][] = (
  `Michigan|State of Ohio:last;Alabama|Auburn Plains:last;Georgia|Georgia Poly:last;` +
  `Florida|State of Florida:last;Upstate Carolina|South Carolina:last;Texas|Texas Agricultural:last;` +
  `State of Mississippi|Mississippi:last;Kentucky|Louisville:last;Minnesota|Wisconsin:last;` +
  `Indiana|Wabash:last;Virginia|Virginia Poly:last;North Carolina|State of North Carolina:last;` +
  `Tennessee|West End:last;Arizona|State of Arizona:last;` +
  `Texas|Oklahoma:7;Alabama|Tennessee:8;Florida|Georgia:10;Iowa|State of Iowa:2`
)
  .split(';')
  .map((x) => {
    const [pair, when] = x.split(':'),
      [a, b] = pair.split('|');
    return [pairKey(a, b), when === 'last' ? 'last' : Number(when)];
  });
const DATED_IDS = new Map(DATED);
/** The week a rivalry is traditionally played in a season of `weeks` weeks, or 0 for any week. */
export function traditionalWeek(key: string, weeks: number) {
  const when = DATED_IDS.get(idKey(key));
  if (when === 'last') return weeks;
  return when && when <= weeks ? when : 0;
}
/** The dated series as catalog pairs, for checks. */
export const datedPairs = () => DATED.map(([k, when]) => [k, when] as const);

/** Starting intensity of a curated rivalry, 0–100. */
export const isAnnual = (key: string) => ANNUAL_IDS.has(idKey(key));
export function curatedIntensity(key: string) {
  const id = idKey(key),
    h = hash(id + ':heat') % 13;
  return MARQUEE.has(id) ? 80 + (h % 7) : 50 + h;
}

const METALS = [
  'Iron',
  'Copper',
  'Golden',
  'Silver',
  'Bronze',
  'Brass',
  'Granite',
  'Cedar',
  'Prairie',
  'River',
  'Ridge',
  'Frontier',
  'Heritage',
  'Pioneer',
  'Old Stone',
];
const OBJECTS = [
  'Lantern',
  'Anvil',
  'Bell',
  'Shield',
  'Compass',
  'Spur',
  'Saddle',
  'Plow',
  'Kettle',
  'Drum',
  'Horn',
  'Banner',
  'Chalice',
  'Crown',
  'Rail',
  'Hammer',
  'Oar',
  'Key',
];
/** Every trophy name the generator can produce. */
export const TROPHY_NAMES = METALS.flatMap((m) => OBJECTS.map((o) => 'the ' + m + ' ' + o));
const curatedTrophies = new Map<string, string>();
{
  const used = new Set<string>();
  for (const [a, b] of RIVAL_PAIRS) {
    const key = pairKey(a, b);
    let h = hash(key + ':trophy');
    while (used.has(TROPHY_NAMES[h % TROPHY_NAMES.length])) h++;
    const name = TROPHY_NAMES[h % TROPHY_NAMES.length];
    used.add(name);
    curatedTrophies.set(key, name);
  }
}
const takenByCurated = new Set(curatedTrophies.values());
/** The trophy two schools play for. Curated pairs never share a name. */
export function trophyFor(a: string, b: string) {
  const key = pairKey(origin(a), origin(b)),
    known = curatedTrophies.get(key);
  if (known) return known;
  let h = hash(key + ':trophy');
  for (
    let i = 0;
    i < TROPHY_NAMES.length && takenByCurated.has(TROPHY_NAMES[h % TROPHY_NAMES.length]);
    i++
  )
    h++;
  return TROPHY_NAMES[h % TROPHY_NAMES.length];
}

// Traditions. Each one works through one channel: game-day demand, fan support, recruiting or
// rivalry games. Strength grows from a new tradition's start to 100 once it has taken root.
export type TraditionKind = 'gameday' | 'fans' | 'recruiting' | 'rivalry';
export type Tradition = {
  key: string;
  label: string;
  kind: TraditionKind;
  detail: string;
};
export const TRADITIONS: Tradition[] = [
  {
    key: 'band-march',
    label: "Band's pregame march",
    kind: 'gameday',
    detail: 'The band marches through campus before every home game.',
  },
  {
    key: 'night-lights',
    label: 'Lights-out night games',
    kind: 'gameday',
    detail: 'The stadium goes dark and the crowd lights it back up before night kickoffs.',
  },
  {
    key: 'tailgate-row',
    label: 'Tailgate row',
    kind: 'gameday',
    detail: 'A mile of tents and grills that opens at sunrise on game day.',
  },
  {
    key: 'student-card',
    label: 'Student section card stunt',
    kind: 'gameday',
    detail: 'The student section flips cards into a picture at the start of the fourth quarter.',
  },
  {
    key: 'homecoming-parade',
    label: 'Homecoming parade',
    kind: 'fans',
    detail: 'A town-wide parade the night before homecoming.',
  },
  {
    key: 'fight-song',
    label: 'Fight song sing-along',
    kind: 'fans',
    detail: 'Players and fans sing the fight song together after every home win.',
  },
  {
    key: 'alumni-weekend',
    label: 'Alumni weekend',
    kind: 'fans',
    detail: 'Former players come back for one home game a year and are introduced at midfield.',
  },
  {
    key: 'senior-walk',
    label: 'Senior walk',
    kind: 'recruiting',
    detail: 'Seniors walk through a tunnel of fans and families before their last home game.',
  },
  {
    key: 'legacy-weekend',
    label: 'Legacy weekend',
    kind: 'recruiting',
    detail: 'Recruits spend a weekend with former players and see the trophy room.',
  },
  {
    key: 'walk-of-champions',
    label: 'Walk of champions',
    kind: 'recruiting',
    detail: 'A path outside the stadium with a stone for every title team.',
  },
  {
    key: 'rivalry-bonfire',
    label: 'Rivalry week bonfire',
    kind: 'rivalry',
    detail: 'Students build and light a bonfire the week of the biggest rivalry game.',
  },
  {
    key: 'trophy-parade',
    label: 'Trophy parade',
    kind: 'rivalry',
    detail: 'A rivalry trophy that is won goes on a tour of campus and town.',
  },
];
export const traditionByKey = (key: string) => TRADITIONS.find((t) => t.key === key);
/** A school's starting traditions, chosen from its program tradition score (0–100). */
export function defaultTraditions(school: string, tradition: number): string[] {
  const n = 1 + Number(tradition >= 60) + Number(tradition >= 80),
    out: string[] = [];
  let h = hash(school + ':traditions');
  // One per channel at most, so a school's traditions read as a set.
  const kinds = new Set<TraditionKind>();
  for (let i = 0; out.length < n && i < 40; i++, h = Math.imul(h ^ i, 16777619) >>> 0) {
    const t = TRADITIONS[h % TRADITIONS.length];
    if (out.includes(t.key) || kinds.has(t.kind)) continue;
    kinds.add(t.kind);
    out.push(t.key);
  }
  return out;
}

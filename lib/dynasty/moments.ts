// What just happened, for the presentation layer: the Saturday recap after a sim step, the
// full-screen moments (rivalry trophies, titles, selection day, awards, the season in review)
// and the trophy case. Everything here reads two worlds and never changes either.
import * as E from './engine';
import * as PS from './postseason';
import * as H from './heritage';
import type { Line } from './statistics';
import { hoopsMoments, hoopsRecaps, type HoopsRecap, type SelectionReveal } from './hoops/moments';
import * as CAL from './calendar';
import type { HSport } from './hoops/types';
import * as DM from './det-math';
import competition from './competition';
import * as COMM from './commissioner';
import * as FCS from './fcs';
import { isFcs, isFcsConference } from './divisions';
import * as LR from './league-rules';
import * as CMTE from './committee';
import * as CV from './conference-votes';
import * as OFFICE from './office';
import { STRENGTH_GAIN } from './physique';

export type GameKind = 'regular' | 'title' | 'bowl' | 'playoff';
export type UserResult = {
  id: string;
  week: number;
  kind: GameKind;
  /** Bowl or title game name, or the playoff round. */
  label: string;
  opponent: string;
  home: boolean;
  neutral: boolean;
  won: boolean;
  us: number;
  them: number;
  rivalry: boolean;
  trophy?: string;
  /** The playoff's last game. */
  final?: boolean;
  /** Poll ranks going into the game. */
  rank?: number;
  opponentRank?: number;
};
export type NationalResult = {
  winner: string;
  loser: string;
  winScore: number;
  loseScore: number;
  winnerRank?: number;
  loserRank?: number;
  upset: boolean;
};
export type Recap = {
  year: number;
  weeks: [number, number];
  games: UserResult[];
  rankBefore?: number;
  rankAfter?: number;
  record: { wins: number; losses: number };
  around: NationalResult[];
  /** A playoff step: the round whose other games `around` holds (the player's bye included). */
  round?: string;
  /** A commissioner's recap: every member's games and the members in the poll. */
  office?: OfficeRecap;
};
/** One member's game in a commissioner's recap, from that member's side. */
export type MemberResult = UserResult & { member: string; conference: boolean };
export type OfficeRecap = {
  conference: string;
  results: MemberResult[];
  /** Whether a new poll came out in this step; the ranked members below are from it. */
  poll: boolean;
  /** Members in the top 25 after the step, with the move since before it (null when new). */
  ranked: { name: string; rank: number; move: number | null }[];
  /** Members ranked before the step who dropped out. */
  dropped: string[];
};
export type MomentKind =
  | 'rivalry'
  | 'conference'
  | 'selection'
  | 'bowl-invite'
  | 'bowl'
  | 'playoff'
  | 'champion'
  | 'awards'
  | 'milestone'
  | 'season'
  | 'changes'
  | 'vote';
export type Moment = {
  id: string;
  kind: MomentKind;
  school: string;
  eyebrow: string;
  title: string;
  line?: string;
  /** The moment's main figure, set big in the hero: a final score, a seed, a winner's name. */
  stat?: {
    value: string;
    caption?: string;
    words?: boolean;
    /** A built level out of `max`: the hero shows pips in place of `value`. */
    level?: { value: number; max: number };
  };
  /** The other school of a matchup: the hero is both marks. */
  versus?: string;
  /** Bad news plays on a quiet stage. */
  tone?: 'quiet';
  /** Things asked of the school and whether each was met, as the moment's list. */
  asks?: { title: string; met: boolean }[];
  /** A venue build that just opened: the moment shows the venue with it. */
  venue?: { sport: E.VenueSport; slot: E.VenueSlot; piece: E.VenuePiece };
  /** A trophy to place in the case, when the moment earns one. */
  trophy?: string;
  /** Basketball's Selection Day: the bracket reveal, played in stages. */
  reveal?: SelectionReveal;
  /** A postseason bracket shown full screen: the field when it's set, the champion's run. */
  bracket?: 'fbs' | 'fcs' | 'mbb';
  /** A new season: what the offseason changed. */
  changes?: SeasonChanges;
  /** A member vote the office just held: the question, how each member voted, what it did. */
  vote?: VoteResult;
  /** A commissioner's signing-day summary: the conference, and each member's class by its
   * national rank, best first. */
  classes?: {
    conference: Pick<E.Conference, 'id' | 'name' | 'logo' | 'color' | 'teams'>;
    rows: { name: string; rank: number }[];
  };
};

/** A member vote's result, for its moment. */
export type VoteResult = {
  conference: Pick<E.Conference, 'id' | 'name' | 'logo' | 'color' | 'teams'>;
  yes: string[];
  no: string[];
  need: number;
  passed: boolean;
  /** The commissioner decided alone: `no` are the members who disagree (none when no member
   * view was taken). */
  executive: boolean;
  /** A national committee vote: `yes` and `no` are conferences, the tally their weighted shares
   * (a majority of the weight that voted passes), each drawn by its mark. */
  committee?: {
    yes: number;
    no: number;
    marks: Record<string, Pick<E.Conference, 'id' | 'name' | 'logo' | 'color' | 'teams'>>;
    /** Each conference's share of the vote, by name. */
    shares: Record<string, number>;
  };
};

/**
 * The office decision taken in this step, if any, as its result moment: a member vote with its
 * tally, or the commissioner's own call with the members who disagree.
 */
export function voteMoment(before: E.World, after: E.World): Moment[] {
  const conf = after.commissioner?.conference,
    c = after.conferences.find((x) => x.id === conf),
    b = c?.office?.ballots[0],
    was = before.conferences.find((x) => x.id === conf)?.office?.ballots[0]?.id;
  if (!c || !b || b.id === was) return [];
  return [
    {
      id: 'vote:' + b.id,
      kind: 'vote',
      school: c.teams[0] || after.user,
      eyebrow:
        (b.vote ? (b.passed ? 'Members approve' : 'Members vote it down') : 'Executive decision') +
        ' · ' +
        c.name,
      title: b.title[0].toUpperCase() + b.title.slice(1),
      line: b.passed ? 'In effect now' : 'Nothing changes',
      vote: {
        conference: { id: c.id, name: c.name, logo: c.logo, color: c.color, teams: c.teams },
        yes: b.yes,
        no: b.no,
        need: b.vote && b.area ? OFFICE.votesNeeded(b.yes.length + b.no.length, b.area) : 0,
        passed: b.passed,
        executive: !b.vote,
      },
    },
  ];
}

/**
 * National committee votes decided in this step on a rule the person has a seat for: one they
 * called, or the committee's meeting after the season. The proposing conference's mark leads.
 */
export function committeeMoments(before: E.World, after: E.World): Moment[] {
  const was = new Map((before.committee?.proposals || []).map((p) => [p.id, p]));
  return (after.committee?.proposals || [])
    .filter((p) => p.result && !was.get(p.id)?.result && !!CMTE.seatOf(after, p.topic))
    .map((p) => {
      const r = p.result!,
        mark = (id: string) => CMTE.voterMark(after, id, r.names[id]),
        by = mark(p.by),
        side = (yes: boolean) =>
          // the heaviest seats first: the weight decides the vote, not the count
          Object.entries(r.votes)
            .filter(([, v]) => v === yes)
            .sort(([a], [b]) => r.shares[b] - r.shares[a] || DM.byText(a, b))
            .map(([id]) => mark(id));
      const yes = side(true),
        no = side(false);
      return {
        id: 'committee:' + p.id,
        kind: 'vote' as const,
        school: by.teams[0] || after.user,
        eyebrow: 'National committee' + (p.called ? ' · Vote called' : ''),
        title: CMTE.describe(p)[0].toUpperCase() + CMTE.describe(p).slice(1),
        line: r.passed ? 'Takes effect next season' : 'Nothing changes',
        vote: {
          conference: by,
          yes: yes.map((c) => c.name),
          no: no.map((c) => c.name),
          need: 0,
          passed: r.passed,
          executive: false,
          committee: {
            yes: r.yes,
            no: r.no,
            marks: Object.fromEntries([...yes, ...no].map((c) => [c.name, c])),
            shares: Object.fromEntries(
              Object.keys(r.votes).map((id) => [mark(id).name, r.shares[id]]),
            ),
          },
        },
      };
    });
}

/** One change the offseason made, in either sport ('both' for a rule the sports share). */
export type ChangeRow = {
  id: string;
  /** The sport a league rule touches; none for a conference change, which covers every sport. */
  sport?: 'football' | 'mbb' | 'both';
  school?: string;
  /** The conference behind a conference vote, enough to draw its mark. */
  conference?: Pick<E.Conference, 'id' | 'name' | 'logo' | 'color' | 'teams'>;
  /** Whose change it is (the rule, the school, the conference), shown first. */
  label?: string;
  text: string;
};
export type SeasonChanges = { rules: ChangeRow[]; conferences: ChangeRow[] };

/**
 * What the offseason of `year` changed for the season ahead: league rules the committee adopted
 * (both sports), schools that moved conferences or were removed, and conference votes members
 * passed (game counts, title games, TV splits, tournament fields).
 */
export function seasonChanges(w: E.World, year: number): SeasonChanges {
  const confName = (id: string) =>
      w.conferences.find((c) => c.id === id)?.name ??
      w.hoops?.mbb?.conferences.find((c) => c.id === id)?.name ??
      id,
    rules: ChangeRow[] = (w.committee?.proposals || [])
      .filter((p) => p.year === year && p.result?.passed)
      .map((p) => {
        const [rule, ...to] = CMTE.describe(p).split(': ');
        return {
          id: 'rule:' + p.id,
          sport: LR.RULES[p.topic].sport,
          label: to.length ? rule : undefined,
          text: to.length ? to.join(': ') : rule,
        };
      }),
    moves: ChangeRow[] = (w.membership?.responses || [])
      .filter((r) => r.year === year && r.status === 'accepted')
      .map((r) => ({
        id: 'move:' + r.id,
        school: r.school,
        label: r.school,
        // the move itself, old conference to new; a removal says so
        text:
          (r.kind === 'removal' ? 'Removed: ' : '') +
          stripThe(confName(r.from)) +
          ' → ' +
          stripThe(confName(r.to)),
      })),
    votes: ChangeRow[] = (w.conferenceBallots || [])
      .filter(
        (b) => b.year === year && b.result?.passed && b.kind !== 'invite' && b.kind !== 'remove',
      )
      .map((b) => ({
        id: 'vote:' + b.id,
        conference: markOf(w, b),
        label: CV.conferenceName(w, b),
        // a rule only one sport plays by names that sport, since conference rows carry no icon
        text: ['games', 'hoopsGames', 'hoopsField', 'title'].includes(b.kind)
          ? (b.sport === 'mbb' ? 'Basketball ' : 'Football ') +
            CV.describe(w, b).replace(/^./, (c) => c.toLowerCase())
          : CV.describe(w, b),
      }));
  return { rules, conferences: [...moves, ...votes] };
}
/** A conference vote's conference, as its mark needs it: basketball votes wear football's mark. */
function markOf(w: E.World, b: CV.ConferenceBallot) {
  const id =
      b.sport === 'mbb'
        ? (w.hoops?.mbb?.conferences.find((h) => h.id === b.conference)?.football ?? '')
        : b.conference,
    c = w.conferences.find((x) => x.id === id);
  return c
    ? { id: c.id, name: c.name, logo: c.logo, color: c.color, teams: c.teams.slice(0, 1) }
    : undefined;
}
/** The new season's opening graphic: what changed, when anything did. */
function changesMoment(before: E.World, after: E.World): Moment[] {
  if (after.year <= before.year) return [];
  const changes = seasonChanges(after, before.year);
  if (!changes.rules.length && !changes.conferences.length) return [];
  const n = changes.rules.length + changes.conferences.length;
  return [
    {
      id: 'changes:' + after.year,
      kind: 'changes',
      school: after.user,
      eyebrow: after.year + ' season',
      title: 'What’s changing',
      line:
        n === 1 ? 'One change takes effect this season' : n + ' changes take effect this season',
      changes,
    },
  ];
}

const opponentOf = (g: { home: string; away: string }, team: string) =>
  g.home === team ? g.away : g.home;

const PROJECT_TITLES: Record<string, string> = {
  training: 'New training facilities open',
  strength: 'Strength and nutrition facility opens',
  academic: 'Academic center opens',
};
/** Ribbon cuttings, booster pledges and coaching tree moves for the user's school. */
export function programMoments(before: E.World, after: E.World): Moment[] {
  const u = after.user,
    a = E.schoolOf(before, u),
    b = E.schoolOf(after, u),
    out: Moment[] = [];
  if (a?.project && b && !b.project && after.year > before.year)
    out.push({
      id: `ribbon:${a.project.kind}:${after.year}`,
      kind: 'milestone',
      school: u,
      eyebrow: 'Ribbon cutting',
      title: PROJECT_TITLES[a.project.kind] ?? 'Project complete',
      ...(a.project.kind === 'strength'
        ? {
            stat: {
              value: `Level ${b.strength ?? 0}`,
              caption: 'Strength and Nutrition',
              level: { value: b.strength ?? 0, max: 3 },
            },
          }
        : {}),
      line:
        a.project.kind === 'training'
          ? `Facilities grade ${E.grade(b.attributes.facilities)}, and the building's clock resets`
          : a.project.kind === 'strength'
            ? `+${(b.strength ?? 0) * STRENGTH_GAIN} lb of muscle a year, both sports`
            : `Academics grade ${E.grade(b.attributes.academics ?? 64)}`,
    });
  // a venue build opening, in either sport
  for (const sport of ['football', 'basketball'] as const) {
    const was = E.peekVenue(before, sport, u)?.build,
      now = E.peekVenue(after, sport, u);
    if (!was || !now || (now.build?.slot === was.slot && now.build?.piece === was.piece)) continue;
    const label = E.venuePieceLabel(sport, was.slot, was.piece);
    out.push({
      id: `venue:${sport}:${was.slot}:${was.piece}:${was.level}:${was.finish}`,
      kind: 'milestone',
      school: u,
      eyebrow: 'Ribbon cutting',
      title: `${label} opens`,
      stat: E.venueAdded(E.peekVenue(before, sport, u)!, was.slot, was.piece, was.level),
      line: `${E.VENUE_NAME[sport]}, ${E.isVenueZone(was.slot) ? E.ZONE_LABEL[sport][was.slot] : 'venue-wide'}`,
      venue: { sport, slot: was.slot, piece: was.piece },
    });
  }
  const paid = b?.agenda?.history.at(-1);
  if (paid && paid.year === before.year && !a?.agenda?.history.some((h) => h.year === paid.year))
    out.push({
      id: `asks:${paid.year}`,
      kind: 'milestone',
      school: u,
      eyebrow: `${paid.year} boosters and fans`,
      title: paid.pledges ? `Boosters deliver ${E.money(paid.pledges)}` : 'The asks are settled',
      stat: { value: `${paid.met} of ${paid.met + paid.missed}`, caption: 'Asks met' },
      asks: b?.agenda?.judged,
      tone: paid.met * 2 < paid.met + paid.missed ? 'quiet' : undefined,
    });
  for (const t of (b?.coachingTree ?? []).slice(a?.coachingTree?.length ?? 0))
    out.push({
      id: `tree:${t.year}:${t.name}`,
      kind: 'milestone',
      school: u,
      eyebrow: 'Coaching tree',
      title: `${t.name} joins your coaching tree`,
      line: `Hired by ${t.to}`,
    });
  return out;
}

/**
 * The user's games decided between two worlds. `week` also counts games of the week being
 * advanced that were already played (coached on this device) so a week recap shows them.
 */
export function userResults(
  before: E.World,
  after: E.World,
  team = after.user,
  week = false,
  /** Poll ranks going in; the poll before the step unless a weekly recap names its own. */
  ranks = PS.rankMap(before),
): UserResult[] {
  if (before.year !== after.year) return [];
  const out: UserResult[] = [],
    // A game coached on this device already has its result before the week advances, so this
    // week's games still count as new; only earlier weeks were shown already.
    thisWeek = (g: { week: number }) => week && before.phase === 'regular' && g.week >= before.week,
    done = new Set(
      [
        ...before.season.games.filter((g) => !thisWeek(g)),
        ...(PS.postseasonOf(before)?.titleGames || []),
        ...(PS.postseasonOf(before)?.bowls || []),
      ]
        .filter((g) => g.winner)
        .map((g) => g.id),
    );
  const push = (
    g: { id: string; home: string; away: string; week: number; winner: string | null },
    kind: GameKind,
    label: string,
    homeScore: number,
    awayScore: number,
    neutral: boolean,
    final = false,
    // a bracket game's numbers are its seeds; every other game's are poll ranks
    marks: Map<string, number> = ranks,
  ) => {
    if (!g.winner || (g.home !== team && g.away !== team)) return;
    const other = opponentOf(g, team),
      home = g.home === team,
      rivalry = E.isRivalry(after, team, other);
    out.push({
      id: g.id,
      week: g.week,
      kind,
      label,
      opponent: other,
      home,
      neutral,
      won: g.winner === team,
      us: home ? homeScore : awayScore,
      them: home ? awayScore : homeScore,
      rivalry,
      trophy: rivalry && kind === 'regular' ? H.trophyName(after, team, other) : undefined,
      ...(final ? { final } : {}),
      rank: marks.get(team),
      opponentRank: marks.get(other),
    });
  };
  for (const g of after.season.games)
    if (!done.has(g.id))
      push(g, 'regular', 'Week ' + g.week, g.homeScore ?? 0, g.awayScore ?? 0, !!g.neutral);
  const ps = PS.postseasonOf(after);
  for (const g of ps?.titleGames || [])
    if (!done.has(g.id)) push(g, 'title', g.name, g.homeScore ?? 0, g.awayScore ?? 0, g.neutral);
  for (const g of ps?.bowls || [])
    if (!done.has(g.id)) push(g, 'bowl', g.name, g.homeScore ?? 0, g.awayScore ?? 0, true);
  if (after.field.includes(team)) {
    const was = new Set(
        E.bracket(before)
          .rounds.flat()
          .filter((g) => g.winner)
          .map((g) => g.id),
      ),
      rounds = E.bracket(after).rounds,
      week = E.playoffWeek(after, 0),
      seeds = seedsOf(after.field);
    rounds.forEach((round, i) => {
      for (const g of round) {
        if (g.bye || !g.a || !g.b || !g.winner || was.has(g.id)) continue;
        const box = after.statistics?.boxes['playoff:' + g.id];
        push(
          { id: 'playoff:' + g.id, home: g.a, away: g.b, week: week + i, winner: g.winner },
          'playoff',
          roundName(after.field.length, i),
          box?.homeScore ?? 0,
          box?.awayScore ?? 0,
          i > 0,
          i === rounds.length - 1,
          seeds,
        );
      }
    });
  }
  return out.sort((a, b) => a.week - b.week);
}

/** The playoff round a game is in, named as the bracket names it. Finds the game by id, since
 * every bracket read builds new game objects. */
export function playoffRoundOf(w: E.World, id: string, fcs = false) {
  const rounds = fcs ? FCS.bracket(w).rounds : E.bracket(w).rounds,
    size = fcs ? (w.fcs?.field.length ?? 0) : w.field.length,
    i = rounds.findIndex((r) => r.some((g) => g.id === id));
  return i < 0 ? '' : (competition.roundNames(size) as string[])[i];
}

/** A playoff field's seeds: the field is listed in seed order. */
const seedsOf = (field: string[]) => new Map(field.map((t, i) => [t, i + 1]));

export function roundName(size: number, i: number) {
  // the bracket's own round names, so a recap and the bracket call a game the same thing
  return (competition.roundNames(size) as string[])[i];
}

/** The Saturday recap shown after the user advances: their games, the poll and upsets. With
 * `week`, the recap of that one regular-season week of the step. */
export function recap(before: E.World, after: E.World, week?: number): Recap | null {
  if (before.year !== after.year) return null;
  if (after.commissioner) return officeRecap(before, after);
  // A game played on this device is shown again only when its week is over; a decision saved
  // in the same week never brings its recap back.
  const moved = before.week !== after.week || before.phase !== after.phase,
    ranks = week === undefined ? PS.rankMap(before) : PS.rankMapAt(after, week - 1),
    all = userResults(before, after, after.user, moved, ranks),
    games = week === undefined ? all : all.filter((g) => g.kind === 'regular' && g.week === week);
  const done = new Set(before.season.games.filter((g) => g.winner).map((g) => g.id)),
    around: NationalResult[] = [];
  for (const g of after.season.games) {
    if (done.has(g.id) || !g.winner || g.home === after.user || g.away === after.user) continue;
    if (week !== undefined && g.week !== week) continue;
    const loser = opponentOf(g, g.winner),
      wr = ranks.get(g.winner),
      lr = ranks.get(loser);
    if (!lr && !wr) continue;
    const ws = Math.max(g.homeScore ?? 0, g.awayScore ?? 0),
      ls = Math.min(g.homeScore ?? 0, g.awayScore ?? 0);
    around.push({
      winner: g.winner,
      loser,
      winScore: ws,
      loseScore: ls,
      winnerRank: wr,
      loserRank: lr,
      upset: !!lr && (!wr || wr > lr + 3),
    });
  }
  around.sort(
    (a, b) =>
      Number(b.upset) - Number(a.upset) ||
      (a.loserRank ?? 99) + (a.winnerRank ?? 99) - ((b.loserRank ?? 99) + (b.winnerRank ?? 99)),
  );
  const playoff = week === undefined ? playoffAround(before, after) : null;
  const weeks: [number, number] = [
    games[0]?.week ?? playoff?.week ?? week ?? before.week,
    games[games.length - 1]?.week ?? playoff?.week ?? week ?? Math.max(before.week, after.week - 1),
  ];
  // A regular-season bye has nothing of the school's to show, so it brings no recap; a playoff
  // round shows its games whether the school played in it or had a bye.
  if (!games.length && !playoff) return null;
  // a week's record counts the step's games through that week
  const through = (n: number) => {
    const base = PS.record(before, after.user),
      upTo = all.filter((g) => g.week <= n);
    return {
      wins: base.wins + upTo.filter((g) => g.won).length,
      losses: base.losses + upTo.filter((g) => !g.won).length,
    };
  };
  return {
    year: after.year,
    weeks,
    games,
    rankBefore: ranks.get(after.user),
    rankAfter: (week === undefined ? PS.rankMap(after) : PS.rankMapAt(after, week)).get(after.user),
    record: week === undefined ? PS.record(after, after.user) : through(week),
    around: playoff ? playoff.results : around.slice(0, 6),
    ...(playoff ? { round: playoff.round } : {}),
  };
}

/** One week of a step's results: the school's football week and its basketball games that week. */
export type StepRecap = { recap: Recap | null; hoops: HoopsRecap[] };
/**
 * A step's recaps, one for each calendar week the school played in, in order, so a sim across
 * several weeks shows every week the way a single week shows, never one summed recap. Postseason
 * steps, a commissioner's office and the classic flow keep the one recap of the step.
 */
export function stepRecaps(before: E.World, after: E.World): StepRecap[] {
  const whole = recap(before, after),
    hoops = hoopsRecaps(before, after),
    one = [{ recap: whole, hoops }];
  if (!after.calendar || after.commissioner || whole?.round) return one;
  if (whole?.games.some((g) => g.kind !== 'regular')) return one;
  const football = new Map((whole?.games ?? []).map((g) => [CAL.footballWeek(g.week), g.week])),
    weeks = [
      ...new Set([...football.keys(), ...hoops.flatMap((h) => h.results.map((r) => r.at))]),
    ].sort((a, b) => a - b);
  if (weeks.length <= 1) return one;
  return weeks.map((at) => ({
    recap: football.has(at) ? recap(before, after, football.get(at)) : null,
    hoops: hoopsRecaps(before, after, at),
  }));
}

/**
 * The playoff games played in a step that the player's school wasn't in, in its own bracket
 * (FBS or FCS), with the latest round's name: a seed with a bye still sees its round.
 */
function playoffAround(before: E.World, after: E.World) {
  const u = after.user,
    fcs = FCS.fcsTeam(after, u),
    rounds = (w: E.World) => (fcs ? FCS.bracket(w).rounds : E.bracket(w).rounds),
    size = fcs ? (after.fcs?.field.length ?? 0) : after.field.length;
  if (!size) return null;
  const was = new Set(
      rounds(before)
        .flat()
        .filter((g) => g.winner)
        .map((g) => g.id),
    ),
    seeds = seedsOf(fcs ? (after.fcs?.field ?? []) : after.field),
    results: NationalResult[] = [];
  let first = -1,
    at = -1;
  rounds(after).forEach((round, i) => {
    for (const g of round) {
      if (g.bye || !g.a || !g.b || !g.winner || was.has(g.id)) continue;
      if (first < 0) first = i;
      at = i;
      if (g.a === u || g.b === u) continue;
      const box = after.statistics?.boxes[(fcs ? 'fcs:' : 'playoff:') + g.id],
        loser = g.winner === g.a ? g.b : g.a,
        [ws, ls] = [box?.homeScore ?? 0, box?.awayScore ?? 0].sort((x, y) => y - x),
        winnerSeed = seeds.get(g.winner),
        loserSeed = seeds.get(loser);
      results.push({
        winner: g.winner,
        loser,
        winScore: ws,
        loseScore: ls,
        // a playoff list numbers its schools by seed, the way the bracket does
        winnerRank: winnerSeed,
        loserRank: loserSeed,
        // the lower seed won
        upset: !!winnerSeed && !!loserSeed && winnerSeed > loserSeed,
      });
    }
  });
  if (at < 0 || !results.length) return null;
  return {
    // one round is named; a sim across several is the playoff's
    round:
      first === at
        ? (competition.roundNames(size) as string[])[at]
        : fcs
          ? 'FCS Playoff'
          : 'National Playoff',
    week: fcs ? FCS.roundWeek(after, at) : E.playoffWeek(after, at),
    results,
  };
}

/**
 * A commissioner's recap after a sim step: every member's results (a game between two members
 * once, from the winner's side), the members in the poll and who moved.
 */
export function officeRecap(before: E.World, after: E.World): Recap | null {
  const id = after.commissioner?.conference,
    c = after.conferences.find((x) => x.id === id);
  if (!c) return null;
  const moved = before.week !== after.week || before.phase !== after.phase,
    seen = new Set<string>(),
    results: MemberResult[] = [];
  for (const t of c.teams)
    for (const g of userResults(before, after, t, moved)) {
      const conference = c.teams.includes(g.opponent);
      if (conference && !g.won) continue;
      if (seen.has(g.id)) continue;
      seen.add(g.id);
      results.push({ ...g, member: t, conference });
    }
  results.sort(
    (a, b) =>
      a.week - b.week ||
      Number(b.won) - Number(a.won) ||
      (a.opponentRank ?? 99) - (b.opponentRank ?? 99) ||
      DM.byText(a.member, b.member),
  );
  // The poll block shows only a poll that came out during this step: between championship week
  // and the final poll no new poll is taken, and last week's order is not news.
  const fresh =
      COMM.memberPoll(after, c) !== undefined &&
      COMM.memberPoll(after, c)?.label !== COMM.memberPoll(before, c)?.label,
    was = new Map(COMM.rankedMembers(c, COMM.memberPoll(before, c)).map((r) => [r.name, r.rank])),
    now = fresh ? COMM.rankedMembers(c, COMM.memberPoll(after, c)) : [],
    ranked = now.map((r) => ({
      ...r,
      move: was.has(r.name) ? was.get(r.name)! - r.rank : null,
    })),
    dropped = fresh ? [...was.keys()].filter((t) => !now.some((r) => r.name === t)) : [];
  if (!results.length) return null;
  const outside = results.filter((r) => !r.conference);
  return {
    year: after.year,
    weeks: [results[0].week, results[results.length - 1].week],
    games: [],
    record: {
      wins: outside.filter((r) => r.won).length,
      losses: outside.filter((r) => !r.won).length,
    },
    around: [],
    office: { conference: c.name, results, poll: fresh, ranked, dropped },
  };
}

const champion = (w: E.World) => (w.field.length ? E.bracket(w).champion : null);

/** The football bracket that is the player's season: their school's division, or their
 * conference's for a commissioner. */
function footballDivision(w: E.World): 'fbs' | 'fcs' {
  const office = w.commissioner && w.conferences.find((c) => c.id === w.commissioner!.conference);
  return (office ? isFcsConference(office) : isFcs(w, w.user)) ? 'fcs' : 'fbs';
}

/** A bracket's field and champion, in either sport. */
function bracketState(w: E.World, which: 'fbs' | 'fcs' | 'mbb') {
  if (which === 'mbb') {
    const b = w.hoops?.mbb?.post.ncaa;
    if (!b) return { field: [] as string[], champion: null };
    const seeded = Object.entries(b.seeds).sort((x, y) => x[1] - y[1]);
    return { field: seeded.map(([t]) => t), champion: b.champion ?? null };
  }
  if (which === 'fcs') {
    const field = FCS.fcsSeason(w)?.field || [];
    return { field, champion: field.length ? FCS.bracket(w).champion : null };
  }
  return { field: w.field, champion: champion(w) };
}

/**
 * The season's postseason on the full screen, whoever is in it: the bracket when the field is
 * set, and again when its champion is crowned.
 */
function bracketMoments(
  before: E.World,
  after: E.World,
  which: readonly ('fbs' | 'fcs' | 'mbb')[],
): Moment[] {
  if (before.year !== after.year && which[0] !== 'mbb') return [];
  const out: Moment[] = [];
  for (const b of which) {
    const was = bracketState(before, b),
      now = bracketState(after, b),
      year = b === 'mbb' ? (after.hoops?.mbb?.year ?? after.year) : after.year,
      name = b === 'mbb' ? 'National Tournament' : b === 'fcs' ? 'FCS Playoff' : 'National Playoff';
    if (!now.field.length) continue;
    if (!was.field.length)
      out.push({
        id: `bracket-field:${b}:${year}`,
        kind: 'selection',
        bracket: b,
        school: now.field[0],
        eyebrow: `${year} ${name} · Selection Day`,
        title: `The field of ${now.field.length}`,
      });
    if (now.champion && !was.champion)
      out.push({
        id: `bracket-champion:${b}:${year}`,
        kind: 'champion',
        bracket: b,
        school: now.champion,
        eyebrow: `${year} ${name}`,
        title: `${now.champion} wins it all`,
      });
  }
  return out;
}

/** The full-screen moments earned between two worlds, in the order they happened. */
export function moments(before: E.World, after: E.World): Moment[] {
  if (after.commissioner)
    return [
      ...voteMoment(before, after),
      ...committeeMoments(before, after),
      ...changesMoment(before, after),
      ...commissionerMoments(before, after),
      ...classMoments(before, after),
      ...bracketMoments(before, after, [footballDivision(after)]),
      ...hoopsMoments(before, after),
      ...bracketMoments(before, after, ['mbb']),
    ];
  const u = after.user,
    out: Moment[] = [],
    games = userResults(before, after);
  for (const g of games) {
    if (!g.won) continue;
    const stat = { value: `${g.us}–${g.them}`, caption: `Over ${g.opponent}` };
    if (g.kind === 'regular' && g.rivalry)
      out.push({
        id: `rivalry:${after.year}:${g.id}`,
        kind: 'rivalry',
        school: u,
        eyebrow: 'Rivalry win · Week ' + g.week,
        title: g.trophy ? `The ${stripThe(g.trophy)} stays in ${u}` : `${u} wins the rivalry`,
        stat,
        trophy: g.trophy,
      });
    else if (g.kind === 'title')
      out.push({
        id: `conference:${after.year}:${g.id}`,
        kind: 'conference',
        school: u,
        eyebrow: `${after.year} ${g.label}`,
        title: 'Conference champions',
        stat,
        trophy: g.label + ' trophy',
      });
    else if (g.kind === 'bowl')
      out.push({
        id: `bowl:${after.year}:${g.id}`,
        kind: 'bowl',
        school: u,
        eyebrow: 'Bowl victory',
        title: `${stripThe(g.label)} champions`,
        stat,
        trophy: g.label + ' trophy',
      });
    else if (g.kind === 'playoff' && !g.final)
      out.push({
        id: `playoff:${after.year}:${g.id}`,
        kind: 'playoff',
        school: u,
        eyebrow: 'National Playoff · ' + g.label,
        title: `${u} advances`,
        stat,
      });
  }
  // A conference that plays no title game crowns its leader when the regular season ends; a
  // tie on top names the tiebreaker that decided it.
  const regular = (w: E.World) => w.phase === 'regular' || w.phase === 'early';
  if (regular(before) && !regular(after)) {
    const conf = after.season.conferences.find((c) => c.teams.includes(u));
    if (
      conf &&
      !PS.hostsTitleGame(after, conf) &&
      PS.champions(after, FCS.fcsTeam(after, u) ? 'FCS' : 'FBS').get(conf.id) === u
    ) {
      const tie = PS.leaderTiebreak(after, conf.id),
        row = E.standings(after).find((r) => r.team === u)!;
      out.push({
        id: `conference:${after.year}:regular:${conf.id}`,
        kind: 'conference',
        school: u,
        eyebrow: `${after.year} ${conf.name} · Regular season`,
        title: 'Conference champions',
        stat: { value: `${row.cw}–${row.cl}`, caption: 'In conference' },
        line: tie ? `Tied with ${tie.tied.join(' and ')} · Tiebreaker: ${tie.rule}` : undefined,
        trophy: conf.name + ' trophy',
      });
    }
  }
  // Selection day: the field appears with the user in it, or the user's bowl is set.
  if (!before.field.length && after.field.includes(u)) {
    const seed = after.field.indexOf(u) + 1,
      size = after.field.length,
      byes = size === 24 ? 8 : size === 12 ? 4 : 0;
    out.push({
      id: `selection:${after.year}`,
      kind: 'selection',
      school: u,
      eyebrow: 'Selection day',
      title: `${u} is in`,
      stat: {
        value: 'No. ' + seed,
        caption: `Seed · ${size}-team playoff` + (seed <= byes ? ' · first-round bye' : ''),
      },
    });
  } else if (!PS.userBowl(before) && PS.userBowl(after) && !after.field.includes(u)) {
    const b = PS.userBowl(after)!;
    out.push({
      id: `bowl-invite:${after.year}`,
      kind: 'bowl-invite',
      school: u,
      eyebrow: 'Bowl selection',
      title: stripThe(b.name),
      line: b.site,
      versus: opponentOf(b, u),
    });
  }
  if (champion(after) && !champion(before) && champion(after) === u) {
    const final = games.find((g) => g.final);
    out.push({
      id: `champion:${after.year}`,
      kind: 'champion',
      school: u,
      eyebrow: `${after.year} national championship`,
      title: 'National champions',
      stat: final
        ? { value: `${final.us}–${final.them}`, caption: `Over ${final.opponent}` }
        : undefined,
      trophy: 'National championship trophy',
    });
  }
  const awardsBefore = PS.postseasonOf(before)?.awards.length || 0,
    awards = PS.postseasonOf(after)?.awards || [];
  if (!awardsBefore && awards.length) {
    const ours = awards.filter((a) => a.winner.school === u),
      top = awards.find((a) => a.id === 'poy') || awards[0];
    out.push({
      id: `awards:${after.year}`,
      kind: 'awards',
      school: ours.length ? u : top.winner.school,
      eyebrow: `${after.year} awards night`,
      title: stripThe((ours[0] ?? top).name),
      stat: {
        value: (ours[0] ?? top).winner.name,
        caption: [(ours[0] ?? top).winner.position, (ours[0] ?? top).winner.school]
          .filter(Boolean)
          .join(' · '),
        words: true,
      },
      line: ours.length > 1 ? `${u} takes home ${ours.length} national awards` : undefined,
      trophy: ours.length ? ours[0].name : undefined,
    });
  }
  out.push(
    ...bracketMoments(before, after, [footballDivision(after)]),
    ...milestones(before, after),
    ...programMoments(before, after),
    ...hoopsMoments(before, after),
    ...bracketMoments(before, after, ['mbb']),
  );
  out.push(...committeeMoments(before, after));
  out.unshift(...changesMoment(before, after));
  const review = seasonReview(before, after);
  if (review)
    out.push({
      id: `season:${review.year}`,
      kind: 'season',
      school: u,
      eyebrow: `${review.year} season in review`,
      title: review.headline,
    });
  return out;
}

const stripThe = (s: string) => s.replace(/^the\s+/i, '');

/** Program milestones crossed between two worlds. */
export function milestones(before: E.World, after: E.World): Moment[] {
  if (before.year !== after.year) return [];
  const u = after.user,
    a = PS.record(before, u),
    b = PS.record(after, u),
    out: Moment[] = [];
  const total = (w: E.World) => H.programRecord(w, u).wins + PS.record(w, u).wins;
  if (a.wins < 10 && b.wins >= 10)
    out.push({
      id: `milestone:ten:${after.year}`,
      kind: 'milestone',
      school: u,
      eyebrow: 'Milestone',
      title: 'Ten-win season',
    });
  for (const mark of [50, 100, 150, 200, 300])
    if (total(before) < mark && total(after) >= mark)
      out.push({
        id: `milestone:wins:${mark}`,
        kind: 'milestone',
        school: u,
        eyebrow: 'Milestone',
        title: `Win No. ${mark}`,
      });
  const regular = E.seasonWeeks(after);
  if (
    before.phase === 'regular' &&
    after.phase !== 'regular' &&
    b.losses === 0 &&
    b.wins >= regular - 3
  )
    out.push({
      id: `milestone:unbeaten:${after.year}`,
      kind: 'milestone',
      school: u,
      eyebrow: 'Milestone',
      title: 'Unbeaten regular season',
      line: `${u} finishes the regular season ${b.wins}–0`,
    });
  return out;
}

export type SeasonReview = {
  year: number;
  wins: number;
  losses: number;
  rank?: number;
  champion: boolean;
  headline: string;
  trophies: string[];
  /** The season's books: money in, money out, and school funds after they closed. */
  income: number;
  spending: number;
  cash: number;
};

/** The season just archived, when one was (the offseason step after the playoff). */
export function seasonReview(before: E.World, after: E.World): SeasonReview | null {
  if (after.history.length <= before.history.length) return null;
  const h = after.history[after.history.length - 1],
    u = after.user,
    line = (after.heritage?.seasons[u] || []).find((l) => l[0] === h.year),
    wins = line ? line[1] : Number(h.record?.split(/[–-]/)[0]) || 0,
    losses = line ? line[2] : Number(h.record?.split(/[–-]/)[1]) || 0,
    rank = h.poll ? h.poll.indexOf(u) + 1 || undefined : undefined,
    won = trophyCase(after).filter((t) => t.year === h.year),
    trophies = won.map((t) => t.name),
    books = h.records?.find((r) => r.team === u);
  return {
    year: h.year,
    wins,
    losses,
    rank,
    champion: h.champion === u,
    headline:
      h.champion === u
        ? 'National champions'
        : won.some((t) => t.kind === 'conference')
          ? 'Conference champions'
          : won.some((t) => t.kind === 'bowl')
            ? 'Bowl champions'
            : wins >= 10
              ? 'A ten-win season'
              : wins > losses
                ? 'A winning season'
                : 'A building year',
    trophies,
    income: books?.income ?? 0,
    spending: books?.spending ?? 0,
    cash: E.schoolOf(after).cash,
  };
}

export type Trophy = {
  year: number;
  name: string;
  kind: 'national' | 'conference' | 'bowl' | 'rivalry' | 'award';
};

/** Every trophy the school has won in this dynasty, newest first. */
export function trophyCase(w: E.World, school = w.user): Trophy[] {
  const out: Trophy[] = [];
  for (const h of w.history) {
    if (h.champion === school)
      out.push({ year: h.year, name: 'National championship', kind: 'national' });
    for (const [conf, champ] of Object.entries(h.champions || {}))
      if (champ === school)
        out.push({ year: h.year, name: conf + ' championship', kind: 'conference' });
    for (const b of h.bowls || [])
      if (b[1] === school) out.push({ year: h.year, name: b[0], kind: 'bowl' });
    for (const a of h.awards || [])
      if (a.winner.school === school)
        out.push({ year: h.year, name: `${a.name} · ${a.winner.name}`, kind: 'award' });
  }
  // Rivalry trophies: settled seasons from the series record, this season from its games.
  const h = w.heritage;
  for (const [key, series] of Object.entries(h?.series || {})) {
    const names = key.split('|'),
      side = names.indexOf(school);
    if (side < 0) continue;
    const other = names[1 - side];
    if (!E.isRivalry(w, school, other)) continue;
    for (const m of series.m)
      if (m[1] === side && m[4] === 'r')
        out.push({ year: m[0], name: H.trophyName(w, school, other), kind: 'rivalry' });
  }
  if (!h || h.settled < w.year)
    for (const m of H.seasonMeetings(w))
      if (m.winner === school && m.kind === 'r' && E.isRivalry(w, m.home, m.away)) {
        const other = m.home === school ? m.away : m.home;
        out.push({ year: m.year, name: H.trophyName(w, school, other), kind: 'rivalry' });
      }
  return out.sort((a, b) => b.year - a.year || rankKind(a.kind) - rankKind(b.kind));
}
const rankKind = (k: Trophy['kind']) =>
  ({ national: 0, conference: 1, bowl: 2, rivalry: 3, award: 4 })[k];

/** A short, state-driven headline for Home in place of a fixed slogan. */
export function headline(w: E.World): string {
  const u = w.user,
    r = PS.record(w, u),
    rank = PS.rankMap(w).get(u),
    ranked = rank ? `No. ${rank} ${u}` : u;
  if (w.phase === 'regular') {
    // Home's game card shows this week's game (the matchup, or its final), so the headline says
    // the other thing: the last result while a game is ahead, the next game once it's played.
    const mineGames = w.season.games.filter((g) => g.home === u || g.away === u),
      shown = mineGames.find((g) => g.winner && g.week === w.week),
      last = mineGames.filter((g) => g.winner).sort((a, b) => b.week - a.week)[0],
      next = mineGames
        .filter((g) => !g.winner && g.week >= w.week)
        .sort((a, b) => a.week - b.week)[0];
    if (shown || !last) {
      if (!next) return `${ranked} waits on the final week`;
      const other = opponentOf(next, u),
        orank = PS.rankMap(w).get(other),
        them = orank ? `No. ${orank} ${other}` : other;
      if (!last) return `Kickoff: the ${w.year} season`;
      if (E.isRivalry(w, u, other)) return `Next up, rivalry week: ${u} vs ${other}`;
      return `Next up: ${ranked} ${next.home === u ? 'hosts' : 'heads to'} ${them}`;
    }
    const other = opponentOf(last, u),
      mine = last.home === u ? last.homeScore : last.awayScore,
      theirs = last.home === u ? last.awayScore : last.homeScore,
      score = mine !== undefined && theirs !== undefined ? ` ${mine}–${theirs}` : '';
    if (next && E.isRivalry(w, u, opponentOf(next, u)))
      return next.neutral
        ? `Rivalry week: ${u} vs ${opponentOf(next, u)}`
        : `Rivalry week at ${next.home}`;
    if (last.winner === u)
      return r.wins && !r.losses
        ? `${ranked} moves to ${r.wins}–0, past ${other}${score}`
        : `${ranked} beats ${other}${score}`;
    return `${u} falls to ${other}${score && ` ${theirs}–${mine}`}`;
  }
  if (w.phase === 'early') return `Early signing day at ${u}`;
  if (w.phase === 'championship') {
    const t = PS.userTitleGame(w);
    const crown = t?.name.replace(/ championship$/i, '');
    if (t?.winner)
      return t.winner === u
        ? `${u} wins the ${crown} crown`
        : `${u} falls short of the ${crown} crown`;
    return t
      ? `Title week: ${u} plays for the ${crown} crown`
      : 'Championship week around the country';
  }
  if (w.phase === 'playoff' && FCS.fcsTeam(w, u)) {
    const field = FCS.fcsSeason(w)?.field ?? [],
      seed = field.indexOf(u),
      b = FCS.bracket(w),
      lost = b.rounds.flat().find((g) => g.winner && (g.a === u || g.b === u) && g.winner !== u);
    if (b.champion === u) return `${u}: FCS national champions`;
    if (seed >= 0 && lost) return `${u}'s playoff run ends against ${lost.winner}`;
    if (seed >= 0) return `No. ${seed + 1} seed ${u} chases the FCS title`;
    return 'FCS Playoffs';
  }
  if (w.phase === 'playoff') {
    if (champion(w) === u) return `${u}: national champions`;
    const seed = w.field.indexOf(u),
      lost = E.bracket(w)
        .rounds.flat()
        .find((g) => g.winner && (g.a === u || g.b === u) && g.winner !== u);
    if (seed >= 0 && lost) return `${u}'s playoff run ends against ${lost.winner}`;
    if (seed >= 0) return `No. ${seed + 1} seed ${u} chases the title`;
    const b = PS.userBowl(w);
    if (!b) return 'Bowl season';
    if (b.winner) return b.winner === u ? `${u} wins the ${b.name}` : `${u} falls in the ${b.name}`;
    return `${u} heads to the ${b.name}`;
  }
  if (w.phase === 'departures') return `${u} says goodbye to a class`;
  if (w.phase === 'transfers') return 'The transfer window is open';
  if (w.phase === 'development') return 'Offseason workouts';
  if (w.phase === 'final') return `National signing day at ${u}`;
  return `${w.year + 1} starts here`;
}

/** Commissioner moments: the conference's title game, a TV deal and new members. */
export function commissionerMoments(before: E.World, after: E.World): Moment[] {
  const conf = after.commissioner?.conference;
  if (!conf || before.year !== after.year) return [];
  const out: Moment[] = [],
    name = after.conferences.find((c) => c.id === conf)?.name || 'The conference';
  const was = new Set(
    (PS.postseasonOf(before)?.titleGames || []).filter((g) => g.winner).map((g) => g.id),
  );
  for (const g of PS.postseasonOf(after)?.titleGames || [])
    if (g.winner && !was.has(g.id) && g.conference === conf)
      out.push({
        id: `cc:${after.year}:${g.id}`,
        kind: 'conference',
        school: g.winner,
        eyebrow: g.name,
        title: `${g.winner}: ${after.year} ${name} champions`,
        line: `${Math.max(g.homeScore ?? 0, g.awayScore ?? 0)}–${Math.min(g.homeScore ?? 0, g.awayScore ?? 0)} over ${opponentOf(g, g.winner)}`,
        trophy: g.name + ' trophy',
      });
  const regular = (w: E.World) => w.phase === 'regular' || w.phase === 'early',
    sc = after.season.conferences.find((c) => c.id === conf);
  if (regular(before) && !regular(after) && sc && !PS.hostsTitleGame(after, sc)) {
    const tie = PS.leaderTiebreak(after, conf),
      leader = PS.championOf(after, conf),
      row = leader && E.standings(after).find((r) => r.team === leader);
    if (row)
      out.push({
        id: `cc:${after.year}:regular:${conf}`,
        kind: 'conference',
        school: leader,
        eyebrow: name + ' · Regular season',
        title: `${leader}: ${after.year} ${name} champions`,
        line: tie
          ? `Tied ${row.cw}–${row.cl} with ${tie.tied.join(' and ')} · Tiebreaker: ${tie.rule}`
          : `${row.cw}–${row.cl} in conference`,
        trophy: name + ' trophy',
      });
  }
  const members = (w: E.World) => new Set(w.conferences.find((c) => c.id === conf)?.teams || []);
  const old = members(before);
  for (const t of members(after))
    if (!old.has(t))
      out.push({
        id: `member:${after.year}:${t}`,
        kind: 'milestone',
        school: t,
        eyebrow: 'New member',
        title: `${t} joins the ${name}`,
      });
  const tv = (w: E.World) => w.conferences.find((c) => c.id === conf)?.tv;
  if (tv(after) && JSON.stringify(tv(before)) !== JSON.stringify(tv(after)))
    out.push({
      id: `tv:${after.year}:${tv(after)!.end}`,
      kind: 'milestone',
      school: [...members(after)][0] || after.user,
      eyebrow: 'Media rights',
      title: `${name} signs a new TV deal`,
      line: `${E.money(tv(after)!.annual ?? 0)} a year through ${tv(after)!.end}`,
    });
  const c = after.conferences.find((x) => x.id === conf)!;
  out.push(...memberMoments(before, after, c, name));
  if (champion(after) && !champion(before) && old.has(champion(after)!))
    out.push({
      id: `cc-champion:${after.year}`,
      kind: 'champion',
      school: champion(after)!,
      eyebrow: `${after.year} national champions`,
      title: `${champion(after)} wins it all for the ${name}`,
      trophy: 'National championship trophy',
    });
  return out;
}

/**
 * How the members' recruiting classes finished, once a sport's last signing day is done
 * (football's national signing day, basketball's spring signing day): each member by its class's
 * national rank. That summary is all a commissioner sees of recruiting.
 */
export function classMoments(before: E.World, after: E.World): Moment[] {
  const c = after.conferences.find((x) => x.id === after.commissioner?.conference);
  if (!c) return [];
  const out: Moment[] = [],
    conference = { id: c.id, name: c.name, logo: c.logo, color: c.color, teams: c.teams },
    summary = (
      id: string,
      year: number,
      sport: string,
      members: string[],
      order: string[],
    ): Moment => {
      const rank = (n: string) => (order.includes(n) ? order.indexOf(n) + 1 : order.length + 1),
        rows = members
          .map((name) => ({ name, rank: rank(name) }))
          .sort((a, b) => a.rank - b.rank || DM.byText(a.name, b.name)),
        top = rows.filter((r) => r.rank <= 25).length;
      return {
        id,
        kind: 'milestone',
        school: rows[0]?.name ?? after.user,
        eyebrow: `${year} ${sport} recruiting · ${c.name}`,
        title: sport === 'Football' ? 'National Signing Day' : 'Spring Signing Day',
        stat: {
          value: String(top),
          caption: top === 1 ? 'Class in the Top 25' : 'Classes in the Top 25',
        },
        classes: { conference, rows },
      };
    };
  if (before.year === after.year && before.phase === 'final' && after.phase !== 'final') {
    const h = after.history.find((x) => x.year === after.year);
    if (h?.classSummary)
      out.push(
        summary(
          `classes:football:${after.year}`,
          after.year,
          'Football',
          c.teams,
          h.classSummary.map((x) => x.school),
        ),
      );
  }
  const s = after.hoops?.mbb,
    h = OFFICE.hoopsConference(after);
  if (s?.classes && h && s.classes.year !== before.hoops?.mbb?.classes?.year)
    out.push(
      summary(
        `classes:mbb:${s.classes.year}`,
        s.classes.year,
        'Basketball',
        h.teams,
        s.classes.order,
      ),
    );
  return out;
}

/**
 * A commissioner's members making their marks: a first top-10 or No. 1 ranking this season, a
 * win over a top-10 team from another conference, playoff berths and wins, bowl season and
 * national awards.
 */
function memberMoments(before: E.World, after: E.World, c: E.Conference, name: string): Moment[] {
  const out: Moment[] = [],
    best = COMM.bestRanks(before, c),
    now = COMM.rankedMembers(c, COMM.memberPoll(after, c));
  for (const r of now) {
    const was = best.get(r.name) ?? 99;
    if (r.rank === 1 && was > 1)
      out.push({
        id: `cc-no1:${after.year}:${r.name}`,
        kind: 'milestone',
        school: r.name,
        eyebrow: 'Media poll',
        title: `${r.name} is No. 1`,
      });
    else if (r.rank <= 10 && was > 10)
      out.push({
        id: `cc-top10:${after.year}:${r.name}`,
        kind: 'milestone',
        school: r.name,
        eyebrow: 'Media poll',
        title: `${r.name} climbs to No. ${r.rank}`,
        line: `Into the top 10 for the first time this season`,
      });
  }
  const games = c.teams.flatMap((t) =>
    userResults(before, after, t).map((g) => ({ ...g, member: t })),
  );
  const upset = games
    .filter(
      (g) =>
        g.won &&
        g.kind === 'regular' &&
        !c.teams.includes(g.opponent) &&
        (g.opponentRank ?? 99) <= 10 &&
        (g.rank ?? 99) > (g.opponentRank ?? 99),
    )
    .sort((a, b) => (a.opponentRank ?? 99) - (b.opponentRank ?? 99))[0];
  if (upset)
    out.push({
      id: `cc-upset:${after.year}:${upset.id}`,
      kind: 'rivalry',
      school: upset.member,
      eyebrow: `Week ${upset.week} · ${name}`,
      title: `${upset.rank ? 'No. ' + upset.rank + ' ' : ''}${upset.member} takes down No. ${upset.opponentRank} ${upset.opponent}`,
      line: `${upset.us}–${upset.them}`,
    });
  const field = (w: E.World) => (isFcsConference(c) ? FCS.fcsSeason(w)?.field || [] : w.field);
  const inField = field(after).filter((t) => c.teams.includes(t));
  if (!field(before).length && inField.length)
    out.push({
      id: `cc-selection:${after.year}`,
      kind: 'selection',
      school: inField[0],
      eyebrow: 'Selection day',
      title:
        inField.length === 1
          ? `${inField[0]} makes the playoff`
          : `${inField.length} ${name} teams make the playoff`,
      line: inField.map((t) => `No. ${field(after).indexOf(t) + 1} ${t}`).join(' · '),
    });
  for (const g of games)
    if (g.won && g.kind === 'playoff' && !g.final)
      out.push({
        id: `cc-playoff:${after.year}:${g.id}`,
        kind: 'playoff',
        school: g.member,
        eyebrow: 'National Playoff · ' + g.label,
        title: `${g.member} advances`,
        line: `${g.us}–${g.them} over ${g.opponent}`,
      });
  // Bowl season, once the conference's last bowl is played: every member's bowl of the season,
  // however many steps the bowls took to play.
  const memberBowls = (w: E.World) =>
      (PS.postseasonOf(w)?.bowls || []).filter(
        (g) => c.teams.includes(g.home) || c.teams.includes(g.away),
      ),
    allPlayed = (w: E.World) => {
      const list = memberBowls(w);
      return list.length > 0 && list.every((g) => g.winner);
    };
  if (allPlayed(after) && !allPlayed(before)) {
    // a bowl between two members is one win and one loss for the conference
    const bowls = memberBowls(after).flatMap((g) =>
        [g.home, g.away]
          .filter((t) => c.teams.includes(t))
          .map((t) => ({
            id: g.id,
            member: t,
            label: g.name,
            won: g.winner === t,
            us: (t === g.home ? g.homeScore : g.awayScore) ?? 0,
            them: (t === g.home ? g.awayScore : g.homeScore) ?? 0,
            opponent: g.home === t ? g.away : g.home,
          })),
      ),
      wonBowls = bowls.filter((g) => g.won);
    if (bowls.length === 1 && wonBowls.length === 1)
      out.push({
        id: `cc-bowl:${after.year}:${bowls[0].id}`,
        kind: 'bowl',
        school: bowls[0].member,
        eyebrow: 'Bowl victory',
        title: `${bowls[0].member} wins the ${bowls[0].label}`,
        line: `${bowls[0].us}–${bowls[0].them} over ${bowls[0].opponent}`,
        trophy: bowls[0].label + ' trophy',
      });
    else if (bowls.length > 1)
      out.push({
        id: `cc-bowls:${after.year}`,
        kind: wonBowls.length ? 'bowl' : 'milestone',
        school: (wonBowls[0] || bowls[0]).member,
        eyebrow: 'Bowl season',
        title: `${name} goes ${wonBowls.length}–${bowls.length - wonBowls.length} in bowl games`,
        line: wonBowls.length
          ? wonBowls
              .slice(0, 3)
              .map((g) => `${g.member} wins the ${g.label}`)
              .join(' · ')
          : 'No bowl wins this year',
      });
  }
  // Awards night every season, as an athletic director sees it: led by a member's award, or else
  // the top award
  const awardsBefore = PS.postseasonOf(before)?.awards.length || 0,
    awards = PS.postseasonOf(after)?.awards || [],
    ours = awards.filter((a) => c.teams.includes(a.winner.school)),
    lead = ours[0] ?? awards.find((a) => a.id === 'poy') ?? awards[0];
  if (!awardsBefore && lead)
    out.push({
      id: `cc-awards:${after.year}`,
      kind: 'awards',
      school: lead.winner.school,
      eyebrow: `${after.year} awards night`,
      title: `${lead.winner.name} wins the ${lead.name}`,
      line:
        ours.length > 1
          ? `${ours.length} national awards for the ${name}`
          : `${lead.winner.position ? lead.winner.position + ' · ' : ''}${lead.winner.school}`,
      ...(ours.length ? { trophy: lead.name } : {}),
    });
  return out;
}

export type Star = { id: string; name: string; position: string; school: string; line: string };
const STAR_WEIGHTS: [E.Stat, number][] = [
  ['passYards', 0.04],
  ['passTD', 4],
  ['passINT', -3],
  ['rushYards', 0.1],
  ['rushTD', 6],
  ['recYards', 0.1],
  ['recTD', 6],
  ['tackles', 0.8],
  ['sacks', 4],
  ['interceptions', 5],
  ['defTD', 6],
  ['fumbleRecoveries', 3],
  ['returnYards', 0.04],
  ['returnTD', 6],
  ['fieldGoals', 3],
  ['fumblesLost', -3],
];
/** The game's three stars from its box-score lines; the winner's players get a small edge. */
export function threeStars(lines: Line[], winner?: string): Star[] {
  const s = (l: (typeof lines)[number], k: E.Stat) => E.stat(l[4], k);
  return lines
    .map((l) => ({
      l,
      score: STAR_WEIGHTS.reduce((a, [k, w]) => a + s(l, k) * w, 0) * (l[3] === winner ? 1.15 : 1),
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ l }) => {
      const parts: string[] = [];
      if (s(l, 'passAttempts'))
        parts.push(
          `${s(l, 'completions')}/${s(l, 'passAttempts')}, ${s(l, 'passYards')} yds, ${s(l, 'passTD')} TD`,
        );
      if (s(l, 'rushYards') >= 30 || s(l, 'rushTD'))
        parts.push(
          `${s(l, 'rushYards')} rush yds` + (s(l, 'rushTD') ? `, ${s(l, 'rushTD')} TD` : ''),
        );
      if (s(l, 'receptions'))
        parts.push(
          `${s(l, 'receptions')} rec, ${s(l, 'recYards')} yds` +
            (s(l, 'recTD') ? `, ${s(l, 'recTD')} TD` : ''),
        );
      if (s(l, 'tackles') || s(l, 'sacks') || s(l, 'interceptions'))
        parts.push(
          [
            s(l, 'tackles') && s(l, 'tackles') + ' tkl',
            s(l, 'sacks') && s(l, 'sacks') + ' sack' + (s(l, 'sacks') === 1 ? '' : 's'),
            s(l, 'interceptions') && s(l, 'interceptions') + ' INT',
          ]
            .filter(Boolean)
            .join(', '),
        );
      if (s(l, 'fieldGoals')) parts.push(s(l, 'fieldGoals') + ' FG');
      if (s(l, 'returnTD')) parts.push(s(l, 'returnTD') + ' return TD');
      return {
        id: l[0],
        name: l[1],
        position: l[2],
        school: l[3],
        line: parts.slice(0, 2).join(' · '),
      };
    });
}

/** The drawing a Home moment banner shows. */
export type MomentArt =
  | 'trophy-football'
  | 'trophy-fcs'
  | 'trophy-hoops'
  | 'bracket-football'
  | 'bracket-hoops'
  | 'envelope'
  | 'cup'
  | 'bowl'
  | 'sign'
  | 'portal'
  | 'medal'
  | 'whistle'
  | 'barbell'
  | 'climb'
  | 'scout'
  | 'clipboard';
/** A big moment on Home: the moment as the headline, the schools under it, the key number. */
export type MomentCard = {
  art: MomentArt;
  /** Text inside the drawing, for the selection envelope (a seed). */
  mark?: string;
  /** The school whose colors lead the banner, shown under the headline. */
  school: string;
  /** Small context over the headline: the year, the region, the conference. */
  eyebrow?: string;
  /** The sport, marked with its icon in the eyebrow where sports mix. */
  sport?: 'football' | HSport;
  /** The moment itself: "National champions", the bowl's name, "Selection Day". */
  title: string;
  /** The number that matters, shown large on the right: a seed, a score, a count. */
  badge?: string;
  /** What the number counts, when it isn't plain (e.g. "committed"). */
  badgeLabel?: string;
  line?: string;
  /** An opponent, shown as large as the school. */
  versus?: string;
  /** Under the opponent: their seed or record. */
  versusLine?: string;
  /** A played game's final: the school's points, then the opponent's. */
  scores?: [number, number];
  /** The moment is the player's (their school, or their conference as commissioner). */
  mine?: boolean;
  /** The ribbon when it's yours. */
  ribbon?: string;
  /** Falling gold: titles and wins worth it. */
  celebrate?: boolean;
};

/** A season's champion for the Home banner: who won, over whom, and by what score. */
export type ChampionCard = {
  sport: 'football' | 'fcs' | HSport;
  year: number;
  school: string;
  opponent?: string;
  /** Final score, winner first, e.g. "38–24". */
  score?: string;
};
const scoreText = (a: number, b: number) => `${Math.max(a, b)}–${Math.min(a, b)}`;
/** The national champion of a football bracket (FBS, or FCS with `fcs`), once it is decided. */
export function footballChampion(w: E.World, fcs = false): ChampionCard | null {
  const b = fcs ? FCS.bracket(w) : E.bracket(w);
  if (!b.champion) return null;
  const final = b.rounds.at(-1)?.find((g) => g.winner === b.champion),
    box = final && w.statistics?.boxes[(fcs ? 'fcs:' : 'playoff:') + final.id];
  return {
    sport: fcs ? 'fcs' : 'football',
    year: w.year,
    school: b.champion,
    ...(final && final.a && final.b
      ? { opponent: final.a === b.champion ? final.b : final.a }
      : {}),
    ...(box ? { score: scoreText(box.homeScore ?? 0, box.awayScore ?? 0) } : {}),
  };
}

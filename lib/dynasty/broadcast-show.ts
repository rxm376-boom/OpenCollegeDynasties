// The broadcast's open and close: a short TV-style show before kickoff (stadium flyover, each
// fan base and team, the matchup card) and after the final (scoreboard, highlights, result,
// sign-off). Each beat names a camera, a graphic and at most one spoken line.
//
// Every line is a whole sentence about one school, one trophy or one event (a bowl or title
// game), never a sentence stitched from pieces, so the voice library can be rendered once with
// no cost per game. showCatalog lists every line the show can say; scripts/build-show-voice.mjs
// renders it for the game's own schools. Schools outside it (Team Builder schools, and schools a
// universe file renames) get the generic lines.
// See docs/BROADCAST.md.

export type ShowSpeaker = 'pbp' | 'color';
export type ShowLine = { id: string; speaker: ShowSpeaker; text: string };
export type ShowCam =
  | 'flyover'
  | 'crowd-home'
  | 'crowd-away'
  | 'team-home'
  | 'team-away'
  | 'midfield'
  | 'board'
  | 'pullout'
  | 'highlight';
export type ShowGraphic =
  | 'title'
  | 'teams'
  | 'matchup'
  | 'final'
  | 'highlight'
  | 'result'
  | 'signoff';
export type Beat = {
  cam: ShowCam;
  graphic: ShowGraphic;
  line?: ShowLine;
  /** Shortest time on screen in seconds; a spoken line holds the beat until it finishes. */
  hold: number;
  /** Highlight beats: the shot index to replay. */
  shot?: number;
};
export type ShowStage =
  | 'regular'
  | 'neutral'
  | 'title'
  | 'bowl'
  | 'playoff'
  | 'semifinal'
  | 'championship';
export type ShowContext = {
  stage?: ShowStage;
  /** Bowl or title game name, e.g. "Gulf Coast Classic" or "Deep South Championship". */
  event?: string;
  ranks?: Record<string, number>;
  /** Wins and losses going into the game. */
  records?: Record<string, [number, number]>;
  rivalry?: boolean;
  trophy?: string;
  /** Who held the trophy going in. */
  holder?: string;
  intensity?: number;
  renewed?: boolean;
  seed?: string;
};
export type ShowResult = {
  homeScore: number;
  awayScore: number;
  overtime: boolean;
  /** Largest deficit the winner faced. */
  deficit: number;
  /** Shot indices of the plays to replay, in game order. */
  highlights: number[];
};

// ---------------------------------------------------------------------------------------------
// Lines. {S} is a school, {T} a trophy, {E} a bowl or title game.

type Kind = 'school' | 'trophy' | 'event' | 'generic';
type Group = { key: string; kind: Kind; speaker: ShowSpeaker; texts: string[] };
const P: ShowSpeaker = 'pbp',
  C: ShowSpeaker = 'color';
const G = (key: string, kind: Kind, speaker: ShowSpeaker, ...texts: string[]): Group => ({
  key,
  kind,
  speaker,
  texts,
});
export const SHOW_LINES: Group[] = [
  // Open
  G(
    'open.home',
    'school',
    P,
    'Good evening, everybody, and welcome to {S} football!',
    'We’re live from {S}, and this place is rocking!',
  ),
  G(
    'open.generic',
    'generic',
    P,
    'Good evening, everybody, and welcome to college football!',
    'What a day for football, and what a crowd we have here!',
  ),
  G('open.neutral', 'generic', P, 'We’re at a neutral site today, and both fan bases showed up!'),
  G('open.event', 'event', P, 'Welcome to the {E}!'),
  G(
    'open.title',
    'generic',
    P,
    'It’s championship weekend, and a conference title is on the line!',
  ),
  G('open.bowl', 'generic', P, 'It’s bowl season, and we have a good one for you!'),
  G('open.playoff', 'generic', P, 'Welcome to the National Playoff! Win and move on.'),
  G(
    'open.semifinal',
    'generic',
    P,
    'Welcome to the playoff semifinals, with a spot in the title game on the line!',
  ),
  G(
    'open.championship',
    'generic',
    P,
    'Welcome to the national championship game! It all comes down to tonight.',
  ),
  // The visitors arrive; at a neutral site each side gets a line.
  // Where each team stands going in.
  G(
    'state.opener',
    'school',
    C,
    'It’s the season opener for {S}, and there is a lot of excitement.',
  ),
  G('state.top5', 'school', C, '{S} comes in as one of the five best teams in the country.'),
  G('state.unbeaten', 'school', C, '{S} is still unbeaten, and they look the part.'),
  G('state.top10', 'school', C, '{S} is a top-ten team, and they have played like it.'),
  G('state.top25', 'school', C, '{S} is ranked, and they want to stay that way.'),
  G('state.winless', 'school', C, '{S} is still looking for its first win this season.'),
  G('state.oneloss', 'school', C, '{S} has just one loss so far this year.'),
  G('state.winning', 'school', C, '{S} has been winning football games this season.'),
  G('state.even', 'school', C, '{S} has been up and down this year.'),
  G(
    'state.losing',
    'school',
    C,
    'It’s been a tough year for {S}, but a win here would change the mood.',
  ),
  // Stakes
  G('trophy', 'trophy', C, '{T} is on the line today.'),
  G('trophy.generic', 'generic', C, 'There is a trophy on the line today.'),
  G(
    'rivalry',
    'generic',
    C,
    'This is a rivalry game, so you can throw the records out.',
    'These two don’t like each other, and you can feel it in here.',
  ),
  G('rivalry.heated', 'generic', C, 'This rivalry is as hot as it has ever been.'),
  G('rivalry.renewed', 'generic', C, 'It’s been a few years, but this rivalry is back!'),
  G('showdown.top10', 'generic', C, 'It’s a top-ten showdown, and it doesn’t get much bigger.'),
  G('showdown.ranked', 'generic', C, 'Two ranked teams, and a big one for both of them.'),
  G('kickoff', 'generic', P, 'Here we go!', 'Let’s get it on!', 'It’s go time!'),
  // Close: the result.
  G(
    'win',
    'school',
    P,
    'And that’s the ballgame! {S} gets the win.',
    'It’s over, and {S} wins this one!',
  ),
  G('win.close', 'school', P, '{S} hangs on in a nail-biter!'),
  G('win.blowout', 'school', P, '{S} rolls, and this one was never close.'),
  G('win.overtime', 'school', P, '{S} wins it in overtime!'),
  G('win.comeback', 'school', P, 'What a comeback! {S} storms back to win it!'),
  G('win.upset', 'school', P, 'Upset! {S} knocks off a ranked team!'),
  G('win.shutout', 'school', P, '{S} wins it, and the defense pitched a shutout!'),
  G('win.generic', 'generic', P, 'And that’s the ballgame!'),
  // Close: what it means.
  G('wrap.champion', 'school', C, '{S} wins the national championship! What a season.'),
  G('wrap.playoff', 'school', C, '{S} moves on in the playoff!'),
  G('wrap.title', 'school', C, '{S} is your conference champion!'),
  G('wrap.bowl', 'school', C, '{S} wins the bowl game and ends the year on a high note.'),
  G('wrap.keep', 'school', C, '{S} keeps the trophy!'),
  G('wrap.take', 'school', C, 'And the trophy is going home with {S}!'),
  G('wrap.unbeaten', 'school', C, '{S} stays unbeaten, and the rest of the country is noticing.'),
  G('wrap.firstloss', 'school', C, 'That’s the first loss of the season for {S}.'),
  G(
    'wrap',
    'school',
    C,
    'A big win for {S}, and they will feel good about that one.',
    '{S} takes care of business today.',
  ),
  G('wrap.generic', 'generic', C, 'What a game that was.'),
];
const groups = new Map(SHOW_LINES.map((g) => [g.key, g]));

const fill = (text: string, subject: string) => {
  const out = text.replace(/\{[STE]\}/g, subject);
  // Trophy names start with "the"; capitalize at the start of a sentence.
  return out[0].toUpperCase() + out.slice(1);
};
const lineFor = (key: string, variant: number, subject = ''): ShowLine => {
  const g = groups.get(key)!,
    v = variant % g.texts.length;
  return {
    id: key + '#' + v + (subject ? '|' + subject : ''),
    speaker: g.speaker,
    text: fill(g.texts[v], subject),
  };
};

export type ShowCatalogInput = {
  schools: string[];
  trophies: string[];
  /** Bowl and title game names. */
  events: string[];
};
/** Every line the show can say, for the voice library. */
export function showCatalog(input: ShowCatalogInput): ShowLine[] {
  const out: ShowLine[] = [];
  for (const g of SHOW_LINES) {
    const subjects =
      g.kind === 'school'
        ? input.schools
        : g.kind === 'trophy'
          ? input.trophies
          : g.kind === 'event'
            ? input.events
            : [''];
    for (const s of subjects) g.texts.forEach((_, v) => out.push(lineFor(g.key, v, s)));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Scripts

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
/** `has` tells whether a subject is in the voice catalog; lines about others fall back. */
type Known = { schools: Set<string>; trophies: Set<string>; events: Set<string> };
export type ShowGame = { home: string; away: string; context?: ShowContext; known?: Known };

function picker(game: ShowGame, part: string) {
  const seed = (game.context?.seed || game.away + '@' + game.home) + ':' + part;
  return (key: string, subject?: string, fallback?: string): ShowLine | undefined => {
    const g = groups.get(key)!,
      k = game.known,
      ok =
        !subject ||
        !k ||
        (g.kind === 'school'
          ? k.schools.has(subject)
          : g.kind === 'trophy'
            ? k.trophies.has(subject)
            : k.events.has(subject));
    if (!ok) return fallback ? lineFor(fallback, hash(seed + fallback)) : undefined;
    return lineFor(key, hash(seed + key + (subject || '')), subject);
  };
}

/** The state line for a team going in, by priority. */
export function stateKey(rank: number | undefined, record: [number, number] | undefined) {
  if (!record) return rank && rank <= 5 ? 'state.top5' : undefined;
  const [w, l] = record;
  if (w + l === 0) return 'state.opener';
  if (rank && rank <= 5) return 'state.top5';
  if (l === 0 && w >= 3) return 'state.unbeaten';
  if (rank && rank <= 10) return 'state.top10';
  if (rank && rank <= 25) return 'state.top25';
  if (w === 0 && l >= 2) return 'state.winless';
  if (l === 1 && w >= 3) return 'state.oneloss';
  if (w > l) return 'state.winning';
  if (w === l) return 'state.even';
  return 'state.losing';
}

/** The one line between the open and kickoff: the stakes, or where the bigger name stands. */
function contextLine(game: ShowGame, pick: ReturnType<typeof picker>) {
  const { home, away } = game,
    c = game.context || {};
  if (c.rivalry) {
    if (c.renewed) return pick('rivalry.renewed');
    if (c.trophy) return pick('trophy', c.trophy, 'trophy.generic');
    return pick((c.intensity || 0) >= 85 ? 'rivalry.heated' : 'rivalry');
  }
  const ra = c.ranks?.[away],
    rh = c.ranks?.[home];
  if (ra && rh) return pick(ra <= 10 && rh <= 10 ? 'showdown.top10' : 'showdown.ranked');
  // The ranked team, else the one with the better record, else the home team.
  const rec = (t: string) => (c.records?.[t] ? c.records[t]![0] - c.records[t]![1] : 0),
    team = ra ? away : rh ? home : rec(away) > rec(home) ? away : home,
    key = stateKey(c.ranks?.[team], c.records?.[team]);
  return key ? pick(key, team) : undefined;
}

/** About ten seconds: the open over a flyover, both teams with the stakes, then kickoff. */
export function introShow(game: ShowGame): Beat[] {
  const { home } = game,
    c = game.context || {},
    pick = picker(game, 'intro'),
    stage = c.stage || 'regular';
  const open =
    stage === 'regular'
      ? pick('open.home', home, 'open.generic')
      : (c.event && pick('open.event', c.event)) || pick('open.' + stage);
  return [
    { cam: 'flyover', graphic: 'title', line: open, hold: 3.4 },
    { cam: 'midfield', graphic: 'teams', line: contextLine(game, pick), hold: 3 },
    { cam: 'pullout', graphic: 'matchup', line: pick('kickoff'), hold: 2.2 },
  ];
}

/** Which win line fits the result. */
export function winKey(game: ShowGame, r: ShowResult) {
  const c = game.context || {},
    winner = r.homeScore > r.awayScore ? game.home : game.away,
    loser = winner === game.home ? game.away : game.home,
    margin = Math.abs(r.homeScore - r.awayScore),
    rw = c.ranks?.[winner],
    rl = c.ranks?.[loser];
  if (r.overtime) return 'win.overtime';
  if (r.deficit >= 14) return 'win.comeback';
  if (rl && rl <= 25 && (!rw || rw - rl >= 10)) return 'win.upset';
  if (Math.min(r.homeScore, r.awayScore) === 0 && margin >= 7) return 'win.shutout';
  if (margin >= 28) return 'win.blowout';
  if (margin <= 3) return 'win.close';
  return 'win';
}
/** What the win means: the title, the next round, a trophy, a record. */
export function wrapKey(game: ShowGame, r: ShowResult) {
  const c = game.context || {},
    winner = r.homeScore > r.awayScore ? game.home : game.away,
    loser = winner === game.home ? game.away : game.home,
    stage = c.stage || 'regular';
  if (stage === 'championship') return ['wrap.champion', winner];
  if (stage === 'playoff' || stage === 'semifinal') return ['wrap.playoff', winner];
  if (stage === 'title') return ['wrap.title', winner];
  if (stage === 'bowl') return ['wrap.bowl', winner];
  if (c.rivalry && c.trophy) return [c.holder === winner ? 'wrap.keep' : 'wrap.take', winner];
  const rw = c.records?.[winner],
    rl = c.records?.[loser];
  if (rw && rw[1] === 0 && rw[0] + 1 >= 4) return ['wrap.unbeaten', winner];
  if (rl && rl[1] === 0 && rl[0] >= 3) return ['wrap.firstloss', loser];
  return ['wrap', winner];
}

/** About ten seconds: the final with the call, the play of the game, then what it means. */
export function outroShow(game: ShowGame, r: ShowResult): Beat[] {
  const pick = picker(game, 'outro'),
    winner = r.homeScore > r.awayScore ? game.home : game.away,
    [wrap, subject] = wrapKey(game, r);
  const beats: Beat[] = [
    {
      cam: winner === game.home ? 'crowd-home' : 'crowd-away',
      graphic: 'final',
      line: pick(winKey(game, r), winner, 'win.generic'),
      hold: 3,
    },
  ];
  if (r.highlights.length)
    beats.push({ cam: 'highlight', graphic: 'highlight', shot: r.highlights[0], hold: 0 });
  beats.push({
    cam: 'pullout',
    graphic: 'result',
    line: pick(wrap, subject, 'wrap.generic'),
    hold: 3,
  });
  return beats;
}

/** Every line a script uses, to load before it plays. */
export const showLines = (beats: Beat[]) =>
  beats.map((b) => b.line).filter((l): l is ShowLine => !!l);
/** Rough spoken length without audio, so captions stay up long enough to read. */
export const readTime = (line: ShowLine) => 0.6 + line.text.length / 14;

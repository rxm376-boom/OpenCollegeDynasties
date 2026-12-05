import { quarterSeconds, type Match, type PlayEvent } from '../../../lib/dynasty/football';
import type { Frame, LiveEvent } from '../../../lib/dynasty/live/football';
import type { SnapRecord } from '../../../lib/dynasty/live/football-game';
import { liveCall } from '../../../lib/dynasty/playbook';
import { STAT_KEYS } from '../../../lib/dynasty/statistics';

import type { FactContext } from './broadcast-booth';

type ReviewMoment = 'setup' | 'result' | 'replay' | 'period';
type Score = { home: number; away: number };
type Throw = {
  depth: number;
  across: number;
  pressure: boolean;
  scramble: boolean;
  seconds: number;
};
type Catch = { x: number; z: number; separation: number };
export type SnapObservations = {
  snapTick?: number;
  throw?: Throw;
  catch?: Catch;
  afterContact?: number;
};

const attempt = (type: string) =>
  ['run', 'completion', 'incomplete', 'scramble', 'sack', 'interception'].includes(type);
const goal = 50;

function add(facts: Set<string>, ...values: (string | false | undefined)[]) {
  for (const value of values) if (value) facts.add(value);
}

function position(facts: Set<string>, spot: number) {
  add(
    facts,
    spot <= 10 && 'backed-up',
    spot < 50 && 'own-territory',
    spot > 50 && 'other-territory',
  );
  add(facts, spot >= 80 && 'red-zone', spot >= 95 && 'goal-line', spot >= 65 && 'field-goal-range');
}

function strategic(
  facts: Set<string>,
  down: number,
  distance: number,
  quarter: number,
  clock: number,
  score: number,
  spot: number,
) {
  if (down > 0 && down <= 4) {
    add(facts, `down-${down}`, `distance-${distance}`);
    add(
      facts,
      distance <= 2 && 'distance-short',
      distance >= 8 && 'distance-long',
      spot + distance >= 100 && 'distance-goal',
    );
  }
  add(
    facts,
    `quarter-${quarter}`,
    quarter <= 2 && 'first-half',
    quarter >= 3 && quarter <= 4 && 'second-half',
    quarter > 4 && 'overtime',
  );
  add(
    facts,
    quarter === 1 && clock >= 600 && 'early-game',
    clock > 60 && clock <= 90 && 'just-over-minute',
    clock <= 60 && 'under-minute',
  );
  if (clock <= 120 && quarter <= 4)
    add(facts, 'under-two', quarter === 2 && 'late-half', quarter === 4 && 'late-game');
  add(
    facts,
    score === 0 && 'tie',
    score > 0 && 'ahead',
    score < 0 && 'behind',
    Math.abs(score) <= 8 && 'close',
    Math.abs(score) >= 9 && Math.abs(score) <= 16 && 'two-scores',
  );
}

function scoreFor(m: Pick<Match, 'home'>, team: string, home: number, away: number) {
  return team === m.home ? home - away : away - home;
}

function weatherFacts(facts: Set<string>, m: Match, attack?: number) {
  const w = m.weather;
  if (!w || w.indoor) return;
  add(
    facts,
    w.sky === 'rain' && 'rain',
    w.sky === 'snow' && 'snow',
    (w.sky === 'rain' || w.sky === 'snow') && 'wet-grip',
    w.temp <= 34 && 'cold',
    w.wind >= 14 && 'windy',
  );
  if (attack !== undefined) {
    const downfield = Math.cos(w.dir) * w.wind * attack;
    add(facts, downfield <= -12 && 'wind-head', downfield >= 12 && 'wind-tail');
  }
}

/** The current drive's own scrimmage plays, with no previous drive's statistics. */
function drive(m: Match, offense: string, after: number) {
  const plays: PlayEvent[] = [];
  for (let i = m.events.length - 1; i >= 0; i--) {
    const e = m.events[i];
    if (e.n > after) continue;
    if (e.offense !== offense || e.afterPossession !== offense || !attempt(e.type)) break;
    plays.push(e);
  }
  return plays;
}

function driveFacts(facts: Set<string>, plays: PlayEvent[]) {
  const gain = plays.reduce((sum, e) => sum + e.gain, 0);
  const runs = plays.filter((e) => e.type === 'run');
  const completed = plays.filter((e) => e.type === 'completion');
  add(facts, runs.length >= 2 && completed.length >= 2 && gain >= 28 && 'balanced-drive');
  const passes = plays.filter(
    (e) => e.type === 'completion' || e.type === 'incomplete' || e.type === 'sack',
  );
  add(
    facts,
    runs.length >= 3 &&
      runs.reduce((sum, e) => sum + e.gain, 0) >= 5 * runs.length &&
      'rush-effective',
    runs.length >= 3 &&
      runs.reduce((sum, e) => sum + e.gain, 0) <= 2 * runs.length &&
      'rush-struggling',
    passes.length >= 3 &&
      passes.reduce((sum, e) => sum + e.gain, 0) >= 6 * passes.length &&
      'pass-effective',
  );
  add(
    facts,
    plays.length >= 3 && gain >= 18 && 'drive-moving',
    plays.length >= 3 && gain >= 25 && 'driving',
    plays.length >= 3 && gain <= 4 && 'drive-stalled',
    plays.length === 3 && !plays.some((e) => e.afterDown === 1) && 'three-out',
    plays.filter((e) => e.afterDown === 1 && e.gain >= e.distance).length >= 2 && 'drive-chains',
  );
}

function context(kind: ReviewMoment, facts: Set<string>, current?: () => boolean): FactContext {
  return { prefix: `ziggy.context.${kind}.`, facts, current };
}

export function ziggySetup(rec: SnapRecord | undefined, m: Match, current?: () => boolean) {
  const offense = rec?.setup.offense ?? m.possession;
  const spot = rec?.setup.spot ?? m.spot;
  const margin = scoreFor(m, offense, m.homeScore, m.awayScore);
  const facts = new Set<string>();
  position(facts, spot);
  weatherFacts(facts, m, rec?.setup.attack);
  strategic(facts, m.down, m.distance, m.quarter, m.clock, margin, spot);
  const last = m.events.at(-1);
  driveFacts(facts, drive(m, offense, last?.n ?? -1));
  add(
    facts,
    (m.possessions[offense] ?? 0) <= 1 && 'early-drive',
    m.timeouts[offense] > 0 && 'timeouts',
    m.timeouts[offense] > 0 && 'timeout',
    m.timeouts[offense] === 0 && 'no-timeouts',
    last?.type === 'timeout' && 'timeouts-called',
    m.distance <= 2 && 'short-yardage',
    m.distance >= 8 && 'long-yardage',
    Math.abs(margin) <= 7 && m.quarter === 4 && m.clock <= 180 && 'crowd-close',
    margin === 0 && m.quarter === 4 && m.clock <= 120 && 'tied-late',
    margin > 0 && 'protect-lead',
    margin < 0 && 'chase',
    margin > 0 && 'team-offense-ahead',
    margin >= 7 && m.quarter === 4 && m.clock <= 180 && 'drive-chance',
    m.quarter === 4 && margin < 0 && m.clock <= 120 && 'soft-defense',
    margin === -3 && spot >= 65 && 'can-tie-three',
    last?.type === 'completion' && 'previous-completion',
    last?.type === 'run' && 'previous-rush',
    last?.type === 'interception' && 'previous-interception',
    last && attempt(last.type) && last.gain < last.distance && 'previous-short',
    m.quarter === 4 && m.clock <= 120 && margin < 0 && 'clock-hurry',
    m.quarter === 4 && m.clock <= 165 && margin > 0 && m.clockRunning && 'clock-milk',
    m.quarter === 2 && m.clock <= 60 && margin >= 0 && m.clockRunning && 'clock-milk',
    (m.down <= 2 && (margin >= 0 || m.clock > 120)) || m.distance <= 2 ? 'rush' : false,
    (m.down >= 2 && m.distance >= 7) || (m.quarter === 4 && m.clock <= 120 && margin < 0)
      ? 'pass'
      : false,
  );
  add(
    facts,
    margin <= -1 && margin >= -8 && 'one-score-back',
    margin <= -9 && margin >= -16 && 'two-scores-back',
    spot >= 95 && 'short-try',
    m.quarter === 2 && m.clock <= 7 && 'last-play-half',
    m.quarter === 4 && m.clock <= 7 && 'last-play-game',
    rec?.setup.iced === true && 'ice-timeout',
    spot >= 57 && spot < 65 && 'near-scoring-range',
    spot >= 48 &&
      spot < 65 &&
      (m.quarter === 2 || m.quarter === 4) &&
      m.clock <= 120 &&
      margin >= -3 &&
      margin <= 0 &&
      'chance-three',
    rec?.kind === 'scrimmage' && m.down === 4 && spot >= 65 && 'range-go-fourth',
    rec?.kind === 'field-goal' &&
      m.quarter === 4 &&
      m.clock <= 45 &&
      margin >= -3 &&
      margin < 0 &&
      'next-kick',
    m.quarter === 4 && m.clock <= 90 && margin <= -4 && margin >= -8 && 'need-touchdown',
    m.quarter === 4 && m.clock <= 35 && m.clockRunning && margin === 0 && 'settle-tie',
    rec?.setup.offensePlay === 'kneel' && 'clock-kneel',
    rec?.kind === 'scrimmage' && m.distance <= 2 && 'short-yardage-rush',
    rec?.kind === 'scrimmage' && spot >= 84 && 'red-zone-stop',
    m.quarter === 4 && m.clock <= 110 && margin < 0 && 'clock-sideline',
    m.quarter === 4 && m.clock <= 100 && m.down === 4 && margin < 0 && 'must-convert',
    spot >= 70 && margin <= -9 && margin >= -14 && 'score-to-close',
    m.quarter === 4 && m.clock <= 115 && margin <= 0 && margin >= -6 && 'drive-to-win',
    m.quarter >= 3 && (offense === m.home ? m.homeScore : m.awayScore) === 0 && 'first-points',
    rec?.kind === 'scrimmage' &&
      (m.down === 2 || m.down === 3) &&
      spot >= 61 &&
      spot <= 82 &&
      m.clock <= 80 &&
      (m.quarter === 2 || m.quarter === 4) &&
      margin >= -3 &&
      margin <= 0 &&
      'field-goal-position',
  );
  switch (rec?.kind) {
    case 'field-goal':
      add(
        facts,
        'field-goal',
        margin < 0 && margin + 3 > 0 && 'can-take-lead',
        m.quarter === 4 && m.clock <= 25 && margin >= -3 && margin < 0 && 'late-field-goal',
      );
      break;
    case 'punt':
      add(facts, 'punt', 'punt-play');
      break;
    case 'two-point':
      add(facts, 'two-point', margin < 0 && margin + 2 > 0 && 'can-take-lead');
      break;
    case 'onside':
    case 'kickoff':
      add(
        facts,
        'kickoff',
        rec.kind === 'onside' && 'onside',
        m.quarter === 1 && m.clock === quarterSeconds(m) && 'opens-game',
        m.quarter === 3 && m.clock === quarterSeconds(m) && 'opens-half',
      );
      break;
    case 'scrimmage':
      add(facts, m.down === 4 && 'go-fourth');
      break;
  }
  return context('setup', facts, current);
}

function redZoneScore(e: PlayEvent, points: number) {
  return e.spot >= 80 && points === 6;
}

function actor(facts: Set<string>, rec: SnapRecord, by: number) {
  const team = by < 11 ? rec.setup.offense : rec.setup.defense;
  const role = rec.setup.lineups[team]?.[by % 11]?.athlete.position?.toLowerCase();
  if (role) add(facts, `actor-${role}`);
}

export function ziggyResult(
  rec: SnapRecord,
  events: readonly LiveEvent[],
  before: Score,
  m: Match,
  observed: SnapObservations,
) {
  const e = rec.event;
  if (!e) return;
  const facts = new Set<string>();
  const gainedFirst =
    e.afterPossession === e.offense && e.afterDown === 1 && e.gain >= e.distance && e.down >= 1;
  const touchdown = e.homeScore - before.home === 6 || e.awayScore - before.away === 6;
  const previousMargin = scoreFor(m, e.offense, before.home, before.away);
  const previous = m.events.findLast((event) => event.n < e.n && attempt(event.type));
  const points = e.homeScore - before.home + (e.awayScore - before.away);
  const offensePoints =
    e.offense === m.home ? e.homeScore - before.home : e.awayScore - before.away;
  const margin = scoreFor(m, e.offense, e.homeScore, e.awayScore);
  strategic(facts, e.down, e.distance, e.quarter, e.clock, margin, e.spot);
  position(facts, e.spot);
  weatherFacts(facts, m, rec.setup.attack);
  const revoked = e.type === 'penalty' || (rec.took && !rec.onKick);
  if (revoked) {
    const foul = rec.result?.penalty?.foul ?? '';
    add(
      facts,
      'penalty',
      foul.includes('interference') && 'pass-interference',
      foul === 'offside' && 'offside',
      foul.includes('hold') && 'holding',
    );
    if (e.afterPossession === e.offense) {
      add(
        facts,
        e.spot < 65 && e.afterSpot >= 65 && 'penalty-scoring-range',
        e.spot < 65 && e.afterSpot >= 65 && 'field-goal-range',
        (e.afterSpot > e.spot || e.afterDown < e.down) && e.afterDown === 1 && 'penalty-first-down',
        e.afterSpot < e.spot && e.afterDistance > e.distance && 'penalty-longer',
      );
    }
    return facts;
  }

  add(
    facts,
    e.gain >= 0 ? `gain-${e.gain}` : `gain-negative-${-e.gain}`,
    gainedFirst && 'conversion',
    !gainedFirst && e.gain < e.distance && 'short',
    e.gain >= 15 && 'big-gain',
    e.gain > 0 && e.gain <= 3 && 'small-gain',
    e.afterPossession !== e.offense && 'poss-change',
    margin > 0 && 'team-offense-ahead',
    e.gain === 0 && 'no-gain',
    e.gain < 0 && 'lost-yards',
    points > 0 && 'scored',
    e.down === 4 &&
      !gainedFirst &&
      e.afterPossession !== e.offense &&
      attempt(e.type) &&
      'fourth-stop',
    points === 2 && rec.kind === 'scrimmage' && 'safety-score',
    (m.possessions[e.offense] ?? 0) <= 1 && 'early-drive',
    previous?.type === 'interception' && 'previous-interception',
    previous && previous.afterPossession !== previous.offense && 'previous-turnover',
    previous && previous.afterPossession !== previous.offense && points > 0 && 'takeaway-points',
    previous &&
      points > 0 &&
      previous.offense !== e.offense &&
      previous.homeScore + previous.awayScore > before.home + before.away - 6 &&
      m.events.some(
        (old) =>
          old.n === previous.n - 1 &&
          old.homeScore + old.awayScore < previous.homeScore + previous.awayScore,
      ) &&
      'rival-score',
  );
  add(
    facts,
    offensePoints > 0 && e.quarter === 2 && e.clock <= 30 && 'score-before-half',
    offensePoints > 0 &&
      previousMargin <= 0 &&
      margin > 0 &&
      e.quarter === 4 &&
      e.clock <= 90 &&
      'score-late-lead',
    offensePoints > 0 && previousMargin > 0 && margin > previousMargin && 'score-extends',
    (rec.kind === 'punt' || e.down === 4) &&
      e.afterPossession !== e.offense &&
      offensePoints === 0 &&
      'no-score',
    rec.kind === 'two-point' && offensePoints === 2 && 'two-point-made',
    rec.kind === 'two-point' && offensePoints === 0 && 'two-point-failed',
    points === 6 && offensePoints === 0 && 'defense-score',
    margin <= -1 && margin >= -8 && 'one-score-back',
    margin <= -9 && margin >= -16 && 'two-scores-back',
    e.spot >= 95 && 'short-try',
    gainedFirst || (e.gain >= 6 && e.afterPossession === e.offense) || offensePoints >= 6
      ? 'offense-win'
      : false,
    !gainedFirst && !touchdown && (e.gain <= 0 || e.type === 'sack') && 'defense-win',
    touchdown && 'touchdown',
    e.afterPossession !== e.offense && attempt(e.type) && 'turnover',
    previousMargin <= 0 && margin > 0 && 'takes-lead',
    (rec.kind === 'field-goal' || rec.kind === 'punt' || rec.kind === 'two-point') && rec.kind,
    rec.kind === 'punt' && 'punt-play',
    (rec.kind === 'kickoff' || rec.kind === 'onside') && 'kickoff',
    rec.kind === 'onside' && 'onside',
    rec.kind === 'extra-point' && 'extra-point',
    e.type === 'run' && 'rush',
    e.type === 'scramble' && 'scramble',
    e.type === 'completion' && 'completion',
    e.type === 'incomplete' && 'incomplete',
    e.type === 'interception' && 'interception',
    e.type === 'sack' && 'sack',
  );

  for (const event of events) {
    if (
      'by' in event &&
      ['catch', 'drop', 'interception', 'sack', 'recovery', 'tackle', 'broken-tackle'].includes(
        event.t,
      )
    )
      actor(facts, rec, event.by);
    if (event.t === 'throw') actor(facts, rec, event.from);
    if (event.t === 'handoff' || event.t === 'pitch') actor(facts, rec, event.to);
    if (event.t === 'recovery')
      add(
        facts,
        event.by >= 11 && e.afterPossession === e.defense && 'recover-defense',
        event.by < 11 && e.afterPossession === e.offense && 'recover-offense',
      );
    if (event.t === 'big-hit') add(facts, 'hit');
    if (event.t === 'block' && event.by < 11 && e.gain >= 5) add(facts, 'block');
    if (event.t === 'tackle') {
      add(facts, 'tackle');
      if (rec.kind === 'punt' || rec.kind === 'kickoff') add(facts, e.gain <= 15 && 'return-stop');
    }
    if (event.t === 'broken-tackle') add(facts, 'broken-tackle', 'escaped-tackle');
    if (event.t === 'missed-tackle') add(facts, 'missed-tackle', 'escaped-tackle');
    if (event.t === 'deflect' && e.type !== 'completion') add(facts, 'deflection');
    if (event.t === 'drop' && e.type === 'incomplete') add(facts, 'drop');
    if (event.t === 'fumble') add(facts, 'fumble');
    if (event.t === 'fair-catch') add(facts, 'fair-catch');
    if (event.t === 'touchback') add(facts, 'touchback');
    if (event.t === 'downed' && rec.kind === 'punt') add(facts, 'downed-punt');
    if (event.t === 'muff') add(facts, 'muffed-kick');
    if (event.t === 'kick-good') add(facts, 'kick-made');
    if (event.t === 'kick-missed') add(facts, 'kick-missed');
    if (event.t === 'kick-blocked') add(facts, 'kick-blocked');
    if (event.t === 'out-of-bounds')
      add(facts, 'out-of-bounds', 'sideline', !m.clockRunning && 'clock-out');
  }
  if (
    ['kickoff', 'punt', 'onside'].includes(rec.kind) &&
    e.afterPossession !== e.offense &&
    !facts.has('touchback') &&
    !facts.has('fair-catch') &&
    events.some((x) => x.t === 'tackle')
  )
    add(facts, 'kick-return');

  add(
    facts,
    ['kickoff', 'punt', 'onside'].includes(rec.kind) && 'kick-play',
    facts.has('kick-return') && e.gain >= 18 && 'return-yardage',
    e.afterPossession !== e.offense && points === 0 && e.afterSpot >= 47 && 'short-field',
    facts.has('turnover') && points === 0 && e.afterSpot >= 47 && 'turnover-short-field',
    offensePoints > 0 &&
      (e.offense === m.home ? before.home : before.away) === 0 &&
      'first-score-team',
    touchdown && 'ruled-score',
    offensePoints === 6 && e.type === 'completion' && 'pass-score',
    e.quarter === 4 &&
      e.clock <= 180 &&
      Math.abs(margin) <= 8 &&
      facts.has('defense-win') &&
      'clutch-stop',
    facts.has('drop') && 'secured-drop',
  );
  if (rec.kind === 'field-goal') {
    const kick = events.find((event) => event.t === 'kick');
    if (kick?.t === 'kick') {
      const kicker = rec.setup.lineups[rec.setup.offense]?.[kick.by]?.athlete.id;
      const stats = kicker ? m.stats[kicker]?.[4] : undefined;
      if (stats) {
        const made = stats[STAT_KEYS.indexOf('fieldGoals')];
        const attempted = stats[STAT_KEYS.indexOf('fieldGoalAttempts')];
        add(
          facts,
          `kicker-made-${made}`,
          `kicker-missed-${attempted - made}`,
          `kicker-attempted-${attempted}`,
        );
      }
    }
  }
  add(
    facts,
    e.type === 'completion' &&
      facts.has('tackle') &&
      !!observed.catch &&
      e.spot + e.gain - observed.catch.x < 2 &&
      'completion-stopped',
    e.type === 'completion' && e.spot >= 80 && 'red-zone-pass',
    e.type === 'run' && facts.has('block') && e.gain >= 6 && 'block-drove-run',
    e.type === 'completion' && observed.throw?.scramble === true && 'throw-from-boot',
    e.type === 'scramble' && 'kept-it-himself',
    facts.has('kick-blocked') && facts.has('block') && 'blocked-kick-front',
    e.type === 'sack' && facts.has('fumble') && 'sack-fumble',
    e.type === 'run' && facts.has('broken-tackle') && e.gain >= 5 && 'run-got-free',
    facts.has('out-of-bounds') && facts.has('tackle') && 'sideline-stop',
    e.quarter === 1 && (m.possessions[e.offense] ?? 0) === 1 && 'first-series',
  );
  const credited = e.player ? m.stats[e.player]?.[4] : undefined;
  if (credited) {
    const total = (id: (typeof STAT_KEYS)[number]) => credited[STAT_KEYS.indexOf(id)] ?? 0;
    add(
      facts,
      e.type === 'run' &&
        total('rushAttempts') >= 4 &&
        total('rushYards') >= total('rushAttempts') * 5 &&
        'repeat-rush-success',
      e.type === 'completion' &&
        total('passAttempts') >= 6 &&
        total('completions') / total('passAttempts') >= 0.7 &&
        'repeat-pass-success',
      e.type === 'completion' &&
        total('passAttempts') >= 5 &&
        total('passAttempts') === total('completions') &&
        'perfect-passing',
    );
    for (const [name, value] of [
      ['rush', total('rushYards')],
      ['pass', total('passYards')],
      ['receiving', total('recYards')],
    ] as const) {
      add(facts, `player-${name}-yards-${value}`);
      for (const mark of [25, 50, 75, 100, 125, 150, 175, 200, 225, 250])
        if (value > mark) add(facts, `player-${name}-yards-over-${mark}`);
    }
  }
  const target = e.target ? m.stats[e.target]?.[4] : undefined;
  if (
    e.type === 'completion' &&
    target &&
    target[STAT_KEYS.indexOf('receptions')] >= 4 &&
    target[STAT_KEYS.indexOf('recYards')] >= 48
  )
    add(facts, 'repeat-receive-success');
  const priorSacks = m.events.filter(
    (play) => play.offense === e.offense && play.n <= e.n && play.type === 'sack',
  );
  if (e.type === 'sack' && priorSacks.length >= 2) add(facts, 'multiple-sacks');
  const takeaways = m.events.filter(
    (play) =>
      play.offense === e.offense &&
      play.n <= e.n &&
      (play.type === 'interception' ||
        (play.type === 'fumble' && play.afterPossession !== e.offense)),
  );
  if (takeaways.length >= 2 && facts.has('turnover')) add(facts, 'multiple-turnovers');
  if (redZoneScore(e, offensePoints)) add(facts, 'red-zone-touchdown');
  const pass = observed.throw;
  if (pass) {
    add(
      facts,
      pass.depth >= 20 && 'deep-pass',
      pass.depth >= 0 && pass.depth <= 6 && 'short-pass',
      pass.pressure && 'pressure',
      pass.pressure && 'pass-pressure',
      !pass.pressure && pass.seconds >= 2.1 && 'pass-protected',
      !pass.pressure && pass.seconds >= 2.1 && 'protected',
      pass.scramble && 'rolling',
      pass.seconds >= 0.4 && pass.seconds <= 1.7 && 'quick-release',
      e.type === 'incomplete' &&
        !facts.has('deflection') &&
        !facts.has('drop') &&
        !events.some((event) => event.t === 'bobble' || event.t === 'out-of-bounds') &&
        'throw-missed',
      Math.abs(pass.across) <= 7 && 'middle',
      pass.across > 9 && 'right',
      pass.across < -9 && 'left',
    );
    const coverage = liveCall(e.defenseCall);
    add(
      facts,
      coverage?.coverage.startsWith('man') && 'man',
      coverage?.coverage.startsWith('zone') && 'zone',
      coverage && Object.values(coverage.assignments).some((a) => a?.do === 'blitz') && 'blitz',
    );
    if (observed.catch && e.type === 'completion' && e.spot + e.gain - observed.catch.x >= 3)
      add(facts, 'yards-after');
  }
  if (observed.afterContact !== undefined && e.spot + e.gain - observed.afterContact >= 3)
    add(facts, 'yards-after');
  if (e.type === 'run' || e.type === 'scramble') {
    const z = rec.endZ * rec.setup.attack;
    add(
      facts,
      z > 8 && 'right',
      z < -8 && 'left',
      Math.abs(z) < 4 && 'run-inside',
      Math.abs(z) > 16 && 'run-outside',
    );
    const concept = e.offenseCall.split('-');
    for (const name of ['draw', 'counter', 'power', 'toss', 'screen', 'play-action'])
      if (concept.includes(name)) add(facts, name);
  }
  driveFacts(facts, drive(m, e.offense, attempt(e.type) ? e.n : e.n - 1));
  if (offensePoints > 0 && facts.has('balanced-drive')) add(facts, 'points-after-mix');
  if (facts.has('three-out') && e.type === 'punt') add(facts, 'defense-three-and-out');
  if (observed.catch) {
    add(facts, Math.abs(observed.catch.z) >= 22 && 'sideline');
    if (e.type === 'completion' || facts.has('drop'))
      add(
        facts,
        observed.catch.separation >= 3.5 && 'catch-open',
        e.type === 'completion' && observed.catch.separation >= 5 && 'bad-coverage',
        e.type === 'completion' && observed.catch.separation <= 1 && 'catch-contested',
      );
  }
  const lastPlays = [];
  for (let i = m.events.length - 1; i >= 0 && lastPlays.length < 8; i--) {
    const event = m.events[i];
    if (event.offense === e.offense && event.n <= e.n && attempt(event.type)) lastPlays.push(event);
  }
  const thirds = m.events.filter(
    (play) => play.offense === e.offense && play.n <= e.n && play.down === 3 && attempt(play.type),
  );
  if (
    thirds.length >= 4 &&
    thirds.filter(
      (play) =>
        play.afterDown === 1 && play.afterPossession === e.offense && play.gain >= play.distance,
    ).length /
      thirds.length >=
      0.65
  )
    add(facts, 'third-down-success');
  if (
    lastPlays.length >= 5 &&
    lastPlays.reduce((sum, x) => sum + x.gain, 0) / lastPlays.length < 2.2
  )
    add(facts, 'team-defense-holds');
  return facts;
}

export function observeZiggy(observations: SnapObservations, e: LiveEvent, f: Frame) {
  switch (e.t) {
    case 'snap':
      observations.snapTick = e.tick;
      break;
    case 'throw': {
      const qb = f.players[e.from];
      if (!qb || f.ball.landX === undefined || f.ball.landZ === undefined) break;
      observations.throw = {
        depth: (f.ball.landX - qb.x) * f.attack,
        across: f.ball.landZ * f.attack,
        pressure: f.players.some(
          (p, slot) =>
            slot >= 11 && !f.players[slot].down && Math.hypot(p.x - qb.x, p.z - qb.z) <= 2.7,
        ),
        scramble: f.scramble,
        seconds: (e.tick - (observations.snapTick ?? e.tick)) / 60,
      };
      break;
    }
    case 'catch':
    case 'drop': {
      const receiver = f.players[e.by];
      if (receiver)
        observations.catch = {
          x: goal + receiver.x * f.attack,
          z: receiver.z,
          separation: Math.min(
            ...f.players.slice(11).map((p) => Math.hypot(p.x - receiver.x, p.z - receiver.z)),
          ),
        };
      break;
    }
    case 'broken-tackle': {
      const carrier = f.players[e.by];
      if (carrier) observations.afterContact = goal + carrier.x * f.attack;
      break;
    }
  }
}

export function ziggyPlay(kind: 'result' | 'replay', facts: Set<string>, current?: () => boolean) {
  const visible = kind === 'replay' ? new Set([...facts, 'broadcast-replay']) : facts;
  return context(kind, visible, current);
}

export function ziggyPeriod(stage: 'break' | 'half' | 'final', m: Match, current?: () => boolean) {
  const facts = new Set<string>();
  const ended = stage === 'half' ? 2 : stage === 'final' ? m.quarter : m.quarter - 1;
  strategic(facts, 0, 0, ended, 0, m.homeScore - m.awayScore, 0);
  weatherFacts(facts, m);
  add(
    facts,
    stage === 'final' && 'game-final',
    stage === 'half' && 'halftime',
    (stage === 'break' || stage === 'half') && 'quarter-end',
  );
  return context('period', facts, current);
}

import type { Match } from '../../../lib/dynasty/football';
import type { SnapRecord } from '../../../lib/dynasty/live/football-game';
import type { Frame, LiveEvent } from '../../../lib/dynasty/live/football';
import { BroadcastBooth, type BroadcastCue } from './broadcast-booth';
import {
  footballAction,
  footballAfterPlay,
  footballBeforeSnap,
  footballPeriod,
  footballTimeout,
} from './football-commentary-context';
import {
  observeZiggy,
  ziggyPlay,
  ziggyPeriod,
  ziggyResult,
  ziggySetup,
  type SnapObservations,
} from './football-ziggy-facts';

const call = (topic: string, priority = 2, analysis?: string): BroadcastCue => ({
  topic: `nova.${topic}`,
  priority,
  analysis: analysis ? `ziggy.${analysis}` : undefined,
});

type Score = { home: number; away: number };

const betweenPlays = ['ziggy.between_plays'];
const closeGame = ['ziggy.score_strategy', ...betweenPlays];
const chasingTime = ['ziggy.clock_strategy', ...betweenPlays];
const fourthDown = ['ziggy.fourth_down', ...betweenPlays];
const thirdAndShort = ['ziggy.third_and_short', ...betweenPlays];
const redZone = ['ziggy.red_zone', ...betweenPlays];
const goalLine = ['ziggy.goal_line', ...redZone];

export function footballRoomTopics(match: Match) {
  if (match.phase !== 'scrimmage') return;
  const margin =
    match.possession === match.home
      ? match.homeScore - match.awayScore
      : match.awayScore - match.homeScore;
  if (match.quarter === 4 && match.clock <= 120 && margin < 0 && margin >= -8) return chasingTime;
  if (match.down === 4) return fourthDown;
  if (match.spot >= 95) return goalLine;
  if (match.spot >= 80) return redZone;
  if (match.down === 3 && match.distance <= 2) return thirdAndShort;
  return Math.abs(margin) <= 8 ? closeGame : betweenPlays;
}

export function footballResultCue(
  rec: SnapRecord,
  events: readonly LiveEvent[],
  before: Score,
  home: string,
): BroadcastCue | undefined {
  const e = rec.event;
  if (!e) return;
  const homePoints = e.homeScore - before.home;
  const awayPoints = e.awayScore - before.away;
  const [offensePoints, defensePoints] =
    e.offense === home ? [homePoints, awayPoints] : [awayPoints, homePoints];
  const saw = (type: LiveEvent['t']) => events.some((event) => event.t === type);

  // Use the ruling on the snap. A flag can wipe out the score or take away a turnover.
  if (defensePoints === 6 && rec.kind === 'scrimmage')
    return call(
      'defensive_touchdown',
      6,
      e.type === 'interception' ? 'interception_read' : 'turnover',
    );
  if (defensePoints === 6) return call('touchdown', 6);
  if (offensePoints === 6)
    return e.type === 'completion' ? call('pass_touchdown', 6) : call('touchdown', 6);
  if (e.type === 'penalty' || (rec.took && !rec.onKick)) return call('flag', 4, 'penalty_impact');

  if (e.type === 'try' && rec.kind === 'two-point') {
    if (defensePoints === 2) return call('try_made', 5);
    return call(offensePoints === 2 ? 'try_made' : 'try_failed', 4);
  }
  if (e.type === 'try' && defensePoints === 2) return call('try_made', 5);
  if (offensePoints === 2 || defensePoints === 2) return call('safety', 5);
  if (offensePoints === 3 || offensePoints === 1) return call('kick_good', 5);
  if (saw('kick-blocked')) return call('blocked_kick', 5, 'blocked_kick');
  if (e.type === 'field-goal' || e.type === 'try') return call('kick_missed', 4);

  const changedPossession = e.afterPossession !== e.offense;
  if (e.type === 'interception' && changedPossession)
    return call('interception', 6, 'interception_read');
  if (e.type === 'punt' && saw('muff')) return call('punt_muffed', 5);
  const recovery = events.findLast((event) => event.t === 'recovery');
  if (saw('fumble')) {
    if (recovery && e.type !== 'interception' && rec.kind === 'scrimmage')
      return call(recovery.by < 11 ? 'fumble_offense' : 'fumble_defense', 5);
    return call('fumble', 5);
  }
  if (saw('touchback')) return call('touchback', 4);
  if (saw('fair-catch')) return call('fair_catch', 4);
  if (e.type === 'kickoff' || e.type === 'onside') {
    if (!changedPossession) return call(e.type === 'onside' ? 'onside_kept' : 'kickoff_kept', 5);
    if (e.gain > 0 && e.gain <= 40) return call(`return.${e.gain}`, 3);
    if (e.gain > 40) return call('long_return', 4);
    return;
  }
  if (e.type === 'punt') return e.gain > 0 ? call(`punt.${e.gain}`) : undefined;
  if (e.down === 4 && changedPossession) return call('turnover_on_downs', 5, 'drive_stalled');
  if (e.type === 'sack') return call('sack', 4, 'sack_pressure');
  if (e.type === 'incomplete')
    return saw('drop')
      ? call('drop', 3, 'dropped_pass')
      : call(saw('deflect') ? 'breakup' : 'incomplete', 3);
  if (e.type === 'kneel' || e.type === 'spike') return call(e.type, 2);
  if (e.type !== 'run' && e.type !== 'scramble' && e.type !== 'completion') return;

  const analysis = saw('broken-tackle') ? 'broken_tackle' : undefined;
  const pass = e.type === 'completion';
  if (e.gain >= 20)
    return call(pass ? 'big_completion' : 'big_run', 4, analysis ?? (pass ? undefined : 'big_run'));
  if (
    !changedPossession &&
    e.afterDown === 1 &&
    (saw('first-down') || e.down > 1 || e.gain >= e.distance)
  )
    return call(
      pass ? 'catch_first_down' : 'first_down',
      4,
      analysis ?? (pass && e.down === 3 ? 'third_down_throw' : 'move_the_chains'),
    );
  const shortStop = e.down >= 3 && e.distance <= 2 && !pass && e.gain < e.distance;
  if (e.gain === 0) return call('no_gain', 2, shortStop ? 'short_yardage_stop' : undefined);
  if (e.gain < 0)
    return call(
      e.gain >= -15 ? `loss.${-e.gain}` : 'long_loss',
      2,
      shortStop ? 'short_yardage_stop' : undefined,
    );
  const recoveryDown = e.down === 2 && e.afterDown === 3 && e.afterDistance <= 5 && e.gain >= 3;
  return call(
    `gain.${e.gain}`,
    2,
    analysis ??
      (shortStop
        ? 'short_yardage_stop'
        : recoveryDown
          ? 'manageable_third'
          : !pass && e.gain >= 4
            ? 'run_setup'
            : undefined),
  );
}

/** The football booth follows the presentation's live events and the match's settled results. */
export class FootballBroadcastAudio extends BroadcastBooth {
  private opened = false;
  private announcedSnap?: SnapRecord;
  private observedSnap?: SnapRecord;
  private observations: SnapObservations = {};
  private setupWindow?: SnapRecord;
  private lastResult?: { rec: SnapRecord; facts: Set<string> };

  constructor() {
    super('/audio/football/');
  }

  opening() {
    if (this.opened) return;
    this.opened = this.offer({
      ...call('welcome', 7),
      graceMs: 12_000,
      followUp: { ...call('pregame_handoff', 7, 'pregame_analysis'), graceMs: 12_000 },
    });
  }

  flag() {
    this.offer(call('flag', 4));
  }

  timeout(match: Match) {
    this.offer({ ...call('timeout', 4, 'timeout_strategy'), variants: footballTimeout(match) });
  }

  snap(
    rec: SnapRecord,
    events: readonly LiveEvent[],
    before: Score,
    match: Match,
    flagCalled: boolean,
    number: (id: string) => number,
  ) {
    this.setupWindow = undefined;
    const facts = ziggyResult(
      rec,
      events,
      before,
      match,
      this.observedSnap === rec ? this.observations : {},
    );
    const result = facts ? { rec, facts } : undefined;
    this.lastResult = result;
    const context = result && ziggyPlay('result', result.facts, () => this.lastResult === result);
    const cue = footballResultCue(rec, events, before, match.home);
    if (cue && !(flagCalled && cue.topic === 'nova.flag')) {
      this.offer({
        ...footballAfterPlay(cue, rec, events, before, match, number),
        analysisContext: context,
      });
    } else if (context) this.offerAnalysis(context, 1);
  }

  beforeSnap(rec: SnapRecord, frame: Frame, match: Match) {
    if (frame.phase !== 'set') {
      if (this.setupWindow === rec && frame.phase !== 'huddle') this.setupWindow = undefined;
      return;
    }
    if (this.announcedSnap === rec) return;
    this.announcedSnap = rec;
    this.setupWindow = rec;
    const context = ziggySetup(rec, match, () => this.setupWindow === rec);
    this.offer({ ...footballBeforeSnap(rec, match), analysisContext: context });
  }

  action(event: LiveEvent, frame: Frame, rec: SnapRecord) {
    if (this.setupWindow === rec && frame.phase !== 'set' && frame.phase !== 'huddle')
      this.setupWindow = undefined;
    if (this.observedSnap !== rec) {
      this.observedSnap = rec;
      this.observations = {};
    }
    observeZiggy(this.observations, event, frame);
    if (this.speaking) return;
    const cue = footballAction(event, frame, rec);
    if (cue) this.offer(cue);
  }

  callSheet(match: Match, current: () => boolean) {
    if (match.phase === 'scrimmage') this.offerAnalysis(ziggySetup(undefined, match, current), 0);
  }

  replay(rec: SnapRecord, current: () => boolean) {
    if (this.lastResult?.rec === rec)
      this.offerAnalysis(ziggyPlay('replay', this.lastResult.facts, current), 6);
  }

  kick(kind: 'kickoff' | 'onside' | 'punt' | 'field-goal') {
    if (kind === 'kickoff') this.offer(call('kickoff_in_flight', 1));
    if (kind === 'field-goal') this.offer(call('kick_up', 1));
  }

  period(stage: 'break' | 'half' | 'final', match: Match, current: () => boolean) {
    const cue =
      stage === 'half'
        ? call('halftime', 4)
        : stage === 'break'
          ? call(match.otRound === 1 ? 'overtime' : 'period_end', 4)
          : call('final', 5);
    this.offer({
      ...cue,
      variants: footballPeriod(stage, match),
      analysisContext: ziggyPeriod(stage, match, current),
    });
  }
}

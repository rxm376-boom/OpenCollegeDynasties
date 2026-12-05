import type { Match, PlayEvent } from '../../../lib/dynasty/football';
import type { SnapRecord } from '../../../lib/dynasty/live/football-game';
import type { Frame, LiveEvent } from '../../../lib/dynasty/live/football';
import { playOf } from '../../../lib/dynasty/playbook';
import type { BroadcastCue } from './broadcast-booth';

const downNames = ['', 'first', 'second', 'third', 'fourth'];
const periods = ['', 'first', 'second', 'third', 'fourth'];
const nova = (name: string) => `nova.${name}`;
const ziggy = (name: string) => `ziggy.${name}`;
const exact = (family: string, ...values: (string | number)[]) =>
  nova(`${family}.exact.${values.join('.')}`);
const alternate = (families: string[], tags: string[] = []) =>
  families.flatMap((family) => [
    nova(`${family}.generic`),
    ...tags.flatMap((tag) => [nova(`${family}.${tag}`), nova(`${family}.generic.${tag}`)]),
  ]);

type Score = { home: number; away: number };

function fieldTags(spot: number) {
  if (spot >= 97) return ['goal_line', 'red_zone', 'other_territory'];
  if (spot >= 80) return ['red_zone', 'other_territory'];
  if (spot > 50) return ['other_territory'];
  if (spot < 50) return ['own_territory'];
  return [];
}

function clockTags(quarter: number, clock: number) {
  return [
    ...(quarter < 5 ? [`quarter_${quarter}`] : ['overtime']),
    ...(quarter === 2 && clock < 120 ? ['late_half'] : []),
    ...(quarter === 4 && clock < 120 ? ['late', 'late_game'] : []),
  ];
}

function yardageTags(e: PlayEvent, first: boolean) {
  return [
    ...fieldTags(e.afterSpot),
    ...clockTags(e.quarter, e.clock),
    ...(e.down >= 3 ? [e.down === 3 ? 'third' : 'fourth'] : []),
    ...(e.gain > 0 && e.gain <= 3 ? ['short', 'short_gain'] : []),
    ...(e.gain >= 15 ? ['chunk', 'long_gain'] : []),
    ...(first ? ['marker'] : []),
  ];
}

export function footballAfterPlay(
  cue: BroadcastCue,
  rec: SnapRecord,
  events: readonly LiveEvent[],
  before: Score,
  match: Match,
  number: (id: string) => number,
): BroadcastCue {
  const e = rec.event!;
  const saw = (t: LiveEvent['t']) => events.some((event) => event.t === t);
  const first =
    e.afterPossession === e.offense &&
    e.afterDown === 1 &&
    (saw('first-down') || (e.gain > 0 && e.gain >= e.distance));
  const tags = [
    ...yardageTags(e, first),
    ...(Math.abs(rec.endZ) > 21 ? ['edge', 'sideline'] : []),
    ...(Math.abs(rec.endZ) <= 3 ? ['middle'] : []),
    ...(saw('broken-tackle') && e.gain > 0 ? ['yards_after'] : []),
  ];
  const variants: string[] = [];
  const color: string[] = [];
  const homeAdded = e.homeScore - before.home;
  const awayAdded = e.awayScore - before.away;
  const scoring = homeAdded > 0 || awayAdded > 0;
  const revoked = e.type === 'penalty' || (rec.took && !rec.onKick);

  if (scoring && cue.priority >= 4 && !revoked) {
    const points = Math.max(homeAdded, awayAdded);
    const oldMargin = homeAdded > 0 ? before.home - before.away : before.away - before.home;
    const lead = homeAdded > 0 ? e.homeScore - e.awayScore : e.awayScore - e.homeScore;
    const scoreTags = [
      ...clockTags(e.quarter, e.clock),
      ...fieldTags(e.spot),
      ...(before.home + before.away === 0 ? ['opening'] : []),
      ...(lead === 0 && oldMargin !== 0 ? ['tie'] : []),
      ...(oldMargin < 0 && lead > 0 ? ['lead', 'ahead'] : []),
      ...(oldMargin > 0 && lead > oldMargin ? ['extend'] : []),
      ...(lead < 0 ? ['closer', ...(lead >= -8 ? ['one_score'] : [])] : []),
      ...(lead >= 9 && lead <= 16 ? ['two_scores'] : []),
      ...(e.quarter <= 2 ? ['first_half'] : e.quarter <= 4 ? ['second_half'] : []),
    ];
    if (points === 6) {
      const touchdownTags = [
        ...scoreTags,
        ...(rec.kind === 'scrimmage' ? [`${downNames[e.down]}_down`] : []),
        ...(e.spot < 97 ? [] : ['goal_line']),
        ...(e.gain >= 30 ? ['explosive'] : []),
        ...(saw('broken-tackle') ? ['contact'] : []),
        ...(rec.kind === 'scrimmage' &&
        homeAdded + awayAdded === 6 &&
        !saw('tackle') &&
        !saw('broken-tackle') &&
        !saw('big-hit')
          ? ['untouched']
          : []),
        ...(match.phase === 'final' ? ['final'] : []),
        ...(e.quarter <= 4 && e.clock <= 0 ? ['time_expiring'] : []),
        ...(e.quarter === 2 && e.clock <= 0 ? ['change_of_half'] : []),
        ...(e.type === 'completion' ? ['pass', 'receiving'] : []),
        ...(e.type === 'run' || e.type === 'scramble' ? ['rush', 'rushing'] : []),
        ...(e.type === 'scramble' ? ['rush_keeper'] : []),
        ...(e.type === 'interception' ? ['turnover'] : []),
        ...(e.type === 'punt' || e.type === 'kickoff' ? ['return'] : []),
      ];
      variants.push(
        ...alternate(
          [
            'touchdown',
            ...(e.type === 'completion' ? ['catch_touchdown'] : []),
            ...(cue.topic === 'nova.defensive_touchdown' ? ['defensive_touchdown'] : []),
            ...(e.type === 'punt' || e.type === 'kickoff' ? ['return_touchdown'] : []),
          ],
          touchdownTags,
        ),
      );
      if (e.type === 'completion') color.push(ziggy('score_pass'));
      if (e.type === 'run') color.push(ziggy('score_rush'));
    } else {
      variants.push(...alternate([cue.topic.slice(5)], scoreTags));
      if (points === 3) color.push(ziggy('made_field_goal'));
    }
    const recapTags = [
      ...scoreTags,
      ...(points === 3 ? ['field_goal'] : []),
      ...(points === 6 ? ['touchdown'] : []),
      ...(cue.topic === 'nova.safety' ? ['safety'] : []),
    ];
    cue = {
      ...cue,
      followUp: {
        topic: nova('scoring_recap.generic'),
        variants: [
          ...alternate(['scoring_recap'], recapTags),
          ...(lead > 0 ? [nova(`scoring_recap.margin.${lead}`)] : []),
          ...(lead === 0 ? alternate(['score_tied'], scoreTags) : []),
        ],
        priority: 1,
        maxDelayMs: 2400,
      },
    };
  } else if (revoked) {
    variants.push(...alternate(['penalty_recap'], tags));
    if (match.phase === 'scrimmage')
      cue = {
        ...cue,
        followUp: {
          topic: exact('penalty_after', match.down, match.distance),
          priority: 2,
          maxDelayMs: 1800,
        },
      };
  } else if (e.type === 'completion' || e.type === 'run' || e.type === 'scramble') {
    const completed = e.type === 'completion';
    const families = [
      ...(e.gain > 0 ? ['gain', completed ? 'pass_gain_recap' : 'run_gain_recap'] : []),
      ...(first ? ['first_down'] : []),
      ...(first && completed ? ['catch_first_down'] : []),
      ...(completed ? ['catch'] : []),
    ];
    variants.push(
      ...alternate(families, [
        ...tags,
        ...(first && completed ? ['pass'] : []),
        ...(first && !completed ? ['rush'] : []),
      ]),
    );
    if (e.type === 'run' && !first && e.gain >= 1 && e.gain < 12 && !saw('fumble')) {
      const concept = playOf(e.offenseCall)?.concept;
      if (concept) {
        const read =
          ({ power: 'power-run', 'qb-sneak': 'sneak' } as Record<string, string>)[concept] ??
          concept;
        variants.push(exact('run_concept', read));
      }
      if (saw('tackle')) variants.push(...alternate(['tackle'], tags));
    }
    if (e.gain > 0) {
      variants.push(
        nova(`gain.${e.gain}`),
        exact(completed ? 'pass_gain_recap' : 'run_gain_recap', e.gain),
      );
      if (first) variants.push(exact('first_down', e.gain));
    }
    if (completed) {
      color.push(ziggy('pass_read'));
    } else {
      color.push(ziggy(e.gain >= 6 ? 'rush_success' : e.gain <= 0 ? 'rush_stop' : 'rush_blocking'));
    }
    if (first) color.push(ziggy('chains'));
    if (e.gain <= 0 && !completed) color.push(ziggy('defense_stop'));
    if (e.gain === 0) variants.push(...alternate(['no_gain']));
    if (e.gain < 0) variants.push(nova(`loss.${-e.gain}`), ...alternate(['loss']));
  } else {
    const family = cue.topic.slice(5);
    variants.push(...alternate([family], tags));
    if (e.type === 'sack') variants.push(exact('sack', -e.gain));
    if (saw('out-of-bounds')) variants.push(...alternate(['out_of_bounds'], tags));
    if (e.type === 'punt' && e.gain > 0) variants.push(exact('punt_distance', e.gain));
    if (e.type === 'kickoff' && e.gain > 0 && e.afterPossession !== e.offense)
      variants.push(nova(`return.${e.gain}`), ...alternate(['return_yards'], [...tags, 'kickoff']));
    if (e.type === 'interception' && e.afterPossession !== e.offense)
      color.push(ziggy('turnover'), ziggy('interception'));
    if (e.type === 'sack') color.push(ziggy('sack'));
    if (e.type === 'incomplete') color.push(ziggy(saw('drop') ? 'drop' : 'incomplete'));
    if (saw('fumble')) color.push(ziggy('fumble'));
    if (saw('fumble') && saw('recovery')) variants.push(...alternate(['fumble_recovery'], tags));
    if (e.type === 'interception' && e.afterPossession !== e.offense) {
      const turnoverTags = [
        ...tags,
        ...(saw('touchback') ? ['touchback'] : []),
        ...(e.afterSpot >= 70 ? ['short_field'] : []),
      ];
      variants.push(...alternate(['interception', 'turnover_recap'], turnoverTags));
    }
    if (e.type === 'field-goal' && saw('kick-missed') && !saw('kick-blocked'))
      color.push(ziggy('missed_field_goal'));
    if (e.type === 'incomplete' || e.type === 'sack') color.push(ziggy('defense_stop'));
  }

  if (
    e.player &&
    !cue.followUp &&
    (scoring || first || e.type === 'sack' || e.type === 'interception')
  )
    cue = {
      ...cue,
      followUp: { topic: exact('jersey_credit', number(e.player)), priority: 0, maxDelayMs: 1500 },
    };
  return { ...cue, variants, analysisVariants: color };
}

export function footballBeforeSnap(rec: SnapRecord, m: Match): BroadcastCue {
  const { kind, setup } = rec;
  const spot = setup.spot,
    margin = m.homeScore - m.awayScore;
  const tags = [
    ...clockTags(m.quarter, m.clock),
    ...(margin === 0 ? ['tied'] : Math.abs(margin) <= 8 ? ['one_score'] : []),
    ...(spot <= 20 ? ['deep'] : []),
    ...(Math.abs(spot - 50) <= 7 ? ['near_midfield'] : []),
  ];
  const fieldSide = spot < 50 ? 'own' : 'opponent';
  const yard = Math.min(spot, 100 - spot);
  const field = spot === 50 ? nova('midfield') : exact('field_position', fieldSide, yard);
  const transient = { priority: 0, maxDelayMs: 1000 };
  if (kind === 'kickoff' || kind === 'onside' || kind === 'punt' || kind === 'field-goal') {
    const family =
      kind === 'field-goal' ? 'field_goal_setup' : kind === 'punt' ? 'punt_setup' : 'kickoff_setup';
    const kickingMargin = setup.offense === m.home ? margin : -margin;
    const variants = [
      ...alternate([family], tags),
      ...(kind === 'field-goal' ? [exact(family, 117 - spot)] : []),
      ...(kind === 'field-goal' && kickingMargin === -3
        ? alternate(['field_goal_to_tie'], tags)
        : []),
      ...(kind === 'field-goal' && kickingMargin < 0 && kickingMargin > -3
        ? alternate(['field_goal_for_lead'], tags)
        : []),
      ...(kind === 'punt' ? [exact('punt_setup', fieldSide, yard)] : []),
    ];
    return {
      ...transient,
      topic: nova(family),
      variants,
      analysis:
        kind === 'field-goal'
          ? ziggy('field_goal_conditions')
          : kind === 'onside'
            ? ziggy('onside_context')
            : kind === 'punt'
              ? ziggy('punt')
              : undefined,
    };
  }
  const goal = m.distance >= 100 - spot;
  const lastSnap = m.events.findLast((event) => event.down >= 1 && event.type !== 'timeout');
  const newDrive = !lastSnap || lastSnap.offense !== setup.offense;
  const variants = [
    ...alternate(['clock_recap'], tags),
    ...(m.down === 1 ? [field] : []),
    ...(kind === 'scrimmage' ? formationReads(setup.offensePlay, tags) : []),
    ...(m.quarter <= 4 && m.clock > 0
      ? [exact('time_remaining', m.quarter, Math.ceil(m.clock))]
      : []),
    ...(newDrive && m.down === 1
      ? [
          ...alternate(['team_drive', 'possession'], [...tags, ...fieldTags(spot)]),
          exact('team_drive', fieldSide, yard),
        ]
      : []),
  ];
  return {
    ...transient,
    topic: goal ? exact('goal_to_go', m.down) : exact('down_distance', m.down, m.distance),
    variants,
    analysis:
      m.down === 4
        ? ziggy('fourth_down')
        : spot >= 80
          ? ziggy('red_zone')
          : m.quarter === 4 && m.clock < 120
            ? ziggy('clock_strategy')
            : undefined,
    analysisVariants:
      m.quarter === 4 &&
      m.clock < 90 &&
      m.clockRunning &&
      (setup.offense === m.home ? margin : -margin) < 0
        ? [ziggy('late_drive')]
        : [],
  };
}

function formationReads(call: string, tags: string[]) {
  const id = playOf(call)?.formationId;
  if (!id) return [];
  const read = id.startsWith('empty-')
    ? 'empty-set'
    : id.startsWith('gun-')
      ? 'shotgun'
      : id.startsWith('pistol-')
        ? 'pistol'
        : id.startsWith('singleback-')
          ? 'single-back-set'
          : id.startsWith('goal-line')
            ? 'goal-line-set'
            : undefined;
  return [...alternate(['formation'], tags), ...(read ? [exact('formation', read)] : [])];
}

export function footballAction(e: LiveEvent, f: Frame, rec: SnapRecord): BroadcastCue | undefined {
  let family: string;
  switch (e.t) {
    case 'handoff':
      family = 'handoff';
      break;
    case 'pitch':
      family = 'toss';
      break;
    case 'throw': {
      const depth = ((f.ball.landX ?? f.ball.x) - f.ball.x) * f.attack;
      const endZone = (f.ball.landX ?? 0) * f.attack > 50;
      family = endZone
        ? 'end_zone_throw'
        : f.scramble
          ? 'throw_on_move'
          : depth >= 20
            ? 'deep_pass'
            : depth > 0 && depth <= 5
              ? 'short_pass'
              : 'pass_release';
      break;
    }
    case 'catch': {
      const receiver = f.players[e.by];
      if (!receiver) return;
      const kick = rec.kind === 'kickoff' || rec.kind === 'punt' || rec.kind === 'onside';
      if (kick) {
        if (f.poss !== 1 || receiver.x * f.attack >= 48 || receiver.move === 'kneel') return;
        family = 'return_underway';
      } else if (rec.kind === 'scrimmage' && e.by < 11) {
        const separation = Math.min(
          ...f.players
            .filter((_, slot) => slot >= 11 && !f.players[slot].down)
            .map((p) => Math.hypot(p.x - receiver.x, p.z - receiver.z)),
        );
        if (separation >= 4) {
          const goal = 50 - receiver.x * f.attack;
          if (goal <= 3) return;
          return {
            topic: nova('catch_in_space'),
            variants: alternate(['catch_in_space'], ['room']),
            priority: 1,
            maxDelayMs: 700,
          };
        }
        return {
          topic: nova('catch'),
          variants: alternate(
            ['catch'],
            [
              ...(separation <= 1.2 ? ['tight'] : []),
              ...(Math.abs(receiver.z) >= 23 ? ['sideline'] : []),
            ],
          ),
          priority: 1,
          maxDelayMs: 700,
        };
      } else return;
      break;
    }
    case 'pump-fake':
      family = 'pump_fake';
      break;
    case 'kick':
      if (e.kind !== 'punt') return;
      family = 'punt_in_flight';
      break;
    default:
      return;
  }
  const tags = [
    ...fieldTags(rec.setup.spot),
    ...(Math.abs(rec.setup.spot - 50) <= 7 ? ['near_midfield'] : []),
    ...(Math.abs(f.ball.z) <= 3 ? ['middle'] : Math.abs(f.ball.z) > 22 ? ['sideline'] : []),
    ...(f.ball.landZ !== undefined && Math.abs(f.ball.landZ) >= 4
      ? [f.ball.landZ * f.attack > 0 ? 'right' : 'left']
      : []),
    ...(rec.setup.down === 4 ? ['fourth'] : rec.setup.down === 3 ? ['third'] : []),
  ];
  return { topic: nova(family), variants: alternate([family], tags), priority: 0, maxDelayMs: 650 };
}

export function footballPeriod(stage: 'break' | 'half' | 'final', m: Match): string[] {
  const margin = Math.abs(m.homeScore - m.awayScore);
  const tags = [
    ...(margin === 0
      ? ['tie', 'tied']
      : margin <= 8
        ? ['one_score']
        : margin <= 16
          ? ['two_scores']
          : []),
  ];
  if (stage === 'final') {
    if (!m.otRound) tags.push('fourth_final');
    return [
      ...alternate(['game_final', 'period_end'], tags),
      ...(!m.otRound ? [exact('period_end', 'fourth')] : []),
    ];
  }
  const ended = m.otRound === 1 && m.quarter > 4 ? 4 : m.quarter - 1;
  const period = periods[ended];
  if (period) tags.push(period);
  if (ended === 4 && m.otRound === 1) tags.push('fourth_ot');
  const last = m.events.at(-1);
  if (last && last.quarter === ended && last.clock <= 0) {
    const before = m.events.at(-2);
    if (before && before.homeScore + before.awayScore < last.homeScore + last.awayScore)
      tags.push('late_score');
    if (last.afterDown > 1 && last.gain < last.distance && last.afterPossession === last.offense)
      tags.push('late_stop');
  }
  if ((ended === 1 || ended === 3) && last?.afterPossession === m.possession)
    tags.push('possession_hold');
  return [
    ...alternate(
      stage === 'half'
        ? ['period_end', 'halftime']
        : ended === 4
          ? ['period_end', 'overtime']
          : ['period_end'],
      tags,
    ),
    ...(period
      ? [exact('period_end', period), ...tags.map((t) => exact('period_end', period, t))]
      : []),
  ];
}

export function footballTimeout(m: Match): string[] {
  const margin = Math.abs(m.homeScore - m.awayScore);
  return alternate(
    ['timeout'],
    [
      ...clockTags(m.quarter, m.clock),
      ...(margin === 0 ? ['tie'] : margin <= 8 ? ['close'] : []),
      ...(m.down === 3 ? ['third'] : m.down === 4 ? ['fourth'] : []),
      ...(m.quarter >= 3 && m.quarter <= 4 ? ['second_half'] : []),
    ],
  );
}

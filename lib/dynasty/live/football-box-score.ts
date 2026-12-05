import { liveStatFactor, teamTotal } from '../football';
import { stat, STAT_KEYS, STAT_LABELS, type Stat, type Vector } from '../statistics';
import { FOUL_RULE, type Foul } from './football';
import type { LiveFootballGame } from './football-game';

const passAttempt = STAT_KEYS.indexOf('passAttempts');
const rushAttempt = STAT_KEYS.indexOf('rushAttempts');

type Values = number | string | { text: string; sort: number };
const ratio = (made: number, attempts: number) => ({
  text: `${made}/${attempts}`,
  sort: attempts ? made / attempts : -1,
});
const per = (total: number, count: number): Values => {
  if (!count) return '—';
  const value = total / count;
  return { text: value.toFixed(1), sort: value };
};

type Column = {
  key: string;
  label: string;
  title: string;
  wide?: boolean;
  value: (line: Vector | undefined, targets: number) => Values;
};
const metric = (key: Stat, label: string, wide = false): Column => ({
  key,
  label,
  title: STAT_LABELS[key],
  wide,
  value: (v) => stat(v, key),
});
const average = (sum: Stat, count: Stat, label: string, title: string, wide = true): Column => ({
  key: label,
  label,
  title,
  wide,
  value: (v) => per(stat(v, sum), stat(v, count)),
});

const groups: { id: string; label: string; activity: Stat[]; columns: Column[] }[] = [
  {
    id: 'passing',
    label: 'Passing',
    activity: ['passAttempts', 'completions', 'passYards', 'passTD', 'passINT'],
    columns: [
      {
        key: 'completion',
        label: 'CMP/ATT',
        title: 'Completions and attempts',
        value: (v) => ratio(stat(v, 'completions'), stat(v, 'passAttempts')),
      },
      metric('passYards', 'YDS'),
      metric('passTD', 'TD'),
      metric('passINT', 'INT', true),
      average('passYards', 'passAttempts', 'AVG', 'Yards per pass attempt'),
    ],
  },
  {
    id: 'rushing',
    label: 'Rushing',
    activity: ['rushAttempts', 'rushYards', 'rushTD'],
    columns: [
      metric('rushAttempts', 'ATT'),
      metric('rushYards', 'YDS'),
      metric('rushTD', 'TD'),
      average('rushYards', 'rushAttempts', 'AVG', 'Yards per rush'),
    ],
  },
  {
    id: 'receiving',
    label: 'Receiving',
    activity: ['receptions', 'recYards', 'recTD'],
    columns: [
      metric('receptions', 'REC'),
      metric('recYards', 'YDS'),
      metric('recTD', 'TD'),
      {
        key: 'targets',
        label: 'TGT',
        title: 'Targets',
        wide: true,
        value: (_, targets) => targets,
      },
      average('recYards', 'receptions', 'AVG', 'Yards per reception'),
    ],
  },
  {
    id: 'defense',
    label: 'Defense',
    activity: ['tackles', 'sacks', 'interceptions', 'fumbleRecoveries', 'defTD', 'safeties'],
    columns: [
      metric('tackles', 'TKL'),
      metric('sacks', 'SACK'),
      metric('interceptions', 'INT'),
      metric('fumbleRecoveries', 'FR', true),
      metric('defTD', 'TD', true),
      metric('safeties', 'SAF', true),
    ],
  },
  {
    id: 'ball-security',
    label: 'Ball Security',
    activity: ['fumbles', 'fumblesLost'],
    columns: [metric('fumbles', 'FUM'), metric('fumblesLost', 'LOST')],
  },
  {
    id: 'kicking',
    label: 'Kicking',
    activity: ['fieldGoalAttempts', 'fieldGoals', 'xpAttempts', 'xp', 'twoAttempts', 'twoPoints'],
    columns: [
      {
        key: 'fg',
        label: 'FG',
        title: 'Field goals made and attempted',
        value: (v) => ratio(stat(v, 'fieldGoals'), stat(v, 'fieldGoalAttempts')),
      },
      {
        key: 'xp',
        label: 'XP',
        title: 'Extra points made and attempted',
        value: (v) => ratio(stat(v, 'xp'), stat(v, 'xpAttempts')),
      },
      {
        key: 'two',
        label: '2PT',
        title: 'Two-point conversions made and attempted',
        wide: true,
        value: (v) => ratio(stat(v, 'twoPoints'), stat(v, 'twoAttempts')),
      },
    ],
  },
  {
    id: 'punting',
    label: 'Punting',
    activity: ['punts', 'puntYards'],
    columns: [
      metric('punts', 'PUNT'),
      metric('puntYards', 'YDS'),
      average('puntYards', 'punts', 'AVG', 'Yards per punt', false),
    ],
  },
  {
    id: 'returns',
    label: 'Returns',
    activity: ['returnYards', 'returnTD'],
    columns: [metric('returnYards', 'YDS'), metric('returnTD', 'TD')],
  },
];

const hasAttempt = (line: NonNullable<LiveFootballGame['snaps'][number]['event']>, key: number) =>
  line.credits?.some(
    ([, school, stat, count]) => school === line.offense && stat === key && count > 0,
  );

/** Reads the accepted game book. A live play acquires stats when its result is official. */
export function footballBoxScore(game: LiveFootballGame) {
  const { m } = game;
  const factor = liveStatFactor(m);
  const scale = (v: Vector) => (factor === 1 ? v : v.map((value) => value * factor));
  const schools = [m.away, m.home] as const;
  const count = Math.max(4, m.quarter);
  const byPeriod = Array.from({ length: count }, () => [0, 0]);
  let priorScore = [0, 0];
  for (const event of m.events) {
    const score = [event.awayScore, event.homeScore];
    const period = byPeriod[event.quarter - 1];
    if (period) {
      for (let side = 0; side < 2; side++) period[side] += score[side] - priorScore[side];
    }
    priorScore = score;
  }
  const targets = new Map<string, number>();
  const down = schools.map((school) => ({
    school,
    first: 0,
    attempts: [0, 0],
    conversions: [0, 0],
  }));
  for (const snap of game.snaps) {
    const event = snap.event;
    if (
      !event ||
      snap.kind === 'kickoff' ||
      snap.kind === 'onside' ||
      snap.kind === 'extra-point' ||
      snap.kind === 'two-point'
    )
      continue;
    const actualPass = hasAttempt(event, passAttempt);
    const counted = actualPass || hasAttempt(event, rushAttempt);
    if (actualPass && event.target) targets.set(event.target, (targets.get(event.target) ?? 0) + 1);
    const totals = down[event.offense === m.away ? 0 : 1];
    const score = event.offense === m.away ? event.awayScore : event.homeScore;
    const td = score - snap.setup.score[event.offense] === 6;
    const penalty = snap.result?.penalty;
    const automatic = !!(
      snap.took &&
      penalty &&
      penalty.on === event.defense &&
      FOUL_RULE[penalty.foul as Foul]?.first
    );
    const first =
      td ||
      (event.afterPossession === event.offense &&
        event.afterDown === 1 &&
        (counted || automatic || event.afterSpot >= event.spot + event.distance));
    if (first) totals.first++;
    if (counted && (event.down === 3 || event.down === 4)) {
      const index = event.down - 3;
      totals.attempts[index]++;
      if (first) totals.conversions[index]++;
    }
  }

  const sides = schools.map((school, side) => ({
    school,
    totals: scale(teamTotal(m, school)),
    score: side === 0 ? m.awayScore : m.homeScore,
    byPeriod: byPeriod.map((values, index) => (index < m.quarter ? values[side] : null)),
    downs: down[side],
  }));
  const [away, home] = sides;
  const compare = (label: string, value: (side: typeof home) => Values) => ({
    label,
    away: value(away),
    home: value(home),
  });
  const yards = (v: Vector) => stat(v, 'rushYards') + stat(v, 'passYards');
  const plays = (v: Vector) => stat(v, 'passAttempts') + stat(v, 'rushAttempts');
  const teams = [away, home] as const;
  const players = sides.flatMap(({ school }) =>
    m.teams[school].players.map((athlete) => ({
      id: athlete.id,
      name: athlete.name,
      school,
      position: athlete.position,
      number: game.numberOf(athlete.id),
      overall: athlete.ability,
      line: m.stats[athlete.id] ? scale(m.stats[athlete.id][4]) : undefined,
      targets: (targets.get(athlete.id) ?? 0) * factor,
    })),
  );
  return {
    teams,
    normalized: factor !== 1,
    periods: byPeriod.map((_, index) =>
      index < 4 ? `Q${index + 1}` : index === 4 && count === 5 ? 'OT' : `OT${index - 3}`,
    ),
    comparison: [
      compare('Total Yards', ({ totals }) => yards(totals)),
      compare('Passing Yards', ({ totals }) => stat(totals, 'passYards')),
      compare('Rushing Yards', ({ totals }) => stat(totals, 'rushYards')),
      compare('Offensive Plays', ({ totals }) => plays(totals)),
      compare('Yards per Play', ({ totals }) => per(yards(totals), plays(totals))),
      compare('First Downs', ({ downs }) => downs.first * factor),
      compare('Third Downs', ({ downs }) =>
        ratio(downs.conversions[0] * factor, downs.attempts[0] * factor),
      ),
      compare('Fourth Downs', ({ downs }) =>
        ratio(downs.conversions[1] * factor, downs.attempts[1] * factor),
      ),
      compare('Turnovers', ({ totals }) => stat(totals, 'passINT') + stat(totals, 'fumblesLost')),
      compare('Sacks', ({ totals }) => stat(totals, 'sacks')),
      compare('Penalties / Yards', ({ school }) => {
        const { count, yards } = m.penalties[school];
        return { text: `${count * factor}/${yards * factor}`, sort: yards * factor };
      }),
      compare('Possessions', ({ school }) => m.possessions[school] * factor),
    ],
    categories: groups.map(({ id, label, columns, activity }) => ({
      id,
      label,
      columns: columns.map(({ value: _, ...column }) => column),
      rows: players.flatMap(({ line, targets, ...player }) =>
        activity.some((key) => stat(line, key) !== 0) || (id === 'receiving' && targets > 0)
          ? [
              {
                ...player,
                values: Object.fromEntries(
                  columns.map((col) => [col.key, col.value(line, targets)]),
                ),
              },
            ]
          : [],
      ),
    })),
  };
}

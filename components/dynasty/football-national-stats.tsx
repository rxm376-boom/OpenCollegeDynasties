'use client';
import { useMemo, useState } from 'react';
import type { Player, World } from '../../lib/dynasty/engine';
import {
  footballSeasonResults,
  footballSeasonTeams,
  type FootballSeasonTeam,
} from '../../lib/dynasty/football-national-stats';
import {
  seasonStats,
  stat,
  STAT_LABELS,
  type Line,
  type Stat,
  type Vector,
} from '../../lib/dynasty/engine';
import { SchoolCell } from './dense-table';
import { Facts } from './ui';
import { shortStat, STAT_CATEGORIES } from './history';
import { NationalStatsTable, type NationalStatsColumn } from './national-stats-table';
import { Tabs } from './tabs';

const categories: [string, Stat[]][] = STAT_CATEGORIES.map(([name, metrics]) => [
  name,
  name === 'Kicking'
    ? ['fieldGoals', 'fieldGoalAttempts', 'xp', 'xpAttempts', 'twoPoints', 'twoAttempts']
    : name === 'Defense'
      ? [...metrics, 'safeties']
      : metrics,
]);
const secondMetric: Partial<Record<Stat, Stat>> = {
  passYards: 'passTD',
  rushYards: 'rushTD',
  recYards: 'receptions',
  tackles: 'sacks',
  fumbles: 'fumblesLost',
  returnYards: 'returnTD',
  fieldGoals: 'fieldGoalAttempts',
  puntYards: 'punts',
};
function statColumns<Row>(
  metrics: Stat[],
  vector: (row: Row) => Vector | null,
  lead: Stat,
): NationalStatsColumn<Row>[] {
  return metrics.map((k) => ({
    key: k,
    label: shortStat[k] ?? STAT_LABELS[k],
    title: STAT_LABELS[k],
    numeric: true,
    wide: k !== lead && k !== secondMetric[lead],
    value: (r) => {
      const v = vector(r);
      return v ? stat(v, k) : null;
    },
  }));
}
const schoolColumn = <Row,>(
  school: (r: Row) => string,
  profile: (n: string) => void,
  compactOnPhone = false,
): NationalStatsColumn<Row> => ({
  key: 'school',
  label: 'School',
  value: school,
  render: (r) => (
    <button className="name-link" aria-label={school(r)} onClick={() => profile(school(r))}>
      <SchoolCell name={school(r)} compactOnPhone={compactOnPhone} />
    </button>
  ),
});
function summaryColumns(defense: boolean): NationalStatsColumn<FootballSeasonTeam>[] {
  const vector = (r: FootballSeasonTeam) => (defense ? r.allowed : r.totals);
  const points = (r: FootballSeasonTeam) => (defense ? r.pointsAgainst : r.pointsFor);
  const yards = (r: FootballSeasonTeam) =>
    stat(vector(r), 'passYards') + stat(vector(r), 'rushYards');
  const suffix = defense ? ' allowed' : '';
  const pointValue = (r: FootballSeasonTeam) => (r.scoredGames === r.games ? points(r) : null);
  const yardValue = (r: FootballSeasonTeam) => (r.boxedGames === r.games ? yards(r) : null);
  const perGame = (r: FootballSeasonTeam, total: number | null) =>
    total === null ? null : total / r.games;
  const average = (total: (r: FootballSeasonTeam) => number | null) => ({
    value: (r: FootballSeasonTeam) => perGame(r, total(r)),
    render: (r: FootballSeasonTeam) => perGame(r, total(r))?.toFixed(1) ?? '—',
  });
  return [
    {
      key: 'points',
      label: defense ? 'PA' : 'PF',
      title: 'Points' + suffix,
      numeric: true,
      value: pointValue,
      wide: true,
    },
    {
      key: 'ppg',
      label: defense ? 'PA/G' : 'PTS/G',
      title: 'Points' + suffix + ' per game',
      numeric: true,
      ...average(pointValue),
    },
    {
      key: 'yards',
      label: 'YDS',
      title: 'Total yards' + suffix,
      numeric: true,
      value: yardValue,
      wide: true,
    },
    {
      key: 'ypg',
      label: 'YDS/G',
      title: 'Yards' + suffix + ' per game',
      numeric: true,
      ...average(yardValue),
    },
    ...(['passYards', 'rushYards'] as const).map((k) => ({
      key: k,
      label: k === 'passYards' ? 'PASS YDS' : 'RUSH YDS',
      title: STAT_LABELS[k] + suffix,
      numeric: true,
      wide: true,
      value: (r: FootballSeasonTeam) => (r.boxedGames === r.games ? stat(vector(r), k) : null),
    })),
  ];
}
export function NationalFootballStats({
  world,
  kind,
  profile,
  person,
}: {
  world: World;
  kind: 'players' | 'teams';
  profile: (school: string) => void;
  person?: (p: Player) => void;
}) {
  const [group, setGroup] = useState(kind === 'teams' ? 'Total offense' : 'Passing');
  const metrics = categories.find(([name]) => name === group)?.[1] ?? [];
  const lead = metrics.find((k) => k.endsWith('Yards')) ?? metrics[0];
  const results = useMemo(() => footballSeasonResults(world), [world]);
  const teams = useMemo(
    () => (kind === 'teams' ? footballSeasonTeams(results) : []),
    [kind, results],
  );
  const missingBoxes = results.filter((r) => !r.box).length;
  const players = useMemo(() => (kind === 'players' ? seasonStats(world) : []), [kind, world]);
  const profiles = useMemo(
    () => new Map((kind === 'players' && person ? world.players : []).map((p) => [p.id, p])),
    [kind, world, person],
  );
  const summary = group === 'Total offense' || group === 'Total defense';
  const groups = [
    ...(kind === 'teams' ? ['Total offense', 'Total defense'] : []),
    ...categories.map(([n]) => n),
  ];
  const playerColumns: NationalStatsColumn<Line>[] = [
    {
      key: 'name',
      label: 'Player',
      value: (r) => r[1],
      render: (r) => {
        const p = profiles.get(r[0]);
        return (
          <>
            {person && p ? (
              <button className="name-link" onClick={() => person(p)}>
                {r[1]}
              </button>
            ) : (
              r[1]
            )}
            <small>{r[2]}</small>
          </>
        );
      },
    },
    schoolColumn((r) => r[3], profile, true),
    ...statColumns<Line>(metrics, (r) => r[4], lead),
  ];
  const teamColumns: NationalStatsColumn<FootballSeasonTeam>[] = [
    schoolColumn((r) => r.school, profile),
    {
      key: 'games',
      label: 'GP',
      title: 'Games played',
      numeric: true,
      wide: true,
      value: (r) => r.games,
    },
    {
      key: 'record',
      label: 'W–L',
      title: 'Record (winning percentage)',
      numeric: true,
      value: (r) => r.wins / r.games,
      render: (r) => `${r.wins}–${r.losses}`,
    },
    ...(summary
      ? summaryColumns(group === 'Total defense')
      : statColumns<FootballSeasonTeam>(
          metrics,
          (r) => (r.boxedGames === r.games ? r.totals : null),
          lead,
        )),
  ];
  return (
    <>
      <Tabs
        level={3}
        label="Football stat categories"
        items={groups.map(
          (g) => [g, kind === 'teams' && g === 'Defense' ? 'Defensive plays' : g] as const,
        )}
        value={group}
        onChange={setGroup}
      />
      {(missingBoxes > 0 || world.statistics?.partial) && (
        <Facts
          items={[
            missingBoxes > 0
              ? {
                  label: 'Games with Box Scores',
                  value: `${results.length - missingBoxes} / ${results.length}`,
                }
              : { label: 'Stat Coverage', value: 'Partial Season' },
          ]}
        />
      )}
      {kind === 'teams' ? (
        <NationalStatsTable
          key={group}
          rows={teams}
          columns={teamColumns}
          rowKey={(r) => r.school}
          initial={{
            key: summary ? 'ppg' : lead,
            dir: group === 'Total defense' ? 'asc' : 'desc',
          }}
        />
      ) : (
        <NationalStatsTable
          key={group}
          rows={players.filter((r) => metrics.some((k) => stat(r[4], k) !== 0))}
          columns={playerColumns}
          rowKey={(r) => JSON.stringify([r[3], r[0]])}
          initial={{ key: lead, dir: 'desc' }}
        />
      )}
    </>
  );
}

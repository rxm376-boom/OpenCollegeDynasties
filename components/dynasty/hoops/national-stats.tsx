'use client';
import { useMemo, useState } from 'react';
import * as T from '../../../lib/dynasty/hoops/types';
import {
  nationalPlayerStats,
  nationalTeamStats,
  type BasketballSeasonRow as Row,
} from '../../../lib/dynasty/hoops/national-stats';
import { fmt1 } from '../../../lib/dynasty/hoops/view';
import { SchoolCell } from '../dense-table';
import { NationalStatsTable, type NationalStatsColumn } from '../national-stats-table';
import { Tabs } from '../tabs';
import { Facts } from '../ui';
import { SchoolLink } from './common';

const categories = ['Scoring', 'Shooting', 'Rebounding', 'Playmaking', 'Defense'] as const;
type Category = (typeof categories)[number];
type Column = NationalStatsColumn<Row>;
type Measure = (row: Row) => number | null;

function metric(
  key: string,
  label: string,
  title: string,
  value: Measure,
  { decimal = false, wide = false, asc = false } = {},
): Column {
  return {
    key,
    label,
    title,
    numeric: true,
    value,
    wide,
    asc,
    render: (r) => {
      const n = value(r);
      return n === null ? '—' : decimal ? fmt1(n) : n.toLocaleString('en-US');
    },
  };
}

function rate(key: string, label: string, title: string, slots: number[], asc = false) {
  return metric(
    key,
    label,
    title,
    (r) => (r.line && r.games ? slots.reduce((n, i) => n + r.line![i], 0) / r.games : null),
    { decimal: true, asc },
  );
}

function shooting(label: string, title: string, made: number, attempted: number) {
  return metric(
    label,
    label,
    title,
    (r) => (r.line?.[attempted] ? (100 * r.line[made]) / r.line[attempted] : null),
    { decimal: true },
  );
}

function statColumns(group: Category, teams: boolean): Column[] {
  switch (group) {
    case 'Scoring':
      return [
        metric('ppg', 'PPG', 'Points per game', (r) => (r.games ? r.points / r.games : null), {
          decimal: true,
        }),
        ...(teams
          ? [
              metric('opp', 'OPP PPG', 'Opponent points per game', (r) => r.allowed! / r.games, {
                decimal: true,
                asc: true,
              }),
              metric(
                'margin',
                '+/−',
                'Scoring margin per game',
                (r) => (r.points - r.allowed!) / r.games,
                { decimal: true },
              ),
              metric('w', 'W', 'Wins', (r) => r.wins!, { wide: true }),
              metric('l', 'L', 'Losses', (r) => r.games - r.wins!, { wide: true, asc: true }),
            ]
          : [rate('mpg', 'MPG', 'Minutes per game', [T.MIN])]),
        metric('pts', 'PTS', 'Total points', (r) => r.points),
      ];
    case 'Shooting':
      return [
        shooting('FG%', 'Field-goal percentage', T.FGM, T.FGA),
        shooting('3P%', 'Three-point percentage', T.TPM, T.TPA),
        shooting('FT%', 'Free-throw percentage', T.FTM, T.FTA),
        ...(
          [
            [T.FGA, 'FGA', 'Field-goal attempts'],
            [T.TPA, '3PA', 'Three-point attempts'],
            [T.FTA, 'FTA', 'Free-throw attempts'],
          ] as const
        ).map(([slot, label, title]) =>
          metric(label, label, title, (r) => r.line?.[slot] ?? null, { wide: true }),
        ),
      ];
    case 'Rebounding':
      return [
        rate('rpg', 'RPG', 'Rebounds per game', [T.ORB, T.DRB]),
        rate('orpg', 'ORB/G', 'Offensive rebounds per game', [T.ORB]),
        rate('drpg', 'DRB/G', 'Defensive rebounds per game', [T.DRB]),
      ];
    case 'Playmaking':
      return [
        rate('apg', 'APG', 'Assists per game', [T.AST]),
        rate('topg', 'TO/G', 'Turnovers per game', [T.TOV], true),
        metric(
          'ato',
          'AST/TO',
          'Assists per turnover',
          (r) => (r.line?.[T.TOV] ? r.line[T.AST] / r.line[T.TOV] : null),
          { decimal: true },
        ),
      ];
    case 'Defense':
      return [
        rate('spg', 'SPG', 'Steals per game', [T.STL]),
        rate('bpg', 'BPG', 'Blocks per game', [T.BLK]),
        rate('pfg', 'PF/G', 'Personal fouls per game', [T.PF], true),
      ];
  }
}

export function HoopsNationalStats({
  s,
  kind,
  own,
}: {
  s: T.HSportState;
  kind: 'players' | 'teams';
  own?: string;
}) {
  const [group, setGroup] = useState<Category>('Scoring');
  const teams = kind === 'teams';
  const rows = useMemo(() => (teams ? nationalTeamStats(s) : nationalPlayerStats(s)), [s, teams]);
  const metrics = statColumns(group, teams);
  const columns: Column[] = [
    ...(!teams
      ? [
          {
            key: 'player',
            label: 'Player',
            value: (r: Row) => r.player!,
            render: (r: Row) => (
              <>
                {r.player}
                <small>{r.pos}</small>
              </>
            ),
          },
        ]
      : []),
    {
      key: 'school',
      label: 'School',
      value: (r) => r.school,
      render: (r) => (
        <SchoolLink name={r.school}>
          <span className={r.school === own ? 'hoops-team own' : ''}>
            <SchoolCell name={r.school} />
          </span>
        </SchoolLink>
      ),
    },
    metric('games', 'GP', 'Games played', (r) => r.games, { wide: !teams }),
    ...metrics,
  ];
  const partial = teams && group !== 'Scoring' && rows.some((r) => !r.line);
  return (
    <>
      <Tabs
        level={3}
        label="Basketball stat categories"
        items={categories.map((c) => [c, c] as const)}
        value={group}
        onChange={setGroup}
      />
      {!teams && s.real === s.year && (
        <Facts items={[{ label: 'Stat Coverage', value: 'Recorded Games' }]} />
      )}
      {partial && (
        <Facts
          items={[
            {
              label: 'Schools with Complete Stats',
              value: `${rows.filter((row) => row.line).length} / ${rows.length}`,
            },
          ]}
        />
      )}
      <NationalStatsTable
        key={kind + group}
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        initial={{ key: metrics[0].key, dir: 'desc' }}
      />
    </>
  );
}

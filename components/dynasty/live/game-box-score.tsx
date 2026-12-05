'use client';
import { Fragment, useState } from 'react';
import { schoolAbbr } from '../../../lib/dynasty/logos';
import { useSort } from '../dense-table';
import { SchoolLogo } from '../school-logo';
import { schoolStyle } from '../showcase';
import { Tabs } from '../tabs';
import { Field, Segmented, Select } from '../ui';
import type {
  BoxScoreCategory,
  BoxScoreData,
  BoxScorePlayer,
  BoxScoreTeam,
  StatValue,
} from './box-score-data';
import './game-management.css';

const textOf = (value: StatValue | undefined) =>
  typeof value === 'object' ? value.text : (value ?? '—');
const sortOf = (value: StatValue | undefined) =>
  typeof value === 'object' ? value.sort : (value ?? null);

function ScoreLine({ teams, periods }: Pick<BoxScoreData, 'teams' | 'periods'>) {
  return (
    <section className="game-score-line" aria-label="Score by period">
      {teams.map((team) => (
        <div className="game-score-side" key={team.school} style={schoolStyle(team.school)}>
          <SchoolLogo name={team.school} size={60} />
          <span>{team.school}</span>
        </div>
      ))}
      <div className="game-periods table-wrap dense-table">
        {/* fixed order: period scores are chronological */}
        <table aria-label="Period scoring">
          <thead>
            <tr>
              <th scope="col">Team</th>
              {periods.map((period) => (
                <th scope="col" key={period} className="num">
                  {period}
                </th>
              ))}
              <th scope="col" className="num game-score-total">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {teams.map((team) => (
              <tr key={team.school} style={schoolStyle(team.school)}>
                <th scope="row" title={team.school}>
                  {schoolAbbr(team.school)}
                </th>
                {periods.map((period, i) => (
                  <td key={period} className="num">
                    {team.byPeriod[i] ?? '—'}
                  </td>
                ))}
                <td className="num game-score-total">{team.score}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function TeamComparison({ teams, comparison }: Pick<BoxScoreData, 'teams' | 'comparison'>) {
  return (
    <div className="game-stat-table table-wrap dense-table">
      {/* fixed order: team comparisons keep the sport's box-score order */}
      <table aria-label="Team stats">
        <thead>
          <tr>
            <th scope="col" className="num" style={schoolStyle(teams[0].school)}>
              {schoolAbbr(teams[0].school)}
            </th>
            <th scope="col">Statistic</th>
            <th scope="col" className="num" style={schoolStyle(teams[1].school)}>
              {schoolAbbr(teams[1].school)}
            </th>
          </tr>
        </thead>
        <tbody>
          {comparison.map((row) => (
            <tr key={row.label}>
              <td className="num">{textOf(row.away)}</td>
              <th scope="row">{row.label}</th>
              <td className="num">{textOf(row.home)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PlayerStats({
  category,
  teams,
  team,
}: {
  category: BoxScoreCategory;
  teams: readonly [BoxScoreTeam, BoxScoreTeam];
  team: 'both' | 'away' | 'home';
}) {
  const rows =
    team === 'both'
      ? category.rows
      : category.rows.filter((row) => row.school === teams[team === 'away' ? 0 : 1].school);
  const sorted = useSort<BoxScorePlayer>(rows, {
    player: (p) => p.name,
    school: (p) => p.school,
    ...Object.fromEntries(
      category.columns.map((col) => [col.key, (p: BoxScorePlayer) => sortOf(p.values[col.key])]),
    ),
  });
  const [picked, setPicked] = useState<string>();
  const active = sorted.rows.find((p) => p.id === picked) ?? sorted.rows[0];
  return (
    <>
      {active && (
        <div className="game-stat-player" style={schoolStyle(active.school)}>
          {active.portrait && <div className="game-player-portrait">{active.portrait}</div>}
          <div>
            <p className="game-stat-player-meta">
              {active.number != null && <span>{`#${active.number}`}</span>}
              {active.position && <span>{active.position}</span>}
            </p>
            <strong>{active.name}</strong>
          </div>
          {active.overall !== undefined && (
            <span className="game-overall">
              <b>{active.overall}</b> OVR
            </span>
          )}
        </div>
      )}
      <div className="game-stat-table game-player-table table-wrap dense-table">
        <table aria-label={`${category.label} player stats`}>
          <thead>
            <tr>
              {team === 'both' && sorted.head('Team', 'school')}
              {sorted.head('Player', 'player')}
              {category.columns.map((col) => (
                <Fragment key={col.key}>
                  {sorted.head(col.label, col.key, col.wide ? 'num col-wide' : 'num', col.title)}
                </Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.rows.map((p) => (
              <tr
                key={p.id}
                className={active?.id === p.id ? 'pickable picked' : 'pickable'}
                style={schoolStyle(p.school)}
                onClick={() => setPicked(p.id)}
              >
                {team === 'both' && <td title={p.school}>{schoolAbbr(p.school)}</td>}
                <td>
                  <button
                    type="button"
                    className="name-link"
                    aria-pressed={active?.id === p.id}
                    onClick={() => setPicked(p.id)}
                  >
                    {p.name}
                  </button>
                </td>
                {category.columns.map((col) => (
                  <td key={col.key} className={col.wide ? 'num col-wide' : 'num'}>
                    {textOf(p.values[col.key])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!sorted.rows.length && <p className="empty-state">No Player Stats Yet</p>}
      </div>
    </>
  );
}

export function GameBoxScore({ data }: { data: BoxScoreData }) {
  const [page, setPage] = useState<'team' | 'players'>('team');
  const [team, setTeam] = useState<'both' | 'away' | 'home'>('both');
  const [categoryId, setCategoryId] = useState('');
  const category = data.categories.find(({ id }) => id === categoryId) ?? data.categories[0];
  return (
    <div className="game-box-score">
      <Tabs
        level={2}
        label="Box Score"
        value={page}
        onChange={setPage}
        items={[
          ['team', 'Team Stats'],
          ['players', 'Player Stats'],
        ]}
      />
      {page === 'team' ? (
        <>
          <ScoreLine teams={data.teams} periods={data.periods} />
          <TeamComparison teams={data.teams} comparison={data.comparison} />
        </>
      ) : (
        category && (
          <>
            <div className="field-row">
              <Field label="Team" group>
                <Segmented
                  label="Team"
                  value={team}
                  onChange={setTeam}
                  options={[
                    ['both', 'Both'],
                    ['away', schoolAbbr(data.teams[0].school)],
                    ['home', schoolAbbr(data.teams[1].school)],
                  ]}
                />
              </Field>
              {data.categories.length > 1 && (
                <Field label="Category">
                  <Select
                    aria-label="Category"
                    value={category.id}
                    onChange={(e) => setCategoryId(e.target.value)}
                  >
                    {data.categories.map(({ id, label }) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
            </div>
            <PlayerStats key={category.id} category={category} teams={data.teams} team={team} />
          </>
        )
      )}
    </div>
  );
}

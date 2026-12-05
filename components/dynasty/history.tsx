'use client';
import { SchoolCell, useSort } from './dense-table';
import { Readout, Select, Facts, ReadoutRow, Section, Field } from './ui';
import * as H from '../../lib/dynasty/heritage';
import { SchoolName } from './school-logo';
import { Fragment, useState } from 'react';
import { useFullWorld } from './archive';
import * as E from '../../lib/dynasty/engine';
import { Tabs } from './tabs';
type Past = {
  championships: number[];
  wins?: number;
  losses?: number;
  ties?: number;
  bowlWins?: number;
  bowlLosses?: number;
  titlePolicy: string;
  otherTitles?: Record<string, number[]>;
  conferenceTitles?: number[];
};
export const shortStat: Partial<Record<E.Stat, string>> = {
  passAttempts: 'ATT',
  completions: 'CMP',
  passYards: 'YDS',
  passTD: 'TD',
  passINT: 'INT',
  rushAttempts: 'ATT',
  rushYards: 'YDS',
  rushTD: 'TD',
  receptions: 'REC',
  recYards: 'YDS',
  recTD: 'TD',
  tackles: 'TKL',
  sacks: 'SACK',
  interceptions: 'INT',
  fieldGoals: 'FG',
  xp: 'XP',
  twoPoints: '2PT',
  safeties: 'SAF',
  punts: 'PUNTS',
  puntYards: 'YDS',
  fumbles: 'FUM',
  fumblesLost: 'LOST',
  fumbleRecoveries: 'FR',
  defTD: 'TD',
  returnTD: 'TD',
  returnYards: 'YDS',
  fieldGoalAttempts: 'FGA',
  xpAttempts: 'XPA',
  twoAttempts: '2PA',
};
/** Football's stat categories, in box-score order: a player per row, a column per stat. */
export const STAT_CATEGORIES: [string, E.Stat[]][] = [
  ['Passing', ['completions', 'passAttempts', 'passYards', 'passTD', 'passINT']],
  ['Rushing', ['rushAttempts', 'rushYards', 'rushTD']],
  ['Receiving', ['receptions', 'recYards', 'recTD']],
  ['Defense', ['tackles', 'sacks', 'interceptions', 'defTD']],
  ['Ball security', ['fumbles', 'fumblesLost', 'fumbleRecoveries']],
  ['Returns', ['returnYards', 'returnTD']],
  ['Kicking', ['fieldGoals', 'xp', 'twoPoints', 'safeties']],
  ['Punting', ['punts', 'puntYards']],
];
const number = (v: number) => v.toLocaleString('en-US');
const years = (a: number, b: number) => (a === b ? String(a) : a + '–' + b);
const pct = (w: number, l: number) => (w + l ? (w / (w + l)).toFixed(3).replace(/^0/, '') : '.000');
/**
 * A school's history and records, as cards on one grid: the program before the dynasty, the
 * dynasty so far, then the school's record book.
 */
function SchoolHistoryView({ world: w, school }: { world: E.World; school: string }) {
  const p = E.HISTORY_BASELINE.profiles[
      E.originOf(school) as keyof typeof E.HISTORY_BASELINE.profiles
    ] as Past | undefined,
    r = H.programRecord(w, school),
    [scope, setScope] = useState<E.Scope>('season'),
    [metric, setMetric] = useState<E.Stat>('rushYards'),
    rows = E.recordLeaders(w, school, scope, metric),
    leaders = useSort(
      rows.slice(0, 25),
      {
        rank: (r) => r.rank,
        name: (r) => r.name,
        value: (r) => r.value,
        years: (r) => r.last,
      },
      { asc: ['rank'] },
    ),
    m = w.statistics?.milestones[school];
  return (
    <>
      {p && (
        <Section title="Through 2025">
          <Readout>
            <ReadoutRow
              label="National titles"
              value={p.championships.length}
              note={p.championships.length ? <Facts items={p.championships} /> : undefined}
            />
            {p.otherTitles &&
              Object.entries(p.otherTitles).map(([division, ys]) => (
                <ReadoutRow
                  key={division}
                  label={division + ' national titles'}
                  value={ys.length}
                  note={<Facts items={ys} />}
                />
              ))}
            {p.conferenceTitles && (
              <ReadoutRow
                label="Conference titles"
                value={p.conferenceTitles.length}
                note={<Facts items={p.conferenceTitles.slice(-6)} />}
              />
            )}
            {p.wins !== undefined && (
              <ReadoutRow label="Record" value={p.wins + '–' + p.losses + '–' + p.ties} />
            )}
            {p.wins !== undefined && (
              <ReadoutRow label="Bowl record" value={p.bowlWins + '–' + p.bowlLosses} />
            )}
          </Readout>
        </Section>
      )}
      <Section title="Dynasty">
        {r.seasons ? (
          <Readout>
            <ReadoutRow
              label="Record"
              value={r.wins + '–' + r.losses}
              note={
                pct(r.wins, r.losses) +
                ' in ' +
                r.seasons +
                (r.seasons === 1 ? ' season' : ' seasons')
              }
            />
            <ReadoutRow
              label="National titles"
              value={r.nationalTitles.length}
              note={r.nationalTitles.length ? <Facts items={r.nationalTitles} /> : undefined}
            />
            <ReadoutRow
              label="Conference titles"
              value={r.conferenceTitles.length}
              note={
                r.conferenceTitles.length ? (
                  <Facts items={r.conferenceTitles.slice(-6)} />
                ) : undefined
              }
            />
            <ReadoutRow label="Bowl record" value={r.bowlWins + '–' + r.bowlLosses} />
            <ReadoutRow label="Playoff trips" value={r.playoffs} />
            <ReadoutRow label="Playoff wins" value={r.playoffWins} />
            <ReadoutRow
              label="Final polls ranked"
              value={r.ranked}
              note={r.bestRank ? 'Best No. ' + r.bestRank : undefined}
            />
            <ReadoutRow label="Ten-win seasons" value={r.tenWin} />
            {r.best && (
              <ReadoutRow
                label="Best season"
                value={r.best[1] + '–' + r.best[2]}
                note={String(r.best[0])}
              />
            )}
          </Readout>
        ) : (
          <p className="empty-state">No seasons played yet.</p>
        )}
      </Section>
      <Section title="School records">
        <div className="field-row">
          <Field label="Record scope">
            <Select
              aria-label="School record scope"
              value={scope}
              onChange={(e) => setScope(e.target.value as E.Scope)}
            >
              <option value="season">Single season</option>
              <option value="career">School career</option>
              <option value="game">Single game</option>
            </Select>
          </Field>
          <Field label="Statistic">
            <Select
              aria-label="School record statistic"
              value={metric}
              onChange={(e) => setMetric(e.target.value as E.Stat)}
            >
              {E.RECORD_STATS.map((s) => (
                <option key={s} value={s}>
                  {E.STAT_LABELS[s]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {leaders.rows.length ? (
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {leaders.head('#', 'rank', 'num')}
                  {leaders.head('Player', 'name')}
                  {leaders.head(E.STAT_LABELS[metric], 'value', 'num')}
                  {leaders.head('Years', 'years', 'num')}
                </tr>
              </thead>
              <tbody>
                {leaders.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="num">{r.rank}</td>
                    <td>{r.name}</td>
                    <td className="num">
                      <b>{number(r.value)}</b>
                    </td>
                    <td className="num">{years(r.first, r.last)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty-state">{`No ${E.STAT_LABELS[metric].toLowerCase()} leaders yet.`}</p>
        )}
        <Readout>
          <ReadoutRow label="1,000-yard rushing seasons" value={m?.rush1000 || 0} />
          <ReadoutRow label="1,000-yard receiving seasons" value={m?.rec1000 || 0} />
          <ReadoutRow label="3,000-yard passing seasons" value={m?.pass3000 || 0} />
        </Readout>
      </Section>
    </>
  );
}
const playerMetrics = (position: string): E.Stat[] =>
  position === 'QB'
    ? ['passYards', 'passTD', 'completions', 'passAttempts', 'passINT', 'rushYards']
    : position === 'RB'
      ? ['rushYards', 'rushTD', 'rushAttempts', 'receptions', 'recYards']
      : ['WR', 'TE'].includes(position)
        ? ['recYards', 'receptions', 'recTD', 'rushYards']
        : position === 'K'
          ? ['fieldGoals', 'xp']
          : position === 'P'
            ? ['punts', 'puntYards']
            : ['tackles', 'sacks', 'interceptions'];
function PlayerStatisticsView({
  world: w,
  id,
  position,
  heading = true,
}: {
  world: E.World;
  id: string;
  name: string;
  position: string;
  heading?: boolean;
}) {
  const metrics = playerMetrics(position),
    current = E.seasonStats(w).filter((r) => r[0] === id),
    careers = E.careerStats(w, id);
  return (
    <section className="player-statistics">
      {heading && <h3>Statistics & school records</h3>}
      {!current.length && !careers.length ? (
        <p className="empty-state">No game statistics yet.</p>
      ) : (
        <>
          {current.map((row) => (
            <div key={row[3]}>
              <h3>
                {`${w.year} · `}
                <SchoolName name={row[3]} />
              </h3>
              <Readout
                items={metrics.map((k) => ({
                  label: E.STAT_LABELS[k],
                  value: number(E.stat(row[4], k)),
                }))}
              />
              <Readout>
                {metrics
                  .filter((k) => E.RECORD_STATS.includes(k) && E.stat(row[4], k) > 0)
                  .slice(0, 3)
                  .map((k) => {
                    const v = E.stat(row[4], k),
                      r = E.recordStanding(w, row[3], 'season', k, v),
                      // only a real standing or record gets a line; no filler when there is none
                      parts = [
                        r.record !== null
                          ? (r.gap
                              ? number(r.gap) + ' from the school record'
                              : 'Matches or beats the school record') + ` (${number(r.record)})`
                          : '',
                        ['rushYards', 'recYards'].includes(k) && v >= 1000
                          ? '1,000-yard season'
                          : '',
                      ].filter(Boolean);
                    return parts.length ? (
                      <ReadoutRow
                        key={k}
                        label={E.STAT_LABELS[k]}
                        value={<Facts items={parts} />}
                      />
                    ) : null;
                  })}
              </Readout>
            </div>
          ))}
          <h3>Tracked college seasons</h3>
          {careers.map((c) => (
            <div key={c.school}>
              <b>
                <SchoolName name={c.school} />
              </b>
              <div className="table-wrap dense-table">
                {/* fixed order: a career season by season */}
                <table>
                  <thead>
                    <tr>
                      <th>Season</th>
                      {metrics.slice(0, 3).map((k) => (
                        <th key={k}>{E.STAT_LABELS[k]}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(c.years)
                      .sort(([a], [b]) => Number(a) - Number(b))
                      .map(([y, v]) => (
                        <tr key={y}>
                          <td>{y}</td>
                          {metrics.slice(0, 3).map((k) => (
                            <td key={k}>{number(E.stat(v, k))}</td>
                          ))}
                        </tr>
                      ))}
                    <tr>
                      <td>
                        <b>School career</b>
                      </td>
                      {metrics.slice(0, 3).map((k) => (
                        <td key={k}>
                          <b>{number(E.stat(E.careerTotal(c), k))}</b>
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
export function SeasonStatistics({
  world: w,
  school,
  conference,
  openPlayer,
}: {
  world: E.World;
  school?: string;
  conference?: string;
  openPlayer?: (id: string) => void;
}) {
  const [metric, setMetric] = useState<E.Stat>('rushYards'),
    rows = E.seasonStats(w, school)
      .filter(
        (r) =>
          E.stat(r[4], metric) > 0 && (!conference || E.conferenceOf(w, r[3])?.name === conference),
      )
      .sort((a, b) => E.stat(b[4], metric) - E.stat(a[4], metric))
      .slice(0, 100),
    leaders = useSort(rows, {
      name: (r) => r[1],
      school: (r) => r[3],
      pos: (r) => r[2],
      total: (r) => E.stat(r[4], metric),
    });
  return (
    <section className="season-statistics">
      <div className="section-heading">
        <h2>{`${w.year} player leaders`}</h2>
        <Select
          aria-label="Player statistic"
          value={metric}
          onChange={(e) => setMetric(e.target.value as E.Stat)}
        >
          {E.RECORD_STATS.map((k) => (
            <option key={k} value={k}>
              {E.STAT_LABELS[k]}
            </option>
          ))}
        </Select>
      </div>
      <div className="table-wrap dense-table">
        <table>
          <thead>
            <tr>
              {leaders.head('Player', 'name')}
              {!school && leaders.head('School', 'school')}
              {leaders.head('Pos', 'pos')}
              {/* the picker above names the statistic, so the column only needs to say it's the total */}
              {leaders.head('Total', 'total', 'num')}
            </tr>
          </thead>
          <tbody>
            {leaders.rows.map((r) => (
              <tr key={r[3] + r[0]}>
                <td>
                  {openPlayer ? (
                    <button className="name-link" onClick={() => openPlayer(r[0])}>
                      {r[1]}
                    </button>
                  ) : (
                    r[1]
                  )}
                </td>
                {!school && (
                  <td>
                    <SchoolCell name={r[3]} />
                  </td>
                )}
                <td>{r[2]}</td>
                <td className="num">
                  <b>{number(E.stat(r[4], metric))}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="empty-state">No tracked performances yet.</p>}
    </section>
  );
}
/** A team's season stats, the way basketball shows its own: one table a category, every stat a
 * column. */
export function TeamStatistics({
  world: w,
  school,
  openPlayer,
}: {
  world: E.World;
  school: string;
  openPlayer?: (id: string) => void;
}) {
  const lines = E.seasonStats(w, school),
    shown = STAT_CATEGORIES.map(([label, metrics]) => {
      const lead = metrics.find((k) => /Yards$/.test(k)) ?? metrics[0];
      return [
        label,
        metrics,
        lines
          .filter((r) => metrics.some((k) => E.stat(r[4], k) !== 0))
          .sort((a, b) => E.stat(b[4], lead) - E.stat(a[4], lead)),
      ] as const;
    }).filter(([, , rows]) => rows.length),
    [pick, setPick] = useState('Passing'),
    current = shown.find(([label]) => label === pick) ?? shown[0];
  if (!current) return <div className="empty-state">No games played yet this season.</div>;
  return (
    <>
      <Tabs
        level={2}
        label="Stat categories"
        value={current[0]}
        onChange={setPick}
        items={shown.map(([label]) => [label, label] as [string, string])}
      />
      <StatLines rows={current[2]} metrics={current[1]} open={openPlayer} />
    </>
  );
}
export function GameStatistics({ world: w, gameId }: { world: E.World; gameId: string }) {
  const box = w.statistics?.boxes[gameId],
    [tab, setTab] = useState<'box' | 'plays'>('box');
  if (!box) return <p className="empty-state">No player box score.</p>;
  return (
    <section className="game-statistics">
      <h2>
        <SchoolName name={box.away} size={26} />
        {` ${box.awayScore} – ${box.homeScore} `}
        <SchoolName name={box.home} size={26} />
      </h2>
      <p className="fine-print">
        <Facts
          items={[
            box.year,
            box.playoff ? 'Playoff' : 'Week ' + box.week,
            box.manual && 'Estimated statistics',
          ]}
        />
      </p>
      {!!box.plays?.length && (
        <Tabs
          level={2}
          label="Game statistics"
          value={tab}
          onChange={setTab}
          items={[
            ['box', 'Box score'],
            ['plays', 'Play-by-Play'],
          ]}
        />
      )}
      {tab === 'box' &&
        [box.away, box.home].map((school) => {
          const v = E.boxTotals(box, school),
            categories = STAT_CATEGORIES;
          return (
            <div key={school}>
              <h3>
                <SchoolName name={school} />
              </h3>
              <Readout>
                <ReadoutRow label="Passing yards" value={number(E.stat(v, 'passYards'))} />
                <ReadoutRow label="Rushing yards" value={number(E.stat(v, 'rushYards'))} />
                <ReadoutRow
                  label="Total yards"
                  value={number(E.stat(v, 'passYards') + E.stat(v, 'rushYards'))}
                />
              </Readout>
              {categories.map(([label, metrics]) => {
                const rows = box.lines.filter(
                  (r) => r[3] === school && metrics.some((k) => E.stat(r[4], k) !== 0),
                );
                return rows.length ? (
                  <div key={label}>
                    <h3>{label}</h3>
                    <StatLines rows={rows} metrics={metrics} />
                  </div>
                ) : null;
              })}
            </div>
          );
        })}
      {tab === 'plays' && box.plays && (
        <ol className="recorded-plays">
          {box.plays.map((e) => (
            <li key={e.n}>
              <small>
                <Facts
                  items={[
                    e.quarter > 4 ? 'OT ' + (e.quarter - 4) : 'Q' + e.quarter,
                    Math.floor(e.clock / 60) + ':' + String(e.clock % 60).padStart(2, '0'),
                    e.offense,
                  ]}
                />
              </small>
              <p>{e.text}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

type SchoolHistoryProps = Parameters<typeof SchoolHistoryView>[0];
/** Record books come from the season archive, loaded while this is shown. */
export function SchoolHistory(props: SchoolHistoryProps) {
  const w = useFullWorld(props.world);
  return w ? <SchoolHistoryView {...props} world={w} /> : <p className="muted">Loading records…</p>;
}
type PlayerStatisticsProps = Parameters<typeof PlayerStatisticsView>[0];
/** Career lines come from the season archive, loaded while this is shown. */
export function PlayerStatistics(props: PlayerStatisticsProps) {
  const w = useFullWorld(props.world);
  return w ? (
    <PlayerStatisticsView {...props} world={w} />
  ) : (
    <p className="muted">Loading statistics…</p>
  );
}

type BoxLine = NonNullable<E.World['statistics']>['boxes'][string]['lines'][number];
/** One box score category: a player per row, a column per stat; every column sorts. */
export function StatLines({
  rows,
  metrics,
  open,
}: {
  rows: BoxLine[];
  metrics: E.Stat[];
  open?: (id: string) => void;
}) {
  const lines = useSort(rows, {
    name: (r) => r[1],
    ...Object.fromEntries(metrics.map((k) => [k, (r: BoxLine) => E.stat(r[4], k)])),
  });
  return (
    <div className="table-wrap dense-table">
      <table>
        <thead>
          <tr>
            {lines.head('Player', 'name')}
            {metrics.map((k) => (
              <Fragment key={k}>
                {lines.head(shortStat[k] || E.STAT_LABELS[k], k, 'num', E.STAT_LABELS[k])}
              </Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.rows.map((row) => (
            <tr key={row[0]}>
              <td>
                {open ? (
                  <button className="name-link" onClick={() => open(row[0])}>
                    {row[1]}
                  </button>
                ) : (
                  row[1]
                )}
                <small>{row[2]}</small>
              </td>
              {metrics.map((k) => (
                <td key={k} className="num">
                  {number(E.stat(row[4], k))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

'use client';
// Conference pedigree: each conference's grade in every sport today, its pedigree tier and its
// trophy case since the dynasty began. Shown in the World's conference pages, conference
// history, the commissioner's report card and the basketball office.
import { Grade } from './app-parts';
import { SportIcon } from './sport-icon';
import { SportHead } from './sport-grade';
import { Fragment, useMemo, useState } from 'react';
import { useSort } from './dense-table';
import { Trophy } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import * as PED from '../../lib/dynasty/pedigree';
import { Section, Segmented, Facts, Readout } from './ui';

const SPORT_CLASS: Record<PED.Sport, string> = {
  football: 'football',
  mbb: 'mbb',
};
function GradeBadge({ n, label }: { n?: number; label: string }) {
  return (
    <Grade
      letter={PED.gradeOf(n)}
      title={n === undefined ? label + ' · not played' : label + ' · ' + n + '/100'}
    />
  );
}
const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many);

/** The trophy rows of one sport: national titles first, then deep runs and berths. */
function sportRows(x: PED.SportCase) {
  const hoops = x.sport !== 'football';
  return [
    ['National titles', x.titles],
    ...(x.fcsTitles ? [['FCS titles', x.fcsTitles] as const] : []),
    [hoops ? 'Title games' : 'Title game teams', x.finals],
    ['Semifinal teams', x.finalFours],
    [hoops ? 'Tournament bids' : 'Playoff berths', x.berths],
    [hoops ? 'Tournament wins' : 'Playoff wins', x.wins],
    ...(hoops ? [] : [['Bowl wins', x.bowlWins] as const]),
    ['Top-25 finishes', x.top25],
  ] as const;
}

/** One conference: grades by sport, pedigree tier and the trophy case. */
export function PedigreeCard({
  world: w,
  conferenceKey,
  title,
}: {
  world: E.World;
  conferenceKey: string;
  title?: string;
}) {
  const row = useMemo(() => PED.board(w).find((r) => r.key === conferenceKey), [w, conferenceKey]),
    sports = PED.sportsIn(w);
  if (!row) return null;
  const bar = PED.tierOf(row.points);
  return (
    <Section className="pedigree-card" title={title || row.name + ' pedigree'}>
      <div className="pedigree-head">
        <div className="pedigree-tier">
          <span className="section-label">PEDIGREE</span>
          <strong>{bar.label}</strong>
          <small>
            {`${row.points} points${
              bar.next !== undefined
                ? ' · ' + (bar.next - row.points) + ' to ' + PED.TIERS[bar.index + 1][1]
                : ' · top tier'
            }`}
          </small>
        </div>
        {sports.map((s) => (
          <div key={s} className={'pedigree-grade sport-' + SPORT_CLASS[s]}>
            <span className="section-label named-sport">
              <SportIcon sport={s} size={14} />
              {PED.SPORT_LABEL[s].toUpperCase()}
            </span>
            <GradeBadge n={row.scores[s]} label={PED.SPORT_LABEL[s]} />
            <small>
              {row.cases[s].titles
                ? plural(row.cases[s].titles, 'national title')
                : row.cases[s].seasons
                  ? 'No national titles yet'
                  : 'No seasons yet'}
            </small>
          </div>
        ))}
      </div>
      <div className="trophy-case">
        {sports.map((s) => {
          const x = row.cases[s];
          return (
            <div key={s} className={'trophy-shelf sport-' + SPORT_CLASS[s]}>
              <h3>
                <Trophy size={16} aria-hidden="true" /> <SportIcon sport={s} size={16} />
                {` ${PED.SPORT_LABEL[s]}`}
              </h3>
              {!x.seasons ? null : (
                <>
                  <Readout items={sportRows(x).map(([label, n]) => ({ label, value: n }))} />
                  <Facts
                    items={[
                      plural(x.seasons, 'season'),
                      !!x.lastTitle && { label: 'Last title', value: x.lastTitle },
                      !!x.best &&
                        PED.seasonPoints(x.best) > 0 && { label: 'Best year', value: x.best[0] },
                    ]}
                  />
                </>
              )}
            </div>
          );
        })}
      </div>
    </Section>
  );
}

/** Every conference ranked by pedigree, with grades in each sport and a trophy line. */
export function PedigreeBoard({ world: w, mine }: { world: E.World; mine?: string }) {
  const rows = useMemo(() => PED.board(w), [w]),
    sports = PED.sportsIn(w),
    hasFcs = rows.some((r) => r.fcs),
    [fcs, setFcs] = useState(false),
    shown = rows.filter((r) => r.fcs === (hasFcs && fcs)),
    [pick, setPick] = useState(mine && rows.some((r) => r.key === mine) ? mine : ''),
    open = shown.find((r) => r.key === pick) || shown[0],
    board = useSort(
      shown.map((r, i) => ({ ...r, rank: i + 1 })),
      {
        rank: (r) => r.rank,
        name: (r) => r.name,
        points: (r) => r.points,
        ...Object.fromEntries(
          sports.map((s) => [s, (r: (typeof shown)[number]) => r.scores[s] ?? -1]),
        ),
      },
      { asc: ['rank'] },
    );
  return (
    <>
      <Section
        title="Conference pedigree"
        actions={
          hasFcs ? (
            <Segmented
              label="Division"
              value={fcs ? 'fcs' : 'fbs'}
              onChange={(v) => setFcs(v === 'fcs')}
              options={[
                ['fbs', 'FBS'],
                ['fcs', 'FCS'],
              ]}
            />
          ) : undefined
        }
      >
        <div className="table-wrap dense-table">
          <table className="pedigree-table">
            <thead>
              <tr>
                {board.head('#', 'rank', 'num')}
                {board.head('Conference', 'name')}
                {sports.map((s) => (
                  <Fragment key={s}>
                    {board.head(
                      <SportHead sport={s} />,
                      s,
                      undefined,
                      PED.SPORT_LABEL[s] + ' grade today',
                    )}
                  </Fragment>
                ))}
                {board.head('Pedigree', 'points')}
                <th className="col-wide">Trophies</th>
              </tr>
            </thead>
            <tbody>
              {board.rows.map((r) => (
                <tr key={r.key} className={r.key === open?.key ? 'own-row' : ''}>
                  <td className="num">{r.rank}</td>
                  <td>
                    <button className="name-link" onClick={() => setPick(r.key)}>
                      {r.name}
                    </button>
                    {r.key === mine ? ' · yours' : ''}
                  </td>
                  {sports.map((s) => (
                    <td key={s}>
                      <GradeBadge n={r.scores[s]} label={PED.SPORT_LABEL[s]} />
                    </td>
                  ))}
                  <td>
                    <b>{r.tier.label}</b> <small className="muted">{r.points}</small>
                  </td>
                  <td className="muted col-wide">{r.line || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      {open && <PedigreeCard world={w} conferenceKey={open.key} />}
    </>
  );
}

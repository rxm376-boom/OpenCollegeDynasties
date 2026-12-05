'use client';
// History tables: one season ranked as a table with the picked school in the panel, the season's
// awards, conference champions and bowls, and the all-time program table.
import { PanelActions } from './overlay';
import { useState } from 'react';
import * as E from '../../lib/dynasty/engine';
import * as H from '../../lib/dynasty/heritage';
import { Grade } from './app-parts';
import {
  ConferenceCell,
  ResultCell,
  SchoolCell,
  SortHeader,
  compareBy,
  useSort,
} from './dense-table';
import { ListDetail } from './list-detail';
import { SchoolLogo } from './school-logo';
import { Readout } from './ui';

type Entry = E.World['history'][number];
type Profile = (name: string) => void;

/** How a school's season ended after the regular season. */
type Finish = { win: boolean; label: string; opponent?: string; score?: string };

type SeasonRow = {
  team: string;
  conference: string;
  wins: number;
  losses: number;
  rank: number;
  conf: [number, number] | null;
  finish: Finish | null;
  coach: string;
  record: NonNullable<Entry['records']>[number];
};

const scoreOf = (h: Entry, a: string, b: string, kinds: string[]) => {
  const g = h.games?.find(
    (g) => kinds.includes(g.kind) && [g.home, g.away].includes(a) && [g.home, g.away].includes(b),
  );
  if (!g || g.homeScore === undefined || g.awayScore === undefined) return undefined;
  const mine = g.home === a ? g.homeScore : g.awayScore,
    theirs = g.home === a ? g.awayScore : g.homeScore;
  return mine + '–' + theirs;
};

function seasonRows(w: E.World, h: Entry): SeasonRow[] {
  const bracket = E.archivedBracket(h),
    lastGame = new Map<string, Finish>(),
    conf = new Map<string, [number, number]>(),
    confOf = new Map((h.records || []).map((r) => [r.team, r.conference]));
  if (bracket)
    bracket.rounds.forEach((round, i) => {
      for (const g of round)
        if (g.a && g.b && !g.bye && g.winner)
          for (const [me, them] of [
            [g.a, g.b],
            [g.b, g.a],
          ])
            lastGame.set(me, {
              win: g.winner === me,
              label: bracket.names[i],
              opponent: them,
              score: scoreOf(h, me, them, ['playoff']),
            });
    });
  for (const g of h.games || [])
    if (g.kind === 'conference' && g.winner)
      for (const t of [g.home, g.away]) {
        const r = conf.get(t) ?? [0, 0];
        r[g.winner === t ? 0 : 1]++;
        conf.set(t, r);
      }
  const poll = h.poll || [];
  return (h.records || [])
    .map((r) => {
      const line = w.heritage?.seasons[r.team]?.find((l) => l[0] === h.year),
        bowl = h.bowls?.find(([, a, b]) => a === r.team || b === r.team),
        finish: Finish | null =
          lastGame.get(r.team) ??
          (bowl
            ? {
                win: bowl[1] === r.team,
                label: bowl[0],
                opponent: bowl[1] === r.team ? bowl[2] : bowl[1],
                score: bowl[1] === r.team ? bowl[3] + '–' + bowl[4] : bowl[4] + '–' + bowl[3],
              }
            : line && line[4] & H.FLAG.champion
              ? { win: true, label: 'FCS champion' }
              : null);
      return {
        team: r.team,
        conference: r.conference || confOf.get(r.team) || '',
        wins: line?.[1] ?? r.wins,
        losses: line?.[2] ?? r.losses,
        rank: line?.[3] || poll.indexOf(r.team) + 1,
        conf: h.games ? (conf.get(r.team) ?? [0, 0]) : null,
        finish,
        coach: line?.[6] ?? '',
        record: r,
      };
    })
    .sort(
      (a, b) =>
        (a.rank || 999) - (b.rank || 999) ||
        b.wins / Math.max(1, b.wins + b.losses) - a.wins / Math.max(1, a.wins + a.losses) ||
        b.wins - a.wins,
    );
}

const pct = (w: number, l: number) => (w + l ? (w / (w + l)).toFixed(3).replace(/^0/, '') : '—');

function FinishCell({ finish }: { finish: Finish | null }) {
  if (!finish) return <>—</>;
  return (
    <ResultCell
      win={finish.win}
      score={finish.score ?? ''}
      opponent={finish.opponent}
      game={finish.label}
    />
  );
}

/** One school's archived season: what it did, how it ended and its schedule. */
function SeasonDetail({
  entry: h,
  row,
  profile,
}: {
  entry: Entry;
  row: SeasonRow;
  profile: Profile;
}) {
  const games = (h.games || [])
    .filter((g) => g.winner && [g.home, g.away].includes(row.team))
    .sort((a, b) => a.week - b.week);
  return (
    <div className="season-detail">
      <Readout
        items={[
          { label: 'Record', value: row.wins + '–' + row.losses },
          ...(row.conf ? [{ label: 'In conference', value: row.conf.join('–') }] : []),
          { label: 'Final rank', value: row.rank ? '#' + row.rank : 'Unranked' },
          ...(row.finish
            ? [
                {
                  label: row.finish.win ? 'Won' : 'Lost',
                  value: row.finish.label,
                  note: row.finish.opponent
                    ? (row.finish.win ? 'over ' : 'to ') +
                      row.finish.opponent +
                      (row.finish.score ? ', ' + row.finish.score : '')
                    : undefined,
                },
              ]
            : []),
          ...(row.coach ? [{ label: 'Head coach', value: row.coach }] : []),
          { label: 'Program strength', value: <Grade letter={E.grade(row.record.power)} /> },
          { label: 'Revenue', value: E.money(row.record.income) },
          { label: 'Spending', value: E.money(row.record.spending) },
        ]}
      />
      {!!games.length && (
        <div className="table-wrap dense-table">
          {/* fixed order: a schedule by week */}
          <table>
            <thead>
              <tr>
                <th className="num">Wk</th>
                <th>Opponent</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {games.map((g) => {
                const home = g.home === row.team,
                  them = home ? g.away : g.home;
                return (
                  <tr key={g.id}>
                    <td className="num">{g.week}</td>
                    <td>
                      {home ? '' : '@ '}
                      <SchoolCell name={them} />
                    </td>
                    <td>
                      <ResultCell
                        win={g.winner === row.team}
                        score={
                          g.homeScore === undefined
                            ? ''
                            : home
                              ? g.homeScore + '–' + g.awayScore
                              : g.awayScore + '–' + g.homeScore
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <PanelActions>
        <button onClick={() => profile(row.team)}>School Profile</button>
      </PanelActions>
    </div>
  );
}

/** A season as one ranked table; the national champion fills the panel until a row is picked. */
export function SeasonArchive({
  world: w,
  entry: h,
  profile,
}: {
  world: E.World;
  entry: Entry;
  profile: Profile;
}) {
  const [key, setKey] = useState<string | null>(null),
    all = seasonRows(w, h),
    rows = all,
    picked = all.find((r) => r.team === key),
    champion = all.find((r) => r.team === h.champion),
    sorted = useSort(
      rows,
      {
        rank: (r) => r.rank || 9999,
        name: (r) => r.team,
        conf: (r) => r.conference,
        wl: (r) => r.wins - r.losses,
        inconf: (r) => (r.conf ? r.conf[0] - r.conf[1] : -99),
      },
      { asc: ['rank'] },
    );
  if (!rows.length) return <p className="empty-state">No schools match.</p>;
  return (
    <ListDetail
      title={picked?.team ?? ''}
      heading={
        picked && (
          <>
            <SchoolLogo name={picked.team} size={28} />
            {` ${picked.team}`}
          </>
        )
      }
      close={() => setKey(null)}
      empty={
        champion ? (
          <div className="list-detail-default">
            <p className="eyebrow">{`${h.year} national champion`}</p>
            <h3 className="named-sport list-detail-heading">
              <SchoolLogo name={champion.team} size={28} />
              {` ${champion.team}`}
            </h3>
            <SeasonDetail entry={h} row={champion} profile={profile} />
          </div>
        ) : (
          <p>No school picked</p>
        )
      }
      detail={picked && <SeasonDetail key={picked.team} entry={h} row={picked} profile={profile} />}
      list={
        <div className="table-wrap dense-table">
          <table>
            <thead>
              <tr>
                {sorted.head('#', 'rank', 'num')}
                {sorted.head('School', 'name')}
                {sorted.head('Conf', 'conf', 'col-wide')}
                {sorted.head('Record', 'wl', 'num')}
                {sorted.head('In conf', 'inconf', 'num col-wide')}
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {sorted.rows.slice(0, 200).map((r) => (
                <tr
                  key={r.team}
                  className={'pickable' + (r.team === key ? ' picked' : '')}
                  onClick={() => setKey(r.team)}
                >
                  <td className="num">{r.rank || '—'}</td>
                  <td>
                    <button
                      className="name-link"
                      aria-pressed={r.team === key}
                      onClick={(e) => {
                        e.stopPropagation();
                        setKey(r.team);
                      }}
                    >
                      <SchoolCell name={r.team} />
                    </button>
                  </td>
                  <td className="col-wide">
                    <ConferenceCell world={w} name={r.conference} short />
                  </td>
                  <td className="num">{`${r.wins}–${r.losses}`}</td>
                  <td className="num col-wide">{r.conf ? r.conf.join('–') : '—'}</td>
                  <td>
                    <FinishCell finish={r.finish} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      }
    />
  );
}

/** The season's individual awards, one row each. */
export function SeasonAwards({ entry: h }: { entry: Entry }) {
  const awards = h.awards || [];
  if (!awards.length) return <p className="empty-state">No awards that season.</p>;
  return (
    <div className="table-wrap dense-table">
      {/* fixed order: awards in ceremony order */}
      <table>
        <thead>
          <tr>
            <th>Award</th>
            <th>Winner</th>
            <th className="col-wide">Pos</th>
            <th>School</th>
          </tr>
        </thead>
        <tbody>
          {awards.map((a) => (
            <tr key={a.id}>
              <td>{a.name}</td>
              <td>{a.winner.name}</td>
              <td className="col-wide">{a.winner.position ?? '—'}</td>
              <td>
                <SchoolCell name={a.winner.school} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Each conference's champion that season, with its record. */
export function SeasonChampions({
  world: w,
  entry: h,
  profile,
}: {
  world: E.World;
  entry: Entry;
  profile: Profile;
}) {
  const records = new Map((h.records || []).map((r) => [r.team, r])),
    rows = Object.entries(h.champions || {});
  if (!rows.length) return <p className="empty-state">No conference champions that season.</p>;
  return (
    <div className="table-wrap dense-table">
      {/* fixed order: conferences with their champion */}
      <table>
        <thead>
          <tr>
            <th>Conference</th>
            <th>Champion</th>
            <th className="num col-wide">Record</th>
            <th>Won By</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([c, t]) => {
            const r = records.get(t);
            return (
              <tr key={c}>
                <td>
                  <ConferenceCell world={w} name={c} />
                </td>
                <td>
                  <button className="name-link" onClick={() => profile(t)}>
                    <SchoolCell name={t} />
                  </button>
                </td>
                <td className="num col-wide">{r ? r.wins + '–' + r.losses : '—'}</td>
                <td>{h.wonBy?.[c] ?? '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The season's bowl games: winner, score and loser. */
export function SeasonBowls({ entry: h, profile }: { entry: Entry; profile: Profile }) {
  const bowls = h.bowls || [];
  if (!bowls.length) return <p className="empty-state">No bowl games that season.</p>;
  const team = (t: string) => (
    <button className="name-link" onClick={() => profile(t)}>
      <SchoolCell name={t} />
    </button>
  );
  return (
    <div className="table-wrap dense-table">
      {/* fixed order: bowls in game order */}
      <table>
        <thead>
          <tr>
            <th>Bowl</th>
            <th>Winner</th>
            <th className="num">Score</th>
            <th>Loser</th>
          </tr>
        </thead>
        <tbody>
          {bowls.map(([name, winner, loser, ws, ls]) => (
            <tr key={name}>
              <td>{name}</td>
              <td>{team(winner)}</td>
              <td className="num">{`${ws}–${ls}`}</td>
              <td>{team(loser)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type AllTimeRow = {
  team: string;
  seasons: number;
  wins: number;
  losses: number;
  pct: number;
  titles: number;
  conference: number;
  playoffs: number;
  bowlWins: number;
  bowlLosses: number;
};

/** Every program's dynasty totals, sortable by any column. */
export function AllTimeTable({ world: w, profile }: { world: E.World; profile: Profile }) {
  const [sort, setSort] = useState('pct'),
    [dir, setDir] = useState<'asc' | 'desc'>('desc'),
    onSort = (k: string) => {
      if (k === sort) setDir(dir === 'asc' ? 'desc' : 'asc');
      else {
        setSort(k);
        setDir(k === 'team' ? 'asc' : 'desc');
      }
    },
    rows: AllTimeRow[] = w.schools
      .map((s) => {
        const r = H.programRecord(w, s.name);
        return {
          team: s.name,
          seasons: r.seasons,
          wins: r.wins,
          losses: r.losses,
          pct: r.wins + r.losses ? r.wins / (r.wins + r.losses) : 0,
          titles: r.nationalTitles.length,
          conference: r.conferenceTitles.length,
          playoffs: r.playoffs,
          bowlWins: r.bowlWins,
          bowlLosses: r.bowlLosses,
        };
      })
      .filter((r) => r.seasons > 0)
      .sort(
        compareBy<AllTimeRow>(
          (r) => (sort === 'team' ? r.team : (r[sort as keyof AllTimeRow] as number)),
          dir,
        ),
      );
  if (!rows.length) return <p className="empty-state">No finished seasons yet.</p>;
  const head = (k: string, label: string, className = 'num') => (
    <SortHeader label={label} k={k} sort={sort} dir={dir} onSort={onSort} className={className} />
  );
  return (
    <div className="table-wrap dense-table">
      <table>
        <thead>
          <tr>
            {head('team', 'School', '')}
            {head('seasons', 'Seasons', 'num col-wide')}
            {head('wins', 'W')}
            {head('losses', 'L')}
            {head('pct', 'Win %')}
            {head('titles', 'Titles')}
            {head('conference', 'Conf titles', 'num col-wide')}
            {head('playoffs', 'Playoffs', 'num col-wide')}
            {head('bowlWins', 'Bowls', 'num col-wide')}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 200).map((r) => (
            <tr key={r.team}>
              <td>
                <button className="name-link" onClick={() => profile(r.team)}>
                  <SchoolCell name={r.team} />
                </button>
              </td>
              <td className="num col-wide">{r.seasons}</td>
              <td className="num">{r.wins}</td>
              <td className="num">{r.losses}</td>
              <td className="num">{pct(r.wins, r.losses)}</td>
              <td className="num">{r.titles || '—'}</td>
              <td className="num col-wide">{r.conference || '—'}</td>
              <td className="num col-wide">{r.playoffs || '—'}</td>
              <td className="num col-wide">
                {r.bowlWins + r.bowlLosses ? r.bowlWins + '–' + r.bowlLosses : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

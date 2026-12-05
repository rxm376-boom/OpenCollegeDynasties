'use client';
// Basketball history screens: a program's history (the real tournament record since 2003, the
// dynasty's seasons, coaches and notable players) and the record book.
import { SchoolCell, useSort } from '../dense-table';

import { useState } from 'react';
import type { HSportState } from '../../../lib/dynasty/hoops/types';
import * as T from '../../../lib/dynasty/hoops/types';
import * as REC from '../../../lib/dynasty/hoops/records';
import { Tabs } from '../tabs';
import { Readout, ReadoutRow, Select, Section } from '../ui';
import { SchoolLink } from './common';
import * as V from '../../../lib/dynasty/hoops/view';

const per = (line: number[], i: number) => (line[T.GP] ? (line[i] / line[T.GP]).toFixed(1) : '0.0');
const WHY: Record<string, string> = {
  retire: 'retired',
  hired: 'hired away',
  parted: 'parted ways',
  replaced: 'replaced',
  graduated: 'graduated',
  draft: 'went pro',
  transfer: 'transferred',
};

export function ProgramHistory({ s, school }: { s: HSportState; school: string }) {
  const h = REC.programHistory(s, school),
    pg = (line: number[], ...i: number[]) =>
      line[T.GP] ? i.reduce((n, k) => n + line[k], 0) / line[T.GP] : 0,
    coaches = useSort([...h.coaches].reverse(), {
      name: (c) => c.name,
      seasons: (c) => (c.current ? 9999 : c.to) - c.from,
      record: (c) => (c.w + c.l ? c.w / (c.w + c.l) : 0),
      trips: (c) => c.t,
    }),
    alumni = useSort(h.alumni.slice(0, 40), {
      name: (a) => a.name,
      years: (a) => a.years,
      gp: (a) => a.line[T.GP],
      pts: (a) => a.line[T.PTS],
      ppg: (a) => pg(a.line, T.PTS),
      rpg: (a) => pg(a.line, T.ORB, T.DRB),
      apg: (a) => pg(a.line, T.AST),
      honors: (a) => a.awards.length,
    });
  return (
    <>
      <Section title="Program totals">
        <Readout>
          <ReadoutRow
            label="Tournament appearances"
            value={(h.real?.apps ?? 0) + h.dynasty.apps}
            note={
              <>{`${h.real?.apps ?? 0} from 2003 to 2025, ${h.dynasty.apps} in this dynasty`}</>
            }
          />
          <ReadoutRow
            label="Tournament wins"
            value={(h.real?.wins ?? 0) + h.dynasty.wins}
            note={
              <>{`${h.real?.wins ?? 0} from 2003 to 2025, ${h.dynasty.wins} in this dynasty`}</>
            }
          />
          <ReadoutRow
            label="Semifinal trips"
            value={(h.real?.finalFours ?? 0) + h.dynasty.finalFours}
            note={
              <>
                {`Titles: ${(h.real?.titles ?? 0) + h.dynasty.titles}${h.dynasty.titles ? ` (${h.dynasty.titles} in this dynasty)` : ''}`}
              </>
            }
          />
          <ReadoutRow
            label="Dynasty record"
            value={<>{`${h.dynasty.w}–${h.dynasty.l}`}</>}
            note={h.dynasty.seasons + (h.dynasty.seasons === 1 ? ' season' : ' seasons')}
          />
          <ReadoutRow label="Conference tournament titles" value={h.dynasty.confTitles} />
        </Readout>
      </Section>
      <section className="panel">
        <h3>Head coaches</h3>
        <div className="table-wrap dense-table">
          <table>
            <thead>
              <tr>
                {coaches.head('Head coach', 'name')}
                {coaches.head('Seasons', 'seasons')}
                {coaches.head('Record', 'record', 'num')}
                {coaches.head('Tournament trips', 'trips', 'num')}
                <th className="col-wide">Left</th>
              </tr>
            </thead>
            <tbody>
              {coaches.rows.map((c, i) => (
                <tr key={c.name + c.from + i} className={c.current ? 'own-row' : ''}>
                  <td>{c.name}</td>
                  <td>{`${c.from}–${c.current ? 'now' : c.to}`}</td>
                  <td className="num">{`${c.w}–${c.l}`}</td>
                  <td className="num">{c.t}</td>
                  <td className="col-wide">{c.current ? 'Current coach' : WHY[c.why]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel">
        <h3>Notable former players</h3>
        {h.alumni.length ? (
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {alumni.head('Player', 'name')}
                  {alumni.head('Years', 'years', 'col-wide')}
                  {alumni.head('GP', 'gp', 'num col-wide')}
                  {alumni.head('PTS', 'pts', 'num col-wide')}
                  {alumni.head('PPG', 'ppg', 'num')}
                  {alumni.head('RPG', 'rpg', 'num')}
                  {alumni.head('APG', 'apg', 'num')}
                  {alumni.head('Honors', 'honors', 'col-wide')}
                </tr>
              </thead>
              <tbody>
                {alumni.rows.map((a) => (
                  <tr key={a.id + a.years}>
                    <td>
                      {`${a.name} `}
                      <small>{a.pos}</small>
                    </td>
                    <td className="col-wide">
                      {`${a.years} `}
                      <small>{WHY[a.why]}</small>
                    </td>
                    <td className="num col-wide">{a.line[T.GP]}</td>
                    <td className="num col-wide">{a.line[T.PTS]}</td>
                    <td className="num">{per(a.line, T.PTS)}</td>
                    <td className="num">
                      {a.line[T.GP]
                        ? ((a.line[T.ORB] + a.line[T.DRB]) / a.line[T.GP]).toFixed(1)
                        : '0.0'}
                    </td>
                    <td className="num">{per(a.line, T.AST)}</td>
                    <td className="col-wide">{a.awards.join(', ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </>
  );
}

export function RecordBook({ s, user }: { s: HSportState; user: string }) {
  const [kind, setKind] = useState<'season' | 'career'>('season'),
    book = s.records;
  if (!book?.season.length)
    return <div className="empty-state">Records start once the first season is finished.</div>;
  const list = kind === 'season' ? book.season : book.career;
  return (
    <>
      <Tabs
        label="Record book"
        level={3}
        value={kind}
        onChange={setKind}
        items={[
          ['season', 'Single season'],
          ['career', 'Career'],
        ]}
      />
      <div className="tree-branches">
        {REC.RECORD_STATS.map(([stat, label]) => {
          const rows = list.filter((x) => x.stat === stat);
          return (
            <section className="panel" key={stat}>
              <h3>{label}</h3>
              {rows.length ? (
                <div className="table-wrap dense-table">
                  {/* fixed order: a record list ranked by the record */}
                  <table>
                    <tbody>
                      {rows.map((x, i) => (
                        <tr key={i} className={x.school === user ? 'own-row' : ''}>
                          <td className="num">{i + 1}</td>
                          <td>
                            {`${x.name} `}
                            <small>
                              <SchoolCell name={x.school} />
                            </small>
                          </td>
                          <td>
                            <small>{'year' in x ? x.year : x.years}</small>
                          </td>
                          <td className="num">
                            <b>{x.value}</b>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </section>
          );
        })}
      </div>
    </>
  );
}

/** The season picker History's season pages share, newest first, as in football. */
function useArchivedSeason(s: HSportState) {
  const [year, setYear] = useState(s.history[s.history.length - 1]?.year),
    h = s.history.find((x) => x.year === year),
    picker = (
      <div className="filter-bar">
        <Select
          aria-label="Archived season"
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
        >
          {[...s.history].reverse().map((x) => (
            <option key={x.year} value={x.year}>
              {V.seasonLabel(x.year)}
            </option>
          ))}
        </Select>
      </div>
    );
  return { h, picker };
}

/** A finished season's awards, one row each: the same page football's History keeps. */
export function SeasonAwardsArchive({ s }: { s: HSportState }) {
  const { h, picker } = useArchivedSeason(s);
  if (!h) return <div className="empty-state">Awards are recorded here after each season.</div>;
  return (
    <>
      {picker}
      {h.awards.length ? (
        <div className="table-wrap dense-table">
          {/* fixed order: awards in ceremony order */}
          <table>
            <thead>
              <tr>
                <th>Award</th>
                <th>Winner</th>
                <th>School</th>
              </tr>
            </thead>
            <tbody>
              {h.awards.map((a) => (
                <tr key={a.name}>
                  <td>{a.name}</td>
                  <td>{a.winner}</td>
                  <td>
                    <SchoolLink name={a.school}>
                      <SchoolCell name={a.school} />
                    </SchoolLink>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty-state">No awards that season.</p>
      )}
    </>
  );
}

/** Each conference's champion in a finished season: the same page football's History keeps. */
export function SeasonChampionsArchive({ s }: { s: HSportState }) {
  const { h, picker } = useArchivedSeason(s);
  if (!h) return <div className="empty-state">Champions are recorded here after each season.</div>;
  const rows = Object.entries(h.confChamps);
  return (
    <>
      {picker}
      <div className="table-wrap dense-table">
        {/* fixed order: conferences with their champion */}
        <table>
          <thead>
            <tr>
              <th>Conference</th>
              <th>Champion</th>
              <th className="num col-wide">Record</th>
              <th>Tournament</th>
              <th className="num">Bids</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([id, c]) => {
              const champ = c.regular[0],
                l = champ ? h.lines[champ] : undefined;
              return (
                <tr key={id}>
                  <td>{s.conferences.find((x) => x.id === id)?.name ?? id}</td>
                  <td>
                    {c.regular.map((t) => (
                      <SchoolLink key={t} name={t}>
                        <SchoolCell name={t} />
                      </SchoolLink>
                    ))}
                  </td>
                  <td className="num col-wide">{l ? l[0] + '–' + l[1] : '—'}</td>
                  <td>
                    {c.tourney ? (
                      <SchoolLink name={c.tourney}>
                        <SchoolCell name={c.tourney} />
                      </SchoolLink>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="num">{c.bids}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

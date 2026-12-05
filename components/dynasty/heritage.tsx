'use client';
import { SchoolLogo, SchoolName } from './school-logo';
import { SchoolCell, useSort } from './dense-table';
import { Tabs } from './tabs';
import { useState } from 'react';
import * as E from '../../lib/dynasty/engine';
import { HeatStatus, Select, Readout, ReadoutRow, Facts, Section } from './ui';
import { Sheet } from './overlay';
import { SportHead } from './sport-grade';
import { SportIcon } from './sport-icon';

import { Trophy } from 'lucide-react';
import * as H from '../../lib/dynasty/heritage';
import { hasSport } from '../../lib/dynasty/calendar';
import * as PED from '../../lib/dynasty/pedigree';
import { PedigreeCard } from './pedigree';
import { HOOPS_SPORTS } from '../../lib/dynasty/hoops/types';

type Run = (a: E.Action) => void;
const KIND: Record<string, string> = { r: '', c: 'Title game', b: 'Bowl', p: 'Playoff' };
const pct = (w: number, l: number) => (w + l ? (w / (w + l)).toFixed(3).replace(/^0/, '') : '—');
const NameLink = ({ name, profile }: { name: string; profile?: (n: string) => void }) =>
  profile ? (
    <button className="name-link" onClick={() => profile(name)}>
      <SchoolName name={name} />
    </button>
  ) : (
    <SchoolName name={name} />
  );

function postseasonText(l: H.SeasonLine) {
  const f = l[4],
    out: string[] = [];
  if (f & H.FLAG.champion) out.push('National champion');
  else if (f & H.FLAG.playoff)
    out.push('Playoff' + (l[8] ? ' (' + l[8] + ' win' + (l[8] > 1 ? 's' : '') + ')' : ''));
  if (f & H.FLAG.conf) out.push('Conference champion');
  else if (f & H.FLAG.titleGame) out.push('Title game');
  if (f & H.FLAG.bowl) out.push((l[7] || 'Bowl') + (f & H.FLAG.bowlWin ? ' win' : ' loss'));
  return out.join(', ');
}

/** One school's dynasty-era history: season by season, coaches, hall of fame and rivalries. */
export function ProgramHistory({
  world: w,
  school,
  profile,
}: {
  world: E.World;
  school: string;
  profile?: (name: string) => void;
}) {
  const lines = [...(w.heritage?.seasons[school] || [])].reverse(),
    coaches = H.coachingLineage(w, school).reverse(),
    tree = H.coachingTree(w, school),
    hall = H.hallOfFame(w, school),
    rivals = H.allRivalries(w, H.rivalSchools(w)).filter((p) => p.includes(school)),
    [tab, setTab] = useState('seasons'),
    seasons = useSort(
      lines,
      {
        year: (l) => l[0],
        record: (l) => l[1] - l[2],
        rank: (l) => l[3] || 999,
        conf: (l) => l[5],
        coach: (l) => l[6],
      },
      { asc: ['rank'] },
    ),
    lineage = useSort(coaches, {
      name: (c) => c.name,
      seasons: (c) => c.to - c.from + 1,
      record: (c) => (c.wins + c.losses ? c.wins / (c.wins + c.losses) : 0),
      titles: (c) => c.nationalTitles * 100 + c.conferenceTitles,
      from: (c) => c.prev || '',
    }),
    inducted = useSort(hall, {
      name: (p) => p.name,
      role: (p) => p.role,
      year: (p) => p.year,
      honors: (p) => p.honors.length,
    });
  return (
    <Section title="Program history" className="heritage">
      <Tabs
        level={2}
        label="Program history sections"
        value={tab}
        onChange={setTab}
        items={[
          ['seasons', 'Season by season'],
          ['coaches', 'Coaching lineage'],
          ['hall', 'Hall of fame'],
          ['rivals', 'Rivalries'],
        ]}
      />
      {tab === 'seasons' && !!lines.length && (
        <>
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {seasons.head('Year', 'year', 'num')}
                  {seasons.head('Record', 'record', 'num')}
                  {seasons.head('Final rank', 'rank', 'num')}
                  {seasons.head('Conference', 'conf', 'col-wide')}
                  {seasons.head('Head coach', 'coach', 'col-wide')}
                  <th>Postseason</th>
                </tr>
              </thead>
              <tbody>
                {seasons.rows.map((l) => (
                  <tr key={l[0]}>
                    <td className="num">{l[0]}</td>
                    <td className="num">{`${l[1]}–${l[2]}`}</td>
                    <td className="num">{l[3] || '—'}</td>
                    <td className="col-wide">{l[5]}</td>
                    <td className="col-wide">{l[6]}</td>
                    <td>{postseasonText(l) || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {tab === 'seasons' && !lines.length && <p className="empty-state">No settled seasons yet.</p>}
      {tab === 'coaches' &&
        (coaches.length ? (
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {lineage.head('Head coach', 'name')}
                  {lineage.head('Seasons', 'seasons')}
                  {lineage.head('Record', 'record', 'num')}
                  {lineage.head('Titles', 'titles')}
                  {lineage.head('Came from', 'from', 'col-wide')}
                </tr>
              </thead>
              <tbody>
                {lineage.rows.map((c) => (
                  <tr key={c.name + c.from}>
                    <td>
                      {c.name}
                      {c.current && <small>Current</small>}
                    </td>
                    <td>{c.from === c.to ? c.from : c.from + '–' + c.to}</td>
                    <td className="num">
                      {`${c.wins}–${c.losses} `}
                      <small>{pct(c.wins, c.losses)}</small>
                    </td>
                    <td>
                      {c.nationalTitles || c.conferenceTitles ? (
                        <Facts
                          items={[
                            !!c.nationalTitles && { label: 'National', value: c.nationalTitles },
                            !!c.conferenceTitles && {
                              label: 'Conference',
                              value: c.conferenceTitles,
                            },
                          ]}
                        />
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="col-wide">
                      {c.prev ? <NameLink name={c.prev} profile={profile} /> : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty-state">No coaching tenures yet.</p>
        ))}
      {tab === 'coaches' && !!tree.length && (
        <Readout>
          <ReadoutRow
            label="Coaching tree"
            value={
              <Facts
                items={tree.map((t) => ({
                  label: t.name,
                  value: (
                    <>
                      <NameLink name={t.school} profile={profile} />
                      {` ${t.from}`}
                    </>
                  ),
                }))}
              />
            }
          />
        </Readout>
      )}
      {tab === 'hall' &&
        (hall.length ? (
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {inducted.head('Name', 'name')}
                  {inducted.head('Role', 'role')}
                  {inducted.head('Inducted', 'year', 'num')}
                  {inducted.head('Honors', 'honors', 'col-wide')}
                </tr>
              </thead>
              <tbody>
                {inducted.rows.map((p) => (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    <td>{p.role === 'HC' ? 'Head coach' : p.role}</td>
                    <td className="num">{p.year}</td>
                    <td className="col-wide">
                      <Facts items={p.honors} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty-state">No inductees yet.</p>
        ))}
      {tab === 'rivals' && <RivalryList world={w} school={school} pairs={rivals} />}
    </Section>
  );
}

const COURT_KIND: Record<string, string> = {
  c: '',
  n: '',
  e: 'Event',
  t: 'Conference tournament',
  x: 'National Tournament',
  i: 'Postseason',
};
type Sport = 'football' | 'mbb';
const SPORT_NAME: Record<Sport, string> = {
  football: 'Football',
  mbb: 'Basketball',
};
const SHORT_SPORT: Record<Sport, string> = SPORT_NAME;
/** The sports a rivalry is played in: every sport the world plays that both schools have. */
function rivalrySports(w: E.World, a: string, b: string): Sport[] {
  const out: Sport[] = [];
  if (hasSport(w, 'football') && [a, b].every((t) => w.schools.some((s) => s.name === t)))
    out.push('football');
  for (const sport of HOOPS_SPORTS) {
    const s = w.hoops?.[sport];
    if (s?.programs[a] && s.programs[b]) out.push(sport);
  }
  return out;
}
type SportSeries = {
  wins: Record<string, number>;
  streak: { team: string; n: number } | null;
  longest: { team: string; n: number; year: number } | null;
  last: { year: number; winner: string | null; score: string; kind: string }[];
};
/** One sport's series between two schools, the same shape for football and basketball. */
function sportSeries(w: E.World, a: string, b: string, sport: Sport): SportSeries {
  if (sport === 'football') {
    const v = H.seriesView(w, a, b);
    return {
      wins: v.wins,
      streak: v.streak,
      longest: v.longest,
      last: v.last.map((m) => ({ ...m, kind: KIND[m.kind] ?? '' })),
    };
  }
  const x = w.hoops?.[sport]?.series?.[a + '|' + b],
    team = (side: number) => (side === 0 ? a : b);
  return {
    wins: { [a]: x?.w[0] ?? 0, [b]: x?.w[1] ?? 0 },
    streak: x?.s[1] ? { team: team(x.s[0]), n: x.s[1] } : null,
    longest: x?.l[1] ? { team: team(x.l[0]), n: x.l[1], year: x.l[2] } : null,
    last: (x?.m ?? []).map(([year, side, hi, lo, kind]) => ({
      year,
      winner: team(side),
      score: hi + '–' + lo,
      kind: COURT_KIND[kind] ?? '',
    })),
  };
}
const recordFor = (x: SportSeries, a: string, b: string, school?: string) =>
  school
    ? x.wins[school] + '–' + x.wins[school === a ? b : a]
    : a + ' ' + x.wins[a] + '–' + x.wins[b];

/**
 * A rivalry's own card: its heat, then each sport it's played in with the record, the streak, the
 * longest streak and the last games, and the trophy last.
 */
export function RivalryCard({
  world: w,
  a,
  b,
  school,
}: {
  world: E.World;
  a: string;
  b: string;
  school?: string;
}) {
  const v = H.seriesView(w, a, b),
    series = rivalrySports(w, a, b).map((sport) => [sport, sportSeries(w, a, b, sport)] as const),
    me = school ?? a,
    them = me === a ? b : a;
  return (
    <div className="heritage rivalry-card">
      <HeatStatus {...H.rivalryTrend(w, a, b)} />
      <div className="table-wrap dense-table">
        {/* fixed order: one row per sport */}
        <table>
          <thead>
            <tr>
              <th>Sport</th>
              <th>Record</th>
              <th>Streak</th>
              <th>Last Game</th>
            </tr>
          </thead>
          <tbody>
            {series.map(([sport, x]) => {
              const last = x.last[0],
                mark = (t: string | null) => (t === me ? 'W' : t ? 'L' : 'T');
              return (
                <tr key={sport}>
                  <td>
                    <span className="rivalry-sport">
                      <SportIcon sport={sport} size={16} />
                      {SHORT_SPORT[sport]}
                    </span>
                  </td>
                  <td>{x.wins[me] + '–' + x.wins[them]}</td>
                  <td>{x.streak ? mark(x.streak.team) + x.streak.n : '—'}</td>
                  <td>
                    {last
                      ? mark(last.winner) + (last.score ? ' ' + last.score : '') + ' · ' + last.year
                      : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="plain-list rivalry-games">
        <li>
          <Trophy size={16} aria-hidden="true" />
          <b>{v.trophy.replace(/^the /, 'The ')}</b>
          {v.holder && (
            <small>
              Held by <SchoolName name={v.holder} size={16} />
            </small>
          )}
        </li>
      </ul>
    </div>
  );
}

export function RivalryList({
  world: w,
  school,
  pairs,
  actions,
}: {
  world: E.World;
  school?: string;
  pairs: [string, string][];
  /** The card's buttons for a rivalry the player can manage (protect, rename the trophy). */
  actions?: (other: string, v: H.SeriesView, close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState<[string, string] | null>(null),
    // one rival in every sport: a record for each sport the world plays
    sports: Sport[] = [
      ...(hasSport(w, 'football') ? (['football'] as const) : []),
      ...HOOPS_SPORTS.filter((sport) => !!w.hoops?.[sport]),
    ],
    close = () => setOpen(null),
    other = (a: string, b: string) => (school ? (a === school ? b : a) : ''),
    list = useSort(pairs, {
      name: ([a, b]) => (school ? other(a, b) : a + b),
      heat: ([a, b]) => H.seriesView(w, a, b).intensity,
    });
  if (!pairs.length) return <p className="empty-state">No rivalries.</p>;
  return (
    <>
      <div className="table-wrap dense-table">
        <table>
          <thead>
            <tr>
              {list.head('Rivalry', 'name')}
              {list.head('Heat', 'heat')}
              {sports.map((sport) => (
                <th key={sport} className="num" aria-label={SPORT_NAME[sport]}>
                  <SportHead sport={sport} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.rows.map(([a, b]) => {
              const playedIn = rivalrySports(w, a, b);
              return (
                <tr key={a + b}>
                  <td>
                    <button className="name-link rivalry-name" onClick={() => setOpen([a, b])}>
                      {school ? (
                        <SchoolCell name={other(a, b)} />
                      ) : (
                        <span className="cell-school">
                          <SchoolCell name={a} short />
                          <SchoolCell name={b} short />
                          {a + ' – ' + b}
                        </span>
                      )}
                    </button>
                  </td>
                  <td>
                    <HeatStatus {...H.rivalryTrend(w, a, b)} />
                  </td>
                  {sports.map((sport) => (
                    <td key={sport} className="num">
                      {playedIn.includes(sport)
                        ? recordFor(sportSeries(w, a, b, sport), a, b, school)
                        : '—'}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {open && (
        <Sheet
          title={school ? other(...open) : open.join(' – ')}
          mark={school ? <SchoolLogo name={other(...open)} size={28} /> : undefined}
          close={close}
          actions={actions?.(other(...open), H.seriesView(w, ...open), close)}
        >
          <RivalryCard world={w} a={open[0]} b={open[1]} school={school} />
        </Sheet>
      )}
    </>
  );
}

/** Your rivalries with series records, trophies, heat and protection, and the ones forming. */
export function RivalryBook({
  world: w,
  run,
  busy,
  readOnly,
}: {
  world: E.World;
  run: Run;
  busy: boolean;
  readOnly: boolean;
}) {
  const [editing, setEditing] = useState(''),
    [name, setName] = useState(''),
    pairs = H.allRivalries(w, H.rivalSchools(w)).filter((p) => p.includes(w.user)),
    budding = H.buddingRivalries(w, w.user).slice(0, 6),
    off = busy || readOnly;
  return (
    <section className="panel heritage">
      <h2>Rivalries</h2>
      <RivalryList
        world={w}
        school={w.user}
        pairs={pairs}
        actions={(other, v) =>
          editing === other ? (
            <>
              <input
                aria-label={'Trophy name for ' + other}
                maxLength={40}
                value={name}
                placeholder="Leave empty for the original"
                onChange={(e) => setName(e.target.value)}
              />
              <button type="button" onClick={() => setEditing('')}>
                Cancel
              </button>
              <button
                className="primary"
                disabled={off}
                onClick={() => {
                  run({ type: 'nameTrophy', school: other, name });
                  setEditing('');
                }}
              >
                Save
              </button>
            </>
          ) : (
            <>
              <button
                disabled={off}
                onClick={() => {
                  setEditing(other);
                  setName(v.customTrophy ? v.trophy : '');
                }}
              >
                Rename Trophy
              </button>
              <button
                className="primary"
                disabled={off}
                onClick={() =>
                  run({ type: 'protectRivalry', school: other, protected: !v.protected })
                }
              >
                {v.protected ? 'Unprotect Game' : 'Protect Game'}
              </button>
            </>
          )
        }
      />
      {budding.length > 0 && (
        <>
          <h3>Rivalries Forming</h3>
          <ul className="plain-list heritage-budding">
            {budding.map((x) => (
              <li key={x.other}>
                <b>
                  <SchoolName name={x.other} />
                </b>
                <HeatStatus
                  tone="building"
                  text={x.share >= 0.75 ? 'Almost a rivalry' : 'Building'}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="fine-print">{`Up to ${H.MAX_PROTECTED} protected games a school`}</p>
    </section>
  );
}

/** Your traditions, their strength and what they do, and starting or retiring one. */
export function TraditionsPanel({
  world: w,
  run,
  busy,
  readOnly,
}: {
  world: E.World;
  run: Run;
  busy: boolean;
  readOnly: boolean;
}) {
  const [pick, setPick] = useState(''),
    mine = H.traditionsOf(w, w.user),
    off = busy || readOnly,
    effect: Record<string, string> = {
      gameday: 'Ticket demand at home games',
      fans: 'Fan support each season',
      recruiting: 'Program history score with recruits',
      rivalry: 'Rivalry stakes: fan swing and intensity',
    };
  return (
    <section className="panel heritage">
      <h2>Traditions</h2>
      <p>{`A new tradition costs ${E.money(H.TRADITION_COST)} and builds over about five seasons. Up to ${H.MAX_TRADITIONS}.`}</p>
      <div className="table-wrap dense-table">
        {/* fixed order: traditions in tree order */}
        <table>
          <thead>
            <tr>
              <th>Tradition</th>
              <th>Effect</th>
              <th className="num">Strength</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {mine.map(([key, strength, since]) => {
              const t = H.traditionByKey(key);
              if (!t) return null;
              return (
                <tr key={key}>
                  <td>
                    {t.label}
                    <small>{t.detail}</small>
                  </td>
                  <td>{effect[t.kind]}</td>
                  <td className="num">
                    {Math.round(strength)}
                    <small>{since ? 'Started ' + since : 'Long-standing'}</small>
                  </td>
                  <td>
                    <button disabled={off} onClick={() => run({ type: 'retireTradition', key })}>
                      Retire
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <form
        className="action-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (pick) run({ type: 'startTradition', key: pick });
          setPick('');
        }}
      >
        <Select
          aria-label="Start a tradition"
          value={pick}
          onChange={(e) => setPick(e.target.value)}
        >
          <option value="">Start a tradition…</option>
          {H.TRADITIONS.filter((t) => !mine.some(([k]) => k === t.key)).map((t) => (
            <option key={t.key} value={t.key}>
              {`${t.label} (${effect[t.kind].toLowerCase()})`}
            </option>
          ))}
        </Select>
        <button disabled={!pick || off || mine.length >= H.MAX_TRADITIONS}>
          {`Start for ${E.money(H.TRADITION_COST)}`}
        </button>
      </form>
      <p className="fine-print">
        Retiring a tradition ends it at once and does not refund its cost.
      </p>
    </section>
  );
}

/** Every rivalry in the world, hottest first. */
export function NationalRivalries({
  world: w,
  conference,
  school,
}: {
  world: E.World;
  conference?: string;
  school?: string;
}) {
  const pairs = H.allRivalries(w, H.rivalSchools(w)).filter(
    (p) =>
      (!school || p.includes(school)) &&
      (!conference || p.some((t) => E.conferenceOf(w, t)?.name === conference)),
  );
  return (
    <section className="panel heritage">
      <div className="section-heading">
        <h2>Rivalries</h2>
        <span className="muted">{`${pairs.length} series, hottest first`}</span>
      </div>
      <RivalryList world={w} pairs={pairs.slice(0, 120)} />
    </section>
  );
}

/** A conference's champions and membership by season. */
export function ConferenceHistory({
  world: w,
  conference,
  profile,
}: {
  world: E.World;
  conference: string;
  profile?: (name: string) => void;
}) {
  const [name, setName] = useState(conference || w.conferences[0]?.name || ''),
    shown = conference || name,
    seasons = H.conferenceHistory(w, shown),
    changes = H.membershipChanges(seasons),
    titles = new Map<string, number>();
  for (const s of seasons) for (const t of s.champion) titles.set(t, (titles.get(t) || 0) + 1);
  const key = PED.keyByName(w, shown);
  return (
    <>
      {key && <PedigreeCard world={w} conferenceKey={key} />}
      <section className="panel heritage">
        <div className="section-heading">
          <h2>{`${shown} history`}</h2>
          {!conference && (
            <Select aria-label="Conference" value={name} onChange={(e) => setName(e.target.value)}>
              {H.conferenceNames(w).map((n) => (
                <option key={n}>{n}</option>
              ))}
            </Select>
          )}
        </div>
        {!seasons.length ? (
          <p className="empty-state">No conference history yet.</p>
        ) : (
          <>
            <Readout>
              <ReadoutRow
                label="Most titles"
                value={
                  <Facts
                    items={[...titles.entries()]
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 5)
                      .map(([t, n]) => ({ label: t, value: n }))}
                  />
                }
              />
            </Readout>
            <div className="table-wrap dense-table">
              {/* fixed order: season by season */}
              <table>
                <thead>
                  <tr>
                    <th>Season</th>
                    <th>Champion</th>
                    <th>Members</th>
                    <th>Changes</th>
                  </tr>
                </thead>
                <tbody>
                  {seasons.map((s) => {
                    const c = changes.find((x) => x.year === s.year);
                    return (
                      <tr key={s.year}>
                        <td>{s.year}</td>
                        <td>
                          {s.champion.length
                            ? s.champion.map((t, i) => (
                                <span key={t}>
                                  {i ? ', ' : ''}
                                  <NameLink name={t} profile={profile} />
                                </span>
                              ))
                            : '—'}
                        </td>
                        <td>{s.members.length}</td>
                        <td>
                          {c ? (
                            <Facts
                              items={[
                                c.joined.length > 0 && {
                                  label: 'Joined',
                                  value: c.joined.join(', '),
                                },
                                c.left.length > 0 && { label: 'Left', value: c.left.join(', ') },
                              ]}
                            />
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </>
  );
}

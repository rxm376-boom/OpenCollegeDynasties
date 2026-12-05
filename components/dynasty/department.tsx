'use client';
// The athletic department across sports: which sports the dynasty plays (and, in a league, the
// vote to change them), the all-sports cup, the department's history, and the school tree for a
// school whose basketball keeps its own books.
import { SchoolCell, useSort } from './dense-table';
import { HoopsSchoolPart } from './hoops/program';
import { PageFrame } from './page-frame';
import { Fragment, useState } from 'react';
import * as E from '../../lib/dynasty/engine';
import * as CAL from '../../lib/dynasty/calendar';
import * as DEPT from '../../lib/dynasty/department';
import * as HO from '../../lib/dynasty/hoops';
import * as HTREE from '../../lib/dynasty/hoops/tree';
import * as PRO from '../../lib/dynasty/hoops/program';
import { Tabs } from './tabs';
import { Readout } from './ui';
import { Empty } from './app-parts';
import { TreeBoard, closes, confirmUnlock, type TreeOption } from './school-tree';

import { availableScheduleSports, SchoolScheduling } from './school-scheduling';
import { SportName } from './sport-icon';
import './styles/hoops.css';

type SetModal = (
  m: { title: string; body: React.ReactNode | (() => React.ReactNode) } | null,
) => void;
type Run = (a: E.Action) => Promise<void>;
type Props = { world: E.World; run: Run; busy: boolean; readOnly: boolean };

/** The school whose department the player runs. */
const schoolOf = (w: E.World) => (CAL.hasSport(w, 'football') ? w.user : HO.hoopsUser(w));

export function DepartmentPanel(p: Props) {
  return (
    <>
      <SportsCard {...p} />
      <CupTable world={p.world} />
      <DepartmentHistory world={p.world} />
    </>
  );
}

function SportsCard({ world: w, run, busy, readOnly }: Props) {
  const now = CAL.sportsOf(w),
    [pick, setPick] = useState<CAL.Sport[]>(now),
    closed = DEPT.sportsWindow(w),
    league = w.league,
    vote = league?.sportsVote,
    voters = league?.commissioners
      ? league.commissioners.map((c) => DEPT.officeSeat(w, c))
      : (league?.humans ?? []),
    me = league ? DEPT.voterOf(w) : '',
    changed = pick.length !== now.length || pick.some((s) => !now.includes(s)),
    agreeing =
      !!vote && vote.sports.length === pick.length && pick.every((s) => vote.sports.includes(s)),
    locked = busy || readOnly || !!closed,
    toggle = (s: CAL.Sport) =>
      setPick(
        pick.includes(s)
          ? pick.filter((x) => x !== s)
          : CAL.SPORTS.filter((x) => x === s || pick.includes(x)),
      );
  return (
    <section className="panel">
      <div className="section-heading">
        <h3>Sports</h3>
        <div className="section-heading-actions">
          {league ? (
            <>
              <button
                className="primary"
                disabled={locked || !changed || (agreeing && vote!.yes.includes(me))}
                onClick={() => run({ type: 'sportsVote', sports: pick })}
              >
                {agreeing ? 'Agree to This Change' : 'Propose This Change'}
              </button>
              {vote && (
                <button
                  disabled={busy || readOnly}
                  onClick={() => run({ type: 'sportsVote', sports: now })}
                >
                  Keep the Current Sports
                </button>
              )}
            </>
          ) : changed ? (
            // shown once a sport is picked or dropped, so it is never a dead button
            <button
              className="primary"
              disabled={locked}
              onClick={() => run({ type: 'setSports', sports: pick })}
            >
              Change Sports
            </button>
          ) : null}
        </div>
      </div>
      <p className="fine-print">
        {`${
          closed
            ? closed + ' The next chance comes at the turn of the athletic year.'
            : 'It’s the start of the athletic year: you can add or drop a sport now.'
        }${league ? ' In a league, every member has to agree before anything changes.' : ''}`}
      </p>
      <div className="hoops-chips" role="group" aria-label="Sports">
        {CAL.SPORTS.map((s) => (
          <button
            key={s}
            aria-pressed={pick.includes(s)}
            className={pick.includes(s) ? 'selected' : ''}
            disabled={locked || (pick.length === 1 && pick.includes(s))}
            onClick={() => toggle(s)}
          >
            <SportName sport={s} />
          </button>
        ))}
      </div>
      {vote && (
        <p className="fine-print">
          {`Proposal: play `}
          {vote.sports.map((s, i) => (
            <span key={s}>
              {i > 0 && ', '}
              <SportName sport={s} />
            </span>
          ))}
          {`. ${vote.yes.length} of ${voters.length} agreed${vote.yes.includes(me) ? ', including you' : ''}. It takes effect at the next step once everyone agrees.`}
        </p>
      )}
    </section>
  );
}

function CupTable({ world: w }: { world: E.World }) {
  const years = DEPT.cupYears(w),
    [year, setYear] = useState(years[0]),
    user = schoolOf(w),
    // a commissioner follows every member school; an athletic director their own
    members = w.commissioner
      ? (w.conferences.find((c) => c.id === w.commissioner!.conference)?.teams ?? [])
      : [user],
    rows = years.length ? DEPT.cup(w, year ?? years[0]) : [],
    mine = w.commissioner ? -1 : rows.findIndex((r) => r.school === user),
    sports = CAL.SPORTS.filter((s) => rows.some((r) => r.by[s] !== undefined)),
    sorted = useSort(
      rows.filter((r, i) => i < 25 || members.includes(r.school)),
      {
        rank: (r) => rows.indexOf(r),
        name: (r) => r.school,
        points: (r) => r.points,
        ...Object.fromEntries(sports.map((s) => [s, (r: (typeof rows)[number]) => r.by[s] ?? -1])),
      },
      { asc: ['rank'] },
    );
  if (!years.length)
    return (
      <section className="panel">
        <h3>All-sports cup</h3>
        <Empty>No cup standings yet.</Empty>
      </section>
    );
  return (
    <section className="panel">
      <div className="section-heading">
        <h3>All-sports cup</h3>
        <span className="fine-print">
          {mine >= 0 ? `${user}: No. ${mine + 1} of ${rows.length}` : ''}
        </span>
      </div>
      {years.length > 1 && (
        <Tabs
          label="Cup year"
          level={3}
          value={String(year ?? years[0])}
          onChange={(v) => setYear(Number(v))}
          items={years.slice(0, 8).map((y) => [String(y), String(y)] as [string, string])}
        />
      )}
      <div className="table-wrap dense-table">
        <table>
          <thead>
            <tr>
              {sorted.head('#', 'rank', 'num')}
              {sorted.head('School', 'name')}
              {sports.map((s) => (
                <Fragment key={s}>{sorted.head(<SportName sport={s} short />, s, 'num')}</Fragment>
              ))}
              {sorted.head('Points', 'points', 'num')}
            </tr>
          </thead>
          <tbody>
            {sorted.rows.map((r) => (
              <tr key={r.school} className={members.includes(r.school) ? 'own-row' : ''}>
                <td className="num">{rows.indexOf(r) + 1}</td>
                <td>
                  <SchoolCell name={r.school} />
                </td>
                {sports.map((s) => (
                  <td key={s} className="num">
                    {r.by[s] !== undefined ? r.by[s]!.toFixed(1) : '—'}
                  </td>
                ))}
                <td className="num">
                  <b>{r.points.toFixed(1)}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function DepartmentHistory({ world: w }: { world: E.World }) {
  const user = schoolOf(w),
    rows = DEPT.departmentHistory(w, user);
  if (!rows.length) return null;
  return (
    <section className="panel">
      <h3>Department history</h3>
      <div className="table-wrap dense-table">
        {/* fixed order: year by year */}
        <table>
          <thead>
            <tr>
              <th>Year</th>
              {CAL.SPORTS.map((s) => (
                <th key={s}>
                  <SportName sport={s} />
                </th>
              ))}
              <th>Cup</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.year}>
                <td>{r.year}</td>
                {CAL.SPORTS.map((s) => (
                  <td key={s}>
                    {r[s] ? (
                      <>
                        <b>{r[s]!.record}</b> <small>{r[s]!.finish}</small>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                ))}
                <td>{r.cup ? `No. ${r.cup.rank}` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** The school tree for a school whose basketball keeps its own books. */
export function HoopsTreePanel(p: Props) {
  const { world: w, run, busy, readOnly } = p,
    school = HO.hoopsUser(w),
    st = PRO.schoolState(w.hoops!, school, false),
    t = HTREE.treeOf(st),
    invested = Object.values(t.paid).reduce((n, v) => n + v, 0),
    income = HTREE.seasonIncome(w.hoops, school, w.hoops!.mbb?.programs[school]?.fans ?? 50),
    branches = HTREE.BRANCHES.map((b) => ({
      ...b,
      detail: undefined,
      tiers: [1, 2, 3].map((tier) => {
        const options = HTREE.HOOPS_NODES.filter((n) => n.branch === b.key && n.tier === tier);
        return {
          tier,
          price: HTREE.tierCost(school, tier),
          held: options.find((n) => t.nodes.includes(n.key))?.key,
          options,
        };
      }),
    }));
  async function buy(n: TreeOption, price: number) {
    if (await confirmUnlock(n, price, 'department cash', st.cash ?? 0, closes(branches, n.key)))
      run({ type: 'hoopsTreeBuy', key: n.key });
  }
  return (
    <>
      <section className="section-card tree-summary">
        <Readout
          items={[
            { label: 'Department cash', value: PRO.money(st.cash ?? 0) },
            { label: 'Unlocked', value: t.nodes.length + ' of 15' },
            { label: 'Invested', value: PRO.money(invested) },
            { label: 'Tree income a season', value: PRO.money(income) },
          ]}
        />
      </section>
      <TreeBoard
        branches={branches}
        funds={st.cash ?? 0}
        blocked={(key) => HTREE.blocked(st, key)}
        busy={busy}
        readOnly={readOnly}
        buy={buy}
      />
    </>
  );
}

/** The School page for a dynasty without football: the department and its school tree. */
export function DepartmentPage(p: Props & { setModal: SetModal }) {
  type Mode = 'finances' | 'tree' | 'fans' | 'facilities' | 'department' | 'scheduling';
  const [section, setMode] = useState<Mode>('finances'),
    scheduling = availableScheduleSports(p.world),
    mode = section === 'scheduling' && !scheduling.length ? 'finances' : section,
    tree = !!p.world.hoops && !p.world.commissioner;
  // the same tabs as football's School, for the parts a basketball-only department has
  return (
    <>
      <PageFrame
        title="School"
        tabs={
          tree && (
            <Tabs
              label="School sections"
              value={mode}
              onChange={setMode}
              items={[
                ['finances', 'Finances'],
                ['tree', 'School tree'],
                ['fans', 'Fan support'],
                ['facilities', 'Facilities'],
                ...(scheduling.length ? ([['scheduling', 'Scheduling']] as const) : []),
                ['department', 'All sports'],
              ]}
            />
          )
        }
      />
      {!tree || mode === 'department' ? (
        <DepartmentPanel {...p} />
      ) : mode === 'scheduling' ? (
        <SchoolScheduling {...p} sports={scheduling} />
      ) : mode === 'tree' ? (
        <HoopsTreePanel {...p} />
      ) : (
        <HoopsSchoolPart part={mode} {...p} />
      )}
    </>
  );
}

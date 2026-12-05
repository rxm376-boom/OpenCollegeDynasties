'use client';
// Basketball's Staff tab, laid out like football's: the staff grades and payroll, a card per
// coach, and hiring as a screen of its own.
import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import * as E from '../../../lib/dynasty/engine';
import type { HAssistant, HSportState } from '../../../lib/dynasty/hoops/types';
import * as V from '../../../lib/dynasty/hoops/view';
import * as PRO from '../../../lib/dynasty/hoops/program';
import * as STF from '../../../lib/dynasty/hoops/staff';
import { Grade } from '../app-parts';
import { contractLabel, SchoolCell, useSort } from '../dense-table';
import { ListDetail } from '../list-detail';
import { askConfirm, PanelActions } from '../overlay';
import { PageFrame } from '../page-frame';
import { CoachCardView } from '../roster-life';
import { SchoolName } from '../school-logo';
import { BackButton, Facts, Field, Readout, SectionHeading, Select, StatusFlag } from '../ui';
import type { HoopsProps } from './common';

const usd = PRO.money;
const STYLE_LABEL = {
  balanced: 'Balanced',
  tempo: 'Up-tempo',
  grind: 'Half-court',
  press: 'Press',
};
const signedNumber = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);

type StaffProps = HoopsProps & { s: HSportState; user: string };

export function HoopsStaff(p: StaffProps & { hire: (role: STF.Role) => void }) {
  const { s, user } = p,
    prog = s.programs[user],
    c = prog.coach,
    poach = s.poach?.[user],
    candidates = s.candidates?.[user],
    locked = p.busy || p.readOnly || !!p.world.commissioner,
    window = STF.changeWindow(s),
    extend = () => p.setModal({ title: 'Extend ' + c.name, body: <ExtendHoopsCoach {...p} /> }),
    change = async () => {
      const yes = await askConfirm({
        title: 'Move on from ' + c.name + '?',
        message: 'You pick a new coach from a short list at the carousel.',
        facts: [{ label: 'Buyout', value: usd(STF.buyoutOf(s, c)) }],
        confirm: 'Change Coaches',
        danger: true,
      });
      if (yes) await p.run({ type: 'hoopsReplaceCoach', sport: p.sport });
    },
    release = async (role: STF.Role, a: HAssistant) => {
      const yes = await askConfirm({
        title: 'Release ' + a.name + '?',
        facts: [
          {
            label: 'Buyout',
            value: usd(Math.round(a.salary * Math.max(0, a.end - s.year) * 0.5)),
          },
        ],
        confirm: 'Release',
        danger: true,
      });
      if (yes) await p.run({ type: 'hoopsReleaseAssistant', sport: p.sport, role });
    };
  return (
    <div className="staff-desk">
      {candidates?.length ? <HeadCoachShortList {...p} /> : null}
      {poach && (
        <section className="panel hoops-callout">
          <div className="section-heading">
            <h3>{`${poach.by} wants your coach`}</h3>
            <div className="section-heading-actions">
              <button
                className="primary"
                disabled={locked}
                onClick={() => p.run({ type: 'hoopsKeepCoach', sport: p.sport })}
              >
                {`Match at ${usd(poach.salary)}`}
              </button>
            </div>
          </div>
          <Readout
            items={[
              { label: 'Offer', value: usd(poach.salary) + ' a year' },
              { label: 'Match', value: 'Five-year extension' },
            ]}
          />
        </section>
      )}
      <div className="coach-grid">
        <CoachCardView
          title="Head coach"
          coach={{
            name: c.name,
            detail: 'Age ' + c.age + ' · ' + STYLE_LABEL[c.style],
            rating: c.rating,
          }}
          facts={[
            {
              label: 'Record here',
              value: (c.sw ?? 0) + '–' + (c.sl ?? 0),
              note: 'Since ' + c.since,
            },
            { label: 'Career record', value: c.wins + '–' + c.losses },
            ...(c.stints?.length
              ? [
                  {
                    label: 'Before',
                    value: (
                      <span className="coach-stints">
                        {c.stints.map((x, i) => (
                          <SchoolName key={i} name={x.school} size={16} />
                        ))}
                      </span>
                    ),
                  },
                ]
              : []),
            { label: 'Contract', value: contractLabel(c.salary, c.end - s.year) },
          ]}
          flags={
            <>
              {poach && <StatusFlag>{`Wanted by ${poach.by}`}</StatusFlag>}
              {prog.leaving === 'replaced' && <StatusFlag>Search under way</StatusFlag>}
            </>
          }
          actions={
            !p.world.commissioner && (
              <>
                <button disabled={locked || !window || !!prog.leaving} onClick={change}>
                  Replace
                </button>
                <button disabled={locked || !!prog.leaving || c.end >= s.year + 5} onClick={extend}>
                  Extend Contract
                </button>
              </>
            )
          }
        />
        {(['rec', 'dev'] as STF.Role[]).map((role) => {
          const a = prog.staff?.[role];
          return (
            <CoachCardView
              key={role}
              title={STF.ROLE_LABEL[role]}
              coach={a && { name: a.name, rating: a.rating }}
              facts={
                a
                  ? [
                      {
                        label: role === 'rec' ? 'Recruiting' : 'Development',
                        value: signedNumber(STF.assistantBonus(a)),
                        tone: 'positive',
                      },
                      { label: 'Contract', value: contractLabel(a.salary, a.end - s.year) },
                    ]
                  : []
              }
              actions={
                !p.world.commissioner && (
                  <>
                    <button disabled={locked} onClick={() => p.hire(role)}>
                      {`${a ? 'Replace' : 'Hire'} `}
                      <ArrowRight size={15} />
                    </button>
                    {a && (
                      <button disabled={locked} onClick={() => release(role, a)}>
                        Release
                      </button>
                    )}
                  </>
                )
              }
            />
          );
        })}
      </div>
      <section className="panel support-staff">
        <SectionHeading title="Support staff" />
        <div className="table-wrap dense-table">
          {/* fixed order: departments in budget order */}
          <table>
            <thead>
              <tr>
                <th>Department</th>
                <th>Level</th>
                <th>Effect</th>
                <th className="num">A year</th>
                {!p.world.commissioner && <th aria-label="Change" />}
              </tr>
            </thead>
            <tbody>
              {(['recruiting', 'performance'] as const).map((d) => {
                const level = STF.supportOf(prog)[d],
                  cost = STF.SUPPORT_COSTS[d][level],
                  name = SUPPORT_NAME[d];
                return (
                  <tr key={d}>
                    <td>
                      <b>{name}</b>
                    </td>
                    <td>{E.SUPPORT_LEVELS[level]}</td>
                    <td>
                      <Facts
                        items={[
                          d === 'recruiting'
                            ? {
                                label: 'Showcase visits',
                                value: PRO.visitLimit(s, user, p.world.hoops),
                              }
                            : { label: 'Development', value: signedNumber(STF.SUPPORT_DEV[level]) },
                        ]}
                      />
                    </td>
                    <td className="num">
                      {cost === 0 ? '—' : (cost > 0 ? '+' : '−') + usd(Math.abs(cost))}
                    </td>
                    {!p.world.commissioner && (
                      <td className="num">
                        <button
                          className="small"
                          disabled={locked}
                          onClick={() =>
                            p.setModal({
                              title: name,
                              body: <HoopsSupport {...p} department={d} />,
                            })
                          }
                        >
                          Change
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

const SUPPORT_NAME: Record<STF.Department, string> = {
  recruiting: 'Recruiting department',
  performance: 'Performance staff',
};

/** A support department's staffing level, in a sheet. */
function HoopsSupport(p: StaffProps & { department: STF.Department }) {
  const { s, department } = p,
    [level, setLevel] = useState(STF.supportOf(s.programs[p.user])[department]);
  return (
    <>
      <Field label="Staffing Level">
        <Select
          aria-label="Staffing level"
          value={level}
          onChange={(e) => setLevel(Number(e.target.value))}
        >
          {E.SUPPORT_LEVELS.map((label, i) => (
            <option key={label} value={i}>
              {label}
              {STF.SUPPORT_COSTS[department][i] !== 0 &&
                ' · ' +
                  (STF.SUPPORT_COSTS[department][i] > 0 ? '+' : '−') +
                  usd(Math.abs(STF.SUPPORT_COSTS[department][i])) +
                  ' a year'}
            </option>
          ))}
        </Select>
      </Field>
      <div className="action-row">
        <button
          className="primary"
          disabled={p.busy || p.readOnly}
          onClick={async () => {
            await p.run({ type: 'hoopsSupport', sport: p.sport, department, level });
            p.setModal(null);
          }}
        >
          Confirm Staffing
        </button>
      </div>
    </>
  );
}

/** The head coach's extension, in a sheet: how long, then sign. */
function ExtendHoopsCoach(p: StaffProps) {
  const { s } = p,
    c = s.programs[p.user].coach,
    lengths = [2, 3, 4, 5].filter((n) => s.year + n > c.end),
    [years, setYears] = useState(lengths.includes(4) ? 4 : lengths[0]);
  return (
    <>
      <Field label="New Contract Length">
        <Select
          aria-label="Extension length"
          value={years}
          onChange={(e) => setYears(Number(e.target.value))}
        >
          {lengths.map((n) => (
            <option key={n} value={n}>
              {`Through ${V.seasonLabel(s.year + n)}`}
            </option>
          ))}
        </Select>
      </Field>
      <div className="action-row">
        <button
          className="primary"
          disabled={p.busy || p.readOnly || !years}
          onClick={async () => {
            await p.run({ type: 'hoopsExtend', sport: p.sport, years });
            p.setModal(null);
          }}
        >
          Sign Extension
        </button>
      </div>
    </>
  );
}

/** The head coaching short list when the job is open. */
function HeadCoachShortList(p: StaffProps) {
  const { s, user } = p,
    list = s.candidates?.[user] || [],
    locked = p.busy || p.readOnly,
    { rows, head } = useSort(
      list.map((x, i) => ({ ...x, i })),
      {
        name: (x) => x.name,
        now: (x) => x.from || '',
        grade: (x) => x.rating,
        age: (x) => x.age,
        asks: (x) => x.salary,
      },
    );
  return (
    <section className="panel hoops-callout">
      <h3>Hire your next head coach</h3>
      <div className="table-wrap dense-table">
        <table>
          <thead>
            <tr>
              {head('Coach', 'name')}
              {head('Now', 'now')}
              {head('Grade', 'grade')}
              {head('Age', 'age', 'num col-wide')}
              {head('Asks', 'asks', 'num')}
              <th aria-label="Hire" />
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.name}>
                <td>
                  {x.name}
                  <Facts
                    items={[
                      { label: 'Dev', value: x.dev },
                      { label: 'Rec', value: x.rec },
                      { label: 'Game', value: x.game },
                    ]}
                  />
                </td>
                <td>{x.from ? <SchoolCell name={x.from} short /> : 'Assistant'}</td>
                <td>
                  <Grade letter={E.grade(x.rating)} />
                </td>
                <td className="num col-wide">{x.age}</td>
                <td className="num">{usd(x.salary)}</td>
                <td className="num">
                  <button
                    className="small primary"
                    disabled={locked}
                    onClick={() => p.run({ type: 'hoopsHire', sport: p.sport, index: x.i })}
                  >
                    Hire
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * The market for an assistant's job, a screen of its own in place of Team (Back returns to the
 * staff), like football's coaching market: the candidates as rows, the picked one in the panel
 * with the Hire button at its bottom right.
 */
export function HoopsAssistantMarket(p: StaffProps & { role: STF.Role; close: () => void }) {
  const { s, user, role } = p,
    prog = s.programs[user],
    current = prog.staff?.[role],
    pool = STF.assistantPool(s, user, role).map((x, i) => ({
      ...x,
      i,
      bonus: STF.assistantBonus(x),
      change: STF.assistantBonus(x) - STF.assistantBonus(current),
    })),
    [picked, setPicked] = useState<number | null>(null),
    pick = pool.find((x) => x.i === picked),
    { rows, head } = useSort(pool, {
      name: (x) => x.name,
      grade: (x) => x.rating,
      change: (x) => x.change,
      asks: (x) => x.salary,
    }),
    skill = role === 'rec' ? 'Recruiting' : 'Development';
  return (
    <>
      <BackButton onClick={p.close} />
      <PageFrame title="Team" detail={'Hire a ' + STF.ROLE_LABEL[role].toLowerCase()} />
      <ListDetail
        title={pick?.name ?? ''}
        close={() => setPicked(null)}
        empty={<p>No coach picked</p>}
        detail={
          pick && (
            <div className="coach-offer" key={pick.i}>
              <div className="coach-hero">
                <div>
                  <b>{pick.name}</b>
                </div>
                <Grade letter={E.grade(pick.rating)} large title="Coach grade" />
              </div>
              <Readout
                items={[
                  { label: skill, value: signedNumber(pick.bonus) },
                  current && {
                    label: 'Against ' + current.name,
                    value: signedNumber(pick.change),
                    tone:
                      pick.change > 0
                        ? ('positive' as const)
                        : pick.change < 0
                          ? ('negative' as const)
                          : undefined,
                  },
                  { label: 'Contract', value: contractLabel(pick.salary, pick.end - s.year) },
                ].filter((x) => !!x)}
              />
              <PanelActions>
                <button
                  className="primary"
                  disabled={p.busy || p.readOnly}
                  onClick={async () => {
                    await p.run({ type: 'hoopsAssistant', sport: p.sport, role, index: pick.i });
                    p.close();
                  }}
                >
                  {`Hire ${pick.name}`}
                </button>
              </PanelActions>
            </div>
          )
        }
        list={
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {head('Coach', 'name')}
                  {head('Grade', 'grade')}
                  {head('Change', 'change', 'num')}
                  {head('Asks', 'asks', 'num')}
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => (
                  <tr
                    key={x.i}
                    className={'pickable' + (x.i === picked ? ' picked' : '')}
                    onClick={() => setPicked(x.i)}
                  >
                    <td>
                      <button
                        className="name-link"
                        aria-pressed={x.i === picked}
                        onClick={(e) => {
                          e.stopPropagation();
                          setPicked(x.i);
                        }}
                      >
                        {x.name}
                      </button>
                    </td>
                    <td>
                      <Grade letter={E.grade(x.rating)} />
                    </td>
                    <td className={'num ' + (x.change > 0 ? 'up' : x.change < 0 ? 'down' : '')}>
                      {signedNumber(x.change)}
                    </td>
                    <td className="num">{usd(x.salary)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        }
      />
    </>
  );
}

'use client';
import { PanelActions } from './overlay';
import { SchoolName } from './school-logo';
import { useMemo, useState } from 'react';
import { ArrowRight, Plane, Trophy } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import { DecisionPreview } from './experience';
import { BackButton, Chip, Field, Select, SectionHeading, Readout, StatusFlag, Facts } from './ui';
import { ListDetail } from './list-detail';
import { PageFrame } from './page-frame';
import { SchoolCell, useSort, type SortKeys } from './dense-table';
import { Grade } from './app-parts';
type Run = (a: E.Action) => Promise<void>;
type SetModal = (m: { title: string; body: React.ReactNode } | null) => void;

const record = (c: E.Coach) =>
  c.seasons
    ? `${c.wins}–${c.losses} in ${c.seasons} ${c.seasons === 1 ? 'season' : 'seasons'} as head coach` +
      (c.titles ? ` · ${c.titles} ${c.titles === 1 ? 'title' : 'titles'}` : '')
    : '';
const job = (c: E.Coach) =>
  c.school
    ? (c.role === 'HC' ? 'Head coach' : c.role === 'OC' ? 'Off. coordinator' : 'Def. coordinator') +
      ' · ' +
      c.school
    : 'Available' + (c.former ? ' · formerly ' + c.former : '');

function CoachCard({
  world: w,
  coach: c,
  role,
  own,
  disabled,
  setModal,
  run,
  onHire,
}: {
  world: E.World;
  coach?: E.Coach;
  role: E.CoachRole;
  own: boolean;
  disabled: boolean;
  setModal: SetModal;
  run: Run;
  /** Opens the coaching market for this role. */
  onHire: () => void;
}) {
  const scheme =
      role === 'DC'
        ? E.systemLabel(c?.defense ?? '')
        : E.systemLabel(c?.offense ?? '') +
          (role === 'HC' ? ' / ' + E.systemLabel(c?.defense ?? '') : ''),
    impact = c && role !== 'HC' && c.school ? E.coordinatorImpact(w, c.school, role) : null,
    career = c && E.coachCareer(w, c),
    growth = impact ? Math.round((impact.growth - 1) * 100) : 0,
    wanted =
      !!c &&
      own &&
      (role === 'HC'
        ? E.hotCoach(c) && (c.retained ?? 0) < w.year
        : !!E.coordinatorInterest(w, c.school || '', role));
  return (
    <CoachCardView
      title={E.ROLE_LABELS[role]}
      coach={
        c && {
          name: c.name,
          detail: 'Age ' + c.age + ' · ' + c.style + ' specialty',
          rating: c.rating,
        }
      }
      facts={[
        { label: role === 'HC' ? 'Schemes' : 'Scheme', value: scheme },
        ...(role === 'HC'
          ? [
              {
                label: 'Record',
                value:
                  career && career.wins + career.losses
                    ? career.wins + '–' + career.losses
                    : 'First job',
              },
              { label: 'Titles', value: career?.titles ?? 0 },
            ]
          : impact
            ? [
                { label: 'Game day', value: <Grade letter={E.grade(impact.gameDay)} /> },
                {
                  label: role === 'OC' ? 'Offense growth' : 'Defense growth',
                  value: growth === 0 ? 'Even' : (growth > 0 ? '+' : '−') + Math.abs(growth) + '%',
                  tone:
                    growth > 0
                      ? ('positive' as const)
                      : growth < 0
                        ? ('negative' as const)
                        : undefined,
                },
              ]
            : []),
        { label: 'Contract', value: c ? E.money(c.salary) + ' thru ' + c.end : '' },
      ]}
      flags={
        <>
          {wanted && (
            <StatusFlag title="Extend his contract to keep him">
              Wanted by bigger programs
            </StatusFlag>
          )}
          {c?.retained === w.year && <StatusFlag tone="positive">Extended this year</StatusFlag>}
        </>
      }
      actions={
        own && (
          <>
            <button disabled={disabled} onClick={onHire}>
              {`${c ? 'Replace' : 'Hire'} `}
              <ArrowRight size={15} />
            </button>
            {c && (
              <button
                disabled={disabled}
                onClick={() =>
                  setModal({
                    title: 'Extend ' + c.name,
                    body: (
                      <ExtendCoach world={w} role={role} run={run} close={() => setModal(null)} />
                    ),
                  })
                }
              >
                Extend contract
              </button>
            )}
          </>
        )
      }
    />
  );
}
/** A coach's card on a staff page, the same in both sports: the job, the coach and his grade,
 * his facts as a Readout, any status, then his buttons. An empty job reads Vacant. */
export function CoachCardView({
  title,
  coach,
  facts,
  flags,
  actions,
}: {
  title: string;
  coach?: { name: string; detail?: React.ReactNode; rating: number } | null | false;
  facts: React.ComponentProps<typeof Readout>['items'];
  flags?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <section className="panel coach-card">
      <SectionHeading title={title} />
      {coach ? (
        <>
          <div className="coach-hero">
            <div>
              <b>{coach.name}</b>
              {coach.detail && <small>{coach.detail}</small>}
            </div>
            <Grade letter={E.grade(coach.rating)} large title="Coach grade" />
          </div>
          <Readout items={facts} />
          {flags}
        </>
      ) : (
        <p className="empty-state">Vacant</p>
      )}
      {actions && <div className="action-row">{actions}</div>}
    </section>
  );
}
/**
 * The coaching market for one role, a screen of its own in place of Team (Back returns to the
 * staff), as a list and its detail: the candidates as one-line rows,
 * the picked coach in the panel with the contract length and the Hire button at its bottom right.
 */
export function CoachMarket({
  world: w,
  role,
  run,
  close,
}: {
  world: E.World;
  role: E.CoachRole;
  run: Run;
  close: () => void;
}) {
  const options = useMemo(() => E.coachingMarket(w, role), [w, role]),
    [all, setAll] = useState(false),
    shown = options.filter((o) => all || o.interested).slice(0, 60),
    [id, setId] = useState<string | null>(null),
    picked = options.find((o) => o.coach.id === id),
    current = E.staffOf(w)[role],
    offseason = !['regular', 'early', 'playoff'].includes(w.phase),
    { rows, head } = useSort(shown, {
      name: (o) => o.coach.name,
      now: (o) => o.coach.school || '',
      grade: (o) => o.coach.rating,
      change: (o) => o.upgrade,
      age: (o) => o.coach.age,
      asks: (o) => o.ask,
      interest: (o) => (o.interested ? 1 : 0),
    });
  return (
    <>
      <BackButton onClick={close} />
      <PageFrame
        title="Team"
        detail={'Hire a ' + E.ROLE_LABELS[role].toLowerCase()}
        actions={
          <Chip checked={all} onChange={setAll}>
            Include coaches who aren’t interested
          </Chip>
        }
      />
      {!offseason && (
        <StatusFlag>Only unattached coaches are available during the season</StatusFlag>
      )}
      <ListDetail
        title={picked?.coach.name ?? ''}
        close={() => setId(null)}
        empty={<p>No coach picked</p>}
        detail={
          picked && (
            <CoachOffer
              key={picked.coach.id}
              world={w}
              role={role}
              option={picked}
              current={current}
              run={run}
              done={close}
            />
          )
        }
        list={
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {head('Coach', 'name')}
                  {head('Now', 'now')}
                  {head('Grade', 'grade')}
                  {head('Change', 'change', 'num col-wide')}
                  {head('Age', 'age', 'num col-wide')}
                  {head('Asks', 'asks', 'num')}
                  {head('Interest', 'interest', 'col-wide')}
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr
                    key={o.coach.id}
                    className={'pickable' + (o.coach.id === id ? ' picked' : '')}
                    onClick={() => setId(o.coach.id)}
                  >
                    <td>
                      <button
                        className="name-link"
                        aria-pressed={o.coach.id === id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setId(o.coach.id);
                        }}
                      >
                        {o.coach.name}
                      </button>
                    </td>
                    <td>{o.coach.school ? <SchoolCell name={o.coach.school} short /> : 'Free'}</td>
                    <td>
                      <Grade letter={E.grade(o.coach.rating)} />
                    </td>
                    <td
                      className={
                        'num col-wide ' + (o.upgrade > 0 ? 'up' : o.upgrade < 0 ? 'down' : '')
                      }
                    >
                      {`${o.upgrade > 0 ? '+' : o.upgrade < 0 ? '−' : ''}${Math.abs(Math.round(o.upgrade))}`}
                    </td>
                    <td className="num col-wide">{o.coach.age}</td>
                    <td className="num">{E.money(o.ask)}</td>
                    <td className="col-wide">{o.interested ? 'Interested' : 'Not interested'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!shown.length && <p className="empty-state">No coaches available for this role.</p>}
          </div>
        }
      />
    </>
  );
}
/** One candidate in the market's detail panel: who he is, what he costs, and the offer. */
function CoachOffer({
  world: w,
  role,
  option: o,
  current,
  run,
  done,
}: {
  world: E.World;
  role: E.CoachRole;
  option: ReturnType<typeof E.coachingMarket>[number];
  current?: E.Coach;
  run: Run;
  done: () => void;
}) {
  const [years, setYears] = useState(role === 'HC' ? 5 : 3),
    action = { type: 'hireCoach', id: o.coach.id, role, years },
    preview = o.interested ? E.previewDecision(w, action) : null,
    c = o.coach;
  return (
    <div className="coach-offer">
      <div className="coach-hero">
        <div>
          <b>{c.name}</b>
          <small>{job(c)}</small>
        </div>
        <Grade letter={E.grade(c.rating)} large title="Coach grade" />
      </div>
      <Readout
        items={[
          {
            label: 'Against ' + (current ? current.name : 'an empty seat'),
            value:
              (o.upgrade > 0 ? '+' : o.upgrade < 0 ? '−' : '') + Math.abs(Math.round(o.upgrade)),
            tone: o.upgrade > 0 ? 'positive' : o.upgrade < 0 ? 'negative' : undefined,
          },
          { label: 'Specialty', value: c.style },
          {
            label: 'Schemes',
            value: E.systemLabel(c.offense) + ' / ' + E.systemLabel(c.defense),
          },
          { label: 'Record', value: c.seasons ? record(c) : 'First job', note: 'Age ' + c.age },
          { label: 'Asks', value: E.money(o.ask) + ' a year' },
          ...(o.buyout > 0 ? [{ label: 'Buyout', value: E.money(o.buyout) }] : []),
        ]}
      />
      {o.interested ? (
        <>
          <Field label="Contract length">
            <Select
              aria-label="Contract length"
              value={years}
              onChange={(e) => setYears(Number(e.target.value))}
            >
              {(role === 'HC' ? [2, 3, 4, 5, 6] : [1, 2, 3, 4]).map((n) => (
                <option key={n} value={n}>
                  {E.yearsLabel(n)}
                </option>
              ))}
            </Select>
          </Field>
          {preview && <DecisionPreview report={preview} />}
          <PanelActions>
            <button
              className="primary"
              disabled={!preview?.canConfirm}
              onClick={async () => {
                await run(action);
                done();
              }}
            >
              {`Hire ${c.name}`}
            </button>
          </PanelActions>
        </>
      ) : (
        <StatusFlag tone="negative">{o.reason}</StatusFlag>
      )}
    </div>
  );
}
function ExtendCoach({
  world: w,
  role,
  run,
  close,
}: {
  world: E.World;
  role: E.CoachRole;
  run: Run;
  close: () => void;
}) {
  // only lengths that run past the current contract count as an extension
  const lengths = (role === 'HC' ? [2, 3, 4, 5, 6] : [1, 2, 3, 4]).filter(
      (n) => w.year + n > (E.staffOf(w)[role]?.end ?? 0),
    ),
    [years, setYears] = useState(
      lengths.includes(role === 'HC' ? 4 : 2) ? (role === 'HC' ? 4 : 2) : lengths[0] || 0,
    ),
    action = { type: 'extendCoach', role, years },
    preview = E.previewDecision(w, action);
  return (
    <>
      <label>
        New contract length
        <Select
          aria-label="Extension length"
          value={years}
          onChange={(e) => setYears(Number(e.target.value))}
        >
          {lengths.map((n) => (
            <option key={n} value={n}>
              {`Through ${w.year + n}`}
            </option>
          ))}
        </Select>
      </label>
      <DecisionPreview report={preview} />
      <button
        className="primary"
        disabled={!preview.canConfirm}
        onClick={async () => {
          await run(action);
          close();
        }}
      >
        Sign extension
      </button>
    </>
  );
}
function SupportDecision({
  world: w,
  department,
  run,
  close,
}: {
  world: E.World;
  department: 'recruiting' | 'performance';
  run: Run;
  close: () => void;
}) {
  const [level, setLevel] = useState(E.supportOf(E.schoolOf(w))[department]),
    action = { type: 'supportStaff', department, level },
    preview = E.previewDecision(w, action);
  return (
    <>
      <label>
        Staffing level
        <Select
          aria-label="Staffing level"
          value={level}
          onChange={(e) => setLevel(Number(e.target.value))}
        >
          {E.SUPPORT_LEVELS.map((label, i) => (
            <option key={label} value={i}>
              {`${label} · ${E.SUPPORT_COSTS[department][i] >= 0 ? '+' : ''}${E.money(E.SUPPORT_COSTS[department][i])} / year`}
            </option>
          ))}
        </Select>
      </label>
      <DecisionPreview report={preview} />
      <button
        className="primary"
        disabled={!preview.canConfirm}
        onClick={async () => {
          await run(action);
          close();
        }}
      >
        Confirm staffing
      </button>
    </>
  );
}
export function StaffDesk({
  world: w,
  school,
  run,
  disabled,
  setModal,
  hire,
}: {
  /** Opens the coaching market for a role (Team shows it as its own screen). */
  hire: (role: E.CoachRole) => void;
  world: E.World;
  school: string;
  run: Run;
  disabled: boolean;
  setModal: SetModal;
}) {
  const own = school === w.user,
    staff = E.staffOf(w, school),
    s = E.schoolOf(w, school),
    support = E.supportOf(s),
    carousel = w.news.filter((n) => n.id.endsWith('-staff')).slice(0, 8);
  return (
    <div className="staff-desk">
      <div className="coach-grid">
        {(['HC', 'OC', 'DC'] as const).map((role) => (
          <CoachCard
            key={role}
            world={w}
            coach={staff[role]}
            role={role}
            own={own}
            disabled={disabled}
            setModal={setModal}
            run={run}
            onHire={() => hire(role)}
          />
        ))}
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
                {own && <th aria-label="Change" />}
              </tr>
            </thead>
            <tbody>
              {(['recruiting', 'performance'] as const).map((d) => {
                const slots = E.visitSlots(w, school),
                  upkeep = E.developmentUpkeep(support[d]),
                  cost = E.SUPPORT_COSTS[d][support[d]],
                  name = d === 'recruiting' ? 'Recruiting department' : 'Performance staff';
                return (
                  <tr key={d}>
                    <td>
                      <b>{name}</b>
                    </td>
                    <td>{E.SUPPORT_LEVELS[support[d]]}</td>
                    <td
                      className={d === 'performance' && upkeep ? (upkeep > 0 ? 'up' : 'down') : ''}
                    >
                      {d === 'recruiting' ? (
                        <Facts
                          items={[
                            { label: 'Official', value: slots.official },
                            { label: 'Campus', value: slots.campus },
                            { label: 'Portal', value: slots.portal },
                          ]}
                        />
                      ) : upkeep === 0 ? (
                        'Development grade holds'
                      ) : (
                        'Development grade ' +
                        (upkeep > 0 ? '+' : '−') +
                        Math.abs(upkeep) +
                        ' a year'
                      )}
                    </td>
                    <td className="num">{`${cost >= 0 ? '+' : '−'}${E.money(Math.abs(cost))}`}</td>
                    {own && (
                      <td className="num">
                        <button
                          className="small"
                          disabled={disabled}
                          onClick={() =>
                            setModal({
                              title: name,
                              body: (
                                <SupportDecision
                                  world={w}
                                  department={d}
                                  run={run}
                                  close={() => setModal(null)}
                                />
                              ),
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
      {own && (s.coachingTree?.length ?? 0) > 0 && (
        <section className="panel">
          <div className="section-heading">
            <h2>Coaching tree</h2>
          </div>
          <div className="news-list compact">
            {s
              .coachingTree!.slice()
              .reverse()
              .map((t) => (
                <article key={t.year + t.name}>
                  <span>{t.year}</span>
                  <div>
                    <h3>{t.name}</h3>
                    <p>
                      {`${E.ROLE_LABELS[t.role as E.CoachRole]} → ${E.ROLE_LABELS[t.toRole as E.CoachRole].toLowerCase()} at `}
                      <SchoolName name={t.to} size={16} />
                    </p>
                  </div>
                </article>
              ))}
          </div>
        </section>
      )}
      {carousel.length > 0 && (
        <section className="panel">
          <div className="section-heading">
            <h2>Coaching carousel</h2>
          </div>
          <div className="news-list compact">
            {carousel.map((n) => (
              <article key={n.id}>
                <span>{n.year}</span>
                <div>
                  <h3>{n.title}</h3>
                  <p>{n.detail}</p>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export function DraftBoard({ world: w, school = w.user }: { world: E.World; school?: string }) {
  return (
    <ProDraftBoard
      league="NFL"
      drafts={(w.drafts || []).map((d) => ({
        year: d.year,
        picks: d.picks.map((p) => ({ ...p, pos: p.position, rating: p.ability })),
      }))}
      school={school}
      perRound={E.PER_ROUND}
      grade={(n) => <Grade letter={E.grade(n)} />}
    />
  );
}
export type ProDraft = {
  year: number;
  picks: {
    n: number;
    id: string;
    name: string;
    pos: string;
    school: string;
    rating: number;
  }[];
};
/**
 * The pro draft board, the same in both sports (football's NFL draft, basketball's NBA draft): the
 * school's picks, the first round and picks by school, for any draft on record.
 */
export function ProDraftBoard({
  league,
  drafts,
  school,
  perRound,
  grade,
}: {
  league: 'NFL' | 'NBA';
  drafts: ProDraft[];
  school: string;
  perRound: number;
  grade: (rating: number) => React.ReactNode;
}) {
  const years = drafts.map((d) => d.year),
    [year, setYear] = useState(years[0]),
    d = drafts.find((x) => x.year === year) ?? drafts[0],
    pickLabel = (n: number) =>
      'Round ' + Math.ceil(n / perRound) + ', pick ' + (((n - 1) % perRound) + 1),
    schools = (() => {
      const by = new Map<string, number>();
      for (const p of d?.picks ?? []) by.set(p.school, (by.get(p.school) || 0) + 1);
      return [...by.entries()]
        .map(([school, count]) => ({ school, count }))
        .sort((a, b) => b.count - a.count || (a.school < b.school ? -1 : 1));
    })(),
    pickKeys: SortKeys<ProDraft['picks'][number]> = {
      pick: (p) => p.n,
      name: (p) => p.name,
      pos: (p) => p.pos,
      school: (p) => p.school,
      grade: (p) => p.rating,
    },
    own = useSort(d?.picks.filter((p) => p.school === school) ?? [], pickKeys, { asc: ['pick'] }),
    first = useSort(d?.picks.filter((p) => p.n <= perRound) ?? [], pickKeys, { asc: ['pick'] }),
    bySchool = useSort(schools.slice(0, 15), {
      school: (s) => s.school,
      picks: (s) => s.count,
    });
  if (!d) return <p className="empty-state">{`No ${league} draft yet.`}</p>;
  return (
    <div className="draft-board">
      <div className="section-heading">
        <h2>
          <Trophy size={20} />
          {` ${d.year} ${league} draft`}
        </h2>
        {years.length > 1 && (
          <Select
            aria-label="Draft year"
            value={d.year}
            onChange={(e) => setYear(Number(e.target.value))}
          >
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </Select>
        )}
      </div>
      {own.rows.length > 0 && (
        <section className="panel">
          <h3>
            <SchoolName name={school} />
          </h3>
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {own.head('Pick', 'pick')}
                  {own.head('Player', 'name')}
                  {own.head('Pos', 'pos')}
                  {own.head('Grade', 'grade', 'num')}
                </tr>
              </thead>
              <tbody>
                {own.rows.map((p) => (
                  <tr key={p.id}>
                    <td>{pickLabel(p.n)}</td>
                    <td>{p.name}</td>
                    <td>{p.pos}</td>
                    <td className="num">{grade(p.rating)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <div className="two-columns">
        <section className="panel">
          <h3>First round</h3>
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {first.head('#', 'pick', 'num')}
                  {first.head('Player', 'name')}
                  {first.head('Pos', 'pos')}
                  {first.head('School', 'school')}
                  {first.head('Grade', 'grade', 'num')}
                </tr>
              </thead>
              <tbody>
                {first.rows.map((p) => (
                  <tr key={p.id} className={p.school === school ? 'own-row' : ''}>
                    <td className="num">{p.n}</td>
                    <td>{p.name}</td>
                    <td>{p.pos}</td>
                    <td>
                      <SchoolCell name={p.school} />
                    </td>
                    <td className="num">{grade(p.rating)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="panel">
          <h3>Picks by school</h3>
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {bySchool.head('School', 'school')}
                  {bySchool.head('Picks', 'picks', 'num')}
                </tr>
              </thead>
              <tbody>
                {bySchool.rows.map((s) => (
                  <tr key={s.school} className={s.school === school ? 'own-row' : ''}>
                    <td>
                      <SchoolCell name={s.school} />
                    </td>
                    <td className="num">{s.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
/** Home-page summary of the most recent draft, shown through the offseason. */
export function DraftRecap({ world: w, open }: { world: E.World; open: () => void }) {
  const d = E.draftSummary(w);
  if (!d || d.year !== w.year || ['regular', 'early', 'playoff'].includes(w.phase)) return null;
  return (
    <section className="panel draft-recap">
      <div className="section-heading">
        <h2>
          <Trophy size={20} /> NFL draft
        </h2>
        <button className="small" onClick={open}>
          Full Draft
        </button>
      </div>
      <p>
        {`${d.picks[0].name} (${d.picks[0].position}, `}
        <SchoolName name={d.picks[0].school} size={16} />
        {`) went first overall. ${
          d.own.length
            ? `${w.user} had ${d.own.length} ${d.own.length === 1 ? 'player' : 'players'} drafted, led by ${d.own[0].name} in ${E.pickLabel(d.own[0].n).toLowerCase()}.`
            : `No ${w.user} players were drafted.`
        }`}
      </p>
    </section>
  );
}

/** Visit arrangements for one recruit or transfer. */
export function VisitPanel({
  world: w,
  player: p,
  run,
  disabled,
  close,
}: {
  world: E.World;
  player: E.Recruit;
  run: Run;
  disabled: boolean;
  close?: () => void;
}) {
  const o = E.visitOption(w, p),
    mine = E.visitWith(p, w.user),
    [week, setWeek] = useState(o.games[0]?.week || 0),
    visits = (p.visits || []).filter((v) => v.year === w.year);
  return (
    <section className="visit-panel">
      <h3>
        <Plane size={17} /> Visits
      </h3>
      {visits.length > 0 ? (
        <div className="visit-list">
          {visits.map((v) => (
            <div key={v.school}>
              <b>
                <SchoolName name={v.school} />
              </b>
              <small>
                {`${E.VISIT_LABELS[v.kind]}${v.kind === 'official' ? ' · week ' + v.week : ''}`}
              </small>
              <small>
                {v.done
                  ? v.school === w.user || v.school === p.commitment
                    ? (v.impression! >= 0 ? '+' : '') + v.impression!.toFixed(1) + ' fit'
                    : 'Completed'
                  : 'Scheduled'}
              </small>
            </div>
          ))}
        </div>
      ) : (
        <p className="empty-state">No visits arranged.</p>
      )}
      {mine && !mine.done && (
        <button
          className="text-link"
          disabled={disabled}
          onClick={async () => {
            await run({ type: 'cancelVisit', id: p.id });
            close?.();
          }}
        >
          Cancel your visit
        </button>
      )}
      {!mine && o.kind && (
        <>
          {o.available ? (
            <div className="visit-form">
              {o.kind === 'official' && (
                <label>
                  Host him at
                  <Select
                    aria-label="Visit game"
                    value={week}
                    onChange={(e) => setWeek(Number(e.target.value))}
                  >
                    {o.games.map((g) => (
                      <option key={g.id} value={g.week}>
                        {`Week ${g.week} vs ${g.away}`}
                      </option>
                    ))}
                  </Select>
                </label>
              )}
              <button
                disabled={disabled}
                onClick={async () => {
                  await run({ type: 'visit', id: p.id, week: week || undefined });
                  close?.();
                }}
              >
                {`Arrange ${E.VISIT_LABELS[o.kind].toLowerCase()} · ${E.money(o.cost)}`}
              </button>
            </div>
          ) : (
            <p className="muted">{o.reason}.</p>
          )}
          <p className="fine-print">
            {`${o.used} of ${o.slots} ${E.VISIT_LABELS[o.kind].toLowerCase()}s used this year. ${
              o.kind === 'official'
                ? 'A win, a big opponent and a full stadium help.'
                : o.kind === 'campus'
                  ? 'Facilities and academics carry it.'
                  : 'Facilities and team strength carry it.'
            }`}
          </p>
        </>
      )}
    </section>
  );
}
export function NilStanding({
  world: w,
  player: p,
  offer,
}: {
  world: E.World;
  player: E.Recruit;
  offer?: E.Offer;
}) {
  const s = E.recruitStanding(w, p, offer);
  return (
    <p className="nil-standing">
      <b>NIL standing:</b>
      {` ${E.standingText(s)}.`}
    </p>
  );
}

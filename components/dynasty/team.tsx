'use client';
import { Grade } from './app-parts';
import { PageFrame } from './page-frame';
import { Tabs } from './tabs';
import { RosterPlanNav, rosterPlanView } from './roster-plan-nav';
import { TeamStatistics } from './history';
import GamePlan from './game-plan';
import FootballDepthChart from './football-depth-chart';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import { rosterLimitOf } from '../../lib/dynasty/divisions';
import { CoachMarket, DraftBoard, StaffDesk } from './roster-life';
import PortalWatch from './portal-watch';
import { ContractsBoard } from './contracts-board';
import { RosterPortrait } from './portrait';
import { ContractCell, useSort } from './dense-table';
import { Readout, ReadoutRow, Segmented, Select, Facts, Section } from './ui';
type Props = {
  world: E.World;
  run: (a: E.Action) => Promise<void>;
  readOnly: boolean;
  busy: boolean;
  person: (p: E.Player) => void;
  setModal: (m: { title: string; body: React.ReactNode } | null) => void;
  findPlayers: (position?: string) => void;
  initialSection?: string;
};
export default function TeamDesk({
  world: w,
  run,
  readOnly,
  busy,
  person,
  setModal,
  findPlayers,
  initialSection,
}: Props) {
  const [section, setSection] = useState(initialSection || 'roster'),
    [hiring, setHiring] = useState<E.CoachRole | null>(null),
    // Team is always your own school; other schools' rosters open from their school card
    school = w.user,
    planView = rosterPlanView(section);
  const plan = E.rosterPlan(w, school),
    all = E.roster(w, school).sort((a, b) => b.ability - a.ability),
    total = (k: 'projected' | 'shortage') => plan.reduce((n, d) => n + d[k], 0),
    departing = plan.reduce((n, d) => n + d.leaving.length, 0),
    incoming = plan.reduce((n, d) => n + d.incoming.length, 0);
  function addWalkon() {
    setModal({
      title: 'Add a walk-on',
      body: (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run({ type: 'walkon', position: new FormData(e.currentTarget).get('position') });
            setModal(null);
          }}
        >
          <p>No player salary; modest starting ability.</p>
          <label>
            Position
            <Select name="position" defaultValue="OL">
              {E.POSITIONS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </Select>
          </label>
          <button className="primary">Add player</button>
        </form>
      ),
    });
  }
  if (hiring && school === w.user)
    return (
      <div className="team-desk">
        <CoachMarket world={w} role={hiring} run={run} close={() => setHiring(null)} />
      </div>
    );
  return (
    <div className="team-desk">
      <PageFrame
        title="Team"
        tabs={
          <Tabs
            label="Team sections"
            value={planView ? 'planning' : section}
            onChange={setSection}
            items={[
              ['roster', 'Roster'],
              ['statistics', 'Stats'],
              ['gameplan', 'Game plan'],
              ...(!w.commissioner ? ([['depth', 'Depth Chart']] as const) : []),
              ['development', 'Development'],
              ['planning', 'Roster plan'],
              ['staff', 'Staff'],
            ]}
          />
        }
      />
      {planView && <RosterPlanNav view={planView} onChange={setSection} draftLabel="NFL draft" />}
      {section === 'depth' && !w.commissioner ? (
        <FootballDepthChart world={w} run={run} busy={busy} readOnly={readOnly} person={person} />
      ) : section === 'gameplan' ? (
        <GamePlan world={w} run={run} disabled={readOnly || busy} />
      ) : section === 'statistics' ? (
        <TeamStatistics
          world={w}
          school={school}
          openPlayer={(id) => {
            const p = all.find((p) => p.id === id);
            if (p) person(p);
          }}
        />
      ) : section === 'staff' ? (
        <StaffDesk
          world={w}
          school={school}
          run={run}
          disabled={readOnly || busy}
          setModal={setModal}
          hire={setHiring}
        />
      ) : section === 'retention' ? (
        <PortalWatch
          world={w}
          school={school}
          run={run}
          disabled={readOnly || busy}
          setModal={setModal}
          person={person}
        />
      ) : section === 'draft' ? (
        <DraftBoard world={w} school={school} />
      ) : (
        <>
          {section === 'development' ? (
            <DevelopmentPanel
              world={w}
              school={school}
              players={all}
              person={person}
              run={run}
              disabled={readOnly || busy || school !== w.user || !!w.commissioner}
            />
          ) : (
            <>
              {section === 'planning' && (
                <Section title="Next season">
                  <Readout>
                    <ReadoutRow
                      label="Current roster"
                      value={all.length + ' of ' + rosterLimitOf(w, school)}
                    />
                    <ReadoutRow label="Eligibility departures" value={departing} />
                    <ReadoutRow label="Signed arrivals" value={incoming} />
                    <ReadoutRow label="Projected next roster" value={total('projected')} />
                  </Readout>
                </Section>
              )}
              {section === 'planning' && school === w.user && (
                <ContractsBoard
                  world={w}
                  run={run}
                  busy={busy}
                  readOnly={readOnly}
                  setModal={setModal}
                />
              )}
              {section === 'planning' ? (
                <>
                  <div className="position-board">
                    {plan.map((d) => (
                      <section
                        className={'position-column ' + (d.shortage ? 'needs-players' : '')}
                        key={d.position}
                        aria-label={d.position + ' roster plan'}
                      >
                        <header>
                          <h2>{d.position}</h2>
                          <span>{`${d.projected} / ${d.target} planned`}</span>
                        </header>
                        <div className="position-outlook">
                          <b>
                            {d.shortage
                              ? d.shortage + ' below depth target'
                              : 'Depth target covered'}
                          </b>
                          <Facts
                            items={[
                              { label: 'Returning', value: d.returning.length },
                              { label: 'Incoming', value: d.incoming.length },
                              { label: 'Departing', value: d.leaving.length },
                            ]}
                          />
                        </div>
                        <div className="position-players">
                          {d.players.map((p) => {
                            const status = E.rosterStatus(w, p);
                            return (
                              <button
                                key={p.id}
                                className={'planning-player ' + (status.leaving ? 'departing' : '')}
                                onClick={() => person(p)}
                              >
                                <RosterPortrait world={w} player={p} size={40} />
                                <div>
                                  <b>{p.name}</b>
                                  <small>{`${E.footballClass(p)} · ${E.formatSize(p)}`}</small>
                                  {(status.leaving ||
                                    status.expiring ||
                                    status.nflRisk ||
                                    status.portal) && (
                                    <small className="risk-label">{status.label}</small>
                                  )}
                                </div>
                                <span>
                                  <Grade letter={E.grade(p.ability)} />
                                  <small>Ability</small>
                                  <Grade letter={E.grade(p.potential)} />
                                  <small>Potential</small>
                                </span>
                              </button>
                            );
                          })}
                          {!d.players.length && <p className="empty-state">No roster players</p>}
                        </div>
                        {d.incoming.length > 0 && (
                          <div className="position-incoming">
                            <h3>Signed arrivals</h3>
                            {d.incoming.map((p) => (
                              <div key={p.id}>
                                <b>{p.name}</b>
                                <Facts
                                  items={[
                                    <span key="stars" className="recruit-stars">
                                      {'★'.repeat(p.stars)}
                                    </span>,
                                    p.origin ? 'Transfer from ' + p.origin : 'High school',
                                    !p.origin && p.state,
                                  ]}
                                />
                                <small>
                                  {`${E.money(p.offers.find((o) => o.school === school)?.amount || 0)}/yr · ${E.yearsLabel(
                                    p.offers.find((o) => o.school === school)?.years ?? 1,
                                  )}`}
                                </small>
                              </div>
                            ))}
                          </div>
                        )}
                        {
                          <button
                            className="small position-recruit"
                            onClick={() => findPlayers(d.position)}
                          >
                            {`Recruit ${d.position}`}
                          </button>
                        }
                      </section>
                    ))}
                  </div>
                </>
              ) : (
                <RosterTable world={w} players={all} person={person} />
              )}
              {section === 'planning' && (
                <div className="action-row roster-actions">
                  <button disabled={readOnly || busy || E.budget(w).spots <= 0} onClick={addWalkon}>
                    Add walk-on <Plus size={15} />
                  </button>
                  {(all.length < 70 || E.depth(w).some((d) => !d.players.length)) && (
                    <button disabled={readOnly || busy} onClick={() => run({ type: 'fillDepth' })}>
                      Fill walk-on depth
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
/** A football roster as a table, the same columns as basketball's: who each player is, no stats.
 * Your Team page and every school's card use it. */
export function RosterTable({
  world: w,
  players,
  person,
}: {
  world: E.World;
  players: E.Player[];
  person: (p: E.Player) => void;
}) {
  const { rows, head } = useSort(players, ROSTER_SORTS, { asc: ['name', 'position'] });
  return (
    <div className="table-wrap dense-table">
      <table>
        <thead>
          <tr>
            {head('Player', 'name')}
            {head('Pos', 'position')}
            {head('Class', 'year')}
            {head('Ht', 'height', 'num col-wide')}
            {head('Wt', 'weight', 'num col-wide')}
            {head('Ability', 'ability', 'num')}
            {head('Potential', 'potential', 'num')}
            {head('Home', 'home', 'col-wide')}
            {head('Contract', 'salary', 'num col-wide')}
            {head('Status', 'status')}
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id}>
              <td>
                <button className="name-link portrait-cell" onClick={() => person(p)}>
                  <RosterPortrait world={w} player={p} size={30} />
                  <span>{p.name}</span>
                </button>
              </td>
              <td>{p.position}</td>
              <td>{E.footballClass(p)}</td>
              <td className="num col-wide">{E.formatHeight(p.height)}</td>
              <td className="num col-wide">{p.weight ?? '—'}</td>
              <td className="num">
                <Grade letter={E.grade(p.ability)} />
              </td>
              <td className="num">
                <Grade letter={E.grade(p.potential)} />
              </td>
              <td className="col-wide">{p.state}</td>
              <ContractCell amount={p.salary} years={p.end - w.year} />
              <td>{p.redshirt ? 'Redshirt' : 'Active'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
const ROSTER_SORTS: Record<string, (p: E.Player) => number | string> = {
  ability: (p) => p.ability,
  potential: (p) => p.potential,
  salary: (p) => p.salary,
  year: (p) => p.year - (p.redshirted && !p.redshirt ? 1 : 0),
  name: (p) => p.name,
  position: (p) => E.POSITIONS.indexOf(p.position),
  height: (p) => p.height ?? 0,
  weight: (p) => p.weight ?? 0,
  home: (p) => p.state,
};
function DevelopmentPanel({
  world: w,
  school,
  players,
  person,
  run,
  disabled,
}: {
  world: E.World;
  school: string;
  players: E.Player[];
  person: (p: E.Player) => void;
  run: (a: E.Action) => Promise<void>;
  disabled: boolean;
}) {
  const s = E.schoolOf(w, school),
    report = w.developmentReport?.school === school ? w.developmentReport : null,
    [mode, setMode] = useState<'outlook' | 'report'>('outlook'),
    ids = new Set(players.map((p) => p.id)),
    rows = (report?.rows.filter((p) => ids.has(p.id)) || []).sort(
      (a, b) => b.after - b.before - (a.after - a.before),
    ),
    outlook = players.map((p) => ({ p, o: E.developmentOutlook(w, p) })),
    done = useSort(rows, {
      name: (r) => r.name,
      pos: (r) => r.position,
      before: (r) => r.before,
      after: (r) => r.after,
      change: (r) => r.after - r.before,
      potential: (r) => r.potential,
    }),
    next = useSort(outlook, {
      name: (r) => r.p.name,
      pos: (r) => r.p.position,
      year: (r) => r.p.year - (r.p.redshirted && !r.p.redshirt ? 1 : 0),
      ability: (r) => r.p.ability,
      potential: (r) => r.p.potential,
      expected: (r) => r.o.max,
      focus: (r) => (r.p.focus === undefined ? '' : E.FOOTBALL_RATING_LABELS[r.p.focus]),
    });
  return (
    <>
      <Section title="Development">
        <Readout>
          <ReadoutRow
            label="Development"
            value={<Grade letter={E.grade(s.attributes.development)} />}
            note={s.coach.name + ', head coach'}
          />
          <ReadoutRow
            label="Facilities"
            value={<Grade letter={E.grade(s.attributes.facilities)} />}
          />
        </Readout>
      </Section>
      <div className="section-heading">
        <h2>
          {mode === 'report' && report ? report.year + ' offseason report' : 'Next-cycle outlook'}
        </h2>
        {report && (
          <Segmented
            label="Development view"
            value={mode as 'outlook' | 'report'}
            onChange={setMode}
            options={[
              ['outlook', 'Outlook'],
              ['report', 'Last cycle'],
            ]}
          />
        )}
      </div>
      {mode === 'report' && report ? (
        <>
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {done.head('Player', 'name')}
                  {done.head('Pos', 'pos')}
                  {done.head('Before', 'before', 'num col-wide')}
                  {done.head('After', 'after', 'num')}
                  {done.head('Change', 'change', 'num')}
                  {done.head('Potential', 'potential', 'num col-wide')}
                  <th className="col-wide">Why</th>
                </tr>
              </thead>
              <tbody>
                {done.rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <button
                        className="name-link"
                        onClick={() => {
                          const p = w.players.find((p) => p.id === r.id);
                          if (p) person(p);
                        }}
                      >
                        {r.name}
                      </button>
                    </td>
                    <td>{r.position}</td>
                    <td className="num col-wide">
                      <Grade letter={E.grade(r.before)} />
                    </td>
                    <td className="num">
                      <Grade letter={E.grade(r.after)} />
                    </td>
                    <td className={'num' + (r.after > r.before ? ' up' : '')}>
                      {`+${r.after - r.before}`}
                    </td>
                    <td className="num col-wide">
                      <Grade letter={E.grade(r.potential)} />
                    </td>
                    <td className="col-wide">
                      {`${r.ageFactor === 1 ? 'Early college year' : 'Later year, half growth'}${r.ceilingLimited ? ' · at his ceiling' : ''}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!rows.length && <p className="empty-state">No retained players match these filters.</p>}
        </>
      ) : (
        <>
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {next.head('Player', 'name')}
                  {next.head('Pos', 'pos')}
                  {next.head('Class', 'year', 'col-wide')}
                  {next.head('Ability', 'ability', 'num')}
                  {next.head('Potential', 'potential', 'num col-wide')}
                  {next.head('Expected', 'expected', 'num col-wide')}
                  {next.head('Focus', 'focus')}
                  <th className="col-wide">Pace</th>
                </tr>
              </thead>
              <tbody>
                {next.rows.map(({ p, o }) => {
                  return (
                    <tr key={p.id}>
                      <td>
                        <button className="name-link" onClick={() => person(p)}>
                          {p.name}
                        </button>
                      </td>
                      <td>{p.position}</td>
                      <td className="col-wide">{E.footballClass(p)}</td>
                      <td className="num">
                        <Grade letter={E.grade(p.ability)} />
                      </td>
                      <td className="num col-wide">
                        <Grade letter={E.grade(p.potential)} />
                      </td>
                      <td className="num up col-wide">
                        {`+${o.min}${o.max !== o.min ? '–' + o.max : ''}`}
                      </td>
                      <td>
                        <Select
                          aria-label={'Training focus for ' + p.name}
                          value={p.focus ?? ''}
                          disabled={disabled || o.leaving}
                          onChange={(e) =>
                            run({
                              type: 'focus',
                              id: p.id,
                              focus: e.target.value === '' ? null : Number(e.target.value),
                            })
                          }
                        >
                          <option value="">Scheme</option>
                          {E.keyRatings(p.position).map((i) => (
                            <option key={i} value={i}>
                              {E.FOOTBALL_RATING_LABELS[i]}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="col-wide">
                        {o.leaving
                          ? 'Departs first'
                          : o.headroom === 0
                            ? 'At his ceiling'
                            : (o.age === 0.5 ? 'Later year' : 'Early year') +
                              ' · Improves ' +
                              E.DEV_LABELS[o.dev]}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

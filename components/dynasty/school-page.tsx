'use client';
// School: program, finances, facilities, the school tree and strategy.
import { PageFrame } from './page-frame';
import { SchoolLogo } from './school-logo';
import { RelationshipsPage } from './relationships';
import { Tabs } from './tabs';
import { SchoolHistory } from './history';
import { ProgramHistory } from './heritage';

import { useState } from 'react';
import { ArrowRight, Settings2, SlidersHorizontal } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';

import { FinancialStructure } from './management-hub';

import { SchedulePayments } from './schedule-payments';
import { TreasuryPanel } from './treasury';
import { DepartmentBudget } from './department-budget';
import { HoopsSchoolPart } from './hoops/program';

import MediaCenter from './media';

import { DecisionPreview, NumericDecision } from './experience';

import './dynasty.css';
import './theme.css';
import { GameRevenuePanel } from './management';

import { SchoolTreePanel, FanSupportPanel } from './school-tree';
import { DepartmentPanel } from './department';

import { TrophyCase } from './showcase';

import { Empty, Facts, AttributeForm, fmt, type Modal } from './app-parts';
import { Readout, ReadoutRow, Section } from './ui';
import { FacilitiesPage } from './facilities';
import { availableScheduleSports, SchoolScheduling } from './school-scheduling';

export function SchoolPage({
  world: w,
  run,
  readOnly,
  busy,
  commissioner,
  setModal,
  initialMode,
  onMembership,
  onVotes,
}: {
  world: E.World;
  run: (a: E.Action) => Promise<void>;
  readOnly: boolean;
  busy: boolean;
  commissioner: boolean;
  setModal: (m: Modal) => void;
  initialMode?: string;
  onMembership: () => void;
  onVotes: () => void;
}) {
  const s = E.schoolOf(w),
    [section, setMode] = useState(initialMode || 'finances'),
    scheduling = availableScheduleSports(w),
    mode = section === 'scheduling' && !scheduling.length ? 'finances' : section,
    b = E.budget(w);
  function numeric(title: string, type: string, value: number, label: string) {
    setModal({
      title,
      body: (
        <NumericDecision
          world={w}
          type={type}
          value={value}
          label={label}
          run={run}
          close={() => setModal(null)}
        />
      ),
    });
  }
  return (
    <>
      <PageFrame
        title={'School'}
        tabs={
          <Tabs
            label="School sections"
            value={mode}
            onChange={setMode}
            items={[
              ['finances', 'Finances'],
              ['tree', 'School tree'],
              ['trophies', 'Trophy case'],
              ['fans', 'Fan support'],
              ['media', 'TV & audiences'],
              ['games', 'Games & rivalries'],
              ...(scheduling.length ? ([['scheduling', 'Scheduling']] as const) : []),
              ['relations', 'Relationships'],
              ['facilities', 'Facilities'],
              ['strategy', 'Sponsorships'],
              ['profile', 'Profile'],
              ['history', 'History & records'],
              ['department', 'All sports'],
            ]}
          />
        }
      />
      {mode === 'scheduling' ? (
        <SchoolScheduling world={w} run={run} busy={busy} readOnly={readOnly} sports={scheduling} />
      ) : mode === 'relations' ? (
        <RelationshipsPage world={w} />
      ) : mode === 'department' ? (
        <DepartmentPanel world={w} run={run} readOnly={readOnly} busy={busy} />
      ) : mode === 'history' ? (
        <>
          <SchoolHistory world={w} school={w.user} />
          <ProgramHistory world={w} school={w.user} />
        </>
      ) : mode === 'trophies' ? (
        <TrophyCase world={w} />
      ) : mode === 'tree' ? (
        <SchoolTreePanel world={w} run={run} readOnly={readOnly} busy={busy} />
      ) : mode === 'fans' ? (
        <>
          <FanSupportPanel world={w} />
          <HoopsSchoolPart
            part="fans"
            world={w}
            run={run}
            busy={busy}
            readOnly={readOnly}
            setModal={setModal}
          />
        </>
      ) : mode === 'finances' ? (
        <>
          <Section title="Funds">
            <Readout>
              <ReadoutRow
                label="School funds"
                value={E.money(s.cash)}
                note="Facilities, school tree, projects"
              />
              <ReadoutRow
                label="Player budget left"
                value={E.money(E.budget(w).available)}
                note="Player pay only"
              />
              <ReadoutRow label="Athletics endowment" value={E.money(s.treasury?.endowment ?? 0)} />
              <ReadoutRow label="Loans owed" value={E.money(E.loanDebt(s))} />
            </Readout>
          </Section>
          <section className="panel">
            <div className="section-heading">
              <h2>Player budget</h2>
              <div className="section-heading-actions">
                <button
                  disabled={readOnly || busy}
                  onClick={() =>
                    numeric(
                      'Allocate player budget',
                      'nil',
                      s.nil,
                      'School revenue sharing a year (cap ' + E.money(E.shareRoom(w, w.user)) + ')',
                    )
                  }
                >
                  Adjust Revenue Sharing <SlidersHorizontal size={16} />
                </button>
              </div>
            </div>
            <div className="table-wrap dense-table">
              {/* fixed order: budget lines in the books order */}
              <table>
                <thead>
                  <tr>
                    <th>Line</th>
                    <th className="num">A year</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Football revenue sharing</td>
                    <td className="num">{E.money(s.nil)}</td>
                  </tr>
                  <tr>
                    <td>Booster collective</td>
                    <td className="num">{E.money(b.limit - s.nil)}</td>
                  </tr>
                  <tr className="subtotal">
                    <th scope="row">Total budget</th>
                    <td className="num">{E.money(b.limit)}</td>
                  </tr>
                  <tr>
                    <td>Returning players</td>
                    <td className="num down">{`−${E.money(b.returning)}`}</td>
                  </tr>
                  <tr>
                    <td>Signed incoming players</td>
                    <td className="num down">{`−${E.money(b.signed)}`}</td>
                  </tr>
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">Open for next season</th>
                    <td className={'num' + (b.available < 0 ? ' down' : '')}>
                      {E.money(b.available)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
          <section className="panel">
            <div className="section-heading">
              <h2>Game day and TV</h2>
            </div>
            <Readout>
              <ReadoutRow label="Average ticket" value={'$' + s.ticket} />
              <ReadoutRow label="Stadium seats" value={fmt(E.venueSeats(s.venue))} />
              <ReadoutRow
                label="TV share"
                value={E.money(E.annualPayout(w, w.user, E.openBooks(w)))}
                note={E.conferenceOf(w, w.user)?.name}
              />
            </Readout>
            <div className="action-row">
              <button onClick={() => setMode('games')}>Game Revenue</button>
              <button onClick={() => setMode('media')}>
                Manage TV <ArrowRight size={15} />
              </button>
              <button
                disabled={readOnly || busy}
                onClick={() =>
                  numeric('Set ticket price', 'ticket', s.ticket, 'Average ticket price ($)')
                }
              >
                Set Ticket Price
              </button>
            </div>
          </section>
          <SchedulePayments world={w} school={w.user} sport="football" />
          <DepartmentBudget
            world={w}
            run={run}
            readOnly={readOnly}
            busy={busy}
            setModal={setModal}
          />
          <TreasuryPanel world={w} run={run} readOnly={readOnly} busy={busy} />
          <FinancialStructure world={w} />
          <section className="panel">
            <div className="section-heading">
              <h2>School ledger</h2>
              <span className="muted">Season income and costs settle after the playoff</span>
            </div>
            {s.ledger.length ? (
              <div className="table-wrap dense-table">
                {/* fixed order: a ledger by date */}
                <table>
                  <thead>
                    <tr>
                      <th>Year</th>
                      <th>Transaction</th>
                      <th className="num">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.ledger.map((l, i) => (
                      <tr key={i}>
                        <td>{l.year}</td>
                        <td>{l.label}</td>
                        <td className={'num' + (l.amount >= 0 ? ' up' : ' down')}>
                          {`${l.amount >= 0 ? '+' : ''}${E.money(l.amount)}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty>No ledger entries yet.</Empty>
            )}
          </section>
        </>
      ) : mode === 'media' ? (
        <MediaCenter
          world={w}
          run={run}
          readOnly={readOnly}
          busy={busy}
          setModal={setModal}
          commissioner={commissioner}
          onMembership={onMembership}
          onVotes={onVotes}
        />
      ) : mode === 'games' ? (
        <GameRevenuePanel world={w} run={run} readOnly={readOnly} busy={busy} />
      ) : mode === 'facilities' ? (
        <FacilitiesPage world={w} run={run} readOnly={readOnly} busy={busy} />
      ) : mode === 'strategy' ? (
        <StrategyPage world={w} run={run} readOnly={readOnly} busy={busy} setModal={setModal} />
      ) : (
        <>
          <section className="panel">
            <div className="section-heading">
              <div className="school-heading">
                <SchoolLogo name={w.user} size={60} />
                <div>
                  <h2>{w.user}</h2>
                  <p>{`${E.schoolFact(w.user).city}, ${E.schoolFact(w.user).state}`}</p>
                </div>
              </div>
              {!readOnly && !w.league && !!w.commissioner && (
                <button
                  onClick={() =>
                    setModal({
                      title: 'Edit ' + w.user + ' attributes',
                      body: (
                        <AttributeForm
                          world={w}
                          name={w.user}
                          onSave={(attributes) => {
                            run({ type: 'attributes', school: w.user, attributes });
                            setModal(null);
                          }}
                        />
                      ),
                    })
                  }
                >
                  Edit attributes <Settings2 size={16} />
                </button>
              )}
            </div>
            <div className="attribute-grid">
              {Object.entries(s.attributes).map(([k, v]) => (
                <div key={k}>
                  <span>
                    {(
                      {
                        recentSuccess: 'Recent success',
                        academics: 'Academics',
                        tradition: 'Program history',
                      } as Record<string, string>
                    )[k] || k}
                  </span>
                  <strong>{`${E.grade(v)} `}</strong>
                </div>
              ))}
            </div>
          </section>
          <Section title="School reference data">
            <Facts name={w.user} />
          </Section>
        </>
      )}
    </>
  );
}

export function StrategyPage({
  world: w,
  run,
  readOnly,
  busy,
  setModal,
}: {
  world: E.World;
  run: (a: E.Action) => Promise<void>;
  readOnly: boolean;
  busy: boolean;
  setModal: (m: Modal) => void;
}) {
  const s = E.schoolOf(w);
  return (
    <>
      <section className="panel">
        <h2>School sponsorship</h2>
        <p>
          {s.sponsor && s.sponsor.end > w.year
            ? E.money(s.sponsor.annual) + ' annually through ' + s.sponsor.end
            : 'Choose recurring school sponsorship revenue.'}
        </p>
        {[1, 3, 5].map((years) => (
          <div className="offer-row" key={years}>
            <div>
              <b>{`${years}-year agreement`}</b>
              <p>
                {`${E.money((years === 1 ? 6000 : years === 3 ? 9000 : 11000) * s.attributes.appeal)} / year`}
              </p>
            </div>
            <button
              disabled={readOnly || busy || (!!s.sponsor && s.sponsor.end > w.year)}
              onClick={() =>
                setModal({
                  title: 'Accept sponsorship?',
                  body: (
                    <>
                      <DecisionPreview world={w} action={{ type: 'sponsor', years }} />
                      <button
                        className="primary"
                        onClick={() => {
                          run({ type: 'sponsor', years });
                          setModal(null);
                        }}
                      >
                        Sign agreement
                      </button>
                    </>
                  ),
                })
              }
            >
              Select
            </button>
          </div>
        ))}
      </section>
    </>
  );
}

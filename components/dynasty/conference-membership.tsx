'use client';
import { SchoolCell, useSort } from './dense-table';
import { SchoolLogo, SchoolName } from './school-logo';
import { useState } from 'react';
import { ArrowRight, Mail, Settings2 } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import type { ConferencePolicy } from '../../lib/dynasty/conferences';
import * as C from '../../lib/dynasty/conferences';
import { DecisionPreview } from './experience';
import { BallotButton } from './ballot';
import { Chip, Section, Select, Readout, ReadoutRow, Facts, Field, StatusFlag } from './ui';
type Props = {
  world: E.World;
  run: (a: E.Action) => Promise<void>;
  readOnly: boolean;
  busy: boolean;
  commissioner: boolean;
  setModal: (m: { title: string; body: React.ReactNode } | null) => void;
};
const open = (r: NonNullable<E.World['membership']>['responses'][number]) =>
  ['invited', 'approved'].includes(r.status);
const statuses = {
  invited: 'Invitation',
  applied: 'Application waiting',
  approved: 'Application approved',
  rejected: 'Application declined',
  declined: 'Offer declined',
  accepted: 'Membership accepted',
  expired: 'Offer closed',
};
export function ConferencePolicyFields({
  conference: c,
  value: p,
  onChange: setP,
}: {
  conference: E.Conference;
  value: ConferencePolicy;
  onChange: (p: ConferencePolicy) => void;
}) {
  return (
    <>
      <label>
        Conference strategy
        <Select
          aria-label="Conference strategy"
          value={p.strategy}
          onChange={(e) => setP({ ...p, strategy: e.target.value as ConferencePolicy['strategy'] })}
        >
          {Object.entries(E.STRATEGIES).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </Select>
      </label>
      <div className="field-row">
        <Field label="Target membership">
          <input
            aria-label="Target membership"
            type="number"
            min={Math.min(24, Math.max(6, c.teams.length))}
            max={24}
            value={p.target}
            onChange={(e) => setP({ ...p, target: Number(e.target.value) })}
          />
        </Field>
        <Field label="Entries per offseason">
          <input
            aria-label="Entries per offseason"
            type="number"
            min={1}
            max={4}
            value={p.entries}
            onChange={(e) => setP({ ...p, entries: Number(e.target.value) })}
          />
        </Field>
      </div>
      <label>
        Maximum incumbent TV dilution (%)
        <input
          aria-label="Maximum TV dilution"
          type="number"
          min={0}
          max={10}
          step={0.5}
          value={p.dilution * 100}
          onChange={(e) => setP({ ...p, dilution: Number(e.target.value) / 100 })}
        />
      </label>
    </>
  );
}
export function ConferencePolicyForm({
  world: w,
  conference: c,
  save,
}: {
  world: E.World;
  conference: E.Conference;
  save: (p: ConferencePolicy) => Promise<void>;
}) {
  const [p, setP] = useState(E.conferencePolicy(w, c)),
    [saving, setSaving] = useState(false);
  async function submit() {
    setSaving(true);
    try {
      await save(p);
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <ConferencePolicyFields conference={c} value={p} onChange={setP} />
      <BallotButton
        world={w}
        action={{ type: 'conferencePolicy', conference: c.id, policy: p }}
        label="Save Conference Strategy"
        disabled={saving}
        onClick={() => void submit()}
      />
    </form>
  );
}
export default function ConferenceMembership({
  world: w,
  run,
  readOnly,
  busy,
  commissioner,
  setModal,
}: Props) {
  const mine = w.membership?.responses.filter((r) => r.school === w.user) || [],
    invitations = mine.filter((r) => r.year === w.year && open(r)),
    [selected, setSelected] = useState(invitations[0]?.to || E.conferenceOf(w, w.user)!.id),
    [allHistory, setAllHistory] = useState(false),
    c = w.conferences.find((c) => c.id === selected) || E.conferenceOf(w, w.user)!,
    own = c.teams.includes(w.user),
    p = E.conferencePolicy(w, c),
    assessment = own ? null : E.applicationAssessment(w, w.user, c),
    agenda = E.conferenceAgenda(w, c),
    response = mine.find((r) => r.year === w.year && r.to === c.id),
    canEdit = !readOnly && !busy,
    window = w.phase === 'review',
    // the engine's own reason when offers can't move: outside the offseason window
    closed = C.windowBlock(w),
    history = (allHistory ? w.membership?.responses || [] : mine).slice().reverse().slice(0, 60),
    accepted =
      w.membership?.responses.filter(
        (r) => r.year === w.year && r.to === c.id && r.status === 'accepted',
      ).length || 0;
  const name = (id: string) => w.conferences.find((c) => c.id === id)?.name || id;
  function accept() {
    if (!response) return;
    const action = { type: 'acceptConference', id: response.id },
      preview = E.previewDecision(w, action);
    setModal({
      title: 'Join ' + c.name + '?',
      body: (
        <>
          <DecisionPreview report={preview} />
          <button
            className="primary"
            disabled={!preview.canConfirm || !canEdit}
            onClick={async () => {
              await run(action);
              setModal(null);
            }}
          >
            Accept membership <ArrowRight size={16} />
          </button>
        </>
      ),
    });
  }
  function apply() {
    const action = { type: 'requestConference', conference: c.id };
    setModal({
      title: 'Apply to ' + c.name + '?',
      body: (
        <>
          <DecisionPreview world={w} action={action} />
          {closed && <StatusFlag>{closed}</StatusFlag>}
          <button
            className="primary"
            disabled={!canEdit || !!closed}
            onClick={async () => {
              await run(action);
              setModal(null);
            }}
          >
            Submit application
          </button>
        </>
      ),
    });
  }
  function focus(id: string) {
    setSelected(id);
    document
      .getElementById('membership-conference')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  return (
    <div className="conference-membership">
      <p className="muted membership-window">
        {window
          ? 'Offseason window · decisions close when you advance'
          : 'Scout your options · membership decisions open in offseason review'}
      </p>
      {invitations.length > 0 && (
        <section className="membership-inbox" aria-label="Conference invitations">
          <h3>
            <Mail size={18} /> Your membership offers
          </h3>
          {invitations.map((r) => (
            <article className="membership-offer" key={r.id}>
              <div>
                <b>{name(r.to)}</b>
                <Facts
                  items={[
                    statuses[r.status],
                    { label: 'Fit', value: r.grade },
                    { label: 'Expires', value: w.year + 1 },
                  ]}
                />
              </div>
              <button onClick={() => focus(r.to)}>
                Review offer <ArrowRight size={15} />
              </button>
            </article>
          ))}
        </section>
      )}
      <section className="panel" id="membership-conference">
        <div className="section-heading">
          <label className="membership-selector">
            Conference
            <Select
              aria-label="Membership conference"
              value={c.id}
              onChange={(e) => setSelected(e.target.value)}
            >
              {w.conferences.map((c) => (
                <option key={c.id} value={c.id}>
                  {`${c.name}${c.teams.includes(w.user) ? ' · Your conference' : ''}`}
                </option>
              ))}
            </Select>
          </label>
          {commissioner && (
            <button
              aria-label="Edit conference strategy"
              disabled={!canEdit}
              onClick={() =>
                setModal({
                  title: c.name + ' strategy',
                  body: (
                    <ConferencePolicyForm
                      world={w}
                      conference={c}
                      save={async (policy) => {
                        await run({ type: 'conferencePolicy', conference: c.id, policy });
                        setModal(null);
                      }}
                    />
                  ),
                })
              }
            >
              <Settings2 size={18} />
            </button>
          )}
        </div>
        <div className="membership-strategy">
          <strong>{E.STRATEGIES[p.strategy]}</strong>
          <span>{`${c.teams.length} / ${p.target} target members`}</span>
          <span>{`${Math.max(0, p.entries - accepted)} entry places remaining this offseason`}</span>
        </div>
        <p className="fine-print">
          {`${
            p.dilution === 0
              ? 'Protects every incumbent’s projected TV payout'
              : 'Allows up to ' +
                (p.dilution * 100).toFixed(1) +
                '% dilution of any incumbent’s projected TV payout'
          } · ${
            c.tv && c.tv.end <= w.year + 1
              ? 'TV renewal approaching'
              : 'Current TV agreement continues'
          }`}
        </p>
        {own && response?.status === 'accepted' && (
          <div className="membership-response is-open" role="status">
            <b>{`Membership accepted · ${c.name}`}</b>
            <p>{`${w.user} will play in this conference’s next generated schedule.`}</p>
          </div>
        )}
        {assessment && (
          <>
            <div className="section-heading">
              <h3>{`${w.user} → ${c.name}`}</h3>
              <span className="membership-grade">{`Fit ${assessment.grade}`}</span>
            </div>
            <p className={!assessment.eligible ? 'loss' : ''}>{assessment.reason}</p>
            <div className="membership-factors">
              {assessment.rows.map((r) => (
                <div key={r.label}>
                  <div>
                    <b>{r.label}</b>
                    <small>{r.detail}</small>
                  </div>
                  <strong>{E.grade(r.score)}</strong>
                </div>
              ))}
            </div>
            <p className="fine-print">
              {!assessment.eligible
                ? 'Outside current membership requirements'
                : assessment.rank <= 3
                  ? 'A leading candidate'
                  : 'Behind ' + (assessment.rank - 1) + ' shortlisted candidates'}
            </p>
            <Readout>
              <ReadoutRow
                label="Your projected annual TV"
                value={E.money(assessment.preview.after)}
                note={
                  <>
                    {`${assessment.preview.gain >= 0 ? '+' : ''}${E.money(assessment.preview.gain)} vs staying`}
                  </>
                }
              />
              <ReadoutRow
                label="One-time exit settlement"
                value={E.money(assessment.preview.exitFee)}
                note={
                  assessment.affordable
                    ? 'Covered by current funds'
                    : 'Exceeds current school funds'
                }
              />
            </Readout>
            {response && (
              <div
                className={'membership-response ' + (open(response) ? 'is-open' : '')}
                role="status"
              >
                <b>{statuses[response.status]}</b>
                <p>{response.reason}</p>
                {open(response) && window && (
                  <div className="action-row">
                    <button
                      className="primary"
                      disabled={!canEdit || !assessment.eligible || !assessment.affordable}
                      onClick={accept}
                    >
                      Review & accept
                    </button>
                    <button
                      disabled={!canEdit}
                      onClick={() =>
                        setModal({
                          title: 'Decline ' + c.name + '?',
                          body: (
                            <>
                              <p>This offer will close for the current offseason.</p>
                              <button
                                disabled={!canEdit}
                                onClick={async () => {
                                  await run({ type: 'declineConference', id: response.id });
                                  setModal(null);
                                }}
                              >
                                Decline offer
                              </button>
                            </>
                          ),
                        })
                      }
                    >
                      Decline
                    </button>
                  </div>
                )}
              </div>
            )}
            {!response && (
              <div className="action-row">
                {closed && <StatusFlag>{closed}</StatusFlag>}
                <button className="primary" disabled={!canEdit || !!closed} onClick={apply}>
                  Apply for membership <ArrowRight size={16} />
                </button>
              </div>
            )}
            <h3>Financial impact</h3>
            <DecisionPreview
              world={w}
              action={{
                type: response && open(response) ? 'acceptConference' : 'requestConference',
                conference: c.id,
                id: response?.id,
              }}
            />
            {[
              ['Destination members', assessment.preview.to.rows],
              ['Remaining source members', assessment.preview.from.rows],
            ].map(([title, rows]) => (
              <div key={title as string}>
                <h4>{title as string}</h4>
                <PayoutTable rows={rows as typeof assessment.preview.to.rows} />
              </div>
            ))}
          </>
        )}
        <h3>
          {`Expansion shortlist · ${agenda.length} ${agenda.length === 1 ? 'candidate' : 'candidates'}`}
        </h3>
        {agenda.length ? (
          <div className="membership-candidates">
            {agenda.map((a) => (
              <div key={a.name}>
                <SchoolLogo name={a.name} size={32} />
                <div>
                  <b>{a.name}</b>
                  <Facts
                    items={[
                      a.active ? 'Expansion interest' : 'Monitoring for a future window',
                      ...a.positive,
                    ]}
                  />
                </div>
                <strong>{a.grade}</strong>
              </div>
            ))}
          </div>
        ) : (
          <p className="empty-state">No qualifying expansion candidates.</p>
        )}
      </section>
      <Section
        title="Membership decisions & moves"
        actions={
          <Chip checked={allHistory} onChange={setAllHistory}>
            All schools
          </Chip>
        }
      >
        {history.length ? (
          history.map((r) => (
            <article className="membership-history" key={r.id}>
              <div>
                <b>
                  <SchoolName name={r.school} />
                  {` → ${name(r.to)}`}
                </b>
                <small>{`${r.year} offseason · ${statuses[r.status]}`}</small>
              </div>
              <p>{r.reason}</p>
            </article>
          ))
        ) : (
          <p className="empty-state">No membership decisions yet.</p>
        )}
      </Section>
    </div>
  );
}

/** Each school's TV money before and after a move; every column sorts. */
export function PayoutTable({
  rows,
}: {
  rows: { name: string; before: number; after: number; change: number }[];
}) {
  const sorted = useSort(rows, {
    name: (r) => r.name,
    before: (r) => r.before,
    after: (r) => r.after,
    change: (r) => r.change,
  });
  return (
    <div className="table-wrap dense-table">
      <table>
        <thead>
          <tr>
            {sorted.head('School', 'name')}
            {sorted.head('Before', 'before', 'num')}
            {sorted.head('After', 'after', 'num')}
            {sorted.head('Change', 'change', 'num')}
          </tr>
        </thead>
        <tbody>
          {sorted.rows.map((r) => (
            <tr key={r.name}>
              <td>
                <SchoolCell name={r.name} />
              </td>
              <td className="num">{E.money(r.before)}</td>
              <td className="num">{E.money(r.after)}</td>
              <td className={'num' + (r.change < 0 ? ' down' : r.change > 0 ? ' up' : '')}>
                {`${r.change >= 0 ? '+' : ''}${E.money(r.change)}`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

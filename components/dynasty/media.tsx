'use client';
import { SchoolCell, useSort } from './dense-table';
import { Grade } from './app-parts';
import { PayoutTable } from './conference-membership';
import { SchoolName } from './school-logo';
import { SchoolField } from './school-picker';
import { useId, useMemo, useState } from 'react';
import { Settings2, ArrowRight } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import * as CV from '../../lib/dynasty/conference-votes';
import * as O from '../../lib/dynasty/office';
import { DecisionPreview } from './experience';
import { Tabs } from './tabs';
import { BallotButton } from './ballot';
import { Section, Select, Readout, ReadoutRow, Facts, Field, PanelActions } from './ui';
import type { PayoutWeights } from '../../lib/dynasty/media';
import * as TV from '../../lib/dynasty/media';
import { HOOPS_SPORTS } from '../../lib/dynasty/hoops/types';
import * as CAL from '../../lib/dynasty/calendar';
type Run = (a: E.Action) => Promise<void>;
type Modal = { title: string; body: React.ReactNode } | null;
type Props = {
  world: E.World;
  run: Run;
  readOnly: boolean;
  busy: boolean;
  setModal: (m: Modal) => void;
  commissioner?: boolean;
  initialConference?: string;
  onMembership?: () => void;
  /** Opens the athletic director's Votes tab, where a TV deal before the members is cast. */
  onVotes?: () => void;
};
const partners = {
  broadcast: 'National broadcast',
  cable: 'Cable + streaming',
  digital: 'Digital-first',
};
const sourcePopulation = (name: string) =>
  (E.MEDIA_BASELINE.schools as Record<string, { marketPopulation: number }>)[name]
    ?.marketPopulation;
const number = (n: number) => Math.round(n).toLocaleString();
export function Rules({
  world: w,
  conference: c,
  save,
  disabled = false,
}: {
  world: E.World;
  conference: E.Conference;
  save: (weights: PayoutWeights, expansion: string, factor: number) => void;
  disabled?: boolean;
}) {
  const t = c.tv!,
    [weights, setWeights] = useState(t.weights),
    [expansion, setExpansion] = useState(t.expansion),
    [factor, setFactor] = useState(t.expansionFactor * 100),
    sum = weights.equal + weights.audience + weights.performance,
    id = useId();
  return (
    <form
      id={id}
      onSubmit={(e) => {
        e.preventDefault();
        save(weights, expansion, factor / 100);
      }}
    >
      <div className="field-row">
        <label className="field">
          Payout model
          <Select
            aria-label="TV payout model"
            defaultValue="custom"
            onChange={(e) => {
              const choices: Record<string, PayoutWeights> = {
                equal: { equal: 100, audience: 0, performance: 0 },
                performance: { equal: 70, audience: 0, performance: 30 },
                audience: { equal: 70, audience: 30, performance: 0 },
                blended: { equal: 60, audience: 25, performance: 15 },
              };
              if (choices[e.target.value]) setWeights(choices[e.target.value]);
            }}
          >
            <option value="equal">Equal shares</option>
            <option value="performance">Performance-based</option>
            <option value="audience">Viewership-based</option>
            <option value="blended">Blended</option>
            <option value="custom">Custom</option>
          </Select>
        </label>
        <label className="field">
          Membership clause
          <Select
            aria-label="TV expansion clause"
            value={expansion}
            onChange={(e) => setExpansion(e.target.value as 'fixed' | 'value')}
          >
            <option value="fixed">Fixed pool · new members share it</option>
            <option value="value">Value adjustment on entry / departure</option>
          </Select>
        </label>
        {expansion === 'value' && (
          <label className="field">
            Share of changed package value recognized (%)
            <input
              aria-label="TV expansion value percent"
              type="number"
              min={0}
              max={100}
              value={factor}
              onChange={(e) => setFactor(Number(e.target.value))}
            />
          </label>
        )}
      </div>
      <div className="field-row">
        {(['equal', 'audience', 'performance'] as const).map((k) => (
          <Field
            key={k}
            label={
              (k === 'equal' ? 'Equal share' : k === 'audience' ? 'Audience' : 'Results') + ' (%)'
            }
          >
            <input
              aria-label={k + ' payout percent'}
              type="number"
              min={0}
              max={100}
              value={weights[k]}
              onChange={(e) => setWeights({ ...weights, [k]: Number(e.target.value) })}
            />
          </Field>
        ))}
      </div>
      <Facts
        items={[
          {
            label: 'Pool split',
            value: <span className={Math.abs(sum - 100) > 0.00001 ? 'loss' : ''}>{`${sum}%`}</span>,
          },
          { label: 'Needed', value: '100%' },
        ]}
      />
      <DecisionPreview world={w} action={{ type: 'mediaRules', conference: c.id, weights }} />
      <PanelActions>
        <BallotButton
          world={w}
          action={{
            type: 'mediaRules',
            conference: c.id,
            weights,
            expansion,
            factor: factor / 100,
          }}
          label="Apply Payout Rules"
          disabled={disabled || Math.abs(sum - 100) > 0.00001}
          onClick={() => save(weights, expansion, factor / 100)}
        />
      </PanelActions>
    </form>
  );
}
function AudienceEditor({
  world: w,
  name,
  save,
}: {
  world: E.World;
  name: string;
  save: (v: Record<string, unknown>) => void;
}) {
  const a = E.audience(w, name),
    grades = E.audienceGrades(w, name);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(Object.fromEntries(new FormData(e.currentTarget).entries()));
      }}
    >
      <div className="field-row">
        {Object.entries(grades).map(([k, v]) => (
          <Field
            key={k}
            label={
              (
                {
                  marketReach: 'Market reach',
                  fanSupport: 'Fan support',
                  nationalAppeal: 'National appeal',
                  growthPotential: 'Growth potential',
                } as Record<string, string>
              )[k]
            }
          >
            <Select name={k} defaultValue={v}>
              {E.GRADE_OPTIONS.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </Select>
          </Field>
        ))}
      </div>
      <label>
        Reachable metro population
        <input name="population" type="number" min={1} max={50000000} defaultValue={a.population} />
      </label>
      <label>
        Alumni estimate
        <input name="alumni" type="number" min={1} max={10000000} defaultValue={a.alumni} />
      </label>
      <label>
        Standard-window audience estimate
        <input
          name="baseViewers"
          type="number"
          min={1}
          max={15000000}
          defaultValue={a.baseViewers}
        />
      </label>
      <button className="primary">Save audience profile</button>
    </form>
  );
}
export default function MediaCenter({
  world: w,
  run,
  readOnly,
  busy,
  setModal,
  commissioner = false,
  initialConference,
  onMembership,
  onVotes,
}: Props) {
  const [conference, setConference] = useState(initialConference || E.conferenceOf(w, w.user)!.id),
    [view, setView] = useState('deal'),
    [school, setSchool] = useState(w.user),
    [partner, setPartner] = useState<'broadcast' | 'cable' | 'digital'>(() => {
      const c = w.conferences.find((c) => c.id === initialConference) || E.conferenceOf(w, w.user),
        b = c && CV.openTvBallot(w, c);
      return (b?.deal?.partner as 'broadcast' | 'cable' | 'digital' | undefined) ?? 'cable';
    }),
    [target, setTarget] = useState(w.conferences.find((c) => !c.teams.includes(w.user))?.id || ''),
    [week, setWeek] = useState('');
  const c = w.conferences.find((c) => c.id === conference) || E.conferenceOf(w, w.user)!,
    t = c.tv!,
    payouts = E.contractPayouts(w, c),
    profileSchool = c.teams.includes(school) ? school : c.teams[0] || w.user,
    a = E.audience(w, profileSchool),
    grades = E.audienceGrades(w, profileSchool),
    inventory = useMemo(() => E.mediaInventory(w), [w]),
    movingSchool = school || w.user,
    to = w.conferences.find((c) => c.id === target && !c.teams.includes(movingSchool)),
    preview = to ? E.joinPreview(w, movingSchool, to) : null,
    canEdit = !readOnly && !busy,
    mine = c.teams.includes(w.user) && !w.commissioner,
    // an athletic director puts TV choices to the conference's vote, with Conference agenda
    agenda =
      mine &&
      CV.setsAgenda(w, w.user, 'football') &&
      !CV.openBallots(w).some((b) => b.by === w.user),
    // the deal already before the members, cast on the Votes tab
    tvBallot = mine ? CV.openTvBallot(w, c) : undefined,
    // the offer before the members shows the terms they vote on, which is what signs
    proposals = E.mediaProposals(w, c)
      .filter((p) => p.partner === partner)
      .map((p) =>
        tvBallot?.deal && tvBallot.deal.years === p.years && tvBallot.deal.partner === p.partner
          ? tvBallot.deal
          : p,
      ),
    // an offer goes to the vote only in the current deal's last season
    proposable = agenda && !tvBallot && t.end <= w.year + 1;
  function openRules() {
    setModal({
      title: c.name + ' · TV & payout settings',
      body: (
        <Rules
          world={w}
          conference={c}
          save={(weights, expansion, factor) => {
            run(
              commissioner
                ? { type: 'mediaRules', conference: c.id, weights, expansion, factor }
                : { type: 'confPropose', kind: 'payout', weights, expansion, factor },
            );
            setModal(null);
          }}
        />
      ),
    });
  }
  const rows = c.teams
      .map((name) => ({ name, payout: payouts[name] || 0, a: E.audience(w, name) }))
      .sort((a, b) => b.payout - a.payout),
    shares = useSort(rows, {
      name: (r) => r.name,
      payout: (r) => r.payout,
      share: (r) => r.payout,
    }),
    reach = useSort(rows, {
      name: (r) => r.name,
      market: (r) => r.a.population,
      alumni: (r) => r.a.alumni,
      viewers: (r) => r.a.sampleAverage || 0,
      appeal: (r) => r.a.nationalAppeal,
    });
  return (
    <div className="media-center">
      {/* the page and its tab already name the section, so the controls lead */}
      <div className="tv-controls">
        <Select
          aria-label="TV conference"
          value={c.id}
          onChange={(e) => {
            setConference(e.target.value);
          }}
        >
          {w.conferences
            .filter((c) => c.teams.length)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </Select>
        {(commissioner || agenda) && (
          <button aria-label="TV and payout settings" disabled={!canEdit} onClick={openRules}>
            <Settings2 size={17} />
          </button>
        )}
      </div>
      <Tabs
        level={2}
        label="TV section"
        value={view}
        onChange={setView}
        items={[
          ['deal', 'Deal & payouts'],
          ['audience', 'School audiences'],
          ['games', 'Game audiences'],
          ['moves', 'Conference move impact'],
        ]}
      />
      {view === 'deal' && (
        <>
          <Section title="Current deal">
            <Readout>
              <ReadoutRow
                label="Annual conference pool"
                value={E.money(t.annual)}
                note={partners[t.partner]}
              />
              <ReadoutRow label="Runs through" value={t.end > w.year ? t.end : 'Renewal open'} />
              <ReadoutRow
                label="Pool since signing"
                value={
                  <Facts
                    items={TV.poolParts(t).map((p, i) => ({
                      label: p.label,
                      value: (i && p.amount > 0 ? '+' : '') + E.money(p.amount),
                    }))}
                  />
                }
              />
              <ReadoutRow
                label={mine ? 'Your projected share' : 'Average member share'}
                value={E.money(mine ? payouts[w.user] || 0 : O.perMember(c))}
              />
              <ReadoutRow
                label="Payout split"
                value={
                  <Facts
                    items={[
                      { label: 'Equal', value: t.weights.equal + '%' },
                      { label: 'Audience', value: t.weights.audience + '%' },
                      { label: 'Results', value: t.weights.performance + '%' },
                    ]}
                  />
                }
              />
              <ReadoutRow
                label="Membership changes"
                value={
                  t.expansion === 'fixed'
                    ? 'Fixed pool'
                    : Math.round(t.expansionFactor * 100) + '% value adjustment'
                }
              />
              <ReadoutRow label="Conference reserves" value={E.money(c.treasury || 0)} />
              {hoopsLeagues(w, c.id) && (
                <ReadoutRow label="Also covers" value={hoopsLeagues(w, c.id)} />
              )}
            </Readout>
          </Section>
          {/* A commissioner negotiates in the TV market panel instead. */}
          {!c.office && (
            <Section title={t.end <= w.year ? 'TV offers' : 'Future TV offers'}>
              {t.end > w.year && (
                <Readout>
                  <ReadoutRow label="Signable after" value={t.end} />
                </Readout>
              )}
              <Field label="Package">
                <Select
                  aria-label="TV partner"
                  value={partner}
                  onChange={(e) => setPartner(e.target.value as typeof partner)}
                >
                  {Object.entries(partners).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              {proposals.map((p) => (
                <div className="offer-row" key={p.years}>
                  <div>
                    <b>{E.yearsLabel(p.years)}</b>
                    <Facts
                      items={[
                        { label: 'A year', value: E.money(p.annual) },
                        {
                          label: mine ? 'Your share' : 'Average share',
                          value: E.money(
                            (mine && E.proposalPayout(w, c, p.annual, p.reach)[w.user]) ||
                              O.perMember(c, p.annual),
                          ),
                        },
                        {
                          label: 'Reach',
                          value: p.reach > 1 ? 'Wider' : p.reach < 1 ? 'Narrower' : 'Standard',
                        },
                      ]}
                    />
                  </div>
                  {!commissioner ? (
                    tvBallot ? (
                      tvBallot.deal === p &&
                      onVotes && (
                        <button className="primary" onClick={onVotes}>
                          {tvBallot.votes[w.user] === undefined && tvBallot.by !== w.user
                            ? 'Cast Your Vote'
                            : 'See the Vote'}
                        </button>
                      )
                    ) : (
                      proposable && (
                        <button
                          disabled={!canEdit}
                          onClick={() =>
                            run({
                              type: 'confPropose',
                              kind: 'tv',
                              years: p.years,
                              partner: p.partner,
                            })
                          }
                        >
                          Send to Vote
                        </button>
                      )
                    )
                  ) : (
                    <button
                      disabled={!canEdit || t.end > w.year}
                      onClick={() =>
                        setModal({
                          title: 'Sign ' + p.years + '-year TV deal?',
                          body: (
                            <>
                              <DecisionPreview
                                world={w}
                                action={{
                                  type: 'media',
                                  conference: c.id,
                                  years: p.years,
                                  partner: p.partner,
                                }}
                              />
                              <BallotButton
                                world={w}
                                action={{
                                  type: 'media',
                                  conference: c.id,
                                  years: p.years,
                                  partner: p.partner,
                                }}
                                label="Sign Agreement"
                                onClick={() => {
                                  run({
                                    type: 'media',
                                    conference: c.id,
                                    years: p.years,
                                    partner: p.partner,
                                  });
                                  setModal(null);
                                }}
                              />
                            </>
                          ),
                        })
                      }
                    >
                      Select
                    </button>
                  )}
                </div>
              ))}
            </Section>
          )}
          <Section
            title="Member distributions"
            actions={
              <button className="small" onClick={() => setView('moves')}>
                Explore a Move
              </button>
            }
          >
            {!!O.officeShare(c) && (
              <Readout>
                <ReadoutRow label="Member pool" value={E.money(O.memberPool(c))} />
                <ReadoutRow
                  label="Office keeps"
                  value={E.money(O.officeShare(c))}
                  note={Math.round(c.office!.cut * 100) + '%'}
                />
              </Readout>
            )}
            <div className="table-wrap dense-table">
              <table>
                <thead>
                  <tr>
                    {shares.head('School', 'name')}
                    {shares.head('Annual TV share', 'payout', 'num')}
                    {shares.head(
                      O.officeShare(c) ? 'Share of member pool' : 'Share of pool',
                      'share',
                      'num',
                    )}
                  </tr>
                </thead>
                <tbody>
                  {shares.rows.map((r) => (
                    <tr key={r.name}>
                      <td>
                        <button
                          className="name-link"
                          onClick={() => {
                            setSchool(r.name);
                            setView('audience');
                          }}
                        >
                          <SchoolCell name={r.name} />
                        </button>
                      </td>
                      <td className="num">{E.money(r.payout)}</td>
                      <td className="num">
                        {`${((r.payout / Math.max(1, O.memberPool(c))) * 100).toFixed(1)}%`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        </>
      )}
      {view === 'audience' && (
        <>
          <section className="panel tv-profile" id="tv-school-profile">
            <div className="section-heading">
              <SchoolField
                label="Audience school"
                value={profileSchool}
                schools={c.teams}
                onChange={setSchool}
              />
              {(commissioner || (profileSchool === w.user && !w.commissioner)) && (
                <button
                  disabled={!canEdit}
                  onClick={() =>
                    setModal({
                      title: profileSchool + ' · audience profile',
                      body: (
                        <AudienceEditor
                          world={w}
                          name={profileSchool}
                          save={(values) => {
                            run({ type: 'audience', school: profileSchool, values });
                            setModal(null);
                          }}
                        />
                      ),
                    })
                  }
                >
                  Edit
                </button>
              )}
            </div>
            <div className="attribute-grid">
              {Object.entries(grades).map(([k, g]) => (
                <div key={k}>
                  <span>
                    {
                      (
                        {
                          marketReach: 'Market reach',
                          fanSupport: 'Fan support',
                          nationalAppeal: 'National appeal',
                          growthPotential: 'Growth potential',
                        } as Record<string, string>
                      )[k]
                    }
                  </span>
                  <strong>{g}</strong>
                </div>
              ))}
            </div>
            <Readout>
              <ReadoutRow label="Market" value={a.market} />
              <ReadoutRow
                label={
                  a.population === sourcePopulation(profileSchool)
                    ? 'Metro residents'
                    : 'Reachable residents'
                }
                value={number(a.population)}
              />
              <ReadoutRow label="Current alumni" value={number(a.alumni)} />
            </Readout>
          </section>
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {reach.head('School', 'name')}
                  {reach.head('Metro population', 'market', 'num')}
                  {reach.head('Alumni estimate', 'alumni', 'num col-wide')}
                  {reach.head('2024 TV sample avg.', 'viewers', 'num col-wide')}
                  {reach.head('National appeal', 'appeal')}
                </tr>
              </thead>
              <tbody>
                {reach.rows.map((r) => (
                  <tr key={r.name}>
                    <td>
                      <button
                        className="name-link"
                        onClick={() => {
                          setSchool(r.name);
                          document
                            .getElementById('tv-school-profile')
                            ?.scrollIntoView({ behavior: 'smooth' });
                        }}
                      >
                        <SchoolCell name={r.name} />
                      </button>
                    </td>
                    <td className="num">
                      {number(r.a.population)}
                      <small>
                        {r.a.population === sourcePopulation(r.name)
                          ? r.a.market
                          : 'Edited reach estimate'}
                      </small>
                    </td>
                    <td className="num col-wide">{number(r.a.alumni)}</td>
                    <td className="num col-wide">
                      {r.a.sampleAverage ? number(r.a.sampleAverage) : '—'}
                      <small>{`${r.a.sampleGames} reported games`}</small>
                    </td>
                    <td>
                      <Grade letter={E.grade(r.a.nationalAppeal)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {view === 'games' && (
        <>
          <div className="filter-bar">
            <SchoolField
              label="TV game school"
              value={school}
              schools={w.schools.map((s) => s.name)}
              none="All conference home games"
              onChange={setSchool}
            />
            <Select
              aria-label="TV game week"
              value={week}
              onChange={(e) => setWeek(e.target.value)}
            >
              <option value="">Full season</option>
              {Array.from({ length: 14 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {`Week ${i + 1}`}
                </option>
              ))}
            </Select>
          </div>
          <div className="tv-game-list">
            {inventory
              .filter(
                (r) =>
                  c.teams.includes(r.game.home) &&
                  (!school || [r.game.home, r.game.away].includes(school)) &&
                  (!week || r.game.week === Number(week)),
              )
              .sort((a, b) => a.game.week - b.game.week || b.viewers - a.viewers)
              .map((r) => (
                <article className="panel tv-game-card" key={r.game.id}>
                  <div className="section-heading">
                    <b>
                      <SchoolName name={r.game.away} /> at <SchoolName name={r.game.home} />
                    </b>
                    <small>{`W${r.game.week}`}</small>
                  </div>
                  <Readout
                    items={[
                      {
                        label: r.game.telecast
                          ? 'Simulated viewers'
                          : r.game.week < w.week
                            ? 'Estimated viewers'
                            : 'Projected viewers',
                        value: number(r.viewers),
                      },
                      {
                        label: 'Home-game income',
                        value: E.money(
                          E.gateRevenue(w, r.game).tickets + E.gateRevenue(w, r.game).extras,
                        ),
                      },
                    ]}
                  />
                  <p className="fine-print">
                    <Facts
                      items={[
                        r.slot,
                        r.game.telecast
                          ? 'Audience locked'
                          : r.game.week < w.week
                            ? 'Legacy estimate'
                            : 'Audience forecast',
                        { label: 'TV rights', value: c.name },
                      ]}
                    />
                  </p>
                  {!r.game.telecast &&
                    r.game.week >= w.week &&
                    w.phase === 'regular' &&
                    commissioner && (
                      <label>
                        Broadcast window
                        <Select
                          aria-label={'TV window ' + r.game.id}
                          value={r.game.tvSlot || r.slot}
                          disabled={!canEdit}
                          onChange={(e) =>
                            run({ type: 'tvSlot', id: r.game.id, slot: e.target.value })
                          }
                        >
                          {[
                            'Prime time',
                            'Afternoon',
                            'Noon',
                            'Late national',
                            'Cable',
                            'Regional / streaming',
                          ].map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </Select>
                      </label>
                    )}
                </article>
              ))}
          </div>
        </>
      )}
      {view === 'moves' && (
        <>
          <Section
            title="Before you realign"
            actions={
              preview &&
              movingSchool === w.user &&
              !w.commissioner && (
                <button
                  onClick={() =>
                    onMembership
                      ? onMembership()
                      : setModal({
                          title: 'Conference membership',
                          body: <p>Open World → Conferences → Invitations & Membership.</p>,
                        })
                  }
                >
                  Invitations & Membership <ArrowRight size={15} />
                </button>
              )
            }
          >
            <div className="field-row">
              <Field label="Moving school" group>
                <SchoolField
                  label="Moving school"
                  value={movingSchool}
                  schools={w.schools.map((s) => s.name)}
                  onChange={(v) => {
                    setSchool(v);
                    if (w.conferences.find((c) => c.id === target)?.teams.includes(v))
                      setTarget(w.conferences.find((c) => !c.teams.includes(v))!.id);
                  }}
                />
              </Field>
              <Field label="Destination">
                <Select
                  aria-label="TV move destination"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                >
                  {w.conferences
                    .filter((c) => !c.teams.includes(movingSchool))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </Select>
              </Field>
            </div>
            {preview && (
              <Readout>
                <ReadoutRow
                  label="Moving school annual TV"
                  value={E.money(preview.after)}
                  note={
                    <>
                      {`${preview.gain >= 0 ? '+' : ''}${E.money(preview.gain)} vs current contracted share`}
                    </>
                  }
                />
                <ReadoutRow
                  label="Incumbent average change"
                  value={
                    <>{`${preview.memberGain >= 0 ? '+' : ''}${E.money(preview.memberGain)}`}</>
                  }
                />
                <ReadoutRow label="Exit fee" value={E.money(preview.exitFee)} note="One time" />
                <ReadoutRow
                  label="Destination pool"
                  value={E.money(preview.to.beforePool) + ' → ' + E.money(preview.to.afterPool)}
                />
                <ReadoutRow
                  label="Rights value"
                  value={E.money(preview.to.beforeValue) + ' → ' + E.money(preview.to.afterValue)}
                />
                <ReadoutRow
                  label="Conference interest"
                  value={E.invitation(w, movingSchool, to!).reason}
                />
                {hoopsLeagues(w, to!.id) && (
                  <ReadoutRow
                    label="Also moves"
                    value={hoopsLeagues(w, to!.id)}
                    note="At the next basketball season"
                  />
                )}
              </Readout>
            )}
          </Section>
          {preview &&
            (
              [
                ['Destination members', preview.to.rows],
                ['Remaining source members', preview.from.rows],
              ] as const
            ).map(([title, rows]) => (
              <Section key={title} title={title}>
                <PayoutTable rows={rows} />
              </Section>
            ))}
        </>
      )}
    </div>
  );
}

/** The basketball team a football conference's media deal and membership carry, if any. */
function hoopsLeagues(w: E.World, conference: string) {
  const names = HOOPS_SPORTS.filter((k) =>
    w.hoops?.[k]?.conferences.some((h) => h.football === conference),
  ).map((k) => CAL.SPORT_LABEL[k]);
  return names.join(' and ');
}

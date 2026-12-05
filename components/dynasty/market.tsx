'use client';
import { Select, Facts, Section, Field, PickCard } from './ui';
// Commissioner mode: TV negotiations, the conference network, grant of rights and bowl tie-ins.
import { useState } from 'react';
import { Trophy } from 'lucide-react';
import { BallotButton } from './ballot';
import * as E from '../../lib/dynasty/engine';
import * as COMM from '../../lib/dynasty/commissioner';
import * as MK from '../../lib/dynasty/market';
import * as O from '../../lib/dynasty/office';
import * as TV from '../../lib/dynasty/media';
import { isFcsConference } from '../../lib/dynasty/divisions';

type Run = (a: E.Action) => Promise<void>;

export function TVMarket({
  world: w,
  run,
  disabled,
}: {
  world: E.World;
  run: Run;
  disabled: boolean;
}) {
  const c = COMM.managed(w)!,
    o = c.office!,
    open = c.tv!.end <= w.year,
    [escalator, setEscalator] = useState(false),
    proposals = TV.mediaProposals(w, c),
    m = o.market?.year === w.year ? o.market : undefined,
    // what the average member takes home, after the office share, as on every other TV screen
    perSchool = (annual: number) => O.perMember(c, annual);
  return (
    <section className="panel">
      <div className="section-heading">
        <h2>TV market</h2>
      </div>
      {!open ? (
        <p>{`The ${c.name} is signed with ${MK.NETWORKS[c.tv!.partner as MK.Partner]?.name || c.tv!.partner} through ${c.tv!.end}: ${E.money(c.tv!.annual)} a year${o.escalator ? ', rising ' + MK.escalatorOf(c) * 100 + '% each season' : ''}. Talks reopen when it ends.`}</p>
      ) : (
        <>
          <p className="fine-print">{`A no to a counter ends talks for the year. An escalator starts ${Math.round((1 - MK.ESCALATOR_DISCOUNT) * 100)}% lower and rises ${MK.escalatorOf(c) * 100}% every season.`}</p>
          <div className="segmented" role="group" aria-label="Payment schedule">
            <button aria-pressed={!escalator} onClick={() => setEscalator(false)}>
              Flat payments
            </button>
            <button aria-pressed={escalator} onClick={() => setEscalator(true)}>
              Escalator
            </button>
          </div>
          {(Object.keys(MK.NETWORKS) as MK.Partner[]).map((partner) => {
            const n = MK.NETWORKS[partner],
              walked = m?.walked.includes(partner),
              mood = MK.appetite(w, partner);
            return (
              <div key={partner} className="network-offers">
                <div className="network-head">
                  <b>{n.name}</b>
                  <small>
                    {`${n.detail} Budget: ${MK.appetiteLabel(mood).toLowerCase()}.${walked ? ' Ended talks this year.' : ''}`}
                  </small>
                </div>
                <ul className="service-list">
                  {proposals
                    .filter((p) => p.partner === partner)
                    .map((p) => {
                      const raised = m?.raises[partner + '-' + p.years],
                        annual = escalator
                          ? Math.round(p.annual * MK.ESCALATOR_DISCOUNT)
                          : p.annual,
                        sign: E.Action = {
                          type: 'commSign',
                          partner,
                          years: p.years,
                          escalator,
                        };
                      return (
                        <li key={p.years}>
                          <div>
                            <b>{E.yearsLabel(p.years)}</b>
                            <Facts
                              items={[
                                { label: 'A year', value: E.money(annual) },
                                !!raised && {
                                  label: 'Countered',
                                  value: '+' + Math.round(raised * 100) + '%',
                                },
                                {
                                  label: o.cut ? 'Per school after office share' : 'Per school',
                                  value: E.money(perSchool(annual)),
                                },
                                {
                                  label: 'Reach',
                                  value:
                                    p.reach > 1 ? 'Wider' : p.reach < 1 ? 'Narrower' : 'Standard',
                                },
                              ]}
                            />
                          </div>
                          <div className="offer-actions">
                            {!walked && raised === undefined && (
                              <Select
                                aria-label={'Counter the ' + p.years + '-year offer'}
                                disabled={disabled}
                                value=""
                                onChange={(e) =>
                                  e.target.value &&
                                  run({
                                    type: 'commCounter',
                                    partner,
                                    years: p.years,
                                    ask: Number(e.target.value),
                                  })
                                }
                              >
                                <option value="">Counter…</option>
                                {MK.ASKS.map((ask) => (
                                  <option
                                    key={ask}
                                    value={ask}
                                  >{`Ask +${Math.round(ask * 100)}% (${Math.round(MK.counterChance(w, c, partner, ask) * 100)}% likely)`}</option>
                                ))}
                              </Select>
                            )}
                            <BallotButton
                              world={w}
                              action={sign}
                              label="Sign"
                              kind="secondary"
                              disabled={disabled}
                              onClick={() => run(sign)}
                            />
                          </div>
                        </li>
                      );
                    })}
                </ul>
              </div>
            );
          })}
        </>
      )}
      <ConferenceNetwork world={w} run={run} disabled={disabled} />
    </section>
  );
}

function ConferenceNetwork({
  world: w,
  run,
  disabled,
}: {
  world: E.World;
  run: Run;
  disabled: boolean;
}) {
  const c = COMM.managed(w)!,
    n = c.office!.network,
    cost = MK.networkCost(c),
    income = MK.networkIncome(w, c);
  return (
    <div className="network-offers">
      <div className="network-head">
        <b>{`${c.name} Network`}</b>
        <small>
          {!n
            ? `Costs ${E.money(cost)}. On the air two seasons later, paying 2% of the TV pool a year, growing to 10%.`
            : w.year < n.ready
              ? `Under construction since ${n.since}; on the air in ${n.ready}.`
              : `On the air since ${n.ready}: ${E.money(income)} to the treasury this season.`}
        </small>
      </div>
      {!n && (
        <>
          <BallotButton
            world={w}
            action={{ type: 'commNetwork' }}
            label={'Launch the Network · ' + E.money(cost)}
            kind="secondary"
            disabled={disabled || O.room(w, c) < cost}
            onClick={() => run({ type: 'commNetwork' })}
          />
        </>
      )}
    </div>
  );
}

export function BowlsAndRights({
  world: w,
  run,
  disabled,
}: {
  world: E.World;
  run: Run;
  disabled: boolean;
}) {
  const c = COMM.managed(w)!,
    o = c.office!,
    options = MK.bowlOptions(w, c),
    limit = MK.tieInLimit(c),
    [picked, setPicked] = useState<string[]>(o.tieIns || []),
    [rights, setRights] = useState(
      o.rights && o.rights > w.year ? (o.rights - w.year >= 8 ? 10 : 5) : 0,
    ),
    bowls: E.Action = { type: 'commBowls', bowls: picked },
    grant: E.Action = { type: 'commRights', years: rights },
    tiers = [
      ['Top Bowls', 4000000, 'tier-top'],
      ['Middle Bowls', 2000000, 'tier-middle'],
      ['Other Bowls', 0, 'tier-other'],
    ] as const;
  return (
    <>
      {isFcsConference(c) ? (
        <section className="panel">
          <h2>FCS postseason</h2>
          <p className="fine-print">
            {`Champion to the 24-team FCS playoff${
              ['Delta', 'Mid-Atlantic'].includes(E.conferenceOrigin(c.name))
                ? '; the ' +
                  E.activeConferenceName('Delta') +
                  ' and ' +
                  E.activeConferenceName('Mid-Atlantic') +
                  ' champions meet in the Legacy Classic'
                : ''
            }`}
          </p>
        </section>
      ) : (
        <Section
          title="Bowl Tie-Ins"
          help={picked.length + ' of ' + limit + ' Picked'}
          actions={
            <BallotButton
              world={w}
              action={bowls}
              label="Save Tie-Ins"
              disabled={
                disabled ||
                (picked.length === (o.tieIns || []).length &&
                  picked.every((b) => (o.tieIns || []).includes(b)))
              }
              onClick={() => run(bowls)}
            />
          }
        >
          {tiers.map(([label, min, tone], i) => (
            <div key={label} className={'bowl-tier ' + tone}>
              <h3 className="section-label">{label}</h3>
              <div className="bowl-picks">
                {options
                  .filter((b) => b.payout >= min && (i === 0 || b.payout < tiers[i - 1][1]))
                  .map((b) => {
                    const on = picked.includes(b.name);
                    return (
                      <PickCard
                        key={b.name}
                        mark={<Trophy size={24} />}
                        name={b.name}
                        detail={b.site}
                        value={E.money(b.payout)}
                        label="Payout"
                        picked={on}
                        locked={b.open ? undefined : b.need}
                        disabled={disabled || (!on && picked.length >= limit)}
                        onPick={() =>
                          setPicked(on ? picked.filter((x) => x !== b.name) : [...picked, b.name])
                        }
                      />
                    );
                  })}
              </div>
            </div>
          ))}
        </Section>
      )}
      <Section
        title="Grant of Rights"
        help={o.rights && o.rights > w.year ? 'Runs through ' + o.rights : undefined}
        actions={
          <BallotButton
            world={w}
            action={grant}
            label="Save Grant of Rights"
            disabled={disabled}
            onClick={() => run(grant)}
          />
        }
      >
        <Field label="Term">
          <Select value={rights} onChange={(e) => setRights(Number(e.target.value))}>
            <option value={0}>No grant of rights</option>
            <option value={5}>5 years</option>
            <option value={10}>10 years</option>
          </Select>
        </Field>
      </Section>
    </>
  );
}

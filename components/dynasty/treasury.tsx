'use client';
// Loans and the athletics endowment on School → Finances, and the funding choice for a facility
// project (school funds, a donor campaign, a loan).
import { PanelActions } from './overlay';
import { useState } from 'react';
import * as E from '../../lib/dynasty/engine';
import { DecisionPreview } from './experience';
import { Field, Toggle, Select, Readout, ReadoutRow } from './ui';

type Run = (a: E.Action) => Promise<void>;
const millions = (n: number) => Math.round(n / 1000000);

export function TreasuryPanel({
  world: w,
  run,
  readOnly,
  busy,
}: {
  world: E.World;
  run: Run;
  readOnly?: boolean;
  busy?: boolean;
}) {
  const s = E.schoolOf(w),
    t = s.treasury ?? { loans: [], endowment: 0 },
    f = E.finance(w),
    limit = E.loanLimit(f.income),
    owed = E.loanDebt(s),
    rate = E.loanRate(E.conferenceOf(w, w.user)?.tier === 'power', owed, limit),
    room = Math.max(0, millions(limit - owed)),
    mostDraw = Math.floor(millions((t.endowment * E.SPECIAL_DRAW_SHARE) / 100)),
    [amount, setAmount] = useState(Math.min(10, room)),
    [years, setYears] = useState(5),
    [draw, setDraw] = useState(Math.min(5, mostDraw)),
    yearly = Math.ceil((amount * 1000000) / years) + Math.round((amount * 1000000 * rate) / 100),
    locked = readOnly || busy;
  return (
    <div className="two-columns treasury">
      <section className="panel">
        <div className="section-heading">
          <h2>Athletics endowment</h2>
        </div>
        <Readout>
          <ReadoutRow label="Payout rate" value={E.ENDOWMENT_PAYOUT + '% a season'} />
          <ReadoutRow label="This season" value={E.money(f.endowment)} />
        </Readout>
        <div className="field-row">
          <Field label="Special draw ($M)">
            <input
              type="number"
              min={1}
              max={Math.max(1, mostDraw)}
              step={1}
              value={draw}
              onChange={(e) => setDraw(Math.round(Number(e.target.value)))}
            />
          </Field>
          <button
            disabled={locked || mostDraw < 1 || t.drawn === w.year || draw < 1 || draw > mostDraw}
            onClick={() => run({ type: 'endowmentDraw', amount: draw * 1000000 })}
          >
            Draw
          </button>
        </div>
        <p className="fine-print">
          {t.drawn === w.year
            ? 'Drawn this season.'
            : `Once a season, up to ${E.money(mostDraw * 1000000)}.`}
        </p>
      </section>
      <section className="panel">
        <div className="section-heading">
          <h2>Loans</h2>
        </div>
        {t.loans.length ? (
          <div className="table-wrap dense-table">
            {/* fixed order: loans in the order they were taken */}
            <table>
              <thead>
                <tr>
                  <th>Loan</th>
                  <th className="num">Owed</th>
                  <th className="num">Rate</th>
                  <th className="num">This season</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {t.loans.map((l) => {
                  const p = E.loanPayment(l);
                  return (
                    <tr key={l.id}>
                      <td>
                        {l.label}
                        <small className="muted">
                          {` · ${l.start}, ${l.years} ${l.years === 1 ? 'year' : 'years'}`}
                        </small>
                      </td>
                      <td className="num">{E.money(l.balance)}</td>
                      <td className="num">{`${l.rate}%`}</td>
                      <td className="num">{E.money(p.principal + p.interest)}</td>
                      <td>
                        <button
                          disabled={locked || s.cash < l.balance}
                          onClick={() => run({ type: 'repayLoan', id: l.id })}
                        >
                          Pay off
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
        <div className="field-row">
          <Field label="Borrow ($M)">
            <input
              type="number"
              min={1}
              max={Math.max(1, room)}
              step={1}
              value={amount}
              onChange={(e) => setAmount(Math.round(Number(e.target.value)))}
            />
          </Field>
          <Field label="Years">
            <Select value={years} onChange={(e) => setYears(Number(e.target.value))}>
              {Array.from({ length: E.LOAN_MAX_YEARS }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </Field>
          <button
            disabled={locked || amount < 1 || amount > room}
            onClick={() => run({ type: 'loan', amount: amount * 1000000, years })}
          >
            Take loan
          </button>
        </div>
        <Readout>
          <ReadoutRow label="Interest" value={rate + '% a year'} />
          <ReadoutRow label="Payment" value={'About ' + E.money(yearly) + ' a season'} />
          <ReadoutRow label="Most you can owe" value={E.money(limit)} />
        </Readout>
      </section>
    </div>
  );
}

/** Approving a facility project: how to pay for it, with the preview of each choice. */
export function ProjectFunding({
  world: w,
  project,
  run,
  close,
  disabled,
}: {
  world: E.World;
  /** A football project ({ type: 'project' }) or an arena one ({ type: 'hoopsProject' }). */
  project: E.Action;
  run: Run;
  close: () => void;
  disabled?: boolean;
}) {
  const [campaign, setCampaign] = useState(false),
    [loanYears, setLoanYears] = useState(0),
    s = E.schoolOf(w),
    share = E.campaignShare(s.audience?.fanSupport ?? s.attributes.appeal),
    action: E.Action = { ...project, campaign, loanYears },
    p = E.previewDecision(w, action);
  return (
    <>
      <fieldset className="funding">
        <legend>How to pay</legend>
        <Toggle
          label="Donor campaign"
          help={'Boosters cover ' + share + '%; the project opens a season later.'}
          checked={campaign}
          onChange={setCampaign}
        />
        <label htmlFor="project-loan">
          Pay your share with
          <Select
            id="project-loan"
            value={loanYears}
            onChange={(e) => setLoanYears(Number(e.target.value))}
          >
            <option value={0}>School funds</option>
            {Array.from({ length: E.LOAN_MAX_YEARS }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {`${n}-year loan`}
              </option>
            ))}
          </Select>
        </label>
      </fieldset>
      <DecisionPreview report={p} />
      <PanelActions>
        <button
          className="primary"
          disabled={disabled || !p.canConfirm}
          onClick={async () => {
            await run(action);
            close();
          }}
        >
          Approve Investment
        </button>
      </PanelActions>
    </>
  );
}

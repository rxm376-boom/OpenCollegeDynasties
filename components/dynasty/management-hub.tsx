'use client';
import { SchoolCell, useSort } from './dense-table';

import * as E from '../../lib/dynasty/engine';
import { Section, Readout, Facts } from './ui';
import { Grade, Score } from './app-parts';
export function FinancialStructure({ world: w }: { world: E.World }) {
  const s = E.schoolOf(w),
    // once the season's books are closed, the books and outlook start with next season
    start = E.openBooks(w),
    f = E.finance(w, w.user, start),
    rows = Array.from({ length: 5 }, (_, i) => E.finance(w, w.user, start + i));
  let cash = s.cash;
  const years = rows.map((r) => {
    const opening = cash;
    cash += r.net - r.postedGuarantees;
    return { ...r, opening, balance: cash };
  });
  return (
    <section className="panel">
      <h2>What your program can sustain</h2>
      <Readout
        items={[
          {
            label: 'TV, sponsorship + institutional support',
            value: E.money(f.media + f.sponsor + f.support),
          },
          {
            label: 'Matchday + donor estimates',
            value: E.money(f.tickets + f.extras + f.donations),
          },
          { label: 'Football operations', value: E.money(f.coreOperations) },
          { label: 'Broader athletics allocation', value: E.money(f.athletics) },
          { label: 'Player + staff contracts', value: E.money(f.salary + f.coach) },
          {
            label: 'Reserve distribution + financing',
            value: E.money(f.reserveDistribution + f.debtService),
          },
          {
            label: 'Operating reserve target',
            note: s.cash >= f.reserveTarget ? 'Covered' : 'Not covered yet',
            value: E.money(f.reserveTarget),
          },
          { label: 'Projected stadium occupancy', value: Math.round(f.occupancy * 100) + '%' },
          { label: 'Average home attendance', value: f.attendance.toLocaleString() },
        ]}
      />
      <h3>Five-year budget</h3>
      <div className="table-wrap dense-table">
        {/* fixed order: year by year projection */}
        <table>
          <thead>
            <tr>
              <th>Year</th>
              <th className="num col-wide">Opening funds</th>
              <th className="num">Revenue</th>
              <th className="num">Signed players</th>
              <th className="num">Staff + operations</th>
              <th className="num col-wide">Endowment payout</th>
              <th className="num col-wide">Loan payments</th>
              <th className="num">Estimated net</th>
              <th className="num">Closing funds</th>
              <th className="num col-wide">Player budget room</th>
            </tr>
          </thead>
          <tbody>
            {years.map((r) => (
              <tr key={r.year}>
                <td>{r.year}</td>
                <td className="num col-wide">{E.money(r.opening)}</td>
                <td className="num">{E.money(r.income)}</td>
                <td className="num">{E.money(r.salary)}</td>
                <td className="num">{E.money(r.operations + r.coach)}</td>
                <td className="num col-wide">{E.money(r.endowment)}</td>
                <td className="num col-wide">{E.money(r.loanPayments)}</td>
                <td className={'num' + (r.net < 0 ? ' down' : '')}>{E.money(r.net)}</td>
                <td className={'num' + (r.balance < 0 ? ' down' : '')}>{E.money(r.balance)}</td>
                <td className="num col-wide">
                  {E.money(
                    r.year === w.year
                      ? s.nil + E.collectiveIncome(w, w.user) - r.salary
                      : E.futureBudget(w, w.user, r.year - w.year - 1),
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="fine-print">Signed contracts only.</p>
    </section>
  );
}
export function PlayerIdentity({ world: w, player: p }: { world: E.World; player: E.Player }) {
  const identity = E.playerIdentity(w, p),
    outlook = E.developmentOutlook(w, p);
  return (
    <section className="player-identity">
      <Readout
        items={[
          ...identity.traits.map((t) => ({
            label: t.label,
            value: <Score n={t.score} label={t.label} />,
          })),
          ...(outlook.coach ? [{ label: 'Coordinator', value: outlook.coach }] : []),
        ]}
      />
    </section>
  );
}
export function RecruitingPlan({
  world: w,
  player: p,
  offer: o,
}: {
  world: E.World;
  player: E.Recruit;
  offer: E.Offer;
}) {
  const fit = E.recruitingFit(w, p, o);
  return (
    <section className="recruiting-plan">
      <h3>{`Roster fit · ${fit.position}`}</h3>
      <Readout
        items={[
          { label: 'Returning', value: fit.returning },
          { label: 'Expiring', value: fit.expiring },
          { label: 'Entry readiness', value: fit.readiness },
          ...fit.years.map((y) => ({
            label: 'Room ' + y.year,
            value: E.money(y.room),
            tone: y.room < 0 ? ('negative' as const) : undefined,
          })),
        ]}
      />
      <Facts items={[fit.term, ...fit.reasons]} />
    </section>
  );
}
export function ProgramLandscape({
  world: w,
  conference,
}: {
  world: E.World;
  conference?: string;
}) {
  const { rows, head } = useSort(
    w.schools
      .filter((s) => !conference || E.conferenceOf(w, s.name)?.id === conference)
      .sort((a, b) => E.power(w, b.name) - E.power(w, a.name)),
    {
      name: (s) => s.name,
      style: (s) => s.program?.style || 'builder',
      since: (s) => s.program?.since ?? 0,
      power: (s) => E.power(w, s.name),
    },
  );
  return (
    <Section title="Program strategies">
      <div className="table-wrap dense-table">
        <table>
          <thead>
            <tr>
              {head('School', 'name')}
              {head('Strategy', 'style')}
              <th className="col-wide">Why</th>
              {head('Since', 'since', 'num')}
              {head(
                'Strength',
                'power',
                undefined,
                'Program strength: how good the program is, not a poll ranking',
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.name}>
                <td>
                  <SchoolCell name={s.name} />
                </td>
                <td>{s.program?.style || 'builder'}</td>
                <td className="col-wide">{s.program?.reason}</td>
                <td className="num">{s.program?.since}</td>
                <td>
                  <Grade letter={E.grade(E.power(w, s.name))} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

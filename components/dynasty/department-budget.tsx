'use client';
// The department's budget by sport on School → Finances when basketball is on: each sport's
// books side by side, the one revenue-sharing cap, and the NIL budgets for every team.
import { ReadoutRow, Readout } from './ui';
import * as E from '../../lib/dynasty/engine';
import { hoopsSports } from '../../lib/dynasty/hoops';
import { NilSplit } from './hoops/program';

type Run = (a: E.Action) => Promise<void>;
type Modal = { title: string; body: React.ReactNode | (() => React.ReactNode) } | null;

export function DepartmentBudget({
  world: w,
  run,
  readOnly = false,
  busy = false,
  setModal,
}: {
  world: E.World;
  run: Run;
  readOnly?: boolean;
  busy?: boolean;
  setModal: (m: Modal) => void;
}) {
  const sports = hoopsSports(w),
    sport = sports[0];
  if (!sport || !sports.some((k) => w.hoops?.[k]?.programs[w.user])) return null;
  const b = E.departmentBudget(w),
    rows: [string, (c: (typeof b.cols)[number]) => number][] = [
      ['Income', (c) => c.income],
      ['Operating costs', (c) => c.costs],
      ['Player pay', (c) => c.pay],
      ['Net', (c) => c.net],
    ];
  return (
    <section className="panel">
      <div className="section-heading">
        <h2>Budget by sport</h2>
        <span className="muted">
          {`Revenue sharing cap used ${E.money(b.capUsed)} of ${E.money(E.revenueShareCap(w))}`}
        </span>
      </div>
      <div className="table-wrap dense-table">
        {/* fixed order: budget lines in the books order */}
        <table>
          <thead>
            <tr>
              <th />
              {b.cols.map((c) => (
                <th key={c.key} className="num">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, get]) => (
              <tr key={label}>
                <td>{label}</td>
                {b.cols.map((c) => (
                  <td
                    key={c.key}
                    className={
                      'num' + (label === 'Net' ? (get(c) >= 0 ? ' positive' : ' loss') : '')
                    }
                  >
                    {E.money(get(c))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Readout>
        <ReadoutRow
          label="Department net"
          value={E.money(b.net)}
          note="Basketball from its last closed season"
        />
      </Readout>
      <NilSplit
        world={w}
        sport={sport}
        s={w.hoops![sport]!}
        user={w.user}
        run={run}
        busy={busy}
        readOnly={readOnly}
        setModal={setModal}
      />
    </section>
  );
}

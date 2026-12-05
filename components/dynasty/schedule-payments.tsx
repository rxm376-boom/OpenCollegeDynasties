'use client';
import type { World } from '../../lib/dynasty/engine';
import { money } from '../../lib/dynasty/engine';
import type { Sport } from '../../lib/dynasty/calendar';
import { SchoolCell, useSort } from './dense-table';
import { Section } from './ui';

/** Signed game payments, including future checks and completed transfers already in the ledger. */
export function SchedulePayments({
  world,
  school,
  sport,
}: {
  world: World;
  school: string;
  sport: Sport;
}) {
  const year = sport === 'mbb' ? (world.hoops?.mbb?.year ?? world.year) : world.year;
  const legs = (world.scheduleInvites ?? [])
    .filter((i) => i.status === 'accepted' && i.sport === sport)
    .flatMap((i) =>
      i.legs
        .filter(
          (l) =>
            !l.voidReason &&
            l.year >= year &&
            l.guarantee > 0 &&
            (l.home === school || l.away === school),
        )
        .map((l) => ({
          id: i.id + '-' + l.year,
          year: l.year,
          opponent: l.home === school ? l.away : l.home,
          amount: l.home === school ? -l.guarantee : l.guarantee,
          status: l.paid ? 'Paid' : 'Scheduled',
        })),
    );
  const { head, rows } = useSort(
    legs,
    {
      year: (r) => r.year,
      opponent: (r) => r.opponent,
      amount: (r) => r.amount,
      status: (r) => r.status,
    },
    { initial: { key: 'year', dir: 'asc' }, asc: ['year'] },
  );
  if (!rows.length) return null;
  return (
    <Section title="Scheduling guarantees">
      <div className="table-wrap dense-table">
        <table>
          <thead>
            <tr>
              {head('Year', 'year', 'num')}
              {head('Opponent', 'opponent')}
              {head('Status', 'status')}
              {head('Amount', 'amount', 'num')}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="num">{r.year}</td>
                <td>
                  <SchoolCell name={r.opponent} compactOnPhone />
                </td>
                <td>{r.status}</td>
                <td className={'num ' + (r.amount >= 0 ? 'up' : 'down')}>{money(r.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

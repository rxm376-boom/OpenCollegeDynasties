'use client';
// The staff's suggested signees for a class short of the roster floor. Nothing signs on its own:
// the player approves each pick in its row (an offer at the staff's price) or declines it, or
// approves all of them at once.
import * as E from '../../lib/dynasty/engine';
import { Grade } from './app-parts';
import { RowAction, StarsCell, useSort } from './dense-table';
import { Section } from './ui';

type Run = (a: E.Action) => Promise<void>;
type Pick = ReturnType<typeof E.staffSigningPicks>[number];

export function StaffPicks({
  world: w,
  run,
  busy,
  readOnly,
}: {
  world: E.World;
  run: Run;
  busy: boolean;
  readOnly: boolean;
}) {
  const picks = E.staffSigningPicks(w),
    { rows, head } = useSort(picks, {
      name: (x) => x.recruit.name,
      pos: (x) => x.recruit.position,
      stars: (x) => x.recruit.stars,
      rating: (x) => x.recruit.rating,
      offer: (x) => x.amount,
    });
  if (!picks.length) return null;
  const approve = (x: Pick) =>
    run({ type: 'offer', id: x.recruit.id, amount: x.amount, years: x.years });
  return (
    <Section
      title="Staff Picks"
      actions={
        <button
          disabled={readOnly || busy}
          onClick={() => run({ type: 'approveStaff', kind: 'picks' })}
        >
          {`Approve All · ${picks.length}`}
        </button>
      }
    >
      <div className="table-wrap dense-table">
        <table>
          <thead>
            <tr>
              {head('Player', 'name')}
              {head('Pos', 'pos', 'col-wide')}
              {head('Stars', 'stars', 'num col-wide')}
              {head('Rating', 'rating', 'num col-wide')}
              {head('Offer', 'offer', 'num')}
              <th className="row-actions" aria-label="Approve or decline" />
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.recruit.id}>
                <td>{x.recruit.name}</td>
                <td className="col-wide">{x.recruit.position}</td>
                <StarsCell stars={x.recruit.stars} />
                <td className="num col-wide">
                  <Grade letter={E.grade(x.recruit.rating)} />
                </td>
                <td className="num">{E.exactMoney(x.amount)}</td>
                <td className="row-actions">
                  <RowAction
                    label="Approve"
                    mark="✓"
                    primary
                    disabled={readOnly || busy}
                    onClick={() => approve(x)}
                  />
                  <RowAction
                    label="Decline"
                    mark="✕"
                    disabled={readOnly || busy}
                    onClick={() => run({ type: 'declineStaff', id: x.recruit.id })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

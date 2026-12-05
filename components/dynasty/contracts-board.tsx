'use client';
// Expiring contracts: every player whose deal runs out after this season, what he is paid, and
// what to do about him, right in his row. In season the staff suggests whom to keep and the
// player approves or declines; in the transfer window re-signing is an offer like any other.
import * as E from '../../lib/dynasty/engine';
import { Grade } from './app-parts';
import { ContractCell, RowAction, useSort } from './dense-table';
import { RosterPortrait } from './portrait';
import { OfferForm } from './recruiting';
import { Section } from './ui';

type Run = (a: E.Action) => Promise<void>;
type SetModal = (m: { title: string; body: React.ReactNode } | null) => void;

/** Where an expiring player stands, as a few words: the staff's suggestion during the season,
 * then talks in the transfer window. */
function talks(
  w: E.World,
  p: E.Player,
  entry: E.Recruit | undefined,
  suggested: Set<string>,
  declined: Set<string>,
) {
  if (!entry) {
    if (suggested.has(p.id)) return 'Staff Suggests';
    return declined.has(p.id) ? 'Letting Go' : 'Your Call';
  }
  const mine = entry.offers.find((o) => o.school === w.user);
  if (mine) return E.recruitingSummary(w, entry).leaders[0] === w.user ? 'Leading' : 'Outbid';
  return 'Open';
}

export function ContractsBoard({
  world: w,
  run,
  busy,
  readOnly,
  setModal,
}: {
  world: E.World;
  run: Run;
  busy: boolean;
  readOnly: boolean;
  setModal: SetModal;
}) {
  const expiring = E.roster(w).filter(
      (p) =>
        p.end <= w.year + 1 && !E.rosterStatus(w, p).leaving && !E.rosterStatus(w, p).signedAway,
    ),
    entryOf = (p: E.Player) =>
      w.transfers.find((t) => t.status === 'open' && t.player?.id === p.id),
    suggested = new Set(E.staffResigns(w).map((p) => p.id)),
    declined = new Set(w.staffDeclined?.[w.user] ?? []),
    status = (p: E.Player) => talks(w, p, entryOf(p), suggested, declined),
    { rows, head } = useSort(expiring, {
      name: (p) => p.name,
      pos: (p) => p.position,
      year: (p) => p.year,
      ability: (p) => p.ability,
      pay: (p) => p.salary,
      talks: (p) => status(p),
    });
  if (!expiring.length) return null;
  const offer = (p: E.Player, entry: E.Recruit) =>
    setModal({
      title: 'Re-sign ' + p.name,
      body: (
        <OfferForm
          p={entry}
          world={w}
          run={run}
          busy={busy}
          close={() => setModal(null)}
          onDraft={() => {}}
        />
      ),
    });
  const actions = (p: E.Player) => {
    const entry = entryOf(p);
    if (entry) {
      const mine = entry.offers.some((o) => o.school === w.user);
      return (
        <RowAction
          label={mine ? 'Change Offer' : 'Re-Sign'}
          mark={mine ? '✎' : '✓'}
          primary
          disabled={readOnly || busy}
          onClick={() => offer(p, entry)}
        />
      );
    }
    const block = E.resignBlock(w, p);
    return (
      <>
        <RowAction
          label={suggested.has(p.id) ? 'Approve' : 'Re-Sign'}
          mark="✓"
          primary
          disabled={readOnly || busy || !!block}
          title={block || undefined}
          onClick={() => run({ type: 'resign', id: p.id })}
        />
        {suggested.has(p.id) && (
          <RowAction
            label="Decline"
            mark="✕"
            disabled={readOnly || busy}
            onClick={() => run({ type: 'declineStaff', id: p.id })}
          />
        )}
      </>
    );
  };
  return (
    <Section
      title="Expiring Contracts"
      actions={
        suggested.size > 0 && (
          <button
            disabled={readOnly || busy}
            onClick={() => run({ type: 'approveStaff', kind: 'resigns' })}
          >
            {`Approve Staff Picks · ${suggested.size}`}
          </button>
        )
      }
    >
      <div className="table-wrap dense-table">
        <table>
          <thead>
            <tr>
              {head('Player', 'name')}
              {head('Pos', 'pos', 'col-wide')}
              {head('Class', 'year', 'col-wide')}
              {head('Ability', 'ability', 'num')}
              {head('Contract', 'pay', 'num col-wide')}
              {head('Status', 'talks', 'col-wide')}
              <th className="row-actions" aria-label="Re-sign or decline" />
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>
                  <span className="portrait-cell">
                    <RosterPortrait world={w} player={p} size={24} />
                    <span>{p.name}</span>
                  </span>
                </td>
                <td className="col-wide">{p.position}</td>
                <td className="col-wide">{E.footballClass(p)}</td>
                <td className="num">
                  <Grade letter={E.grade(p.ability)} />
                </td>
                <ContractCell amount={p.salary} years={p.end - w.year} />
                <td className="col-wide">{status(p)}</td>
                <td className="row-actions">{actions(p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

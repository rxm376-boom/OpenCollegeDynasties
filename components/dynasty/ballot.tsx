'use client';
// BallotButton: the one button for anything the conference office sends to its members. It says
// plainly where the action goes: "Send to Vote" with how many members lean yes today and the votes
// it needs, or "Decide by Executive Decision" with how many members will hold it against you when
// that area is the commissioner's call. An action that needs no ballot keeps its own label.
import type { ReactNode } from 'react';
import { Gavel, Vote } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import * as O from '../../lib/dynasty/office';

export function BallotButton({
  world,
  action,
  label,
  disabled,
  onClick,
  kind = 'primary',
}: {
  world: E.World;
  /** The action the button takes; its office area decides vote or executive decision. */
  action: E.Action;
  /** The label when the action needs no ballot at all. */
  label: ReactNode;
  disabled?: boolean;
  onClick: () => void;
  /** The button's weight: the area's main action, a quiet one in a list, or a removal. */
  kind?: 'primary' | 'secondary' | 'danger';
}) {
  const className = kind === 'secondary' ? undefined : kind;
  const t = O.tally(world, action);
  if (!t)
    return (
      <button type="button" className={className} disabled={disabled} onClick={onClick}>
        {label}
      </button>
    );
  return (
    <span className={'ballot-action ' + (t.vote ? 'is-vote' : 'is-executive')}>
      <span className="ballot-count">
        {t.vote ? <Vote size={16} /> : <Gavel size={16} />}
        {t.vote ? (
          <>
            <b>{`${t.yes.length} Yes`}</b>
            <small>{`${t.need} Yes Needed`}</small>
          </>
        ) : (
          <>
            <b>{`${t.no.length} Against`}</b>
            <small>
              {t.no.length ? `Each Loses ${O.EXECUTIVE_MOOD_COST} Mood` : 'No Mood Lost'}
            </small>
          </>
        )}
      </span>
      <button type="button" className={className} disabled={disabled} onClick={onClick}>
        {t.vote ? 'Send to Vote' : 'Decide by Executive Decision'}
      </button>
    </span>
  );
}

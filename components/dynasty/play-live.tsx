'use client';
// The button that plays one of the school's scheduled football games, wherever the game is offered
// (Home's stage, the schedule's rows, a bowl or playoff card): Play Live (docs/LIVE_GAME.md), the
// one way a game is played. A game quit part way is played fresh; a game against another league
// member is played online against them.
import { ArrowRight } from 'lucide-react';

/** Opens one of the school's games, played live. */
export type PlayGame = (id: string) => void;

/** The class for a `.home-hero-actions` row of one, two or three buttons. */
export const heroCols = (n: number) => (n <= 1 ? ' single' : n >= 3 ? ' triple' : '');

/** The game's button, solid: Play Live. */
export function PlayButton({
  id,
  play,
  busy,
  small,
  arrow,
}: {
  id: string;
  play: PlayGame;
  busy: boolean;
  small?: boolean;
  /** The stage's call to action carries an arrow. */
  arrow?: boolean;
}) {
  return (
    <button
      type="button"
      className={'primary' + (small ? ' small' : '')}
      disabled={busy}
      onClick={() => play(id)}
    >
      Play Live
      {arrow && (
        <>
          {' '}
          <ArrowRight size={18} />
        </>
      )}
    </button>
  );
}

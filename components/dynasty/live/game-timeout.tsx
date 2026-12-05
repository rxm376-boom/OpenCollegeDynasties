'use client';

import type { ReactNode } from 'react';
import type { Sport } from '../../../lib/dynasty/calendar';
import { Sheet } from '../overlay';
import { SportName } from '../sport-icon';
import { LiveScoreStrip, type PauseScore } from './pause-menu';

export function GameTimeout({
  sport,
  title,
  score,
  tabs,
  close,
  children,
  online,
  status,
  hideScore,
}: {
  sport: Sport;
  title: string;
  score: PauseScore;
  tabs: ReactNode;
  close: () => void;
  children: ReactNode;
  online?: boolean;
  status?: ReactNode;
  hideScore?: boolean;
}) {
  return (
    <Sheet
      title={title}
      className="game-timeout-sheet"
      mark={<SportName sport={sport} />}
      headerEnd={
        <>
          {tabs}
          {!hideScore && <LiveScoreStrip sport={sport} score={score} />}
        </>
      }
      close={close}
      actions={
        <>
          {status && <div className="game-timeout-status">{status}</div>}
          <button type="button" className="primary" onClick={close}>
            Resume
          </button>
        </>
      }
    >
      <div
        className="pause-console game-timeout-console"
        data-sport={sport}
        data-online={online || undefined}
      >
        {children}
      </div>
    </Sheet>
  );
}

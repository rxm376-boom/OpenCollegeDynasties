'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Sport } from '../../../lib/dynasty/calendar';
import {
  GraphicActions,
  GraphicEyebrow,
  GraphicHeroStat,
  GraphicLine,
  GraphicStage,
  GraphicTitle,
} from '../graphic';
import { Sheet } from '../overlay';
import { SchoolLogo } from '../school-logo';
import { schoolStyle } from '../showcase';
import { SportName } from '../sport-icon';
import './live-postgame.css';

type ResultSide = { school: string; score: number };
type GameLeader = {
  label?: string;
  name: string;
  school: string;
  figures: readonly { label: string; value: string }[];
};

/** The final-score graphic and postgame review share one exit in both sports. */
export function LivePostgame({
  sport,
  school,
  teams,
  stats,
  onContinue,
  title,
  leader,
  onHighlights,
}: {
  sport: Sport;
  school: string;
  teams: readonly [ResultSide, ResultSide];
  stats: ReactNode;
  onContinue: () => void;
  title?: string;
  leader?: GameLeader;
  onHighlights?: () => void;
}) {
  const [review, setReview] = useState(false);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const continueButton = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  const [away, home] = teams;
  const winner = away.score === home.score ? undefined : away.score > home.score ? away : home;
  const headline = title ?? (winner ? (winner.school === school ? 'Victory' : 'Defeat') : 'Tie');
  const leaderLabel = leader?.label ?? 'Player of the Game';

  useEffect(() => {
    if (!review) (returning.current ? reviewButton : continueButton).current?.focus();
  }, [review]);

  if (review)
    return (
      <Sheet
        title="Box Score"
        className="live-postgame-sheet"
        mark={<SportName sport={sport} />}
        back
        close={() => {
          returning.current = true;
          setReview(false);
        }}
        actions={
          <>
            {onHighlights && (
              <button type="button" onClick={onHighlights}>
                Highlights
              </button>
            )}
            <button type="button" className="primary" onClick={onContinue}>
              Continue
            </button>
          </>
        }
      >
        {stats}
      </Sheet>
    );

  return (
    <GraphicStage
      kind="live-postgame"
      label={title ?? 'Final Score'}
      style={schoolStyle(school)}
      ghost={<SchoolLogo name={school} size={640} />}
      tone={!title && winner?.school === school ? 'lit' : 'quiet'}
    >
      <GraphicEyebrow>
        <SportName sport={sport} />
        {!title && <span className="postgame-final-label">Final</span>}
      </GraphicEyebrow>
      <GraphicTitle title={headline} />
      <div className="moment-mark">
        <div className="postgame-score">
          {teams.map((team) => (
            <div
              key={team.school}
              className="postgame-score-side"
              data-winner={!title && winner === team ? '' : undefined}
              style={schoolStyle(team.school)}
            >
              <SchoolLogo name={team.school} size={112} />
              <GraphicHeroStat value={team.score} />
              <b>{team.school}</b>
            </div>
          ))}
        </div>
      </div>
      {!title && leader && (
        <section className="postgame-leader" aria-label={leaderLabel}>
          <span>{leaderLabel}</span>
          <div className="postgame-leader-name">
            <SchoolLogo name={leader.school} size={32} />
            <strong>{leader.name}</strong>
          </div>
          <GraphicLine items={leader.figures.slice(0, 3)} />
        </section>
      )}
      <GraphicActions
        secondary={
          <button ref={reviewButton} type="button" onClick={() => setReview(true)}>
            Box Score
          </button>
        }
        primary={
          <button ref={continueButton} type="button" className="primary" onClick={onContinue}>
            Continue
          </button>
        }
      />
    </GraphicStage>
  );
}

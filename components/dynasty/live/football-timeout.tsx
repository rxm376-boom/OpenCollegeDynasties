'use client';

import { useState, type ReactNode } from 'react';
import { liveSides, liveSpot } from '../../../lib/dynasty/football';
import { clockText } from '../../../lib/dynasty/live/football-director';
import type { LiveFootballGame } from '../../../lib/dynasty/live/football-game';
import { schoolAbbr } from '../../../lib/dynasty/logos';
import { Tabs } from '../tabs';
import { Readout, Section } from '../ui';
import { FootballPersonnel } from './football-personnel';
import { GameTimeout } from './game-timeout';
import type { PauseScore } from './pause-menu';

type TimeoutTab = 'overview' | 'lineup' | 'stats';

export function FootballTimeout({
  game,
  school,
  score,
  down,
  online,
  left,
  stats,
  close,
}: {
  game: LiveFootballGame;
  school: string;
  score: PauseScore;
  down: string;
  online?: boolean;
  left?: number;
  stats: ReactNode;
  close: () => void;
}) {
  const [tab, setTab] = useState<TimeoutTab>('overview');
  const { m } = game;
  const { offense, defense } = liveSides(m);
  const spot = liveSpot(m);
  const line =
    spot === 50
      ? '50'
      : `${schoolAbbr(spot < 50 ? offense : defense)} ${Math.min(spot, 100 - spot)}`;
  return (
    <GameTimeout
      sport="football"
      title="Timeout"
      score={score}
      online={online}
      hideScore={tab === 'stats'}
      close={close}
      tabs={
        <Tabs
          label="Timeout"
          value={tab}
          onChange={setTab}
          items={[
            ['overview', 'Situation'],
            ...(!online ? ([['lineup', 'Lineup']] as const) : []),
            ['stats', 'Stats'],
          ]}
        />
      }
      status={
        online && left !== undefined ? (
          <div role="timer" aria-label="Time left to call a play">
            {`${clockText(left)} to Call`}
          </div>
        ) : undefined
      }
    >
      {tab === 'overview' && (
        <div className="pause-columns">
          <Section title="Next Snap">
            <Readout
              items={[
                { label: 'Situation', value: down || (m.phase === 'kickoff' ? 'Kickoff' : 'Try') },
                { label: 'Ball On', value: line },
                { label: m.phase === 'kickoff' ? 'Kicking' : 'Offense', value: offense },
                { label: m.phase === 'kickoff' ? 'Receiving' : 'Defense', value: defense },
              ]}
            />
          </Section>
          <Section title="Timeouts Remaining">
            <Readout
              items={[
                { label: m.away, value: m.timeouts[m.away] ?? 0 },
                { label: m.home, value: m.timeouts[m.home] ?? 0 },
              ]}
            />
          </Section>
        </div>
      )}
      {tab === 'lineup' && !online && <FootballPersonnel game={game} school={school} />}
      {tab === 'stats' && stats}
    </GameTimeout>
  );
}

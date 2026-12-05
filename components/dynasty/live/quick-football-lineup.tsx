'use client';

import { useState } from 'react';
import { POSITIONS, type QuickLineup } from '../../../lib/dynasty/engine';
import {
  footballQuickOrder,
  moveFootballQuickPlayer,
  type FootballDepth,
} from '../../../lib/dynasty/live/football-lineup';
import { Tabs } from '../tabs';
import { QuickRosterBoard } from './quick-roster-board';

const positions = POSITIONS.map((position) => [position, position] as const);

export function QuickFootballLineup({
  players,
  school,
  depth,
  change,
}: {
  players: Extract<QuickLineup, { sport: 'football' }>['players'];
  school: string;
  depth: FootballDepth | undefined;
  change: (depth: FootballDepth | undefined) => void;
}) {
  const [position, setPosition] = useState('QB');
  const roster = footballQuickOrder(players, position, depth);
  return (
    <QuickRosterBoard
      school={school}
      title="Depth Chart"
      rows={roster.map(({ id, name, number, ability }, slot) => ({
        id,
        name,
        number,
        overall: ability,
        slot,
      }))}
      slots={roster.map((_, i) => `${position}${i + 1}`)}
      assign={(id, rank) => change(moveFootballQuickPlayer(players, position, depth, id, rank))}
      controls={
        <Tabs
          label="Position"
          level={2}
          items={positions}
          value={position}
          onChange={setPosition}
        />
      }
      actions={
        <button
          type="button"
          className="small"
          disabled={!depth?.[position]?.length}
          onClick={() => {
            const next = { ...depth };
            delete next[position];
            change(Object.keys(next).length ? next : undefined);
          }}
        >
          Reset Position
        </button>
      }
    />
  );
}

'use client';

import {
  quickBasketballDefault,
  quickBasketballMinutes,
  quickBasketballStarter,
  type quickBasketballTeam,
  type QuickBasketballLineups,
} from '../../../lib/dynasty/hoops/live';
import { POSITIONS } from '../../../lib/dynasty/hoops/types';
import { QuickRosterBoard } from './quick-roster-board';

type Draft = QuickBasketballLineups[string];

export function QuickBasketballLineup({
  team,
  school,
  value,
  change,
}: {
  team: ReturnType<typeof quickBasketballTeam>;
  school: string;
  value: Draft | undefined;
  change: (value: Draft | undefined) => void;
}) {
  const lineup = value ?? quickBasketballDefault(team);
  const rows = team.roster
    .map(({ player, number }) => ({
      id: player.id,
      name: player.name,
      number,
      position: player.pos,
      overall: player.ovr,
      slot: lineup.starters.indexOf(player.id),
    }))
    .sort(
      (a, b) => (a.slot < 0 ? POSITIONS.length : a.slot) - (b.slot < 0 ? POSITIONS.length : b.slot),
    );

  return (
    <QuickRosterBoard
      school={school}
      title="Rotation"
      rows={rows}
      slots={POSITIONS}
      assign={(id, slot) => change(quickBasketballStarter(lineup, slot, id))}
      actions={
        <>
          <button
            type="button"
            className="small"
            onClick={() => change(quickBasketballDefault(team, lineup.starters))}
          >
            Auto Minutes
          </button>
          <button
            type="button"
            className="small"
            disabled={!value}
            onClick={() => change(undefined)}
          >
            Reset Lineup
          </button>
        </>
      }
      rotation={{
        minutes: lineup.minutes,
        change: (id, minutes) => change(quickBasketballMinutes(team, lineup, id, minutes)),
      }}
    />
  );
}

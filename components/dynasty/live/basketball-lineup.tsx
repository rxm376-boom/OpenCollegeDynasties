import type { ReactNode } from 'react';
import { heightLabel } from '../../../lib/dynasty/hoops/players';
import type { HPlayer } from '../../../lib/dynasty/hoops/types';
import { HoopsPortrait } from '../hoops/common';
import type { LineupPlayer } from './lineup-console';

export const basketballSpots = [
  { key: 'PG' },
  { key: 'SG' },
  { key: 'SF' },
  { key: 'PF' },
  { key: 'C' },
] as const;

export function basketballLineupPlayer(
  player: HPlayer,
  number: number,
  extra?: Partial<Pick<LineupPlayer, 'detail' | 'fouls' | 'stamina' | 'status'>>,
): LineupPlayer {
  return {
    id: player.id,
    name: player.name,
    number,
    position: player.pos,
    overall: player.ovr,
    detail: heightLabel(player.ht),
    portrait: basketballPortrait(player, number),
    ...extra,
  };
}

export function basketballPortrait(player: HPlayer, number: number): ReactNode {
  return <HoopsPortrait p={player} school={player.school} number={number} size={112} cutout />;
}

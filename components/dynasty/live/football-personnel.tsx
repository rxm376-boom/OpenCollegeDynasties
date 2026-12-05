'use client';

import { useState } from 'react';
import type { Athlete } from '../../../lib/dynasty/football';
import type { LiveFootballGame, PersonnelUnit } from '../../../lib/dynasty/live/football-game';
import { formatSize } from '../../../lib/dynasty/physicals';
import { SPECIAL } from '../../../lib/dynasty/plays/special';
import { byDepthPreference } from '../../../lib/dynasty/schemes';
import { PlayerPortrait } from '../portrait';
import { Field, Segmented, Select } from '../ui';
import { PauseLineup, staminaPips, type LineupPlayer } from './lineup-console';

const specialUnits = [
  'kickoff',
  'return-middle',
  'punt',
  'punt-return',
  'field-goal',
  'fg-block-middle',
];
const specialNames: Record<string, string> = {
  kickoff: 'Kickoff',
  'return-middle': 'Kick Return',
  punt: 'Punt',
  'punt-return': 'Punt Return',
  'field-goal': 'Field Goal',
  'fg-block-middle': 'Field Goal Block',
};

export function footballLineupPlayer(
  athlete: Athlete,
  school: string,
  number = 0,
  energy?: number,
): LineupPlayer {
  return {
    id: athlete.id,
    name: athlete.name,
    number,
    position: athlete.position,
    overall: athlete.ability,
    ...(energy !== undefined ? { stamina: staminaPips(energy) } : {}),
    detail: formatSize(athlete),
    portrait: <PlayerPortrait subject={athlete} school={school} number={number} size={96} />,
  };
}

export function FootballPersonnel({ game, school }: { game: LiveFootballGame; school: string }) {
  const [unit, setUnit] = useState<PersonnelUnit>(() => game.personnelUnit(school));
  const [special, setSpecial] = useState(() => game.personnelSpecialCall(school));
  const [, redraw] = useState(0);
  const eleven = game.personnelView(school, unit, special);
  const roster = game.m.teams[school].players;
  const result = game.snap ? game.engine.result : null;
  const unavailable = new Set([...game.m.ejected, ...(result?.ejected ?? [])]);
  const player = (p: Athlete) =>
    footballLineupPlayer(
      p,
      school,
      game.numberOf(p.id),
      result?.energy[p.id] ?? game.m.energy[p.id] ?? 1,
    );
  const occupied = new Set(
    eleven.flatMap(({ athlete, pending }) =>
      pending ? [athlete.id, pending.athlete.id] : [athlete.id],
    ),
  );
  const depth = new Map(
    [...new Set(eleven.map((e) => e.alignment.position))].map((position) => [
      position,
      roster
        .filter((p) => p.position === position && !occupied.has(p.id) && !unavailable.has(p.id))
        .sort(byDepthPreference(game.m.teams[school].plan.depth?.[position] ?? []))
        .map(player),
    ]),
  );
  const slots = eleven.map((e) => ({
    key: e.spot,
    label: e.spot,
    player: player(e.athlete),
    reserves: depth.get(e.alignment.position) ?? [],
    pending: e.pending ? player(e.pending.athlete) : undefined,
  }));
  return (
    <PauseLineup
      key={unit + (unit === 'special' ? ':' + special : '')}
      sport="football"
      school={school}
      slots={slots}
      changeUnit={
        <>
          <Segmented
            label="Personnel unit"
            value={unit}
            onChange={setUnit}
            options={[
              ['offense', 'Offense'],
              ['defense', 'Defense'],
              ['special', 'Special Teams'],
            ]}
          />
          {unit === 'special' && (
            <Field label={<span className="sr-only">Special teams package</span>}>
              <Select value={special} onChange={(e) => setSpecial(e.target.value)}>
                {[...new Set([game.personnelSpecialCall(school), ...specialUnits])].map((key) => (
                  <option key={key} value={key}>
                    {specialNames[key] ?? SPECIAL[key].name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </>
      }
      apply={(slot, incoming) => {
        if (
          !slot.reserves.some((p) => p.id === incoming.id) ||
          !game.setPersonnel({ school, unit, spot: slot.key, player: incoming.id })
        )
          return false;
        redraw((n) => n + 1);
        return true;
      }}
    />
  );
}

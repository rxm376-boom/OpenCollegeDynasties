'use client';
import { useState } from 'react';
import type { Action, World } from '../../lib/dynasty/engine';
import { hoopsUser } from '../../lib/dynasty/hoops';
import { canScheduleFor } from '../../lib/dynasty/scheduling-invitations';
import { ScheduleInvitations } from './schedule-invitations';
import { hasSport, type Sport } from '../../lib/dynasty/calendar';
import { FootballScheduling } from './schedule-settings';
import { BasketballScheduling } from './hoops/scheduling';
import { Tabs } from './tabs';
import { SchoolField } from './school-picker';
import { Field } from './ui';

export function availableScheduleSports(world: World): Sport[] {
  const sports: Sport[] = [];
  if (world.commissioner) return sports;
  if (hasSport(world, 'football') && canScheduleFor(world, 'football', world.user))
    sports.push('football');
  if (hasSport(world, 'mbb') && canScheduleFor(world, 'mbb', hoopsUser(world))) sports.push('mbb');
  return sports;
}

export function SchoolScheduling({
  sports,
  ...props
}: {
  sports: Sport[];
  world: World;
  run: (a: Action) => Promise<void>;
  busy: boolean;
  readOnly: boolean;
}) {
  const [selected, setSelected] = useState<Sport>(sports[0]);
  const sport = sports.includes(selected) ? selected : sports[0];
  return (
    <>
      {sports.length > 1 && (
        <Tabs
          level={2}
          label="Scheduling sport"
          value={sport}
          onChange={setSelected}
          items={sports.map((s) => [s, s === 'football' ? 'Football' : 'Basketball'] as const)}
        />
      )}
      {sport && (
        <ScheduleDesk
          {...props}
          sport={sport}
          school={sport === 'mbb' ? hoopsUser(props.world) : props.world.user}
        />
      )}
    </>
  );
}

export function CommissionerMemberSchedule({
  members,
  sport,
  ...props
}: {
  members: string[];
  sport: Sport;
  world: World;
  run: (a: Action) => Promise<void>;
  busy: boolean;
  readOnly: boolean;
}) {
  const [selected, setSelected] = useState('');
  const school = members.includes(selected) ? selected : members[0];
  if (!school) return null;
  return (
    <>
      <Field label="Member school" group>
        <SchoolField
          label="Member school"
          schools={members}
          value={school}
          onChange={setSelected}
          disabled={props.busy}
        />
      </Field>
      <ScheduleDesk {...props} sport={sport} school={school} />
    </>
  );
}

function ScheduleDesk(props: {
  world: World;
  run: (a: Action) => Promise<void>;
  busy: boolean;
  readOnly: boolean;
  school: string;
  sport: Sport;
}) {
  const { world, sport, school } = props;
  if (!canScheduleFor(world, sport, school)) return null;
  return (
    <>
      <ScheduleInvitations
        key={[world.id, sport, school, world.year, world.hoops?.mbb?.year].join(':')}
        {...props}
      />
      {sport === 'football' ? (
        <FootballScheduling key={world.year + school} {...props} />
      ) : (
        <BasketballScheduling {...props} />
      )}
    </>
  );
}

'use client';
import { Field, Section, Select } from '../ui';
import { basketballScheduleSchool } from '../../../lib/dynasty/hoops/actions';
import { seasonLabel } from '../../../lib/dynasty/hoops/view';
import { SchoolName } from '../school-logo';
import { useState } from 'react';
import type { HSportState } from '../../../lib/dynasty/hoops/types';
import * as SCH from '../../../lib/dynasty/hoops/schedule';
import { type HoopsProps } from './common';

type ScheduleProps = Pick<HoopsProps, 'world' | 'busy' | 'readOnly' | 'run'>;

export function BasketballScheduling(p: ScheduleProps & { school?: string }) {
  const s = p.world.hoops?.mbb;
  if (!s || !SCH.basketballSchedulingOpen(s)) return null;
  const user = basketballScheduleSchool(p.world, s, p.school);
  return user ? <ScheduleBuilder key={s.year + user} {...p} s={s} user={user} /> : null;
}

function ScheduleBuilder(p: ScheduleProps & { s: HSportState; user: string }) {
  const { s, user } = p,
    saved = SCH.scheduleRequestForYear(s.requests?.[user], s.year + 1),
    [games, setGames] = useState(saved?.games ?? []),
    [event, setEvent] = useState(saved?.event ?? ''),
    locked = p.busy || p.readOnly || !SCH.basketballSchedulingOpen(s),
    changed =
      (saved !== undefined && saved.year === undefined) ||
      event !== (saved?.event ?? '') ||
      games.length !== (saved?.games.length ?? 0) ||
      games.some((g, i) => g.opp !== saved?.games[i]?.opp || g.site !== saved?.games[i]?.site);
  return (
    <Section
      className="school-schedule-editor"
      title={seasonLabel(s.year + 1) + ' Basketball Schedule'}
      actions={
        <button
          className="primary"
          disabled={locked || !changed}
          onClick={() => p.run({ type: 'hoopsSchedule', sport: 'mbb', school: user, games, event })}
        >
          Save Schedule
        </button>
      }
    >
      {games.length ? (
        <ul aria-label="Existing bookings" className="hoops-plain hoops-visits">
          {games.map((g) => (
            <li key={g.opp}>
              <span>
                {g.site === 'away' ? 'at ' : g.site === 'neutral' ? 'vs. (neutral) ' : 'vs. '}
                <SchoolName name={g.opp} />
              </span>
              <button
                disabled={locked}
                onClick={() => setGames(games.filter((x) => x.opp !== g.opp))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <Field label="Early-Season Event">
        <Select
          aria-label="Early-season event"
          value={event}
          disabled={locked}
          onChange={(e) => setEvent(e.target.value)}
        >
          <option value="">Any early-season event</option>
          {SCH.EVENTS.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </Select>
      </Field>
    </Section>
  );
}

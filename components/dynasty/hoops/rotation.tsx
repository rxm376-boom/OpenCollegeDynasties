'use client';

import { useState } from 'react';
import { rotationMinutes } from '../../../lib/dynasty/hoops/players';
import { POSITIONS, type HPlayer, type HProgram } from '../../../lib/dynasty/hoops/types';
import { SectionHeading, Select, Stepper } from '../ui';
import { AbilityGrade, type HoopsProps } from './common';

type RotationProps = Pick<HoopsProps, 'busy' | 'readOnly' | 'run' | 'sport'> & {
  roster: HPlayer[];
  prog: HProgram;
};
type Slot = { id: string; minutes: number };

export function HoopsRotation(props: RotationProps) {
  const { prog, roster } = props;
  const slots = rotationMinutes(roster, prog.rotation, prog.minuteTargets).map(({ p, min }) => ({
    id: p.id,
    minutes: min,
  }));
  // A saved change or a new eligible roster replaces the draft as one unit.
  const manual = !!prog.rotation?.length;
  return (
    <RotationForm key={JSON.stringify([manual, slots])} {...props} saved={slots} manual={manual} />
  );
}

function RotationForm({
  roster,
  saved,
  manual,
  busy,
  readOnly,
  run,
  sport,
}: RotationProps & { saved: Slot[]; manual: boolean }) {
  const [slots, setSlots] = useState(saved);
  const players = new Map(roster.map((p) => [p.id, p]));
  const options = POSITIONS.map((pos) => {
    const teammates = roster.filter((p) => !p.red && p.pos === pos);
    return teammates.length ? (
      <optgroup key={pos} label={pos}>
        {teammates.map((p) => (
          <option value={p.id} key={p.id}>
            {p.name}
          </option>
        ))}
      </optgroup>
    ) : null;
  });
  const locked = busy || readOnly;
  const total = slots.reduce((sum, slot) => sum + slot.minutes, 0);
  const balance =
    slots.length < 5
      ? 'Five eligible players needed'
      : total > 200
        ? `${total - 200} over`
        : total < 200
          ? `${200 - total} left`
          : '';
  const changed = slots.some(
    (slot, i) => slot.id !== saved[i].id || slot.minutes !== saved[i].minutes,
  );

  function swap(index: number, id: string) {
    // Pick who plays this rotation slot; the incoming player inherits its minutes.
    setSlots((current) => {
      const other = current.findIndex((slot) => slot.id === id);
      if (other < 0 || other === index) return current;
      const next = [...current];
      next[index] = { ...current[index], id };
      next[other] = { ...current[other], id: current[index].id };
      return next;
    });
  }
  function assign(index: number, minutes: number) {
    setSlots((current) => current.map((slot, i) => (i === index ? { ...slot, minutes } : slot)));
  }

  return (
    <div className="hoops-rotation-plan">
      <SectionHeading
        title="Team minutes"
        help={
          <span aria-live="polite">{`${total} / 200 min${balance ? ` · ${balance}` : ''}`}</span>
        }
        actions={
          <>
            <button
              disabled={locked || (!manual && !changed)}
              onClick={() => {
                if (manual) void run({ type: 'hoopsRotation', sport, order: [] });
                else setSlots(saved);
              }}
            >
              Let staff decide
            </button>
            <button
              className="primary"
              disabled={locked || !changed || total !== 200 || slots.length < 5}
              onClick={() =>
                void run({
                  type: 'hoopsRotation',
                  sport,
                  order: slots.map((slot) => slot.id),
                  minutes: Object.fromEntries(slots.map((slot) => [slot.id, slot.minutes])),
                })
              }
            >
              Save rotation
            </button>
          </>
        }
      />
      {(['Starting five', 'Bench'] as const).map((label, group) => {
        const start = group === 0 ? 0 : 5;
        const rows = group === 0 ? slots.slice(0, 5) : slots.slice(5);
        return (
          <section key={label} aria-label={label}>
            <h3>{label}</h3>
            {!rows.length ? (
              <div className="empty-state">No eligible players</div>
            ) : (
              <div className="table-wrap dense-table">
                {/* fixed order: the first five slots start, followed by the bench in substitution order */}
                <table aria-label={label}>
                  <thead>
                    <tr>
                      <th>Player</th>
                      <th className="col-wide">Pos</th>
                      <th className="num col-wide">Ability</th>
                      <th className="num">Minutes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((slot, i) => {
                      const pl = players.get(slot.id)!;
                      const index = start + i;
                      return (
                        <tr key={index}>
                          <td>
                            <Select
                              aria-label={label + ', slot ' + (i + 1)}
                              value={slot.id}
                              disabled={locked}
                              onChange={(e) => swap(index, e.target.value)}
                            >
                              {options}
                            </Select>
                            <span className="rotation-player-details">
                              <span>{pl.pos}</span>
                              <AbilityGrade n={pl.ovr} />
                            </span>
                          </td>
                          <td className="col-wide">{pl.pos}</td>
                          <td className="num col-wide">
                            <AbilityGrade n={pl.ovr} />
                          </td>
                          <td className="num">
                            <Stepper
                              key={slot.id}
                              label={'Minutes for ' + pl.name}
                              min={group === 0 ? 1 : 0}
                              max={40}
                              value={slot.minutes}
                              editableInteger
                              disabled={locked}
                              onChange={(minutes) => assign(index, minutes)}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

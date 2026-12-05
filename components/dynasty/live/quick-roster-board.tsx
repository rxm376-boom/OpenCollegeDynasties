'use client';

import type { ReactNode } from 'react';
import { useSort } from '../dense-table';
import { schoolStyle } from '../showcase';
import { Select, Stepper } from '../ui';

type Row = {
  id: string;
  name: string;
  number: number;
  position?: string;
  overall: number;
  slot: number;
};

export function QuickRosterBoard({
  school,
  title,
  rows,
  slots,
  assign,
  controls,
  actions,
  rotation,
}: {
  school: string;
  title: string;
  rows: Row[];
  slots: readonly string[];
  assign: (player: string, slot: number) => void;
  controls?: ReactNode;
  actions: ReactNode;
  rotation?: {
    minutes: Record<string, number>;
    change: (player: string, minutes: number) => void;
  };
}) {
  const table = useSort(
    rows,
    {
      slot: (p) => (p.slot < 0 ? slots.length : p.slot),
      name: (p) => p.name,
      overall: (p) => p.overall,
      minutes: (p) => rotation?.minutes[p.id] ?? 0,
    },
    { asc: ['slot'] },
  );
  const total = rotation && Object.values(rotation.minutes).reduce((sum, n) => sum + n, 0);

  return (
    <div className="lineup-console quick-roster-board" style={schoolStyle(school)}>
      {controls}
      <section className="lineup-panel">
        <header>
          <div>
            <h3>{title}</h3>
            {rotation && <span className="lineup-budget">{total} Minutes</span>}
          </div>
          <div className="lineup-panel-actions">{actions}</div>
        </header>
        <div className="table-wrap dense-table quick-roster-table">
          <table aria-label={title}>
            <thead>
              <tr>
                {table.head('Slot', 'slot', 'quick-roster-slot')}
                {table.head('Player', 'name')}
                {table.head('Overall', 'overall', 'num quick-roster-rating')}
                {rotation && table.head('Minutes', 'minutes', 'num quick-roster-minutes')}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((player) => (
                <tr key={player.id}>
                  <td>
                    <Select
                      className={player.slot < 0 ? 'quick-roster-reserve' : undefined}
                      aria-label={`Slot for ${player.name}`}
                      value={player.slot}
                      onChange={(e) => assign(player.id, Number(e.target.value))}
                    >
                      {player.slot < 0 && (
                        <option value={-1} disabled>
                          Bench
                        </option>
                      )}
                      {slots.map((slot, index) => (
                        <option key={slot} value={index}>
                          {slot}
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td>
                    {player.position ? (
                      <>
                        <strong>{player.name}</strong>
                        <span className="lineup-position">{`#${player.number} · ${player.position}`}</span>
                      </>
                    ) : (
                      <>
                        <span className="lineup-number">{`#${player.number}`}</span>{' '}
                        <strong>{player.name}</strong>
                      </>
                    )}
                  </td>
                  <td className="num lineup-rating">{player.overall}</td>
                  {rotation && (
                    <td className="num lineup-minutes">
                      <Stepper
                        label={`${player.name} Minutes`}
                        value={rotation.minutes[player.id] ?? 0}
                        min={player.slot < 0 ? 0 : 1}
                        max={40}
                        editableInteger
                        onChange={(minutes) => rotation.change(player.id, minutes)}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

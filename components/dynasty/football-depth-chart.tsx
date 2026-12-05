'use client';

import { useState } from 'react';
import * as E from '../../lib/dynasty/engine';
import { STARTERS } from '../../lib/dynasty/portal';
import { footballDepthChart, footballDepthEligible, teamScheme } from '../../lib/dynasty/schemes';
import { Grade } from './app-parts';
import { RosterPortrait } from './portrait';
import { Tabs } from './tabs';
import { Section, Select } from './ui';

const POSITION_TABS = E.POSITIONS.map((position) => [position, position] as const);

export default function FootballDepthChart({
  world: w,
  run,
  busy,
  readOnly,
  person,
}: {
  world: E.World;
  run: (action: E.Action) => Promise<void>;
  busy: boolean;
  readOnly: boolean;
  person: (player: E.Player) => void;
}) {
  const [position, setPosition] = useState('QB');
  const active = footballDepthChart(w, position);
  const redshirts = E.roster(w).filter(
    (p) => p.position === position && !footballDepthEligible(w, p),
  );
  const starterCount = STARTERS[position];
  const groups = [
    { label: 'Starters', players: active.slice(0, starterCount), offset: 0 },
    { label: 'Reserves', players: active.slice(starterCount), offset: starterCount },
    { label: 'Redshirts', players: redshirts, offset: null },
  ];

  function move(index: number, to: number) {
    const ids = active.map((p) => p.id);
    const [id] = ids.splice(index, 1);
    ids.splice(to, 0, id);
    void run({ type: 'setFootballDepth', position, ids });
  }

  return (
    <>
      <Tabs
        label="Depth Chart Positions"
        level={2}
        items={POSITION_TABS}
        value={position}
        onChange={setPosition}
      />
      <Section
        className="football-depth-chart"
        title={`${position} Depth Chart`}
        actions={
          !readOnly && (
            <button
              disabled={busy || !teamScheme(w).depth?.[position]?.length}
              onClick={() => run({ type: 'setFootballDepth', position, ids: [] })}
            >
              Reset to Auto
            </button>
          )
        }
      >
        {active.length || redshirts.length ? (
          <div className="table-wrap dense-table">
            {/* fixed order: each row is the player's assigned depth at this position */}
            <table>
              <thead>
                <tr>
                  <th scope="col">Player</th>
                  <th scope="col" className="col-wide">
                    Class
                  </th>
                  <th scope="col" className="num">
                    Ability
                  </th>
                  <th scope="col" className="num">
                    Depth
                  </th>
                </tr>
              </thead>
              {groups
                .filter((group) => group.players.length > 0)
                .map(({ label, players, offset }) => (
                  <tbody key={label}>
                    <tr className="subtotal">
                      <th scope="rowgroup" colSpan={4}>
                        {label}
                      </th>
                    </tr>
                    {players.map((p, i) => {
                      const index = offset === null ? null : offset + i;
                      return (
                        <tr key={p.id}>
                          <td>
                            <button className="name-link portrait-cell" onClick={() => person(p)}>
                              <RosterPortrait world={w} player={p} size={30} />
                              <span>{p.name}</span>
                            </button>
                          </td>
                          <td className="col-wide">{E.footballClass(p)}</td>
                          <td className="num">
                            <Grade letter={E.grade(p.ability)} />
                          </td>
                          <td className="num row-actions">
                            {index === null ? (
                              '—'
                            ) : readOnly ? (
                              index + 1
                            ) : (
                              <Select
                                aria-label={`Depth for ${p.name}`}
                                disabled={busy || active.length < 2}
                                value={index}
                                onChange={(e) => move(index, Number(e.target.value))}
                              >
                                {active.map((player, rank) => (
                                  <option key={player.id} value={rank}>
                                    {rank + 1}
                                  </option>
                                ))}
                              </Select>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                ))}
            </table>
          </div>
        ) : (
          <p className="empty-state">No players at this position.</p>
        )}
      </Section>
    </>
  );
}

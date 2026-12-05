'use client';
import { useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Clock3 } from 'lucide-react';
import type { Sport } from '../../../lib/dynasty/calendar';
import { useSort } from '../dense-table';
import { Notice } from '../overlay';
import { schoolStyle } from '../showcase';
import { Pips } from '../ui';
import './game-management.css';

export type LineupPlayer = {
  id: string;
  name: string;
  number: number;
  position: string;
  overall: number;
  fouls?: number;
  stamina?: number;
  portrait?: ReactNode;
  detail?: string;
  status?: string;
};
export type LineupSlot = {
  key: string;
  label?: string;
  player: LineupPlayer;
  reserves: LineupPlayer[];
  pending?: LineupPlayer;
};

/** Current game energy on the shared five-pip scale. */
export const staminaPips = (energy: number) => Math.max(0, Math.min(5, Math.round(energy * 5)));

export function PlayerSpotlight({ player, label }: { player: LineupPlayer; label: string }) {
  return (
    <div className="lineup-spotlight">
      <div className="lineup-art" aria-hidden="true">
        {player.portrait ?? <b>{player.number}</b>}
      </div>
      <div className="lineup-player-copy">
        <span className="lineup-eyebrow">{label}</span>
        <strong>{player.name}</strong>
        <span>{`#${player.number} · ${player.position}`}</span>
        {player.detail && <span>{player.detail}</span>}
      </div>
      <span className="game-overall">
        <b>{player.overall}</b> OVR
      </span>
    </div>
  );
}

export function PauseLineup({
  sport,
  school,
  slots,
  apply,
  changeUnit,
}: {
  sport: Sport;
  school: string;
  slots: LineupSlot[];
  apply: (slot: LineupSlot, player: LineupPlayer) => boolean;
  changeUnit?: ReactNode;
}) {
  const [spot, setSpot] = useState('');
  const [reserveId, setReserveId] = useState('');
  const [unavailable, setUnavailable] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const confirm = useRef<HTMLButtonElement>(null);
  const activeTable = useRef<HTMLDivElement>(null);
  const slot = slots.find((s) => s.key === spot) ?? slots[0];
  const reserve = slot?.reserves.find((p) => p.id === reserveId && p.id !== slot.pending?.id);
  const bench = useSort(
    slot?.reserves ?? [],
    {
      name: (p) => p.name,
      fouls: (p) => p.fouls ?? 0,
      overall: (p) => p.overall,
      stamina: (p) => p.stamina ?? null,
    },
    { asc: ['fouls'] },
  );
  if (!slot) return <p className="empty-state">No Lineup Available</p>;
  const activeTitle = sport === 'football' ? 'On the Field' : 'On the Floor';
  const nextPlayer = reserve ?? slot.pending;
  const pickSpot = (key: string) => {
    setSpot(key);
    setReserveId('');
  };
  const applyReserve = () => {
    if (!reserve) return;
    if (!apply(slot, reserve)) return setUnavailable(true);
    setAnnouncement(`${reserve.name} for ${slot.player.name}`);
    setReserveId('');
    requestAnimationFrame(() =>
      activeTable.current
        ?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
        ?.focus({ preventScroll: true }),
    );
  };
  return (
    <div className="lineup-console" style={schoolStyle(school)}>
      {changeUnit}
      <div className="lineup-comparison">
        <PlayerSpotlight player={slot.player} label={slot.label ?? slot.player.position} />
        {nextPlayer && (
          <>
            <ArrowRight className="lineup-arrow" aria-hidden="true" />
            <PlayerSpotlight player={nextPlayer} label={reserve ? 'Selected Reserve' : 'Queued'} />
          </>
        )}
      </div>
      <div className="lineup-tables">
        <section className="lineup-panel">
          <header>
            <h3>{activeTitle}</h3>
          </header>
          <div ref={activeTable} className="lineup-table table-wrap dense-table">
            {/* fixed order: lineup slots follow the sport's formation and position order */}
            <table aria-label={activeTitle}>
              <thead>
                <tr>
                  <th scope="col">Slot</th>
                  <th scope="col">Player</th>
                  <th scope="col" className="num">
                    Overall
                  </th>
                  <th scope="col">Stamina</th>
                </tr>
              </thead>
              <tbody>
                {slots.map((s) => (
                  <tr
                    key={s.key}
                    className={slot === s ? 'pickable picked' : 'pickable'}
                    onClick={() => pickSpot(s.key)}
                  >
                    <td>{s.label ?? s.player.position}</td>
                    <td>
                      <button
                        type="button"
                        className="name-link"
                        aria-pressed={slot === s}
                        onClick={() => pickSpot(s.key)}
                      >
                        <span className="lineup-number">{`#${s.player.number}`}</span>
                        <span>{s.player.name}</span>
                      </button>
                      {(s.pending || s.player.status) && (
                        <span className="lineup-row-status">
                          {s.pending && <Clock3 size={16} aria-hidden="true" />}
                          {s.pending ? `${s.pending.name} Queued` : s.player.status}
                        </span>
                      )}
                    </td>
                    <td className="num lineup-rating">{s.player.overall}</td>
                    <td>
                      {s.player.stamina === undefined ? (
                        '—'
                      ) : (
                        <Pips value={s.player.stamina} max={5} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="lineup-panel">
          <header>
            <h3>Bench</h3>
            {reserve && (
              <button type="button" className="small primary" ref={confirm} onClick={applyReserve}>
                Sub In
              </button>
            )}
          </header>
          <div className="lineup-table table-wrap dense-table">
            <table aria-label="Bench">
              <thead>
                <tr>
                  {bench.head('Player', 'name')}
                  {bench.head('Overall', 'overall', 'num')}
                  {sport === 'mbb' && bench.head('PF', 'fouls', 'num', 'Personal fouls')}
                  {bench.head('Stamina', 'stamina')}
                </tr>
              </thead>
              <tbody>
                {bench.rows.map((p) => {
                  const queued = slot.pending?.id === p.id;
                  const select = () => {
                    if (!queued) setReserveId(p.id);
                  };
                  return (
                    <tr
                      key={p.id}
                      className={reserve?.id === p.id ? 'pickable picked' : 'pickable'}
                      onClick={select}
                    >
                      <td>
                        <button
                          type="button"
                          className="name-link"
                          disabled={queued}
                          aria-pressed={reserve?.id === p.id}
                          onClick={(e) => {
                            select();
                            if (e.detail === 0)
                              requestAnimationFrame(() => confirm.current?.focus());
                          }}
                        >
                          <span className="lineup-number">{`#${p.number}`}</span>
                          <span>{p.name}</span>
                        </button>
                        {(queued || p.status) && (
                          <span className="lineup-row-status">
                            {queued && <Clock3 size={16} aria-hidden="true" />}
                            {queued ? 'Queued' : p.status}
                          </span>
                        )}
                      </td>
                      <td className="num lineup-rating">{p.overall}</td>
                      {sport === 'mbb' && <td className="num">{p.fouls ?? '—'}</td>}
                      <td>{p.stamina === undefined ? '—' : <Pips value={p.stamina} max={5} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!bench.rows.length && <p className="empty-state">No Eligible Players</p>}
          </div>
        </section>
      </div>
      <span className="sr-only" role="status">
        {announcement}
      </span>
      {unavailable && (
        <Notice
          tone="negative"
          title="Player Unavailable"
          message="Choose another player."
          close={() => setUnavailable(false)}
        />
      )}
    </div>
  );
}

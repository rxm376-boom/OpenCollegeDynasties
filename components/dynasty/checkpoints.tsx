'use client';
import { Notice } from './overlay';
import { Change, Facts, Readout } from './ui';
import { SchoolName } from './school-logo';
import { useEffect, useState } from 'react';
import * as E from '../../lib/dynasty/engine';
import * as Store from '../../lib/dynasty/store';
export default function Checkpoints({
  world: w,
  branch,
  readOnly,
}: {
  world: E.World;
  /** Branches a new dynasty from the checkpoint with this id. */
  branch: (checkpointId: string) => void;
  readOnly: boolean;
}) {
  const [items, setItems] = useState<Awaited<ReturnType<typeof Store.checkpoints>>>([]),
    [selected, setSelected] = useState<E.World | null>(null),
    [selectedId, setSelectedId] = useState(''),
    [error, setError] = useState('');
  useEffect(() => {
    Store.checkpoints(w.id)
      .then(setItems)
      .catch((e) => setError(e.message));
  }, [w.id]);
  const games = new Map(w.season.games.map((g) => [g.id, g])),
    changed =
      selected?.season.games.filter((g) => {
        const now = games.get(g.id);
        return !now || now.week !== g.week || now.home !== g.home || now.winner !== g.winner;
      }) || [],
    moves =
      selected?.schools.filter(
        (s) => E.conferenceOf(selected, s.name)?.id !== E.conferenceOf(w, s.name)?.id,
      ) || [];
  return (
    <>
      <div className="menu-list">
        {items.map((i) => (
          <button
            key={i.id}
            onClick={async () => {
              try {
                setSelected(await Store.readCheckpoint(i.id));
                setSelectedId(i.id);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            {i.name}
            <small>{new Date(i.date).toLocaleString()}</small>
          </button>
        ))}
      </div>
      {!items.length && <p className="empty-state">No checkpoints yet.</p>}
      {selected && (
        <section className="decision-preview">
          <h3>{`${selected.year} ${E.phaseLabel[selected.phase]}, week ${selected.week}`}</h3>
          <p>
            {`${moves.length} membership differences · ${changed.length} differing matchups / results`}
          </p>
          <Readout
            items={[
              {
                label: 'School Funds',
                value: (
                  <Change
                    from={E.money(E.schoolOf(selected).cash)}
                    to={E.money(E.schoolOf(w).cash)}
                  />
                ),
              },
              {
                label: 'Roster',
                value: <Change from={E.roster(selected).length} to={E.roster(w).length} />,
              },
              {
                label: 'Player Budget',
                value: (
                  <Change
                    from={E.money(E.schoolOf(selected).nil)}
                    to={E.money(E.schoolOf(w).nil)}
                  />
                ),
              },
            ]}
          />
          <h3>Changed games</h3>
          {changed.slice(0, 100).map((g) => (
            <p key={g.id}>
              <SchoolName name={g.away} /> at <SchoolName name={g.home} />
              <Facts
                items={[
                  { label: 'Week', value: g.week },
                  {
                    label: 'Winner',
                    value: g.winner ? <SchoolName name={g.winner} /> : 'Unpicked',
                  },
                  {
                    label: 'Now',
                    value: games.get(g.id)
                      ? 'Week ' +
                        games.get(g.id)!.week +
                        ', ' +
                        (games.get(g.id)!.winner || 'unpicked')
                      : 'Not scheduled',
                  },
                ]}
              />
            </p>
          ))}
          <div className="action-row">
            <button disabled={readOnly} onClick={() => branch(selectedId)}>
              Branch from this copy
            </button>
          </div>
        </section>
      )}
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
    </>
  );
}

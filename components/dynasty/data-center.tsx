'use client';
import { ConferenceCell, SchoolCell, SortHeader } from './dense-table';
import { SchoolLogo } from './school-logo';
import { useEffect, useRef, useState } from 'react';
import * as E from '../../lib/dynasty/engine';
import * as HO from '../../lib/dynasty/hoops';
import D from '../../lib/dynasty/reference-engine';
import { Tabs } from './tabs';
import { Readout, ReadoutRow } from './ui';
const metrics = [
  ['enrollment', 'Enrollment'],
  ['endowment', 'Endowment'],
  ['athleticsRevenue', 'Athletics revenue'],
  ['stadiumCapacity', 'Stadium seats'],
] as const;
/** The active universe's school facts by name: a universe file's figures replace the game's. */
const schoolFacts = () => E.DATA.schools as unknown as Record<string, unknown>[];
const fmt = (v: unknown, key: string) =>
  typeof v === 'number'
    ? key === 'endowment' || key === 'athleticsRevenue'
      ? E.money(v)
      : Math.round(v).toLocaleString()
    : '—';
/** A school's reference facts; `place` is off where the city already heads the card. */
export function SchoolFacts({ name, place = true }: { name: string; place?: boolean }) {
  const f = E.schoolFact(name) as unknown as Record<string, unknown>,
    all = schoolFacts();
  return (
    <>
      <Readout>
        {place && <ReadoutRow label="Location" value={String(f.city) + ', ' + String(f.state)} />}
        {!!f.control && <ReadoutRow label="Type" value={String(f.control)} />}
        {metrics.map(([key, label]) => {
          const records = all.filter((r) => typeof r[key] === 'number'),
            value = f[key],
            rank =
              typeof value === 'number'
                ? 1 + records.filter((r) => Number(r[key]) > value).length
                : null;
          return (
            <ReadoutRow
              key={key}
              label={label}
              value={fmt(value, key)}
              note={rank ? rank + ' of ' + records.length + ' schools' : undefined}
            />
          );
        })}
      </Readout>
    </>
  );
}
export function FootprintMap({
  teams,
  profile,
  color = 'var(--text-muted)',
  name = 'Conference',
}: {
  teams: string[];
  profile?: (n: string) => void;
  color?: string;
  name?: string;
}) {
  const [data, setData] = useState<{
      states: { state: string; path: string; name: string }[];
      schools: { name: string; state: string; xy: number[] }[];
    } | null>(null),
    [box, setBox] = useState([0, 40, 1000, 500]),
    drag = useRef<{ x: number; y: number; box: number[] } | null>(null);
  useEffect(() => {
    let active = true;
    fetch('/dynasty-map.json')
      .then((r) => r.json())
      .then((d) => {
        if (active) setData(d as NonNullable<typeof data>);
      });
    return () => {
      active = false;
    };
  }, []);
  if (!data) return <p>Loading map…</p>;
  // The map file is keyed by school id; show each in the active names.
  const schools = data.schools
      .map((s) => ({ ...s, name: E.activeName(s.name) }))
      .filter((s) => teams.includes(s.name)),
    states = new Set(schools.map((s) => s.state));
  function zoom(f: number) {
    setBox((b) => {
      const width = Math.min(2400, Math.max(90, b[2] * f)),
        height = width / 2;
      return [b[0] + (b[2] - width) / 2, b[1] + (b[3] - height) / 2, width, height];
    });
  }
  function fit() {
    if (!schools.length) return;
    const xs = schools.map((s) => s.xy[0]),
      ys = schools.map((s) => s.xy[1]),
      width = Math.max(
        180,
        Math.max(...xs) - Math.min(...xs) + 90,
        (Math.max(...ys) - Math.min(...ys) + 90) * 2,
      ),
      height = width / 2;
    setBox([
      (Math.max(...xs) + Math.min(...xs) - width) / 2,
      (Math.max(...ys) + Math.min(...ys) - height) / 2,
      width,
      height,
    ]);
  }
  return (
    <section className="panel footprint-map">
      <div className="section-heading">
        <h3>{`${name} footprint`}</h3>
        <div className="map-actions">
          <button type="button" aria-label="Zoom map in" onClick={() => zoom(0.75)}>
            +
          </button>
          <button type="button" aria-label="Zoom map out" onClick={() => zoom(1.333)}>
            −
          </button>
          <button type="button" onClick={fit}>
            Fit schools
          </button>
          <button type="button" onClick={() => setBox([0, 40, 1000, 500])}>
            US
          </button>
        </div>
      </div>
      <svg
        viewBox={box.join(' ')}
        role="group"
        aria-label="Member states and school locations"
        style={{ touchAction: 'none' }}
        onPointerDown={(e) => {
          if ((e.target as Element).closest('[data-map-school]')) return;
          drag.current = { x: e.clientX, y: e.clientY, box: [...box] };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const scale = d.box[2] / e.currentTarget.getBoundingClientRect().width;
          setBox([
            d.box[0] - (e.clientX - d.x) * scale,
            d.box[1] - (e.clientY - d.y) * scale,
            d.box[2],
            d.box[3],
          ]);
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        {data.states.map((s) => (
          <path
            key={s.state}
            d={s.path}
            style={{
              fill: states.has(s.state) ? color : 'var(--surface-sunken)',
              stroke: 'var(--surface)',
            }}
            fillOpacity={states.has(s.state) ? 0.65 : 1}
            strokeWidth={box[2] / 1000}
          >
            <title>{s.name}</title>
          </path>
        ))}
        {schools.map((s) => {
          const size = (box[2] / 1000) * 27;
          return (
            <g
              key={s.name}
              data-map-school="true"
              transform={`translate(${s.xy[0]},${s.xy[1]})`}
              role="button"
              tabIndex={0}
              aria-label={'Open ' + s.name + ' profile'}
              onClick={() => profile?.(s.name)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  profile?.(s.name);
                }
              }}
            >
              <rect
                x={-size / 2 - 2}
                y={-size / 2 - 2}
                width={size + 4}
                height={size + 4}
                rx={size / 5}
                style={{ fill: 'var(--glare)', stroke: color }}
              />
              <image
                href={E.schoolFact(s.name).logo}
                x={-size / 2}
                y={-size / 2}
                width={size}
                height={size}
              />
              <title>{s.name}</title>
            </g>
          );
        })}
      </svg>
      <p className="fine-print">{`${states.size} member states · ${schools.length} campuses`}</p>
      <div className="map-school-list">
        {schools.map((s) => (
          <button type="button" key={s.name} onClick={() => profile?.(s.name)}>
            <SchoolLogo name={s.name} size={24} />
            {s.name}
            <small>{s.state}</small>
          </button>
        ))}
      </div>
    </section>
  );
}
export default function DataCenter({
  world: w,
  profile,
  initialConference = '',
  conferences = w.conferences,
  facts,
  venue = 'Stadium seats',
}: {
  world: E.World;
  profile: (n: string) => void;
  initialConference?: string;
  /** Another sport's conferences (basketball's), and its schools' facts with the venue's seats
   * under `stadiumCapacity`, named by `venue`. */
  conferences?: { id: string; name: string; tier?: string; teams: string[]; color?: string }[];
  facts?: Record<string, Record<string, unknown>>;
  venue?: string;
}) {
  const [view, setView] = useState('schools'),
    // the map opens on your conference; a conference clicked in its rows shows that footprint
    [conference, setConference] = useState(
      initialConference ||
        conferences.find((c) => c.teams.includes(w.hoops && facts ? HO.hoopsUser(w) : w.user))
          ?.id ||
        conferences[0]?.id,
    ),
    [sortKey, setSortKey] = useState('athleticsRevenue'),
    [direction, setDirection] = useState('desc');
  // The world's conferences list schools by their active names.
  const named = facts ?? Object.fromEntries(schoolFacts().map((f) => [String(f.name), f])),
    all = D.rows(conferences, named, { view, figures: 'total' }),
    rows = D.rows(conferences, named, { view, figures: 'total', sortKey, direction }),
    defs = [
      { key: 'name', label: view === 'schools' ? 'School' : 'Conference' },
      ...(view === 'conferences'
        ? [{ key: 'count', label: 'Schools' }]
        : [
            { key: 'conference', label: 'Conference' },
            { key: 'state', label: 'State' },
            { key: 'city', label: 'City' },
            { key: 'control', label: 'Public / private' },
          ]),
      ...metrics.map(([key, label]) => ({
        key,
        label: key === 'stadiumCapacity' ? venue : label,
      })),
    ],
    shown = defs,
    selected = conferences.find((c) => c.id === conference);
  return (
    <div className="data-center">
      <Tabs
        level={2}
        label="Stats rows"
        value={view as 'schools' | 'conferences'}
        onChange={(v) => {
          setView(v);
        }}
        items={[
          ['schools', 'Schools'],
          ['conferences', 'Conferences'],
        ]}
      />
      {selected && (
        <FootprintMap
          teams={selected.teams}
          name={selected.name}
          color={selected.color}
          profile={profile}
        />
      )}
      <div className="table-wrap dense-table">
        <table>
          <thead>
            <tr>
              {shown.map((c) => (
                <SortHeader
                  key={c.key}
                  label={c.label}
                  k={c.key}
                  sort={sortKey}
                  dir={direction as 'asc' | 'desc'}
                  className={metrics.some((m) => m[0] === c.key) ? 'num' : undefined}
                  onSort={(k) => {
                    setSortKey(k);
                    setDirection(sortKey === k && direction === 'desc' ? 'asc' : 'desc');
                  }}
                />
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                {shown.map((c) => (
                  <td
                    key={c.key}
                    className={metrics.some((m) => m[0] === c.key) ? 'num' : undefined}
                  >
                    {c.key === 'name' ? (
                      <button
                        className="name-link"
                        onClick={() => (view === 'schools' ? profile(r.name) : setConference(r.id))}
                      >
                        {view === 'schools' ? (
                          <SchoolCell name={r.name} />
                        ) : (
                          <ConferenceCell
                            world={w}
                            name={r.name}
                            conferences={conferences as E.Conference[]}
                          />
                        )}
                      </button>
                    ) : metrics.some((m) => m[0] === c.key) ? (
                      <>
                        {fmt(r[c.key], c.key)}
                        {typeof r[c.key] === 'number' && (
                          <small>
                            {`${D.rankings(all, c.key)[r.id]?.rank} of ${D.rankings(all, c.key)[r.id]?.total}`}
                          </small>
                        )}
                        {view === 'conferences' && (
                          <small>
                            {r.coverage?.[c.key]} / {r.count} reporting
                          </small>
                        )}
                      </>
                    ) : (
                      String(r[c.key] ?? '—')
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="empty-state">No matching schools.</p>}
      </div>
    </div>
  );
}

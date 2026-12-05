'use client';
// The venue board: a school's Football Stadium or Basketball Arena as a 3D picture of its campus,
// its facts, and every piece it can build next as one table. Picking a piece shows the venue as it
// would stand once that piece opens, the price and how to pay. Both sports use the same board.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Armchair, Building2, Hammer, Megaphone, MonitorPlay, Sofa, Users } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import { useSort } from './dense-table';
import { ListDetail } from './list-detail';
import { ProjectFunding } from './treasury';
import { PanelActions, Pips, Readout, Section, StatusFlag } from './ui';
import { onFootballBudget } from '../../lib/dynasty/hoops/index';
import { campusSpec, shotFor, withBuild } from './campus/from-world';
import type { CampusSpec, StandZone } from './campus/spec';
import type { ShotName, Spots } from './campus/picture';

type Run = (a: E.Action) => Promise<void>;

/**
 * A still 3D picture of a school's campus from one of the game's shots. It is rendered once in
 * the browser and kept as an image; a spinner holds its place until it lands.
 */
export function CampusPicture({
  spec,
  shot,
  label,
  parts,
}: {
  spec: CampusSpec;
  shot: ShotName;
  label: string;
  /** Parts of the venue to mark on the picture: their names, the one picked, and what a tap does. */
  parts?: {
    names: Record<StandZone, string>;
    picked: StandZone | null;
    pick: (z: StandZone | null) => void;
  };
}) {
  const box = useRef<HTMLDivElement>(null),
    [size, setSize] = useState<[number, number] | null>(null),
    // the picture drawn for one spec, shot and size; a different one is still being built
    [drawn, setDrawn] = useState<{ for: string; url: string; spots: Spots } | null>(null),
    key = JSON.stringify(spec),
    wanted = size ? `${key}|${shot}|${size[0]}x${size[1]}` : '',
    src = drawn && drawn.for === wanted ? drawn.url : null,
    spots: Spots = drawn && drawn.for === wanted ? drawn.spots : {};
  useLayoutEffect(() => {
    const w = Math.max(320, Math.round((box.current?.clientWidth ?? 800) / 40) * 40);
    setSize([w, Math.round(w * 0.5)]);
  }, []);
  useEffect(() => {
    if (!size) return;
    let live = true;
    import('./campus/picture')
      .then(({ picture }) => picture(spec, shot, size[0], size[1]))
      .then((p) => {
        if (live) setDrawn({ for: wanted, url: p.url, spots: p.spots });
      })
      .catch(() => {
        if (live) setDrawn({ for: wanted, url: '', spots: {} });
      });
    return () => {
      live = false;
    };
    // the spec's content, not its identity, decides the picture
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, shot, size]);
  const picture = (
    <div className="campus-picture" ref={box}>
      {src ? (
        <img src={src} alt={label} width={size?.[0]} height={size?.[1]} />
      ) : src === '' ? (
        <div className="empty-state">{`No picture of the ${label.toLowerCase()}.`}</div>
      ) : (
        <div className="campus-picture-wait" role="status">
          <span className="spinner" />
          {` Building the ${label.toLowerCase()}…`}
        </div>
      )}
    </div>
  );
  if (!parts) return picture;
  // each part is pinned where it stands on a wide picture, and sits in a row under it on a phone
  return (
    <div className="campus-figure">
      {picture}
      {src && (
        <div className="campus-spots">
          {(['south', 'north', 'east', 'west'] as StandZone[]).map((z) => {
            const at = spots[z];
            return (
              <button
                key={z}
                className={'campus-spot' + (at ? '' : ' off-picture')}
                aria-pressed={parts.picked === z}
                style={at ? ({ '--x': at[0], '--y': at[1] } as CSSProperties) : undefined}
                onClick={() => parts.pick(parts.picked === z ? null : z)}
              >
                {parts.names[z]}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const ICONS: Record<E.VenuePiece, typeof Building2> = {
  deck: Building2,
  premium: Armchair,
  students: Megaphone,
  renovation: Hammer,
  board: MonitorPlay,
  concourse: Users,
  lounge: Sofa,
};
/** Reasons a piece can't be built here now or ever (a part too new to renovate): those rows
 * don't show at all. */
const NEVER = ['Fully built.', 'A student section goes on an end.', 'This part is still new.'];

/** A part's name on the picture: the side or the end it is. */
const SHORT: Record<StandZone, string> = {
  south: 'South',
  north: 'North',
  east: 'East',
  west: 'West',
};
const keyOf = (p: { slot: string; piece: string }) => p.slot + ':' + p.piece;
const partOf = (sport: E.VenueSport, slot: E.VenueSlot) =>
  E.isVenueZone(slot) ? E.ZONE_LABEL[sport][slot] : 'Venue-Wide';

/** What a piece adds once open, as a short fact for its row: a level reads as pips. */
function adds(v: E.Venue, p: E.VenuePlan) {
  const a = E.venueAdded(v, p.slot, p.piece, p.level);
  if (a.level) return <Pips value={a.level.value} max={a.level.max} />;
  // a renovation says how old the part it renews is
  if (p.piece === 'renovation' && E.isVenueZone(p.slot))
    return `Like New, From ${Math.round(v.zones[p.slot].age)} Seasons`;
  return a.value.startsWith('+') ? `${a.value} ${a.caption.toLowerCase()}` : a.value;
}

export function VenueBoard({
  world: w,
  sport,
  school,
  run,
  readOnly,
  busy,
}: {
  world: E.World;
  sport: E.VenueSport;
  school: string;
  run: Run;
  readOnly: boolean;
  busy: boolean;
}) {
  const v = E.venueOf(w, sport, school),
    name = E.VENUE_NAME[sport],
    shot: ShotName = sport === 'football' ? 'stadium' : 'court',
    crowd = E.venueGameDays(w, sport, school),
    away = Math.max(0, crowd.wanted - crowd.sold),
    [part, setPart] = useState<StandZone | null>(null),
    plans = E.venuePlans(w, sport, school).filter(
      (p) => !NEVER.includes(p.blocked ?? '') && (!part || p.slot === part),
    ),
    [key, setKey] = useState<string | null>(null),
    picked = plans.find((p) => keyOf(p) === key),
    { rows, head } = useSort(plans, {
      part: (p) => partOf(sport, p.slot),
      build: (p) => p.label,
      cost: (p) => p.cost,
      opens: (p) => p.finish,
      payback: (p) => p.payback ?? 99,
    }),
    closed = E.venueClosedSeats(v),
    premium = E.VENUE_ZONES.reduce((n, z) => n + v.zones[z].premium * E.venuePremiumSeats(v, z), 0),
    b = v.build;
  return (
    <>
      <Section title={name}>
        <CampusPicture
          spec={campusSpec(w, school)}
          shot={shot}
          label={name}
          parts={{ names: SHORT, picked: part, pick: setPart }}
        />
        <Readout
          items={[
            {
              label: 'Seats',
              value: E.venueSeats(v).toLocaleString('en-US'),
              note: closed ? `${closed.toLocaleString('en-US')} closed for building` : undefined,
            },
            { label: 'Premium Seats', value: premium.toLocaleString('en-US') },
            {
              label: sport === 'football' ? 'Video Board' : 'Center-Hung Board',
              value: <Pips value={v.board} max={E.VENUE_MAX.board} />,
            },
            {
              label: 'Concourse',
              value: <Pips value={v.concourse} max={E.VENUE_MAX.concourse} />,
            },
            {
              label: 'Recruit Lounge',
              value: <Pips value={v.lounge} max={E.VENUE_MAX.lounge} />,
            },
            {
              label: 'Student Section',
              value: v.students ? (
                <span className="level-effect">
                  <Pips value={v.section} max={E.VENUE_MAX.students} />
                  {E.ZONE_LABEL[sport][v.students]}
                </span>
              ) : (
                'None'
              ),
            },
            {
              label: 'Average Age',
              value: `${Math.round(E.venueAge(v))} seasons`,
            },
            {
              label: 'Home Crowd',
              value: crowd.sold.toLocaleString('en-US'),
              note: away ? `${away.toLocaleString('en-US')} turned away` : undefined,
            },
            ...(b
              ? [
                  {
                    label: 'Building',
                    value: `${partOf(sport, b.slot)} ${E.venuePieceLabel(sport, b.slot, b.piece)}`,
                    note: `Opens for ${b.finish}`,
                  },
                ]
              : []),
          ]}
        />
      </Section>
      <ListDetail
        title={picked ? `${partOf(sport, picked.slot)} ${picked.label}` : ''}
        heading={
          picked &&
          (() => {
            const Icon = ICONS[picked.piece];
            return (
              <>
                <Icon size={18} aria-hidden="true" />
                {` ${partOf(sport, picked.slot)} ${picked.label}`}
              </>
            );
          })()
        }
        close={() => setKey(null)}
        empty={<p>No build picked</p>}
        detail={
          picked && (
            <div className="project-detail" key={keyOf(picked)}>
              <CampusPicture
                spec={campusSpec(w, school, {
                  sport,
                  venue: withBuild(v, picked.slot, picked.piece, picked.level),
                })}
                shot={shotFor(sport, picked.slot, picked.piece)}
                label={name}
              />
              <Readout
                items={[
                  { label: 'Adds', value: adds(v, picked) },
                  {
                    label: 'Cost',
                    value: E.money(picked.cost),
                    note: picked.donors
                      ? `${E.money(picked.donors)} from boosters in a donor campaign`
                      : undefined,
                  },
                  { label: 'Opens', value: picked.finish },
                  ...(picked.closes
                    ? [{ label: 'Seats Closed', value: picked.closes.toLocaleString('en-US') }]
                    : []),
                  { label: 'Added Upkeep', value: E.money(picked.upkeep) },
                  {
                    label: 'Pays Back',
                    value: picked.payback
                      ? `${picked.payback} ${picked.payback === 1 ? 'season' : 'seasons'}`
                      : 'Never',
                    note: picked.donors && picked.payback ? 'With a donor campaign' : undefined,
                  },
                ]}
              />
              {picked.blocked ? (
                <StatusFlag tone="negative">{picked.blocked}</StatusFlag>
              ) : (
                !readOnly &&
                (sport === 'basketball' && !onFootballBudget(w, school) ? (
                  <PanelActions>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={async () => {
                        await run({
                          type: 'venueBuild',
                          sport,
                          slot: picked.slot,
                          piece: picked.piece,
                        });
                        setKey(null);
                      }}
                    >
                      {`Build for ${E.money(picked.cost)}`}
                    </button>
                  </PanelActions>
                ) : (
                  <ProjectFunding
                    world={w}
                    project={{ type: 'venueBuild', sport, slot: picked.slot, piece: picked.piece }}
                    run={run}
                    close={() => setKey(null)}
                    disabled={busy}
                  />
                ))
              )}
            </div>
          )
        }
        list={
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {head('Part', 'part')}
                  {head('Build', 'build')}
                  <th className="col-wide">Adds</th>
                  {head('Cost', 'cost', 'num')}
                  {head('Opens', 'opens', 'num col-wide')}
                  {head('Pays Back', 'payback', 'num col-wide')}
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const Icon = ICONS[p.piece];
                  return (
                    <tr
                      key={keyOf(p)}
                      className={'pickable' + (keyOf(p) === key ? ' picked' : '')}
                      onClick={() => setKey(keyOf(p))}
                    >
                      <td>{partOf(sport, p.slot)}</td>
                      <td>
                        <button
                          className="name-link"
                          aria-pressed={keyOf(p) === key}
                          onClick={(e) => {
                            e.stopPropagation();
                            setKey(keyOf(p));
                          }}
                        >
                          <Icon size={18} aria-hidden="true" />
                          {` ${p.label}`}
                        </button>
                      </td>
                      <td className="col-wide">{adds(v, p)}</td>
                      <td className={'num' + (p.blocked ? ' down' : '')}>{E.money(p.cost)}</td>
                      <td className="num col-wide">{p.finish}</td>
                      <td className="num col-wide">
                        {p.payback ? `${p.payback} ${p.payback === 1 ? 'season' : 'seasons'}` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        }
      />
    </>
  );
}

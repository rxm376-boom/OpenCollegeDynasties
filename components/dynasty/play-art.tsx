'use client';
// The chalkboard: a play or a defensive call drawn from the playbook itself. Every player stands
// where his alignment puts him, and the side being called draws its real jobs: routes leg by
// leg, blocks by rule, the carrier's path, rush lanes, zone drops and man matchups.
import type {
  Alignment,
  DefenseAssignment,
  Formation,
  Gap,
  Label,
  LiveCall,
  LivePlay,
  LiveUnit,
  OffenseAssignment,
  OffenseSpot,
  Spot,
  Zone,
} from '../../lib/dynasty/live/football';
import { useId, type ReactNode } from 'react';
import { alignAgainst } from '../../lib/dynasty/plays';
import { SPECIAL } from '../../lib/dynasty/plays/special';
import './play-art.css';

/** Yards to drawing units; the line of scrimmage sits at LOS, the offense below it. */
const S = 5.4,
  W = 300,
  H = 170,
  LOS = 120;
const X = (z: number) => Math.max(6, Math.min(W - 6, W / 2 + z * S)),
  Y = (x: number) => Math.max(4, Math.min(H - 4, LOS - x * S)),
  pt = (p: Spot) => `${X(p.z).toFixed(1)} ${Y(p.x).toFixed(1)}`,
  line = (points: Spot[]) => 'M' + points.map(pt).join(' L');
/** A formation or a front alone: twelve yards of the field. */
const FOCUS_H = 12 * S;
const GAP_Z: Record<Gap, number> = { A: 0.65, B: 1.95, C: 3.4, D: 5.4 };
/** Where each zone drop lands, downfield and across (the side sets the sign). */
const ZONE: Record<Zone, { x: number; z: number; rx: number; ry: number }> = {
  'deep-half': { x: 15, z: 10, rx: 9, ry: 3.4 },
  'deep-third': { x: 16, z: 15, rx: 6.5, ry: 3.4 },
  'deep-quarter': { x: 15, z: 6, rx: 5, ry: 3.2 },
  'deep-middle': { x: 16, z: 0, rx: 6.5, ry: 3.4 },
  flat: { x: 4, z: 15, rx: 4.5, ry: 2.6 },
  cloud: { x: 4, z: 15, rx: 4.5, ry: 2.6 },
  'curl-flat': { x: 7, z: 12, rx: 4.5, ry: 2.6 },
  'hook-curl': { x: 8, z: 7, rx: 4, ry: 2.6 },
  hook: { x: 7, z: 3, rx: 3.6, ry: 2.4 },
  'middle-hook': { x: 8, z: 0, rx: 4, ry: 2.6 },
  seam: { x: 9, z: 6, rx: 3.4, ry: 2.6 },
  robber: { x: 10, z: 0, rx: 4, ry: 2.6 },
  hole: { x: 9, z: 0, rx: 4, ry: 2.6 },
  'deep-hole': { x: 12, z: 0, rx: 4.5, ry: 2.8 },
};
/** Receivers by number against a standard pro set, for a defense drawn without an offense. */
const REF: Partial<Record<Label, Spot>> = {
  S1: { x: -0.7, z: 14 },
  S2: { x: -1.6, z: 9 },
  S3: { x: -1.6, z: 5.5 },
  W1: { x: -0.7, z: -14 },
  W2: { x: -1.6, z: -9 },
  B: { x: -5, z: 0 },
};

/** A defense's adjustments at the line, as the drawing shows them. */
export type ArtAdjust = { slide?: number; walk?: number; show?: 1 | 2 };

const sign = (n: number) => (n < 0 ? -1 : 1);

function shown(players: Alignment[], a: ArtAdjust | undefined): Alignment[] {
  if (!a) return players;
  let list = players.map((p) => ({ ...p, at: { ...p.at } }));
  if (a.slide)
    list = list.map((p) =>
      p.position === 'DL' || p.position === 'LB'
        ? { ...p, at: { ...p.at, z: p.at.z + a.slide! * 1.3 } }
        : p,
    );
  const safeties = list
    .filter((p) => p.position === 'S' && p.at.x >= 8)
    .sort((p, q) => Math.abs(p.at.z) - Math.abs(q.at.z));
  if (a.show === 2 && safeties.length)
    safeties
      .slice(0, 2)
      .forEach(
        (p, i) => (p.at = { x: 12, z: (i === 0 ? 1 : -1) * sign(p.at.z || (i ? -1 : 1)) * 9 }),
      );
  if (a.show === 1 && safeties.length) {
    safeties[0].at = { x: 13, z: 0 };
    if (safeties[1]) safeties[1].at = { x: 7, z: sign(safeties[1].at.z) * 5 };
  }
  if (a.walk === 1 && safeties[0]) safeties[0].at = { x: 7, z: sign(safeties[0].at.z) * 4 };
  if (a.walk === -1) {
    const apex = list.find((p) => p.position === 'LB' && Math.abs(p.at.z) >= 4);
    if (apex) apex.at = { x: apex.at.x + 3, z: apex.at.z };
  }
  return list;
}

function Marks({
  players,
  defense,
  ghost,
}: {
  players: Alignment[];
  defense: boolean;
  ghost: boolean;
}) {
  return (
    <g className={ghost ? 'art-them' : 'art-us'}>
      {players.map((p) => {
        const x = X(p.at.z),
          y = Y(p.at.x);
        return defense ? (
          <path
            key={p.spot}
            d={`M${x - 4.6} ${y - 4.6} L${x + 4.6} ${y + 4.6} M${x + 4.6} ${y - 4.6} L${x - 4.6} ${y + 4.6}`}
            className="art-x"
          />
        ) : (
          <circle
            key={p.spot}
            cx={x}
            cy={y}
            r={p.spot === 'C' ? 5.4 : 5.8}
            className={p.spot === 'QB' ? 'art-qb' : 'art-o'}
          />
        );
      })}
    </g>
  );
}

/** One leg after another from where he stands (a route set from the line, its depth from the
 *  line); a receiver's z points to his own sideline. */
function routePath(at: Spot, legs: { to: Spot }[], toward: number, fromLine = false) {
  const x0 = fromLine ? 0 : at.x;
  return [at, ...legs.map((l) => ({ x: x0 + l.to.x, z: at.z + l.to.z * toward }))];
}

type ArtMarkers = { arrow: string; route: string; stop: string };

function offenseJobs(play: LivePlay, flip: boolean, key: string, marker: ArtMarkers) {
  const f = play.formation,
    m = flip ? -1 : 1,
    where = (spot: OffenseSpot) => {
      const a = f.players.find((p) => p.spot === spot)?.at ?? { x: -5, z: 0 };
      return { x: a.x, z: a.z * m };
    },
    jobs = Object.entries(play.assignments) as [OffenseSpot, OffenseAssignment][],
    carry = jobs.find(([, a]) => a.do === 'carry')?.[1] as
      | Extract<OffenseAssignment, { do: 'carry' }>
      | undefined,
    // the run's direction: where the carrier aims, the strong side when he goes straight ahead
    dir = carry && Math.abs(carry.aim.z) > 0.8 ? sign(carry.aim.z * m) : m,
    marks: ReactNode[] = [],
    quarterback = play.assignments.QB,
    first = quarterback?.do === 'pass' || quarterback?.do === 'rpo' ? quarterback.reads[0] : null;
  let n = 0;
  const draw = (d: string, cls: string, arrow = true) =>
    marks.push(
      <path
        key={key + n++}
        d={d}
        className={cls}
        pathLength={cls.includes('art-route') || cls.includes('art-carry') ? 1 : undefined}
        style={cls.includes('art-route') ? { animationDelay: 80 + n * 40 + 'ms' } : undefined}
        markerEnd={arrow ? (cls === 'art-route' ? marker.route : marker.arrow) : marker.stop}
      />,
    );
  for (const [spot, a] of jobs) {
    const at = where(spot);
    switch (a.do) {
      case 'route': {
        const back = Math.abs(at.z) <= 3.2 && at.x <= -2.5,
          toward = back ? (a.toward === 'weak' ? -1 : 1) * m : sign(at.z);
        let from = at;
        if (a.motion) {
          const to = { x: a.motion.to.x, z: a.motion.to.z * m };
          draw(line([at, to]), 'art-motion', false);
          from = to;
        }
        draw(
          line(routePath(from, a.route.legs, toward, a.route.fromLine)),
          spot === first ? 'art-route art-primary' : 'art-route',
        );
        break;
      }
      case 'block': {
        const r = a.rule,
          inside = -sign(at.z || dir),
          to: Spot[] =
            r === 'pull-kick' || r === 'trap'
              ? [
                  { x: at.x - 1.2, z: at.z },
                  { x: at.x - 1.2, z: dir * 3.5 },
                  { x: 0, z: dir * 5 },
                ]
              : r === 'pull-wrap'
                ? [
                    { x: at.x - 1.2, z: at.z },
                    { x: at.x - 1.2, z: dir * 2.4 },
                    { x: 2.5, z: dir * 2.6 },
                  ]
                : r === 'pull-lead'
                  ? [
                      { x: at.x - 1.2, z: at.z },
                      { x: at.x - 1.2, z: dir * 5 },
                      { x: 2.5, z: dir * 8 },
                    ]
                  : r === 'kick-out' ||
                      r === 'wham' ||
                      r === 'insert' ||
                      r === 'lead' ||
                      r === 'kick'
                    ? [
                        {
                          x: r === 'kick-out' || r === 'kick' ? 0.2 : 1.6,
                          z: dir * (r === 'kick-out' || r === 'kick' ? 5 : 1.8),
                        },
                      ]
                    : r === 'arc'
                      ? [
                          { x: 1, z: at.z + dir * 2 },
                          { x: 4, z: at.z + dir * 3 },
                        ]
                      : r === 'release'
                        ? [{ x: at.x + 3.5, z: at.z }]
                        : r === 'stalk'
                          ? [{ x: at.x + 2.4, z: at.z }]
                          : r === 'crack'
                            ? [{ x: at.x + 1.6, z: at.z + inside * 3 }]
                            : r === 'down' || r === 'back' || r === 'fold' || r === 'pin'
                              ? [{ x: at.x + 1.1, z: at.z - dir * 1.4 }]
                              : r === 'hinge' || r === 'cutoff'
                                ? [{ x: at.x - 0.6, z: at.z - dir * 1.2 }]
                                : r === 'climb'
                                  ? [
                                      { x: at.x + 1, z: at.z + dir * 0.6 },
                                      { x: at.x + 3.5, z: at.z + dir * 0.8 },
                                    ]
                                  : [{ x: at.x + 1.1, z: at.z + dir * 1 }];
        draw(line([at, ...to]), r === 'release' ? 'art-release' : 'art-block', r === 'release');
        break;
      }
      case 'protect': {
        const side = a.side === 'strong' ? m : a.side === 'weak' ? -m : 0,
          lineman = Math.abs(at.x + 0.7) < 0.2 && Math.abs(at.z) <= 3;
        draw(
          line([at, { x: at.x - (lineman ? 1 : 1.2), z: at.z + side * 0.8 }]),
          'art-block',
          false,
        );
        break;
      }
      case 'carry': {
        let from = at;
        if (a.motion) {
          const to = { x: a.motion.to.x, z: a.motion.to.z * m };
          draw(line([at, to]), 'art-motion', false);
          from = to;
        }
        const aim = { x: a.aim.x, z: a.aim.z * m },
          through = { x: aim.x + 5, z: aim.z + (Math.abs(aim.z) > 4 ? sign(aim.z) * 2.5 : 0) };
        draw(
          line([from, ...a.path.map((p) => ({ x: p.x, z: p.z * m })), aim, through]),
          'art-carry',
        );
        break;
      }
      case 'pass': {
        const gun = f.set === 'gun' || f.set === 'pistol',
          back = Math.max(1, a.drop * (gun ? 0.45 : 1)),
          roll =
            a.launch === 'boot' || a.launch === 'naked'
              ? -m
              : a.launch === 'sprint' || a.launch === 'rollout'
                ? m
                : 0;
        if (a.fake)
          draw(
            line([
              at,
              { x: (at.x + where(a.fake).x) / 2, z: (at.z + where(a.fake).z) / 2 + dir * 0.6 },
            ]),
            'art-fake',
            false,
          );
        draw(
          roll
            ? line([
                at,
                { x: at.x - back, z: at.z + roll * 2.5 },
                { x: at.x - back + 0.5, z: roll * 7 },
              ])
            : line([at, { x: at.x - back, z: at.z }]),
          'art-qb-path',
          false,
        );
        break;
      }
      case 'rpo':
      case 'hand':
      case 'option': {
        const to = a.do === 'rpo' ? a.give : a.do === 'hand' ? a.to : a.give,
          mesh = where(to);
        draw(
          line([at, { x: (at.x + mesh.x) / 2, z: (at.z + mesh.z) / 2 + dir * 0.8 }]),
          'art-fake',
          false,
        );
        if (a.do === 'option' && a.pitch)
          draw(line([at, { x: at.x + 1.5, z: dir * 4.5 }]), 'art-qb-path');
        if (a.do === 'hand' && a.after === 'boot')
          draw(line([at, { x: at.x - 1.5, z: -dir * 6 }]), 'art-qb-path', false);
        break;
      }
      case 'sneak':
        draw(line([at, { x: 2.5, z: 0 }]), 'art-carry');
        break;
      case 'kneel':
      case 'spike':
        draw(line([at, { x: at.x - 0.8, z: 0 }]), 'art-qb-path', false);
        break;
    }
  }
  return marks;
}

function defenseJobs(
  call: LiveCall,
  players: Alignment[],
  receivers: Partial<Record<Label, Spot>>,
  key: string,
  marker: ArtMarkers,
) {
  const marks: ReactNode[] = [],
    zones: ReactNode[] = [];
  let n = 0;
  const draw = (d: string, cls: string, arrow = true) =>
    marks.push(
      <path
        key={key + n++}
        d={d}
        className={cls}
        pathLength={cls === 'art-rush' || cls === 'art-blitz' ? 1 : undefined}
        style={{ animationDelay: 80 + n * 35 + 'ms' }}
        markerEnd={arrow ? marker.arrow : undefined}
      />,
    );
  const zone = (z: Zone, side: number, at: Spot) => {
    const spot = ZONE[z],
      across =
        spot.z === 0
          ? 0
          : z === 'deep-quarter'
            ? side * (Math.abs(at.z) > 10 ? 14 : 5)
            : z === 'deep-third' && !side
              ? 0
              : (side || sign(at.z)) * spot.z,
      c = { x: spot.x, z: across };
    zones.push(
      <ellipse
        key={key + 'z' + n++}
        cx={X(c.z)}
        cy={Y(c.x)}
        rx={spot.rx * S}
        ry={spot.ry * S}
        className="art-zone"
      />,
    );
    draw(line([at, c]), 'art-drop', false);
  };
  for (const p of players) {
    const a = call.assignments[p.spot as keyof LiveCall['assignments']] as
      | DefenseAssignment
      | undefined;
    if (!a) continue;
    const at = p.at,
      side = 'side' in a && a.side ? (a.side === 'strong' ? 1 : -1) : 0;
    switch (a.do) {
      case 'rush':
        if (a.drop) zone(a.drop, side, at);
        else {
          const gap = { x: -0.9, z: side * GAP_Z[a.gap] };
          draw(
            a.loop
              ? line([at, { x: 0.3, z: (at.z + gap.z) / 2 }, { x: -0.9, z: side * GAP_Z[a.loop] }])
              : a.contain
                ? line([at, gap, { x: -3.2, z: side * (GAP_Z[a.gap] + 0.8) }])
                : line([at, gap]),
            'art-rush',
          );
        }
        break;
      case 'blitz':
        draw(line([at, { x: -1, z: side * GAP_Z[a.gap] }]), 'art-blitz');
        break;
      case 'man': {
        const target = a.on.map((l) => receivers[l]).find(Boolean);
        if (target) draw(line([at, { x: target.x + 1.6, z: target.z }]), 'art-man', false);
        break;
      }
      case 'zone':
        zone(a.zone, side, at);
        break;
      case 'spy':
        draw(line([at, { x: 4, z: 0 }]), 'art-man', false);
        break;
      case 'fit': {
        const g = a.fit.gap,
          z = g === 'force' || g === 'alley' ? 7 : g === 'cutback' ? 1 : GAP_Z[g];
        draw(line([at, { x: 0.4, z: (a.fit.side === 'strong' ? 1 : -1) * z }]), 'art-rush');
        break;
      }
    }
  }
  return [...zones, ...marks];
}

/** Special teams span the field from the kick to the deep returner. Fit their
 * own positions and planned paths into the card rather than clipping each
 * point to the scrimmage diagram's twenty-yard window. */
function unitDrawing(unit: LiveUnit) {
  const paths: { spot: Alignment['spot']; points: Spot[]; kind: string }[] = [];
  const returners = new Set<Alignment['spot']>();
  for (const p of unit.players) {
    const a = unit.assignments[p.spot as keyof LiveUnit['assignments']];
    if (a?.do === 'kick') {
      // A punt's actual distance depends on the punter and field position.
      const to = { x: a.aim.x ?? 40, z: a.aim.z };
      const start = unit.unit === 'kickoff' ? { x: 0, z: 0 } : p.at;
      paths.push({
        spot: p.spot,
        points: [start, { x: (start.x + to.x) / 2, z: (start.z + to.z) / 2 + 4 }, to],
        kind: 'kick',
      });
    } else if (a?.do === 'return') {
      returners.add(p.spot);
      const lane = a.lane * 4;
      paths.push({
        spot: p.spot,
        points: [p.at, { x: p.at.x - 8, z: (p.at.z + lane) / 2 }, { x: p.at.x - 18, z: lane }],
        kind: 'return',
      });
    } else if (a?.do === 'fake') {
      paths.push({ spot: p.spot, points: [p.at, { x: 3, z: 4 }], kind: 'carry' });
    } else if (a?.do === 'block-kick') {
      const side = a.side === 'strong' ? 1 : -1;
      const lane = a.gap === 'edge' ? 6.5 : GAP_Z[a.gap];
      paths.push({ spot: p.spot, points: [p.at, { x: -4, z: side * lane }], kind: 'block' });
    }
  }
  let near = -4,
    deep = 8,
    wide = 8;
  // Keep the kickoff return variants on the same scale, including Hands Team.
  const lineups = unit.unit === 'kick-return' ? SPECIAL['return-middle'].players : [];
  for (const { x, z } of [
    ...lineups.map((p) => p.at),
    ...unit.players.map((p) => p.at),
    ...paths.flatMap((p) => p.points),
  ]) {
    near = Math.min(near, x);
    deep = Math.max(deep, x);
    wide = Math.max(wide, Math.abs(z));
  }
  const xAt = (z: number) => W / 2 + (z / wide) * (W / 2 - 22),
    yAt = (x: number) => 14 + ((deep - x) / (deep - near)) * (H - 28),
    point = (p: Spot) => `${xAt(p.z).toFixed(1)} ${yAt(p.x).toFixed(1)}`,
    yardStep = deep - near >= 35 ? 10 : 5,
    yards: number[] = [];
  for (let yard = Math.ceil(near / yardStep) * yardStep; yard <= deep; yard += yardStep)
    if (yard !== 0) yards.push(yard);
  return { paths, returners, xAt, yAt, point, yards };
}

function UnitMarks({ unit, marker }: { unit: LiveUnit; marker: ArtMarkers }) {
  const { paths, returners, xAt, yAt, point, yards } = unitDrawing(unit);
  return (
    <>
      {yards.map((yard) => (
        <line key={yard} x1="8" x2={W - 8} y1={yAt(yard)} y2={yAt(yard)} className="art-yard" />
      ))}
      <line x1="8" x2={W - 8} y1={yAt(0)} y2={yAt(0)} className="art-los" />
      {paths.map(({ spot, points, kind }) => (
        <path
          key={spot}
          d={
            kind === 'kick'
              ? `M${point(points[0])} Q${point(points[1])} ${point(points[2])}`
              : 'M' + points.map(point).join(' L')
          }
          className={kind === 'block' ? 'art-block' : kind === 'kick' ? 'art-kick' : 'art-return'}
          markerEnd={kind === 'block' ? marker.stop : marker.arrow}
        />
      ))}
      <g className="art-us">
        {unit.players.map((p) => {
          const x = xAt(p.at.z),
            y = yAt(p.at.x),
            returner = returners.has(p.spot);
          return (
            <g key={p.spot} data-unit-spot={p.spot}>
              <circle cx={x} cy={y} r={4} className={returner ? 'art-qb art-returner' : 'art-o'} />
              {returner && (
                <text x={x + 9} y={y} dominantBaseline="central" className="art-returner-label">
                  {p.spot === 'PR' ? 'PR' : p.spot === 'W1' ? 'R2' : 'KR'}
                </text>
              )}
            </g>
          );
        })}
      </g>
    </>
  );
}

/** Shallow plays use the space their routes actually occupy. Long routes get a wider view. */
function boardWindow(play: LivePlay) {
  let depth = 8,
    spread = 13;
  for (const player of play.formation.players) {
    spread = Math.max(spread, Math.abs(player.at.z));
    const job = play.assignments[player.spot as OffenseSpot];
    if (job?.do === 'route') {
      const at = job.motion?.to ?? player.at;
      const back = Math.abs(player.at.z) <= 3.2 && player.at.x <= -2.5;
      const toward = back ? (job.toward === 'weak' ? -1 : 1) : sign(player.at.z);
      for (const p of routePath(at, job.route.legs, toward, job.route.fromLine)) {
        depth = Math.max(depth, p.x);
        spread = Math.max(spread, Math.abs(p.z));
      }
    } else if (job?.do === 'carry') {
      depth = Math.max(depth, job.aim.x + 5);
      spread = Math.max(spread, Math.abs(job.aim.z) + 3);
    }
  }
  const left = Math.max(0, X(-spread) - 14),
    top = Math.max(0, Y(depth) - 14);
  return `${left} ${top} ${W - left * 2} ${H - top}`;
}

/**
 * Draws one snap. `play` or `formation` is the offense, `call` the defense, `unit` a kicking unit.
 * `mine` is the side being called, drawn with its jobs; the other side shows only where it stands.
 */
export function PlayArt({
  play,
  formation,
  call,
  unit,
  mine,
  flip = false,
  adjust,
  label,
  className = '',
  motion,
  blitz,
  focus,
  board = false,
}: {
  play?: LivePlay;
  formation?: Formation;
  call?: LiveCall;
  unit?: LiveUnit;
  mine?: 'offense' | 'defense';
  /** The offense flipped to the other side. */
  flip?: boolean;
  /** How the defense shows itself at the line. */
  adjust?: ArtAdjust;
  label: string;
  className?: string;
  /** The offense shows motion before the snap. */
  motion?: boolean;
  /** The defense shows a blitz look. */
  blitz?: boolean;
  /** Only the formation or the front, cropped to where it lines up. */
  focus?: 'formation' | 'front';
  /** A call card emphasizes the main read or lane and frames the play at thumbnail size. */
  board?: boolean;
}) {
  const id = useId(),
    marker = { arrow: `url(#${id}-arrow)`, route: `url(#${id}-route)`, stop: `url(#${id}-stop)` },
    f = play?.formation ?? formation,
    offense = f ? f.players.map((p) => (flip ? { ...p, at: { x: p.at.x, z: -p.at.z } } : p)) : [],
    // the defense lines up on the formation in front of it, a pro set when none is drawn
    // (a flipped offense flips the defense with it)
    defense = call
      ? shown(
          f
            ? alignAgainst(call, f).map((p) => (flip ? { ...p, at: { x: p.at.x, z: -p.at.z } } : p))
            : call.players,
          adjust,
        )
      : [],
    receivers: Partial<Record<Label, Spot>> = f
      ? Object.fromEntries(
          (Object.entries(f.labels) as [Label, OffenseSpot][]).map(([l, s]) => [
            l,
            offense.find((p) => p.spot === s)!.at,
          ]),
        )
      : REF,
    key = (play?.id ?? f?.id ?? '') + (call?.id ?? '') + (unit?.id ?? '') + (flip ? 'f' : '');
  return (
    <svg
      viewBox={
        focus
          ? `0 ${focus === 'formation' ? Y(3) : Y(11)} ${W} ${FOCUS_H}`
          : board && play
            ? boardWindow(play)
            : `0 0 ${W} ${H}`
      }
      className={'play-art ' + (focus ? 'is-focus ' : '') + className}
      role="img"
      aria-label={label}
      data-theme="dark"
    >
      <defs>
        <marker
          id={id + '-arrow'}
          viewBox="0 0 10 10"
          refX="7"
          refY="5"
          markerWidth="4.4"
          markerHeight="4.4"
          orient="auto"
        >
          <path d="M0 0 10 5 0 10Z" className="art-head" />
        </marker>
        <marker
          id={id + '-route'}
          viewBox="0 0 10 10"
          refX="7"
          refY="5"
          markerWidth="4.4"
          markerHeight="4.4"
          orient="auto"
        >
          <path d="M0 0 10 5 0 10Z" className="art-head art-head-route" />
        </marker>
        <marker
          id={id + '-stop'}
          viewBox="0 0 10 10"
          refX="5"
          refY="5"
          markerWidth="5"
          markerHeight="5"
          orient="auto"
        >
          <path d="M5 0 V10" className="art-cap" />
        </marker>
      </defs>
      <rect
        x="0"
        y={focus ? Y(focus === 'formation' ? 3 : 11) : 0}
        width={W}
        height={focus ? FOCUS_H : H}
        rx="8"
        className="art-field"
      />
      {unit ? (
        <UnitMarks unit={unit} marker={marker} />
      ) : (
        <>
          {[5, 10, 15, 20].map((yd) => (
            <line key={yd} x1="8" x2={W - 8} y1={Y(yd)} y2={Y(yd)} className="art-yard" />
          ))}
          <line x1="8" x2={W - 8} y1={Y(0)} y2={Y(0)} className="art-los" />
        </>
      )}
      {call && mine === 'defense' && defenseJobs(call, defense, receivers, key, marker)}
      {play && mine === 'offense' && offenseJobs(play, flip, key, marker)}
      {motion && f && (
        <path
          d={line([
            { x: -1.6, z: -12 },
            { x: -1.6, z: -4 },
          ])}
          className="art-motion"
        />
      )}
      {call && <Marks players={defense} defense ghost={mine === 'offense'} />}
      {f && <Marks players={offense} defense={false} ghost={mine === 'defense'} />}
      {blitz && (
        <text x={W / 2} y={Y(9)} textAnchor="middle" className="art-note">
          BLITZ LOOK
        </text>
      )}
    </svg>
  );
}

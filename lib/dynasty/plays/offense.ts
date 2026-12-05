// Builds offensive plays: a formation plus a run scheme or a pass concept becomes every player's
// assignment. A scheme or concept fits only the formations that have what it needs.
import type {
  Alignment,
  Formation,
  Label,
  LivePlay,
  OffenseAssignment,
  OffenseSpot,
  Spot,
} from '../live/football';
import { at, attached, isBack } from './formations';
import { PASS, PROTECTION, type PassConcept, type PassVariant } from './passes';
import { ROUTES, type RouteName } from './routes';
import { RUN, type Blk, type Need, type Role, type RunScheme } from './runs';

type Assignments = Partial<Record<OffenseSpot, OffenseAssignment>>;

/** Who fills each play-side role in this formation, run toward `ps` (1 the strength). */
function roles(f: Formation, ps: 1 | -1) {
  const R = ps === 1,
    line = {
      PST: R ? 'RT' : 'LT',
      PSG: R ? 'RG' : 'LG',
      C: 'C',
      BSG: R ? 'LG' : 'RG',
      BST: R ? 'LT' : 'RT',
    } as const,
    side = (s: 1 | -1) => {
      const a = attached(f, s).sort((x, y) => Math.abs(x.at.z) - Math.abs(y.at.z));
      return { y: a.find((p) => p.onLine), w: a.find((p) => !p.onLine), more: a };
    },
    play = side(ps),
    back = side(-ps as 1 | -1),
    backs = f.players
      .filter((p) => p.position !== 'QB' && p.position !== 'OL' && isBack(p.at.x, p.at.z))
      .sort((a, b) => (a.spot === 'T' ? -1 : b.spot === 'T' ? 1 : a.at.x - b.at.x));
  return { line, play, back, backs };
}

const spotOf = (p?: Alignment) => p?.spot as OffenseSpot | undefined;
const offLineSlot = (f: Formation, s: 1 | -1) =>
  f.players
    .filter(
      (p) =>
        !p.onLine &&
        !isBack(p.at.x, p.at.z) &&
        Math.sign(p.at.z) === s &&
        (p.position === 'WR' || p.position === 'RB') &&
        Math.abs(p.at.z) > 4,
    )
    .sort((a, b) => Math.abs(a.at.z) - Math.abs(b.at.z))[0];

/** A run scheme from a formation toward the strength or away from it; null if it doesn't fit. */
export function buildRun(f: Formation, s: RunScheme, dir: 'strong' | 'weak'): LivePlay | null {
  const ps: 1 | -1 = dir === 'strong' ? 1 : -1,
    { line, play, back, backs } = roles(f, ps),
    qb = at(f, 'QB')!,
    used = new Set<OffenseSpot>(),
    gun = f.set !== 'under-center';
  // the ball carriers
  const dive = backs.find((p) => p.spot === 'F' && Math.abs(p.at.z) < 0.6),
    pitchBack =
      back.w?.position === 'RB'
        ? back.w
        : backs.find((p) => p !== dive && Math.sign(p.at.z) === -ps) ||
          backs.find((p) => p !== dive && p.spot === 'T'),
    jet = offLineSlot(f, -ps as 1 | -1),
    orbit = offLineSlot(f, -ps as 1 | -1),
    reverse = f.players.find((p) => p.spot === f.labels.S1);
  const carrier =
    s.carrier === 'qb'
      ? qb
      : s.carrier === 'dive'
        ? dive
        : s.carrier === 'pitch'
          ? pitchBack
          : s.carrier === 'jet'
            ? jet
            : s.carrier === 'orbit'
              ? orbit
              : s.carrier === 'reverse'
                ? reverse
                : backs[0];
  if (!carrier) return null;
  used.add(carrier.spot as OffenseSpot);
  const pitch = s.qb.do === 'option' && s.qb.pitchKey ? pitchBack : undefined;
  if (
    s.qb.do === 'option' &&
    s.qb.pitchKey &&
    (!pitch || pitch === carrier) &&
    s.carrier !== 'pitch'
  )
    return null;
  if (pitch) used.add(pitch.spot as OffenseSpot);
  const lead = backs.find((p) => !used.has(p.spot as OffenseSpot)),
    bsW = back.w || (lead && Math.sign(lead.at.z) !== ps && s.bsW ? lead : undefined);
  const need: Record<Need, boolean> = {
    lead: !!lead,
    kicker: !!lead || !!play.w,
    'h-back': !!play.w,
    'h-back-back': !!bsW && !used.has(bsW.spot as OffenseSpot),
    'te-play': !!play.y && play.y.position === 'TE',
    gun,
    under: !gun,
    dive: !!dive,
    pitch: !!pitchBack,
    jet: !!jet,
    'slot-play': !!orbit,
  };
  if (s.needs.some((n) => !need[n])) return null;

  const a: Assignments = {},
    who: Partial<Record<Role, OffenseSpot>> = {
      ...line,
      PSY: spotOf(play.y),
      PSW: spotOf(play.w),
      BSY: spotOf(back.y),
      BSW: spotOf(bsW),
      LEAD: spotOf(lead),
    },
    blk = (x: Blk): OffenseAssignment => ({
      do: 'block',
      rule: x.rule,
      ...(x.with && who[x.with] ? { with: who[x.with] } : {}),
      ...(x.climb ? { climb: x.climb } : {}),
      ...(x.on ? { on: x.on } : {}),
      ...(x.vs
        ? {
            vs: Object.fromEntries(
              Object.entries(x.vs).map(([k, y]) => [
                k,
                {
                  rule: y.rule,
                  ...(y.with && who[y.with] ? { with: who[y.with] } : {}),
                  ...(y.climb ? { climb: y.climb } : {}),
                },
              ]),
            ),
          }
        : {}),
    }),
    put = (spot: OffenseSpot | undefined, x: OffenseAssignment) => {
      if (spot && !used.has(spot)) {
        a[spot] = x;
        used.add(spot);
      }
    };
  const aim: Spot = { x: s.aim.x, z: ps * s.aim.z },
    // a jet sweep crosses just in front of the quarterback: in the gun where he stands, under
    // center once he has stepped back from the center,
    // at full speed from motion that has him outside the tackle box at the snap
    jetMesh = s.motion === 'jet' && carrier !== qb,
    // in the gun a back from the other side crosses the quarterback's face, a back on the play
    // side angles in to meet him a step to that side (the quarterback opens to him, a step, not
    // a walk across), and a pistol back comes past his play-side hip
    sameSide = Math.sign(carrier.at.z) === ps && Math.abs(carrier.at.z) > 0.6,
    mesh: Spot = jetMesh
      ? { x: gun ? qb.at.x + 0.45 : -2.2, z: 0 }
      : !gun
        ? { x: -3.2, z: ps * 0.6 }
        : sameSide
          ? { x: qb.at.x + 0.7, z: ps * 1.05 }
          : Math.abs(carrier.at.z) <= 0.6
            ? { x: qb.at.x + 0.3, z: ps * 0.6 }
            : { x: qb.at.x + 0.5, z: 0 },
    motion =
      s.motion === 'jet' || s.motion === 'orbit'
        ? {
            kind: s.motion,
            to:
              s.motion === 'jet'
                ? { x: gun ? qb.at.x + 2.2 : -2, z: -ps * 3 }
                : { x: qb.at.x - 1.5, z: 0 },
          }
        : undefined;
  a[carrier.spot as OffenseSpot] = {
    do: 'carry',
    path: carrier === qb || s.carrier === 'pitch' ? [] : [mesh],
    aim,
    read: s.read,
    ...(s.follow && who[s.follow] ? { key: who[s.follow] } : {}),
    ...(motion && carrier !== qb ? { motion } : {}),
  };
  if (pitch && pitch !== carrier)
    a[pitch.spot as OffenseSpot] = {
      do: 'carry',
      path: [],
      aim: { x: -1, z: ps * 10 },
      read: 'bounce',
      ...(s.motion === 'short'
        ? { motion: { kind: 'short', to: { x: pitch.at.x - 0.6, z: pitch.at.z * 0.55 } } }
        : {}),
    };
  if (carrier !== qb)
    a.QB =
      s.qb.do === 'option'
        ? {
            do: 'option',
            kind: s.qb.kind,
            give: carrier.spot as OffenseSpot,
            read: s.qb.read,
            ...(pitch ? { pitch: pitch.spot as OffenseSpot } : {}),
            ...(s.qb.pitchKey ? { pitchKey: s.qb.pitchKey } : {}),
          }
        : s.qb.do === 'toss'
          ? { do: 'hand', to: carrier.spot as OffenseSpot, toss: true }
          : s.qb.do === 'hand'
            ? {
                do: 'hand',
                to: carrier.spot as OffenseSpot,
                ...(s.qb.after ? { after: s.qb.after } : {}),
              }
            : { do: 'hand', to: carrier.spot as OffenseSpot };
  else if (s.qb.do === 'sneak') a.QB = { do: 'sneak' };
  used.add('QB');
  for (const r of ['PST', 'PSG', 'C', 'BSG', 'BST'] as const) put(line[r], blk(s.line[r]));
  put(spotOf(play.y), blk(s.psY ?? { rule: 'base' }));
  put(spotOf(play.w), blk(s.psW ?? s.psY ?? { rule: 'base' }));
  put(spotOf(back.y), blk(s.bsY ?? { rule: 'cutoff' }));
  put(spotOf(bsW), blk(s.bsW ?? s.bsY ?? { rule: 'cutoff' }));
  for (const p of [...play.more, ...back.more]) put(spotOf(p), blk({ rule: 'base' }));
  put(spotOf(lead), blk(s.lead ?? { rule: 'insert', climb: 'play-backer' }));
  for (const p of backs) put(spotOf(p), blk({ rule: 'insert', climb: 'back-backer' }));
  for (const p of f.players) {
    const spot = p.spot as OffenseSpot;
    if (used.has(spot)) continue;
    const playSide = Math.sign(p.at.z) === ps;
    put(spot, {
      do: 'block',
      rule: playSide
        ? spot === f.labels.S1 && s.wide?.s1 && ps === 1
          ? s.wide.s1
          : (s.wide?.play ?? 'stalk')
        : (s.wide?.back ?? 'release'),
    });
  }
  return {
    id: f.id + '--' + s.id + (dir === 'weak' ? '-weak' : ''),
    name: f.name + ' ' + s.name + (dir === 'weak' ? ' Weak' : ''),
    call: s.name + (dir === 'weak' ? ' Weak' : ''),
    side: 'offense',
    formation: f,
    assignments: a,
    concept: s.id + (dir === 'weak' ? '-weak' : ''),
    systems: {},
  };
}

const route = (n: RouteName) => ROUTES[n];
const isBackLabel = (l: Label) => l === 'B' || l === 'B2' || l === 'B3';

/** The variant of a concept a formation can run, or null. */
export function variantFor(f: Formation, c: PassConcept): PassVariant | null {
  return (
    c.variants.find((v) =>
      [
        ...v.reads,
        ...(Object.keys(v.routes) as Label[]),
        ...(Object.keys(v.blocks || {}) as Label[]),
      ]
        .filter((l) => !isBackLabel(l) || v.reads.includes(l))
        .every((l) => f.labels[l]),
    ) ?? null
  );
}

/** A pass concept (or a screen, or a run-pass option) from a formation; null if it doesn't fit. */
export function buildPass(f: Formation, c: PassConcept): LivePlay | null {
  const v = variantFor(f, c);
  if (!v) return null;
  const gun = f.set !== 'under-center',
    spot = (l: Label) => f.labels[l]!,
    first = at(f, spot(v.reads[0]))!;
  if (c.needs?.includes('gun') && !gun) return null;
  if (c.needs?.includes('under') && gun) return null;
  if (c.needs?.includes('te') && first.position !== 'TE') return null;
  if ((c.fake || c.rpo) && !f.labels.B) return null;
  const a: Assignments = {};
  let rpoRun: LivePlay | null = null;
  if (c.rpo) {
    rpoRun = buildRun(f, RUN[c.rpo.run], 'strong');
    if (!rpoRun) return null;
    for (const s of ['LT', 'LG', 'C', 'RG', 'RT'] as const) a[s] = rpoRun.assignments[s];
    const carrier = spot('B');
    a[carrier] = rpoRun.assignments[carrier];
    for (const [s, x] of Object.entries(rpoRun.assignments) as [OffenseSpot, OffenseAssignment][])
      if (x.do === 'block' && at(f, s)!.position !== 'WR' && !a[s]) a[s] = x;
  }
  const boot = c.launch === 'boot' || c.launch === 'naked',
    hot = new Set(v.hot ?? []),
    // a run-pass option with a throw past the line: a receiver of the offense blocking past it
    // before that throw is interference on the offense (NCAA 7-3-10), so its receivers run
    // routes; they block only for throws caught behind the line (a bubble, a now)
    crosses = !!c.rpo && v.reads.some((l) => route(v.routes[l]!).depth > 0);
  for (const [l, n] of Object.entries(v.routes) as [Label, RouteName][]) {
    const s = f.labels[l];
    if (!s) continue;
    a[s] = {
      do: 'route',
      route: route(n),
      ...(hot.has(l) ? { hot: true } : {}),
      ...(isBackLabel(l) ? { toward: boot ? 'weak' : 'strong' } : {}),
    };
  }
  for (const [l, rule] of Object.entries(v.blocks ?? {}) as [
    Label,
    NonNullable<PassVariant['blocks']>[Label],
  ][]) {
    const s = f.labels[l];
    if (s && !a[s] && !crosses) a[s] = { do: 'block', rule: rule! };
  }
  const empty = !f.labels.B,
    protection =
      c.protection === 'run'
        ? 'run'
        : empty && ['half-slide', 'full-slide', 'bob', 'max', 'sprint'].includes(c.protection)
          ? 'empty'
          : c.protection,
    pro = PROTECTION[protection];
  if (pro) {
    // formations are drawn with the strength on the right
    const map = { ST: 'RT', SG: 'RG', C: 'C', WG: 'LG', WT: 'LT' } as const;
    for (const [k, s] of Object.entries(map) as [keyof typeof map, OffenseSpot][])
      a[s] = { do: 'protect', ...pro.line[k] };
  }
  // everyone the concept left out
  for (const p of f.players) {
    const s = p.spot as OffenseSpot;
    if (a[s] || s === 'QB') continue;
    const back = isBack(p.at.x, p.at.z),
      inline = p.onLine && (p.position === 'TE' || p.position === 'OL');
    if (p.position === 'OL') a[s] = { do: 'protect', rule: 'man' };
    else if (c.rpo && (back || !crosses))
      a[s] = { do: 'block', rule: back ? 'insert' : Math.sign(p.at.z) > 0 ? 'stalk' : 'release' };
    else if (c.family === 'screen' && !back && !inline) a[s] = { do: 'block', rule: 'stalk' };
    else if (back || (inline && pro?.te))
      a[s] = {
        do: 'protect',
        rule: 'man',
        side: (back ? pro?.backSide : undefined) ?? (p.at.z > 0.5 ? 'strong' : 'weak'),
        check: c.fake || c.family === 'screen' ? 'stay' : (pro?.back ?? 'release'),
      };
    else a[s] = { do: 'route', route: route(c.rest ?? 'go') };
  }
  const reads = v.reads.map(spot);
  a.QB = c.rpo
    ? {
        do: 'rpo',
        give: spot('B'),
        key: c.rpo.key,
        reads,
        ...(c.rpo.presnap ? { presnap: true } : {}),
      }
    : {
        do: 'pass',
        // from the gun a five-step is a three-step and a seven-step a five-step: same timing
        drop: gun && c.drop >= 5 ? (c.drop === 7 ? 5 : 3) : c.drop,
        reads,
        launch: c.launch ?? 'pocket',
        ...(c.fake ? { fake: spot('B') } : {}),
        ...(c.key ? { key: c.key } : {}),
        ...(c.choose ? { choose: true } : {}),
      };
  return {
    id: f.id + '--' + c.id,
    name: f.name + ' ' + c.name,
    call: c.name,
    side: 'offense',
    formation: f,
    assignments: a,
    ...(pro ? { protection: pro.id } : {}),
    concept: c.id,
    systems: {},
  };
}

/** A concept id (a run with a direction, `-weak`, or a pass) built from a formation. */
export function build(f: Formation, concept: string): LivePlay | null {
  if (PASS[concept]) return buildPass(f, PASS[concept]);
  const weak = concept.endsWith('-weak'),
    s = RUN[weak ? concept.slice(0, -5) : concept];
  if (!s || !s.dirs.includes(weak ? 'weak' : 'strong')) return null;
  return buildRun(f, s, weak ? 'weak' : 'strong');
}

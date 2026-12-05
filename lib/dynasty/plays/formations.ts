// Offensive formations: where all eleven line up, drawn with the strength on the right. Receiver
// numbers (S1, S2, W1, B…) are worked out from the alignment, so concepts written against numbers
// fit every formation that has them.
import type { Alignment, Formation, Label, OffenseSpot, Position, Stance } from '../live/football';

/** Depths and widths in yards. The ball is at 0; linemen's hips sit just behind it. */
export const LINE = -0.7;
export const OFF_LINE = -1.6;
/** The split between two linemen. */
export const SPLIT = 1.3;
const GUARD = SPLIT,
  TACKLE = 2.6,
  INLINE = 3.9,
  WING = 4.7;

type Skill = [spot: OffenseSpot, position: Position, z: number, x: number];
type Set = Formation['set'];
const QB_DEPTH: Record<Set, number> = { 'under-center': -1, pistol: -3.5, gun: -5 };
const STANCE: Record<Set, Stance> = {
  'under-center': 'under-center',
  pistol: 'pistol',
  gun: 'gun',
};

function formation(
  id: string,
  name: string,
  personnel: Formation['personnel'],
  set: Set,
  skills: Skill[],
): Formation {
  const players: Alignment[] = [
    { spot: 'QB', position: 'QB', at: { x: QB_DEPTH[set], z: 0 }, stance: STANCE[set] },
    ...(
      [
        ['LT', -TACKLE],
        ['LG', -GUARD],
        ['C', 0],
        ['RG', GUARD],
        ['RT', TACKLE],
      ] as const
    ).map(
      ([spot, z]): Alignment => ({
        spot,
        position: 'OL',
        at: { x: LINE, z },
        stance: 'three-point',
        onLine: true,
      }),
    ),
    ...skills.map(([spot, position, z, x]): Alignment => {
      const back = isBack(x, z);
      return {
        spot,
        position,
        at: { x, z },
        stance: back ? 'backfield' : position === 'TE' && x === LINE ? 'three-point' : 'two-point',
        ...(x === LINE ? { onLine: true } : {}),
      };
    }),
  ];
  const { labels, split } = number(players);
  return { id, name, personnel, set, players, labels, split };
}

/** A back stands behind the line, inside the tackles' width plus a step. */
export const isBack = (x: number, z: number) => x <= -2.5 && Math.abs(z) <= 3.2;

/**
 * Receiver numbers: eligibles on each side counted from the sideline in; the strong side has
 * more of them (a tie goes to the side with a tight end on the line, then to the right). Backs
 * are B and B2, the tailback first.
 */
export function number(players: Alignment[]) {
  const eligible = players.filter((p) => p.position !== 'OL' && p.position !== 'QB'),
    backs = eligible
      .filter((p) => isBack(p.at.x, p.at.z))
      .sort((a, b) => (a.spot === 'T' ? -1 : b.spot === 'T' ? 1 : a.at.x - b.at.x)),
    wide = eligible.filter((p) => !backs.includes(p)),
    right = wide.filter((p) => p.at.z > 0).sort((a, b) => b.at.z - a.at.z),
    left = wide.filter((p) => p.at.z < 0).sort((a, b) => a.at.z - b.at.z),
    te = (side: Alignment[]) =>
      side.some((p) => p.position === 'TE' && p.onLine && Math.abs(p.at.z) < INLINE + 0.5),
    rightStrong =
      right.length > left.length || (right.length === left.length && (te(right) || !te(left))),
    [strong, weak] = rightStrong ? [right, left] : [left, right],
    labels: Partial<Record<Label, OffenseSpot>> = {};
  strong.forEach((p, i) => (labels[('S' + (i + 1)) as Label] = p.spot as OffenseSpot));
  weak.forEach((p, i) => (labels[('W' + (i + 1)) as Label] = p.spot as OffenseSpot));
  backs.forEach((p, i) => (labels[(['B', 'B2', 'B3'] as const)[i]] = p.spot as OffenseSpot));
  return { labels, split: [strong.length, weak.length] as [number, number], rightStrong };
}

const L = LINE,
  O = OFF_LINE,
  WIDE = 16,
  SLOT = 9.5,
  TRIPS3 = 5.8,
  GUN_BACK: [number, number] = [-1.8, -5.1],
  PISTOL_BACK: [number, number] = [0, -6.8],
  I_FB: [number, number] = [0, -4.4],
  I_TB: [number, number] = [0, -7];

const T = (z: number, x: number): Skill => ['T', 'RB', z, x],
  F = (z: number, x: number, pos: Position = 'RB'): Skill => ['F', pos, z, x];

/** Every formation, by personnel. */
export const FORMATIONS: Formation[] = [
  // 10 personnel: one back, four receivers
  formation('gun-doubles', 'Gun Doubles', '10', 'gun', [
    ['X', 'WR', -WIDE, L],
    ['H', 'WR', -SLOT, O],
    ['Y', 'WR', SLOT, O],
    ['Z', 'WR', WIDE, L],
    T(...GUN_BACK),
  ]),
  formation('gun-trips', 'Gun Trips', '10', 'gun', [
    ['X', 'WR', -WIDE, L],
    ['Y', 'WR', TRIPS3, O],
    ['H', 'WR', SLOT + 1, O],
    ['Z', 'WR', WIDE + 1, L],
    T(...GUN_BACK),
  ]),
  formation('gun-bunch', 'Gun Bunch', '10', 'gun', [
    ['X', 'WR', -WIDE, L],
    ['Z', 'WR', 8, L],
    ['Y', 'WR', 9.3, O - 0.4],
    ['H', 'WR', 6.7, O - 0.4],
    T(...GUN_BACK),
  ]),
  formation('empty-trey', 'Empty Trey', '10', 'gun', [
    ['X', 'WR', -WIDE, L],
    ['H', 'WR', -SLOT, O],
    ['T', 'RB', TRIPS3, O],
    ['Y', 'WR', SLOT + 1, O],
    ['Z', 'WR', WIDE + 1, L],
  ]),
  formation('empty-quads', 'Empty Quads', '10', 'gun', [
    ['X', 'WR', -WIDE, L],
    ['T', 'RB', 4.8, O],
    ['H', 'WR', 8.6, O],
    ['Y', 'WR', 12.6, O],
    ['Z', 'WR', WIDE + 2, L],
  ]),
  // 11 personnel: one back, one tight end, three receivers
  formation('gun-trips-te', 'Gun Trips TE', '11', 'gun', [
    ['Y', 'TE', -INLINE, L],
    ['X', 'WR', TRIPS3, O],
    ['H', 'WR', SLOT + 1, O],
    ['Z', 'WR', WIDE + 1, L],
    ['T', 'RB', 1.8, -5.1],
  ]),
  formation('gun-trey', 'Gun Trey', '11', 'gun', [
    ['X', 'WR', -WIDE, L],
    ['Y', 'TE', INLINE, L],
    ['H', 'WR', SLOT, O],
    ['Z', 'WR', WIDE, O],
    T(...GUN_BACK),
  ]),
  formation('gun-doubles-te', 'Gun Doubles TE', '11', 'gun', [
    ['X', 'WR', -WIDE, L],
    ['H', 'WR', -SLOT, O],
    ['Y', 'TE', INLINE, L],
    ['Z', 'WR', WIDE, O],
    T(...GUN_BACK),
  ]),
  formation('gun-bunch-te', 'Gun Bunch TE', '11', 'gun', [
    ['X', 'WR', -WIDE, L],
    ['Y', 'TE', 6, L],
    ['Z', 'WR', 7.3, O - 0.4],
    ['H', 'WR', 4.8, O - 0.4],
    T(...GUN_BACK),
  ]),
  formation('gun-y-off', 'Gun Y-Off', '11', 'gun', [
    ['X', 'WR', -WIDE, L],
    ['H', 'WR', -SLOT, O],
    ['Y', 'TE', 3.4, -2.2],
    ['Z', 'WR', WIDE, L],
    T(-1.8, -5.1),
  ]),
  formation('pistol-trips', 'Pistol Trips', '11', 'pistol', [
    ['Y', 'TE', -INLINE, L],
    ['X', 'WR', TRIPS3, O],
    ['H', 'WR', SLOT + 1, O],
    ['Z', 'WR', WIDE + 1, L],
    T(...PISTOL_BACK),
  ]),
  formation('pistol-doubles', 'Pistol Doubles', '11', 'pistol', [
    ['X', 'WR', -WIDE, L],
    ['H', 'WR', -SLOT, O],
    ['Y', 'TE', INLINE, L],
    ['Z', 'WR', WIDE, O],
    T(...PISTOL_BACK),
  ]),
  formation('singleback-doubles', 'Singleback Doubles', '11', 'under-center', [
    ['X', 'WR', -14, L],
    ['H', 'WR', -8, O],
    ['Y', 'TE', INLINE, L],
    ['Z', 'WR', 14, O],
    T(0, -7),
  ]),
  formation('singleback-trips', 'Singleback Trips', '11', 'under-center', [
    ['Y', 'TE', -INLINE, L],
    ['X', 'WR', TRIPS3, O],
    ['H', 'WR', SLOT + 1, O],
    ['Z', 'WR', WIDE + 1, L],
    T(0, -7),
  ]),
  formation('under-center-trey', 'Under Center Trey', '11', 'under-center', [
    ['X', 'WR', -14, L],
    ['Y', 'TE', INLINE, L],
    ['H', 'WR', 8.5, O],
    ['Z', 'WR', 14, O],
    T(0, -7),
  ]),
  // 12 personnel: one back, two tight ends, two receivers
  formation('singleback-ace', 'Singleback Ace', '12', 'under-center', [
    ['X', 'WR', -14, O],
    ['H', 'TE', -INLINE, L],
    ['Y', 'TE', INLINE, L],
    ['Z', 'WR', 14, O],
    T(0, -7),
  ]),
  formation('singleback-deuce', 'Singleback Deuce', '12', 'under-center', [
    ['X', 'WR', -14, L],
    ['Y', 'TE', INLINE, L],
    ['H', 'TE', WING, O],
    ['Z', 'WR', 14, O],
    T(0, -7),
  ]),
  formation('gun-wing', 'Gun Wing', '12', 'gun', [
    ['X', 'WR', -WIDE, L],
    ['H', 'TE', -WING, O],
    ['Y', 'TE', INLINE, L],
    ['Z', 'WR', WIDE, O],
    T(1.8, -5.1),
  ]),
  formation('pistol-wing', 'Pistol Wing', '12', 'pistol', [
    ['X', 'WR', -WIDE, L],
    ['Y', 'TE', INLINE, L],
    ['H', 'TE', WING, O],
    ['Z', 'WR', WIDE, O],
    T(...PISTOL_BACK),
  ]),
  formation('under-center-twins', 'Under Center Twins', '12', 'under-center', [
    ['X', 'WR', -WIDE, L],
    ['Z', 'WR', -SLOT, O],
    ['Y', 'TE', INLINE, L],
    ['H', 'TE', WING, O],
    T(0, -7),
  ]),
  formation('y-off-wing', 'Y-Off Wing', '12', 'gun', [
    ['X', 'WR', -WIDE, L],
    ['H', 'TE', -3.4, -2.2],
    ['Y', 'TE', INLINE, L],
    ['Z', 'WR', WIDE, O],
    T(1.8, -5.1),
  ]),
  // 21 personnel: two backs, one tight end, two receivers
  formation('i-form-pro', 'I-Form Pro', '21', 'under-center', [
    ['X', 'WR', -14, L],
    ['Y', 'TE', INLINE, L],
    ['Z', 'WR', 14, O],
    F(...I_FB),
    T(...I_TB),
  ]),
  formation('i-form-twins', 'I-Form Twins', '21', 'under-center', [
    ['Y', 'TE', -INLINE, L],
    ['Z', 'WR', SLOT, O],
    ['X', 'WR', WIDE, L],
    F(...I_FB),
    T(...I_TB),
  ]),
  formation('strong-i', 'Strong I', '21', 'under-center', [
    ['X', 'WR', -14, L],
    ['Y', 'TE', INLINE, L],
    ['Z', 'WR', 14, O],
    F(1.6, -4.4),
    T(...I_TB),
  ]),
  formation('weak-i', 'Weak I', '21', 'under-center', [
    ['X', 'WR', -14, L],
    ['Y', 'TE', INLINE, L],
    ['Z', 'WR', 14, O],
    F(-1.6, -4.4),
    T(...I_TB),
  ]),
  formation('split-backs', 'Split Backs', '21', 'under-center', [
    ['X', 'WR', -14, L],
    ['Y', 'TE', INLINE, L],
    ['Z', 'WR', 14, O],
    F(-1.8, -5),
    T(1.8, -5),
  ]),
  formation('pistol-strong', 'Pistol Strong', '21', 'pistol', [
    ['X', 'WR', -WIDE, L],
    ['Y', 'TE', INLINE, L],
    ['Z', 'WR', WIDE, O],
    F(1.8, -3.6),
    T(...PISTOL_BACK),
  ]),
  formation('gun-split', 'Gun Split', '21', 'gun', [
    ['X', 'WR', -WIDE, L],
    ['Y', 'TE', INLINE, L],
    ['Z', 'WR', WIDE, O],
    F(-1.8, -5.1),
    T(1.8, -5.1),
  ]),
  // 22 personnel: two backs, two tight ends, one receiver
  formation('i-form-tight', 'I-Form Tight', '22', 'under-center', [
    ['H', 'TE', -INLINE, L],
    ['Y', 'TE', INLINE, L],
    ['Z', 'WR', 14, O],
    F(...I_FB),
    T(...I_TB),
  ]),
  formation('power-i', 'Power I', '22', 'under-center', [
    ['X', 'WR', -14, L],
    ['Y', 'TE', INLINE, L],
    ['H', 'TE', WING, O],
    F(...I_FB),
    T(...I_TB),
  ]),
  formation('wing-t', 'Wing T', '22', 'under-center', [
    ['X', 'WR', -14, L],
    ['Y', 'TE', INLINE, L],
    ['H', 'TE', WING, O],
    F(0, -4.4),
    T(-2.6, -5),
  ]),
  // 13 personnel: one back, three tight ends
  formation('heavy-ace', 'Heavy Ace', '13', 'under-center', [
    ['X', 'WR', -14, O],
    ['H', 'TE', -INLINE, L],
    ['Y', 'TE', INLINE, L],
    ['J', 'TE', WING, O],
    T(0, -7),
  ]),
  formation('jumbo-wing', 'Jumbo Wing', '13', 'under-center', [
    ['J', 'TE', -INLINE, L],
    ['Y', 'TE', INLINE, L],
    ['H', 'TE', WING, O],
    ['X', 'WR', 14, O],
    T(0, -7),
  ]),
  // Option sets
  formation('flexbone', 'Flexbone', '30', 'under-center', [
    ['X', 'WR', -12, L],
    ['H', 'RB', -4.3, -1.3],
    ['T', 'RB', 4.3, -1.3],
    ['Z', 'WR', 12, L],
    F(0, -4.2),
  ]),
  formation('wishbone', 'Wishbone', '31', 'under-center', [
    ['X', 'WR', -12, L],
    ['Y', 'TE', INLINE, L],
    ['F', 'RB', 0, -4],
    ['H', 'RB', -1.7, -5.6],
    T(1.7, -5.6),
  ]),
  formation('pistol-flex', 'Pistol Flex', '30', 'pistol', [
    ['X', 'WR', -14, L],
    ['H', 'RB', -4.3, -1.3],
    ['T', 'RB', 4.3, -1.3],
    ['Z', 'WR', 14, L],
    F(0, -6.6),
  ]),
  // Short yardage and the end of the game
  formation('goal-line', 'Goal Line', '23', 'under-center', [
    ['H', 'TE', -INLINE, L],
    ['Y', 'TE', INLINE, L],
    ['J', 'TE', WING, O],
    F(...I_FB),
    T(...I_TB),
  ]),
  formation('goal-line-heavy', 'Goal Line Heavy', '32', 'under-center', [
    ['J', 'TE', -INLINE, L],
    ['Y', 'TE', INLINE, L],
    ['H', 'RB', 1.6, -4.4],
    F(...I_FB),
    T(...I_TB),
  ]),
  formation('jumbo', 'Jumbo', '22', 'under-center', [
    ['J', 'OL', -INLINE, L],
    ['Y', 'TE', INLINE, L],
    ['H', 'TE', WING, O],
    F(...I_FB),
    T(...I_TB),
  ]),
  formation('victory', 'Victory', '32', 'under-center', [
    ['J', 'TE', -INLINE, L],
    ['Y', 'TE', INLINE, L],
    ['F', 'RB', -1.6, -2.6],
    ['H', 'RB', 1.6, -2.6],
    T(0, -9),
  ]),
];

export const FORMATION = Object.fromEntries(FORMATIONS.map((f) => [f.id, f])) as Record<
  string,
  Formation
>;

/** The formation's player at a spot. */
export const at = (f: Formation, spot: OffenseSpot) => f.players.find((p) => p.spot === spot);
/** Which side a spot is on: 1 the strong side, -1 the weak side, 0 the middle. */
export function sideOf(f: Formation, spot: OffenseSpot) {
  const p = at(f, spot)!;
  return Math.abs(p.at.z) < 0.5 ? 0 : p.at.z > 0 ? 1 : -1;
}
/** Tight ends and wings beside the line on a side (1 strong, -1 weak). */
export function attached(f: Formation, side: 1 | -1) {
  return f.players.filter(
    (p) =>
      (p.position === 'TE' || p.position === 'RB' || p.spot === 'J') &&
      !isBack(p.at.x, p.at.z) &&
      Math.sign(p.at.z) === side &&
      Math.abs(p.at.z) <= WING + 0.3,
  );
}

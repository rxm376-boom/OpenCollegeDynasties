// The route tree and the routes concepts borrow: x downfield, a leg up the field to its depth
// past the line of scrimmage and a leg behind it from the receiver's own alignment; z from his
// alignment toward his sideline (negative breaks inside). Each carries its conversions:
// option routes sit against zone and keep running against man, fades bend into the hole against
// two safeties, hitches go against press, and hot routes turn quick against a blitz.
import type { Route, RouteLeg } from '../live/football';

const leg = (x: number, z: number, cut?: RouteLeg['cut'], settle?: boolean): RouteLeg => ({
  to: { x, z },
  ...(cut ? { cut } : {}),
  ...(settle ? { settle } : {}),
});
const r = (name: string, depth: number, legs: RouteLeg[], more: Partial<Route> = {}): Route => ({
  name,
  depth,
  legs,
  ...more,
});

const FADE = [leg(5, 1.5), leg(26, 3, 'round')];
const HOT_SLANT = [leg(1, 0), leg(5, -4, 'sharp')];

export const ROUTES = {
  // The route tree, outside receivers' numbering
  flat: r('Flat', 2, [leg(1, 3), leg(3, 10, 'round')]),
  slant: r('Slant', 6, [leg(2, 0), leg(8, -6, 'sharp')], {
    vsPress: [leg(1, 0.8), leg(7, -6, 'sharp')],
  }),
  quickOut: r('Quick out', 5, [leg(5, 0), leg(5, 5, 'sharp')], {
    hot: [leg(3, 0), leg(3, 4, 'sharp')],
  }),
  hitch: r('Hitch', 5, [leg(6, 0), leg(5, -0.6, 'sharp', true)], {
    vsPress: FADE,
    hot: [leg(4, 0), leg(3.5, -0.5, 'sharp', true)],
  }),
  out: r('Out', 10, [leg(10, 0), leg(10, 6, 'sharp')], { hot: [leg(5, 0), leg(5, 5, 'sharp')] }),
  curl: r('Curl', 10, [leg(12, 0), leg(10, -1.5, 'sharp', true)], { hot: HOT_SLANT }),
  comeback: r('Comeback', 13, [leg(16, 0), leg(13.5, 3, 'sharp')], { hot: HOT_SLANT }),
  dig: r('Dig', 12, [leg(12, 0), leg(12, -12, 'sharp')], {
    vsZone: [leg(12, 0), leg(12, -7, 'sharp', true)],
    hot: HOT_SLANT,
  }),
  square: r('Square in', 10, [leg(10, 0), leg(10, -10, 'sharp')], {
    vsZone: [leg(10, 0), leg(10, -6, 'sharp', true)],
  }),
  corner: r('Corner', 18, [leg(11, 0), leg(22, 9, 'round')], {
    vsTwoHigh: [leg(11, -1), leg(20, 9, 'sharp')],
  }),
  post: r('Post', 22, [leg(12, 0), leg(30, -9, 'round')], {
    vsTwoHigh: [leg(12, 0), leg(26, -6, 'sharp')],
  }),
  skinnyPost: r('Skinny post', 17, [leg(9, 0), leg(24, -4, 'speed')]),
  go: r('Go', 25, [leg(32, 0.5)], { vsTwoHigh: [leg(14, 0.5), leg(26, 3, 'round')] }),
  fade: r('Fade', 18, FADE, { vsTwoHigh: [leg(5, 1.5), leg(17, 4, 'round', true)] }),
  backShoulder: r('Back-shoulder fade', 14, [leg(5, 1.5), leg(15, 2.5), leg(14, 3.5, 'sharp')]),
  sluggo: r('Slant and go', 24, [leg(2, 0), leg(4, -2, 'sharp'), leg(28, -1, 'speed')]),
  outAndUp: r('Out and up', 24, [leg(5, 0), leg(5, 3, 'sharp'), leg(28, 4, 'speed')]),
  // Inside receivers
  seam: r('Seam', 20, [leg(26, -1)], {
    vsTwoHigh: [leg(12, -0.5), leg(26, -1.5, 'speed')],
  }),
  bender: r('Seam bender', 18, [leg(26, -1)], {
    vsTwoHigh: [leg(12, -0.5), leg(22, -6, 'round')],
  }),
  /** The pop: up the seam a few steps behind the run fake, settling in the hole the backer who
   *  came up for the run left. */
  pop: r('Pop', 7, [leg(4, 0), leg(8, -1.5, 'round', true)]),
  stick: r('Stick', 6, [leg(6, 0), leg(6, -1, 'sharp', true)], {
    option: true,
    vsMan: [leg(6, 0), leg(6, 4, 'sharp')],
    hot: [leg(3, 0), leg(3, -1, 'sharp', true)],
  }),
  spot: r('Spot', 6, [leg(4, -2), leg(6, -4, 'round', true)], {
    vsMan: [leg(4, -2), leg(7, -6, 'sharp')],
  }),
  choice: r('Choice', 7, [leg(7, 0), leg(7, -0.5, 'sharp', true)], {
    option: true,
    vsMan: [leg(7, 0), leg(7, 5, 'sharp')],
  }),
  stickNod: r('Stick nod', 20, [leg(6, 0), leg(7, -1, 'sharp'), leg(26, 0, 'speed')]),
  in5: r('In', 5, [leg(5, 0), leg(5, -9, 'sharp')], {
    vsZone: [leg(5, 0), leg(5, -6, 'sharp', true)],
  }),
  switchIn: r('Switch seam', 20, [leg(3, -2.5), leg(26, -5, 'round')]),
  switchOut: r('Switch go', 22, [leg(3, 2.5), leg(28, 5, 'round')]),
  arrow: r('Arrow', 3, [leg(2, 5), leg(4, 12, 'round')]),
  whip: r('Whip', 4, [leg(4, -2), leg(4, 4, 'sharp')]),
  flag: r('Flag', 15, [leg(9, 0), leg(18, 7, 'round')], {
    vsTwoHigh: [leg(9, -1), leg(16, 8, 'sharp')],
  }),
  sail: r('Sail', 14, [leg(10, 0), leg(16, 9, 'round')]),
  shallow: r('Shallow', 5, [leg(2, -3), leg(5, -22, 'round')], {
    vsZone: [leg(2, -3), leg(5, -12, 'round', true)],
  }),
  drag: r('Drag', 3, [leg(2, -2), leg(3, -18, 'round')], {
    vsZone: [leg(2, -2), leg(3, -10, 'round', true)],
  }),
  mesh: r('Mesh', 5, [leg(2, -2), leg(5, -20, 'round')], {
    vsZone: [leg(2, -2), leg(5, -10, 'round', true)],
  }),
  cross: r('Deep cross', 15, [leg(7, -2), leg(16, -24, 'round')], {
    vsZone: [leg(7, -2), leg(16, -18, 'round', true)],
  }),
  over: r('Over', 17, [leg(9, -1), leg(18, -26, 'round')], {
    vsZone: [leg(9, -1), leg(18, -18, 'round', true)],
  }),
  // Backs
  swing: r('Swing', 0, [leg(-1, 4), leg(1, 11, 'round')]),
  checkdown: r('Check-release', 3, [leg(2, 1), leg(4, 2, 'sharp', true)], { late: true }),
  angle: r('Angle', 5, [leg(3, 4), leg(5, -1, 'sharp')]),
  wheel: r('Wheel', 18, [leg(1, 6), leg(6, 12, 'round'), leg(26, 13, 'round')]),
  backFlat: r('Flat', 2, [leg(0, 4), leg(2, 10, 'round')]),
  backSeam: r('Seam', 16, [leg(3, 3), leg(22, 4, 'round')]),
  texas: r('Texas', 5, [leg(3, 5), leg(6, -2, 'sharp')], {
    vsZone: [leg(3, 5), leg(6, 1, 'sharp', true)],
  }),
  // Screens and throws behind the line: a screen the line leads sets up at its end, behind its
  // blockers, and waits on the ball; the rest are caught on the move
  bubble: r('Bubble', -1, [leg(-2, 2), leg(-1, 7, 'round')]),
  now: r('Now', -1, [leg(-1, 0.5)]),
  // a tunnel comes back inside toward the line, caught a few yards outside its tackle where
  // the tackle and guard get out in front of it
  tunnel: r('Tunnel', -1, [leg(-1, -1), leg(-1, 5, 'round', true)], { fromTackle: true }),
  // a back's screen sets up where its blockers will be, measured from the line, in front of
  // the quarterback's drop wherever the back lined up: he releases out behind the tackle at
  // about his own depth, under the rush the line lets go upfield, then settles
  rbScreen: r('Screen', -2, [leg(-4.5, 3.5), leg(-2.5, 7, 'round', true)], {
    late: true,
    fromLine: true,
  }),
  slip: r('Slip screen', -1, [leg(-2.5, 2), leg(-1.5, 8, 'round', true)], {
    late: true,
    fromLine: true,
  }),
  middleScreen: r('Middle screen', -1, [leg(-2, 0), leg(-1.5, -4, 'round', true)], {
    late: true,
    fromLine: true,
  }),
  throwback: r('Throwback screen', 0, [leg(1, -3), leg(0, -14, 'round', true)]),
  shovel: r('Shovel', -1, [leg(-1, -2), leg(1, -3, 'round')]),
  // The end of a half
  hailMary: r('Go', 45, [leg(48, 0)]),
  hookLateral: r('Hook and lateral', 10, [leg(11, 0), leg(10, -1, 'sharp', true)], {
    pitch: true,
  }),
  // the back on the hook and lateral: out and up to come by the hook a few yards behind it,
  // there for the pitch once it is caught
  trail: r('Trail', 8, [leg(2, 6), leg(6, 12, 'round')]),
} satisfies Record<string, Route>;
export type RouteName = keyof typeof ROUTES;

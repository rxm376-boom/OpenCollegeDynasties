// Basketball's playbook in the live contract's shape (hoops.ts HoopsSet and HoopsDefense): the
// half-court sets a staff calls and the defenses it plays, which the live engine's AI runs. Spots
// are meters out from the baseline of the rim the team attacks, and across (+ to the strong side,
// to the right facing that rim). The engine mirrors a set to the side the ball is on. The staff's
// call sheet comes from the program's style (hoops/types.ts HStyle) and its players' skills, the
// same style the ratings sim plays, so both engines play one team the same way.
import type { HStyle } from '../hoops/types';
import type { Calls, CourtSpot, HoopsDefense, HoopsInbound, HoopsSet } from './hoops';

const at = (x: number, z: number): CourtSpot => ({ x, z });

/** The places on the half court sets are drawn from. The three-point arc is 6.75 m from the rim
 *  (6.6 m in the corners); the rim is 1.6 m out from the baseline. */
export const PLACES = {
  top: at(8.8, 0),
  slotR: at(8.4, 2.6),
  slotL: at(8.4, -2.6),
  wingR: at(6.6, 5.2),
  wingL: at(6.6, -5.2),
  cornerR: at(1.1, 7),
  cornerL: at(1.1, -7),
  elbowR: at(5.9, 2),
  elbowL: at(5.9, -2),
  highPost: at(6, 0),
  blockR: at(2.6, 2.2),
  blockL: at(2.6, -2.2),
  dunkerR: at(0.9, 2.9),
  dunkerL: at(0.9, -2.9),
  shortR: at(1.6, 4.4),
  shortL: at(1.6, -4.4),
} as const;
const P = PLACES;

export const SETS: Record<string, HoopsSet> = {
  'four-out': {
    id: 'four-out',
    name: 'Four Out Motion',
    start: { 1: P.top, 2: P.wingR, 3: P.wingL, 4: P.cornerR, 5: P.blockL },
    steps: [
      { when: { on: 'start' }, actions: { 1: { do: 'pass', to: 2 } } },
      {
        when: { on: 'pass-to', spot: 2 },
        actions: {
          1: { do: 'cut', to: at(1.4, -1.2), kind: 'basket' },
          3: { do: 'move', to: P.top },
          5: { do: 'post', block: 'low' },
        },
      },
      {
        when: { on: 'arrived' },
        actions: { 1: { do: 'space', to: P.wingL }, 2: { do: 'pass', to: 5 } },
      },
      {
        when: { on: 'pass-to', spot: 5 },
        actions: {
          2: { do: 'cut', to: P.slotR, kind: 'v' },
          4: { do: 'cut', to: at(1.2, 1.6), kind: 'basket' },
        },
      },
    ],
    looks: [5, 2, 1, 3, 4],
    against: 'man',
    summary: { family: 'motion', shot: 'post', complexity: 2 },
  },
  'five-out': {
    id: 'five-out',
    name: 'Five Out',
    start: { 1: P.top, 2: P.wingR, 3: P.wingL, 4: P.cornerR, 5: P.cornerL },
    steps: [
      { when: { on: 'start' }, actions: { 1: { do: 'pass', to: 2 } } },
      {
        when: { on: 'pass-to', spot: 2 },
        actions: {
          1: { do: 'cut', to: at(1.3, -0.8), kind: 'basket' },
          3: { do: 'move', to: P.top },
          5: { do: 'space', to: P.wingL },
        },
      },
      {
        when: { on: 'arrived' },
        actions: { 1: { do: 'space', to: P.cornerL }, 2: { do: 'drive', side: -1 } },
      },
    ],
    looks: [2, 3, 1, 4, 5],
    against: 'man',
    summary: { family: 'motion', shot: 'three', complexity: 1 },
  },
  'high-pick': {
    id: 'high-pick',
    name: 'High Pick and Roll',
    start: { 1: P.top, 2: P.cornerR, 3: P.wingL, 4: P.cornerL, 5: at(6.2, 1.4) },
    steps: [
      {
        when: { on: 'start' },
        actions: { 5: { do: 'screen', for: 1, at: at(8.3, 0.9), kind: 'ball' } },
      },
      {
        when: { on: 'screen-set', by: 5 },
        actions: {
          1: { do: 'drive', side: -1 },
          5: { do: 'roll', to: at(1.8, -0.4) },
          3: { do: 'space', to: at(7.8, -4.4) },
        },
      },
      {
        when: { on: 'read', of: 5, sees: 'switch' },
        actions: { 1: { do: 'pass', to: 5 }, 2: { do: 'space', to: P.wingR } },
      },
      {
        when: { on: 'read', of: 5, sees: 'open' },
        actions: { 1: { do: 'pass', to: 5 }, 4: { do: 'space', to: P.cornerL } },
      },
    ],
    looks: [1, 5, 2, 4, 3],
    against: 'man',
    summary: { family: 'pick-and-roll', shot: 'rim', complexity: 1 },
  },
  'spread-pop': {
    id: 'spread-pop',
    name: 'Spread Pick and Pop',
    start: { 1: P.top, 2: P.wingR, 3: P.cornerL, 4: at(6.2, -1.2), 5: P.dunkerR },
    steps: [
      {
        when: { on: 'start' },
        actions: { 4: { do: 'screen', for: 1, at: at(8.4, -0.9), kind: 'ball' } },
      },
      {
        when: { on: 'screen-set', by: 4 },
        actions: { 1: { do: 'drive', side: 1 }, 4: { do: 'pop', to: at(7.6, -4.2) } },
      },
      {
        when: { on: 'read', of: 4, sees: 'open' },
        actions: { 1: { do: 'pass', to: 4 } },
      },
    ],
    looks: [4, 1, 2, 3, 5],
    against: 'man',
    summary: { family: 'pick-and-roll', shot: 'three', complexity: 1 },
  },
  horns: {
    id: 'horns',
    name: 'Horns',
    start: { 1: P.top, 2: P.cornerR, 3: P.cornerL, 4: P.elbowL, 5: P.elbowR },
    steps: [
      {
        when: { on: 'start' },
        actions: { 5: { do: 'screen', for: 1, at: at(8.2, 1), kind: 'ball' } },
      },
      {
        when: { on: 'screen-set', by: 5 },
        actions: {
          1: { do: 'drive', side: -1 },
          5: { do: 'roll', to: at(1.8, 0.6) },
          4: { do: 'pop', to: at(8.6, -2.2) },
        },
      },
      {
        when: { on: 'read', of: 1, sees: 'help' },
        actions: { 1: { do: 'pass', to: 4 } },
      },
    ],
    looks: [1, 5, 4, 2, 3],
    against: 'man',
    summary: { family: 'pick-and-roll', shot: 'mid', complexity: 2 },
  },
  flex: {
    id: 'flex',
    name: 'Flex',
    start: { 1: P.slotL, 4: P.slotR, 2: P.cornerR, 3: P.cornerL, 5: P.blockL },
    steps: [
      { when: { on: 'start' }, actions: { 1: { do: 'pass', to: 4 } } },
      {
        when: { on: 'pass-to', spot: 4 },
        actions: { 5: { do: 'screen', for: 3, at: at(2.4, -3.4), kind: 'back' } },
      },
      {
        when: { on: 'screen-set', by: 5 },
        actions: {
          3: { do: 'cut', to: P.blockR, kind: 'basket' },
          1: { do: 'screen', for: 5, at: at(3.4, -2.6), kind: 'down' },
        },
      },
      {
        when: { on: 'screen-set', by: 1 },
        actions: { 5: { do: 'cut', to: P.slotL, kind: 'v' }, 1: { do: 'space', to: P.cornerL } },
      },
    ],
    looks: [3, 5, 4, 2, 1],
    against: 'man',
    summary: { family: 'continuity', shot: 'rim', complexity: 3 },
  },
  ucla: {
    id: 'ucla',
    name: 'UCLA Cut',
    start: { 1: P.slotR, 2: P.wingR, 3: P.wingL, 4: P.cornerL, 5: P.elbowR },
    steps: [
      { when: { on: 'start' }, actions: { 1: { do: 'pass', to: 2 } } },
      {
        when: { on: 'pass-to', spot: 2 },
        actions: { 5: { do: 'screen', for: 1, at: at(6.2, 2.6), kind: 'back' } },
      },
      {
        when: { on: 'screen-set', by: 5 },
        actions: {
          1: { do: 'cut', to: at(1.5, 1.2), kind: 'basket' },
          5: { do: 'pop', to: P.top },
        },
      },
      {
        when: { on: 'arrived' },
        actions: { 1: { do: 'space', to: P.cornerR }, 2: { do: 'pass', to: 5 } },
      },
    ],
    looks: [1, 5, 2, 3, 4],
    against: 'man',
    summary: { family: 'set', shot: 'rim', complexity: 2 },
  },
  floppy: {
    id: 'floppy',
    name: 'Floppy',
    start: { 1: P.top, 2: at(1, 1), 3: at(1, -1), 4: P.blockR, 5: P.blockL },
    steps: [
      {
        when: { on: 'start' },
        actions: {
          4: { do: 'screen', for: 2, at: at(3.4, 3), kind: 'down' },
          5: { do: 'screen', for: 3, at: at(3.4, -3), kind: 'stagger' },
        },
      },
      {
        when: { on: 'screen-set', by: 4 },
        actions: {
          2: { do: 'cut', to: P.wingR, kind: 'curl' },
          3: { do: 'cut', to: P.wingL, kind: 'v' },
        },
      },
      { when: { on: 'arrived' }, actions: { 1: { do: 'pass', to: 2 } } },
      {
        when: { on: 'pass-to', spot: 2 },
        actions: { 4: { do: 'post', block: 'low' }, 5: { do: 'space', to: P.dunkerL } },
      },
    ],
    looks: [2, 3, 4, 1, 5],
    against: 'man',
    summary: { family: 'set', shot: 'mid', complexity: 2 },
  },
  'post-up': {
    id: 'post-up',
    name: 'Post Up',
    start: { 1: P.slotL, 2: P.wingR, 3: P.wingL, 4: P.cornerL, 5: P.blockR },
    steps: [
      {
        when: { on: 'start' },
        actions: { 1: { do: 'pass', to: 2 }, 5: { do: 'post', block: 'low' } },
      },
      { when: { on: 'pass-to', spot: 2 }, actions: { 2: { do: 'pass', to: 5 } } },
      {
        when: { on: 'pass-to', spot: 5 },
        actions: {
          2: { do: 'cut', to: P.slotR, kind: 'v' },
          3: { do: 'space', to: P.top },
          4: { do: 'space', to: P.wingL },
        },
      },
    ],
    looks: [5, 2, 1, 3, 4],
    against: 'man',
    summary: { family: 'post', shot: 'post', complexity: 1 },
  },
  'hand-off': {
    id: 'hand-off',
    name: 'Hand-Off Weave',
    start: { 1: P.top, 2: P.wingR, 3: P.wingL, 4: P.cornerL, 5: at(8, -1.8) },
    steps: [
      { when: { on: 'start' }, actions: { 1: { do: 'pass', to: 5 } } },
      {
        when: { on: 'pass-to', spot: 5 },
        actions: {
          2: { do: 'cut', to: at(8.2, 1.6), kind: 'v' },
          1: { do: 'cut', to: P.cornerR, kind: 'basket' },
        },
      },
      { when: { on: 'arrived' }, actions: { 5: { do: 'hand-off', to: 2 } } },
      {
        when: { on: 'pass-to', spot: 2 },
        actions: { 5: { do: 'roll', to: at(1.8, 0.8) }, 2: { do: 'drive', side: 1 } },
      },
    ],
    looks: [2, 5, 1, 3, 4],
    against: 'man',
    summary: { family: 'motion', shot: 'mid', complexity: 2 },
  },
  overload: {
    id: 'overload',
    name: 'Zone Overload',
    start: { 1: at(8.4, -1.4), 2: P.wingR, 3: P.cornerR, 4: P.shortR, 5: P.highPost },
    steps: [
      { when: { on: 'start' }, actions: { 1: { do: 'pass', to: 2 } } },
      {
        when: { on: 'pass-to', spot: 2 },
        actions: { 5: { do: 'move', to: P.elbowR }, 1: { do: 'space', to: P.wingL } },
      },
      { when: { on: 'arrived' }, actions: { 2: { do: 'pass', to: 3 } } },
      {
        when: { on: 'pass-to', spot: 3 },
        actions: { 4: { do: 'cut', to: at(1.4, 1.8), kind: 'basket' } },
      },
    ],
    looks: [3, 2, 4, 5, 1],
    against: 'zone',
    summary: { family: 'zone', shot: 'three', complexity: 2 },
  },
  'high-low': {
    id: 'high-low',
    name: 'Zone High-Low',
    start: { 1: P.top, 2: P.wingR, 3: P.wingL, 4: P.shortL, 5: P.highPost },
    steps: [
      { when: { on: 'start' }, actions: { 1: { do: 'pass', to: 2 } } },
      { when: { on: 'pass-to', spot: 2 }, actions: { 2: { do: 'pass', to: 5 } } },
      {
        when: { on: 'pass-to', spot: 5 },
        actions: {
          4: { do: 'cut', to: at(1.3, -0.8), kind: 'basket' },
          5: { do: 'pass', to: 4 },
        },
      },
    ],
    looks: [5, 4, 2, 3, 1],
    against: 'zone',
    summary: { family: 'zone', shot: 'rim', complexity: 2 },
  },
};

/** Inbound plays for the front court, under the basket and from the side. */
export const INBOUNDS: Record<string, HoopsInbound> = {
  box: {
    id: 'box',
    name: 'Box',
    from: 'baseline',
    start: [at(5.8, 2.3), at(1.9, 2.3), at(1.9, -2.3), at(5.8, -2.3)],
    moves: [
      // the weak block screens across; off it the shooter on the ball side pops to the corner
      // and the weak elbow dives; the point comes back as the safety once the corner is filled
      { who: 2, to: at(1.8, 1.2), screen: true },
      { who: 1, to: at(0.9, 6.6), after: 0 },
      { who: 3, to: at(1.2, 0.4), after: 0 },
      { who: 0, to: at(8.6, 1), after: 1 },
    ],
  },
  stack: {
    id: 'stack',
    name: 'Stack',
    from: 'baseline',
    start: [at(4.6, 2.2), at(3.8, 2.2), at(3, 2.2), at(5.4, 2.2)],
    moves: [
      // the stack breaks on the slap: the top man to the corner, the bottom man to the rim, the
      // second to the far wing; the safety comes back once the corner is filled
      { who: 0, to: at(0.9, 6.6) },
      { who: 2, to: at(1.2, 0.6) },
      { who: 1, to: at(6.4, -5) },
      { who: 3, to: at(8.6, 0.5), after: 0 },
    ],
  },
  line: {
    id: 'line',
    name: 'Line',
    from: 'baseline',
    start: [at(6.2, 0.5), at(4.8, 0.3), at(3.4, 0.2), at(2, 0.1)],
    moves: [
      // the line peels off on the slap: front man to the block, the next two to the corners;
      // the back man comes up as the safety once the block is filled
      { who: 3, to: at(1.3, 1.6) },
      { who: 2, to: at(0.9, 6.6) },
      { who: 1, to: at(0.9, -6.6) },
      { who: 0, to: at(7.4, 3.8), after: 0 },
    ],
  },
  'side-flare': {
    id: 'side-flare',
    name: 'Side Flare',
    from: 'side',
    start: [at(7.4, 2.8), at(5.6, -0.6), at(1.1, -6.8), at(2.2, 2.6)],
    moves: [
      // a back screen for the point's cut to the rim once it is set, the screener popping to the
      // top once the cutter is by; the big comes up to the ball as the short safety
      { who: 1, to: at(6.6, 1.6), screen: true },
      { who: 0, to: at(1.4, 0.9), after: 0 },
      { who: 1, to: at(8.8, 0), after: 1 },
      { who: 3, to: at(5.4, 5.6), after: 0 },
    ],
  },
  'side-stack': {
    id: 'side-stack',
    name: 'Side Stack',
    from: 'side',
    start: [at(6.4, 4.2), at(5.6, 4.2), at(4.8, 4.2), at(7.2, 4.2)],
    moves: [
      // the stack breaks on the slap, the top man out to the top and the bottom man to the
      // rim; the second goes to the far corner off the rim cut, the back man to the ball off him
      { who: 0, to: at(8.8, 0) },
      { who: 2, to: at(1.4, 1.2) },
      { who: 1, to: at(1.1, -6.8), after: 1 },
      { who: 3, to: at(5.6, 6.6), after: 2 },
    ],
  },
};
/** The inbound plays for a restart: under the basket or from the side. */
export function inboundsFor(from: HoopsInbound['from']) {
  return Object.values(INBOUNDS).filter((p) => p.from === from);
}

export const DEFENSES: Record<string, HoopsDefense> = {
  'man-over': {
    id: 'man-over',
    name: 'Man, Over Screens',
    kind: 'man',
    screens: 'over',
    help: 'standard',
    summary: { family: 'man', pressure: 0.5, complexity: 1 },
  },
  'man-switch': {
    id: 'man-switch',
    name: 'Man, Switch Everything',
    kind: 'man',
    screens: 'switch',
    help: 'standard',
    summary: { family: 'man', pressure: 0.5, complexity: 1 },
  },
  'man-under': {
    id: 'man-under',
    name: 'Man, Under Screens',
    kind: 'man',
    screens: 'under',
    help: 'pack',
    summary: { family: 'man', pressure: 0.3, complexity: 1 },
  },
  'man-hedge': {
    id: 'man-hedge',
    name: 'Man, Hedge',
    kind: 'man',
    screens: 'hedge',
    help: 'standard',
    summary: { family: 'man', pressure: 0.6, complexity: 2 },
  },
  'man-drop': {
    id: 'man-drop',
    name: 'Man, Drop',
    kind: 'man',
    screens: 'drop',
    help: 'standard',
    summary: { family: 'man', pressure: 0.4, complexity: 1 },
  },
  'man-ice': {
    id: 'man-ice',
    name: 'Man, Ice',
    kind: 'man',
    screens: 'ice',
    help: 'standard',
    summary: { family: 'man', pressure: 0.5, complexity: 2 },
  },
  'pack-line': {
    id: 'pack-line',
    name: 'Pack Line',
    kind: 'man',
    screens: 'over',
    help: 'pack',
    summary: { family: 'man', pressure: 0.35, complexity: 2 },
  },
  'man-trap': {
    id: 'man-trap',
    name: 'Man, Trap Screens',
    kind: 'man',
    screens: 'trap',
    help: 'standard',
    summary: { family: 'man', pressure: 0.75, complexity: 3 },
  },
  deny: {
    id: 'deny',
    name: 'Man, Deny',
    kind: 'man',
    screens: 'hedge',
    help: 'deny',
    summary: { family: 'man', pressure: 0.8, complexity: 2 },
  },
  'zone-23': {
    id: 'zone-23',
    name: '2-3 Zone',
    kind: 'zone',
    zone: { 1: at(7, -2.1), 2: at(7, 2.1), 3: at(3.2, -3.9), 4: at(3.2, 3.9), 5: at(2.1, 0) },
    summary: { family: 'zone', pressure: 0.3, complexity: 1 },
  },
  'zone-32': {
    id: 'zone-32',
    name: '3-2 Zone',
    kind: 'zone',
    zone: { 1: at(8.2, 0), 2: at(6.6, 4.3), 3: at(6.6, -4.3), 4: at(2.6, 2.6), 5: at(2.6, -2.6) },
    summary: { family: 'zone', pressure: 0.4, complexity: 1 },
  },
  'zone-131': {
    id: 'zone-131',
    name: '1-3-1 Zone',
    kind: 'zone',
    zone: { 1: at(8.6, 0), 2: at(5.9, 4.6), 3: at(5.9, -4.6), 5: at(5.6, 0), 4: at(1.7, 0) },
    summary: { family: 'zone', pressure: 0.5, complexity: 2 },
  },
  matchup: {
    id: 'matchup',
    name: 'Matchup Zone',
    kind: 'zone',
    matchup: true,
    zone: { 1: at(7, -2.1), 2: at(7, 2.1), 3: at(3.2, -3.9), 4: at(3.2, 3.9), 5: at(2.1, 0) },
    summary: { family: 'zone', pressure: 0.45, complexity: 3 },
  },
  'press-1211': {
    id: 'press-1211',
    name: '1-2-1-1 Full-Court Press',
    kind: 'press',
    press: {
      depth: 'full',
      traps: [at(22, 5.6), at(22, -5.6), at(15.6, 6), at(15.6, -6)],
      fallBack: 'zone-23',
    },
    summary: { family: 'press', pressure: 0.9, complexity: 3 },
  },
  'press-221': {
    id: 'press-221',
    name: '2-2-1 Three-Quarter Press',
    kind: 'press',
    press: { depth: 'three-quarter', traps: [at(16, 6), at(16, -6)], fallBack: 'man-over' },
    summary: { family: 'press', pressure: 0.7, complexity: 2 },
  },
  'trap-131': {
    id: 'trap-131',
    name: '1-3-1 Half-Court Trap',
    kind: 'press',
    press: {
      depth: 'half',
      traps: [at(7.5, 6), at(7.5, -6), at(1.4, 6.8), at(1.4, -6.8)],
      fallBack: 'zone-131',
    },
    summary: { family: 'press', pressure: 0.8, complexity: 3 },
  },
};

/** The defense a press falls back into once the ball is past it, and a zone's homes. */
export function baseDefense(d: HoopsDefense): HoopsDefense {
  return d.kind === 'press' && d.press ? DEFENSES[d.press.fallBack] : d;
}

/**
 * The staff's calls for a team from its program's style: the sets it runs (tempo teams spread
 * the floor and shoot; grinding teams post up and run their continuity; everyone has a pick and
 * roll and two zone sets), each weighed once a game (hoops-ai.ts callSet); and its style's defense (man, zone or press), the defense of that kind read again
 * from the floor at every dead ball (hoops-ai.ts staffDefense).
 */
export function callSheet(style: HStyle): Calls {
  const sets: string[] = ['high-pick', 'four-out', 'overload', 'high-low'];
  if (style.three >= 1.05) sets.push('five-out', 'spread-pop', 'floppy');
  else if (style.three <= 0.96) sets.push('flex', 'post-up', 'ucla');
  else sets.push('horns', 'ucla', 'hand-off', 'floppy');
  // (a grinding team packs the lane)
  const defense =
    style.defense === 'press'
      ? 'press-1211'
      : style.defense === 'zone'
        ? 'zone-23'
        : style.pace <= 66
          ? 'pack-line'
          : 'man-over';
  return { set: sets[0], defense, sets, tempo: style.pace };
}

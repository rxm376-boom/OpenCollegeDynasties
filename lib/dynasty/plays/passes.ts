// Pass concepts and protections. Concepts are written against receiver numbers (S1 the widest
// receiver to the strength, W1 the widest away from it, B the back), with the quarterback's
// progression. A concept has variants for the sets it is run from: trips stick puts the flat on
// #3, two-by-two stick puts it on the back. Receivers a concept leaves out run `rest`.
import type { BlockRule, Key, Label, ProtectRule } from '../live/football';
import type { RouteName } from './routes';

export type PassVariant = {
  routes: Partial<Record<Label, RouteName>>;
  reads: Label[];
  /** Receivers who block on a screen or a run-pass option. */
  blocks?: Partial<Record<Label, BlockRule>>;
  /** Routes that turn hot against a blitz from their side. */
  hot?: Label[];
};

export type PassConcept = {
  id: string;
  name: string;
  family: 'quick' | 'cross' | 'flood' | 'dig' | 'vertical' | 'screen' | 'play-action' | 'rpo';
  drop: 0 | 1 | 3 | 5 | 7;
  variants: PassVariant[];
  rest?: RouteName;
  launch?: 'pocket' | 'boot' | 'sprint' | 'naked' | 'rollout';
  /** Play action: the run he fakes. */
  fake?: string;
  protection: string;
  /** A defender read instead of the coverage. */
  key?: Key;
  /** Mirrored: the quarterback picks a side before the snap. */
  choose?: boolean;
  /** A run-pass option: the run the line blocks and the defender read. */
  rpo?: { run: string; key: Key; presnap?: boolean };
  /** Called only on the last play of a half. */
  when?: 'last-play';
  needs?: ('gun' | 'under' | 'te')[];
};

const FLAT_DEFENDER: Key = { side: 'play', from: 'Y', count: 2, off: true },
  APEX: Key = { side: 'play', from: 'Y', count: 1, off: true },
  BACKER: Key = { side: 'play', from: 'G', count: 1, off: true };

const v = (
  routes: PassVariant['routes'],
  reads: Label[],
  more: Omit<PassVariant, 'routes' | 'reads'> = {},
): PassVariant => ({ routes, reads, ...more });

export const PASS_CONCEPTS: PassConcept[] = [
  // Quick game
  {
    id: 'hitch-seam',
    name: 'Hitch Seam',
    family: 'quick',
    drop: 3,
    variants: [v({ S1: 'hitch', S2: 'seam', W1: 'hitch', B: 'checkdown' }, ['S1', 'S2', 'W1'])],
    rest: 'seam',
    protection: 'quick',
    choose: true,
  },
  {
    id: 'slant-flat',
    name: 'Slant Flat',
    family: 'quick',
    drop: 3,
    variants: [
      v({ S1: 'slant', S2: 'flat', W1: 'slant', B: 'checkdown' }, ['S1', 'S2', 'W1'], {
        hot: ['S1'],
      }),
    ],
    rest: 'slant',
    protection: 'quick',
    key: FLAT_DEFENDER,
    choose: true,
  },
  {
    id: 'stick',
    name: 'Stick',
    family: 'quick',
    drop: 3,
    variants: [
      v({ S1: 'fade', S2: 'stick', S3: 'flat', W1: 'slant', B: 'checkdown' }, ['S3', 'S2', 'W1']),
      v({ S1: 'fade', S2: 'stick', B: 'backFlat', W1: 'slant' }, ['B', 'S2', 'W1']),
    ],
    rest: 'stick',
    protection: 'quick',
    key: FLAT_DEFENDER,
  },
  {
    id: 'stick-nod',
    name: 'Stick Nod',
    family: 'quick',
    drop: 5,
    variants: [
      v({ S1: 'fade', S2: 'stickNod', S3: 'flat', W1: 'dig', B: 'checkdown' }, ['S2', 'S3', 'W1']),
      v({ S1: 'fade', S2: 'stickNod', B: 'backFlat', W1: 'dig' }, ['S2', 'B', 'W1']),
    ],
    rest: 'curl',
    protection: 'half-slide',
  },
  {
    id: 'snag',
    name: 'Snag',
    family: 'quick',
    drop: 3,
    variants: [
      v({ S1: 'spot', S2: 'flag', S3: 'flat', W1: 'slant', B: 'checkdown' }, ['S2', 'S1', 'S3']),
      v({ S1: 'spot', S2: 'flag', B: 'backFlat', W1: 'slant' }, ['S2', 'S1', 'B']),
    ],
    rest: 'hitch',
    protection: 'quick',
  },
  {
    id: 'spacing',
    name: 'Spacing',
    family: 'quick',
    drop: 3,
    variants: [
      v({ S1: 'hitch', S2: 'stick', S3: 'spot', W1: 'hitch', B: 'backFlat' }, ['S3', 'S2', 'B']),
      v({ S1: 'hitch', S2: 'stick', W1: 'hitch', W2: 'stick', B: 'backFlat' }, ['S2', 'B', 'W2']),
    ],
    rest: 'hitch',
    protection: 'quick',
    choose: true,
  },
  {
    id: 'smash',
    name: 'Smash',
    family: 'flood',
    drop: 3,
    variants: [
      v({ S1: 'hitch', S2: 'corner', W1: 'hitch', W2: 'corner', B: 'checkdown' }, [
        'S2',
        'S1',
        'B',
      ]),
      v({ S1: 'hitch', S2: 'corner', W1: 'slant', B: 'checkdown' }, ['S2', 'S1', 'W1']),
    ],
    rest: 'seam',
    protection: 'quick',
    choose: true,
  },
  {
    id: 'curl-flat',
    name: 'Curl Flat',
    family: 'quick',
    drop: 5,
    variants: [
      v({ S1: 'curl', S2: 'flat', W1: 'curl', W2: 'flat', B: 'checkdown' }, ['S1', 'S2', 'W1']),
      v({ S1: 'curl', S2: 'flat', W1: 'curl', B: 'backFlat' }, ['S1', 'S2', 'B']),
    ],
    rest: 'seam',
    protection: 'half-slide',
    key: FLAT_DEFENDER,
    choose: true,
  },
  {
    id: 'fade-out',
    name: 'Fade Out',
    family: 'quick',
    drop: 3,
    variants: [
      v({ S1: 'fade', S2: 'quickOut', W1: 'fade', W2: 'quickOut', B: 'checkdown' }, [
        'S2',
        'S1',
        'W2',
      ]),
      v({ S1: 'fade', S2: 'quickOut', W1: 'slant', B: 'checkdown' }, ['S2', 'S1', 'W1']),
    ],
    rest: 'quickOut',
    protection: 'quick',
    choose: true,
  },
  {
    id: 'quick-out',
    name: 'Quick Out',
    family: 'quick',
    drop: 3,
    variants: [
      v({ S1: 'quickOut', S2: 'seam', W1: 'quickOut', B: 'checkdown' }, ['S1', 'W1', 'S2']),
    ],
    rest: 'seam',
    protection: 'quick',
  },
  {
    id: 'double-slants',
    name: 'Double Slants',
    family: 'quick',
    drop: 3,
    variants: [
      v({ S1: 'slant', S2: 'slant', S3: 'flat', W1: 'hitch', B: 'checkdown' }, ['S2', 'S1', 'S3'], {
        hot: ['S2'],
      }),
      v(
        { S1: 'slant', S2: 'slant', W1: 'slant', W2: 'slant', B: 'checkdown' },
        ['S2', 'S1', 'W2'],
        { hot: ['S2', 'W2'] },
      ),
    ],
    rest: 'hitch',
    protection: 'quick',
    choose: true,
  },
  {
    id: 'all-hitches',
    name: 'All Hitches',
    family: 'quick',
    drop: 3,
    variants: [v({ S1: 'hitch', S2: 'hitch', W1: 'hitch', B: 'checkdown' }, ['S1', 'S2', 'W1'])],
    rest: 'hitch',
    protection: 'quick',
    choose: true,
  },
  // Dropback crossers
  {
    id: 'mesh',
    name: 'Mesh',
    family: 'cross',
    drop: 5,
    variants: [
      v({ S1: 'corner', S2: 'mesh', W1: 'corner', W2: 'mesh', B: 'swing' }, ['S2', 'W2', 'B']),
      v({ S1: 'corner', S2: 'choice', S3: 'mesh', W1: 'mesh', B: 'swing' }, ['S3', 'W1', 'S2']),
      v({ S1: 'corner', S2: 'mesh', W1: 'mesh', B: 'swing' }, ['S2', 'W1', 'B']),
    ],
    rest: 'corner',
    protection: 'bob',
  },
  {
    id: 'shallow',
    name: 'Shallow Cross',
    family: 'cross',
    drop: 5,
    variants: [
      v({ S1: 'go', S2: 'dig', W1: 'post', W2: 'shallow', B: 'checkdown' }, ['W2', 'S2', 'B']),
      v({ S1: 'go', S2: 'dig', W1: 'shallow', B: 'checkdown' }, ['W1', 'S2', 'B']),
    ],
    rest: 'curl',
    protection: 'half-slide',
  },
  {
    id: 'drive',
    name: 'Drive',
    family: 'cross',
    drop: 5,
    variants: [v({ S1: 'dig', S2: 'shallow', W1: 'post', B: 'checkdown' }, ['S2', 'S1', 'B'])],
    rest: 'go',
    protection: 'half-slide',
  },
  {
    id: 'y-cross',
    name: 'Y Cross',
    family: 'cross',
    drop: 5,
    variants: [
      v({ S1: 'comeback', S2: 'seam', S3: 'over', W1: 'post', B: 'checkdown' }, ['W1', 'S3', 'B']),
      v({ S1: 'comeback', S2: 'over', W1: 'post', B: 'checkdown' }, ['W1', 'S2', 'B']),
    ],
    rest: 'drag',
    protection: 'half-slide',
  },
  {
    id: 'levels',
    name: 'Levels',
    family: 'dig',
    drop: 5,
    variants: [
      v({ S1: 'dig', S2: 'in5', S3: 'seam', W1: 'go', B: 'checkdown' }, ['S1', 'S2', 'B']),
      v({ S1: 'dig', S2: 'in5', W1: 'go', B: 'swing' }, ['S1', 'S2', 'B']),
    ],
    rest: 'curl',
    protection: 'half-slide',
    key: BACKER,
  },
  {
    id: 'scissors',
    name: 'Scissors',
    family: 'flood',
    drop: 5,
    variants: [v({ S1: 'post', S2: 'corner', W1: 'dig', B: 'checkdown' }, ['S2', 'S1', 'W1'])],
    rest: 'curl',
    protection: 'half-slide',
    choose: true,
  },
  // Flood and high-low
  {
    id: 'flood',
    name: 'Flood',
    family: 'flood',
    drop: 5,
    variants: [
      v({ S1: 'go', S2: 'sail', S3: 'flat', W1: 'dig', B: 'checkdown' }, ['S2', 'S3', 'W1']),
      v({ S1: 'go', S2: 'sail', B: 'backFlat', W1: 'dig' }, ['S2', 'B', 'W1']),
    ],
    rest: 'curl',
    protection: 'half-slide',
  },
  {
    id: 'curl-wheel',
    name: 'Curl Wheel',
    family: 'vertical',
    drop: 5,
    variants: [v({ S1: 'curl', S2: 'wheel', W1: 'curl', B: 'checkdown' }, ['S2', 'S1', 'W1'])],
    rest: 'seam',
    protection: 'half-slide',
  },
  {
    id: 'corner-flat',
    name: 'Corner Flat',
    family: 'flood',
    drop: 5,
    variants: [
      v({ S1: 'slant', S2: 'corner', S3: 'flat', W1: 'curl', B: 'checkdown' }, ['S2', 'S3', 'S1']),
      v({ S1: 'slant', S2: 'corner', B: 'backFlat', W1: 'curl' }, ['S2', 'B', 'S1']),
    ],
    rest: 'curl',
    protection: 'half-slide',
  },
  {
    id: 'china',
    name: 'China',
    family: 'flood',
    drop: 5,
    variants: [v({ S1: 'whip', S2: 'corner', W1: 'dig', B: 'checkdown' }, ['S2', 'S1', 'W1'])],
    rest: 'curl',
    protection: 'half-slide',
  },
  {
    id: 'dagger',
    name: 'Dagger',
    family: 'dig',
    drop: 5,
    variants: [
      v({ S1: 'dig', S2: 'seam', S3: 'drag', W1: 'post', B: 'checkdown' }, ['S2', 'S1', 'S3']),
      v({ S1: 'dig', S2: 'seam', W1: 'post', B: 'checkdown' }, ['S2', 'S1', 'B']),
    ],
    rest: 'curl',
    protection: 'half-slide',
  },
  {
    id: 'mills',
    name: 'Mills',
    family: 'dig',
    drop: 7,
    variants: [v({ S1: 'post', S2: 'dig', W1: 'dig' }, ['S1', 'S2', 'W1'])],
    rest: 'curl',
    protection: 'half-slide',
  },
  {
    id: 'yankee',
    name: 'Yankee',
    family: 'dig',
    drop: 7,
    variants: [v({ S1: 'over', W1: 'post' }, ['W1', 'S1'])],
    rest: 'curl',
    protection: 'max',
  },
  {
    id: 'drive-post',
    name: 'Drive Post',
    family: 'cross',
    drop: 5,
    variants: [v({ S1: 'post', S2: 'shallow', W1: 'dig', B: 'checkdown' }, ['S1', 'W1', 'S2'])],
    rest: 'curl',
    protection: 'half-slide',
  },
  // Verticals
  {
    id: 'four-verts',
    name: 'Four Verticals',
    family: 'vertical',
    drop: 5,
    variants: [
      v({ S1: 'go', S2: 'bender', W1: 'go', W2: 'bender', B: 'checkdown' }, ['S2', 'W2', 'B']),
      v({ S1: 'go', S2: 'seam', S3: 'bender', W1: 'go', B: 'checkdown' }, ['S3', 'S2', 'B']),
    ],
    rest: 'go',
    protection: 'half-slide',
  },
  {
    id: 'choice',
    name: 'Choice',
    family: 'vertical',
    drop: 5,
    variants: [
      v({ S1: 'go', S2: 'seam', S3: 'choice', W1: 'curl', B: 'checkdown' }, ['S3', 'S2', 'W1']),
      v({ S1: 'go', S2: 'choice', W1: 'go', B: 'checkdown' }, ['S2', 'S1', 'B']),
    ],
    rest: 'go',
    protection: 'half-slide',
  },
  {
    id: 'double-post',
    name: 'Double Post',
    family: 'vertical',
    drop: 7,
    variants: [v({ S1: 'skinnyPost', S2: 'post', W1: 'dig', B: 'checkdown' }, ['S2', 'S1', 'W1'])],
    rest: 'curl',
    protection: 'half-slide',
  },
  {
    id: 'post-wheel',
    name: 'Post Wheel',
    family: 'vertical',
    drop: 7,
    variants: [v({ S1: 'post', S2: 'wheel', W1: 'dig', B: 'checkdown' }, ['S2', 'S1', 'W1'])],
    rest: 'curl',
    protection: 'half-slide',
  },
  {
    id: 'switch-verts',
    name: 'Switch Verticals',
    family: 'vertical',
    drop: 5,
    variants: [
      v({ S1: 'switchIn', S2: 'switchOut', W1: 'go', B: 'checkdown' }, ['S2', 'S1', 'W1']),
    ],
    rest: 'go',
    protection: 'half-slide',
  },
  {
    id: 'all-go',
    name: 'All Go',
    family: 'vertical',
    drop: 7,
    variants: [v({ S1: 'go', S2: 'go', W1: 'go', B: 'checkdown' }, ['S1', 'W1', 'S2'])],
    rest: 'go',
    protection: 'half-slide',
  },
  {
    id: 'back-shoulder',
    name: 'Back Shoulder',
    family: 'vertical',
    drop: 3,
    variants: [
      v({ S1: 'backShoulder', S2: 'seam', W1: 'backShoulder', B: 'checkdown' }, ['S1', 'W1', 'S2']),
    ],
    rest: 'curl',
    protection: 'quick',
    choose: true,
  },
  {
    id: 'hail-mary',
    name: 'Hail Mary',
    family: 'vertical',
    drop: 7,
    variants: [v({ S1: 'hailMary', S2: 'hailMary', W1: 'hailMary' }, ['S1', 'S2', 'W1'])],
    rest: 'hailMary',
    protection: 'max',
    when: 'last-play',
  },
  {
    id: 'hook-lateral',
    name: 'Hook and Lateral',
    family: 'quick',
    drop: 3,
    variants: [v({ S1: 'hookLateral', S2: 'go', W1: 'go', B: 'trail' }, ['S1', 'B'])],
    rest: 'go',
    protection: 'quick',
    when: 'last-play',
  },
  // Play action
  {
    id: 'pa-boot',
    name: 'PA Boot',
    family: 'play-action',
    drop: 5,
    variants: [
      v({ S1: 'over', S2: 'drag', W1: 'comeback' }, ['S2', 'S1', 'W1']),
      v({ S1: 'over', W1: 'comeback', B: 'backFlat' }, ['B', 'S1', 'W1']),
    ],
    rest: 'corner',
    launch: 'boot',
    fake: 'outside-zone',
    protection: 'boot',
  },
  {
    id: 'pa-naked',
    name: 'PA Naked',
    family: 'play-action',
    drop: 5,
    variants: [v({ S1: 'over', S2: 'drag', W1: 'corner' }, ['S2', 'W1', 'S1'])],
    rest: 'go',
    launch: 'naked',
    fake: 'outside-zone',
    protection: 'pa-zone',
    needs: ['te'],
  },
  {
    id: 'pa-crosser',
    name: 'PA Crosser',
    family: 'play-action',
    drop: 7,
    variants: [v({ S1: 'over', W1: 'post', S2: 'flat' }, ['W1', 'S1', 'S2'])],
    rest: 'dig',
    fake: 'inside-zone',
    protection: 'pa-zone',
  },
  {
    id: 'pa-flood',
    name: 'PA Flood',
    family: 'play-action',
    drop: 5,
    variants: [
      v({ S1: 'go', S2: 'sail', S3: 'flat', W1: 'post' }, ['S2', 'S3', 'W1']),
      v({ S1: 'go', S2: 'sail', W1: 'post', B: 'backFlat' }, ['S2', 'B', 'W1']),
    ],
    rest: 'curl',
    fake: 'inside-zone',
    protection: 'pa-zone',
  },
  {
    id: 'pa-shot',
    name: 'PA Shot',
    family: 'play-action',
    drop: 7,
    variants: [v({ S1: 'post', W1: 'go' }, ['S1', 'W1'])],
    rest: 'dig',
    fake: 'power',
    protection: 'max',
  },
  {
    id: 'pa-post-dig',
    name: 'PA Post Dig',
    family: 'play-action',
    drop: 7,
    variants: [v({ S1: 'dig', W1: 'post' }, ['W1', 'S1'])],
    rest: 'curl',
    fake: 'power',
    protection: 'pa-power',
  },
  {
    id: 'pa-seam',
    name: 'PA Seam',
    family: 'play-action',
    drop: 5,
    variants: [v({ S1: 'comeback', S2: 'seam', W1: 'post' }, ['S2', 'W1', 'S1'])],
    rest: 'curl',
    fake: 'triple-option',
    protection: 'pa-zone',
  },
  // Screens
  {
    id: 'rb-screen',
    name: 'RB Screen',
    family: 'screen',
    drop: 5,
    variants: [v({ B: 'rbScreen', S1: 'go', W1: 'go' }, ['B'])],
    rest: 'go',
    protection: 'screen',
  },
  {
    id: 'swing',
    name: 'Swing',
    family: 'screen',
    drop: 1,
    variants: [v({ B: 'swing' }, ['B'], { blocks: { S1: 'stalk', S2: 'stalk', S3: 'stalk' } })],
    rest: 'go',
    protection: 'quick',
  },
  {
    id: 'slip',
    name: 'Slip Screen',
    family: 'screen',
    drop: 3,
    variants: [v({ B: 'slip', S1: 'go', S2: 'seam', W1: 'go' }, ['B'])],
    rest: 'go',
    protection: 'screen',
  },
  {
    id: 'tunnel',
    name: 'Tunnel Screen',
    family: 'screen',
    drop: 1,
    variants: [v({ S1: 'tunnel' }, ['S1'], { blocks: { S2: 'kick-out', S3: 'climb' } })],
    rest: 'go',
    protection: 'screen',
  },
  {
    id: 'bubble',
    name: 'Bubble Screen',
    family: 'screen',
    drop: 1,
    variants: [
      v({ S3: 'bubble' }, ['S3'], { blocks: { S1: 'stalk', S2: 'stalk' } }),
      v({ S2: 'bubble' }, ['S2'], { blocks: { S1: 'stalk' } }),
    ],
    rest: 'go',
    protection: 'quick',
  },
  {
    id: 'now',
    name: 'Now Screen',
    family: 'screen',
    drop: 0,
    variants: [v({ S1: 'now' }, ['S1'], { blocks: { S2: 'stalk', S3: 'stalk' } })],
    rest: 'go',
    protection: 'quick',
  },
  {
    id: 'jailbreak',
    name: 'Jailbreak Screen',
    family: 'screen',
    drop: 1,
    variants: [v({ W1: 'tunnel' }, ['W1'], { blocks: { W2: 'kick-out' } })],
    rest: 'go',
    protection: 'screen',
  },
  {
    id: 'middle-screen',
    name: 'Middle Screen',
    family: 'screen',
    drop: 5,
    variants: [v({ B: 'middleScreen', S1: 'go', W1: 'go' }, ['B'])],
    rest: 'go',
    protection: 'screen',
  },
  {
    id: 'te-throwback',
    name: 'TE Throwback',
    family: 'screen',
    drop: 5,
    variants: [v({ S2: 'throwback', S1: 'go', W1: 'go', B: 'swing' }, ['S2', 'B'])],
    rest: 'go',
    launch: 'rollout',
    protection: 'screen',
    needs: ['te'],
  },
  // Run-pass options: the line blocks the run, the read decides
  {
    id: 'rpo-glance',
    name: 'Zone Glance',
    family: 'rpo',
    drop: 1,
    variants: [v({ S1: 'skinnyPost' }, ['S1'], { blocks: { S2: 'stalk', S3: 'stalk' } })],
    rest: 'go',
    protection: 'run',
    rpo: { run: 'inside-zone', key: APEX },
  },
  {
    id: 'rpo-bubble',
    name: 'Zone Bubble',
    family: 'rpo',
    drop: 0,
    variants: [
      v({ S3: 'bubble' }, ['S3'], { blocks: { S1: 'stalk', S2: 'stalk' } }),
      v({ S2: 'bubble' }, ['S2'], { blocks: { S1: 'stalk' } }),
    ],
    rest: 'go',
    protection: 'run',
    rpo: { run: 'inside-zone', key: APEX, presnap: true },
  },
  {
    id: 'rpo-stick',
    name: 'Zone Stick',
    family: 'rpo',
    drop: 1,
    variants: [
      v({ S1: 'fade', S2: 'stick', S3: 'flat' }, ['S2', 'S3']),
      v({ S1: 'fade', S2: 'stick' }, ['S2']),
    ],
    rest: 'go',
    protection: 'run',
    rpo: { run: 'inside-zone', key: APEX },
  },
  {
    id: 'rpo-slant',
    name: 'Zone Slant',
    family: 'rpo',
    drop: 1,
    variants: [v({ S1: 'slant', S2: 'flat' }, ['S1', 'S2'])],
    rest: 'go',
    protection: 'run',
    rpo: { run: 'inside-zone', key: BACKER },
  },
  {
    id: 'rpo-pop',
    name: 'Pop Pass',
    family: 'rpo',
    drop: 1,
    variants: [v({ S2: 'pop' }, ['S2'], { blocks: { S1: 'stalk' } })],
    rest: 'go',
    protection: 'run',
    rpo: { run: 'inside-zone', key: BACKER },
    needs: ['te'],
  },
  {
    id: 'rpo-now',
    name: 'Zone Now',
    family: 'rpo',
    drop: 0,
    variants: [v({ W1: 'now' }, ['W1'], { blocks: { W2: 'stalk' } })],
    rest: 'go',
    protection: 'run',
    rpo: { run: 'inside-zone', key: APEX, presnap: true },
  },
  {
    id: 'rpo-duo-glance',
    name: 'Duo Glance',
    family: 'rpo',
    drop: 1,
    variants: [v({ S1: 'skinnyPost' }, ['S1'], { blocks: { S2: 'stalk', S3: 'stalk' } })],
    rest: 'go',
    protection: 'run',
    rpo: { run: 'duo', key: APEX },
  },
  {
    id: 'rpo-duo-hitch',
    name: 'Duo Hitch',
    family: 'rpo',
    drop: 1,
    variants: [v({ S1: 'hitch', W1: 'hitch' }, ['S1', 'W1'])],
    rest: 'go',
    protection: 'run',
    rpo: { run: 'duo', key: APEX },
  },
  {
    id: 'rpo-power-bubble',
    name: 'Power Bubble',
    family: 'rpo',
    drop: 0,
    variants: [
      v({ S3: 'bubble' }, ['S3'], { blocks: { S1: 'stalk', S2: 'stalk' } }),
      v({ S2: 'bubble' }, ['S2'], { blocks: { S1: 'stalk' } }),
    ],
    rest: 'go',
    protection: 'run',
    rpo: { run: 'counter', key: APEX, presnap: true },
  },
  {
    id: 'rpo-counter-stick',
    name: 'Counter Stick',
    family: 'rpo',
    drop: 1,
    variants: [
      v({ S1: 'fade', S2: 'stick', S3: 'flat' }, ['S2', 'S3']),
      v({ S1: 'fade', S2: 'stick' }, ['S2']),
    ],
    rest: 'go',
    protection: 'run',
    rpo: { run: 'counter', key: APEX },
  },
];
export const PASS = Object.fromEntries(PASS_CONCEPTS.map((c) => [c.id, c])) as Record<
  string,
  PassConcept
>;

// ---------------------------------------------------------------------------------------------
// Protections. Line spots are named strong or weak; the back and tight ends get their rule when
// the concept leaves them in.

type LineSpot = 'ST' | 'SG' | 'C' | 'WG' | 'WT';
export type Protection = {
  id: string;
  name: string;
  line: Record<LineSpot, { rule: ProtectRule; side?: 'strong' | 'weak' }>;
  /** What a back left in does: block his side and release if nobody comes, or stay. */
  back: 'release' | 'stay' | 'chip';
  /** The side a back left in fills after his fake, when the protection sends him there rather
   *  than to his own side (the gap a pulling lineman leaves). */
  backSide?: 'strong' | 'weak';
  /** Inline tight ends stay in to block. */
  te: boolean;
};
const all = (rule: ProtectRule, side?: 'strong' | 'weak') => {
  const x = side ? { rule, side } : { rule };
  return { ST: x, SG: x, C: x, WG: x, WT: x };
};
export const PROTECTIONS: Protection[] = [
  {
    id: 'half-slide',
    name: 'Half Slide',
    line: {
      ST: { rule: 'slide', side: 'strong' },
      SG: { rule: 'slide', side: 'strong' },
      C: { rule: 'slide', side: 'strong' },
      WG: { rule: 'man' },
      WT: { rule: 'man' },
    },
    back: 'release',
    te: false,
  },
  {
    id: 'full-slide',
    name: 'Full Slide',
    line: all('slide', 'strong'),
    back: 'release',
    te: false,
  },
  { id: 'bob', name: 'Big on Big', line: all('man'), back: 'release', te: false },
  { id: 'empty', name: 'Empty', line: all('slide', 'weak'), back: 'release', te: false },
  { id: 'max', name: 'Max', line: all('man'), back: 'stay', te: true },
  {
    id: 'pa-zone',
    name: 'Play Action Zone',
    line: all('sell-run', 'strong'),
    back: 'stay',
    te: false,
  },
  {
    id: 'pa-power',
    name: 'Play Action Power',
    // the weak guard pulls: the weak tackle hinges inside to his gap and the back, off his
    // fake, fills behind him for the edge
    line: {
      ...all('sell-run', 'strong'),
      WG: { rule: 'pull', side: 'strong' },
      WT: { rule: 'hinge', side: 'weak' },
    },
    back: 'stay',
    backSide: 'weak',
    te: true,
  },
  {
    id: 'boot',
    name: 'Boot',
    line: { ...all('sell-run', 'strong'), SG: { rule: 'pull', side: 'weak' } },
    back: 'chip',
    te: false,
  },
  { id: 'sprint', name: 'Sprint Out', line: all('hinge', 'strong'), back: 'stay', te: false },
  { id: 'quick', name: 'Quick', line: all('quick'), back: 'release', te: false },
  { id: 'screen', name: 'Screen', line: all('screen-set'), back: 'release', te: false },
];
export const PROTECTION = Object.fromEntries(PROTECTIONS.map((p) => [p.id, p])) as Record<
  string,
  Protection
>;

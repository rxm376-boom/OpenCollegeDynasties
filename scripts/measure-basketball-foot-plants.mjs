import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { evaluator, landmarks, readGlb, tracksFor } from './asset-motion-inventory.mjs';
import { openReviewModel } from './motion-review-geometry.mjs';
import { localTypescript } from './read-project-ts.mjs';

const base = new URL('../public/assets/players/basketball/', import.meta.url);
const files = new URL('../components/dynasty/live/players/', import.meta.url);
const { basketballRig, basketballBinding, basketballFreeThrowWalk, basketballPhases, mirroredBasketballClip } =
  localTypescript(fileURLToPath(new URL('basketball-binding.ts', files)));
const rig = openReviewModel('basketball', 'player', new URL(basketballRig.model.split('/basketball/')[1], base));
const { points, travel } = landmarks('basketball', 'player', rig);
const bank = readGlb(new URL('animations/live-player.glb', base));
const stride = [['left', 0.055, 0.23], ['right', 0.46, 0.64]];
// Times are normalized across a move, including both halves of the mirrored walk.
const windows = {
  walk: [['right', 0.035, 0.235], ['left', 0.535, 0.735]],
  jog: stride,
  run: stride,
  sprint: stride,
  backpedal: [['left', 0.04, 0.22], ['right', 0.68, 0.95]],
  slide: [['left', 0.04, 0.45], ['right', 0.66, 0.96]],
  'absorb-bump': [['right', 2 / 14, 8 / 14], ['left', 10.5 / 14, 1]],
  'body-up': [['left', 0, 1], ['right', 0, 1]],
};
// One-shot contacts are measured in engine ticks. Keep the support interval
// short on pivots so the lifted heel can follow the authored rotation.
const cuts = {
  'cut:0': [['right', 1, 8]],
  'crossover:0': [
    ['right', 2, 7],
    ['left', 11, 18],
    ['right', 20, 22],
  ],
  'crossover:1': [['left', 10, 22]],
  'between-legs:0': [['right', 10, 17], ['left', 23, 26]],
  'between-legs:1': [['left', 0, 3], ['right', 15, 28]],
  'behind-back:0': [['left', 6, 10], ['right', 10, 20]],
  'hesitation:0': [['left', 6, 14]],
  'in-and-out:0': [['left', 7, 17]],
  'retreat-dribble:0': [['left', 4, 8], ['right', 15, 21]],
  'step-back:0': [['left', 3, 7], ['right', 12, 16]],
  'spin-move:0': [['left', 7, 18], ['right', 24, 32]],
  'size-up:0': [['left', 6, 12], ['right', 21, 26]],
};
const round = (x) => Number(x.toFixed(5));
const output = {};
function measure(take, plants, normalized) {
  const phases = basketballPhases[take];
  return plants.map(([foot, start, end]) => {
    const tick = normalized && phases ? start * phases.at(-1).end : start;
    const index = phases?.findIndex(({ end }) => tick <= end);
    const phase = phases?.[index];
    const low = phases?.[index - 1]?.end ?? 0;
    const k = phase ? (tick - low) / (phase.end - low) : start;
    const name = phase?.mirror ? mirroredBasketballClip(phase.clip) : (phase?.clip ?? take);
    const clip = bank.doc.animations.find((clip) => clip.name === name);
    assert(clip, `Missing ${take} clip ${name}`);
    const tracks = tracksFor(bank, clip);
    const duration = Math.max(...tracks.map(({ times }) => times.at(-1)));
    const from = phase?.from ?? 0;
    const time = from + ((phase?.to ?? duration) - from) * (phase?.reverse ? 1 - k : k);
    rig.reset();
    const point = evaluator(rig, points, travel, tracks)(time)[foot + 'Foot'];
    const sole = rig.foot(foot);
    assert(point.y > sole.y && point.y - sole.y < 0.28, `Invalid ${take} shoe`);
    return { foot, start, end, ankle: [round(point.x), round(point.y - sole.y), round(point.z)] };
  });
}
for (const [move, plants] of Object.entries(windows))
  output[move] = measure(basketballBinding.moves[move].clips[0], plants, true);
output.freeThrowWalk = measure(basketballFreeThrowWalk, [
  ['left', 0, 0.17],
  ['right', 0.31, 0.49],
  ['left', 0.83, 0.985],
], true);
output.cuts = Object.fromEntries(
  Object.entries(cuts).map(([take, plants]) => {
    assert(basketballPhases[take], `Missing timed cut ${take}`);
    return [take, measure(take, plants, false)];
  }),
);
const dest = new URL('basketball-foot-plants.json', files);
const data = JSON.stringify(output, null, 2) + '\n';
if (process.argv.includes('--check')) assert.equal(readFileSync(dest, 'utf8'), data);
else writeFileSync(dest, data);

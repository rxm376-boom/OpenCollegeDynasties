import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { evaluator, landmarks, readGlb, tracksFor } from './asset-motion-inventory.mjs';
import { openReviewModel } from './motion-review-geometry.mjs';
import { localTypescript } from './read-project-ts.mjs';

const base = new URL('../public/assets/players/football/', import.meta.url);
const playerFiles = new URL('../components/dynasty/live/players/', import.meta.url);
const { footballPlayers, footballClipName, footballRig } = localTypescript(
  fileURLToPath(new URL('football-binding.ts', playerFiles)),
);
const rig = openReviewModel('football', 'player', new URL(footballRig.model.split('/football/')[1], base));
const { points, travel } = landmarks('football', 'player', rig);
const bank = readGlb(new URL('animations/live-player.glb', base));

// Every forward take starts the same footfall so speed changes do not move the anchor.
// The windows were selected from the low shoe samples in the motion review.
const stride = [['right', 0.02, 0.16], ['left', 0.47, 0.65]];
const windows = {
  walk: [['right', 0.02, 0.34], ['left', 0.47, 0.79]],
  jog: [['right', 0.02, 0.21], ['left', 0.47, 0.68]],
  run: stride,
  sprint: stride,
  backpedal: [['right', 0.02, 0.45], ['left', 0.53, 0.82]],
  shuffle: [['left', 0.32, 0.57], ['right', 0.82, 0.99]],
};
const round = (x) => Number(x.toFixed(5));
const output = {};
for (const [move, plants] of Object.entries(windows)) {
  for (const take of footballPlayers.binding.moves[move].clips) {
    const [phase] = footballPlayers.phases.get(take);
    const name = footballClipName(phase.source, !!phase.mirror);
    const clip = bank.doc.animations.find((clip) => clip.name === name);
    assert(clip);
    const enable = evaluator(rig, points, travel, tracksFor(bank, clip));
    output[take] = plants.map(([foot, start, end]) => {
      rig.reset();
      const t = phase.from + (phase.to - phase.from) * start;
      const p = enable(t)[foot + 'Foot'];
      const sole = rig.foot(foot);
      assert(p.y > sole.y && p.y - sole.y < 0.27, `Invalid shoe for ${take} ${foot}`);
      return { foot, start, end, ankle: [round(p.z), round(p.y - sole.y), round(-p.x)] };
    });
  }
}
const dest = new URL('football-foot-plants.json', playerFiles);
const data = JSON.stringify(output, null, 2) + '\n';
if (process.argv.includes('--check')) assert.equal(readFileSync(dest, 'utf8'), data);
else writeFileSync(dest, data);

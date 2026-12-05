// One frame of each game's standing animation for the editor, instead of its whole clip bank.
import { writeFileSync } from 'node:fs';
import { readGlb } from '../asset-motion-inventory.mjs';

const assets = new URL('../../public/assets/players/', import.meta.url);
for (const [sport, clip] of [['football', 'body-13-sequence_0014'], ['basketball', '18uDHw']]) {
  const { doc, accessor } = readGlb(new URL(sport + '/animations/live-player.glb', assets));
  const animation = doc.animations.find((a) => a.name === clip);
  const pose = {};
  for (const { sampler, target } of animation.channels) {
    const node = doc.nodes[target.node];
    const { data, dims } = accessor(animation.samplers[sampler].output);
    const values = Array.from(data.slice(0, dims), (n) => Number(n.toFixed(6)));
    if (node[target.path]?.every((x, i) => Math.abs(x - values[i]) < 1e-5)) continue;
    (pose[node.name] ??= {})[target.path] = values;
  }
  writeFileSync(new URL(sport + '/appearance/editor-pose.json', assets), JSON.stringify(pose));
}

#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  evaluator,
  heading,
  landmarks,
  makeRig,
  readGlb,
  relative,
  tracksFor,
} from './asset-motion-inventory.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const destination = path.join(repo, 'docs/gameplay-motion-library');
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const rounded = (value) => Number(value.toFixed(4));
const midpoint = (left, right) => left.map((v, i) => (v + right[i]) * 0.5);
const distance = (left, right) => Math.hypot(...left.map((v, i) => v - right[i]));

function poseSeries(clip, rig, model, bank, anim) {
  rig.reset();
  const sample = evaluator(rig, model.points, model.travel, tracksFor(bank, anim));
  const n = Math.max(12, Math.min(120, Math.ceil(clip.durationSeconds * 45)));
  const initial = sample(0);
  const initialYaw = heading(initial);
  if (initialYaw === null) return [];
  const frames = [];
  for (let i = 0; i <= n; i++) {
    const time = (i * clip.durationSeconds) / n;
    const pose = sample(time);
    const yaw = heading(pose) ?? initialYaw;
    const local = (point, origin = pose.pelvis, angle = yaw) => {
      const [right, up, back] = relative(point, origin, angle).toArray();
      return [right, up, -back];
    };
    const left = local(pose.leftHand);
    const right = local(pose.rightHand);
    const leftFoot = local(pose.leftFoot);
    const rightFoot = local(pose.rightFoot);
    const shoulder = midpoint(local(pose.leftShoulder), local(pose.rightShoulder));
    frames.push({
      time,
      left,
      right,
      leftFoot,
      rightFoot,
      shoulder,
      center: midpoint(left, right),
      gap: distance(left, right),
      pelvisLift: pose.pelvis.y - initial.pelvis.y,
      leftAnkleLift: pose.leftFoot.y - initial.leftFoot.y,
      rightAnkleLift: pose.rightFoot.y - initial.rightFoot.y,
    });
  }
  return frames;
}

function findRoleClues(clip, frames, sport) {
  const hits = new Map();
  const stationary = clip.measurements.horizontalTravel.pathLengthM < 0.4;
  const uprightAction = !/fall|ground|roll|div(?:e|ing)|get-up|recover/i.test(
    `${clip.description.category} ${clip.description.name}`,
  );
  const bounce = clip.events.some((event) => /dribble|ball_bounce/i.test(event.name ?? ''));
  const catchCue = clip.events.some((event) => /sfx_catch/i.test(event.name ?? ''));
  const record = (use, score, a, b) => {
    if (score <= (hits.get(use)?.score ?? 0)) return;
    hits.set(use, { use, score: rounded(score), from: rounded(a.time), to: rounded(b.time) });
  };
  for (let i = 0; i < frames.length; i++) {
    const a = frames[i];
    for (let j = i + 1; j < frames.length; j++) {
      const b = frames[j];
      const dt = b.time - a.time;
      if (dt < 0.06) continue;
      if (dt > 0.6) break;
      if (sport === 'football') {
        if (!uprightAction || b.pelvisLift < -0.32 || a.pelvisLift < -0.32) continue;
        for (const side of ['left', 'right']) {
          const hand = a[side];
          const after = b[side];
          const footHeight = Math.min(a.leftFoot[1], a.rightFoot[1]);
          const retract = hand[2] - after[2];
          const closeToMidline = Math.abs(after[0]) < 0.27;
          if (
            a.shoulder[1] < 0.32 &&
            hand[1] - footHeight < 0.26 &&
            hand[2] > 0.22 &&
            after[2] < 0.23 &&
            after[1] < -0.16 &&
            closeToMidline &&
            retract > 0.35
          ) {
            record('snap.low-backward-hand-path', retract + Math.max(0, -after[2]), a, b);
          }
          const outward = Math.abs(after[0]) - Math.abs(hand[0]);
          if (
            a.shoulder[1] > 0.24 &&
            b.shoulder[1] > 0.24 &&
            a.gap < 0.45 &&
            hand[1] > -0.28 &&
            hand[1] < 0.38 &&
            after[1] > -0.3 &&
            after[1] < 0.18 &&
            after[2] > -0.18 &&
            Math.abs(after[0]) > 0.42 &&
            outward > 0.24
          ) {
            record('handoff.side-pocket-extension', outward + 0.4 * (0.45 - a.gap), a, b);
          }
        }
        if (
          a.gap < 0.44 &&
          a.center[1] < 0.32 &&
          a.center[2] > 0.45 &&
          b.gap < 0.43 &&
          a.center[2] - b.center[2] > 0.26 &&
          b.center[2] < 0.39
        ) {
          record('handoff-or-receive.gather', a.center[2] - b.center[2] + (0.43 - b.gap), a, b);
        }
      } else {
        const raised = Math.max(a.left[1], a.right[1], b.left[1], b.right[1]);
        const footLift = Math.max(Math.abs(b.leftAnkleLift), Math.abs(b.rightAnkleLift));
        if (
          stationary &&
          clip.library === 'shooting' &&
          raised > 0.61 &&
          b.center[1] - a.center[1] > 0.26 &&
          Math.abs(b.pelvisLift) < 0.18 &&
          footLift < 0.16
        ) {
          record('set-shot.planted-lift', b.center[1] - a.center[1] + (0.16 - footLift), a, b);
        }
        const handDrop = Math.max(a.left[1] - b.left[1], a.right[1] - b.right[1]);
        const forward = b.center[2] - a.center[2];
        if (
          clip.library === 'passing' &&
          handDrop > 0.24 &&
          forward > 0.2 &&
          b.center[1] < 0.16 &&
          b.pelvisLift < 0.16 &&
          a.gap < 0.55
        ) {
          record('bounce-pass.downward-extension', handDrop + forward, a, b);
        }
        if (
          bounce &&
          (a.left[1] - a.right[1]) * (b.left[1] - b.right[1]) < -0.04 &&
          Math.min(a.left[1], a.right[1], b.left[1], b.right[1]) < -0.35
        ) {
          record(
            'dribble.alternating-low-hands',
            Math.abs(a.left[1] - a.right[1]) + Math.abs(b.left[1] - b.right[1]),
            a,
            b,
          );
        }
        if (
          catchCue &&
          Math.min(a.left[1], a.right[1]) > 0.4 &&
          a.gap < 0.44 &&
          b.center[1] < a.center[1] - 0.28 &&
          b.gap < 0.45
        ) {
          record(
            'rebound-or-receive.high-pull-down',
            a.center[1] - b.center[1] + (0.45 - b.gap),
            a,
            b,
          );
        }
      }
    }
  }
  return [...hits.values()].sort((a, b) => a.use.localeCompare(b.use));
}

function contactPairLeads(clips) {
  const byVariant = new Map();
  for (const clip of clips) {
    const family = /^sequence_(\d+)_variant_(\d+)$/.exec(clip.clip);
    if (clip.role !== 'player' || !family) continue;
    const [, number, variant] = family.map(Number);
    byVariant.set(`${clip.library}/${number}/${variant}`, [clip, number, variant]);
  }
  const pairLeads = [];
  for (const [a, number, variant] of byVariant.values()) {
    const b = byVariant.get(`${a.library}/${number + 1}/${variant}`)?.[0];
    if (!b || a.exactMotion.group === b.exactMotion.group) continue;
    const earlierCues = (clip) => clip.events.filter((e) => e.kind === 13);
    const laterCues = (clip) => clip.events.filter((e) => e.kind === 14);
    // Unnamed markers only provide timing evidence. Their meaning is not known here.
    const coincident = (left, right, tolerance, sameGroup) =>
      left.flatMap((e) =>
        right
          .filter(
            (f) =>
              Math.abs(e.time - f.time) <= tolerance &&
              (!sameGroup || e.operands.at(-1) === f.operands.at(-1)),
          )
          .map((f) => [e.time, f.time]),
      );
    const sameEarlyCue = coincident(earlierCues(a), earlierCues(b), 0.071, true);
    const sameLaterCue = coincident(laterCues(a), laterCues(b), 0.071, false);
    if (sameEarlyCue.length === 0 || sameLaterCue.length === 0) continue;
    const strongest = [sameEarlyCue, sameLaterCue].map(
      (cues) => cues.sort(([a, b], [c, d]) => Math.abs(a - b) - Math.abs(c - d))[0],
    );
    pairLeads.push({
      clips: [a.key, b.key],
      movement: [a.description.name, b.description.name],
      outcomes: [a, b].map((clip) => {
        const { start, min, end } = clip.measurements.pelvisHeightM;
        const pose = clip.measurements.endpointPose.end;
        const torsoRise = pose.head[1] - pose.pelvis[1];
        if (end < 1.65 && torsoRise < 0.36) return 'ends-low';
        if (end - min > 0.42 && (start < 1.65 || start - min > 0.48)) return 'rises-after-low';
        if (end > 1.78 && torsoRise > 0.36) return 'upright-exit';
        return 'other-exit';
      }),
      cueSamplesSeconds: strongest,
      agreement: strongest.every(([a, b]) => Math.abs(a - b) < 0.001)
        ? 'same-sample-times'
        : 'nearby-sample-times',
    });
  }
  const file = path.join(destination, 'football-contact-pair-leads.json');
  fs.writeFileSync(
    file,
    `${JSON.stringify(
      {
        method:
          'Neighboring variants with two aligned timing cues. Inspect both performers and align their roots before treating an entry as a contact pair.',
        pairLeads,
      },
      null,
      2,
    )}\n`,
  );
  console.log('football', pairLeads.length, 'contact pair leads');
}

for (const sport of ['football', 'basketball']) {
  const inventory = json(path.join(repo, `docs/animation-inventory/${sport}.json`));
  const input = inventory.clips.filter(
    (clip) =>
      clip.role === 'player' &&
      clip.key === clip.exactMotion.representative &&
      !clip.constantSkeletalTracks,
  );
  const assets = path.join(repo, `public/assets/players/${sport}`);
  const rig = makeRig(readGlb(path.join(assets, input[0].measurementModel)).doc);
  const model = landmarks(sport, 'player', rig);
  const grouped = Map.groupBy(input, (clip) => clip.file);
  const clues = {};
  for (const [file, clips] of grouped) {
    const bank = readGlb(path.join(assets, file));
    const animations = new Map(bank.doc.animations.map((anim) => [anim.name, anim]));
    for (const clip of clips) {
      const found = findRoleClues(
        clip,
        poseSeries(clip, rig, model, bank, animations.get(clip.clip)),
        sport,
      );
      if (found.length) clues[clip.key] = found;
    }
  }
  const result = {
    sport,
    screened: input.length,
    method:
      'Skeletal pose and short time-window screening of one representative per moving player group. Scores order candidates within a clue. They are neither probabilities nor animation markers.',
    clues,
  };
  fs.writeFileSync(
    path.join(destination, `${sport}-role-clues.json`),
    `${JSON.stringify(result, null, 2)}\n`,
  );
  console.log(sport, input.length, 'sampled', Object.keys(clues).length, 'with geometric clues');
  if (sport === 'football') contactPairLeads(inventory.clips);
}

import assert from 'node:assert/strict';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { readGlb } from './asset-motion-inventory.mjs';
import { localTypescript } from './read-project-ts.mjs';
import { rimFinishes } from '../lib/dynasty/live/basketball-rim-finishes.mjs';
import {
  additionalSignals,
  moveFitNotes,
  moveFitSlices,
  pairActor,
  playerActions,
  playerOverlays,
  playerPools,
  staffActions,
  staffPools,
  stageTriggers,
} from './basketball-engine-bindings.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const docs = 'docs/gameplay-motion-library/';
const assets = 'public/assets/players/';
const output = resolve(repo, docs, 'basketball-engine-map.json');
const file = (path) => resolve(repo, path);
const json = (path) => JSON.parse(readFileSync(file(path), 'utf8'));
const readReview = (name) => json(docs + name);
const unique = (items) => [...new Set(items)];
const groupBy = (items, key) => Map.groupBy(items, key);
const hoopsPath = file('lib/dynasty/live/hoops.ts');

const { HOOPS_MOVES, ANCHORS } = localTypescript(hoopsPath);
const {
  basketballBinding,
  basketballPhases,
  basketballDribble,
  basketballRig,
  basketballClipSources,
  basketballFinishBanks,
  basketballFinishBankForClip,
  basketballFinishPhases,
  mirroredBasketballClip,
} = localTypescript(file('components/dynasty/live/players/basketball-binding.ts'));
const { officialRig, officialPhases, officialRenderMoves, officialWalk, officialPickup } = localTypescript(
  file('components/dynasty/live/players/basketball-official-binding.ts'),
);
const hoopSource = ts.createSourceFile(
  'hoops.ts',
  readFileSync(hoopsPath, 'utf8'),
  ts.ScriptTarget.Latest,
);
const eventDef = hoopSource.statements.find(
  (s) => ts.isTypeAliasDeclaration(s) && s.name.text === 'HoopsEvent',
);
const eventKinds = new Map();
function eventLiterals(node) {
  if (ts.isTypeLiteralNode(node)) {
    const property = (name) =>
      node.members.find((m) => ts.isPropertySignature(m) && m.name.getText(hoopSource) === name);
    const literals = (type) => {
      if (!type) return [];
      if (ts.isUnionTypeNode(type)) return type.types.flatMap(literals);
      if (ts.isLiteralTypeNode(type)) return [type.literal.text];
      return [];
    };
    for (const t of literals(property('t')?.type)) {
      eventKinds.set(t, {
        kind: literals(property('kind')?.type),
        points: literals(property('points')?.type).map(Number),
      });
    }
  }
  ts.forEachChild(node, eventLiterals);
}
eventLiterals(eventDef);

const motion = readReview('basketball.json');
const actionList = readReview('basketball-natural-actions.json').actions;
const actionsById = new Map(actionList.map((a) => [a.id, a]));
const catalog = json(assets + 'basketball/catalog.json');
const exportsByKey = new Map(motion.entries.map((entry) => [entry.key, entry]));
const assetByKey = new Map();
const keysByFileClip = new Map();

for (const bank of catalog.animations) {
  for (const clip of bank.clips) {
    const key = ['basketball', bank.id, bank.rig, clip.clip].join('/');
    assert(!assetByKey.has(key), `Repeated animation key ${key}`);
    assetByKey.set(key, { ...clip, usedBy: bank.usedBy ?? ['player'] });
    const path = clip.file + '#' + clip.clip;
    assert(!keysByFileClip.has(path), `Repeated GLB path and animation ${path}`);
    keysByFileClip.set(path, key);
  }
}
assert.equal(exportsByKey.size, motion.entries.length, 'Every motion must have a unique key');
assert.deepEqual(
  [...assetByKey.keys()].sort(),
  [...exportsByKey.keys()].sort(),
  'Catalog and full motion inventory disagree',
);

const models = new Map();
function modelNodes(path) {
  if (!models.has(path)) {
    const { doc } = readGlb(file(assets + 'basketball/' + path));
    models.set(path, new Set(doc.nodes.map((node) => node.name)));
  }
  return models.get(path);
}

const bankTargets = new Map();
for (const [path, clips] of groupBy([...assetByKey.values()], (clip) => clip.file)) {
  const glb = readGlb(file(assets + 'basketball/' + path));
  assert.deepEqual(
    glb.doc.animations.map((clip) => clip.name).sort(),
    clips.map((clip) => clip.clip).sort(),
    `Animations in ${path} disagree with the catalog`,
  );
  const targets = new Set(
    glb.doc.animations.flatMap((clip) =>
      clip.channels.map((channel) => glb.doc.nodes[channel.target.node].name),
    ),
  );
  bankTargets.set(path, targets);
  for (const actor of unique(clips.flatMap((clip) => clip.usedBy))) {
    const nodes = modelNodes(catalog.defaultModels[actor]);
    for (const target of targets)
      assert(nodes.has(target), `${path} cannot bind ${actor} node ${target}`);
  }
}

function requireClip(key) {
  const clip = exportsByKey.get(key);
  assert(clip, `Unknown basketball clip ${key}`);
  return clip;
}

const fitsByFile = new Map();
const fitRecord = ({ file: name, id }) => {
  if (!fitsByFile.has(name)) {
    const data = readReview(name);
    fitsByFile.set(name, new Map((data.trials ?? data.cases).map((fit) => [fit.id, fit])));
  }
  const fit = fitsByFile.get(name).get(id);
  assert(fit, `Unknown basketball fit ${name}#${id}`);
  return fit;
};

function fitKeys(fit, action) {
  // The ball-flight fit describes both the passer and receiver and their separate recoveries.
  if (fit.id === 'moving-two-hand-bounce-pass') {
    const index = action === 'pass.bounce' ? 0 : 1;
    return [fit.participants[index].key, fit.recoveryKeys[index]];
  }
  return fit.clips;
}

function checkRig(model, bank) {
  const nodes = new Set();
  const addNode = (index) => {
    const node = model.nodes[index];
    nodes.add(node.name);
    for (const child of node.children ?? []) addNode(child);
  };
  for (const node of model.scenes[model.scene ?? 0].nodes) addNode(node);
  for (const clip of bank.animations) {
    for (const channel of clip.channels) {
      const { name } = bank.nodes[channel.target.node];
      assert(nodes.has(name), `${clip.name} has an unbound track: ${name}`);
    }
  }
  return nodes;
}

const { doc: playerModel } = readGlb(
  file(assets + basketballRig.model.replace('/assets/players/', '')),
);
const liveClips = new Map();
const finishClips = new Map();
const finishPackedAt = new Map();
let playerNodes;
for (const url of [basketballRig.clips, ...basketballFinishBanks]) {
  const path = file(assets + url.replace('/assets/players/', ''));
  assert(statSync(path).size <= 25 * 1024 * 1024, `Basketball animation pack exceeds 25 MiB: ${url}`);
  const { doc: bank } = readGlb(path);
  playerNodes = checkRig(playerModel, bank);
  const clips = url === basketballRig.clips ? liveClips : finishClips;
  for (const clip of bank.animations) {
    assert(!clips.has(clip.name), `Basketball animation is packed twice: ${clip.name}`);
    clips.set(clip.name, Math.max(...clip.samplers.map((s) => bank.accessors[s.input].max[0])));
    if (clips === finishClips) finishPackedAt.set(clip.name, url);
  }
}
for (const arm of Object.values(basketballRig.arms))
  for (const joint of arm)
    assert(playerNodes.has(basketballRig.nodePrefix + joint), `Missing player grip joint ${joint}`);
const clipSources = basketballClipSources();
const bankManifest = json(assets + 'basketball/live-clips.json');
const liveSources = new Map();
for (const [bank, names] of Object.entries(bankManifest)) {
  for (const name of names) {
    const key = keysByFileClip.get('animations/player/' + bank + '.glb#' + name);
    assert(key && !liveSources.has(name), `Invalid live pack selection ${bank}/${name}`);
    liveSources.set(name, key);
  }
}
assert.deepEqual(
  [...liveSources.keys()].sort(),
  [...clipSources.keys()].sort(),
  'Live GLB does not match its packing manifest',
);
assert.deepEqual(
  [...liveClips.keys()].sort(),
  [...clipSources]
    .flatMap(([name, { mirror }]) => (mirror ? [name, mirroredBasketballClip(name)] : [name]))
    .sort(),
  'Live GLB does not contain all required clips and reflected tracks',
);
const finishSources = new Map();
for (const finish of readReview('basketball-finish-candidates.json').variants) {
  for (const [index, phase] of finish.phases.entries()) {
    const key = finish.source.keys[index];
    assert.equal(requireClip(key).clip, phase.clip, `Wrong native source for ${finish.id}`);
    assert(!finishSources.has(phase.clip) || finishSources.get(phase.clip) === key,
      `Finish clip ${phase.clip} has conflicting native sources`);
    finishSources.set(phase.clip, key);
  }
}
assert.deepEqual(
  Object.keys(basketballFinishBankForClip).sort(),
  [...finishSources.keys()].sort(),
  'The finish packs must include every measured source phase',
);
for (const [name, bank] of Object.entries(basketballFinishBankForClip)) {
  assert(basketballFinishBanks.includes(bank), `Unknown finish pack for ${name}`);
  assert.equal(finishPackedAt.get(name), bank, `Finish clip ${name} is missing from ${bank}`);
  assert.equal(finishPackedAt.get(mirroredBasketballClip(name)), bank, `Mirrored finish is missing from ${bank}`);
}
assert.deepEqual(
  [...finishClips.keys()].sort(),
  Object.keys(basketballFinishBankForClip)
    .flatMap((name) => [name, mirroredBasketballClip(name)])
    .sort(),
  'Finish packs do not contain exactly the declared clips and reflected tracks',
);
function liveKey(name) {
  const key = liveSources.get(name);
  assert(key, `Live renderer requests unpacked clip ${name}`);
  return key;
}

function checkPhases(move, take, phases, ticks, mirrored, clips = liveClips) {
  let last = 0;
  for (const phase of phases) {
    const key = `${move}/${take}/${phase.clip}`;
    assert(phase.end > last && phase.end <= ticks, `${key}: invalid phase end ${phase.end}`);
    assert((phase.blend ?? 0) <= phase.end - last, `${key}: invalid phase blend`);
    const seconds = clips.get(phase.clip);
    assert(Number.isFinite(seconds) && seconds > 0, `${key}: no packed motion`);
    const from = phase.from ?? 0;
    const to = phase.to ?? seconds;
    assert(
      from >= 0 && from <= to + 0.00001 && to <= seconds + 0.001,
      `${key}: source window [${from}, ${to}] exceeds ${seconds}`,
    );
    if (phase.mirror || mirrored)
      assert(clips.has(mirroredBasketballClip(phase.clip)), `${key}: no reflected track`);
    last = phase.end;
  }
  assert.equal(last, ticks, `${move}/${take} must cover the whole move`);
}

const liveByClip = new Map();
const moves = {};
const movesByAction = new Map();
const finishesByMove = groupBy(rimFinishes, (finish) => finish.move);
assert.deepEqual(
  Object.keys(basketballFinishPhases).sort(),
  rimFinishes.map((finish) => finish.id).sort(),
  'Every published finish must have exactly one renderer timeline',
);
for (const { id, move } of rimFinishes) {
  const def = HOOPS_MOVES[move];
  assert(def?.markers?.release !== undefined, `Unknown finish move ${id}/${move}`);
  const phases = basketballFinishPhases[id];
  checkPhases(move, id, phases, def.ticks, true, finishClips);
  const { leave, secure, release, land } = def.markers;
  for (const cue of [leave, secure, release, land].filter((tick) => tick !== undefined)) {
    assert(
      phases.some(({ end }) => Math.abs(end - cue) < 0.001),
      `${id}: no source split at gameplay cue ${cue}`,
    );
  }
}
assert.deepEqual(
  Object.keys(HOOPS_MOVES).sort(),
  Object.keys(playerActions).sort(),
  'Every live move needs a catalog mapping',
);
for (const id of [
  ...Object.keys(pairActor),
  ...Object.keys(moveFitNotes),
  ...Object.keys(moveFitSlices),
]) {
  assert(Object.hasOwn(HOOPS_MOVES, id), `Unknown move in fit data: ${id}`);
}
for (const [move, def] of Object.entries(HOOPS_MOVES)) {
  const [action, ...contexts] = playerActions[move];
  for (const id of [action, ...contexts]) {
    assert.equal(actionsById.get(id)?.role, 'player', `Unknown player action ${id} for ${move}`);
    const list = movesByAction.get(id) ?? [];
    list.push(move);
    movesByAction.set(id, list);
  }
  const references = actionsById.get(action).fits;
  const first = references[0];
  const fit = fitRecord(first);
  const keys = fitKeys(fit, action);
  const actor = pairActor[move];
  const selected = moveFitSlices[move] ?? (actor === undefined ? keys.map((_, i) => i) : [actor]);
  const primaryClips = selected.map((i) => requireClip(keys[i]).key);
  const cue =
    actor === undefined
      ? fit.adapted
        ? { previewLiftM: fit.additionalLiftAtReleaseM }
        : {}
      : {
          actor,
          ...(fit.participants?.[actor]
            ? { pose: fit.participants[actor] }
            : { contactSeconds: fit.measurements?.contactSeconds?.[actor] }),
        };
  const current = basketballBinding.moves[move];
  assert(current?.clips.length, `Every worker move must have a live clip: ${move}`);
  for (const take of current.clips) {
    const phases = basketballPhases[take] ?? [{ clip: take, end: def.ticks }];
    checkPhases(move, take, phases, def.ticks, def.sided);
  }
  const space = Object.values(basketballBinding.spaces).find((s) => s.moves.includes(move));
  const finishes = finishesByMove.get(move) ?? [];
  const finishPhases = finishes.map(({ id }) => [id, basketballFinishPhases[id]]);
  const sourcePhases = current.clips
    .filter((name) => basketballPhases[name])
    .map((name) => [name, basketballPhases[name]]);
  const runtime = current
    ? {
        takes: current.clips.length + finishes.length,
        sides: def.sided ? ['left', 'right'] : ['center'],
        clips: unique(
          [
            ...[...current.clips, ...(current.left ?? []), ...(space?.samples.map((s) => s.clip) ?? [])]
              .flatMap((name) => basketballPhases[name]?.map((phase) => phase.clip) ?? [name])
              .map(liveKey),
            ...finishPhases.flatMap(([, phases]) => phases.map((phase) => finishSources.get(phase.clip))),
          ],
        ),
        phases: Object.fromEntries([
          ...sourcePhases.map(([name, phases]) => [
            name,
            phases.map((phase) => ({ ...phase, clip: liveKey(phase.clip) })),
          ]),
          ...finishPhases.map(([name, phases]) => [
            name,
            phases.map((phase) => ({ ...phase, clip: finishSources.get(phase.clip) })),
          ]),
        ]),
        ...(finishes.length ? { finishes: finishes.map(({ phases, ...entry }) => entry) } : {}),
        ...(space
          ? {
              blendSpace: space.samples.map(({ clip, ...s }) =>
                basketballPhases[clip]
                  ? { ...s, phases: basketballPhases[clip].map((p) => ({ ...p, clip: liveKey(p.clip) })) }
                  : { ...s, clip: liveKey(clip) },
              ),
            }
          : {}),
      }
    : null;
  for (const key of runtime?.clips ?? []) {
    const uses = liveByClip.get(key) ?? [];
    uses.push(move);
    liveByClip.set(key, uses);
  }
  moves[move] = {
    action,
    ...(contexts.length ? { contexts } : {}),
    kind: def.kind,
    ticks: def.ticks,
    sided: def.sided,
    ...(def.partner ? { partner: def.partner } : {}),
    ...(def.markers ? { markers: def.markers } : {}),
    ...(def.ball ? { anchors: def.ball } : {}),
    ...(def.align ? { placement: def.align } : {}),
    bestFit: {
      ...first,
      clips: primaryClips,
      ...cue,
      ...(moveFitNotes[move] ? { note: moveFitNotes[move] } : {}),
    },
    runtime,
  };
}

const overlays = { ...playerOverlays };
for (const [id, recipes] of [
  ['dribble.stationary', basketballDribble.stationary],
  ['dribble.protect', basketballDribble.protect],
  ['dribble.traveling', basketballDribble.moving],
]) {
  overlays[id] = {
    ...overlays[id],
    runtime: recipes.map((recipe) => {
      const key = liveKey(recipe.clip);
      for (const time of [recipe.push, recipe.floor, recipe.receive])
        assert(
          time >= 0 && time <= liveClips.get(recipe.clip) + 0.001,
          `Invalid ${id} cue in ${key}`,
        );
      liveByClip.set(key, [...(liveByClip.get(key) ?? []), id]);
      return { ...recipe, clip: key };
    }),
  };
}

function checkTrigger(trigger) {
  for (const event of trigger.events ?? (trigger.event ? [trigger.event] : [])) {
    const properties = eventKinds.get(event);
    assert(properties, `Unknown basketball event ${event}`);
    if (trigger.kind)
      assert(properties.kind.includes(trigger.kind), `Unknown ${event} kind ${trigger.kind}`);
    if (trigger.points)
      assert(properties.points.includes(trigger.points), `Invalid ${event} point count`);
  }
}

const staffReviews = readReview('basketball-staff-fit-review.json');
const officialAsset = (path) => file(assets + path.replace('/assets/players/', ''));
const { doc: officialBank } = readGlb(officialAsset(officialRig.bank));
const { doc: officialModel } = readGlb(officialAsset(officialRig.model));
const refereeNodes = checkRig(officialModel, officialBank);
const refereeClips = new Map(
  officialBank.animations.map((clip) => [
    clip.name,
    Math.max(...clip.samplers.map((sampler) => officialBank.accessors[sampler.input].max[0])),
  ]),
);
assert.ok(
  officialWalk.from < officialWalk.to && officialWalk.to <= refereeClips.get(officialWalk.clip),
  `Official walk needs its authored ${officialWalk.clip} window`,
);
assert.deepEqual(Object.keys(officialPhases).sort(), Object.keys(officialRenderMoves).sort());
assert(officialPickup.contact > 0 && officialPickup.contact < refereeClips.get(officialPickup.clip),
  'The official pickup needs its filmed ground contact');
for (const [move, phases] of Object.entries(officialPhases)) {
  let time = 0;
  for (const phase of phases) {
    const duration = refereeClips.get(phase.clip);
    assert(Number.isFinite(duration) && duration > 0, `${move} needs ${phase.clip}`);
    assert(
      phase.end > time && (phase.blend ?? 0) <= phase.end - time,
      `${move} has an invalid phase`,
    );
    assert((phase.from ?? 0) >= 0 && (phase.from ?? 0) <= (phase.to ?? duration));
    assert((phase.to ?? duration) <= duration + 0.001, `${move} requests an out-of-range sample`);
    time = phase.end;
    for (const [side, hand] of [
      ['l', phase.left],
      ['r', phase.right],
    ]) {
      if (hand) assert(refereeNodes.has(officialRig.prefix + side + hand));
    }
  }
  assert.equal(time, officialRenderMoves[move].ticks, `${move} does not cover its timeline`);
}
const signalBindings = Object.fromEntries(
  staffReviews.officialSignalBindings.map((review) => [review.call, review]),
);
for (const [call, trigger] of Object.entries(additionalSignals)) {
  assert.equal(signalBindings[call]?.action, trigger.action, `Missing signal ${call}`);
  checkTrigger(trigger);
}
for (const [id, trigger] of Object.entries(staffActions)) {
  assert.equal(actionsById.get(id)?.role, 'staff', `Unknown staff action ${id}`);
  checkTrigger(trigger);
  for (const call of trigger.calls ?? [])
    assert.equal(signalBindings[call]?.action, id, `Missing signal ${call}`);
}

const stageByClip = new Map();
const staged = {};
for (const { id, file: name, actors, durationSeconds } of json(
  assets + 'sequences/catalog.json',
).sequences.filter((s) => s.sport === 'basketball')) {
  assert(stageTriggers[id], `Missing stage trigger for ${id}`);
  const definition = json(assets + 'sequences/' + name);
  for (const { segments } of definition.actors) {
    for (const { file: path, clip, cue, clipSeconds, reverse } of segments) {
      const key = keysByFileClip.get(path + '#' + clip);
      const { seconds } = requireClip(key);
      assert(
        clipSeconds[0] >= 0 &&
          clipSeconds[0] <= clipSeconds[1] &&
          clipSeconds[1] <= seconds + 0.001,
        `Invalid ${id} clip window for ${key}`,
      );
      const links = stageByClip.get(key) ?? [];
      if (!links.some((link) => link.sequence === id && link.cue === cue)) {
        links.push({ sequence: id, cue, clipSeconds, ...(reverse ? { reverse: true } : {}) });
      }
      stageByClip.set(key, links);
    }
  }
  staged[id] = { file: 'sequences/' + name, actors, durationSeconds, trigger: stageTriggers[id] };
}

const joinsByClip = new Map();
const sequences = {};
for (const { id, label, status, phases, remainingCheck } of readReview('basketball-sequences.json')
  .sequences) {
  sequences[id] = { label, status, phases, remainingCheck };
  for (const { key, phase } of phases) {
    requireClip(key);
    joinsByClip.set(key, [...(joinsByClip.get(key) ?? []), { id, phase }]);
  }
}

const fitActions = new Map();
const actions = {};
for (const { id, role, description, fits, candidateKeys, componentKeys } of actionList) {
  const base = {
    description,
    role,
    fits: fits.map((ref) => {
      const fit = fitRecord(ref);
      const keys = fitKeys(fit, id);
      for (const key of unique(keys)) {
        requireClip(key);
        fitActions.set(key, unique([...(fitActions.get(key) ?? []), id]));
      }
      return { ...ref, clips: keys };
    }),
    candidates: candidateKeys.length,
    components: componentKeys.length,
  };
  if (role === 'player') {
    const workerMoves = movesByAction.get(id) ?? [];
    assert(workerMoves.length || overlays[id], `No engine or scene use for ${id}`);
    actions[id] = {
      ...base,
      moves: workerMoves,
      ...(overlays[id] ? { overlay: overlays[id] } : {}),
    };
  } else {
    const trigger = staffActions[id];
    assert(trigger, `Missing staff trigger for ${id}`);
    const fit = fitRecord(fits[0]);
    const nodes = modelNodes(fit.model);
    for (const key of base.fits[0].clips) {
      for (const target of bankTargets.get(requireClip(key).file))
        assert(nodes.has(target), `${fit.model} is missing node ${target} for ${id}`);
    }
    for (const node of [...(fit.handMeshes?.show ?? []), ...(fit.handMeshes?.hide ?? [])])
      assert(nodes.has(node), `${fit.model} is missing hand mesh ${node} for ${id}`);
    actions[id] = {
      ...base,
      target: fit.target === 'official' ? 'referee' : fit.target,
      model: fit.model,
      cueSeconds: fit.cueSeconds,
      windowSeconds: fit.heldGestureWindowSeconds ?? fit.windowSeconds,
      ...(fit.handMeshes ? { handMeshes: fit.handMeshes } : {}),
      trigger,
    };
  }
}

const timing = readReview('basketball-motion-timing.json');
const neighboring = groupBy(readReview('basketball-phase-links.json').links, (link) => link.from);

function locomotionPools(clip) {
  const { direction, pace, entry } = clip.naturalProfile;
  const directions = direction.split('-');
  const lateral = directions.includes('left') || directions.includes('right');
  const low = entry.posture === 'low';
  const moves = [];
  if (pace === 'stationary') moves.push(low ? 'stance.defensive-ready' : 'movement.idle');
  else if (directions.includes('backward')) moves.push('movement.backpedal');
  else if (lateral) moves.push(low ? 'movement.defensive-slide' : 'movement.plant-cut');
  else if (/running|stride/i.test(clip.label)) moves.push('movement.jog', 'movement.run');
  else moves.push('off-ball.relocate');
  if (clip.phases.includes('extension') && low) moves.push('stance.deny');
  return moves;
}

const clips = motion.entries.map((clip) => {
  const { key, family, role, clip: name, file: path, seconds, label, exactGroup } = clip;
  const asset = assetByKey.get(key);
  assert.equal(asset.file, path, `${key}: file mismatch`);
  const { group, variant, candidates, components } = clip.naturalActions;
  const isReference = family === 'reference-pose';
  const fitted = fitActions.get(key) ?? [];
  const inGame = liveByClip.get(key) ?? [];
  const stagedFor = stageByClip.get(key) ?? [];
  const phaseOf = joinsByClip.get(key) ?? [];
  const candidateActions = candidates.filter((id) => !fitted.includes(id));
  const componentFor = components.filter(
    (id) => !fitted.includes(id) && !candidateActions.includes(id),
  );
  const validatedStaffRoles = fitted.map((id) => actions[id].target).filter(Boolean);
  const actors = unique([...asset.usedBy, ...validatedStaffRoles]);
  const pools =
    role === 'player'
      ? family === 'locomotion'
        ? locomotionPools(clip)
        : playerPools[family]
      : actors.flatMap((actor) => staffPools[family]?.[actor] ?? []);
  const pool =
    !isReference && !fitted.length && !candidateActions.length && !componentFor.length
      ? unique(pools ?? [])
      : [];
  const usage = inGame.length
    ? 'live'
    : stagedFor.length
      ? 'staged'
      : fitted.length
        ? 'fitted'
        : phaseOf.length
          ? 'phase'
          : isReference
            ? 'reference'
            : candidateActions.length
              ? 'candidate'
              : 'component';
  assert(
    usage !== 'component' || componentFor.length || pool.length,
    `No component or actor-compatible motion pool for ${key}`,
  );
  assert(timing[exactGroup], `Missing measurements for ${key}`);
  const representative = timing[exactGroup].representative;
  assert.equal(
    requireClip(representative).exactGroup,
    exactGroup,
    `Invalid motion representative for ${key}`,
  );
  const exits = neighboring.get(key) ?? [];
  for (const exit of exits)
    assert.equal(requireClip(exit.to).rig, clip.rig, `Mismatched pose join for ${key}`);
  return {
    key,
    label,
    labelConfidence: clip.labelConfidence,
    file: path,
    clip: name,
    seconds,
    actors,
    group,
    variant,
    usage,
    exactGroup,
    ...(representative !== key ? { sameMotionAs: representative } : {}),
    ...(inGame.length ? { runtime: inGame } : {}),
    ...(stagedFor.length ? { staged: stagedFor } : {}),
    ...(fitted.length ? { fitted } : {}),
    ...(phaseOf.length ? { sequencePhases: phaseOf } : {}),
    ...(clip.phases.length ? { phases: clip.phases } : {}),
    ...(exits.length && !isReference ? { compatibleExits: exits.map((exit) => exit.to) } : {}),
    ...(isReference ? { use: 'rig calibration, pose comparisons and transition authoring' } : {}),
    ...(candidateActions.length ? { candidates: candidateActions } : {}),
    ...(componentFor.length ? { components: componentFor } : {}),
    ...(pool.length ? { motionPools: pool } : {}),
  };
});

for (const { id, clips: fitClips } of Object.values(actions).flatMap(({ fits }) => fits)) {
  assert(fitClips.length > 0, `Empty fit ${id}`);
}
for (const def of Object.values(moves)) {
  for (const [, anchor] of def.anchors ?? [])
    assert(Object.hasOwn(ANCHORS, anchor), `Unknown anchor ${anchor}`);
}
for (const clip of clips) {
  for (const id of [
    ...(clip.fitted ?? []),
    ...(clip.candidates ?? []),
    ...(clip.components ?? []),
    ...(clip.motionPools ?? []),
  ]) {
    assert(Object.hasOwn(actions, id), `Unknown action ${id}: ${clip.key}`);
  }
}
const groupCounts = (items, select) =>
  Object.fromEntries(
    [...groupBy(items, select)]
      .map(([key, group]) => [key, group.length])
      .sort(([a], [b]) => a.localeCompare(b)),
  );
const summary = {
  exports: clips.length,
  playerExports: motion.entries.filter((clip) => clip.role === 'player').length,
  staffExports: motion.entries.filter((clip) => clip.role === 'staff').length,
  exactMotionGroups: new Set(clips.map((clip) => clip.exactGroup)).size,
  byUse: groupCounts(clips, (clip) => clip.usage),
  actorCompatibility: groupCounts(clips, (clip) => clip.actors.join('+')),
  componentsWithActionCandidates: clips.filter(
    (clip) => clip.usage === 'component' && clip.components?.length,
  ).length,
  componentsWithMotionPoolOnly: clips.filter(
    (clip) => clip.usage === 'component' && clip.motionPools?.length,
  ).length,
  engineMoves: Object.keys(moves).length,
  engineMovesWithRuntimeBinding: Object.values(moves).filter((move) => move.runtime).length,
  movesWithMultipleTakes: Object.values(moves).filter((move) => move.runtime.takes > 1).length,
  sidedMoves: Object.values(moves).filter((move) => move.sided).length,
  packedLiveClips: liveClips.size,
  packedFinishClips: finishClips.size,
  fittedRimFinishes: rimFinishes.length,
  officialMovesWithRuntimeBinding: Object.keys(officialPhases).length,
  naturalActions: Object.keys(actions).length,
  playerActions: Object.values(actions).filter((action) => action.role === 'player').length,
  staffActions: Object.keys(staffActions).length,
  stagedSequences: Object.keys(staged).length,
  phaseSequences: Object.keys(sequences).length,
};
const map = {
  summary,
  moves,
  actions,
  additionalSignals,
  officialSignals: signalBindings,
  liveOfficials: { model: officialRig.model, bank: officialRig.bank, moves: officialPhases, pickup: officialPickup },
  staffFrameRequirements: {
    crew: 'The worker publishes the three officials in HoopsFrame.officials. The court uses their move, cursor, blend, facing and aim on live frames and replay.',
    coaches:
      'Scene-owned sideline actors. The game layer supplies team, bench seat, substitutions and timeout context.',
  },
  staged,
  sequences,
};

const result =
  JSON.stringify(map, null, 2).slice(0, -2) +
  ',\n  "clips": [\n' +
  clips.map((clip) => '    ' + JSON.stringify(clip)).join(',\n') +
  '\n  ]\n}\n';

if (process.argv.includes('--write')) writeFileSync(output, result);
else
  assert.equal(
    readFileSync(output, 'utf8'),
    result,
    'Basketball engine map is stale. Run this script with --write.',
  );
console.log(JSON.stringify(summary, null, 2));

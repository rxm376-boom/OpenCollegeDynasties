import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const footballUniformTint =
  /^(torso|hips|thighKnee_(?:Rt|Left)|helmet_outer(?:_jawpiece)?)$/;
export const footballHelmetHair = /^longhairhelm(?:fringe)?$/;
export const footballSkinSurface = /^(hand|elbow|wrist)_(?:Left|Rt)$/;
export const footballBuildMorphs = { thin: 'morph_02', heavy: 'morph_03' };

type Part = THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

/** Put the modular face on the body palette before building the shared draws. */
export function attachFootballFace(body: THREE.Object3D, face: THREE.Object3D) {
  let torso: Part | undefined;
  body.traverseVisible((node) => {
    if (node instanceof THREE.SkinnedMesh && node.material.name === 'torso') torso = node as Part;
  });
  if (!torso) throw new Error('Missing football body skin');
  const { skeleton } = torso;
  const parts: Part[] = [];
  face.traverseVisible((node) => {
    if (node instanceof THREE.SkinnedMesh && node.material.name !== 'chinstrap')
      parts.push(node as Part);
  });
  if (!parts.length) throw new Error('Missing football face geometry');
  for (const part of parts) {
    const weights = part.geometry.getAttribute('skinWeight');
    const joints = part.geometry.getAttribute('skinIndex');
    const used = new Set<number>();
    for (let i = 0; i < weights.count; i++)
      for (let j = 0; j < weights.itemSize; j++)
        if (weights.getComponent(i, j) > 0) used.add(joints.getComponent(i, j));
    for (const i of used) {
      if (
        skeleton.bones[i]?.name !== part.skeleton.bones[i]?.name ||
        !skeleton.boneInverses[i].elements.every(
          (element, j) => Math.abs(element - part.skeleton.boneInverses[i].elements[j]) < 1e-5,
        )
      )
        throw new Error('Football face has a different bind pose');
    }
  }
  for (const part of parts) {
    // Keep the authoring geometry intact for the personalized heads and use a tiny
    // neutral skin while their textures are loading.
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(part.geometry.attributes))
      geometry.setAttribute(name, attribute);
    geometry.setIndex(part.geometry.index);
    const neutral = new THREE.SkinnedMesh(geometry, part.material.clone());
    neutral.name = `football-face-${part.material.name}`;
    neutral.bind(skeleton, part.bindMatrix);
    body.add(neutral);
  }
}

/** Resolve overlapping layers in the live uniform before they are batched or skinned. */
export function prepareFootballPlayerLayers(model: THREE.Object3D, trimDormantMorphs = false) {
  model.traverseVisible((node) => {
    if (
      !(node instanceof THREE.SkinnedMesh) ||
      !(node.material instanceof THREE.MeshStandardMaterial)
    )
      return;
    const { material } = node;
    const name = material.name;
    if (footballHelmetHair.test(name) && !material.map && material.color.getHex() === 0xffffff) {
      node.visible = false;
      return;
    }
    const lift = /^tN_/.test(name)
      ? 0.0018
      : name === 'helm_groove_overlay'
        ? 0.0012
        : name === 'helm_backtab_decal'
          ? 0.0024
          : 0;
    const canLift = lift && node.geometry.attributes.normal;
    const weights = node.morphTargetInfluences;
    const named = Object.entries(node.morphTargetDictionary ?? {});
    const keep = named.filter(
      ([name, i]) =>
        name === footballBuildMorphs.thin || name === footballBuildMorphs.heavy || weights?.[i],
    );
    const canTrim =
      trimDormantMorphs && weights && named.length === weights.length && keep.length < named.length;
    if (!canLift && !canTrim) return;
    const geometry: THREE.BufferGeometry = node.geometry.clone();
    if (canLift) {
      // A physical separation works at grazing angles and survives the player's thin/heavy morph.
      const { position, normal } = geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        position.setXYZ(
          i,
          position.getX(i) + normal.getX(i) * lift,
          position.getY(i) + normal.getY(i) * lift,
          position.getZ(i) + normal.getZ(i) * lift,
        );
      }
    }
    if (canTrim) {
      // Keep every shape the live renderer animates or the asset already applies. The model file
      // retains the rest for tools and future model variants.
      for (const [name, targets] of Object.entries(geometry.morphAttributes)) {
        if (!targets) continue;
        geometry.morphAttributes[name as keyof typeof geometry.morphAttributes] = keep.map(
          ([, i]) => targets[i],
        );
      }
      node.morphTargetDictionary = Object.fromEntries(keep.map(([name], i) => [name, i]));
      node.morphTargetInfluences = keep.map(([, i]) => weights[i]);
    }
    node.geometry = geometry;
  });
}
type ImageSource = CanvasImageSource & { width: number; height: number };
type Tile = {
  parts: Part[];
  color: ImageSource | null;
  normal: ImageSource | null;
  x: number;
  y: number;
  u: number;
  v: number;
  w: number;
  h: number;
  width: number;
  height: number;
};

const GUTTER = 16;
const ATLAS_LIMIT = 2048;

function canAtlas(texture: THREE.Texture | null) {
  const image = texture?.image as ImageSource | undefined;
  return (
    !texture ||
    (texture.mapping === THREE.UVMapping &&
      texture.channel === 0 &&
      !texture.flipY &&
      texture.wrapS === THREE.RepeatWrapping &&
      texture.wrapT === THREE.RepeatWrapping &&
      texture.minFilter === THREE.LinearMipmapLinearFilter &&
      texture.magFilter === THREE.LinearFilter &&
      texture.anisotropy === 1 &&
      texture.offset.x === 0 &&
      texture.offset.y === 0 &&
      texture.repeat.x === 1 &&
      texture.repeat.y === 1 &&
      texture.rotation === 0 &&
      image &&
      image.width > 0 &&
      image.height > 0)
  );
}

function textureKey({ map, normalMap }: THREE.MeshStandardMaterial) {
  return `${map?.uuid ?? ''}/${normalMap?.uuid ?? ''}`;
}

function layout(parts: Part[]) {
  const byTexture = new Map<string, Part[]>();
  for (const part of parts) {
    const key = textureKey(part.material);
    const group = byTexture.get(key);
    if (group) group.push(part);
    else byTexture.set(key, [part]);
  }
  const tiles: Tile[] = [];
  for (const parts of byTexture.values()) {
    const color = parts[0].material.map?.image as ImageSource | undefined;
    const normal = parts[0].material.normalMap?.image as ImageSource | undefined;
    const w = Math.max(color?.width ?? 1, normal?.width ?? 1);
    const h = Math.max(color?.height ?? 1, normal?.height ?? 1);
    let minU = Infinity,
      maxU = -Infinity,
      minV = Infinity,
      maxV = -Infinity;
    for (const part of parts) {
      const uv = part.geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        minU = Math.min(minU, uv.getX(i));
        maxU = Math.max(maxU, uv.getX(i));
        minV = Math.min(minV, uv.getY(i));
        maxV = Math.max(maxV, uv.getY(i));
      }
    }
    const u = Math.floor(minU),
      v = Math.floor(minV);
    const width = (color || normal ? Math.max(1, Math.ceil(maxU) - u) : 1) * w + 2 * GUTTER;
    const height = (color || normal ? Math.max(1, Math.ceil(maxV) - v) : 1) * h + 2 * GUTTER;
    if (width > ATLAS_LIMIT || height > ATLAS_LIMIT || !Number.isFinite(width + height)) return;
    tiles.push({
      parts,
      color: color ?? null,
      normal: normal ?? null,
      x: 0,
      y: 0,
      u,
      v,
      w,
      h,
      width,
      height,
    });
  }
  tiles.sort((a, b) => b.height - a.height);
  let x = 0,
    y = 0,
    row = 0,
    width = 0;
  for (const tile of tiles) {
    if (x + tile.width > ATLAS_LIMIT) {
      x = 0;
      y += row;
      row = 0;
    }
    tile.x = x;
    tile.y = y;
    x += tile.width;
    width = Math.max(width, x);
    row = Math.max(row, tile.height);
  }
  if (y + row <= ATLAS_LIMIT) return { tiles, width, height: y + row };
}

function atlas(tiles: Tile[], width: number, height: number, channel: 'color' | 'normal') {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  for (const tile of tiles) {
    const image = tile[channel];
    if (!image) {
      ctx.fillStyle = channel === 'color' ? '#ffffff' : '#8080ff';
      ctx.fillRect(tile.x, tile.y, tile.width, tile.height);
      continue;
    }
    const pattern = ctx.createPattern(image, 'repeat');
    if (!pattern) return;
    // Repeat into the gutters as well so bilinear sampling at a wrap seam keeps its source texels.
    ctx.save();
    ctx.translate(tile.x + GUTTER, tile.y + GUTTER);
    const sx = tile.w / image.width,
      sy = tile.h / image.height;
    ctx.scale(sx, sy);
    ctx.fillStyle = pattern;
    ctx.fillRect(-GUTTER / sx, -GUTTER / sy, tile.width / sx, tile.height / sy);
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  if (channel === 'color') texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function atlasGeometry(geometry: THREE.BufferGeometry, tile: Tile, width: number, height: number) {
  const copy = geometry.clone();
  const uv = copy.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const u = tile.color || tile.normal ? uv.getX(i) - tile.u : 0.5;
    const v = tile.color || tile.normal ? uv.getY(i) - tile.v : 0.5;
    uv.setXY(i, (tile.x + GUTTER + u * tile.w) / width, (tile.y + GUTTER + v * tile.h) / height);
  }
  return copy;
}

function withMorphLayout(geometry: THREE.BufferGeometry, reference: THREE.BufferGeometry) {
  if (
    !Object.keys(reference.morphAttributes).length ||
    Object.keys(geometry.morphAttributes).length
  )
    return geometry;
  // A rigid panel on the same skeleton can share the draw with a morphable surface. Zero relative
  // deltas keep that panel's shape while the other surface changes with the player's build.
  const copy = geometry.clone();
  copy.morphTargetsRelative = true;
  for (const [name, targets] of Object.entries(reference.morphAttributes)) {
    copy.morphAttributes[name as keyof typeof copy.morphAttributes] = targets.map(
      (target) =>
        new THREE.BufferAttribute(
          new Float32Array(copy.attributes.position.count * target.itemSize),
          target.itemSize,
          target.normalized,
        ),
    );
  }
  return copy;
}

function merge(parts: Part[]) {
  const first = parts[0];
  const geometryOf = (part: Part) => withMorphLayout(part.geometry, first.geometry);
  let geometry: THREE.BufferGeometry | null;
  let material = first.material;
  if (parts.every((part) => textureKey(part.material) === textureKey(material))) {
    geometry = mergeGeometries(parts.map(geometryOf));
  } else {
    if (!parts.every(({ material }) => canAtlas(material.map) && canAtlas(material.normalMap)))
      return;
    const packed = layout(parts);
    if (!packed) return;
    const { tiles, width, height } = packed;
    geometry = mergeGeometries(
      tiles.flatMap((tile) =>
        tile.parts.map((part) => atlasGeometry(geometryOf(part), tile, width, height)),
      ),
    );
    if (!geometry) return;
    const map = atlas(tiles, width, height, 'color');
    const normal = material.normalMap ? atlas(tiles, width, height, 'normal') : null;
    if (!map || (material.normalMap && !normal)) {
      geometry.dispose();
      map?.dispose();
      normal?.dispose();
      return;
    }
    material = material.clone();
    material.map = map;
    material.normalMap = normal ?? null;
  }
  if (!geometry) return;
  // The merge utility combines these attribute buffers but leaves the relative flag at its default.
  geometry.morphTargetsRelative = first.geometry.morphTargetsRelative;
  const batch = new THREE.SkinnedMesh(geometry, material);
  batch.bind(first.skeleton, first.bindMatrix);
  batch.bindMode = first.bindMode;
  batch.morphTargetDictionary = first.morphTargetDictionary;
  batch.morphTargetInfluences = first.morphTargetInfluences?.slice();
  batch.name = `football-batch-${first.name}`;
  batch.userData.footballBatchMembers = parts.map((part) => part.name);
  batch.visible = false;
  first.parent!.add(batch);
}

function mergeSurfaces(parts: Part[]) {
  const rigid: Part[] = [];
  const layouts = new Map<string, Part[]>();
  for (const part of parts) {
    const { morphAttributes, morphTargetsRelative } = part.geometry;
    if (!Object.keys(morphAttributes).length) {
      rigid.push(part);
      continue;
    }
    const key = JSON.stringify([
      morphTargetsRelative,
      part.morphTargetDictionary,
      part.morphTargetInfluences,
      Object.keys(morphAttributes)
        .sort()
        .map((name) => [
          name,
          morphAttributes[name as keyof typeof morphAttributes]?.map((target) => [
            target.itemSize,
            target.normalized,
            target.array.constructor.name,
          ]),
        ]),
    ]);
    const peers = layouts.get(key);
    if (peers) peers.push(part);
    else layouts.set(key, [part]);
  }
  const [single] = layouts.values();
  if (
    layouts.size === 1 &&
    single[0].geometry.morphTargetsRelative &&
    Object.values(single[0].geometry.morphAttributes)
      .flat()
      .every((target) => target.array instanceof Float32Array)
  ) {
    single.push(...rigid);
  } else if (rigid.length > 1) merge(rigid);
  for (const peers of layouts.values()) if (peers.length > 1) merge(peers);
}

/** Batch only visible pieces that can share a draw. Retain the originals for comparison and fallback. */
export function prepareFootballBatches(model: THREE.Object3D, player: boolean) {
  const batches = new Map<string, Part[]>();
  model.traverseVisible((node) => {
    if (
      !(node instanceof THREE.SkinnedMesh) ||
      !(node.material instanceof THREE.MeshStandardMaterial)
    )
      return;
    // The personalized head replaces these fallback surfaces without rebuilding the body atlas.
    if (node.name.startsWith('football-face-') || footballHelmetHair.test(node.material.name))
      return;
    const part = node as Part;
    const { material: m, geometry: g } = part;
    if (
      !g.attributes.uv ||
      g.attributes.uv.normalized ||
      g.groups.length > 1 ||
      m.transparent ||
      m.alphaMap ||
      m.aoMap ||
      m.lightMap ||
      m.emissiveMap ||
      m.roughnessMap ||
      m.metalnessMap ||
      m.bumpMap ||
      m.displacementMap ||
      m.envMap ||
      m.vertexColors ||
      m.polygonOffset
    )
      return;
    part.updateMatrix();
    if (!part.matrix.equals(new THREE.Matrix4())) return;
    // Material states stay separate. UVs are the only remapped attribute.
    const key = JSON.stringify([
      part.parent?.id,
      part.skeleton.uuid,
      part.bindMode,
      part.bindMatrix.elements,
      Object.keys(g.attributes)
        .sort()
        .map((name) => {
          const attribute = g.attributes[name];
          return [name, attribute.itemSize, attribute.normalized, attribute.array.constructor.name];
        }),
      !!g.index,
      player && footballUniformTint.test(m.name),
      player && footballSkinSurface.test(m.name),
      m.color.getHex(),
      m.side,
      m.roughness,
      m.metalness,
      m.alphaTest,
      m.opacity,
      m.emissive.getHex(),
      m.emissiveIntensity,
      !!m.normalMap,
      m.normalMapType,
      m.normalScale.toArray(),
      m.depthTest,
      m.depthWrite,
      m.forceSinglePass,
    ]);
    const batch = batches.get(key);
    if (batch) batch.push(part);
    else batches.set(key, [part]);
  });
  for (const parts of batches.values()) if (parts.length > 1) mergeSurfaces(parts);
}

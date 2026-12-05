import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  basketballFaces,
  basketballHeadMaps,
  footballToneScale,
  type PlayerAppearance,
} from '../../../../lib/dynasty/player-appearance';

import { hairstyles } from '../../../../lib/dynasty/hair-appearance.mjs';
import { applyHeadColors, registerEyePlate, releaseHeadColors } from './hair-appearance';
import { fitHairGeometry, smoothHairNormals } from './hair-fit';
import { basketballHairTexture, footballHairTexture } from './hair-texture';
import { sculptFace } from './face-sculpt';
import { faceFeatureKey } from '../../../../lib/dynasty/face-features.mjs';
import { applyFacialHair } from './facial-hair';
import skinSwatches from './football-skin-swatches.json';

type Sport = 'football' | 'basketball';
// Pixel means of the shipped arm-index image looked up in each player's skin palette.
// Recolor the common body material in linear light so its shading and batching are preserved.
const stockArm = new THREE.Color(0xb58663);
export function footballSkinTint(look: PlayerAppearance, target: THREE.Color) {
  target.setHex(parseInt(skinSwatches[look.face], 16));
  target.setRGB(target.r / stockArm.r, target.g / stockArm.g, target.b / stockArm.b);
  return target.multiplyScalar(footballToneScale(look.tone));
}

type Surface = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

/** Convert the modular heads from their authored rest coordinates into the animated head joint. */
export function playerHeadSocket(model: THREE.Object3D, sport: Sport) {
  const name = sport === 'football' ? 'football_player_neckhi' : 'basketball_player_Hips_Head';
  const joint = model.getObjectByName(name);
  if (!(joint instanceof THREE.Bone)) return;
  for (const skin of model.getObjectsByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh[]) {
    const index = skin.skeleton.bones.indexOf(joint);
    if (index >= 0) {
      return {
        joint,
        toJoint: skin.skeleton.boneInverses[index].clone().multiply(skin.bindMatrix),
      };
    }
  }
}

function surfaces(source: THREE.Object3D, accept: (part: Surface) => boolean) {
  const result: Surface[] = [];
  source.traverse((node) => {
    if (
      node instanceof THREE.Mesh &&
      node.material instanceof THREE.MeshStandardMaterial &&
      accept(node)
    )
      result.push(node as Surface);
  });
  return result;
}

/** Only the finished expression needs to reach the GPU; leave the 73-channel authoring mesh off it. */
function restGeometry(source: Surface, weights: number[]) {
  const mesh = new THREE.Mesh(source.geometry, source.material);
  mesh.morphTargetInfluences = weights;
  const geometry = new THREE.BufferGeometry();
  const position = source.geometry.getAttribute('position').clone();
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    mesh.getVertexPosition(i, point);
    position.setXYZ(i, point.x, point.y, point.z);
  }
  geometry.setAttribute('position', position);
  geometry.setAttribute('uv', source.geometry.getAttribute('uv').clone());
  geometry.setIndex(source.geometry.index?.clone() ?? null);
  const baseNormal = source.geometry.getAttribute('normal');
  if (baseNormal) {
    const normal = baseNormal.clone();
    const offset = new THREE.Vector3();
    for (const [target, channel] of (source.geometry.morphAttributes.normal ?? []).entries()) {
      if (!weights[target]) continue;
      for (let i = 0; i < normal.count; i++) {
        offset.fromBufferAttribute(channel, i);
        if (!source.geometry.morphTargetsRelative)
          offset.sub(point.fromBufferAttribute(baseNormal, i));
        point.fromBufferAttribute(normal, i).addScaledVector(offset, weights[target]);
        normal.setXYZ(i, point.x, point.y, point.z);
      }
    }
    geometry.setAttribute('normal', normal);
    geometry.normalizeNormals();
  } else geometry.computeVertexNormals();
  return geometry;
}

/** Keep exposed hair at the nape. The shell covers the crown and temples. */
export function fitFootballHairUnderHelmet(source: THREE.BufferGeometry) {
  const position = source.getAttribute('position');
  const index = source.getIndex();
  if (!index) return source;
  const indices: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const triangle = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (triangle.every((v) => position.getY(v) < 1.849 && position.getZ(v) < 0.035))
      indices.push(...triangle);
  }
  source.setIndex(indices);
  return source;
}

type EditableSurface = {
  mesh: Surface;
  name: string;
  base: THREE.BufferGeometry;
  source: THREE.BufferGeometry;
};
type Lease = { entries: Entry[]; surfaces: EditableSurface[]; shape?: string };

type Variant = { group: THREE.Group; textures: THREE.Texture[] };
type Entry = { users: number; ready: Promise<Variant>; value?: Variant };

function disposeVariant({ group, textures }: Variant) {
  for (const part of surfaces(group, () => true)) {
    part.geometry.dispose();
    part.material.dispose();
  }
  textures.forEach((texture) => texture.dispose());
}

function disposeModel(source: THREE.Object3D) {
  for (const part of surfaces(source, () => true)) {
    part.geometry.dispose();
    for (const value of Object.values(part.material))
      if (value instanceof THREE.Texture) value.dispose();
    part.material.dispose();
    if (part instanceof THREE.SkinnedMesh) part.skeleton.dispose();
  }
}

/** Per scene: active heads share mesh and texture resources. Retain a few recently used assets
 * for quick swaps without keeping an entire roster (or a browsed catalog) resident. */
export class PlayerHeadLibrary {
  private readonly loader = new GLTFLoader();
  private readonly root: string;
  private readonly assets = new Map<string, Promise<THREE.Object3D>>();
  private readonly variants = new Map<string, Entry>();
  private readonly leases = new Map<THREE.Group, Lease>();
  private readonly authoring = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
  private profiles?: Promise<number[][]>;
  private eyePlate?: Promise<THREE.Texture>;
  private disposed = false;

  constructor(
    private readonly sport: Sport,
    private headSource?: THREE.Object3D,
  ) {
    this.root = '/assets/players/' + sport + '/';
  }

  private asset(file: string) {
    if (this.disposed) return Promise.reject(new Error('Player preview closed'));
    let source = this.assets.get(file);
    if (!source) {
      source = this.loader.loadAsync(this.root + file).then(({ scene }) => scene);
      this.assets.set(file, source);
      source.catch(() => this.assets.delete(file));
    }
    return source;
  }

  private async texture(file: string) {
    const texture = await new THREE.TextureLoader().loadAsync(this.root + file);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.flipY = false;
    return texture;
  }

  private footballProfiles() {
    return (this.profiles ??= fetch(this.root + 'appearance/face-profiles.json')
      .then(async (response) => {
        if (!response.ok) throw Error('Could not load football faces');
        const catalog = (await response.json()) as { profiles: number[][] };
        return catalog.profiles;
      })
      .catch((err: unknown) => {
        this.profiles = undefined;
        throw err;
      }));
  }

  private async face(look: PlayerAppearance): Promise<Variant> {
    const face = look.face;
    const tone = this.sport === 'basketball' ? (look.baseTone ?? look.tone) : 3;
    const football = this.sport === 'football';
    const source =
      this.headSource ??
      (await this.asset(football ? 'models/face.glb' : 'models/player-high.glb'));
    const weights = football
      ? (await this.footballProfiles())[face].map((n) => n / 100)
      : undefined;
    const texture = await this.texture(
      football
        ? 'faces/face-' + String(face).padStart(3, '0') + '.png'
        : 'textures/texture-' + String(basketballHeadMaps[tone]).padStart(4, '0') + '.png',
    );
    if (look.facialHair) {
      try {
        await applyFacialHair(texture, this.sport, look.facialHair, look.facialHairColor);
      } catch (error) {
        texture.dispose();
        throw error;
      }
    }
    const group = new THREE.Group();
    const parts = surfaces(source, (part) =>
      football
        ? /^(face|lashes|eye_(Left|Right))$/.test(part.material.name)
        : part.material.name === 'head',
    );
    if (!parts.length) {
      texture.dispose();
      throw Error('No head geometry in player model');
    }
    for (const sourcePart of parts) {
      const influence = weights ?? [...(sourcePart.morphTargetInfluences ?? [])];
      if (!football) {
        const preset = basketballFaces[face];
        for (const [name, i] of Object.entries(sourcePart.morphTargetDictionary ?? {})) {
          if (!name.startsWith('appearance_facemorphsB_')) continue;
          const target = preset.targets.indexOf(
            Number(name.slice('appearance_facemorphsB_'.length)),
          );
          influence[i] = target < 0 ? 0 : preset.weights[target];
        }
      }
      const material = sourcePart.material.clone();
      if (!football || material.name === 'face' || material.name === 'lashes') {
        material.map = texture;
        material.color.setScalar(football ? footballToneScale(tone) : tone === 6 ? 1.12 : 1);
      }
      if (!this.disposed && (material.name === 'eye_Left' || material.name === 'eye_Right')) {
        // The authored env-map is a glint over the photographed eye. The editor's
        // textured eye plate is shared by every customized optical surface.
        material.transparent = true;
        material.depthWrite = false;
        this.eyePlate ??= this.texture('appearance/eye.png').catch((error) => {
          this.eyePlate = undefined;
          throw error;
        });
        registerEyePlate(material, await this.eyePlate);
      }
      const geometry = restGeometry(sourcePart, influence);
      this.authoring.set(geometry, sourcePart.geometry);
      group.add(new THREE.Mesh(geometry, material));
    }
    return { group, textures: [texture] };
  }

  private async hair(hair: number, helmet: boolean): Promise<Variant> {
    const style = hairstyles(this.sport)[hair];
    const group = new THREE.Group();
    const needsScalp = this.sport === 'football';
    if (!style.model && !needsScalp) return { group, textures: [] };
    const scalpPath = '../football/hair/hair-01.glb';
    const path =
      '../' +
      style.sport +
      (style.sport === 'football' ? '/hair/' : '/models/') +
      'hair-' +
      String(style.model || 1).padStart(2, '0') +
      '.glb';
    // Keep only the reusable scalp and game head as raw rigs. Each hairstyle's
    // authored skeleton, placeholder texture and source geometry can be released
    // as soon as the runtime geometry has been built.
    const sharedSource = path === scalpPath && needsScalp;
    const source = sharedSource
      ? await this.asset(path)
      : (await this.loader.loadAsync(this.root + path)).scene;
    let texture: THREE.Texture | undefined;
    const add = (part: Surface, bareScalp = false) => {
      const geometry = restGeometry(part, []);
      const rig = bareScalp ? 'football' : style.sport;
      fitHairGeometry(geometry, rig, this.sport);
      if (!bareScalp) smoothHairNormals(geometry);
      if (helmet && fitFootballHairUnderHelmet(geometry).index?.count === 0) {
        geometry.dispose();
        return;
      }
      const material = part.material.clone();
      if (texture && !bareScalp) material.map = texture;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.userData.hair = true;
      mesh.userData.bareScalp = bareScalp;
      mesh.userData.hairRig = rig;
      group.add(mesh);
    };
    try {
      if (style.model) {
        texture = await (style.texture
          ? basketballHairTexture(style.texture)
          : footballHairTexture(style.model));
        for (const part of surfaces(source, (p) => p.material.name !== 'ScalpMat')) add(part);
      }
      // All twelve field hair GLBs include the same underlying skull and ears.
      // Court heads are already closed, even when wearing a cut from the field rig.
      if (needsScalp) {
        const field = sharedSource ? source : await this.asset(scalpPath);
        for (const scalp of surfaces(field, (part) => part.material.name === 'ScalpMat'))
          add(scalp, true);
      }
      return { group, textures: texture ? [texture] : [] };
    } catch (error) {
      disposeVariant({ group, textures: texture ? [texture] : [] });
      throw error;
    } finally {
      if (!sharedSource) disposeModel(source);
    }
  }

  private acquire(key: string, create: () => Promise<Variant>): Entry {
    let entry = this.variants.get(key);
    if (entry) {
      this.variants.delete(key);
    } else {
      const fresh: Entry = { users: 0, ready: create() };
      fresh.ready = fresh.ready
        .then((value) => {
          if (this.disposed) {
            disposeVariant(value);
            throw Error('Player preview closed');
          }
          fresh.value = value;
          return value;
        })
        .catch((err: unknown) => {
          this.variants.delete(key);
          throw err;
        });
      entry = fresh;
    }
    entry.users++;
    this.variants.set(key, entry);
    return entry;
  }

  async load(look: PlayerAppearance, helmet = false) {
    if (this.disposed) throw Error('Player preview closed');
    const textureTone = this.sport === 'basketball' ? (look.baseTone ?? look.tone) : 3;
    const faceKey = [look.face, textureTone, look.facialHair ?? 0, look.facialHairColor ?? 0].join(
      '-',
    );
    const entries = [
      this.acquire('face-' + faceKey, () => this.face(look)),
      this.acquire('hair-' + look.hair + '-' + helmet, () => this.hair(look.hair, helmet)),
    ];
    const group = new THREE.Group();
    const lease: Lease = { entries, surfaces: [] };
    this.leases.set(group, lease);
    try {
      const variants = await Promise.all(entries.map((entry) => entry.ready));
      for (const variant of variants) {
        for (const part of variant.group.children) {
          const mesh = part.clone() as Surface;
          group.add(mesh);
          const base = mesh.geometry;
          const name = mesh.material.name;
          const source = this.authoring.get(base) ?? (name === 'ScalpMat' ? base : undefined);
          if (source) lease.surfaces.push({ mesh, name, base, source });
        }
      }
      this.applyFeatures(group, look);
      return group;
    } catch (err) {
      this.release(group);
      throw err;
    }
  }

  /** A face slider can redraw the same athlete immediately, reusing the loaded bases and maps. */
  applyFeatures(group: THREE.Group, look: PlayerAppearance) {
    const lease = this.leases.get(group);
    if (!lease) return;
    const features = look.features ?? {};
    const key = Object.values(features).some(Boolean) ? faceFeatureKey(features) : undefined;
    if (key !== lease.shape) {
      for (const { mesh, name, source, base } of lease.surfaces) {
        if (key) {
          if (mesh.geometry === base) mesh.geometry = base.clone();
          sculptFace(this.sport, name, source, base, mesh.geometry, features);
        } else if (mesh.geometry !== base) {
          mesh.geometry.dispose();
          mesh.geometry = base;
        }
      }
      lease.shape = key;
    }
    applyHeadColors(group, this.sport, look);
  }

  release(group: THREE.Group) {
    const lease = this.leases.get(group);
    if (!lease) return;
    this.leases.delete(group);
    releaseHeadColors(group);
    for (const { mesh, base } of lease.surfaces) {
      if (mesh.geometry !== base) mesh.geometry.dispose();
    }
    for (const entry of lease.entries) entry.users--;
    let idle = [...this.variants.values()].filter((e) => !e.users && e.value).length;
    for (const [key, entry] of this.variants) {
      if (idle <= 8) break;
      if (entry.users || !entry.value) continue;
      disposeVariant(entry.value);
      this.variants.delete(key);
      idle--;
    }
  }

  dispose() {
    this.disposed = true;
    this.headSource = undefined;
    void this.eyePlate?.then(
      (t) => t.dispose(),
      () => {},
    );
    for (const group of this.leases.keys()) this.release(group);
    for (const entry of this.variants.values()) if (entry.value) disposeVariant(entry.value);
    this.variants.clear();
    for (const asset of this.assets.values()) void asset.then(disposeModel, () => {});
    this.assets.clear();
  }
}

import * as THREE from 'three';
import { compileJersey, jerseyOf } from './jersey-numbers';
import { limitMaterialSkinning, type SkinningInfluences } from './skinning-influences';

type Surface = THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
type Skin = THREE.SkinnedMesh<THREE.BufferGeometry, Surface>;

function supported(mesh: THREE.Mesh): mesh is Skin {
  return (
    mesh instanceof THREE.SkinnedMesh &&
    mesh.bindMode === THREE.AttachedBindMode &&
    (mesh.material instanceof THREE.MeshStandardMaterial ||
      mesh.material instanceof THREE.MeshLambertMaterial) &&
    !mesh.material.transparent
  );
}

export type SkinnedInstanceActor = {
  model: THREE.Object3D;
  instancePart(name: string): THREE.Mesh | undefined;
};

const instanceSkinning = /* glsl */ `
  #define USE_SKINNING
  attribute vec4 skinIndex;
  attribute vec4 skinWeight;
  uniform mat4 bindMatrix;
  const mat4 bindMatrixInverse = mat4(1.0);
  uniform highp sampler2D bonePalettes;

  vec3 readInstanceJersey() {
    return texelFetch(bonePalettes, ivec2(textureSize(bonePalettes, 0).x - 1, gl_InstanceID), 0).rgb;
  }

  mat4 getBoneMatrix(const in float i) {
    int x = int(i) * 4;
    return mat4(
      texelFetch(bonePalettes, ivec2(x, gl_InstanceID), 0),
      texelFetch(bonePalettes, ivec2(x + 1, gl_InstanceID), 0),
      texelFetch(bonePalettes, ivec2(x + 2, gl_InstanceID), 0),
      texelFetch(bonePalettes, ivec2(x + 3, gl_InstanceID), 0)
    );
  }
`;

/** One draw per surface for a roster. Each instance has its own pose, tint and build. */
export class SkinnedInstanceDraws {
  private readonly group = new THREE.Group();
  private readonly palettes: THREE.DataTexture;
  private readonly data: Float32Array;
  private readonly stride: number;
  private readonly draws: {
    source: Skin;
    mesh: THREE.InstancedMesh<THREE.BufferGeometry, Surface>;
  }[];
  private readonly inverse = new THREE.Matrix4();
  private readonly bone = new THREE.Matrix4();

  static create(
    parent: THREE.Group,
    reference: SkinnedInstanceActor,
    capacity: number,
    name: string,
    influences: SkinningInfluences,
  ) {
    const meshes: THREE.Mesh[] = [];
    reference.model.traverseVisible((object) => {
      if (object instanceof THREE.Mesh) meshes.push(object);
    });
    if (!meshes.length || !meshes.every(supported)) return;
    const rig = meshes[0].skeleton;
    if (meshes.some((part) => part.skeleton !== rig)) return;
    return new SkinnedInstanceDraws(parent, meshes, rig.bones.length, capacity, name, influences);
  }

  private constructor(
    parent: THREE.Group,
    parts: Skin[],
    bones: number,
    capacity: number,
    name: string,
    influences: SkinningInfluences,
  ) {
    this.stride = bones * 16 + 4;
    this.data = new Float32Array(capacity * this.stride);
    this.palettes = new THREE.DataTexture(
      this.data,
      bones * 4 + 1,
      capacity,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    this.group.name = name;
    parent.add(this.group);
    this.draws = parts.map((source) => {
      const material = source.material.clone();
      const jersey = jerseyOf(source.material);
      material.color.setRGB(1, 1, 1);
      material.onBeforeCompile = (shader) => {
        shader.uniforms.bonePalettes = { value: this.palettes };
        shader.uniforms.bindMatrix = { value: source.bindMatrix };
        shader.vertexShader = shader.vertexShader.replace(
          '#include <skinning_pars_vertex>',
          instanceSkinning,
        );
        if (jersey) compileJersey(shader, jersey, true);
      };
      material.customProgramCacheKey = () => 'rosterInstanceSkinning|' + (jersey?.kind ?? 'plain');
      limitMaterialSkinning(material, influences);
      const mesh = new THREE.InstancedMesh(source.geometry, material, capacity);
      mesh.frustumCulled = false;
      mesh.setColorAt(0, source.material.color);
      if (source.morphTargetInfluences?.length) mesh.setMorphAt(0, source);
      this.group.add(mesh);
      return { source, mesh };
    });
  }

  draw(actors: readonly SkinnedInstanceActor[]) {
    this.group.updateWorldMatrix(true, false);
    this.inverse.copy(this.group.matrixWorld).invert();
    let count = 0;
    for (const actor of actors) {
      if (count * this.stride === this.data.length) break;
      const parts = this.draws.map(({ source }) => actor.instancePart(source.name));
      if (!parts.every((part): part is Skin => !!part && part.visible && supported(part))) continue;
      const rig = parts[0].skeleton;
      if (
        rig.bones.length * 16 + 4 !== this.stride ||
        parts.some((part, i) => {
          const source = this.draws[i].source;
          return (
            part.skeleton !== rig ||
            part.geometry !== source.geometry ||
            part.material.type !== source.material.type ||
            part.material.map !== source.material.map ||
            part.material.normalMap !== source.material.normalMap
          );
        })
      )
        continue;

      actor.model.updateWorldMatrix(true, true);
      for (const [index, bone] of rig.bones.entries()) {
        this.bone
          .multiplyMatrices(this.inverse, bone.matrixWorld)
          .multiply(rig.boneInverses[index]);
        this.bone.toArray(this.data, count * this.stride + index * 16);
      }
      for (const [i, part] of parts.entries()) {
        const { mesh } = this.draws[i];
        const jersey = jerseyOf(part.material);
        if (jersey) jersey.print.value.toArray(this.data, (count + 1) * this.stride - 4);
        mesh.setColorAt(count, part.material.color);
        if (mesh.morphTexture) mesh.setMorphAt(count, part);
      }
      actor.model.visible = false;
      count++;
    }
    this.group.visible = count > 0;
    if (!count) return;
    this.palettes.needsUpdate = true;
    for (const { mesh } of this.draws) {
      mesh.count = count;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      if (mesh.morphTexture) mesh.morphTexture.needsUpdate = true;
    }
  }

  hide() {
    this.group.visible = false;
  }

  dispose() {
    this.group.removeFromParent();
    this.palettes.dispose();
    for (const { mesh } of this.draws) {
      mesh.dispose();
      mesh.material.dispose();
    }
  }
}

// Offline thumbnail bake. The application only requests the resulting WebPs.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  basketballFaces,
  basketballTones,
  basketballHairStyles,
  footballFaces,
} from '../../lib/dynasty/player-appearance';

import { PlayerHeadLibrary } from '../../components/dynasty/live/players/player-head';

export async function createStudio(sport) {
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(224, 224);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff8ee, 0xcbd7ea, 1.65));
  const key = new THREE.DirectionalLight(0xfff5ed, 2.05);
  key.position.set(-2, 4, 5);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xdcf0ff, 1.5);
  rim.position.set(2, 3, -2);
  scene.add(rim);
  const loader = new GLTFLoader();
  const root = '/assets/players/' + sport + '/';
  const football = sport === 'football';
  const half = football ? 0.179 : 0.66;
  const center = football ? 1.819 : 5.99;
  const camera = new THREE.OrthographicCamera(-half, half, half, -half, 0.01, 50);
  camera.position.set(0.32, center + 0.12, 5);
  camera.lookAt(0, center, 0);

  const { scene: body } = await loader.loadAsync(
    root + (football ? 'models/high.glb' : 'models/player-high.glb'),
  );
  const skin = [];
  body.traverse((node) => {
    if (!node.isMesh) return;
    const name = node.material.name;
    const ink = football ? name === 'torso' : node.name.includes('jerseyShape');
    const arm = !football && node.name.includes('BasePlyr') && name === 'arm';
    if (!ink && !arm) return;
    const material = node.material.clone();
    if (arm) skin.push(material);
    if (football) material.color.setHex(0x414852);
    else if (ink) {
      material.map = null;
      material.color.setHex(0x30394a);
    }
    scene.add(new THREE.Mesh(node.geometry, material));
  });
  // Keep the original lighting and transparent crop. Use the exact modular head,
  // scalp, hair and optical surfaces used by the editor and the two live renderers.
  const heads = new PlayerHeadLibrary(sport, football ? undefined : body);
  return async (key) => {
    const look = football
      ? { face: key, tone: 3, hair: key % 12 }
      : { face: key[0], tone: key[1], hair: key[2] };
    const head = await heads.load(look);
    if (!football) skin.forEach((m) => m.color.setRGB(...basketballTones[look.tone]));
    scene.add(head);
    try {
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL('image/webp', 0.85).split(',')[1];
    } finally {
      scene.remove(head);
      heads.release(head);
    }
  };
}

export function portraitKeys(sport) {
  if (sport === 'football') return footballFaces;
  return basketballFaces.flatMap((_, f) =>
    basketballTones.flatMap((_, t) => basketballHairStyles.map((_, h) => [f, t, h])),
  );
}

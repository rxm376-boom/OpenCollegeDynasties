// Sample clips of the live engines: one football snap and one basketball stretch, played by the
// engine with box players on the broadcast field and in the arena. Built by render.cjs; not part
// of the app bundle.
import '../../lib/dynasty/engine';
import * as THREE from 'three';
import { BroadcastScene } from '../../components/dynasty/broadcast/scene';
import { arenaView } from '../../components/dynasty/campus/scene';
import type { CampusSpec } from '../../components/dynasty/campus/spec';
import { BoxPlayers } from '../../components/dynasty/live/box-players';
import { FootballLive } from '../../lib/dynasty/live/football-engine';
import { HoopsLive } from '../../lib/dynasty/live/hoops-engine';
import { sampleSnap, sampleStretch } from '../../lib/dynasty/live/sample';
import type { BaseFrame } from '../../lib/dynasty/live/core';

declare global {
  interface Window {
    setup: (sport: string, seed: string, w: number, h: number) => number;
    frameAt: (i: number) => void;
    summary: () => string;
  }
}

type Any = BaseFrame<string, string>;
let frames: Any[] = [],
  draw: (i: number) => void = () => {},
  text = '';

const TEAMS = {
  home: { primary: '#9e1b32', secondary: '#ffffff' },
  away: { primary: '#0b2a5b', secondary: '#f2a900' },
};

function play(engine: { step(i: never[]): void; now: Any; result: unknown }, most: number) {
  const out = [engine.now];
  for (let n = 0; n < most && !engine.result; n++) {
    engine.step([]);
    out.push(engine.now);
  }
  return out;
}

const spec: CampusSpec = {
  school: { name: 'Home', abbr: 'HOM', nickname: 'Home', primary: TEAMS.home.primary, secondary: TEAMS.home.secondary, logo: '' },
  stadium: { lowerRows: 40, zones: { south: { upper: 1, premium: 1 }, north: { upper: 1, premium: 1 }, east: { upper: 0, premium: 0 }, west: { upper: 0, premium: 0 } }, students: 'east', section: 1, crowd: 0.8, videoBoard: 2, concourse: 1, lounge: 1, pressBox: true },
  arena: { lowerRows: 22, zones: { south: { upper: 1, premium: 1 }, north: { upper: 1, premium: 1 }, east: { upper: 1, premium: 0 }, west: { upper: 0, premium: 1 } }, students: 'west', section: 1, crowd: 0.8, building: null, videoBoard: 2, concourse: 1, lounge: 1 },
  training: 1, strength: 1, practice: 1, academic: 1,
} as unknown as CampusSpec;

window.setup = (sport, seed, w, h) => {
  const canvas = document.getElementById('c') as HTMLCanvasElement;
  canvas.width = w;
  canvas.height = h;
  if (sport.startsWith('football')) {
    // football:<offense play>:<defense call> plays that matchup instead of the sample run
    const [, offensePlay, defensePlay] = sport.split(':');
    const e = new FootballLive();
    const setup = sampleSnap(seed, offensePlay ? { offensePlay, defensePlay } : {});
    e.start(setup);
    frames = play(e as never, 3000);
    text = JSON.stringify(e.result);
    const scene = new BroadcastScene(
      canvas,
      { home: 'Home', away: 'Away', colors: { Home: TEAMS.home, Away: TEAMS.away }, abbr: { Home: 'HOM', Away: 'AWY' } },
      'medium',
    );
    scene.resize(w, h);
    scene.emptyStadium();
    const heights = setup.lineups.Home.concat(setup.lineups.Away).map((l) => ((l.athlete.height ?? 74) / 36) * 1.12);
    const boxes = new BoxPlayers({
      perMeter: 1.0936,
      colors: Array.from({ length: 22 }, (_, i) => (i < 11 ? TEAMS.home.primary : '#f2f2f2')),
      heights,
      ball: { radius: 0.16, stretch: 1.6, color: '#7a3b12' },
    });
    scene.scene.add(boxes.group);
    const cam = new THREE.Vector3(),
      look = new THREE.Vector3();
    draw = (i) => {
      const f = frames[i],
        b = frames[Math.max(0, i - 1)];
      boxes.draw(b, f, 1);
      const fx = f.ball.x,
        fz = f.ball.z;
      const tc = new THREE.Vector3(fx - 3, 12, fz + 26),
        tl = new THREE.Vector3(fx + 3, 0, fz);
      if (i === 0) {
        cam.copy(tc);
        look.copy(tl);
      } else {
        cam.lerp(tc, 0.08);
        look.lerp(tl, 0.08);
      }
      scene.camera.fov = 30;
      scene.camera.position.copy(cam);
      scene.camera.lookAt(look);
      scene.camera.updateProjectionMatrix();
      scene.renderer.render(scene.scene, scene.camera);
    };
  } else {
    const e = new HoopsLive();
    const setup = sampleStretch(seed);
    e.start(setup);
    frames = play(e as never, 6000);
    text = JSON.stringify({ ...((e.result as object) ?? {}), last: undefined });
    const view = arenaView(canvas, spec, { name: 'Home', abbr: 'HOM', nickname: 'Home', ...TEAMS.home, logo: null }, w, h, 1);
    const heights = setup.lineups.Home.concat(setup.lineups.Away).map((l) => l.player.ht * 0.0254);
    const boxes = new BoxPlayers({
      perMeter: 1,
      colors: Array.from({ length: 10 }, (_, i) => (i < 5 ? '#f2f2f2' : TEAMS.away.primary)),
      heights,
      ball: { radius: 0.12, stretch: 1, color: '#d9661f' },
    });
    view.scene.add(boxes.group);
    // a clip trades the stills' shadows for speed
    view.renderer.shadowMap.enabled = false;
    const look = new THREE.Vector3();
    draw = (i) => {
      const f = frames[i],
        b = frames[Math.max(0, i - 1)];
      boxes.draw(b, f, 1);
      const tl = new THREE.Vector3(f.ball.x * 0.8, 1, f.ball.z * 0.3);
      if (i === 0) look.copy(tl);
      else look.lerp(tl, 0.06);
      // drawn straight, without the stills' ambient occlusion pass, so a clip renders in minutes
      view.camera.position.set(look.x * 0.85, 6.5, 13.5);
      view.camera.fov = 52;
      view.camera.lookAt(look.x, 0.8, look.z);
      view.camera.updateProjectionMatrix();
      view.renderer.render(view.scene, view.camera);
    };
  }
  return frames.length;
};
window.frameAt = (i) => draw(i);
window.summary = () => text;

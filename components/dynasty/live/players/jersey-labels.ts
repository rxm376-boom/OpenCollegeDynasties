import * as THREE from 'three';
import { schoolAbbr } from '../../../../lib/dynasty/logos';

export type JerseyProfile = { id: string; name: string; school: string };
export type JerseyPrint = { value: THREE.Vector3 };
export const jerseyPrint = (): JerseyPrint => ({ value: new THREE.Vector3(0, -1, -1) });

const FONT = '800 21px "Saira Condensed", Arial, sans-serif';

/** Each game shares one texture for its front school text and back player surnames. */
export class JerseyLabels {
  private readonly canvas = document.createElement('canvas');
  readonly texture = new THREE.CanvasTexture(this.canvas);
  private readonly profiles = new Map<string, [surname: number, school: number]>();
  private readonly tiles = new Map<string, number>();
  private readonly context: CanvasRenderingContext2D | null;
  private disposed = false;

  constructor() {
    this.canvas.width = this.canvas.height = 1024;
    this.context = this.canvas.getContext('2d');
    this.texture.flipY = false;
    // Labels drawn before the condensed font is ready get the same type once it loads.
    void document.fonts.load('800 21px "Saira Condensed"').then(
      () => {
        if (this.disposed || !this.tiles.size) return;
        for (const [label, tile] of this.tiles) this.draw(label, tile);
        this.texture.needsUpdate = true;
      },
      () => {},
    );
  }

  add(players: readonly JerseyProfile[]) {
    if (!this.context) return;
    const before = this.tiles.size;
    for (const { id, name, school } of players) {
      if (this.profiles.has(id)) continue;
      const words = name.trim().split(/\s+/);
      if (words.length > 1 && /^(?:jr\.?|sr\.?|ii|iii|iv|v)$/i.test(words.at(-1)!)) words.pop();
      const shortSchool = /\s/.test(school.trim())
        ? schoolAbbr(school).replace(/\s+/g, '')
        : school;
      this.profiles.set(id, [this.tile(words.at(-1) ?? ''), this.tile(shortSchool)]);
    }
    if (this.tiles.size !== before) this.texture.needsUpdate = true;
  }

  private tile(text: string) {
    const label = text.trim().toUpperCase();
    const existing = this.tiles.get(label);
    if (existing !== undefined) return existing;
    const tile = this.tiles.size;
    if (!label || tile >= 336) return -1;
    this.tiles.set(label, tile);
    this.draw(label, tile);
    return tile;
  }

  private draw(label: string, tile: number) {
    const context = this.context;
    if (!context) return;
    const x = (tile % 8) * 128;
    const y = Math.floor(tile / 8) * 24;
    context.clearRect(x, y, 128, 24);
    context.fillStyle = '#ffffff';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.font = FONT;
    context.fillText(label, x + 64, y + 12, 118);
  }

  set(print: JerseyPrint, id: string, number: number) {
    const profile = this.profiles.get(id);
    print.value.set(number, profile?.[0] ?? -1, profile?.[1] ?? -1);
  }

  dispose() {
    this.disposed = true;
    this.texture.dispose();
  }
}

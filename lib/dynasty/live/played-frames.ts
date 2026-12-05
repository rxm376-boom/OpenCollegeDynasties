// Frames a live game already showed, kept so a replay plays them instead of playing the stretch
// again through the engine. The screen keeps the last play and the plays that could make the
// highlights; any other play is rebuilt from its record (its inputs) when it is asked for, and
// kept from then on while it is wanted. Playing a record again gives these same frames tick for
// tick (the engine is deterministic), so a kept play and a rebuilt one never differ.

export type Played<F, E> = { frames: F[]; events: E[] };

export class PlayedFrames<R, F, E> {
  private kept = new Map<R, Played<F, E>>();
  /** `rebuild` plays a record again and returns its frames, the first one before any tick, and
   *  every event in order. */
  constructor(private rebuild: (rec: R) => Played<F, E>) {}

  /** The frames a play showed live, as it ended. */
  keep(rec: R, frames: F[], events: E[]) {
    this.kept.set(rec, { frames, events });
  }
  /** Lets go of every play but these (the last play and the highlight candidates). */
  only(recs: readonly R[]) {
    const want = new Set(recs);
    for (const rec of this.kept.keys()) if (!want.has(rec)) this.kept.delete(rec);
  }
  has(rec: R) {
    return this.kept.has(rec);
  }
  /** A play's frames and events: kept, or rebuilt from its record and kept. */
  of(rec: R): Played<F, E> {
    let p = this.kept.get(rec);
    if (!p) {
      p = this.rebuild(rec);
      this.kept.set(rec, p);
    }
    return p;
  }
}

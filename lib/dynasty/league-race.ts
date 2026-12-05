// A member's change in an online league is made on their view, then queued for the step it was
// made in. The league can advance in between (on its own when nobody has anything to decide), and
// the server then refuses the queue with 409. This settles the change on the latest step instead
// of showing an error: reload, redo the choice there, and drop it quietly if it no longer fits.

export type RaceStep<W> = {
  /** The member's current view and the step (revision) it shows. */
  current: () => { view: W; revision: number; advancing: boolean } | null;
  /** Makes the choice on a view; throws when it doesn't fit. */
  act: (view: W) => Promise<W>;
  /** Queues the choice for a step; a 409 (status) means the league already moved on. */
  queue: (revision: number) => Promise<void>;
  /** Loads the latest step into `current`. */
  refresh: () => Promise<void>;
  wait?: (ms: number) => Promise<void>;
  tries?: number;
};
export type RaceResult<W> = { view: W; queued: boolean };

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const moved = (e: unknown) => (e as { status?: number })?.status === 409;

export async function settleChange<W>(o: RaceStep<W>): Promise<RaceResult<W>> {
  const wait = o.wait ?? pause,
    tries = o.tries ?? 8;
  for (let attempt = 0; ; attempt++) {
    const now = o.current();
    if (!now) throw Error('The league is still loading.');
    if (now.advancing) {
      if (!attempt) throw Error('The league is advancing. Try again in a moment.');
      // Retrying after a race: wait for the step to finish, then try on the new one.
      if (attempt >= tries) return { view: now.view, queued: false };
      await wait(750);
      await o.refresh();
      continue;
    }
    let next: W;
    try {
      next = await o.act(now.view);
    } catch (e) {
      // On a retry the choice may no longer fit the new step (a deadline passed, a school
      // signed): drop it quietly, since the member never saw this step when they chose.
      if (attempt) return { view: now.view, queued: false };
      throw e;
    }
    try {
      await o.queue(now.revision);
      return { view: next, queued: true };
    } catch (e) {
      if (!moved(e)) throw e;
      await o.refresh();
      if (attempt >= tries) return { view: o.current()?.view ?? now.view, queued: false };
      if (o.current()?.revision === now.revision) await wait(750);
    }
  }
}

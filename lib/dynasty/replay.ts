// Real results waiting to be replayed while a mid-season drop-in catches up (see drop-in.ts):
// basketball game index → the file's game, by sport state. Held only while the world is made.
import type { SnapshotGame } from './universe';

export const realHoops = new WeakMap<object, Map<number, SnapshotGame>>();

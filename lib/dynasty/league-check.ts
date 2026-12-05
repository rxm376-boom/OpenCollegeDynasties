// Online league turns run on one member's device, which shares the next world. Other members'
// devices quietly re-play some turns from the same starting world and choices, and compare the
// exact text of the world they get with the one that was shared. The simulation gives the same
// answer on every device (lib/dynasty/det-math.ts), so a difference means a changed result.
import type { World } from './engine';
import { compactWorld } from './save-format';

/** The text of a world exactly as it is shared with the league. */
export const worldText = (w: World) => JSON.stringify(compactWorld(w));

export async function fingerprint(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Whether this member's device re-plays a turn. Each turn gets about two checkers among the
 * members who didn't play it, picked the same way on every device so the work is spread out.
 */
export function checksTurn(member: string, revision: number, others: number) {
  if (others <= 2) return true;
  let h = 2166136261;
  for (const c of member + ':' + revision) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0) % others < 2;
}

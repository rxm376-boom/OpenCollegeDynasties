// Player pay rules every sport shares: how a prospect weighs money, how a staff spreads its class
// money, and what a retention raise does. Football (engine.ts, recruiting.ts, portal.ts) and
// basketball (hoops/) both read these, so the two sports can't drift apart.
import * as DM from './det-math';

/** How much an offer's yearly pay is worth to a prospect, 0-100: real dollars on a curve that
 * flattens toward the top, the same in every sport. $3M a year is the top of the scale. */
export function payScore(net: number) {
  return Math.max(0, Math.min(100, (DM.log1p(net / 35000) / DM.log1p(3000000 / 35000)) * 100));
}

/** A staff's share of its per-player offer for a prospect of this composite rating (0-100):
 * the best prospects get several times what a depth signee does, never an even split. */
export const classOfferWeight = (rating: number) => 0.5 + DM.pow(rating / 100, 3) * 2;

/** The least a retention raise can be: a tenth of what the player makes, at least $10K. */
export const minimumRaise = (salary: number) => Math.max(10000, Math.round(salary * 0.1));

/** The raise a retention form opens with: up to the going rate, never under the minimum. */
export const suggestedRaise = (salary: number, market: number) =>
  Math.max(minimumRaise(salary), Math.round((market - salary) / 1000) * 1000);

/** How a retention raise moves the chance a player leaves for the portal. */
export const RAISE_FACTOR = 0.55;
/** How a promised bigger role moves it. */
export const PROMISE_FACTOR = 0.4;

/** What pay against the going rate does to the chance a player leaves: underpaid players look
 * around, well-paid ones stay. 1 when the going rate is too small to matter. */
export function payFactor(salary: number, market: number) {
  if (market < 30000) return 1;
  if (salary < market * 0.6) return 1.3;
  if (salary > market * 1.3) return 0.8;
  return 1;
}

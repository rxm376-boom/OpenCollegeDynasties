// The play chooses a move and its release first. These are performances of that move:
// none can extend the gather, change the ball anchor or turn an unreachable dunk into a shot.
import { eligibleBasketballFinish } from '../hoops/player-styles';
import { rimFinishes } from './basketball-rim-finishes.mjs';

type Take = (typeof rimFinishes)[number];
export type FinishHand = 'left' | 'right' | 'both';
export type FinishProfile = {
  dunk: string;
  layup: string;
  dunkRating: number;
  layupRating: number;
};
function hashId(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return hash;
}

const byMove = new Map<string, { take: Take; salt: number }[]>();
const byId = new Map<string, Take>();
for (const take of rimFinishes) {
  const group = byMove.get(take.move);
  const record = { take, salt: hashId(take.id) };
  if (group) group.push(record);
  else byMove.set(take.move, [record]);
  byId.set(take.id, take);
}

/** One and two hands have the same launch, anchor and release. A clean approach can use a
 * player's own compatible one-handed package. A defender at the release requires one hand. */
export function dunkFamily(
  profile: FinishProfile | undefined,
  driving: boolean,
  contested: boolean,
) {
  if (contested) return 'dunk-one-hand';
  if (!profile) return 'dunk-two-hand';
  const preferred = byId.get(profile.dunk);
  return preferred?.move === 'dunk-one-hand' &&
    preferred.approach === (driving ? 'driving' : 'standing') &&
    eligibleBasketballFinish(preferred.difficulty, profile.dunkRating)
    ? 'dunk-one-hand'
    : 'dunk-two-hand';
}

// Layups and finger rolls share the same gather, release and landing. Use the player's
// preferred version on its own approach; reverse layups stay a separate baseline read.
export function layupFamily(profile: FinishProfile | undefined, driving: boolean) {
  const preferred = profile && byId.get(profile.layup);
  if (
    preferred &&
    profile &&
    (preferred.move === 'layup' || preferred.move === 'finger-roll') &&
    preferred.approach === (driving ? 'driving' : 'standing') &&
    eligibleBasketballFinish(preferred.difficulty, profile.layupRating)
  )
    return preferred.move;
  return driving ? 'finger-roll' : 'layup';
}

export function hasFinishTakes(move: string) {
  return byMove.has(move);
}

/** Keyed per actor and move instance. Presentation never draws from the game RNG. */
function variation(seed: number, salt: number) {
  let hash = seed ^ salt;
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

export function chooseFinishTake(
  move: string,
  profile: FinishProfile | undefined,
  id: string,
  instance: number,
  driving: boolean,
  hand: Exclude<FinishHand, 'both'>,
  gripRoom: number,
  approachAngle: number,
  speed: number,
) {
  const group = byMove.get(move);
  if (!group || !profile) return;
  const approach = driving ? 'driving' : 'standing';
  const seed = Math.imul(hashId(id) ^ instance, 16777619);
  let best: Take | undefined,
    high = -Infinity;
  for (const { take, salt } of group) {
    const dunk = take.style === 'dunk';
    const rating = dunk ? profile.dunkRating : profile.layupRating;
    const preferred = dunk ? profile.dunk : profile.layup;
    if (take.approach !== approach || !eligibleBasketballFinish(take.difficulty, rating)) continue;
    const mirrored = take.hand !== 'both' && take.hand !== hand;
    const nativeAngle = take.measurements.entryAngleDegrees * (mirrored ? -1 : 1);
    const delta = Math.abs(approachAngle - nativeAngle) % 360;
    const angleError = Math.min(delta, 360 - delta);
    if (driving && angleError > 90) continue;
    // In traffic the extra sweep of an expansive gather exposes the ball. Under a close
    // contest prefer the compact hand path; choose the familiar take when both fit.
    const exposed = Math.max(0, take.measurements.gatherGripTravelM - gripRoom);
    const speedError = driving ? Math.abs(take.measurements.approachSpeedMps - speed) : 0;
    const score =
      variation(seed, salt) * 0.5 +
      (take.id === preferred ? 0.8 : 0) +
      (take.hand === hand ? 0.12 : 0) -
      exposed -
      (driving ? angleError / 90 : 0) -
      Math.min(speedError / 5, 1);
    if (score > high) {
      high = score;
      best = take;
    }
  }
  return (
    best && { variant: best.id, hand: best.hand === 'both' ? ('both' as const) : hand, instance }
  );
}

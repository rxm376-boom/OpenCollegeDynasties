import {
  MOVES,
  tackleEndsStanding,
  TACKLE_REACTIONS,
  type Move,
} from '../../../../lib/dynasty/live/football';
import type { FootballFootFrame } from '../../../../lib/dynasty/live/football-reel';
import { smooth, variant } from '../../../../lib/dynasty/live/pose-history';
import { footballPlayers } from './football-binding';
import recordedTravel from './football-tackle-travel.json';

type Tackled = keyof typeof TACKLE_REACTIONS;
type Role = Pick<FootballFootFrame, 'move' | 'id' | 'instance' | 'dir' | 'facing' | 'x' | 'z'>;
const travel: Readonly<Record<string, { release: number; path: readonly number[][] }>> =
  recordedTravel;

/** Let the authored torso finish a lunge where the worker root still trails its hands. */
export function footballContactLunge(chestGap: number, motion: 'dive' | 'side', paired: boolean) {
  // A confirmed dive can meet at full arm extension, outside standing body range.
  if (motion === 'dive') return Math.min(paired ? 0.92 : 0.25, Math.max(0, chestGap - 0.42));
  return Math.min(0.24, Math.max(0, chestGap - 0.6));
}

/** The fit follows the shared contact clock. A long grapple must not let go just
 * because it has spent several ticks in the loading pose. */
export function footballPairedContact(
  lead: Pick<Role, 'move' | 'id' | 'instance'>,
  cursor: number,
  holding: boolean,
  selectedTake?: number,
) {
  const def = MOVES[lead.move];
  const contact = def.markers?.contact;
  if (contact === undefined) return 0;
  const approach = smooth((cursor - contact + def.blendIn) / def.blendIn);
  if (holding) return approach;
  const phase = (cursor - contact) / (def.ticks - contact);
  const take = footballPlayers.binding.moves[lead.move].clips[selectedTake ?? tackleTake(lead)];
  return approach * (1 - tackleRelease(take, phase));
}

/** The defender's lunge starts at plant and carries through contact. */
export function footballDiveWindup(cursor: number) {
  const { leave, contact } = MOVES['tackle-dive'].markers!;
  return smooth((cursor - leave!) / (contact! - leave!));
}

function tackleTake(lead: Pick<Role, 'move' | 'id' | 'instance'>) {
  const takes = footballPlayers.binding.moves[lead.move].clips;
  return variant(lead.id, lead.instance, takes.length);
}

function tackleRelease(take: string, phase: number) {
  const release = travel[take].release;
  const at = Math.max(0.24, Math.min(0.78, release - 0.08));
  return smooth((phase - at) / 0.22);
}

/** Late in a fall the contact point should settle into the turf, including when
 * the recorded motion remains on its final frame for several render ticks. */
export function footballTackleLanding(move: Move, cursor: number) {
  const def = MOVES[move];
  const contact = def.markers?.contact;
  if (contact === undefined) return 0;
  return smooth(((cursor - contact) / (def.ticks - contact) - 0.55) / 0.36);
}

/** The two takes were filmed with a particular spacing through the fall. Recover the
 * change in that spacing after impact, leaving the ball carrier on the physics track. */
export function footballTackleSpacing(
  lead: Role,
  carrier: Role & { move: Tackled },
  leadContact: Pick<Role, 'x' | 'z'>,
  carrierContact: Pick<Role, 'x' | 'z' | 'facing'>,
  cursor: number,
  leadScale: number,
  carrierScale: number,
  selectedTake?: number,
) {
  const leadMove: Move = TACKLE_REACTIONS[carrier.move];
  if (lead.move !== leadMove) return;
  const def = MOVES[leadMove];
  const impact = def.markers!.contact!;
  if (cursor <= impact) return;
  const amount = Math.min(1, (cursor - impact) / (def.ticks - impact));
  const takes = footballPlayers.binding.moves[leadMove].clips;
  const take = selectedTake ?? tackleTake(lead);
  const other = footballPlayers.binding.moves[carrier.move].clips[take];
  const [leadX, leadZ] = planarTravel(takes[take], amount, lead.facing, lead.dir, leadScale);
  const [carrierX, carrierZ] = planarTravel(
    other,
    amount,
    carrier.facing,
    carrier.dir,
    carrierScale,
  );
  const angle = carrier.facing - carrierContact.facing;
  const gapX = leadContact.x - carrierContact.x;
  const gapZ = leadContact.z - carrierContact.z;
  let dx = carrier.x + gapX * Math.cos(angle) - gapZ * Math.sin(angle) + leadX - carrierX - lead.x;
  let dz = carrier.z + gapX * Math.sin(angle) + gapZ * Math.cos(angle) + leadZ - carrierZ - lead.z;
  // The worker closes the reach after the arms land. The measured fall can
  // carry the bodies apart at the end, but must not pull the defender away
  // while his arms are still on the carrier.
  const rx = lead.x - carrier.x;
  const rz = lead.z - carrier.z;
  const radius = Math.hypot(rx, rz);
  const authoredGap = Math.hypot(rx + dx, rz + dz);
  if (authoredGap > radius) {
    const release = tackleRelease(takes[take], amount);
    const scale = (radius + (authoredGap - radius) * release) / authoredGap;
    dx = (rx + dx) * scale - rx;
    dz = (rz + dz) * scale - rz;
  }
  // Two bodies may hit on the edge of the authored take's reach. Keep the correction
  // within a set of shoulder pads and ease it in over the clip's initial blend.
  const distance = Math.hypot(dx, dz);
  const limit = 0.6;
  const weight = smooth((cursor - impact) / def.blendIn);
  const fit = distance > limit ? limit / distance : 1;
  dx *= fit * weight;
  dz *= fit * weight;
  if (!tackleEndsStanding(leadMove, lead.id, lead.instance)) {
    // Some captured falls roll their hips toward one another. Once the grip
    // has released, leave enough space for padded bodies to land and rise.
    const clear = 0.72 * Math.min(leadScale, carrierScale);
    const gx = rx + dx;
    const gz = rz + dz;
    const gap = Math.hypot(gx, gz);
    if (gap < clear && radius > 0) {
      const outward = gx * rx + gz * rz > 0;
      const x = outward ? gx / gap : rx / radius;
      const z = outward ? gz / gap : rz / radius;
      const land = footballTackleLanding(leadMove, cursor);
      dx += (x * clear - gx) * land;
      dz += (z * clear - gz) * land;
    }
  }
  return [dx, dz] as const;
}

function planarTravel(take: string, amount: number, facing: number, dir: number, scale: number) {
  const path = travel[take].path;
  const at = (path.length - 1) * amount;
  const i = Math.floor(at);
  const k = at - i;
  const [fa, ra] = path[i];
  const [fb, rb] = path[Math.min(i + 1, path.length - 1)];
  const forward = (fa + (fb - fa) * k) * scale;
  const right = (ra + (rb - ra) * k) * scale * (dir < 0 ? -1 : 1);
  const cos = Math.cos(facing),
    sin = Math.sin(facing);
  return [forward * cos - right * sin, forward * sin + right * cos] as const;
}

import type { Hit } from './hoops-body';
import type { Player } from './hoops-engine';
import { HOOPS_MOVES as MOVES } from './hoops';
import * as K from './hoops-run';

type Contact = {
  readonly defender: number;
  readonly start: number;
  last: number;
  /** The greatest normal speed the contact took out of the lead participant, in m/s. */
  impact: number;
  reactedAt: number | null;
};

export type ScreenContact = Contact & { readonly kind: 'screen'; readonly screener: number };
export type DriveContact = Contact & { readonly kind: 'drive'; readonly handler: number };
export type PairedContact = ScreenContact | DriveContact;

export type DriveReaction = Readonly<{
  since: number;
  /** Court heading toward the other player when the hit stopped their approach. */
  bearing: number;
  /** This player's and his opponent's stopped closing speed, in m/s. */
  stopped: number;
  incoming: number;
}>;

export type ContactState = { active: PairedContact[] };

/** The ball and continuous body solver still own outcomes. This state belongs to the live
 *  stretch so both partners can present the same impact after a rewind. */
export const createContacts = (): ContactState => ({ active: [] });

const SCREEN_HIT = 0.8;
const SCREEN_REACTION = 2.35;
const SCREEN_PLANT_SPEED = 2;
const DRIVE_REACTION = 0.95;
const DEFENDER_ARC = 1.16;
const HANDLER_ARC = 1.93;
const SEPARATION = 0.28;
const GROUNDED_HEIGHT = 0.05;

function grounded(player: Player) {
  return !player.up && player.y <= GROUNDED_HEIGHT;
}

const actorOf = (pair: PairedContact) => (pair.kind === 'screen' ? pair.screener : pair.handler);

function clearPartner(
  player: Player | undefined,
  move: string,
  partner: number,
  at: number | null,
) {
  if (player?.move === move && player.partner === partner && player.since === at)
    player.partner = -1;
}

/** Both poses share a contact while it remains physical. Changing handlers, rolling or
 *  separating releases the pair and allows another contact after the recovery. */
export function advanceContacts(
  contacts: ContactState,
  players: readonly Player[],
  tick: number,
  possession: string | null,
  dribbler = -1,
) {
  let kept = 0;
  for (const pair of contacts.active) {
    const actor = players[actorOf(pair)],
      defender = players[pair.defender];
    if (
      actor &&
      defender &&
      actor.team === possession &&
      (pair.kind === 'screen' ? actor.move === 'set-screen' : actor.slot === dribbler) &&
      grounded(actor) &&
      grounded(defender) &&
      (pair.last === tick ||
        K.len(defender.x - actor.x, defender.z - actor.z) <=
          defender.radius + actor.radius + SEPARATION)
    ) {
      contacts.active[kept++] = pair;
    } else if (pair.kind === 'screen') {
      clearPartner(defender, 'screened-off', pair.screener, pair.reactedAt);
    } else {
      clearPartner(actor, 'absorb-bump', pair.defender, pair.reactedAt);
      clearPartner(defender, 'body-up', pair.handler, pair.reactedAt);
    }
  }
  contacts.active.length = kept;
}

function recordContact(
  contacts: ContactState,
  kind: PairedContact['kind'],
  actor: Player,
  defender: Player,
  impact: number,
  tick: number,
) {
  let pair = contacts.active.find(
    (contact) =>
      contact.kind === kind &&
      actorOf(contact) === actor.slot &&
      contact.defender === defender.slot,
  );
  const began = pair === undefined;
  if (!pair) {
    const body = { defender: defender.slot, start: tick, last: tick, impact, reactedAt: null };
    pair =
      kind === 'screen'
        ? { ...body, kind, screener: actor.slot }
        : { ...body, kind, handler: actor.slot };
    contacts.active.push(pair);
  } else {
    pair.last = tick;
    pair.impact = Math.max(pair.impact, impact);
  }
  return { began, pair };
}

/** Record an actual screen impact from the body's collision result. A square collision that
 *  takes enough of the defender's speed gives him a recovery pose. A glancing one continues
 *  on his current move. The screener keeps his planted stance in either case. */
export function screenContact(
  contacts: ContactState,
  screener: Player,
  defender: Player,
  hit: Hit,
  defenderFirst: boolean,
  tick: number,
) {
  if (
    screener.move !== 'set-screen' ||
    screener.team === defender.team ||
    hit.speed <= SCREEN_HIT ||
    !grounded(screener) ||
    !grounded(defender)
  )
    return null;

  const defenderDelta = defenderFirst ? hit.a : hit.b;
  const screenerDelta = defenderFirst ? hit.b : hit.a;
  const impact = K.len(...defenderDelta);
  const result = recordContact(contacts, 'screen', screener, defender, impact, tick);
  const { pair } = result;

  if (
    pair.reactedAt === null &&
    impact >= SCREEN_REACTION &&
    K.len(screener.vx - screenerDelta[0], screener.vz - screenerDelta[1]) <= SCREEN_PLANT_SPEED &&
    K.free(defender, MOVES) &&
    K.aligned(defender, screener, MOVES['screened-off'].align!)
  ) {
    const [, side] = K.toLocal(screener.x - defender.x, screener.z - defender.z, defender.facing);
    // The recorded reaction dips away from a hit on its right shoulder.
    const dir = side < -1e-4 ? -1 : 1;
    if (K.start(defender, MOVES, 'screened-off', tick, { partner: screener.slot, dir }))
      pair.reactedAt = tick;
  }
  return result;
}

/** A driver meeting a defender's chest braces his near shoulder. The same stopped momentum
 *  cues the defender, without changing the wall result or taking either player's controls. */
export function driveContact(
  contacts: ContactState,
  handler: Player,
  defender: Player,
  hit: Hit,
  handlerFirst: boolean,
  tick: number,
) {
  if (handler.team === defender.team || !grounded(handler) || !grounded(defender)) return;
  const impact = K.len(...(handlerFirst ? hit.a : hit.b));
  if (impact < DRIVE_REACTION) return;
  const face = K.heading(defender.x - handler.x, defender.z - handler.z),
    side = K.wrap(face - handler.facing);
  if (
    Math.abs(side) > HANDLER_ARC ||
    Math.abs(K.wrap(face + K.PI - defender.facing)) > DEFENDER_ARC
  )
    return;

  const { pair } = recordContact(contacts, 'drive', handler, defender, impact, tick);
  if (
    pair.reactedAt !== null ||
    MOVES[handler.move as keyof typeof MOVES].kind !== 'loop' ||
    MOVES[defender.move as keyof typeof MOVES].kind !== 'loop'
  )
    return;
  K.start(handler, MOVES, 'absorb-bump', tick, { partner: defender.slot, dir: side >= 0 ? 1 : -1 });
  K.start(defender, MOVES, 'body-up', tick, { partner: handler.slot });
  const defenderImpact = K.len(...(handlerFirst ? hit.b : hit.a));
  handler.driveReaction = { since: tick, bearing: face, stopped: impact, incoming: defenderImpact };
  defender.driveReaction = {
    since: tick,
    bearing: K.wrap(face + K.PI),
    stopped: defenderImpact,
    incoming: impact,
  };
  pair.reactedAt = tick;
}

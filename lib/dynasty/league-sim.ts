// One league step as a pure function, shared by the server runner (worker/league-runner.ts) and
// the browser fallback (league-worker.ts): build the world at kickoff, or apply everyone's queued
// actions and advance once.
import {
  DATA,
  activateSchools,
  activeName,
  createWorld,
  loadWorld,
  schoolFact,
  universeOf,
  validateUniverse,
  type UniverseFile,
  type World,
} from './engine';
import { leagueUniverseFile } from './universe';
import type { Sport } from './calendar';
export { compactWorld } from './save-format';
import type { LeagueAlignment } from './league-client';
import {
  leagueMap,
  leagueStep,
  restingSeats,
  slotConference,
  slotHoops,
  startLeague,
  stepLabel,
  turnKind,
  type QueuedAction,
  type TurnKind,
} from './league';

export type StepInput =
  | {
      op: 'start';
      leagueId: string;
      name: string;
      host: string;
      humans: string[];
      sports?: Sport[];
      /** Starting conference map; the standard conferences when left out. */
      alignment?: LeagueAlignment;
      /** The universe the league's creator chose; the standard universe when left out. */
      base?: UniverseFile | null;
      /** When the league was made: the world's own date, the same on every device. */
      createdAt?: number;
    }
  | { op: 'step'; world: World; actions: QueuedAction[]; humans: string[]; idle: string[] };
export type StepResult = {
  world: World;
  label: string;
  /** Which of the league's timers the next turn runs on. */
  kind: TurnKind;
  skipped: { school: string; type: string; reason: string }[];
  /** Members with nothing to decide next step; they start it ready. */
  resting?: string[];
};

/** Seats are school ids (or conference seats); the world speaks in the base's names. */
const seatName = (s: string) => (s.startsWith('conf:') ? s : activeName(s));

export function simulateStep(input: StepInput): StepResult {
  if (input.op === 'start') {
    const file = input.base ? leagueUniverseFile(validateUniverse(input.base)) : undefined;
    activateSchools([], true, file ? universeOf(file) : undefined);
    input = { ...input, host: seatName(input.host), humans: input.humans.map(seatName) };
    // A commissioner league's host seat is a conference; the world opens on its strongest school.
    // Without football a commissioner host runs a basketball conference from a football stand-in.
    const office = slotHoops(input.host),
      named = office !== undefined ? file?.conferences?.find((c) => c.id === office) : undefined,
      hoopsOffice = named ? named.short || named.name : office,
      conf = slotConference(input.host),
      map = leagueMap(input.alignment),
      eligible = map.filter((c) => c.teams.length >= 4),
      host =
        hoopsOffice !== undefined
          ? eligible[0]
          : conf
            ? eligible.find((c) => c.id === conf)
            : undefined;
    if (conf && !host) throw Error('Choose a conference to run.');
    // Without football the host seat may be any Division I basketball school; the world keeps an
    // FBS stand-in as its football user.
    const hoopsOnly = !!input.sports?.length && !input.sports.includes('football') && !host,
      user = host
        ? host.teams[0]
        : hoopsOnly && !schoolFact(input.host)
          ? DATA.schools[0].name
          : input.host;
    const world = startLeague(
      createWorld({
        name: input.name,
        user,
        ...(hoopsOnly ? { hoopsSchool: input.host } : {}),
        seed: input.leagueId,
        alignment: map,
        ...(host ? { commissioner: host.id } : {}),
        ...(hoopsOffice !== undefined ? { hoopsConference: hoopsOffice } : {}),
        ...(input.sports && input.sports.join() !== 'football' ? { sports: input.sports } : {}),
        ...(file ? { universe: file } : {}),
      }),
      input.leagueId,
      input.humans,
    );
    // Same id and date on every device, so members can check the start like any turn.
    world.id = 'd-' + input.leagueId;
    world.createdAt = input.createdAt ?? 0;
    if (world.lineage) world.lineage.created = world.createdAt;
    return { world, label: stepLabel(world), kind: turnKind(world), skipped: [] };
  }
  const loaded = loadWorld(input.world),
    { world, skipped } = leagueStep(
      loaded,
      input.actions.map((a) => ({ ...a, school: seatName(a.school) })),
      input.humans.map(seatName),
      input.idle.map(seatName),
    );
  return {
    world,
    label: stepLabel(world),
    kind: turnKind(world),
    skipped,
    resting: restingSeats(world),
  };
}

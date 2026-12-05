import { activeName, loadWorld, versusStart, type World, type Action } from './engine';
import { previewMemberQueue, viewAct, type QueuedAction } from './league';
import { simulateStep, type StepInput } from './league-sim';
import { fingerprint, worldText } from './league-check';
import { expandWorld } from './save-format';
type Message =
  | {
      id: number;
      op: 'view';
      world: World;
      school: string;
      actions: QueuedAction[];
      members: string[];
    }
  | { id: number; op: 'act'; world: World; action: Action }
  // an online game between two members, built from the shared world both devices start from
  | {
      id: number;
      op: 'versus';
      world: World;
      school: string;
      game: Parameters<typeof versusStart>[2];
    }
  // re-plays a turn another member's device played and compares the world it shared
  | { id: number; op: 'check'; input: StepInput; expected: string }
  | ({ id: number } & StepInput);
self.onmessage = async (e: MessageEvent<Message>) => {
  const m = e.data;
  try {
    if (m.op === 'view') {
      // Seats are school ids; the world speaks in its universe's names.
      const world = loadWorld(m.world);
      const name = (seat: string) => (seat.startsWith('conf:') ? seat : activeName(seat));
      const result = previewMemberQueue(
        world,
        name(m.school),
        m.actions.map(({ school, action }) => ({ school: name(school), action })),
        m.members.map(name),
      );
      self.postMessage({ id: m.id, ...result });
    } else if (m.op === 'act') self.postMessage({ id: m.id, world: viewAct(m.world, m.action) });
    else if (m.op === 'versus') {
      const start = versusStart(loadWorld(m.world), activeName(m.school), m.game);
      self.postMessage({ id: m.id, start });
    } else if (m.op === 'check') {
      const text = worldText(simulateStep(m.input).world),
        fp = await fingerprint(text),
        match = fp === m.expected;
      // a world that didn't match goes to the league, which takes it if another device agrees
      self.postMessage({ id: m.id, fp, match, ...(match ? {} : { text }) });
    }
    // A member's device plays the league's due turn; `text` is the world as it is shared. The
    // world it keeps is read back from that text, exactly like everyone else's copy, so its next
    // turn starts from the same world the checkers have.
    else {
      const result = simulateStep(m),
        text = worldText(result.world);
      self.postMessage({ id: m.id, ...result, world: expandWorld(JSON.parse(text)), text });
    }
  } catch (error) {
    self.postMessage({
      id: m.id,
      error: error instanceof Error ? error.message : 'League simulation failed.',
    });
  }
};

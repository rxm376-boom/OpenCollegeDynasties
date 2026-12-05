// A football game two people play online (versus.ts): the stops between snaps and the snaps
// themselves, on one LiveFootballGame both devices keep the same.
//
// - **Ready.** Both people say they are in (or their time runs out) before the toss.
// - **The toss.** The visitors call it; the winner receives, kicks, or defers and picks a goal.
// - **The calls.** Both people on the field call at once, sealed, so neither sees the other's
//   call; either may instead call a timeout, which ends the stop at once and comes with a new one.
//   A defense called for the wrong kind of snap (a regular defense against a punt, a return team
//   against a play) lines up its staff's call for what came out instead, as a sideline would.
// - **The snap** plays through rollback with both people's inputs.
// - **A flag** whose choice belongs to a person's school waits on that person.
// - **Overtime.** Before the first period the visitors call the toss; each period the side with
//   the choice (the winner in the odd periods, the loser in the even ones) takes offense or
//   defense first.
// Everything ends up in the game's record (football-game.ts GameRecord), the same on both
// devices, which is what the season or the league keeps.
import * as FB from '../football';
import type { Input } from './core';
import type { Sim } from './netplay';
import type { Flow, Next, Stop } from './versus';
import {
  LiveFootballGame,
  callFits,
  defenseMayCall,
  replaying,
  staffAccepts,
  validRecord,
  type GameRecord,
} from './football-game';
import type { Frame, LiveEvent } from './football';

/** Seconds a person has for each stop. */
export const SECONDS = { ready: 90, toss: 30, pick: 20, call: 30, half: 60, flag: 15 } as const;

export type CallPart = { call: string } | { timeout: true };
export type TossPart = { heads: boolean };
export type PickPart = { pick: 'receive' | 'kick' | 'defer'; left?: boolean };
export type OtPickPart = { pick: 'offense' | 'defense' };
export type FlagPart = { accept: boolean };

/** A versus game's record: the game's own, and whether both were in (the ready stop). */
export type VersusRecord = { game: GameRecord; ready: boolean; heads?: boolean; otHeads?: boolean };

export class FootballFlow implements Flow {
  readonly g: LiveFootballGame;
  private ready = false;
  /** The toss's call, once the visitors have made it. */
  private heads: boolean | null = null;
  /** The overtime toss's call, once the visitors have made it, till the choice is in. */
  private otHeads: boolean | null = null;
  /** The next call comes out of halftime. */
  private half = false;
  /** People who left while a snap was under way: their staff takes over once it's done. */
  private leaving: string[] = [];
  readonly sim: Sim<Frame, LiveEvent>;

  constructor(
    m: FB.Match,
    people: string[],
    numberOf: (id: string) => number,
    quarterSeconds?: 300 | 900,
  ) {
    this.g = new LiveFootballGame(m, people, numberOf, quarterSeconds);
    const g = this.g;
    this.sim = {
      get tick() {
        return g.engine.now.tick;
      },
      get done() {
        return !!g.engine.result;
      },
      get now() {
        return g.engine.now;
      },
      get events() {
        return g.engine.events;
      },
      step: (inputs: Input[]) => void g.step(inputs),
      save: () => g.saveSnap(),
      restore: (s: unknown) => g.restoreSnap(s),
    };
  }
  /** The flow for a record sent by the other device, played again to where it stands. */
  static from(m: FB.Match, people: string[], numberOf: (id: string) => number, rec: unknown) {
    const r = rec as VersusRecord;
    if (!r || typeof r !== 'object' || !validRecord(r.game)) throw Error('Not a game record.');
    const f = new FootballFlow(
      m,
      people,
      numberOf,
      r.game.quarterSeconds ?? FB.NCAA_QUARTER_SECONDS,
    );
    f.g.drive(replaying(f.g, r.game));
    f.ready = !!r.ready;
    if (typeof r.heads === 'boolean' && !r.game.toss) f.heads = r.heads;
    if (typeof r.otHeads === 'boolean' && f.g.otPending) f.otHeads = r.otHeads;
    return f;
  }

  get people() {
    return this.g.people;
  }
  get m() {
    return this.g.m;
  }

  next(): Next {
    const g = this.g,
      m = g.m;
    if (!this.ready)
      return {
        stop: { kind: 'ready', needs: [...g.people], sealed: false, seconds: SECONDS.ready },
      };
    if (!g.record.toss && !g.snaps.length) {
      const caller = g.tossCaller;
      if (caller && this.heads === null)
        return { stop: { kind: 'toss', needs: [caller], sealed: false, seconds: SECONDS.toss } };
      const heads = this.heads ?? true,
        picker = g.tossPicker(heads);
      if (picker)
        return {
          stop: {
            kind: 'pick',
            needs: [picker],
            sealed: false,
            seconds: SECONDS.pick,
            info: { heads, won: g.tossWon(heads) },
          },
        };
      if (caller) g.toss({ heads });
    }
    for (;;) {
      if (!g.snap && this.leaving.length) for (const s of this.leaving.splice(0)) g.leave(s);
      if (g.snap) {
        if (!g.engine.result) return { stretch: this.sim, people: g.snap.setup.people };
        const flag = g.flag;
        if (flag && flag.choice)
          return {
            stop: {
              kind: 'flag',
              needs: [flag.choice],
              sealed: false,
              seconds: SECONDS.flag,
              info: { foul: flag.foul, on: flag.on },
            },
          };
        g.finish();
        continue;
      }
      const quarter = m.quarter;
      if (g.endPeriod()) {
        // the first call of the second half comes out of halftime: more time for it
        if (quarter === 2) this.half = true;
        continue;
      }
      if (m.phase === 'final') return { over: true };
      if (g.otPending) {
        const caller = g.otCaller;
        if (caller && this.otHeads === null)
          return {
            stop: { kind: 'ot-toss', needs: [caller], sealed: false, seconds: SECONDS.toss },
          };
        const heads = this.otHeads ?? undefined,
          picker = g.otPicker(heads);
        if (picker)
          return {
            stop: {
              kind: 'ot-pick',
              needs: [picker],
              sealed: false,
              seconds: SECONDS.pick,
            },
          };
        g.overtime({ heads });
        this.otHeads = null;
        continue;
      }
      g.prepare();
      const on = g.peopleOn();
      // nobody left playing: the staffs finish it
      if (!on.length) {
        g.sim('end');
        continue;
      }
      return {
        stop: {
          kind: 'call',
          needs: on,
          sealed: true,
          seconds: this.half ? SECONDS.half : SECONDS.call,
          info: { offense: g.sides().offense },
        },
      };
    }
  }

  resolve(stop: Stop, parts: Record<string, unknown>) {
    const g = this.g;
    switch (stop.kind) {
      case 'ready':
        this.ready = true;
        return;
      case 'toss':
        this.heads = (parts[stop.needs[0]] as TossPart).heads;
        return;
      case 'pick': {
        const p = parts[stop.needs[0]] as PickPart;
        g.toss({
          heads: this.heads ?? true,
          pick: p.pick,
          ...(p.pick === 'defer' ? { left: !!p.left } : {}),
        });
        return;
      }
      case 'flag':
        g.finish((parts[stop.needs[0]] as FlagPart).accept);
        return;
      case 'ot-toss':
        this.otHeads = (parts[stop.needs[0]] as TossPart).heads;
        return;
      case 'ot-pick':
        g.overtime({
          ...(this.otHeads !== null ? { heads: this.otHeads } : {}),
          pick: (parts[stop.needs[0]] as OtPickPart).pick,
        });
        this.otHeads = null;
        return;
      case 'call': {
        this.half = false;
        // a timeout: the home team's first if both called one; the snap's calls go
        const timeout = [g.m.home, g.m.away].find(
          (s) => stop.needs.includes(s) && 'timeout' in (parts[s] as CallPart),
        );
        if (timeout) {
          g.timeout(timeout);
          return;
        }
        const { offense, defense } = g.sides(),
          calls: Record<string, string> = {};
        for (const s of stop.needs) calls[s] = (parts[s] as { call: string }).call;
        // a defense lined up for the wrong kind of snap takes its staff's call for what came out
        if (calls[defense] !== undefined) {
          const facing = calls[offense] ?? g.staffOffense();
          if (!callFits(g.m, false, calls[defense], facing))
            calls[defense] = g.staffDefense(facing);
        }
        g.play(calls);
        return;
      }
    }
  }

  fallback(stop: Stop, school: string): unknown {
    const g = this.g;
    switch (stop.kind) {
      case 'toss':
        return { heads: true } satisfies TossPart;
      case 'pick':
        return { pick: 'receive' } satisfies PickPart;
      case 'ot-toss':
        return { heads: true } satisfies TossPart;
      case 'ot-pick':
        return { pick: 'defense' } satisfies OtPickPart;
      case 'flag': {
        const r = g.engine.result!,
          pen = r.penalty!;
        return { accept: staffAccepts(g.m, school, r.event, pen.accept) } satisfies FlagPart;
      }
      case 'call': {
        const { offense } = g.sides(),
          o = g.staffOffense();
        // a staff calling blind on defense reads the situation as its own offense would
        return { call: school === offense ? o : g.staffDefense(o) } satisfies CallPart;
      }
    }
    return {};
  }

  valid(stop: Stop, school: string, part: unknown): boolean {
    if (!part || typeof part !== 'object') return stop.kind === 'ready';
    const p = part as Record<string, unknown>,
      g = this.g;
    switch (stop.kind) {
      case 'ready':
        return true;
      case 'toss':
        return typeof p.heads === 'boolean';
      case 'pick':
        return (
          ['receive', 'kick', 'defer'].includes(p.pick as string) &&
          (p.left === undefined || typeof p.left === 'boolean')
        );
      case 'flag':
        return typeof p.accept === 'boolean';
      case 'ot-toss':
        return typeof p.heads === 'boolean';
      case 'ot-pick':
        return p.pick === 'offense' || p.pick === 'defense';
      case 'call': {
        if (p.timeout === true) return g.canTimeout(school);
        if (typeof p.call !== 'string') return false;
        const { offense } = g.sides();
        if (school === offense) return callFits(g.m, true, p.call);
        // any call a defense could make before it sees the offense: it lines up against whatever
        // comes out (resolve)
        return defenseMayCall(g.m, p.call);
      }
    }
    return false;
  }

  forces(stop: Stop, part: unknown) {
    return stop.kind === 'call' && !!part && (part as { timeout?: unknown }).timeout === true;
  }

  ended(inputs: Record<string, Input[]>) {
    // the snap's inputs are in the game already, tick by tick as played (the last rewind's)
    void inputs;
  }

  leave(school: string) {
    if (this.g.snap) this.leaving.push(school);
    else this.g.leave(school);
  }

  /** The game so far, or null in the middle of a snap's flag (sent at the next call instead). */
  record(): VersusRecord | null {
    if (this.g.snap) return null;
    return {
      game: { ...this.g.record, steps: [...this.g.record.steps] },
      ready: this.ready,
      // the call stands on its own only until the toss is in the game (it is part of it after)
      ...(this.heads !== null && !this.g.record.toss ? { heads: this.heads } : {}),
      ...(this.otHeads !== null ? { otHeads: this.otHeads } : {}),
    };
  }
}

'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { World, Action } from '../../lib/dynasty/engine';
import type { TurnKind } from '../../lib/dynasty/league';
import type { versusStart as versusStartOf } from '../../lib/dynasty/engine';
import type { Start } from '../../lib/dynasty/live/online';
import type { StepInput } from '../../lib/dynasty/league-sim';
import { checksTurn, fingerprint } from '../../lib/dynasty/league-check';
import { settleChange } from '../../lib/dynasty/league-race';
import * as Net from '../../lib/dynasty/league-client';
import * as T from '../../lib/dynasty/telemetry';
import * as Universes from './universes';
import LeagueWorker from '../../lib/dynasty/league-worker?worker';

export type LeagueSession = ReturnType<typeof useLeague>;
const worldKey = (revision: number, fix: number) => revision + '.' + fix;
type Reply = {
  world: World;
  failed?: number;
  label?: string;
  kind?: TurnKind;
  /** The world as it is shared, after this device played a turn. */
  text?: string;
  skipped?: unknown[];
  resting?: string[];
};

/**
 * One member's connection to an online league: follows the lobby and turn timer and keeps the
 * member's view of the shared world (with their own queued changes applied). Members' devices
 * play the league's turns: when a turn is due, the member whose ready-up completed it (or the
 * commissioner, when the timer ran out) plays it here and shares the next world; anyone else
 * steps in after a few seconds. Some members' devices then re-play the turn in the background
 * and report a world that doesn't match.
 */

/**
 * The league universe for the league's start: this device's copy, or one copied from a member's
 * device within a minute.
 */
async function leagueUniverse(id: string, key: string) {
  const stop = new AbortController(),
    timer = setTimeout(() => stop.abort(), 60000);
  try {
    return await Promise.race([
      Universes.sharedUniverse({ league: id }, key, undefined, stop.signal),
      new Promise<never>((_, reject) =>
        stop.signal.addEventListener('abort', () =>
          reject(
            Error(
              'This device doesn’t have the league’s universe yet. Open the lobby while a member who has it is online.',
            ),
          ),
        ),
      ),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function useLeague(id: string, code?: string) {
  const [state, setState] = useState<Net.LeagueState | null>(null),
    [view, setView] = useState<World | null>(null),
    [error, setError] = useState(''),
    [working, setWorking] = useState(''),
    [offset, setOffset] = useState(0),
    // the shared world on screen, as `revision.fix` (see `worldKey`)
    [shown, setShown] = useState('');
  const worker = useRef<Worker | null>(null),
    pending = useRef(
      new Map<number, { resolve: (r: Reply) => void; reject: (e: Error) => void }>(),
    ),
    seq = useRef(0),
    canonical = useRef<{ revision: number; fix: number; world: World; text?: string } | null>(null),
    // the shared world before the latest turn, which checks re-play the turn from
    before = useRef<{ revision: number; fix: number; world: World } | null>(null),
    viewKey = useRef(''),
    scheduleRevision = useRef(0),
    seatRoster = useRef(''),
    localEdit = useRef(0),
    // the newest view, so a change that raced the next step can be redone on it
    viewRef = useRef<World | null>(null),
    stateRef = useRef<Net.LeagueState | null>(null),
    loading = useRef(false),
    stepping = useRef(false),
    failedAt = useRef(0),
    dueSince = useRef(0),
    readiedAt = useRef(0),
    readying = useRef(false),
    offsetRef = useRef(0),
    checking = useRef(false),
    checked = useRef(new Set<string>());

  useEffect(() => {
    const w = new LeagueWorker();
    worker.current = w;
    w.onmessage = (e) => {
      const p = pending.current.get(e.data.id);
      if (!p) return;
      pending.current.delete(e.data.id);
      if (e.data.error) p.reject(Error(e.data.error));
      else p.resolve(e.data);
    };
    w.onerror = () => {
      for (const p of pending.current.values()) p.reject(Error('The league stopped advancing.'));
      pending.current.clear();
    };
    return () => w.terminate();
  }, []);
  const call = useCallback(
    (message: Record<string, unknown>) =>
      new Promise<Reply>((resolve, reject) => {
        const n = ++seq.current;
        pending.current.set(n, { resolve, reject });
        worker.current!.postMessage({ ...message, id: n });
      }),
    [],
  );

  /**
   * Re-plays the latest turn in the background, on its own worker so this member's screens stay
   * quick, and reports the result. About two members check each turn, never the member who played
   * it; when one doesn't match, the league asks the others for a tiebreak (`recheck`). If re-plays
   * agree on a different world the league quietly swaps it in, and this page reloads it.
   */
  const checkTurn = useCallback(
    (s: Net.LeagueState) => {
      const me = s.me,
        c = canonical.current,
        key = worldKey(s.league.revision, s.league.worldFix);
      if (checking.current || !me || !c || worldKey(c.revision, c.fix) !== key) return;
      if (checked.current.has(key)) return;
      if (!s.league.recheck && !checksTurn(me.school, c.revision, s.members.length - 1)) return;
      checked.current.add(key);
      checking.current = true;
      (async () => {
        const turn = await Net.turnRecord(id);
        // A two-member league has no third device: the member who played the turn re-plays it
        // to settle a disagreement (the league only takes it if it lands on the other world).
        if (turn.revision !== c.revision) return;
        if (turn.by === me.coach && !(s.league.recheck && s.members.length === 2)) {
          // asked again if the other member's re-play disagrees
          if (s.members.length === 2) checked.current.delete(key);
          return;
        }
        // the start is checked from this device's own copy of the league universe
        const base =
          turn.input.op === 'start' && turn.input.base
            ? await Universes.universeByKey(turn.input.base)
            : null;
        if (turn.input.op === 'start' && turn.input.base && !base) return;
        const prior = before.current,
          input: StepInput =
            turn.input.op === 'start'
              ? { ...turn.input, base }
              : {
                  ...turn.input,
                  world:
                    prior?.revision === c.revision - 1 && prior.fix === turn.fix
                      ? prior.world
                      : (await Net.readWorld(id, true)).world,
                },
          expected = await fingerprint(c.text ?? (await Net.readWorld(id)).text);
        const w = new LeagueWorker();
        try {
          const r = await new Promise<{ fp: string; match: boolean; text?: string }>(
            (resolve, reject) => {
              w.onmessage = (e) => (e.data.error ? reject(Error(e.data.error)) : resolve(e.data));
              w.onerror = () => reject(Error('The check stopped.'));
              w.postMessage({ id: 0, op: 'check', input, expected });
            },
          );
          const { outcome } = await Net.reportCheck(id, { revision: c.revision, fix: c.fix, ...r });
          // re-plays that disagree with each other are a game bug: the turn stands, and we fix it
          if (outcome === 'split') T.track('league_check_split', s.league.stepLabel || '');
        } finally {
          w.terminate();
        }
      })()
        // A check that can't finish (the league moved on, the page closed) is simply skipped.
        .catch(() => {})
        .finally(() => {
          checking.current = false;
        });
    },
    [id],
  );

  /** Downloads the shared world when it changed and rebuilds this member's view. */
  const refreshWorld = useCallback(
    async (s: Net.LeagueState) => {
      if (!s.me || s.league.status !== 'active' || loading.current) return;
      loading.current = true;
      const edits = localEdit.current;
      try {
        const c0 = canonical.current;
        if (c0?.revision !== s.league.revision || c0.fix !== s.league.worldFix) {
          const fresh = await Net.readWorld(id);
          // a new turn: the world it was played from is what checks start from
          if (c0 && c0.revision !== fresh.revision) before.current = c0;
          canonical.current = fresh;
        }
        const c = canonical.current!,
          mine = await Net.queuedActions(id, c.revision);
        const r = await call({
          op: 'view',
          world: c.world,
          school: s.me.school,
          actions: mine.items,
          members: s.members.map((m) => m.school),
        });
        if (edits !== localEdit.current) return;
        scheduleRevision.current = s.league.lastScheduleAction ?? 0;
        seatRoster.current = JSON.stringify(s.members.map((m) => m.school));
        viewKey.current = worldKey(c.revision, c.fix);
        setShown(viewKey.current);
        viewRef.current = r.world;
        setView(r.world);
      } finally {
        loading.current = false;
      }
    },
    [id, call],
  );

  /** Runs the due step (or the league's start) here, under a short server lease. */
  const runStep = useCallback(
    async (s: Net.LeagueState, force = false) => {
      if (stepping.current || !s.me) return;
      stepping.current = true;
      let claimed = false;
      try {
        const claim = await Net.claimStep(id, s.league.revision, force);
        claimed = true;
        let input: StepInput;
        if (claim.input.op === 'start') {
          setWorking('Building the league universe…');
          input = {
            ...claim.input,
            base: claim.input.base ? await leagueUniverse(id, claim.input.base) : null,
          };
        } else {
          setWorking('Playing ' + (s.league.stepLabel || 'the next turn') + ' for everyone…');
          const c = canonical.current;
          if (c?.revision !== claim.revision || c.fix !== claim.fix)
            canonical.current = await Net.readWorld(id);
          input = { ...claim.input, world: canonical.current!.world };
        }
        const started = performance.now(),
          reply = await call(input);
        T.track('league_step_ms', reply.label || '', performance.now() - started);
        setWorking('Sharing the results…');
        const saved = await Net.writeWorld(id, claim.revision, reply.text!, {
          stepLabel: reply.label || '',
          kind: reply.kind ?? 'games',
          resting: reply.resting,
          // the league browser lists the sports; members can vote to change them
          sports: (reply.world.sports?.length ? reply.world.sports : ['football']).join(','),
        });
        before.current = canonical.current;
        canonical.current = { revision: saved.revision, fix: 0, world: reply.world };
        claimed = false;
        // Every queued change is now in the shared world, so this member's view is fresh.
        const mine = await call({
          op: 'view',
          world: reply.world,
          school: s.me.school,
          actions: [],
          members: s.members.map((m) => m.school),
        });
        scheduleRevision.current = 0;
        seatRoster.current = JSON.stringify(s.members.map((m) => m.school));
        viewKey.current = worldKey(saved.revision, 0);
        setShown(viewKey.current);
        viewRef.current = mine.world;
        setView(mine.world);
      } catch (e) {
        if ((e as { status?: number }).status !== 409) {
          failedAt.current = Date.now();
          setError((e as Error).message);
          T.track('league_step_error', (e as Error).message);
        }
      } finally {
        if (claimed) await Net.releaseStep(id).catch(() => {});
        stepping.current = false;
        setWorking('');
      }
    },
    [id, call],
  );

  const poll = useCallback(async () => {
    try {
      const sent = Date.now(),
        s = await Net.leagueState(id, code);
      offsetRef.current = s.now - (sent + Date.now()) / 2;
      setOffset(offsetRef.current);
      stateRef.current = s;
      setState(s);
      if (!s.me) return;
      if (
        s.league.status === 'active' &&
        (viewKey.current !== worldKey(s.league.revision, s.league.worldFix) ||
          scheduleRevision.current !== (s.league.lastScheduleAction ?? 0) ||
          seatRoster.current !== JSON.stringify(s.members.map((m) => m.school)))
      )
        await refreshWorld(s);
      if (s.league.status === 'active') checkTurn(s);
      if (!s.due || s.league.advancing || Date.now() - failedAt.current < 60000) {
        dueSince.current = 0;
        return;
      }
      // The member whose ready-up completed the turn plays it at once; when the timer ran out,
      // the commissioner does. Anyone else steps in if nobody has within a few seconds.
      dueSince.current ||= Date.now();
      const commissionerOnline = s.members.some((m) => m.commissioner && m.online);
      if (
        Date.now() - readiedAt.current < 15000 ||
        s.league.commissioner ||
        !commissionerOnline ||
        Date.now() - dueSince.current > 8000
      )
        await runStep(s);
    } catch (e) {
      // A 409 while the league fast-forwards only means a newer step landed; the next poll
      // loads it, so it isn't shown as a failed action.
      if ((e as { status?: number }).status !== 409) setError((e as Error).message);
    }
  }, [id, code, refreshWorld, runStep, checkTurn]);

  useEffect(() => {
    let alive = true,
      live = false,
      running = false,
      again = false,
      timer: ReturnType<typeof setTimeout>;
    // One poll at a time: a change announced mid-poll runs one more afterwards. Without this,
    // every announcement started another polling chain, and a tab left open for hours kept
    // adding chains until it was polling nonstop.
    const loop = async () => {
      clearTimeout(timer);
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        do {
          again = false;
          await poll();
        } while (again && alive);
      } finally {
        running = false;
      }
      // With the live connection open the server says when anything changes; the slow poll is
      // only a backup. A due turn is looked at again in a few seconds (someone may need to step
      // in), and a running timer right after it ends.
      if (!alive) return;
      const s = stateRef.current,
        until = s?.league.deadline ? s.league.deadline - (Date.now() + offsetRef.current) : 0;
      let wait = live ? 30000 : document.hidden ? 15000 : 4000;
      if (s?.due && !s.league.advancing) wait = Math.min(wait, 3000);
      else if (until > 0) wait = Math.min(wait, until + 1000);
      timer = setTimeout(loop, wait);
    };
    loop();
    const stop = Net.liveLeague(
      id,
      () => {
        window.dispatchEvent(new CustomEvent('league-changed', { detail: id }));
        loop();
      },
      (open) => (live = open),
    );
    return () => {
      alive = false;
      stop();
      clearTimeout(timer);
    };
  }, [id, poll]);

  /** Applies a change to this member's school now and queues it for the next step. */
  const perform = useCallback(
    async (action: Action): Promise<World> => {
      const incomingAtStart = scheduleRevision.current;
      const result = await settleChange<World>({
        current: () => {
          const s = stateRef.current,
            v = viewRef.current ?? view;
          return s?.me && v && canonical.current
            ? { view: v, revision: canonical.current.revision, advancing: s.league.advancing }
            : null;
        },
        act: async (current) => {
          const r = await call({ op: 'act', world: current, action });
          return r.world;
        },
        queue: async (revision) => {
          await Net.queueAction(id, revision, action);
        },
        refresh: poll,
      });
      if (scheduleRevision.current !== incomingAtStart) scheduleRevision.current = -1;
      localEdit.current++;
      viewRef.current = result.view;
      setView(viewRef.current);
      if (result.queued) {
        const now = stateRef.current!;
        setState({ ...now, me: { ...now.me!, pending: now.me!.pending + 1 } });
      }
      return viewRef.current;
    },
    [id, view, call, poll],
  );
  /** Submits this step (`wanted` true) or takes it back (false), as the member asked: never a
   * flip of whatever the page last heard, so a second tap or a late refresh can't undo a
   * submission. Returns false when nothing changed. */
  const toggleReady = useCallback(
    async (wanted: boolean) => {
      const s = stateRef.current;
      if (!s?.me || readying.current) return false;
      const value = Net.readyRequest(s.me.ready, wanted);
      if (value === null) return false;
      // Submitting needs this step's results on screen first.
      if (
        s.league.status === 'active' &&
        viewKey.current !== worldKey(s.league.revision, s.league.worldFix)
      )
        return false;
      readying.current = true;
      try {
        if (value) readiedAt.current = Date.now();
        await Net.setReady(id, s.league.revision, value);
      } catch (e) {
        // A 409 means the league already advanced: the new step loads and starts fresh, which
        // is not an error the member needs to see.
        if ((e as { status?: number }).status !== 409) setError((e as Error).message);
        await poll();
        return false;
      } finally {
        readying.current = false;
      }
      await poll();
      return true;
    },
    [id, poll],
  );
  /** An online game's start against another member, built from the shared world both devices
   *  start from (the league's step plays it again from the same world). */
  const versusStart = useCallback(
    async (game: Parameters<typeof versusStartOf>[2], school: string) => {
      const c = canonical.current;
      if (!c) throw Error('The league is still loading.');
      const r = (await call({ op: 'versus', world: c.world, school, game })) as unknown as {
        start: Start;
      };
      return r.start;
    },
    [call],
  );
  /** Rebuilds this member's view from the shared world and their queued changes. */
  const rebuildView = useCallback(async () => {
    const s = stateRef.current;
    if (s) await refreshWorld(s);
  }, [refreshWorld]);
  const forceStep = useCallback(async () => {
    const s = stateRef.current;
    if (s) await runStep(s, true);
    await poll();
  }, [runStep, poll]);

  return {
    id,
    state,
    view,
    error,
    clearError: () => setError(''),
    working:
      working ||
      (state?.league.advancing && !state.league.advancingByMe
        ? state.league.status === 'open'
          ? 'Building the league universe…'
          : 'Playing ' + (state.league.stepLabel || 'the next turn') + '…'
        : ''),
    syncing:
      state?.league.status === 'active' &&
      shown !== worldKey(state.league.revision, state.league.worldFix),
    /** Server clock minus this device's, for countdowns (see `Countdown` in leagues.tsx). */
    offset,
    perform,
    toggleReady,
    forceStep,
    refresh: poll,
    versusStart,
    rebuildView,
  };
}

'use client';

import { externalGame } from '../../lib/public-config';
import { SportName } from './sport-icon';
import { SchoolLogo } from './school-logo';
import { SchoolHistory, PlayerStatistics, GameStatistics } from './history';
import { ProgramHistory } from './heritage';
import { ProfileHero, ProfileMark } from './player-profile';
import PlayerEditor from './player-editor';
import { RosterPortrait } from './portrait';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Building2,
  CalendarDays,
  Flag,
  Globe2,
  Home,
  MessageSquare,
  Plus,
  Settings2,
  Shield,
  Star,
  Users,
  Volume2,
  Trash2,
  HandCoins,
  Landmark,
  Scale,
  Share2,
  UserRound,
  Wand2,
  Settings,
} from 'lucide-react';
import { phaseTitle } from '../../lib/dynasty/divisions';
import * as E from '../../lib/dynasty/engine';
import * as STOP from '../../lib/dynasty/stops';
import RecruitingPage from './recruiting';
import { PlayerIdentity } from './management-hub';
import { useRemembered } from './use-remembered';
import TeamDesk, { RosterTable } from './team';
import { showContext } from '../../lib/dynasty/postseason';
import type { GameRecord } from '../../lib/dynasty/live/football-game';
import { PlayerSchemeFit } from './game-plan';
import Setup from './setup';

import Checkpoints from './checkpoints';

import { useGameSound, SoundSettings, SigningReview } from './experience';
import * as Store from '../../lib/dynasty/store';
import * as T from '../../lib/dynasty/telemetry';
import { ArchiveContext, type Archive } from './archive';

import './dynasty.css';
import { ConfirmHost, Notice, NoticeCard, Sheet, askConfirm } from './overlay';
import { BracketStageHost } from './bracket-stage';
import './theme.css';
import './quick-game.css';
import { GameMenu, DynastyName, SoundValue, type MenuGroup } from './game-menu';
import DynastyWorker from '../../lib/dynasty/worker?worker';
import { useLiveFullscreen } from './live/live-viewport';
// a game played live brings the 3D field and its engine: loaded only when one starts
const LiveFootball = lazy(() => import('./live/live-football'));
const OnlineMatch = lazy(() => import('./live/online-match'));
import type { OnlinePlay } from './live/online-match';
import type { HSport } from '../../lib/dynasty/hoops/types';
import type { LiveGame as HoopsLiveGame } from '../../lib/dynasty/hoops/live';
import type { Pos as HoopsPos } from '../../lib/dynasty/hoops/types';
import type { LeagueSession } from './use-league';
import { DepartmentPage } from './department';
import { LeagueBar, LeagueBoard, LeagueMembersDialog, submitStatus } from './leagues';
import { commissionerIdentity } from '../../lib/dynasty/alignment';
import { ConferenceLogo } from './alignment-board';
import { CommissionerOffice, MembersPage, ConferencePage } from './commissioner';
import { SupportPage } from './support';
import CalendarPage, { SportSwitch } from './calendar';
import {
  HoopsHome,
  HoopsTeam,
  HoopsRecruiting,
  HoopsSeason,
  RosterTable as HoopsRosterTable,
} from './hoops/pages';
import * as HV from '../../lib/dynasty/hoops/view';
import { OpenSchool } from './hoops/common';

import { HoopsOffice } from './hoops/office';
import * as HO from '../../lib/dynasty/hoops';
import * as HRC from '../../lib/dynasty/hoops/recruiting';
import * as CAL from '../../lib/dynasty/calendar';
import * as MO from '../../lib/dynasty/moments';
import { newSignings } from '../../lib/dynasty/hoops/moments';
import {
  Showcase,
  LoadingStage,
  Welcome,
  schoolStyle,
  conferenceStyle,
  type Show,
} from './showcase';
import TitleStadium from './title-stadium';
import { FrameContext, ResourceStrip, type Resource } from './page-frame';

import { Score, Facts, iconSize, type View, type Modal } from './app-parts';
import { contractLabel } from './dense-table';
import { HomePage } from './home-page';
import QuickGame, { quickInvite, type QuickInput } from './quick-game';
import {
  MenuTile,
  SettingsMenuScreen,
  MenuTileGrid,
  SubmenuOverlay,
  type SettingsPage,
} from './menu-tile';
import { SignInContent, type CredentialsMode } from '../account/sign-in';
import { FriendsPanel, InviteBanner } from './friends';
import * as Net from '../../lib/dynasty/league-client';
import { UniverseLibrary } from './universe-picker';
import { SchoolPage } from './school-page';
import { WorldPage } from './world-page';
import { TabPanels, Readout, ReadoutRow, Change, Section } from './ui';
function isPlayerEdit(action: E.Action) {
  return ['editPlayer', 'editRecruit', 'hoopsEditPlayer', 'hoopsEditRecruit'].includes(action.type);
}
const SHOWCASE_ACTIONS = new Set(['advance', 'simulateRound', 'simulateBowls', 'simulateTo']);
/** The sims that play on toward a target and stop early for a decision on the way. */
const SIM_TO = new Set(['simulateRound', 'simulateBowls', 'simulateTo']);
// Between milestones (a new phase or season), changes upload once play pauses for a minute or the
// page is hidden, instead of after every week: a late save is several megabytes.
const UPLOAD_SETTLE_MS = 60000,
  SIM_ACTIONS = new Set(['advance', 'simulateRound', 'simulateTo', 'rules', 'alignment']);
const NAV = [
  ['home', 'Home', Home],
  ['calendar', 'Calendar', CalendarDays],
  ['team', 'Team', Users],
  ['recruiting', 'Recruiting', Star],
  ['school', 'School', Building2],
  ['world', 'World', Globe2],
] as const;
/** Commissioner mode runs a conference: the league office replaces the school's home. */
const OFFICE_NAV = [
  ['home', 'Office', Landmark],
  ['calendar', 'Calendar', CalendarDays],
  ['members', 'Members', Users],
  ['support', 'Support', HandCoins],
  ['conference', 'Conference', Scale],
  ['world', 'National', Globe2],
] as const;

/** A scheduled football game's match, as the live screen plays it. */
type Match = ReturnType<typeof E.liveMatch>;
/** A game against another league member on screen, played online. */
type Versus = { sport: 'football'; id: string } | { sport: HSport; live: HoopsLiveGame };

export default function DynastyApp({
  shareToken,
  league,
}: {
  shareToken?: string;
  /** Online league: the shared world replaces local saves; advancing becomes ready-up. */
  league?: LeagueSession;
}) {
  const leagueMode = !!league,
    leagueNow = useRef(league);
  leagueNow.current = league;
  const { audio, prefs: soundPrefs } = useGameSound();
  const [teamFocus, setTeamFocus] = useState('roster'),
    [schoolFocus, setSchoolFocus] = useState('finances');
  const [recruitingFocus, setRecruitingFocus] = useState(''),
    [recruitingPosition, setRecruitingPosition] = useState('');
  const [world, setWorld] = useState<E.World | null>(null),
    [saves, setSaves] = useState<Store.Save[]>([]),
    [view, setView] = useState<View>('home'),
    [sport, setSport] = useState<CAL.Sport>('football'),
    [busy, setBusy] = useState(false),
    // What the busy banner says for the change in progress; empty means a simulated step.
    [busyText, setBusyText] = useState(''),
    // a watched calendar sim: the day on screen and the day it is headed for (week × 7 + day)
    [watching, setWatching] = useState<{ at: number; to: number } | null>(null),
    stopWatch = useRef(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [progress, setProgress] = useState<{ text: string; share?: number } | null>(null),
    [modal, setModal] = useState<Modal>(null),
    [setup, setSetup] = useState(false),
    // The universe a new dynasty starts from: none is the standard universe.
    [base, setBase] = useState<{
      id: string;
      file: E.UniverseFile;
      universe: E.Universe;
    } | null>(null),
    [settingsPage, setSettingsPage] = useState<SettingsPage | null>(null),
    [menuPage, setMenuPage] = useState<'main' | 'dynasty' | 'quick' | 'settings'>('main'),
    [menuSignIn, setMenuSignIn] = useState<CredentialsMode | false>(false),
    quickTeamsReady = useRef<Partial<Record<CAL.Sport, Promise<E.QuickTeam[]>>>>({}),
    // the main menu's quick game (a code from a shared link joins that game)
    [quick, setQuick] = useState<false | { join?: string; sport: CAL.Sport }>(false),
    // a game against another league member, played online against them
    [versus, setVersus] = useState<{ key: string; play: OnlinePlay } | null>(null),
    // a scheduled football game played live on this device
    [liveFootball, setLiveFootball] = useState<{ id: string; match: Match } | null>(null),
    // the game opens on its main menu; Continue picks the dynasty back up. A league opens
    // straight on the player's school.
    [library, setLibrary] = useState(!league),
    [signedIn, setSignedIn] = useState(false),
    // the game's online side (accounts, leagues, friends) answered; a test copy has none
    [reachable, setReachable] = useState(true),
    [readOnly, setReadOnly] = useState(!!shareToken),
    [commissioner, setCommissioner] = useState(false),
    [show, setShow] = useState<Show | null>(null),
    [welcome, setWelcome] = useState(false),
    [building, setBuilding] = useState<{ school?: string; mode: 'ad' | 'commissioner' } | null>(
      null,
    );
  const worker = useRef<Worker | null>(null),
    pending = useRef(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      new Map<number, { resolve: (reply: any) => void; reject: (e: Error) => void }>(),
    ),
    // The page's light copy of the world the simulation worker holds, or null after a failure
    // (the worker reopens the last device save before the next action).
    workerHolds = useRef<E.World | null>(null),
    messageId = useRef(0),
    active = useRef<E.World | null>(null),
    cloudRevisions = useRef<Record<string, number>>({}),
    queue = useRef(Promise.resolve()),
    uploadTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    mutating = useRef(false);
  useEffect(() => {
    const nav = navigator as Navigator & { deviceMemory?: number };
    T.track(
      'app_open',
      `memory ${nav.deviceMemory ?? '?'}GB · cores ${nav.hardwareConcurrency ?? '?'} · ${
        matchMedia('(pointer: coarse)').matches ? 'touch' : 'pointer'
      }`,
    );
    return T.watchPage();
  }, []);
  useEffect(() => T.setSignedIn(signedIn), [signedIn]);
  useEffect(() => {
    // a quick game's shared link (/?play=CODE) opens that game
    // Older Leagues links also return to their current home under Dynasty.
    const query = new URLSearchParams(location.search);
    const menu = query.get('menu');
    if (menu === 'dynasty' || menu === 'online') {
      history.replaceState(null, '', location.pathname);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      return void setMenuPage('dynasty');
    }
    const invitation = quickInvite(query);
    if (!invitation || league) return;
    history.replaceState(null, '', location.pathname);
    setQuick(invitation);
  }, [league]);
  /** The simulation worker starts the first time it's needed, not on the main menu, so the
   * first screen downloads the engine once. */
  const startWorker = () => {
    if (worker.current) return worker.current;
    worker.current = new DynastyWorker();
    worker.current.onmessage = (e) => {
      if (e.data.progress) {
        setProgress(e.data.progress);
        return;
      }
      if (e.data.saveError) {
        T.track('save_error', e.data.saveError);
        setError(e.data.saveError);
        return;
      }
      const p = pending.current.get(e.data.id);
      if (p) {
        setProgress(null);
        pending.current.delete(e.data.id);
        if (e.data.error) p.reject(Error(e.data.error));
        else p.resolve(e.data);
      }
    };
    worker.current.onerror = () => {
      for (const p of pending.current.values())
        p.reject(Error('That did not finish. Your last saved game is kept.'));
      pending.current.clear();
    };
    return worker.current;
  };
  useEffect(
    () => () => {
      worker.current?.terminate();
      worker.current = null;
    },
    [],
  );
  /** Sends a request to the simulation worker and waits for its answer. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const call = <T = any,>(message: Record<string, unknown>) =>
    new Promise<T>((resolve, reject) => {
      const id = ++messageId.current;
      pending.current.set(id, { resolve, reject });
      startWorker().postMessage({ id, ...message });
    });
  /** The worker packs and uploads its own copy of the open dynasty, and marks the device save. */
  const upload = (w: E.World) => {
    queue.current = queue.current
      .catch(() => {})
      .then(async () => {
        if (active.current?.id !== w.id || active.current.revision > w.revision) return;
        try {
          const { revision } = await call<{ revision: number | null }>({
            op: 'upload',
            worldId: w.id,
            cloudRevision: cloudRevisions.current[w.id] || 0,
          });
          if (revision !== null) cloudRevisions.current[w.id] = revision;
        } catch (e) {
          setError((e as Error).message);
        }
      });
    return queue.current;
  };
  /** The season archive of the open dynasty, for history screens (see archive.tsx). */
  const loadArchive = useCallback(
    async (w: E.World) =>
      w.id === workerHolds.current?.id &&
      !Object.keys(w.statistics?.careers || {}).length &&
      !w.alumni?.length
        ? (await call<{ archive: Archive | null }>({ op: 'archive', worldId: w.id })).archive
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  /** Uploads at milestones (a new phase or season) right away; other changes once play settles. */
  const scheduleUpload = (w: E.World, urgent: boolean) => {
    if (uploadTimer.current) clearTimeout(uploadTimer.current);
    uploadTimer.current = null;
    if (urgent) upload(w);
    else
      uploadTimer.current = setTimeout(() => {
        uploadTimer.current = null;
        upload(w);
      }, UPLOAD_SETTLE_MS);
  };
  async function loadAccount(
    session: { userId: string | null; offline?: boolean },
    cancelled: () => boolean = () => false,
  ) {
    Store.setOwner(session.userId);
    await call({ op: 'owner', owner: session.userId });
    if (!session.offline) {
      if (session.userId) localStorage.setItem('cfb-last-owner', session.userId);
      else localStorage.removeItem('cfb-last-owner');
    }
    setSignedIn(!!session.userId && !session.offline);
    setReachable(!session.offline);
    const local = await Store.localSaves();
    for (const s of local) cloudRevisions.current[s.id] = s.cloudRevision;
    setSaves(local);
    let chosen: { id: string } | undefined =
      local.find((s) => s.id === localStorage.getItem('cfb-active-dynasty')) || local[0];
    if (chosen && !cancelled()) {
      try {
        const { world: w } = await call<{ world: E.World }>({
          op: 'open',
          worldId: chosen.id,
        });
        if (!cancelled()) {
          active.current = w;
          workerHolds.current = w;
          setWorld(w);
        }
      } catch (e) {
        const s = local.find((x) => x.id === chosen!.id)!;
        Store.markUnreadable(s, (e as Error).message);
        setError((e as Error).message);
      }
    }
    if (session.userId && !session.offline) {
      const cloud = await Store.cloudList();
      if (cloud) {
        for (const meta of cloud.items) {
          const l = local.find((s) => s.id === meta.id);
          if (
            (!chosen || chosen.id === meta.id) &&
            (!l || (!l.dirty && meta.revision > l.cloudRevision))
          ) {
            const opening = !chosen || chosen.id === meta.id,
              d = await call<{ world: E.World | null; revision: number }>({
                op: 'cloudOpen',
                worldId: meta.id,
                current: opening,
              });
            cloudRevisions.current[meta.id] = d.revision;
            if (opening && d.world) {
              chosen = { id: meta.id };
              active.current = d.world;
              workerHolds.current = d.world;
              setWorld(d.world);
            }
          }
        }
        setSaves(await Store.localSaves());
      }
    }
  }
  async function signInOnMenu(session: { userId: string }) {
    const response = await fetch('/api/session', {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    const current = response.ok ? ((await response.json()) as { userId: string | null }) : null;
    if (current?.userId !== session.userId)
      throw Error('Your session could not be started. Please try again.');
    active.current = null;
    workerHolds.current = null;
    cloudRevisions.current = {};
    setWorld(null);
    setSaves([]);
    try {
      await loadAccount(session);
    } catch (e) {
      setError((e as Error).message);
    }
    setMenuSignIn(false);
    requestAnimationFrame(() =>
      document.querySelector<HTMLButtonElement>('.menu-settings')?.focus(),
    );
  }
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (leagueMode) return;
        if (shareToken) {
          const r = await fetch('/api/dynasty-shared/' + shareToken);
          if (!r.ok) throw Error(((await r.json()) as { error: string }).error);
          const d = await Store.readWorldResponse(r);
          if (!cancelled) {
            active.current = d.world;
            setWorld(d.world);
          }
          return;
        }
        const session = (await fetch('/api/session', { signal: AbortSignal.timeout(8000) })
          .then((r) => r.json())
          .catch(() => ({ userId: localStorage.getItem('cfb-last-owner'), offline: true }))) as {
          userId: string | null;
          offline?: boolean;
        };
        await loadAccount(session, () => cancelled);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // loads once per shared link or league mode; the worker call is stable for the app's life
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shareToken, leagueMode]);
  // Team Builder schools belong to their own universe; the open world decides which is active.
  // Setup offers the FCS schools too; the dynasty's own choice applies once it exists.
  if (setup) E.activateSchools([], true, base?.universe);
  else if (quick) E.activateSchools([], true);
  else if (world) E.activateSchools(world.customSchools, !!world.fcs, world.universe);
  const leagueView = league?.view;
  useEffect(() => {
    if (!leagueView) return;
    const before = active.current;
    active.current = leagueView;
    // The league connection is the external source of truth for this world.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWorld(leagueView);
    setLibrary(false);
    if (before) present(before, leagueView, true);
    if (leagueView.signingDay && before && leagueView.signingDay.id !== before.signingDay?.id) {
      if (presentSigning(leagueView.signingDay, hoopsSignings(before, leagueView), before))
        audio.play('reveal');
    } else if (before) presentHoopsSigning(before, leagueView);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leagueView]);
  useEffect(() => {
    if (readOnly || !signedIn) return;
    const retry = () => {
      queue.current = queue.current
        .catch(() => {})
        .then(async () => {
          const { saved } = await call<{ saved: { id: string; revision: number }[] }>({
            op: 'flush',
          });
          for (const s of saved) cloudRevisions.current[s.id] = s.revision;
        })
        .catch((e) => setError((e as Error).message));
    };
    // A change still waiting to upload goes now if the page is closing; if that is cut off, the
    // device copy stays marked for upload and the next visit sends it.
    const leave = () => {
      if (!uploadTimer.current || !active.current) return;
      clearTimeout(uploadTimer.current);
      uploadTimer.current = null;
      upload(active.current);
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') leave();
    };
    window.addEventListener('online', retry);
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', hidden);
    const timer = setInterval(retry, 60000);
    return () => {
      window.removeEventListener('online', retry);
      window.removeEventListener('pagehide', leave);
      document.removeEventListener('visibilitychange', hidden);
      clearInterval(timer);
    };
    // re-arms on sign-in only; call and upload read the latest world through refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, readOnly]);
  const execute = useCallback(
    /** `quiet` is one day of a watched calendar sim: no recap, sound or notice per step, and only
     * the sim's first step takes a checkpoint. */
    async (action: E.Action, opts: { quiet?: boolean; checkpoint?: boolean } = {}) => {
      if (!active.current || mutating.current || readOnly) {
        if (isPlayerEdit(action)) throw Error('This dynasty cannot be edited right now.');
        return;
      }
      mutating.current = true;
      setBusy(true);
      setBusyText(
        league
          ? 'Saving your decision for this step…'
          : SIM_ACTIONS.has(action.type)
            ? ''
            : 'Saving your decision…',
      );
      setError('');
      const before = active.current,
        started = performance.now();
      try {
        let next: E.World;
        if (league) {
          next = await league.perform(action);
          setNotice('Saved. It counts for your school when the league advances.');
        } else {
          // The worker owns the open dynasty; after a failure it reloads the last device save.
          if (workerHolds.current?.id !== before.id) {
            await call({ op: 'open', worldId: before.id });
            workerHolds.current = before;
          }
          const reply = await call<{ changed: Partial<E.World>; removed: string[] }>({
            op: 'act',
            action,
            cloudRevision: cloudRevisions.current[before.id] || 0,
            ...(['advance', 'rules', 'alignment'].includes(action.type) && opts.checkpoint !== false
              ? {
                  checkpoint:
                    'Before ' +
                    E.phaseLabel[before.phase] +
                    ' · ' +
                    before.year +
                    ' week ' +
                    before.week,
                }
              : {}),
          }).catch((e) => {
            workerHolds.current = null;
            throw e;
          });
          // Only the parts that changed cross from the worker; the rest is shared as it was.
          const merged = { ...before, ...reply.changed } as E.World;
          for (const k of reply.removed) delete (merged as Record<string, unknown>)[k];
          next = merged;
          workerHolds.current = next;
          localStorage.setItem('cfb-active-dynasty', next.id);
          scheduleUpload(
            next,
            SIM_ACTIONS.has(action.type) &&
              (next.phase !== before.phase || next.year !== before.year),
          );
        }
        active.current = next;
        setWorld(next);
        if (SIM_ACTIONS.has(action.type)) {
          T.track('action_ms', action.type + ' · ' + before.phase, performance.now() - started);
          if (next.phase === 'regular' && before.phase !== 'regular')
            T.track('season_started', '', next.history.length + 1);
          if (next.history.length > before.history.length)
            T.track('season_completed', '', next.history.length);
        }
        present(before, next, SHOWCASE_ACTIONS.has(action.type) && !opts.quiet);
        // A quiet week (before kickoff, nothing due) still says where the calendar went.
        if (
          !opts.quiet &&
          action.type === 'advance' &&
          next.calendar &&
          before.calendar &&
          next.phase === before.phase &&
          next.season.games.filter((g) => g.winner).length ===
            before.season.games.filter((g) => g.winner).length
        )
          setNotice('On to the ' + CAL.weekLabel(next.calendar.year, next.calendar.week) + '.');
        // A sim stops for any decision that falls due on the way, and says which one, so a
        // button never seems to do nothing.
        else if (!opts.quiet && SIM_TO.has(action.type) && STOP.reasons(next).length)
          setNotice('Stopped for the ' + STOP.reasons(next).join(', ').toLowerCase() + '.');
        if (next.signingDay && next.signingDay.id !== before.signingDay?.id) {
          if (presentSigning(next.signingDay, hoopsSignings(before, next), before))
            audio.play('reveal');
        } else if (presentHoopsSigning(before, next)) audio.play('reveal');
        else if (!opts.quiet)
          audio.play(
            action.type === 'advance'
              ? 'advance'
              : (action.type === 'simulateRound' || action.type === 'simulateTo') &&
                  E.bracket(next).champion &&
                  !E.bracket(before).champion
                ? 'champion'
                : 'confirm',
          );
      } catch (e) {
        T.track('sim_error', action.type + ' · ' + (e as Error).message);
        if (isPlayerEdit(action)) throw e;
        setError((e as Error).message);
      } finally {
        mutating.current = false;
        setBusy(false);
        setBusyText('');
      }
    },
    // call, scheduleUpload and the signing presenters only read refs and setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [readOnly, audio, league],
  );
  /** Queues the recap and any moments between two worlds; sim steps get the recap. */
  function present(before: E.World, next: E.World, sim: boolean) {
    try {
      const weeks = sim ? MO.stepRecaps(before, next).filter((x) => x.recap || x.hoops.length) : [],
        moments = MO.moments(before, next),
        review = MO.seasonReview(before, next);
      if (!weeks.length && !moments.length) return;
      setShow((cur) =>
        cur
          ? {
              weeks: cur.weeks.length ? cur.weeks : weeks,
              signings: cur.signings,
              moments: [
                ...cur.moments,
                ...moments.filter((m) => !cur.moments.some((x) => x.id === m.id)),
              ],
              review: cur.review || review,
            }
          : { weeks, signings: [], moments, review },
      );
    } catch {
      /* Presentation never blocks the game. */
    }
  }
  function hoopsSignings(before: E.World, next: E.World) {
    try {
      return newSignings(before, next);
    } catch {
      return []; /* Presentation never blocks the game. */
    }
  }
  /** Basketball signing deadlines play the same reveal; returns whether one opened. */
  function presentHoopsSigning(before: E.World, next: E.World) {
    const [report, ...more] = hoopsSignings(before, next);
    return !!report && presentSigning(report, more, before);
  }
  /**
   * Queues signing reveals into the show, after the step's recap, so moments never stack. A
   * deadline just decided passes the world from before it (`behind`): the screens behind the show
   * keep that world until the reveal is done, so no table gives an outcome away first.
   */
  function presentSigning(
    report: E.SigningReport,
    after: E.SigningReport[] = [],
    behind?: E.World,
  ) {
    // Every signing deadline gets its moment, an empty class included (it shows who went where
    // around the country); only a deadline that decided no one at all has nothing to reveal.
    const reports = [report, ...after].filter((r) => r.rows.length + r.national.length > 0);
    if (!reports.length) return false;
    setShow((cur) =>
      cur
        ? {
            ...cur,
            signings: [
              ...cur.signings,
              ...reports.filter((x) => !cur.signings.some((y) => y.id === x.id)),
            ],
            behind: cur.behind ?? behind,
          }
        : { weeks: [], signings: reports, moments: [], review: null, behind },
    );
    return true;
  }
  const run = useCallback(
    async (action: E.Action): Promise<void> => {
      const current = active.current;
      if (!current || readOnly || mutating.current) {
        if (isPlayerEdit(action)) throw Error('This dynasty cannot be edited right now.');
        return;
      }
      if (league && action.type === 'advance') {
        // In a league, advancing is submitting: it never takes a submission back.
        const me = league.state?.me,
          waiting = (league.state?.members.filter((m) => !m.ready).length ?? 1) - 1;
        if (me?.ready) {
          setNotice(submitStatus(me, waiting));
          return;
        }
        if (await league.toggleReady(true).catch((e) => setError((e as Error).message)))
          setNotice(submitStatus({ ...me!, ready: true }, Math.max(0, waiting)));
        return;
      }
      if (
        action.type === 'advance' &&
        current.phase === 'review' &&
        !current.commissioner &&
        (!current.calendar || CAL.footballDue(current) <= CAL.today(current))
      ) {
        const offers =
          current.membership?.responses.filter(
            (r) =>
              r.year === current.year &&
              r.school === current.user &&
              ['invited', 'approved'].includes(r.status),
          ) || [];
        if (offers.length) {
          setModal({
            title: 'Close the membership window?',
            body: (
              <>
                <p>
                  {`${offers.length} open membership ${offers.length === 1 ? 'offer will' : 'offers will'} expire when the next season begins.`}
                </p>
                <div className="action-row">
                  <button
                    className="primary"
                    onClick={() => {
                      setModal(null);
                      setWorldMode('membership');
                      setView('world');
                    }}
                  >
                    Review offers
                  </button>
                  <button
                    onClick={async () => {
                      setModal(null);
                      await execute(action);
                    }}
                  >
                    {`Stay & start ${current.year + 1}`}
                  </button>
                </div>
              </>
            ),
          });
          return;
        }
      }
      // a conference vote never settles without the person's ballot: they cast it first
      if (action.type === 'advance' && E.votesWaiting(current).length) {
        const n = E.votesWaiting(current).length,
          mbb = E.votesWaiting(current).every((b) => b.sport === 'mbb');
        if (
          await askConfirm({
            title: 'Cast Your Conference Vote',
            message:
              n === 1
                ? 'A conference vote is waiting on your ballot.'
                : n + ' conference votes are waiting on your ballot.',
            confirm: 'Go Vote',
          })
        )
          homeGo('world', 'votes', mbb ? 'mbb' : 'football');
        return;
      }
      if (
        action.type === 'advance' &&
        !current.commissioner &&
        (current.calendar
          ? CAL.deadlinesToday(current).includes('football')
          : ['early', 'final', 'transfers'].includes(current.phase))
      ) {
        setModal({
          title: 'Review ' + E.phaseLabel[current.phase],
          body: (
            <SigningReview
              world={current}
              resolve={async (walkOns) => {
                setModal(null);
                if (walkOns !== !current.noWalkOns?.includes(current.user))
                  await execute({ type: 'walkOns', on: walkOns });
                await execute(action);
              }}
            />
          ),
        });
        return;
      }
      await execute(action);
    },
    // setWorldMode only flips state; the latest one is always the same setter
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [execute, readOnly, league],
  );
  /**
   * Sim to a day on the calendar, watched: the calendar walks one day at a time and each game
   * day plays as it passes, so results fill in as the days go by. Stops at a deadline like any
   * advance, or wherever the player stops it.
   */
  const simTo = useCallback(
    async (to: number, toDay: number) => {
      const start = active.current;
      if (!start || mutating.current) return;
      const pos = (w: E.World) => CAL.today(w) * 7 + CAL.todayDay(w),
        target = to * 7 + toDay;
      // A deadline waiting now goes through its review first, as Advance does.
      if (CAL.deadlinesToday(start).length) return run({ type: 'advance', to, day: toDay });
      const gameDays = new Map<number, Set<number>>(),
        // the days of a week holding a game, played as the calendar passes them
        hasGame = (w: E.World, week: number, day: number) => {
          if (!gameDays.has(week))
            gameDays.set(
              week,
              new Set(
                CAL.entries(w, CAL.fromAbs(week).year)
                  .filter((e) => e.at === week && (e.kind === 'game' || e.kind === 'postseason'))
                  .map((e) => e.day ?? 5),
              ),
            );
          return gameDays.get(week)!.has(day);
        };
      let at = pos(start),
        first = true;
      stopWatch.current = false;
      setWatching({ at, to: target });
      try {
        while (at < target && !stopWatch.current) {
          const w = active.current!,
            played = hasGame(w, Math.floor(at / 7), at % 7),
            next = at + 1;
          if (played || next % 7 === 0 || next === target) {
            await execute(
              { type: 'advance', to: Math.floor(next / 7), day: next % 7 },
              { quiet: true, checkpoint: first },
            );
            first = false;
            const now = active.current!,
              reached = pos(now);
            at = Math.max(at, reached);
            // short of the day: a deadline (or an error) stopped it
            if (reached < next || CAL.deadlinesToday(now).length) {
              setWatching({ at, to: target });
              break;
            }
            gameDays.clear();
          } else at = next;
          setWatching({ at, to: target });
          await new Promise((done) => setTimeout(done, played ? 650 : 110));
        }
        // stopped between game days: the dynasty catches up to the day on screen
        if (active.current && pos(active.current) < at)
          await execute(
            { type: 'advance', to: Math.floor(at / 7), day: at % 7 },
            { quiet: true, checkpoint: first },
          );
      } finally {
        setWatching(null);
      }
    },
    [execute, run],
  );
  const stopSim = useCallback(() => {
    stopWatch.current = true;
  }, []);
  async function create(input: Parameters<typeof E.createWorld>[0]) {
    if (mutating.current) return;
    mutating.current = true;
    setBusy(true);
    setError('');
    setBuilding({
      school: input.commissioner ? undefined : input.user,
      mode: input.commissioner ? 'commissioner' : 'ad',
    });
    try {
      const createStarted = performance.now(),
        { world: w } = await call<{ world: E.World }>({ op: 'create', input });
      T.track(
        'dynasty_created',
        [
          input.commissioner ? 'commissioner' : 'ad',
          (w.sports ?? ['football']).join('+'),
          w.fcs ? 'fcs' : 'fbs',
        ].join(' · '),
        performance.now() - createStarted,
      );
      active.current = w;
      workerHolds.current = w;
      localStorage.setItem('cfb-active-dynasty', w.id);
      upload(w);
      setWorld(w);
      setSetup(false);
      setLibrary(false);
      setView('home');
      setWelcome(true);
      window.scrollTo(0, 0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setBuilding(null);
      mutating.current = false;
    }
  }
  function open(w: E.World) {
    active.current = w;
    setWorld(w);
    setLibrary(false);
    setView('home');
    localStorage.setItem('cfb-active-dynasty', w.id);
  }
  /** Branches a dynasty: the open one, another save (`scope` '' is this browser's guest saves) or
   * a checkpoint, or a shared world being viewed. The worker builds and saves the copy, and it
   * opens. */
  async function copyWorld(from: {
    worldId?: string;
    scope?: string;
    checkpointId?: string;
    world?: E.World;
  }) {
    const { world: copy } = await call<{ world: E.World }>({ op: 'copy', from });
    workerHolds.current = copy;
    setReadOnly(false);
    open(copy);
    upload(copy);
    setModal(null);
  }
  async function share() {
    if (!world || mutating.current) return;
    mutating.current = true;
    setBusy(true);
    setModal(null);
    try {
      await queue.current;
      const { revision } = await call<{ revision: number | null }>({
        op: 'upload',
        worldId: world.id,
        cloudRevision: cloudRevisions.current[world.id] || 0,
      });
      if (revision === null) throw Error('Sign in to share a snapshot.');
      cloudRevisions.current[world.id] = revision;
      const r = await fetch('/api/dynasties/' + world.id + '/shares', { method: 'POST' }),
        d = (await r.json()) as { error: string; token: string };
      if (!r.ok) throw Error(d.error);
      const url = location.origin + '/dynasty-share/' + d.token;
      setModal({
        title: 'Share this world',
        body: (
          <>
            <input readOnly value={url} onFocus={(e) => e.target.select()} />
            <button
              className="primary"
              onClick={() =>
                navigator.clipboard.writeText(url).then(() => setNotice('Link copied.'))
              }
            >
              Copy link
            </button>
          </>
        ),
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      mutating.current = false;
      setBusy(false);
    }
  }
  const lastSave = saves.find((s) => s.id === world?.id) || saves[0];
  function confirmDelete(s: Store.Save) {
    setModal({
      title: 'Delete ' + s.name + '?',
      body: (
        <>
          <p>This removes the dynasty and its checkpoints for good. It can’t be undone.</p>
          <button
            className="danger"
            onClick={async () => {
              setModal(null);
              setBusy(true);
              try {
                if (signedIn) await Store.cloudDelete(s.id);
                await Store.deleteLocal(s.id);
                delete cloudRevisions.current[s.id];
                if (world?.id === s.id) {
                  active.current = null;
                  setWorld(null);
                }
                setSaves(await Store.localSaves());
                setNotice('Dynasty deleted.');
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Delete dynasty
          </button>
        </>
      ),
    });
  }
  async function openSave(s: Store.Save) {
    try {
      setBusy(true);
      if (!s.cloudOnly) {
        const { world: w } = await call<{ world: E.World }>({
          op: 'open',
          worldId: s.id,
        }).catch((e) => {
          Store.markUnreadable(s, (e as Error).message);
          throw e;
        });
        open(w);
        workerHolds.current = w;
      } else {
        const d = await call<{ world: E.World; revision: number }>({
          op: 'cloudOpen',
          worldId: s.id,
          current: true,
        });
        cloudRevisions.current[s.id] = d.revision;
        workerHolds.current = d.world;
        open(d.world);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function manageSaves() {
    try {
      const local = await Store.localSaves(),
        recovery = [...Store.recoverySaves()],
        cloud = signedIn && !readOnly ? await Store.cloudList().catch(() => null) : null;
      const guests =
        signedIn && !readOnly
          ? (await Store.localSaves('')).filter(
              (g) => !local.some((s) => s.id === g.id || s.parent === g.id),
            )
          : [];
      const current = world ? local.find((s) => s.id === world.id) : undefined,
        remote = cloud?.items.find((s) => s.id === world?.id);
      const conflict = !!(current?.dirty && remote && remote.revision > current.cloudRevision);
      setModal({
        title: 'Saves & checkpoints',
        body: (
          <div className="save-tools">
            <div className="menu-list">
              {world && !readOnly && (
                <>
                  <button
                    onClick={() => copyWorld({}).catch((e) => setError((e as Error).message))}
                  >
                    Duplicate dynasty <Plus size={16} />
                  </button>
                  <button
                    onClick={() =>
                      setModal({
                        title: 'Season checkpoints',
                        body: (
                          <Checkpoints
                            world={world}
                            branch={(checkpointId) =>
                              copyWorld({ checkpointId }).catch((e) =>
                                setError((e as Error).message),
                              )
                            }
                            readOnly={readOnly}
                          />
                        ),
                      })
                    }
                  >
                    View checkpoints <BookOpen size={16} />
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        await call({
                          op: 'checkpoint',
                          label:
                            world.year +
                            ' · ' +
                            E.phaseLabel[world.phase] +
                            ' · Week ' +
                            world.week,
                        });
                        setModal(null);
                        setNotice('Checkpoint created.');
                      } catch (e) {
                        setError((e as Error).message);
                      }
                    }}
                  >
                    Create checkpoint <Flag size={16} />
                  </button>
                </>
              )}
            </div>
            {!!guests.length && (
              <section className="save-recovery">
                <h3>Bring over previous dynasties</h3>
                <p>
                  {`${guests.length} ${guests.length === 1 ? 'dynasty was' : 'dynasties were'} created in this browser before signing in.`}
                </p>
                <button
                  onClick={async () => {
                    setModal(null);
                    setBusy(true);
                    try {
                      for (const s of guests) await copyWorld({ worldId: s.id, scope: '' });
                      setSaves(await Store.localSaves());
                      setNotice('Previous dynasties added. Originals kept.');
                    } catch (e) {
                      setError((e as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Add to my dynasties
                </button>
              </section>
            )}
            {conflict && (
              <section className="save-recovery">
                <h3>Resolve conflicting saves</h3>
                <p>
                  This dynasty also changed on another device. Restore the synced version; a
                  checkpoint keeps your current progress.
                </p>
                <button
                  onClick={() =>
                    setModal({
                      title: 'Restore synced save?',
                      body: (
                        <>
                          <p>
                            This replaces the open dynasty with its synced version. Your current
                            progress will be kept as a checkpoint.
                          </p>
                          <button className="primary" onClick={restoreCloud}>
                            Restore synced save
                          </button>
                        </>
                      ),
                    })
                  }
                >
                  Review recovery
                </button>
              </section>
            )}
            {!!recovery.length && (
              <section className="save-recovery">
                <h3>Unreadable saves</h3>
                {recovery.map((s) => (
                  <button
                    key={s.id}
                    onClick={async () => {
                      await Store.deleteLocal(s.id);
                      setModal(null);
                      setNotice('Unreadable save deleted.');
                    }}
                  >
                    {`Delete ${s.name}`}
                  </button>
                ))}
              </section>
            )}
          </div>
        ),
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function restoreCloud() {
    if (!world) return;
    setModal(null);
    try {
      const d = await call<{ world: E.World; revision: number }>({
        op: 'cloudOpen',
        worldId: world.id,
        current: true,
        replace: true,
      });
      cloudRevisions.current[world.id] = d.revision;
      workerHolds.current = d.world;
      open(d.world);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function manageShares() {
    if (!world) return;
    try {
      const r = await fetch('/api/dynasties/' + world.id + '/shares'),
        d = (await r.json()) as { items: { token: string; created_at: number }[]; error: string };
      if (!r.ok) throw Error(d.error);
      setModal({
        title: 'Share a view-only link',
        body: (
          <>
            <button className="primary" onClick={share}>
              Create a link <Share2 size={16} />
            </button>
            {!!d.items.length && <h3>Your links</h3>}
            {d.items.map((x) => (
              <div className="offer-row" key={x.token}>
                <div>
                  <b>{new Date(x.created_at).toLocaleDateString()}</b>
                  <small>View-only link</small>
                </div>
                <button
                  onClick={async () => {
                    const r = await fetch('/api/dynasties/' + world.id + '/shares/' + x.token, {
                      method: 'DELETE',
                    });
                    if (r.ok) manageShares();
                    else setError('Unable to revoke this link.');
                  }}
                >
                  Revoke link
                </button>
              </div>
            ))}
          </>
        ),
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function showDynasties() {
    if (league) {
      window.location.href = '/leagues';
      return;
    }
    setLibrary(true);
    setSetup(false);
    setQuick(false);
    setSettingsPage(null);
    setMenuPage('main');
    setModal(null);
    setReadOnly(false);
    window.scrollTo({ top: 0 });
    try {
      const all = await Store.localSaves();
      if (signedIn) {
        const cloud = await Store.cloudList();
        for (const meta of cloud?.items || [])
          if (!all.some((s) => s.id === meta.id))
            all.push({
              ...meta,
              updated: meta.updated,
              cloudRevision: meta.revision,
              dirty: false,
              cloudOnly: true,
            } as unknown as Store.Save);
      }
      setSaves(all);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function leagueMembers() {
    if (league)
      setModal({
        title: 'League · ' + league.state?.league.name,
        // the league as it is now, so a saved change (the stop date) shows while it stays open
        body: () => leagueNow.current && <LeagueMembersDialog league={leagueNow.current} />,
      });
  }
  function leagueBoard() {
    if (league?.state)
      setModal({
        title: 'League chat · ' + league.state.league.name,
        body: <LeagueBoard id={league.id} alignment={league.state.league.alignment} />,
      });
  }

  const settingsRows: MenuGroup = {
    title: 'Game settings',
    rows: [
      {
        label: 'Sound & music',
        icon: <Volume2 size={18} />,
        value: <SoundValue />,
        onClick: () => setModal({ title: 'Sound & music', body: <SoundSettings /> }),
      },
    ],
  };
  function openFriends() {
    setModal({
      title: 'Friends',
      body: <FriendsPanel bare />,
    });
  }
  const account: MenuGroup = {
    title: 'Account',
    rows: [
      signedIn
        ? { label: 'Account', icon: <UserRound size={18} />, href: '/signin?return_to=/' }
        : {
            label: 'Sign in',
            hint: 'Keep your dynasties on every device',
            icon: <UserRound size={18} />,
            href: '/signin?return_to=/',
          },
      {
        label: 'Friends',
        hint: 'Find friends by username and invite them to play',
        icon: <Users size={18} />,
        onClick: openFriends,
      },
    ],
  };
  async function menu() {
    if (league) {
      setModal({
        title: league.state?.league.name || 'League',
        body: (
          <GameMenu
            groups={[
              {
                title: 'League',
                rows: [
                  {
                    label: 'Members & timer',
                    icon: <Users size={18} />,
                    onClick: leagueMembers,
                  },
                  {
                    label: 'League chat',
                    icon: <MessageSquare size={18} />,
                    onClick: leagueBoard,
                  },
                  { label: 'All my leagues', icon: <Globe2 size={18} />, href: '/leagues' },
                ],
              },
              settingsRows,
            ]}
          />
        ),
      });
      return;
    }
    if (!world) return;
    const office = world.commissioner
        ? world.commissioner.hoops ||
          world.conferences.find((c) => c.id === world.commissioner!.conference)?.name
        : undefined,
      season = world.calendar
        ? world.calendar.year +
          '–' +
          String(world.calendar.year + 1).slice(2) +
          ' · ' +
          CAL.weekLabel(world.calendar.year, world.calendar.week)
        : world.year +
          ' · ' +
          (world.phase === 'regular' ? 'Week ' + world.week : phaseTitle(world, E.phaseLabel)),
      canEdit = !readOnly;
    setModal({
      title: 'Main Menu',
      body: (
        <GameMenu
          head={
            <>
              {canEdit ? (
                <DynastyName
                  name={world.name}
                  rename={(name) => {
                    run({ type: 'rename', name });
                    setNotice('Dynasty renamed.');
                  }}
                />
              ) : (
                <strong className="game-menu-name">{world.name}</strong>
              )}
              <b>
                {office
                  ? 'Commissioner · ' + office
                  : 'Athletic director · ' +
                    (CAL.hasSport(world, 'football') ? world.user : HO.hoopsUser(world))}
              </b>
              <span>{readOnly ? 'View only · ' + season : season}</span>
            </>
          }
          groups={[
            {
              title: 'This dynasty',
              rows: [
                canEdit && {
                  label: 'Dynasty settings',
                  hint: 'Rules, sports and season options',
                  icon: <Settings2 size={18} />,
                  onClick: () => {
                    setWorldMode('settings');
                    setView('world');
                    setModal(null);
                    window.scrollTo({ top: 0 });
                  },
                },
                canEdit && {
                  label: 'God mode',
                  hint: 'Edit players, schools and results freely',
                  icon: <Wand2 size={18} />,
                  on: commissioner,
                  onClick: () => {
                    setCommissioner(!commissioner);
                    setModal(null);
                    setNotice(commissioner ? 'God mode off.' : 'God mode on.');
                  },
                },
                canEdit && {
                  label: 'Saves & checkpoints',
                  hint: 'Duplicate, checkpoints and restore',
                  icon: <BookOpen size={18} />,
                  onClick: manageSaves,
                },
                canEdit &&
                  signedIn && {
                    label: 'Share a view-only link',
                    icon: <Share2 size={18} />,
                    onClick: manageShares,
                  },
              ],
            },
            settingsRows,
            account,
            {
              title: 'Leave',
              rows: [
                {
                  label: 'Main menu',
                  hint: 'Your dynasty is saved',
                  icon: <Home size={18} />,
                  onClick: showDynasties,
                },
              ],
            },
          ]}
        />
      ),
    });
  }
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(t);
  }, [notice]);
  const nav = (v: View) => {
    audio.play('tap');
    if (v === 'team') {
      setTeamFocus('roster');
    }
    if (v === 'recruiting') {
      setRecruitingFocus('');
      setRecruitingPosition('');
    }
    // the online game's screen is its own view: going anywhere else leaves it
    if (v !== 'game') setVersus(null);
    setView(v);
    window.scrollTo({ top: 0 });
  };
  const footballFullscreen = useLiveFullscreen(!!liveFootball);
  /** A scheduled game played live, from the kickoff. */
  const playLive = (id: string) => {
    if (!world) return;
    const match = E.liveMatch(world, id);
    footballFullscreen.enter();
    setLiveFootball({ id, match });
  };
  /** Leaving a live game: a final goes into the season; a game quit part way stays unplayed,
   *  fresh the next time. */
  const leaveLive = async (m: Match, record: GameRecord) => {
    const id = liveFootball?.id;
    if (id && world && m.phase === 'final') await run({ type: 'footballLive', id, record });
    setLiveFootball(null);
  };
  /** Plays one of the school's games live: online against another league member, otherwise on
   *  this device against the other school's staff. */
  const launchGame = (id: string) => {
    if (league && world && E.headToHead(world, id)) return openVersus({ sport: 'football', id });
    playLive(id);
  };
  /** A game against another league member, played online: both devices meet in the game's room;
   *  the home one builds the game from the league's shared world, and the result goes in as
   *  each device's record of it, the first one counting. */
  const openVersus = (game: Versus) => {
    const play = versusPlay(game);
    if (!play) return;
    setVersus({ key: play.address && 'game' in play.address ? play.address.game : '', play });
    setModal(null);
    setView('game');
    window.scrollTo({ top: 0 });
  };
  const versusPlay = (game: Versus): OnlinePlay | null => {
    const me = league?.state?.me;
    if (!league || !world || !me) return null;
    let home: string, away: string, room: string;
    if (game.sport === 'football') {
      const h = E.headToHead(world, game.id);
      if (!h) return null;
      [home, away, room] = [h.game.home, h.game.away, game.id];
    } else {
      [home, away] = [game.live.home, game.live.away];
      room = `${game.sport}:${world.hoops?.[game.sport]?.year ?? ''}:${game.live.key}`;
    }
    const w = world,
      mine = game.sport === 'football' ? w.user : (w.hoops?.user ?? w.user),
      opponent = mine === home ? away : home,
      // members sit as their schools' ids; the world names them in its universe's names
      seatOf = (name: string) =>
        name === mine
          ? me.school
          : (league.state!.members.find((m) => E.activeName(m.school) === name)?.school ?? ''),
      seats = [me.school, seatOf(opponent)],
      shape =
        game.sport === 'football'
          ? ({ sport: 'football', id: game.id } as const)
          : { sport: game.sport, key: game.live.key },
      close = () => {
        setVersus(null);
        setView('home');
      };
    return {
      address: { league: league.id, game: room, home: seatOf(home), away: seatOf(away) },
      home: mine === home,
      build: mine === home ? () => league.versusStart(shape, mine) : undefined,
      schools: [home, away],
      world: () => w,
      finished: async ({ record }) => {
        // what the turn plays again: the sport's own record of the game
        await league.perform(
          game.sport === 'football'
            ? { type: 'footballVersus', id: game.id, record }
            : { type: 'hoopsVersus', sport: game.sport, key: game.live.key, record },
        );
        await Net.liveGame(league.id, room, seats, false).catch(() => {});
      },
      opened: () => void Net.liveGame(league.id, room, seats, true).catch(() => {}),
      cancel: () => void Net.liveGame(league.id, room, seats, false).catch(() => {}),
      left: () => void Net.liveGame(league.id, room, seats, false).catch(() => {}),
      close,
    };
  };
  const quickGame = (input: QuickInput) =>
    call<ReturnType<typeof E.quickGame>>({ op: 'quickGame', input });
  const quickHoopsGame = (input: QuickInput) =>
    call<ReturnType<typeof E.quickHoopsGame>>({ op: 'quickHoopsGame', input });
  const quickLineup = (sport: CAL.Sport, school: string) =>
    call<{ lineup: E.QuickLineup }>({ op: 'quickLineup', sport, school }).then((r) => r.lineup);
  // the school list is built once per sport for this menu session
  const quickTeams = (sport: CAL.Sport = 'football') =>
    (quickTeamsReady.current[sport] ??= call<{ teams: E.QuickTeam[] }>({
      op: 'quickTeams',
      sport,
    }).then(
      (r) => r.teams,
      (e) => {
        delete quickTeamsReady.current[sport];
        throw e;
      },
    ));
  const editPlayer = (p: E.Player) =>
    setModal({
      title: 'Edit ' + p.name,
      body: (
        <PlayerEditor
          world={world!}
          player={p}
          full={!!world!.commissioner}
          onCancel={() => person(p)}
          onSave={async (patch) => {
            await run({ type: 'editPlayer', id: p.id, patch });
            setModal(null);
          }}
        />
      ),
    });
  const person = (p: E.Player, browseOnly = false) => {
    const w = world!,
      mine = !browseOnly && p.school === w.user && !w.commissioner && !readOnly,
      editable = !browseOnly && !readOnly && !league && (!!w.commissioner || p.school === w.user);
    setModal({
      title: p.school,
      body: (
        <>
          <ProfileHero
            school={p.school}
            portrait={<RosterPortrait world={w} player={p} size={112} cutout />}
            eyebrow={p.position + ' · No. ' + E.jerseyNumber(w, p)}
            name={p.name}
            meta={E.footballClass(p) + ' · ' + (p.hometown ? p.hometown + ', ' : '') + p.state}
            marks={
              <>
                <ProfileMark label="Ability">
                  <Score n={p.ability} large />
                </ProfileMark>
                <ProfileMark label="Potential">
                  <Score n={p.potential} label="Potential" large />
                </ProfileMark>
              </>
            }
            facts={[
              ['Height', E.formatHeight(p.height)],
              [
                'Weight',
                <>
                  {`${p.weight ?? '—'} `}
                  <small>lb</small>
                </>,
              ],
              ['Contract', contractLabel(p.salary, p.end - w.year)],
              ['Redshirt', p.redshirted ? 'Used' : p.redshirt ? 'This year' : 'Open'],
            ]}
          />
          <TabPanels
            label={p.name + ' details'}
            panels={[
              ['ratings', 'Ratings', <PlayerIdentity key="ratings" world={w} player={p} />],
              [
                'contract',
                'Contract',
                <Readout key="contract">
                  <ReadoutRow label="Annual pay" value={E.money(p.salary)} />
                  <ReadoutRow label="Contract ends" value={String(p.end)} />
                  <ReadoutRow label="Buyout" value={E.money(E.termination(w, p))} />
                  <ReadoutRow label="Next Season" value={E.rosterStatus(w, p).label} />
                </Readout>,
              ],
              [
                'stats',
                'Stats',
                <PlayerStatistics
                  key="stats"
                  world={w}
                  id={p.id}
                  name={p.name}
                  position={p.position}
                  heading={false}
                />,
              ],
              [
                'fit',
                'Scheme fit',
                <PlayerSchemeFit
                  key="fit"
                  world={w}
                  player={p}
                  school={p.school}
                  heading={false}
                />,
              ],
            ]}
          />
          {(editable || mine) && (
            <div className="action-row">
              {editable && <button onClick={() => editPlayer(p)}>Edit player</button>}
              {mine && (
                <>
                  <button
                    disabled={!!E.redshirtBlock(w, p)}
                    title={
                      E.redshirtBlock(w, p) ||
                      'Four-game rule: a player who appears in four or fewer games keeps the season'
                    }
                    onClick={() => {
                      run({ type: 'redshirt', id: p.id });
                      setModal(null);
                    }}
                  >
                    {p.redshirt ? 'Remove redshirt' : 'Redshirt'}
                  </button>
                  <button
                    className="danger"
                    disabled={!E.previewDecision(w, { type: 'cut', id: p.id }).canConfirm}
                    title={E.previewDecision(w, { type: 'cut', id: p.id }).errors[0]}
                    onClick={async () => {
                      const preview = E.previewDecision(w, { type: 'cut', id: p.id });
                      const yes = await askConfirm({
                        title: 'Cut ' + p.name + '?',
                        message:
                          w.phase === 'transfers'
                            ? 'He enters the transfer portal now.'
                            : 'He enters the transfer portal when it opens.',
                        facts: preview.rows.map((r) => ({
                          label: r.label,
                          value: <Change from={r.before} to={r.after} />,
                        })),
                        confirm: 'Cut Player',
                        danger: true,
                      });
                      if (!yes) return;
                      run({ type: 'cut', id: p.id });
                      setModal(null);
                    }}
                  >
                    Cut
                  </button>
                </>
              )}
            </div>
          )}
        </>
      ),
    });
  };
  function profile(name: string) {
    if (!world) return;
    const hoops = world.hoops?.mbb,
      basketball = !!hoops?.programs[name] && (shownSport === 'mbb' || !E.schoolOf(world, name));
    function openSchedule() {
      setModal(null);
      setSelectedSchool(name);
      setSport(basketball ? 'mbb' : 'football');
      if (basketball) {
        setHoopsSeasonTab('schedule');
        setSchoolScheduleVisit((n) => n + 1);
      } else setWorldMode('season');
      setView('world');
      window.scrollTo({ top: 0 });
    }
    if (
      basketball &&
      hoops &&
      (!CAL.hasSport(world, 'football') || !E.schoolOf(world, name) || !E.schoolFact(name))
    ) {
      const roster = HV.rosterOf(hoops, name);
      setModal({
        title: name,
        body: (
          <Section
            title="Basketball roster"
            actions={
              <button onClick={openSchedule}>
                View full season <ArrowRight size={16} />
              </button>
            }
          >
            <HoopsRosterTable
              world={world}
              sport="mbb"
              run={run}
              busy={busy}
              readOnly={readOnly || view === 'world'}
              setModal={setModal}
              s={hoops}
              roster={roster}
            />
          </Section>
        ),
      });
      return;
    }
    const s = E.schoolOf(world, name),
      f = E.schoolFact(name);
    setModal({
      title: name,
      body: (
        <>
          <div className="player-hero">
            <SchoolLogo name={name} size={60} />
            <div>
              <b>{`${f.city}, ${f.state}`}</b>
              <p>{E.conferenceOf(world, name)?.name}</p>
            </div>
            <Score n={E.power(world, name)} />
          </div>
          <Readout>
            <ReadoutRow
              label="Football strength"
              value={String(Math.round(E.strength(world, name)))}
            />
            <ReadoutRow label="Roster" value={String(E.roster(world, name).length)} />
            <ReadoutRow label="Player budget" value={E.money(s.nil)} />
            <ReadoutRow label="School funds" value={E.money(s.cash)} />
          </Readout>
          <TabPanels
            label={name + ' details'}
            panels={[
              ['facts', 'Facts', <Facts key="facts" name={name} />],
              [
                'roster',
                (world.hoops?.mbb ? 'Football roster · ' : 'Roster · ') +
                  E.roster(world, name).length,
                <RosterTable
                  key="roster"
                  world={world}
                  players={E.roster(world, name).sort((a, b) => b.ability - a.ability)}
                  person={(player) => person(player, view === 'world')}
                />,
              ],
              ...(world.hoops?.mbb && HV.rosterOf(world.hoops.mbb, name).length
                ? [
                    [
                      'mbb',
                      'Basketball roster · ' + HV.rosterOf(world.hoops.mbb, name).length,
                      <HoopsRosterTable
                        key="mbb"
                        world={world}
                        sport="mbb"
                        run={run}
                        busy={busy}
                        readOnly={readOnly || view === 'world'}
                        setModal={setModal}
                        s={world.hoops.mbb}
                        roster={HV.rosterOf(world.hoops.mbb, name)}
                      />,
                    ] as [string, string, React.ReactNode],
                  ]
                : []),
              ['records', 'Records', <SchoolHistory key="records" world={world} school={name} />],
              ['program', 'Program', <ProgramHistory key="program" world={world} school={name} />],
            ]}
          />
          <button onClick={openSchedule}>
            View full season <ArrowRight size={16} />
          </button>
        </>
      ),
    });
  }
  const [membersFocus, setMembersFocus] = useState('members'),
    [conferenceFocus, setConferenceFocus] = useState('schedule');
  const [selectedSchool, setSelectedSchool] = useState(''),
    [worldMode, setWorldMode] = useRemembered('world-mode', 'season'),
    // the basketball Team tab a calendar link asks for
    [hoopsTeamTab, setHoopsTeamTab] = useState<string>(),
    // the basketball Season tab a link asks for (a bracket, the standings, the ballot)
    [hoopsSeasonTab, setHoopsSeasonTab] = useState<string>(),
    [schoolScheduleVisit, setSchoolScheduleVisit] = useState(0),
    // the position a basketball Roster plan's Recruit button asks recruiting to show
    [hoopsRecruitPos, setHoopsRecruitPos] = useState<HoopsPos>(),
    // the basketball Players list a link asks recruiting to open on (a signing day's class)
    [hoopsRecruitScope, setHoopsRecruitScope] = useState<'signed'>(),
    [tabView, setTabView] = useState(view);
  /** A commissioner's to-do goes to the office's own pages. */
  const officeGo = (destination: string, section?: string) => {
    if (destination === 'world' && section) setWorldMode(section);
    if (destination === 'members') setMembersFocus(section || 'members');
    if (destination === 'conference') setConferenceFocus(section || 'schedule');
    setView((destination === 'office' ? 'home' : destination) as View);
    window.scrollTo({ top: 0 });
  };
  /**
   * Where a Home to-do or link leads, the same from either sport's Home: a to-do names its sport,
   * school-wide pages stay in the sport on screen, and a link on a sport's own screens opens that
   * sport (the basketball screens pass theirs, see `HoopsScreens`).
   */
  const homeGo = (destination: string, section?: string, to?: CAL.Sport) => {
    if (world?.commissioner && ['members', 'support', 'conference', 'office'].includes(destination))
      return officeGo(destination, section);
    const target = to ?? (destination === 'school' ? sport : 'football');
    setSport(target);
    if (target === 'mbb') {
      setHoopsTeamTab(destination === 'team' ? section : undefined);
      setHoopsSeasonTab(destination === 'world' ? section : undefined);
      if (destination === 'world' && section === 'schedule' && world)
        setSelectedSchool(HO.hoopsUser(world));
      setHoopsRecruitPos(
        destination === 'recruiting' && section?.startsWith('position-')
          ? (section.slice(9) as HoopsPos)
          : undefined,
      );
    } else {
      if (destination === 'team') setTeamFocus(section || 'roster');
      if (destination === 'recruiting') {
        setRecruitingFocus(section === 'offered' ? 'offered' : 'deadline');
        setRecruitingPosition('');
      }
      if (destination === 'world' && section) setWorldMode(section);
    }
    if (destination === 'school' && section) setSchoolFocus(section);
    setView(destination as View);
    window.scrollTo({ top: 0 });
  };
  // The asked-for tab applies to that one visit to Team.
  if (tabView !== view) {
    setTabView(view);
    if (view !== 'team') setHoopsTeamTab(undefined);
    if (view !== 'world') setHoopsSeasonTab(undefined);
    if (view !== 'recruiting') {
      setHoopsRecruitPos(undefined);
      setHoopsRecruitScope(undefined);
    }
  }
  function backToSettings() {
    setSettingsPage(null);
    setMenuPage('settings');
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLButtonElement>(`#submenu-options [data-cover="${settingsPage}"]`)
        ?.focus(),
    );
  }
  function closeSubmenu() {
    const trigger =
      menuPage === 'settings'
        ? '.menu-settings'
        : `.main-menu[data-page="main"] [data-cover="${menuPage}"]`;
    setMenuPage('main');
    requestAnimationFrame(() =>
      document.querySelector<HTMLButtonElement>(trigger)?.focus({ preventScroll: true }),
    );
  }
  // The server sends this still title, so the menu head paints before the game downloads.
  if (loading)
    return (
      <div className="dynasty-app console-menu">
        <main className="game-content" id="main-content" aria-busy="true">
          <div className="console-title">
            <TitleStadium />
          </div>
          <p className="processing-inline" role="status">
            <span className="spinner" /> Opening your universe…
          </p>
        </main>
      </div>
    );
  // the screens show the world as the player has seen it: behind a reveal, the one before it
  const seen = show?.behind ?? world;
  const office = seen?.commissioner
      ? seen.conferences.find((c) => c.id === seen.commissioner!.conference)
      : undefined,
    footballOn = !seen || CAL.hasSport(seen, 'football'),
    // the selected sport, kept to one this dynasty plays (football-off dynasties open on basketball)
    shownSport: CAL.Sport =
      seen && !CAL.sportsOf(seen).includes(sport) ? CAL.sportsOf(seen)[0] : sport,
    hoopsSport = seen && shownSport === 'mbb' && seen.hoops?.[shownSport] ? shownSport : null,
    hoopsView = !!hoopsSport && ['home', 'team', 'recruiting', 'world'].includes(view),
    hoopsSchool = seen ? HO.hoopsUser(seen) : '',
    // a basketball commissioner (football off) runs one of the 32 basketball conferences
    hoopsOffice = seen?.commissioner?.hoops
      ? seen.hoops?.mbb?.conferences.find((c) => c.short === seen.commissioner!.hoops)
      : undefined,
    officeIdentity = seen && commissionerIdentity(seen),
    navItems = hoopsOffice
      ? OFFICE_NAV.filter(([id]) => ['home', 'calendar', 'conference', 'world'].includes(id))
      : office
        ? OFFICE_NAV
        : NAV;
  const inGame = !!seen && !setup && !library && view === 'game',
    themed =
      seen && !setup && !library
        ? officeIdentity
          ? conferenceStyle(officeIdentity)
          : schoolStyle(footballOn ? seen.user : hoopsSchool)
        : // the main menu looks the same for everyone: no school colors outside a dynasty
          {};
  // The top right of every dynasty screen holds one fact in either sport: the budget left to
  // spend. Dates live in the side panel, roster counts on Team and Recruiting.
  const resources: Resource[] = [];
  if (seen && !setup && !library && !office && !hoopsOffice) {
    if (footballOn && !hoopsView)
      resources.push({
        key: 'budget',
        label: 'Player Budget',
        value: E.money(E.budget(seen).available),
      });
    else if (hoopsView && hoopsSport) {
      const s = seen.hoops![hoopsSport]!,
        prog = s.programs[hoopsSchool],
        roster = s.players.filter((x) => x.school === hoopsSchool);
      if (prog)
        resources.push({
          key: 'budget',
          label: 'Player Budget',
          value: E.money(Math.max(0, prog.nil - HRC.payroll(s, hoopsSchool, roster))),
        });
    }
  }
  const frame =
    seen && !setup && !library
      ? {
          logo: officeIdentity ? (
            <ConferenceLogo conference={officeIdentity} size={44} />
          ) : (
            <SchoolLogo name={footballOn && !hoopsView ? seen.user : hoopsSchool} size={44} />
          ),
          strip: <ResourceStrip items={resources} />,
          calendar: () => nav('calendar'),
        }
      : {};
  const toggleSound = () => audio.set({ enabled: !soundPrefs.enabled }),
    // the dynasty menu belongs to a running dynasty; the main menu holds Settings
    inDynasty = !!seen && !setup && !library,
    // Signed-out dynasties live only in this browser; signing in keeps a copy on the account.
    signInOffer = inDynasty && !signedIn && !readOnly && !league,
    // The season and the current week: the sidebar shows them as a dateline, the phone header
    // as one short line.
    seasonYear = !seen
      ? ''
      : seen.calendar
        ? seen.calendar.year + '–' + String(seen.calendar.year + 1).slice(2)
        : String(seen.year),
    seasonWhen = !seen
      ? ''
      : seen.calendar
        ? CAL.shortDate(CAL.weekStart(seen.calendar.year, seen.calendar.week))
        : seen.phase === 'regular'
          ? 'Week ' + seen.week
          : phaseTitle(seen, E.phaseLabel),
    seasonLabel = !seen ? null : (
      <>
        {`${seasonYear} `}
        <span className="muted">
          {seen.calendar ? <span className="season-week-of">/ Week of </span> : '/ '}
          {seasonWhen}
        </span>
      </>
    );
  return (
    <ArchiveContext.Provider value={loadArchive}>
      <div
        className={
          'dynasty-app' +
          (setup || (!settingsPage && (!seen || library)) ? ' console-menu' : '') +
          (league ? ' league-mode' : '') +
          (inGame ? ' game-mode' : '') +
          (seen && !setup && !library ? ' is-themed' : '')
        }
        style={themed}
      >
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <aside className="game-sidebar">
          {!inDynasty && (
            // eslint-disable-next-line @next/next/no-html-link-for-pages
            <a
              className="game-brand"
              href="/"
              aria-label="College Dynasties main menu"
              onClick={(e) => {
                e.preventDefault();
                showDynasties();
              }}
            >
              <span>
                <Shield size={22} />
              </span>
              <div className="brand-wordmark">
                COLLEGE <b>DYNASTIES</b>
              </div>
            </a>
          )}
          {seen && !setup && !library && (
            <div className="sidebar-school">
              {officeIdentity ? (
                <>
                  <ConferenceLogo conference={officeIdentity} size={48} />
                  <b>{officeIdentity.name}</b>
                  <span>Commissioner</span>
                </>
              ) : footballOn ? (
                <>
                  <SchoolLogo name={seen.user} size={48} />
                  <b>{seen.user}</b>
                  <span>{E.conferenceOf(seen, seen.user)?.name}</span>
                </>
              ) : (
                <>
                  <SchoolLogo name={hoopsSchool} size={48} />
                  <b>{hoopsSchool}</b>
                  <SportName sport={HO.hoopsSports(seen)[0]} />
                </>
              )}
            </div>
          )}
          {seen && !setup && !library && (
            // On desktop the sidebar carries the season and sport switch; the top row is phone-only.
            <div className="sidebar-season">
              <p className="sidebar-date">
                <span>{seasonYear}</span>
                <b>{seen.calendar ? 'Week of ' + seasonWhen : seasonWhen}</b>
              </p>
              <SportSwitch
                world={seen}
                sport={shownSport}
                setSport={setSport}
                off={view === 'calendar'}
              />
            </div>
          )}
          {seen && !setup && !library && (
            <nav aria-label="Main navigation">
              {navItems.map(([id, label, Icon]) => (
                <button
                  key={id}
                  onClick={() => nav(id)}
                  aria-current={view === id ? 'page' : undefined}
                  className={view === id && !library ? 'selected' : ''}
                >
                  <Icon size={iconSize} />
                  <span>{label}</span>
                </button>
              ))}
            </nav>
          )}
          {(!seen || library) && !setup && !league && (
            // the main menu keeps Sign In where a dynasty does: at the bottom of the sidebar
            <div className="sidebar-bottom">
              <a
                className={'button sidebar-account' + (signedIn ? '' : ' primary')}
                href="/signin?return_to=/"
              >
                <UserRound size={18} />
                {signedIn ? 'Account' : 'Sign In'}
              </a>
            </div>
          )}
          {inDynasty && (
            <div className="sidebar-bottom">
              {signInOffer && (
                <a
                  className="button primary sidebar-account"
                  href="/signin?return_to=/"
                  target="_top"
                  onClick={() => T.track('signin_clicked', 'sidebar')}
                >
                  <UserRound size={18} /> Sign In
                </a>
              )}
              <button onClick={menu}>
                <Home size={18} /> Main Menu
              </button>
            </div>
          )}
        </aside>
        <div className="game-main">
          <header className="game-header">
            <div className="header-identity">
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a
                className="game-brand header-brand"
                href="/"
                aria-label="College Dynasties main menu"
                onClick={(e) => {
                  e.preventDefault();
                  showDynasties();
                }}
              >
                <span>
                  <Shield size={20} />
                </span>
                <div className="brand-wordmark">
                  COLLEGE <b>DYNASTIES</b>
                </div>
              </a>
              {seen && !setup && !library ? (
                <>
                  {officeIdentity ? (
                    <ConferenceLogo conference={officeIdentity} size={30} />
                  ) : footballOn ? (
                    <SchoolLogo name={seen.user} size={30} />
                  ) : (
                    <SchoolLogo name={hoopsSchool} size={30} />
                  )}
                  <span className="header-dynasty-name">{seen.name}</span>
                </>
              ) : (
                <b className="header-desktop-title">College Dynasties</b>
              )}
            </div>
            <div className="header-right">
              {seen && !setup && !library && (
                <>
                  <SportSwitch
                    world={seen}
                    sport={shownSport}
                    setSport={setSport}
                    off={view === 'calendar'}
                  />
                  <span className="header-season">{seasonLabel}</span>
                </>
              )}
              {(!seen || library) && !setup && !league && (
                <a
                  className={'button header-account' + (signedIn ? '' : ' primary')}
                  href="/signin?return_to=/"
                >
                  <UserRound size={18} />
                  {signedIn ? 'Account' : 'Sign In'}
                </a>
              )}
              {signInOffer && (
                <button
                  className="icon-btn header-signin"
                  aria-label="Sign In"
                  onClick={() => {
                    T.track('signin_clicked', 'header');
                    (window.top ?? window).location.href = '/signin?return_to=/';
                  }}
                >
                  <UserRound size={22} />
                </button>
              )}
              {inDynasty && (
                <button className="icon-btn header-menu" aria-label="Main Menu" onClick={menu}>
                  <Home size={22} />
                </button>
              )}
            </div>
          </header>
          {league && (
            <LeagueBar
              league={league}
              openMembers={leagueMembers}
              openBoard={leagueBoard}
              openSport={(sp) => {
                setSport(sp);
                nav('calendar');
              }}
            />
          )}
          {league?.error && (
            <Notice title="Couldn’t Do That" message={league.error} close={league.clearError} />
          )}
          <InviteBanner
            signedIn={signedIn || !!league}
            open={(invite) => {
              if (invite.kind === 'game' && !league) {
                const invitation = quickInvite(new URL(invite.url, location.origin).searchParams);
                if (invitation) setQuick(invitation);
              } else window.location.href = invite.url;
            }}
          />
          {readOnly && (
            <div className="share-banner">
              Shared world · view only
              <button
                onClick={() =>
                  seen && copyWorld({ world: seen }).catch((e) => setError((e as Error).message))
                }
              >
                Make a copy
              </button>
            </div>
          )}
          {commissioner && (
            <div className="commissioner-banner">
              <Settings2 size={15} />
              {` God mode on `}
              <button onClick={() => setCommissioner(false)}>Close</button>
            </div>
          )}
          {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
          <FrameContext.Provider value={frame}>
            <main
              className="game-content screen-enter"
              key={
                (setup ? 'setup' : '') +
                (quick ? 'quick' : (settingsPage ?? (library || !seen ? 'menu' : view)))
              }
              id="main-content"
              tabIndex={-1}
              aria-busy={busy}
            >
              {setup ? (
                <Setup
                  busy={busy}
                  base={base?.file}
                  baseId={base?.id ?? 'standard'}
                  onBase={(id, file) => {
                    const universe = file ? E.universeOf(file) : undefined;
                    // The names change before the setup screen redraws in them.
                    E.activateSchools([], true, universe);
                    setBase(file && universe ? { id, file, universe } : null);
                  }}
                  onCreate={create}
                  onBack={() => {
                    setSetup(false);
                    setMenuPage('dynasty');
                    window.scrollTo({ top: 0 });
                  }}
                />
              ) : quick ? (
                <QuickGame
                  key={quick.sport + ':' + (quick.join ?? '')}
                  prepare={quickGame}
                  prepareHoops={quickHoopsGame}
                  loadTeams={() => quickTeams(quick.sport)}
                  loadLineup={(school) => quickLineup(quick.sport, school)}
                  join={quick.join}
                  sport={quick.sport}
                  signedIn={signedIn}
                  onSignIn={() => setMenuSignIn('signin')}
                  onBack={() => {
                    setQuick(false);
                    setMenuPage('quick');
                  }}
                />
              ) : settingsPage === 'universes' ? (
                <UniverseLibrary onBack={backToSettings} />
              ) : settingsPage ? (
                <SettingsMenuScreen page={settingsPage} onBack={backToSettings}>
                  <FriendsPanel
                    key={String(signedIn)}
                    bare
                    onSignIn={() => setMenuSignIn('signin')}
                  />
                </SettingsMenuScreen>
              ) : !seen || library ? (
                <>
                  <div className="menu-stage">
                    <div className="menu-tools">
                      {externalGame && (
                        <a className="button" href={externalGame.url} target="_blank" rel="noopener noreferrer">
                          {externalGame.label}
                        </a>
                      )}
                      <button
                        type="button"
                        className="icon-btn menu-settings"
                        aria-label="Settings"
                        title="Settings"
                        aria-expanded={menuPage === 'settings'}
                        aria-controls={menuPage === 'settings' ? 'submenu-options' : undefined}
                        aria-haspopup="dialog"
                        onClick={() => setMenuPage('settings')}
                      >
                        <Settings size={20} aria-hidden />
                      </button>
                      {!signedIn && (
                        <button
                          type="button"
                          className="button menu-sign-in"
                          aria-haspopup="dialog"
                          onClick={() => setMenuSignIn('signin')}
                        >
                          <UserRound size={18} aria-hidden />
                          Sign In
                        </button>
                      )}
                    </div>
                    <div className="console-title">
                      <TitleStadium />
                    </div>
                    <MenuTileGrid page="main">
                      {lastSave && (
                        <MenuTile
                          title="Continue"
                          art={
                            lastSave.office ? (
                              <ConferenceLogo conference={lastSave.office} size={96} />
                            ) : (
                              <SchoolLogo name={lastSave.user} size={96} />
                            )
                          }
                          line={`${lastSave.name} · ${lastSave.year}`}
                          onClick={() => openSave(lastSave)}
                        />
                      )}
                      <MenuTile
                        title="Quick Play"
                        cover="quick"
                        expanded={menuPage === 'quick'}
                        line="Solo and Online · Football · Basketball"
                        onClick={() => setMenuPage('quick')}
                      />
                      <MenuTile
                        title="Dynasty"
                        cover="dynasty"
                        expanded={menuPage === 'dynasty'}
                        line="Solo Careers and Online Leagues"
                        onClick={() => setMenuPage('dynasty')}
                      />
                    </MenuTileGrid>
                  </div>
                  {menuPage !== 'main' && (
                    <SubmenuOverlay page={menuPage} onBack={closeSubmenu}>
                      <MenuTileGrid page={menuPage}>
                        {menuPage === 'dynasty' && (
                          <>
                            <MenuTile
                              cover="dynasty"
                              title="New Dynasty"
                              line="Athletic Director or Commissioner"
                              onClick={() => {
                                setSetup(true);
                                window.scrollTo({ top: 0 });
                              }}
                            />
                            <MenuTile
                              cover="leagues"
                              title="Online Leagues"
                              line="Play a Season with Friends"
                              href="/leagues"
                              onClick={(e) => {
                                if (reachable) return;
                                e.preventDefault();
                                setModal({
                                  title: 'Online leagues',
                                  body: (
                                    <p className="offline-note">
                                      Online leagues need a connection, and this copy of the game
                                      can’t reach them right now.
                                    </p>
                                  ),
                                });
                              }}
                            />
                          </>
                        )}
                        {menuPage === 'quick' && (
                          <>
                            {CAL.AVAILABLE_SPORTS.map((sport) => (
                              <MenuTile
                                key={sport}
                                cover={sport === 'football' ? 'football' : 'basketball'}
                                title={CAL.SPORT_LABEL[sport]}
                                onClick={() => {
                                  setQuick({ sport });
                                  window.scrollTo({ top: 0 });
                                }}
                              />
                            ))}
                          </>
                        )}
                        {menuPage === 'settings' && (
                          <>
                            <MenuTile
                              cover="universes"
                              title="My Universes"
                              line="Schools and Conferences"
                              onClick={() => setSettingsPage('universes')}
                            />
                            <MenuTile
                              cover="friends"
                              title="Friends"
                              onClick={() => setSettingsPage('friends')}
                            />
                            <MenuTile
                              cover="sound"
                              title="Sound"
                              role="switch"
                              checked={soundPrefs.enabled}
                              value={soundPrefs.enabled ? 'On' : 'Off'}
                              onClick={toggleSound}
                            />
                          </>
                        )}
                      </MenuTileGrid>
                      {/* Saved dynasties live under Dynasty; the main page's Continue resumes the latest. */}
                      {saves.length > 0 && menuPage === 'dynasty' && (
                        <>
                          <h2 className="section-title">Your Dynasties</h2>
                          <MenuTileGrid page="saves">
                            {saves.map((s) => (
                              <div className="menu-tile-with-action" key={s.id}>
                                <MenuTile
                                  title={s.name}
                                  art={
                                    s.office ? (
                                      <ConferenceLogo conference={s.office} size={96} />
                                    ) : (
                                      <SchoolLogo name={s.user} size={96} />
                                    )
                                  }
                                  line={`${
                                    s.office
                                      ? (s.office.name === s.name
                                          ? 'Commissioner'
                                          : s.office.name + ' commissioner') + ' · '
                                      : s.user === s.name
                                        ? ''
                                        : s.user + ' · '
                                  }${s.year}`}
                                  onClick={() => openSave(s)}
                                />
                                <button
                                  className="dynasty-card-delete"
                                  aria-label={'Delete ' + s.name}
                                  onClick={() => confirmDelete(s)}
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            ))}
                          </MenuTileGrid>
                        </>
                      )}
                    </SubmenuOverlay>
                  )}
                </>
              ) : (
                <>
                  {view === 'game' && versus && (
                    <Suspense
                      fallback={
                        <div className="spinner" role="status">
                          Building the Stadium
                        </div>
                      }
                    >
                      <OnlineMatch key={versus.key} {...versus.play} />
                    </Suspense>
                  )}
                  {liveFootball && world && (
                    <Suspense
                      fallback={
                        <div className="spinner" role="status">
                          Building the Stadium
                        </div>
                      }
                    >
                      <LiveFootball
                        key={liveFootball.id}
                        world={world}
                        match={liveFootball.match}
                        scheduled
                        context={showContext(world, liveFootball.match)}
                        close={(m, record) => leaveLive(m, record)}
                      />
                    </Suspense>
                  )}
                  {['home', 'team', 'recruiting', 'world', 'conference'].includes(view) && (
                    // phones hide the header's sport switch, so these screens carry their own
                    <div className="sport-switch-row">
                      <SportSwitch
                        world={seen}
                        sport={shownSport}
                        setSport={setSport}
                        off={view === 'calendar'}
                      />
                    </div>
                  )}
                  {!hoopsView && view === 'home' && office && (
                    <CommissionerOffice
                      world={seen}
                      run={run}
                      busy={busy}
                      readOnly={readOnly}
                      profile={profile}
                      setModal={setModal}
                      go={homeGo}
                    />
                  )}
                  {view === 'members' && office && (
                    // the members' records, ranks and strength are the switch's sport
                    <div className="sport-switch-row">
                      <SportSwitch world={seen} sport={shownSport} setSport={setSport} />
                    </div>
                  )}
                  {view === 'members' && office && (
                    <MembersPage
                      key={'members-' + membersFocus}
                      sport={hoopsSport ?? 'football'}
                      initialSection={membersFocus}
                      world={seen}
                      run={run}
                      busy={busy}
                      readOnly={readOnly}
                      profile={profile}
                      setModal={setModal}
                    />
                  )}
                  {view === 'support' && office && (
                    <SupportPage
                      world={seen}
                      run={run}
                      busy={busy}
                      readOnly={readOnly}
                      profile={profile}
                      setModal={setModal}
                    />
                  )}
                  {/* with a basketball sport picked, every commissioner sees that sport's office */}
                  {view === 'conference' && (hoopsOffice || office) && hoopsSport && (
                    <HoopsOffice
                      key={hoopsSport}
                      world={seen}
                      sport={hoopsSport}
                      run={run}
                      busy={busy}
                      readOnly={readOnly}
                      setModal={setModal}
                    />
                  )}
                  {view === 'conference' && office && !hoopsOffice && !hoopsSport && (
                    <ConferencePage
                      key={'conference-' + conferenceFocus}
                      initialSection={conferenceFocus}
                      world={seen}
                      run={run}
                      busy={busy}
                      readOnly={readOnly}
                      setModal={setModal}
                    />
                  )}
                  {!hoopsView && view === 'home' && !office && (
                    <HomePage
                      play={launchGame}
                      onField={(id) =>
                        !!league?.state?.league.live?.some(
                          (g) =>
                            g.game === id &&
                            g.started.length > 0 &&
                            !g.started.includes(league.state!.me?.school ?? ''),
                        )
                      }
                      go={homeGo}
                      world={seen}
                      busy={busy}
                      readOnly={readOnly}
                      run={run}
                      nav={(v) => {
                        if (v === 'world') setWorldMode('playoff');
                        nav(v);
                      }}
                      profile={profile}
                      person={person}
                      openSeason={() => {
                        setSelectedSchool(seen.user);
                        setWorldMode('season');
                        nav('world');
                      }}
                    />
                  )}
                  {!hoopsView && seen.developmentReport && view === 'home' && !office && (
                    <button
                      className="signing-recap-link"
                      onClick={() => {
                        setTeamFocus('development');
                        setView('team');
                        window.scrollTo({ top: 0 });
                      }}
                    >{`View ${seen.developmentReport.year} Development Report`}</button>
                  )}
                  {hoopsView && hoopsSport && (
                    <HoopsScreens
                      profile={profile}
                      key={hoopsSport + schoolScheduleVisit}
                      initialTab={hoopsTeamTab}
                      seasonTab={hoopsSeasonTab}
                      selectedSchool={selectedSchool}
                      setSelectedSchool={setSelectedSchool}
                      recruitPos={hoopsRecruitPos}
                      recruitScope={hoopsRecruitScope}
                      view={view}
                      world={seen}
                      sport={hoopsSport}
                      run={run}
                      busy={busy}
                      readOnly={readOnly}
                      setModal={setModal}
                      playOnline={(live) => openVersus({ sport: live.sport, live })}
                      go={(destination, section, to) =>
                        homeGo(destination, section, to ?? hoopsSport)
                      }
                    />
                  )}
                  {view === 'calendar' && (
                    <>
                      <div className="sport-switch-row">
                        <SportSwitch
                          world={seen}
                          sport={shownSport}
                          setSport={setSport}
                          off={view === 'calendar'}
                        />
                      </div>
                      <CalendarPage
                        world={seen}
                        sim={readOnly || league ? undefined : simTo}
                        watching={watching}
                        stop={stopSim}
                        busy={busy || !!watching}
                        go={(destination, section, entrySport) => {
                          // a commissioner's entry opens the office page it belongs to
                          if (office && destination !== 'home') {
                            const to = CAL.officeDestination({ destination, section });
                            if (to.view !== 'world') return officeGo(to.view, to.section);
                            section = to.section;
                          }
                          // A link opens its own sport, whichever one the calendar was showing.
                          if (entrySport && entrySport !== 'school') setSport(entrySport);
                          const hoops = entrySport === 'mbb';
                          setHoopsTeamTab(hoops && destination === 'team' ? section : undefined);
                          setHoopsSeasonTab(hoops && destination === 'world' ? section : undefined);
                          if (destination === 'world' && section && !hoops) setWorldMode(section);
                          // A game opens your own schedule, not the last school looked at.
                          if (
                            destination === 'world' &&
                            !seen.commissioner &&
                            (section === 'season' || section === 'schedule')
                          )
                            setSelectedSchool(hoops ? HO.hoopsUser(seen) : seen.user);
                          setView(destination as View);
                          window.scrollTo({ top: 0 });
                        }}
                      />
                    </>
                  )}
                  {!hoopsView && view === 'team' && (
                    <TeamDesk
                      key={seen.id + teamFocus}
                      initialSection={teamFocus}
                      world={seen}
                      run={run}
                      readOnly={readOnly}
                      busy={busy}
                      person={person}
                      setModal={setModal}
                      findPlayers={(position) => {
                        setRecruitingFocus('position-' + (position || 'all'));
                        setRecruitingPosition(position || '');
                        setView('recruiting');
                        window.scrollTo({ top: 0 });
                      }}
                    />
                  )}
                  {!hoopsView && view === 'recruiting' && (
                    <RecruitingPage
                      key={recruitingFocus || 'browse'}
                      initialSchool={
                        recruitingFocus &&
                        recruitingFocus !== 'offered' &&
                        recruitingFocus !== 'signed' &&
                        !recruitingFocus.startsWith('position-')
                          ? seen.user
                          : undefined
                      }
                      initialScope={
                        recruitingFocus === 'offered' || recruitingFocus === 'signed'
                          ? recruitingFocus
                          : undefined
                      }
                      initialPosition={recruitingPosition}
                      world={seen}
                      run={run}
                      readOnly={readOnly}
                      busy={busy}
                      setModal={setModal}
                      replay={
                        seen.signingDay &&
                        !office &&
                        seen.signingDay.rows.length + seen.signingDay.national.length > 0
                          ? () => presentSigning(seen.signingDay!)
                          : undefined
                      }
                    />
                  )}
                  {view === 'school' && !footballOn && (
                    <DepartmentPage
                      world={seen}
                      run={run}
                      readOnly={readOnly}
                      busy={busy}
                      setModal={setModal}
                    />
                  )}
                  {view === 'school' && footballOn && (
                    <SchoolPage
                      key={schoolFocus}
                      initialMode={schoolFocus}
                      world={seen}
                      run={run}
                      readOnly={readOnly}
                      busy={busy}
                      commissioner={commissioner}
                      setModal={setModal}
                      onMembership={() => {
                        setWorldMode('membership');
                        setView('world');
                        window.scrollTo({ top: 0 });
                      }}
                      onVotes={() => homeGo('world', 'votes')}
                    />
                  )}
                  {!hoopsView && view === 'world' && (
                    <WorldPage
                      person={(player) => person(player, true)}
                      play={launchGame}
                      world={seen}
                      run={run}
                      readOnly={readOnly}
                      busy={busy}
                      commissioner={commissioner}
                      profile={profile}
                      setModal={setModal}
                      mode={worldMode}
                      setMode={setWorldMode}
                      selectedSchool={selectedSchool || seen.user}
                      setSelectedSchool={setSelectedSchool}
                    />
                  )}
                </>
              )}
            </main>
          </FrameContext.Provider>
        </div>
        {seen && !setup && !library && view !== 'game' && (
          <nav className="mobile-nav" aria-label="Mobile main navigation">
            {navItems.map(([id, label, Icon]) => (
              <button
                key={id}
                onClick={() => nav(id)}
                aria-current={view === id ? 'page' : undefined}
                className={view === id ? 'selected' : ''}
              >
                <Icon size={21} />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        )}
        {show && !inGame && !watching && world && (
          <Showcase
            show={show}
            world={world}
            user={world.user}
            done={() => setShow(null)}
            box={(id) =>
              setModal({
                title: 'Game box score',
                body: <GameStatistics world={world} gameId={id} />,
              })
            }
            // a signing day's class opens on the Players list's Your Class, in both sports
            viewClass={(report) => {
              if (report.sport) {
                setSport(report.sport);
                setHoopsRecruitPos(undefined);
                setHoopsRecruitScope('signed');
              } else {
                setRecruitingFocus('signed');
                setRecruitingPosition('');
              }
              setView('recruiting');
              window.scrollTo({ top: 0 });
            }}
          />
        )}
        {welcome && world && !setup && !library && !show && (
          <Welcome world={world} close={() => setWelcome(false)} />
        )}
        {building && busy && <LoadingStage school={building.school} mode={building.mode} />}
        {menuSignIn && (
          <Sheet
            title={menuSignIn === 'signup' ? 'Create Account' : 'Sign In'}
            className="console-menu-overlay console-auth"
            close={() => setMenuSignIn(false)}
          >
            <SignInContent onAuthenticated={signInOnMenu} onModeChange={setMenuSignIn} />
          </Sheet>
        )}
        {modal && (
          <Sheet title={modal.title} close={() => setModal(null)}>
            {typeof modal.body === 'function' ? modal.body() : modal.body}
          </Sheet>
        )}
        <ConfirmHost />
        {world && !show && <BracketStageHost world={world} />}
        {league?.working && !busy && (
          <div className="processing" role="status">
            <span className="spinner" />
            {` ${league.working}`}
          </div>
        )}
        {busy && !building && !watching && (
          <div className="processing" role="status">
            <span className="spinner" />
            {` ${
              setup
                ? 'Building your universe…'
                : progress
                  ? progress.text +
                    (progress.share ? ` · ${Math.round(progress.share * 100)}%` : '') +
                    '…'
                  : busyText || 'Advancing your dynasty…'
            }`}
          </div>
        )}
        {notice && <NoticeCard>{notice}</NoticeCard>}
      </div>
    </ArchiveContext.Provider>
  );
}

function HoopsScreens({
  view,
  go,
  seasonTab,
  selectedSchool,
  setSelectedSchool,
  recruitPos,
  recruitScope,
  profile,
  ...p
}: React.ComponentProps<typeof HoopsTeam> & {
  view: string;
  seasonTab?: string;
  selectedSchool: string;
  setSelectedSchool: (name: string) => void;
  recruitPos?: HoopsPos;
  recruitScope?: 'signed';
  go: (view: string, section?: string, sport?: CAL.Sport) => void;
  profile: (name: string) => void;
}) {
  return (
    <OpenSchool.Provider value={profile}>
      {view === 'home' ? (
        <HoopsHome {...p} go={go} />
      ) : view === 'team' ? (
        <HoopsTeam {...p} findPlayers={(pos) => go('recruiting', 'position-' + pos, 'mbb')} />
      ) : view === 'recruiting' ? (
        <HoopsRecruiting {...p} initialPos={recruitPos} initialScope={recruitScope} />
      ) : (
        <HoopsSeason
          {...p}
          initialTab={seasonTab}
          selectedSchool={selectedSchool}
          setSelectedSchool={setSelectedSchool}
        />
      )}
    </OpenSchool.Provider>
  );
}

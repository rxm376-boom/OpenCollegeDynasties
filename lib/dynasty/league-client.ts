// Browser side of online leagues: API calls, and the shared world's gzipped text.
import type { World, Action, UniverseFile, AlignmentEntry } from './engine';
import type { Sport } from './calendar';
import { expandWorld } from './save-format';
import { fileKey } from './universe';
import type { TurnKind } from './league';
import type { StepInput } from './league-sim';

/** Starting conference map: the standard conferences or the league universe's own alignment. */
export type LeagueAlignment = 'standard' | { name: string; conferences: AlignmentEntry[] };
export type FootballField = 'fbs' | 'fcs' | 'mixed';
export type LeagueDirectoryFilters = {
  sports: '' | 'football' | 'basketball' | 'both' | 'fbs-fcs' | 'fbs-only';
  universe: '' | 'standard' | 'custom';
};
export type LeagueListing = {
  id: string;
  name: string;
  status: 'open' | 'active' | 'closed';
  members: number;
  minPlayers: number;
  maxPlayers: number;
  startAt: number | null;
  timers: TurnTimers;
  stepLabel: string | null;
  sports: Sport[];
  alignment: LeagueAlignment;
  footballField: FootballField | null;
  /** The league's universe (its name and fingerprint); null for the Standard universe. */
  universe: { name: string; key: string } | null;
};
export type MyLeague = {
  id: string;
  name: string;
  status: 'open' | 'active' | 'closed';
  visibility: 'public' | 'private';
  stepLabel: string | null;
  deadline: number | null;
  school: string;
  ready: boolean;
  members: number;
  maxPlayers: number;
  sports: Sport[];
  alignment: LeagueAlignment;
  /** The league's universe (its name and fingerprint); null for the Standard universe. */
  universe: { name: string; key: string } | null;
};
export type LeagueMember = {
  coach: string;
  school: string;
  ready: boolean;
  online: boolean;
  commissioner: boolean;
  me: boolean;
};
export type LeagueState = {
  league: {
    id: string;
    name: string;
    visibility: 'public' | 'private';
    status: 'open' | 'active' | 'closed';
    minPlayers: number;
    maxPlayers: number;
    startAt: number | null;
    timers: TurnTimers;
    /** The current turn's timer. */
    turnSeconds: number;
    sports: Sport[];
    alignment: LeagueAlignment;
    revision: number;
    stepLabel: string | null;
    deadline: number | null;
    advancing: boolean;
    advancingByMe: boolean;
    /** Commissioner only: a turn whose results didn't match when another member checked it. */
    /** Times the latest turn's world was replaced by the result members' re-plays agreed on. */
    worldFix: number;
    /** A re-play didn't match; more members' devices play the turn again to decide. */
    recheck: boolean;
    inviteCode: string | null;
    /** The league's universe, when it doesn't play the standard universe: its name and the
     * file's fingerprint. Members copy the file from each other's devices. */
    base: { name: string; key: string } | null;
    commissioner: boolean;
    /** Id of the newest message on the league board (0 when empty). */
    lastMessage?: number;
    /** Latest shared scheduling action for this turn. */
    lastScheduleAction?: number;
    /** Head-to-head games started this turn (seats): who is on the field, and whether both are. */
    live?: { game: string; schools: string[]; started: string[]; playing: boolean }[];
  };
  members: LeagueMember[];
  me: { school: string; coach: string; ready: boolean; pending: number } | null;
  due: boolean;
  reason: string;
  now: number;
};
/** A turn's inputs from the server: the league's start, or a turn with everyone's choices. */
export type TurnInput =
  | (Omit<Extract<StepInput, { op: 'start' }>, 'base'> & { base: string | null })
  | Omit<Extract<StepInput, { op: 'step' }>, 'world'>;
export type Claim = { until: number; revision: number; fix: number; input: TurnInput };

async function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const r = await fetch('/api/leagues' + path, {
    ...init,
    headers: init?.json === undefined ? init?.headers : { 'Content-Type': 'application/json' },
    body: init?.json === undefined ? init?.body : JSON.stringify(init.json),
  });
  const d = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok)
    throw Object.assign(Error(d.error || 'Online leagues are unavailable right now.'), {
      status: r.status,
    });
  return d;
}
const post = <T = { ok: true }>(path: string, json: unknown = {}) =>
  api<T>(path, { method: 'POST', json });

export const listLeagues = () => api<{ signedIn: boolean; mine: MyLeague[] }>('?view=mine');
export function browseLeagues(
  filters: LeagueDirectoryFilters,
  after: string | null,
  signal: AbortSignal,
) {
  const query = new URLSearchParams({ view: 'public' });
  if (filters.sports) query.set('sports', filters.sports);
  if (filters.universe) query.set('universe', filters.universe);
  if (after) query.set('after', after);
  return api<{ public: LeagueListing[]; next: string | null }>('?' + query, { signal });
}
export const createLeague = (input: {
  name: string;
  visibility: 'public' | 'private';
  minPlayers: number;
  maxPlayers: number;
  startAt: number | null;
  timers: TurnTimers;
  coach: string;
  school: string;
  sports?: Sport[];
  /** The league's universe; none plays the standard universe. */
  universe?: UniverseFile;
  footballField?: FootballField;
}) => {
  const { universe, footballField, ...fields } = input;
  return post<{ id: string; inviteCode: string }>(
    '',
    universe ? { ...fields, universe: { ...universeOutline(universe), footballField } } : fields,
  );
};
/**
 * What the server keeps of a league's universe: its name, fingerprint, founded schools and
 * conference map. The file itself stays on players' devices.
 */
export const universeOutline = (file: UniverseFile) => ({
  format: file.format,
  name: file.name,
  key: fileKey(file),
  founded: (file.founded ?? []).map((f) => f.id),
  alignment: file.alignment,
});
export const findByCode = (code: string) =>
  api<{ id: string }>('/code/' + encodeURIComponent(code.trim().toUpperCase()));
export const leagueState = (id: string, code?: string) =>
  api<LeagueState>('/' + id + (code ? '?code=' + encodeURIComponent(code) : ''));
export const joinLeague = (id: string, input: { coach: string; school: string; code?: string }) =>
  post('/' + id + '/join', input);
export const changeSchool = (id: string, school: string) => post('/' + id + '/school', { school });
export const leaveLeague = (id: string) => post('/' + id + '/leave');
export const deleteLeague = (id: string) => post('/' + id + '/delete');
export const removeMember = (id: string, school: string) => post('/' + id + '/remove', { school });
export const updateLeague = (
  id: string,
  patch: Partial<{
    name: string;
    timers: TurnTimers;
    minPlayers: number;
    maxPlayers: number;
    startAt: number;
  }>,
) => post('/' + id + '/settings', patch);
/** The readiness to send when a member taps Submit (`wanted` true) or takes the turn back:
 * nothing when the league already has it that way. */
export const readyRequest = (latest: boolean, wanted: boolean) =>
  latest === wanted ? null : wanted;
export const setReady = (id: string, revision: number, ready: boolean) =>
  post('/' + id + '/ready', { revision, ready });
export const queueAction = (id: string, revision: number, action: Action) =>
  post('/' + id + '/actions', { revision, action });
export const queuedActions = (id: string, revision: number, all = false) =>
  api<{ items: { id: number; school: string; action: Action }[] }>(
    '/' + id + '/actions?revision=' + revision + (all ? '&all=1' : '&scheduling=1'),
  );
export type LeagueMessage = {
  id: number;
  coach: string;
  school: string;
  body: string;
  at: number;
  me: boolean;
  commissioner: boolean;
  /** The commissioner can remove any message, members their own. */
  canRemove: boolean;
  /** How many members reported it (shown to the commissioner only). */
  reports?: number;
};
/** The league message board: the latest page, or only messages after `after`. */
export const leagueMessages = (id: string, after = 0) =>
  api<{ items: LeagueMessage[]; muted: number }>(
    '/' + id + '/messages' + (after ? '?after=' + after : ''),
  );
export const postMessage = (id: string, body: string) => post('/' + id + '/messages', { body });
/** Mute a message's author, report it to the commissioner, or remove it. */
export const moderateMessage = (id: string, message: number, what: 'mute' | 'report' | 'remove') =>
  post('/' + id + '/messages/' + message + '/' + what);
export const unmuteAll = (id: string) => api('/' + id + '/mutes', { method: 'DELETE' });
export const claimStep = (id: string, revision: number, force = false) =>
  post<Claim>('/' + id + '/claim', { revision, force });
export const releaseStep = (id: string) => post('/' + id + '/release');
/** An online game this member is in (or done with). Seats, not names. */
export const liveGame = (id: string, game: string, schools: string[], live: boolean) =>
  post<{ ok: boolean; playing: boolean }>('/' + id + '/live', { game, schools, live });

/**
 * The shared world (or the one before the latest turn, to check that turn), with its exact text
 * for checks. League worlds travel packed (save-format.ts) and gzipped.
 */
export async function readWorld(id: string, previous = false) {
  const r = await fetch('/api/leagues/' + id + '/world' + (previous ? '?previous=1' : ''));
  if (!r.ok) {
    const d = (await r.json().catch(() => ({}))) as { error?: string };
    throw Object.assign(Error(d.error || 'The league couldn’t load.'), { status: r.status });
  }
  const text = await new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).text();
  return {
    revision: Number(r.headers.get('X-League-Revision')),
    fix: Number(r.headers.get('X-League-Fix') ?? 0),
    world: expandWorld(JSON.parse(text) as World),
    text,
  };
}
/** Shares the world this device played a turn into. */
export async function writeWorld(
  id: string,
  revision: number,
  text: string,
  meta: { stepLabel: string; kind: TurnKind; resting?: string[]; sports: string },
) {
  const body = await new Response(
    new Blob([text]).stream().pipeThrough(new CompressionStream('gzip')),
  ).arrayBuffer();
  return api<{ revision: number }>('/' + id + '/world?revision=' + revision, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/gzip',
      'X-League-Turn': encodeURIComponent(JSON.stringify(meta)),
    },
    body,
  });
}
/** The latest turn's inputs and who played it, for members who check it. */
export const turnRecord = (id: string) =>
  api<{ revision: number; input: TurnInput; by: string | null; fix: number }>('/' + id + '/turn');
/**
 * Reports this device's re-play of the latest turn: its fingerprint, and the world itself when
 * it didn't match, in case the league takes it. 'fixed' means the league did.
 */
export async function reportCheck(
  id: string,
  check: { revision: number; fix: number; fp: string; match: boolean; text?: string },
) {
  const body = check.text
    ? await new Response(
        new Blob([check.text]).stream().pipeThrough(new CompressionStream('gzip')),
      ).arrayBuffer()
    : undefined;
  return api<{ outcome: 'confirmed' | 'pending' | 'fixed' | 'split' }>(
    `/${id}/check?revision=${check.revision}&fix=${check.fix}&fp=${check.fp}&match=${check.match ? 1 : 0}`,
    { method: 'POST', ...(body ? { headers: { 'Content-Type': 'application/gzip' }, body } : {}) },
  );
}

/** Shared timer text from a server deadline, corrected for this device's clock offset. */
export function countdown(deadline: number | null, offset: number) {
  if (!deadline) return '';
  const ms = Math.max(0, deadline - (Date.now() + offset)),
    s = Math.ceil(ms / 1000),
    d = Math.floor(s / 86400),
    h = Math.floor((s % 86400) / 3600),
    m = Math.floor((s % 3600) / 60),
    sec = s % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${m}:${String(sec).padStart(2, '0')}`;
}
/** A league's timer for each kind of turn, in seconds (1 minute to 1 day). */
export type TurnTimers = Record<TurnKind, number>;
export const TURN_KINDS: [TurnKind, string, string][] = [
  ['games', 'Game weeks', 'Regular-season weeks, championship week and playoff rounds'],
  [
    'decisions',
    'Recruiting and big decisions',
    'Signing days, the transfer portal and the season review',
  ],
  ['quick', 'Quick stages', 'Departures and player development'],
];
export const TIMER_OPTIONS = [
  [60, '1 minute'],
  [120, '2 minutes'],
  [300, '5 minutes'],
  [600, '10 minutes'],
  [900, '15 minutes'],
  [1200, '20 minutes'],
  [1800, '30 minutes'],
  [3600, '1 hour'],
  [2 * 3600, '2 hours'],
  [4 * 3600, '4 hours'],
  [12 * 3600, '12 hours'],
  [86400, '1 day'],
] as const;
/** Ready-made paces for the three timers; Fast is the default. */
export const PACES: [string, TurnTimers][] = [
  ['Fast', { games: 300, decisions: 900, quick: 120 }],
  ['Relaxed', { games: 1800, decisions: 2 * 3600, quick: 600 }],
  ['One turn a day', { games: 86400, decisions: 86400, quick: 86400 }],
];

// ---- Turn reminders (lib/notify-api.mjs) and live updates ---------------------------------------
async function notify<T>(path: string, method = 'GET', json?: unknown): Promise<T> {
  const r = await fetch('/api/notify' + path, {
    method,
    headers: json === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: json === undefined ? undefined : JSON.stringify(json),
  });
  const d = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok)
    throw Object.assign(Error(d.error || 'Reminders are unavailable right now.'), {
      status: r.status,
    });
  return d;
}
export type NoticeSettings = { push: boolean; hasPush: boolean };
export const noticeSettings = (id: string) => notify<NoticeSettings>('/leagues/' + id);
export const saveNoticeSettings = (id: string, s: { push: boolean }) =>
  notify<NoticeSettings>('/leagues/' + id, 'PUT', s);

const keyBytes = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
/** Whether this browser can get turn notifications at all. */
export const deviceNoticesSupported = () =>
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window;
/** Asks for permission and registers this device for turn notifications. */
export async function enableDeviceNotices() {
  if (!deviceNoticesSupported()) throw Error('This browser can’t show notifications.');
  const { key } = await notify<{ key: string | null }>('/key');
  if (!key) throw Error('Turn notifications aren’t available yet.');
  if ((await Notification.requestPermission()) !== 'granted')
    throw Error('Notifications are blocked for this site in your browser settings.');
  const reg = await navigator.serviceWorker.register('/sw.js'),
    sub =
      (await reg.pushManager.getSubscription()) ||
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(key),
      }));
  await notify('/subscribe', 'POST', { endpoint: sub.endpoint });
}
/**
 * Turn notifications are on by default: creating or joining a league asks once for permission
 * (while the tap still counts as the player's own) and registers this device. Declining is fine.
 */
export function offerDeviceNotices() {
  if (deviceNoticesSupported() && Notification.permission !== 'denied')
    enableDeviceNotices().catch(() => {});
}
export async function deviceNoticesOn() {
  if (!deviceNoticesSupported() || Notification.permission !== 'granted') return false;
  const reg = await navigator.serviceWorker.getRegistration('/sw.js');
  return !!(await reg?.pushManager.getSubscription());
}

/**
 * Hears "changed" from the league's runner over a WebSocket and calls `onChange`. Reconnects
 * with a growing wait; returns a function that closes it. Hosts without a runner refuse the
 * connection, and the page keeps polling.
 */
export function liveLeague(id: string, onChange: () => void, onOpen?: (open: boolean) => void) {
  let ws: WebSocket | null = null,
    closed = false,
    wait = 2000,
    timer: ReturnType<typeof setTimeout> | undefined,
    ping: ReturnType<typeof setInterval> | undefined;
  const connect = () => {
    if (closed || typeof WebSocket === 'undefined') return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}/api/leagues/${id}/live`);
    ws.onopen = () => {
      wait = 2000;
      onOpen?.(true);
      ping = setInterval(() => ws?.readyState === 1 && ws.send('ping'), 45000);
    };
    ws.onmessage = (e) => {
      if (e.data === 'changed') onChange();
    };
    ws.onclose = () => {
      clearInterval(ping);
      onOpen?.(false);
      if (closed) return;
      timer = setTimeout(connect, wait);
      wait = Math.min(wait * 2, 60000);
    };
  };
  connect();
  return () => {
    closed = true;
    clearTimeout(timer);
    clearInterval(ping);
    ws?.close();
  };
}

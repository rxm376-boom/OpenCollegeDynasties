// Online game rooms (lib/dynasty/live/link.ts, versus.ts). One GameRoom Durable Object per game:
// it introduces the two devices so they can talk to each other directly, passes their messages on
// when a direct link can't be made, and keeps the game's start so a device whose page reloads can
// build the same game again. It never plays the game: the devices do. Sockets hibernate between
// messages, so a room costs next to nothing on the free plan.
import { DurableObject } from 'cloudflare:workers';
import { configureIdentity, requestUser } from '../lib/identity.mjs';
import { quickSport } from '../lib/quick-api.mjs';
import {
  QUICK_COUNTDOWN_MS,
  QUICK_LOAD_MS,
  QUICK_PICK_MS,
  type QuickLobby,
  type QuickLobbyMessage,
} from '../lib/dynasty/live/quick-lobby';

/** Rooms clear themselves out this long after they open. */
const ROOM_HOURS = 6;
const MAX_MESSAGE = 200_000;
type Seat = { seat: string; quick?: boolean; loaded?: boolean; sport?: 'football' | 'mbb' };

export class GameRoom extends DurableObject<Cloudflare.Env> {
  private seats() {
    return this.ctx
      .getWebSockets()
      .map((ws) => (ws.deserializeAttachment() as Seat | null)?.seat)
      .filter((s): s is string => !!s);
  }
  private others(seat: string) {
    return this.ctx
      .getWebSockets()
      .filter((ws) => (ws.deserializeAttachment() as Seat | null)?.seat !== seat);
  }
  private tell(seat: string, text: string) {
    for (const ws of this.others(seat))
      try {
        ws.send(text);
      } catch {
        // a closing socket
      }
  }

  private async updateLobby(action?: 'lock' | 'cancel') {
    const sockets = this.ctx.getWebSockets();
    const quick = sockets
      .map((ws) => ws.deserializeAttachment() as Seat | null)
      .filter((seat): seat is Seat => !!seat?.quick);
    const both = new Set(quick.map((s) => s.seat)).size === 2;
    const prepared = both && quick.every((s) => s.loaded);
    const saved = await this.ctx.storage.get<QuickLobby>('quick-lobby');
    if (!quick.length && !saved) return;

    const now = Date.now();
    const lobby = saved
      ? { ...saved }
      : { pickUntil: null, loadUntil: null, startsAt: null, canceled: false };
    if (!lobby.canceled && (!lobby.startsAt || now < lobby.startsAt)) {
      if (action === 'cancel') lobby.canceled = true;
      else if (both && !lobby.pickUntil) lobby.pickUntil = now + QUICK_PICK_MS;
      if (
        action === 'lock' &&
        both &&
        !lobby.canceled &&
        !lobby.loadUntil &&
        lobby.pickUntil &&
        now < lobby.pickUntil
      )
        lobby.loadUntil = now + QUICK_LOAD_MS;
      if (!prepared) lobby.startsAt = null;
      const deadline = lobby.loadUntil ?? lobby.pickUntil;
      if (deadline && now >= deadline && !lobby.startsAt) lobby.canceled = true;
      if (!lobby.canceled && lobby.loadUntil && prepared)
        lobby.startsAt ??= now + QUICK_COUNTDOWN_MS;
    }
    await this.ctx.storage.put('quick-lobby', lobby);
    if (lobby.canceled && !saved?.canceled && this.env.DB) {
      const rated = await this.ctx.storage.get<string>('rated-code');
      if (rated)
        await this.env.DB.prepare(
          "UPDATE quick_games SET status = 'void', finished_at = ? WHERE code = ? AND status = 'playing'",
        )
          .bind(now, rated)
          .run();
    }
    this.tell('', JSON.stringify({ ...lobby, t: 'quick-lobby', now } satisfies QuickLobbyMessage));
  }

  async fetch(request: Request) {
    const seat = request.headers.get('X-Seat') || '',
      token = request.headers.get('X-Token') || '',
      quick = request.headers.get('X-Quick-Lobby') === '1',
      sport = quickSport(request.headers.get('X-Quick-Sport')) ?? 'football',
      ratedCode = request.headers.get('X-Rated-Code');
    if (!seat) return new Response('Not found', { status: 404 });
    // a quick game's seats belong to the first device that takes each one
    if (token) {
      const held = await this.ctx.storage.get<string>('token:' + seat);
      if (held && held !== token) return new Response('That seat is taken.', { status: 403 });
      if (!held) await this.ctx.storage.put('token:' + seat, token);
    }
    const taken = new Set(this.seats());
    if (!taken.has(seat) && taken.size >= 2)
      return new Response('This game already has two people.', { status: 403 });
    if (!(await this.ctx.storage.get('opened'))) {
      await this.ctx.storage.put('opened', Date.now());
      if (ratedCode) await this.ctx.storage.put('rated-code', ratedCode);
      await this.ctx.storage.setAlarm(Date.now() + ROOM_HOURS * 3600 * 1000);
    }
    const pair = new WebSocketPair();
    // a reload replaces the seat's older connection
    for (const ws of this.ctx.getWebSockets())
      if ((ws.deserializeAttachment() as Seat | null)?.seat === seat)
        try {
          ws.serializeAttachment(null);
          ws.close(4000, 'Opened somewhere else');
        } catch {
          // already closed
        }
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ seat, quick, sport } satisfies Seat);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    pair[1].send(
      JSON.stringify({
        t: 'room',
        you: seat,
        peers: this.seats().filter((s) => s !== seat),
        start: (await this.ctx.storage.get('start')) ?? null,
      }),
    );
    this.tell(seat, JSON.stringify({ t: 'peer', seat, on: true }));
    if (quick) await this.updateLobby();
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== 'string' || message.length > MAX_MESSAGE) return;
    const player = ws.deserializeAttachment() as Seat | null;
    if (!player) return;
    const { seat, quick } = player;
    if (quick && message === '{"t":"quick-lock"}' && seat === 'home') {
      await this.updateLobby('lock');
      return;
    }
    if (quick && message === '{"t":"quick-cancel"}') {
      await this.updateLobby('cancel');
      return;
    }
    if (quick && message === '{"t":"quick-loaded"}') {
      if (!(await this.ctx.storage.get('start'))) return;
      ws.serializeAttachment({ ...player, loaded: true });
      await this.updateLobby();
      return;
    }
    if (message.startsWith('{"t":"start"')) {
      let msg: { start?: unknown };
      try {
        msg = JSON.parse(message);
      } catch {
        return;
      }
      // the home device builds the game; the first start stands
      if (!msg.start || (await this.ctx.storage.get('start'))) return;
      if (quick) {
        const lobby = await this.ctx.storage.get<QuickLobby>('quick-lobby');
        if (seat !== 'home' || !lobby?.loadUntil || lobby.canceled || Date.now() >= lobby.loadUntil)
          return;
        const sport = (msg.start as { sport?: unknown }).sport;
        if (sport !== (player.sport === 'mbb' ? 'hoops' : 'football')) return;
      }
      await this.ctx.storage.put('start', msg.start);
      this.tell(quick ? '' : seat, JSON.stringify({ t: 'start', start: msg.start }));
      return;
    }
    // everything else goes to the other device as it came
    this.tell(seat, message);
  }
  async webSocketClose(ws: WebSocket, code: number) {
    const player = ws.deserializeAttachment() as Seat | null;
    const seat = player?.seat;
    ws.serializeAttachment(null);
    try {
      ws.close(code === 1005 ? 1000 : code);
    } catch {
      // already closed
    }
    if (seat && !this.seats().includes(seat)) {
      this.tell(seat, JSON.stringify({ t: 'peer', seat, on: false }));
      if (player?.quick) await this.updateLobby();
    }
  }
  async alarm() {
    for (const ws of this.ctx.getWebSockets())
      try {
        ws.close(1000, 'Game over');
      } catch {
        // already closed
      }
    await this.ctx.storage.deleteAll();
  }
}

const QUICK = /^[A-HJ-NP-Z2-9]{6}$/;
/**
 * A game room's live connection. League games: a signed-in member of the league whose school
 * plays the game, seated as that school. Quick games: anyone with the game's code, holding the seat with the device's token.
 */
export async function gameRoom(request: Request, env: Cloudflare.Env) {
  if (!env.GAME_ROOM) return new Response('Not found', { status: 404 });
  const q = new URL(request.url).searchParams,
    league = q.get('league') || '',
    game = q.get('game') || '',
    home = q.get('home') || '',
    away = q.get('away') || '',
    code = (q.get('code') || '').toUpperCase(),
    headers = new Headers(request.headers);
  headers.delete('X-Rated-Code');
  headers.delete('X-Quick-Lobby');
  headers.delete('X-Quick-Sport');
  let room: string;
  if (league) {
    const school = /^[^\n]{1,80}$/;
    if (
      !/^lg-[a-f0-9]{20}$/.test(league) ||
      !/^[\w:.-]{1,80}$/.test(game) ||
      !school.test(home) ||
      !school.test(away)
    )
      return new Response('Not found', { status: 404 });
    configureIdentity({ trustSitesHeader: env.TRUST_SITES_IDENTITY === '1' });
    const user = await requestUser(request, env.DB);
    if (!user) return new Response('Sign in first.', { status: 401 });
    const member = await env
      .DB!.prepare('SELECT school FROM league_members WHERE league_id = ? AND user_id = ?')
      .bind(league, user)
      .first<{ school: string }>();
    if (!member) return new Response('Join this league first.', { status: 403 });
    // only the two schools in the game sit in its room: the schools are part of the room's name,
    // so naming other schools only ever opens a room nobody else is in
    if (member.school !== home && member.school !== away)
      return new Response('Your school is not in this game.', { status: 403 });
    room = 'l:' + league + ':' + game + ':' + home + ':' + away;
    headers.set('X-Seat', member.school);
    headers.delete('X-Token');
  } else {
    const seat = q.get('seat') || '',
      token = q.get('token') || '';
    if (!QUICK.test(code) || !['home', 'away'].includes(seat) || !/^[\w-]{8,64}$/.test(token))
      return new Response('Not found', { status: 404 });
    const sport = quickSport(q.get('sport'));
    if (!sport) return new Response('Not found', { status: 404 });
    room = (sport === 'mbb' ? 'q:mbb:' : 'q:') + code;
    headers.set('X-Quick-Lobby', q.get('lobby') === '1' ? '1' : '0');
    headers.set('X-Quick-Sport', sport);
    const rated = await env.DB?.prepare(
      'SELECT home_user, away_user FROM quick_games WHERE code = ? AND sport = ?',
    )
      .bind(code, sport)
      .first<{ home_user: string; away_user: string }>();
    if (rated) {
      configureIdentity({ trustSitesHeader: env.TRUST_SITES_IDENTITY === '1' });
      const user = await requestUser(request, env.DB);
      if (!user || user !== (seat === 'home' ? rated.home_user : rated.away_user))
        return new Response('This ranked seat belongs to another player.', { status: 403 });
      headers.set('X-Rated-Code', code);
    }
    headers.set('X-Seat', seat);
    headers.set('X-Token', token);
  }
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromName(room));
  return stub.fetch(new Request(request, { headers }));
}

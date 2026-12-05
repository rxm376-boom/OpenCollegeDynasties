// Each online league's live connection and turn notices. One LeagueRunner Durable Object per
// league: league pages keep a WebSocket open to it and hear "changed" whenever the league moves,
// instead of asking every few seconds. It never plays turns (members' devices do, see
// lib/league-api.mjs). When a new turn opens it tells members who aren't ready
// (lib/notify-api.mjs), and once more shortly before that turn's timer runs out.
import { DurableObject, waitUntil } from 'cloudflare:workers';
import { sendLiveInvite, sendTurnNotices } from '../lib/notify-api.mjs';
import { canWatchLeague } from '../lib/league-api.mjs';
import { configureIdentity } from '../lib/identity.mjs';

/** Reminder before a turn's timer runs out: two hours, or a quarter of a short timer. */
const REMIND_BEFORE = 2 * 3600 * 1000;
type Reminder = { revision: number; at: number };

export class LeagueRunner extends DurableObject<Cloudflare.Env> {
  /** Something changed in the league: tell open pages, and members about a new turn. */
  async kick(leagueId: string, origin?: string) {
    if ((await this.ctx.storage.get('league')) !== leagueId)
      await this.ctx.storage.put('league', leagueId);
    if (origin && (await this.ctx.storage.get('origin')) !== origin)
      await this.ctx.storage.put('origin', origin);
    this.changed();
    if (!this.env.DB) return;
    const l = await this.env.DB.prepare(
      'SELECT revision, deadline, status FROM leagues WHERE id = ?',
    )
      .bind(leagueId)
      .first<{ revision: number; deadline: number | null; status: string }>();
    if (!l) return this.ctx.storage.deleteAll();
    if (l.status !== 'active' || l.revision <= ((await this.ctx.storage.get<number>('told')) ?? 0))
      return;
    await this.ctx.storage.put('told', l.revision);
    await sendTurnNotices(
      this.env.DB,
      this.env,
      leagueId,
      'turn',
      origin ?? (await this.ctx.storage.get<string>('origin')),
    ).catch(() => 0);
    if (!l.deadline) return;
    const now = Date.now(),
      at = l.deadline - Math.min(REMIND_BEFORE, (l.deadline - now) / 4);
    await this.ctx.storage.put('remind', { revision: l.revision, at } satisfies Reminder);
    await this.ctx.storage.setAlarm(at);
  }

  /** Tells every open league page to load the league again. */
  changed() {
    for (const ws of this.ctx.getWebSockets())
      try {
        ws.send('changed');
      } catch {
        // a closing socket
      }
  }

  /** A league page's live connection (hibernates while nothing happens). */
  async fetch(request: Request) {
    if (request.headers.get('Upgrade') !== 'websocket')
      return new Response('Expected a WebSocket.', { status: 426 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (message === 'ping') ws.send('pong');
  }
  webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code === 1005 ? 1000 : code);
    } catch {
      // already closed
    }
  }

  /** The reminder before a turn's timer runs out, if that turn is still open. */
  async alarm() {
    const id = await this.ctx.storage.get<string>('league'),
      remind = await this.ctx.storage.get<Reminder>('remind');
    if (!id || !remind || !this.env.DB) return;
    await this.ctx.storage.delete('remind');
    const l = await this.env.DB.prepare('SELECT revision FROM leagues WHERE id = ?')
      .bind(id)
      .first<{ revision: number }>();
    if (l?.revision === remind.revision)
      await sendTurnNotices(
        this.env.DB,
        this.env,
        id,
        'reminder',
        await this.ctx.storage.get<string>('origin'),
      ).catch(() => 0);
  }
}

const stub = (env: Cloudflare.Env, id: string) =>
  env.LEAGUE_RUNNER!.get(env.LEAGUE_RUNNER!.idFromName(id));
const kick = (env: Cloudflare.Env, id: string, origin?: string) => stub(env, id).kick(id, origin);

/**
 * The league API's handle on the runner. A kick never holds up the request. `changed` tells
 * open league pages about something that isn't a new turn (a chat message or an online game).
 */
export const leagueRunner = (env: Cloudflare.Env, origin?: string) =>
  env.LEAGUE_RUNNER
    ? {
        kick: (id: string) => waitUntil(kick(env, id, origin).catch(() => {})),
        changed: (id: string) =>
          waitUntil(Promise.resolve(stub(env, id).changed()).catch(() => {})),
        // an online opponent is in the game
        invite: (id: string, user: string) =>
          waitUntil(sendLiveInvite(env.DB, env, id, user).catch(() => 0)),
      }
    : null;

/** A league page's live connection, handed to that league's runner. */
export async function leagueLive(request: Request, env: Cloudflare.Env, id: string) {
  if (!env.LEAGUE_RUNNER || !env.DB || !/^[\w-]{6,64}$/.test(id))
    return new Response('Not found', { status: 404 });
  // only the league's members (or anyone on a public league's board) hear it change
  configureIdentity({ trustSitesHeader: env.TRUST_SITES_IDENTITY === '1' });
  if (!(await canWatchLeague(request, env.DB, id)))
    return new Response('Not found', { status: 404 });
  return stub(env, id).fetch(request);
}

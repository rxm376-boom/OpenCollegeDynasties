// Rated quick game matchmaking (lib/quick-api.mjs). One Matchmaker Durable Object holds the
// players searching, each on a hibernating socket, and pairs them by rating (`pairUp`); the
// range widens the longer a player waits. A pair gets a fresh game code and a seat each, and
// then plays in a GameRoom like any quick game. An alarm checks again every couple of seconds
// only while someone is waiting, so an empty queue costs nothing.
import { DurableObject } from 'cloudflare:workers';
import { configureIdentity } from '../lib/identity.mjs';
import { createMatch, pairUp, queueEntry, quickSport } from '../lib/quick-api.mjs';

const CHECK_MS = 2000;
type Waiting = {
  id: string;
  user: string;
  username: string;
  rating: number;
  since: number;
  sport?: 'football' | 'mbb';
};

const randomText = (letters: string, n: number) => {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return [...b].map((x) => letters[x % letters.length]).join('');
};
const newCode = () => randomText('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 6);
const newToken = () => randomText('abcdef0123456789', 24);

export class Matchmaker extends DurableObject<Cloudflare.Env> {
  private waiting() {
    return this.ctx
      .getWebSockets()
      .map((ws) => ({ ws, p: ws.deserializeAttachment() as Waiting | null }))
      .filter((x): x is { ws: WebSocket; p: Waiting } => !!x.p);
  }

  async fetch(request: Request) {
    const p: Waiting = {
      id: newToken(),
      user: request.headers.get('X-User') || '',
      username: request.headers.get('X-Username') || '',
      rating: Number(request.headers.get('X-Rating')) || 0,
      since: Date.now(),
      sport: quickSport(request.headers.get('X-Quick-Sport')) ?? 'football',
    };
    // a second search from the same player replaces the first
    for (const { ws, p: o } of this.waiting())
      if (o.user === p.user)
        try {
          ws.serializeAttachment(null);
          ws.close(4000, 'Searching somewhere else');
        } catch {
          // already closed
        }
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment(p);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    pair[1].send(JSON.stringify({ t: 'searching', rating: p.rating }));
    await this.ctx.blockConcurrencyWhile(() => this.match());
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  private async match() {
    const all = this.waiting(),
      byId = new Map(all.map((x) => [x.p.id, x]));
    const pairs = pairUp(
      all.map((x) => x.p),
      Date.now(),
    ) as [Waiting, Waiting][];
    for (const [a, b] of pairs) {
      const code = newCode(),
        [home, away] = Math.random() < 0.5 ? [a, b] : [b, a];
      try {
        await createMatch(this.env.DB!, code, home.user, away.user, Date.now(), home.sport);
      } catch {
        continue;
      }
      for (const [me, them, seat] of [
        [home, away, 'home'],
        [away, home, 'away'],
      ] as const) {
        const ws = byId.get(me.id)!.ws;
        ws.serializeAttachment(null);
        try {
          ws.send(
            JSON.stringify({
              t: 'match',
              code,
              seat,
              token: newToken(),
              opponent: { username: them.username, rating: them.rating },
            }),
          );
          ws.close(1000, 'Matched');
        } catch {
          // the other device still gets the game; this coach's staff plays if they never come
        }
      }
    }
    if (this.waiting().length) await this.ctx.storage.setAlarm(Date.now() + CHECK_MS);
  }
  webSocketClose(ws: WebSocket, code: number) {
    ws.serializeAttachment(null);
    try {
      ws.close(code === 1005 ? 1000 : code);
    } catch {
      // already closed
    }
  }
  async alarm() {
    await this.ctx.blockConcurrencyWhile(() => this.match());
  }
}

/** The matchmaking queue's live connection: a signed-in player with a username. */
export async function matchmaking(request: Request, env: Cloudflare.Env) {
  if (!env.MATCHMAKER || !env.DB) return new Response('Not found', { status: 404 });
  configureIdentity({ trustSitesHeader: env.TRUST_SITES_IDENTITY === '1' });
  const sport = quickSport(new URL(request.url).searchParams.get('sport'));
  if (!sport) return new Response('Choose a sport.', { status: 400 });
  const entry = await queueEntry(request, env.DB, sport);
  if ('error' in entry) return new Response(entry.error, { status: entry.status });
  const headers = new Headers(request.headers);
  headers.set('X-User', entry.user);
  headers.set('X-Username', entry.username);
  headers.set('X-Rating', String(entry.rating));
  headers.set('X-Quick-Sport', sport);
  const stub = env.MATCHMAKER.get(
    env.MATCHMAKER.idFromName(sport === 'football' ? 'quick' : 'quick:mbb'),
  );
  return stub.fetch(new Request(request, { headers }));
}

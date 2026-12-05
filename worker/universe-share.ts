// Universe copies between players' devices (lib/dynasty/universe-share.ts). One UniverseShare
// Durable Object per online league and universe fingerprint. Devices that have the file
// wait here; a device that needs it is introduced to one of them, and the two talk directly over
// WebRTC. When a network blocks the direct link, the messages pass through here on their way.
// Nothing is ever stored: the room only knows who is connected right now.
import { DurableObject } from 'cloudflare:workers';
import { configureIdentity, requestUser } from '../lib/identity.mjs';

/** Under the platform's 1 MiB WebSocket message limit, with room for the envelope. */
const MAX_MESSAGE = 900_000;
type Device = { id: string; have: boolean; peer?: string };

export class UniverseShare extends DurableObject<Cloudflare.Env> {
  private devices() {
    return this.ctx
      .getWebSockets()
      .map((ws) => ({ ws, d: ws.deserializeAttachment() as Device | null }))
      .filter((x): x is { ws: WebSocket; d: Device } => !!x.d);
  }
  private send(ws: WebSocket, msg: unknown) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // a closing socket
    }
  }
  /** Introduces each waiting device to a device with the file, the least busy first. */
  private pair() {
    const all = this.devices(),
      haves = all.filter((x) => x.d.have),
      load = new Map(haves.map((x) => [x.d.id, 0]));
    for (const x of all)
      if (!x.d.have && x.d.peer) load.set(x.d.peer, (load.get(x.d.peer) ?? 0) + 1);
    for (const need of all.filter((x) => !x.d.have && !x.d.peer)) {
      const seed = haves.sort((a, b) => load.get(a.d.id)! - load.get(b.d.id)!)[0];
      if (!seed) {
        this.send(need.ws, { t: 'wait' });
        continue;
      }
      load.set(seed.d.id, load.get(seed.d.id)! + 1);
      need.ws.serializeAttachment({ ...need.d, peer: seed.d.id } satisfies Device);
      this.send(need.ws, { t: 'pair', peer: seed.d.id });
      this.send(seed.ws, { t: 'pair', peer: need.d.id });
    }
  }

  async fetch(request: Request) {
    const have = request.headers.get('X-Have') === '1',
      pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ id: crypto.randomUUID(), have } satisfies Device);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.pair();
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== 'string' || message.length > MAX_MESSAGE) return;
    const from = (ws.deserializeAttachment() as Device | null)?.id;
    let to: unknown;
    try {
      to = (JSON.parse(message) as { to?: unknown }).to;
    } catch {
      return;
    }
    const target = this.devices().find((x) => x.d.id === to);
    // passed on as sent, with the sender's id in front
    if (from && target) target.ws.send(`${from}\n${message}`);
  }

  webSocketClose(ws: WebSocket, code: number) {
    const gone = (ws.deserializeAttachment() as Device | null)?.id;
    try {
      ws.close(code === 1005 ? 1000 : code);
    } catch {
      // already closed
    }
    if (!gone) return;
    for (const x of this.devices())
      if (x.d.peer === gone) {
        // a device that was sending left: find another
        x.ws.serializeAttachment({ id: x.d.id, have: x.d.have } satisfies Device);
        this.send(x.ws, { t: 'gone', peer: gone });
      } else if (x.d.have) this.send(x.ws, { t: 'gone', peer: gone });
    this.pair();
  }
}

const KEY = /^u-[a-z0-9]{1,16}-[a-z0-9]{1,12}$/;
/**
 * A league universe room's connection: members, and anyone the league is open to (a public
 * league, or its invite code).
 */
export async function universeShare(request: Request, env: Cloudflare.Env) {
  if (!env.UNIVERSE_SHARE || !env.DB) return new Response('Not found', { status: 404 });
  const q = new URL(request.url).searchParams,
    league = q.get('league') || '',
    code = (q.get('code') || '').toUpperCase(),
    key = q.get('key') || '',
    headers = new Headers(request.headers);
  if (!KEY.test(key) || !/^lg-[a-f0-9]{20}$/.test(league))
    return new Response('Not found', { status: 404 });
  const l = await env.DB.prepare('SELECT visibility, invite_code FROM leagues WHERE id = ?')
    .bind(league)
    .first<{ visibility: string; invite_code: string }>();
  if (!l) return new Response('Not found', { status: 404 });
  if (l.visibility !== 'public' && code !== l.invite_code) {
    configureIdentity({ trustSitesHeader: env.TRUST_SITES_IDENTITY === '1' });
    const user = await requestUser(request, env.DB),
      member =
        user &&
        (await env.DB.prepare('SELECT 1 FROM league_members WHERE league_id = ? AND user_id = ?')
          .bind(league, user)
          .first());
    if (!member) return new Response('Join this league first.', { status: 403 });
  }
  headers.set('X-Have', q.get('have') === '1' ? '1' : '0');
  const stub = env.UNIVERSE_SHARE.get(env.UNIVERSE_SHARE.idFromName(league + ':' + key));
  return stub.fetch(new Request(request, { headers }));
}

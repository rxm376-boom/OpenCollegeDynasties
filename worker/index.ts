import handler from 'vinext/server/fetch-handler';
import { runWithConnectorBinding } from '../lib/connector-context';
import type { ConnectorBinding } from '../lib/connector-contract.mjs';
import { leagueLive } from './league-runner';
import { gameRoom } from './game-room';
import { universeShare } from './universe-share';
import { matchmaking } from './matchmaker';

export { LeagueRunner } from './league-runner';
export { GameRoom } from './game-room';
export { UniverseShare } from './universe-share';
export { Matchmaker } from './matchmaker';

/** The broadcast voice library from R2. Clips are named by content hash, so they cache forever;
 * the manifest is revalidated so a rebuilt library shows up. */
async function voice(key: string, env: Cloudflare.Env) {
  if (!env.VOICE || !/^[\w./-]+$/.test(key) || key.includes('..'))
    return new Response('Not found', { status: 404 });
  const object = await env.VOICE.get(key);
  if (!object) return new Response('Not found', { status: 404 });
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set(
    'cache-control',
    key.endsWith('.json') ? 'public, max-age=300' : 'public, max-age=31536000, immutable',
  );
  return new Response(object.body, { headers });
}

/** Browser protections on every page and API answer the Worker sends. */
const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
export function secure(response: Response) {
  // WebSocket upgrades and redirects keep their own headers.
  if (response.status === 101 || response.webSocket) return response;
  const out = new Response(response.body, response);
  for (const [k, v] of Object.entries(SECURITY_HEADERS))
    if (!out.headers.has(k)) out.headers.set(k, v);
  return out;
}

const worker = {
  async fetch(
    request: Request,
    env: Cloudflare.Env,
    ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>,
  ) {
    const url = new URL(request.url),
      path = url.pathname;
    // One address for the site, so sign-ins and saves never split between two hosts.
    if (url.hostname.startsWith('www.')) {
      url.hostname = url.hostname.slice(4);
      return Response.redirect(url.href, 301);
    }
    if (path.startsWith('/voice/')) return secure(await voice(path.slice('/voice/'.length), env));
    const live = /^\/api\/leagues\/([^/]+)\/live$/.exec(path);
    if (live && request.headers.get('Upgrade') === 'websocket')
      return leagueLive(request, env, live[1]);
    if (path === '/api/rooms/live' && request.headers.get('Upgrade') === 'websocket')
      return gameRoom(request, env);
    if (path === '/api/universe-share/live' && request.headers.get('Upgrade') === 'websocket')
      return universeShare(request, env);
    if (path === '/api/quick/queue' && request.headers.get('Upgrade') === 'websocket')
      return matchmaking(request, env);
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: 'request_context_expired' };
          return preview.getContext?.() ?? { status: 'binding_unavailable' };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return {
              status: 'request_context_expired',
              message: 'This request has expired. Please try again.',
            };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    return secure(await runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx)));
  },
};

export default worker;

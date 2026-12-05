import { env } from 'cloudflare:workers';
import { dynastyAPI } from '../../../lib/dynasty-api.mjs';
import { authAPI } from '../../../lib/auth-api.mjs';
import { leagueAPI } from '../../../lib/league-api.mjs';
import { notifyAPI } from '../../../lib/notify-api.mjs';
import { friendsAPI } from '../../../lib/friends-api.mjs';
import { quickAPI } from '../../../lib/quick-api.mjs';
import { eventsAPI, recordEvent } from '../../../lib/events-api.mjs';
import { configureIdentity } from '../../../lib/identity.mjs';
import { leagueRunner } from '../../../worker/league-runner';
import data from '../../../lib/dynasty/data.json';
import hoops from '../../../lib/dynasty/hoops-data.json';
export const dynamic = 'force-dynamic';
// Seats: a school. Conference seats ('conf:c<n>' by position in the league's map, 'conf:h:<short>'
// for a basketball conference) are checked against the league's own world when it starts.
const schools = data.schools.map((s) => s.name);
const hoopsSchools = { mbb: Object.keys(hoops.mbb.teams) };
const route = (request: Request, path: string) => {
  if (/^\/api\/(session|auth)(\/|$)/.test(path)) return authAPI(request, env.DB, env);
  if (/^\/api\/leagues(\/|$)/.test(path))
    return leagueAPI(
      request,
      env.DB,
      env.SAVES,
      schools,
      leagueRunner(env, new URL(request.url).origin),
      hoopsSchools,
    );
  if (/^\/api\/friends(\/|$)/.test(path)) return friendsAPI(request, env.DB, env);
  if (/^\/api\/quick(\/|$)/.test(path)) return quickAPI(request, env.DB);
  if (/^\/api\/notify(\/|$)/.test(path)) return notifyAPI(request, env.DB, env);
  if (/^\/api\/dynast(?:ies|y-shared)(\/|$)/.test(path))
    return dynastyAPI(request, env.DB, env.SAVES);
  if (path === '/api/events') return eventsAPI(request, env.EVENTS);
  return Response.json({ error: 'Not found.' }, { status: 404 });
};
const dispatch = async (request: Request) => {
  configureIdentity({ trustSitesHeader: env.TRUST_SITES_IDENTITY === '1' });
  const path = new URL(request.url).pathname,
    response = (await route(request, path)) as Response;
  // Server failures are counted by API area, without ids from the path.
  if (response.status >= 500)
    recordEvent(
      env.EVENTS,
      'api_error',
      request.method + ' ' + path.split('/').slice(0, 3).join('/') + ' ' + response.status,
    );
  return response;
};
export const GET = dispatch,
  PUT = dispatch,
  POST = dispatch,
  DELETE = dispatch;

// Product events and errors, written to Workers Analytics Engine (the EVENTS dataset) so the
// funnel (open, create, first season, sign-in, leagues), device speed and failures can be
// queried with SQL. Events are anonymous: no account, email or save content is recorded.
// Each data point: blob1 name, blob2 detail, blob3 source ('client' or 'server'), blob4 the
// signed-in flag; double1 a number (a duration in ms or a count); index1 the name.
export const EVENTS = new Set([
  // funnel
  'app_open',
  'dynasty_created',
  'season_started',
  'season_completed',
  'signin_clicked',
  'league_created',
  'league_joined',
  // speed: value is milliseconds
  'action_ms',
  'league_step_ms',
  // failures
  'client_error',
  'save_error',
  'sim_error',
  'api_error',
  'league_step_error',
  // members' re-plays of a league turn disagreed with each other: a game that isn't the same everywhere
  'league_check_split',
]);
const MAX_BATCH = 20,
  MAX_DETAIL = 200;
const clean = (v) =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_DETAIL) : '';

/** Writes one event; a missing dataset (local runs, tests) makes this a no-op. */
export function recordEvent(
  dataset,
  name,
  detail = '',
  value = 0,
  source = 'server',
  signedIn = '',
) {
  if (!dataset || !EVENTS.has(name)) return;
  try {
    dataset.writeDataPoint({
      blobs: [name, clean(detail), source, signedIn],
      doubles: [Number.isFinite(value) ? value : 0],
      indexes: [name],
    });
  } catch {
    // Analytics never break a request.
  }
}

/** POST /api/events with `{ events: [{ name, detail?, value? }], signedIn? }` from the game. */
export async function eventsAPI(request, dataset) {
  if (request.method !== 'POST') return Response.json({ error: 'Not found.' }, { status: 404 });
  const url = new URL(request.url);
  if (request.headers.get('Origin') && request.headers.get('Origin') !== url.origin)
    return Response.json({ error: 'Cross-origin writes are not allowed.' }, { status: 403 });
  const text = await request.text().catch(() => '');
  if (text.length > 16000) return Response.json({ error: 'Too large.' }, { status: 413 });
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json({ error: 'Invalid events.' }, { status: 400 });
  }
  const events = Array.isArray(body?.events) ? body.events.slice(0, MAX_BATCH) : [];
  for (const e of events)
    if (e && typeof e.name === 'string')
      recordEvent(
        dataset,
        e.name,
        e.detail,
        Number(e.value) || 0,
        'client',
        body.signedIn ? '1' : '0',
      );
  return new Response(null, { status: 204 });
}

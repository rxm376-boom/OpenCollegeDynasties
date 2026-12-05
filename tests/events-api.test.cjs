// Product events: the game's batched events and server failures go to Analytics Engine.
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('events are allow-listed, trimmed, batched and anonymous', async () => {
  const { eventsAPI, recordEvent } = await import('../lib/events-api.mjs'),
    points = [],
    dataset = { writeDataPoint: (p) => points.push(p) };
  const send = (body, init = {}) =>
    eventsAPI(
      new Request('https://game.test/api/events', {
        method: 'POST',
        body: typeof body === 'string' ? body : JSON.stringify(body),
        ...init,
      }),
      dataset,
    );
  assert.equal(
    (
      await send({
        signedIn: true,
        events: [
          { name: 'dynasty_created', detail: 'ad ·  football ', value: 812.4 },
          { name: 'not_an_event' },
          { name: 'client_error', detail: 'x'.repeat(500) },
        ],
      })
    ).status,
    204,
  );
  assert.deepEqual(points[0], {
    blobs: ['dynasty_created', 'ad · football', 'client', '1'],
    doubles: [812.4],
    indexes: ['dynasty_created'],
  });
  assert.equal(points.length, 2, 'unknown names are dropped');
  assert.equal(points[1].blobs[1].length, 200);
  await send({ events: Array.from({ length: 50 }, () => ({ name: 'app_open' })) });
  assert.equal(points.length, 22, 'at most 20 per batch');
  assert.equal((await send('nope')).status, 400);
  assert.equal(
    (await send({ events: [] }, { headers: { Origin: 'https://other.test' } })).status,
    403,
  );
  assert.equal((await eventsAPI(new Request('https://game.test/api/events'), dataset)).status, 404);
  recordEvent(undefined, 'api_error', 'no dataset is fine');
  recordEvent(dataset, 'league_step_ms', 'Week 3', 5400);
  assert.deepEqual(points.at(-1).blobs.slice(0, 3), ['league_step_ms', 'Week 3', 'server']);
});

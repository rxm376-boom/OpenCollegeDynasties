import fs from 'node:fs';
import path from 'node:path';
const job = JSON.parse(fs.readFileSync(process.argv[2]));
fs.mkdirSync(job.output, { recursive: true });
const target =
  (await (await fetch('http://127.0.0.1:18881/json/list')).json()).find(
    (t) => t.url === 'http://127.0.0.1:18880/',
  ) ||
  (await (
    await fetch('http://127.0.0.1:18881/json/new?http://127.0.0.1:18880/', { method: 'PUT' })
  ).json());
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r, j) => {
  ws.onopen = r;
  ws.onerror = j;
});
let id = 0;
const pending = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    m.error ? p.reject(m.error) : p.resolve(m.result);
  }
};
const call = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const n = ++id;
    pending.set(n, { resolve, reject });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const evaluate = async (expression) => {
  const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw Error(JSON.stringify(r.exceptionDetails));
  return r.result.value;
};
try {
  await call('Runtime.enable');
  await call('Page.reload', { ignoreCache: true });
  for (let i = 0; i < 200; i++) {
    if (await evaluate('typeof window.prepareSequence==="function"&&window.ready===true')) break;
    await new Promise((r) => setTimeout(r, 100));
    if (i === 199) throw Error('Sequence viewer did not initialize');
  }
  const definition = JSON.parse(fs.readFileSync(job.sequence));
  const plan = await evaluate('window.prepareSequence(' + JSON.stringify(definition) + ')');
  fs.writeFileSync(path.join(job.output, 'plan.json'), JSON.stringify(plan, null, 2) + '\n');
  if (job.qa) {
    const qa = await evaluate('window.checkSequence()');
    fs.writeFileSync(path.join(job.output, 'checks.json'), JSON.stringify(qa, null, 2) + '\n');
    console.log(JSON.stringify(qa));
  }
  const samples = job.times || [
    0,
    0.5,
    1.35,
    1.6,
    1.85,
    plan.passRelease,
    plan.catchTime + 0.06,
    plan.shotRelease - 0.12,
    plan.shotRelease + 0.1,
    plan.shotRelease + 0.8,
    plan.duration - 0.05,
  ];
  const metadata = [];
  if (job.video) {
    const fps = job.fps || 24,
      rate = job.rate || 1;
    for (let i = 0; i <= Math.ceil((plan.duration * fps) / rate); i++) {
      const time = Math.min(plan.duration, (i * rate) / fps),
        r = await evaluate(
          'window.sequenceFrame({time:' +
            time +
            ',view:' +
            JSON.stringify(job.view || 'wide') +
            '})',
        );
      fs.writeFileSync(
        path.join(job.output, 'frame-' + String(i).padStart(5, '0') + '.jpg'),
        Buffer.from(r.jpeg, 'base64'),
      );
      delete r.jpeg;
      metadata.push(r);
      if (i % 48 === 0) console.log('frame', i);
    }
  } else
    for (let i = 0; i < samples.length; i++) {
      const r = await evaluate(
        'window.sequenceFrame({time:' +
          samples[i] +
          ',view:' +
          JSON.stringify(job.view || 'wide') +
          '})',
      );
      fs.writeFileSync(
        path.join(job.output, 'sample-' + String(i).padStart(2, '0') + '.jpg'),
        Buffer.from(r.jpeg, 'base64'),
      );
      delete r.jpeg;
      metadata.push(r);
    }
  fs.writeFileSync(path.join(job.output, 'frames.json'), JSON.stringify(metadata, null, 2) + '\n');
  console.log(JSON.stringify(plan));
} finally {
  ws.close();
}

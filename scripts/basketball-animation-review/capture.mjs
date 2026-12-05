import fs from 'node:fs';
import path from 'node:path';
const job = JSON.parse(fs.readFileSync(process.argv[2]));
fs.mkdirSync(job.output, { recursive: true });
const targets = await (await fetch('http://127.0.0.1:18881/json/list')).json();
const target =
  targets.find((t) => t.type === 'page' && t.url === 'http://127.0.0.1:18880/') ||
  (await (
    await fetch('http://127.0.0.1:18881/json/new?http://127.0.0.1:18880/', { method: 'PUT' })
  ).json());
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});
let id = 0;
const pending = new Map();
ws.onmessage = (e) => {
  const r = JSON.parse(e.data);
  if (r.id) {
    const p = pending.get(r.id);
    pending.delete(r.id);
    r.error ? p.reject(r.error) : p.resolve(r.result);
  }
};
const call = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const seq = ++id;
    pending.set(seq, { resolve, reject });
    ws.send(JSON.stringify({ id: seq, method, params }));
  });
const evaluate = async (expression) => {
  const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw Error(JSON.stringify(r.exceptionDetails));
  return r.result.value;
};
try {
  await call('Runtime.enable');
  for (let i = 0; i < 200; i++) {
    if (await evaluate('window.ready===true')) break;
    if (i === 199) throw Error('Viewer not ready');
    await new Promise((r) => setTimeout(r, 100));
  }
  const results = [];
  for (const spec of job.specs) {
    const stem = spec.key.replaceAll('/', '__');
    const r = await evaluate('window.review(' + JSON.stringify(spec) + ')');
    fs.writeFileSync(path.join(job.output, stem + '.jpg'), Buffer.from(r.jpeg, 'base64'));
    delete r.jpeg;
    fs.writeFileSync(path.join(job.output, stem + '.json'), JSON.stringify(r, null, 2) + '\n');
    results.push(r);
    console.log(spec.key, r.duration);
  }
  fs.writeFileSync(
    path.join(job.output, 'capture-report.json'),
    JSON.stringify(results, null, 2) + '\n',
  );
} finally {
  ws.close();
}

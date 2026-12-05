// Self and total time by function from one CPU profile written by year-one.cjs.
// Usage: node scripts/perf/profile-top.cjs <file.cpuprofile> [rows]
const p = JSON.parse(require('node:fs').readFileSync(process.argv[2])),
  rows = Number(process.argv[3]) || 30;
const byId = new Map(p.nodes.map((n) => [n.id, n])),
  parent = new Map(),
  spent = new Map();
for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
p.samples.forEach((s, i) => spent.set(s, (spent.get(s) || 0) + (p.timeDeltas[i] || 0)));
const key = (n) =>
  n.callFrame.functionName + ' ' + n.callFrame.url.split('/').pop() + ':' + n.callFrame.lineNumber;
const self = new Map(),
  total = new Map();
for (const [id, t] of spent) {
  const k = key(byId.get(id));
  self.set(k, (self.get(k) || 0) + t);
  const seen = new Set();
  for (let c = id; c !== undefined; c = parent.get(c)) {
    const ck = key(byId.get(c));
    if (seen.has(ck)) continue;
    seen.add(ck);
    total.set(ck, (total.get(ck) || 0) + t);
  }
}
const top = (m) =>
  [...m]
    .sort((a, b) => b[1] - a[1])
    .slice(0, rows)
    .map(([k, v]) => (v / 1e6).toFixed(2) + 's ' + k)
    .join('\n');
console.log('SELF\n' + top(self) + '\nTOTAL\n' + top(total));

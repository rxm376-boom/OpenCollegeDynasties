#!/usr/bin/env node
// Builds the voice library for the broadcast's open and close (lib/dynasty/broadcast-show.ts):
// every line the show can say, rendered once as a whole sentence with DeepInfra chatterbox-turbo
// (Ziggy calls it, Nova is the analyst), checked with Whisper, trimmed and level-matched. Games
// then cost nothing to voice. Output is a folder of MP3s plus manifest.json, uploaded to the
// R2 bucket the worker serves at /voice/show/ (docs/DEPLOYMENT.md).
//
//   node scripts/build-show-voice.mjs --estimate        count lines, characters, cost and size
//   node scripts/build-show-voice.mjs                   render everything not yet cached
//   node scripts/build-show-voice.mjs --lines a.json    render only these line ids (a sample)
//   node scripts/build-show-voice.mjs --upload          upload the library to $CFB_VOICE_BUCKET
//   options: --out DIR (default .voice-library/show), --concurrency N, --limit N
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync, spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const args = process.argv.slice(2),
  flag = (name, fallback) => {
    const i = args.indexOf('--' + name);
    return i < 0 ? fallback : args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true;
  };
const out = path.resolve(flag('out', '.voice-library/show')),
  concurrency = Number(flag('concurrency', 8)),
  limit = Number(flag('limit', Infinity));

// Optional offline generation uses the operator's own credentials and voices.
const KEY = process.env.DEEPINFRA_API_KEY;
const VOICES = { pbp: process.env.VOICE_PBP, color: process.env.VOICE_COLOR };
const MODEL = 'ResembleAI/chatterbox-turbo',
  PRICE_PER_MILLION_CHARS = 1;

if (flag('upload', false)) {
  const bucket = process.env.CFB_VOICE_BUCKET;
  if (!bucket) throw Error('Set CFB_VOICE_BUCKET to the R2 bucket name (docs/DEPLOYMENT.md).');
  const files = fs.readdirSync(out).filter((f) => f.endsWith('.mp3'));
  // Clips are named by their content hash, so they never change once uploaded; the manifest
  // goes last so it never points at a clip that isn't there yet.
  for (const [i, f] of [...files, 'manifest.json'].entries()) {
    const type = f.endsWith('.json') ? 'application/json' : 'audio/mpeg';
    execFileSync(
      'npx',
      ['wrangler', 'r2', 'object', 'put', `${bucket}/show/${f}`, '--file', path.join(out, f),
        '--content-type', type, '--remote'],
      { stdio: 'pipe' },
    );
    if ((i + 1) % 100 === 0) console.log(i + 1 + ' uploaded');
  }
  console.log(`Uploaded ${files.length} clips and the manifest to ${bucket}/show/`);
  process.exit(0);
}

// Compile the show module and the game data it is about.
const build = path.resolve('.sites-runtime/show-voice-build');
execFileSync(
  process.execPath,
  ['node_modules/typescript/bin/tsc', '--module', 'commonjs', '--target', 'ES2022',
    '--esModuleInterop', '--resolveJsonModule', '--skipLibCheck', '--outDir', build,
    'lib/dynasty/broadcast-show.ts', 'lib/dynasty/rivalry-catalog.ts'],
  { stdio: 'inherit' },
);
fs.writeFileSync(path.join(build, 'package.json'), '{"type":"commonjs"}');
const Show = require(path.join(build, 'broadcast-show.js')),
  { TROPHY_NAMES } = require(path.join(build, 'rivalry-catalog.js')),
  data = require('../lib/dynasty/data.json');
// Bowl names live in postseason.ts, which pulls in the whole engine; read them from the source.
const bowls = [
  ...fs
    .readFileSync('lib/dynasty/postseason.ts', 'utf8')
    .split('const BOWLS')[1]
    .split('];')[0]
    .matchAll(/\['([^']+)', '[^']*', \d+\]/g),
].map((m) => m[1]);
const conferences = [...new Set(Object.values(data.alignments).flatMap((a) => Object.keys(a)))];
const catalog = {
  schools: data.schools.map((s) => s.name),
  trophies: TROPHY_NAMES,
  events: [...bowls, ...conferences.map((c) => c + ' Championship')],
};
let lines = Show.showCatalog(catalog);
if (flag('lines', false)) {
  const want = new Set(JSON.parse(fs.readFileSync(flag('lines'), 'utf8')));
  lines = lines.filter((l) => want.has(l.id));
}
const chars = lines.reduce((n, l) => n + l.text.length, 0);

if (flag('estimate', false)) {
  const seconds = chars / 14 + lines.length * 0.3;
  console.log(
    JSON.stringify(
      {
        lines: lines.length,
        characters: chars,
        schools: catalog.schools.length,
        trophies: catalog.trophies.length,
        events: catalog.events.length,
        audioMinutes: Math.round(seconds / 60),
        librarySizeMB: +((seconds * 6000) / 1e6).toFixed(1),
        costUSD: +((chars / 1e6) * PRICE_PER_MILLION_CHARS).toFixed(2),
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

async function retry(fn, tries = 5) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (error) {
      if (i >= tries - 1) throw error;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
    }
  }
}
async function synth(line, attempt) {
  if (!KEY || !VOICES.pbp || !VOICES.color)
    throw Error('Set DEEPINFRA_API_KEY, VOICE_PBP and VOICE_COLOR before generating audio.');
  const excited = /!/.test(line.text);
  return retry(async () => {
    const res = await fetch('https://api.deepinfra.com/v1/inference/' + MODEL, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: line.text,
        voice_id: VOICES[line.speaker],
        response_format: 'mp3',
        // A fixed seed keeps timbre and pacing consistent from line to line.
        seed: 1234 + attempt * 97,
        exaggeration: excited ? 0.62 : line.speaker === 'pbp' ? 0.5 : 0.4,
        temperature: 0.6,
      }),
    });
    if (!res.ok) throw Error('DeepInfra ' + res.status + ': ' + (await res.text()).slice(0, 200));
    const body = await res.json();
    return Buffer.from(String(body.audio).split(',', 2)[1], 'base64');
  });
}
// Whisper hears the clip back; a clip that drops, adds or garbles words is rendered again.
const words = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9& ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
async function heard(audio) {
  return retry(async () => {
    const form = new FormData();
    form.append('audio', new Blob([audio], { type: 'audio/mpeg' }), 'clip.mp3');
    const res = await fetch(
      'https://api.deepinfra.com/v1/inference/openai/whisper-large-v3-turbo',
      { method: 'POST', headers: { Authorization: 'Bearer ' + KEY }, body: form },
    );
    if (!res.ok) throw Error('Whisper ' + res.status);
    return String((await res.json()).text || '');
  });
}
// Silence trimmed, a short tail kept, mono, level-matched, 48 kbps.
function clean(raw) {
  const r = spawnSync(
    'ffmpeg',
    ['-v', 'error', '-i', 'pipe:0', '-af',
      'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.03,' +
        'areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.12,areverse,' +
        'silenceremove=stop_periods=-1:stop_duration=0.45:stop_threshold=-45dB:stop_silence=0.35,' +
        'loudnorm=I=-16:TP=-1.5:LRA=9',
      '-ac', '1', '-ar', '24000', '-b:a', '48k', '-f', 'mp3', 'pipe:1'],
    { input: raw, maxBuffer: 64 << 20 },
  );
  if (r.status !== 0 || !r.stdout.length) throw Error('ffmpeg: ' + r.stderr);
  return r.stdout;
}
const seconds = (file) =>
  Number(
    execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])
      .toString()
      .trim(),
  );

fs.mkdirSync(out, { recursive: true });
const fileFor = (l) =>
  crypto
    .createHash('sha1')
    .update([MODEL, VOICES[l.speaker], l.text].join('|'))
    .digest('hex')
    .slice(0, 14) + '.mp3';
const manifestPath = path.join(out, 'manifest.json'),
  old = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : null,
  manifest = { version: 1, lines: { ...(old?.lines || {}) }, ...catalog };
const todo = lines.filter((l) => !fs.existsSync(path.join(out, fileFor(l)))).slice(0, limit);
console.log(
  `${lines.length} lines (${chars} characters), ${lines.length - todo.length} already rendered, rendering ${todo.length}`,
);
let done = 0,
  failed = 0,
  retried = 0;
async function worker() {
  while (todo.length) {
    const l = todo.shift();
    try {
      let best = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        const audio = clean(await synth(l, attempt)),
          want = words(l.text),
          got = words(await heard(audio)),
          // Spacing differences ("ball game" for "ballgame") are not misreads.
          letters = (w) => [...w.join('')],
          miss = Math.min(
            distance(want, got) / want.length,
            distance(letters(want), letters(got)) / letters(want).length,
          );
        if (!best || miss < best.miss) best = { audio, miss };
        if (miss <= 0.12) break;
        retried++;
      }
      if (best.miss > 0.34) throw Error('Whisper heard it wrong (' + Math.round(best.miss * 100) + '%)');
      fs.writeFileSync(path.join(out, fileFor(l)), best.audio);
    } catch (error) {
      failed++;
      console.error('Failed', l.id, JSON.stringify(l.text), String(error.message || error).slice(0, 200));
    }
    if (++done % 100 === 0) console.log(done + ' rendered');
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));
for (const l of lines) {
  const f = fileFor(l),
    p = path.join(out, f);
  if (fs.existsSync(p)) manifest.lines[l.id] = [f, +seconds(p).toFixed(2)];
}
// Drop entries whose clip is gone (a line's text changed, so it has a new file).
for (const [id, [f]] of Object.entries(manifest.lines))
  if (!fs.existsSync(path.join(out, f))) delete manifest.lines[id];
fs.writeFileSync(manifestPath, JSON.stringify(manifest));
console.log(
  `Done: ${Object.keys(manifest.lines).length} lines in the manifest, ${failed} failed, ${retried} re-rendered after the Whisper check.`,
);
if (failed) process.exitCode = 1;

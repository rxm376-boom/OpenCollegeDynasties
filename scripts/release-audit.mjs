import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const releaseRoots = [
  '.github', '.dockerignore', '.gitignore', '.npmrc', '.prettierignore', '.prettierrc.json',
  '.env.example', '.dev.vars.example', 'AGENTS.md', 'LICENSE', 'README.md', 'CONTRIBUTING.md',
  'SECURITY.md', 'THIRD_PARTY_NOTICES.md', 'DESIGN_SYSTEM.md', 'app', 'audio-library', 'components', 'db',
  'docs', 'drizzle', 'examples', 'hooks', 'lib', 'public', 'scripts', 'tests', 'vendor', 'worker',
  'cloudflare-env.d.ts', 'components.json', 'drizzle.config.ts', 'eslint.config.mjs',
  'next.config.ts', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml',
  'postcss.config.mjs', 'tsconfig.json', 'vite.config.ts',
];
const excluded = /(^|\/)(?:\.git|node_modules|\.next|\.wrangler|\.sites-runtime|\.openai|\.agents|\.codex|dist|coverage|outputs|work|public-release|__pycache__)(\/|$)|^docs\/(?:screenshots|basketball-visual-review|balance)(\/|$)/;
const privateFile = /(?:^|\/)(?:\.env(?:\..*)?|\.dev\.vars(?:\..*)?)$|\.(?:pem|key|p12|pfx|sqlite3?|db|log|tsbuildinfo|pyc)$/i;
export function releaseFiles(root) {
  const files = [];
  function walk(relative) {
    if (excluded.test(relative)) return;
    if (privateFile.test(relative) && !['.env.example', '.dev.vars.example'].includes(relative)) return;
    const file = path.join(root, relative);
    let stat;
    try { stat = fs.lstatSync(file); } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    if (stat.isSymbolicLink()) throw new Error(`Release cannot include a symlink: ${relative}`);
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(file).sort()) walk(relative + '/' + name);
    } else if (stat.isFile()) files.push(relative);
  }
  for (const relative of releaseRoots) walk(relative);
  return files.sort();
}
const rules = [
  ['cloud-token', /\bcfut_[A-Za-z0-9_-]{20,}/g],
  ['provider-token', /\b(?:sk-(?:di|proj|ant|live)-|github_pat_|gh[pousr]_|xox[baprs]-)[A-Za-z0-9_-]{15,}/g],
  ['aws-key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ['google-key', /\bAIza[A-Za-z0-9_-]{30,}/g],
  ['private-key', /-----BEGIN (?:[A-Z0-9]+ )?PRIVATE KEY-----/g],
  ['personal-email', /\b[\w.+-]+@(?:gmail|hotmail|outlook|yahoo|icloud)\.com\b/gi],
  ['private-hosting-project', /\bappgprj_[A-Za-z0-9]+/g],
  ['legacy-external-engine', /https?:\/\/[^\s'"<>]*football-v2[^\s'"<>]*/gi],
  ['hardcoded-credential', /\b(?:CLOUDFLARE_API_TOKEN|DEEPINFRA_API_KEY|VAPID_PRIVATE_KEY|CLIENT_SECRET)\s*[:=]\s*['"][A-Za-z0-9_./+=-]{16,}['"]/g],
];
export function auditRelease(root) {
  const files = releaseFiles(root);
  const findings = [];
  for (const relative of files) {
    if (/\.(?:exe|dll|iso)$/i.test(relative))
      findings.push({ file: relative, rule: 'non-source-payload' });
    if (/(^|\/)(?:recovered-football|native-basketball|port)(\/|$)/i.test(relative))
      findings.push({ file: relative, rule: 'experimental-source' });
    const bytes = fs.readFileSync(path.join(root, relative));
    const content = bytes.toString('utf8');
    if (['.env.example', '.dev.vars.example'].includes(relative)) {
      content.split('\n').forEach((line, index) => {
        if (/^\s*#/.test(line)) return;
        const assignment = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/.exec(line);
        if (assignment && /TOKEN|SECRET|PASSWORD|API_KEY|PRIVATE_KEY/.test(assignment[1]) &&
            assignment[2].replace(/^['"]|['"]$/g, '').trim())
          findings.push({ file: relative, rule: 'populated-secret-template', line: index + 1 });
      });
    }
    for (const [rule, pattern] of rules) {
      // Required third-party license attribution is not the project owner's personal data.
      if (rule === 'personal-email' && relative === 'public/fonts/OFL.txt') continue;
      pattern.lastIndex = 0;
      for (const match of content.matchAll(pattern)) {
        findings.push({ file: relative, rule, line: content.slice(0, match.index).split('\n').length });
      }
    }
  }
  return { files: files.length, bytes: files.reduce((n, p) => n + fs.statSync(path.join(root, p)).size, 0), findings };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(process.argv[2] || '.');
  const report = auditRelease(root);
  console.log(JSON.stringify(report, null, 2)); // Rules/locations only; never prints matching secrets.
  if (report.findings.length) process.exitCode = 1;
}

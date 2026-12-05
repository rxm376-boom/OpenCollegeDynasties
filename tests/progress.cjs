// Milestones for a test run a person can watch while it goes: one timestamped line each (Eastern
// time) in .sites-runtime/test-logs/progress.txt, which the runner (scripts/test.mjs) starts
// afresh and prints as each line comes. Never part of what a test checks.
const fs = require('node:fs'),
  path = require('node:path');
const FILE = path.resolve(__dirname, '../.sites-runtime/test-logs/progress.txt');
function progress(what) {
  const at = new Date().toLocaleTimeString('en-US', { timeZone: 'America/New_York' });
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.appendFileSync(FILE, `${at}  ${what}\n`);
}
progress.FILE = FILE;
module.exports = progress;

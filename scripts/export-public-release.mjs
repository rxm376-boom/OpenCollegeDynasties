import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { auditRelease, releaseFiles } from './release-audit.mjs';

export function exportRelease(root, target) {
  root = fs.realpathSync(root);
  target = path.resolve(target);
  const parent = fs.realpathSync(path.dirname(target));
  const resolvedTarget = path.join(parent, path.basename(target));
  if (root === resolvedTarget || root.startsWith(resolvedTarget + path.sep) || resolvedTarget.startsWith(root + path.sep))
    throw new Error('Choose a new output directory, not the source or its parent.');
  if (fs.existsSync(target)) throw new Error('Output already exists; choose an empty new path.');
  const report = auditRelease(root);
  if (report.findings.length) throw new Error('Release audit failed. Run pnpm release:audit for file/rule locations.');
  const files = releaseFiles(root);
  fs.mkdirSync(target);
  const manifest = [];
  try {
    for (const relative of files) {
      const source = path.join(root, relative), destination = path.join(target, relative);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
      fs.chmodSync(destination, fs.statSync(source).mode & 0o777);
      manifest.push({ path: relative, sha256: crypto.createHash('sha256').update(fs.readFileSync(destination)).digest('hex') });
    }
    const exportedReport = auditRelease(target);
    if (exportedReport.findings.length) throw new Error('Exported copy failed its release audit.');
    fs.writeFileSync(path.join(target, 'RELEASE_MANIFEST.json'), JSON.stringify(manifest, null, 2) + '\n');
    return exportedReport;
  } catch (error) {
    fs.rmSync(target, { recursive: true, force: true });
    throw error;
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const output = process.argv[2];
  if (!output) throw new Error('Usage: pnpm release:export /path/to/new-output-directory');
  console.log(JSON.stringify(exportRelease(process.cwd(), output), null, 2));
  console.log('History-free export ready. No repository was initialized or published.');
}

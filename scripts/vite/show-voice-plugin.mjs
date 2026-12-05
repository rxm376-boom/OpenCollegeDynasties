// Local dev: serves the broadcast voice library built by scripts/build-show-voice.mjs from
// .voice-library/ at /voice/, the path the deployed worker serves from R2.
import fs from 'node:fs';
import path from 'node:path';

export function showVoicePreview(root = '.voice-library') {
  return {
    name: 'show-voice-preview',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url || '').split('?')[0];
        if (!url.startsWith('/voice/')) return next();
        const base = path.resolve(root),
          file = path.resolve(base, decodeURIComponent(url.slice('/voice/'.length)));
        if (!file.startsWith(base + path.sep) || !fs.existsSync(file)) {
          res.statusCode = 404;
          return res.end();
        }
        res.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : 'audio/mpeg');
        res.setHeader('Cache-Control', 'no-cache');
        fs.createReadStream(file).pipe(res);
      });
    },
  };
}

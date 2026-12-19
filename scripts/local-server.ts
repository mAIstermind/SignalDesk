import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { handleApiRequest } from './api-adapter';

/** Local preview of a built app: serves dist/ + the same serverless router on :3000. */
const distDir = path.resolve(process.cwd(), 'dist');
const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
};

const server = http.createServer((req, res) => {
  if ((req.url || '').startsWith('/api/')) {
    void handleApiRequest(req, res).catch((err: unknown) => {
      res.statusCode = 500;
      res.end(err instanceof Error ? err.message : 'Unexpected error');
    });
    return;
  }
  const requested = decodeURIComponent((req.url || '/').split('?')[0]);
  const safePath = path.normalize(requested).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
  const candidate = path.join(distDir, safePath);
  const file =
    fs.existsSync(candidate) && fs.statSync(candidate).isFile()
      ? candidate
      : path.join(distDir, 'index.html');
  if (!fs.existsSync(file)) {
    res.statusCode = 404;
    res.end('Build output not found. Run npm run build first.');
    return;
  }
  res.setHeader('Content-Type', contentTypes[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});

server.listen(3000, '0.0.0.0', () => {
  console.log('SignalDesk local preview running on http://localhost:3000');
});

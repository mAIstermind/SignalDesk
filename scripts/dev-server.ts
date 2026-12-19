import http from 'node:http';
import { createServer as createViteServer } from 'vite';
import { handleApiRequest } from './api-adapter';

/** Local development only: Vite on :3000 proxies /api to the serverless-compatible router on :3001. */
async function start(): Promise<void> {
  const apiServer = http.createServer((req, res) => {
    void handleApiRequest(req, res).catch((err: unknown) => {
      res.statusCode = 500;
      res.end(err instanceof Error ? err.message : 'Unexpected error');
    });
  });
  await new Promise<void>((resolve) => apiServer.listen(3001, '127.0.0.1', resolve));

  const vite = await createViteServer({
    server: {
      port: 3000,
      proxy: {
        '/api': 'http://127.0.0.1:3001',
      },
      hmr: process.env.DISABLE_HMR === 'true' ? false : undefined,
    },
    appType: 'spa',
  });
  await vite.listen();
}

void start();

import { app } from '../server';

/**
 * Vercel catch-all function for every /api/* request.
 * The Express-compatible router in server/http.ts handles all existing routes,
 * including the raw-body Stripe webhook. No persistent server is started.
 */
export const config = {
  runtime: 'nodejs',
  maxDuration: 60,
};

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      return new Response(JSON.stringify({ error: 'Route not found.' }), {
        status: 404,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }
    return app.handle(request);
  },
};

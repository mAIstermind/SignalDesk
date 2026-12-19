import type { IncomingMessage, ServerResponse } from 'node:http';
import { app } from '../server';

/** Adapts a local Node HTTP request to the same Web `Request` used by Vercel Functions. */
export async function handleApiRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const method = (req.method || 'GET').toUpperCase();
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  const raw = Buffer.concat(chunks);

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) value.forEach((item) => headers.append(key, item));
    else if (value !== undefined) headers.set(key, value);
  }
  headers.set('x-forwarded-proto', headers.get('x-forwarded-proto') || 'http');
  const host = req.headers.host || 'localhost';
  const target = new URL(req.url || '/', `http://${host}`);

  const response = await app.handle(
    new Request(target.toString(), {
      method,
      headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : (raw as unknown as BodyInit),
    })
  );

  res.statusCode = response.status;
  response.headers.forEach((value, key) => res.setHeader(key, value));
  res.end(Buffer.from(await response.arrayBuffer()));
}

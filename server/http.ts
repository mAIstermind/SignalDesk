/**
 * Minimal Express-compatible router built on the Web `Request` / `Response` API.
 * This lets the existing route handlers run unchanged on Vercel Functions
 * without an always-on Express process or `httpServer.listen()`.
 */

export interface ApiRequest {
  method: string;
  url: string;
  path: string;
  /** Lower-cased header names. */
  headers: Record<string, string>;
  query: Record<string, string | string[]>;
  params: Record<string, string>;
  /** Parsed JSON object for normal routes; raw Buffer for webhook routes. */
  body: any;
  rawBody: Buffer;
  protocol: string;
  get(name: string): string;
}

export interface ApiResponse {
  statusCode: number;
  headers: Record<string, string>;
  status(code: number): ApiResponse;
  setHeader(name: string, value: string): ApiResponse;
  getHeader(name: string): string | undefined;
  json(payload: unknown): ApiResponse;
  send(payload: unknown): ApiResponse;
}

export type ApiHandler = (req: ApiRequest, res: ApiResponse) => void | Promise<void>;

interface Route {
  method: string;
  pattern: RegExp;
  keys: string[];
  handler: ApiHandler;
  rawBody: boolean;
}

function pathToRegExp(path: string): { pattern: RegExp; keys: string[] } {
  const keys: string[] = [];
  const segments = path.split('/').filter(Boolean);
  const source = segments
    .map((segment) => {
      if (segment.startsWith(':')) {
        keys.push(segment.slice(1));
        return '([^/]+)';
      }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { pattern: new RegExp(`^/${source}/?$`), keys };
}

function parseQuery(url: URL): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [key, value] of url.searchParams.entries()) {
    const prior = out[key];
    if (typeof prior === 'string') out[key] = [prior, value];
    else if (Array.isArray(prior)) prior.push(value);
    else out[key] = value;
  }
  return out;
}

class RouterResponse implements ApiResponse {
  statusCode = 200;
  headers: Record<string, string> = {};
  private body = '';

  status(code: number): ApiResponse {
    this.statusCode = code;
    return this;
  }

  setHeader(name: string, value: string): ApiResponse {
    this.headers[name.toLowerCase()] = value;
    return this;
  }

  getHeader(name: string): string | undefined {
    return this.headers[name.toLowerCase()];
  }

  json(payload: unknown): ApiResponse {
    this.headers['content-type'] = 'application/json; charset=utf-8';
    this.body = JSON.stringify(payload ?? null);
    return this;
  }

  send(payload: unknown): ApiResponse {
    if (typeof payload === 'string') {
      if (!this.headers['content-type']) this.headers['content-type'] = 'text/plain; charset=utf-8';
      this.body = payload;
    } else {
      this.json(payload);
    }
    return this;
  }

  toWebResponse(): Response {
    return new Response(this.body, { status: this.statusCode, headers: this.headers });
  }
}

export class ApiRouter {
  private readonly routes: Route[] = [];

  private register(method: string, path: string, handler: ApiHandler, rawBody = false): void {
    const { pattern, keys } = pathToRegExp(path);
    this.routes.push({ method, pattern, keys, handler, rawBody });
  }

  get(path: string, handler: ApiHandler): void {
    this.register('GET', path, handler);
  }

  post(path: string, handler: ApiHandler): void {
    this.register('POST', path, handler);
  }

  /** Webhook route: hands the exact request bytes to the handler. */
  postRaw(path: string, handler: ApiHandler): void {
    this.register('POST', path, handler, true);
  }

  patch(path: string, handler: ApiHandler): void {
    this.register('PATCH', path, handler);
  }

  delete(path: string, handler: ApiHandler): void {
    this.register('DELETE', path, handler);
  }

  async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    const rawBody = Buffer.from(await request.arrayBuffer());
    const headers: Record<string, string> = {};
    request.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });

    const route = this.routes.find(
      (candidate) => candidate.method === method && candidate.pattern.test(url.pathname)
    );
    if (!route) {
      return new Response(JSON.stringify({ error: 'Route not found.' }), {
        status: 404,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    const match = route.pattern.exec(url.pathname) || [];
    const params: Record<string, string> = {};
    route.keys.forEach((key, index) => {
      params[key] = decodeURIComponent(match[index + 1] || '');
    });

    let body: unknown = undefined;
    if (route.rawBody) {
      body = rawBody;
    } else if (rawBody.length > 2 * 1024 * 1024) {
      return new Response(JSON.stringify({ error: 'Request body too large.' }), {
        status: 413,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    } else if (rawBody.length > 0) {
      try {
        body = JSON.parse(rawBody.toString('utf-8'));
      } catch {
        return new Response(JSON.stringify({ error: 'Invalid JSON body.' }), {
          status: 400,
          headers: { 'content-type': 'application/json; charset=utf-8' },
        });
      }
    }

    const req: ApiRequest = {
      method,
      url: request.url,
      path: url.pathname,
      headers,
      query: parseQuery(url),
      params,
      body,
      rawBody,
      protocol: (headers['x-forwarded-proto'] || url.protocol.replace(':', '') || 'https').split(',')[0].trim(),
      get(name: string): string {
        return headers[name.toLowerCase()] || '';
      },
    };
    const res = new RouterResponse();
    try {
      await route.handler(req, res);
    } catch (err) {
      return new Response(
        JSON.stringify({ error: err instanceof Error ? err.message : 'Unexpected server error.' }),
        { status: 500, headers: { 'content-type': 'application/json; charset=utf-8' } }
      );
    }
    return res.toWebResponse();
  }
}

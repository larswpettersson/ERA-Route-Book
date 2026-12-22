import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin, ResolvedConfig } from 'vite';

type Next = (err?: unknown) => void;
type Middleware = (req: IncomingMessage, res: ServerResponse, next: Next) => void;
interface MiddlewareHost { use(fn: Middleware): unknown }

// Only flat JSON file names, so a request can never reach outside the data directory.
const FILE_RE = /^[A-Za-z0-9._-]+\.json$/;
const MAX_UPLOAD = 64 * 1024 * 1024;

function pathOf(req: IncomingMessage): string {
  return new URL(req.url ?? '/', 'http://localhost').pathname;
}

export function readBody(req: IncomingMessage, limit = MAX_UPLOAD): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function send(res: ServerResponse, status: number, body: string | Buffer = '', type = 'text/plain; charset=utf-8') {
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

/**
 * GET  /data/<file>.json  serves the RINF cache file (404 when missing, never the SPA fallback page).
 * PUT  /data/<file>.json  stores a cache file fetched from ERA, like the WPF app wrote its cache into the repo.
 */
export function createDataMiddleware(dataDir: string): Middleware {
  return (req, res, next) => {
    const p = pathOf(req);
    if (!p.startsWith('/data/')) return next();
    const name = decodeURIComponent(p.slice('/data/'.length));
    if (!FILE_RE.test(name)) return send(res, 400, 'Invalid file name');
    const file = path.join(dataDir, name);

    if (req.method === 'GET' || req.method === 'HEAD') {
      fs.readFile(file, (err, buf) => {
        if (err) return send(res, 404, 'Not found');
        send(res, 200, req.method === 'HEAD' ? '' : buf, 'application/json; charset=utf-8');
      });
      return;
    }
    if (req.method === 'PUT') {
      readBody(req)
        .then((buf) => {
          JSON.parse(buf.toString('utf8'));
          fs.mkdirSync(dataDir, { recursive: true });
          fs.writeFileSync(file, buf);
          send(res, 204);
        })
        .catch((e: unknown) => send(res, 400, `Could not save ${name}: ${(e as Error).message}`));
      return;
    }
    send(res, 405, 'Method not allowed');
  };
}

/**
 * POST /sparql forwards the query to the ERA endpoint from Node. This avoids browser CORS limits and honours
 * HTTP(S)_PROXY / NO_PROXY, like the WPF app's proxy strategies.
 */
export function createSparqlMiddleware(endpoint: string): Middleware {
  let dispatcher: unknown;
  return (req, res, next) => {
    if (pathOf(req) !== '/sparql') return next();
    if (req.method !== 'POST') return send(res, 405, 'Use POST');
    (async () => {
      const body = await readBody(req, 4 * 1024 * 1024);
      const undici = await import('undici');
      dispatcher ??= new undici.EnvHttpProxyAgent();
      const r = await undici.fetch(endpoint, {
        method: 'POST',
        body,
        headers: {
          'Content-Type': String(req.headers['content-type'] ?? 'application/x-www-form-urlencoded'),
          Accept: String(req.headers.accept ?? 'application/sparql-results+json'),
        },
        dispatcher: dispatcher as InstanceType<typeof undici.EnvHttpProxyAgent>,
        signal: AbortSignal.timeout(5 * 60 * 1000),
      });
      send(res, r.status, Buffer.from(await r.arrayBuffer()), r.headers.get('content-type') ?? 'application/json');
    })().catch((e: unknown) => {
      const err = e as Error & { cause?: Error };
      const msg = err.cause?.message ? `${err.message} (${err.cause.message})` : err.message;
      send(res, 502, `SPARQL proxy could not reach ${endpoint}: ${msg}`);
    });
  };
}

export function copyDataFiles(dataDir: string, target: string): number {
  if (!fs.existsSync(dataDir)) return 0;
  fs.mkdirSync(target, { recursive: true });
  let n = 0;
  for (const f of fs.readdirSync(dataDir)) {
    if (!FILE_RE.test(f)) continue;
    fs.copyFileSync(path.join(dataDir, f), path.join(target, f));
    n++;
  }
  return n;
}

export function eraRouteBookServer(opts: { dataDir: string; endpoint: string }): Plugin {
  let config: ResolvedConfig | undefined;
  const install = (host: MiddlewareHost) => {
    host.use(createSparqlMiddleware(opts.endpoint));
    host.use(createDataMiddleware(opts.dataDir));
  };
  return {
    name: 'era-route-book-server',
    configResolved(c) {
      config = c;
    },
    configureServer(server) {
      install(server.middlewares);
      server.config.logger.info(`  ERA data:   ${opts.dataDir}\n  ERA SPARQL: ${opts.endpoint} (via /sparql)`);
    },
    configurePreviewServer(server) {
      install(server.middlewares);
    },
    closeBundle() {
      if (!config || config.command !== 'build') return;
      const out = path.resolve(config.root, config.build.outDir, 'data');
      const n = copyDataFiles(opts.dataDir, out);
      config.logger.info(`Copied ${n} RINF cache files to ${out}`);
    },
  };
}

import { statSync } from 'node:fs';
import { mkdir, readdir, readFile, realpath } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join } from 'node:path';
import { checkProposal } from './proposal.js';
import { queryReports, writeReview } from './api.js';
import { openDatabase } from './database.js';
import { createReadinessCheck } from './readiness.js';

interface AppOptions {
  dataDir?: string;
  staticDir?: string;
}

function json(res: ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(payload);
}

function localRequest(req: IncomingMessage) {
  const { host, origin } = req.headers;
  const port = req.socket.localPort;
  const expected = port === 80 ? '127.0.0.1' : `127.0.0.1:${port}`;
  if (
    (req.socket.remoteAddress !== '127.0.0.1' && req.socket.remoteAddress !== '::ffff:127.0.0.1') ||
    host !== expected ||
    req.headersDistinct.host?.length !== 1
  ) {
    return false;
  }
  if (origin !== undefined) return origin === `http://${expected}`;
  // Command-line clients can omit Origin. Browser POSTs must be same-origin.
  return req.method !== 'POST' || req.headers['sec-fetch-site'] === undefined;
}

class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function readJSON(req: IncomingMessage): Promise<unknown> {
  const mime = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (mime !== 'application/json') throw new RequestError(415, 'Use application/json.');
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > 16 * 1024) throw new RequestError(413, 'Request body is too large.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new RequestError(400, 'Expected a UTF-8 JSON body.');
  }
}

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
};

// Restrict static reads to the two built entry points and flat Vite asset names.
async function serveAsset(res: ServerResponse, dir: string, path: string) {
  const name = path === '/' ? 'index.html' : path.slice(1);
  const mime = contentTypes[extname(name)];
  if (!mime || !/^(index\.html|verify\.html|favicon\.svg|assets\/[\w.-]+)$/.test(name)) {
    return json(res, 404, { error: 'Not found.' });
  }
  try {
    const data = await readFile(join(dir, name));
    res.writeHead(200, { 'Content-Type': mime });
    res.end(data);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    json(res, 404, { error: 'Not found.' });
  }
}

// A PGlite directory must have a single process owner. The sidecar holds
// only an OS-backed lock. All tickets and reviews stay in PostgreSQL.
async function lockDirectory(path: string) {
  await mkdir(path, { recursive: true });
  const directory = await realpath(path);
  const { DatabaseSync } = await import('node:sqlite');
  const sidecar = '.sla-review.sqlite';
  const lock = new DatabaseSync(join(directory, sidecar));
  try {
    lock.exec('BEGIN EXCLUSIVE');
    // PGlite initializes a fresh cluster when PG_VERSION is missing, even after a partial restore.
    const lockFiles = [sidecar, sidecar + '-journal'];
    if ((await readdir(directory)).some((name) => !lockFiles.includes(name))) {
      for (const name of ['PG_VERSION', 'global/pg_control']) {
        const entry = statSync(join(directory, name), { throwIfNoEntry: false });
        if (!entry?.isFile() || !entry.size) {
          throw new Error(
            `SLA_DATA_DIR lacks a valid ${name}. Restore a complete backup or use an empty directory.`,
          );
        }
      }
    }
  } catch (error) {
    lock.close();
    if (
      (error as { errcode?: number }).errcode === 5 ||
      (error as Error).message === 'database is locked'
    ) {
      throw new Error(
        'SLA_DATA_DIR is in use. Stop the other server or choose a different directory.',
      );
    }
    throw error;
  }
  return { directory, lock };
}

export async function createApp({ dataDir, staticDir }: AppOptions = {}) {
  const owner = dataDir && dataDir !== 'memory://' ? await lockDirectory(dataDir) : undefined;
  const db = await openDatabase(owner?.directory).catch((error) => {
    owner?.lock.close();
    throw error;
  });
  const checkReady = createReadinessCheck(db);

  async function route(req: IncomingMessage, res: ServerResponse) {
    if (!localRequest(req)) {
      return json(res, 403, { error: 'Only local, same-origin requests are allowed.' });
    }
    const path = req.url?.split('?')[0] ?? '';
    const handle =
      path === '/graphql'
        ? queryReports
        : path === '/api/reviews'
          ? writeReview
          : path === '/api/policy-check'
            ? checkProposal
            : null;
    const method = handle ? 'POST' : 'GET';
    if (req.method !== method) {
      res.setHeader('Allow', method);
      return json(res, 405, { error: 'Method not allowed.' });
    }
    if (handle) {
      const input = await readJSON(req);
      const { status, body } = await handle(db, input);
      return json(res, status, body);
    }
    if (path === '/api/health') return json(res, 200, { ok: true });
    if (path === '/api/ready') {
      const ready = await checkReady();
      return json(res, ready ? 200 : 503, { ready });
    }
    if (staticDir) return serveAsset(res, staticDir, path);
    json(res, 404, { error: 'Not found.' });
  }

  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    route(req, res).catch((error: unknown) => {
      if (error instanceof RequestError) {
        if (!req.complete) res.setHeader('Connection', 'close');
        json(res, error.status, { error: error.message });
      } else {
        json(res, 500, { error: 'Could not process the request.' });
      }
    });
  });

  async function shutdown() {
    if (server.listening) await new Promise<void>((done) => server.close(() => done()));
    try {
      await db.close();
    } finally {
      owner?.lock.close();
    }
  }

  let closing: Promise<void> | undefined;
  return { server, close: () => (closing ??= shutdown()) };
}

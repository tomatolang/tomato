import { chmodSync, lstatSync, unlinkSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ipBucket } from '../src/abuse/rate';
import { handleFetch } from '../src/app';
import { productionDeps } from '../src/deps';
import type { ReviewModel } from '../src/review/evidence';
import type { Env } from '../src/env';
import type { HttpClient } from '../src/seams/http';
import type { HttpFetch } from '../src/seams/provider-http';
import { relational } from './database';
import { publicGitHttp } from './git-http';
import { LocalJobs, startJobs } from './jobs';
import { budgetedMail } from './mail';
import { emptyBucket, LocalObjects } from './objects';

const MAX_BODY = 65_536;
const MAX_REQUESTS = 48;
const MAX_VISITOR_REQUESTS = 8;
const BODY_TIMEOUT_MS = 4_000;

type Bindings = Omit<Env, 'DB' | 'INDEX' | 'BACKUPS' | 'JOBS' | 'DEAD_JOBS'>;

interface Options {
  origin: URL;
  socket: string;
  bindings: Bindings;
  gitHttp?: HttpClient;
  providerHttp?: HttpFetch;
  jobs?: boolean;
  reviewModel?: ReviewModel;
}

function removeStaleSocket(socket: string) {
  const file = lstatSync(socket, { throwIfNoEntry: false });
  if (!file) return;
  if (!file.isSocket() || file.uid !== process.getuid?.()) throw new Error('Existing file is not an owned origin socket.');
  unlinkSync(socket);
}

class BadRequest extends Error {
  constructor(readonly status: number) { super('Invalid origin request.'); }
}

async function requestBody(message: IncomingMessage, signal: AbortSignal): Promise<Uint8Array | undefined> {
  const length = Number(message.headers['content-length'] ?? 0);
  if (length > MAX_BODY) throw new BadRequest(413);
  if (length === 0 && message.headers['transfer-encoding'] === undefined) return undefined;
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    const timer = setTimeout(() => refuse(new BadRequest(408)), BODY_TIMEOUT_MS);
    function cleanup() {
      clearTimeout(timer);
      message.off('data', onData).off('end', onEnd).off('error', refuse);
      signal.removeEventListener('abort', onAbort);
    }
    function refuse(error: unknown) {
      cleanup();
      message.pause();
      reject(error);
    }
    function onAbort() { refuse(signal.reason); }
    function onEnd() {
      cleanup();
      resolve(bytes ? Buffer.concat(chunks, bytes) : undefined);
    }
    function onData(chunk: Buffer) {
      bytes += chunk.byteLength;
      if (bytes > MAX_BODY) refuse(new BadRequest(413));
      else chunks.push(chunk);
    }
    message.on('data', onData).once('end', onEnd).once('error', refuse);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function visitorKey(message: IncomingMessage): string | undefined {
  const values = message.headersDistinct['cf-connecting-ip'];
  if (values === undefined) return undefined;
  const ip = values[0] ?? '';
  if (values.length !== 1 || !isIP(ip) || ip.includes('%')) throw new BadRequest(400);
  return ipBucket(ip);
}

async function toRequest(message: IncomingMessage, origin: URL, path: string, signal: AbortSignal): Promise<Request> {
  if (message.headersDistinct.host?.length !== 1 || message.headers.host !== origin.host ||
      !path.startsWith('/') || path.startsWith('//') || path.includes('\\')) throw new BadRequest(400);
  const url = new URL(path, origin);
  if (url.origin !== origin.origin) throw new BadRequest(400);

  // Cloudflare overwrites this header with the visitor scheme before forwarding to the Tunnel.
  const schemes = message.headersDistinct['x-forwarded-proto'];
  if (path !== '/healthz' || schemes !== undefined) {
    if (schemes?.length !== 1 || (schemes[0] !== 'http' && schemes[0] !== 'https')) throw new BadRequest(400);
    if (schemes[0] === 'http') url.protocol = 'http:';
  }
  const headers = new Headers();
  for (const [name, values] of Object.entries(message.headersDistinct)) {
    if (!values || ['connection', 'transfer-encoding', 'expect', 'upgrade', 'proxy-connection'].includes(name)) continue;
    headers.set(name, values.join(name === 'cookie' ? '; ' : ', '));
  }
  const method = message.method ?? '';
  if (method === 'CONNECT' || method === 'TRACE' || method === 'TRACK') throw new BadRequest(405);
  const input: RequestInit = { method, headers, signal };
  const body = await requestBody(message, signal);
  if (body) {
    if (method === 'GET' || method === 'HEAD') throw new BadRequest(400);
    input.body = body;
  }
  return new Request(url, input);
}

function writeSimple(response: ServerResponse, status: number) {
  response.writeHead(status, { 'cache-control': 'no-store', connection: 'close', 'content-type': 'text/plain; charset=utf-8' });
  response.end(status === 413 ? 'Request too large.\n' : 'Origin request refused.\n');
}

async function writeResponse(output: ServerResponse, result: Response) {
  for (const [name, value] of result.headers.entries()) {
    if (name !== 'set-cookie') output.setHeader(name, value);
  }
  const cookies = result.headers.getSetCookie();
  if (cookies.length) output.setHeader('set-cookie', cookies);
  output.statusCode = result.status;
  if (!result.body) { output.end(); return; }
  await pipeline(Readable.fromWeb(result.body as unknown as import('node:stream/web').ReadableStream), output);
}

/** The CLI calls this under the exclusive origin flock in a 0700 socket directory. */
export async function startOrigin(db: DatabaseSync, options: Options) {
  const jobs = new LocalJobs(db, () => deps.clock.nowSeconds());
  const env: Env = {
    ...options.bindings, DB: relational(db), INDEX: new LocalObjects(db).asBucket(), BACKUPS: emptyBucket,
    JOBS: {} as Env['JOBS'],
    DEAD_JOBS: {} as Env['DEAD_JOBS'],
  };
  const deps = productionDeps(env, {
    jobs,
    gitHttp: options.gitHttp ?? publicGitHttp(),
    ...(options.providerHttp === undefined ? {} : { providerHttp: options.providerHttp }),
    // The edge can cache signed objects using their response headers. The origin always reads the current SQLite publication.
    indexCache: { async match() { return undefined; }, async put(_key, response) { await response.body?.cancel(); } },
  });
  if (options.reviewModel) deps.reviewModel = options.reviewModel;
  deps.verificationFollowups = true;
  deps.mailer = budgetedMail(db, deps.mailer, () => deps.clock.nowMs());

  const pending = new Set<Promise<unknown>>();
  const executionContext = {
    waitUntil(work: Promise<unknown>) {
      pending.add(work);
      void work.catch(error => deps.log.log('error', 'origin.background_failed', { error })).finally(() => pending.delete(work));
    },
  } as ExecutionContext;
  let active = 0;
  let healthActive = false;
  const visitors = new Map<string, number>();
  let closing = false;
  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000, keepAliveTimeout: 4_000, maxHeaderSize: 16_384 },
    (message, output) => {
      if (closing) { writeSimple(output, 503); return; }
      const path = message.url ?? '';
      let visitor: string | undefined;
      try { visitor = visitorKey(message); }
      catch { writeSimple(output, 400); return; }
      const localHealth = visitor === undefined && path === '/healthz' && message.method === 'GET' &&
        Number(message.headers['content-length'] ?? 0) === 0 && message.headers['transfer-encoding'] === undefined;
      if (visitor === undefined && !localHealth) { writeSimple(output, 400); return; }
      if (localHealth) {
        if (healthActive) { writeSimple(output, 503); return; }
        healthActive = true;
      } else if (visitor !== undefined) {
        // Reserve one active request for the headerless probe on the private socket.
        if (active >= MAX_REQUESTS - 1) { writeSimple(output, 503); return; }
        const count = visitors.get(visitor) ?? 0;
        if (count >= MAX_VISITOR_REQUESTS) { writeSimple(output, 429); return; }
        visitors.set(visitor, count + 1);
        active++;
      }
      const controller = new AbortController();
      output.once('close', () => controller.abort());
      void (async () => {
        try {
          const request = await toRequest(message, options.origin, path, controller.signal);
          const result = await handleFetch(request, env, deps, executionContext);
          await writeResponse(output, result);
        } catch (error) {
          if (error instanceof BadRequest) {
            if (!output.headersSent && !output.destroyed) writeSimple(output, error.status);
          } else if (!controller.signal.aborted) {
            deps.log.log('error', 'origin.request_failed', { error });
            if (!output.headersSent) writeSimple(output, 500);
            else output.destroy();
          }
        } finally {
          if (visitor === undefined) healthActive = false;
          else {
            active--;
            const remaining = (visitors.get(visitor) ?? 1) - 1;
            if (remaining === 0) visitors.delete(visitor);
            else visitors.set(visitor, remaining);
          }
        }
      })();
    });
  server.maxConnections = 96;
  server.maxRequestsPerSocket = 100;
  server.setTimeout(25_000, socket => socket.destroy());
  server.on('checkContinue', (_message, output) => writeSimple(output, 417));

  removeStaleSocket(options.socket);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.socket, () => {
      server.off('error', reject);
      resolve();
    });
  });
  chmodSync(options.socket, 0o600);
  const stopJobs = options.jobs === false ? async () => {} : startJobs(jobs, env, deps);
  return {
    env, deps, jobs,
    async close() {
      closing = true;
      const drained = new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      await Promise.all([drained, stopJobs()]);
      while (pending.size) await Promise.allSettled([...pending]);
    },
  };
}

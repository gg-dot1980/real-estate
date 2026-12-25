// Local server: runs src/worker.js on Node with a SQLite test database (D1 shim) and dist/ as assets.
//   node --no-warnings tools/local-server.mjs [--port 8787] [--db .data/test.sqlite] [--seed]
// --seed imports data/batches/*.json directly (local only; production imports go through signed requests).
import http from 'node:http';
import { readFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../src/worker.js';
import { importBatch } from '../src/store.js';
import { openD1, migrate } from '../tests/d1-shim.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const port = +arg('--port', 8787), file = arg('--db', ':memory:');
if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
const db = openD1(file); migrate(db);
if (process.argv.includes('--seed')) for (const f of readdirSync(join(root, 'data/batches')).sort()) {
  const r = await importBatch(db, JSON.parse(readFileSync(join(root, 'data/batches', f), 'utf8')));
  console.log(r.batch_id, r.status, r.idempotent_replay ? '(already imported)' : '+' + r.new_revisions);
}
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8' };
const ASSETS = { fetch: async req => {
  let p = normalize(new URL(req.url).pathname).replace(/^(\.\.[/\\])+/, '');
  if (p === '/' || p === '') p = '/index.html';
  const f = join(root, 'dist', p);
  if (!f.startsWith(join(root, 'dist')) || !existsSync(f)) return new Response('Not found', { status: 404 });
  return new Response(readFileSync(f), { headers: { 'content-type': types[extname(f)] || 'application/octet-stream' } });
} };
const env = { HOUSING_DB: db, ASSETS, RE_APP_VERSION: 'local', RE_DEV_PUBLIC_KEY: process.env.RE_DEV_PUBLIC_KEY || '' };
http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  delete req.headers['if-none-match']; // the code can change while the version stays 'local'
  const r = await worker.fetch(new Request('http://localhost:' + port + req.url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body }), env);
  res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
}).listen(port, () => console.log('http://localhost:' + port));

// 台灣房市觀測站 server. Bindings: HOUSING_DB (D1), ASSETS (static dist/),
// RE_DEV_PUBLIC_KEY (secret, Slime DEV Ed25519 public key), optional RE_SITE_HOST, RE_READ_TOKEN, RE_APP_VERSION.
import { verifyRequest, AuthError } from './auth.js';
import { importBatch, recordChecks, upsertReleases, listObservations, headSeq, status, snapshot, series, prices, supply, rents, mortgage, loanAreas, buyers, transfers, people, income, land, priceIndex, ages, renewal, types, layouts, InputError } from './store.js';
import { LIMITS } from './registry.js';

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
const json = (body, code = 200) => new Response(JSON.stringify(body), { status: code, headers: HEADERS });
const fail = (code, error, detail) => json({ error, ...(detail != null ? { detail } : {}) }, code);

const READ = { '/api/v1/status': (db, q, env) => status(db, env), '/api/v1/observations': (db, q) => listObservations(db, q), '/api/v1/snapshot': (db, q, env) => snapshot(db, env),
  '/api/v1/series': (db, q, env) => series(db, env), '/api/v1/prices': (db, q, env) => prices(db, env, q),
  '/api/v1/supply': (db, q, env) => supply(db, env), '/api/v1/rents': (db, q, env) => rents(db, env),
  '/api/v1/mortgage': (db, q, env) => mortgage(db, env), '/api/v1/transfers': (db, q, env) => transfers(db, env), '/api/v1/people': (db, q, env) => people(db, env), '/api/v1/income': (db, q, env) => income(db, env),
  '/api/v1/loanareas': (db, q, env) => loanAreas(db, env),
  '/api/v1/buyers': (db, q, env) => buyers(db, env),
  '/api/v1/land': (db, q, env) => land(db, env),
  '/api/v1/index': (db, q, env) => priceIndex(db, env),
  '/api/v1/ages': (db, q, env) => ages(db, env),
  '/api/v1/types': (db, q, env) => types(db, env, q),
  '/api/v1/layouts': (db, q, env) => layouts(db, env),
  '/api/v1/renewal': (db, q, env) => renewal(db, env) };
// Page data changes only when a batch is verified or the code changes, so version + batch sequence identify a response (ETag).
// A returning browser gets 304 after one short query; other visitors share the text kept in this isolate until the next batch.
const LIVE = ['/api/v1/status', '/api/v1/observations'];
const memo = new WeakMap(); // database binding -> { tag, bodies }
async function pageData(request, env, path, q) {
  const db = env.HOUSING_DB, tagOf = seq => `W/"${env.RE_APP_VERSION}-${seq}"`;
  const send = (body, tag, code = 200) => new Response(body, { status: code, headers: { ...HEADERS, 'cache-control': 'private, no-cache', etag: tag } });
  const key = [path, q.get('range') || '', q.get('area') || ''].join('|'), seen = request.headers.get('if-none-match'), kept = memo.get(db);
  if (env.RE_APP_VERSION && (seen || kept?.bodies.has(key))) {
    const tag = tagOf(await headSeq(db)), same = t => t.replace(/^\s*W\//, '').trim() === tag.slice(2);
    if (seen?.split(',').some(same)) return send(null, tag, 304);
    if (kept?.tag === tag && kept.bodies.has(key)) return send(kept.bodies.get(key), tag);
  }
  const out = await READ[path](db, q, env), body = JSON.stringify(out);
  if (!env.RE_APP_VERSION) return json(out);
  const tag = tagOf(out.batch_seq), now = memo.get(db);
  if (now?.tag === tag) now.bodies.set(key, body); else memo.set(db, { tag, bodies: new Map([[key, body]]) });
  return send(body, tag);
}

const WRITE = { 'POST /api/v1/dev/batches': importBatch, 'POST /api/v1/dev/checks': recordChecks, 'POST /api/v1/dev/releases': upsertReleases,
  'GET /api/v1/dev/whoami': async () => ({ ok: true }),
  'GET /api/v1/dev/audit': async db => ({ rows: (await db.prepare('SELECT id,at,key_id,method,path,outcome,detail FROM audit ORDER BY id DESC LIMIT 100').all()).results }) };

async function audit(db, keyId, request, outcome, detail) {
  try {
    await db.prepare('INSERT INTO audit(at,key_id,method,path,outcome,detail) VALUES(?,?,?,?,?,?)')
      .bind(new Date().toISOString(), keyId, request.method, new URL(request.url).pathname, outcome, detail ? String(detail).slice(0, 200) : null).run();
  } catch { /* audit must not break the response */ }
}

async function maintenance(request, env, route) {
  const db = env.HOUSING_DB;
  const len = Number(request.headers.get('content-length') || 0);
  if (len > LIMITS.bodyBytes) return fail(413, 'body_too_large');
  const body = new Uint8Array(await request.arrayBuffer());
  if (body.length > LIMITS.bodyBytes) return fail(413, 'body_too_large');
  let auth;
  try {
    auth = await verifyRequest(request, body, env, Math.floor(Date.now() / 1000));
    const now = Math.floor(Date.now() / 1000);
    await db.prepare('DELETE FROM nonces WHERE expires_at<?').bind(now).run();
    try { await db.prepare('INSERT INTO nonces(nonce,key_id,expires_at) VALUES(?,?,?)').bind(auth.nonce, auth.keyId, auth.expiresAt).run(); }
    catch { throw new AuthError(401, 'replayed_nonce'); }
  } catch (e) {
    if (!(e instanceof AuthError)) throw e;
    if (request.headers.get('x-re-signature')) await audit(db, null, request, 'denied', e.code);
    return fail(e.status, e.code);
  }
  let input = null;
  if (request.method === 'POST') {
    try { input = JSON.parse(new TextDecoder().decode(body)); } catch { await audit(db, auth.keyId, request, 'bad_json'); return fail(400, 'bad_json'); }
  }
  try {
    const out = await WRITE[route](db, input);
    await audit(db, auth.keyId, request, 'ok', out.batch_id ? `${out.batch_id} ${out.status} +${out.new_revisions}` : out.run_id || null);
    return json(out, route.endsWith('batches') && !out.idempotent_replay ? 201 : 200);
  } catch (e) {
    if (e instanceof InputError) { await audit(db, auth.keyId, request, 'rejected', e.code); return fail(e.status, e.code, e.detail); }
    await audit(db, auth.keyId, request, 'error', 'conflict_or_storage_error');
    return fail(409, 'write_conflict_retry_with_new_nonce');
  }
}

// Files are linked as name?v=<version>. Kept by the browser for a day, but only when this worker is that version:
// during a release an old worker may still answer for the new address, and that answer must not stick.
async function asset(request, env, url) {
  const res = await env.ASSETS.fetch(request);
  if (res.status !== 200 || !env.RE_APP_VERSION || url.searchParams.get('v') !== env.RE_APP_VERSION) return res;
  const out = new Response(res.body, res); out.headers.set('cache-control', 'public, max-age=86400'); return out;
}

// 全國圖與六個分區共用 dist/index.html，由 dist/main.js 依網址決定內容（名單和 web/regions.json 相同，測試會核對）。
export const PAGES = ['/taiwan', '/taipei-newtaipei', '/keelung-taipei-newtaipei', '/taipei-newtaipei-taoyuan', '/taoyuan-hsinchu', '/taichung', '/tainan-kaohsiung'];

export default {
  async fetch(request, env) {
    const url = new URL(request.url), path = url.pathname.replace(/\/+$/, '') || '/';
    if (env.ASSETS && PAGES.includes(path) && ['GET', 'HEAD'].includes(request.method)) {
      // 頁面用相對路徑讀檔案，網址結尾多一個斜線會讀錯位置。向 ASSETS 要 /，因為有些主機會把 /index.html 再轉走。
      if (url.pathname !== path) return new Response(null, { status: 308, headers: { location: path + url.search } });
      return env.ASSETS.fetch(new Request(new URL('/', url), request));
    }
    if (!path.startsWith('/api/')) return env.ASSETS ? await asset(request, env, url) : new Response('Not found', { status: 404 });
    if (!env.HOUSING_DB) return fail(503, 'housing_db_not_bound');
    try {
      if (path.startsWith('/api/v1/dev/')) {
        const route = request.method + ' ' + path;
        if (!WRITE[route]) return fail(404, 'unknown_maintenance_route');
        return await maintenance(request, env, route);
      }
      if (!READ[path]) return fail(404, 'not_found');
      if (request.method !== 'GET' && request.method !== 'HEAD') return fail(405, 'read_only');
      if (env.RE_READ_TOKEN && request.headers.get('authorization') !== 'Bearer ' + env.RE_READ_TOKEN) return fail(401, 'read_token_required');
      return LIVE.includes(path) ? json(await READ[path](env.HOUSING_DB, url.searchParams, env)) : await pageData(request, env, path, url.searchParams);
    } catch (e) {
      if (e instanceof InputError) return fail(e.status, e.code, e.detail);
      return fail(500, 'internal_error');
    }
  },
};

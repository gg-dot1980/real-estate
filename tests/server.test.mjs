import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
import { generateKeyPairSync, createPublicKey } from 'node:crypto';
import { openD1, migrate } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { signHeaders } from '../src/auth.js';
import { TAIPEI_DISTRICTS } from '../src/registry.js';
import { signer, loadPrivateKey } from '../tools/dev-client.mjs';

const HOST = 'housing.test', BASE = 'https://' + HOST;
const root = new URL('../', import.meta.url);
const bundled = JSON.parse(JSON.stringify(vm.runInNewContext(readFileSync(new URL('dist/data.js', root), 'utf8') + '\nsnapshot')));
const batchDir = new URL('data/batches/', root);
const batches = readdirSync(batchDir).sort().map(f => JSON.parse(readFileSync(new URL(f, batchDir), 'utf8')));
const clone = o => JSON.parse(JSON.stringify(o));
const nov = () => clone(batches.find(b => b.batch_id.endsWith('building-transfers-2026-11')));

async function keypair() {
  const k = generateKeyPairSync('ed25519');
  return { ...(await signer(k.privateKey)), pub: createPublicKey(k.privateKey).export({ format: 'pem', type: 'spki' }) };
}
const DEV = await keypair(), OTHER = await keypair();

function setup(extra = {}) {
  const db = openD1(); migrate(db);
  const env = { HOUSING_DB: db, RE_DEV_PUBLIC_KEY: DEV.pub, RE_SITE_HOST: HOST, RE_APP_VERSION: 'test', ASSETS: { fetch: () => new Response('asset') }, ...extra };
  const call = async (method, path, { body, key = DEV, base = BASE, headers = {}, nowSec, nonce, tamper } = {}) => {
    const url = base + path, text = body === undefined ? '' : JSON.stringify(body);
    const h = { 'content-type': 'application/json', ...headers };
    if (key) Object.assign(h, await signHeaders({ url, method, body: text, ...key, nowSec, nonce }));
    const res = await worker.fetch(new Request(url, { method, headers: h, body: method === 'GET' ? undefined : (tamper ?? text) }), env);
    return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text() };
  };
  const count = async () => (await db.prepare('SELECT COUNT(*) n FROM observations').first()).n;
  return { db, env, call, count };
}
async function seeded() {
  const s = setup();
  for (const b of batches) { const r = await s.call('POST', '/api/v1/dev/batches', { body: b }); assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.status, 'verified'); }
  return s;
}

test('migrations are re-runnable and 0001 matches database/001.sql', () => {
  assert.equal(readFileSync(new URL('migrations/0001_init.sql', root), 'utf8'), readFileSync(new URL('database/001.sql', root), 'utf8'));
  const db = openD1(); migrate(db); migrate(db); migrate(db);
  assert.equal(db.raw.prepare('SELECT COUNT(*) n FROM schema_version').get().n, 2);
});

test('historic snapshot imports with original periods and the page snapshot matches dist/data.js', async () => {
  const { call } = await seeded();
  const snap = (await call('GET', '/api/v1/snapshot', { key: null })).body;
  assert.equal(snap.complete, true);
  assert.deepEqual(snap.periods, bundled.periods);
  assert.deepEqual(snap.totals, bundled.totals);
  assert.deepEqual(snap.taipeiKpi, bundled.taipeiKpi);
  assert.deepEqual(new Map(snap.districts.map(r => [r[0], r])), new Map(bundled.districts.map(r => [r[0], r])));
  assert.deepEqual(snap.taipei, bundled.taipei);
  assert.deepEqual(snap.loans, bundled.loans);
  assert.equal(snap.districts.length, 29);
  assert.deepEqual([1, 2].map(i => snap.districts.reduce((s, r) => s + r[i], 0)), [4347, 3800]);
  assert.deepEqual(snap.sources.map(s => s[3]), bundled.sources.slice(0, 3).map(s => s[3]));
  const st = (await call('GET', '/api/v1/status', { key: null })).body;
  assert.equal(st.schema_version, 2);
  assert.equal(st.metrics.find(m => m.metric === 'building_transfers').actual_period, '2026-11');
});

test('rerun does not duplicate; batch id reuse with other content is refused', async () => {
  const { call, count } = await seeded();
  const before = await count();
  const again = await call('POST', '/api/v1/dev/batches', { body: { ...nov(), fetched_at: '2026-12-20' } });
  assert.equal(again.status, 200); assert.equal(again.body.idempotent_replay, true);
  const fresh = await call('POST', '/api/v1/dev/batches', { body: { ...nov(), batch_id: 'rerun-ntpc-2026-11-b' } });
  assert.equal(fresh.body.status, 'verified'); assert.equal(fresh.body.new_revisions, 0);
  assert.equal(await count(), before);
  const changed = nov(); changed.rows[0].value += 1;
  assert.equal((await call('POST', '/api/v1/dev/batches', { body: changed })).status, 409);
});

test('missing district and wrong total are rejected and do not replace the last verified batch', async () => {
  const { call } = await seeded();
  const missing = nov(); missing.batch_id = 'ntpc-2026-11-missing'; missing.rows = missing.rows.filter(r => r.area !== '烏來區' && r.area !== '板橋區');
  const r1 = await call('POST', '/api/v1/dev/batches', { body: missing });
  assert.equal(r1.body.status, 'rejected');
  assert.ok(r1.body.problems.some(p => p.area === '板橋區' && p.status === 'missing'));
  const wrong = nov(); wrong.batch_id = 'ntpc-2026-11-wrong'; wrong.rows[0].value = 999;
  const r2 = await call('POST', '/api/v1/dev/batches', { body: wrong });
  assert.equal(r2.body.status, 'rejected');
  assert.ok(r2.body.problems.some(p => p.segment === 'total'));
  const neg = nov(); neg.batch_id = 'ntpc-2026-11-neg'; neg.rows[1].value = -1; neg.expect.total = 3800 - 236 - 1;
  assert.equal((await call('POST', '/api/v1/dev/batches', { body: neg })).body.status, 'rejected');
  const snap = (await call('GET', '/api/v1/snapshot', { key: null })).body;
  assert.deepEqual(snap.districts.find(r => r[0] === '板橋區'), ['板橋區', 430, 636]);
  const obs = (await call('GET', '/api/v1/observations?metric=building_transfers&period=2026-11&area=板橋區', { key: null })).body;
  assert.equal(obs.rows.length, 1); assert.equal(obs.rows[0].value, 636); assert.equal(obs.rows[0].revision, 1);
  const st = (await call('GET', '/api/v1/status', { key: null })).body;
  assert.equal(st.metrics.find(m => m.metric === 'building_transfers').recent_rejected.length, 3);
});

test('revision appends a new version and keeps the old value', async () => {
  const { call, db } = await seeded();
  const rev = nov(); rev.batch_id = 'ntpc-2026-11-rev2'; rev.rows.find(r => r.area === '板橋區').value = 640; rev.expect.total = 3804; rev.fetched_at = '2026-12-21';
  const r = await call('POST', '/api/v1/dev/batches', { body: rev });
  assert.equal(r.body.status, 'verified'); assert.equal(r.body.new_revisions, 1);
  const all = db.raw.prepare("SELECT revision,value FROM observations WHERE metric='building_transfers' AND area='板橋區' AND period='2026-11' ORDER BY revision").all().map(x => ({ ...x }));
  assert.deepEqual(all, [{ revision: 1, value: 636 }, { revision: 2, value: 640 }]);
  const snap = (await call('GET', '/api/v1/snapshot', { key: null })).body;
  assert.deepEqual(snap.districts.find(d => d[0] === '板橋區'), ['板橋區', 430, 640]);
  assert.deepEqual(snap.totals.ntpc, [4347, 3804]);
  const st = (await call('GET', '/api/v1/status', { key: null })).body;
  assert.equal(st.metrics.find(m => m.metric === 'building_transfers').revised_observations, 1);
});

test('late backfill of an older period does not become the current period', async () => {
  const { call } = await seeded();
  const sep = nov(); Object.assign(sep, { batch_id: 'ntpc-2026-09-backfill', period: '2026-09', fetched_at: '2026-12-22' });
  sep.expect.total = sep.rows.reduce((s, r) => s + r.value, 0);
  assert.equal((await call('POST', '/api/v1/dev/batches', { body: sep })).body.status, 'verified');
  const snap = (await call('GET', '/api/v1/snapshot', { key: null })).body;
  assert.deepEqual(snap.periods.ntpc, ['2026-10', '2026-11']);
});

test('source failure is recorded for retry and cleared once a verified batch arrives; overdue releases show as missing', async () => {
  const { call } = await seeded();
  const rel = await call('POST', '/api/v1/dev/releases', { body: { releases: [{ source_id: 'ntpc-land', metric: 'building_transfers', period: '2026-12', expected_at: '2027-01-10T17:30:00+08:00', note: 'test' }] } });
  assert.equal(rel.status, 200);
  const fail = await call('POST', '/api/v1/dev/checks', { body: { run_id: 'ntpc-2026-12-try1', source_id: 'ntpc-land', status: 'failed', detail: 'source HTTP 503',
    checks: [{ metric: 'building_transfers', area: '_batch', period: '2026-12', segment: 'all', status: 'unavailable', reason: 'HTTP 503', retry_at: '2027-01-11T09:00:00+08:00' }] } });
  assert.equal(fail.status, 200);
  let st = (await call('GET', '/api/v1/status', { key: null })).body;
  assert.equal(st.retry_queue.length, 1); assert.equal(st.retry_queue[0].status, 'unavailable');
  const dec = nov(); Object.assign(dec, { batch_id: 'ntpc-2026-12', period: '2026-12' });
  assert.equal((await call('POST', '/api/v1/dev/batches', { body: dec })).body.status, 'verified');
  st = (await call('GET', '/api/v1/status', { key: null })).body;
  assert.equal(st.retry_queue.length, 0);
  assert.equal(st.metrics.find(m => m.metric === 'building_transfers').actual_period, '2026-12');
});

test('overdue release is reported as missing period', async () => {
  const { call, db } = await seeded();
  await call('POST', '/api/v1/dev/releases', { body: { releases: [{ source_id: 'ntpc-land', metric: 'building_transfers', period: '2026-12', expected_at: '2027-01-10T09:30:00Z' }] } });
  const { status } = await import('../src/store.js');
  const before = await status(db, {}, new Date('2027-01-01T00:00:00Z'));
  assert.equal(before.metrics.find(m => m.metric === 'building_transfers').missing_periods.length, 0);
  const after = await status(db, {}, new Date('2027-01-12T00:00:00Z'));
  const m = after.metrics.find(m => m.metric === 'building_transfers');
  assert.equal(m.expected_period, '2026-12'); assert.equal(m.actual_period, '2026-11');
  assert.deepEqual(m.missing_periods.map(p => p.period), ['2026-12']);
});

test('signature checks: right key works, everything else is refused', async () => {
  const { call, count, env } = setup();
  assert.equal((await call('GET', '/api/v1/dev/whoami')).status, 200);
  assert.equal((await call('GET', '/api/v1/dev/whoami', { key: OTHER })).body.error, 'unknown_key');
  // Attacker copies the right key id but signs with another key.
  const forged = await signHeaders({ url: BASE + '/api/v1/dev/whoami', method: 'GET', ...OTHER });
  const good = await signHeaders({ url: BASE + '/api/v1/dev/whoami', method: 'GET', ...DEV });
  forged['x-re-key-id'] = good['x-re-key-id'];
  assert.equal((await call('GET', '/api/v1/dev/whoami', { key: null, headers: forged })).body.error, 'bad_signature');
  assert.equal((await call('GET', '/api/v1/dev/whoami', { key: null, headers: good })).status, 200);
  assert.equal((await call('GET', '/api/v1/dev/whoami', { key: null, headers: good })).body.error, 'replayed_nonce');
  assert.equal((await call('GET', '/api/v1/dev/whoami', { nowSec: Math.floor(Date.now() / 1000) - 600 })).body.error, 'expired_or_future_timestamp');
  assert.equal((await call('POST', '/api/v1/dev/batches', { body: nov(), tamper: JSON.stringify({ ...nov(), batch_id: 'evil-batch' }) })).body.error, 'body_digest_mismatch');
  assert.equal((await call('GET', '/api/v1/dev/whoami', { base: 'http://' + HOST })).body.error, 'https_required');
  assert.equal((await call('GET', '/api/v1/dev/whoami', { base: 'https://other.test' })).body.error, 'wrong_site');
  // Signature made for a different path cannot be reused.
  const h = await signHeaders({ url: BASE + '/api/v1/dev/whoami', method: 'GET', ...DEV });
  assert.equal((await call('GET', '/api/v1/dev/audit', { key: null, headers: h })).body.error, 'bad_signature');
  // CG / anonymous: no signature, cannot write; read endpoints refuse writes.
  assert.equal((await call('POST', '/api/v1/dev/batches', { body: nov(), key: null })).status, 401);
  assert.equal((await call('POST', '/api/v1/observations?metric=building_transfers', { body: nov(), key: null })).status, 405);
  assert.equal((await call('POST', '/api/v1/dev/sql', { body: { sql: 'DROP TABLE observations' } })).status, 404);
  assert.equal(await count(), 0);
  const audit = (await call('GET', '/api/v1/dev/audit')).body.rows;
  assert.ok(audit.some(a => a.outcome === 'denied' && a.detail === 'replayed_nonce'));
  assert.ok(audit.every(a => !/signature|BEGIN|x-re/i.test(JSON.stringify(a)) || a.detail === 'bad_signature'));
  env.RE_DEV_PUBLIC_KEY = '';
  assert.equal((await call('GET', '/api/v1/dev/whoami')).body.error, 'maintenance_disabled_no_public_key');
});

test('data scope: unknown metric, foreign area, foreign source URL and oversized input are refused without writes', async () => {
  const { call, count } = setup();
  const bad = [
    { ...nov(), metric: 'anything' },
    { ...nov(), rows: [...nov().rows, { area: '大安區', value: 1 }] },
    { ...nov(), source_url: 'https://evil.example/x.pdf' },
    { ...nov(), source_id: 'taipei-land' },
    { ...nov(), period: '2026-13' },
    { ...nov(), unit: '件' },
  ];
  for (const b of bad) assert.equal((await call('POST', '/api/v1/dev/batches', { body: b })).status, 422, JSON.stringify(b).slice(0, 80));
  const big = nov(); big.raw_summary = 'x'.repeat(300 * 1024);
  assert.equal((await call('POST', '/api/v1/dev/batches', { body: big })).status, 413);
  assert.equal(await count(), 0);
});

test('observations paginate on a fixed batch even if a revision lands between pages', async () => {
  const { call } = await seeded();
  const p1 = (await call('GET', '/api/v1/observations?metric=building_transfers&period=2026-11&limit=10', { key: null })).body;
  assert.equal(p1.count, 10, JSON.stringify(p1)); assert.ok(p1.next_cursor);
  for (const f of ['unit', 'as_of_batch_seq']) assert.ok(f in p1);
  for (const f of ['value', 'sample', 'quality', 'period', 'source_url', 'published_at', 'fetched_at', 'revision', 'batch_id', 'check_status']) assert.ok(f in p1.rows[0], f);
  const rev = nov(); rev.batch_id = 'ntpc-2026-11-midpage'; rev.rows.forEach(r => { r.value += 1; }); rev.expect.total = 3829;
  assert.equal((await call('POST', '/api/v1/dev/batches', { body: rev })).body.status, 'verified');
  const seen = [...p1.rows]; let cursor = p1.next_cursor;
  while (cursor) {
    const p = (await call('GET', '/api/v1/observations?metric=building_transfers&period=2026-11&limit=10&cursor=' + cursor, { key: null })).body;
    seen.push(...p.rows); cursor = p.next_cursor;
  }
  assert.equal(seen.length, 29);
  assert.equal(seen.reduce((s, r) => s + r.value, 0), 3800);
  const now = (await call('GET', '/api/v1/observations?metric=building_transfers&period=2026-11&limit=500', { key: null })).body;
  assert.equal(now.rows.reduce((s, r) => s + r.value, 0), 3829);
});

test('optional read token, static assets and missing binding', async () => {
  const { call, env } = setup({ RE_READ_TOKEN: 'secret-token' });
  assert.equal((await call('GET', '/api/v1/status', { key: null })).status, 401);
  assert.equal((await call('GET', '/api/v1/status', { key: null, headers: { authorization: 'Bearer secret-token' } })).status, 200);
  assert.equal((await call('GET', '/index.html', { key: null })).body, 'asset');
  delete env.HOUSING_DB;
  assert.equal((await call('GET', '/api/v1/status', { key: null })).status, 503);
});

test('client loads an unencrypted OpenSSH Ed25519 private key', async () => {
  const k = generateKeyPairSync('ed25519');
  const seed = k.privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(16);
  const pub = createPublicKey(k.privateKey).export({ format: 'der', type: 'spki' }).subarray(12);
  const s = b => { const l = Buffer.alloc(4); l.writeUInt32BE(b.length); return Buffer.concat([l, b]); };
  const pubBlob = Buffer.concat([s(Buffer.from('ssh-ed25519')), s(pub)]);
  const check = Buffer.from('0102030401020304', 'hex');
  const priv = Buffer.concat([check, s(Buffer.from('ssh-ed25519')), s(pub), s(Buffer.concat([seed, pub])), s(Buffer.from('test')), Buffer.from([1, 2, 3])]);
  const file = Buffer.concat([Buffer.from('openssh-key-v1\0', 'latin1'), s(Buffer.from('none')), s(Buffer.from('none')), s(Buffer.alloc(0)), Buffer.from([0, 0, 0, 1]), s(pubBlob), s(priv)]);
  const pem = '-----BEGIN OPENSSH PRIVATE KEY-----\n' + file.toString('base64').match(/.{1,70}/g).join('\n') + '\n-----END OPENSSH PRIVATE KEY-----\n';
  const key = await signer(loadPrivateKey(pem));
  assert.deepEqual(Buffer.from(key.publicRaw), Buffer.from(pub));
  const { call } = setup({ RE_DEV_PUBLIC_KEY: 'ssh-ed25519 ' + pubBlob.toString('base64') + ' slime-dev' });
  assert.equal((await call('GET', '/api/v1/dev/whoami', { key })).status, 200);
});

test('series lists every month since the first, keeps gaps null and uses the latest verified revision', async () => {
  const { call } = await seeded();
  const add = async (id, period, value) => {
    const b = nov(); Object.assign(b, { batch_id: id, period, fetched_at: '2026-12-22' }); b.rows.find(r => r.area === '板橋區').value = value;
    b.expect.total = b.rows.reduce((s, r) => s + r.value, 0);
    assert.equal((await call('POST', '/api/v1/dev/batches', { body: b })).body.status, 'verified');
  };
  await add('ntpc-2026-07', '2026-07', 500); await add('ntpc-2026-07-r2', '2026-07', 510); await add('ntpc-2021-11', '2021-11', 700);
  const bad = nov(); Object.assign(bad, { batch_id: 'ntpc-2026-07-bad', period: '2026-07' }); bad.rows[0].value = 9999;
  assert.equal((await call('POST', '/api/v1/dev/batches', { body: bad })).body.status, 'rejected');
  const r = await call('GET', '/api/v1/series', { key: null }), nt = r.body.series.building_transfers;
  assert.equal(r.status, 200); assert.equal(r.body.complete, true);
  assert.equal(nt.periods.length, 61); assert.equal(nt.periods[0], '2021-11');
  assert.equal(Object.keys(nt.values).length, 29);
  assert.deepEqual(nt.values['板橋區'].slice(-6), [null, 510, null, null, 430, 636]);
  assert.deepEqual(r.body.series.housing_price_index.values['全市'], [131.67, 130.17]);
  assert.equal(r.body.series.taipei_building_transfers, undefined);
  for (const [period, value] of [['2021', 100], ['2023', 120]]) {
    const rows = TAIPEI_DISTRICTS.map(area => ({ area, value }));
    const y = await call('POST', '/api/v1/dev/batches', { body: { batch_id: 'tp-year-' + period, metric: 'taipei_building_transfers', source_id: 'taipei-land', period, source_url: 'https://land.gov.taipei/x', fetched_at: '2026-12-22', rows, expect: { total: value * 12 } } });
    assert.equal(y.body.status, 'verified');
  }
  const year = (await call('GET', '/api/v1/series', { key: null })).body.series.taipei_building_transfers;
  assert.deepEqual([year.periods, year.values['大安區']], [['2021', '2022', '2023'], [100, null, 120]]);
  // Taipei monthly transfers by sale are cut out of the causes metric: one city, one cause, gaps kept.
  assert.equal(r.body.series.taipei_monthly_transfers, undefined);
  for (const [period, sale] of [['2003-01', 4000], ['2003-03', 5000]]) {
    const rows = ['台北市', '新北市'].flatMap((area, i) => ['sale', 'auction', 'inherit', 'gift', 'spouse'].map((segment, j) => ({ area, segment, value: sale * (i + 1) + j })));
    const m = await call('POST', '/api/v1/dev/batches', { body: { batch_id: 'causes-' + period, metric: 'city_transfer_causes', source_id: 'moi-landreg', period, source_url: 'https://statis.moi.gov.tw/x', fetched_at: '2026-12-22', rows } });
    assert.equal(m.body.status, 'verified', JSON.stringify(m.body));
  }
  assert.deepEqual((await call('GET', '/api/v1/series', { key: null })).body.series.taipei_monthly_transfers, { unit: '棟', periods: ['2003-01', '2003-02', '2003-03'], values: { 台北市: [4000, null, 5000] } });
  await add('ntpc-2021-12', '2021-12', 705);
  const full = (await call('GET', '/api/v1/series', { key: null })).body.series.building_transfers;
  assert.equal(full.periods.length, 61); assert.deepEqual(full.values['板橋區'].slice(0, 3), [700, 705, null]);
  assert.equal((await call('POST', '/api/v1/series', { key: null, body: {} })).status, 405);
  assert.equal((await setup().call('GET', '/api/v1/series', { key: null })).body.complete, false);
});

test('page data: one database round trip, 304 until a new batch is verified, no storing of status', async () => {
  const { call, env, db } = await seeded();
  const read = async (path, headers = {}, e = env) => { const r = await worker.fetch(new Request(BASE + path, { headers }), e); return { status: r.status, tag: r.headers.get('etag'), cache: r.headers.get('cache-control'), body: await r.text() }; };
  let calls = 0;
  const counted = s => ({ bind: (...a) => counted(s.bind(...a)), first: () => { calls++; return s.first(); }, all: () => { calls++; return s.all(); }, raw: s });
  const slow = () => ({ ...env, HOUSING_DB: { prepare: q => counted(db.prepare(q)), batch: l => { calls++; return db.batch(l.map(s => s.raw)); } } });
  for (const p of ['snapshot', 'series', 'prices', 'prices?range=all', 'supply', 'rents', 'mortgage', 'transfers', 'people', 'income', 'buyers', 'land', 'index', 'ages', 'types', 'renewal']) {
    calls = 0; const r = await read('/api/v1/' + p, {}, slow()); assert.equal(r.status, 200, p); assert.equal(calls, 1, p); assert.ok(r.tag, p); assert.equal(r.cache, 'private, no-cache', p);
  }
  const e = slow(), a = await read('/api/v1/snapshot', {}, e); calls = 0;
  assert.deepEqual(await read('/api/v1/snapshot', {}, e), a); assert.equal(calls, 1); // kept text, only the batch number is asked
  for (const tag of [a.tag, a.tag.slice(2), '"x", ' + a.tag]) { const r = await read('/api/v1/snapshot', { 'if-none-match': tag }, e); assert.equal(r.status, 304); assert.equal(r.body, ''); assert.equal(r.tag, a.tag); }
  assert.equal((await read('/api/v1/snapshot', { 'if-none-match': a.tag }, { ...e, RE_APP_VERSION: 'next' })).status, 200); // a release refreshes everything
  assert.equal((await read('/api/v1/prices?range=x', { 'if-none-match': '"x"' }, e)).status, 422);
  // A correction must show at once, both with the old tag and in the kept text.
  const b = nov(); b.batch_id += '-fix'; b.rows.find(r => r.area === '板橋區').value += 1; b.expect.total += 1;
  assert.equal((await call('POST', '/api/v1/dev/batches', { body: b })).body.status, 'verified');
  const after = await read('/api/v1/snapshot', { 'if-none-match': a.tag }, e); assert.equal(after.status, 200); assert.notEqual(after.tag, a.tag);
  assert.equal(JSON.parse(after.body).totals.ntpc[1], JSON.parse(a.body).totals.ntpc[1] + 1);
  const s = await read('/api/v1/status'); assert.equal(s.cache, 'no-store'); assert.equal(s.tag, null);
});

test('versioned files are kept for a day, only by the matching version', async () => {
  const { env } = setup(), cache = async (path, extra = {}) => (await worker.fetch(new Request(BASE + path), { ...env, ...extra })).headers.get('cache-control');
  assert.equal(await cache('/app.js?v=test'), 'public, max-age=86400');
  assert.equal(await cache('/app.js?v=next'), null); assert.equal(await cache('/'), null);
  assert.equal(await cache('/gone.js?v=test', { ASSETS: { fetch: () => new Response('', { status: 404 }) } }), null);
});

test('page addresses: /taiwan and /taipei-newtaipei serve their files, / is unchanged', async () => {
  const { env } = setup({ ASSETS: { fetch: r => new Response(new URL(r.url).pathname) } });
  const get = (p, method = 'GET') => worker.fetch(new Request(BASE + p, { method }), env);
  for (const [p, file] of [['/taiwan', '/taiwan.html'], ['/taipei-newtaipei', '/index.html'], ['/', '/'], ['/style.css', '/style.css'], ['/taoyuan-hsinchu', '/taoyuan-hsinchu']]) assert.equal(await (await get(p)).text(), file);
  const slash = await get('/taiwan/?a=1');
  assert.deepEqual([slash.status, slash.headers.get('location')], [308, '/taiwan?a=1']);
  // Every open group on the map must have an address here.
  const open = [...readFileSync(new URL('dist/taiwan.js', root), 'utf8').matchAll(/^\{id:'([\w-]+)'.*ok:1\}/gm)].map(m => m[1]);
  assert.deepEqual(open, ['taipei-newtaipei']);
  for (const id of open) assert.equal(await (await get('/' + id)).text(), '/index.html');
});

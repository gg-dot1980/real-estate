// Housing D1 data access. All SQL is fixed and parameterised.
import { BUYER_GROUPS, METRICS, SOURCES, LIMITS, TAIPEI_DISTRICTS, NTPC_DISTRICTS, CITIES, HOME_SEGMENTS, HOME_TYPES, RENT_SEGMENTS, CAUSES, AGES } from './registry.js';
import { layoutProblem } from './layouts.js';
import { rentKindProblem } from './rentkinds.js';
import { sha256hex, b64url, b64decode } from './auth.js';

export class InputError extends Error {
  constructor(code, detail) { super(code); this.status = 422; this.code = code; this.detail = detail; }
}
const ISO = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/;
const ID = /^[a-z0-9][a-z0-9._-]{2,80}$/;
const nowIso = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const KEY = 'metric,area,period,segment,unit,source_id,revision';

function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
function need(cond, code, detail) { if (!cond) throw new InputError(code, detail); }

// Validates shape and data scope. Scope violations throw (nothing is written);
// data-quality problems are returned as checks so the run is still recorded.
export function validateBatch(b) {
  need(b && typeof b === 'object' && !Array.isArray(b), 'body_must_be_object');
  need(ID.test(b.batch_id || ''), 'bad_batch_id');
  const m = METRICS[b.metric]; need(m, 'unknown_metric', b.metric);
  need(b.source_id === m.source, 'source_not_allowed_for_metric');
  need(m.period.test(b.period || ''), 'bad_period');
  need((b.unit ?? m.unit) === m.unit, 'bad_unit');
  need(['official', 'proxy'].includes(b.quality || 'official'), 'bad_quality');
  let src; try { src = new URL(b.source_url); } catch { src = null; }
  need(src && src.protocol === 'https:' && [SOURCES[m.source].host, ...(SOURCES[m.source].also || [])].includes(src.host), 'source_url_not_allowed');
  need(ISO.test(b.fetched_at || ''), 'bad_fetched_at');
  need(b.published_at == null || ISO.test(b.published_at), 'bad_published_at');
  const segments = m.segments.filter(s => !(m.from?.[s] > b.period));
  need(Array.isArray(b.rows) && b.rows.length >= 1 && b.rows.length <= LIMITS.rows, 'bad_rows');
  if (m.total) need(Number.isFinite(b.expect?.total), 'expect_total_required');
  for (const r of b.rows) {
    need(r && m.areas.includes(r.area), 'area_out_of_scope', r && r.area);
    need(segments.includes(r.segment ?? 'all'), 'segment_out_of_scope', r.segment);
  }
  need(!!m.doc === (b.doc != null), 'doc_not_expected_or_missing');
  const checks = [], seen = new Set(), rows = [];
  for (const r of b.rows) {
    const seg = r.segment ?? 'all', k = r.area + '|' + seg;
    const bad = seen.has(k) ? 'duplicate_row'
      : (typeof r.value !== 'number' || !Number.isFinite(r.value)) ? 'value_not_number'
      : (m.integer && !Number.isInteger(r.value)) ? 'value_not_integer'
      : (m.min != null && r.value < m.min) || (m.max != null && r.value > m.max) ? 'value_out_of_range'
      : (r.sample != null && !(Number.isInteger(r.sample) && r.sample >= 0)) ? 'bad_sample' : null;
    if (seen.has(k)) { checks.push({ area: r.area, segment: seg, status: 'invalid', reason: bad }); continue; }
    seen.add(k);
    rows.push({ area: r.area, segment: seg, value: r.value, sample: r.sample ?? null });
    checks.push({ area: r.area, segment: seg, status: bad ? 'invalid' : 'ok', reason: bad });
  }
  if (m.complete) for (const a of m.areas) for (const s of segments)
    if (!seen.has(a + '|' + s)) checks.push({ area: a, segment: s, status: 'missing', reason: 'absent_in_batch' });
  const actualTotal = rows.reduce((s, r) => s + (typeof r.value === 'number' ? r.value : 0), 0);
  const summary = { expected_areas: b.expect?.areas ?? (m.complete ? m.areas.length : null), actual_areas: new Set(rows.map(r => r.area)).size,
    expected_total: b.expect?.total ?? null, actual_total: +actualTotal.toFixed(6) };
  if (summary.expected_areas != null && summary.expected_areas !== summary.actual_areas)
    checks.push({ area: '_batch', segment: 'areas', status: 'invalid', reason: `areas ${summary.actual_areas}/${summary.expected_areas}` });
  if (summary.expected_total != null)
    checks.push({ area: '_batch', segment: 'total', status: Math.abs(summary.expected_total - summary.actual_total) < 1e-6 ? 'ok' : 'invalid',
      reason: `sum ${summary.actual_total} expected ${summary.expected_total}` });
  // A doc is only stored whole, so a bad one is refused instead of recorded.
  const check = { layouts: layoutProblem, rentkinds: rentKindProblem }[m.doc], problem = check ? check(b.doc, rows, b.period) : null; need(!problem, 'bad_doc', problem);
  const verified = checks.every(c => c.status === 'ok');
  return { metric: m, rows, checks, summary, verified };
}

export async function importBatch(db, b) {
  const v = validateBatch(b);
  const unit = v.metric.unit, quality = b.quality || 'official';
  const content = await sha256hex(stable({ ...b, fetched_at: undefined }));
  const prior = await db.prepare('SELECT id,status,content_sha256,seq FROM batches WHERE id=?').bind(b.batch_id).first();
  if (prior) {
    if (prior.content_sha256 !== content) throw Object.assign(new InputError('batch_id_reused_with_different_content'), { status: 409 });
    return { batch_id: prior.id, status: prior.status, idempotent_replay: true, new_revisions: 0 };
  }
  const now = nowIso(), runId = 'run-' + b.batch_id;
  // Latest verified value and highest revision of each key, to append revisions only on change.
  const existing = (await db.prepare(
    `SELECT o.area,o.segment,o.value,o.revision,m.sample,b.status FROM observations o
     JOIN observation_meta m USING(${KEY}) JOIN batches b ON b.seq=m.batch_seq
     WHERE o.metric=? AND o.period=? AND o.unit=? AND o.source_id=?`).bind(b.metric, b.period, unit, b.source_id).all()).results;
  const maxRev = new Map(), current = new Map();
  for (const e of existing) {
    const k = e.area + '|' + e.segment;
    maxRev.set(k, Math.max(maxRev.get(k) || 0, e.revision));
    if (e.status === 'verified' && (!current.has(k) || current.get(k).revision < e.revision)) current.set(k, e);
  }
  const src = SOURCES[b.source_id];
  const stmts = [
    db.prepare('INSERT OR IGNORE INTO sources(id,url,cadence,description) VALUES(?,?,?,?)').bind(b.source_id, 'https://' + src.host + '/', src.cadence, src.org + '・' + src.title),
    db.prepare('INSERT INTO runs(id,source_id,started_at,ended_at,status,detail) VALUES(?,?,?,?,?,?)')
      .bind(runId, b.source_id, now, now, v.verified ? 'verified' : 'failed', JSON.stringify({ batch_id: b.batch_id, ...v.summary })),
  ];
  const s = v.summary;
  stmts.push(db.prepare(`INSERT INTO batches(id,run_id,source_id,metric,period,status,content_sha256,raw_sha256,source_version,raw_summary,source_url,published_at,fetched_at,rows,
    expected_areas,actual_areas,expected_total,actual_total,created_at,verified_at,detail) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(b.batch_id, runId, b.source_id, b.metric, b.period, v.verified ? 'verified' : 'rejected', content, b.raw_sha256 ?? null, b.source_version ?? null,
      b.raw_summary ? String(b.raw_summary).slice(0, 2000) : null, b.source_url, b.published_at ?? null, b.fetched_at, v.rows.length,
      s.expected_areas, s.actual_areas, s.expected_total, s.actual_total, now, v.verified ? now : null, b.doc ? JSON.stringify(b.doc) : null)); // detail: the doc of metrics that have one
  let added = 0;
  for (const r of v.rows) {
    const k = r.area + '|' + r.segment, cur = current.get(k);
    if (cur && cur.value === r.value && (r.sample == null || cur.sample === r.sample)) continue; // unchanged: rerun creates no duplicate
    const rev = (maxRev.get(k) || 0) + 1; maxRev.set(k, rev); added++;
    stmts.push(db.prepare(`INSERT INTO observations(${KEY},value,published_at,fetched_at,run_id,quality) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(b.metric, r.area, b.period, r.segment, unit, b.source_id, rev, r.value, b.published_at ?? null, b.fetched_at, runId, quality));
    stmts.push(db.prepare(`INSERT INTO observation_meta(${KEY},batch_seq,sample) VALUES(?,?,?,?,?,?,?,(SELECT seq FROM batches WHERE id=?),?)`)
      .bind(b.metric, r.area, b.period, r.segment, unit, b.source_id, rev, b.batch_id, r.sample));
  }
  for (const c of v.checks)
    stmts.push(db.prepare('INSERT OR REPLACE INTO checks(run_id,metric,area,period,segment,status,reason,retry_at) VALUES(?,?,?,?,?,?,?,?)')
      .bind(runId, b.metric, c.area, b.period, c.segment, c.status, c.reason, null));
  stmts.push(db.prepare('UPDATE batches SET new_revisions=? WHERE id=?').bind(added, b.batch_id));
  if (v.verified) stmts.push(db.prepare('UPDATE releases SET published_at=COALESCE(published_at,?),updated_at=? WHERE source_id=? AND metric=? AND period=?')
    .bind(b.published_at ?? now, now, b.source_id, b.metric, b.period));
  await db.batch(stmts);
  return { batch_id: b.batch_id, run_id: runId, status: v.verified ? 'verified' : 'rejected', new_revisions: added, summary: s,
    problems: v.checks.filter(c => c.status !== 'ok') };
}

// Records a run that produced no verified batch (source down, not yet published, ...),
// with retry_at for each pending item. Values are never written here.
export async function recordChecks(db, body) {
  need(body && ID.test(body.run_id || ''), 'bad_run_id');
  need(SOURCES[body.source_id], 'unknown_source');
  need(['failed', 'partial'].includes(body.status), 'bad_status');
  need(Array.isArray(body.checks) && body.checks.length >= 1 && body.checks.length <= LIMITS.rows, 'bad_checks');
  for (const c of body.checks) {
    const m = METRICS[c.metric];
    need(m && m.source === body.source_id, 'metric_out_of_scope', c.metric);
    need(m.period.test(c.period || '') && (m.areas.includes(c.area) || c.area === '_batch'), 'scope_out_of_range');
    need(['pending', 'missing', 'unavailable', 'proxy'].includes(c.status), 'bad_check_status');
    need(c.retry_at == null || ISO.test(c.retry_at), 'bad_retry_at');
  }
  const runId = 'run-' + body.run_id, now = nowIso();
  if (await db.prepare('SELECT id FROM runs WHERE id=?').bind(runId).first()) return { run_id: runId, idempotent_replay: true };
  const src = SOURCES[body.source_id];
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO sources(id,url,cadence,description) VALUES(?,?,?,?)').bind(body.source_id, 'https://' + src.host + '/', src.cadence, src.org + '・' + src.title),
    db.prepare('INSERT INTO runs(id,source_id,started_at,ended_at,status,detail) VALUES(?,?,?,?,?,?)').bind(runId, body.source_id, now, now, body.status, String(body.detail || '').slice(0, 500)),
    ...body.checks.map(c => db.prepare('INSERT OR REPLACE INTO checks(run_id,metric,area,period,segment,status,reason,retry_at) VALUES(?,?,?,?,?,?,?,?)')
      .bind(runId, c.metric, c.area, c.period, c.segment || 'all', c.status, String(c.reason || '').slice(0, 300), c.retry_at ?? null)),
  ]);
  return { run_id: runId, recorded: body.checks.length };
}

export async function upsertReleases(db, body) {
  need(Array.isArray(body?.releases) && body.releases.length >= 1 && body.releases.length <= 200, 'bad_releases');
  for (const r of body.releases) {
    const m = METRICS[r.metric];
    need(m && m.source === r.source_id && m.period.test(r.period || ''), 'release_out_of_scope');
    need(ISO.test(r.expected_at || '') && (r.published_at == null || ISO.test(r.published_at)), 'bad_release_dates');
  }
  const now = nowIso(), src = id => SOURCES[id];
  await db.batch(body.releases.flatMap(r => [
    db.prepare('INSERT OR IGNORE INTO sources(id,url,cadence,description) VALUES(?,?,?,?)').bind(r.source_id, 'https://' + src(r.source_id).host + '/', src(r.source_id).cadence, src(r.source_id).org + '・' + src(r.source_id).title),
    db.prepare(`INSERT INTO releases(source_id,metric,period,expected_at,published_at,note,updated_at) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(source_id,metric,period) DO UPDATE SET expected_at=excluded.expected_at,published_at=COALESCE(excluded.published_at,releases.published_at),note=excluded.note,updated_at=excluded.updated_at`)
      .bind(r.source_id, r.metric, r.period, r.expected_at, r.published_at ?? null, r.note ? String(r.note).slice(0, 300) : null, now),
  ]));
  return { upserted: body.releases.length };
}

// ---------- reads (verified batches only) ----------
const CURRENT = `
 SELECT o.metric,o.area,o.period,o.segment,o.unit,o.value,o.quality,o.source_id,o.revision,o.published_at,o.fetched_at,
        m.sample,b.id AS batch_id,b.seq AS batch_seq,b.source_url,b.status AS batch_status,
        (SELECT c.status FROM checks c WHERE c.run_id=b.run_id AND c.metric=o.metric AND c.area=o.area AND c.period=o.period AND c.segment=o.segment) AS check_status
 FROM observations o JOIN observation_meta m USING(${KEY}) JOIN batches b ON b.seq=m.batch_seq`;
const LATEST = `b.status='verified' AND b.seq<=?1 AND o.revision=(SELECT MAX(o2.revision) FROM observations o2 JOIN observation_meta m2 USING(${KEY})
   JOIN batches b2 ON b2.seq=m2.batch_seq AND b2.status='verified' AND b2.seq<=?1
   WHERE o2.metric=o.metric AND o2.area=o.area AND o2.period=o.period AND o2.segment=o.segment AND o2.unit=o.unit AND o2.source_id=o.source_id)`;

export async function headSeq(db) { return (await db.prepare("SELECT COALESCE(MAX(seq),0) s FROM batches WHERE status='verified'").first()).s; }

export async function listObservations(db, q) {
  const metric = q.get('metric');
  need(METRICS[metric], 'unknown_metric');
  const limit = Math.min(Math.max(parseInt(q.get('limit') || '200', 10) || 200, 1), LIMITS.pageSize);
  let asof, after = null;
  if (q.get('cursor')) {
    try { const c = JSON.parse(new TextDecoder().decode(b64decode(q.get('cursor')))); asof = c.s; after = c.a; } catch { throw new InputError('bad_cursor'); }
    need(Number.isInteger(asof) && Array.isArray(after) && after.length === 4, 'bad_cursor');
  } else asof = await headSeq(db);
  const where = ['o.metric=?2'], args = [asof, metric];
  for (const f of ['area', 'period', 'segment']) if (q.get(f)) { args.push(q.get(f)); where.push(`o.${f}=?${args.length}`); }
  if (q.get('batch')) { args.push(q.get('batch')); where.push(`b.id=?${args.length} AND b.status='verified' AND b.seq<=?1`); }
  else where.push(LATEST);
  if (after) { args.push(...after); const n = args.length; where.push(`(o.period,o.area,o.segment,o.source_id)>(?${n - 3},?${n - 2},?${n - 1},?${n})`); }
  args.push(limit + 1);
  const rows = (await db.prepare(`${CURRENT} WHERE ${where.join(' AND ')} ORDER BY o.period,o.area,o.segment,o.source_id LIMIT ?${args.length}`).bind(...args).all()).results;
  const more = rows.length > limit; if (more) rows.pop();
  const last = rows[rows.length - 1];
  const next = more ? b64url(new TextEncoder().encode(JSON.stringify({ s: asof, a: [last.period, last.area, last.segment, last.source_id] }))) : null;
  return { metric, unit: METRICS[metric].unit, as_of_batch_seq: asof, count: rows.length, next_cursor: next, rows };
}

export async function status(db, env, now = new Date()) {
  const iso = now.toISOString();
  // One round trip for everything: a separate call per metric took more than 20 s on the live site.
  const ids = Object.keys(METRICS), per = 5;
  const got = (await db.batch([
    db.prepare('SELECT MAX(version) v FROM schema_version'),
    db.prepare("SELECT MAX(verified_at) t, MAX(seq) s FROM batches WHERE status='verified'"),
    db.prepare(`SELECT c.metric,c.area,c.period,c.segment,c.status,c.reason,c.retry_at,c.run_id FROM checks c
      WHERE c.status IN ('pending','missing','unavailable') AND NOT EXISTS(SELECT 1 FROM batches b WHERE b.metric=c.metric AND b.period=c.period AND b.status='verified')
      ORDER BY c.retry_at IS NULL, c.retry_at LIMIT 200`),
    ...ids.flatMap(id => [
      db.prepare("SELECT period,id,verified_at FROM batches WHERE metric=? AND status='verified' ORDER BY period DESC,seq DESC LIMIT 1").bind(id),
      db.prepare('SELECT period,expected_at FROM releases WHERE metric=? AND expected_at<=? ORDER BY period DESC LIMIT 1').bind(id, iso),
      db.prepare(`SELECT r.period,r.expected_at FROM releases r WHERE r.metric=? AND r.expected_at<=?
        AND NOT EXISTS(SELECT 1 FROM batches b WHERE b.metric=r.metric AND b.period=r.period AND b.status='verified') ORDER BY r.period`).bind(id, iso),
      db.prepare(`SELECT COUNT(*) n FROM observations o JOIN observation_meta m USING(${KEY}) JOIN batches b ON b.seq=m.batch_seq
        WHERE o.metric=? AND b.status='verified' AND o.revision>1`).bind(id),
      db.prepare("SELECT id,period,created_at FROM batches WHERE metric=? AND status='rejected' ORDER BY seq DESC LIMIT 3").bind(id),
    ]),
  ])).map(r => r.results);
  const [[schema], [last], retry] = got;
  const metrics = ids.map((id, i) => {
    const m = METRICS[id], [[actual], [expected], overdue, [revised], rejected] = got.slice(3 + i * per, 3 + (i + 1) * per);
    return { metric: id, source_id: m.source, unit: m.unit, expected_period: expected?.period ?? null, actual_period: actual?.period ?? null,
      latest_batch: actual?.id ?? null, verified_at: actual?.verified_at ?? null, missing_periods: overdue, revised_observations: revised.n, recent_rejected: rejected };
  });
  return { version: env.RE_APP_VERSION || 'dev', schema_version: schema?.v ?? null, generated_at: iso, latest_batch_seq: last?.s ?? 0,
    last_success_at: last?.t ?? null, metrics, retry_queue: retry };
}

// Page data. A D1 call costs a network round trip (about 0.25 s on the live site), so every function below sends all its
// statements in one db.batch. A batch is one transaction: seq and all rows come from the same state of the database.
const LAST = metric => `(SELECT MAX(period) FROM batches WHERE metric='${metric}' AND status='verified')`; // fixed metric names only
// Verified rows of a metric. Ordered by revision, so the latest verified revision of each key wins.
const rowsOf = (db, metric, { cols = 'o.area,o.period,o.segment,o.value', where = '', args = [], order = 'o.revision' } = {}) => db.prepare(`SELECT ${cols}
  FROM observations o JOIN observation_meta m USING(${KEY}) JOIN batches b ON b.seq=m.batch_seq WHERE o.metric=? AND b.status='verified' ${where} ORDER BY ${order}`).bind(metric, ...args);
const SAMPLED = 'o.area,o.period,o.segment,o.value,m.sample';
// Runs the named statements in one round trip; returns their rows by name, plus seq (latest verified batch).
async function readAll(db, stmts) {
  const names = Object.keys(stmts), [head, ...rest] = await db.batch([db.prepare("SELECT COALESCE(MAX(seq),0) s FROM batches WHERE status='verified'"), ...names.map(n => stmts[n])]);
  return { ...Object.fromEntries(names.map((n, i) => [n, rest[i].results])), seq: head.results[0].s };
}

// Builds the page snapshot (same shape as web/app/data.js) from the two latest verified periods.
export async function snapshot(db, env = {}) {
  const cur = (metric, where = '') => rowsOf(db, metric, { cols: 'o.area,o.period,o.segment,o.value,o.fetched_at,b.source_url', where, order: 'o.period,o.area,o.segment,o.revision' });
  const two = metric => `AND o.period IN (SELECT DISTINCT period FROM batches WHERE metric='${metric}' AND status='verified' ORDER BY period DESC LIMIT 2)`;
  const got = await readAll(db, { ntpc: cur('building_transfers', two('building_transfers')), tpi: cur('housing_price_index', two('housing_price_index')),
    ltv: cur('new_mortgage_ltv'), rate: cur('new_mortgage_rate'), tx: cur('taipei_transactions'), amt: cur('taipei_transaction_amount'), chg: cur('taipei_district_change'),
    totals: db.prepare("SELECT period,expected_total t FROM batches WHERE metric='building_transfers' AND status='verified' ORDER BY seq"),
    newest: db.prepare("SELECT fetched_at f FROM batches WHERE status='verified' ORDER BY seq DESC LIMIT 1") });
  const { seq } = got, latest = rows => [...new Map(rows.map(r => [`${r.period}|${r.area}|${r.segment}`, r])).values()];
  const periods = rows => [...new Set(rows.map(r => r.period))].sort().slice(-2);
  const problems = [];
  const ntpc = latest(got.ntpc), np = periods(ntpc), tpi = latest(got.tpi), tp = periods(tpi), ltv = latest(got.ltv), rate = latest(got.rate);
  const lp = [...new Set(ltv.map(r => r.period))].sort().pop();
  if (np.length < 2) problems.push('building_transfers needs 2 verified periods');
  if (tp.length < 2) problems.push('housing_price_index needs 2 verified periods');
  if (!lp) problems.push('new_mortgage_ltv missing');
  if (problems.length) return { complete: false, problems, batch_seq: seq };
  const val = (rows, p, area, seg = 'all') => rows.find(r => r.period === p && r.area === area && r.segment === seg)?.value;
  const districts = [...new Set(ntpc.filter(r => np.includes(r.period)).map(r => r.area))].map(a => [a, val(ntpc, np[0], a), val(ntpc, np[1], a)]);
  if (districts.some(d => d[1] == null || d[2] == null)) return { complete: false, problems: ['building_transfers districts differ between periods'], batch_seq: seq };
  const taipei = ['全市', '大樓', '公寓', '小宅'].map(s => [s, val(tpi, tp[0], '台北市', s), val(tpi, tp[1], '台北市', s)]);
  const tx = latest(got.tx), amt = latest(got.amt), chg = latest(got.chg);
  const kpi = { transactions: [val(tx, tp[0], '台北市'), val(tx, tp[1], '台北市')], amount: [val(amt, tp[0], '台北市'), val(amt, tp[1], '台北市')],
    up: val(chg, tp[1], '台北市', 'up'), down: val(chg, tp[1], '台北市', 'down') };
  const loans = ['台北市', '新北市'].map(c => [c, val(ltv, lp, c), val(rate, lp, c)]);
  const urlOf = (rows, p) => rows.find(r => r.period === p)?.source_url;
  const label = p => p.replace('-', '/').replace(/^(\d{4})Q/, '$1 Q');
  const src = (id, rows, p) => [SOURCES[id].org, label(p), SOURCES[id].title, urlOf(rows, p)];
  const fetched = [...ntpc, ...tpi, ...ltv].map(r => r.fetched_at).sort().pop();
  // Taipei 12-district counts and amounts, latest period that has all 12 districts for both (absent before 2026-08).
  const dtx = tx.filter(r => r.area !== '台北市'), damt = amt.filter(r => r.area !== '台北市');
  const full = [...new Set(dtx.map(r => r.period))].filter(p => dtx.filter(r => r.period === p).length === 12 && damt.filter(r => r.period === p).length === 12).sort();
  const dp = full[full.length - 1];
  const taipeiDistricts = dp ? { periods: full, period: dp, rows: TAIPEI_DISTRICTS.map(a => [a, val(dtx, dp, a), val(damt, dp, a)]) } : null;
  return { complete: true, batch_seq: seq, version: env.RE_APP_VERSION || null, date: fetched.slice(0, 10), data_date: new Date(Date.parse(got.newest[0].f) + 288e5).toISOString().slice(0, 10), origin: 'd1', taipeiDistricts,
    periods: { ntpc: np, taipei: tp, loans: lp }, sources: [src('ntpc-land', ntpc, np[1]), src('taipei-land', tpi, tp[1]), src('jcic-cbc', ltv, lp)],
    districts, taipei, taipeiKpi: kpi, loans, totals: { ntpc: np.map(p => got.totals.findLast(r => r.period === p).t) } };
}

// Time series for the overview page: every period since the first is listed, and a period
// without a verified value stays null so that gaps are visible (never zero filled).
const SERIES = ['building_transfers', 'taipei_transactions', 'taipei_transaction_amount', 'housing_price_index', 'taipei_building_transfers', 'presale_cancellations', 'presale_filings'];
// Series cut out of a wider metric: Taipei homes and other buildings transferred by sale, every month since 2003 (city total only).
const CUTS = { taipei_monthly_transfers: ['city_transfer_causes', { where: 'AND o.area=? AND o.segment=?', args: ['台北市', 'sale'] }] };
const WINDOW = 60; // months of home prices sent by default
function periodRange(first, last) {
  if (last[4] === 'Q') { const q = p => +p.slice(0, 4) * 4 + +p.slice(5) - 1; return Array.from({ length: q(last) - q(first) + 1 }, (_, i) => `${Math.floor((q(first) + i) / 4)}Q${(q(first) + i) % 4 + 1}`); }
  if (/^\d{4}$/.test(last)) return Array.from({ length: +last - +first + 1 }, (_, i) => String(+first + i));
  const n = p => +p.slice(0, 4) * 12 + +p.slice(5) - 1;
  return Array.from({ length: n(last) - n(first) + 1 }, (_, i) => { const t = n(first) + i; return Math.floor(t / 12) + '-' + String(t % 12 + 1).padStart(2, '0'); });
}
export async function series(db, env = {}) {
  const list = [...SERIES.map(m => [m, m, {}]), ...Object.entries(CUTS).map(([name, [m, only]]) => [name, m, only])];
  const got = await readAll(db, { last: db.prepare("SELECT metric,MAX(period) p FROM batches WHERE status='verified' GROUP BY metric"),
    ...Object.fromEntries(list.map(([name, m, only]) => [name, rowsOf(db, m, { cols: 'o.area,o.period,o.segment,o.unit,o.value', ...only })])) }), { seq } = got, out = {};
  for (const [name, metric, only] of list) {
    const rows = got[name], last = got.last.find(r => r.metric === metric)?.p;
    if (!rows.length) continue;
    const periods = periodRange(rows.reduce((a, r) => r.period < a ? r.period : a, last), last), at = new Map(periods.map((p, i) => [p, i])), values = {};
    for (const r of rows) (values[r.segment === 'all' || only.where ? r.area : r.segment] ||= periods.map(() => null))[at.get(r.period)] = r.value;
    out[name] = { unit: rows[0].unit, periods, values };
  }
  return { complete: !!out.building_transfers, batch_seq: seq, version: env.RE_APP_VERSION || null, series: out };
}

// Home prices (實價登錄) for both cities and all districts, by segment: the last 60 months, or every month with range=all.
// first: earliest month of each segment, so the page knows whether there is more to load.
// n deals, u/un unit price median and its sample, m unit price mean, t/tn total price median and its sample.
// A district without a priced deal stays null; city counts are the sum of the districts.
const HOME = { home_sales: ['n'], home_unit_price: ['u', 'un'], home_unit_price_mean: ['m'], home_total_price: ['t', 'tn'] };
export async function prices(db, env = {}, q = null) {
  const range = q?.get('range') || 'recent'; need(['recent', 'all'].includes(range), 'bad_range');
  const where = range === 'all' ? '' : `AND o.period>=strftime('%Y-%m',${LAST('home_sales')}||'-01','-${WINDOW - 1} months')`;
  const read = await readAll(db, { last: db.prepare(`SELECT ${LAST('home_sales')} p`),
    // One district is enough: every batch has all districts.
    first: db.prepare(`SELECT o.segment s,MIN(o.period) p FROM observations o JOIN observation_meta m USING(${KEY}) JOIN batches b ON b.seq=m.batch_seq
      WHERE o.metric='home_sales' AND o.area='板橋區' AND b.status='verified' GROUP BY o.segment`),
    ...Object.fromEntries(Object.keys(HOME).map(m => [m, rowsOf(db, m, { cols: SAMPLED, where })])) });
  const { seq } = read, last = read.last[0].p;
  if (!last) return { complete: false, batch_seq: seq };
  const first = Object.fromEntries(read.first.map(r => [r.s, r.p])), got = Object.keys(HOME).map(m => [m, read[m]]);
  const periods = periodRange(got[0][1].reduce((a, r) => r.period < a ? r.period : a, last), last), at = new Map(periods.map((p, i) => [p, i])), areas = {};
  const cell = (a, s) => (areas[a] ||= {})[s] ||= Object.fromEntries(Object.values(HOME).flat().map(k => [k, periods.map(() => null)]));
  for (const [metric, rows] of got) for (const r of rows) {
    const i = at.get(r.period); if (i == null) continue;
    const c = cell(r.area, r.segment), [v, n] = HOME[metric];
    c[v][i] = r.value; if (n) c[n][i] = r.sample;
  }
  for (const [city, list] of [['台北市', TAIPEI_DISTRICTS], ['新北市', NTPC_DISTRICTS]]) for (const s of HOME_SEGMENTS)
    cell(city, s).n = periods.map((_, i) => { const v = list.map(a => areas[a]?.[s]?.n[i]); return v.some(x => x == null) ? null : v.reduce((x, y) => x + y, 0); });
  return { complete: true, batch_seq: seq, version: env.RE_APP_VERSION || null, range, first, periods, areas };
}

// Whole history of the listed metrics, by area and segment; a period without a value is null. Metrics never imported are left out.
// The newest batch that brought new values gives the source link and the date. more: other statements to send along; their rows are in rest.
async function history(db, metrics, more = {}) {
  const got = await readAll(db, { ...Object.fromEntries(metrics.flatMap(m => [['rows:' + m, rowsOf(db, m)],
    ['newest:' + m, db.prepare("SELECT source_url,published_at FROM batches WHERE metric=? AND status='verified' AND new_revisions>0 ORDER BY period DESC,seq DESC LIMIT 1").bind(m)]])), ...more }), out = {};
  const parts = (k, per) => (a, b) => { const n = p => +p.slice(0, 4) * per + +p.slice(5) - 1; return Array.from({ length: n(b) - n(a) + 1 }, (_, i) => `${Math.floor((n(a) + i) / per)}${k}${(n(a) + i) % per + 1}`); };
  const ranges = { Q: parts('Q', 4), H: parts('H', 2) };
  for (const metric of metrics) {
    const rows = got['rows:' + metric], [newest] = got['newest:' + metric];
    if (!rows.length) continue;
    const all = rows.map(r => r.period).sort(), first = all[0], last = all[all.length - 1], periods = (ranges[last[4]] || periodRange)(first, last);
    const at = new Map(periods.map((p, i) => [p, i])), values = {};
    for (const r of rows) ((values[r.area] ||= {})[r.segment] ||= periods.map(() => null))[at.get(r.period)] = r.value;
    out[metric] = { unit: METRICS[metric].unit, periods, values, source_url: newest.source_url, published_at: newest.published_at };
  }
  return { seq: got.seq, out, rest: Object.fromEntries(Object.keys(more).map(k => [k, got[k]])) };
}

// Housing supply, both cities, whole history: monthly permits (建照 build, 使照 use; ㎡ and cases) quarterly unsold new homes and half-yearly low-use homes,
// and the presale projects filed each quarter, by district (newcases: the page adds up the districts). Missing periods stay null.
export async function supply(db, env = {}) {
  const SUPPLY = ['home_permit_floor', 'home_permit_cases', 'unsold_new_homes', 'low_use_homes'], { seq, out: all } = await history(db, [...SUPPLY, 'taipei_presale_cases', 'taipei_presale_homes', 'ntpc_presale_cases', 'ntpc_presale_homes', 'ntpc_presale_list_cases', 'ntpc_presale_list_homes']);
  const pick = supply => Object.fromEntries(Object.entries(all).filter(([m]) => SUPPLY.includes(m) === supply)), out = pick(true), newcases = pick(false);
  return { complete: !!(out.home_permit_floor || out.unsold_new_homes || out.low_use_homes), batch_seq: seq, version: env.RE_APP_VERSION || null, series: out, newcases };
}

// Mortgages and affordability: new-loan ratio and rate per city (聯徵中心), the national house-loan rate, new lending and loan balances (央行), burden and price-to-income (內政部).
// districts: the latest quarter that all three district metrics have, both cities included; districts with fewer than 10 loans are absent at the source.
// price is the median 萬元/坪 of existing homes over the four quarters up to price_period, deals its sample.
const DISTRICT_LOANS = ['district_loan_amount', 'district_loan_ratio', 'district_loan_rate'];
export async function mortgage(db, env = {}) {
  const latest = `AND o.period=(SELECT MIN(p) FROM (SELECT MAX(period) p FROM batches WHERE metric IN ('${DISTRICT_LOANS.join("','")}') AND status='verified' GROUP BY metric))`;
  const { seq, out, rest } = await history(db, ['new_mortgage_ltv', 'new_mortgage_rate', 'house_loan_rate', 'housing_loan_burden', 'housing_price_income', 'house_loan_amount', 'house_loan_balance', 'construction_loan_balance'],
    { ...Object.fromEntries(DISTRICT_LOANS.map(m => [m, rowsOf(db, m, { cols: SAMPLED + ',b.source_url', where: latest })])), price: rowsOf(db, 'home_type_price', { cols: SAMPLED, where: `AND o.segment='all' AND o.period=${LAST('home_type_price')}` }) });
  const areas = {}, [any] = rest.district_loan_rate;
  for (const r of DISTRICT_LOANS.flatMap(m => rest[m])) Object.assign(areas[r.area] ||= {}, { [r.segment === 'all' ? 'rate' : r.segment]: r.value, n: r.sample });
  for (const r of rest.price) if (areas[r.area]) Object.assign(areas[r.area], { price: r.value, deals: r.sample });
  const districts = DISTRICT_LOANS.every(m => rest[m].length) ? { period: any.period, price_period: rest.price[0]?.period ?? null, areas, source_url: any.source_url } : null;
  return { complete: !!(out.house_loan_rate || out.housing_loan_burden), batch_seq: seq, version: env.RE_APP_VERSION || null, series: out, districts };
}

// The same district metrics for every quarter since 2009. A quarter in which the source leaves a district out (fewer than 10 loans) stays null.
export async function loanAreas(db, env = {}) {
  const got = await readAll(db, { ...Object.fromEntries(DISTRICT_LOANS.map(m => [m, rowsOf(db, m, { cols: SAMPLED })])),
    newest: db.prepare("SELECT source_url FROM batches WHERE metric='district_loan_rate' AND status='verified' AND new_revisions>0 ORDER BY period DESC,seq DESC LIMIT 1") });
  const base = { batch_seq: got.seq, version: env.RE_APP_VERSION || null };
  if (!DISTRICT_LOANS.every(m => got[m].length)) return { complete: false, ...base };
  const rows = DISTRICT_LOANS.flatMap(m => got[m]), all = rows.map(r => r.period).sort(), periods = periodRange(all[0], all.at(-1)), at = new Map(periods.map((p, i) => [p, i])), areas = {};
  for (const r of rows) {
    const a = areas[r.area] ||= Object.fromEntries(['n', 'loan', 'appraisal', 'ltv', 'ratio', 'rate'].map(k => [k, periods.map(() => null)])), i = at.get(r.period);
    a[r.segment === 'all' ? 'rate' : r.segment][i] = r.value; a.n[i] = r.sample;
  }
  return { complete: true, ...base, periods, areas, source_url: got.newest[0].source_url };
}

// Who takes out new home loans: borrower age, yearly income and the age of the home, loans per group and quarter, for both cities and Taiwan.
export async function buyers(db, env = {}) {
  const { seq, out } = await history(db, Object.keys(BUYER_GROUPS));
  return { complete: Object.keys(BUYER_GROUPS).every(m => out[m]), batch_seq: seq, version: env.RE_APP_VERSION || null, series: out };
}

// 公告土地現值 and 公告地價, by year: official changes for both cities and the districts, and the average 公告土地現值 per ㎡. 公告地價 is null in the years it was not announced.
export async function land(db, env = {}) {
  const { seq, out } = await history(db, ['city_land_change', 'taipei_land_change', 'ntpc_land_change', 'taipei_land_avg', 'ntpc_land_avg']);
  return { complete: !!out.city_land_change, batch_seq: seq, version: env.RE_APP_VERSION || null, series: out };
}

// Official home price indices, whole history. Each city keeps its own base year (base); the page converts, the site does not.
export async function priceIndex(db, env = {}) {
  const COSTS = ['taipei_construction_cost', 'ntpc_construction_cost', 'national_construction_cost'];
  const { seq, out: d } = await history(db, ['housing_price_index', 'taipei_district_price_index', 'ntpc_price_index', 'ntpc_price_index_quarter', ...COSTS, 'taipei_rent_index', 'national_cpi']), series = {};
  const put = (k, m, base, pick) => { if (d[m]) series[k] = { base, periods: d[m].periods, values: pick(d[m].values), source_url: d[m].source_url, published_at: d[m].published_at }; };
  put('taipei', 'housing_price_index', 2018, v => v['台北市']);
  put('taipei_districts', 'taipei_district_price_index', 2018, v => Object.fromEntries(Object.entries(v).map(([a, s]) => [a, s.all])));
  put('ntpc', 'ntpc_price_index', 2025, v => v['新北市']);
  put('ntpc_quarter', 'ntpc_price_index_quarter', 2025, v => v['新北市']);
  // Construction cost indices (營造工程物價指數), all with 2021=100.
  const costs = {};
  for (const [k, area] of [['taipei', '台北市'], ['ntpc', '新北市'], ['national', '全國']]) { const m = d[k + '_construction_cost']; if (m) costs[k] = { base: 2021, periods: m.periods, values: m.values[area], source_url: m.source_url }; }
  // Rent part of the consumer price index (Taipei, national) and the national total, all with 2021=100.
  const rents = {};
  for (const [k, area, metric] of [['taipei', '台北市', 'taipei_rent_index'], ['national', '全國', 'national_cpi']]) { const m = d[metric]; if (m) rents[k] = { base: 2021, periods: m.periods, values: m.values[area], source_url: m.source_url }; }
  return { complete: !!(series.taipei && series.ntpc), batch_seq: seq, version: env.RE_APP_VERSION || null, series, costs, rents };
}

// Building ownership transfers by cause (sale, auction, inherit, gift, spouse). cities: every month for both cities. districts: calendar years
// (新北 adds up twelve months, and a year with a missing month stays null) plus, for 新北, the latest twelve months.
export async function transfers(db, env = {}) {
  const { seq, out: { city_transfer_causes: c, ntpc_transfer_causes: n, taipei_transfer_causes: t } } = await history(db, ['city_transfer_causes', 'ntpc_transfer_causes', 'taipei_transfer_causes']);
  const districts = {}, src = d => ({ source_url: d.source_url }), add = v => v.length === 12 && !v.includes(null) ? v.reduce((a, b) => a + b, 0) : null;
  const each = (d, fn) => Object.fromEntries(Object.entries(d.values).map(([a, v]) => [a, Object.fromEntries(CAUSES.map(s => [s, fn(v[s] || d.periods.map(() => null))]))]));
  if (t) districts['台北市'] = { years: t.periods, values: each(t, v => v), ...src(t) };
  if (n) {
    const P = n.periods, years = [...new Set(P.map(p => p.slice(0, 4)))].filter(y => P.includes(y + '-12') && P.includes(y + '-01'));
    districts['新北市'] = { years, values: each(n, v => years.map(y => add(v.filter((_, i) => P[i].startsWith(y))))), recent: P.length < 12 ? null : { from: P[P.length - 12], to: P[P.length - 1], values: each(n, v => add(v.slice(-12))) }, ...src(n) };
  }
  return { complete: !!c, batch_seq: seq, version: env.RE_APP_VERSION || null, ...(c ? { periods: c.periods, cities: c.values, ...src(c) } : {}), districts };
}

// Households, population and moves (戶籍統計), plus sales per 1,000 households. cities: every month. districts: each December and the newest month,
// calendar-year net moves, and the last twelve months. sales: the same two counts exist for all 41 districts: transfers by sale (calendar years, 新北 needs
// all twelve months) and existing-home deals (last twelve months and the twelve before), each divided by the average households of its own months.
export async function people(db, env = {}) {
  const { seq, out: { households: H, population: P, population_moves: V }, rest } = await history(db, ['households', 'population', 'population_moves'], {
    building_transfers: rowsOf(db, 'building_transfers'), taipei_building_transfers: rowsOf(db, 'taipei_building_transfers'),
    home_sales: rowsOf(db, 'home_sales', { where: `AND o.segment='existing' AND o.period>=strftime('%Y-%m',${LAST('home_sales')}||'-01','-23 months')` }), end: db.prepare(`SELECT ${LAST('home_sales')} p`) });
  const base = { complete: !!(H && P), batch_seq: seq, version: env.RE_APP_VERSION || null }; if (!base.complete) return base;
  const CITY = { 台北市: TAIPEI_DISTRICTS, 新北市: NTPC_DISTRICTS }, all = Object.values(CITY).flat(), sum = v => v.length && v.every(x => x != null) ? v.reduce((a, b) => a + b, 0) : null;
  const at = new Map(H.periods.map((p, i) => [p, i])), pick = (d, a, s, p) => d.values[a]?.[s]?.[d.periods.indexOf(p)] ?? null, first = v => +v.toFixed(2);
  const periods = H.periods, last = periods.at(-1), points = periods.filter(p => p.endsWith('-12') || p === last);
  const cities = Object.fromEntries(Object.entries(CITY).map(([c, list]) => {
    const col = (d, s) => periods.map(p => { const i = d?.periods.indexOf(p) ?? -1; return i < 0 ? null : sum(list.map(a => d.values[a]?.[s]?.[i])); });
    return [c, { households: col(H, 'all'), ...Object.fromEntries(AGES.map(s => [s, col(P, s)])), in: col(V, 'in'), out: col(V, 'out') }];
  }));
  const years = V ? [...new Set(V.periods.map(p => p.slice(0, 4)))].filter(y => V.periods.includes(y + '-01') && V.periods.includes(y + '-12')) : [], recent = V && V.periods.length >= 12 ? V.periods.slice(-12) : null;
  const over = (a, s, list) => sum(list.map(p => pick(V, a, s, p))), monthsOf = y => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);
  const districts = Object.fromEntries(all.map(a => [a, { households: points.map(p => pick(H, a, 'all', p)), ...Object.fromEntries(AGES.map(s => [s, points.map(p => pick(P, a, s, p))])),
    net: years.map(y => { const i = over(a, 'in', monthsOf(y)), o = over(a, 'out', monthsOf(y)); return i == null || o == null ? null : i - o; }), ...(recent ? { recent: { in: over(a, 'in', recent), out: over(a, 'out', recent) } } : {}) }]));
  // Sales per 1,000 households: [count, average households, rate].
  const rateOf = (n, list, ps) => { const h = sum(ps.flatMap(p => list.map(a => H.values[a]?.all[at.get(p)] ?? null))); return n == null || !h ? null : [n, Math.round(h / ps.length), first(n / (h / ps.length) * 1000)]; };
  const table = (count, ps) => Object.fromEntries([...all.map(a => [a, [a]]), ...Object.entries(CITY)].map(([name, list]) => [name, rateOf(sum(list.map(a => count(a))), list, ps)]));
  const got = new Map(), put = (k, r) => got.set(`${k}|${r.area}|${r.period}`, r.value), read = (k, a, p) => got.get(`${k}|${a}|${p}`) ?? null, sales = {};
  for (const r of rest.building_transfers) put('t', r);
  for (const r of rest.taipei_building_transfers) put('t', r);
  const full = [...new Set(periods.map(p => p.slice(0, 4)))].filter(y => monthsOf(y).every(p => at.has(p)));
  const transfers = full.map(y => [y, table(a => TAIPEI_DISTRICTS.includes(a) ? read('t', a, y) : sum(monthsOf(y).map(p => read('t', a, p))), monthsOf(y))]).filter(([, t]) => Object.values(t).some(Boolean));
  if (transfers.length) sales.transfers = Object.fromEntries(transfers);
  const end = rest.end[0].p;
  if (end && at.has(end) && at.get(end) >= 11) {
    const to = at.get(end), win = [periods.slice(to - 11, to + 1), ...(to >= 23 ? [periods.slice(to - 23, to - 11)] : [])];
    for (const r of rest.home_sales) put('d', r);
    const [now, before] = win.map(ps => table(a => sum(ps.map(p => read('d', a, p))), ps));
    if (Object.values(now).some(Boolean)) sales.deals = { from: win[0][0], to: end, now, before: before || null };
  }
  return { ...base, source_url: H.source_url, moves_url: V?.source_url || null, periods, cities, points, years, recent: recent && { from: recent[0], to: recent[11] }, districts, sales };
}

// Income and jobs next to home prices. survey: disposable income per household, both cities and the country. tax: assessed income per filing unit, 41 districts.
// owners: people holding homes taxed as not owner-occupied, by number of such homes, each city on its own.
// housetax: cases and tax by house tax category, both cities; kinds: the eight home categories of the rules since the 2025 tax year.
// price: existing-home unit price per calendar year, the monthly medians weighted by their deals; only years with all twelve months.
export async function income(db, env = {}) {
  const { seq, out: { household_income: S, district_income: T, unemployment_rate: J, extra_home_owners: O, house_tax_cases: C, house_tax_amount: A, home_tax_kind_cases: KC, home_tax_kind_amount: KA }, rest: { rows } } = await history(db, ['household_income', 'district_income', 'unemployment_rate', 'extra_home_owners', 'house_tax_cases', 'house_tax_amount', 'home_tax_kind_cases', 'home_tax_kind_amount'],
    { rows: rowsOf(db, 'home_unit_price', { cols: 'o.area,o.period,o.value,m.sample', where: "AND o.segment='existing'" }) });
  const cells = new Map(rows.map(r => [r.area + '|' + r.period, r])), months = new Set(rows.map(r => r.period)), price = { years: [], values: {}, deals: {} };
  price.years = [...new Set([...months].map(p => p.slice(0, 4)))].sort().filter(y => [...months].filter(p => p.startsWith(y)).length === 12);
  for (const a of new Set(rows.map(r => r.area))) { price.values[a] = []; price.deals[a] = []; }
  for (const y of price.years) for (const a in price.values) {
    let n = 0, sum = 0; for (let i = 1; i <= 12; i++) { const r = cells.get(`${a}|${y}-${String(i).padStart(2, '0')}`); if (r?.sample) { n += r.sample; sum += r.value * r.sample; } }
    price.values[a].push(n ? +(sum / n).toFixed(2) : null); price.deals[a].push(n);
  }
  const flat = d => d && { periods: d.periods, values: d.values, source_url: d.source_url };
  return { complete: !!(S || T || J || O || C), batch_seq: seq, version: env.RE_APP_VERSION || null, survey: flat(S) || null, tax: flat(T) || null, jobless: flat(J) || null, owners: flat(O) || null, housetax: C && A ? { cases: flat(C), amount: flat(A), kinds: KC && KA ? { cases: flat(KC), amount: flat(KA) } : null } : null, price: price.years.length ? price : null };
}

// Registered buildings by age band, per district, one snapshot a month. Taipei has no undated band: its source files those under 50 years and over.
export async function ages(db, env = {}) {
  const { seq, out: { ntpc_building_age: n, taipei_building_age: t } } = await history(db, ['ntpc_building_age', 'taipei_building_age']);
  return { complete: !!(n || t), batch_seq: seq, version: env.RE_APP_VERSION || null, cities: { ...(n ? { '新北市': n } : {}), ...(t ? { '台北市': t } : {}) } };
}

// Urban renewal (都市更新) and unsafe-building rebuilds (危老) approved per district and year, plus social homes by stage, latest month of each source.
// through: the date each list was counted to, so its last year may be partial. A source never imported is left out.
const RENEWAL = { taipei_renewal_cases: ['台北市', 'renewal'], ntpc_renewal_cases: ['新北市', 'renewal'], taipei_unsafe_cases: ['台北市', 'unsafe'], ntpc_unsafe_cases: ['新北市', 'unsafe'] };
const SOCIAL = { taipei_social_homes: 'taipei', ntpc_social_homes: 'ntpc', central_social_homes: 'central' };
export async function renewal(db, env = {}) {
  const { seq, out: got, rest } = await history(db, Object.keys(RENEWAL), { ...Object.fromEntries(Object.keys(RENEWAL).map(m => ['through:' + m,
    db.prepare("SELECT source_version v FROM batches WHERE metric=? AND status='verified' AND source_version IS NOT NULL ORDER BY period DESC,seq DESC LIMIT 1").bind(m)])),
    ...Object.fromEntries(Object.keys(SOCIAL).map(m => [m, rowsOf(db, m, { cols: SAMPLED + ',b.source_url', where: 'AND o.period=' + LAST(m) })])) }), plans = {}, social = {};
  for (const [metric, d] of Object.entries(got)) {
    const [city, kind] = RENEWAL[metric], v = rest['through:' + metric][0]?.v;
    (plans[kind] ||= {})[city] = { years: d.periods, values: d.values, source_url: d.source_url, through: v?.match(/^through-(\d{4}-\d{2}-\d{2})$/)?.[1] ?? null };
  }
  for (const [metric, key] of Object.entries(SOCIAL)) {
    const rows = rest[metric], areas = {}; if (!rows.length) continue;
    for (const r of rows) (areas[r.area] ||= {})[r.segment] = [r.value, r.sample];
    social[key] = { period: rows[0].period, areas, source_url: rows[0].source_url };
  }
  return { complete: !!(Object.keys(plans).length || Object.keys(social).length), batch_seq: seq, version: env.RE_APP_VERSION || null, plans, social };
}

// Rents and gross yield (實價登錄租賃), by quarter of contract. r/rn rent per ping and its sample, t/tn monthly rent and its sample,
// y/yn gross yield and the smaller of its two samples, p the existing-home price used for it; market/social/sublet contract counts.
// year is the same per area, but every period covers the four quarters that end there (from 2024Q3); s/sn is the estimate from social housing rents (New Taipei) and its sample.
const RENT = { home_rent_unit: ['r', 'rn'], home_rent_total: ['t', 'tn'], home_rent_yield: ['y', 'yn'], home_rent_yield_price: ['p'] };
const RENT4 = { home_rent4_unit: ['r', 'rn'], home_rent4_total: ['t', 'tn'], home_rent4_yield: ['y', 'yn'], home_rent4_yield_price: ['p'], home_rent4_social: ['s', 'sn'] };
export async function rents(db, env = {}) {
  // The last five years and the current quarter.
  const last5 = `AND o.period>=(SELECT (substr(MAX(period),1,4)-5)||substr(MAX(period),5) FROM batches WHERE metric='home_rentals' AND status='verified')`;
  const got = await readAll(db, { last: db.prepare(`SELECT ${LAST('home_rentals')} p`), kinds: db.prepare("SELECT period,detail FROM batches WHERE metric='home_rent_kinds' AND status='verified' ORDER BY period DESC,seq DESC LIMIT 1"), ...Object.fromEntries(['home_rentals', ...Object.keys(RENT), ...Object.keys(RENT4)].map(m => [m, rowsOf(db, m, { cols: SAMPLED, where: last5 })])) });
  const { seq, home_rentals: counts } = got, last = got.last[0].p, q = p => +p.slice(0, 4) * 4 + +p.slice(5) - 1;
  if (!last) return { complete: false, batch_seq: seq };
  const first = Math.min(...counts.map(r => q(r.period))), periods = Array.from({ length: q(last) - first + 1 }, (_, i) => Math.floor((first + i) / 4) + 'Q' + ((first + i) % 4 + 1)), areas = {};
  const cell = a => areas[a] ||= Object.fromEntries([...Object.values(RENT).flat(), ...RENT_SEGMENTS].map(k => [k, periods.map(() => null)]));
  for (const r of counts) cell(r.area)[r.segment][q(r.period) - first] = r.value;
  for (const [metric, [v, n]] of Object.entries(RENT)) for (const r of got[metric]) {
    const i = q(r.period) - first; if (i < 0 || i >= periods.length) continue;
    cell(r.area)[v][i] = r.value; if (n) cell(r.area)[n][i] = r.sample;
  }
  for (const [city, list] of [['台北市', TAIPEI_DISTRICTS], ['新北市', NTPC_DISTRICTS]]) for (const s of RENT_SEGMENTS)
    cell(city)[s] = periods.map((_, i) => { const v = list.map(a => areas[a]?.[s][i]); return v.some(x => x == null) ? null : v.reduce((x, y) => x + y, 0); });
  let year = null;
  const have = Object.keys(RENT4).flatMap(m => got[m].map(r => q(r.period)));
  if (have.length) {
    const start = Math.min(...have), k = periods.slice(start - first), at = {}, keys = Object.values(RENT4).flat();
    for (const [metric, [v, n]] of Object.entries(RENT4)) for (const r of got[metric]) {
      const i = q(r.period) - start, c = at[r.area] ||= Object.fromEntries(keys.map(x => [x, k.map(() => null)])); if (i >= k.length) continue;
      c[v][i] = r.value; if (n) c[n][i] = r.sample;
    }
    year = { periods: k, areas: at };
  }
  const [k] = got.kinds, kinds = k ? { period: k.period, ...JSON.parse(k.detail) } : null; // 各房型月租，只有最新一期
  return { complete: true, batch_seq: seq, version: env.RE_APP_VERSION || null, periods, areas, year, kinds };
}

// Existing homes by type, size and age; every period covers the four quarters that end there. Without area: the latest period, one and five years earlier
// for every area ([now, year ago, five years ago]), plus the whole series of both cities. With area: the whole series of that area.
const TYPE_PRICES = ['home_type_price', 'home_size_price', 'home_age_price'];
export async function types(db, env = {}, q = null) {
  const area = q?.get('area') || null; need(!area || METRICS.home_type_price.areas.includes(area), 'bad_area');
  const n = p => +p.slice(0, 4) * 4 + +p.slice(5) - 1, name = i => Math.floor(i / 4) + 'Q' + (i % 4 + 1);
  const when = `AND o.period IN (SELECT (substr(MAX(period),1,4)-y.n)||substr(MAX(period),5) FROM batches,(SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 5) y WHERE metric='home_type_sales' AND status='verified' GROUP BY y.n)`;
  const got = await readAll(db, { span: db.prepare("SELECT MIN(period) a,MAX(period) b FROM batches WHERE metric='home_type_sales' AND status='verified'"),
    ...Object.fromEntries(TYPE_PRICES.flatMap(m => (area ? [area] : CITIES).map(a => ['series:' + m + a, rowsOf(db, m, { cols: SAMPLED, where: 'AND o.area=?', args: [a] })]))),
    ...(area ? {} : Object.fromEntries([...TYPE_PRICES, 'home_type_sales'].map(m => [m, rowsOf(db, m, { cols: SAMPLED, where: when })]))) });
  const { seq, span: [span] } = got;
  if (!span?.b) return { complete: false, batch_seq: seq };
  const first = n(span.a), periods = Array.from({ length: n(span.b) - first + 1 }, (_, i) => name(first + i)), at = [0, 4, 20].map(k => name(n(span.b) - k));
  const put = (out, list, r) => { const c = (out[r.area] ||= {})[r.segment] ||= { v: list.map(() => null), n: list.map(() => 0) }, i = list.indexOf(r.period); if (i >= 0) { c.v[i] = r.value; c.n[i] = r.sample; } };
  const series = {}, base = { complete: true, batch_seq: seq, version: env.RE_APP_VERSION || null, periods };
  for (const metric of TYPE_PRICES) for (const a of area ? [area] : CITIES) for (const r of got['series:' + metric + a]) put(series, periods, r);
  if (area) return { ...base, area, series };
  const areas = {}, sales = {};
  for (const metric of TYPE_PRICES) for (const r of got[metric]) put(areas, at, r);
  for (const r of got.home_type_sales) ((sales[r.area] ||= {})[r.segment] ||= at.map(() => null))[at.indexOf(r.period)] = r.value;
  for (const [city, list] of [['台北市', TAIPEI_DISTRICTS], ['新北市', NTPC_DISTRICTS]])
    sales[city] = Object.fromEntries(HOME_TYPES.map(t => [t, at.map((_, i) => { const v = list.map(a => sales[a]?.[t]?.[i]); return v.some(x => x == null) ? null : v.reduce((x, y) => x + y, 0); })]));
  return { ...base, at, areas, sales, series };
}

// Room layouts, sizes and parking by total price (買賣租賃), twelve months ending at period. The newest batch carries the whole document.
export async function layouts(db, env = {}) {
  const { seq, newest: [b] } = await readAll(db, { newest: db.prepare("SELECT period,detail,source_url FROM batches WHERE metric='home_layouts' AND status='verified' ORDER BY period DESC,seq DESC LIMIT 1") });
  const base = { complete: !!b, batch_seq: seq, version: env.RE_APP_VERSION || null };
  return b ? { ...base, period: b.period, source_url: b.source_url, ...JSON.parse(b.detail) } : base;
}

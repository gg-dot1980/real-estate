// 住宅價格指數（官方編製）：臺北市地政局月報與季報 PDF、新北市地政局 CSV → 批次。
// 兩市各自編製，基期不同：台北 107 年＝100，新北 114 年＝100。這裡只存官方數值，換算在頁面上做。
import { TAIPEI_DISTRICTS, NTPC_INDEX_SEGMENTS, NTPC_INDEX_QUARTER_SEGMENTS } from '../src/registry.js';
import { ParseError, TAIPEI_LIST, TAIPEI_ITEM, parseTaipeiList, finalize, sha256, addMonths } from './sources.mjs';

const need = (c, msg) => { if (!c) throw new ParseError(msg); };
const num = s => Number(String(s).replace(/,/g, ''));
const month = s => `${+s.slice(0, 3) + 1911}-${s.slice(-2)}`; // 101/08、101M08
const quarter = s => `${+s.slice(0, 3) + 1911}Q${s.slice(-1)}`; // 101Q3
const order = p => p[4] === 'Q' ? +p.slice(0, 4) * 4 + +p[5] : +p.slice(0, 4) * 12 + +p.slice(5);
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
export const INDEX_FIRST = { month: '2012-08', quarter: '2012Q3' };
export const quarterOfMonth = ym => `${ym.slice(0, 4)}Q${Math.ceil(+ym.slice(5) / 3)}`;
export const quarterAfter = p => p[5] === '4' ? `${+p.slice(0, 4) + 1}Q1` : p.slice(0, 5) + (+p[5] + 1);
const quarterEnd = p => `${p.slice(0, 4)}-${String(+p[5] * 3).padStart(2, '0')}`;

// Every series starts at the first period and has no hole.
function contiguous(what, periods, first) {
  need(periods[0] === first, `${what}: starts at ${periods[0]}, not ${first}`);
  periods.forEach((p, i) => need(!i || order(p) === order(periods[i - 1]) + 1, `${what}: ${p} follows ${periods[i - 1]}`));
}
// The printed change must match the values, which catches a misread or shifted number.
const agrees = (prev, cur, printed) => Math.abs((cur / prev - 1) * 100 - printed) < .025;

// ---------- 臺北市：表格「期別 指數 變動率 標準住宅總價 標準住宅單價」，每一類一張 ----------
// Returns Map(name → [[period, value]…]). kind: 'month' (月報附件) or 'quarter' (113 年 3 月以前的月報附件).
export function parseTaipeiTables(text, kind) {
  const monthly = kind === 'month', out = new Map();
  const head = monthly ? /(全市|大樓|公寓|小宅)住宅價格指數/ : /(全市|大樓|公寓|小宅|\S{2}區)住宅價格季指數/;
  const row = monthly ? /^\s*(\S+\s+)?(\d{3}\/\d{2})\s+([\d.]+)\s+(-|-?[\d.]+)\s+([\d,]+)\s+[\d.]+\s*$/ : /^\s*(\S+\s+)?(\d{3}Q[1-4])\s+([\d.]+)\s+(-|-?[\d.]+)\s+([\d,]+)\s+[\d.]+\s*$/;
  let name = null;
  for (const raw of String(text).normalize('NFKC').split('\n')) {
    const h = raw.match(head); if (h && /基期|^\s*\S+\s*$/.test(raw)) { name = h[1]; continue; }
    const m = raw.replace(/(\d\.) (\d)/g, '$1$2').match(row); if (!m || !name) continue; // "0. 03" in the source
    const label = m[1]?.trim(); need(!label || label === name, `taipei index: row label ${label} in table ${name}`);
    const list = out.get(name) || out.set(name, []).get(name), p = (monthly ? month : quarter)(m[2]), v = num(m[3]), last = list.at(-1);
    need(m[4] === '-' ? !last : last && agrees(last[1], v, num(m[4])), `taipei index: ${name} ${p} does not match its printed change`);
    list.push([p, v]);
  }
  for (const [n, list] of out) {
    contiguous('taipei index ' + n, list.map(x => x[0]), INDEX_FIRST[kind]);
    need(Math.abs(mean(list.filter(x => x[0].startsWith('2018')).map(x => x[1])) - 100) < (monthly ? 1 : 3), `taipei index: ${n} is not 107年=100`);
  }
  const want = monthly ? ['全市', '大樓', '公寓', '小宅'] : ['全市', ...TAIPEI_DISTRICTS];
  for (const n of want) need(out.has(n) && out.get(n).at(-1)[0] === out.get('全市').at(-1)[0], `taipei index: table ${n} missing or short`);
  return new Map(want.map(n => [n, out.get(n)]));
}

const QUARTER_TITLE = /(\d{3})\s*年第\s*([1-4])\s*季臺北市全市及\s*12\s*行政區住宅價格指數動態/;
// 季報表 4：本期、前期、前一年同期三欄，全市與 12 區。
export function parseTaipeiQuarterReport(text) {
  const t = String(text).normalize('NFKC'), title = t.match(QUARTER_TITLE);
  need(title, 'taipei quarter report: table title not found');
  const period = quarter(title[1] + 'Q' + title[2]), rows = new Map(), names = ['全市', ...TAIPEI_DISTRICTS];
  for (const l of t.slice(title.index).split('\n')) {
    const m = l.match(/^\s*(\S+)\s+([\d.]+)\s+[\d,]+\s+[\d.]+\s+([\d.]+)\s+(-?[\d.]+)%\s+([\d.]+)\s+(-?[\d.]+)%\s*$/);
    if (!m || !names.includes(m[1]) || rows.has(m[1])) continue;
    const [cur, prev, ago] = [m[2], m[3], m[5]].map(num);
    need(agrees(prev, cur, num(m[4])) && agrees(ago, cur, num(m[6])), `taipei quarter report: ${m[1]} does not match its printed change`);
    rows.set(m[1], [cur, prev, ago]);
  }
  need(rows.size === 13, `taipei quarter report: ${rows.size} of 13 rows`);
  const before = period[5] === '1' ? `${+period.slice(0, 4) - 1}Q4` : period.slice(0, 5) + (+period[5] - 1);
  return [period, before, `${+period.slice(0, 4) - 1}${period.slice(4)}`].map((p, i) => [p, new Map([...rows].map(([n, v]) => [n, v[i]]))]);
}

const attachment = (html, title) => { for (const [a] of String(html).matchAll(/<a\s[^>]*>/g)) if (title.test(a.match(/data-title="([^"]*)"/)?.[1] || '')) { const u = a.match(/href="(https:\/\/www-ws\.gov\.taipei\/[^"]+)"/); if (u) return u[1].replace(/&amp;/g, '&'); } return null; };
export const findMonthlyReport = html => attachment(html, /動態月報/);
export const findQuarterReport = html => attachment(html, /不動產市場動態季報/);
// 新聞列表上的季報新聞稿，例如「臺北市115Q2不動產市場動態分析」。
export function parseQuarterList(html) {
  const out = new Map();
  for (const m of String(html).matchAll(/href="[^"]*News_Content\.aspx\?(?:[^"]*?&)?s=([0-9A-F]{16})[^"]*"\s+title="臺北市(\d{3})Q([1-4])不動產市場動態分析/g)) out.set(quarter(m[2] + 'Q' + m[3]), m[1]);
  return [...out].map(([period, s]) => ({ period, s })).sort((a, b) => order(a.period) - order(b.period));
}
export const TAIPEI_QUARTER_LIST = 'https://land.gov.taipei/cp.aspx?n=8E61612464CA899E'; // 動態季報（113Q1 起，標題的季別有誤，以內容為準）
export const TAIPEI_MONTH_LIST = 'https://land.gov.taipei/cp.aspx?n=936AD869CA4F8EA0'; // 動態月報
export const TAIPEI_ANNEX = 'https://www-ws.gov.taipei/001/Upload/305/relfile/11455/134257/7bc32340-2175-4bb2-a53e-ea9f9b421b29.pdf'; // 113 年 3 月月報，最後一份附有各區季指數全表（到 2023Q4）
export const listPdfs = html => [...new Set([...String(html).matchAll(/href="(https:\/\/www-ws\.gov\.taipei\/[^"]+\.pdf)"/g)].map(m => m[1]))];

const taipeiBase = { source_id: 'taipei-land', quality: 'official' };
export function buildTaipeiMonthBatches(tables, file) {
  return tables.get('全市').map(([period], i) => finalize({ ...taipeiBase, metric: 'housing_price_index', period, ...file.meta,
    raw_summary: `臺北市地政局動態月報附件 住宅價格指數全表（107年=100）；${file.url.slice(0, 300)}`, rows: [...tables].map(([segment, l]) => ({ area: '台北市', segment, value: l[i][1] })) }));
}
export const buildTaipeiQuarterBatch = (period, values, file) => finalize({ ...taipeiBase, metric: 'taipei_district_price_index', period, ...file.meta,
  raw_summary: `臺北市地政局 住宅價格季指數，全市與 12 區（107年=100）；${file.url.slice(0, 300)}`, rows: ['全市', ...TAIPEI_DISTRICTS].map(n => ({ area: n === '全市' ? '台北市' : n, value: values.get(n) })) });

// ---------- 新北市：查詢頁圖表用的 CSV，各含 2012 年起全部期別 ----------
export const NTPC_INDEX_CSV = n => `https://i.land.ntpc.gov.tw/iland/images/csv/Chart0${n}.csv`;
const CHARTS = [[1, ['全市', '大樓', '公寓']], [2, ['板橋土城', '中和永和', '三重蘆洲', '新莊', '新店', '樹林三峽鶯歌', '汐止', '淡水']],
  [3, ['板南線(板橋段)', '板南線(土城段)', '中和永和線', '三重新莊線', '三重蘆洲線', '新店線', '淡水線', '環狀線']], [4, ['北大特區', '淡海新市鎮', '林口新市鎮', '副都心及頭前重劃區']], [5, ['新成屋']]];
export function decodeCsv(buf) { try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('big5').decode(buf); } }
export function parseNtpcIndexCsv(text, n) {
  const names = CHARTS.find(c => c[0] === n)[1], monthly = n < 3, lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.replace(/[,\s]/g, ''));
  const head = lines[0].split(',').map(s => s.trim().replace(/指數$/, ''));
  need(head[0] === (monthly ? '年月' : '年季') && head.slice(1).join() === names.join(), `ntpc index ${n}: unexpected columns ${head.join()}`);
  const out = new Map();
  for (const l of lines.slice(1)) {
    const c = l.split(',').map(s => s.trim()); need((monthly ? /^\d{3}M(0[1-9]|1[0-2])$/ : /^\d{3}Q[1-4]$/).test(c[0]) && c.length === names.length + 1, `ntpc index ${n}: bad row ${l}`);
    // Some cells carry 7 decimals; the published tables round to two.
    const v = c.slice(1).map(x => { need(/^\d+(\.\d+)?$/.test(x), `ntpc index ${n}: blank or bad value in ${c[0]}`); return Math.round(+x * 100) / 100; });
    out.set((monthly ? month : quarter)(c[0]), v);
  }
  contiguous('ntpc index ' + n, [...out.keys()], INDEX_FIRST[monthly ? 'month' : 'quarter']);
  // The page states 114年=100. The office changes the base from time to time (it was 107 before), so stop when 2025 is no longer near 100.
  const base = [...out].filter(([p]) => p.startsWith('2025')).map(x => x[1]);
  names.forEach((s, i) => { const m = mean(base.map(v => v[i])); need(Math.abs(m - 100) < 5, `ntpc index ${n}: ${s} averages ${m.toFixed(1)} in 2025, base may have changed`); });
  return out;
}
// files: Map(chart number → { text, sha, published_at }). Monthly charts 1-2 and quarterly charts 3-5 are each merged into one batch per period.
export function buildNtpcIndexBatches(files, fetched_at) {
  const out = [];
  for (const [metric, charts, segments] of [['ntpc_price_index', [1, 2], NTPC_INDEX_SEGMENTS], ['ntpc_price_index_quarter', [3, 4, 5], NTPC_INDEX_QUARTER_SEGMENTS]]) {
    const parsed = charts.map(n => [CHARTS.find(c => c[0] === n)[1], parseNtpcIndexCsv(files.get(n).text, n)]), periods = [...parsed[0][1].keys()];
    for (const [, m] of parsed) need(m.size === periods.length, `${metric}: files end at different periods`);
    const raw_sha256 = sha256(charts.map(n => files.get(n).sha).join('\n')), published_at = charts.map(n => files.get(n).published_at).sort().at(-1) ?? null;
    for (const period of periods) {
      const v = new Map(parsed.flatMap(([names, m]) => names.map((s, i) => [s, m.get(period)[i]])));
      out.push(finalize({ metric, source_id: 'ntpc-land', period, source_url: NTPC_INDEX_CSV(charts[0]), quality: 'official', fetched_at, published_at, raw_sha256, source_version: `ntpc-index-${raw_sha256.slice(0, 12)}`,
        raw_summary: `新北市地政局 住宅價格指數查詢頁 ${charts.map(n => `Chart0${n}.csv`).join('、')}（114年=100）`, rows: segments.map(segment => ({ area: '新北市', segment, value: v.get(segment) })) }));
    }
  }
  return out;
}

// ---------- 擷取 ----------
// current: the site's /api/v1/index body. A new release can restate old periods, so whole tables are compared and only periods that differ are sent;
// with --since everything from that month is sent.
const SERIES_OF = { housing_price_index: 'taipei', taipei_district_price_index: 'taipei_districts', ntpc_price_index: 'ntpc', ntpc_price_index_quarter: 'ntpc_quarter' };
export function changedOnly(batches, current) {
  return batches.filter(b => { const d = current?.series?.[SERIES_OF[b.metric]], i = d ? d.periods.indexOf(b.period) : -1; return i < 0 || b.rows.some(r => (b.metric === 'taipei_district_price_index' ? d.values[r.area] : d.values[r.segment])?.[i] !== r.value); });
}
// city: 'taipei' or 'ntpc'; one pass per source, because a run's checks belong to one source.
export async function indexPass({ city, get, pdfToText, since, now, enabled, current }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, fetched_at = new Date(now).toISOString().replace(/\.\d+Z$/, 'Z');
  if (!enabled) { out.notes.push('站台尚未提供 ntpc_price_index 指標，住宅價格指數略過'); return out; }
  const wanted = bs => since ? bs.filter(b => b.period >= (b.period[4] === 'Q' ? quarterOfMonth(since) : since)) : changedOnly(bs, current);
  const day = d => d ? new Date(Date.parse(d) + 8 * 3600e3).toISOString().slice(0, 10) : null;
  const read = async (url, pdf) => { const r = await get(url); if (r.status !== 200 || (pdf && r.buf.subarray(0, 5).toString('latin1') !== '%PDF-')) throw new Error(`${url.slice(0, 120)}: ${r.error || 'HTTP ' + r.status}`); return r; };
  const file = (r, url, source_url, published_at = null) => { const sha = sha256(r.buf); return { url, meta: { source_url, fetched_at, published_at, raw_sha256: sha, source_version: `taipei-index-${sha.slice(0, 12)}` } }; };
  const failed = (metric, period, what, e) => { out.checks.push({ metric, area: '_batch', period, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message.slice(0, 200) }); out.notes.push(`${what}失敗：${e.message}`); };
  const lastOf = k => current?.series?.[k]?.periods.at(-1);
  // The next quarter is announced, and reported missing once it is overdue. Observed: about 5 months after the quarter ends.
  const announce = (source_id, metric, newest, published_at) => {
    const next = quarterAfter(newest), due = p => `${addMonths(quarterEnd(p), 5)}-28T09:30:00Z`, note = 'expected_at 為估計（季末後約 5 個月）';
    out.releases.push({ source_id, metric, period: newest, expected_at: due(newest), published_at, note }, { source_id, metric, period: next, expected_at: due(next), note });
    if (new Date(due(next)) <= new Date(now)) out.checks.push({ metric, area: '_batch', period: next, status: 'missing', reason: 'not_published' });
  };

  if (city === 'ntpc') {
    try {
      const files = new Map();
      for (const [n, r] of await Promise.all(CHARTS.map(async ([n]) => [n, await read(NTPC_INDEX_CSV(n))]))) files.set(n, { text: decodeCsv(r.buf), sha: sha256(r.buf), published_at: day(r.lastModified) });
      const all = buildNtpcIndexBatches(files, fetched_at), bs = wanted(all), last = m => all.filter(b => b.metric === m).at(-1), q = last('ntpc_price_index_quarter');
      announce('ntpc-land', 'ntpc_price_index_quarter', q.period, q.published_at);
      out.batches.push(...bs); out.notes.push(`新北指數到 ${last('ntpc_price_index').period}、${q.period}，送出 ${bs.length} 期`);
    } catch (e) { for (const [m, k, p] of [['ntpc_price_index', 'ntpc', INDEX_FIRST.month], ['ntpc_price_index_quarter', 'ntpc_quarter', INDEX_FIRST.quarter]]) failed(m, lastOf(k) || p, '新北指數', e); }
    return out;
  }

  let list = '';
  try {
    list = (await read(TAIPEI_LIST)).buf.toString('utf8');
    const it = parseTaipeiList(list).sort((a, b) => a.period < b.period ? 1 : -1)[0]; if (!it) throw new Error('no monthly release listed');
    const page = (await read(TAIPEI_ITEM(it.s))).buf.toString('utf8'), url = findMonthlyReport(page); if (!url) throw new Error('monthly report not attached');
    const r = await read(url, true), tables = parseTaipeiTables(pdfToText(r.buf), 'month'), last = tables.get('全市').at(-1)[0];
    if (last !== it.period) throw new Error(`report ends ${last}, release is ${it.period}`);
    const bs = wanted(buildTaipeiMonthBatches(tables, file(r, url, TAIPEI_ITEM(it.s))));
    out.batches.push(...bs); out.notes.push(`台北月指數 ${INDEX_FIRST.month} 至 ${last}，送出 ${bs.length} 期`);
  } catch (e) { failed('housing_price_index', lastOf('taipei') || INDEX_FIRST.month, '台北月指數', e); }

  try {
    if (!list) throw new Error('news list unavailable');
    const got = new Map(), put = (period, values, f) => got.set(period, [values, f]), items = parseQuarterList(list), have = lastOf('taipei_districts');
    if (since || !have) {
      const r = await read(TAIPEI_ANNEX, true), t = parseTaipeiTables(pdfToText(r.buf), 'quarter'), f = file(r, TAIPEI_ANNEX, TAIPEI_MONTH_LIST);
      t.get('全市').forEach(([p], i) => put(p, new Map([...t].map(([n, l]) => [n, l[i][1]])), f));
      const urls = listPdfs((await read(TAIPEI_QUARTER_LIST)).buf.toString('utf8'));
      const reports = (await Promise.all(urls.map(async url => [url, await read(url, true)]))).map(([url, q]) => [pdfToText(q.buf), file(q, url, TAIPEI_QUARTER_LIST)])
        .filter(([text]) => QUARTER_TITLE.test(text.normalize('NFKC'))) // the page also links booklets without this table
        .map(([text, f]) => [parseTaipeiQuarterReport(text), f]);
      // Oldest first, so a later report's restated previous quarter or year wins.
      for (const [cols, f] of reports.sort((a, b) => order(a[0][0][0]) - order(b[0][0][0]))) for (const [p, v] of [...cols].reverse()) put(p, v, f);
    }
    // The newest report on the list is read on every run; it repeats the previous quarter and the year before.
    for (const it of items.filter((x, i) => i === items.length - 1 || (have ? order(x.period) > order(have) : order(x.period) > Math.max(...[...got.keys()].map(order))))) {
      const page = (await read(TAIPEI_ITEM(it.s))).buf.toString('utf8'), url = findQuarterReport(page); if (!url) throw new Error(`${it.period}: quarterly report not attached`);
      const r = await read(url, true), cols = parseTaipeiQuarterReport(pdfToText(r.buf)), d = page.match(/發稿日期：\s*(\d{3})年(\d{1,2})月(\d{1,2})日/);
      if (cols[0][0] !== it.period) throw new Error(`report is ${cols[0][0]}, release is ${it.period}`);
      const f = file(r, url, TAIPEI_ITEM(it.s)), pub = d ? `${+d[1] + 1911}-${d[2].padStart(2, '0')}-${d[3].padStart(2, '0')}` : null;
      for (const [p, v] of [...cols].reverse()) put(p, v, p === it.period ? { ...f, meta: { ...f.meta, published_at: pub } } : f);
      if (it === items.at(-1)) announce('taipei-land', 'taipei_district_price_index', it.period, pub);
    }
    if (!got.size) throw new Error('no quarterly report listed');
    const periods = [...got.keys()].sort(); if (since || !have) contiguous('taipei quarters', periods, INDEX_FIRST.quarter);
    const bs = wanted(periods.map(p => buildTaipeiQuarterBatch(p, ...got.get(p))));
    out.batches.push(...bs); out.notes.push(`台北各區季指數讀到 ${periods.at(-1)}，送出 ${bs.length} 期`);
  } catch (e) { failed('taipei_district_price_index', lastOf('taipei_districts') || INDEX_FIRST.quarter, '台北各區季指數', e); }
  return out;
}

// Source adapters for incremental fetching: new Taipei City / New Taipei City land administration releases.
// Parsers are pure (text in, batches out) so they can be tested on saved fixtures; fetching lives in fetch-sources.mjs.
import { createHash } from 'node:crypto';
import { NTPC_DISTRICTS, TAIPEI_DISTRICTS } from '../src/registry.js';

export const NTPC_PDF = ym => `https://i.land.ntpc.gov.tw/iland/images/${ym.replace('-', '')}.pdf`;
export const NTPC_HOME = 'https://i.land.ntpc.gov.tw/iland/';
export const TAIPEI_LIST = 'https://land.gov.taipei/News.aspx?n=0ABE9F8A3E5B75C2&sms=72544237BBE4C5F6';
export const TAIPEI_ITEM = s => `https://land.gov.taipei/News_Content.aspx?n=0ABE9F8A3E5B75C2&sms=72544237BBE4C5F6&s=${s}`;

const pad = n => String(n).padStart(2, '0');
const roc = (y, m) => `${+y + 1911}-${pad(m)}`;
const num = s => Number(String(s).replace(/,/g, ''));
export const sha256 = data => createHash('sha256').update(data).digest('hex');
export function addMonths(ym, k) {
  const [y, m] = ym.split('-').map(Number), t = y * 12 + (m - 1) + k;
  return `${Math.floor(t / 12)}-${pad(t % 12 + 1)}`;
}
export function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
export class ParseError extends Error { constructor(msg) { super(msg); this.code = 'parse_failed'; } }
const need = (c, msg) => { if (!c) throw new ParseError(msg); };

// Content-addressed batch id: same content (ignoring fetched_at) -> same id -> idempotent replay on the site;
// any change in values, source file or publish date -> new id -> new batch, revisions appended only for changed values.
export function finalize(b) {
  const { fetched_at, ...rest } = b;
  const tag = sha256(stable(rest)).slice(0, 10);
  return { batch_id: `live-${b.metric.replace(/_/g, '-')}-${b.period}-${tag}`, ...b };
}

// ---------- New Taipei: monthly PDF "買賣移轉棟數統計表" (pdftotext -layout output) ----------
// Each PDF for month M has two columns: M-1 and M. Both are emitted so a silently revised M-1 becomes a revision.
export function parseNtpcPdfText(text, { ym, source_url, raw_sha256, published_at, fetched_at }) {
  const start = text.indexOf('買賣移轉棟數統計表');
  need(start >= 0, 'ntpc: 棟數統計表 not found');
  const title = text.slice(Math.max(0, start - 20), start).match(/(\d{2,3})年(\d{1,2})月\s*$/);
  need(title && roc(title[1], title[2]) === ym, `ntpc: title period ${title && roc(title[1], title[2])} != ${ym}`);
  const end = text.indexOf('統計表', start + 10);
  const lines = text.slice(start, end > 0 ? end : undefined).split('\n');
  const head = lines.join(' ').match(/(\d{2,3})年(\d{1,2})月\s+(\d{2,3})年(\d{1,2})月/);
  need(head, 'ntpc: column header not found');
  const prev = roc(head[1], head[2]), cur = roc(head[3], head[4]);
  need(cur === ym && prev === addMonths(ym, -1), `ntpc: columns ${prev}/${cur} do not match ${ym}`);
  const rows = new Map(); let totals = null;
  for (const line of lines) {
    const m = line.trim().match(/^(\S+?區|全市)\s+(-?[\d,]+)\s+(-?[\d,]+)(\s|$)/);
    if (!m) continue;
    need(!rows.has(m[1]), 'ntpc: duplicate row ' + m[1]);
    if (m[1] === '全市') totals = [num(m[2]), num(m[3])];
    else rows.set(m[1], [num(m[2]), num(m[3])]);
  }
  need(totals, 'ntpc: 全市 total row not found');
  for (const a of rows.keys()) need(NTPC_DISTRICTS.includes(a), 'ntpc: unknown district ' + a);
  const common = { metric: 'building_transfers', source_id: 'ntpc-land', source_url, quality: 'official', fetched_at, published_at,
    raw_sha256, source_version: `ntpc-${ym.replace('-', '')}.pdf-${raw_sha256.slice(0, 12)}` };
  // Districts absent from the PDF stay absent (no zero filling); the site then rejects the batch as incomplete.
  return [prev, cur].map((period, i) => finalize({ ...common, period,
    raw_summary: `新北市地政局 ${ym.replace('-', '')}.pdf 買賣移轉棟數統計表 ${i ? '當月' : '前月'}欄；全市 ${totals[i]} 棟；${rows.size} 區`,
    expect: { areas: 29, total: totals[i] },
    rows: [...rows].map(([area, v]) => ({ area, value: v[i] })) }));
}

// ---------- Taipei: monthly press release "N月臺北市房市交易量…住宅價格指數…" ----------
export function htmlToText(html) {
  return String(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, d) => String.fromCharCode(d))
    .replace(/[\s\u3000]+/g, ' ');
}

// Returns [{ period, s, title }] for the monthly transaction/index releases on the news list page.
export function parseTaipeiList(html) {
  const out = [], seen = new Set();
  for (const m of String(html).matchAll(/href="[^"]*News_Content\.aspx\?(?:[^"]*?&)?s=([0-9A-F]{16})[^"]*"\s+title="([^"]+)"/g)) {
    const t = m[2].match(/^(\d{2,3})年(\d{1,2})月臺北市房市交易量/);
    if (!t || seen.has(m[1])) continue;
    seen.add(m[1]); out.push({ period: roc(t[1], t[2]), s: m[1], title: m[2].replace(/\s+/g, ' ') });
  }
  return out;
}

// raw_sha256 covers the article text only (title .. 點閱數), because the page also carries a clock and a view counter.
export function parseTaipeiRelease(html, { period, source_url, fetched_at }) {
  const page = htmlToText(html);
  const at = page.search(/\d{2,3}年\d{1,2}月臺北市房市交易量\S*\s*\S*\s*發布機關/);
  need(at >= 0, 'taipei: article heading not found');
  const t = page.slice(at, page.indexOf('點閱數', at) > 0 ? page.indexOf('點閱數', at) : undefined).trim();
  const raw_sha256 = sha256(t);
  const title = t.match(/(\d{2,3})年(\d{1,2})月臺北市房市交易量/);
  need(title && roc(title[1], title[2]) === period, `taipei: title period ${title && roc(title[1], title[2])} != ${period}`);
  const pub = t.match(/發稿日期：\s*(\d{2,3})年(\d{1,2})月(\d{1,2})日/);
  need(pub, 'taipei: 發稿日期 not found');
  const published_at = `${roc(pub[1], pub[2])}-${pad(pub[3])}`;
  const prev = addMonths(period, -1), pm = +prev.slice(5);
  const grab = (re, what) => { const m = t.match(re); need(m, 'taipei: ' + what + ' not found'); return m; };
  const tx = grab(/全市交易量共\s*([\d,]+)\s*件，較\s*(\d{1,2})月\s*([\d,]+)\s*件/, '交易量');
  const amt = grab(/交易總額為\s*([\d.,]+)\s*億元，較\s*(\d{1,2})月\s*([\d.,]+)\s*億元/, '交易總額');
  need(+tx[2] === pm && +amt[2] === pm, 'taipei: comparison month is not the previous month');
  const dist = grab(/各行政區\s*\d{1,2}\s*月交易量，([^，。]*?區[^，。]*)/, '行政區增減')[1];
  const cnt = k => { const m = dist.match(new RegExp('(\\d+)區' + k)); return m ? +m[1] : null; };
  const change = { up: cnt('增加'), down: cnt('減少'), flat: cnt('持平') };
  need(change.up != null && change.down != null && change.up + change.down + (change.flat ?? 0) === 12, `taipei: district change "${dist}" does not cover 12 districts`);
  const idx = {};
  for (const [seg, label] of [['全市', '全市住宅價格指數'], ['大樓', '大樓住宅價格指數'], ['公寓', '公寓住宅價格指數'], ['小宅', '小宅住宅價格指數']]) {
    const m = grab(new RegExp(label + '\\s*([\\d.]+)\\s*，較\\s*(\\d{1,2})月\\s*([\\d.]+)'), label);
    need(+m[2] === pm, 'taipei: index comparison month mismatch for ' + seg);
    idx[seg] = [num(m[3]), num(m[1])];
  }
  const common = { source_id: 'taipei-land', source_url, quality: 'official', fetched_at, raw_sha256,
    source_version: `taipei-release-${published_at}-${raw_sha256.slice(0, 12)}` };
  const mk = (metric, p, rows, note) => finalize({ ...common, metric, period: p, published_at: p === period ? published_at : null,
    raw_summary: `臺北市地政局 ${published_at} 新聞稿（${period} 期）${note}`, rows });
  const out = [];
  [[prev, 0, '比較基期'], [period, 1, '當期']].forEach(([p, i, note]) => {
    out.push(mk('taipei_transactions', p, [{ area: '台北市', value: num(i ? tx[1] : tx[3]) }], note + '交易件數'));
    out.push(mk('taipei_transaction_amount', p, [{ area: '台北市', value: num(i ? amt[1] : amt[3]) }], note + '交易總額'));
    out.push(mk('housing_price_index', p, Object.entries(idx).map(([segment, v]) => ({ area: '台北市', segment, value: v[i] })), note + '住宅價格指數'));
  });
  out.push(mk('taipei_district_change', period, Object.entries(change).filter(([, v]) => v != null).map(([segment, value]) => ({ area: '台北市', segment, value })), '行政區交易量增減區數'));
  return out;
}

// ---------- release calendar (estimates from observed history; refined by actual publish dates) ----------
// ntpc: PDF for month M appears on the 1st-2nd of M+1 (202608: 09-01, 202609: 10-01, 202512: 2026-01-02).
// taipei: release for month M appears in M+3 (2026-07: 10-22, 2026-08: 11-27, 2026-09: 12-17).
export function expectedAt(source_id, period) {
  if (source_id === 'ntpc-land') return `${addMonths(period, 1)}-03T09:30:00Z`;
  if (source_id === 'taipei-land') return `${addMonths(period, 3)}-28T09:30:00Z`;
  throw new Error('no calendar for ' + source_id);
}

// ---------- Taipei: "動態資訊重點整理" PDF attached to the release (12-district transactions and amounts) ----------
// The attachment lives on www-ws.gov.taipei; batches cite the release page on land.gov.taipei as source_url
// and record the attachment in raw_summary.
export function findTaipeiKeyPdf(html) {
  const m = String(html).match(/href="(https:\/\/www-ws\.gov\.taipei\/Download\.ashx\?[^"]+)"[^>]*data-title="(\d{5})動態資訊重點整理"/);
  return m ? m[1].replace(/&amp;/g, '&') : null;
}

export function parseTaipeiKeyPdfText(text, period) {
  const t = String(text);
  const title = t.match(/臺北市\s*\[(\d{2,3})\/(\d{1,2})\]\s*住宅價量動態/);
  need(title && roc(title[1], title[2]) === period, `taipei-key: title period ${title && roc(title[1], title[2])} != ${period}`);
  const start = t.indexOf('買賣交易件數圖'), end = t.indexOf('交易量(件數)', start);
  need(start >= 0 && end > start, 'taipei-key: district chart not found');
  const tx = new Map(), amt = new Map();
  for (const line of t.slice(start, end).split('\n')) {
    const m = line.trim().match(/^(\S{2})\s+([\d,]+)\s+(\S{2})\s+([\d.,]+)$/);
    if (!m) continue;
    const a = m[1] + '區', b = m[3] + '區';
    need(TAIPEI_DISTRICTS.includes(a) && TAIPEI_DISTRICTS.includes(b), `taipei-key: unknown district ${m[1]}/${m[3]}`);
    need(!tx.has(a) && !amt.has(b), 'taipei-key: duplicate district');
    tx.set(a, num(m[2])); amt.set(b, num(m[4]));
  }
  need(tx.size === 12 && amt.size === 12, `taipei-key: ${tx.size}/${amt.size} of 12 districts`);
  const order = d => TAIPEI_DISTRICTS.indexOf(d);
  const rows = map => [...map].sort((x, y) => order(x[0]) - order(y[0])).map(([area, value]) => ({ area, value }));
  return { transactions: rows(tx), amount: rows(amt) };
}

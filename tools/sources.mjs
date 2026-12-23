// Source adapters for incremental fetching: new Taipei City / New Taipei City land administration releases.
// Parsers are pure (text in, batches out) so they can be tested on saved fixtures; fetching lives in fetch-sources.mjs.
import { createHash } from 'node:crypto';
import { NTPC_DISTRICTS, TAIPEI_DISTRICTS } from '../src/registry.js';

export const NTPC_PDF = ym => `https://i.land.ntpc.gov.tw/iland/images/${ym.replace('-', '')}.pdf`;
// The same monthly file has lived under three folders; tried in this order.
// NEW/202010.pdf holds the table for 2020-09 (columns 2020-08 and 2020-09); no file for 2020-10 or 2020-11 was found.
const MISFILED = { '2020-09': '2020-10' };
export const NTPC_PDFS = ym => Object.values(MISFILED).includes(ym) ? [NTPC_PDF(ym)] : ntpcFolders(MISFILED[ym] || ym);
const ntpcFolders = ym => [NTPC_PDF(ym), `https://i.land.ntpc.gov.tw/iland/images/NEW/${ym.replace('-', '')}.pdf`,
  `https://i.land.ntpc.gov.tw/iland/images/${encodeURIComponent('地價科')}/${ym.replace('-', '')}.pdf`];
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
  return { batch_id: `live-${b.metric.replace(/_/g, '-')}-${b.period.toLowerCase()}-${tag}`, ...b };
}

// ---------- New Taipei: monthly PDF "買賣移轉棟數統計表" (pdftotext -layout output) ----------
// Each PDF for month M has two columns: M-1 and M. Both are emitted so a silently revised M-1 becomes a revision.
export function parseNtpcPdfText(text, { ym, source_url, raw_sha256, published_at, fetched_at, file }) {
  // Layouts seen 2021-2026: titled "N年M月買賣移轉棟數統計表" (sometimes letter-spaced), untitled (2022 and earlier),
  // and a column header broken over lines (2023-10..12). The 棟數 table always comes first, before the 件數 table.
  const all = String(text).normalize('NFKC').split('\n');
  const label = all.findIndex(l => /棟數\s+棟數/.test(l));
  need(label >= 0, 'ntpc: 棟數 table not found');
  const above = all.slice(Math.max(0, label - 5), label).join('').replace(/\s+/g, '');
  const title = above.match(/(\d{2,3})年(\d{1,2})月買賣移轉棟數統計表/);
  const head = above.replace(/.*統計表/, '').match(/^(\d{2,3})年(\d{1,2})月(\d{2,3})年(\d{1,2})月$/);
  need(title || head, 'ntpc: period not found');
  const cur = title ? roc(title[1], title[2]) : roc(head[3], head[4]);
  need(cur === ym, `ntpc: title period ${cur} != ${ym}`);
  need(!head || roc(head[1], head[2]) === addMonths(ym, -1), 'ntpc: previous-month column mismatch');
  const prev = addMonths(ym, -1);
  const stop = all.findIndex((l, i) => i > label && /^\s*全市\s/.test(l));
  need(stop > label, 'ntpc: 全市 total row not found');
  const lines = all.slice(label + 1, stop + 1);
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
    raw_sha256, source_version: `ntpc-${file || ym.replace('-', '') + '.pdf'}-${raw_sha256.slice(0, 12)}` };
  // Districts absent from the PDF stay absent (no zero filling); the site then rejects the batch as incomplete.
  return [prev, cur].map((period, i) => finalize({ ...common, period,
    raw_summary: `新北市地政局 ${file || ym.replace('-', '') + '.pdf'} 買賣移轉棟數統計表 ${i ? '當月' : '前月'}欄；全市 ${totals[i]} 棟；${rows.size} 區`,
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
// taipei yearbook for year Y: published May-June of Y+1 (2023: 2024-05-21, 2024: 2025-05-22, 2025: 2026-06-24).
export function expectedAt(source_id, period, metric = '') {
  if (/_land_(change|avg)$/.test(metric)) return `${period}-${{ city: '02-28', taipei: '01-10', ntpc: '02-10' }[metric.split('_')[0]]}T09:30:00Z`; // 每年 1 月 1 日公告
  if (source_id === 'taipei-land' && /^\d{4}$/.test(period)) return `${+period + 1}-06-30T09:30:00Z`;
  if (source_id === 'taipei-land' && period[4] === 'Q') return `${addMonths(`${period.slice(0, 4)}-${String(+period.slice(5) * 3).padStart(2, '0')}`, 2)}-10T09:30:00Z`;
  if (source_id === 'ntpc-land') return `${addMonths(period, 1)}-03T09:30:00Z`;
  if (source_id === 'taipei-land') return `${addMonths(period, 3)}-28T09:30:00Z`;
  if (source_id === 'moi-lvr') return `${addMonths(period, 4)}-21T09:30:00Z`;
  if (source_id === 'moi-landreg') return `${addMonths(period, 2)}-10T09:30:00Z`;
  if (source_id === 'dgbas-fies') return `${+period + 1}-08-31T09:30:00Z`;
  if (source_id === 'fia-tax') return `${+period + 3}-08-31T09:30:00Z`;
  if (source_id === 'dgbas-labour') return period.endsWith('H1') ? `${period.slice(0, 4)}-08-31T09:30:00Z` : `${+period.slice(0, 4) + 1}-02-28T09:30:00Z`;
  if (['dgbas-cost', 'dgbas-cpi', 'ntpc-dbas', 'taipei-dbas'].includes(source_id)) return `${addMonths(period, 1)}-15T09:30:00Z`;
  if (source_id === 'moi-ris') return `${addMonths(period, 1)}-15T09:30:00Z`;
  if (source_id === 'jcic-cbc') return `${addMonths(`${period.slice(0, 4)}-${String(+period.slice(5) * 3).padStart(2, '0')}`, 3)}-10T09:30:00Z`;
  if (source_id === 'cbc-loan') return `${addMonths(period, 1)}-28T09:30:00Z`;
  if (source_id === 'moi-permit') return `${addMonths(period, 2)}-28T09:30:00Z`;
  if (source_id === 'moi-bulletin') return /(Q[12]|H1)$/.test(period) ? `${+period.slice(0, 4) + 1}-02-28T09:30:00Z` : `${+period.slice(0, 4) + 1}-07-31T09:30:00Z`;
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

// ---------- Taipei: annual "地政統計" yearbook, table 10 建物所有權登記棟數 (買賣 column per district) ----------
export const TAIPEI_YEARBOOK_LIST = 'https://land.gov.taipei/News.aspx?n=DC087D79B431BF9C&sms=3BF17838A8B847ED';
// Returns [{ year, url }] for the yearbook PDFs on the list page (ROC year in the link text).
export function parseTaipeiYearbookList(html) {
  const out = [];
  for (const m of String(html).matchAll(/<a href="(https:\/\/www-ws\.gov\.taipei\/[^"]+)"[^>]*>\s*(\d{2,3})年地政統計\s*<\/a>/g))
    out.push({ year: String(+m[2] + 1911), url: m[1].replace(/&amp;/g, '&') });
  return out;
}

// Yearbooks for 2003-2013: scans, or layouts pdftotext cannot follow reliably (some are split into A/B/C files). The 買賣 column was read once from the
// PDF page given, and each year adds up to the printed 總計. The books for 2001 and 2002 use other categories (no 拍賣 column, and 繼承 is a third of
// the 2003 figure), so they are left out. Order: TAIPEI_DISTRICTS (中正 大同 中山 松山 大安 萬華 信義 士林 北投 內湖 南港 文山).
export const TAIPEI_YEARBOOK_READ = {
  2003: { file: '92年地政統計', page: 36, total: 55311, sha256: 'f1fd30dbb8838f936a878c30071252aec29d66697805d49ad9f8dd7a2184d294',
    values: [3461, 2204, 7910, 6060, 6915, 3146, 4368, 4508, 4345, 6217, 1355, 4822] },
  2004: { file: '93年地政統計A', page: 29, total: 62557, sha256: '50c32bbb06762b5cfd686d4e0ef94a7200e8926a4124f53f2ea1b230aeba2179',
    values: [3857, 2651, 9271, 5801, 7967, 3959, 4947, 5477, 4730, 7116, 1651, 5130] },
  2005: { file: '94年地政統計', page: 29, total: 64339, sha256: '293a5ad4cecab61f7d92cdd453d4d5d46ac9f43514d667d54e60b147c2f8370d',
    values: [3818, 2725, 10574, 5249, 7701, 4063, 5350, 5409, 5095, 7258, 2366, 4731] },
  2006: { file: '95年地政統計B', page: 7, total: 68976, sha256: 'b38e21de08f8bddc2cc6f77c4dd68c1b3c6d5c32568b8b5633725755c75fe62c',
    values: [4248, 2968, 10366, 5731, 8333, 4038, 6105, 5400, 5462, 8021, 2766, 5538] },
  2007: { file: '96年地政統計A', page: 22, total: 63709, sha256: 'fbc2a017ba4512922a932cdbd2270f749706254c7276665299585fa96492fb05',
    values: [4600, 2889, 9708, 5284, 7718, 3748, 5257, 4476, 4620, 7598, 2512, 5299] },
  2008: { file: '97年地政統計', page: 30, total: 64112, sha256: 'ddd3a9009241248527228d6b4632b746ab19df65bd59aaddb5f085c9ad742980',
    values: [4198, 2479, 9913, 4281, 6970, 3329, 4825, 5514, 5279, 8568, 2727, 6029] },
  2009: { file: '98年地政統計', page: 30, total: 63611, sha256: '5bf8e7ce39f274f98a00ad19f77673621f6af0a196686b22abf0650e872ba699',
    values: [3688, 2292, 9870, 4853, 7463, 3395, 5192, 5126, 4622, 8846, 3119, 5145] },
  2010: { file: '99年地政統計', page: 30, total: 63344, sha256: '121f8a98823dafb782b7494a345fdc31e6ef60b6772b14d47b8d18ba92b1f355',
    values: [3910, 2991, 10229, 4399, 6734, 3488, 5130, 4639, 4721, 9005, 2376, 5722] },
  2011: { file: '100年地政統計', page: 30, total: 49918, sha256: '5a84b82ea9d0fd3e1f52cdc16f4625e3ad2667b3ec218a74f12b4cefd4179d4d',
    values: [2558, 2242, 7971, 3281, 5289, 2885, 3554, 3687, 3587, 6549, 2833, 5482] },
  2012: { file: '101年地政統計', page: 30, total: 38571, sha256: 'fa17a177356c166acc05ceff5b787b0e19ced438c97e4c40e4c37acc81347458',
    values: [2158, 1996, 5913, 2558, 3650, 2949, 2705, 2941, 3400, 4673, 2152, 3476] },
  2013: { file: '102年地政統計', page: 30, total: 39496, sha256: '131b99b1b3b2613309ab6cbada6a65611ed54e2cc4fd714dcb8263946979f691',
    values: [2349, 1817, 6416, 2630, 3517, 2575, 2673, 2899, 3231, 5827, 1787, 3775] },
};

// Lines of the yearbook, the line after the table's title, and the line where the next numbered table starts.
export function findOwnershipTable(text) {
  const all = String(text).normalize('NFKC').split('\n');
  // The title may be split across the two halves of a spread ("十、臺北市辦理建物" | "所有權登記棟數及面積"); other tables start the same way.
  const titles = all.flatMap((l, i) => /、\s*臺北市辦理建物(\s*所有權登記棟數及面積)?\s*$/.test(l) && !l.includes('..') ? [i] : []);
  const start = (titles.find((t, k) => all.slice(t, titles[k + 1] ?? t + 120).some(l => /所有權登記棟數及面積\s*$/.test(l))) ?? -1) + 1;
  need(start > 0, 'taipei-yearbook: table of building ownership transfers not found');
  const end = all.findIndex((l, i) => i >= start && /、\s*臺北市辦理/.test(l));
  return { all, start, end: end < 0 ? all.length : end };
}

// The table (numbered 8, 10 or 12 depending on the year) lists, per district, a "棟 數" line (總計, 建物總登記, 變更合計, 買賣, 拍賣, ...) followed by the district name.
// Only 買賣 is taken; 拍賣 and other causes are different transfer types.
export function parseTaipeiYearbookText(text, year) {
  const { all, start } = findOwnershipTable(text);
  const period = all.slice(start, start + 6).join('').replace(/\s+/g, '').match(/中華民國(\d{2,3})年1月/);
  const rows = new Map(); let total = null;
  for (let i = start; i < all.length && rows.size < 12; i++) {
    const m = all[i].trim().match(/^棟\s*數\s+([\d,\s-]+)$/);
    if (!m) continue;
    const nums = m[1].trim().split(/\s+/).map(v => v === '-' ? 0 : num(v));
    const name = (all.slice(i + 1, i + 3).find(l => l.trim()) || '').trim().replace(/\s+/g, '');
    need(nums.length >= 5, 'taipei-yearbook: short row for ' + name);
    if (name === '總計') total = nums[3];
    else { need(TAIPEI_DISTRICTS.includes(name), 'taipei-yearbook: unknown district ' + name); rows.set(name, nums[3]); }
  }
  need(total != null && rows.size === 12, `taipei-yearbook: ${rows.size}/12 districts, total ${total}`);
  if (period) need(String(+period[1] + 1911) === year, `taipei-yearbook: year ${+period[1] + 1911} != ${year}`);
  return { total, rows: TAIPEI_DISTRICTS.map(area => ({ area, value: rows.get(area) })) };
}

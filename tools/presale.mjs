// 臺北市預售屋解約（地政局「預售建案資訊動態季報」，2025 年第 3 季起有解約章節）。
// Pure functions: report text in, batches out. The attachment is a PDF or, as in 2026Q3, an ODT.
import { TAIPEI_DISTRICTS } from '../src/registry.js';
import { finalize, ParseError, TAIPEI_ITEM } from './sources.mjs';

const need = (c, msg) => { if (!c) throw new ParseError('presale: ' + msg); };
const n = s => +s.replace(/,/g, '');
const roc = s => `${+s.slice(0, 3) + 1911}Q${s[4]}`; // 114Q3 → 2025Q3
const CITY = '台北市', at = q => +q.slice(0, 4) * 4 + +q.slice(5) - 1, back = (q, k) => `${Math.floor((at(q) - k) / 4)}Q${(at(q) - k) % 4 + 1}`;

// Release pages of the first reports with cancellations. The 2025Q3 title does not name the quarter, and old pages drop off the news list.
export const PRESALE_ARCHIVE = [['2025Q3', 'F40983BFD0A210D9'], ['2025Q4', '0D4162239103D011'], ['2026Q1', 'A8C5660FB70C5634'], ['2026Q2', '9C78FE681FA04CEF'], ['2026Q3', 'CBCD31D30BCA820B']].map(([period, s]) => ({ period, url: TAIPEI_ITEM(s) }));
export function parsePresaleList(html) {
  const out = new Map();
  for (const m of String(html).matchAll(/href="[^"]*News_Content\.aspx\?(?:[^"]*?(?:&|&amp;))?s=([0-9A-F]{16})[^"]*"\s+title="臺北市(\d{3})年第([1-4])季預售建案資訊動態季報[^"]*"/g)) out.set(m[1], { period: `${+m[2] + 1911}Q${m[3]}`, url: TAIPEI_ITEM(m[1]) });
  return [...out.values()].sort((a, b) => a.period < b.period ? -1 : 1);
}
// The full report, not the one-page 摘要.
export function findPresaleFile(html) {
  for (const m of String(html).matchAll(/href="(https:\/\/www-ws\.gov\.taipei\/Download\.ashx\?[^"]+icon=\.+(pdf|odt))"[^>]*data-title="([^"]*季報[^"]*)"/g)) if (!m[3].includes('摘要')) return { url: m[1].replace(/&amp;/g, '&'), type: m[2] };
  return null;
}
export function presaleDate(html) {
  const m = String(html).match(/發布日期：\s*(\d{3})-(\d\d)-(\d\d)/); need(m, 'release date not found');
  return `${+m[1] + 1911}-${m[2]}-${m[3]}`;
}
// Table rows of the ODT become lines, like pdftotext -layout.
export const odtText = xml => String(xml).replace(/<text:note [\s\S]*?<\/text:note>|<text:note>[\s\S]*?<\/text:note>/g, '').replace(/<table:table-row[ >][\s\S]*?<\/table:table-row>/g, r => '\n' + r.replace(/<\/table:table-cell>/g, ' ').replace(/<[^>]+>/g, '') + '\n').replace(/<\/text:p>/g, '\n').replace(/<[^>]+>/g, '');

// → { totals: { period: { q, half, year } }, districts: Map(period → rows), filed }. totals: this quarter, the one before and a year ago.
export function parsePresaleText(text, period) {
  const all = String(text).normalize('NFKC'), start = all.lastIndexOf('預售屋契約解約分析'); need(start >= 0, 'cancellation section not found');
  const end = all.indexOf('(二)預售屋契約', start), t = all.slice(start, end < 0 ? undefined : end), flat = t.replace(/\s+/g, '');
  const title = flat.match(/表5、(\d{3})年第([1-4])季解除預售屋買賣契約-申報件數統計/); need(title && roc(`${title[1]}Q${title[2]}`) === period, `report is not ${period}`);
  const five = [...t.matchAll(/數值\s+([\d,]+)\s+([\d,]+)\s+([\d,]+)/g)]; need(five.length === 3, `table 5 has ${five.length} rows`);
  for (const p of [period, back(period, 1), back(period, 4)]) need(flat.includes(`(${+p.slice(0, 4) - 1911}${p.slice(4)})`), `table 5 lacks ${p}`);
  const totals = Object.fromEntries([period, back(period, 1), back(period, 4)].map((p, i) => [p, { q: n(five[i][1]), half: n(five[i][2]), year: n(five[i][3]) }]));
  const f = flat.match(/買賣申報總件數([\d,]+)件約([\d.]+)%/); need(f, 'filed contracts not found');
  const filed = n(f[1]); need(Math.abs(totals[period].q / filed * 100 - +f[2]) < .006, `${totals[period].q} / ${filed} is not ${f[2]}%`);
  const table = t.slice(t.search(/表\s*7、/)), head = table.match(/行政區((?:\s+\d{3}Q[1-4])+)/); need(head, 'table 7 not found');
  const periods = head[1].trim().split(/\s+/).map(roc), rows = new Map(); need(periods.at(-1) === period, 'table 7 ends at ' + periods.at(-1));
  for (const m of table.matchAll(/^\s*(\S{2,3})((?:\s+[\d,]+(?![\d.,%]))+)/gm)) if (m[1] === '全市' || TAIPEI_DISTRICTS.includes(m[1])) { need(!rows.has(m[1]), 'duplicate ' + m[1]); rows.set(m[1], m[2].trim().split(/\s+/).map(n)); }
  need(rows.size === 13, `table 7 has ${rows.size} of 13 rows`);
  const districts = new Map(periods.map((p, i) => {
    const v = TAIPEI_DISTRICTS.map(area => ({ area, value: rows.get(area)[i] })), whole = rows.get('全市')[i];
    need(v.every(r => Number.isInteger(r.value)) && v.reduce((s, r) => s + r.value, 0) === whole, `${p} districts do not add up to ${whole}`);
    if (totals[p]) need(totals[p].q === whole, `${p} is ${whole} in table 7 and ${totals[p].q} in table 5`);
    return [p, [{ area: CITY, value: whole }, ...v]];
  }));
  return { period, totals, districts, filed };
}

// City totals of quarters without a district table, from the reports' own two- and four-quarter sums. Contradicting reports are refused.
export function earlierTotals(docs) {
  const q = new Map(), sums = [];
  const set = (p, v) => { need(v >= 0 && (!q.has(p) || q.get(p) === v), `${p}: ${q.get(p)} or ${v}`); q.set(p, v); };
  for (const d of docs) for (const [p, t] of Object.entries(d.totals)) { set(p, t.q); sums.push([p, 2, t.half], [p, 4, t.year]); }
  for (let more = true; more;) {
    more = false;
    for (const [p, k, sum] of sums) {
      const list = Array.from({ length: k }, (_, i) => back(p, i)), gap = list.filter(x => !q.has(x)), known = list.reduce((s, x) => s + (q.get(x) ?? 0), 0);
      if (gap.length === 1) { set(gap[0], sum - known); more = true; } else if (!gap.length) need(known === sum, `${k} quarters to ${p} add up to ${known}, not ${sum}`);
    }
  }
  return q;
}

// docs: parsed reports plus { url, published_at, raw_sha256 }, oldest first. The newest report wins for a quarter that appears in several.
export function buildPresaleBatches(docs, { from, fetched_at }) {
  const got = new Map(), out = [];
  for (const d of docs) for (const [p, rows] of d.districts) got.set(p, { d, rows, what: '全市與 12 區' });
  for (const [p, value] of earlierTotals(docs)) if (!got.has(p)) got.set(p, { d: docs[0], rows: [{ area: CITY, value }], what: '全市，由季報的當季、累計半年與累計一年件數推得' });
  const mk = (metric, period, d, rows, what) => finalize({ metric, source_id: 'taipei-land', period, source_url: d.url, quality: 'official', fetched_at, published_at: d.period === period ? d.published_at : null, raw_sha256: d.raw_sha256,
    source_version: `taipei-presale-${d.period}-${d.raw_sha256.slice(0, 12)}`, expect: { areas: rows.length }, raw_summary: `臺北市地政局 ${d.period} 預售建案資訊動態季報；${what}`, rows });
  for (const [p, { d, rows, what }] of [...got].sort((a, b) => a[0] < b[0] ? -1 : 1)) if (p >= from) out.push(mk('presale_cancellations', p, d, rows, `預售屋解約申報件數，${what}`));
  for (const d of docs) if (d.period >= from) out.push(mk('presale_filings', d.period, d, [{ area: CITY, value: d.filed }], '同季預售屋買賣申報總件數'));
  return out;
}

// 都市更新來源：國土管理署「民間都更事業」清單（data.gov.tw 8201），全國已核定的都市更新事業計畫，一案一列。
// Parsers are pure (text in, batches out); fetching lives in fetch-sources.mjs.
import { finalize, ParseError } from './sources.mjs';
import { TAIPEI_DISTRICTS, NTPC_DISTRICTS, RENEWAL_KINDS } from '../src/registry.js';

export const RENEWAL_URL = 'https://opdadm.moi.gov.tw/api/v1/no-auth/resource/api/dataset/B6478523-955C-4300-A211-CA0207CF6731/resource/83BF0E39-2746-4422-B58C-6D5F51F73668/download';
export const RENEWAL_FIRST = '1996';
const KIND = { 重建: 'rebuild', 整維: 'upkeep' };
const DISTRICTS = { 臺北市: TAIPEI_DISTRICTS, 新北市: NTPC_DISTRICTS };
const need = (c, msg) => { if (!c) throw new ParseError(msg); };

// 案名與實施者可能含逗號、引號或換行，所以逐字讀。
function csvRows(text) {
  const out = []; let row = [], cell = '', quoted = false;
  const s = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c !== '"') cell += c; else if (s[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') { row.push(cell.trim()); cell = ''; if (c === '\n') { out.push(row); row = []; } }
    else cell += c;
  }
  need(!quoted, 'renewal: unclosed quote, file cut off');
  if (cell || row.length) out.push([...row, cell.trim()]);
  return out.filter(r => r.some(Boolean));
}

// Returns { through, cases: [{ area, kind, date, size }] } for both cities. through is the latest approval date in the whole
// country, i.e. how far the list goes. A row that cannot be read stops the import: skipping it would undercount a district.
export function parseRenewalCsv(text) {
  const [head, ...rows] = csvRows(text), at = Object.fromEntries(Object.entries({ kind: /^處理方式/, city: /^縣市/, area: /^鄉鎮市區/, name: /^案名/, size: /^更新單元面積/, date: /核定日期/ }).map(([k, re]) => [k, (head || []).findIndex(h => re.test(h))]));
  need(!Object.values(at).includes(-1), `renewal: unexpected columns ${String(head).slice(0, 80)}`);
  const cases = [], seen = new Set(); let through = '';
  for (const r of rows) {
    const d = (r[at.date] || '').match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/), city = r[at.city]?.replace('台', '臺');
    const date = d && `${d[1]}-${d[2].padStart(2, '0')}-${d[3].padStart(2, '0')}`;
    if (date > through) through = date;
    if (!DISTRICTS[city]) continue;
    const what = `${city} ${r[at.name]}`.slice(0, 60), size = +(r[at.size] || '').replace(/,/g, ''), kind = KIND[r[at.kind]], area = r[at.area];
    need(date, `renewal: bad date in ${what}`); need(kind, `renewal: unknown kind ${r[at.kind]} in ${what}`);
    need(DISTRICTS[city].includes(area), `renewal: unknown district ${area} in ${what}`); need(size > 0, `renewal: bad area in ${what}`);
    const key = [area, r[at.name].replace(/\s/g, ''), kind].join('|'); need(!seen.has(key), `renewal: listed twice, ${what}`); seen.add(key);
    cases.push({ area, kind, date, size });
  }
  need(cases.length, 'renewal: no cases');
  return { through, cases };
}

// One batch per metric and year. The list holds every approved case, so a district without one is a real zero.
// Only the last year names the cut-off date: earlier years keep their batch id when the list grows.
export function buildRenewalBatches({ through, cases }, { from = RENEWAL_FIRST, fetched_at, raw_sha256 }) {
  const out = [], last = through.slice(0, 4), areas = [...TAIPEI_DISTRICTS, ...NTPC_DISTRICTS];
  for (let y = +from; y <= +last; y++) {
    const period = String(y), mine = cases.filter(c => c.date.startsWith(period));
    for (const [metric, what, add] of [['renewal_cases', '件數', v => v.length], ['renewal_area', '更新單元面積', v => Math.round(v.reduce((a, c) => a + c.size, 0))]]) {
      const rows = areas.flatMap(area => RENEWAL_KINDS.map(segment => ({ area, segment, value: add(mine.filter(c => c.area === area && c.kind === segment)) })));
      out.push(finalize({ metric, source_id: 'nlma-renewal', period, source_url: RENEWAL_URL, quality: 'official', fetched_at, expect: { areas: areas.length, total: rows.reduce((a, r) => a + r.value, 0) },
        raw_summary: `內政部國土管理署「民間都更事業」清單，依事業計畫核定日期與行政區彙總，${what}`, rows, ...(period === last ? { source_version: `through-${through}`, raw_sha256 } : {}) }));
    }
  }
  return out;
}

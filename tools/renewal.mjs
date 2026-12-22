// 都市更新與危老重建來源：台北市都市更新處、建築管理工程處的 PDF 清冊，新北市都市更新處的 PDF 清冊與開放資料 CSV。每份都是一案一列的完整清單。
// Parsers are pure (text in, batches out); fetching lives in fetch-sources.mjs.
import { finalize, ParseError } from './sources.mjs';
import { TAIPEI_DISTRICTS, NTPC_DISTRICTS, METRICS } from '../src/registry.js';

const need = (c, msg) => { if (!c) throw new ParseError(msg); };
const pad = n => String(n).padStart(2, '0');
const roc = (y, m, d) => `${+y + 1911}-${pad(m)}-${pad(d)}`;
const page = 'https://uro.gov.taipei/News_Content.aspx?n=9CAC69257CFAC70E&sms=1635F69C7777535B&s=E0180CDDF2A7DAD9';
// page: 固定網址，批次的 source_url 用它；清冊本身的網址每次更新都會變，只記在最後一年的批次。find: 在頁面上找清冊連結。
export const RENEWAL_SOURCES = {
  taipei_renewal_cases: { source_id: 'taipei-uro', page, find: h => link(h, /href="(https:\/\/www-ws\.gov\.taipei\/[^"]+\.pdf)"/g), parse: parseTaipeiRenewal, first: '2001', name: '核定之都市更新案實施者及規劃單位資料清冊' },
  taipei_unsafe_cases: { source_id: 'taipei-cmo', page: 'https://cmo.gov.taipei/cp.aspx?n=BD86021F233DC407', find: h => link(h, /href="(https:\/\/www-ws\.gov\.taipei\/[^"]+\.pdf)"[^>]*>(?:(?!<\/a>)[\s\S])*?核准案件一覽表|href="(https:\/\/www-ws\.gov\.taipei\/[^"]+\.pdf)"[^>]*title="[^"]*核准案件/g), parse: parseTaipeiUnsafe, first: '2017', name: '危老重建計畫核准案件統計' },
  ntpc_renewal_cases: { source_id: 'ntpc-uro', page: 'https://data.ntpc.gov.tw/api/datasets/60ecc055-2252-4370-bba4-ec64e37c05d5/csv/file', parse: parseNtpcRenewal, first: '2001', name: '新北市都市更新一般都更核定成果' },
  ntpc_unsafe_cases: { source_id: 'ntpc-uro', page: 'https://www.uro.ntpc.gov.tw/PageService/Dangerous-old', find: h => link(h.slice(h.indexOf('id="新北市危老重建計畫核准案件清冊"')), /href="(\/Uploads\/[^"]+\.pdf)"/g, 'https://www.uro.ntpc.gov.tw'), parse: parseNtpcUnsafe, first: '2017', name: '新北市危老重建計畫核准案件清冊' },
};
function link(html, re, base = '') {
  const m = [...String(html).matchAll(re)][0]; need(m, 'renewal: list link not found on the page');
  return base + (m[1] || m[2]).replace(/&amp;/g, '&');
}

// Every list numbers its cases from 1; a missing or repeated number means a row was not read.
function finish(cases, through, areas, what) {
  need(cases.length, `${what}: no cases`); need(through, `${what}: cut-off date not found`);
  cases.forEach((c, i) => need(c.no === i + 1, `${what}: case ${i + 1} not read (got ${c.no})`));
  for (const c of cases) { need(areas.includes(c.area), `${what}: unknown district ${c.area} in case ${c.no}`); need(c.date <= through, `${what}: case ${c.no} dated ${c.date}, after ${through}`); }
  return { through, cases: cases.map(({ no, ...c }) => c) };
}

// 編號 行政區 案名 … 申請計畫日期 本府核定日期 開工日期 預計完工日期. The dates sit on the numbered line; finished cases say 已完工.
export function parseTaipeiRenewal(text) {
  const t = String(text).normalize('NFKC'), d = t.match(/統計至\s*(\d{3})\.(\d{1,2})\.(\d{1,2})/), cases = [];
  need(/申請計畫日期\s+本府核定日期\s+開工日期\s+預計完工日期/.test(t), 'taipei renewal: columns changed');
  for (const l of t.split('\n')) {
    const m = l.match(/^\s*(\d{1,4})\s+(\S{2}區)\s(.*)$/); if (!m) continue;
    const dates = [...m[3].matchAll(/(\d{4})\/(\d{1,2})\/(\d{1,2})/g)].map(x => `${x[1]}-${pad(x[2])}-${pad(x[3])}`);
    need(dates.length >= 2, `taipei renewal: case ${m[1]} has no approval date`);
    cases.push({ no: +m[1], area: m[2], date: dates[1], segment: /已完工/.test(m[3]) ? 'done' : dates.length > 2 ? 'building' : 'approved' });
  }
  return finish(cases, d && roc(d[1], d[2], d[3]), TAIPEI_DISTRICTS, 'taipei renewal');
}

// 失其效力：核准後逾期沒有申請建照等原因，核准已失效。
export function parseTaipeiUnsafe(text) {
  const t = String(text).normalize('NFKC'), d = t.match(/資料統計至\s*(\d{3})年(\d{1,2})月(\d{1,2})日/), n = t.match(/已核准\s*(\d+)\s*案/), cases = [];
  for (const l of t.split('\n')) {
    const m = l.match(/^\s*(\d{1,4})\s+[\d.,]+\s+(\S{2}區)\s.*?\s(\d{3})\/(\d{1,2})\/(\d{1,2})(?:\s|$)/); if (!m) continue;
    cases.push({ no: +m[1], area: m[2], date: roc(m[3], m[4], m[5]), segment: /失其效力/.test(l) ? 'void' : 'valid' });
  }
  need(n && +n[1] === cases.length, `taipei unsafe: ${cases.length}/${n?.[1]} cases`);
  return finish(cases, d && roc(d[1], d[2], d[3]), TAIPEI_DISTRICTS, 'taipei unsafe');
}

export function parseNtpcUnsafe(text) {
  const t = String(text).normalize('NFKC'), day = /(\d{3})年\s*(\d{1,2})月\s*(\d{1,2})日/, d = t.match(new RegExp('更新日期:\\s*' + day.source)), cases = [];
  for (const l of t.split('\n')) {
    const m = l.match(/^\s*(\d{1,4})\s+([\u4e00-\u9fff]{2})\s(.*)$/); if (!m) continue;
    const x = m[3].match(day); need(x, `new taipei unsafe: case ${m[1]} has no approval date`);
    cases.push({ no: +m[1], area: m[2] + '區', date: roc(x[1], x[2], x[3]), segment: 'all' });
  }
  return finish(cases, d && roc(d[1], d[2], d[3]), NTPC_DISTRICTS, 'new taipei unsafe');
}

// 案名與日期欄含換行，所以逐字讀。
function csvRows(text) {
  const out = []; let row = [], cell = '', quoted = false;
  const s = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c !== '"') cell += c; else if (s[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') { row.push(cell.trim()); cell = ''; if (c === '\n') { out.push(row); row = []; } }
    else cell += c;
  }
  need(!quoted, 'new taipei renewal: unclosed quote, file cut off');
  if (cell || row.length) out.push([...row, cell.trim()]);
  return out.filter(r => r.some(Boolean));
}
// date 欄依序列出事業計畫、權利變換與歷次變更，第一個日期就是事業計畫核定日。The file has no cut-off date, so the latest date in it is used.
export function parseNtpcRenewal(text) {
  const [head, ...rows] = csvRows(text); need(String(head) === 'no.,zipcode,area,project,date', `new taipei renewal: unexpected columns ${String(head).slice(0, 60)}`);
  let through = '';
  const cases = rows.map(r => {
    const all = [...r[4].matchAll(/(\d{2,3})\.(\d{1,2})\.(\d{1,2})/g)].map(x => roc(x[1], x[2], x[3])), first = r[4].match(/^(\d{2,3})\.(\d{1,2})\.(\d{1,2})\s*(?:擬訂)?事/);
    need(first, `new taipei renewal: case ${r[0]} does not start with a plan approval`);
    for (const d of all) if (d > through) through = d;
    return { no: +r[0], area: r[2].replace(/區$/, '') + '區', date: all[0], segment: 'all' };
  });
  return finish(cases, through, NTPC_DISTRICTS, 'new taipei renewal');
}

// One batch per year, by approval date. The lists hold every case, so a district without one is a real zero.
// The last year comes last and names the cut-off date and the file: when its id is already on the site, nothing has changed.
export function buildRenewalBatches(metric, { through, cases }, { from, fetched_at, raw_sha256, file }) {
  const { source_id, page: source_url, first, name } = RENEWAL_SOURCES[metric], { areas, segments } = METRICS[metric], last = through.slice(0, 4), out = [];
  for (let y = Math.max(+first, +(from || 0)); y <= +last; y++) {
    const period = String(y), mine = cases.filter(c => c.date.startsWith(period));
    out.push(finalize({ metric, source_id, period, source_url, quality: 'official', fetched_at, expect: { areas: areas.length, total: mine.length },
      raw_summary: `${name}，依核定（核准）日期與行政區彙總${period === last ? `；清冊 ${file}` : ''}`, ...(period === last ? { source_version: `through-${through}`, raw_sha256 } : {}),
      rows: areas.flatMap(area => segments.map(segment => ({ area, segment, value: mine.filter(c => c.area === area && c.segment === segment).length }))) }));
  }
  return out;
}

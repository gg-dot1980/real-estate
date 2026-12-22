// 建物所有權移轉的登記原因：買賣、拍賣、繼承、贈與、夫妻（配偶）贈與，單位都是棟。三個來源口徑相同，都是地政機關的登記統計：
//   內政部統計處「建物所有權登記」按縣市（月，2003-01 起）
//   新北市地政局「土地及建物登記管理」報表按行政區（月，2015-01 起；贈與從 2022-01）
//   臺北市地政局「地政統計年刊」按行政區（年，2003 起）
// Parsers are pure (text or bytes in, batches out); fetching lives in fetch-sources.mjs.
import { NTPC_DISTRICTS, TAIPEI_DISTRICTS, CAUSES, causesFrom } from '../src/registry.js';
import { finalize, ParseError, findOwnershipTable } from './sources.mjs';
import { readXls, readXlsxRows } from './xls.mjs';

const need = (c, msg) => { if (!c) throw new ParseError(msg); };
const pad = n => String(n).padStart(2, '0');
const roc = (y, m) => `${+y + 1911}-${pad(m)}`;
const rocYm = p => `${+p.slice(0, 4) - 1911}${p.slice(5)}`;
const sum = a => a.reduce((x, y) => x + y, 0);
const CITY = { 臺北市: '台北市', 新北市: '新北市' };
const ITEM = { sale: '買賣', auction: '拍賣', inherit: '繼承', gift: '贈與', spouse: '夫妻贈與' };

// ---------- 內政部統計處：縣市、月 ----------
export const CITY_FIRST = '2003-01'; // 更早沒有拍賣、夫妻贈與等項目，台北的繼承也只有 2003 年的三分之一左右，不能接
export const CITY_URL = (from, to) => `https://statis.moi.gov.tw/micst/webMain.aspx?sys=220&kind=21&type=1&funid=c0510302&cycle=41&outmode=12&utf=1&compmode=0&outkind=3&fldlst=11&codspc0=0,2,3,2,6,1,9,1,12,1,15,16,&codspc1=0,14,&ym=${rocYm(from)}&ymt=${rocYm(to)}`;
const OTHER = ['徵收', '交換', '共有物分割', '信託', '法院判決、調解、和解', '其他'];

// Rows look like "113年 1月/ 新北市/ 買賣",5067,…; a dash is a real zero. The causes must add up to 移轉登記, and twelve months to the year row.
export function parseCityCsv(text) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
  need(/^"建物所有權登記","棟數_棟"/.test(lines[0] || ''), `transfers: unexpected file ${String(lines[0]).slice(0, 40)}`);
  const months = new Map(), years = new Map();
  for (const l of lines.slice(1)) {
    const m = l.match(/^"(\d{2,3})年\s*(?:(\d{1,2})月)?\s*\/\s*([^/"]+?)\s*\/\s*([^"]+?)\s*",\s*("?)([\d,]*|-)\5,/), city = m && CITY[m[3]];
    if (!city) continue; // 其他縣市與累計列
    need(m[6] !== '', `transfers: blank cell in ${m[1]}/${m[2]} ${city} ${m[4]}`);
    const into = m[2] ? months : years, period = m[2] ? roc(m[1], m[2]) : String(+m[1] + 1911);
    if (!into.has(period)) into.set(period, {});
    (into.get(period)[city] ||= {})[m[4]] = m[6] === '-' ? 0 : +m[6].replace(/,/g, '');
  }
  need(months.size, 'transfers: no monthly rows');
  const all = [...Object.values(ITEM), ...OTHER];
  for (const [p, v] of [...months, ...years]) for (const city of Object.values(CITY)) {
    need(v[city] && all.every(k => v[city][k] != null), `transfers: ${p} ${city} incomplete`);
    need(sum(all.map(k => v[city][k])) === v[city]['移轉登記'], `transfers: ${p} ${city} causes ${sum(all.map(k => v[city][k]))} != total ${v[city]['移轉登記']}`);
  }
  for (const [y, v] of years) {
    const got = [...months].filter(([p]) => p.startsWith(y + '-')).map(([, x]) => x);
    if (got.length === 12) for (const city of Object.values(CITY)) for (const k of all) need(sum(got.map(x => x[city][k])) === v[city][k], `transfers: ${y} ${city} ${k} months do not add up to the year`);
  }
  return new Map([...months].map(([p, v]) => [p, Object.fromEntries(Object.values(CITY).map(c => [c, Object.fromEntries(CAUSES.map(s => [s, v[c][ITEM[s]]]))]))]));
}
export function buildCityBatches(parsed, { from, fetched_at }) {
  return [...parsed.keys()].filter(p => p >= from && p >= CITY_FIRST).sort().map(period => finalize({ metric: 'city_transfer_causes', source_id: 'moi-landreg', period, source_url: CITY_URL(period, period), quality: 'official', fetched_at, expect: { areas: 2 },
    raw_summary: '內政部統計處 建物所有權登記，按區域別登記項目別分，買賣、拍賣、繼承、贈與、夫妻贈與棟數',
    rows: Object.values(CITY).flatMap(area => CAUSES.map(segment => ({ area, segment, value: parsed.get(period)[area][segment] }))) }));
}

// ---------- 新北市地政局：行政區、月 ----------
const NTPC_DIR = 'https://i.land.ntpc.gov.tw/file/landsar/' + encodeURIComponent('土地建物登記報表') + '/';
export const NTPC_REPORT = ym => NTPC_DIR + rocYm(ym) + encodeURIComponent('土地建物') + '.xls';
export const NTPC_REPORT_OLD = NTPC_DIR + encodeURIComponent('新北土地建物登記統計10401_11012') + '.xlsx';
export const NTPC_REPORT_FIRST = '2015-01', NTPC_REPORT_XLS = '2022-01';

// One workbook per month: a sheet for the city, one per land office and one per district. The 棟數 column moved in 2026 and 夫妻贈與 became 配偶贈與,
// so both the column and every row are found by their labels. Districts must add up to the city sheet for each cause.
// These three files kept the heading of September 2025, but their figures equal 內政部's city totals for their own month. Any other wrong month is refused.
const STALE_HEADER = { '2025-10': '2025-09', '2025-11': '2025-09', '2025-12': '2025-09' };
export function parseNtpcReport(buf, ym) {
  const by = new Map(); let city = null;
  for (const s of readXls(buf)) {
    const top = Array.from({ length: 10 }, (_, r) => Array.from({ length: 12 }, (_, c) => String(s.cell(r, c) ?? '').normalize('NFKC').replace(/\s+/g, '')));
    const title = top.flat().find(t => /^新北市.*土地及建物登記管理/.test(t)), dates = top.flat().map(t => t.match(/中華民國(\d{2,3})年(\d{1,2})月/)).filter(Boolean);
    need(title, `ntpc-report: no title on sheet ${s.name}`);
    need(dates.some(d => [ym, STALE_HEADER[ym]].includes(roc(d[1], d[2]))), `ntpc-report: sheet ${s.name} is for ${dates.map(d => roc(d[1], d[2])).join('/') || 'an unknown month'}, not ${ym}`);
    if (/地政事務所/.test(title)) continue;
    const head = top.findIndex(r => r[0] === '工作項目'), col = top[head]?.indexOf('建物');
    need(col > 0 && top[head + 1]?.[col] === '棟數', `ntpc-report: 棟數 column not found on sheet ${s.name}`);
    const values = {};
    for (let r = head + 2; r < 45; r++) {
      const label = String(s.cell(r, 2) ?? '').replace(/\s+/g, '').replace('配偶贈與', '夫妻贈與'), cause = CAUSES.find(k => ITEM[k] === label);
      if (!cause) continue;
      need(!(cause in values), `ntpc-report: ${label} appears twice on sheet ${s.name}`);
      const v = s.cell(r, col) ?? 0; need(Number.isInteger(v) && v >= 0, `ntpc-report: bad ${label} value on sheet ${s.name}`); values[cause] = v;
    }
    need(CAUSES.every(k => k in values), `ntpc-report: causes missing on sheet ${s.name}`);
    const area = NTPC_DISTRICTS.find(d => title.startsWith('新北市' + d));
    if (area) { need(!by.has(area), `ntpc-report: ${area} appears twice`); by.set(area, values); } else { need(!city, 'ntpc-report: two city sheets'); city = values; }
  }
  need(city && by.size === 29, `ntpc-report: ${by.size}/29 districts`);
  for (const k of CAUSES) need(sum([...by.values()].map(v => v[k])) === city[k], `ntpc-report: ${ITEM[k]} districts ${sum([...by.values()].map(v => v[k]))} != city ${city[k]}`);
  return Object.fromEntries(NTPC_DISTRICTS.map(a => [a, by.get(a)]));
}

// 2015-2021: one sheet with a chart definition per cause and month. The file has no district names next to the numbers; the order is the one the site's own page uses.
const OLD_ORDER = ['新莊區','林口區','五股區','蘆洲區','三重區','泰山區','新店區','石碇區','深坑區','坪林區','烏來區','板橋區','三峽區','鶯歌區','樹林區','中和區','土城區','瑞芳區','平溪區','雙溪區','貢寮區','金山區','萬里區','淡水區','汐止區','三芝區','石門區','八里區','永和區'];
export function parseNtpcOldReport(sheetXml, stringsXml) {
  const out = new Map(), causes = ['sale', 'auction', 'inherit'];
  for (const { A, B, C } of readXlsxRows(sheetXml, stringsXml)) {
    const cause = causes.find(k => ITEM[k] === A), d = String(B ?? '').match(/^(\d{3})(\d{2})$/);
    if (!cause || !d) continue;
    const period = roc(d[1], d[2]), list = String(C).match(/\{\s*data:\s*\[([\d,\s]+)\],\s*name:\s*'建物棟數'\s*\}/)?.[1].split(',').map(Number);
    need(list?.length === 29 && list.every(Number.isInteger), `ntpc-report: bad ${A} row for ${period}`);
    if (!out.has(period)) out.set(period, Object.fromEntries(NTPC_DISTRICTS.map(a => [a, {}])));
    OLD_ORDER.forEach((a, i) => { need(!(cause in out.get(period)[a]), `ntpc-report: ${A} ${period} appears twice`); out.get(period)[a][cause] = list[i]; });
  }
  need(out.size, 'ntpc-report: no rows in the 2015-2021 file');
  for (const [p, v] of out) need(causes.every(k => k in v['板橋區']), `ntpc-report: ${p} incomplete`);
  return out;
}

// 買賣 in this report equals the monthly 買賣移轉棟數 PDF, so it also fills the months for which that PDF is missing.
export const SALE_GAPS = ['2020-10', '2020-11', '2024-12'], SALE_PDF_FIRST = '2018-12';
export function buildNtpcBatches(period, values, { source_url, raw_sha256, published_at = null, fetched_at }) {
  const segments = CAUSES.filter(s => causesFrom.ntpc[s] <= period), rows = NTPC_DISTRICTS.flatMap(area => segments.map(segment => ({ area, segment, value: values[area][segment] })));
  const base = { source_id: 'ntpc-land', period, source_url, quality: 'official', fetched_at, published_at, raw_sha256, source_version: `ntpc-report-${period}-${raw_sha256.slice(0, 12)}` }, what = '新北市地政局 土地及建物登記管理（表號 11242-04-01-2）';
  const out = [finalize({ ...base, metric: 'ntpc_transfer_causes', expect: { areas: 29, total: sum(rows.map(r => r.value)) }, raw_summary: `${what}，所有權登記${segments.map(s => ITEM[s]).join('、')}棟數`, rows })];
  if (period < SALE_PDF_FIRST || SALE_GAPS.includes(period)) {
    const sale = NTPC_DISTRICTS.map(area => ({ area, value: values[area].sale }));
    out.push(finalize({ ...base, metric: 'building_transfers', expect: { areas: 29, total: sum(sale.map(r => r.value)) }, raw_summary: `${what}，買賣棟數；當月「買賣移轉棟數統計表」沒有檔案，以同口徑的登記報表補上`, rows: sale }));
  }
  return out;
}

// ---------- 臺北市地政統計年刊：行政區、年 ----------
// 2003-2013 read once from the same pages as TAIPEI_YEARBOOK_READ (sources.mjs). Per district: 拍賣, 繼承, 贈與, 夫妻贈與, in the order of TAIPEI_DISTRICTS.
// When read, every row added up to its 合計 and every column to the printed 總計 and to 內政部's figure for the city.
export const TAIPEI_CAUSES_READ = {
  2003: [[335, 392, 232, 254], [357, 413, 239, 150], [650, 568, 451, 372], [211, 426, 313, 325], [347, 656, 507, 561], [364, 788, 274, 200], [299, 417, 299, 373], [307, 518, 404, 425], [341, 416, 290, 332], [452, 302, 253, 336], [163, 250, 103, 85], [251, 339, 211, 251]],
  2004: [[233, 346, 269, 185], [281, 421, 274, 116], [632, 700, 792, 298], [216, 444, 344, 262], [315, 678, 512, 442], [387, 739, 284, 147], [269, 404, 281, 291], [168, 535, 378, 279], [187, 484, 338, 199], [326, 293, 275, 238], [120, 216, 107, 90], [169, 362, 259, 201]],
  2005: [[138, 385, 224, 171], [133, 401, 271, 164], [336, 617, 457, 335], [105, 423, 281, 210], [123, 720, 491, 370], [170, 792, 337, 159], [96, 469, 291, 235], [101, 486, 328, 279], [71, 416, 261, 221], [181, 315, 332, 279], [58, 178, 93, 75], [106, 350, 202, 187]],
  2006: [[79, 347, 246, 185], [105, 426, 249, 112], [344, 621, 379, 241], [108, 438, 262, 231], [224, 654, 443, 408], [199, 716, 326, 189], [74, 463, 259, 228], [76, 544, 322, 243], [99, 438, 239, 194], [107, 327, 256, 229], [38, 239, 97, 92], [114, 380, 210, 186]],
  2007: [[106, 389, 309, 203], [99, 414, 212, 129], [250, 656, 465, 297], [92, 469, 294, 263], [108, 726, 531, 395], [130, 874, 340, 156], [68, 489, 309, 280], [63, 538, 386, 272], [89, 389, 251, 220], [117, 368, 233, 271], [55, 195, 100, 95], [94, 399, 266, 231]],
  2008: [[57, 422, 295, 158], [89, 374, 258, 116], [189, 591, 508, 280], [61, 440, 323, 195], [134, 664, 551, 340], [152, 820, 311, 209], [65, 502, 297, 242], [104, 574, 357, 328], [86, 429, 287, 238], [125, 348, 299, 250], [44, 231, 81, 86], [618, 426, 199, 253]],
  2009: [[68, 401, 307, 157], [108, 449, 292, 102], [198, 589, 717, 276], [106, 485, 367, 178], [81, 832, 553, 349], [144, 900, 369, 163], [130, 553, 347, 221], [72, 621, 377, 260], [102, 453, 258, 189], [156, 356, 308, 274], [62, 228, 102, 93], [76, 437, 226, 194]],
  2010: [[160, 383, 369, 152], [76, 427, 378, 102], [134, 835, 664, 304], [80, 596, 349, 191], [94, 798, 807, 324], [101, 1008, 467, 210], [69, 598, 477, 213], [58, 586, 444, 242], [85, 462, 358, 175], [89, 439, 440, 232], [25, 253, 158, 87], [71, 441, 298, 189]],
  2011: [[36, 403, 418, 124], [40, 418, 360, 98], [89, 836, 881, 240], [59, 575, 469, 191], [145, 876, 780, 370], [145, 905, 463, 136], [44, 586, 466, 220], [44, 640, 503, 214], [60, 476, 358, 160], [30, 422, 392, 272], [18, 295, 189, 107], [42, 481, 332, 202]],
  2012: [[55, 480, 489, 163], [48, 470, 424, 114], [64, 884, 840, 329], [25, 671, 514, 240], [69, 853, 956, 351], [55, 1030, 422, 205], [34, 593, 466, 268], [36, 619, 560, 264], [47, 504, 450, 199], [53, 444, 522, 288], [9, 266, 271, 96], [50, 537, 395, 235]],
  2013: [[25, 522, 531, 178], [40, 455, 377, 97], [42, 742, 906, 289], [51, 627, 553, 191], [74, 927, 892, 374], [55, 878, 477, 210], [34, 626, 498, 233], [31, 679, 573, 239], [45, 578, 469, 200], [77, 502, 577, 281], [18, 267, 242, 122], [34, 507, 356, 202]],
};
export const taipeiReadRows = (year, sale) => TAIPEI_DISTRICTS.flatMap((area, i) => [sale[i], ...TAIPEI_CAUSES_READ[year][i]].map((value, k) => ({ area, segment: CAUSES[k], value })));

// From 2014 the PDF has text. Each district has a 棟數 line; when the table is split over two pages, 贈與 and later causes follow on the next page
// without district names, in the same order. The causes must add up to 合計 per row and to 總計 per column.
export function parseTaipeiYearbookCauses(text, year) {
  const num = v => v === '-' ? 0 : +v.replace(/,/g, ''), { all, start, end } = findOwnershipTable(text), part = all.slice(start, end);
  const when = part.slice(0, 8).join('').replace(/\s+/g, '').match(/中華民國(\d{2,3})年1月/); need(!when || String(+when[1] + 1911) === year, `taipei-yearbook: table is for ${when && +when[1] + 1911}, not ${year}`);
  const INT = /^(?:\d{1,3}(?:,\d{3})*|\d+|-)$/, left = [], right = [];
  part.forEach((l, i) => {
    const m = l.trim().match(/^棟\s*數\s+(.+)$/), v = (m ? m[1] : l.trim()).split(/\s+/);
    if (!v.every(t => INT.test(t))) return;
    if (m) { need(v.length === 14 || v.length === 6, `taipei-yearbook: ${v.length} columns`); left.push([(part.slice(i + 1, i + 3).find(x => x.trim()) || '').trim().replace(/\s+/g, ''), v.map(num)]); }
    else if (v.length === 8) right.push(v.map(num));
  });
  need(left.length === 13, `taipei-yearbook: ${left.length}/13 rows`);
  if (left[0][1].length === 6) need(right.length === 13, `taipei-yearbook: ${right.length}/13 rows on the second page`);
  const rows = left.map(([name, v], i) => [name, v.length === 14 ? v : [...v, ...right[i]]]);
  for (const [name, v] of rows) need(sum(v.slice(3)) === v[2], `taipei-yearbook: ${name} causes ${sum(v.slice(3))} != 合計 ${v[2]}`);
  need(/^總計$/.test(rows[0][0]) && TAIPEI_DISTRICTS.every(a => rows.some(r => r[0] === a)), 'taipei-yearbook: district names');
  rows[0][1].forEach((t, c) => need(sum(rows.slice(1).map(r => r[1][c])) === t, `taipei-yearbook: column ${c + 1} does not add up to ${t}`));
  const by = new Map(rows);
  return TAIPEI_DISTRICTS.flatMap(area => CAUSES.map((segment, k) => ({ area, segment, value: by.get(area)[3 + k] })));
}
export const buildTaipeiBatch = (year, rows, base) => finalize({ ...base, metric: 'taipei_transfer_causes', period: year, expect: { areas: 12, total: sum(rows.map(r => r.value)) },
  raw_summary: `臺北市地政局 ${+year - 1911}年地政統計 建物所有權登記棟數，買賣、拍賣、繼承、贈與、夫妻贈與`, rows });

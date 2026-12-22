// 公告土地現值（每年 1 月 1 日公告，課土地增值稅）與公告地價（重新規定地價時公告，課地價稅）。
// 調幅一律取官方公布值，不自行由總額推算。來源：
//   內政部地政司「歷年公告土地現值／公告地價調幅統計」按縣市
//   臺北市地政局「歷年調整表」網頁按行政區
//   新北市地政局「公告土地現值暨公告地價調整情形表」按行政區
//   臺北市地政局「土地筆數面積及公告土地現值統計」與新北市地政局「土地筆數面積公告土地現值統計」按行政區（總額與面積，用來算平均）
// Parsers are pure (text or bytes in, values out); fetching lives in fetch-sources.mjs.
import { NTPC_DISTRICTS, TAIPEI_DISTRICTS } from '../src/registry.js';
import { finalize, ParseError } from './sources.mjs';
import { readXls } from './xls.mjs';

const need = (c, msg) => { if (!c) throw new ParseError('land: ' + msg); };
const sum = a => a.reduce((x, y) => x + y, 0);
const squash = v => String(v ?? '').normalize('NFKC').replace(/\s+/g, '');
export const LAND_KIND = { value: '公告土地現值', price: '公告地價' };

// ---------- 內政部地政司：縣市 ----------
const OPD = 'https://opdadm.moi.gov.tw/api/v1/no-auth/resource/api/dataset/';
export const CITY_LAND_URL = {
  value: OPD + '6AD589DB-BBC9-4793-AD3F-C9FB9D814BCA/resource/1D939815-D683-4607-98F0-59204C9D2675/download',
  price: OPD + 'A1D45782-F511-4FAD-B544-170D2B801B56/resource/4E1F0F8D-DADB-481B-ABAA-EBECFE21F9FA/download',
};
export function parseCityLandCsv(text) {
  const [head, ...lines] = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim()).map(l => l.split(','));
  const at = n => { const i = head.findIndex(h => h.trim() === n); need(i >= 0, `column ${n} not found`); return i; };
  const y = at('Year'), cols = { 台北市: at('Taipei_AnnualGrowthRate'), 新北市: at('New_Taipei_AnnualGrowthRate') }, out = new Map();
  for (const r of lines) {
    need(/^\d{4}$/.test(r[y]) && !out.has(r[y]), `bad year ${r[y]}`);
    out.set(r[y], Object.fromEntries(Object.entries(cols).map(([c, i]) => { need(/^-?\d+(\.\d+)?$/.test((r[i] || '').trim()), `${r[y]} ${c} is not a number`); return [c, +r[i]]; })));
  }
  need(out.size, 'no years'); return out;
}

// ---------- 臺北市地政局：行政區 ----------
const TP = 'https://land.gov.taipei/cp.aspx?n=';
export const TAIPEI_LAND_URL = {
  value: ['27F4A79EC9425992', 'C10306034DE07926', 'B931461F4F85D439', 'A41FD5E2D758047B', '1BF344181E1101E6'].map(s => `${TP}D797FC5DB1EBDC0E&s=${s}`), // 新到舊，每十年一頁
  price: ['6D62492180942F42', '027C9AE9FD706DFC'].map(s => `${TP}42381A5908525A75&s=${s}`),
};
export const TAIPEI_LAND_FIRST = '1991'; // 民國 80 年起現值與公告地價分開公告，行政區也已併為 12 區

// A table has one row of years and one row per district; the four districts merged in 1990 are still listed with dashes. Years not announced yet are blank.
export function parseTaipeiLandHtml(html) {
  const rows = [...String(html).matchAll(/<tr[\s\S]*?<\/tr>/g)].map(([r]) => [...r.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map(m => squash(m[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ')).replace(/[−–]/g, '-')));
  const isYear = c => /^\d{2,3}年$/.test(c), h = rows.findIndex(r => r.filter(isYear).length >= 2); need(h >= 0, 'no row of years');
  const years = rows[h].filter(c => c !== '行政區').map(c => isYear(c) ? String(parseInt(c) + 1911) : null), by = new Map();
  for (const r of rows.slice(h + 1)) {
    const name = r[0] === '全市平均' ? '台北市' : TAIPEI_DISTRICTS.find(d => (r[0] || '').replace(/\(.*\)$/, '') === d);
    if (!name) continue;
    need(!by.has(name), `${name} appears twice`); need(r.length === years.length + 1, `${name} has ${r.length - 1} cells for ${years.length} years`); by.set(name, r.slice(1));
  }
  need(by.size === 13, `${by.size}/13 rows`);
  const out = new Map();
  years.forEach((y, i) => {
    if (!y || y < TAIPEI_LAND_FIRST) return;
    const cells = [...by].map(([a, v]) => [a, v[i]]);
    if (cells.every(([, v]) => v === '')) return;
    for (const [a, v] of cells) need(/^-?\d+(\.\d+)?$/.test(v), `${y} ${a} is "${v}"`);
    out.set(y, Object.fromEntries(cells.map(([a, v]) => [a, +v])));
  });
  return out;
}
const span = v => [Math.min(...v), Math.max(...v)];
// The city average must lie between the districts; a shifted row or column would break this in most years.
function cityBetween(v, city, what) { const [lo, hi] = span(Object.entries(v).filter(([a]) => a !== city).map(([, x]) => x)); need(v[city] >= lo && v[city] <= hi, `${what} city ${v[city]} outside districts ${lo}..${hi}`); }

// kinds: { value: Map(year → { area: % }), price: Map }. One batch per year; 公告地價 only in the years it was announced.
export function buildLandChange(metric, source_id, kinds, { from = '0000', source_url, fetched_at, org, city }) {
  const years = [...new Set(Object.values(kinds).flatMap(m => [...m.keys()]))].filter(y => y >= from).sort();
  return years.map(period => {
    const got = Object.keys(LAND_KIND).filter(k => kinds[k]?.has(period));
    if (city) for (const k of got) cityBetween(kinds[k].get(period), city, `${period} ${LAND_KIND[k]}`);
    return finalize({ metric, source_id, period, source_url: typeof source_url === 'function' ? source_url(period) : source_url, quality: 'official', fetched_at,
      raw_summary: `${org}，${got.map(k => LAND_KIND[k]).join('、')}調幅（和上一次公告比）`,
      rows: got.flatMap(segment => Object.entries(kinds[segment].get(period)).map(([area, value]) => ({ area, segment, value }))) });
  });
}

// ---------- 新北市地政局：行政區總額與面積 ----------
const NTPC_LAND_NAME = '新北市土地筆數面積公告土地現值統計';
export const NTPC_LAND_URL = year => 'https://i.land.ntpc.gov.tw/file/landsar/' + encodeURIComponent('土地筆數面積公告土地現值統計') + `/${+year - 1911}` + encodeURIComponent(NTPC_LAND_NAME) + '.xls';
export const NTPC_LAND_FIRST = '2015';

// Two sheets with the districts across the top; 總計 is the first column. Rows are found by their labels: 總計, 都市土地 and 非都市土地, each with 面積（公頃）and 公告土地現值總額（千元）.
export function parseNtpcLand(buf, year) {
  const roc = +year - 1911, by = {};
  for (const s of readXls(buf)) {
    const grid = Array.from({ length: 40 }, (_, r) => Array.from({ length: 22 }, (_, c) => s.cell(r, c))), txt = r => grid[r].map(squash);
    const h = grid.findIndex((_, r) => txt(r)[0] === '行政區'); need(h > 0, `no 行政區 row on sheet ${s.name}`);
    need(grid.slice(0, h).some((_, r) => txt(r).some(t => t === `中華民國${roc}年`)), `sheet ${s.name} is not for ${roc}年`);
    const pick = {}; let part = null;
    for (let r = h + 1; r < 40; r++) {
      const t = txt(r);
      if (t[0]) part = { 總計: 'all', 都市土地: 'urban', 非都市土地: 'rural' }[t[0]] ?? null; else if (t[1] && t[1] !== '合計') part = null;
      if (part && t[2] === '面積') pick[part] = { area: r }; else if (part && t[2] === '公告土地現值總額') pick[part].value = r;
    }
    for (const k of ['all', 'urban', 'rural']) need(pick[k]?.area && pick[k].value, `${k} rows not found on sheet ${s.name}`);
    txt(h).forEach((n, c) => {
      const a = n === '總計' ? '新北市' : NTPC_DISTRICTS.includes(n) ? n : null; if (!a || c === 0) return;
      need(!by[a], `${a} appears twice`);
      by[a] = Object.fromEntries(Object.entries(pick).map(([k, p]) => { const v = grid[p.value][c] ?? 0, m = grid[p.area][c] ?? 0; need(typeof v === 'number' && typeof m === 'number' && v >= 0 && m >= 0, `${a} ${k} is not a number`); return [k, { value: v, area: m }]; }));
    });
  }
  need(by['新北市'] && Object.keys(by).length === 30, `${Object.keys(by).length}/30 columns`);
  const off = (a, b, tol) => Math.abs(a - b) > tol;
  for (const k of ['all', 'urban', 'rural']) for (const f of ['value', 'area']) {
    const t = sum(NTPC_DISTRICTS.map(a => by[a][k][f])); need(!off(t, by['新北市'][k][f], f === 'value' ? 30 : .01), `${year} ${k} ${f}: districts ${t} != city ${by['新北市'][k][f]}`);
  }
  for (const [a, v] of Object.entries(by)) for (const f of ['value', 'area']) need(!off(v.urban[f] + v.rural[f], v.all[f], f === 'value' ? 3 : .01), `${year} ${a} ${f}: 都市 + 非都市 != 總計`);
  return by;
}
// The source has 鶯歌區 2023 at 3.35 times the year before and back to normal in 2024, while its official change was 8.79%. The city total carries the same error, so neither is used.
const NTPC_LAND_BAD = { 2023: ['鶯歌區', '新北市'] };
// A jump like that in any other year stops the batch: averages move with the official change, which has stayed under 20% a year.
export function assertNoLandJump(prev, by, year) {
  const skip = [...(NTPC_LAND_BAD[year] || []), ...(NTPC_LAND_BAD[+year - 1] || [])];
  for (const [a, v] of Object.entries(by)) if (!skip.includes(a)) { const avg = x => (x.all || x).value / (x.all || x).area, r = avg(v) / avg(prev[a]); need(r > .7 && r < 1.4, `${year} ${a} average is ${r.toFixed(2)} times the year before`); }
}
const perM2 = x => Math.round(x.value * 1000 / (x.area * 10000)); // 千元、公頃 → 元/平方公尺
export const buildNtpcLandAvg = (year, by, { source_url, raw_sha256, published_at = null, fetched_at }) => finalize({ metric: 'ntpc_land_avg', source_id: 'ntpc-land', period: year, source_url, raw_sha256, published_at, fetched_at, quality: 'official',
  expect: { areas: 30 - (NTPC_LAND_BAD[year]?.length || 0) }, source_version: `ntpc-land-${year}-${raw_sha256.slice(0, 12)}`, raw_summary: `新北市地政局 ${+year - 1911}年土地筆數面積公告土地現值統計，公告土地現值總額 ÷ 土地面積，全部土地與都市土地${NTPC_LAND_BAD[year] ? `；${NTPC_LAND_BAD[year].join('、')}來源總額有誤，不收錄` : ''}`,
  rows: Object.entries(by).filter(([a]) => !NTPC_LAND_BAD[year]?.includes(a)).flatMap(([area, v]) => ['all', 'urban'].map(segment => ({ area, segment, value: perM2(v[segment]) }))) });

// ---------- 新北市地政局：行政區調幅 ----------
export const NTPC_LAND_CHANGE_URL = 'https://data.ntpc.gov.tw/api/datasets/10a4b448-c21e-4eec-aa7d-37eee1bbbe0e/csv/file';
// In 2024 and 2025 the file lists the districts in one order and the 現值 column in another (the one its own 2016-2022 rows use), so 泰山區's 18.12% stands next to 石碇區.
// Put back by position, every district agrees with the change of its average 公告土地現值 to within 0.2 point. The 公告地價 column is right (2024 matches the bureau's press release).
// `wrong` is 泰山區 as published; once the source corrects the file nothing is moved.
const VALUE_ORDER = ['板橋區','三重區','中和區','永和區','新莊區','新店區','樹林區','鶯歌區','三峽區','淡水區','汐止區','瑞芳區','土城區','蘆洲區','五股區','泰山區','林口區','深坑區','石碇區','坪林區','三芝區','石門區','八里區','平溪區','雙溪區','貢寮區','金山區','萬里區','烏來區'];
const MISPLACED = { 2024: { wrong: 2.29, right: 5.09 }, 2025: { wrong: 3.73, right: 18.12 } };
function putBack(year, v) {
  const m = MISPLACED[year]; if (!m || v['泰山區'] !== m.wrong) return v;
  const { 新北市: city, ...rows } = v, values = Object.values(rows), out = { 新北市: city, ...Object.fromEntries(VALUE_ORDER.map((a, i) => [a, values[i]])) };
  need(out['泰山區'] === m.right, `${year} 現值 column is in an unknown order`); return out;
}
// 公告地價 says 未調整 in the years without a new announcement.
export function parseNtpcLandChange(text) {
  const [head, ...lines] = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim()).map(l => l.split(',').map(c => c.trim().replace(/^"|"$/g, '')));
  need(head.join() === 'year_prsno,district,official_value_increase,official_price_increase', `unexpected columns ${head.join().slice(0, 80)}`);
  const out = { value: new Map(), price: new Map() }, num = (v, what) => { need(/^-?\d+(\.\d+)?$/.test(v), `${what} is "${v}"`); return +v; };
  for (const [roc, name, value, price] of lines) {
    const y = String(+roc + 1911), a = name === '全市' ? '新北市' : name; need(/^\d{3}$/.test(roc) && (a === '新北市' || NTPC_DISTRICTS.includes(a)), `unknown row ${roc} ${name}`);
    for (const [k, v] of [['value', value], ['price', price]]) {
      if (k === 'price' && v === '未調整') continue;
      if (!out[k].has(y)) out[k].set(y, {}); need(!(a in out[k].get(y)), `${y} ${a} appears twice`); out[k].get(y)[a] = num(v, `${y} ${a}`);
    }
  }
  for (const m of Object.values(out)) for (const [y, v] of m) need(Object.keys(v).length === 30, `${y} has ${Object.keys(v).length}/30 rows`);
  need(out.value.size, 'no years'); for (const [y, v] of out.value) out.value.set(y, putBack(y, v)); return out;
}

// ---------- 臺北市地政局：行政區總額與面積 ----------
export const TAIPEI_LAND_DATASET = 'https://data.gov.tw/api/v2/rest/dataset/132976'; // 每年一個檔，網址沒有規則，從這裡找
export function parseTaipeiLandList(json) {
  const out = new Map();
  for (const d of JSON.parse(json).result.distribution) { const m = String(d.resourceDescription).match(/本市(\d{3})年/), u = String(d.resourceDownloadUrl); if (m && u.startsWith('https://data.taipei/')) out.set(String(+m[1] + 1911), u); }
  need(out.size, 'no yearly files listed'); return out;
}
// Files up to 2025 are in Big5, later ones in UTF-8.
const decode = buf => { try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('big5').decode(buf); } };
export function parseTaipeiLand(buf, year) {
  const [head, ...lines] = decode(buf).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim()).map(l => l.split(',').map(c => c.trim()));
  const at = n => { const i = head.indexOf(n); need(i >= 0, `${year} column ${n} not found`); return i; }, col = { area: at('面積總計_公頃'), value: at('公告土地現值總額總計_千元') };
  const parts = Object.fromEntries([['area', '面積_公頃'], ['value', '公告土地現值總額_千元']].map(([k, n]) => [k, ['公有', '私有', '公私共有'].map(p => at('都市土地' + p + n))])), by = {};
  for (const r of lines) {
    const a = TAIPEI_DISTRICTS.find(d => r[0] === d); if (!a) { need(/計/.test(r[0]), `${year} unknown row ${r[0]}`); continue; }
    need(!by[a], `${year} ${a} appears twice`); by[a] = {};
    for (const k of ['area', 'value']) { const v = +r[col[k]], t = sum(parts[k].map(i => +r[i])); need(r[col[k]] !== '' && v > 0 && Math.abs(v - t) <= (k === 'value' ? 3 : .05), `${year} ${a} ${k}: 公有、私有、共有加總 ${t} != ${v}`); by[a][k] = v; }
  }
  need(Object.keys(by).length === 12, `${year} has ${Object.keys(by).length}/12 districts`);
  by['台北市'] = Object.fromEntries(['area', 'value'].map(k => [k, sum(TAIPEI_DISTRICTS.map(a => by[a][k]))]));
  return by;
}
export const buildTaipeiLandAvg = (year, by, { source_url, raw_sha256, fetched_at }) => finalize({ metric: 'taipei_land_avg', source_id: 'taipei-land', period: year, source_url, raw_sha256, fetched_at, quality: 'official',
  expect: { areas: 13 }, source_version: `taipei-land-${year}-${raw_sha256.slice(0, 12)}`, raw_summary: `臺北市地政局 ${+year - 1911}年土地筆數面積及公告土地現值統計，公告土地現值總額 ÷ 土地面積；全市由 12 區加總`,
  rows: Object.entries(by).map(([area, v]) => ({ area, segment: 'urban', value: perM2(v) })) });

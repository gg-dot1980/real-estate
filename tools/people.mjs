// 人口、家戶與遷徙：內政部戶政司「村里戶數、單一年齡人口」與「遷入遷出統計表」（開放資料，每月一檔），加總成雙北 41 區。
// 每一期都和內政部統計處另外公布的全市數字核對，兩邊不同就不收。
// Parsers are pure (text in, batches out); fetching lives in fetch-sources.mjs.
import { NTPC_DISTRICTS, TAIPEI_DISTRICTS, AGES, MOVES } from '../src/registry.js';
import { finalize, ParseError } from './sources.mjs';

const need = (c, msg) => { if (!c) throw new ParseError(msg); };
const roc = (y, m) => `${+y + 1911}-${String(m).padStart(2, '0')}`;
const rocYm = p => `${+p.slice(0, 4) - 1911}${p.slice(5)}`;
const CITY = { 臺北市: ['台北市', TAIPEI_DISTRICTS], 新北市: ['新北市', NTPC_DISTRICTS] };

export const PEOPLE_FIRST = '2015-01', MOVES_FIRST = '2018-01';
export const PEOPLE_SETS = [77132, 32973], MOVES_SETS = [77144]; // 32973 是 2015～2017 年的舊版欄名
export const DATASET_API = id => `https://data.gov.tw/api/v2/rest/dataset/${id}`;
export const DATASET_PAGE = id => `https://data.gov.tw/dataset/${id}`;

// Resource list of one dataset -> Map(period -> download URL). Entries without a month (the running "latest" file) are skipped.
export function parseDataset(json) {
  const out = new Map();
  for (const r of JSON.parse(json)?.result?.distribution || []) {
    const m = String(r.resourceDescription).match(/^(\d{3})年?-?(0[1-9]|1[0-2]|[1-9](?=月))/), url = String(r.resourceDownloadUrl);
    if (!m || !/^https:\/\/opdadm\.moi\.gov\.tw\//.test(url)) continue;
    const p = roc(m[1], m[2]); need(!out.has(p) || out.get(p) === url, `people: ${p} listed twice`); out.set(p, url);
  }
  need(out.size, 'people: no monthly file in the dataset');
  return out;
}

// Splits a village file into rows of the two cities, with a column finder. No field in these files is quoted.
function villages(text, ym) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/), head = lines[0].split(',');
  const col = (...names) => { const i = head.findIndex(h => names.includes(h)); need(i >= 0, `people: column ${names[0]} not found`); return i; };
  const iPeriod = col('統計年月', 'statistic_yyymm'), iArea = col('區域別', 'site_id'), rows = [];
  for (const l of lines.slice(1)) {
    const c = l.split(','), m = String(c[iArea]).match(/^(臺北市|新北市)(.+區)$/); if (!m) continue;
    need(c[iPeriod] === rocYm(ym), `people: row for ${c[iPeriod]}, not ${rocYm(ym)}`);
    need(c.length === head.length && CITY[m[1]][1].includes(m[2]), `people: unexpected row ${l.slice(0, 40)}`);
    rows.push({ area: m[2], n: i => { need(/^\d+$/.test(c[i]), `people: bad value in ${c[iArea]}`); return +c[i]; } });
  }
  need(new Set(rows.map(r => r.area)).size === 41, `people: ${new Set(rows.map(r => r.area)).size} districts instead of 41`);
  return { head, col, rows };
}
const add = (into, area, values) => { const t = into[area] ||= {}; for (const [k, v] of Object.entries(values)) t[k] = (t[k] || 0) + v; };

// -> { 區: { households, young, work, old } }
export function parsePeople(text, ym) {
  const { head, col, rows } = villages(text, ym), out = {};
  const house = col('戶數', 'household_no'), total = col('人口數', 'people_total');
  const ages = head.map((h, i) => [i, h.match(/^(\d+)歲(?:以上)?-[男女]$/) || h.match(/^people_age_(\d+)(?:up)?_[mf]$/)]).filter(x => x[1]).map(([i, m]) => [i, +m[1] < 15 ? 'young' : +m[1] < 65 ? 'work' : 'old']);
  need(ages.length === 202, `people: ${ages.length} age columns instead of 202`);
  for (const r of rows) {
    const v = { households: r.n(house), young: 0, work: 0, old: 0 };
    for (const [i, k] of ages) v[k] += r.n(i);
    need(v.young + v.work + v.old === r.n(total), `people: ages do not add up in a village of ${r.area}`);
    add(out, r.area, v);
  }
  return out;
}
// -> { 區: { in, out } }。同一區內搬家（住址變更）不算。
export function parseMoves(text, ym) {
  const { col, rows } = villages(text, ym), out = {}, c = ['入', '出'].map(k => ['男', '女'].map(s => col(`遷${k}人數_合計_${s}`)));
  for (const r of rows) add(out, r.area, { in: r.n(c[0][0]) + r.n(c[0][1]), out: r.n(c[1][0]) + r.n(c[1][1]) });
  return out;
}

// ---------- 內政部統計處的全市數字，只用來核對 ----------
const stat = (funid, fields) => (from, to) => `https://statis.moi.gov.tw/micst/webMain.aspx?sys=220&kind=21&type=1&funid=${funid}&cycle=1&outmode=12&utf=1&compmode=0&outkind=3&fldspc=0,${fields},&codspc0=0,2,3,2,&ym=${rocYm(from)}&ymt=${rocYm(to)}`;
export const CHECKS = {
  households: { url: stat('c0110101', 14), columns: { '戶數(戶)': 'households' } },
  ages: { url: stat('c0110201', 30), columns: { '幼年人口(0-14歲)': 'young', '工作年齡人口(15-64歲)': 'work', '老年人口(65歲以上)': 'old' } },
  moves: { url: stat('c0130101', 14), columns: { 遷入人數: 'in', 遷出人數: 'out' } },
};
export function parseCheck(text, kind) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim()), head = (lines[0] || '').split(/,(?=")/).map(h => h.replace(/"/g, ''));
  const at = Object.entries(CHECKS[kind].columns).map(([h, k]) => { const i = head.indexOf(h); need(i > 0, `people-check: column ${h} not found`); return [i, k]; }), out = new Map();
  for (const l of lines.slice(1)) {
    const m = l.match(/^"(\d{2,3})年\s*(\d{1,2})月\s*\/\s*([^"]+?)\s*",(.*)$/), city = m && CITY[m[3]]?.[0]; if (!city) continue;
    const v = m[4].split(','), p = roc(m[1], m[2]);
    if (!out.has(p)) out.set(p, {});
    out.get(p)[city] = Object.fromEntries(at.map(([i, k]) => { need(/^\d+$/.test(v[i - 1]), `people-check: bad ${k} for ${p} ${city}`); return [k, +v[i - 1]]; }));
  }
  return out;
}
export function assertCity(byDistrict, official, ym) {
  for (const [city, list] of Object.values(CITY)) {
    need(official?.[city], `people: no city figure for ${ym} ${city}`);
    for (const [k, v] of Object.entries(official[city])) { const got = list.reduce((s, a) => s + byDistrict[a][k], 0); need(got === v, `people: ${ym} ${city} ${k} districts ${got} != city ${v}`); }
  }
}

const AREAS = [...TAIPEI_DISTRICTS, ...NTPC_DISTRICTS];
function batch(metric, period, set, segments, values, { file, ...meta }, what) {
  const rows = AREAS.flatMap(area => segments.map(s => ({ area, ...(s === 'households' ? {} : { segment: s }), value: values[area][s] })));
  return finalize({ metric, source_id: 'moi-ris', period, source_url: DATASET_PAGE(set), quality: 'official', ...meta, expect: { areas: 41, total: rows.reduce((s, r) => s + r.value, 0) }, raw_summary: `內政部戶政司 ${what}，村里加總成 41 區，全市合計與內政部統計處相同（${file}）`, rows });
}
export const buildPeopleBatches = (period, values, set, meta) => [batch('households', period, set, ['households'], values, meta, '村里戶數'), batch('population', period, set, AGES, values, meta, '單一年齡人口')];
export const buildMovesBatch = (period, values, set, meta) => batch('population_moves', period, set, MOVES, values, meta, '遷入遷出統計表');

// 營造工程物價指數（營造成本）：臺北市、新北市主計處與主計總處，每月。三者都是 110 年（2021）＝100，基準相同，可以直接比較。
// Parsers are pure (text in, Map out); costPass at the end does the fetching.
import { COST_SEGMENTS, METRICS } from '../src/registry.js';
import { ParseError, finalize, sha256, addMonths, expectedAt } from './sources.mjs';

const need = (c, msg) => { if (!c) throw new ParseError(msg); };
const NUM = /^\d+(\.\d+)?$/, order = p => +p.slice(0, 4) * 12 + +p.slice(5);
export const COST_BASE = 2021;
export const COST_API = id => `https://data.gov.tw/api/v2/rest/dataset/${id}`;
export const costPage = id => `https://data.gov.tw/dataset/${id}`;

// Every segment of a parsed file: months without a hole, 2021 averages 100, and each value agrees with the yearly growth printed beside it.
// values: Map(period → { segment: [value, printed growth or null] }).
export function checked(tag, values, first) {
  const ps = [...values.keys()].sort(), out = new Map();
  need(ps.length && ps[0] === first, `${tag}: starts at ${ps[0]}, not ${first}`);
  ps.forEach((p, i) => need(!i || order(p) === order(ps[i - 1]) + 1, `${tag}: ${p} follows ${ps[i - 1]}`));
  const segments = Object.keys(values.get(ps.at(-1))), started = new Set();
  for (const p of ps) {
    const v = values.get(p), ago = values.get(addMonths(p, -12)), row = {};
    for (const s of started) need(v[s], `${tag}: ${p} has no ${s}`);
    for (const [s, [x, g]] of Object.entries(v)) {
      started.add(s); row[s] = x;
      if (g != null && ago?.[s]) need(Math.abs((x / ago[s][0] - 1) * 100 - g) < .02 + 2 / ago[s][0], `${tag}: ${p} ${s} does not match its yearly growth`);
    }
    out.set(p, row);
  }
  // The page states 110年=100. A new base year restates everything, so stop until a person updates the base and the page text.
  for (const s of segments) {
    const y = ps.filter(p => p.startsWith(String(COST_BASE))).map(p => out.get(p)[s]), m = y.reduce((a, b) => a + b, 0) / y.length;
    need(y.length === 12 && Math.abs(m - 100) < .05, `${tag}: ${s} averages ${m.toFixed(2)} in ${COST_BASE}, base may have changed`);
  }
  return out;
}

// ---------- 全國：主計總處 XML，1991 年起 ----------
export const NATIONAL_FIRST = '1991-01';
const NATIONAL_ITEMS = { 營造工程總指數: '總指數', '一.營造工程_材料類': '材料類', '二.營造工程_勞務類': '勞務類', 建築工程總指數: '建築工程' };
export function parseNationalCost(xml) {
  const cells = new Map();
  for (const [, o] of String(xml).matchAll(/<Obs>([\s\S]*?)<\/Obs>/g)) {
    const [item, time, freq, type, value] = ['Item', 'TIME_PERIOD', 'FREQ', 'TYPE', 'Item_VALUE'].map(k => o.match(new RegExp(`<${k}>([^<]*)</${k}>`))?.[1].trim());
    const m = item?.match(/^(.*?)\(指數基期：民國(\d+)年=100\)$/), t = time?.match(/^(\d{4})M(0[1-9]|1[0-2])$/);
    need(m && t && freq === 'M' && value !== undefined, 'national cost: unexpected record ' + o.trim().slice(0, 80));
    need(+m[2] + 1911 === COST_BASE, `national cost: base is ${m[2]}年`);
    const s = NATIONAL_ITEMS[m[1]] || m[1].replace(/^\([一二三四五六七八九十]+\)/, ''); if (!METRICS.national_construction_cost.segments.includes(s)) continue;
    const p = `${t[1]}-${t[2]}`, k = type === '原始值' ? 0 : type === '年增率(%)' ? 1 : -1, row = cells.get(p) || cells.set(p, {}).get(p), c = row[s] ||= [undefined, undefined];
    need(k >= 0 && c[k] === undefined, `national cost: repeated or unknown ${type} for ${s} ${p}`);
    need(k ? value === '' || /^-?\d+(\.\d+)?$/.test(value) : NUM.test(value), `national cost: bad ${type} for ${s} ${p}`);
    c[k] = value === '' ? null : +value;
  }
  const out = checked('national cost', cells, NATIONAL_FIRST);
  need(Object.keys([...out.values()][0]).length === METRICS.national_construction_cost.segments.length, 'national cost: items missing');
  return out;
}

// ---------- 新北市：主計處 CSV，只有總指數，2013 年起 ----------
export const NTPC_COST_FIRST = '2013-01';
export function parseNtpcCost(text) {
  const [head, ...rows] = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim()).map(l => l.split(',').map(c => c.replace(/^"|"$/g, '').trim())), out = new Map();
  need(head?.join() === 'field1,item value2,item value3', 'ntpc cost: unexpected columns ' + String(head).slice(0, 80)); // 年月、總指數原始值、年增率
  for (const r of rows) {
    const m = r[0].match(/^(\d{2,3})年(\d{1,2})月$/); need(m && r.length === 3 && NUM.test(r[1]) && /^(\.\.\.|-?\d+(\.\d+)?)$/.test(r[2]), 'ntpc cost: bad row ' + r.join().slice(0, 60));
    const p = `${+m[1] + 1911}-${m[2].padStart(2, '0')}`; need(!out.has(p), 'ntpc cost: repeated ' + p);
    out.set(p, { 總指數: [+r[1], r[2] === '...' ? null : +r[2]] });
  }
  return checked('ntpc cost', out, NTPC_COST_FIRST);
}

// ---------- 臺北市：主計處 CSV。總指數銜接表 1981 年起，基本分類 2003 年起 ----------
export const TAIPEI_COST_FIRST = '1981-01', TAIPEI_CLASS_FIRST = '2003-01';
const TAIPEI_NAMES = { 油漆塗料類: '油漆塗裝類', 雜項材料類: '雜項類' }; // 全國用的名稱
const taipeiRows = (text, head) => {
  const [h, ...rows] = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim()).map(l => l.split(',').map(c => c.replace(/^"|"$/g, '').trim()));
  need(h?.join() === head, 'taipei cost: unexpected columns ' + String(h).slice(0, 80));
  return rows.map(r => {
    const m = r[0].match(/^(\d{2,3})年(?: *(\d{1,2})月)?$/), [value, growth, code] = r.slice(-3);
    need(m && r.length === h.length && code === '63000' && NUM.test(value) && /^-?\d+(\.\d+)?$/.test(growth), 'taipei cost: bad row ' + r.join().slice(0, 60));
    return { year: String(+m[1] + 1911), period: m[2] && `${+m[1] + 1911}-${m[2].padStart(2, '0')}`, name: r[1], value: +value, growth: +growth };
  });
};
export function parseTaipeiCost(totals, classes) {
  const all = new Map(), parts = new Map(), years = new Map();
  for (const r of taipeiRows(totals, '統計期,原始值[統計數值],年增率[%],縣市別代碼')) { // 每年另有一列年平均，用來核對
    const [map, key, v] = r.period ? [all, r.period, { 總指數: [r.value, r.growth] }] : [years, r.year, r.value];
    need(!map.has(key), 'taipei cost: repeated ' + key); map.set(key, v);
  }
  for (const r of taipeiRows(classes, '統計期,基本分類,原始值[統計數值],年增率[%],縣市別代碼')) {
    const s = TAIPEI_NAMES[r.name] || r.name, row = parts.get(r.period) || parts.set(r.period, {}).get(r.period);
    need(r.period && COST_SEGMENTS.includes(s) && !row[s], `taipei cost: unknown or repeated ${r.name} ${r.period}`); row[s] = [r.value, r.growth];
  }
  const out = checked('taipei cost', all, TAIPEI_COST_FIRST), detail = checked('taipei cost classes', parts, TAIPEI_CLASS_FIRST);
  for (const [y, v] of years) { const m = [...out].filter(([p]) => p.startsWith(y)).map(x => x[1]['總指數']); need(m.length < 12 || Math.abs(m.reduce((a, b) => a + b, 0) / 12 - v) < .02, `taipei cost: ${y} months do not average to the year`); }
  need([...out.keys()].at(-1) === [...detail.keys()].at(-1), 'taipei cost: the two files end at different months');
  for (const [p, v] of detail) {
    need(Object.keys(v).length === COST_SEGMENTS.length && v['總指數'] === out.get(p)['總指數'], `taipei cost: ${p} classes missing or total differs between the files`);
    out.set(p, v);
  }
  return out;
}

// ---------- 擷取 ----------
export function findCostFile(json, host) {
  const urls = (JSON.parse(json).result?.distribution || []).map(d => d.resourceDownloadUrl).filter(u => { try { return new URL(u).host === host; } catch { return false; } });
  need(urls.length === 1, `cost dataset: ${urls.length} files on ${host}`); return urls[0];
}
export const COST_SOURCES = {
  taipei: { metric: 'taipei_construction_cost', name: '台北營造成本', org: '臺北市政府主計處 臺北市營造工程物價指數', area: '台北市', sets: [133203, 133212], host: 'tsis.dbas.gov.taipei', parse: t => parseTaipeiCost(...t) },
  national: { metric: 'national_construction_cost', name: '全國營造成本', org: '行政院主計總處 營造工程物價指數', area: '全國', sets: [8246], host: 'ws.dgbas.gov.tw', parse: ([t]) => parseNationalCost(t) },
  ntpc: { metric: 'ntpc_construction_cost', name: '新北營造成本', org: '新北市政府主計處 新北市營造工程物價指數', area: '新北市', sets: [125690], host: 'data.ntpc.gov.tw', parse: ([t]) => parseNtpcCost(t) },
};
export function buildCostBatches(s, values, files, fetched_at) {
  const raw_sha256 = files.length === 1 ? files[0].sha : sha256(files.map(f => f.sha).join('\n')), segments = METRICS[s.metric].segments;
  return [...values].map(([period, v]) => finalize({ metric: s.metric, source_id: METRICS[s.metric].source, period, source_url: costPage(s.sets[0]), quality: 'official', fetched_at, published_at: null, raw_sha256,
    raw_summary: `${s.org}（110年=100），資料集 ${s.sets.join('、')}`, rows: segments.filter(x => v[x] != null).map(segment => ({ area: s.area, segment, value: v[segment] })) }));
}
// Any month can be restated, so the whole file is compared with the site and only months that differ are sent; with --since every month from there is sent.
// source and have: another index file with the same rules (rentindex.mjs) and what the site has of it.
export async function costPass({ city, get, since, now, enabled, current, source: s = COST_SOURCES[city], have = current?.costs?.[city] }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, note = 'expected_at 為估計（次月中旬前）', source_id = METRICS[s.metric].source;
  if (!enabled) { out.notes.push(`站台尚未提供 ${s.metric} 指標，${s.name}略過`); return out; }
  try {
    const read = async url => { const r = await get(url); if (r.status !== 200) throw new Error(`${url.slice(0, 120)}: ${r.error || 'HTTP ' + r.status}`); return r.buf; };
    const files = []; for (const id of s.sets) { const buf = await read(findCostFile((await read(COST_API(id))).toString('utf8'), s.host)); files.push({ text: buf.toString('utf8'), sha: sha256(buf) }); }
    const all = buildCostBatches(s, s.parse(files.map(f => f.text)), files, new Date(now).toISOString().replace(/\.\d+Z$/, 'Z')), last = all.at(-1).period, next = addMonths(last, 1);
    const bs = all.filter(b => since ? b.period >= since : b.rows.some(r => have?.values[r.segment]?.[have.periods.indexOf(b.period)] !== r.value));
    for (const period of [last, next]) out.releases.push({ source_id, metric: s.metric, period, expected_at: expectedAt(source_id, period), note });
    if (new Date(expectedAt(source_id, next)) <= new Date(now)) out.checks.push({ metric: s.metric, area: '_batch', period: next, status: 'missing', reason: 'not_published' });
    out.batches.push(...bs); out.notes.push(`${s.name}到 ${last}，送出 ${bs.length} 期`);
  } catch (e) {
    out.checks.push({ metric: s.metric, area: '_batch', period: have ? addMonths(have.periods.at(-1), 1) : addMonths(new Date(now).toISOString().slice(0, 7), -1), status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message.slice(0, 200) });
    out.notes.push(`${s.name}失敗：${e.message}`);
  }
  return out;
}

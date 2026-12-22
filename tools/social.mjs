// 社會住宅來源：台北市都發局戰情中心、新北市城鄉局推動統計表、國家住都中心（中央興辦）的案件清單。都是現況，沒有歷史檔，所以每月存一次。
// Parsers are pure; fetching lives in fetch-sources.mjs. units: 戶數，未定的是 0。
import { finalize, ParseError } from './sources.mjs';
import { TAIPEI_DISTRICTS, NTPC_DISTRICTS, METRICS } from '../src/registry.js';

export const SOCIAL_TAIPEI = 'https://hms.udd.gov.taipei/api/inventory', SOCIAL_TAIPEI_COUNT = SOCIAL_TAIPEI + '/count';
export const SOCIAL_NTPC = 'https://www.planning.ntpc.gov.tw/home.jsp?id=f8ee73f4c438b4d4', SOCIAL_CENTRAL = 'https://sh.hurc.org.tw/';
const need = (c, msg) => { if (!c) throw new ParseError(msg); };
const TAIPEI_STATUS = { 已完工: 'done', 施工中及待開工: 'building', 規劃中: 'planned', 都更聯開分回: 'shared' };

// 都更聯開分回只有全市兩筆合計（來源的行政區欄是占位），記在台北市。台北市名下在新北市的一筆（捷運聯開宅退租空戶）不計。
export function parseSocialTaipei(list, counts) {
  need(Array.isArray(list) && list.length && Array.isArray(counts), 'social taipei: unexpected reply');
  const sum = {};
  const cases = list.map(x => {
    const stage = TAIPEI_STATUS[x.status], units = x.stockHouseholds ?? 0; need(stage, `social taipei: unknown status ${x.status}`); need(Number.isInteger(units) && units >= 0, `social taipei: bad units in ${x.name}`);
    sum[x.status] = (sum[x.status] || 0) + units;
    return { city: x.city, area: stage === 'shared' ? '台北市' : x.district, name: String(x.name).trim(), stage, units };
  });
  for (const c of counts) need(sum[c.name] === c.count, `social taipei: ${c.name} ${sum[c.name]} != ${c.count}`);
  need(counts.length === Object.keys(sum).length, 'social taipei: status list changed');
  const mine = cases.filter(c => c.city === '臺北市'); for (const c of mine) need(c.area === '台北市' || TAIPEI_DISTRICTS.includes(c.area), `social taipei: unknown district ${c.area}`);
  return mine.map(({ city, ...c }) => c);
}

// 行政區取自案名開頭；跨區合計或看不出行政區的（多元取得、104 年前已完工、重劃區）記在新北市。
const NAMED = { 浮洲: '板橋區' };
export function parseSocialNtpc(html) {
  const h = String(html).replace(/<!--[\s\S]*?-->/g, ''), cases = [], text = s => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  for (const [title, stage] of [['已完工營運中', 'done'], ['興建中', 'building'], ['規劃中', 'planned']]) {
    const table = h.match(new RegExp(`<table[^>]*summary="${title}[^>]*>([\\s\\S]*?)</table>`))?.[1]; need(table, `social new taipei: table ${title} not found`);
    for (const [, tr] of table.replace(/<thead[\s\S]*?<\/thead>/, '').matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
      const td = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => text(m[1])); if (!td.length) continue;
      const [name, n] = td.slice(-2), units = /^[\d,]+/.test(n || '') ? +n.match(/^[\d,]+/)[0].replace(/,/g, '') : stage === 'planned' && n === '規劃中' ? 0 : null;
      need(name && units != null, `social new taipei: cannot read "${td.join(' | ').slice(0, 60)}"`);
      const area = NTPC_DISTRICTS.find(d => name.startsWith(d.slice(0, 2))) || NAMED[name.slice(0, 2)] || '新北市';
      cases.push({ area, name, stage, units, note: n.replace(/^[\d,]+\s*/, '') });
    }
  }
  // 「新泰塭仔圳重劃區 1180（含塭仔圳一期）」：一期另列在興建中，扣掉以免重複。
  for (const c of cases) if (/含塭仔圳一期/.test(c.note)) { const one = cases.filter(x => x !== c && /塭仔圳/.test(x.name)); need(one.length === 1 && one[0].units <= c.units, 'social new taipei: 塭仔圳 first phase not found'); c.units -= one[0].units; }
  const day = h.match(/更新日期：(\d{4}-\d{2}-\d{2})/)?.[1]; need(day && cases.some(c => c.stage === 'done'), 'social new taipei: no update date');
  return { published_at: day, cases: cases.map(({ note, ...c }) => c) };
}

// Next.js 頁面把資料放在 __next_f；每頁都帶全國案件目錄，案件頁再帶該案細節。
export function readCentralState(html) {
  const s = [...String(html).matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)].map(m => JSON.parse(m[1])).join(''), at = s.indexOf('{"state":{'); need(at >= 0, 'social central: page data not found');
  let depth = 0, quoted = false, i = at;
  for (; i < s.length; i++) { const c = s[i]; if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false; } else if (c === '"') quoted = true; else if (c === '{') depth++; else if (c === '}' && !--depth) break; }
  return JSON.parse(s.slice(at, i + 1)).state;
}
export function centralList(html) {
  const cities = readCentralState(html).cities?.result || [], out = cities.filter(c => ['臺北市', '新北市'].includes(c.name)).flatMap(c => c.house.map(h => ({ id: h.PK, area: h.district, name: h.name.replace(/\u200b/g, '') })));
  need(cities.length > 10 && out.length > 10, 'social central: case list too short');
  for (const c of out) { need(/^[AF]-\d{3}-\d{3}$/.test(c.id), `social central: bad id ${c.id}`); need([...TAIPEI_DISTRICTS, ...NTPC_DISTRICTS].includes(c.area), `social central: unknown district ${c.area}`); }
  return out;
}
export const centralUrl = id => `${SOCIAL_CENTRAL}${id[0]}/${id}`;
// 依實際日期分階段：有竣工日為完工；已決標或開工為興建中（含待開工）；其餘為規劃中。
export function parseCentralCase(html, item) {
  const h = readCentralState(html).housingsComplex?.result, g = h?.general; need(h?.PK === item.id && g, `social central: ${item.id} has no details`);
  const units = +(g.household ?? 0); need(Number.isInteger(units) && units >= 0, `social central: bad units in ${item.id}`);
  return { area: item.area, name: item.name, units, stage: g.completionDate_actual ? 'done' : g.commencementDate_actual || g.contractDate_actual ? 'building' : 'planned' };
}

// One batch per source and month; every area and stage is listed (the lists are complete, so none is a real zero). sample is the number of cases.
export function buildSocialBatch(metric, cases, { period, source_url, fetched_at, published_at }) {
  const { source, areas, segments } = METRICS[metric];
  return finalize({ metric, source_id: source, period, source_url, quality: 'official', fetched_at, published_at, expect: { areas: areas.length, total: cases.reduce((a, c) => a + c.units, 0) },
    raw_summary: `社會住宅案件清單 ${cases.length} 筆，依行政區與進度彙總戶數；樣本數為筆數，戶數未定的案子以 0 戶計`,
    rows: areas.flatMap(area => segments.map(segment => { const v = cases.filter(c => c.area === area && c.stage === segment); return { area, segment, value: v.reduce((a, c) => a + c.units, 0), sample: v.length }; })) });
}

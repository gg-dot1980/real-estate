// 九縣市各房型月租的歷年走勢，寫進 dist/data/<分區>/rents.json 的 kinds（最新一期）、kindYears（2024Q3 起每一期）和 kindEst（租約太少時的推估）。
//   node tools/rentkind-years.mjs [下載檔暫存資料夾]     需連線 plvr.land.moi.gov.tw，約 3 分鐘；有暫存資料夾就不重複下載
// 每期和市場總覽的租金一樣，合併當季和前三季的租約。分類與排除規則同 rentkinds.mjs。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RENT_KINDS } from '../src/registry.js';
import { unzipText } from './fetch-sources.mjs';
import { LVR_CURRENT, LVR_HISTORY, LVR_LIST, LVR_SEASON, RENT4_FIRST, assertContiguous, lastFullQuarter, newest, nextQuarter, parseLvrHistory, parseLvrRange, parseRentRange, quarterOf, seasonsBetween, windowStart } from './lvr.mjs';
import { cell, parseRentKinds } from './rentkinds.mjs';
import { backtest, kindEstimates } from './rentkind-est.mjs';
import { addMonths } from './sources.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), json = f => JSON.parse(readFileSync(join(root, f), 'utf8'));
const LETTER = { a: 'taipei', f: 'newtaipei', c: 'keelung', h: 'taoyuan', o: 'hsinchu', j: 'hsinchucounty', b: 'taichung', d: 'tainan', e: 'kaohsiung' };
const REGIONS = json('web/regions.json'), CITY = json('web/cities.json');
export const UNKNOWN = '不明';
export const shown = (key, area) => key === 'keelung' && area !== CITY[key].name ? '基隆' + area : area; // 基隆的區名和台北重複，網站上加「基隆」

// 檔名代號 → [縣市, 行政區]，行政區取自地圖。
export function lvrCities() {
  return Object.fromEntries(Object.entries(LETTER).map(([l, key]) => {
    const r = REGIONS.find(x => x.cities.includes(key)), c = r.cities.indexOf(key), names = json(`web/geo/${r.key}.json`).filter(g => g.c === c).map(g => g.n.replace(/^基隆(?=.+區$)/, ''));
    return [l, [CITY[key].name, key === 'hsinchu' ? [...names, UNKNOWN] : names]];
  }));
}

// 新竹市的檔只寫「新竹市」，沒有行政區，用路名判斷；路名跨區或對不到的只算進全市。
// tools/hsinchu-roads.json 由內政部「全國路名資料」整理，跨行政區的路名是空字串。
const HSINCHU = ['東區', '北區', '香山區'];
export function hsinchuArea(address, roads, names = Object.keys(roads).sort((a, b) => b.length - a.length)) {
  const a = address.normalize('NFKC').replace(/\s/g, '').replace(/^(新竹市)+/, ''), rest = a.replace(/^.{1,3}里(\d+鄰)?/, '');
  return HSINCHU.find(d => a.startsWith(d)) || roads[names.find(n => a.startsWith(n)) ?? names.find(n => rest.startsWith(n))] || UNKNOWN;
}
// land 是同一包的土地檔（編號、土地位置）。給了 land 和 sections，路名判斷不出來時再看地段。
export function hsinchuDistricts(text, roads, land, sections = {}) {
  const names = Object.keys(roads).sort((a, b) => b.length - a.length), own = new Map(), bare = t => t.replace(/[\d０-９].*$/, '').trim();
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/), head = lines[0].split(','), at = head.findIndex(h => h.includes('門牌')), id = head.indexOf('編號');
  if (land) for (const l of land.split(/\r?\n/).slice(2)) { const [k, place] = l.split(','), d = place && sections[bare(place)]; if (d) own.set(k, (own.get(k) || new Set()).add(d)); }
  return lines.map((line, i) => {
    if (i < 2 || !line) return line;
    const v = line.split(','); if (HSINCHU.includes(v[0])) return line;
    v[0] = hsinchuArea(v[at], roads, names); const by = own.get(v[id]); if (v[0] === UNKNOWN && by?.size === 1) v[0] = [...by][0]; return v.join(',');
  }).join('\n');
}

// 預售備查建案清冊：先看路名，再看基地的地段（tools/hsinchu-sections.json，由實價登錄同時寫了路名和地段的案件整理），最後看文字裡有沒有寫行政區。
export function hsinchuCases(text, roads, sections) {
  return String(text).split('\n').map(line => {
    if (!line.startsWith('新竹市,')) return line;
    const road = hsinchuArea(line.split(',')[2] || '', roads), own = new Set([...line.matchAll(/([^,;、\d\s]{2,4}段(?:.小段)?)\s*[\d０-９]/g)].map(m => sections[m[1]]).filter(Boolean));
    return (road !== UNKNOWN ? road : own.size === 1 ? [...own][0] : line.match(/東區|北區|香山區/)?.[0] || UNKNOWN) + line.slice(3);
  }).join('\n');
}

// 租約 → { [縣市或行政區]: { [房型]: { n, lo, mid, hi } } }，陣列對應 periods。不到 10 筆只有 n。
export function kindYears(leases, periods) {
  const used = newest(leases), at = new Map(), areas = {};
  for (const d of used) for (const a of d.area === UNKNOWN ? [d.city] : [d.city, d.area]) { const k = [d.city, a, d.kind].join('|'); (at.get(k) || at.set(k, []).get(k)).push(d); }
  const windows = periods.map(p => [quarterOf(windowStart(p)), p]), out = {}, latest = {};
  for (const [k, list] of at) {
    const [city, area, kind] = k.split('|'), cells = windows.map(([from, to]) => { const l = list.filter(d => d.q >= from && d.q <= to); return l.length ? cell(l) : [0]; });
    if (cells.every(c => !c[0])) continue;
    ((out[city] ||= {})[area] ||= {})[kind] = { n: cells.map(c => c[0]), lo: cells.map(c => c[1] ?? null), mid: cells.map(c => c[2] ?? null), hi: cells.map(c => c[3] ?? null) };
    if (cells.at(-1)[0]) ((latest[city] ||= {})[area] ||= {})[kind] = cells.at(-1);
  }
  return { years: out, latest };
}

// 各區中古屋單價是全市的幾倍，近 24 個月，依件數加權。不到 5 件不算。取自隨版的 prices.json。
function priceLevels(areas) {
  return Object.fromEntries(areas.map(([city, list, key]) => {
    const d = json(`dist/data/${REGIONS.find(r => r.cities.includes(key)).key}/prices.json`);
    const mean = a => { const x = d.areas[a]?.existing; let sum = 0, n = 0; for (let i = Math.max(0, d.periods.length - 24); x && i < d.periods.length; i++) if (x.u[i] != null && x.un[i]) { sum += x.u[i] * x.un[i]; n += x.un[i]; } return n >= 5 ? sum / n : null; }, whole = mean(city);
    return [city, Object.fromEntries(list.map(a => [a, mean(shown(key, a))]).filter(([, v]) => v && whole).map(([a, v]) => [a, v / whole]))];
  }));
}

async function main(dir) {
  if (dir) mkdirSync(dir, { recursive: true });
  const get = async (url, name) => {
    const file = dir && join(dir, name); if (file && existsSync(file)) return readFileSync(file);
    for (let i = 0; ; i++) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(180e3) }), buf = Buffer.from(await r.arrayBuffer());
        if (r.status !== 200 || (name.endsWith('.zip') && buf.subarray(0, 2).toString('latin1') !== 'PK')) throw new Error(`${name}: HTTP ${r.status}`);
        if (file) writeFileSync(file, buf); return buf;
      } catch (e) { if (i === 3) throw e; await new Promise(ok => setTimeout(ok, 2000 * 2 ** i)); }
    }
  };
  const cities = lvrCities(), roads = json('tools/hsinchu-roads.json'), files = Object.keys(cities).map(l => `${l}_lvr_land_c.csv`), sales = [], rents = [], leases = [];
  const load = async (url, name) => {
    const t = unzipText(await get(url, name), ['build_time.xml', ...files]), range = parseLvrRange(t['build_time.xml']);
    const rows = files.map(f => parseRentKinds(f[0] === 'o' ? hsinchuDistricts(t[f], roads) : t[f], f, range.to, cities));
    if (rows.some(r => !r)) throw new Error(name + ' has no lease types');
    sales.push(range); rents.push(parseRentRange(t['build_time.xml'])); for (const l of rows) for (const x of l) leases.push(x); return range;
  };
  const start = windowStart(RENT4_FIRST) + '-01', current = await load(LVR_CURRENT, 'current.zip');
  let first = current.from;
  for (const d of parseLvrHistory((await get(LVR_LIST, 'list.html')).toString('utf8'))) { const r = await load(LVR_HISTORY(d), `h${d}.zip`); if (r.from < first) first = r.from; }
  for (const s of seasonsBetween(start, new Date(Date.parse(first) - 86400e3).toISOString().slice(0, 10))) await load(LVR_SEASON(s.season), `s${s.season}.zip`);
  assertContiguous(sales); const cover = assertContiguous(rents), to = lastFullQuarter(addMonths(cover.to.slice(0, 7), -1)), periods = [];
  if (cover.from > start) throw new Error(`leases start at ${cover.from}, after ${start}`);
  for (let q = RENT4_FIRST; q <= to; q = nextQuarter(q)) periods.push(q);
  const { years, latest } = kindYears(leases, periods), from = windowStart(to);
  const areas = Object.entries(cities).map(([l, [city, list]]) => [city, list.filter(a => a !== UNKNOWN), LETTER[l]]), options = { from: quarterOf(from), to, prices: priceLevels(areas) };
  const est = kindEstimates(leases, areas, options), miss = backtest(leases, areas, options), within = Math.round(100 * miss.filter(x => x <= .2).length / miss.length);
  for (const r of REGIONS) {
    const f = join(root, `dist/data/${r.key}/rents.json`), d = JSON.parse(readFileSync(f, 'utf8')), pick = src => Object.fromEntries(r.cities.flatMap(k => Object.entries(src[CITY[k].name] || {}).map(([a, v]) => [shown(k, a), v])));
    d.kinds = { period: to, from, to: addMonths(from, 11), areas: pick(latest) }; d.kindYears = { periods, areas: pick(years) };
    d.kindEst = { from: cover.from.slice(0, 7), within, areas: pick(est) }; // within：回測有百分之幾的誤差在 20% 以內
    writeFileSync(f, JSON.stringify(d));
  }
  console.log(`租約 ${cover.from} 至 ${cover.to}，${periods[0]} 至 ${to}，${RENT_KINDS.length} 種房型，${newest(leases).length} 筆；推估 ${Object.values(est).flatMap(c => Object.values(c)).reduce((s, a) => s + Object.keys(a).length, 0)} 格，回測 ${miss.length} 次，${within}% 誤差在 20% 以內`);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv[2] && resolve(process.argv[2]));

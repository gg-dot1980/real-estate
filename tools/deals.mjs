// 各行政區的成交和租約，寫進 dist/data/<分區>/deals.json。「我想買房」「我想租房」複選行政區時，在瀏覽器把所選的區合在一起重算中位數和房型。
//   node tools/deals.mjs [下載檔暫存資料夾]     需連線 plvr.land.moi.gov.tw，約 3 分鐘；有暫存資料夾就不重複下載
// 三段期間取自同一分區已有的 layouts.json、mortgage.json、rents.json，所以要排在它們之後執行。篩選規則和全市的統計相同，只留計算要用的數字，沒有地址、編號和建案名稱。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOME_SEGMENTS, HOME_TYPES } from '../src/registry.js';
import { unzipText } from './fetch-sources.mjs';
import { layoutKey } from './layouts.mjs';
import { LVR_CURRENT, LVR_HISTORY, LVR_LIST, LVR_SEASON, assertContiguous, newest, parseLvrCsv, parseLvrHistory, parseLvrRange, parseRentCsv, parseRentRange, quarterOf, seasonsBetween, windowStart } from './lvr.mjs';
import { UNKNOWN, hsinchuDistricts, lvrCities, shown } from './rentkind-years.mjs';
import { addMonths } from './sources.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), json = f => JSON.parse(readFileSync(join(root, f), 'utf8'));
const up = (a, b) => a - b, round = (v, d) => +v.toFixed(d);

// 分區已有的資料用的期間。
export function windowsOf({ layouts, mortgage, rents }) {
  const q = p => { const from = windowStart(p); return { period: p, from, to: addMonths(from, 11) }; };
  return { homes: { from: layouts.from, to: layouts.to }, price: q(mortgage.districts.price_period), rent: q(rents.year.periods.at(-1)) };
}
// 一個行政區：
//   homes 每類一條，5 個數字一筆 [總價（萬元）, 格局在 keys 的位置, 坪數（不含車位）, 有沒有車位, 屋齡]，不明是 -1；
//   unit 中古屋每坪單價（萬元），rentUnit 同一段期間的每坪月租（元），rent 整戶月租（元），都由小到大。
export function buildDeals(deals, leases, windows, name = d => d.area) {
  const { homes, price, rent } = windows, keys = [], areas = {}, at = d => areas[name(d)] ||= { homes: Object.fromEntries(HOME_SEGMENTS.map(s => [s, []])), unit: [], rentUnit: [], rent: [] };
  const within = (d, w) => d.ym >= w.from && d.ym <= w.to, inQ = (d, w) => d.q >= quarterOf(w.from) && d.q <= w.period;
  for (const d of newest(deals)) {
    if (d.area === UNKNOWN) continue;
    if (within(d, homes) && d.home && d.total != null) {
      const key = layoutKey(d.home); if (key !== '0-0') { // 沒填格局的不計，和全市相同
        if (!keys.includes(key)) keys.push(key);
        at(d).homes[d.segment].push([round(d.total, 2), keys.indexOf(key), d.home.ping == null ? -1 : round(d.home.ping, 0), +(d.home.cars > 0), d.age == null || d.segment !== 'existing' ? -1 : round(d.age, 0)]);
      }
    }
    if (within(d, price) && d.segment === 'existing' && d.unit != null && HOME_TYPES.includes(d.type)) at(d).unit.push(round(d.unit, 2));
  }
  for (const d of newest(leases)) {
    if (d.area === UNKNOWN || d.segment !== 'market') continue;
    if (d.unit != null && inQ(d, price)) at(d).rentUnit.push(round(d.unit, 0));
    if (d.total != null && inQ(d, rent)) at(d).rent.push(d.total);
  }
  for (const a of Object.values(areas)) { for (const s of HOME_SEGMENTS) a.homes[s] = a.homes[s].sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || x[3] - y[3] || x[4] - y[4]).flat(); for (const k of ['unit', 'rentUnit', 'rent']) a[k].sort(up); }
  return { complete: true, windows, keys, areas };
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
  const regions = json('web/regions.json'), names = json('web/cities.json'), cities = lvrCities(), roads = json('tools/hsinchu-roads.json'), sections = json('tools/hsinchu-sections.json');
  const feeds = Object.fromEntries(regions.map(r => [r.key, windowsOf(Object.fromEntries(['layouts', 'mortgage', 'rents'].map(f => [f, json(`dist/data/${r.key}/${f}.json`)])))])), all = Object.values(feeds).flatMap(Object.values);
  const start = all.map(w => w.from).sort()[0] + '-01', end = all.map(w => w.to).sort().at(-1), deals = [], leases = [], sales = [], rents = [], files = Object.keys(cities).flatMap(l => ['a', 'b', 'c'].map(k => `${l}_lvr_land_${k}.csv`));
  // 有些包沒有土地檔，就只用路名判斷。
  const land = (zip, f) => { try { const n = f.replace('.csv', '_land.csv'); return unzipText(zip, [n])[n]; } catch (e) { if (/failed: 11$/.test(e.message)) return ''; throw e; } };
  const load = async (url, name) => {
    const zip = await get(url, name), t = unzipText(zip, ['build_time.xml', ...files]), range = parseLvrRange(t['build_time.xml']); sales.push(range); rents.push(parseRentRange(t['build_time.xml']));
    for (const f of files) {
      const text = f[0] === 'o' ? hsinchuDistricts(t[f], roads, land(zip, f), sections) : t[f], list = f.endsWith('_c.csv') ? parseRentCsv(text, f, range.to, cities) : parseLvrCsv(text, f, range.to, { layout: true, cities });
      if (!list) throw new Error(name + ' has no lease types'); for (const x of list) (f.endsWith('_c.csv') ? leases : deals).push(x);
    }
    return range;
  };
  const current = await load(LVR_CURRENT, 'current.zip'); let first = current.from;
  for (const d of parseLvrHistory((await get(LVR_LIST, 'list.html')).toString('utf8'))) { const r = await load(LVR_HISTORY(d), `h${d}.zip`); if (r.from < first) first = r.from; }
  for (const s of seasonsBetween(start, new Date(Date.parse(first) - 86400e3).toISOString().slice(0, 10))) await load(LVR_SEASON(s.season), `s${s.season}.zip`);
  const sold = assertContiguous(sales), let_ = assertContiguous(rents);
  if (sold.from > start || let_.from > start || let_.to.slice(0, 7) < end) throw new Error(`packages cover ${sold.from} to ${let_.to}, need ${start} to ${end}`);
  const key = Object.fromEntries(Object.entries(names).map(([k, v]) => [v.name, k])), name = d => shown(key[d.city], d.area);
  for (const r of regions) {
    const mine = new Set(r.cities.map(c => names[c].name)), out = buildDeals(deals.filter(d => mine.has(d.city)), leases.filter(d => mine.has(d.city)), feeds[r.key], name), text = JSON.stringify(out);
    writeFileSync(join(root, `dist/data/${r.key}/deals.json`), text); console.log(r.key, Object.keys(out.areas).length, '區', Math.round(text.length / 1024), 'KB');
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv[2] && resolve(process.argv[2]));

// 房型格局統計：買方在各總價買到的房型（homes），和預售屋各格局的坪數、單價、車位（builder）。
// 每期是到該月為止的 12 個月，和頁面上「成交前三名」的行政區用同一段期間。整份統計放在一批的 doc，一次換掉，不會留下舊的格局。
import { TAIPEI_DISTRICTS, NTPC_DISTRICTS, HOME_SEGMENTS, LAYOUT_KEYS } from '../src/registry.js';
import { LVR_BASE, newest } from './lvr.mjs';
import { addMonths, finalize, ParseError } from './sources.mjs';

const CITY = { 台北市: TAIPEI_DISTRICTS, 新北市: NTPC_DISTRICTS };
export const layoutStart = to => addMonths(to, -11);
// 總價（萬元）從 500 起每格加 10%，每格看上下 10% 的成交。
export const LAYOUT_GRID = (() => { const g = [500]; while (g.at(-1) < 16000) g.push(g.at(-1) * 1.1); return g; })();
const HIST = { from: 900, step: 100, cells: 102 }; // 建商各坪數的成交，每 100 萬元一格
const MIN_BAND = 30, MIN_LAYOUT = 10, MIN_AREA = 10, TOP_AREAS = 8, SPLIT_SIZES = 200; // 成交筆數門檻

const at = (v, p) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.round(p * (s.length - 1))] : null; };
const spread = (v, ps, d = 0) => ps.map(p => +at(v, p).toFixed(d)), pct = (n, all) => Math.round(100 * n / all);
export const layoutKey = h => h.rooms <= 1 && h.baths === 1 ? '1' : `${h.rooms}-${h.baths}`;
const groupBy = (list, key) => { const m = new Map(); for (const x of list) { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };
const common = list => [...groupBy(list, d => d.key)].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1));

// 一個行政區在一個價位：[筆數, 最多的格局, 該格局筆數, 坪數中位數, 中古屋屋齡中位數]，不到 10 筆只留筆數。
function areaCell(list, segment) {
  if (list.length < MIN_AREA) return [list.length];
  const [[key, same]] = common(list), ping = same.filter(d => d.home.ping != null).map(d => d.home.ping), ages = same.filter(d => d.age != null).map(d => d.age);
  if (!ping.length) return [list.length];
  return [list.length, key, same.length, ...spread(ping, [.5]), ...(segment === 'existing' && ages.length ? spread(ages, [.5]) : [])];
}
function buyerHomes(deals, segment) {
  const known = deals.filter(d => d.key !== '0-0'), names = [...groupBy(known, d => d.area)].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1)).slice(0, TOP_AREAS).map(x => x[0]);
  const bands = LAYOUT_GRID.map(g => known.filter(d => d.total >= g / 1.1 && d.total <= g * 1.1));
  return { all: known.length, blank: deals.length - known.length,
    at: bands.map(list => [list.length, list.length < MIN_BAND ? [] : common(list).slice(0, 3).filter(([, l]) => l.length >= MIN_LAYOUT && l.length / list.length >= .05).flatMap(([key, l]) => {
      const ping = l.filter(d => d.home.ping != null).map(d => d.home.ping), ages = l.filter(d => d.age != null).map(d => d.age);
      return ping.length ? [[key, l.length, ...spread(ping, [.25, .5, .75]), pct(l.filter(d => d.home.cars > 0).length, l.length), ...(segment === 'existing' && ages.length ? spread(ages, [.5]) : [])]] : [];
    })]),
    areas: Object.fromEntries(names.map(a => [a, bands.map(list => areaCell(list.filter(d => d.area === a), segment))])) };
}

// 一組坪數：spaces 是最常見的車位數，car 是該車位數的 [總坪數, 總價]，at 是每 100 萬元的成交筆數。
function sizeOf(list) {
  const count = [0, 1, 2].map(n => list.filter(d => Math.min(d.home.cars, 2) === n).length), spaces = count.indexOf(Math.max(...count)), cars = list.filter(d => Math.min(d.home.cars, 2) === spaces);
  const hist = Array(HIST.cells).fill(0);
  for (const d of list) { const i = Math.round((d.total - HIST.from) / HIST.step); if (i >= 0 && i < hist.length) hist[i]++; }
  while (hist.at(-1) === 0) hist.pop();
  return { ping: +at(list.map(d => d.home.ping), .5).toFixed(1), unit: spread(list.map(d => d.price), [.1, .5, .9], 1), price: spread(list.map(d => d.total), [.1, .5, .9]), spaces,
    car: spaces ? [+at(cars.map(d => d.home.carPing), .5).toFixed(1), Math.round(at(cars.map(d => d.home.carPrice), .5))] : null, at: hist };
}
// 只用能把車位分開的成交算坪數與單價；車位比例和案數用全部。
function builderLayout(key, list, finished) {
  const split = list.filter(d => d.price != null).sort((a, b) => a.home.ping - b.home.ping), projects = [...groupBy(list, d => d.area + '|' + d.home.project).values()], big = projects.filter(p => p.length >= 5);
  if (!split.length) return null;
  const cut = [1 / 3, 2 / 3].map(p => at(split.map(d => d.home.ping), p)), thirds = [split.filter(d => d.home.ping < cut[0]), split.filter(d => d.home.ping >= cut[0] && d.home.ping < cut[1]), split.filter(d => d.home.ping >= cut[1])];
  const share = finished.filter(d => d.key === key && d.home.common != null).map(d => d.home.common * 100);
  return { key, deals: list.length, cases: projects.length, ping: spread(split.map(d => d.home.ping), [.25, .5, .75], 1), unit: spread(split.map(d => d.price), [.1, .5, .9], 1), price: spread(list.map(d => d.total), [.1, .5, .9]),
    cars: [0, 1, 2].map(n => pct(list.filter(d => Math.min(d.home.cars, 2) === n).length, list.length)), bundle: [big.filter(p => p.every(d => d.home.cars > 0)).length, big.length],
    share: share.length ? [+at(share, .5).toFixed(1), share.length] : null, sizes: list.length >= SPLIT_SIZES && thirds.every(t => t.length >= MIN_BAND) ? thirds.map(sizeOf) : [sizeOf(split)] };
}
// 單一車位的 [價格中位數（萬元）, 筆數]，平面與機械分開。
const carPriceOf = (list, kind) => { const v = list.filter(d => d.home.cars === 1 && d.home.carPrice > 0 && d.home.carType.includes(kind)).map(d => d.home.carPrice); return v.length ? [Math.round(at(v, .5)), v.length] : null; };

// Deals of the twelve months ending at `to` → one batch. Rows count the homes used, per city and segment; the statistics are in doc.
export function buildLayoutBatch(deals, { to, fetched_at }) {
  const from = layoutStart(to), used = newest(deals).filter(d => d.ym >= from && d.ym <= to && d.home && d.total != null)
    .map(d => ({ ...d, key: layoutKey(d.home), price: d.home.ping != null && (!d.home.cars || d.home.carPrice > 0) ? (d.total - d.home.carPrice) / d.home.ping : null }));
  const doc = { from, to, grid: LAYOUT_GRID.map(Math.round), homes: {}, builder: {} }, rows = [];
  for (const city of Object.keys(CITY)) {
    const by = Object.fromEntries(HOME_SEGMENTS.map(s => [s, used.filter(d => d.city === city && d.segment === s)]));
    for (const s of HOME_SEGMENTS) rows.push({ area: city, segment: s, value: by[s].length });
    doc.homes[city] = Object.fromEntries(HOME_SEGMENTS.map(s => [s, buyerHomes(by[s], s)]));
    const layouts = LAYOUT_KEYS.map(k => { const l = by.presale.filter(d => d.key === k); return l.length ? builderLayout(k, l, by.new) : null; }).filter(Boolean);
    if (!layouts.length) throw new ParseError(`lvr: ${city} has no presale layouts from ${from} to ${to}`);
    doc.builder[city] = { blank: by.presale.filter(d => d.key === '0-0').length, flat: carPriceOf(by.presale, '平面'), lift: carPriceOf(by.presale, '機械'), layouts };
  }
  const total = rows.reduce((s, r) => s + r.value, 0);
  return finalize({ source_id: 'moi-lvr', metric: 'home_layouts', period: to, source_url: LVR_BASE, quality: 'official', fetched_at,
    raw_summary: `內政部實價登錄批次檔，${from} 至 ${to} 交易的單戶大樓、華廈、公寓（12 個月）；雙北 ${total} 件；格局、坪數與車位統計在 doc`, expect: { areas: 2, total }, rows, doc });
}

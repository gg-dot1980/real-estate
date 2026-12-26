// 雙北以外七個縣市的資料列：data/cities/<代號>.json。雙北的資料在網站的資料庫，這七個縣市只有這一份。
// 一行一個數列：「指標|地區|類別」→ { p: 第一期, v: [每期的值], n: [每期的筆數] }，沒有的期別是 null，沒有筆數時省略 n。
// 地區用網站上的名稱：基隆的區名和台北重複，前面加「基隆」。
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), json = f => JSON.parse(readFileSync(join(root, f), 'utf8'));
export const REGIONS = json('web/regions.json'), CITY = json('web/cities.json');
export const OTHERS = ['keelung', 'taoyuan', 'hsinchu', 'hsinchucounty', 'taichung', 'tainan', 'kaohsiung'];
export const nameOf = c => CITY[c].name;
const maps = new Map(), geoOf = key => maps.get(key) || maps.set(key, json(`web/geo/${key}.json`)).get(key);
// 該縣市的行政區，照地圖檔的順序。
export function districtsOf(c) { const r = REGIONS.find(x => x.cities.includes(c)), i = r.cities.indexOf(c); return geoOf(r.key).filter(g => g.c === i).map(g => g.n); }

// 期別 ↔ 整數：2026、2026H1、2026Q3、2026-08。
const PER = { '': 1, H: 2, Q: 4, '-': 12 };
export const unitOf = p => p[4] || '';
export const toIndex = p => { const u = unitOf(p); return +p.slice(0, 4) * PER[u] + (u ? +p.slice(5) - 1 : 0); };
export function toPeriod(i, u) { const k = PER[u], y = Math.floor(i / k), n = i - y * k + 1; return u === '' ? String(y) : y + u + (u === '-' ? String(n).padStart(2, '0') : n); }
export const range = (a, b) => { const u = unitOf(a), i = toIndex(a); return Array.from({ length: Math.max(0, toIndex(b) - i + 1) }, (_, k) => toPeriod(i + k, u)); };

export class Store {
  constructor(city, series = {}) { this.city = city; this.series = series; this.index(); }
  static load(city) { return new Store(city, json(`data/cities/${city}.json`)); }
  index() { this.byMetric = new Map(); for (const k in this.series) { const [m, a, s] = k.split('|'); if (!this.byMetric.has(m)) this.byMetric.set(m, []); this.byMetric.get(m).push([a, s, this.series[k]]); } }
  list(metric) { return this.byMetric.get(metric) || []; }
  get(metric, area, segment = 'all') { return this.series[`${metric}|${area}|${segment}`]; }
  // 對齊 periods 的一列；what 是 'v' 或 'n'。
  row(metric, area, segment, periods, what = 'v') { const l = this.get(metric, area, segment); return periods.map(p => l?.[what]?.[toIndex(p) - toIndex(l.p)] ?? null); }
  // [第一期, 最後一期]
  span(metric) { const l = this.list(metric); if (!l.length) return null; const u = unitOf(l[0][2].p); return [Math.min(...l.map(x => toIndex(x[2].p))), Math.max(...l.map(x => toIndex(x[2].p) + x[2].v.length - 1))].map(i => toPeriod(i, u)); }
  // rows：[{ area, segment, period, value, sample }]。covers 是這次完整取得的期別：這些期別裡沒有出現的地區和類別清成 null，不留舊值。
  put(metric, rows, covers = [...new Set(rows.map(r => r.period))]) {
    const want = new Set(covers), next = new Map(this.list(metric).map(([a, s, l]) => [a + '|' + s, new Map(l.v.map((v, i) => [toPeriod(toIndex(l.p) + i, unitOf(l.p)), [v, l.n?.[i] ?? null]]).filter(([p, x]) => x[0] != null && !want.has(p)))]));
    for (const r of rows) {
      if (!want.has(r.period)) throw new Error(`${metric} ${r.period} is not in covers`);
      if (r.value == null) continue; if (!Number.isFinite(r.value)) throw new Error(`${metric} ${r.area} ${r.period} has a bad value`);
      const k = `${r.area}|${r.segment || 'all'}`; if (!next.has(k)) next.set(k, new Map());
      next.get(k).set(r.period, [r.value, r.sample ?? null]);
    }
    for (const [k, m] of next) {
      const key = `${metric}|${k}`, ps = [...m.keys()].sort(); if (!ps.length) { delete this.series[key]; continue; }
      const P = range(ps[0], ps.at(-1)), n = P.map(p => m.get(p)?.[1] ?? null);
      this.series[key] = { p: P[0], v: P.map(p => m.get(p)?.[0] ?? null), ...(n.some(x => x != null) && { n }) };
    }
    this.index();
  }
  text() { return '{\n' + Object.keys(this.series).sort().map(k => `${JSON.stringify(k)}:${JSON.stringify(this.series[k])}`).join(',\n') + '\n}\n'; }
  save() { writeFileSync(join(root, `data/cities/${this.city}.json`), this.text()); }
}

// 不按期別累積、整份更換的資料：屋齡、都更、社宅、官方房價指數、房型格局。
export const loadExtra = () => json('data/cities/extra.json');
export const saveExtra = x => writeFileSync(join(root, 'data/cities/extra.json'), '{\n' + Object.entries(x).map(([k, v]) => `${JSON.stringify(k)}:{\n` + Object.entries(v).map(([q, y]) => `${JSON.stringify(q)}:${JSON.stringify(y)}`).join(',\n') + '\n}').join(',\n') + '\n}\n');

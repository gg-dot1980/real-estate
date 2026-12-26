// 租約太少（近 4 季不到 10 筆）的行政區房型，月租中位數的推估值。算法與回測見 README「各區六種房型」。
// 都以「比全市同房型中位數高或低多少」（對數）計算，再乘回全市中位數：
// 1. 起點：用全部縣市滿 15 筆的房型迴歸，由該區房價（比全市）和該區其他房型的租金推算。
// 2. 再依該區該房型自己的租約修正，更早的租約（和當時的全市中位數相比）算半筆。起點的份量等於 5 筆租約。
// 2023 年 8 月以來一筆租約都沒有的不推估；連房價水準也不知道的區，不到 3 筆不推估。
import { RENT_KINDS } from '../src/registry.js';
import { median, newest } from './lvr.mjs';

const MIN = 10, FIT = 15, PRIOR = 5, SHRINK = 10, SHARED = new Set(['room', 'suite']), key = (...p) => p.join('|');

function solve(A, b) { // 高斯消去，對稱正定的小矩陣
  const m = A.map((r, i) => [...r, b[i]]), n = b.length;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (j !== i) { const f = m[j][i] / m[i][i]; for (let k = i; k <= n; k++) m[j][k] -= f * m[i][k]; }
  return m.map((r, i) => r[n] / r[i]);
}
function weightedMedian(list) { // [[值, 份量]]
  const v = [...list].sort((a, b) => a[0] - b[0]), half = v.reduce((s, x) => s + x[1], 0) / 2; let sum = 0;
  for (let i = 0; i < v.length; i++) { sum += v[i][1]; if (Math.abs(sum - half) < 1e-9) return (v[i][0] + v[i + 1][0]) / 2; if (sum > half) return v[i][0]; }
}

// prices：{ 縣市: { 行政區: 房價 ÷ 全市房價 } }，沒有就當成和全市相同。skip：回測時整區不用的 [縣市, 行政區]。
export function kindModel(leases, { from, to, prices, skip = null }) {
  const now = new Map(), before = new Map(), add = (m, k, v) => (m.get(k) || m.set(k, []).get(k)).push(v);
  for (const d of newest(leases)) {
    const m = d.q >= from && d.q <= to ? now : d.q < from ? before : null; if (!m) continue;
    add(m, key(d.city, '', d.kind), Math.log(d.rent)); if (d.area !== '不明') add(m, key(d.city, d.area, d.kind), Math.log(d.rent));
  }
  const level = m => new Map([...m].filter(([k, v]) => k.split('|')[1] === '' && v.length >= MIN).map(([k, v]) => [k, median(v)])), nowAt = level(now), beforeAt = level(before);
  const over = (m, at, city, area, kind) => { const base = at.get(key(city, '', kind)); return base == null ? [] : (m.get(key(city, area, kind)) || []).map(v => v - base); };
  const near = (city, area, kind, same) => { const v = RENT_KINDS.filter(k => k !== kind && (SHARED.has(k) === SHARED.has(kind)) === same).flatMap(k => over(now, nowAt, city, area, k)); return v.length ? median(v) * v.length / (v.length + SHRINK) : 0; };
  const row = (city, area, kind) => [1, Math.log(prices[city]?.[area] || 1), near(city, area, kind, true), near(city, area, kind, false)];
  const fit = group => {
    const A = Array.from({ length: 4 }, (_, i) => Array.from({ length: 4 }, (_, j) => +(i === j))), b = [0, 0, 0, 0];
    for (const [k, v] of now) {
      const [city, area, kind] = k.split('|'); if (!area || SHARED.has(kind) !== group || v.length < FIT || !nowAt.has(key(city, '', kind)) || (skip && skip[0] === city && skip[1] === area)) continue;
      const x = row(city, area, kind), y = median(v) - nowAt.get(key(city, '', kind)), w = Math.min(v.length, 60);
      for (let i = 0; i < 4; i++) { b[i] += w * x[i] * y; for (let j = 0; j < 4; j++) A[i][j] += w * x[i] * x[j]; }
    }
    return solve(A, b);
  };
  const coef = new Map([true, false].map(g => [g, fit(g)]));
  return {
    base: (city, kind) => nowAt.get(key(city, '', kind)),
    count: (city, area, kind) => [now, before].map(m => m.get(key(city, area, kind))?.length || 0),
    own: (city, area, kind) => [over(now, nowAt, city, area, kind), over(before, beforeAt, city, area, kind)],
    // 回傳月租（元），不取整。recent、older 預設是該區自己的租約，回測時改放抽樣的。
    estimate(city, area, kind, [recent, older] = this.own(city, area, kind)) {
      const base = nowAt.get(key(city, '', kind)); if (base == null) return null;
      const c = coef.get(SHARED.has(kind)), start = row(city, area, kind).reduce((s, x, i) => s + x * c[i], 0), list = [...recent.map(v => [v, 1]), ...older.map(v => [v, .5])], n = recent.length + older.length / 2;
      return Math.exp(base + (n ? (n * weightedMedian(list) + PRIOR * start) / (n + PRIOR) : start));
    },
  };
}

const neat = v => { const step = v < 20000 ? 500 : 1000; return Math.round(v / step) * step; };
// { 縣市: { 行政區: { 房型: [推估月租, 近 4 季筆數, 更早的筆數] } } }；沒有租約的房型不列。
export function kindEstimates(leases, cities, options) {
  const m = kindModel(leases, options), out = {};
  for (const [city, areas] of cities) for (const area of areas) for (const kind of RENT_KINDS) {
    const [n, old] = m.count(city, area, kind); if (n >= MIN || n + old < (options.prices[city]?.[area] ? 1 : 3)) continue; // 不知道該區房價水準時，至少要 3 筆
    const v = m.estimate(city, area, kind); if (v) ((out[city] ||= {})[area] ||= {})[kind] = [neat(v), n, old];
  }
  return out;
}

// 回測：近 4 季滿 20 筆的房型，只給它像租約太少的房型那麼幾筆，推估後和其餘租約的中位數比。整區都不參加迴歸。
// 回傳每次的誤差比率，例如 0.1 是差 10%。
export function backtest(leases, cities, options, rounds = 6) {
  const all = kindModel(leases, options), thin = [], full = [], miss = []; let seed = 7;
  const rnd = n => { seed = seed * 48271 % 2147483647; return seed % n; };
  const draw = (list, n) => { const l = [...list]; for (let i = 0; i < n; i++) { const j = i + rnd(l.length - i); [l[i], l[j]] = [l[j], l[i]]; } return [l.slice(0, n), l.slice(n)]; };
  for (const [city, areas] of cities) for (const area of areas) for (const kind of RENT_KINDS) { const c = all.count(city, area, kind); if (c[0] >= 20) full.push([city, area, kind]); else if (c[0] < MIN && c[0] + c[1]) thin.push(c); }
  const models = new Map(), without = (city, area) => { const k = key(city, area); if (!models.has(k)) models.set(k, kindModel(leases, { ...options, skip: [city, area] })); return models.get(k); };
  for (const [city, area, kind] of full) for (let i = 0; i < rounds; i++) {
    const own = all.own(city, area, kind), [n, old] = thin[rnd(thin.length)]; if (!own[0].length || old > own[1].length) continue;
    const [recent, rest] = draw(own[0], n), real = Math.exp(all.base(city, kind) + median(rest));
    miss.push(Math.abs(without(city, area).estimate(city, area, kind, [recent, draw(own[1], old)[0]]) / real - 1));
  }
  return miss;
}

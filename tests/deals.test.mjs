// 複選行政區用的成交與租約（deals.json）：和頁面上已公布的各區統計逐一核對。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDeals, windowsOf } from '../tools/deals.mjs';
import { LAYOUT_GRID } from '../tools/layouts.mjs';
import { REGIONS } from '../tools/site.mjs';

const json = f => JSON.parse(readFileSync(new URL('../' + f, import.meta.url), 'utf8')), feed = (r, f) => json(`dist/data/${r}/${f}.json`);
const median = a => (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2, near = (a, b, d, what) => assert.ok(Math.abs(a - b) <= d, `${what}: ${a} vs ${b}`);

test('deals.json covers the same periods as the published statistics', () => {
  for (const { key } of REGIONS) assert.deepEqual(feed(key, 'deals').windows, windowsOf({ layouts: feed(key, 'layouts'), mortgage: feed(key, 'mortgage'), rents: feed(key, 'rents') }), key);
});
test('district medians from deals.json equal the published ones', () => {
  // 新竹市的檔沒有行政區，由路名和地段判斷，已公布的數字用較多的地段資料，件數容許差 5%。
  const own = new Set(json('web/geo/taoyuan-hsinchu.json').filter(g => REGIONS.find(r => r.key === 'taoyuan-hsinchu').cities[g.c] === 'hsinchu').map(g => g.n));
  let seen = 0;
  for (const { key } of REGIONS) {
    const D = feed(key, 'deals'), names = new Set(json(`web/geo/${key}.json`).map(g => g.n)), Y = feed(key, 'rents').year, M = feed(key, 'mortgage').districts, last = Y.periods.length - 1, j = Y.periods.indexOf(M.price_period);
    for (const a of Object.keys(D.areas)) assert.ok(names.has(a), `${key} unknown ${a}`);
    for (const a of names) {
      const loose = key === 'taoyuan-hsinchu' && own.has(a), same = (n, m, what) => loose ? near(n / m, 1, .05, a + what) : assert.equal(n, m, `${key} ${a}${what}`);
      const d = D.areas[a], x = M.areas[a], y = Y.areas[a]; if (x?.price) { same(d.unit.length, x.deals, ' deals'); near(median(d.unit), x.price, loose ? 1 : .0101, a + ' price'); seen++; }
      if (y?.t[last] != null) { same(d.rent.length, y.tn[last], ' leases'); near(median(d.rent), y.t[last], loose ? 1000 : 1, a + ' rent'); seen++; }
      if (y?.y[j] != null) near(median(d.rentUnit) * 12 / 1e4 / median(d.unit) * 100, y.y[j], loose ? .1 : .02, a + ' yield');
    }
  }
  assert.ok(seen > 200, 'compared ' + seen);
});
test('home layouts by district equal the published top districts', () => {
  for (const { key } of REGIONS) {
    const D = feed(key, 'deals'), L = feed(key, 'layouts'), grid = LAYOUT_GRID;
    for (const c of Object.values(L.homes)) for (const s of ['presale', 'new', 'existing']) for (const [a, cells] of Object.entries(c[s].areas)) {
      if (a === '不明') continue; // 新竹市判斷不出行政區的案件
      const h = D.areas[a].homes[s], loose = c === L.homes.新竹市; let got = 0, want = 0; assert.equal(h.length % 5, 0);
      grid.forEach((g, i) => {
        let n = 0, same = 0; for (let k = 0; k < h.length; k += 5) if (h[k] >= g / 1.1 && h[k] <= g * 1.1) { n++; if (D.keys[h[k + 1]] === cells[i][1]) same++; }
        got += n; want += cells[i][0]; if (loose) return;
        assert.equal(n, cells[i][0], `${key} ${a} ${s} ${i}`); if (cells[i][2]) assert.equal(same, cells[i][2], `${key} ${a} ${s} ${i} layout`);
      });
      if (loose) near(got / want, 1, .15, a + ' ' + s); // 新竹市現在能多判斷出一些案件的行政區
    }
  }
});
test('buildDeals keeps only market homes inside the periods and drops anything that identifies a home', () => {
  const windows = { homes: { from: '2025-09', to: '2026-08' }, price: { period: '2026Q2', from: '2025-07', to: '2026-06' }, rent: { period: '2026Q3', from: '2025-10', to: '2026-09' } };
  const home = { rooms: 2, baths: 1, cars: 1, ping: 24.46, project: '某某大廈' }, deal = (id, o) => ({ id, pub: '1', area: '中正區', ym: '2026-01', segment: 'existing', unit: 80.126, total: 2000, type: 'tower', age: 30.4, home, ...o });
  const lease = (id, o) => ({ id, pub: '1', area: '中正區', q: '2026Q1', segment: 'market', unit: 1500.4, total: 30000, ...o });
  const out = buildDeals([deal('1'), deal('1', { pub: '2', unit: 90 }), deal('2', { ym: '2025-07' }), deal('3', { ym: '2026-09' }), deal('4', { home: { ...home, rooms: 0, baths: 0, ping: null } }), deal('5', { area: '不明' })], [lease('a'), lease('b', { q: '2026Q3' }), lease('c', { segment: 'social' })], windows);
  assert.deepEqual(out.areas, { 中正區: { homes: { existing: [2000, 0, 24, 1, 30], new: [], presale: [] }, unit: [80.13, 80.13, 90], rentUnit: [1500], rent: [30000, 30000] } });
  assert.deepEqual([out.keys, out.complete], [['2-1'], true]);
});

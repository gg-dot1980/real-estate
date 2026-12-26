// 租約太少的房型的月租推估（tools/rentkind-est.mjs 與 rents.json 的 kindEst）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RENT_KINDS } from '../src/registry.js';
import { REGIONS } from '../tools/site.mjs';
import { backtest, kindEstimates, kindModel } from '../tools/rentkind-est.mjs';

// 八個區，租金和房價同比例；最後一區便宜兩成。
const AREAS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛'].map(x => x + '區'), LEVEL = [1.3, 1.2, 1.1, 1, 1, .95, .9, .8], BASE = { room: 8000, suite: 10000, one: 16000, two: 24000, three: 30000, four: 40000 };
const make = (skip = () => false) => { let id = 0; return AREAS.flatMap((area, i) => RENT_KINDS.flatMap(kind => Array.from({ length: 31 }, (_, j) => ({ id: 'L' + id++, pub: '1', city: '市', area, kind, q: '2026Q1', rent: BASE[kind] * LEVEL[i] * (1 + (j - 15) / 100) })))).filter(d => !skip(d)); };
const options = { from: '2025Q4', to: '2026Q3', prices: { 市: Object.fromEntries(AREAS.map((a, i) => [a, LEVEL[i]])) } }, cities = [['市', AREAS]];
const gone = d => d.area === '辛區' && d.kind === 'two';

test('a thin kind follows the price and the other rents of its district, not the city median', () => {
  const v = kindModel(make(gone), options).estimate('市', '辛區', 'two'); assert.ok(Math.abs(v / (24000 * .8) - 1) < .06, String(v));
});
test('own leases pull the estimate, older ones count half and are compared with the city of their time', () => {
  const base = make(gone), lease = (n, rent, q) => Array.from({ length: n }, (_, i) => ({ id: q + i, pub: '1', city: '市', area: '辛區', kind: 'two', q, rent })), at = l => kindModel([...base, ...l], options).estimate('市', '辛區', 'two');
  const none = at([]), few = at(lease(5, 30000, '2026Q1')); assert.ok(few > none * 1.15 && few < 30000);
  const past = make(gone).map(d => ({ ...d, id: 'P' + d.id, q: '2024Q4', rent: d.rent * .5 })), old = kindModel([...base, ...past, ...lease(6, 9600, '2024Q3')], options).estimate('市', '辛區', 'two');
  assert.ok(Math.abs(old / none - 1) < .05, `${old} ${none}`); // 當年 9,600 元就是全市的八成，不該把推估拉低
});
test('estimates only where leases are few but not none, and one lease is not enough without a price level', () => {
  const l = [...make(gone), { id: 'x', pub: '1', city: '市', area: '辛區', kind: 'two', q: '2024Q4', rent: 12000 }], est = kindEstimates(l, cities, options);
  assert.deepEqual(Object.keys(est.市), ['辛區']); assert.deepEqual(Object.keys(est.市.辛區), ['two']); assert.deepEqual(est.市.辛區.two.slice(1), [0, 1]); assert.equal(est.市.辛區.two[0] % 500, 0);
  assert.deepEqual(kindEstimates(make(gone), cities, options), {}); assert.deepEqual(kindEstimates(l, cities, { ...options, prices: {} }), {});
});
test('backtest hides the district from the fit and is close when rents follow the pattern', () => {
  const miss = backtest(make(d => gone(d) && +d.id.slice(1) % 10), cities, options, 2); assert.ok(miss.length > 50); assert.ok(miss.filter(x => x <= .2).length / miss.length > .9);
});
test('published estimates never sit next to a real median, and say how well they did', () => {
  for (const r of REGIONS) {
    const { kinds, kindEst: E } = JSON.parse(readFileSync(new URL(`../dist/data/${r.key}/rents.json`, import.meta.url), 'utf8')); assert.match(E.from, /^\d{4}-\d{2}$/); assert.ok(E.within >= 75 && E.within <= 100);
    for (const [a, k] of Object.entries(E.areas)) for (const [kind, [v, n, old]] of Object.entries(k)) { assert.ok(v >= 3000 && v <= 150000 && n < 10 && n + old > 0, `${a} ${kind}`); assert.equal(kinds.areas[a]?.[kind]?.[0] || 0, n); assert.ok((kinds.areas[a]?.[kind]?.length || 1) === 1); }
  }
});

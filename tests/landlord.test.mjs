// 房東淨投報率（web/app/landlord.js 的 LL）：每種出租方式的稅、費用和淨額，用手算的數字核對。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { REGIONS, prelude } from '../tools/site.mjs';

const src = readFileSync(new URL('../web/app/landlord.js', import.meta.url), 'utf8');
// 各縣市的稅率由 tools/site.mjs 放在程式前面，這裡用同一份常數。
const load = key => { const r = REGIONS.find(r => r.key === key); return vm.runInNewContext(`const OPT = {}, S = {};\n${prelude(r, JSON.parse(readFileSync(new URL(`../web/geo/${key}.json`, import.meta.url), 'utf8')))}${src.slice(0, src.indexOf('const RENT_REF'))}\n({ LL, tiers })`, { window: {} }); };
const { LL } = load('taipei-newtaipei');
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);
const x = { city: '台北市', rent: 30000, price: 1500, rate: 12, house: 60, land: 200, tier: 0, filed: true, vacancy: .5, repair: 10000, dues: 0, fee: 10, socialShare: 90, leaseShare: 80 };

test('taxable rent: exemption, then each band at its own expense rate', () => {
  const at = (k, rent) => LL.taxable(rent, LL.RULE[k]);
  near(at('self', 30000), 17100); near(at('welfare', 30000), 8550); near(at('social', 30000), 6000);
  near(at('agent', 6000), 0); near(at('agent', 20000), 6580); near(at('agent', 30000), 6580 + 5700); near(at('welfare', 15000), 0);
});
test('own letting, checked by hand', () => {
  const m = LL.mode('self', x); // 11.5 個月
  near(m.got, 345000); near(m.income, 17100 * 11.5 * .12); near(m.house, 9000); near(m.land, 20000); near(m.net, 345000 - 23598 - 29000 - 10000); near(m.yield, 282402 / 15e6 * 100); near(m.grossYield, 2.4);
});
test('house tax follows the number of homes and whether the rent was declared', () => {
  const pc = o => LL.mode('self', { ...x, ...o }).housePc;
  assert.deepEqual([0, 1, 2, 3].map(tier => pc({ tier })), [1.5, 1.5, 2, 2.4]); assert.deepEqual([0, 1, 2, 3].map(tier => pc({ tier, filed: false })), [3.2, 3.8, 4.2, 4.8]);
  assert.deepEqual(['台北市', '新北市'].map(city => LL.mode('social', { ...x, city, tier: 3 }).housePc), [1, 1.2]); assert.equal(LL.mode('welfare', x).housePc, 1.2);
  assert.deepEqual([true, false].map(filed => LL.mode('agent', { ...x, filed }).housePc), [1.5, 2]);
});
test('managed letting: Taipei cuts both property taxes by 40%, at most 10,000 each; New Taipei does not', () => {
  const t = LL.mode('agent', x), n = LL.mode('agent', { ...x, city: '新北市' }), big = LL.mode('agent', { ...x, land: 500 });
  near(t.house, 5400); near(t.land, 12000); near(t.fee, 34500); near(n.house, 9000); near(n.land, 20000); near(big.land, 40000);
});
test('social housing: lower rent, no fee, repair subsidy; leasing has no empty months and pays the health premium', () => {
  const s = LL.mode('social', x), l = LL.mode('lease', x);
  near(s.less, 36000); near(s.empty, 13500); near(s.fee, 0); near(s.upkeep, 2000); near(s.land, 4000);
  near(l.empty, 0); near(l.got, 288000); near(l.upkeep, 0); near(l.health, 288000 * .0211); near(LL.mode('lease', { ...x, rent: 24000 }).health, 0);
  assert.deepEqual([39000, 40000].map(rent => LL.mode('social', { ...x, rent }).ok), [true, false]); assert.deepEqual([35000, 36000].map(rent => LL.mode('lease', { ...x, city: '新北市', rent }).ok), [true, false]);
});
test('the parts always add up to the market rent, also when nothing is left', () => {
  for (const city of ['台北市', '新北市']) for (const rent of [5000, 20000, 35000, 150000]) for (const o of [{}, { vacancy: 12, dues: 3000 }, { rate: 40, filed: false, tier: 3 }])
    for (const m of LL.all({ ...x, city, rent, ...o })) { near(m.net + m.tax + m.fee + m.upkeep + m.empty + m.less, rent * 12, 1e-5); near(m.tax, m.income + m.house + m.land + m.health); assert.ok(m.income >= 0); }
});
test('other cities use their own house tax steps: five steps where the first home has its own rate', () => {
  const north = load('taoyuan-hsinchu'), south = load('tainan-kaohsiung'), pc = (m, city, filed) => Array.from({ length: m.tiers(city) }, (_, tier) => m.LL.mode('self', { ...x, city, tier, filed }).housePc);
  assert.deepEqual(pc(north, '桃園市', false), [3.2, 3.8, 4.2, 4.8]); assert.deepEqual(pc(north, '新竹市', false), [2.6, 3.2, 3.2, 3.8, 4.8]);
  assert.deepEqual(pc(south, '台南市', false), [2.6, 3.8, 4.2, 4.8]); assert.deepEqual(pc(south, '高雄市', true), [1.5, 1.5, 2, 2.4]); assert.equal(south.LL.mode('social', { ...x, city: '高雄市', tier: 0 }).housePc, 1.2);
});

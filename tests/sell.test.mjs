import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const LS = vm.runInThisContext(readFileSync(new URL('../web/app/linkstats.js', import.meta.url), 'utf8') + '\nLS');
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);

test('land value increment tax: three levels, the long-holding table, price adjustment and the own-home rate', () => {
  const tax = (now, months, over) => LS.landTax({ now, then: 100, months, ...over }).landTax;
  // 逐級算：第一個 100 課 20%，第二個 100 課 30%，再上去 40%。
  near(tax(180, 100), 16); near(tax(250, 100), 20 + 15); near(tax(400, 100), 20 + 30 + 40);
  // 持有超過 20、30、40 年，超過 20% 的部分減 20%、30%、40%。
  for (const [months, k] of [[240, 1], [241, .8], [360, .8], [361, .7], [480, .7], [481, .6]]) { near(tax(250, months), 20 + 50 * (.2 + .1 * k)); near(tax(400, months), 20 + 100 * (.2 + .1 * k) + 100 * (.2 + .2 * k)); near(tax(180, months), 16); }
  near(tax(200, 100), 100 * .3 - 10); near(tax(199.999999, 100), 20, 1e-5); near(tax(300, 100), 200 * .4 - 30); // 剛好 1 倍、2 倍，兩級算法相接
  near(tax(400, 500, { self: true }), 30); near(tax(180, 100, { cpi: 1.5 }), 6); near(tax(120, 100, { cpi: 1.5 }), 0); assert.deepEqual([LS.landTax({ now: 400, then: 100, months: 500 }).landRate, LS.landTax({ now: 400, then: 100, months: 500, self: true }).landRate], [32, 10]);
  near(LS.landTax({ now: 100, then: 0, months: 10 }).landTax, 40); // 沒有前次現值時全部是漲價
});
test('loan left: the same as paying month by month', () => {
  let x = 1000; const pay = LS.grace(1000, 2.4, 0).after / 1e4; for (let k = 0; k < 96; k++) x = x * 1.002 - pay;
  near(LS.left(1000, 2.4, 96), x, 1e-6); near(LS.left(1000, 2.4, 0), 1000); assert.equal(LS.left(1000, 2.4, 360), 0); assert.equal(LS.left(1000, 2.4, 400), 0); near(LS.left(1000, 0, 90), 750);
});
test('seller: the parts add up to the price, and land gains are not taxed twice', () => {
  const x = { price: 2000, cost: 1500, debt: 600, months: 48, landNow: 400, landThen: 200, cpi: 1.25 }, r = LS.sellNet(x);
  near(r.fee, 80); near(r.rise, 150); near(r.landTax, 30); near(r.taxable, 2000 - 1500 - 80 - 150); near(r.incomeTax, 270 * .35); near(r.net + r.fee + r.landTax + r.incomeTax + r.debt, 2000);
  assert.deepEqual([24, 25, 60, 61, 120, 121].map(months => Math.round(100 * LS.sellNet({ ...x, months }).incomeTax / 270)), [45, 35, 35, 20, 20, 15]);
  const own = LS.sellNet({ ...x, price: 2600, months: 72, self: true }), early = LS.sellNet({ ...x, price: 2600, months: 71, self: true });
  near(own.incomeTax, (2600 - 1500 - 104 - 150 - 400) * .1); assert.equal(own.relief, true); near(own.landTax, 15); assert.equal(early.relief, false); near(early.incomeTax, 846 * .2);
  near(LS.sellNet({ ...x, price: 1500 }).incomeTax, 0); near(LS.sellNet({ ...x, debt: 1900 }).net, 2000 - 80 - 30 - 94.5 - 1900); assert.ok(LS.sellNet({ ...x, debt: 1900 }).net < 0);
  near(LS.gainTax({ cost: 1500, sale: 2000, fee: 80, months: 48 }), 420 * .35); // 「買或租」沒有土地資料，不減
});
test('seller: a home bought before 2016 pays income tax on the building part only', () => {
  const r = LS.sellNet({ price: 2000, cost: 1000, debt: 0, months: 200, old: true, self: true, landNow: 360, landThen: 360, cpi: 1, house: 40, income: 20 });
  near(r.part, .1); near(r.incomeTax, 920 * .1 * .2); assert.equal(r.relief, false); near(LS.sellNet({ price: 900, cost: 1000, debt: 0, months: 200, old: true, landNow: 360, landThen: 360, cpi: 1, house: 40, income: 20 }).incomeTax, 0);
});

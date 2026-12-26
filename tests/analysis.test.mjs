import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import vm from 'node:vm';
import { openD1, migrate } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { importBatch, priceIndex } from '../src/store.js';
import { runFetch, backoff } from '../tools/fetch-sources.mjs';
import { COST_API } from '../tools/costs.mjs';
import { parseTaipeiRentIndex, parseNationalCpi } from '../tools/rentindex.mjs';

backoff.ms = 1;
const fx = n => { const b = readFileSync(new URL('fixtures/' + n, import.meta.url)); return (n.endsWith('.gz') ? gunzipSync(b) : b).toString('utf8'); };
const rent = fx('taipei-rent-index.csv'), cpi = fx('national-cpi.xml.gz');
Object.assign(globalThis, { CITIES: ['台北市', '新北市'], ID: { 台北市: 'taipei', 新北市: 'ntpc' } }); // 平常由 tools/site.mjs 放在程式前面
const LS = vm.runInThisContext(readFileSync(new URL('../web/app/linkstats.js', import.meta.url), 'utf8') + '\nLS');
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);

// ---------- 房租指數與物價的來源 ----------
test('taipei rent index: every month since 1981, checked against the printed growth and the yearly averages', () => {
  const v = parseTaipeiRentIndex(rent); assert.equal(v.size, 551); assert.deepEqual([v.get('1981-01'), v.get('2026-11')], [{ rent: 46.2 }, { rent: 108.52 }]);
  assert.throws(() => parseTaipeiRentIndex(rent.replace('"115年 11月",108.52', '"115年 11月",180.52')), /yearly growth/);
  assert.throws(() => parseTaipeiRentIndex(rent.replace(/^"100年 5月".*\r?\n/m, '')), /2011-06 follows 2011-04/);
  assert.throws(() => parseTaipeiRentIndex(rent.replace(/^"100年",[\d.]+/m, '"100年",12.3')), /average to the year/);
  assert.throws(() => parseTaipeiRentIndex(rent.replaceAll('63000', '65000')), /bad row/);
  assert.throws(() => parseTaipeiRentIndex('<html>'), /unexpected columns/);
});
test('national: total and rent only, and a changed base year is refused', () => {
  const v = parseNationalCpi(cpi); assert.equal(v.size, 551); assert.deepEqual(v.get('2026-11'), { all: 112.95, rent: 111.61 });
  assert.throws(() => parseNationalCpi(cpi.replaceAll('民國110年', '民國115年')), /base is 115年/);
  assert.throws(() => parseNationalCpi(cpi.replaceAll('<Item>1.房租(', '<Item>1.租金(')), /has no rent/);
});

const T = 'https://tsis.dbas.gov.taipei/statis/webMain.aspx?funid=1', W = 'https://ws.dgbas.gov.tw/x.xml', list = u => JSON.stringify({ result: { distribution: [{ resourceDownloadUrl: u }] } });
const pages = { [COST_API(131825)]: list(T), [COST_API(6019)]: list(W), [T]: rent, [W]: cpi };
const web = (over = {}) => async u => { const x = { ...pages, ...over }[u]; return x == null ? new Response('', { status: 404 }) : new Response(x); };
const now = new Date('2026-12-22T09:30:00Z'), sources = ['rentindex-taipei', 'rentindex-national'];
test('fetch, import, read back; a rerun sends nothing and a restated month sends only that month', async () => {
  const db = openD1(); migrate(db);
  const posted = [], api = async (m, p, b) => {
    if (m === 'GET') { const x = await worker.fetch(new Request('https://h' + p), { HOUSING_DB: db }); return { status: x.status, body: await x.json() }; }
    posted.push([p, b]); return { status: 201, body: p.endsWith('batches') ? await importBatch(db, b) : {} };
  }, sent = () => posted.filter(x => x[0].endsWith('batches')).map(x => [x[1].metric, x[1].period]);
  const r = await runFetch({ now, sources, api, fetchImpl: web() });
  assert.deepEqual(sources.map(s => [r.sources[s].batches.length, r.sources[s].batches.every(b => b.status === 'verified')]), [[551, true], [551, true]]);
  const d = (await priceIndex(db)).rents;
  assert.deepEqual([d.taipei.base, d.taipei.values.rent.at(-1), d.national.values.all.at(-1), d.national.values.rent.at(-1)], [2021, 108.52, 112.95, 111.61]);
  posted.length = 0; await runFetch({ now, sources, api, fetchImpl: web() }); assert.deepEqual(sent(), []);
  await runFetch({ now, sources, api, fetchImpl: web({ [T]: rent.replace('"115年 11月",108.52', '"115年 11月",108.53') }) }); assert.deepEqual(sent(), [['taipei_rent_index', '2026-11']]);
});
test('a failing source is reported on its own, and nothing runs until the site lists the metric', async () => {
  const r = await runFetch({ now, sources, rentIndex: true, dryRun: true, since: '2026-01', fetchImpl: web({ [W]: '<html>' }) });
  assert.deepEqual(sources.map(s => [r.sources[s].built.length, r.sources[s].checks]), [[11, 0], [0, 1]]);
  const off = await runFetch({ now, sources, dryRun: true, fetchImpl: web() }); assert.match(off.sources['rentindex-national'].notes[0], /略過/);
});

// ---------- 計算 ----------
const wave = (n, fn, k0 = 2010 * 4) => new Map(Array.from({ length: n }, (_, i) => [k0 + i, fn(i)]));
let seed = 1; const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - .5; };
test('months become quarters only when all three are there', () => {
  const P = ['2025-01', '2025-02', '2025-03', '2025-04', '2025-05', '2025-06', '2025-07'], V = [1, 2, 6, 4, null, 5, 9];
  assert.deepEqual([...LS.monthly(P, V, 'sum')], [[8100, 9]]); assert.deepEqual([...LS.monthly(P, V, 'mean')], [[8100, 3]]); assert.deepEqual([...LS.monthly(P, V, 'end')], [[8100, 6]]);
  assert.deepEqual([LS.qi('2025Q1'), LS.qi('2025-12'), LS.qs(8103)], [8100, 8103, '2025Q4']);
});
test('a real lead is found at the right lag, unrelated noise is not, and results repeat', () => {
  // The yearly change of y follows the yearly change of x three quarters later. z has nothing to do with either.
  const n = 80, dx = Array.from({ length: n }, () => 3 * noise()), x = [], y = [], z = [];
  for (let i = 0; i < n; i++) { x[i] = (x[i - 4] ?? 60) + dx[i]; y[i] = (y[i - 4] ?? 100) * Math.exp((i > 2 ? dx[i - 3] : 0) / 50 + noise() / 400); z[i] = (z[i - 4] ?? 100) * Math.exp(noise() / 20); }
  const s = { 甲: { ltv: wave(n, i => x[i]), sale: wave(n, i => y[i]), hpi: wave(n, i => z[i]) } }, run = () => LS.relations(s, [['ltv', 'sale'], ['ltv', 'hpi']]);
  const [hit, miss] = run(); assert.deepEqual([hit.best.lag, hit.k, miss.k], [3, 'yes', 'no']); assert.ok(hit.best.r > .9 && hit.q < .05 && miss.q > .1);
  assert.deepEqual(run().map(o => [o.p, o.q, o.best]), [hit, miss].map(o => [o.p, o.q, o.best]));
  assert.equal(LS.relations({ 甲: { ltv: wave(20, i => i), sale: wave(20, i => i + 1) } }, [['ltv', 'sale']]).length, 0); // too short to judge
});
test('difficulty: rank within the last forty quarters, ties count half, direction respected', () => {
  const s = wave(60, i => i); assert.deepEqual(LS.rank(s, 2010 * 4 + 59, 1), { pc: 100, n: 40 }); assert.equal(LS.rank(s, 2010 * 4 + 59, -1).pc, 0);
  assert.equal(LS.rank(wave(40, () => 5), 2010 * 4 + 39, 1).pc, 50); assert.equal(LS.rank(wave(11, i => i), 2010 * 4 + 10, 1), null);
});
test('buy or rent: yearly cost curves match an independent wealth comparison', () => {
  const x = { price: 2400, yield: 2.4, ltv: 70, rate: 2.4, term: 30, invest: 2, hold: .5, buyCost: 2, sellCost: 4, rentUp: 1, up: 1, self: true }, r = LS.buyOrRent(x), pay = 1680 * .002 / (1 - 1.002 ** -360);
  near(r.buy, pay + 1); near(r.rent, 4.8); near(r.down, 720); assert.equal(r.path.length, 241); near(r.path[0][0], 2400 * .06); near(r.path[0][1], 0); // moving out at once costs both fees
  // Independent check: both sides spend the same each month and invest what is left over; the gap in wealth is the gap in cost.
  let debt = 1680, owner = 0, tenant = 720 + 48; const g = 1.02 ** (1 / 12);
  for (let k = 0; k < 120; k++) { debt = debt * 1.002 - pay; const d = pay + 1 - 4.8 * 1.01 ** Math.floor(k / 12); tenant = tenant * g + Math.max(d, 0); owner = owner * g + Math.max(-d, 0); }
  near((2400 * 1.01 ** 10 * .96 - debt + owner) - tenant, r.path[120][1] - r.path[120][0], 1e-6);
  const [from, to] = r.better.at(-1); assert.equal(to, 240); assert.ok(r.path[from][0] < r.path[from][1] && r.path[from - 1][0] >= r.path[from - 1][1]);
  assert.deepEqual(LS.buyOrRent({ ...x, up: -3 }).better, []); near(LS.buyOrRent({ ...x, rate: 0 }).buy, 1680 / 360 + 1);
  const paidOff = LS.buyOrRent({ ...x, term: 5 }, 10); near(paidOff.path[120][0] - paidOff.path[119][0] * g, 1 - 2400 * (1.01 ** 10 - 1.01 ** (119 / 12) * g) * .96, 1e-6); // after the loan only the holding cost is paid
});
test('capital gains tax: rate by years held, own-home relief from year six, no tax on a loss', () => {
  const t = (months, self, sale = 3000) => LS.gainTax({ cost: 2000, sale, fee: 100, months, self }); // gain 900
  assert.deepEqual([1, 24, 25, 60, 61, 120, 121].map(m => +t(m).toFixed(6)), [405, 405, 315, 315, 180, 180, 135]);
  near(t(71, true), 180); near(t(72, true), 50); near(t(240, true), 50); near(t(72, true, 2500), 0); near(t(12, false, 2050), 0);
  near(LS.gainTax({ cost: 2000, sale: 3000, fee: 0, months: 12 }), 970 * .45); near(LS.gainTax({ cost: 500, sale: 800, fee: 0, months: 12 }), 276 * .45); // 3% of the price, at most 30
  const x = { price: 2400, yield: 2.4, ltv: 70, rate: 2.4, term: 30, invest: 2, hold: .5, buyCost: 2, sellCost: 4, rentUp: 1, up: 5, self: true }, own = LS.buyOrRent(x), other = LS.buyOrRent({ ...x, self: false });
  const sale = 2400 * 1.05 ** 3; near(own.tax[36], (sale * .96 - 2448) * .35); near(own.tax[36], other.tax[36]); near(own.tax[0], 0);
  near(other.path[84][0] - own.path[84][0], other.tax[84] - own.tax[84], 1e-6); near(other.path[84][1], own.path[84][1]);
});
test('starting cash: buyer items add up and the income follows the one-third guide', () => {
  const b = LS.entry({ price: 2000, ltv: 70, rate: 2.4, deed: 6, scrivener: .95 });
  near(b.down, 600); near(b.loan, 1400); near(b.pledge, 1.68); near(b.stamp, 4); near(b.agentBuy, 40); near(b.agentSell, 80); near(b.agentBuy + b.agentSell, b.agentCap); near(b.agentCap, 120);
  near(b.direct, b.first - 40); near(b.costs, 100 * (40 + 6 + 4 + 1.68 + .95) / 2000); near(b.pay, 1e4 * 1400 * .002 / (1 - 1.002 ** -360), 1e-6); near(b.income, b.pay * 3, 1e-6); near(b.interest, 28000, 1e-6); near(b.capital + b.interest, b.pay, 1e-6); near(b.month, b.pay + 10e4 / 12, 1e-6); near(b.first, 600 + 40 + 6 + 4 + 1.68 + .95);
  const x = { price: 8000, ltv: 70, rate: 2.4, deed: 6, scrivener: .95 }, capped = LS.entry({ ...x, cap: 40 }), free = LS.entry(x); // 高價住宅的貸款上限
  near(capped.loan, 3200); near(capped.extra, 2400); near(capped.down - free.down, 2400); near(capped.pay / free.pay, 4 / 7); near(free.extra, 0); near(LS.entry({ ...x, ltv: 35, cap: 40 }).loan, 2800); // 平均已經低於上限時不變
});
test('grace period: interest only first, then the whole loan over the years left', () => {
  const g = LS.grace(1400, 2.4), base = LS.grace(1400, 2.4, 0), b = LS.entry({ price: 2000, ltv: 70, rate: 2.4, deed: 6, scrivener: .95 });
  near(g.interest, 28000, 1e-6); near(base.after, b.pay, 1e-6); near(g.after, 1e4 * 1400 * .002 / (1 - 1.002 ** -324), 1e-6); assert.ok(g.after > base.after && g.total > base.total);
  let left = 1400, paid = 0; for (let k = 0; k < 360; k++) { const i = left * .002, pay = k < 36 ? i : g.after / 1e4; paid += i; left += i - pay; } near(left, 0, 1e-6); near(paid, g.total, 1e-6); // 逐月攤還到第 30 年剛好還完
  near(LS.grace(1400, 0).total, 0, 1e-9);
});
test('builder: the parts add up to the price, land is what is left, and building cost follows the 2.5% rule', () => {
  const x = { sale: 100, build: 16, ads: [3, 7], admin: [1.5, 3], tax: [.5, 1.2], design: [2, 3], profit: [14, 26], years: 3, interest: 3 }, b = LS.builder(x);
  near(b.land + b.build + b.interest + b.design[0] + b.ads[0] + b.admin[0] + b.profit[0], 100, 1e-6); near(b.ads[0], 5); near(b.design[0], .4); near(b.profit[0], 100 - 100 / 1.2);
  const part = b.land / (b.land + 16), i = .09 * (part + (1 - part) / 2); near(b.land, 100 / 1.2 / (1 + i) - (16 + .4 + 5 + 3.1), 1e-6); // 土地開發分析法
  assert.ok(b.landRange[0] < b.land && b.land < b.landRange[1]);
  near(LS.indexed(100, 1.02), 100); near(LS.indexed(100, 1.098), 107.3); near(LS.indexed(100, .9), 92.5);
});
test('estimated yield is fitted to the actual quarters; missing data gives no page', () => {
  const s = { rent: wave(60, () => 100), hpi: wave(60, i => i < 50 ? 50 : 100), yield: new Map([56, 57, 58, 59].map(i => [2010 * 4 + i, 2.4])) }, y = LS.yields(s);
  near(y.est.get(2010 * 4), 4.8); near(y.error, 0); assert.equal(y.n, 4); assert.equal(LS.yields({ ...s, yield: new Map() }), null);
  assert.equal(LS.build({}), null); near(LS.growth(wave(41, i => 1.02 ** (i / 4))), 2, 1e-9);
});

// ---------- 市場溫度計 ----------
test('thermometer: weights, five lights, and cancellations count the other way round', () => {
  assert.deepEqual([0, 19.9, 20, 40, 60, 80, 100].map(LS.light), ['cold', 'cold', 'cool', 'mid', 'warm', 'hot', 'hot']);
  const up = wave(60, i => 1000 + i), price = wave(60, i => 100 * 1.0002 ** (i * i)), cases = wave(16, i => 10 + i, 2010 * 4 + 44), cancel = wave(16, i => 10 + i, 2010 * 4 + 44), K = 2010 * 4 + 59;
  const o = LS.thermo({ sale: up, hpi: price, cases, cancel });
  assert.equal(o.K, K); assert.deepEqual(o.items.map(i => [i.id, i.pc, i.light, i.late]), [['sale', 100, 'hot', false], ['hpi', 100, 'hot', false], ['cases', 100, 'hot', false], ['cancel', 0, 'cold', false]]);
  near(o.score, 500 / 6); assert.equal(o.light, 'hot'); near(o.lo, 75); near(o.hi, 100); assert.equal(o.robust, false); // 一樣重是 75，拿掉解約是 100
  const n = LS.thermo({ sale: up, hpi: price, cases }); near(n.score, 100); assert.equal(n.items.length, 3); assert.equal(n.robust, true);
});
test('thermometer: a late source lends its previous quarter, only for the newest light, and never further back', () => {
  const sale = wave(60, i => 1000 + i), full = wave(60, i => 100 * 1.0002 ** (i * i)), cut = n => new Map([...full].slice(0, 60 - n)), cases = wave(20, i => 10 + i, 2010 * 4 + 40), K = 2010 * 4 + 59;
  const one = LS.thermo({ sale, hpi: cut(1), cases }); assert.equal(one.K, K); assert.deepEqual(one.items.map(i => [i.id, i.q, i.late]), [['sale', K, false], ['hpi', K - 1, true], ['cases', K, false]]);
  const two = LS.thermo({ sale, hpi: cut(2), cases }); assert.equal(two.K, K - 1); assert.equal(two.items.find(i => i.id === 'hpi').q, K - 2);
  const gap = new Map(full); gap.delete(K - 10); const g = LS.thermo({ sale, hpi: gap, cases }); assert.equal(g.hist.some(([k]) => k === K - 10), false); assert.equal(g.hist.some(([k]) => k === K - 11), true);
  assert.equal(LS.thermo({ sale: wave(10, i => i + 1), hpi: wave(10, i => i + 1), cases }), null); // 太短不給燈號
});
test('thermometer: the early years carry fewer items', () => {
  const o = LS.thermo({ sale: wave(60, i => 1000 + i), hpi: wave(60, i => 100 * 1.0002 ** (i * i)), cases: wave(20, i => 10 + i, 2010 * 4 + 40) });
  assert.deepEqual(o.parts(2010 * 4 + 40).map(p => p[0]), ['sale', 'hpi']); assert.deepEqual(o.parts(o.K).map(p => p[0]), ['sale', 'hpi', 'cases']);
});

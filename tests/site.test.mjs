// dist/ 的網站：由 web/ 產生、六個分區齊全、資料檔完整、網址可用。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import worker, { PAGES } from '../src/worker.js';
import { TAIPEI_DISTRICTS, NTPC_DISTRICTS } from '../src/registry.js';
import { REGIONS, CITY, build, completeness } from '../tools/site.mjs';

const root = new URL('../', import.meta.url), read = f => readFileSync(new URL(f, root), 'utf8'), json = f => JSON.parse(read(f));
const FEEDS = ['ages', 'buyers', 'deals', 'income', 'index', 'land', 'layouts', 'loanareas', 'mortgage', 'people', 'prices', 'prices-all', 'renewal', 'rents', 'series', 'snapshot', 'supply', 'transfers', 'typeareas', 'types'];

test('dist/ is what tools/site.mjs builds from web/, with one version everywhere', () => {
  for (const [f, text] of Object.entries(build())) assert.ok(read('dist/' + f) === text, `dist/${f} is stale: run node tools/site.mjs`);
  const v = json('package.json').version; assert.match(read('wrangler.toml'), new RegExp(`RE_APP_VERSION = "${v}"`)); assert.ok(read('dist/index.html').includes(`main.js?v=${v}`));
  assert.ok(!/\/\*(REGIONS|NAMES)\*\//.test(read('dist/main.js')));
});
test('every region has all its data files, and nothing else is published', () => {
  const want = ['index.html', 'main.js', 'style.css', 'data/nation.json', ...REGIONS.flatMap(r => [`app-${r.key}.js`, ...FEEDS.map(f => `data/${r.key}/${f}.json`)])].sort();
  assert.deepEqual(readdirSync(new URL('dist/', root), { recursive: true }).filter(f => statSync(new URL('dist/' + f, root)).isFile()).sort(), want);
  for (const r of REGIONS) for (const f of FEEDS) { const d = json(`dist/data/${r.key}/${f}.json`); if (f !== 'typeareas') assert.equal(d.complete, true, r.key + ' ' + f); }
});
test('maps cover the districts of each city, and city names match the order of the map', () => {
  const count = { newtaipei: 29, taipei: 12, keelung: 7, taoyuan: 13, hsinchu: 3, hsinchucounty: 13, taichung: 29, tainan: 37, kaohsiung: 38 };
  for (const r of REGIONS) {
    const geo = json(`web/geo/${r.key}.json`); assert.deepEqual([...r.cities].sort(), [...r.show].sort());
    r.cities.forEach((c, i) => assert.equal(geo.filter(g => g.c === i).length, count[c], r.key + ' ' + c));
    assert.equal(new Set(geo.map(g => g.n)).size, geo.length, 'district names repeat in ' + r.key);
    const names = new Set([...geo.map(g => g.n), ...r.cities.map(c => CITY[c].name)]);
    for (const a of Object.keys(json(`dist/data/${r.key}/prices.json`).areas)) assert.ok(names.has(a), r.key + ' has prices for unknown ' + a);
    for (const c of r.cities) assert.ok(json(`dist/data/${r.key}/prices.json`).areas[CITY[c].name], r.key + ' lacks city prices for ' + c);
  }
  const two = json('web/geo/taipei-newtaipei.json'); assert.deepEqual(two.filter(g => g.c === 1).map(g => g.n).sort(), [...TAIPEI_DISTRICTS].sort()); assert.deepEqual(two.filter(g => g.c === 0).map(g => g.n).sort(), [...NTPC_DISTRICTS].sort());
});
test('a city shows the same numbers in every region it belongs to', () => {
  const pick = (r, c) => { const n = CITY[c].name, p = json(`dist/data/${r}/prices.json`).areas[n], s = json(`dist/data/${r}/series.json`).series.taipei_monthly_transfers; return JSON.stringify([p, s.values[n]?.filter(v => v != null).slice(-60)]); };
  for (const c in CITY) { const all = REGIONS.filter(r => r.cities.includes(c)).map(r => pick(r.key, c)); assert.equal(new Set(all).size, 1, c); }
});
test('page addresses: the national map and the six regions answer with the site, other addresses are unchanged', async () => {
  assert.deepEqual([...PAGES].sort(), ['/taiwan', ...REGIONS.map(r => '/' + r.key)].sort());
  const env = { ASSETS: { fetch: r => new Response(new URL(r.url).pathname) } }, get = (p, method = 'GET') => worker.fetch(new Request('https://example.test' + p, { method }), env);
  for (const p of PAGES) assert.equal(await (await get(p)).text(), '/');
  for (const p of ['/', '/style.css', '/data/taichung/prices.json', '/nowhere']) assert.equal(await (await get(p)).text(), p);
  const slash = await get('/taichung/?a=1'); assert.deepEqual([slash.status, slash.headers.get('location')], [308, '/taichung?a=1']);
});
test('Taoyuan shows its official price index next to our estimate, the same in both regions', () => {
  const [a, b] = ['taoyuan-hsinchu', 'taipei-newtaipei-taoyuan'].map(r => json(`dist/data/${r}/index.json`).series);
  for (const k of ['taoyuan_official', 'taoyuan_official_quarter']) {
    assert.deepEqual(a[k], b[k]); assert.ok(!a[k].est);
    for (const [n, v] of Object.entries(a[k].values)) { assert.equal(v.length, a[k].periods.length, n); assert.equal(v[0], 100, n); assert.ok(v.every(x => x > 50 && x < 400), n); }
  }
  assert.equal(a.taoyuan.est, true); assert.equal(a.taoyuan_official.values['全市'][a.taoyuan_official.periods.indexOf('2026-09')], 149.79);
});
test('data completeness on the national map: nine cities, 27 items, from the files the pages read', () => {
  const rows = completeness(); assert.equal(rows.length, 9); assert.deepEqual(rows.map(r => r[0]), ['keelung', 'taipei', 'newtaipei', 'taoyuan', 'hsinchu', 'hsinchucounty', 'taichung', 'tainan', 'kaohsiung']);
  assert.deepEqual(rows[1], ['taipei', 100, [], []]);
  for (const [c, p, none, part] of rows) { assert.equal(p, Math.round((27 - none.length - part.length / 2) / 27 * 100), c); assert.ok(part.every(x => x[1]), c + ' lacks a reason'); }
  assert.ok(read('dist/main.js').includes('COVER = ' + JSON.stringify(rows)));
});
test('central social homes are counted for every city outside Taipei and New Taipei', () => {
  for (const r of REGIONS) { const a = json(`dist/data/${r.key}/renewal.json`).social.central.areas, geo = json(`web/geo/${r.key}.json`);
    r.cities.forEach((c, i) => assert.ok(geo.filter(g => g.c === i).reduce((s, g) => s + Object.values(a[g.n] || {}).reduce((t, v) => t + v[1], 0), 0) > 0, r.key + ' ' + c)); }
});

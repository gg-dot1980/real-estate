#!/usr/bin/env node
// 抓七個縣市的新資料，寫進 data/cities/。以雙北的資料檔為準：雙北有新的一期、而某個縣市還沒有，才去抓那個來源。
//   node tools/city-fetch.mjs --work 暫存資料夾 [--city taichung,tainan] [--source lvr,people] [--force] [--jobs 3]
//   --force 不管有沒有新的一期都重抓。結果寫在 暫存資料夾/city-fetch.json，有失敗時結束代碼是 2（其他縣市照樣存）。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { OTHERS, Store, districtsOf, loadExtra, nameOf, saveExtra, toIndex, toPeriod, unitOf } from './city-store.mjs';
import { HOME } from './city-feeds.mjs';
import { UNKNOWN, writeSlot } from './city-slot.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const LVR = ['home_sales', 'home_unit_price', 'home_unit_price_mean', 'home_total_price', 'home_type_sales', 'home_type_price', 'home_size_price', 'home_age_price', 'home_rentals', 'home_rent_unit', 'home_rent_total', 'home_rent_yield', 'home_rent_yield_price', 'home_rent4_unit', 'home_rent4_total', 'home_rent4_yield', 'home_rent4_yield_price'];
const WITH_UNKNOWN = ['home_sales', 'home_type_sales', 'home_unit_price']; // 新竹市判斷不出行政區的件數，只在這幾項用得到
const last = s => s?.periods.at(-1);
// back：重讀最近幾期，收錄來源的修訂。home：雙北的最新一期。
export const PLAN = {
  lvr: { metrics: LVR, back: 18, home: f => f('prices').periods.at(-1) },
  landreg: { metrics: ['city_transfer_causes'], back: 12, home: f => last(f('transfers')) },
  people: { metrics: ['households', 'population', 'population_moves'], back: 1, home: f => last(f('people')) },
  permit: { metrics: ['home_permit_floor', 'home_permit_cases'], back: 12, home: f => last(f('supply').series.home_permit_floor) },
  unsold: { metrics: ['unsold_new_homes', 'low_use_homes'], back: 2, home: f => last(f('supply').series.unsold_new_homes) },
  jcic: { metrics: ['new_mortgage_ltv', 'new_mortgage_rate'], back: 8, home: f => last(f('mortgage').series.new_mortgage_ltv) },
  loanarea: { metrics: ['district_loan_amount', 'district_loan_ratio', 'district_loan_rate'], back: 8, home: f => last(f('loanareas')) },
  buyers: { metrics: ['buyer_age', 'buyer_income', 'buyer_home_age'], back: 8, home: f => last(f('buyers').series.buyer_age) },
  newcases: { metrics: ['presale_list_cases', 'presale_list_homes'], back: 8, home: f => last(f('supply').newcases.ntpc_presale_list_cases) },
  landcity: { metrics: ['city_land_change'], back: 1, home: f => last(f('land').series.city_land_change) },
  survey: { metrics: ['household_income'], back: 1, home: f => last(f('income').survey) }, tax: { metrics: ['district_income'], back: 1, home: f => last(f('income').tax) },
  jobless: { metrics: ['unemployment_rate'], back: 2, home: f => last(f('income').jobless) }, owners: { metrics: ['extra_home_owners'], back: 1, home: f => last(f('income').owners) },
  housetax: { metrics: ['house_tax_cases', 'house_tax_amount', 'home_tax_kind_cases', 'home_tax_kind_amount'], back: 1, home: f => last(f('income').housetax.cases) },
};
const monthOf = p => ({ '': y => `${y}-01`, H: p => `${p.slice(0, 4)}-${p[5] === '1' ? '01' : '07'}`, Q: p => `${p.slice(0, 4)}-${String(+p[5] * 3 - 2).padStart(2, '0')}`, '-': p => p })[unitOf(p)](p);
export const sinceOf = (have, back) => monthOf(toPeriod(toIndex(have) - back + 1, unitOf(have)));
const behind = (a, b) => unitOf(a) === unitOf(b) ? toIndex(a) < toIndex(b) : monthOf(a) < monthOf(b);
const homeFeed = (files = {}) => k => files[k] ||= JSON.parse(readFileSync(join(root, `dist/data/${HOME}/${k}.json`), 'utf8'));
// 某個來源在某縣市存到哪一期。同一個來源有兩種期別時（待售半年、低度使用半年度），看和雙北同單位的那個。
const latest = (store, { metrics }, newest) => metrics.map(m => store.span(m)?.[1]).filter(p => p && unitOf(p) === unitOf(newest)).sort().at(-1);
export function behindOf(cities = OTHERS, sources = Object.keys(PLAN)) {
  const feed = homeFeed(), out = [];
  for (const source of sources) for (const city of cities) { const newest = PLAN[source].home(feed), have = latest(Store.load(city), PLAN[source], newest); if (behind(have, newest)) out.push({ city, source, have, home: newest }); }
  return out;
}

// 一次執行產生的批次 → 資料列。只留這個縣市的地區；全國和新北的列是另外存的。
export function rowsOf(batches, city) {
  const out = {}, own = new Set([nameOf(city), ...districtsOf(city)]), full = a => city === 'keelung' && a !== nameOf(city) ? '基隆' + a : a;
  for (const b of batches) {
    const m = b.metric.replace(/^ntpc_presale_list_/, 'presale_list_'), x = out[m] ||= { rows: [], covers: [] }; x.covers.push(b.period);
    for (const r of b.rows) { const area = full(r.area); if (own.has(area) || (r.area === UNKNOWN && WITH_UNKNOWN.includes(m))) x.rows.push({ area, segment: r.segment || 'all', period: b.period, value: r.value, sample: r.sample ?? null }); }
  }
  // 近 4 季的統計，最前面兩季的檔案沒有讀全，用原來的數字。
  for (const m of ['home_type_sales', 'home_type_price', 'home_size_price', 'home_age_price', 'home_rent4_unit', 'home_rent4_total', 'home_rent4_yield', 'home_rent4_yield_price']) if (out[m]) { const first = [...new Set(out[m].covers)].sort().slice(0, 2); out[m] = { rows: out[m].rows.filter(r => !first.includes(r.period)), covers: out[m].covers.filter(p => !first.includes(p)) }; }
  // 新竹市有判斷不出行政區的案子，所以新竹縣市另外存全市（縣）合計，用整批的列加總。
  if (city.startsWith('hsinchu')) for (const b of batches) if (b.metric.startsWith('ntpc_presale_list_')) out[b.metric.slice(5)].rows.push({ area: nameOf(city), segment: 'all', period: b.period, value: b.rows.reduce((s, r) => s + r.value, 0), sample: null });
  return out;
}

const homesOf = (homes, city) => Object.fromEntries(Object.entries(homes).map(([s, h]) => [s, { ...h, areas: Object.fromEntries(Object.entries(h.areas).map(([a, v]) => [city === 'keelung' ? '基隆' + a : a, v])) }]));
const run = (args, env) => new Promise(done => { const p = spawn(process.execPath, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'pipe'] }); let err = ''; p.stderr.on('data', d => { err = (err + d).slice(-2000); }); p.on('close', code => done({ code, err })); });

async function main() {
  const argv = process.argv.slice(2), arg = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; }, pick = (n, all) => { const v = arg(n)?.split(','); if (v?.some(x => !all.includes(x))) throw new Error(`${n} 只能是 ${all.join(', ')}`); return v || all; };
  if (!arg('--work')) throw new Error('要給 --work 暫存資料夾');
  const work = resolve(arg('--work')), cities = pick('--city', OTHERS), sources = pick('--source', Object.keys(PLAN)), force = argv.includes('--force'), cache = join(work, 'cache');
  mkdirSync(cache, { recursive: true });
  const feed = homeFeed(), report = { done: [], failed: [], current: 0 }, jobs = [];
  for (const s of sources) for (const c of cities) {
    const newest = PLAN[s].home(feed), old = latest(Store.load(c), PLAN[s], newest);
    if (!force && !behind(old, newest)) { report.current++; continue; }
    jobs.push({ s, c, since: sinceOf(old, PLAN[s].back), newest });
  }
  const slots = new Map(cities.map(c => [c, jobs.some(j => j.c === c) && writeSlot(c, join(work, 'slot', c))]));
  const one = async ({ s, c, since, newest }) => {
    const out = join(work, 'out', c, s), log = join(work, `${c}-${s}.json`); rmSync(out, { recursive: true, force: true }); rmSync(log, { force: true });
    const r = await run(['--no-warnings', '--max-old-space-size=6144', '--import', pathToFileURL(join(root, 'tools/city-cache.mjs')).href, slots.get(c), '--dry-run', '--source', s, '--since', since, '--out', out, '--report', log], { RE_CITY_CACHE: cache, NODE_USE_ENV_PROXY: '1', RE_BASE: '' });
    const notes = existsSync(log) ? JSON.parse(readFileSync(log, 'utf8')).sources[s].notes : [], batches = existsSync(out) ? readdirSync(out).map(f => JSON.parse(readFileSync(join(out, f), 'utf8'))) : [], bad = notes.filter(n => n.includes('失敗'));
    const got = rowsOf(batches, c), missing = PLAN[s].metrics.filter(m => !got[m]?.rows.length);
    if (r.code || bad.length || missing.length) { report.failed.push({ city: c, source: s, since, why: r.code ? r.err.trim().split('\n').slice(-3).join(' ') : bad.join('；') || '沒有 ' + missing.join('、') }); return; }
    const store = Store.load(c); for (const m of PLAN[s].metrics) store.put(m, got[m].rows, got[m].covers); store.save();
    const layout = batches.find(b => b.metric === 'home_layouts');
    report.done.push({ city: c, source: s, since, to: PLAN[s].metrics.map(m => store.span(m)[1]).sort().at(-1), wanted: newest, ...(layout && { layouts: { from: layout.doc.from, to: layout.doc.to, homes: homesOf(layout.doc.homes[nameOf(c)], c), builder: layout.doc.builder[nameOf(c)] } }) });
    console.log(`${nameOf(c)} ${s} ${since} 起，到 ${report.done.at(-1).to}`);
  };
  // 同一個縣市的檔案一次只由一個工作寫；第一個縣市先跑，把共用的檔案下載好。
  const queues = cities.map(c => jobs.filter(j => j.c === c && j.s !== 'buyers')).filter(q => q.length), next = queues.slice();
  const lane = async () => { while (next.length) for (const j of next.shift()) await one(j); };
  if (next.length) for (const j of next.shift()) await one(j);
  await Promise.all(Array.from({ length: +(arg('--jobs') || 2) }, lane));
  for (const j of jobs.filter(j => j.s === 'buyers')) await one(j); // 聯徵查詢網會限制次數，一個縣市一個縣市來
  // 房型格局整份更換。七個縣市要是同一段期間才換，頁面上只寫一段期間。
  const layouts = report.done.filter(d => d.layouts); if (layouts.length) {
    const extra = loadExtra(), to = layouts[0].layouts.to; if (layouts.length === OTHERS.length && layouts.every(d => d.layouts.to === to)) { for (const d of layouts) extra.layouts[d.city] = { homes: d.layouts.homes, builder: d.layouts.builder }; extra.layouts._ = { from: layouts[0].layouts.from, to }; saveExtra(extra); }
    for (const d of layouts) delete d.layouts;
  }
  writeFileSync(join(work, 'city-fetch.json'), JSON.stringify(report, null, 1) + '\n');
  for (const f of report.failed) console.log(`失敗：${nameOf(f.city)} ${f.source}：${f.why}`);
  console.log(`完成 ${report.done.length}，失敗 ${report.failed.length}，已是最新 ${report.current}`);
  if (report.failed.length) process.exitCode = 2;
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch(e => { console.error(e.message); process.exit(1); });

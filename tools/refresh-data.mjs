#!/usr/bin/env node
// 更新隨版資料 dist/data：網站的資料庫（雙北）→ 七個縣市 → 六個分區的檔案。只改檔案，不匯入、不發布。
//   NODE_USE_ENV_PROXY=1 node tools/refresh-data.mjs --base https://站台 --work 暫存資料夾
//   node tools/refresh-data.mjs --offline      不連線，只用現有的雙北檔案和 data/cities 重做一次（結果應該和現在相同）
//   --release                                  有新數字時，順便把版本號加一、頁面更新日期改成今天（台北時間）
// 過程寫在 暫存資料夾/refresh.json 和 refresh.md。結束代碼：0 完成（有沒有新數字看 changed）；2 有縣市沒抓到；3 有舊數字不見，要先查原因。
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { REGIONS, nameOf } from './city-store.mjs';
import { FEEDS, HOME, loadExtra, loadStores, regionFeeds } from './city-feeds.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), J = JSON.stringify;
const isMap = o => !!o && typeof o === 'object' && !Array.isArray(o), fileOf = (r, k) => join(root, `dist/data/${r}/${k}.json`), read = (r, k) => JSON.parse(readFileSync(fileOf(r, k), 'utf8'));
// 每次匯入都會變、但不是數字的欄位。
export const bare = d => { const { version, batch_seq, data_date, ...rest } = d; return rest; };

// 照舊檔的順序排欄位：沒有新數字的檔案一個字都不變，有新數字的檔案也看得出改了哪裡。
export const like = (now, was) => isMap(now) && isMap(was) ? Object.fromEntries([...Object.keys(was).filter(k => k in now), ...Object.keys(now).filter(k => !(k in was))].map(k => [k, like(now[k], was[k])])) : now;
const put = (r, k, data) => { const was = read(r, k), now = like(data, was); if (J(bare(now)) !== J(bare(was))) writeFileSync(fileOf(r, k), J(now)); };

// ---- 新舊比較：陣列長度等於期數的，用期別對齊。回傳 { added: [新期別], lost: [路徑], moved: [[路徑, 舊, 新]], revised }
const AXES = ['periods', 'years', 'points'];
function flat(o, path, axes, out) {
  if (isMap(o)) { const own = AXES.filter(a => Array.isArray(o[a])).map(a => o[a]), next = own.length ? [...own, ...axes] : axes; for (const k in o) if (!AXES.includes(k)) flat(o[k], `${path}/${k}`, next, out); }
  else if (Array.isArray(o)) { const axis = axes.find(a => a.length === o.length); o.forEach((v, i) => flat(v, `${path}/${axis ? axis[i] : '#' + i}`, axes, out)); }
  else if (o != null) out.set(path, o);
  return out;
}
const periodIn = p => p.split('/').findLast(x => /^\d{4}(-\d\d|Q\d|H\d)?$/.test(x));
// 每次整份重算的部分：最近 12 個月、比較用的三期、格局的前三名、近四季各房型。它們換掉舊數字是正常的。
const ROLLING = /\/(recent|now|before|at|layouts|kinds|snapshot|districts\/areas)(\/|$)|^\/types\/(areas|sales)\//;
export function compare(k, was, now) {
  const a = flat(bare(was), '/' + k, [], new Map()), b = flat(bare(now), '/' + k, [], new Map()), out = { added: [], lost: [], moved: [], revised: 0 }, first = {}, seen = new Set();
  for (const p of b.keys()) { const t = periodIn(p), u = t?.replace(/\d/g, ''); if (t && (!first[u] || t < first[u])) first[u] = t; }
  for (const p of a.keys()) { const t = periodIn(p); if (t) seen.add(t); }
  for (const [p, v] of a) {
    const w = b.get(p); if (w === v || ROLLING.test(p)) continue;
    const t = periodIn(p); if (w == null) { if (typeof v === 'number' && !(t && t < first[t.replace(/\d/g, '')])) out.lost.push(p); continue; }
    if (typeof v !== 'number' || typeof w !== 'number' || (v === 0 && /\/n\//.test(p))) continue;
    out.revised++; if (Math.abs(w - v) > Math.max(.3 * Math.abs(v), 10)) out.moved.push([p, v, w]);
  }
  out.added = [...new Set([...b.keys()].filter(p => !a.has(p) && !ROLLING.test(p)).map(periodIn).filter(t => t && !seen.has(t)))].sort();
  return out;
}

// ---- 雙北：正式站的介面
async function fetchHome(base) {
  const get = async path => { for (let i = 0; ; i++) try { const r = await fetch(new URL('/api/v1/' + path, base), { signal: AbortSignal.timeout(60e3) }); if (r.status !== 200) throw new Error(`${path}: HTTP ${r.status}`); return await r.json(); } catch (e) { if (i === 3) throw e; await new Promise(ok => setTimeout(ok, 1000 * 2 ** i)); } };
  const out = {}; for (const k of FEEDS) if (k !== 'typeareas') { out[k] = await get(k === 'prices-all' ? 'prices?range=all' : k); if (out[k].complete !== true) throw new Error(`${k} is not complete`); }
  const old = read(HOME, 'rents'); for (const k of ['kindYears', 'kindEst']) if (old[k]) out.rents[k] = old[k]; // 由 tools/rentkind-years.mjs 寫，不在資料庫
  if (J(bare(like(out.types, read(HOME, 'types')))) !== J(bare(read(HOME, 'types')))) {
    const series = {}; for (const a of Object.keys(read(HOME, 'typeareas').series)) Object.assign(series, (await get('types?area=' + encodeURIComponent(a))).series);
    out.typeareas = { complete: true, series };
  } else out.typeareas = read(HOME, 'typeareas');
  return out;
}

const node = (args, env = {}) => { const r = spawnSync(process.execPath, ['--no-warnings', ...args], { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'inherit', 'inherit'] }); return r.status; };
const today = () => new Date(Date.now() + 288e5).toISOString().slice(0, 10);

function release() {
  const p = f => join(root, f), swap = (f, from, to) => { const s = readFileSync(p(f), 'utf8'), n = s.match(new RegExp(from, 'g'))?.length; if (n !== 1) throw new Error(`${f}: ${from} 出現 ${n || 0} 次`); writeFileSync(p(f), s.replace(from, to)); };
  const [a, b, c] = JSON.parse(readFileSync(p('package.json'), 'utf8')).version.split('.').map(Number), v = `${a}.${b}.${c + 1}`;
  swap('package.json', /"version": "[\d.]+"/, `"version": "${v}"`); swap('wrangler.toml', /RE_APP_VERSION = "[\d.]+"/, `RE_APP_VERSION = "${v}"`);
  swap('web/page.html', /(id="pagedate"[^>]*>[^<\d]*)\d{4}\/\d\d\/\d\d/, `$1${today().replaceAll('-', '/')}`); return v;
}

async function main() {
  const argv = process.argv.slice(2), arg = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; }, offline = argv.includes('--offline');
  const work = resolve(arg('--work') || mkdtempSync(join(tmpdir(), 'refresh-'))); mkdirSync(work, { recursive: true });
  const report = { changed: [], failed: [], lost: [], moved: [], behind: [], notes: [], version: null }, before = Object.fromEntries(REGIONS.map(r => [r.key, Object.fromEntries(FEEDS.map(k => [k, read(r.key, k)]))]));
  if (!offline) {
    if (!arg('--base')) throw new Error('要給 --base 站台網址，或用 --offline');
    const home = await fetchHome(arg('--base')); for (const k of FEEDS) put(HOME, k, home[k]);
    const code = node(['tools/city-fetch.mjs', '--work', work]); if (code && code !== 2) throw new Error('city-fetch failed');
    const cities = JSON.parse(readFileSync(join(work, 'city-fetch.json'), 'utf8')); report.failed = cities.failed;
    const own = spawnSync(process.execPath, ['--no-warnings', 'tools/city-extra.mjs'], { cwd: root, encoding: 'utf8' }); console.log(own.stdout.trim()); if (own.status && own.status !== 2) throw new Error('city-extra failed: ' + own.stderr.slice(-300));
    report.notes = own.stdout.trim().split('\n').filter(l => l.startsWith('失敗') || l.includes('要補'));
  }
  const kindsOf = () => Object.fromEntries(REGIONS.map(r => { const { kinds, kindYears, kindEst } = read(r.key, 'rents'); return [r.key, { kinds, kindYears, kindEst }]; }));
  const make = () => { const home = Object.fromEntries(FEEDS.map(k => [k, read(HOME, k)])), out = regionFeeds({ home, stores: loadStores(), extra: loadExtra(), kinds: kindsOf() }); for (const r in out) for (const k of FEEDS) put(r, k, out[r][k]); };
  make();
  // 各房型的月租由另一支程式從租約計算，租約有新的一季才重做。
  if (!offline && read(HOME, 'rents').year.periods.at(-1) !== read(HOME, 'rents').kindYears.periods.at(-1)) { if (node(['tools/rentkind-years.mjs', join(work, 'leases')])) throw new Error('rentkind-years failed'); }
  // 買房、租房挑行政區用的檔案（有這支程式時），最後做。
  if (!offline && existsSync(join(root, 'tools/deals.mjs')) && J(before[HOME].layouts) !== J(read(HOME, 'layouts'))) { if (node(['tools/deals.mjs', join(work, 'deals')])) throw new Error('deals failed'); }

  const news = new Map();
  for (const r of REGIONS) for (const k of FEEDS) {
    const was = before[r.key][k], now = read(r.key, k); if (J(bare(was)) === J(bare(now))) continue;
    const axis = x => k === 'typeareas' ? { ...x, periods: (x === was ? before[r.key].types : read(r.key, 'types')).periods } : x, d = compare(k, axis(was), axis(now)); // typeareas 的期別寫在 types report.changed.push({ region: r.key, feed: k, added: d.added, revised: d.revised });
    report.lost.push(...d.lost.map(p => r.key + p)); report.moved.push(...d.moved.map(([p, a, b]) => [r.key + p, a, b]));
    const x = news.get(k) || news.set(k, { added: new Set(), regions: [], revised: 0 }).get(k); d.added.forEach(t => x.added.add(t)); x.regions.push(r.name); x.revised = Math.max(x.revised, d.revised);
  }
  if (report.changed.length) { // 資料日期跟著雙北的資料庫走
    const date = offline ? null : (await (await fetch(new URL('/api/v1/snapshot', arg('--base')))).json()).data_date;
    if (date) for (const r of REGIONS) writeFileSync(fileOf(r.key, 'snapshot'), J({ ...read(r.key, 'snapshot'), data_date: date }));
    if (argv.includes('--release')) report.version = release();
    if (node(['tools/site.mjs'])) throw new Error('site.mjs failed');
  }
  const { behindOf } = await import('./city-fetch.mjs'); report.behind = behindOf();
  const md = ['| 資料 | 新的期別 | 分區 | 修訂的數字 |', '|---|---|---|---|', ...[...news].map(([k, x]) => `| ${k}.json | ${[...x.added].join('、') || '沒有'} | ${x.regions.length === REGIONS.length ? '六個分區' : x.regions.join('、')} | 每檔最多 ${x.revised} 個 |`)];
  if (report.behind.length) md.push('', '還沒有跟上雙北期別的縣市：', ...report.behind.map(b => `- ${nameOf(b.city)} ${b.source}：到 ${b.have}，雙北到 ${b.home}`));
  if (report.failed.length) md.push('', '沒有抓到：', ...report.failed.map(f => `- ${nameOf(f.city)} ${f.source}：${f.why}`));
  if (report.notes.length) md.push('', '縣市自己的來源：', ...report.notes.map(n => '- ' + n));
  if (report.moved.length) md.push('', `變動超過三成的數字 ${report.moved.length} 個：`, ...report.moved.slice(0, 20).map(([p, a, b]) => `- ${p}：${a} → ${b}`));
  if (report.lost.length) md.push('', `不見的舊數字 ${report.lost.length} 個：`, ...report.lost.slice(0, 20).map(p => '- ' + p));
  writeFileSync(join(work, 'refresh.json'), J(report, null, 1) + '\n'); writeFileSync(join(work, 'refresh.md'), md.join('\n') + '\n');
  console.log(report.changed.length ? md.join('\n') : '沒有新的數字'); console.log(`結果在 ${work}`);
  process.exitCode = report.lost.length ? 3 : report.failed.length || report.notes.length ? 2 : 0;
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch(e => { console.error(e.message); process.exit(1); });

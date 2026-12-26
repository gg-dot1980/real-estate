#!/usr/bin/env node
// 縣市自己的來源和整份更換的清單：國家住都中心社會住宅（七個縣市）、台南市各區買賣與拍賣。寫進 data/cities/。
//   node tools/city-extra.mjs      每個來源各自成敗；有失敗時結束代碼是 2
import { pathToFileURL } from 'node:url';
import { OTHERS, Store, districtsOf, loadExtra, nameOf, saveExtra } from './city-store.mjs';
import { plain } from './city-slot.mjs';
import { SOCIAL_CENTRAL, centralUrl, parseCentralCase, readCentralState } from './social.mjs';

const need = (ok, msg) => { if (!ok) throw new Error(msg); };
const get = async url => { for (let i = 0; ; i++) try { const r = await fetch(url, { signal: AbortSignal.timeout(60e3), headers: { 'user-agent': 'housing-observatory-fetch/1.0' } }); need(r.status === 200, `HTTP ${r.status}`); return await r.text(); } catch (e) { if (i === 3) throw e; await new Promise(ok => setTimeout(ok, 1000 * 2 ** i)); } };
const thisMonth = () => new Date(Date.now() + 288e5).toISOString().slice(0, 7);

// 案件 → { 地區: { building, done, planned: [戶數, 案數] } }。沒有案子的區是真的 0。
export function centralAreas(city, cases) {
  const names = [nameOf(city), ...districtsOf(city)], out = Object.fromEntries(names.map(a => [a, { building: [0, 0], done: [0, 0], planned: [0, 0] }]));
  for (const c of cases) { const a = names.find(n => n !== nameOf(city) && plain(city, n) === c.area); need(a, `${nameOf(city)} 沒有 ${c.area}`); const x = out[a][c.stage]; x[0] += c.units; x[1]++; }
  return out;
}
async function central() {
  const list = readCentralState(await get(SOCIAL_CENTRAL + 'C')).cities?.result || [], found = [];
  for (const city of OTHERS) { const c = list.find(x => x.name.replace('臺', '台') === nameOf(city)); need(c, `清單沒有 ${nameOf(city)}`); for (const h of c.house) found.push({ city, id: h.PK, area: h.district, name: h.name.replace(/\u200b/g, '') }); }
  const queue = [...found], cases = []; need(queue.length > 60, `只有 ${queue.length} 案`);
  await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) { const i = queue.shift(); cases.push({ city: i.city, ...parseCentralCase(await get(centralUrl(i.id)), i) }); } }));
  const x = loadExtra(), was = JSON.stringify(x.central); for (const city of OTHERS) x.central[city] = centralAreas(city, cases.filter(c => c.city === city));
  if (JSON.stringify(x.central) !== was) { x.central._.period = thisMonth(); saveExtra(x); }
  return `中央社會住宅 ${cases.length} 案`;
}

// ---------- 台南市地政局：每月各區買賣與拍賣，資料集每年換一個編號 ----------
export const TAINAN = { 2026: { district_sales: 176905, district_auctions: 176906 } };
export function parseTainan(text, period) {
  const L = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).map(l => l.split(',').map(x => x.trim())), [m, a, n] = ['年月', '行政區', '建物件數'].map(k => { const i = L[0].indexOf(k); need(i >= 0, `沒有「${k}」欄`); return i; }), all = districtsOf('tainan');
  const rows = L.slice(1).filter(r => all.includes(r[a])).map(r => { need(r[m].replace(/\D/g, '') === `${+period.slice(0, 4) - 1911}${period.slice(5)}`, `年月是 ${r[m]}，不是 ${period}`); need(/^\d+$/.test(r[n]), `${r[a]} 的件數是 ${r[n]}`); return { area: r[a], segment: 'all', period, value: +r[n], sample: null }; });
  need(rows.length === all.length && new Set(rows.map(r => r.area)).size === all.length, `只有 ${rows.length} 區`); return rows;
}
async function tainan() {
  const s = Store.load('tainan'), notes = [];
  for (const [metric, cause] of [['district_sales', 'sale'], ['district_auctions', 'auction']]) {
    const have = s.span(metric)[1]; let to = have;
    for (const [year, ids] of Object.entries(TAINAN)) {
      const files = JSON.parse(await get(`https://data.gov.tw/api/v2/rest/dataset/${ids[metric]}`)).result.distribution, seen = new Set();
      for (const f of files) {
        const t = String(f.resourceDescription).match(/^(\d{3})年(\d{1,2})月/), period = t && `${+t[1] + 1911}-${t[2].padStart(2, '0')}`;
        if (!t || t[1] !== String(year - 1911) || period < have || seen.has(period) || !/^https:\/\/data\.tainan\.gov\.tw\//.test(f.resourceDownloadUrl)) continue; seen.add(period);
        const rows = parseTainan(await get(f.resourceDownloadUrl), period), sum = rows.reduce((n, r) => n + r.value, 0), all = s.row('city_transfer_causes', '台南市', cause, [period])[0];
        need(all == null || Math.abs(sum - all) <= Math.max(2, all * .01), `${metric} ${period} 各區合計 ${sum}，內政部全市 ${all}`);
        s.put(metric, rows, [period]); if (period > to) to = period;
      }
    }
    notes.push(`${metric} 到 ${to}`);
  }
  s.save(); if (thisMonth().slice(0, 4) > Object.keys(TAINAN).at(-1) && +thisMonth().slice(5) > 2) notes.push('新的年度要補資料集編號');
  return '台南市各區 ' + notes.join('，');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) for (const [name, run] of Object.entries({ 中央社會住宅: central, 台南市各區買賣: tainan })) {
  try { console.log(await run()); } catch (e) { console.log(`失敗：${name}：${e.message}`); process.exitCode = 2; }
}

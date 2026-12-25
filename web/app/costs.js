'use strict';
// 價格指數頁的「營造成本」：營造工程物價指數，資料取自 /api/v1/index 的 costs。三地都是 2021 年＝100，可以直接比較。
// 共用 priceindex.js 的 N、IDX、pt、idxPct、idxChart，app.js 的 rate、cl、ym、group、table，supply.js 的 grow，與 transfers.js 的 moveSave。
let BUILD = null; // 沒有資料時不出現這一段
const COST = { cities: [...[['taipei', '台北市', 'var(--k1)', '臺北市政府主計處'], ['ntpc', '新北市', 'var(--k0)', '新北市政府主計處']].filter(x => CITY.includes(x[1])), ['national', '全國', 'var(--mute)', '行政院主計總處']],
  from: '2012-08', // 和這一頁的房價指數同一個起點，更早的在 CSV
  parts: [['材料類', '材料'], ['水泥及其製品類', '水泥'], ['砂石及級配類', '砂石'], ['磚瓦瓷類', '磚瓦磁磚'], ['金屬製品類', '金屬製品'], ['木材及其製品類', '木材'], ['塑膠製品類', '塑膠'], ['油漆塗裝類', '油漆'], ['機電設備類', '機電設備'], ['瀝青及其製品類', '瀝青'], ['雜項類', '其他材料'], ['勞務類', '工錢與機具'], ['工資類', '工資'], ['機具設備租金類', '機具租金']] };
const costSums = ['材料類', '勞務類']; // 小計，字體加粗
const costItems = k => ['總指數', '建築工程', ...COST.parts.map(x => x[0])].filter(s => BUILD[k].values[s]);
const costList = () => COST.cities.filter(([k]) => BUILD[k]);
const costAt = (k, s, p) => BUILD[k].values[s]?.[BUILD[k].periods.indexOf(p)] ?? null;
const yearsAgo = (p, n) => `${p.slice(0, 4) - n}${p.slice(4)}`;
const costRate = (k, s, p, n) => { const v = costAt(k, s, p), b = costAt(k, s, yearsAgo(p, n)); return v == null || b == null ? null : rate(b, v, 0); };
// 各地公布進度可能不同，每一列用自己的最新月份，月份寫在表格下方。
function costRow([k, name]) {
  const { periods: P } = BUILD[k], p = P.at(-1), v = costAt(k, '總指數', p);
  return [name, pt(v), idxPct(rate(costAt(k, '總指數', P.at(-2)), v, 0)), idxPct(costRate(k, '總指數', p, 1)), idxPct(costRate(k, '總指數', p, 5))];
}
// 房價與營造成本比較：兩個指數都有的最近一個月，看五年漲幅。
function costVersus() {
  const rows = costList().filter(([k]) => N[k]).map(([k, name]) => {
    const H = N[k], p = H.periods.filter(x => costAt(k, '總指數', x) != null).at(-1); if (!p) return null;
    const at = x => H.values['全市'][H.periods.indexOf(x)] ?? null, b = at(yearsAgo(p, 5)), home = b == null ? null : rate(b, at(p), 0);
    return [name, ym(p), idxPct(home), idxPct(costRate(k, '總指數', p, 5))];
  }).filter(Boolean);
  return rows.length ? `<h3 style="margin-top:22px">五年來，房價和營造成本各漲多少</h3><div class="fit">${table(['城市', '到', '房價指數', '營造成本'], rows)}</div><p class="mute">兩者都和五年前同月比。營造成本不含土地，漲得多不代表房價一定跟著漲。</p>` : '';
}
function costParts() {
  const list = costList().filter(([k]) => BUILD[k].values['材料類']); if (!list.length) return '';
  const rows = COST.parts.map(([s, t]) => [costSums.includes(s) ? `<b>${t}</b>` : `　${t}`, ...list.flatMap(([k]) => { const p = BUILD[k].periods.at(-1); return [idxPct(costRate(k, s, p, 1)), idxPct(costRate(k, s, p, 5))]; })]);
  return `<h3 style="margin-top:16px">哪些項目在漲</h3><div class="fit names">${table(['項目', ...list.flatMap(([, n]) => [`${n}<br>比去年`, `${n}<br>比五年前`])], rows)}</div><p class="mute">${CITY.includes('新北市') ? '新北市只公布總指數，沒有分項。' : ''}${NEWS.length ? `${NEWS.join('、')}自己的營造成本指數資料不足，這裡用全國數字。` : ''}</p>`;
}
const costMonths = list => { const m = [...new Set(list.map(([k]) => BUILD[k].periods.at(-1)))]; return m.length === 1 ? `到 ${ym(m[0])}` : list.map(([k, n]) => `${n}到 ${ym(BUILD[k].periods.at(-1))}`).join('，'); };
function costBlock() {
  if (!BUILD || !costList().length) return '';
  const list = costList();
  return '<hr class="part">' + group('營造成本', `<p>這一區看的不是房價，是蓋房子的材料和工錢漲了多少，2021 年平均為 100。官方統計涵蓋所有營造工程，道路和橋梁也算在內，不是只有住宅。</p><div class="cols"><div><div class="fit">${table(['地區', '指數', '比上月', '比去年同月', '比五年前'], list.map(costRow))}</div><p class="mute">${costMonths(list)}</p>
<div class="key">${list.map(([, n, c]) => `<span><i style="background:${c}"></i>${n}</span>`).join('')}</div><svg class="cost" role="img" aria-label="營造工程物價總指數，2021 年平均為 100" style="height:210px;margin-top:10px;touch-action:pan-y"></svg>${costVersus()}</div><div>${costParts()}</div></div>
<small>${list.map(([k, , , org]) => `<a target="_blank" rel="noopener" href="${BUILD[k].source_url}">${org} ↗</a>`).join('　')}</small><br><button id="costcsv" style="margin-top:12px">下載營造成本 CSV</button>`);
}
function costDraw() {
  const svg = document.querySelector('svg.cost'); if (!svg) return;
  const list = costList(), all = [...new Set(list.flatMap(([k]) => BUILD[k].periods))].sort(), P = all.filter(p => p >= COST.from).slice(IDX.years ? -IDX.years * 12 : 0);
  idxChart(svg, P, list.map(([k, n, c]) => [n, c, P.map(p => costAt(k, '總指數', p))]), '2021 年平均＝100');
  $('costcsv').onclick = () => moveSave(`construction-cost-${all[0].replace('-', '')}-${all.at(-1).replace('-', '')}.csv`, [['月份', ...list.flatMap(([k, n]) => costItems(k).map(s => `${n}${s}（2021=100）`))], ...all.map(p => [p, ...list.flatMap(([k]) => costItems(k).map(s => costAt(k, s, p)))])]);
}
function costQuality() {
  if (!BUILD || !costList().length) return '';
  return group('營造成本', costList().map(([k, n, , org]) => { const d = BUILD[k]; return `<div class="line"><b>${n}營造工程物價指數</b>　<span class="tag">已接入</span><p>${ym(d.periods[0])}到 ${ym(d.periods.at(-1))}，每月，2021 年＝100。${d.values['材料類'] ? '總指數與材料、工錢等分項。' : '只有總指數。'}</p><small><a target="_blank" rel="noopener" href="${d.source_url}">${org} ↗</a></small></div>`; }).join('') + '<p>涵蓋所有營造工程，不是住宅專用的指數。</p>');
}

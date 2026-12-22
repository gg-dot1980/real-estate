'use strict';
// 都市更新頁：各區每年核定的都市更新事業計畫。資料取自 /api/v1/renewal。
// 共用 app.js 的 f、tip、top0、group、table、seg、CITY、geo，supply.js 的 niceTop，transfers.js 的 moveSave。
let W = null; // 沒有資料時不出現這一頁
const RENEW = { span: 5, area: false, city: 0, cities: ['台北市', '新北市'] };
const pings = m2 => m2 / 3.305785; // 平方公尺 → 坪
const renewList = c => geo.filter(g => CITY[g.c] === c).map(g => g.n);
const renewSum = (c, get) => W.years.map((_, i) => renewList(c).reduce((s, a) => s + get(a)[i], 0));
const renewDay = () => W.through ? `${+W.through.slice(0, 4)} 年 ${+W.through.slice(5, 7)} 月 ${+W.through.slice(8)} 日` : '';
// 清單只到年中時，最後一年不完整：不拿來和前一年比，圖上用淺色。
const renewPart = () => !W.through || !W.through.endsWith('-12-31');
// 行政區表格與摘要用的年份：最近 n 個完整年，或全部（含不完整的最後一年）。
function renewYears() {
  const full = W.years.length - (renewPart() ? 1 : 0), from = RENEW.span ? Math.max(0, full - RENEW.span) : 0, to = RENEW.span ? full : W.years.length;
  return { from, to, name: `${W.years[from]} 到 ${W.years[to - 1]} 年` };
}
const within = v => { const { from, to } = renewYears(); return v.slice(from, to).reduce((a, b) => a + b, 0); };
function renewWhy() {
  return `${renewYears().name}核定的重建案：` + RENEW.cities.map(c => `${c} ${f(within(renewSum(c, a => W.cases[a].rebuild)))} 件`).join('，') + '。';
}
function renewRows() {
  const row = a => ({ a, n: within(W.cases[a].rebuild), s: within(W.area[a].rebuild), k: within(W.cases[a].upkeep) });
  return renewList(CITY[RENEW.city]).map(row).sort((x, y) => y.n - x.n || y.s - x.s);
}
function renewPage() {
  const rows = renewRows(), add = k => rows.reduce((s, r) => s + r[k], 0), cells = r => [r.a, f(r.n), f(Math.round(pings(r.s))), f(r.k)];
  return `<div class="bar" style="padding-top:24px"><p class="mute">兩市來自同一份清單，刻度相同，可以直接比較。</p><div class="tools"><div class="seg" id="rnum" role="group" aria-label="數字"></div><div class="seg" id="rspan" role="group" aria-label="期間"></div></div></div>`
    + group('每年核定的重建案', `<p>都市更新要先通過事業計畫才能拆除重建，從核定到完工通常還要好幾年，所以可以用來看之後的新供給。核定後也可能延後或沒有動工。</p><div class="cols">${RENEW.cities.map(c => `<div><h3 style="margin-top:16px">${c}</h3><svg class="sup" data-c="${c}" role="img" aria-label="${c}每年核定的都市更新重建案"></svg></div>`).join('')}</div>${renewPart() ? `<p>清單目前只到 ${renewDay()}，${W.years.at(-1)} 年還不完整，圖上用淺色。</p>` : ''}<small><a target="_blank" rel="noopener" href="https://data.gov.tw/dataset/8201">內政部國土管理署 ↗</a>　${W.years[0]} 年到 ${renewDay()}</small>`)
    + group('各行政區', `<div class="bar" style="margin-top:12px;justify-content:flex-start"><div class="seg" id="rcity" role="group" aria-label="城市"></div></div><p>${renewYears().name}合計，依重建件數由高到低排列。</p><div class="fit">${table(['行政區', '重建件數', '重建土地（坪）', '整建維護件數'], [{ a: '全市', n: add('n'), s: add('s'), k: add('k') }, ...rows].map(cells))}</div><p>土地是更新單元的面積，不是蓋好後的樓地板面積。整建維護是整修，不會增加新房子。這份清單不含危老重建。</p><button id="renewcsv">下載各區每年 CSV</button>`);
}
function renewDraw() {
  seg('rnum', [[0, '件數'], [1, '土地面積']], +RENEW.area, x => { RENEW.area = !!+x; render(); });
  seg('rspan', [[5, '近 5 年'], [10, '近 10 年'], [0, '全部']], RENEW.span, x => { RENEW.span = +x; render(); });
  seg('rcity', CITY.map((n, i) => [i, n]), RENEW.city, x => { RENEW.city = +x; render(); });
  const { from } = renewYears(), P = W.years.slice(from), n = P.length, unit = RENEW.area ? '坪' : '件';
  const all = Object.fromEntries(RENEW.cities.map(c => [c, renewSum(c, a => RENEW.area ? W.area[a].rebuild : W.cases[a].rebuild).slice(from).map(v => RENEW.area ? Math.round(pings(v)) : v)]));
  const top = niceTop(top0(Object.values(all).flat())), H = 210, up = 14, dn = 24, lf = 56;
  document.querySelectorAll('svg.sup').forEach(s => {
    const v = all[s.dataset.c], wide = Math.max(s.getBoundingClientRect().width, 260), st = (wide - lf) / n, y = x => H - dn - (H - up - dn) * x / top, skip = Math.ceil(n * 40 / (wide - lf));
    const part = i => renewPart() && i === n - 1;
    let g = ''; for (const q of [0, .5, 1]) g += `<line x1="${lf}" x2="${wide}" y1="${y(top * q)}" y2="${y(top * q)}" stroke="var(--line)"/><text x="${lf - 6}" y="${y(top * q) + 4}" text-anchor="end">${f(top * q)}</text>`;
    v.forEach((x, i) => { const w = Math.min(st * .72, 44); g += `<rect x="${lf + (i + .5) * st - w / 2}" y="${y(x)}" width="${w}" height="${H - dn - y(x)}" rx="2" fill="var(--on)" ${part(i) ? 'opacity=".4"' : ''}/>`; if ((n - 1 - i) % skip === 0) g += `<text x="${lf + (i + .5) * st}" y="${H - 6}" text-anchor="middle">${P[i]}</text>`; });
    s.setAttribute('viewBox', `0 0 ${wide} ${H}`); s.innerHTML = g;
    s.onpointermove = e => { const i = Math.max(0, Math.min(n - 1, Math.floor((e.clientX - s.getBoundingClientRect().left - lf) / st))); tip(e, `<b>${s.dataset.c}</b> ${P[i]} 年${part(i) ? `（到 ${renewDay()}）` : ''}<br>核定重建 ${f(v[i])} ${unit}`); };
    s.onpointerleave = () => tip();
  });
  $('renewcsv').onclick = () => moveSave(`urban-renewal-${W.years[0]}-${W.through?.replace(/-/g, '') || W.years.at(-1)}.csv`, [['城市', '行政區', '年', '重建件數', '重建土地平方公尺', '整建維護件數', '整建維護土地平方公尺'],
    ...RENEW.cities.flatMap(c => renewList(c).flatMap(a => W.years.map((y, i) => [c, a, y, W.cases[a].rebuild[i], W.area[a].rebuild[i], W.cases[a].upkeep[i], W.area[a].upkeep[i]])))]);
}
function renewQuality() {
  return group('都市更新', `<div class="line"><b>雙北 41 區核定的都市更新事業計畫</b>　<span class="tag">已接入</span><p>${W.years[0]} 年到 ${renewDay()}，依核定日期計算。清單不定期更新，不含危老重建。</p><small><a target="_blank" rel="noopener" href="https://data.gov.tw/dataset/8201">內政部國土管理署 ↗</a></small></div>`);
}

'use strict';
// 各區房貸頁：雙北各行政區每季新承做房貸的金額、成數、利率、筆數，2009Q1 起。資料取自 /api/v1/loanareas，沒有資料時不出現這一頁。
// 共用 app.js 的 f、rate、cl、ym、nums、group、table、seg、CITY、areas，mortgage.js 的 loanLines，與 transfers.js 的 moveSave。
let LH = null;
// 金額來源是千元，頁面用萬元。change：pct 算百分比，其餘用百分點。
const LA = { city: 0, area: CITY.map(() => ''), years: 0, by: 'loan', few: 30, back: [[4, '比一年前'], [20, '比五年前'], [40, '比十年前']],
  kinds: { loan: ['平均每筆貸款', '萬元', 0, 'pct'], ltv: ['核貸成數', '%', 2], rate: ['平均利率', '%', 2], n: ['貸款筆數', '筆', 0, 'pct'] } };
const laLast = () => LH.periods.length - 1;
const laVal = (a, k, i) => { const v = LH.areas[a]?.[k][i] ?? null; return v != null && k === 'loan' ? v / 10 : v; };
const laLine = (a, k) => LH.periods.map((_, i) => laVal(a, k, i));
const laShow = (k, v) => v == null ? '—' : LA.kinds[k][1] === '%' ? v.toFixed(2) + '%' : f(Math.round(v));
const laFrom = () => LA.years ? Math.max(0, LH.periods.length - LA.years * 4 - 1) : 0;
// 來源列過的行政區，依最近一季的筆數由多到少；沒選過就先看筆數最多的區。
const laList = () => areas(LA.city).filter(a => LH.areas[a]).sort((a, b) => (laVal(b, 'n', laLast()) ?? 0) - (laVal(a, 'n', laLast()) ?? 0));
const laArea = () => LA.area[LA.city] || laList()[0];
// 任一期不到 30 筆，平均值容易被一兩筆帶著走，不算變化；筆數本身照算。
function laGap(a, k, back) {
  const i = laLast(), x = laVal(a, k, i), y = laVal(a, k, i - back);
  if (x == null || y == null) return { t: '—' };
  if (k !== 'n' && Math.min(laVal(a, 'n', i), laVal(a, 'n', i - back)) < LA.few) return { t: '筆數少' };
  const pct = LA.kinds[k][3], v = pct ? rate(y, x, 0) : x - y, d = pct ? 1 : 2;
  return +Math.abs(v).toFixed(d) ? { v, t: (v > 0 ? '+' : '−') + Math.abs(v).toFixed(d) + (pct ? '%' : '') } : { v: 0, t: '持平' };
}
const laCell = g => g.v ? `<span class="${cl(g.v)}">${g.t}</span>` : g.t;

function laWhy() {
  const a = laArea(); if (!a) return `${CITY[LA.city]}各行政區的房貸資料不足。`;
  const i = laLast(), g = laGap(a, 'loan', 40);
  if (laVal(a, 'n', i) == null) return `${ym(LH.periods[i])}${a}新辦房貸不到 10 筆，來源沒有列出。`;
  return `${ym(LH.periods[i])}${a}新辦房貸平均每筆 ${laShow('loan', laVal(a, 'loan', i))} 萬元${g.v == null ? '' : g.v ? `，比十年前${g.v > 0 ? '多' : '少'} ${g.t.slice(1)}` : '，和十年前差不多'}。核貸成數 ${laShow('ltv', laVal(a, 'ltv', i))}，平均利率 ${laShow('rate', laVal(a, 'rate', i))}。`;
}
function laChart(k) {
  const a = laArea(), city = CITY[LA.city], [name, u, , pct] = LA.kinds[k], who = k === 'n' ? [[a, 'var(--on)']] : [[a, 'var(--on)'], [city, 'var(--bar)']];
  return `<div><h3 style="margin-top:16px">${name}${u === '%' ? '' : `（${u}）`}</h3><svg class="sup" data-l="${k}" role="img" aria-label="${a}${name}走勢，${ym(LH.periods[laFrom()])}到 ${ym(LH.periods.at(-1))}"></svg>
<div class="fit">${table(['地區', '最新', ...LA.back.map(b => b[1])], who.map(([n, c]) => [`<i class="sw" style="background:${c}"></i>${n}`, laShow(k, laVal(n, k, laLast())), ...LA.back.map(([b]) => laCell(laGap(n, k, b)))]))}</div>${pct ? '' : '<p class="mute">變化的單位是百分點。</p>'}</div>`;
}
function laPage() {
  const a = laArea(), city = CITY[LA.city]; if (!a) return `<div class="lapick"><div class="seg" id="lacity" role="group" aria-label="城市"></div></div>` + group(`${city}各區房貸`, LACK(`聯徵中心沒有列出${city}各行政區的房貸，全市數字請看「房貸與資金」。`));
  const P = LH.periods, gaps = P.filter((_, i) => laVal(a, 'n', i) == null).length, few = laLine(a, 'n').filter(n => n != null && n < LA.few).length;
  const never = areas(LA.city).filter(x => !LH.areas[x]), note = [gaps && `${P.length} 季裡有 ${gaps} 季不到 10 筆，來源沒有列出，線會斷開`, few && `有 ${few} 季不到 ${LA.few} 筆，平均值容易忽高忽低`].filter(Boolean);
  return `<div class="lapick"><div class="seg" id="lacity" role="group" aria-label="城市"></div><select id="laarea" aria-label="行政區">${laList().map(x => `<option${x === a ? ' selected' : ''}>${x}</option>`).join('')}</select><div class="seg" id="larange" role="group" aria-label="期間"></div></div>`
    + group(`${a}和${city}平均`, `<p>每一季新辦房貸的平均，舊貸款不算在內。</p>${note.length ? `<p>${a}：${note.join('；')}。</p>` : ''}<div class="cols">${Object.keys(LA.kinds).map(laChart).join('')}</div><p style="margin-top:16px">核貸成數是貸款占銀行鑑價的比率，不是占成交價。金額沒有扣掉物價上漲。各圖刻度不一定從 0 開始，用來看走勢。</p>`)
    + group(`${city}各區走勢`, `<div class="bar" style="margin-top:12px;justify-content:flex-start"><div class="seg" id="laby" role="group" aria-label="數字"></div></div><p id="lanote"></p><div id="lalist"></div>${never.length ? `<p class="mute" style="margin-top:10px">從 2009 年起每季都不到 10 筆，來源沒有列出：${never.join('、')}。</p>` : ''}<button id="lacsv" style="margin-top:14px">下載${city}各區歷史 CSV</button>`)
    + `<p class="mute" style="padding:20px 0 28px"><a style="color:var(--on);font-weight:600" target="_blank" rel="noopener" href="${LH.source_url}">聯徵中心 房貸統計分析表 ↗</a>　${ym(P[0])}到 ${ym(P.at(-1))}，每季一次</p>`;
}
// 同一市各區的小圖用同一個刻度，灰線是全市平均，所以上下位置可以互相比較。
function laRows() {
  const k = LA.by, from = laFrom(), city = CITY[LA.city], i = laLast(), cut = a => laLine(a, k).slice(from), list = laList().sort((a, b) => (laVal(b, k, i) ?? -1) - (laVal(a, k, i) ?? -1));
  const base = k === 'n' ? null : cut(city), all = nums([...list.flatMap(cut), ...(base || [])]), lo = k === 'n' ? 0 : Math.min(...all), hi = Math.max(...all), n = LH.periods.length - from;
  const xy = (v, j) => [(j / (n - 1) * 296 + 2).toFixed(1), (34 - (v - lo) / (hi - lo || 1) * 32).toFixed(1)];
  const path = v => { let pen = 'M'; return v.map((x, j) => { if (x == null) { pen = 'M'; return ''; } const p = pen + xy(x, j).join(' ') + (pen === 'M' && v[j + 1] == null ? 'h.1' : ''); pen = 'L'; return p; }).join(''); };
  const line = (v, c) => `<path d="${path(v)}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
  $('lanote').textContent = `${LA.kinds[k][1] === '%' ? '' : `單位是${LA.kinds[k][1]}。`}${k === 'n' ? '各區用同一個刻度。' : `各區用同一個刻度，灰線是${city}平均。`}${LA.kinds[k][3] ? '' : '變化的單位是百分點。'}點區名看詳細走勢。`;
  $('lalist').innerHTML = `<div class="r la h"><span></span><span>${LH.periods[from].slice(0, 4)} 到 ${LH.periods[i].slice(0, 4)} 年</span><span>最新</span><span>比一年前</span><span>比十年前</span></div>`
    + list.map(a => `<button class="r la${a === laArea() ? ' on' : ''}" data-a="${a}" aria-pressed="${a === laArea()}"><span>${a}</span><svg viewBox="0 0 300 36" preserveAspectRatio="none" aria-hidden="true">${base ? line(base, 'var(--bar)') : ''}${line(cut(a), 'var(--on)')}</svg><b>${laShow(k, laVal(a, k, i))}</b><span>${laCell(laGap(a, k, 4))}</span><span>${laCell(laGap(a, k, 40))}</span></button>`).join('');
}
function laDraw() {
  const pickArea = a => { LA.area[LA.city] = a; render(); };
  seg('lacity', CITY.map((n, i) => [i, n]), LA.city, x => { LA.city = +x; render(); }); if (!laArea()) return;
  seg('larange', [[5, '近 5 年'], [10, '近 10 年'], [0, LH.periods[0].slice(0, 4) + ' 年起']], LA.years, x => { LA.years = +x; render(); });
  $('laarea').onchange = e => { pickArea(e.target.value); $('laarea').focus(); };
  const by = () => { seg('laby', Object.entries(LA.kinds).map(([k, v]) => [k, v[0].replace('平均每筆', '').replace('平均', '').replace('核貸', '').replace(/^貸款$/, '金額').replace('貸款筆數', '筆數')]), LA.by, x => { LA.by = x; by(); }); laRows(); };
  by();
  $('lalist').onclick = e => { const a = e.target.closest('[data-a]')?.dataset.a; if (a) { pickArea(a); document.querySelector('.lapick').scrollIntoView(); $('laarea').focus({ preventScroll: true }); } };
  const a = laArea(), city = CITY[LA.city], from = laFrom(), P = LH.periods.slice(from);
  document.querySelectorAll('svg[data-l]').forEach(s => {
    const k = s.dataset.l, [, u, dp] = LA.kinds[k], line = (n, c) => [n, c, laLine(n, k).slice(from)];
    loanLines(s, P, k === 'n' ? [line(a, 'var(--on)')] : [line(city, 'var(--bar)'), line(a, 'var(--on)')], u, dp);
  });
  $('lacsv').onclick = () => moveSave(`district-home-loans-${FILE[city]}-${LH.periods[0]}-${LH.periods.at(-1)}.csv`, [['季', '地區', '貸款筆數', '平均每筆貸款（千元）', '平均鑑價（千元）', '貸款占鑑價%', '鑑價占成交價%', '平均利率%'],
    ...LH.periods.flatMap((p, i) => [city, ...laList()].filter(x => LH.areas[x].n[i] != null).map(x => [p, x, ...['n', 'loan', 'appraisal', 'ltv', 'ratio', 'rate'].map(k => LH.areas[x][k][i])]))]);
}
function laQuality() {
  const P = LH.periods, all = CITY.flatMap((_, i) => areas(i)), got = all.filter(a => LH.areas[a]), miss = got.map(a => [a, P.filter((_, i) => LH.areas[a].n[i] == null).length]).filter(r => r[1]);
  return group('各區房貸', `<div class="line"><b>雙北 ${got.length} 區每季新承做房貸</b>　<span class="tag">已接入</span><p>${ym(P[0])}到 ${ym(P.at(-1))}。來源不列不到 10 筆的行政區，缺的季留空，不推估。${miss.length ? `缺季：${miss.map(([a, n]) => `${a} ${n} 季`).join('、')}。` : ''}${got.length < all.length ? `從未列出：${all.filter(a => !LH.areas[a]).join('、')}。` : ''}</p><small><a target="_blank" rel="noopener" href="${LH.source_url}">聯徵中心 ↗</a></small></div>`);
}

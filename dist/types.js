'use strict';
// 房型價格頁：中古屋依房型、坪數、屋齡的單價中位數。資料取自 /api/v1/types，每一期都是到該季為止的近 4 季成交。
// 共用 app.js 的 f、rate、cl、tip、seg、bar、top0、group、table、FEW、HATCH，geo.js 的 geo，priceindex.js 的 idxPct、idxChart，supply.js 的 grow，與 transfers.js 的 moveSave。
let TYPES = null; // 沒有資料時不出現這一頁
const TY = { type: 'lift', cond: '', city: 'all', area: '', more: {}, cuts: [30, 45, 60, 80],
  types: [['all', '全部'], ['lift', '電梯大樓'], ['walkup', '公寓'], ['house', '透天厝']],
  rows: [['all', '全部中古屋'], ['lift', '電梯大樓'], ['tower', '\u200211 樓以上'], ['mid', '\u200210 樓以下'], ['walkup', '公寓'], ['house', '透天厝']],
  size: [['lt15', '不到 15 坪'], ['s15', '15 到 24 坪'], ['s25', '25 到 34 坪'], ['s35', '35 到 49 坪'], ['s50', '50 坪以上']],
  age: [['lt10', '不到 10 年'], ['y10', '10 到 19 年'], ['y20', '20 到 29 年'], ['y30', '30 到 39 年'], ['y40', '40 到 49 年'], ['y50', '50 年以上']],
  url: 'https://plvr.land.moi.gov.tw/DownloadOpenData' };
const tyKey = () => TY.cond && TY.type !== 'house' ? `${TY.type}-${TY.cond}` : TY.type;
const tyName = () => { const t = TY.types.find(x => x[0] === TY.type)[1], c = TY.type !== 'house' && [...TY.size, ...TY.age].find(x => x[0] === TY.cond); return (TY.type === 'all' ? '全部中古屋' : t) + (c ? `，${TY.age.includes(c) ? '屋齡 ' : ''}${c[1]}` : ''); };
const tyCity = a => geo.find(g => g.n === a)?.c === 1 ? '台北市' : '新北市';
// i：0 最近一期、1 一年前、2 五年前。樣本不到 FEW 件不顯示。
const tyVal = (a, k, i = 0) => { const c = TYPES.areas[a]?.[k]; return c && c.v[i] != null && c.n[i] >= FEW ? c.v[i] : null; };
const tyN = (a, k, i = 0) => TYPES.areas[a]?.[k]?.n[i] || 0;
const tyChg = (a, k, i) => { const v = tyVal(a, k), b = tyVal(a, k, i); return v == null || b == null ? null : rate(b, v, 0); };
const tyPct = c => c == null ? '—' : idxPct(c);
const tyPrice = v => v == null ? '不足' : v.toFixed(1);
// 期別 2026Q2 代表 2025 年 7 月到 2026 年 6 月。
function tySpan(p) { const y = +p.slice(0, 4), m = +p[5] * 3, s = m === 12 ? [y, 1] : [y - 1, m + 1]; return `${s[0]} 年 ${s[1]} 月到 ${s[0] === y ? '' : y + ' 年 '}${m} 月`; }
function tyWhy() {
  const say = (a, k) => { const c = tyChg(a, k, 1); return `${tyPrice(tyVal(a, k))} 萬元${c == null ? '' : Math.abs(c) < .05 ? '（和一年前持平）' : `（比一年前${c > 0 ? '高' : '低'} ${Math.abs(c).toFixed(1)}%）`}`; };
  return `${tySpan(TYPES.at[0])}的每坪中位數：` + ['台北市', '新北市'].map(c => `${c}電梯大樓 ${say(c, 'lift')}，公寓 ${say(c, 'walkup')}`).join('；') + '。';
}
function tyTotals(c) {
  const s = TYPES.sales[c], sum = Object.values(s).reduce((x, v) => x + v[0], 0), n = k => k === 'all' ? sum : k === 'lift' ? s.tower[0] + s.mid[0] : s[k][0];
  return `<div><h3 style="margin-top:16px">${c}　${f(sum)} 件</h3><div class="fit names">${table(['房型', '單價中位數', '比一年前', '比五年前', '占成交'], TY.rows.map(([k, t]) => [t, tyPrice(tyVal(c, k)), tyPct(tyChg(c, k, 1)), tyPct(tyChg(c, k, 2)), (n(k) / sum * 100).toFixed(0) + '%']))}</div></div>`;
}
const tyList = () => geo.filter(g => TY.city === 'all' || g.c === +TY.city).map(g => g.n).sort((a, b) => (tyVal(b, tyKey()) ?? -1) - (tyVal(a, tyKey()) ?? -1));
const tyShown = () => TY.area ? [TY.area, tyCity(TY.area)] : TY.city === 'all' ? ['台北市', '新北市'] : [['新北市', '台北市'][TY.city]];
function tySplit(title, bands) {
  const shown = tyShown(), v = a => bands.map(([k]) => tyVal(a, `${TY.type}-${k}`)), max = top0(shown.flatMap(v));
  return `<div class="tyhb"><h3 style="margin-top:16px">${title}</h3>${shown.map(a => `<p class="mute" style="margin-top:10px">${a}</p>` + bands.map(([k, t], i) => bar(t, v(a)[i] == null ? null : +v(a)[i].toFixed(1), max, k === TY.cond, '不足')).join('')).join('')}</div>`;
}
function typePage() {
  const k = tyKey(), name = tyName(), list = tyList(), low = list.filter(a => tyVal(a, k) == null), c = TY.cuts, t = TY.types.find(x => x[0] === TY.type)[1], split = TY.type !== 'house';
  const opt = l => l.map(([v, n]) => `<option value="${v}" ${v === TY.cond ? 'selected' : ''}>${n}</option>`).join('');
  const row = a => `<button class="r ty ${a === TY.area ? 'on' : ''}" data-a="${a}" aria-pressed="${a === TY.area}"><span>${a}</span><b>${tyPrice(tyVal(a, k))}</b><span>${tyPct(tyChg(a, k, 1))}</span><span>${tyPct(tyChg(a, k, 2))}</span><span>${f(tyN(a, k))}</span></button>`;
  const unsplit = x => { const s = TYPES.sales[x]; return Math.round((1 - tyN(x, 'lift') / (s.tower[0] + s.mid[0])) * 100); };
  return group('各房型', `<p>完工滿 2 年的中古屋，近一年成交的每坪單價中位數，單位是萬元，已扣掉車位。</p><div class="cols">${['台北市', '新北市'].map(tyTotals).join('')}</div>`)
    + `<div class="pick typick"><div class="seg" id="tytype" role="group" aria-label="房型"></div><div class="seg" id="tycity" role="group" aria-label="城市"></div><select id="tycond" aria-label="坪數或屋齡" ${split ? '' : 'disabled'}><option value="">不分坪數和屋齡</option><optgroup label="坪數">${opt(TY.size)}</optgroup><optgroup label="屋齡">${opt(TY.age)}</optgroup></select></div>`
    + group(`各行政區　${name}`, `<div class="main" style="padding-block:14px 0"><div class="stick"><div class="map"><svg id="tymap" viewBox="0 0 640 600" role="img" aria-label="雙北各區${name}單價中位數，數字見旁邊的列表"></svg></div><div class="key">${[`不到 ${c[0]}`, ...c.slice(1).map((b, i) => `${c[i]} 到 ${b}`), `${c[3]} 以上`].map((x, i) => `<span><i style="background:var(--s${i})"></i>${x}</span>`).join('')}<span>萬元/坪</span><span><i class="hat"></i>成交不到 ${FEW} 件</span></div><p class="note">點一區，下面的坪數、屋齡和走勢會換成該區。</p></div>
<div id="tylist"><div class="r ty h"><span></span><span>萬元/坪</span><span>比一年前</span><span>比五年前</span><span>計價件數</span></div>${list.filter(a => !low.includes(a)).map(row).join('')}${low.length ? `<p class="mute" style="margin-top:10px">成交不到 ${FEW} 件，不列價格：${low.join('、')}。</p>` : ''}</div></div><button id="tycsv" style="margin-top:14px">下載 CSV</button>`)
    + group(`坪數和屋齡　${split ? t : ''}${TY.area ? `　${TY.area}` : ''}`, (split ? `<div class="cols">${tySplit('依坪數（萬元/坪）', TY.size)}${tySplit('依屋齡（萬元/坪）', TY.age)}</div>${TY.type === 'all' ? '<p>不分房型時，老屋多半是公寓、新屋多半是大樓，價差也包含房型的差別。想單看坪數或屋齡，請選電梯大樓或公寓。</p>' : ''}` : '<p>透天厝成交太少，不再細分坪數和屋齡。單價也受土地大小影響，和大樓、公寓不能直接比。</p>') + (TY.area ? '<button id="tyback" style="margin-top:14px">回全市</button>' : ''))
    + group(`走勢　${name}`, `<div class="key" id="tykey"></div><svg class="sup" id="tyline" role="img" aria-label="${name}單價中位數走勢"></svg><p id="tywait">每一點都是到那一季為止的近一年成交，所以變化會比單月平緩。直軸不是從 0 開始。</p>`)
    + group('看這些數字要注意', `<p>中位數會受當年賣了哪些房子影響。同一種房型裡，地段、樓層和屋況仍然不同，漲跌不等於同一間房子的漲跌；要看固定條件的漲跌，請看價格指數。</p><p>坪數是權狀坪數，含公設、不含車位。車位價格或面積沒有分開登記的成交不算進單價，${['台北市', '新北市'].map(x => `${x}電梯大樓有 ${unsplit(x)}%`).join('，')}。這些成交仍算進最上面的件數和占比。</p><p>電梯大樓包含 10 樓以下有電梯的華廈，公寓是 5 樓以下沒有電梯。2020 年 7 月起登記資料不再把套房另外分一類，所以走勢從那之後開始。</p><small><a target="_blank" rel="noopener" href="${TY.url}">內政部不動產成交案件實際資訊 ↗</a></small>`);
}
// 選了行政區才讀該區的歷史，讀過就留著。
function tyHistory(a) {
  if (!a || TY.more[a]) return;
  TY.more[a] = 'busy';
  fetch('api/v1/types?area=' + encodeURIComponent(a), { cache: 'no-store', credentials: 'same-origin' }).then(r => r.ok ? r.json() : Promise.reject(r.status)).then(d => { TY.more[a] = d.series[a] || {}; }).catch(() => { TY.more[a] = 'failed'; }).then(() => { if (location.hash === '#types' && TY.area === a) { tyLine(); if (TY.more[a] === 'failed') delete TY.more[a]; } });
}
function tyLine() {
  const k = tyKey(), P = TYPES.periods, get = d => P.map((_, i) => d?.[k]?.n[i] >= FEW ? d[k].v[i] : null), more = TY.more[TY.area];
  const lines = tyShown().map(a => [a, a === '台北市' ? 'var(--k1)' : a === '新北市' ? 'var(--k0)' : 'var(--k2)', get(a === TY.area ? typeof more === 'object' ? more : null : TYPES.series[a])]);
  $('tykey').innerHTML = lines.map(([n, c]) => `<span><i style="background:${c}"></i>${n}</span>`).join('') + `<span>${more === 'busy' ? TY.area + '讀取中…' : more === 'failed' ? TY.area + '的走勢暫時讀不到，請再點一次' : ''}</span>`;
  const any = lines.some(l => l[2].some(v => v != null)); $('tyline').style.display = any ? '' : 'none';
  if (any) idxChart($('tyline'), P, lines, '萬元/坪，近一年成交');
}
function typeDraw() {
  const k = tyKey(), again = id => { render(); $(id)?.focus({ preventScroll: true }); };
  const pickArea = a => { TY.area = TY.area === a ? '' : a; tyHistory(TY.area); render(); $('tylist').querySelector(`[data-a="${a}"]`)?.focus({ preventScroll: true }); };
  seg('tytype', TY.types, TY.type, x => { TY.type = x; render(); });
  seg('tycity', [['all', '雙北'], [1, '台北市'], [0, '新北市']], TY.city, x => { TY.city = x; if (TY.area && x !== 'all' && tyCity(TY.area) !== ['新北市', '台北市'][x]) TY.area = ''; render(); });
  $('tycond').onchange = e => { TY.cond = e.target.value; again('tycond'); };
  const s = $('tymap'), on = g => TY.city === 'all' || g.c === +TY.city, fs = 13 * 640 / (s.getBoundingClientRect().width || 600), put = []; let names = '';
  for (const g of geo.filter(on).sort((x, y) => (y.n === TY.area) - (x.n === TY.area) || tyN(y.n, 'all') - tyN(x.n, 'all'))) {
    const t = g.n.slice(0, -1), w = t.length * fs, [x, y] = g.x, q = [x - w / 2, y - fs, x + w / 2, y + fs * .3];
    if (q[0] < 0 || q[2] > 640 || put.some(p => p[0] < q[2] && p[2] > q[0] && p[1] < q[3] && p[3] > q[1])) continue;
    put.push(q); names += `<text x="${x}" y="${y + fs * .35}" style="font-size:${fs}px;stroke-width:${fs / 4}px">${t}</text>`;
  }
  // 總覽的地圖隱藏時，同名的斜線圖樣畫不出來，所以這裡用自己的一份。
  const paint = a => { const v = tyVal(a, k); return v == null ? 'url(#tyhatch)' : `var(--s${TY.cuts.filter(c => v >= c).length})`; }, sel = geo.find(g => g.n === TY.area);
  s.innerHTML = HATCH.replace('id="hatch"', 'id="tyhatch"') + geo.map(g => on(g) ? `<path d="${g.p}" data-a="${g.n}" fill="${paint(g.n)}"/>` : `<path class="o" d="${g.p}"/>`).join('') + (sel ? `<path class="s" d="${sel.p}" style="fill:none;pointer-events:none"/>` : '') + names;
  s.onpointermove = e => { const a = e.target.dataset.a; tip(e, a && `<b>${a}</b><br>${tyVal(a, k) == null ? `成交 ${tyN(a, k)} 件，樣本不足` : `${tyPrice(tyVal(a, k))} 萬元/坪，${f(tyN(a, k))} 件<br>比一年前 ${tyChg(a, k, 1) == null ? '樣本不足' : grow(tyChg(a, k, 1))}`}`); };
  s.onpointerleave = () => tip();
  s.onclick = e => { if (e.target.dataset.a) pickArea(e.target.dataset.a); };
  $('tylist').onclick = e => { const a = e.target.closest('[data-a]')?.dataset.a; if (a) pickArea(a); };
  if (TY.area) $('tyback').onclick = () => { TY.area = ''; render(); };
  tyLine();
  $('tycsv').onclick = () => moveSave(`home-price-${tyKey()}-${TYPES.at[0]}.csv`, [['城市', '行政區', '條件', '期間', '單價中位數（萬元/坪）', '計價件數', '一年前單價', '一年前件數', '五年前單價', '五年前件數'],
    ...[...tyShown().filter(a => a.endsWith('市')), ...tyList()].map(a => [a.endsWith('市') ? a : tyCity(a), a.endsWith('市') ? '全市' : a, tyName().replace('，', ' '), tySpan(TYPES.at[0]), ...[0, 1, 2].flatMap(i => [tyVal(a, k, i), tyN(a, k, i)])])]);
}
function typeQuality() {
  return group('房型、坪數與屋齡', `<div class="line"><b>雙北 41 區中古屋</b>　<span class="tag">已接入</span><p>${TYPES.periods.length} 期，最近一期是 ${tySpan(TYPES.at[0])}。每季更新一次，每期都是近一年的成交，不到 ${FEW} 件不列價格。篩選條件和實價登錄房價相同。沒有完工日期的成交不列入屋齡。</p><small><a target="_blank" rel="noopener" href="${TY.url}">內政部不動產成交案件實際資訊 ↗</a></small></div>`);
}

'use strict';
// 買方輪廓頁：新辦房貸的人幾歲、年收入多少、買多舊的房子。資料取自 /api/v1/buyers，每季，只到縣市層級。
// 共用 app.js 的 f、cl、ym、seg、group、table，priceindex.js 的 idxChart，與 transfers.js 的 moveSave。
let BUY = null; // 沒有資料時不出現這一頁
const BUYER = { years: 5, areas: [...CITIES.map(c => [c, COLOR[c]]), ['全國', 'var(--mute)']],
  // pick：走勢圖與最右欄看的那幾組。
  kinds: [
    { m: 'buyer_age', name: '買方年齡', groups: [['a20', '20 到 29 歲'], ['a30', '30 到 39 歲'], ['a40', '40 到 49 歲'], ['a50', '50 到 59 歲'], ['a60', '60 歲以上']], pick: ['a20', 'a30'], what: '不到 40 歲', text: '當季新辦房貸的貸款人年齡，由出生日期推算。' },
    { m: 'buyer_income', name: '買方年收入', groups: [['i0', '不到 60 萬'], ['i60', '60 到 99 萬'], ['i100', '100 到 199 萬'], ['i200', '200 到 299 萬'], ['i300', '300 萬以上']], pick: ['i200', 'i300'], what: '200 萬以上', text: '貸款人自己的年收入，由銀行報送，不是全家的收入。金額沒有扣掉物價上漲，所以高收入的比例本來就會慢慢變高。' },
    { m: 'buyer_home_age', name: '買的房子屋齡', groups: [['h0', '不到 3 年'], ['h3', '3 到 11 年'], ['h12', '12 到 20 年'], ['h21', '21 到 29 年'], ['h30', '30 年以上']], pick: ['h30'], what: '30 年以上', text: '拿來抵押的那間房子的屋齡。預售屋要到完工交屋、開始貸款時才算進來，所以新建案集中交屋的那幾季，不到 3 年的比例會特別高。' },
  ] };
const buyAll = (d, a, i) => { const v = Object.values(d.values[a]).map(x => x[i]); return v.includes(null) ? null : v.reduce((x, y) => x + y, 0); };
const buyShare = (d, a, i, keys) => { const n = i < 0 ? null : buyAll(d, a, i); return n ? keys.reduce((s, k) => s + d.values[a][k][i], 0) / n * 100 : null; };
const buyPct = v => v == null ? '—' : v.toFixed(1) + '%';
const buyGap = (d, a, keys, back) => { const i = d.periods.length - 1, x = buyShare(d, a, i, keys), y = buyShare(d, a, i - back, keys); return x == null || y == null ? null : x - y; };
const buyPoint = v => v == null ? '—' : Math.abs(v) < .05 ? '持平' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`;
function buyWhy() {
  const k = BUYER.kinds[0], d = BUY[k.m], i = d.periods.length - 1;
  return `${ym(d.periods[i])}新辦房貸的人，${k.what}的比例：` + BUYER.areas.map(([a]) => `${a} ${buyPct(buyShare(d, a, i, k.pick))}`).join('，') + '。';
}
function buyBlock(k) {
  const d = BUY[k.m], i = d.periods.length - 1, share = (a, g) => buyShare(d, a, i, [g]);
  const bar = a => `<span class="agebar" role="img" aria-label="${k.groups.map(([g, t]) => `${t} ${buyPct(share(a, g))}`).join('、')}">${k.groups.map(([g], j) => `<i style="width:${share(a, g)}%;background:var(--s${j})"></i>`).join('')}</span>`;
  return group(k.name, `<p>${k.text}</p><div class="cols"><div><h3 style="margin-top:16px">${ym(d.periods[i])}</h3><div class="r age buyer h"><span></span><span></span><span>${k.what}</span><span>貸款筆數</span></div>${BUYER.areas.map(([a]) => `<div class="r age buyer"><span>${a}</span>${bar(a)}<b>${buyPct(buyShare(d, a, i, k.pick))}</b><span>${f(buyAll(d, a, i))}</span></div>`).join('')}
<div class="fit bands" style="margin-top:8px">${table([k.name.replace('買方', '').replace('買的房子', ''), ...BUYER.areas.map(([a]) => a)], k.groups.map(([g, t], j) => [`<i class="sw" style="height:12px;background:var(--s${j})"></i>${t}`, ...BUYER.areas.map(([a]) => buyPct(share(a, g)))]))}</div></div>
<div><h3 style="margin-top:16px">${k.what}的比例</h3><div class="key">${BUYER.areas.map(([a, c]) => `<span><i style="background:${c}"></i>${a}</span>`).join('')}</div><svg class="buy" data-m="${k.m}" role="img" aria-label="${k.what}的比例走勢" style="height:210px;margin-top:10px;touch-action:pan-y"></svg>
<div class="fit">${table(['地區', '最新', '比一年前', '比五年前'], BUYER.areas.map(([a]) => [a, buyPct(buyShare(d, a, i, k.pick)), ...[4, 20].map(b => { const v = buyGap(d, a, k.pick, b); return `<span class="${buyPoint(v) === '持平' ? '' : cl(v)}">${buyPoint(v)}</span>`; })]))}</div><p class="mute">變化的單位是百分點。</p></div></div>`);
}
function buyPage() {
  const d = BUY.buyer_age;
  return `<div class="bar" style="padding-top:24px"><p class="mute">只算有辦房貸的人，現金買房的不在裡面。統計只到縣市，沒有行政區。</p><div class="seg" id="buyrange" role="group" aria-label="期間"></div></div>`
    + BUYER.kinds.map(buyBlock).join('')
    + group('看這些數字要注意', `<p>貸款人不一定是真正住進去或出錢的人，例如父母用子女的名字貸款。</p><p>${CITY.includes('台北市') ? '台北市一季只有兩三千筆' : '單一縣市一季的筆數不多'}，比例上下一兩個百分點很常見，要看連續幾季的方向。</p><small><a target="_blank" rel="noopener" href="${d.source_url}">聯徵中心 住宅貸款統計查詢網 ↗</a>　${ym(d.periods[0])}到 ${ym(d.periods.at(-1))}</small><br><button id="buycsv" style="margin-top:12px">下載每季 CSV</button>`);
}
function buyDraw() {
  const P = BUY.buyer_age.periods;
  seg('buyrange', [[5, '近 5 年'], [0, `${P[0].slice(0, 4)} 年起`]], BUYER.years, x => { BUYER.years = +x; render(); });
  document.querySelectorAll('svg.buy').forEach(s => {
    const k = BUYER.kinds.find(x => x.m === s.dataset.m), d = BUY[k.m], from = BUYER.years ? Math.max(0, d.periods.length - BUYER.years * 4 - 1) : 0;
    idxChart(s, d.periods.slice(from), BUYER.areas.map(([a, c]) => [a, c, d.periods.map((_, i) => buyShare(d, a, i, k.pick)).slice(from)]), '單位是 %');
  });
  $('buycsv').onclick = () => moveSave(`home-loan-buyers-${P[0]}-${P.at(-1)}.csv`, [['季', '地區', '項目', '組別', '貸款筆數', '占比%'], ...BUYER.kinds.flatMap(k => BUY[k.m].periods.flatMap((p, i) => BUYER.areas.flatMap(([a]) => k.groups.map(([g, t]) => [p, a, k.name, t, BUY[k.m].values[a][g][i], buyShare(BUY[k.m], a, i, [g])?.toFixed(2)]))))]);
}
function buyQuality() {
  const d = BUY.buyer_age;
  return group('買方輪廓', `<div class="line"><b>新承做房貸的借款人年齡、年收入與房屋屋齡</b>　<span class="tag">已接入</span><p>${ym(d.periods[0])}到 ${ym(d.periods.at(-1))}，每季，兩市與全國。每季各組相加都和該市的總筆數核對。只含有貸款的買方。</p><small><a target="_blank" rel="noopener" href="${d.source_url}">聯徵中心 住宅貸款統計查詢網 ↗</a></small></div>`);
}

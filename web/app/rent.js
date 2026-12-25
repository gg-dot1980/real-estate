'use strict';
// 租金與毛投報率（/api/v1/rents，按季）。畫面沿用 app.js 的地圖、時間軸與熱度，這裡只放指標定義與說明文字。
// R.year 是近 4 季合計（2024Q3 起）；還沒匯入時沿用單季數字。
let R = null;
const ENOUGH = 30; // 近 4 季的漲跌，兩期都要滿這個件數才列
const rolling = () => !!R?.year, rentData = () => R.year || R, rentName = s => (rolling() ? '近四季' : '') + s;
const kindCount = (a, k, p) => { const i = R.periods.indexOf(p), v = R.areas[a]?.[k].slice(rolling() ? Math.max(0, i - 3) : i, i + 1) || []; return !v.length || v.includes(null) ? null : v.reduce((x, y) => x + y, 0); };
const RENT = {
  ru: { f: 'r', n: 'rn', name: '租金單價中位數', tab: '租金單價', unit: '元/坪', cuts: LOW ? [[500, 600, 700, 800]] : [[700, 900, 1100, 1400], [700, 900, 1100, 1400]] },
  rt: { f: 't', n: 'tn', name: '整戶月租中位數', tab: '月租', unit: '元', cuts: LOW ? [[18000, 21000, 24000, 28000]] : [[18000, 24000, 32000, 45000], [18000, 24000, 32000, 45000]] },
  ry: { f: 'y', n: 'yn', name: '毛投報率', tab: '毛投報率', unit: '%', pts: true, cuts: LOW ? [[2.6, 2.9, 3.2, 3.6]] : [[1.8, 2.1, 2.4, 2.8], [1.8, 2.1, 2.4, 2.8]] },
};
function rent(k, city = S.city) {
  const s = RENT[k], all = CITY[city], D = rentData(), at = (a, f, i) => D.areas[a]?.[f][i] ?? null;
  // 毛投報率要等該季買賣登記到齊，所以最後一期可能比租金早一季。
  const last = k === 'ry' ? D.periods.findLastIndex((_, i) => at(all, 'y', i) != null) + 1 : D.periods.length, P = D.periods.slice(0, last), out = i => i < 0 || i >= P.length;
  return { min: 0, ...s, cuts: s.cuts[0], name: rentName(s.name), short: rentName(s.name), back: 4, vs: rolling() ? '比一年前' : '比去年同季', enough: rolling() ? ENOUGH : FEW, long: true, home: true, rent: true, price: true, k, at: k === 'ry' ? 'yield' : 'rent', periods: P, all, list: areas(city),
    n: (a, i) => out(i) ? null : at(a, s.n, i) ?? 0,
    get: (a, i) => out(i) || (at(a, s.n, i) ?? 0) < FEW ? null : at(a, s.f, i),
    lack: (a, i) => { const n = at(a, 'rn', i) ?? 0; return k !== 'ry' ? `租約 ${at(a, s.n, i) ?? 0} 件，樣本不足` : n < FEW ? `租約 ${n} 件，樣本不足` : '中古屋成交太少，不計算'; } };
}
const RENT_NOTE = {
  ru: () => `一般市場的整戶住宅租約，${span4()}。只算沒有附車位的租約，因為車位租金多半沒有分開登記。`,
  rt: () => `一般市場的整戶住宅租約，${span4()}。月租含附車位的租約，會受坪數影響，比較租金高低請看租金單價。`,
  ry: () => `毛投報率＝${rentName('租金單價中位數')} × 12 ÷ ${rolling() ? '同期' : '同一季'}中古屋單價中位數。沒有扣稅、管理費、修繕和空租。出租的和成交的不是同一批房子，屋齡、坪數、樓層都不同，適合看各區高低和走勢，不適合當成某一間的報酬。`,
};
const span4 = () => rolling() ? '每一期合併當季和前三季的租約' : '依訂約季計算';
const rentNote = () => (RENT_NOTE[X.k]?.() || '') + ' 不含社會住宅包租代管、包租業的包租與轉租，也不含套房和雅房。資料是有申報的租約，多半經由仲介或租賃業者，房東自己出租的常常沒有登記。';
function rentWhy(a) {
  const t = [X.pts ? `租金依 ${f(rentData().areas[a].rn[I])} 件租約計算。` : `依 ${f(X.n(a, I))} 件租約計算。`];
  if (thin(a)) t.push(`兩期沒有都滿 ${X.enough} 件，不列漲跌。`);
  if (S.area && val(X.all) != null) t.push(`${X.all}是 ${f(val(X.all))}${X.pts ? '' : ' '}${X.unit}。`);
  return t;
}
// 右側說明：[事實列, 下方圖表]
function rentSide(a) {
  const P = X.periods, D = rentData(), c = D.areas[a], hi = P.map((p, i) => [val(a, i), p]).filter(r => r[0] != null).sort((x, y) => y[0] - x[0])[0], show = (k, u) => { const v = rent(k).get(a, I); return v == null ? '樣本不足' : f(v) + ' ' + u; };
  const facts = [[X.vs, change(a), cl(chg(a))]], loan = cityLoanRate(X.all, P[I]);
  if (X.pts) {
    facts.push(['租金單價', show('ru', '元/坪')], [rolling() ? '同期中古屋單價' : '同季中古屋單價', c?.p[I] == null ? '樣本不足' : f(c.p[I]) + ' 萬元/坪']);
    if (val(a) != null && loan != null) { const d = val(a) - loan; facts.push([`同季${X.all}新承做房貸利率`, loan + '%'], ['毛投報率減房貸利率', pc(d), cl(d)]); }
  } else facts.push(X.k === 'ru' ? ['整戶月租中位數', show('rt', '元')] : ['租金單價中位數', show('ru', '元/坪')], ['毛投報率', D.areas[X.all].y[I] == null ? '等買賣登記到齊' : show('ry', '%')]);
  facts.push(['這段期間最高', hi ? `${f(hi[0])}，${ym(hi[1])}` : '—']);
  const same = P.map((p, i) => [p, val(a, i), i]).filter(([p]) => mo(p) === mo(P[I]));
  let more = `<h3>${rolling() ? `歷年近四季，到第 ${mo(P[I])} 季` : `歷年第 ${mo(P[I])} 季`}</h3>` + same.map(([p, x, i]) => bar(p.slice(0, 4) + ' 年', x, top0(same.map(r => r[1])), i === I)).join('');
  const n = ['market', 'social', 'sublet'].map(k => kindCount(a, k, P[I]));
  if (!n.includes(null)) {
    const kinds = [['一般市場', n[0]], ['社會住宅', n[1]], ['包租轉租', n[2]]], sum = kinds.reduce((s, r) => s + r[1], 0);
    more += `<h3 style="margin-top:18px">${rolling() ? '近四季' : '這一季'}的整戶租約 ${f(sum)} 件</h3>` + kinds.map(([n, x], i) => bar(n, x, top0(kinds.map(r => r[1])), i === 0)).join('') + '<p class="mute" style="margin-top:8px">只有「一般市場」用來算租金。社會住宅的租金是打折後的金額，混在一起會把行情拉低。</p>';
  }
  return [facts, more + (S.area ? '' : movers())];
}
const rentQuality = () => R ? group('實價登錄租金與毛投報率', `<div class="line"><b>雙北 41 區整戶住宅租約</b>　<span class="tag">已接入</span><p>${ym(R.periods[0])}到 ${ym(R.periods.at(-1))}，依訂約季計算。${ym(R.periods[0])}以前的檔案沒有出租型態和社會住宅欄位，分不出整戶與補貼租約，所以不列。${rolling() ? `市場總覽的租金每期合併近四季，從 ${ym(R.year.periods[0])}開始；兩期都滿 ${ENOUGH} 件才列漲跌。新北的社宅還原是估算值，只供對照，不計入租金中位數和毛投報率。` : ''}${rentNote()} 租約或中古屋成交不到 ${FEW} 件就不列。</p><small><a target="_blank" rel="noopener" href="https://plvr.land.moi.gov.tw/DownloadOpenData">內政部不動產成交案件實際資訊 ↗</a></small></div>`) : '';
// 新北的社宅還原租金，和一般租金對照。估算值，不進上面的任何數字。
function rentSocial(box) {
  const D = R?.year, p = X.periods[I], i = D ? D.periods.indexOf(p) : -1; if (!D || X.k !== 'ru' || !isNT() || i < 0) return false;
  const rows = X.list.map(a => ({ a, m: X.get(a, I), n: X.n(a, I), s: D.areas[a]?.s[i], sn: D.areas[a]?.sn[i] })).filter(r => r.m != null && r.s != null).map(r => ({ ...r, d: rate(r.m, r.s, 0) })).sort((x, y) => y.m - x.m);
  if (!rows.length) return false;
  const v = rows.flatMap(r => [r.m, r.s]), lo = Math.floor(Math.min(...v) / 200) * 200, hi = Math.ceil(Math.max(...v) / 200) * 200, x = n => (n - lo) / (hi - lo) * 100, ticks = Array.from({ length: (hi - lo) / 200 + 1 }, (_, j) => lo + j * 200), near = rows.filter(r => Math.abs(r.d) <= 10).length;
  box.innerHTML = `<h2>社宅租金還原後的對照 <span class="tag wait">估算值</span></h2><p class="mute">近四季，到 ${ym(p)}，租金單價中位數（元/坪）。只供對照，不計入上面的租金、地圖和毛投報率。</p>
<div class="key soc"><span><i style="background:var(--on)"></i>一般租金（實際登錄）</span><span><i style="background:var(--k0)"></i>社宅還原（估算）</span></div>
<div class="pr mute"><span>行政區</span><div class="px">${ticks.map(t => `<span style="left:${x(t)}%">${f(t)}</span>`).join('')}</div><span>差距</span></div>`
    + rows.map(r => `<div class="pr" data-n="${r.a}" role="img" aria-label="${r.a}，一般租金 ${f(r.m)}，社宅還原 ${f(r.s)}，差距 ${pc(r.d)}"><span>${r.a}</span><div class="pt"><u style="left:${x(Math.min(r.m, r.s))}%;width:${Math.abs(x(r.m) - x(r.s))}%"></u><i style="left:${x(r.m)}%;background:var(--on)"></i><i style="left:${x(r.s)}%;background:var(--k0)"></i></div><span>${Math.abs(r.d) > 10 ? `<b>${pc(r.d)}</b>` : pc(r.d)}</span></div>`).join('')
    + `<p class="note">${rows.length} 區中有 ${near} 區差距在 10% 以內。社會住宅包租代管登錄的是簽約全額，沒有扣掉政府補助。這裡把代管租金除以 0.9、包租轉租除以 0.8，還原簽約時的折扣，再依該區一般租約的房型、屋齡和坪數比例加權。2025 年 8 月起的新要點不再寫明折數，之後的案件沿用同樣折數。一般租約不到 ${FEW} 件或社宅不到 30 件的區不列。台北誤差較大，不做。</p>`;
  box.onpointermove = e => { const r = rows.find(q => q.a === e.target.closest('[data-n]')?.dataset.n); tip(e, r && `<b>${r.a}</b><br>一般租金 ${f(r.m)}（${f(r.n)} 件）<br>社宅還原 ${f(r.s)}（${f(r.sn)} 件）`); };
  box.onpointerleave = () => tip();
  return true;
}

'use strict';
// 租金與毛投報率（/api/v1/rents，按季）。畫面沿用 app.js 的地圖、時間軸與熱度，這裡只放指標定義與說明文字。
let R = null;
const RENT = {
  ru: { f: 'r', n: 'rn', name: '租金單價中位數', tab: '租金單價', unit: '元/坪', cuts: [[700, 900, 1100, 1400], [700, 900, 1100, 1400]] },
  rt: { f: 't', n: 'tn', name: '整戶月租中位數', tab: '月租', unit: '元', cuts: [[18000, 24000, 32000, 45000], [18000, 24000, 32000, 45000]] },
  ry: { f: 'y', n: 'yn', name: '毛投報率', tab: '毛投報率', unit: '%', pts: true, cuts: [[1.8, 2.1, 2.4, 2.8], [1.8, 2.1, 2.4, 2.8]] },
};
function rent(k, city = S.city) {
  const s = RENT[k], all = CITY[city], at = (a, f, i) => R.areas[a]?.[f][i] ?? null;
  // 毛投報率要等該季買賣登記到齊，所以最後一期可能比租金早一季。
  const last = k === 'ry' ? R.periods.findLastIndex((_, i) => at(all, 'y', i) != null) + 1 : R.periods.length, P = R.periods.slice(0, last), out = i => i < 0 || i >= P.length;
  return { min: 0, ...s, cuts: s.cuts[0], short: s.name, back: 4, vs: '比去年同季', long: true, home: true, rent: true, price: true, k, at: k === 'ry' ? 'yield' : 'rent', periods: P, all, list: areas(city),
    n: (a, i) => out(i) ? null : at(a, s.n, i) ?? 0,
    get: (a, i) => out(i) || (at(a, s.n, i) ?? 0) < FEW ? null : at(a, s.f, i),
    lack: (a, i) => { const n = at(a, 'rn', i) ?? 0; return k !== 'ry' ? `租約 ${at(a, s.n, i) ?? 0} 件，樣本不足` : n < FEW ? `租約 ${n} 件，樣本不足` : '中古屋成交太少，不計算'; } };
}
const RENT_NOTE = {
  ru: '一般市場的整戶住宅租約，依訂約季計算。只算沒有附車位的租約，因為車位租金多半沒有分開登記。',
  rt: '一般市場的整戶住宅租約，依訂約季計算。月租含附車位的租約，會受坪數影響，比較租金高低請看租金單價。',
  ry: '毛投報率＝租金單價中位數 × 12 ÷ 同一季中古屋單價中位數。沒有扣稅、管理費、修繕和空租。出租的和成交的不是同一批房子，屋齡、坪數、樓層都不同，適合看各區高低和走勢，不適合當成某一間的報酬。',
};
const rentNote = () => RENT_NOTE[X.k] + ' 不含社會住宅包租代管、包租業的包租與轉租，也不含套房和雅房。資料是有申報的租約，多半經由仲介或租賃業者，房東自己出租的常常沒有登記。';
function rentWhy(a) {
  const t = [X.pts ? `租金依 ${f(R.areas[a].rn[I])} 件租約計算。` : `依 ${f(X.n(a, I))} 件租約計算。`];
  if (S.area && val(X.all) != null) t.push(`${X.all}是 ${f(val(X.all))}${X.pts ? '' : ' '}${X.unit}。`);
  return t;
}
// 右側說明：[事實列, 下方圖表]
function rentSide(a) {
  const P = X.periods, c = R.areas[a], hi = P.map((p, i) => [val(a, i), p]).filter(r => r[0] != null).sort((x, y) => y[0] - x[0])[0], show = (k, u) => { const v = rent(k).get(a, I); return v == null ? '樣本不足' : f(v) + ' ' + u; };
  const facts = [[X.vs, pc(chg(a)), cl(chg(a))]], loan = data.loans.find(l => l[0] === X.all);
  if (X.pts) {
    facts.push(['租金單價', show('ru', '元/坪')], ['同季中古屋單價', c?.p[I] == null ? '樣本不足' : f(c.p[I]) + ' 萬元/坪']);
    if (P[I] === data.periods.loans && val(a) != null && loan) { const d = val(a) - loan[2]; facts.push([`同季${X.all}新承做房貸利率`, loan[2] + '%'], ['毛投報率減房貸利率', pc(d), cl(d)]); }
  } else facts.push(X.k === 'ru' ? ['整戶月租中位數', show('rt', '元')] : ['租金單價中位數', show('ru', '元/坪')], ['毛投報率', R.areas[X.all].y[I] == null ? '等買賣登記到齊' : show('ry', '%')]);
  facts.push(['這段期間最高', hi ? `${f(hi[0])}，${ym(hi[1])}` : '—']);
  const same = P.map((p, i) => [p, val(a, i), i]).filter(([p]) => mo(p) === mo(P[I]));
  let more = `<h3>歷年第 ${mo(P[I])} 季</h3>` + same.map(([p, x, i]) => bar(p.slice(0, 4) + ' 年', x, top0(same.map(r => r[1])), i === I)).join('');
  if (c && c.market[I] != null) {
    const kinds = [['一般市場', c.market[I]], ['社會住宅', c.social[I]], ['包租轉租', c.sublet[I]]], sum = kinds.reduce((s, r) => s + r[1], 0);
    more += `<h3 style="margin-top:18px">這一季的整戶租約 ${f(sum)} 件</h3>` + kinds.map(([n, x], i) => bar(n, x, top0(kinds.map(r => r[1])), i === 0)).join('') + '<p class="mute" style="margin-top:8px">只有「一般市場」用來算租金。社會住宅的租金是打折後的金額，混在一起會把行情拉低。</p>';
  }
  return [facts, more + (S.area ? '' : movers())];
}
const rentQuality = () => R ? group('實價登錄租金與毛投報率', `<div class="line"><b>雙北 41 區整戶住宅租約</b>　<span class="tag">已接入</span><p>${ym(R.periods[0])}到 ${ym(R.periods.at(-1))}，依訂約季計算。${ym(R.periods[0])}以前的檔案沒有出租型態和社會住宅欄位，分不出整戶與補貼租約，所以不列。${rentNote()} 租約或中古屋成交不到 ${FEW} 件就不列。</p><small><a target="_blank" rel="noopener" href="https://plvr.land.moi.gov.tw/DownloadOpenData">內政部不動產成交案件實際資訊 ↗</a></small></div>`) : '';

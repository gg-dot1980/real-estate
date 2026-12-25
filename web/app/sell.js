'use strict';
// 「我想賣房」：賣價扣掉仲介費、土地增值稅、所得稅和剩餘貸款，還剩多少。算式在 linkstats.js 的 landTax、sellNet。
// 共用 start.js 的滑桿（DIAL）、stack、costLine、REF，和 land.js 的 landAt。讀者沒填的數字用估計值，填過的留在 SELL.input，不儲存。
const SELL = { self: true, input: {}, open: false, years: 8,
  // 土地持分中位數（平方公尺）和土地公告現值占總價的 %：近一年中古大樓、華廈、公寓成交，現值用該區都市土地平均推估。做法在 README「賣方實拿」。
  land: { 台北市: { area: 23.4, share: 14.5, n: 7261 }, 新北市: { area: 20.2, share: 10.9, n: 13647 }, ...Object.fromEntries(NEWS.map(c => [c, { area: 20.2, share: CALCS[c].share, guess: true }])) },
  income: 12, // 所得稅率 %，本站假設。和房屋評定現值（landlord.js 的 RENT_BASE）一樣，只用在 2015 年以前買的房子
  fields: [['area', '土地持分面積（平方公尺）'], ['now', '現在的公告土地現值（元／平方公尺）'], ['then', '前次移轉現值（元／平方公尺）']], old: [['house', '房屋評定現值（萬元）'], ['income', '所得稅率（%）']] };
Object.assign(DIAL, {
  held: { min: .5, max: Object.fromEntries(CITY.map(c => [c, 40])), step: .5, unit: '年', name: '持有多久', back: '回到 8 年' },
  cost: { min: 100, max: dealTop, step: 50, unit: '萬元', name: '當初買多少', back: '回到估計值' },
  debt: { min: 0, max: LUXURY.at, step: 50, unit: '萬元', name: '剩下的貸款', back: '回到估計值' },
});
Object.assign(DIAL_PARTS, { held: ['seller'], cost: ['seller'], debt: ['seller'] });
Object.assign(dialMid, { held: () => SELL.years, cost: c => sellCost(c), debt: c => sellDebt(c) });

const sellToday = () => (data.data_date || data.date).slice(0, 10);
// 買進的年月。房地合一稅從 2016 年 1 月 1 日以後取得的房子開始。
const sellFrom = held => { const [y, m] = sellToday().split('-').map(Number), k = y * 12 + m - 1 - Math.round(held * 12); return { y: Math.floor(k / 12), m: k % 12 + 1 }; };
const sellOld = c => sellFrom(dialAt('held', c)).y < 2016;
// 某年月的季資料；比資料早就用最早一季，比資料晚就用最新一季。
const sellQ = (s, { y, m }) => { const k = y * 4 + Math.floor((m - 1) / 3), ks = [...s.keys()].sort((a, b) => a - b); return s.get(k) ?? s.get(k < ks[0] ? ks[0] : ks.findLast(q => q <= k)); };
const sellFirst = c => Math.min(...anData().C[c].hpi.keys());
// 買價用房價指數從賣價往回推；剩餘貸款用買進那一季的平均成數，30 年本息平均攤還。
function sellCost(c) { const s = anData().C[c].hpi, last = s.get(Math.max(...s.keys())); return dialAt('deal', c) * sellQ(s, sellFrom(dialAt('held', c))) / last; }
function sellDebt(c) { const s = anData().C[c], at = sellFrom(dialAt('held', c)); return LS.left(dialAt('cost', c) * sellQ(s.ltv, at) / 100, sellQ(s.rate, at), dialAt('held', c) * 12); }
// 公告土地現值從買進那一年到現在漲了幾倍，用歷年調幅連乘。from 是實際算到的最早一年，比買進年晚就是資料不夠早。
function sellRise(c, year) {
  const own = y => (c === '台北市' ? landAt('taipei_land_change', c, 'value', String(y)) : null) ?? landAt('city_land_change', c, 'value', String(y));
  if (!G) return null; let y = +sellToday().slice(0, 4), k = 1; while (y > year && own(y) == null) y--; // 今年的還沒公布
  if (own(y) == null) return y === year ? { k, from: year } : null;
  for (; y > year; y--) { const v = own(y); if (v == null) break; k *= 1 + v / 100; }
  return { k, from: y };
}
// 物價調整：最新月 ÷ 買進月。沒有物價資料時不調整，稅會偏高。
function sellCpi({ y, m }) { const d = RENTS?.national, v = d?.values.all, i = d ? d.periods.indexOf(`${y}-${String(m).padStart(2, '0')}`) : -1; return i >= 0 && v[i] ? v.findLast(x => x != null) / v[i] : null; }
function sellGuess(c) {
  const L = SELL.land[c], at = sellFrom(dialAt('held', c)), rise = sellRise(c, at.y), own = SELL.input[c] || {}, area = L.area, use = own.area ?? area, now = dialAt('deal', c) * 1e4 * L.share / 100 / use;
  return { area, now: Math.round(now), then: Math.round((own.now ?? now) / (rise?.k ?? 1)), house: RENT_BASE[c].house, income: SELL.income, rise };
}
function sellNow(c) {
  const g = sellGuess(c), own = SELL.input[c] || {}, x = Object.fromEntries([...SELL.fields, ...SELL.old].map(([k]) => [k, own[k] ?? g[k]])), held = dialAt('held', c), at = sellFrom(held), cpi = sellCpi(at), buy = dialAt('cost', c), s = anData().C[c];
  const cost = buy * (1 + LS.entry({ price: buy, ltv: sellQ(s.ltv, at), rate: sellQ(s.rate, at), ...buyFees(c) }).costs / 100);
  const run = over => LS.sellNet({ price: dialAt('deal', c), cost, debt: dialAt('debt', c), months: held * 12, old: sellOld(c), self: SELL.self, landNow: x.area * x.now / 1e4, landThen: x.area * x.then / 1e4, cpi: cpi ?? 1, house: x.house, income: x.income, ...over });
  return { ...run(), run, g, x, held, at, cpi, buy, cost };
}
// 同樣的賣價和買價，只換持有多久，房地合一稅各是多少。[名稱, 用第幾個月算, 是否自住優惠]
const SELL_STEPS = [['2 年內', 24], ['超過 2 年到 5 年', 60], ['超過 5 年到 10 年', 120], ['超過 10 年', 121], ['自住滿 6 年', 72, true]];
function sellSteps(r) {
  const own = SELL.self && r.held >= 6, at = own ? 4 : SELL_STEPS.findIndex(([, m]) => m === 121 || r.held * 12 <= m);
  return SELL_STEPS.map(([name, m, self], i) => ({ name, on: i === at, tax: r.run({ months: m, self: !!self }).incomeTax }));
}
// 再等到下一個門檻，同樣的價格可以少繳多少。
function sellWait(r) {
  const m = r.held * 12, list = (SELL.self ? [[72, 72]] : [[24, 25], [60, 61], [120, 121]]).filter(([, k]) => k > m).map(([edge, k]) => ({ edge, less: r.incomeTax - r.run({ months: k }).incomeTax })).filter(x => x.less >= 1);
  if (!list.length) return ''; const { edge, less } = list[0], wait = edge / 12 - r.held;
  return `${wait ? `再等 ${wait} 年，` : '再多放幾天，'}${edge === 72 ? '自住滿 6 年' : `持有超過 ${edge / 12} 年`}後才賣，如果價格不變，房地合一稅少約 <b>${f(Math.round(less))} 萬元</b>。`;
}
const sellWan = v => v < .05 ? '0' : wanOf(v);
const sellTaxName = old => old ? '所得稅（舊制）' : '房地合一稅';
VIEW.seller = c => {
  const r = sellNow(c), n = v => f(Math.round(v)), short = r.net < 0, old = r.old, steps = old ? [] : sellSteps(r), top = Math.max(...steps.map(s => s.tax), 1), wait = old ? '' : sellWait(r);
  const parts = [['實拿', Math.max(0, r.net), C2], ['還貸款', r.debt, C4], ['仲介費', r.fee, C3], ['土地增值稅', r.landTax, 'var(--d5)'], [old ? '所得稅' : '房地合一稅', r.incomeTax, C1]].filter(p => p[1] >= .5);
  const say = `賣 ${n(r.price)} 萬元，${short ? `不夠付清貸款和費用，還要補約 ${n(-r.net)} 萬元` : `實拿約 ${n(r.net)} 萬元`}。`;
  const right = old ? `<div class="tax"><h3>這間房子不用繳房地合一稅</h3><p>${r.at.y} 年買的，早於 2016 年，適用舊制：只有房屋的部分要併入所得稅，土地的獲利不用繳所得稅。這裡估約 ${n(r.incomeTax)} 萬元。</p></div>`
    : `<div class="tax"><h3>賣價不變，持有越久房地合一稅越少</h3>${steps.map(s => `<div class="mk tx${s.on ? ' here' : ''}"><span>${s.name}</span><div><i class="mb" style="width:${100 * s.tax / top}%"></i></div><b>${s.tax < .5 ? '免稅' : n(s.tax) + ' 萬'}</b></div>`).join('')}<p class="mute">橘色粗體是你現在的情況。${r.gain <= 0 ? '照這個買價沒有賺錢，所以不用繳。' : ''}</p>${wait ? `<p>${wait}</p>` : ''}</div>`;
  const pct = v => pctOf(v, v, r.price), est = k => SELL.input[c]?.[k] == null ? '估計值' : '你填的', level = `${SELL.self ? '自住' : '一般'} ${r.landRate}%`;
  const more = costLine('賣價', `${n(r.price)} 萬元`) + costLine('仲介費', `最多 ${sellWan(r.fee)} 萬元`, '最多 4%', REF.split) + costLine('土地增值稅', `${sellWan(r.landTax)} 萬元`, level, REF.land)
    + `<p class="mute">土地現值 ${sellWan(r.landNow)} 萬元（${est('now')}）減掉買進時的 ${sellWan(r.landThen)} 萬元（${est('then')}）${r.cpi ? `，買進時的先依物價調高 ${((r.cpi - 1) * 100).toFixed(1)}%` : ''}，漲價 ${sellWan(r.rise)} 萬元。${SELL.land[c].guess ? `${c}沒有土地持分和現值占比的統計，借用新北市的中位數推估，建議換成自己的數字。` : ''}${r.cpi ? '' : '目前沒有買進當時的物價資料，沒有依物價調整，稅可能偏高。'}${!r.g.rise ? '目前讀不到歷年公告土地現值，先假設沒有漲，稅會偏低。' : r.g.rise.from > r.at.y ? `公告土地現值的歷年調幅只到 ${r.g.rise.from + 1} 年，更早的漲幅沒有算進來，請填前次移轉現值。` : ''}</p>`
    + (old ? costLine('所得稅（舊制）', `${sellWan(r.incomeTax)} 萬元`, '', REF.oldTax) + `<p class="mute">房地獲利 ${sellWan(r.gain)} 萬元，乘上房屋現值占房地現值的 ${(100 * r.part).toFixed(1)}%，再乘所得稅率 ${r.x.income}%。</p>`
      : costLine('房地合一稅', `${sellWan(r.incomeTax)} 萬元`, r.relief ? '自住優惠' : `${r.rate}%`, REF.gain) + `<p class="mute">賣價減掉買進成本 ${sellWan(r.cost)} 萬元（買價加仲介費、契稅等，估計值）、賣出費用和土地漲價，要課稅的獲利是 ${sellWan(r.taxable)} 萬元。${r.relief ? '其中 400 萬元免稅，超過的部分 10%。' : ''}</p>`)
    + costLine('還貸款', `${sellWan(r.debt)} 萬元`, pct(r.debt)) + costLine(short ? '還要補' : '實拿', `${sellWan(Math.abs(r.net))} 萬元`, short ? '' : pct(r.net))
    + '<p class="mute">仲介費用最大值 4%。代書費、塗銷抵押權、履約保證、提前還款違約金和整修費沒有算進來。也沒有算重購退稅。這是試算，不是正式稅額，以稅捐機關核定為準。</p>' + (r.price >= LUXURY.at[c] ? '<p class="mute">查不到高價住宅單獨的仲介費率，這裡沿用一般說法。</p>' : '');
  sellFill(c, r);
  return [say, `<div class="stks">${stack(short ? '要付的錢，比賣價多' : '賣價分成這些', parts)}${right}</div>${old && r.at.y * 4 < sellFirst(c) ? `<p class="mute">房價指數從 ${LS.qs(sellFirst(c)).slice(0, 4)} 年開始，更早買的無法估計買價，請自己拖動「當初買多少」。</p>` : ''}`, more];
};
// 估計值會跟著滑桿變，用淺色字放在空格裡；讀者填的數字不動。
function sellFill(c, r) {
  for (const [k] of [...SELL.fields, ...SELL.old]) { const i = $('sl-' + k); if (i) i.placeholder = `估計 ${f(r.g[k])}`; }
  document.querySelectorAll('.sellold').forEach(e => { e.hidden = !r.old; });
}
function sellBlock(c) {
  const box = ([k, t], old) => `<label for="sl-${k}"${old ? ' class="sellold"' : ''}>${t}<input id="sl-${k}" type="number" inputmode="decimal" min="0" step="any" value="${SELL.input[c]?.[k] ?? ''}"></label>`;
  return group('賣房實拿多少', `<p>賣掉房子，扣掉仲介費、稅和剩下的貸款，還剩多少。賣價沿用「我想買房」選的總價。買價和貸款先用估計值，換成自己的數字會更準。</p><div class="dials">${['deal', 'held', 'cost', 'debt'].map(k => dial(k, c)).join('')}</div>
    <label class="own1" for="sl-self"><input id="sl-self" type="checkbox"${SELL.self ? ' checked' : ''}><span>自己住，符合自住優惠</span></label>
    <p class="verdict" data-say="seller" aria-live="polite"></p><div data-part="seller"></div>
    <details class="more" id="selladv"${SELL.open ? ' open' : ''}><summary>填自己的土地資料，讓稅算得更準</summary><p class="mute">留空就用估計值。持分面積和前次移轉現值看土地謄本，面積要乘上你的權利範圍。公告土地現值可以到<a target="_blank" rel="noopener" href="https://lvr.land.moi.gov.tw/">內政部地政司的查詢網站 ↗</a>查。</p><form id="sellform" class="fm">${SELL.fields.map(x => box(x)).join('')}${SELL.old.map(x => box(x, true)).join('')}<button type="button" id="sellreset">恢復估計值</button></form></details>
    <details class="more"><summary>每一項怎麼算、依據和來源</summary><div class="start" data-more="seller"></div></details>
    <details class="more"><summary>自住優惠要符合什麼條件</summary><ul class="notes"><li><b>房地合一稅：</b>本人、配偶或未成年子女設籍並住滿 6 年，賣出前 6 年沒有出租或營業，也沒用過這個優惠。400 萬元內免稅，超過的部分 10%。</li><li><b>土地增值稅：</b>設籍，而且賣出前 1 年沒有出租或營業，都市土地 300 平方公尺以內，稅率 10%，一生一次。用過以後，符合「一生一屋」的條件還可以再用。</li><li>這裡勾選後兩種稅一起套用。房地合一稅不滿 6 年時，仍照一般稅率算。</li></ul>${refOf(REF.ownLand)}</details>${roleLinks('賣方與屋主')}`);
}
function sellBind(c, draw) {
  if (!$('sellform')) return;
  $('sl-self').onchange = e => { SELL.self = e.target.checked; draw('held'); };
  $('selladv').ontoggle = () => { SELL.open = $('selladv').open; };
  $('sellform').onsubmit = e => e.preventDefault();
  $('sellform').oninput = e => { const k = e.target.id.slice(3), v = e.target.value === '' ? NaN : +e.target.value, x = SELL.input[c] ||= {}; if (v >= 0 && (k !== 'area' || v > 0) && (k !== 'income' || v <= 100)) x[k] = v; else delete x[k]; draw('held'); };
  $('sellreset').onclick = () => { delete SELL.input[c]; $('sellform').reset(); $('sellform').querySelectorAll('input').forEach(i => { i.value = ''; }); draw('held'); };
}
const sellHow = `<p><b>賣房實拿多少</b>實拿＝賣價－仲介費 4%－土地增值稅－所得稅－剩餘貸款。買價的估計值用房價指數從賣價往回推，剩餘貸款用買進那一季的平均成數與利率、30 年本息平均攤還。土地漲價＝現在的土地現值－買進時的土地現值×物價調整。一般稅率依漲價是買進時的幾倍，分 20%、30%、40% 三級，持有超過 20、30、40 年，超過 20% 的那部分稅率再減 20%、30%、40%；自住 10%。土地現值沒填時，用全市中位數占總價的比例推估（${CITIES.map(c => `${c} ${SELL.land[c].share}%${SELL.land[c].guess ? '（借用新北市）' : ''}`).join('、')}），再用歷年調幅往回推，每一戶差很多，中間一半的房子在台北是 8% 到 29%、新北 6% 到 24%。房地合一稅的獲利要再減掉土地漲價，避免重複課稅。2015 年以前買的房子適用舊制，只有房屋部分課所得稅，房屋評定現值用全市自住房屋平均（${CITIES.map(c => `${c} ${RENT_BASE[c].house} 萬元`).join('、')}），所得稅率 ${SELL.income}% 是本站假設。</p>`;
function sellRows(c) {
  const r = sellNow(c), one = (n, v, u = '萬元') => [n, v, v, u];
  return [one('賣方：持有多久', r.held, '年'), one('賣方：買價', r.buy), one('賣方：仲介費', r.fee), one('賣方：土地增值稅', r.landTax), one(`賣方：${sellTaxName(r.old)}`, r.incomeTax), one('賣方：還貸款', r.debt), one('賣方：實拿', r.net)];
}

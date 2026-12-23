'use strict';
// 房市分析的「起始點」：各角色一開始要準備多少錢，以及每個角色的相關頁面。算式在 linkstats.js 的 entry、builder。
// 價格、租金、成數取自本站已匯入的資料；費率是人工整理，法規或公告改了要改這裡。共用 links.js 的 anData、anDeal，app.js 的 f、ym、group、hasTab、PAGES、H、R、BUILD。
const PING = 3.305785, SIZE = 30; // 一坪幾平方公尺；試算的房子幾坪
const REF = {
  ltv: ['官方統計', '聯徵中心新承做房貸平均成數'],
  agent: ['法定上限', '買賣雙方合計最多 6%，租賃合計最多 1.5 個月（內政部，2000 年）', 'https://cybsbox.cy.gov.tw/CYBSBoxSSL/edoc/download/52835'],
  split: ['官方文件', '公平會說法：買方 1% 到 2%，賣方 3% 到 4%（監察院糾正案文，引用 2010、2011 年資料，非現行統計）', 'https://cybsbox.cy.gov.tw/CYBSBoxSSL/edoc/download/52835'],
  deposit: ['法定上限', '押金最多 2 個月（租賃住宅市場發展及管理條例第 7 條，2023 年修正）', 'https://law.moj.gov.tw/LawClass/LawAll.aspx?PCode=D0060125'],
  stamp: ['法定費率', '印花稅和移轉登記費各 0.1%，用政府評定的現值算，比市價低，這裡用市價算出最高值', ['https://tpctax.gov.taipei/News_Content.aspx?n=F5164F025D32E78E&sms=87415A8B9CE81B16&s=B2E4FF72C81AE26A', 'https://land.gov.taipei/cp.aspx?n=E4D6088892172DF9']],
  pledge: ['法定費率', '設定金額的 0.1%（本站假設設定金額是貸款的 1.2 倍）', 'https://www-ws.land.ntpc.gov.tw/001/Upload/403/relfile/9020/8396/5260fe53-da2a-48ca-a08f-69c0d24468b6.pdf'],
  scrivener: ['官方核課標準', '移轉 7,000 元加抵押權設定 2,500 元（財政部，2025 年度）。這是報稅用的金額，實際收費可能更高', 'https://law-out.mof.gov.tw/LawContent.aspx?id=GL011720'],
  third: ['官方建議', '房貸月付不超過個人或家庭收入的 1/3（金管會金融智慧網）', 'https://moneywise.fsc.gov.tw/tabf/main/tool1.html'],
  gain: ['法定稅率', '賺的錢要繳房地合一稅：持有 2 年內 45%、5 年內 35%、10 年內 20%、超過 10 年 15%。自住滿 6 年並符合條件，400 萬元內免稅，超過的部分 10%', 'https://www.etax.nat.gov.tw/etwmain/alien-tax-service/individual-house-land-transaction-tax/m75JLQo'],
  land: ['法定稅率', '土地公告現值的漲價部分，一般 20% 到 40%，自用住宅 10%', 'https://www.etax.nat.gov.tw/etwmain/tax-info/understanding/tax-knowledge/gj6vOzN'],
  rented: ['法定扣除', '租金的 43% 可直接當成費用，其餘併入所得稅（財政部，2025 年）', 'https://www.etax.nat.gov.tw/etwmain/tax-info/understanding/tax-knowledge/6BWQrRM'],
  weight: ['官方統計', '建築工程的材料、工資、機具權數（主計總處，2021 年基期）', 'https://ws.dgbas.gov.tw/001/Upload/463/relfile/11021/230783/%E8%A1%A85%E3%80%80%E7%87%9F%E9%80%A0%E5%B7%A5%E7%A8%8B%E7%89%A9%E5%83%B9%E6%8C%87%E6%95%B8(cci)110%E5%B9%B4%E5%9F%BA%E6%9C%9F%E5%88%86%E9%A1%9E%E3%80%81%E9%A0%85%E7%9B%AE%E5%8F%8A%E6%AC%8A%E6%95%B8.pdf'],
  rule: ['估價法規', '設計費是營造費的 2% 到 3%，土地用「土地開發分析法」倒推（不動產估價技術規則第 57、81 條）', 'https://6laws.net/6law/law3/不動產估價技術規則.htm'],
  guild: ['估價公會標準', '廣告銷售 3% 到 7%、管理 1.5% 到 3%、稅捐 0.5% 到 1.2%，蓋 2 到 3 年的利潤率 14% 到 26%（估價師公會第四號公報，2017 年版。2022 年修正過，未取得新版全文）', 'https://www-ws.gov.taipei/001/Upload/public/Attachment/7661059416.pdf'],
};
// 平均每件買賣契稅（元）：應稅稅額 ÷ 件數，含店面、辦公等非住宅。
const DEED = {
  台北市: { v: 1939585e3 / 32089, t: '2024 年平均每件買賣契稅，含非住宅（臺北市稅捐統計年報）', u: 'https://www-ws.gov.taipei/001/Upload/336/relfile/16016/4162/c58a67dd-a80d-46ab-aad9-6826c819202b.pdf' },
  新北市: { v: 2521192818 / 45387, t: '2025 年 1 到 11 月平均每件買賣契稅，含非住宅（新北市稅捐稽徵處）', u: 'https://www.tax.ntpc.gov.tw/dl-6851-0b2f3415aad54bf2b4cef7607bcb0242.html' },
};
// 都市更新用的官方造價，鋼筋混凝土造 11 到 15 層。指數變動超過 2.5% 的部分才調整，兩市規定相同。
const BUILT = {
  台北市: { unit: 49300 * PING, base: '2023-11', index: 'taipei', t: '每平方公尺 49,300 元，中高級建材（臺北市都市更新處，2024 年 2 月）', u: 'https://www-ws.gov.taipei/Download.ashx?u=LzAwMS9VcGxvYWQvNDU5L3JlbGZpbGUvMjI2MTQvNzkzMjYzOC83NWEyMDg0NC05NTA2LTQ1NmMtYTU0Mi01ZTYxODJhMTZlMWUucGRm&n=6Ie65YyX5biC6YO95biC5pu05paw5LqL5qWtKOmHjeW7uuWNgOautSnlu7rnr4nnianlt6XnqIvpgKDlg7nopoHpoIVfMTEzMDIucGRm&icon=..pdf' },
  新北市: { unit: 147815, base: '2023-04', index: 'national', t: '每坪 147,815 元，總樓地板 2,500 到 7,500 坪（新北市都市更新基準，2023 年 8 月）', u: 'https://uract.nlma.gov.tw/uploads/rule/B310212-11208.pdf' },
};
const MIX = [['材料', 64.567], ['人工', 28.713], ['機具', 6.72]]; // 三項合計 100
const FEES = { ads: [3, 7], admin: [1.5, 3], tax: [.5, 1.2], design: [2, 3], profit: [14, 26], years: 3, interest: 3 };

// ---------- 每個角色的相關頁面 ----------
const ROLE_PAGES = { 買方: ['buyers', 'types', 'credit', 'people', 'overview'], 賣方與屋主: ['index', 'overview', 'land', 'causes', 'ages'], 建商: ['supply', 'renewal', 'index', 'credit'], 銀行放款: ['credit', 'causes'], 租客: ['overview', 'people'], 房東: ['overview', 'ages'] };
const PAGE_NOTE = { 建商: { index: '營造成本', credit: '建築貸款' }, 銀行放款: { causes: '法拍' }, 租客: { overview: '租金', people: '所得' }, 房東: { overview: '租金與投報率' } };
function roleLinks(role) {
  const l = (ROLE_PAGES[role] || []).filter(hasTab).map(k => { const note = PAGE_NOTE[role]?.[k]; return `<a href="#${k}">${PAGES.find(p => p[0] === k)[1]}${note ? `（${note}）` : ''}</a>`; });
  return l.length ? `<p class="rel">相關頁面　${l.join('　')}</p>` : '';
}

// ---------- 計算 ----------
const wanOf = v => v >= 100 ? f(Math.round(v)) : v < 1 ? v.toFixed(2) : v.toFixed(1), wanRange = (a, b) => wanOf(a) === wanOf(b) ? wanOf(a) : `${wanOf(a)} 到 ${wanOf(b)}`;
function startBuyer(c) {
  const d = anDeal(c), s = anData().C[c]; if (!d) return null;
  const last = m => m.get(Math.max(...m.keys()));
  return { ...LS.entry({ price: d.p * SIZE, rent: d.p * SIZE * 1e4 * d.y / 1200, ltv: last(s.ltv), rate: last(s.rate), deed: DEED[c].v / 1e4, scrivener: .95 }), unit: d.p, period: d.period, pooled: d.pooled };
}
function startBuilder(c) {
  const P = H?.areas?.[c]?.presale?.u, b = BUILT[c], I = BUILD?.[b.index]; if (!P || !I) return null;
  const last = P.map((v, i) => [H.periods[i], v]).filter(r => r[1] != null).slice(-12), from = I.values['總指數'][I.periods.indexOf(b.base)], now = I.values['總指數'].at(-1); if (last.length < 12 || !from || !now) return null;
  const sale = last.reduce((a, r) => a + r[1], 0) / last.length, build = LS.indexed(b.unit, now / from) / 1e4;
  return { ...LS.builder({ sale, build, ...FEES }), from: last[0][0], to: last.at(-1)[0], month: I.periods.at(-1) };
}

// ---------- 畫面 ----------
const refOf = ([kind, text, url]) => `<span class="ref"><b>${kind}</b>　${text}${[url || []].flat().map(u => `　<a target="_blank" rel="noopener" href="${u}">來源 ↗</a>`).join('')}</span>`;
const costLine = (name, value, share, ref) => `<div class="cl"><span>${name}</span><b>${value}</b><em>${share || ''}</em>${ref ? refOf(ref) : ''}</div>`;
const pctOf = (a, b, all) => { const x = (100 * a / all).toFixed(1), y = (100 * b / all).toFixed(1); return y === '0.0' ? '不到 0.1%' : x === y ? x + '%' : `${x}% 到 ${y}%`; };
const startCard = (role, title, total, body) => `<div class="role start"><h3>${title}<b>${total}</b></h3>${body}${roleLinks(role)}</div>`;
const startWhen = b => `${b.pooled ? '到 ' : ''}${ym(b.period)}${b.pooled ? '為止近四季' : ''}`;
function startDeal(c) {
  const b = startBuyer(c); if (!b) return '';
  const all = b.price, row = (n, [lo, hi], ref, max) => costLine(n, `${max ? '最多 ' : ''}${wanRange(lo, hi)} 萬元`, (max ? '最多 ' : '') + pctOf(lo, hi, all), ref);
  return group('起始點：買方和賣方', `<p>以${c} ${SIZE} 坪、${f(Math.round(all))} 萬元的房子估算，用${startWhen(b)}的中位數單價。百分比是占房價多少。</p><div class="cols">${startCard('買方', '買方', `約 ${wanRange(...b.total)} 萬元`,
    row('自備款', [b.down, b.down], REF.ltv) + row('仲介費', b.agentBuy, REF.split) + row('契稅', [b.deed, b.deed], ['官方統計', DEED[c].t, DEED[c].u]) + row('印花稅、移轉登記費', [b.stamp, b.stamp], REF.stamp, true) + row('抵押權設定費', [b.pledge, b.pledge], REF.pledge) + row('代書費', [b.scrivener, b.scrivener], REF.scrivener)
    + `<h4>貸款要看的財力</h4>` + costLine('貸款', `${f(Math.round(b.loan))} 萬元`, pctOf(b.loan, b.loan, all)) + costLine('每月還款', `${f(Math.round(b.pay))} 元`, '30 年') + costLine('建議月收入', `至少 ${f(Math.ceil(b.income / 1000) * 1000)} 元`, '', REF.third)
    + '<p class="mute">這是官方的財務健檢標準，不是核貸門檻。各銀行自訂審核條件和要附的文件，查不到統一的官方標準。每個人能貸的成數也不同。</p>')}${startCard('賣方與屋主', '賣方', `仲介費約 ${wanRange(...b.agentSell)} 萬元`,
    row('仲介費', b.agentSell, REF.split) + row('買賣雙方仲介費合計', [b.agentCap, b.agentCap], REF.agent, true) + costLine('房地合一稅', '看賺多少', '', REF.gain) + costLine('土地增值稅', '看漲多少', '', REF.land)
    + '<p class="mute">2016 年以前買的房子，賣掉時多半不適用房地合一稅，改算財產交易所得。還有房貸的話，賣房時要先還清。</p>')}</div>`);
}
function startMake(c) {
  const b = startBuilder(c); if (!b) return '';
  const rows = [['土地', b.land, b.landRange, 'a'], ...MIX.map(([n, w]) => [`營造：${n}`, b.build * w / 100, null, 'b']), ['設計', ...b.design, 'c'], ['廣告與代銷', ...b.ads, 'c'], ['管理和稅捐', ...b.admin, 'c'], ['利息', b.interest, null, 'c'], ['建商利潤', ...b.profit, 'd']];
  const max = Math.max(...rows.map(r => r[1]));
  return group('起始點：建商的錢花在哪裡', `<p>以${c}預售屋每坪 ${b.sale.toFixed(1)} 萬元倒推，用 ${ym(b.from)}到 ${ym(b.to)}每月中位數的平均。最先要付的是土地，約占房價 ${Math.round(100 * b.land / b.sale)}%；營造約占 ${Math.round(100 * b.build / b.sale)}%。</p>
<div class="mk h"><span></span><span></span><span>占房價</span><span>每坪萬元</span></div>${rows.map(([n, v, r, k]) => `<div class="mk"><span>${n}</span><div><i class="m${k}" style="width:${100 * v / max}%"></i></div><b>${100 * v / b.sale < .5 ? '&lt;1' : (100 * v / b.sale).toFixed(0)}%</b><span>${v.toFixed(1)}${r ? `<small>${r[0].toFixed(1)} 到 ${r[1].toFixed(1)}</small>` : ''}</span></div>`).join('')}
<p>一戶 ${SIZE} 坪換算：土地約 ${f(Math.round(b.land * SIZE))} 萬元，營造約 ${f(Math.round(b.build * SIZE))} 萬元，廣告與代銷約 ${f(Math.round(b.ads[0] * SIZE))} 萬元。</p>
<p class="mute">土地沒有官方的成交成本，這裡是用房價扣掉其他成本和利潤倒推，誤差最大。小字是費率取最低和最高時的範圍。車位的收入和成本沒有分開算。</p>
<details class="more"><summary>每一項的依據</summary><div class="refs">${refOf(['官方造價', `${BUILT[c].t}，鋼筋混凝土造 11 到 15 層，依營造工程物價指數調整到 ${ym(b.month)}`, BUILT[c].u])}${[REF.weight, REF.guild, REF.rule].map(refOf).join('')}${refOf(['本站假設', `從買地到賣完 ${FEES.years} 年，年利率 ${FEES.interest}%。沒有找到台灣官方公布的建商成本結構`])}</div></details>${roleLinks('建商')}`);
}
function startLease(c) {
  const b = startBuyer(c); if (!b) return '';
  const yuan = v => f(Math.round(v / 100) * 100) + ' 元', row = (n, m, ref, max) => costLine(n, (max ? '最多 ' : '') + yuan(b.rent * m), `${m} 個月`, ref);
  return group('起始點：租客和房東', `<p>以${c} ${SIZE} 坪、月租 ${yuan(b.rent)}估算，由${startWhen(b)}的中位數房價和投報率換算。租小一點，金額照比例減少。</p><div class="cols">${startCard('租客', '租客', `最多約 ${yuan(b.rent * 4.5)}`,
    row('押金', 2, REF.deposit, true) + row('第一個月租金', 1) + row('仲介費', 1.5, REF.agent, true) + '<p class="mute">不透過仲介就沒有仲介費，最多是 3 個月租金。押金退租時會退回。仲介費的上限是房東和租客合計，兩邊怎麼分沒有官方統計。</p>')}${startCard('房東', '房東', `仲介費最多約 ${yuan(b.rent * 1.5)}`,
    row('仲介費', 1.5, REF.agent, true) + row('先收到的押金', 2, REF.deposit, true) + costLine('一年要報稅的租金', yuan(b.rent * 12 * .57), '年租金的 57%', REF.rented) + '<p class="mute">押金之後要退還，不是收入。買房子本身的錢，請看「買房」的買方。</p>')}</div>`);
}
const startHow = tab => tab === 'buy' ? `<p><b>起始點：買方</b>自備款是房價減掉平均貸款，貸款 30 年本息平均攤還，利率用同一季的新承做房貸利率。總額的低標不含印花稅和移轉登記費，並用 1% 仲介費；高標全部算進去，用 2%。沒有算裝潢、搬家、保險和銀行手續費。</p><p><b>起始點：建商</b>房價 ÷（1＋利潤率）÷（1＋利息率）－ 營造、設計、廣告銷售、管理和稅捐＝土地。利息率＝年利率 ×（土地占比＋建物占比的一半）× 年數。費率取範圍的中間值，再用最低和最高算出範圍。造價是整棟樓地板的平均，直接當成每坪銷售面積的造價。</p>`
  : tab === 'rent' ? '<p><b>起始點：租客和房東</b>月租＝中位數單價 × 30 坪 × 毛投報率 ÷ 12，和「買或租」用同一個數字。押金和仲介費都用法定上限，實際可以更少。</p>' : '';
function startRows(c, tab) {
  const b = startBuyer(c), r = (n, lo, hi, u) => [c, n, +lo.toFixed(2), +hi.toFixed(2), u], out = [];
  if (b && tab === 'buy') out.push(r('買方：自備款', b.down, b.down, '萬元'), r('買方：仲介費', ...b.agentBuy, '萬元'), r('買方：契稅', b.deed, b.deed, '萬元'), r('買方：印花稅與移轉登記費', 0, b.stamp, '萬元'), r('買方：抵押權設定費', b.pledge, b.pledge, '萬元'), r('買方：代書費', b.scrivener, b.scrivener, '萬元'), r('買方：合計', ...b.total, '萬元'), r('買方：每月還款', b.pay, b.pay, '元'), r('買方：建議月收入', b.income, b.income, '元'), r('賣方：仲介費', ...b.agentSell, '萬元'));
  if (b && tab === 'rent') out.push(r('租客：押金', 0, b.rent * 2, '元'), r('租客：第一個月租金', b.rent, b.rent, '元'), r('租賃仲介費（雙方合計）', 0, b.rent * 1.5, '元'));
  const m = tab === 'buy' && startBuilder(c);
  if (m) out.push(r('建商：土地', ...m.landRange, '萬元/坪'), r('建商：營造', m.build, m.build, '萬元/坪'), r('建商：設計', ...m.design[1], '萬元/坪'), r('建商：廣告與代銷', ...m.ads[1], '萬元/坪'), r('建商：管理和稅捐', ...m.admin[1], '萬元/坪'), r('建商：利息', m.interest, m.interest, '萬元/坪'), r('建商：利潤', ...m.profit[1], '萬元/坪'));
  return out.length ? [['城市', '起始點項目', '低', '高', '單位'], ...out, []] : [];
}

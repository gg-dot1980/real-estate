'use strict';
// 各角色一開始要準備多少錢，以及每個角色的相關頁面。算式在 linkstats.js 的 entry、builder。
// 價格、租金、成數取自本站已匯入的資料；費率是人工整理，法規或公告改了要改這裡。共用 links.js 的 anData、anDeal，app.js 的 f、ym、group、hasTab、PAGES、H、R、BUILD。
let LAY = null; // 房型格局統計，取自 /api/v1/layouts
const PING = 3.305785, SIZE = 30; // 一坪幾平方公尺；試算的房子幾坪
const REF = {
  ltv: ['官方統計', '聯徵中心新承做房貸平均成數'],
  luxury: ['央行規定', '2026/12/18 起，' + LUXTEXT + '以上是高價住宅，貸款最高 4 成，沒有寬限期。這和房屋稅俗稱的豪宅稅是不同標準', 'https://www.cbc.gov.tw/tw/cp-302-197347-b0c83-1.html'],
  agent: ['法定上限', '買賣雙方合計最多 6%，租賃合計最多 1.5 個月（內政部，2000 年）', 'https://cybsbox.cy.gov.tw/CYBSBoxSSL/edoc/download/52835'],
  split: ['官方文件', '公平會說法：買方 1% 到 2%，賣方 3% 到 4%（監察院糾正案文，引用 2010、2011 年資料，非現行統計）。這裡都用最大值，合計剛好是法定上限 6%', 'https://cybsbox.cy.gov.tw/CYBSBoxSSL/edoc/download/52835'],
  deposit: ['法定上限', '押金最多 2 個月（租賃住宅市場發展及管理條例第 7 條，2023 年修正）', 'https://law.moj.gov.tw/LawClass/LawAll.aspx?PCode=D0060125'],
  stamp: ['法定費率', '印花稅和移轉登記費各 0.1%，用政府評定的現值算，比市價低，這裡用市價算出最高值', ['https://tpctax.gov.taipei/News_Content.aspx?n=F5164F025D32E78E&sms=87415A8B9CE81B16&s=B2E4FF72C81AE26A', 'https://land.gov.taipei/cp.aspx?n=E4D6088892172DF9']],
  pledge: ['法定費率', '設定金額的 0.1%（本站假設設定金額是貸款的 1.2 倍）', 'https://www-ws.land.ntpc.gov.tw/001/Upload/403/relfile/9020/8396/5260fe53-da2a-48ca-a08f-69c0d24468b6.pdf'],
  scrivener: ['官方核課標準', '移轉 7,000 元加抵押權設定 2,500 元（財政部，2025 年度）。這是報稅用的金額，實際收費可能更高', 'https://law-out.mof.gov.tw/LawContent.aspx?id=GL011720'],
  grace: ['銀行條件', '寬限期最長 3 年，期間按月繳息，期滿後按月攤還本息（兆豐銀行）。各家銀行自行核定，不一定會給', 'https://www.megabank.com.tw/personal/loan/mrge-loan/mortgage/mortgage-diversity'],
  noGrace: ['央行規定', '名下已經有房屋的人再貸款買房（第 1 戶、第 2 戶、第 3 戶以上貸款都算）、高價住宅和公司買住宅，都沒有寬限期', 'https://www.cbc.gov.tw/tw/cp-302-197347-b0c83-1.html'],
  third: ['官方建議', '房貸月付不超過個人或家庭收入的 1/3（金管會金融智慧網）', 'https://moneywise.fsc.gov.tw/tabf/main/tool1.html'],
  gain: ['法定稅率', '賺的錢要繳房地合一稅：持有 2 年內 45%、5 年內 35%、10 年內 20%、超過 10 年 15%。自住滿 6 年並符合條件，400 萬元內免稅，超過的部分 10%', 'https://www.etax.nat.gov.tw/etwmain/alien-tax-service/individual-house-land-transaction-tax/m75JLQo'],
  land: ['法定稅率', '土地公告現值的漲價部分，一般 20% 到 40%，自用住宅 10%', 'https://www.etax.nat.gov.tw/etwmain/tax-info/understanding/tax-saving-manual/local/land-value-increment-tax/noaGA0q'],
  ownLand: ['法定條件', '自用住宅用地的土地增值稅（財政部）', 'https://www.etax.nat.gov.tw/etwmain/tax-info/understanding/tax-saving-manual/local/land-value-increment-tax/e6veRZo'],
  oldTax: ['官方規定', '2015 年以前買的房子，賣屋獲利依房屋評定現值占房地現值的比例，只課房屋的部分（財政部，2025 年度）', 'https://law-out.mof.gov.tw/LawContent.aspx?id=GL011714'],
  rented: ['法定扣除', '租金的 43% 可直接當成費用，其餘併入所得稅（財政部，2025 年）', 'https://www.etax.nat.gov.tw/etwmain/tax-info/understanding/tax-knowledge/6BWQrRM'],
  weight: ['官方統計', '建築工程的材料、工資、機具權數（主計總處，2021 年基期）', 'https://ws.dgbas.gov.tw/001/Upload/463/relfile/11021/230783/%E8%A1%A85%E3%80%80%E7%87%9F%E9%80%A0%E5%B7%A5%E7%A8%8B%E7%89%A9%E5%83%B9%E6%8C%87%E6%95%B8(cci)110%E5%B9%B4%E5%9F%BA%E6%9C%9F%E5%88%86%E9%A1%9E%E3%80%81%E9%A0%85%E7%9B%AE%E5%8F%8A%E6%AC%8A%E6%95%B8.pdf'],
  rule: ['估價法規', '設計費是營造費的 2% 到 3%，土地用「土地開發分析法」倒推（不動產估價技術規則第 57、81 條）', 'https://6laws.net/6law/law3/不動產估價技術規則.htm'],
  guild: ['估價公會標準', '廣告銷售 3% 到 7%、管理 1.5% 到 3%、稅捐 0.5% 到 1.2%，蓋 2 到 3 年的利潤率 14% 到 26%（估價師公會第四號公報，2017 年版。2022 年修正過，未取得新版全文）', 'https://www-ws.gov.taipei/001/Upload/public/Attachment/7661059416.pdf'],
};
// 平均每件買賣契稅（元）：應稅稅額 ÷ 件數，含店面、辦公等非住宅。
const DEED = {
  台北市: { v: 1939585e3 / 32089, t: '2024 年平均每件買賣契稅，含非住宅（臺北市稅捐統計年報）', u: 'https://www-ws.gov.taipei/001/Upload/336/relfile/16016/4162/c58a67dd-a80d-46ab-aad9-6826c819202b.pdf' },
  新北市: { v: 2521192818 / 45387, t: '2025 年 1 到 11 月平均每件買賣契稅，含非住宅（新北市稅捐稽徵處）', u: 'https://www.tax.ntpc.gov.tw/dl-6851-0b2f3415aad54bf2b4cef7607bcb0242.html' },
  ...Object.fromEntries(NEWS.map(c => [c, { v: CALCS[c].deed * 1e4, t: '2025 年平均每件契稅，含非住宅，本站用財政部統計表計算', u: 'https://www.fia.gov.tw/singlehtml/43?cntId=0b1cd314ab8a4b779973ade9338d2248' }])),
};
// 都市更新用的官方造價，每個代表建物用的單價在 MODEL。指數變動超過 2.5% 的部分才調整，兩市規定相同。
const BUILT = {
  台北市: { base: '2023-11', index: 'taipei', t: '臺北市都市更新處，2024 年 2 月，中高級建材', u: 'https://www-ws.gov.taipei/Download.ashx?u=LzAwMS9VcGxvYWQvNDU5L3JlbGZpbGUvMjI2MTQvNzkzMjYzOC83NWEyMDg0NC05NTA2LTQ1NmMtYTU0Mi01ZTYxODJhMTZlMWUucGRm&n=6Ie65YyX5biC6YO95biC5pu05paw5LqL5qWtKOmHjeW7uuWNgOautSnlu7rnr4nnianlt6XnqIvpgKDlg7nopoHpoIVfMTEzMDIucGRm&icon=..pdf' },
  新北市: { base: '2023-04', index: 'national', t: '新北市都市更新基準，2023 年 8 月', u: 'https://uract.nlma.gov.tw/uploads/rule/B310212-11208.pdf' },
  ...Object.fromEntries(NEWS.map(c => [c, { base: COSTS[c][1], index: 'national', t: COSTS[c][2], u: COSTS[c][3] }])),
};
// 房型格局、坪數和車位取自 /api/v1/layouts（app.js 的 LAY），匯入新的實價登錄就會更新，算法在 tools/layouts.mjs。沒有這份資料時，不出現建商試算和買方的房型。
// homes 每格是 [成交筆數, 最多 3 種格局]，格局是 [代號, 筆數, 坪數 25%、中位數、75%（不含車位）, 有車位 %, 中古屋的屋齡中位數]；areas 每格是 [筆數, 最多的格局, 該格局筆數, 坪數中位數, 屋齡中位數]，不到 10 筆只留筆數。
// builder 的格局：ping 坪數 [25%, 中位數, 75%]，unit 每坪單價和 price 總價（萬元）是 [10%, 中位數, 90%]，cars 是 0、1、2 個以上車位的 %，bundle [全部都配車位的案數, 至少 5 筆成交的案數]，share 公設比 [%, 筆數]。
// sizes 有三個時是小、中、大：spaces 最常見的車位數，car 該車位數的 [總坪數, 總價]，at 從 900 萬元起每 100 萬元的成交筆數。
const layoutsOf = c => LAY?.builder[c].layouts || [], layoutSpan = () => `${ym(LAY.from)}到 ${ym(LAY.to)}`, sizeName = i => ['小', '中', '大'][i];
// 建物本身是人工整理的統計（2025 年 5 月到 2026 年 8 月成交，做法在 README「建商的格局與建物」），不會自動更新，因為要另外查建照。依每戶總價（萬元）分級：projects 案，floors、homes 是中位數，down 地下層數 [層, 查到的案數]，mix 是 1、2、3、4 房的平均占比（%，mixCases 案）。cost 每坪造價，over 地下室加成。
const MODEL = {
  台北市: [
    { from: 1000, deals: 1116, mix: [28, 56, 16, 0], mixCases: 19, combo: '2 房加 3 房，或套房加 2 房', projects: 80, floors: 13, band: '11 到 15 層', bandCases: 52, down: [3, 73], homes: 55, kind: '鋼筋混凝土造', kindOf: '同樓層 52 案中有 50 案', cost: 49300 * PING, costText: '每平方公尺 49,300 元', over: .026 },
    { from: 3000, deals: 2442, mix: [2, 35, 60, 3], mixCases: 32, combo: '2 房加 3 房', projects: 113, floors: 15, band: '11 到 15 層', bandCases: 59, down: [4, 100], homes: 82, kind: '鋼筋混凝土造', kindOf: '同樓層 59 案中有 53 案', cost: 49300 * PING, costText: '每平方公尺 49,300 元', over: .039 },
    { from: 6000, deals: 1038, mix: [2, 18, 71, 10], mixCases: 12, combo: '只有 3 房，或 2、3、4 房都有', projects: 56, floors: 22, band: '21 到 25 層', bandCases: 28, down: [4, 50], homes: 93, kind: '鋼骨鋼筋混凝土造', kindOf: '同樓層 28 案中有 9 案，另有 16 案沒有寫明構造', cost: 68700 * PING, costText: '每平方公尺 68,700 元', over: .038 },
  ],
  新北市: [
    { from: 1000, deals: 2244, mix: [15, 56, 27, 1], mixCases: 34, combo: '2 房加 3 房', projects: 111, floors: 12, band: '11 到 15 層', bandCases: 64, down: [3, 27], homes: 75, kind: '鋼筋混凝土造', kindOf: '同樓層 64 案中有 61 案', cost: 155248, costText: '每坪 155,248 元，總樓地板未滿 2,500 坪', over: 0 },
    { from: 1700, deals: 4829, mix: [7, 50, 41, 3], mixCases: 59, combo: '2 房加 3 房', projects: 163, floors: 14, band: '11 到 15 層', bandCases: 100, down: [3, 33], homes: 126, kind: '鋼筋混凝土造', kindOf: '同樓層 100 案中有 99 案', cost: 147815, costText: '每坪 147,815 元，總樓地板 2,500 到 7,500 坪', over: 0 },
    { from: 3000, deals: 2001, mix: [0, 23, 63, 14], mixCases: 21, combo: '2 房加 3 房', projects: 49, floors: 24, band: '21 到 25 層', bandCases: 22, down: [4, 10], homes: 176, kind: '鋼筋混凝土造', kindOf: '同樓層 22 案中有 17 案', cost: 178036, costText: '每坪 178,036 元，總樓地板 2,500 到 7,500 坪', over: 0 },
  ],
  // 其他縣市沒有逐案整理的建物統計，用官方單價表的 11 到 15 層鋼筋混凝土造，標「推估」。
  ...Object.fromEntries(NEWS.map(c => [c, [{ from: 1000, guess: true, floors: 13, band: '11 到 15 層', down: [0, 0], homes: null, combo: null, kind: '鋼筋混凝土造', kindOf: '', cost: COSTS[c][0], costText: `每坪 ${Math.round(COSTS[c][0]).toLocaleString('zh-TW')} 元`, over: 0 }]])),
};
const MIX = [['材料', 64.567], ['人工', 28.713], ['機具', 6.72]]; // 三項合計 100
const FEES = { ads: [3, 7], admin: [1.5, 3], tax: [.5, 1.2], design: [2, 3], profit: [14, 26], years: 3, interest: 3 };

// ---------- 每個角色的相關頁面 ----------
const ROLE_PAGES = { 買方: ['links', 'buyers', 'types', 'credit', 'loans', 'people', 'overview'], 賣方與屋主: ['links', 'index', 'overview', 'land', 'causes', 'ages'], 建商: ['links', 'supply', 'renewal', 'index', 'credit'], 銀行放款: ['credit', 'loans', 'causes'], 租客: ['overview', 'people'], 房東: ['overview', 'ages'] };
const PAGE_NOTE = { 建商: { index: '營造成本', credit: '建築貸款' }, 銀行放款: { causes: '法拍' }, 租客: { overview: '租金', people: '所得' }, 房東: { overview: '租金與投報率' } };
function roleLinks(role) {
  const l = (ROLE_PAGES[role] || []).filter(k => k !== shown && hasTab(k)).map(k => { const note = PAGE_NOTE[role]?.[k]; return `<a href="#${k}">${PAGES.find(p => p[0] === k)[1]}${note ? `（${note}）` : ''}</a>`; });
  return l.length ? `<p class="rel">相關頁面　${l.join('　')}</p>` : '';
}

// ---------- 行政區 ----------
// 「我想買房」可選行政區：成數、利率改用該區最近一季的新承做房貸，總價預設改用該區 30 坪的中位數。沒選就是全市平均，其他段落都維持全市。
// LOANS 取自 /api/v1/mortgage 的 districts，沒有資料就不出現選單。來源不列不到 10 筆的區。
let LOANS = null;
const placePick = {}, PLACE_FEW = 30, DOWN_FROM = 98; // 不到幾筆要提醒；鑑價占成交價低於多少 % 要提醒
const placeHas = c => !!LOANS?.areas[c], placeAt = c => { const a = placePick[c]; return a && placeHas(c) && LOANS.areas[a] ? a : null; };
const placeName = c => c + (placeAt(c) || '');
const placeLoan = c => { const a = placeAt(c); return a ? LOANS.areas[a] : null; };
// 該區中古屋近四季的中位數單價，算法和全市相同。沒有或不到 30 件時改用全市。
function placeDeal(c) {
  const x = placeLoan(c);
  return x?.price && x.deals >= PLACE_FEW ? { p: x.price, period: LOANS.price_period, pooled: true, own: true } : { ...anDeal(c), own: false };
}
const placeSelect = c => placeHas(c) ? `<label class="place"><span>行政區</span><select id="anplace"><option value="">全市平均</option>${areas(CITY.indexOf(c)).map(a => `<option${LOANS.areas[a] ? '' : ' disabled'}${a === placeAt(c) ? ' selected' : ''} value="${a}">${a}${LOANS.areas[a] ? '' : '（貸款不到 10 筆）'}</option>`).join('')}</select></label>` : '';
function placeNote(c) {
  const a = placeAt(c), d = placeDeal(c), mid = `${a && d.own ? a : c} ${SIZE} 坪的中位數總價，${startWhen(d)}約 ${f(Math.round(d.p * SIZE))} 萬元`;
  const base = `<p>預設是${mid}，${d.p * SIZE < DIAL.deal.min ? `低於滑桿的最低價 ${DIAL.deal.min} 萬元，所以從最低價開始` : '取最接近的一格'}。${a && !d.own ? `${a}的成交太少，所以用全市的價格。` : ''}</p>`; if (!a) return base;
  const x = LOANS.areas[a], y = LOANS.areas[c], wan = v => f(Math.round(v / 10)) + ' 萬', row = (n, k, show) => [n, show(x[k]), show(y[k])], pct = v => v.toFixed(1) + '%';
  return base + `<p>${a}新辦房貸平均每筆 ${wan(x.loan)}元，是銀行鑑價的 ${pct(x.ltv)}（全市 ${pct(y.ltv)}），利率 ${x.rate.toFixed(2)}%。${x.n < PLACE_FEW ? `只有 ${x.n} 筆貸款，一兩筆就會改變平均，參考性低。` : ''}${x.ratio < DOWN_FROM ? '銀行鑑價平均比成交價低，實際的自備款可能比下圖多。' : ''}</p><details class="more"><summary>${a}和全市的房貸比較</summary><div class="fit placefit">${table([`${ym(LOANS.period)}新辦房貸`, a, '全市'], [row('平均每筆貸款', 'loan', wan), row('銀行平均鑑價', 'appraisal', wan), row('貸款占鑑價（成數）', 'ltv', pct), row('鑑價占成交價', 'ratio', pct), row('平均利率', 'rate', v => v.toFixed(2) + '%'), row('貸款筆數', 'n', f)])}</div>`
    + `<p class="mute">平均金額是實際買的房子，大小和類型不一，和滑桿的總價不同。下圖的貸款成數和利率用${a}的平均，契稅仍是全市平均。</p></details>`;
}

// ---------- 滑桿 ----------
// 總價每格 100 萬元，月租每格 1,000 元。預設是該市的中位數（取最接近的一格）。房屋總價拉到央行高價住宅門檻的兩倍，到門檻（含）貸款最高 4 成。
// 建商和買方共用一個總價，建商最高到門檻。門檻或成數由央行公告，調整時改 LUXURY。
const LUXURY = { from: '2026-12-18', at: Object.fromEntries(CITY.map(c => [c, CALCS[c].lux])), ltv: 40, href: 'https://www.cbc.gov.tw/tw/cp-302-197347-b0c83-1.html' };
const GRACE = 3; // 寬限期幾年，一般銀行最長 3 年
const dealTop = Object.fromEntries(Object.entries(LUXURY.at).map(([c, v]) => [c, v * 2]));
const DIAL = { deal: { min: 500, max: dealTop, step: 100, unit: '萬元', name: '房屋總價' }, make: { min: 1000, max: LUXURY.at, step: 100, unit: '萬元', name: '一戶預售屋總價' }, rent: { min: 5000, max: Object.fromEntries(CITY.map(c => [c, 150000])), step: 1000, unit: '元', name: '每月租金' } };
const dialState = {}, dialFit = (k, c, v) => { const d = DIAL[k]; return Math.min(d.max[c], Math.max(d.min, Math.round(v / d.step) * d.step)); };
const dialMid = { deal: c => placeDeal(c).p * SIZE, rent: c => startRent(c).v };
const dialAt = (k, c) => k === 'make' ? dialFit(k, c, dialAt('deal', c)) : dialState[c + k] ?? dialFit(k, c, dialMid[k](c)); // 建商跟著買方，超出範圍就停在兩端
const dialText = (k, v) => `${f(v)} ${DIAL[k].unit}`, dialSaid = (k, c, v) => dialText(k, v) + (k === 'deal' && v >= LUXURY.at[c] ? '，已到高價住宅門檻' : ''), dialMove = k => `${f(DIAL[k].step)} ${DIAL[k].unit}`;
// 門檻的位置。拖動鈕寬 16 px，兩端各內縮一半。
const dialGate = (k, c) => {
  const d = DIAL[k], mark = (v, t) => `<span class="gate" style="left:calc(8px + (100% - 16px) * ${((v - d.min) / (d.max[c] - d.min)).toFixed(4)})">${t}</span>`;
  return k === 'deal' ? mark(LUXURY.at[c], `高價住宅 ${f(LUXURY.at[c])} 萬`) : k === 'make' ? MODEL[c].slice(1).map(m => mark(m.from, f(m.from))).join('') : '';
};
// 同一種金額可能出現在兩段（買方和賣方），所以用 class 和 data-dial，不用 id。
const dial = (k, c) => `<div class="dial" data-dial="${k}"><div class="dl"><span>${DIAL[k].name}</span><output>${dialText(k, dialAt(k, c))}</output></div><div class="dr2"><button type="button" data-by="-1" aria-label="減少 ${dialMove(k)}">−</button><div class="tr">${dialGate(k, c)}<input type="range" min="${DIAL[k].min}" max="${DIAL[k].max[c]}" step="${DIAL[k].step}" value="${dialAt(k, c)}" aria-label="${DIAL[k].name}" aria-valuetext="${dialSaid(k, c, dialAt(k, c))}"></div><button type="button" data-by="1" aria-label="增加 ${dialMove(k)}">＋</button></div><div class="two-ends"><span>${dialText(k, DIAL[k].min)}</span><button type="button" class="mid" data-by="0">${DIAL[k].back || '回到中位數'}</button><span>${dialText(k, DIAL[k].max[c])}</span></div></div>`;
const dialShow = c => document.querySelectorAll('.dial').forEach(b => { const k = b.dataset.dial, now = dialAt(k, c); const i = b.querySelector('input'); i.value = now; i.setAttribute('aria-valuetext', dialSaid(k, c, now)); b.querySelector('output').textContent = dialText(k, now); });
function dialBind(c, draw) {
  document.querySelectorAll('.dial').forEach(box => {
    const k = box.dataset.dial, own = k === 'make' ? 'deal' : k, set = v => {
      if (v == null) delete dialState[c + own]; else if (dialFit(k, c, v) === dialAt(k, c)) return; else dialState[c + own] = dialFit(k, c, v); // 建商已停在最高價時再按＋，不改買方的總價
      dialShow(c);
      draw(own);
    };
    box.querySelector('input').oninput = e => set(+e.target.value);
    box.querySelectorAll('[data-by]').forEach(b => { b.onclick = () => set(+b.dataset.by ? dialAt(k, c) + b.dataset.by * DIAL[k].step : null); });
  });
}

// ---------- 計算 ----------
const wanOf = v => v >= 100 ? f(Math.round(v)) : v < 1 ? v.toFixed(2) : v.toFixed(1), wanRange = (a, b) => wanOf(a) === wanOf(b) ? wanOf(a) : `${wanOf(a)} 到 ${wanOf(b)}`;
const buyFees = c => ({ deed: DEED[c].v / 1e4, scrivener: .95 }); // 契稅和代書費，萬元
function startBuyer(c) {
  if (!anDeal(c)) return null; const d = placeDeal(c), own = placeLoan(c), s = anData().C[c];
  const last = m => m.get(Math.max(...m.keys()));
  return { ...LS.entry({ price: dialAt('deal', c), ltv: own?.ltv ?? last(s.ltv), cap: dialAt('deal', c) >= LUXURY.at[c] ? LUXURY.ltv : 100, rate: own?.rate ?? last(s.rate), ...buyFees(c) }), unit: d.p, period: d.period, pooled: d.pooled };
}
// 全市月租中位數（元，整戶）。
function startRent(c) {
  for (const [d, pooled] of [[R?.year, true], [R, false]]) { const a = d?.areas?.[c]?.t, j = a ? a.findLastIndex(v => v != null) : -1; if (j >= 0) return { v: a[j], period: d.periods[j], pooled }; }
  return null;
}
// 總價決定用哪一級的建物，格局決定坪數和車位。
const modelAt = (c, price) => MODEL[c].findLast(m => price >= m.from), layoutOk = l => l.cases >= 8, layoutPick = {};
// 總價上下 10% 內，各格局和各坪數的成交筆數。
function layoutsNear(c, price) {
  const near = z => z.at.reduce((a, n, i) => a + (Math.abs(900 + i * 100 - price) <= price * .1 ? n : 0), 0), sum = L => L.reduce((a, x) => a + x.n, 0);
  const list = layoutsOf(c).map(l => { const sizes = l.sizes.map(z => ({ z, n: near(z) })), n = sum(sizes); return { l, n, sizes: sizes.map(x => ({ ...x, part: n ? 100 * x.n / n : 0 })) }; }), all = sum(list);
  return { all, list: list.map(x => ({ ...x, part: all ? 100 * x.n / all : 0 })) };
}
// 自己選的格局或坪數，總價還在它常見的範圍內就保留；否則換成這個價位最常見的。
const inPrice = (x, price) => price >= Math.floor(x.price[0] / 100) * 100 && price <= Math.ceil(x.price[2] / 100) * 100, most = L => L.reduce((a, x) => x.n > a.n ? x : a);
function layoutAt(c, price) {
  const near = layoutsNear(c, price), [key, size] = layoutPick[c] || [], mine = near.list.find(x => x.l.key === key), picked = mine?.sizes[size]?.z;
  if (picked && inPrice(picked, price)) return { near, l: mine.l, z: picked, own: true };
  if (mine && inPrice(mine.l, price)) { layoutPick[c] = [key]; return { near, l: mine.l, z: most(mine.sizes).z, own: true }; }
  delete layoutPick[c]; const ok = near.list.filter(x => layoutOk(x.l)), far = x => Math.abs(Math.log(x.l.price[1] / price)); // 這個價位沒有成交時，用總價中位數最接近的格局
  const x = ok.some(x => x.n) ? most(ok) : ok.reduce((a, x) => far(x) < far(a) ? x : a); return { near, l: x.l, z: most(x.sizes).z, own: false };
}
function startBuilder(c, price = dialAt('make', c)) {
  const b = BUILT[c], I = BUILD?.[b.index]; if (!I || !layoutsOf(c).some(layoutOk)) return null;
  const from = I.values['總指數'][I.periods.indexOf(b.base)], now = I.values['總指數'].at(-1); if (!from || !now) return null;
  const m = modelAt(c, price), pick = layoutAt(c, price), { z } = pick, [carPing, carPrice] = z.car || [0, 0], area = z.ping + carPing; // 造價算的是總樓地板，所以連車位的面積一起算
  return { ...LS.builder({ sale: price / area, build: LS.indexed(m.cost, now / from) * (1 + m.over) / 1e4, ...FEES }), ...pick, m, price, unit: (price - carPrice) / z.ping, area, month: I.periods.at(-1) };
}

// ---------- 堆疊直條圖 ----------
// parts：[名稱, 金額（萬元）, 顏色]，從下往上疊，間隔 2 px。名稱和金額寫在旁邊，太小的段用引線拉開。
const inWan = v => `${v >= 100 ? f(Math.round(v)) : +v.toFixed(v < 1 ? 2 : 1)} 萬`;
function stack(title, parts, H = 300) {
  const W = 190, all = parts.reduce((a, p) => a + p[1], 0), e = 10 ** Math.floor(Math.log10(all)), top = [1, 1.5, 2, 3, 5, 8, 10].map(k => k * e).find(k => k >= all) || all, up = 14, dn = 8, y = v => H - dn - (H - up - dn) * v / top, x0 = 48, x1 = 82, gap = 34;
  let sum = 0; const seg = parts.map(([n, v, color]) => { const a = y(sum), b = y(sum += v); return { n, v, color, a, b, m: (a + b) / 2 }; });
  // 標籤由下往上排，彼此至少隔一個標籤高，再整體推回圖內。
  let at = H - 18; for (const s of seg) { s.t = Math.min(s.m, at); at = s.t - gap; }
  let min = 20; for (const s of [...seg].reverse()) { s.t = Math.max(s.t, min); min = s.t + gap; }
  const tick = v => v >= 1 || v === 0 ? f(v) : String(+v.toFixed(2)), big = Math.max(...parts.map(p => p[1])), rest = parts.reduce((a, p) => a + (p[1] === big ? 0 : Math.round(100 * p[1] / all)), 0);
  const share = v => v === big && parts.filter(p => p[1] === big).length === 1 ? 100 - rest + '%' : 100 * v / all < 1 ? '&lt;1%' : Math.round(100 * v / all) + '%'; // 最大的一段補足四捨五入的差，合計是 100%
  return `<figure class="stk"><figcaption>${title}<b>${inWan(all)}元</b></figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${title} ${inWan(all)}元：${parts.map(p => `${p[0]} ${inWan(p[1])}元，占 ${share(p[1])}`).join('；')}">`
    + [0, .5, 1].map(k => `<line x1="${x0 - 4}" x2="${x1 + 4}" y1="${y(top * k)}" y2="${y(top * k)}" stroke="var(--${k ? 'line' : 'mute'})"/><text class="tk" x="${x0 - 7}" y="${y(top * k) + 4}">${tick(top * k)}</text>`).join('')
    + seg.map((s, i) => `<rect x="${x0}" width="${x1 - x0}" y="${s.b + (i < seg.length - 1 ? 2 : 0)}" height="${Math.max(1.5, s.a - s.b - (i < seg.length - 1 ? 2 : 0))}" fill="${s.color}"/><path d="M${x1 + 1} ${s.m}L${x1 + 8} ${s.t}" stroke="var(--mute)" fill="none"/><text class="nm" x="${x1 + 11}" y="${s.t - 1}">${s.n}</text><text x="${x1 + 11}" y="${s.t + 13}">${inWan(s.v)}${seg.length > 1 ? '・' + share(s.v) : ''}</text>`).join('') + '</svg></figure>';
}
const C1 = 'var(--k0)', C2 = 'var(--on)', C3 = 'var(--k2)', C4 = 'var(--mute)', C5 = 'var(--k1)';

// ---------- 畫面 ----------
const refOf = ([kind, text, url]) => `<span class="ref"><b>${kind}</b>　${text}${[url || []].flat().map(u => `　<a target="_blank" rel="noopener" href="${u}">來源 ↗</a>`).join('')}</span>`;
const costLine = (name, value, share, ref) => `<div class="cl"><span>${name}</span><b>${value}</b><em>${share || ''}</em>${ref ? refOf(ref) : ''}</div>`;
const pctOf = (a, b, all) => { const x = (100 * a / all).toFixed(1), y = (100 * b / all).toFixed(1); return y === '0.0' ? '不到 0.1%' : x === y ? x + '%' : `${x}% 到 ${y}%`; };
const startWhen = b => `${b.pooled ? '到 ' : ''}${ym(b.period)}${b.pooled ? '為止近四季' : ''}`;
const startNote = '<p class="mute">圖上的刻度單位是萬元，會隨金額換刻度。</p>';
// 一段：滑桿、會更新的圖、可展開的明細、相關頁面。明細打開後拖動滑桿不會收起來。
const startBlock = (name, role, intro, k, c, part, top = '') => group(name, `<p>${intro}</p>${top}${dial(k, c)}<p class="verdict" data-say="${part}" aria-live="polite"></p><div data-part="${part}"></div>${part === 'buyer' ? '' : startNote}<details class="more"><summary>${part === 'buyer' ? '說明、寬限期規定，和每一項的依據與來源' : '每一項的金額、依據和來源'}</summary><div class="start" data-more="${part}"></div></details>${part === 'buyer' ? '<div data-extra="buyer"></div>' : ''}${roleLinks(role)}`);
const startSay = b => `先準備約 ${f(Math.round(b.first))} 萬元，之後每個月約 ${(b.month / 1e4).toFixed(1)} 萬元`;
// 這個總價可能買到的房子：預售屋、新成屋、中古屋各列最常見的格局。
const homeName = k => k === '1' ? '套房或 1 房' : k.replace('-', ' 房 ') + ' 衛';
// 成交件數前三名的行政區：用網站最新的房價資料，近 12 個月加總，匯入新資料就跟著變。
function homeRank(c, kind) {
  const n = H?.periods?.length || 0; if (n < 12) return [];
  return geo.filter(g => CITY[g.c] === c).map(g => ({ a: g.n, v: (H.areas[g.n]?.[kind]?.n || []).slice(-12).reduce((t, x) => t + (x || 0), 0) })).filter(x => x.v).sort((x, y) => y.v - x.v).slice(0, 3);
}
// 該區在這個價位的例子。最多的格局不到 5 筆就只寫筆數。
function homeArea(x) {
  if (!x) return '沒有這一區的房型統計'; const [n, key, count, ping, age] = x;
  return n < 10 ? `此價位成交少（${n} 筆）` : `此價位 ${f(n)} 筆${count >= 5 ? `，最多是${key === '1' ? '' : ' '}${homeName(key)}，約 ${ping} 坪${age == null ? '' : `、屋齡 ${age} 年`}` : ''}`;
}
function startHomes(c, price) {
  if (!LAY) return '';
  const G = LAY.grid, i = G.reduce((a, g, i) => Math.abs(Math.log(g / price)) < Math.abs(Math.log(G[a] / price)) ? i : a, 0); let ranked = false;
  const cols = [['預售屋', 'presale'], ['新成屋', 'new'], ['中古屋', 'existing']].map(([k, kind]) => {
    const [n, top] = LAY.homes[c][kind].at[i], rank = homeRank(c, kind); ranked ||= rank.length > 0;
    return `<div><h4>${k}<small>${n ? `${f(n)} 筆成交` : '沒有成交'}</small></h4>${top.map(([key, count, lo, mid, hi, car, age]) => `<div class="hm"><b>${homeName(key)}</b><span>${Math.round(100 * count / n)}%</span><i style="width:${100 * count / n}%"></i><p>約 ${mid} 坪${lo < hi ? `，多在 ${lo} 到 ${hi} 坪` : ''}<br>${car < 1 ? '沒有車位' : `${car}% 有車位`}${age == null ? '' : `，屋齡約 ${age} 年`}</p></div>`).join('') || (n ? '<p class="mute">樣本不足，不列格局。</p>' : '')}${rank.length ? `<div class="ex"><b>${k}成交前三名</b><ol>${rank.map(r => `<li>${r.a}　${f(r.v)} 件<br><small>${homeArea(LAY.homes[c][kind].areas[r.a]?.[i])}</small></li>`).join('')}</ol></div>` : ''}</div>`;
  }).join('');
  return `<h3>這個總價可能買到的房子</h3><div class="homes">${cols}</div>${ranked ? `<p class="mute">前三名依全部價位的成交件數，統計 ${ym(H.periods.at(-12))}到 ${ym(H.periods.at(-1))}，資料日期 ${(data.data_date || data.date).replaceAll('-', '/')}，匯入新資料時會自動重算。</p>` : ''}<p class="mute">房型是全市總價約 ${f(Math.round(G[i] / 1.1))} 到 ${f(Math.round(G[i] * 1.1))} 萬元的成交，統計 ${layoutSpan()}，匯入新資料時會自動更新。各行政區差異很大，同樣的錢在不同區買到的坪數和屋齡可能差很多。坪數不含車位；中古大樓有些車位沒有分開登記，坪數可能偏大、有車位的比例可能偏低。新成屋是完工不滿 2 年，不含預售屋交屋。房型統計不含透天，前三名的件數包含透天。</p>`;
}
// 買方的比較圖：先準備、有寬限期、無寬限期三組由左到右，用分隔線和色系區分（橘、青、紫）。一次付和每月差很多，先準備自己一個刻度，兩個方案共用另一個。
// 每月的直條總高度是建議月收入，由下往上是房貸、持有費用和剩下可用的錢。同一種費用在兩個方案用同一階深淺，顏色在 style.css 的 --o、--g、--p。
// bars：[標題, 時間, 直條上方的標籤, 各段 [名稱, 萬元, 色階], 直條下方的文字]。
const barsOf = (tone, bars, max) => `<div class="pbs">${bars.map(([name, when, label, parts, foot]) => {
  const all = parts.reduce((a, p) => a + p[1], 0), share = v => 100 * v / all;
  return `<div class="pb"><span>${name}<small>${when}</small></span><b><small>${label}</small>${inWan(all)}</b><div role="img" aria-label="${name}，${when}，${label} ${inWan(all)}元：${parts.map(p => `${p[0]} ${inWan(p[1])}元`).join('；')}"><div style="height:${(100 * all / max).toFixed(2)}%">${[...parts].reverse().map(([name, v, step]) => `<i class="${tone}${step}" style="flex-grow:${share(v).toFixed(2)}">${share(v) >= 10 ? inWan(v) : name === '仲介費＊' && share(v) >= 5.5 ? `${inWan(v)}＊` : ''}</i>`).join('')}</div></div><p>${foot}</p></div>`;
}).join('')}</div>`;
// tones：每個項目前面放幾個色塊。兩個方案各一個，看得出是同一種費用。
const barKeys = (title, tones, parts) => `<p class="pk"><b>${title}</b>${parts.map(([n, , step, v]) => `<span>${[...tones].map(t => `<i class="${t}${step}"></i>`).join('')}${n}${v ? ` ${v}` : ''}</span>`).join('')}</p>`;
const buyerTop = (c, b) => b.price >= LUXURY.at[c];
function startCompare(c, b) {
  const top = buyerTop(c, b), g = LS.grace(b.loan, b.rate, GRACE), base = LS.grace(b.loan, b.rate, 0), n = v => f(Math.round(v)), sum = parts => parts.reduce((a, p) => a + p[1], 0);
  const once = [['自備款', b.down - b.extra, 1], ...(b.extra > 0 ? [['限貸多付', b.extra, 2]] : []), ['仲介費＊', b.agentBuy, 3], ['稅和規費', b.deed + b.stamp + b.pledge + b.scrivener, 4]];
  // 建議月收入是房貸月付的 3 倍，只算房貸，不含持有費用。有寬限期的兩個階段都用期滿後的月付推算，所以總高度相同。
  const month = (income, interest, capital) => [['房貸利息', interest / 1e4, 1], ...(capital ? [['房貸本金', capital / 1e4, 2]] : []), ['持有費用', b.hold / 1e4, 3], ['其他開銷可用', (income - interest - capital - b.hold) / 1e4, 4]];
  const plan = (name, pay, need, interest) => { const income = Math.ceil(need / 1000) * 1000; return [name, '每個月', '建議月收入', month(income, interest, pay - interest), `<small>每月付</small><b>${inWan((pay + b.hold) / 1e4)}</b><small>房貸占 ${Math.round(100 * pay / income)}%</small>`]; };
  const with3 = top ? [] : [plan(`前 ${GRACE} 年`, g.interest, g.after * 3, g.interest), plan(`第 ${GRACE + 1} 年起`, g.after, g.after * 3, g.interest)], none = plan('30 年都一樣', b.pay, b.pay * 3, b.interest), max = Math.max(...[...with3, none].map(p => sum(p[3])));
  return `<div class="pay"><section class="to"><h3>先準備</h3>${barsOf('o', [[top ? '買的時候' : '兩種都一樣', '一次付', '合計', once, `<small>占房價</small><b>${Math.round(100 * sum(once) / b.price)}%</b><small class="star">＊仲介費，直接向建商買則無，合計 ${inWan(b.direct)}</small>`]], sum(once))}</section><section class="tg"><h3>${GRACE} 年寬限期</h3>${top ? '<p class="none">高價住宅<br>不能有寬限期</p>' : barsOf('g', with3, max)}</section><section class="tp"><h3>無寬限期</h3>${barsOf('p', [none], max)}</section></div>
    ${barKeys('先準備', 'o', once.map(p => [...p, inWan(p[1])]))}${barKeys('每個月', top ? 'p' : 'gp', none[3].map(p => p[0] === '持有費用' ? [...p, inWan(p[1])] : p))}
    <p class="plan">30 年總利息：${top ? '' : `${GRACE} 年寬限期 <b>${n(g.total)} 萬元</b>，`}無寬限期 <b>${n(base.total)} 萬元</b>${top ? '' : `。有寬限期多 ${n(g.total - base.total)} 萬元`}。</p>
    ${top ? `<p class="over">總價到了高價住宅門檻 ${f(LUXURY.at[c])} 萬元，央行規定不能有寬限期，貸款最高 ${LUXURY.ltv / 10} 成${b.extra > 0 ? `，低於平均的 ${b.usual.toFixed(1)}%，所以自備款要多準備約 <b>${n(b.extra)} 萬元</b>` : ''}。</p>` : ''}`;
}
// 圖下面可收合的說明。
function startNotes(c, b) {
  const top = buyerTop(c, b), g = LS.grace(b.loan, b.rate, GRACE), n = v => f(Math.round(v));
  return `<h4>怎麼看這張圖</h4><ul class="notes"><li>「先準備」是一次付，自己一個刻度，不能和每個月的直條比高低。兩個方案共用同一個刻度，可以直接比。</li><li>一開始約是房價的 ${Math.round(100 * b.first / b.price)}%。${top ? '' : '有沒有寬限期，不影響先準備的金額。'}</li><li>仲介費用最大值，買方是房價的 2%。直接向建商買預售屋或新成屋，沒有這筆錢，先準備的金額是 ${n(b.direct)} 萬元。</li>`
    + (top ? '<li>查不到高價住宅單獨的費用統計。利率、仲介費率和持有費用沿用一般估算，契稅沿用全市平均，實際的契稅可能高很多。</li>'
      : `<li>寬限期的前 ${GRACE} 年只繳利息，第 ${GRACE + 1} 年起要在剩下的 ${30 - GRACE} 年還完全部本金，每月房貸從 ${n(g.interest)} 元變成 ${n(g.after)} 元，比無寬限期多 ${(100 * (g.after / b.pay - 1)).toFixed(0)}%。</li><li>名下已經有房屋的人，央行規定沒有寬限期，換屋自住另有協處措施，請向銀行確認。其他人能不能有、幾年，由銀行核定。</li>`)
    + `<li>每月直條的總高度是建議月收入，用官方建議的「房貸不超過收入 1/3」估算，不是核貸門檻。直條下方的「房貸占」是房貸占這個月收入的比例。1/3 只算房貸，不含持有費用。${top ? '' : `有寬限期時，兩個階段都用寬限期結束後的月付推算，所以一樣高。這是保守的做法，只看前 ${GRACE} 年會低估負擔。`}</li><li>利息和本金是該階段第一個月的，假設利率 30 年不變。</li></ul>`;
}
// 賣方在 sell.js。
const VIEW = {
  buyer(c) {
    const b = startBuyer(c), all = b.price, row = (n, [lo, hi], ref, max) => costLine(n, `${max ? '最多 ' : ''}${wanRange(lo, hi)} 萬元`, (max ? '最多 ' : '') + pctOf(lo, hi, all), ref), top = buyerTop(c, b);
    return [`${placeAt(c) ? `在${placeAt(c)}` : ''}買 ${f(all)} 萬元的房子，${startSay(b)}${top ? '' : '（無寬限期）'}。`, startCompare(c, b),
      startNotes(c, b) + `<h4>一開始</h4>` + row('自備款', [b.down, b.down], top ? REF.luxury : [REF.ltv[0], `聯徵中心${placeName(c)}新承做房貸平均成數，貸款占銀行鑑價的比例`]) + row('仲介費，直接向建商買則無', [b.agentBuy, b.agentBuy], REF.split) + row('契稅', [b.deed, b.deed], ['官方統計', DEED[c].t + '。不隨滑桿改變', DEED[c].u]) + row('印花稅、移轉登記費', [b.stamp, b.stamp], REF.stamp, true) + row('抵押權設定費', [b.pledge, b.pledge], REF.pledge) + row('代書費', [b.scrivener, b.scrivener], REF.scrivener)
      + '<h4>之後每個月</h4>' + costLine('貸款', `${f(Math.round(b.loan))} 萬元`, pctOf(b.loan, b.loan, all)) + costLine('房貸本息，無寬限期', `${f(Math.round(b.pay))} 元`, '30 年') + (top ? '' : costLine(`房貸，有寬限期的前 ${GRACE} 年`, `${f(Math.round(b.interest))} 元`, '只繳利息', REF.grace) + costLine(`房貸，有寬限期的第 ${GRACE + 1} 年起`, `${f(Math.round(LS.grace(b.loan, b.rate, GRACE).after))} 元`, `${30 - GRACE} 年`)) + costLine('誰沒有寬限期', '', '', REF.noGrace) + costLine('持有費用', `${f(Math.round(b.hold))} 元`, '', ['本站假設', '稅、管理費和修繕，每年是房價的 0.5%，和「買或租」相同']) + costLine('建議月收入，無寬限期', `至少 ${f(Math.ceil(b.income / 1000) * 1000)} 元`, '', REF.third) + (top ? '' : costLine('建議月收入，有寬限期', `至少 ${f(Math.ceil(LS.grace(b.loan, b.rate, GRACE).after * 3 / 1000) * 1000)} 元`, '用期滿後的月付'))
      + '<p class="mute">仲介費、印花稅和登記費都用最大值。利息和本金是第一個月的，之後利息會慢慢變少。各銀行自訂審核條件和要附的財力文件，查不到統一的官方標準。每個人能貸的成數也不同。</p>', startHomes(c, all)];
  },
  maker(c) {
    const b = startBuilder(c), m = b?.m, n = v => v * b.area, price = b.price, other = b.build * MIX[2][1] / 100 + b.design[0], later = b.build + b.design[0] + b.ads[0] + b.admin[0] + b.interest, low = b.land <= 0;
    const rows = [['土地', b.land, b.landRange], ...MIX.map(([m, w]) => [`營造：${m}`, b.build * w / 100]), ['設計', ...b.design], ['廣告與代銷', ...b.ads], ['管理和稅捐', ...b.admin], ['利息', b.interest], ['建商利潤', ...b.profit]];
    const buyer = dialAt('deal', c), shown = (buyer === price ? '' : `<p class="over">「我想買房」選的是 ${f(buyer)} 萬元，${buyer > price ? `超過高價住宅門檻，建商停在最高價 ${f(price)} 萬元` : `低於建商試算的最低價，建商停在 ${f(price)} 萬元`}。</p>`) + startModel(c, b);
    return [low ? `一戶賣 ${f(Math.round(price))} 萬元，付不出營造等成本，沒有錢可以買土地。` : `一戶賣 ${f(Math.round(price))} 萬元，買土地約 ${f(Math.round(n(b.land)))} 萬元，後續費用約 ${f(Math.round(n(later)))} 萬元，利潤約 ${f(Math.round(n(b.profit[0])))} 萬元。`, shown + (low ? '' : `<div class="stks">${stack('起始點：先付', [['土地', n(b.land), C1]])}${stack('後續：蓋和賣', [['材料', n(b.build * MIX[0][1] / 100), C2], ['人工', n(b.build * MIX[1][1] / 100), C5], ['廣告代銷', n(b.ads[0]), C3], ['利息', n(b.interest), 'var(--d5)'], ['管理和稅', n(b.admin[0]), C4], ['其他', n(other), 'var(--d2)']])}${stack('合計，就是房價', [['土地', n(b.land), C1], ['後續費用', n(later), C2], ['利潤', n(b.profit[0]), C5]])}</div><p>「其他」是機具和設計。</p>`),
      startModels(c, b) + '<h4>每一項成本</h4>' + rows.map(([m, v, r]) => costLine(m, `${wanOf(Math.max(0, n(v)))} 萬元`, `${(100 * v / b.sale).toFixed(1)}%${r ? `，${wanOf(Math.max(0, n(r[0])))} 到 ${wanOf(Math.max(0, n(r[1])))}` : ''}`)).join('')
      + `<div class="refs">${refOf(['官方造價', `${m.costText}（${BUILT[c].t}，${m.kind} ${m.band}${m.guess ? '，本站推估用這個級距' : ''}）${m.over ? `，地下室較深加計約 ${(m.over * 100).toFixed(1)}%` : ''}，依營造工程物價指數調整到 ${ym(b.month)}`, BUILT[c].u])}${[REF.weight, REF.guild, REF.rule].map(refOf).join('')}${refOf(['本站假設', `從買地到賣完 ${FEES.years} 年，年利率 ${FEES.interest}%。沒有找到台灣官方公布的建商成本結構`])}</div>`];
  },
  tenant(c) {
    const m = dialAt('rent', c), yuan = v => f(Math.round(v)) + ' 元';
    return [`月租 ${yuan(m)}，簽約時最多準備 ${yuan(m * 4.5)}，之後每個月 ${yuan(m)}。`, `<div class="stks">${stack('簽約時，一次付', [['押金', m * 2 / 1e4, C1], ['第一個月', m / 1e4, C2], ['仲介費', m * 1.5 / 1e4, C3]])}${stack('之後，每個月付', [['租金', m / 1e4, C2]])}</div><p>押金退租時會退回。不透過仲介，最多準備 ${yuan(m * 3)}。</p>`,
      costLine('押金', `最多 ${yuan(m * 2)}`, '2 個月', REF.deposit) + costLine('第一個月租金', yuan(m), '1 個月') + costLine('仲介費', `最多 ${yuan(m * 1.5)}`, '1.5 個月', REF.agent) + '<p class="mute">仲介費的上限是房東和租客合計，兩邊怎麼分沒有官方統計，圖上以租客全付的最高值計算。</p>'];
  },
  owner(c) {
    const m = dialAt('rent', c), yuan = v => f(Math.round(v)) + ' 元';
    return [`月租 ${yuan(m)}，出租時仲介費最多 ${yuan(m * 1.5)}，每月租金約 ${yuan(m * .57)}要報稅。`, `<div class="stks">${stack('出租時，一次付', [['仲介費', m * 1.5 / 1e4, C3]])}${stack('之後，每月收到', [['要報稅', m * .57 / 1e4, C2], ['當成費用', m * .43 / 1e4, C4]])}</div><p>另外會先收到最多 ${yuan(m * 2)}押金，退租時要還給租客。買房子本身的錢，請看<a href="#buy">我想買房</a>。</p>`,
      costLine('仲介費', `最多 ${yuan(m * 1.5)}`, '1.5 個月', REF.agent) + costLine('先收到的押金', `最多 ${yuan(m * 2)}`, '2 個月', REF.deposit) + costLine('一年要報稅的租金', yuan(m * 12 * .57), '年租金的 57%', REF.rented)];
  },
};
// 代表建物的示意圖：地面上幾層、地下幾層。
function modelPicture(m) {
  const h = 6, w = 64, top = 10, ground = top + m.floors * h, bar = (y, x, wide, color) => `<rect x="${x}" y="${y}" width="${wide}" height="${h - 1.5}" fill="${color}"/>`;
  return `<svg class="tower" viewBox="0 0 170 ${ground + m.down[0] * h + 8}" role="img" aria-label="地上 ${m.floors} 層${m.down[0] ? `，地下 ${m.down[0]} 層` : ''}">${Array.from({ length: m.floors }, (_, i) => bar(top + i * h, 18, w, C2)).join('')}<path d="M4 ${ground}H96" stroke="var(--ink)"/>${Array.from({ length: m.down[0] }, (_, i) => bar(ground + 2 + i * h, 10, w + 16, C4)).join('')}<text class="nm" x="104" y="${top + m.floors * h / 2 + 4}">地上 ${m.floors} 層</text>${m.down[0] ? `<text class="nm" x="104" y="${ground + 2 + m.down[0] * h / 2 + 4}">地下 ${m.down[0]} 層</text>` : ''}</svg>`;
}
const modelSpan = (c, i) => { const next = MODEL[c][i + 1]; return next ? `${f(MODEL[c][i].from)} 到 ${f(next.from)} 萬元` : `${f(MODEL[c][i].from)} 萬元以上`; };
// 格局和坪數按鈕：每個都寫這個價位有多少成交是這一種。
const partText = v => `${v && v < 1 ? '不到 1' : Math.round(v)}%`;
function layoutPicker(c, b) {
  const { near, l, z } = b, button = (key, on, name, part) => `<button type="button" data-lay="${key}" aria-pressed="${on}"><b>${name}</b><span>${partText(part)}</span><i style="width:${part}%"></i></button>`, sizes = near.list.find(x => x.l === l).sizes;
  return `<div class="lay" role="group" aria-label="房型格局">${near.list.filter(x => layoutOk(x.l)).map(x => button(x.l.key, x.l === l, homeName(x.l.key), x.part)).join('')}</div>${sizes.length > 1 ? `<div class="lay" role="group" aria-label="${homeName(l.key)}的坪數">${sizes.map((x, i) => button(`${l.key}/${i}`, x.z === z, `${sizeName(i)}：${x.z.ping} 坪`, x.part)).join('')}</div>` : ''}
    <p class="mute">百分比是總價 ${f(b.price)} 萬元上下 10% 的預售成交裡，各格局占多少，共 ${f(near.all)} 筆${near.all < 30 ? '，筆數很少，參考性低' : ''}${sizes.length > 1 ? '；坪數的百分比是在這種格局裡占多少' : ''}。${b.own ? '現在用你選的格局。' : '現在用這個價位最常見的格局和坪數，也可以自己選。'}</p>`;
}
const layCar = z => z.car ? `${z.spaces} 個，共 ${z.car[0]} 坪、${z.car[1]} 萬元` : '不含，多數人沒買';
function startModel(c, b) {
  const { m, l, z } = b, row = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`, [lo, , hi] = z.unit, where = b.unit > hi ? '，現在比九成的成交貴' : b.unit < lo ? '，現在比九成的成交便宜' : '';
  return `${layoutPicker(c, b)}<div class="model">${modelPicture(m)}<div><h3>假設的建案：賣一戶 ${homeName(l.key)}</h3><dl>${row('這一戶', `${z.ping} 坪，不含車位`)}${l.share ? row('其中公設', `約 ${(z.ping * l.share[0] / 100).toFixed(1)} 坪，公設比 ${l.share[0]}%`) : ''}${row('車位', layCar(z))}${row('每坪售價', `${b.unit.toFixed(1)} 萬元，不含車位`)}${row('構造', m.kind)}${row('整棟', m.guess ? '資料不足，用 11 到 15 層推估' : `${m.homes} 戶，常見 ${m.combo}`)}</dl></div></div>
    <p>這種格局和坪數，每坪多半賣 ${Math.round(lo)} 到 ${Math.round(hi)} 萬元${where}。坪數和車位是固定的，所以同一種房型的總價不同，代表每坪單價不同，主要反映地段和建案條件，多出來的錢大多算進土地。</p><p class="mute">換格局或坪數時，坪數、車位和成本會一起跳動。${m.guess ? '' : `跨過 ${MODEL[c].slice(1).map(x => f(x.from)).join(' 或 ')} 萬元時會換一棟建物，造價和土地也會跳動，不是市場突然改變。`}</p>`;
}
const carText = l => ['沒買', '買 1 個', '買 2 個以上'].map((t, i) => l.cars[i] ? `${l.cars[i]}% ${t}` : '').filter(Boolean).join('、');
function startModels(c, b) {
  const M = MODEL[c], tpe = c === '台北市', B = LAY.builder[c], at = k => B.layouts.find(l => l.key === k), big = at('3-2'), small = at(tpe ? '1' : '2-1'), line = (k, v) => `<tr><th scope="row">${k}</th>${M.map((m, i) => `<td${m === b.m ? ' class="now"' : ''}>${v(m, i)}</td>`).join('')}</tr>`;
  return `<h4>${c}各種格局</h4><div class="scroll"><table class="models lays"><thead><tr><th>格局</th><th scope="col">坪數</th><th scope="col">每坪售價</th><th scope="col">總價</th><th scope="col">車位</th><th scope="col">公設比</th></tr></thead><tbody>${B.layouts.map(l => `<tr${l === b.l ? ' class="now"' : ''}><th scope="row">${homeName(l.key)}<br><small>${f(l.deals)} 筆，${l.cases} 案${layoutOk(l) ? '' : '，樣本不足，不試算'}</small></th><td>${l.sizes.map(z => z.ping).join('／')} 坪<br><small>${l.sizes.length > 1 ? '小／中／大' : `${l.ping[0]} 到 ${l.ping[2]}`}</small></td><td>${l.unit[1]} 萬<br><small>${Math.round(l.unit[0])} 到 ${Math.round(l.unit[2])}</small></td><td>${f(l.price[1])} 萬<br><small>${f(l.price[0])} 到 ${f(l.price[2])}</small></td><td>${l.sizes.map(z => z.car ? `${z.spaces} 個 ${z.car[1]} 萬` : '沒買').filter((v, i, a) => l.sizes.length > 1 || !i).join('／')}<br><small>${carText(l)}</small></td><td>${l.share ? `${l.share[0]}%<br><small>${f(l.share[1])} 筆新成屋</small>` : '沒有樣本'}</td></tr>`).join('')}</tbody></table></div>
    <p class="mute">大字是中位數。成交 200 筆以上的格局，依坪數分成小、中、大各三分之一，坪數和車位各用自己的常見值；其他格局的坪數小字是中間一半的範圍。單價和總價的小字是中間八成的範圍。坪數和每坪售價不含車位，總價含車位。資料是實價登錄預售屋，${layoutSpan()}成交，匯入新資料時會自動更新。登錄無法分辨套房和 1 房，所以合在一起；${f(B.blank)} 筆沒有填格局，沒有列入。預售登錄沒有公設面積，公設比改用同格局、完工 2 年內的新成屋計算，包含樓梯、電梯和機房，不含車位。</p>
    <h4>車位怎麼配</h4><p>${[B.flat && `平面車位一個約 ${f(B.flat[0])} 萬元`, B.lift && `機械車位約 ${f(B.lift[0])} 萬元`].filter(Boolean).join('，')}${B.flat || B.lift ? '。' : ''}${small ? `${homeName(small.key)}有 ${small.cars[0]}% 沒買車位` : ''}${small && big ? '，' : ''}${big ? `3 房 2 衛有 ${big.cars[0]}% 沒買` : ''}${small || big ? '。' : ''}</p><p class="mute">${big ? `3 房 2 衛在 ${big.bundle[1]} 個成交 5 筆以上的建案裡，有 ${big.bundle[0]} 案每一戶都買了車位，可能是一起賣，也可能是買方都需要，登錄沒有寫明。` : ''}車位價格是申報時拆出來的金額，建商可以調整房屋和車位之間的分配。</p>
    <h4>整棟建物</h4>${M[0].guess ? LACK(`${c}沒有逐案整理樓層、戶數和構造，造價統一用 11 到 15 層鋼筋混凝土造推估，超高樓的造價會更高。`) + `<p class="mute">${BUILT[c].t}</p>` : ''}<div class="scroll"${M[0].guess ? ' hidden' : ''}><table class="models"><thead><tr><th>每戶總價</th>${M.map((m, i) => `<th scope="col">${modelSpan(c, i)}</th>`).join('')}</tr></thead><tbody>${M[0].guess ? '' : `${line('地上樓層', m => `${m.floors} 層<br><small>${m.projects} 案中位數，${m.bandCases} 案是 ${m.band}</small>`)}${line('地下樓層', m => `${m.down[0]} 層<br><small>查到執照的 ${m.down[1]} 案</small>`)}${line('構造', m => `${m.kind}<br><small>${m.kindOf}</small>`)}${line('整棟戶數', m => `${m.homes} 戶`)}${line('格局組合', m => `${m.combo}<br><small>${m.mixCases} 案平均：${['1 房以下', '2 房', '3 房', '4 房以上'].map((n, i) => m.mix[i] ? `${n} ${m.mix[i]}%` : '').filter(Boolean).join('、')}</small>`)}${line('官方造價', m => m.costText)}`}</tbody></table></div>`
    + (M[0].guess ? `<div class="refs">${refOf(['官方資料', '實價登錄和預售備查建案清冊（內政部）', 'https://plvr.land.moi.gov.tw/DownloadOpenData'])}</div>` : `<p class="mute">整棟建物是 2025 年 5 月到 2026 年 8 月的統計，要另外查建照和使照，不會自動更新。每案依成交總價的中位數歸到一個級距。格局組合只看這段期間成交 20 筆以上的建案，是已成交的戶數，不是整棟的銷售規劃。戶數取自預售備查建案清冊。${tpe ? '地下樓層取自建造執照摘要。約 93% 的預售成交在 8,000 萬元以下。' : '地下樓層取自使用執照存根，只查得到已完工的建案，3,000 萬元以上只有 10 案，參考性較低。5,000 萬元以上只有約 2% 的成交，那一段參考性也較低。'}</p><div class="refs">${refOf(['官方資料', '實價登錄和預售備查建案清冊（內政部）', 'https://plvr.land.moi.gov.tw/DownloadOpenData'])}${tpe ? refOf(['官方資料', '建造執照摘要（臺北市建築管理工程處）', ['https://data.gov.tw/dataset/128204', 'https://data.gov.tw/dataset/128200']]) : refOf(['官方資料', '建築執照存查（新北市政府工務局）', 'https://data.gov.tw/dataset/123639'])}</div>`);
}
const DIAL_PARTS = { deal: ['buyer', 'seller'], make: ['maker'], rent: ['tenant', 'owner'] };
function startDeal(c) {
  const d = anDeal(c); if (!d) return '';
  return startBlock('買房要準備多少錢', '買方', `${placeHas(c) ? '選行政區，再拖動滑桿' : '拖動滑桿'}，看不同總價要準備多少錢。`, 'deal', c, 'buyer', `${placeSelect(c)}<div id="placenote" aria-live="polite">${placeNote(c)}</div>`);
}
function startMake(c) {
  if (!startBuilder(c, LUXURY.at[c])) return '';
  return startBlock('一戶房子的錢花在哪裡', '建商', `賣一戶預售屋，錢花在哪裡。先選格局，坪數和車位用該格局的常見值，總價含車位。總價沿用「我想買房」選的價格，最高到央行高價住宅門檻 ${f(LUXURY.at[c])} 萬元。土地是用房價扣掉其他成本和利潤倒推的，誤差最大。`, 'make', c, 'maker');
}
function startLease(c) {
  const r = startRent(c); if (!r) return '';
  return startBlock('簽約要準備多少錢', '租客', `租金和房價沒有固定比例，所以這裡直接拖動月租，每格 1,000 元。預設是${c}${startWhen(r)}的月租中位數 ${f(Math.round(r.v))} 元，取最接近的一格。`, 'rent', c, 'tenant');
}
const startOwner = c => startRent(c) ? startBlock('仲介費、押金和報稅', '', '月租和上面共用同一個滑桿。', 'rent', c, 'owner') : '';
function startDraw(c) {
  const draw = k => DIAL_PARTS[k].forEach(n => { const live = document.querySelector(`[data-part="${n}"]`); if (!live) return; const [say, a, b, extra] = VIEW[n](c); document.querySelector(`[data-say="${n}"]`).textContent = say; live.innerHTML = a; document.querySelector(`[data-more="${n}"]`).innerHTML = b; if (extra) document.querySelector(`[data-extra="${n}"]`).innerHTML = extra; });
  rentFindDraw(c);
  const pick = document.querySelector('[data-part="maker"]');
  if (pick) pick.onclick = e => {
    const key = e.target.closest('[data-lay]')?.dataset.lay; if (!key) return;
    const [k, i] = key.split('/'), l = layoutsOf(c).find(x => x.key === k), x = i ? l.sizes[i] : l, now = dialAt('make', c); layoutPick[c] = i ? [k, +i] : [k];
    if (!inPrice(x, now)) dialState[c + 'deal'] = dialFit('make', c, x.price[1]); // 這個總價很少有這種格局，移到它的中位數
    dialShow(c); draw('deal'); draw('make'); pick.querySelector(`[data-lay="${key}"]`)?.focus({ preventScroll: true });
  };
  // 換行政區：讀者拖過的總價留著，方便用同一個預算比較；沒拖過就跟著該區的中位數。
  if ($('anplace')) $('anplace').onchange = e => { placePick[c] = e.target.value; const open = $('placenote').querySelector('details')?.open; $('placenote').innerHTML = placeNote(c); if (open && placeAt(c)) $('placenote').querySelector('details').open = true; dialShow(c); draw('deal'); };
  Object.keys(DIAL_PARTS).forEach(draw); landlordBind(c, () => draw('home')); dialBind(c, k => { draw(k); if (k === 'rent') rentFindDraw(c); if (k === 'deal') draw('make'); });
  sellBind(c, k => { dialShow(c); draw(k); });
}
const START_HOW = {
  buy: () => `<p><b>買房要準備多少錢</b>自備款是房價減掉平均貸款。總價到央行的高價住宅門檻（${LUXTEXT}，2026/12/18 起）改用上限 4 成，已經不高於 4 成時不變。高價住宅沒有寬限期，只列從第一個月開始還本金的算法。貸款 30 年本息平均攤還，利率用同一季的新承做房貸利率。選行政區時，成數和利率改用該區最近一季的平均，總價的中位數改用該區近四季的中古屋；來源不列不到 10 筆貸款的區，所以不能選。有寬限期時，前 ${GRACE} 年每月只繳利息，之後把全部本金用剩下的 ${30 - GRACE} 年本息平均攤還，總利息是 30 年付出的錢減掉貸款，假設利率不變。建議月收入是月付的 3 倍，有寬限期時用期滿後的月付。總額的仲介費用最大值 2%，直接向建商買則沒有，印花稅和登記費也用最高值。每月的持有費用是房價的 0.5% 除以 12。沒有算裝潢、搬家、保險和銀行手續費。</p>`,
  sell: () => sellHow,
  build: () => `<p><b>一戶房子的錢花在哪裡</b>房價 ÷（1＋利潤率）÷（1＋利息率）－ 營造、設計、廣告銷售、管理和稅捐＝土地。利息率＝年利率 ×（土地占比＋建物占比的一半）× 年數。費率取範圍的中間值，再用最低和最高算出範圍。坪數和車位用該格局小、中、大三種常見值，不隨總價放大。造價用該價位常見建物的官方單價，乘上一戶連車位的坪數。車位的售價和造價都算在內。高樓蓋得比較久，這裡仍一律用 3 年，利息可能偏低。</p>`,
  rent: () => '<p><b>簽約要準備多少錢</b>預設是全市整戶月租的中位數，不分坪數，所以和「買或租」用 30 坪估算的月租不同。押金和仲介費都用法定上限，實際可以更少。</p>',
  let: () => landlordHow + '<p><b>仲介費、押金和報稅</b>仲介費和押金都用法定上限，實際可以更少。</p>',
};
function startRows(c, page) {
  const b = page === 'buy' && startBuyer(c), r = (n, lo, hi, u) => [n.startsWith('買方') ? placeName(c) : c, n, +lo.toFixed(2), +hi.toFixed(2), u], out = [];
  if (b) out.push(r('房屋總價', b.price, b.price, '萬元'), r('買方：貸款成數', b.ltv, b.ltv, '%'), r('買方：自備款', b.down, b.down, '萬元'), r('買方：仲介費（直接向建商買則無）', 0, b.agentBuy, '萬元'), r('買方：契稅', b.deed, b.deed, '萬元'), r('買方：印花稅與移轉登記費', 0, b.stamp, '萬元'), r('買方：抵押權設定費', b.pledge, b.pledge, '萬元'), r('買方：代書費', b.scrivener, b.scrivener, '萬元'), r('買方：合計', b.first, b.first, '萬元'), r('買方：合計（直接向建商買）', b.direct, b.direct, '萬元'), r('買方：每月還款（無寬限期）', b.pay, b.pay, '元'), ...(b.price >= LUXURY.at[c] ? [] : [LS.grace(b.loan, b.rate, GRACE)].flatMap(g => [r(`買方：每月還款（寬限期前 ${GRACE} 年）`, g.interest, g.interest, '元'), r(`買方：每月還款（寬限期滿後）`, g.after, g.after, '元'), r('買方：寬限期多付的總利息', ...[g.total - LS.grace(b.loan, b.rate, 0).total].flatMap(v => [v, v]), '萬元'), r('買方：建議月收入（有寬限期）', g.after * 3, g.after * 3, '元')])), r('買方：每月持有費用', b.hold, b.hold, '元'), r('買方：建議月收入（無寬限期）', b.income, b.income, '元'));
  if (page === 'sell') out.push(...sellRows(c).map(x => r(...x)));
  const m0 = ['rent', 'let'].includes(page) && startRent(c) && dialAt('rent', c);
  if (m0) out.push(r('月租', m0, m0, '元'), r('押金', 0, m0 * 2, '元'), r('第一個月租金', m0, m0, '元'), r('租賃仲介費（雙方合計）', 0, m0 * 1.5, '元'), ...(page === 'let' ? landlordRows(c) : []));
  const m = page === 'build' && startBuilder(c);
  if (m) out.push(r('建商：一戶總價', m.price, m.price, '萬元'), r(`建商：坪數（${homeName(m.l.key)}，不含車位）`, m.z.ping, m.z.ping, '坪'), r('建商：土地', ...m.landRange.map(v => v * m.area), '萬元'), r('建商：營造', m.build * m.area, m.build * m.area, '萬元'), r('建商：設計', ...m.design[1].map(v => v * m.area), '萬元'), r('建商：廣告與代銷', ...m.ads[1].map(v => v * m.area), '萬元'), r('建商：管理和稅捐', ...m.admin[1].map(v => v * m.area), '萬元'), r('建商：利息', m.interest * m.area, m.interest * m.area, '萬元'), r('建商：利潤', ...m.profit[1].map(v => v * m.area), '萬元'));
  return out.length ? [['城市', '項目', '低', '高', '單位'], ...out, []] : [];
}

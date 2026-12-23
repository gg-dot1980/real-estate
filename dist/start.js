'use strict';
// 房市分析的「起始點」：各角色一開始要準備多少錢，以及每個角色的相關頁面。算式在 linkstats.js 的 entry、builder。
// 價格、租金、成數取自本站已匯入的資料；費率是人工整理，法規或公告改了要改這裡。共用 links.js 的 anData、anDeal，app.js 的 f、ym、group、hasTab、PAGES、H、R、BUILD。
const PING = 3.305785, SIZE = 30; // 一坪幾平方公尺；試算的房子幾坪
const REF = {
  ltv: ['官方統計', '聯徵中心新承做房貸平均成數'],
  luxury: ['央行規定', '2026/12/18 起，台北 8,000 萬、新北 7,000 萬元以上是高價住宅，貸款最高 4 成，沒有寬限期。這和房屋稅俗稱的豪宅稅是不同標準', 'https://www.cbc.gov.tw/tw/cp-302-197347-b0c83-1.html'],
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

// ---------- 滑桿 ----------
// 總價每格 100 萬元，月租每格 1,000 元。預設是該市的中位數（取最接近的一格）。房屋總價拉到央行高價住宅門檻的兩倍，到門檻（含）貸款最高 4 成。
// 建商固定用 30 坪和一般大樓造價，高總價不適用，只到門檻的 95%，不足一格的捨去。門檻或成數由央行公告，調整時改 LUXURY。
const LUXURY = { from: '2026-12-18', at: { 台北市: 8000, 新北市: 7000 }, ltv: 40, href: 'https://www.cbc.gov.tw/tw/cp-302-197347-b0c83-1.html' };
const dealTop = Object.fromEntries(Object.entries(LUXURY.at).map(([c, v]) => [c, v * 2])), makeTop = Object.fromEntries(Object.entries(LUXURY.at).map(([c, v]) => [c, Math.floor(v * .95 / 100) * 100]));
const DIAL = { deal: { min: 500, max: dealTop, step: 100, unit: '萬元', name: '房屋總價' }, make: { min: 1000, max: makeTop, step: 100, unit: '萬元', name: '一戶預售屋總價' }, rent: { min: 5000, max: { 台北市: 150000, 新北市: 150000 }, step: 1000, unit: '元', name: '每月租金' } };
const dialState = {}, dialFit = (k, c, v) => { const d = DIAL[k]; return Math.min(d.max[c], Math.max(d.min, Math.round(v / d.step) * d.step)); };
const dialMid = { deal: c => anDeal(c).p * SIZE, make: c => startSale(c).sale * SIZE, rent: c => startRent(c).v };
const dialAt = (k, c) => dialState[c + k] ?? dialFit(k, c, dialMid[k](c));
const dialText = (k, v) => `${f(v)} ${DIAL[k].unit}`, dialSaid = (k, c, v) => dialText(k, v) + (k === 'deal' && v >= LUXURY.at[c] ? '，已到高價住宅門檻' : ''), dialMove = k => `${f(DIAL[k].step)} ${DIAL[k].unit}`;
// 門檻的位置。拖動鈕寬 16 px，兩端各內縮一半。
const dialGate = (k, c) => { if (k !== 'deal') return ''; const d = DIAL[k], at = (LUXURY.at[c] - d.min) / (d.max[c] - d.min); return `<span class="gate" style="left:calc(8px + (100% - 16px) * ${at.toFixed(4)})">高價住宅 ${f(LUXURY.at[c])} 萬</span>`; };
// 同一種金額可能出現在兩段（買方和賣方），所以用 class 和 data-dial，不用 id。
const dial = (k, c) => `<div class="dial" data-dial="${k}"><div class="dl"><span>${DIAL[k].name}</span><output>${dialText(k, dialAt(k, c))}</output></div><div class="dr2"><button type="button" data-by="-1" aria-label="減少 ${dialMove(k)}">−</button><div class="tr">${dialGate(k, c)}<input type="range" min="${DIAL[k].min}" max="${DIAL[k].max[c]}" step="${DIAL[k].step}" value="${dialAt(k, c)}" aria-label="${DIAL[k].name}" aria-valuetext="${dialSaid(k, c, dialAt(k, c))}"></div><button type="button" data-by="1" aria-label="增加 ${dialMove(k)}">＋</button></div><div class="two-ends"><span>${dialText(k, DIAL[k].min)}</span><button type="button" class="mid" data-by="0">回到中位數</button><span>${dialText(k, DIAL[k].max[c])}</span></div></div>`;
function dialBind(c, draw) {
  document.querySelectorAll('.dial').forEach(box => {
    const k = box.dataset.dial, set = v => {
      if (v == null) delete dialState[c + k]; else dialState[c + k] = dialFit(k, c, v);
      const now = dialAt(k, c); document.querySelectorAll(`.dial[data-dial="${k}"]`).forEach(b => { const i = b.querySelector('input'); i.value = now; i.setAttribute('aria-valuetext', dialSaid(k, c, now)); b.querySelector('output').textContent = dialText(k, now); });
      draw(k);
    };
    box.querySelector('input').oninput = e => set(+e.target.value);
    box.querySelectorAll('[data-by]').forEach(b => { b.onclick = () => set(+b.dataset.by ? dialAt(k, c) + b.dataset.by * DIAL[k].step : null); });
  });
}

// ---------- 計算 ----------
const wanOf = v => v >= 100 ? f(Math.round(v)) : v < 1 ? v.toFixed(2) : v.toFixed(1), wanRange = (a, b) => wanOf(a) === wanOf(b) ? wanOf(a) : `${wanOf(a)} 到 ${wanOf(b)}`;
function startBuyer(c) {
  const d = anDeal(c), s = anData().C[c]; if (!d) return null;
  const last = m => m.get(Math.max(...m.keys()));
  return { ...LS.entry({ price: dialAt('deal', c), ltv: last(s.ltv), cap: dialAt('deal', c) >= LUXURY.at[c] ? LUXURY.ltv : 100, rate: last(s.rate), deed: DEED[c].v / 1e4, scrivener: .95 }), unit: d.p, period: d.period, pooled: d.pooled };
}
// 全市月租中位數（元，整戶）。
function startRent(c) {
  for (const [d, pooled] of [[R?.year, true], [R, false]]) { const a = d?.areas?.[c]?.t, j = a ? a.findLastIndex(v => v != null) : -1; if (j >= 0) return { v: a[j], period: d.periods[j], pooled }; }
  return null;
}
// 預售屋近 12 個月每月中位數的平均（每坪萬元）與調整到最近的營造費。
function startSale(c) {
  const P = H?.areas?.[c]?.presale?.u, b = BUILT[c], I = BUILD?.[b.index]; if (!P || !I) return null;
  const last = P.map((v, i) => [H.periods[i], v]).filter(r => r[1] != null).slice(-12), from = I.values['總指數'][I.periods.indexOf(b.base)], now = I.values['總指數'].at(-1); if (last.length < 12 || !from || !now) return null;
  return { sale: last.reduce((a, r) => a + r[1], 0) / last.length, build: LS.indexed(b.unit, now / from) / 1e4, from: last[0][0], to: last.at(-1)[0], month: I.periods.at(-1) };
}
function startBuilder(c) { const s = startSale(c); return s && { ...LS.builder({ sale: dialAt('make', c) / SIZE, build: s.build, ...FEES }), from: s.from, to: s.to, month: s.month, median: s.sale }; }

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
const startBlock = (name, role, intro, k, c, part) => group(name, `<p>${intro}</p>${dial(k, c)}<p class="verdict" data-say="${part}" aria-live="polite"></p><div data-part="${part}"></div>${startNote}<details class="more"><summary>每一項的金額、依據和來源</summary><div class="start" data-more="${part}"></div></details>${roleLinks(role)}`);
const startSay = b => `先準備約 ${f(Math.round(b.first))} 萬元，之後每個月約 ${(b.month / 1e4).toFixed(1)} 萬元`;
const VIEW = {
  buyer(c) {
    const b = startBuyer(c), all = b.price, row = (n, [lo, hi], ref, max) => costLine(n, `${max ? '最多 ' : ''}${wanRange(lo, hi)} 萬元`, (max ? '最多 ' : '') + pctOf(lo, hi, all), ref), fees = b.deed + b.stamp + b.pledge + b.scrivener, top = b.price >= LUXURY.at[c];
    return [`買 ${f(all)} 萬元的房子，${startSay(b)}。`, `${top ? `<p class="over">總價到了高價住宅門檻 ${f(LUXURY.at[c])} 萬元，央行規定貸款最高 ${LUXURY.ltv / 10} 成，低於平均的 ${b.usual.toFixed(1)}%，所以自備款要多準備約 <b>${f(Math.round(b.extra))} 萬元</b>。貸款變少，每月房貸也跟著變少。</p>` : ''}<div class="stks">${stack('一開始，一次付', [['自備款', b.down - b.extra, C1], ...(b.extra > 0 ? [['限貸多付', b.extra, 'var(--d5)']] : []), ['仲介費', b.agent, C3], ['稅和規費', fees, C4]])}${stack('之後，每個月付', [['房貸利息', b.interest / 1e4, C2], ['房貸本金', b.capital / 1e4, C5], ['持有費用', b.hold / 1e4, C4]])}${stack('建議的月收入', [['房貸', b.pay / 1e4, C2], ['其他開銷', (b.income - b.pay) / 1e4, 'var(--d3)']])}</div><p>一開始約是房價的 ${Math.round(100 * b.first / all)}%。月收入用官方建議的「房貸不超過收入 1/3」估算，不是核貸門檻。</p>${top ? '<p class="mute">查不到高價住宅單獨的費用統計。利率、仲介費率和持有費用沿用一般估算，契稅沿用全市平均，實際的契稅可能高很多。</p>' : ''}`,
      `<h4>一開始</h4>` + row('自備款', [b.down, b.down], top ? REF.luxury : REF.ltv) + row('仲介費', b.agentBuy, REF.split) + row('契稅', [b.deed, b.deed], ['官方統計', DEED[c].t + '。不隨滑桿改變', DEED[c].u]) + row('印花稅、移轉登記費', [b.stamp, b.stamp], REF.stamp, true) + row('抵押權設定費', [b.pledge, b.pledge], REF.pledge) + row('代書費', [b.scrivener, b.scrivener], REF.scrivener)
      + '<h4>之後每個月</h4>' + costLine('貸款', `${f(Math.round(b.loan))} 萬元`, pctOf(b.loan, b.loan, all)) + costLine('房貸本息', `${f(Math.round(b.pay))} 元`, '30 年') + costLine('持有費用', `${f(Math.round(b.hold))} 元`, '', ['本站假設', '稅、管理費和修繕，每年是房價的 0.5%，和「買或租」相同']) + costLine('建議月收入', `至少 ${f(Math.ceil(b.income / 1000) * 1000)} 元`, '', REF.third)
      + '<p class="mute">圖上的仲介費取 1.5%，印花稅和登記費取最高值。利息和本金是第一個月的，之後利息會慢慢變少。各銀行自訂審核條件和要附的財力文件，查不到統一的官方標準。每個人能貸的成數也不同。</p>'];
  },
  seller(c) {
    const b = startBuyer(c), all = b.price, fee = all * .035, bars = [['2 年內', 45], ['超過 2 年到 5 年', 35], ['超過 5 年到 10 年', 20], ['超過 10 年', 15], ['自住滿 6 年', 0]];
    return [`賣 ${f(all)} 萬元的房子，仲介費約 ${f(Math.round(fee))} 萬元，其他費用要看賺多少。`, `<div class="stks">${stack('賣掉後，錢去哪裡', [['繳稅、還貸前', all - fee, C2], ['仲介費', fee, C3]])}<div class="tax"><h3>每賺 100 萬元，要繳多少房地合一稅</h3>${bars.map(([n, v]) => `<div class="mk tx"><span>${n}</span><div><i class="mb" style="width:${v / .45}%"></i></div><b>${v ? v + ' 萬' : '免稅'}</b></div>`).join('')}<p class="mute">依持有多久計算。自住要符合設籍等條件，賺 400 萬元內免稅，超過的部分 10%。</p></div></div>`,
      costLine('仲介費', `${wanRange(...b.agentSell)} 萬元`, '3% 到 4%', REF.split) + costLine('買賣雙方仲介費合計', `最多 ${wanRange(b.agentCap, b.agentCap)} 萬元`, '最多 6%', REF.agent) + costLine('房地合一稅', '看賺多少', '', REF.gain) + costLine('土地增值稅', '看漲多少', '', REF.land)
      + '<p class="mute">圖上的仲介費取 3.5%。2016 年以前買的房子，賣掉時多半不適用房地合一稅，改算財產交易所得。</p>' + (all >= LUXURY.at[c] ? '<p class="mute">查不到高價住宅單獨的仲介費率，這裡沿用一般說法。</p>' : '')];
  },
  maker(c) {
    const b = startBuilder(c), n = v => v * SIZE, price = n(b.sale), other = b.build * MIX[2][1] / 100 + b.design[0], later = b.build + b.design[0] + b.ads[0] + b.admin[0] + b.interest, low = b.land <= 0;
    const rows = [['土地', b.land, b.landRange], ...MIX.map(([m, w]) => [`營造：${m}`, b.build * w / 100]), ['設計', ...b.design], ['廣告與代銷', ...b.ads], ['管理和稅捐', ...b.admin], ['利息', b.interest], ['建商利潤', ...b.profit]];
    return [low ? `一戶賣 ${f(Math.round(price))} 萬元，付不出營造等成本，沒有錢可以買土地。` : `一戶賣 ${f(Math.round(price))} 萬元，買土地約 ${f(Math.round(n(b.land)))} 萬元，後續費用約 ${f(Math.round(n(later)))} 萬元，利潤約 ${f(Math.round(n(b.profit[0])))} 萬元。`, low ? '' : `<div class="stks">${stack('起始點：先付', [['土地', n(b.land), C1]])}${stack('後續：蓋和賣', [['材料', n(b.build * MIX[0][1] / 100), C2], ['人工', n(b.build * MIX[1][1] / 100), C5], ['廣告代銷', n(b.ads[0]), C3], ['利息', n(b.interest), 'var(--d5)'], ['管理和稅', n(b.admin[0]), C4], ['其他', n(other), 'var(--d2)']])}${stack('合計，就是房價', [['土地', n(b.land), C1], ['後續費用', n(later), C2], ['利潤', n(b.profit[0]), C5]])}</div><p>「其他」是機具和設計。</p>`,
      rows.map(([m, v, r]) => costLine(m, `${wanOf(Math.max(0, n(v)))} 萬元`, `${(100 * v / b.sale).toFixed(1)}%${r ? `，${wanOf(Math.max(0, n(r[0])))} 到 ${wanOf(Math.max(0, n(r[1])))}` : ''}`)).join('')
      + `<div class="refs">${refOf(['官方造價', `${BUILT[c].t}，鋼筋混凝土造 11 到 15 層，依營造工程物價指數調整到 ${ym(b.month)}`, BUILT[c].u])}${[REF.weight, REF.guild, REF.rule].map(refOf).join('')}${refOf(['本站假設', `從買地到賣完 ${FEES.years} 年，年利率 ${FEES.interest}%。沒有找到台灣官方公布的建商成本結構`])}</div>`];
  },
  tenant(c) {
    const m = dialAt('rent', c), yuan = v => f(Math.round(v)) + ' 元';
    return [`月租 ${yuan(m)}，簽約時最多準備 ${yuan(m * 4.5)}，之後每個月 ${yuan(m)}。`, `<div class="stks">${stack('簽約時，一次付', [['押金', m * 2 / 1e4, C1], ['第一個月', m / 1e4, C2], ['仲介費', m * 1.5 / 1e4, C3]])}${stack('之後，每個月付', [['租金', m / 1e4, C2]])}</div><p>押金退租時會退回。不透過仲介，最多準備 ${yuan(m * 3)}。</p>`,
      costLine('押金', `最多 ${yuan(m * 2)}`, '2 個月', REF.deposit) + costLine('第一個月租金', yuan(m), '1 個月') + costLine('仲介費', `最多 ${yuan(m * 1.5)}`, '1.5 個月', REF.agent) + '<p class="mute">仲介費的上限是房東和租客合計，兩邊怎麼分沒有官方統計，圖上以租客全付的最高值計算。</p>'];
  },
  owner(c) {
    const m = dialAt('rent', c), yuan = v => f(Math.round(v)) + ' 元';
    return [`月租 ${yuan(m)}，出租時仲介費最多 ${yuan(m * 1.5)}，每月租金約 ${yuan(m * .57)}要報稅。`, `<div class="stks">${stack('出租時，一次付', [['仲介費', m * 1.5 / 1e4, C3]])}${stack('之後，每月收到', [['要報稅', m * .57 / 1e4, C2], ['當成費用', m * .43 / 1e4, C4]])}</div><p>另外會先收到最多 ${yuan(m * 2)}押金，退租時要還給租客。買房子本身的錢，請看「買房」的買方。</p>`,
      costLine('仲介費', `最多 ${yuan(m * 1.5)}`, '1.5 個月', REF.agent) + costLine('先收到的押金', `最多 ${yuan(m * 2)}`, '2 個月', REF.deposit) + costLine('一年要報稅的租金', yuan(m * 12 * .57), '年租金的 57%', REF.rented)];
  },
};
const DIAL_PARTS = { deal: ['buyer', 'seller'], make: ['maker'], rent: ['tenant', 'owner'] };
function startDeal(c) {
  const d = anDeal(c); if (!d) return '';
  const mid = `預設是${c} ${SIZE} 坪的中位數總價，${startWhen(d)}約 ${f(Math.round(d.p * SIZE))} 萬元，取最接近的一格。`;
  return startBlock('起始點：買方', '買方', `拖動滑桿，看不同總價要準備多少錢。${mid}`, 'deal', c, 'buyer') + startBlock('起始點：賣方', '賣方與屋主', '總價和買方共用同一個滑桿。', 'deal', c, 'seller');
}
function startMake(c) {
  const s = startSale(c); if (!s) return '';
  return startBlock('起始點：建商', '建商', `一戶 ${SIZE} 坪，錢花在哪裡。預設用${c}預售屋每坪 ${s.sale.toFixed(1)} 萬元，是 ${ym(s.from)}到 ${ym(s.to)}每月中位數的平均。土地是用房價扣掉其他成本和利潤倒推的，誤差最大。滑桿只到 ${f(makeTop[c])} 萬元，因為一般大樓的造價和成本比例不適用高價住宅。`, 'make', c, 'maker');
}
function startLease(c) {
  const r = startRent(c); if (!r) return '';
  return startBlock('起始點：租客', '租客', `租金和房價沒有固定比例，所以這裡直接拖動月租，每格 1,000 元。預設是${c}${startWhen(r)}的月租中位數 ${f(Math.round(r.v))} 元，取最接近的一格。`, 'rent', c, 'tenant') + startBlock('起始點：房東', '房東', '月租和租客共用同一個滑桿。', 'rent', c, 'owner');
}
function startDraw(c) {
  const draw = k => DIAL_PARTS[k].forEach(n => { const live = document.querySelector(`[data-part="${n}"]`); if (!live) return; const [say, a, b] = VIEW[n](c); document.querySelector(`[data-say="${n}"]`).textContent = say; live.innerHTML = a; document.querySelector(`[data-more="${n}"]`).innerHTML = b; });
  Object.keys(DIAL_PARTS).forEach(draw); dialBind(c, k => { draw(k); if (k === 'deal') $('why').textContent = anWhy(); });
}
const startHow = tab => tab === 'buy' ? `<p><b>起始點：買方</b>自備款是房價減掉平均貸款。總價到央行的高價住宅門檻（台北 8,000 萬、新北 7,000 萬元，2026/12/18 起）改用上限 4 成，已經不高於 4 成時不變。高價住宅沒有寬限期，這裡本來就從第一個月開始還本金。貸款 30 年本息平均攤還，利率用同一季的新承做房貸利率。總額用 1.5% 仲介費，印花稅和登記費用最高值。每月的持有費用是房價的 0.5% 除以 12。沒有算裝潢、搬家、保險和銀行手續費。</p><p><b>起始點：建商</b>房價 ÷（1＋利潤率）÷（1＋利息率）－ 營造、設計、廣告銷售、管理和稅捐＝土地。利息率＝年利率 ×（土地占比＋建物占比的一半）× 年數。費率取範圍的中間值，再用最低和最高算出範圍。造價是整棟樓地板的平均，直接當成每坪銷售面積的造價，不隨滑桿改變。車位的收入和成本沒有分開算。</p>`
  : tab === 'rent' ? '<p><b>起始點：租客和房東</b>預設是全市整戶月租的中位數，不分坪數，所以和「買或租」用 30 坪估算的月租不同。押金和仲介費都用法定上限，實際可以更少。</p>' : '';
function startRows(c, tab) {
  const b = tab === 'buy' && startBuyer(c), r = (n, lo, hi, u) => [c, n, +lo.toFixed(2), +hi.toFixed(2), u], out = [];
  if (b && tab === 'buy') out.push(r('房屋總價', b.price, b.price, '萬元'), r('買方：貸款成數', b.ltv, b.ltv, '%'), r('買方：自備款', b.down, b.down, '萬元'), r('買方：仲介費', ...b.agentBuy, '萬元'), r('買方：契稅', b.deed, b.deed, '萬元'), r('買方：印花稅與移轉登記費', 0, b.stamp, '萬元'), r('買方：抵押權設定費', b.pledge, b.pledge, '萬元'), r('買方：代書費', b.scrivener, b.scrivener, '萬元'), r('買方：合計', ...b.total, '萬元'), r('買方：每月還款', b.pay, b.pay, '元'), r('買方：每月持有費用', b.hold, b.hold, '元'), r('買方：建議月收入', b.income, b.income, '元'), r('賣方：仲介費', ...b.agentSell, '萬元'));
  const m0 = tab === 'rent' && startRent(c) && dialAt('rent', c);
  if (m0) out.push(r('月租', m0, m0, '元'), r('租客：押金', 0, m0 * 2, '元'), r('租客：第一個月租金', m0, m0, '元'), r('租賃仲介費（雙方合計）', 0, m0 * 1.5, '元'));
  const m = tab === 'buy' && startBuilder(c);
  if (m) out.push(r('建商：土地', ...m.landRange, '萬元/坪'), r('建商：營造', m.build, m.build, '萬元/坪'), r('建商：設計', ...m.design[1], '萬元/坪'), r('建商：廣告與代銷', ...m.ads[1], '萬元/坪'), r('建商：管理和稅捐', ...m.admin[1], '萬元/坪'), r('建商：利息', m.interest, m.interest, '萬元/坪'), r('建商：利潤', ...m.profit[1], '萬元/坪'));
  return out.length ? [['城市', '起始點項目', '低', '高', '單位'], ...out, []] : [];
}

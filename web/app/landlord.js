'use strict';
// 「我想出租」的淨投報率：租金扣掉空租、修繕、代管費和稅之後，占房價多少，並比較五種出租方式。
// LL 只算數字，不碰畫面（測試見 tests/landlord.test.mjs）；後面是畫面，共用 start.js 的滑桿與 costLine、links.js 的 anData。
// 稅率和補助是人工整理，法規改了要改 RULE 和 RENT_REF。
// 有些縣市第 1 戶和第 2 戶的稅率不同，就分五級，其他分四級。
const tiers = c => CALCS[c].none[0] === CALCS[c].none[1] && CALCS[c].filed[0] === CALCS[c].filed[1] ? 4 : 5;
const LL = (() => {
  // 房屋稅率 %，依全國出租等非自住房屋戶數分四級：1-2、3-4、5-6、7 戶以上。filed 是申報租金並達當地一般租金標準。
  const HOUSE = Object.fromEntries(CITY.map(c => { const { filed, none } = CALCS[c], pick = v => tiers(c) === 5 ? v : v.slice(1); return [c, { filed: pick(filed), none: pick(none) }]; }));
  // free：每月免稅額；cost：超過免稅額後，[到多少元, 費用率 %]。land：地價稅 ‰。cut：稅額減徵 %，每屋最多減 max 元，房屋稅和地價稅各算一次。
  // repair：政府每年最多補助房東的修繕費。
  const GENERAL = [[Infinity, 43]], RULE = {
    self: { free: 0, cost: GENERAL, land: 10 },
    welfare: { free: 15000, cost: GENERAL, house: 1.2, land: 2 },
    agent: { free: 6000, cost: [[20000, 53], [Infinity, 43]], house: { filed: 1.5, none: 2 }, land: 10, cut: { 台北市: { pc: 40, max: 10000 } }, fee: true },
    social: { free: 15000, cost: [[Infinity, 60]], house: Object.fromEntries(CITY.map(c => [c, c === '台北市' ? 1 : 1.2])), land: 2, share: 'socialShare', repair: 8000 },
    lease: { free: 15000, cost: [[Infinity, 60]], house: Object.fromEntries(CITY.map(c => [c, c === '台北市' ? 1 : 1.2])), land: 2, share: 'leaseShare', repair: 10000, full: true, health: true },
  };
  const CAP = Object.fromEntries(CITY.map(c => [c, CALCS[c].cap])), HEALTH = { from: 20000, rate: 2.11 }; // 社會住宅的市場租金上限；公司付租金時扣的補充保費
  // 一個月租金裡要併入所得稅的金額。
  function taxable(rent, { free, cost }) {
    let from = free, sum = 0;
    for (const [to, pc] of cost) { if (rent > from) sum += (Math.min(rent, to) - from) * (1 - pc / 100); from = Math.max(from, to); }
    return sum;
  }
  const cut = (tax, c) => c ? tax - Math.min(tax * c.pc / 100, c.max) : tax;
  // x：city、rent 市場月租（元）、price 房價（萬元）、rate 所得稅率 %、house 房屋評定現值與 land 公告地價（萬元）、tier 0-3、filed、vacancy 每年空幾個月、repair 每年修繕（元）、dues 房東每月付的管理費（元）、fee 代管費占租金 %、socialShare、leaseShare 社會住宅租金占市價 %。
  // 回傳一年的金額（元）。gross＝net＋tax＋fee＋upkeep＋empty＋less。
  function mode(k, x) {
    const r = RULE[k], gross = x.rent * 12, rent = r.share ? x.rent * x[r.share] / 100 : x.rent, months = r.full ? 12 : 12 - x.vacancy, got = rent * months, h = r.house;
    const pc = !h ? HOUSE[x.city][x.filed ? 'filed' : 'none'][x.tier] : typeof h === 'number' ? h : h[x.city] ?? h[x.filed ? 'filed' : 'none'];
    const income = taxable(rent, r) * months * x.rate / 100, house = cut(x.house * 1e4 * pc / 100, r.cut?.[x.city]), land = cut(x.land * 1e4 * r.land / 1000, r.cut?.[x.city]), health = r.health && rent >= HEALTH.from ? got * HEALTH.rate / 100 : 0;
    const tax = income + house + land + health, fee = r.fee ? got * x.fee / 100 : 0, upkeep = Math.max(0, x.repair - (r.repair || 0)) + x.dues * 12;
    const net = got - tax - fee - upkeep;
    return { k, ok: !r.share || x.rent <= CAP[x.city], gross, less: gross - rent * 12, empty: rent * (12 - months), got, income, house, land, health, tax, fee, upkeep, net, housePc: pc, yield: net / x.price / 100, grossYield: gross / x.price / 100 };
  }
  return { mode, taxable, all: x => Object.keys(RULE).map(k => mode(k, x)), CAP, RULE, HOUSE };
})();

const RENT_REF = {
  house: ['法定稅率', HOUSETEXT, [...NEWS.map(c => HOUSEURL[c]), ...!CITY.includes('台北市') ? [] : ['https://www-ws.gov.taipei/001/Upload/336/relfile/16016/137731/367fa217-fd40-4b0d-b73f-0c8b1de4ec05.pdf', 'https://www.tax.ntpc.gov.tw/dl-6891-b0801f80fbd94f9186d8c37cd5d91bf9.html']]],
  modes: ['法定稅率', '公益出租人、社會住宅和一般包租代管的所得稅、房屋稅、地價稅優惠（內政部，2025 年 12 月；臺北市稅捐稽徵處）', ['https://www-ws.gov.taipei/001/Upload/305/relfile/11455/4360/9d3f4c90-c2ee-4d71-b71a-7f95b7052e69.pdf', 'https://www-ws.gov.taipei/001/Upload/336/relfile/16016/4068/3ad22b1d-9504-4f75-ac4a-7acd1101d08c.pdf']],
  income: ['法定扣除', '沒有單據時，租金的 43% 當成費用。公益出租人每月 15,000 元內免稅，超過的部分扣 43%。社會住宅每月 15,000 元內免稅，超過的部分扣 60%。一般包租代管每月 6,000 元內免稅，6,000 到 20,000 元扣 53%，再超過扣 43%', 'https://money.udn.com/money/story/6710/9510329'],
  social: ['官方規定', '市場月租超過' + CITIES.map(c => `${c} ${CALCS[c].cap.toLocaleString('zh-TW')} 元`).join('、') + '不能加入，服務費由政府付。第 5 期一般戶每年最多補助修繕 8,000 元（代管）或 10,000 元（包租）。包租由業者承擔空租（內政部，2025 年 8 月）', 'https://gazette.nat.gov.tw/EG_FileManager/eguploadpub/eg031162/ch02/type2/gov10/num3/Eg.pdf'],
  share: ['計畫舊規定', '代管最高 9 折、包租最高 8 折，是第 4 期計畫的上限。現行要點只寫不得超過市場租金，沒有寫折數', 'https://www.nlma.gov.tw/uploads/files/d275a081739171fa541ae4cba76f0e11.pdf'],
  vacancy: ['業界調查', '租賃住宅服務業 2026 年空置率中位數 4%，換算約半個月（租服全聯會，258 份問卷）。不是官方統計，也不含房東自租', 'https://news.cnyes.com/news/id/6698452'],
  repair: ['本站假設', '沒有找到官方的平均修繕費。先用社會住宅包租每年最多補助的 10,000 元，屋齡高或要換設備時會更多'],
  fee: ['業者說法', '一般代管費約租金的 10% 到 15%，試算用 12%。沒有官方統計', 'https://content.jgbsmart.com/527/'],
  base: ['由官方統計推算', '全市自住房屋平均：2025 年房屋稅除以稅率，和自用住宅用地的地價稅除以自住房屋件數，再除以稅率（財政部財政資訊中心，表 16、19、22）。不隨房價滑桿改變，請換成稅單上的數字', 'https://www.fia.gov.tw/singlehtml/43?cntId=0b1cd314ab8a4b779973ade9338d2248'],
  health: ['法定費率', '付租金的是公司時，單次滿 20,000 元扣 2.11% 補充保費（健保署，2026 年 3 月）', 'https://www.nhi.gov.tw/ch/dl-97751-8a62e49228724c548503f18c0f1625fd-1.pdf'],
};
// 房屋評定現值與公告地價的預設值（萬元），算法見 README。
const RENT_BASE = { 台北市: { house: 66, land: 224 }, 新北市: { house: 51, land: 62 }, ...Object.fromEntries(NEWS.map(c => [c, { house: Math.round(CALCS[c].house), land: Math.round(CALCS[c].land) }])) };
const RENT_MODES = { self: ['自己出租', '一般房客'], welfare: ['公益出租人', '房客要符合租金補貼資格，並經政府認定'], agent: ['一般代管', '委託業者管理，契約 1 年以上'], social: ['社會住宅代管', '租給符合資格的房客'], lease: ['社會住宅包租', '業者承租 3 年再轉租'] };
const RENT_PARTS = [['net', '留下', 'var(--on)'], ['tax', '稅', 'var(--k0)'], ['fee', '代管費', 'var(--d1)'], ['upkeep', '修繕和管理費', 'var(--k2)'], ['empty', '空租', 'var(--bar)'], ['less', '租金折讓', 'var(--none)']];
const RENT_FIELDS = [['vacancy', '每年空租（月）', 0, 12], ['repair', '每年修繕（元）', 0, 1e7], ['fee', '一般代管費占租金（%）', 0, 100], ['dues', '房東付的每月管理費（元）', 0, 1e6], ['house', '房屋評定現值（萬元）', 0, 1e5], ['land', '公告地價，土地持分（萬元）', 0, 1e5], ['socialShare', '社會住宅代管租金占市價（%）', 1, 100], ['leaseShare', '社會住宅包租租金占市價（%）', 1, 100]];
const RENT_TIERS = c => tiers(c) === 5 ? ['1 戶', '2 戶', ...RENT_TIER.slice(1)] : RENT_TIER;
const RENT_TIER = ['1 到 2 戶', '3 到 4 戶', '5 到 6 戶', '7 戶以上'], RENT_RATES = [[5, '61 萬元以下'], [12, '61 到 138 萬元'], [20, '138 到 277 萬元'], [30, '277 到 519 萬元'], [40, '超過 519 萬元']];
const rentState = {}, rentOwn = c => rentState[c] ||= { rate: 12, tier: 0, filed: true, vacancy: .5, repair: 10000, fee: 12, dues: 0, socialShare: 90, leaseShare: 80, ...RENT_BASE[c] };
const rentBad = x => RENT_FIELDS.filter(([k, , lo, hi]) => !Number.isFinite(x[k]) || x[k] < lo || x[k] > hi);
const landlordInput = c => ({ ...rentOwn(c), city: c, rent: dialAt('rent', c), price: dialAt('home', c) });

// 房價滑桿：預設由月租中位數和全市毛投報率反推，讓租金和房價是同一種房子。月租滑桿和租客、房東共用。
DIAL.home = { ...DIAL.deal, step: 50, name: '這間房子的房價' };
dialMid.home = c => startRent(c).v * 12 / anDeal(c).y / 100;
DIAL_PARTS.home = ['landlord']; DIAL_PARTS.rent.push('landlord');

const wanYear = v => (v < 0 ? '−' : '') + inWan(Math.abs(v) / 1e4), pcText = v => (v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + '%';
function landlordChart(x, list, loan) {
  const row = m => {
    const [name, note] = RENT_MODES[m.k]; if (!m.ok) return `<div class="lr off"><h3>${name}<b>不能加入</b></h3><p>月租超過${x.city}上限 ${f(LL.CAP[x.city])} 元</p></div>`;
    // 賠錢時沒有「留下」，其他項目照比例縮到全寬。
    const parts = RENT_PARTS.map(([k, t, color]) => [t, m[k], color]).filter(p => p[1] > 0), all = parts.reduce((a, p) => a + p[1], 0), said = parts.map(p => `${p[0]} ${wanYear(p[1])}元`).join('；');
    return `<div class="lr"><h3>${name}<b>${pcText(m.yield)}</b></h3><div class="lb" tabindex="0" role="img" aria-label="${name}，淨投報率 ${pcText(m.yield)}，一年 ${said}" data-t="<b>${name}</b><br>${parts.map(p => `${p[0]} ${wanYear(p[1])}`).join('<br>')}">${parts.map(([t, v, color]) => `<i style="flex-grow:${(100 * v / all).toFixed(3)};background:${color}">${t === '留下' && v / all > .3 ? `留下 ${wanYear(v)}` : ''}</i>`).join('')}</div><p>${note}</p></div>`;
  };
  return `<div class="key">${RENT_PARTS.map(([, t, color]) => `<span><i style="background:${color}"></i>${t}</span>`).join('')}</div><div class="lrs">${list.map(row).join('')}</div>
    <p class="mute">每條的總長度是一年的市場租金 ${wanYear(list[0].gross)}元。右邊的 % 是淨投報率，也就是留下的錢占房價多少。${loan == null ? '' : `同一市新承做房貸利率是 ${loan.toFixed(2)}%。`}</p>`;
}
function landlordTable(list) {
  const ok = list.filter(m => m.ok), rows = [['房屋稅率', m => +m.housePc.toFixed(2) + '%'], ['一年收到租金', m => f(Math.round(m.got))], ['所得稅', m => f(Math.round(m.income))], ['房屋稅', m => f(Math.round(m.house))], ['地價稅', m => f(Math.round(m.land))], ['補充保費', m => f(Math.round(m.health))], ['代管費', m => f(Math.round(m.fee))], ['修繕和管理費', m => f(Math.round(m.upkeep))], ['一年留下', m => `<b>${m.net < 0 ? '−' : ''}${f(Math.round(Math.abs(m.net)))}</b>`]];
  return table(['每年，元', ...ok.map(m => RENT_MODES[m.k][0])], rows.map(([t, fn]) => [t, ...ok.map(fn)]));
}
VIEW.landlord = c => {
  const x = landlordInput(c), bad = rentBad(x); if (bad.length) return ['', `<p class="note">請檢查${bad.map(([, t]) => `「${t.replace(/（.*/, '')}」`).join('、')}。</p>`, ''];
  const list = LL.all(x), [own] = list, open = list.filter(m => m.ok), top = open.reduce((a, m) => m.net > a.net ? m : a), s = anData().C[c].rate, loan = s.get(Math.max(...s.keys())), money = v => f(Math.round(v));
  const say = `毛投報率 ${pcText(own.grossYield)}，自己出租扣完後約 ${pcText(own.yield)}，一年留下 ${wanYear(own.net)}元。${top === own ? '' : `符合資格時，${RENT_MODES[top.k][0]}留下最多，約 ${pcText(top.yield)}。`}`;
  const unfiled = LL.mode('self', { ...x, filed: false }), filed = LL.mode('self', { ...x, filed: true });
  return [say, landlordChart(x, list, loan) + `<p class="over">自己出租時，向稅捐處申報租約並讓租金達標，房屋稅一年約 ${money(filed.house)} 元；沒有申報約 ${money(unfiled.house)} 元。每年 3 月 22 日前要申報。</p>`,
    landlordTable(list) + '<h4>依據和來源</h4><div class="refs">' + Object.values(RENT_REF).map(refOf).join('') + '</div>'
    + `<h4>沒有算進去的</h4><ul class="notes"><li>房貸利息、房價漲跌、賣房的稅、買房成本、裝潢折舊和找房客的仲介費。</li><li>租金讓所得跳到更高稅率的影響，這裡整筆用同一個稅率。實際費用有單據時，也可以改用列舉扣除。</li>${c !== '台北市' ? '' : '<li>台北社會住宅和公益出租人 2025 到 2027 年度的房屋稅另有折減，實際會再少一點。</li>'}<li>地價稅用基本稅率，土地多、適用累進稅率時會更高。</li><li>一般包租沒有列入，因為業者給房東的租金折數沒有官方統計。</li></ul><p class="mute">社會住宅和公益出租人的稅優惠到 2032 年 1 月 12 日，一般包租代管到 2028 年 6 月 26 日。</p>`];
};
const landlordRates = c => `<div class="lt"><span>你的所得稅率</span><div class="seg" role="group" aria-label="你的所得稅率">${RENT_RATES.map(([v]) => `<button type="button" data-rate="${v}" aria-pressed="${v === rentOwn(c).rate}">${v}%</button>`).join('')}</div><small>${landlordRateNote(c)}</small></div>`;
const landlordRateNote = c => `全年綜合所得淨額 ${RENT_RATES.find(r => r[0] === rentOwn(c).rate)[1]}（2026 年所得）`;
const landlordFields = c => { const x = rentOwn(c); return `<label for="ll-tier">全國出租等非自住房屋<select id="ll-tier">${RENT_TIERS(c).map((t, i) => `<option value="${i}"${i === x.tier ? ' selected' : ''}>${t}</option>`).join('')}</select></label>` + RENT_FIELDS.map(([k, t]) => `<label for="ll-${k}">${t}<input id="ll-${k}" type="number" inputmode="decimal" step="any" min="0" value="${Number.isFinite(x[k]) ? x[k] : ''}"></label>`).join('') + `<label class="chk" for="ll-filed"><input id="ll-filed" type="checkbox"${x.filed ? ' checked' : ''}><span>有申報租金，並達當地一般租金標準</span></label><button type="button" id="ll-reset">恢復預設值</button>`; };
function landlordBlock(c) {
  if (!startRent(c) || !(anDeal(c)?.y > 0)) return '';
  return group('出租的淨投報率', `<p>租金扣掉稅、修繕、空租和代管費後，還剩多少。拖動月租，房價可以改成你當初的買價。</p>${dial('rent', c)}${dial('home', c)}<p class="mute">房價預設用月租中位數和${c}毛投報率 ${anDeal(c).y.toFixed(2)}% 反推，取最接近的一格。</p>${landlordRates(c)}<p class="verdict" data-say="landlord" aria-live="polite"></p><div data-part="landlord"></div>
<details class="more" id="ll-adv"><summary>進階：換成自己的條件</summary><p class="mute">修繕、空租和代管費是假設，不是官方統計。評定現值和公告地價可以看房屋稅單與地價稅單。</p><form id="ll-form" class="fm">${landlordFields(c)}</form></details>
<details class="more"><summary>每一項的金額、依據和來源</summary><div class="start" data-more="landlord"></div></details>${roleLinks('房東')}`);
}
// 滑桿由 start.js 的 dialBind 處理，這裡只接稅率按鈕和進階欄位。
function landlordBind(c, draw) {
  const form = $('ll-form'); if (!form) return; const rates = document.querySelector('.lt');
  rates.onclick = e => { const v = +e.target.closest('[data-rate]')?.dataset.rate; if (!v) return; rentOwn(c).rate = v; rates.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.rate === v)); rates.querySelector('small').textContent = landlordRateNote(c); draw(); };
  form.onsubmit = e => e.preventDefault();
  form.oninput = e => { const k = e.target.id.slice(3), x = rentOwn(c); if (!(k in x)) return; x[k] = k === 'filed' ? e.target.checked : k !== 'tier' && e.target.value === '' ? NaN : +e.target.value; draw(); };
  form.onclick = e => { if (e.target.id !== 'll-reset') return; const { rate } = rentOwn(c); delete rentState[c]; rentOwn(c).rate = rate; form.innerHTML = landlordFields(c); $('ll-reset').focus(); draw(); };
  const live = document.querySelector('[data-part="landlord"]'), show = e => tip(e, e.target.closest('.lb')?.dataset.t); live.onpointermove = show; live.onpointerleave = () => tip();
}
// 下載用：和 start.js 的 startRows 同樣的五欄。
function landlordRows(c) {
  const x = landlordInput(c); if (rentBad(x).length) return [];
  const r = (n, v, u, d = 0) => [c, '房東：' + n, +v.toFixed(d), +v.toFixed(d), u];
  return [r('房價', x.price, '萬元'), r('所得稅率', x.rate, '%'), ...LL.all(x).filter(m => m.ok).flatMap(m => { const n = RENT_MODES[m.k][0]; return [r(n + '，淨投報率', m.yield, '%', 2), ...RENT_PARTS.map(([k, t]) => r(`${n}，一年${t}`, m[k], '元'))]; })];
}
const landlordHow = '<p><b>出租的淨投報率</b>一年的市場租金扣掉租金折讓、空租、代管費、修繕、所得稅、房屋稅、地價稅和補充保費，再除以房價。所得稅用沒有單據時的法定費用率。社會住宅租金依第 4 期計畫的上限，代管用市價 9 折、包租用 8 折。每年修繕、空租和代管費是假設，可以在「進階」修改。這是試算，不是正式稅額。</p>';

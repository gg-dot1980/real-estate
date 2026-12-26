'use strict';
// 「我想買房」「我想租房」複選行政區，可以跨同一分區的縣市。選了以後，兩頁的每一段都改用所選的區計算；沒選時是整個縣市。
// 作法：頁面各段收到的 c 平常是縣市名稱，複選時是 PICKED。start.js、renthomes.js、links.js 遇到 PICKED 就用這裡的 zoneDeal、zoneRent、zoneLoan、zoneHomes。
// 中位數和房型不能用各區的中位數平均，所以另外讀 deals.json（tools/deals.mjs），把所選各區的成交合在一起重算。第一次用到才讀。
const PICKED = '所選區域', ZONE_PAGES = ['buy', 'rent'], ZONE_KEY = 'zone-' + REGION.key, ZONE_ROWS = 10; // 比較表超過幾列就收合
let DEALS = null, dealsJob = '', zoneMemo = {}; // dealsJob：busy 讀取中、failed 讀不到
const townOf = a => CITY[geo.find(g => g.n === a).c];
const ZONE = (() => { // 記在讀者自己的瀏覽器，每個分區各一份
  let x = {}; try { x = JSON.parse(keep(ZONE_KEY)) || {}; } catch { /* 記錄壞掉就當作沒選 */ }
  return { on: !!x.on, picks: (Array.isArray(x.picks) ? x.picks : []).filter(a => geo.some(g => g.n === a)), open: {} };
})();
// 這一頁現在看哪裡：縣市名稱或 PICKED。
const zoneAt = page => ZONE_PAGES.includes(page) && ZONE.on && ZONE.picks.length && DEALS ? PICKED : AN.city;
const zoneAreas = c => c === PICKED ? ZONE.picks : areas(CITY.indexOf(c));
const zoneCities = c => c === PICKED ? CITIES.filter(n => ZONE.picks.some(a => townOf(a) === n)) : [c];
const nameOf = c => c === PICKED && ZONE.picks.length === 1 ? ZONE.picks[0] : c; // 句子裡用的簡稱
const zoneTowns = () => { const l = zoneCities(PICKED); return l.length > 1 ? l.join('加') : l[0] + '全市'; }; // 所選的區在哪些縣市，樣本不足時改用它們

// ---------- 計算 ----------
const zoneOnce = (k, fn) => zoneMemo[k] ??= fn();
const zonePool = (k, list) => list.flatMap(a => DEALS.areas[a]?.[k] || []).sort((a, b) => a - b), zoneMid = v => (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2;
const zoneAll = () => zoneCities(PICKED).flatMap(zoneAreas), zoneEnough = (k, min) => { const v = zonePool(k, ZONE.picks); return v.length >= min ? [v, true] : [zonePool(k, zoneAll()), false]; };
// 中古屋每坪單價和毛投報率，欄位和 links.js 的 anDeal 相同。own：所選的區夠不夠算，不夠就用所在的整個縣市。
const zoneDeal = () => zoneOnce('deal', () => {
  const [unit, own] = zoneEnough('unit', PLACE_FEW), rents = zonePool('rentUnit', ZONE.picks), y = own && rents.length >= FEW ? rents : zonePool('rentUnit', zoneAll()), base = y === rents ? unit : zonePool('unit', zoneAll());
  return { p: +zoneMid(unit).toFixed(2), n: unit.length, y: +(zoneMid(y) * 12 / 1e4 / zoneMid(base) * 100).toFixed(2), ownYield: y === rents, period: DEALS.windows.price.period, pooled: true, own };
});
const zoneRent = () => zoneOnce('rent', () => { const [v, own] = zoneEnough('rent', PLACE_FEW); return { v: zoneMid(v), n: v.length, period: DEALS.windows.rent.period, pooled: true, own }; });
// 新承做房貸：成數是貸款總額 ÷ 鑑價總額，利率依筆數加權，和聯徵中心全市數字的算法相同。所選的區都沒有資料時用所在縣市。
const zoneLoan = () => zoneOnce('loan', () => {
  if (!LOANS) return null; const have = ZONE.picks.filter(a => LOANS.areas[a]), l = (have.length ? have : zoneCities(PICKED)).map(a => LOANS.areas[a]).filter(Boolean); if (!l.length) return null;
  const sum = fn => l.reduce((t, x) => t + fn(x), 0), n = sum(x => x.n), loan = sum(x => x.n * x.loan), worth = sum(x => x.n * x.appraisal), rest = { own: have.length > 0, miss: ZONE.picks.filter(a => !LOANS.areas[a]) };
  return l.length === 1 ? { ...l[0], ...rest } : { n, loan: loan / n, appraisal: worth / n, ltv: +(100 * loan / worth).toFixed(2), ratio: worth / sum(x => x.n * x.appraisal / x.ratio), rate: +(sum(x => x.n * x.rate) / n).toFixed(2), ...rest };
});
// 某個總價上下 10% 的房型。門檻和算法同 tools/layouts.mjs：30 筆以上才列格局，格局要有 10 筆且占 5%。top 是合計，areas 是各區。
const zonePrices = (() => { const g = [500]; while (g.at(-1) < 16000) g.push(g.at(-1) * 1.1); return g; })();
function zoneHomes(kind, i) {
  const lo = zonePrices[i] / 1.1, hi = zonePrices[i] * 1.1, at = (v, p) => [...v].sort((a, b) => a - b)[Math.round(p * (v.length - 1))], K = DEALS.keys, all = [], cells = {};
  const common = list => { const m = new Map(); for (const d of list) (m.get(d[1]) || m.set(d[1], []).get(d[1])).push(d); return [...m].sort((a, b) => b[1].length - a[1].length || (K[a[0]] < K[b[0]] ? -1 : 1)); };
  const pings = l => l.map(d => d[2]).filter(v => v >= 0), ages = l => l.map(d => d[4]).filter(v => v >= 0), aged = l => kind === 'existing' && ages(l).length ? [at(ages(l), .5)] : [];
  for (const a of ZONE.picks) {
    const h = DEALS.areas[a]?.homes[kind] || [], list = []; for (let j = 0; j < h.length; j += 5) if (h[j] >= lo && h[j] <= hi) list.push(h.slice(j, j + 5));
    const [k, l] = common(list)[0] || []; all.push(...list); cells[a] = list.length < 10 || !pings(l).length ? [list.length] : [list.length, K[k], l.length, at(pings(l), .5), ...aged(l)];
  }
  const top = all.length < 30 ? [] : common(all).slice(0, 3).filter(([, l]) => l.length >= 10 && l.length / all.length >= .05 && pings(l).length).map(([k, l]) => [K[k], l.length, ...[.25, .5, .75].map(p => at(pings(l), p)), Math.round(100 * l.filter(d => d[3]).length / l.length), ...aged(l)]);
  return { top: [all.length, top], areas: cells };
}
// 只有縣市才有的數字（房價指數、房租指數的漲幅，平均契稅）：跨縣市時依所選各區的成交件數加權。
const zoneBlend = (c, fn) => { const l = zoneCities(c); if (l.length === 1) return fn(l[0]); const w = l.map(n => zonePool('unit', ZONE.picks.filter(a => townOf(a) === n)).length + 1), all = w.reduce((a, b) => a + b, 0); return l.reduce((t, n, i) => t + fn(n) * w[i] / all, 0); };
// 滑桿範圍、高價住宅門檻和契稅的表都用縣市名稱查。複選時的值隨選擇變動，所以掛成讀取時才計算，也不會被列舉到。
const zoneValue = (table, get) => Object.defineProperty(table, PICKED, { get });
zoneValue(LUXURY.at, () => Math.min(...zoneCities(PICKED).map(n => LUXURY.at[n]))); // 跨縣市用較低的門檻，不會高估能貸的錢
zoneValue(dealTop, () => Math.max(...zoneCities(PICKED).map(n => dealTop[n]))); zoneValue(DIAL.rent.max, () => 150000);
zoneValue(DEED, () => { const l = zoneCities(PICKED); return l.length === 1 ? DEED[l[0]] : { v: zoneBlend(PICKED, n => DEED[n].v), t: `${l.join('、')}的平均每件買賣契稅，含非住宅，依所選各區的成交件數加權`, u: l.map(n => DEED[n].u) }; });

// ---------- 選單 ----------
function zoneLoad() {
  if (DEALS || dealsJob === 'busy') return; dealsJob = 'busy';
  get('deals').then(d => { if (!d.complete) throw 0; DEALS = d; dealsJob = ''; }).catch(() => { dealsJob = 'failed'; }).then(() => { if (ZONE_PAGES.includes(shown)) render(); });
}
const zoneShort = a => a.replace(/^基隆(?=.+區$)/, '');
function zonePicker() {
  if (!ZONE.on) return ''; const has = a => ZONE.picks.includes(a), n = ZONE.picks.length;
  const state = !n ? `還沒選，下面先顯示${AN.city}全市。` : dealsJob === 'failed' ? `讀不到各區的成交資料，下面先顯示${AN.city}全市。<button type="button" data-zone="again">再試一次</button>` : !DEALS ? '正在讀取各區的成交資料…' : '下面的數字都只看所選的區。' + (zoneCities(PICKED).includes('新竹市') ? '新竹市的登錄沒有寫行政區，本站用路名和地段判斷，判斷不出來的案件不算在內。' : '');
  return `<div class="zone" id="zone"><p class="zs" role="status"><b>${n ? `已選 ${n} 區` : '可以跨縣市複選行政區'}</b>　${state}</p>${n ? `<div class="zp">${ZONE.picks.map(a => `<button type="button" data-area="${a}" data-from="top" aria-label="移除${a}">${a} ✕</button>`).join('')}<button type="button" class="zc" data-zone="clear">全部清除</button></div>` : ''}
${CITIES.map((c, i) => { const l = areas(CITY.indexOf(c)), k = l.filter(has).length; return `<details data-city="${c}"${ZONE.open[c] ?? (!n && c === AN.city) ? ' open' : ''}><summary>${c}${k ? `<small>已選 ${k} 區</small>` : ''}</summary><div class="zl" role="group" aria-label="${c}的行政區">${l.map(a => `<button type="button" data-area="${a}" aria-pressed="${has(a)}">${zoneShort(a)}</button>`).join('')}<button type="button" class="zc" data-all="${c}">${k === l.length ? '取消全選' : '全選'}</button></div></details>`; }).join('')}</div>`;
}
// 縣市按鈕加上「複選行政區」。按縣市回到全市，選過的區留著。
const zoneTabs = page => [...CITIES.map(c => [c, c]), ...(ZONE_PAGES.includes(page) ? [['+', `複選行政區${ZONE.picks.length ? `（${ZONE.picks.length}）` : ''}`]] : [])];
const zoneTab = page => ZONE_PAGES.includes(page) && ZONE.on ? '+' : AN.city;
function zoneSet(change) { // change 裡才改 AN.city 和 ZONE
  const before = AN.input[PICKED] && DEALS && ZONE.picks.length ? anDefaults(PICKED) : null, was = zoneAt(shown); change(); zoneMemo = {};
  keep(ZONE_KEY, JSON.stringify({ on: ZONE.on, picks: ZONE.picks })); if (ZONE.on) zoneLoad();
  // 「買或租」的條件：讀者改過的留著，其餘換成新選區域的預設。
  if (before && ZONE.picks.length) { const x = AN.input[PICKED], now = anDefaults(PICKED); for (const k in now) if (Object.is(x[k], before[k])) x[k] = now[k]; } else if (!ZONE.picks.length) delete AN.input[PICKED];
  // 拖過的總價和月租跟著帶過來，方便用同一個預算比較。
  const now = ZONE.on && ZONE.picks.length ? PICKED : AN.city;
  for (const k of ['deal', 'rent']) { const v = dialState[(now === was ? now : dialState[was + k] == null ? now : was) + k]; if (v != null) dialState[now + k] = dialFit(k, now, v); }
  render();
}
function zoneBind() {
  const box = $('zone'); if (!box) return; if (!dealsJob) zoneLoad();
  box.querySelectorAll('details').forEach(d => { d.ontoggle = () => { ZONE.open[d.dataset.city] = d.open; }; });
  box.onclick = e => {
    const b = e.target.closest('button'); if (!b) return; const { area, all, from, zone } = b.dataset, y = box.getBoundingClientRect().bottom;
    box.querySelectorAll('details').forEach(d => { ZONE.open[d.dataset.city] = d.open; });
    if (zone === 'again') { dealsJob = ''; zoneLoad(); return render(); }
    zoneSet(() => {
      if (zone === 'clear') ZONE.picks = [];
      else if (all) { const l = areas(CITY.indexOf(all)), full = l.every(a => ZONE.picks.includes(a)); ZONE.picks = [...ZONE.picks.filter(a => !l.includes(a)), ...(full ? [] : l)]; }
      else ZONE.picks = ZONE.picks.includes(area) ? ZONE.picks.filter(a => a !== area) : [...ZONE.picks, area];
    });
    // 整頁重畫後，按鈕留在手指下方原來的位置。
    const now = $('zone'); if (!from && now) scrollBy(0, now.getBoundingClientRect().bottom - y);
    (area && !from ? now?.querySelector(`.zl [data-area="${area}"]`) : all ? now?.querySelector(`[data-all="${all}"]`) : now?.querySelector('.zp button, summary'))?.focus({ preventScroll: true });
  };
}

// ---------- 買房：各區比較 ----------
const zoneRow = a => { const v = DEALS.areas[a]?.unit || []; return { a, n: v.length, p: v.length >= FEW ? zoneMid(v) : null, loan: LOANS?.areas[a] || null }; };
const zoneTotal = p => p == null ? '件數不足' : f(Math.round(p * SIZE)) + ' 萬';
function zoneLoanNote() {
  const x = zoneLoan(), d = zoneDeal(), rows = ZONE.picks.map(zoneRow).sort((a, b) => (b.p ?? -1) - (a.p ?? -1)), pct = v => v == null ? '—' : v.toFixed(1) + '%', rate = v => v == null ? '—' : v.toFixed(2) + '%', wan = v => v == null ? '—' : f(Math.round(v / 10)) + ' 萬', many = rows.length > 1;
  const lux = zoneCities(PICKED).map(n => [n, LUXURY.at[n]]), mixed = new Set(lux.map(l => l[1])).size > 1, towns = zoneCities(PICKED).map(n => ({ a: n, p: anDeal(n)?.p ?? null, n: LOANS?.areas[n]?.deals ?? null, loan: LOANS?.areas[n] || null }));
  const all = [...rows, ...(many ? [{ a: '合計', p: d.own ? d.p : null, n: rows.reduce((t, r) => t + r.n, 0), loan: x?.own ? x : null }] : []), ...towns];
  const first = table(['行政區', `${SIZE} 坪總價`, '每坪', '貸款成數', '利率'], all.map(r => [r.a, zoneTotal(r.p), r.p == null ? '—' : r.p.toFixed(1) + ' 萬', pct(r.loan?.ltv), rate(r.loan?.rate)]));
  const more = table(['行政區', '成交件數', '平均貸款', '銀行鑑價', '鑑價占成交價', '貸款筆數'], all.map(r => [r.a, r.n == null ? '—' : f(r.n), wan(r.loan?.loan), wan(r.loan?.appraisal), pct(r.loan?.ratio), r.loan ? f(r.loan.n) : '不到 10']));
  return (x ? `<p>${x.own ? nameOf(PICKED) : zoneTowns()}新辦房貸平均每筆 ${wan(x.loan)}元，是銀行鑑價的 ${pct(x.ltv)}，利率 ${rate(x.rate)}。${x.miss.length ? x.own ? `${x.miss.join('、')}不到 10 筆房貸，沒有算進成數和利率。` : `${nameOf(PICKED)}不到 10 筆房貸，所以用${zoneTowns()}的平均。` : ''}${x.n < PLACE_FEW ? `只有 ${x.n} 筆貸款，一兩筆就會改變平均，參考性低。` : ''}${x.ratio < DOWN_FROM ? '銀行鑑價平均比成交價低，實際的自備款可能比下圖多。' : ''}</p>` : '')
    + (mixed ? `<p>高價住宅門檻各縣市不同（${lux.map(([n, v]) => `${n} ${f(v)} 萬元`).join('、')}），跨縣市時用較低的門檻計算。</p>` : '')
    + (rows.length > ZONE_ROWS ? `<details class="more"><summary>${rows.length} 區比較</summary><div class="fit zonefit">${first}</div></details>` : `<h3 class="zh">${many ? '所選各區比較' : `${rows[0].a}和全市比較`}</h3><div class="fit zonefit">${first}</div>`)
    + `<details class="more"><summary>成交件數、鑑價和貸款筆數</summary><div class="zonefit">${more}</div><p class="mute">總價是${startWhen(d)}中古屋每坪單價的中位數乘以 ${SIZE} 坪，不到 ${FEW} 件不列。寫縣市名稱的列是全市。合計是把所選各區的成交合在一起重算，不是各區平均。房貸是 ${LOANS ? ym(LOANS.period) : ''}新辦的，實際買的房子大小和類型不一，和滑桿的總價不同。</p></details>`;
}
// 下載檔：所選各區的比較。
const zoneRows = c => c !== PICKED ? [] : [['行政區', '縣市', `中古屋每坪單價中位數（萬元，到${DEALS.windows.price.period}近四季）`, '成交件數', '貸款成數%', '平均利率%', '貸款筆數'], ...ZONE.picks.map(zoneRow).map(r => [r.a, townOf(r.a), r.p == null ? '' : +r.p.toFixed(2), r.n, r.loan?.ltv ?? '', r.loan?.rate ?? '', r.loan?.n ?? '']), []];

'use strict';
// 市場總覽：地圖、時間軸與各區熱度共用同一組狀態 S。數列取自 /api/v1/series，頁面快照取自 /api/v1/snapshot。
const $ = id => document.getElementById(id);
const PAGES = [['buy', '我想買房'], ['sell', '我想賣房'], ['rent', '我想租房'], ['let', '我想出租'], ['build', '我想蓋房'], ['cmp', '我想比較買或租'], ['overview', '市場總覽'], ['links', '連動與政策'], ['thermo', '市場溫度計'], ['types', '房型價格'], ['index', '價格指數'], ['supply', '供給量'], ['renewal', '都更與社宅'], ['causes', '繼承與法拍'], ['people', '人口與所得'], ['buyers', '買方輪廓'], ['land', '公告地價'], ['ages', '屋齡'], ['credit', '房貸與資金'], ['loans', '各區房貸'], ['quality', '資料查核']];
// 選單：上排最多五項，第一項「我想🔍」開選單（want.js），其餘是分類。下排是分頁，每個分頁有一到兩頁，兩頁性質相近，在內容上方切換。頁面的網址（#types 等）和分類無關。
const MENU = [['我想🔍', ROLES.map(k => ['', [k]])], ['市場總覽', [['各區行情', ['overview']], ['市場溫度計', ['thermo']], ['連動與政策', ['links']]]],
  ['房價與供給', [['房價', ['types', 'index']], ['地價', ['land']], ['新房供給', ['supply', 'renewal']], ['屋齡', ['ages']]]],
  ['買方與資金', [['買方輪廓', ['buyers']], ['人口與所得', ['people']], ['房貸', ['credit', 'loans']], ['繼承與法拍', ['causes']]]], ['資料', [['資料查核', ['quality']]]]];
// 伺服器以批次序辨識版本（ETag），沒有新批次時瀏覽器只問一次就沿用上次的內容。
const file = k => fetch(DATA + k + '.json').then(r => r.ok ? r.json() : Promise.reject(r.status));
const get = path => { const [k, q] = path.split('?'); return k === 'types' && q ? file('typeareas').then(d => ({ series: { [decodeURIComponent(q.slice(5))]: d.series[decodeURIComponent(q.slice(5))] || {} } })) : file(k === 'prices' && q ? 'prices-all' : k); };
let data = snapshot, origin = '內建快照', L = fromSnapshot(snapshot), H = null; // H：實價登錄房價，取自 /api/v1/prices
const S = { city: START,  topic: 'deal', kind: 'existing', what: 'hu', rent: 'ru', rk: 'all', level: 'qty', met: 'mon', at: {}, wide: false, area: null, mode: 'yoy', sort: 'v', find: '', zoom: +!!ZOOMED[CITY[START]] };

// ---------- 期別與數字 ----------
const f = n => n == null ? '—' : n.toLocaleString('zh-TW', { maximumFractionDigits: 2 });
const mo = p => +p.slice(5), isYear = p => p.length === 4, isQ = p => p[4] === 'Q';
const span = p => isQ(p) ? `第 ${mo(p)} 季` : mo(p) + ' 月'; // 年內的期別
const ym = p => isYear(p) ? p + ' 年' : isQ(p) ? p.slice(0, 4) + ' 年第 ' + mo(p) + ' 季' : p.slice(0, 4) + ' 年 ' + mo(p) + ' 月';
const qtr = p => p.replace('Q', ' Q');
const areas = c => geo.filter(g => g.c === c).map(g => g.n);
const nums = a => a.filter(v => v != null), mean = a => nums(a).reduce((s, v) => s + v, 0) / nums(a).length;

// 沒有數列介面時（靜態版或介面失效），以快照的兩期組成數列，不補其他期別。
function fromSnapshot(d) {
  const k = d.taipeiKpi;
  return {
    building_transfers: { periods: d.periods.ntpc, values: Object.fromEntries(d.districts.map(([n, a, b]) => [n, [a, b]])) },
    taipei_transactions: { periods: d.periods.taipei, values: { 台北市: k.transactions } },
    taipei_transaction_amount: { periods: d.periods.taipei, values: { 台北市: k.amount } },
    housing_price_index: { periods: d.periods.taipei, values: Object.fromEntries(d.taipei.map(([n, a, b]) => [n, [a, b]])) },
  };
}
// back：變化率的比較期距。每月移轉棟數兩市都有長數列，比去年同月；台北新聞稿的件數和總額尚短，比上月。
// 變化率基期不到 min 就不算百分比。cuts 是數量色階的分界。
const SPEC = {
  nt: { src: 'building_transfers', name: '買賣移轉棟數', short: '買賣移轉', tab: '各區每月', unit: '棟', back: 12, vs: '比去年同月', min: 10, cuts: [20, 100, 250, 450] },
  // 和新北同口徑，但每月只有全市；各區看 ann。
  mon: { src: 'taipei_monthly_transfers', name: '買賣移轉棟數', short: '買賣移轉', tab: '每月移轉', unit: '棟', back: 12, vs: '比去年同月', min: 10, cuts: [20, 100, 250, 450], long: true },
  tx: { src: 'taipei_transactions', name: '交易件數', short: '交易', tab: '件數', unit: '件', back: 1, vs: '比上月', min: 10, cuts: [20, 30, 40, 55] },
  amt: { src: 'taipei_transaction_amount', name: '交易總額', short: '交易總額', tab: '總額', unit: '億元', back: 1, vs: '比上月', min: 0, cuts: [6, 10, 15, 20] },
  ann: { src: 'taipei_building_transfers', name: '全年買賣移轉棟數', short: '買賣移轉', tab: '全年移轉', unit: '棟', back: 1, vs: '比前一年', min: 10, cuts: [1500, 2500, 3500, 5000] },
  // 台北市地政局季報，依申報解約的季別。各區一季只有個位數，地圖只用數量上色。
  can: { src: 'presale_cancellations', name: '預售屋解約件數', short: '預售屋解約', tab: '預售解約', unit: '件', back: 4, vs: '比去年同季', min: 10, cuts: [1, 3, 5, 8], few: true },
};
// 實價登錄：兩市同一口徑，可用同一個色階。cuts 前者用於中古屋，後者用於預售屋與新成屋。
const KIND = { existing: '中古屋', new: '新成屋', presale: '預售屋' }, FEW = 10;
const HOME = {
  hu: { f: 'u', n: 'un', name: '單價中位數', tab: '單價', unit: '萬元/坪', price: true, cuts: LOW ? [[18, 23, 27, 32], [28, 35, 43, 52]] : [[30, 45, 60, 80], [40, 60, 80, 110]] },
  ht: { f: 't', n: 'tn', name: '總價中位數', tab: '總價', unit: '萬元', price: true, cuts: LOW ? [[700, 900, 1100, 1400], [1100, 1400, 1700, 2200]] : [[1000, 1400, 1800, 2400], [1500, 2000, 3000, 4000]] },
  hn: { f: 'n', name: '成交件數', tab: '件數', unit: '件', min: 10, cuts: [[10, 30, 60, 120], [10, 30, 60, 120]] },
};
// 價格樣本不到 FEW 件就不顯示，n 仍回傳件數供說明。
function home(k, kind = S.kind, city = S.city) {
  const s = HOME[k], all = CITY[city], at = a => H.areas[a]?.[kind];
  const n = (a, i) => i < 0 || i >= H.periods.length ? null : s.n ? at(a)?.[s.n][i] ?? 0 : null;
  return { min: 0, ...s, cuts: s.cuts[kind === 'existing' ? 0 : 1], name: KIND[kind] + s.name, short: KIND[kind] + s.name, back: 12, vs: '比去年同月', long: true, home: true, k, kind, at: 'home', periods: H.periods, all, list: areas(city), n,
    get: (a, i) => i < 0 || i >= H.periods.length || (s.n && n(a, i) < FEW) ? null : at(a)?.[s.f][i] ?? null };
}
// 選了行政區就把每月移轉換成全年移轉；還沒有每月資料時用交易件數。
// 新北只有一個指標；桃園、台南也有各區每月，所以多一個分頁。其他縣市沿用台北的分頁。
const isNT = (c = S.city) => CITY[c] === '新北市', hasM = (k, c = S.city) => { const d = L[SPEC[k].src]; return !!d && !!(d.values[CITY[c]] || areas(c).some(a => d.values[a])); }, hasAreas = (k, c = S.city) => { const d = L[SPEC[k].src]; return !!d && areas(c).some(a => d.values[a]?.some(v => v != null)); };
const byArea = () => hasAreas('nt') ? 'nt' : 'ann';
const met = () => S.met !== 'mon' ? S.met === 'nt' && !hasM('nt') ? 'mon' : S.met : S.area && L[SPEC.ann.src] ? byArea() : L[SPEC.mon.src] ? 'mon' : 'tx';
const key = () => R && S.topic === 'rent' ? S.rent : H && S.topic === 'price' ? S.what : isNT() ? 'nt' : met();
function metric(k = key(), c = S.city) {
  if (HOME[k]) return home(k);
  if (RENT[k]) return rent(k);
  const s = SPEC[k], d = L[s.src];
  if (!d && base !== 'ok') return base === 'busy' || k !== 'nt' ? stub(k, c) : null;
  if (!d) return k === 'nt' || k === 'mon' || k === 'ann' ? stub(k, c) : stub(k, c);
  const all = CITY[c], list = areas(c), live = d.periods.map((_, i) => [all, ...list].some(a => d.values[a]?.[i] != null)), from = live.indexOf(true), to = live.lastIndexOf(true) + 1;
  if (from < 0) return stub(k, c);
  if (from || to < d.periods.length) return metricOf(k, s, { ...d, periods: d.periods.slice(from, to), values: Object.fromEntries([all, ...list].filter(a => d.values[a]).map(a => [a, d.values[a].slice(from, to)])) }, all, list);
  return metricOf(k, s, d, all, list);
}
// 這個縣市沒有這項統計：畫面照樣出現，只是每一格都是「資料不足」。
function stub(k, c) {
  const s = SPEC[k], d = L[s.src] || L.building_transfers || L.taipei_monthly_transfers, P = (L[s.src] || d)?.periods.slice(-12) || ['2026-10'];
  return { ...s, k, at: k, none: true, long: false, periods: P, all: CITY[c], list: areas(c), get: () => null };
}
function metricOf(k, s, d, all, list) {
  // 來源沒有全市列時由各區加總，任一區缺值就不加總。
  const total = d.values[all] || d.periods.map((_, i) => { const v = list.map(a => d.values[a]?.[i]); return v.some(x => x == null) ? null : v.reduce((x, y) => x + y, 0); });
  return { ...s, k, at: k, long: k === 'nt' || !!s.long, periods: d.periods, all, list, get: (a, i) => i < 0 || i >= d.periods.length ? null : (a === all ? total : d.values[a])?.[i] ?? null };
}
let X, I; // 目前指標與所選期別的位置
let Y = null; // 每月移轉的各區資料：[全年移轉, 年的位置]，其他指標是 null
// 地圖和各區列表在 Y 有值時改用全年移轉，畫完換回來。
function districts(fn) {
  if (!Y) return fn();
  const keep = [X, I]; [X, I] = Y;
  try { return fn(); } finally { [X, I] = keep; }
}
// 月資料預設只看近 5 年（SHORT 期），「全部」才攤開。X.wide 表示還有更早的資料可看；兩種長度共用同一組函式，off 是位移。
const SHORT = 60, monthly = m => m.periods[0]?.[4] === '-';
const gapOf = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + +b.slice(5) - +a.slice(5) + 1; // 兩個月份之間含頭尾的期數
function windowed(m) {
  if (!m || !monthly(m)) return m;
  const last = m.periods.at(-1), first = m.home && H.first?.[m.kind] || m.periods[0], wide = gapOf(first, last) > SHORT;
  const off = Math.max(0, wide && S.wide ? m.periods.indexOf(first) : m.periods.length - SHORT);
  return { ...m, wide, first, off, periods: m.periods.slice(off), get: (a, i) => m.get(a, i + off), ...(m.n && { n: (a, i) => m.n(a, i + off) }) };
}
// 房價的完整歷史較大，按「全部」才讀取一次。
let older = '';
function loadAll() {
  if (older === 'busy') return;
  older = 'busy';
  get('prices?range=all').then(h => { if (!h.complete || h.range !== 'all') throw 0; H = h; older = ''; })
    .catch(() => { older = 'failed'; S.wide = false; }).then(render);
}
const partial = () => S.wide && X.wide && X.home && H.range !== 'all';
function sync() {
    X = windowed(metric()); const i = X.periods.indexOf(S.at[X.at]);
  I = i < 0 ? X.periods.length - 1 : i;
  const m = X.k === 'mon' && metric(byArea()), y = m && m.periods.indexOf(isYear(m.periods[0]) ? X.periods[I].slice(0, 4) : X.periods[I]);
  Y = m ? [m, y < 0 ? m.periods.length - 1 : y] : null; // 當年的年報還沒公布，用最近一年
}
const val = (a, i = I) => X.get(a, i);
const rate = (a, b, min) => a == null || b == null ? null : a === 0 || a < min ? NaN : (b - a) / a * 100;
// 毛投報率本身是百分比，變化用百分點，不再算百分比。
// 租金的近四季漲跌，兩期都滿 X.enough 件才算。
const thin = a => !!X.enough && val(a) != null && val(a, I - X.back) != null && Math.min(X.n(a, I), X.n(a, I - X.back)) < X.enough;
const change = a => thin(a) ? `不到 ${X.enough} 件，不比較` : pc(chg(a));
const chg = (a, back = X.back) => thin(a) ? null : X.pts ? val(a, I - back) == null || val(a) == null ? null : +(val(a) - val(a, I - back)).toFixed(2) : rate(val(a, I - back), val(a), X.min);
const amount = c => Math.abs(c).toFixed(X.pts ? 2 : 1) + (X.pts ? ' 個百分點' : '%'), flat = c => Math.abs(c) < (X.pts ? .005 : .05);
const pc = c => c == null ? '缺比較期' : isNaN(c) ? '基期太小' : flat(c) ? '持平' : (c > 0 ? '+' : '−') + amount(c);
const say = c => flat(c) ? '持平' : (X.price ? c > 0 ? '高 ' : '低 ' : c > 0 ? '多 ' : '少 ') + amount(c);
const cl = c => c > 0 ? 'up' : c < 0 ? 'down' : '';
// 價格比百分比，數量比增減數。
const diffs = () => X.list.filter(a => !thin(a)).map(a => [a, val(a), val(a, I - X.back)]).filter(r => r[1] != null && r[2] != null).map(r => [r[0], X.price && !X.pts ? +((r[1] / r[2] - 1) * 100).toFixed(1) : +(r[1] - r[2]).toFixed(2)]).sort((x, y) => y[1] - x[1]);

// ---------- 顏色與共用元件 ----------
const STEPS = [-40, -20, -5, 5, 20, 40];
const HATCH = '<defs><pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="var(--none)"/><rect width="1.2" height="5" fill="var(--mute)"/></pattern><pattern id="dots" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="var(--other)"/><circle cx="3" cy="3" r=".9" fill="var(--mute)"/></pattern></defs>';
const tint = c => c == null ? 'url(#hatch)' : isNaN(c) ? 'url(#dots)' : 'var(--d' + STEPS.filter(b => c >= b).length + ')';
const byChange = () => !X.few && (X.home ? S.level : S.mode) === 'yoy' && diffs().length > 0;
const lack = (a, i = I) => X.none ? '資料不足' : X.lack && val(a, i) == null ? X.lack(a, i) : X.n && val(a, i) == null ? `成交 ${X.n(a, i) ?? 0} 件，樣本不足` : '沒有資料';
const fill = a => { const v = val(a); return v == null ? 'url(#hatch)' : byChange() ? tint(X.pts && chg(a) != null ? chg(a) * 100 : chg(a)) : 'var(--s' + X.cuts.filter(c => v >= c).length + ')'; };
const swatch = (bg, t) => `<span><i style="background:${bg}"></i>${t}</span>`;
// 熱度列一律是和自己平均的百分比；地圖上的毛投報率用百分點。
const changeKey = pts => (pts ? ['低 0.4 以上', '低 0.2 到 0.4', '低 0.05 到 0.2', '差不多', '高 0.05 到 0.2', '高 0.2 到 0.4', '高 0.4 以上'] : ['少 40% 以上', '少 20% 到 40%', '少 5% 到 20%', '差不多', '多 5% 到 20%', '多 20% 到 40%', '多 40% 以上']).map((t, i) => swatch(`var(--d${i})`, X.price ? t.replace('少', '低').replace('多 ', '高 ') : t)).join('') + `<span><i class="hat"></i>${X.price ? '樣本不足' : '缺資料'}</span>${pts ? '<span>個百分點</span>' : ''}`;
function seg(id, list, cur, fn) {
  $(id).innerHTML = list.map(([k, t]) => `<button data-k="${k}" aria-pressed="${k == cur}">${t}</button>`).join('');
  $(id).onclick = e => { const b = e.target.closest('button'); if (b) { fn(b.dataset.k); $(id).querySelector(`[data-k="${b.dataset.k}"]`)?.focus(); } };
}
function tip(e, html) {
  const t = $('tip');
  if (!html) { t.style.opacity = 0; return; }
  t.innerHTML = html; t.style.opacity = 1;
  t.style.left = Math.min(e.clientX + 14, innerWidth - t.offsetWidth - 8) + 'px';
  t.style.top = (e.clientY + 16 + t.offsetHeight > innerHeight ? e.clientY - t.offsetHeight - 12 : e.clientY + 16) + 'px';
}
const pick = a => { if (Y) S.at[Y[0].at] = Y[0].periods[Y[1]]; S.area = S.area === a ? null : a; draw(); };
const go = d => { S.at[X.at] = X.periods[Math.max(0, Math.min(X.periods.length - 1, I + d))]; draw(); };
const bar = (l, v, max, on, none = X.price ? '不足' : '缺') => `<div class="hb ${on ? 'on' : ''}"><span>${l}</span><i ${v == null ? 'class="hat"' : `style="width:${v / max * 100}%"`}></i><b>${v == null ? none : f(v)}</b></div>`;
const top0 = a => Math.max(...nums(a), 0) || 1;
// 分區資料實際涵蓋的期別（台北早期只有全市值）。
const covered = () => X.periods.filter((_, i) => X.list.some(a => val(a, i) != null));

// ---------- 總覽各區塊 ----------
const title = (...p) => { $('h1').innerHTML = p.filter(Boolean).map(x => `<span>${x}</span>`).join(''); };
function head() {
  const a = S.area || X.all, v = val(a), p = X.periods[I], c = chg(a), ok = c != null && !isNaN(c), t = [];
  const from = covered()[0], cityOnly = from ? `這一期只有全市數字，行政區數字從 ${ym(from)}開始。` : '目前只有全市數字，還沒有行政區數字。';
  if (X.none) {
    title(a, `${X.short}資料不足`);
    $('why').textContent = `${X.all}${NOTE_NONE[X.k] || '沒有找到這項公開統計'}，所以這裡先不列數字。操作方式和其他縣市相同，有資料就會補上。`;
    return;
  }
  if (v == null && X.rent) {
    title(`${a} ${ym(p)}`, '樣本不足');
    $('why').textContent = `${lack(a)}。不到 ${FEW} 件不列中位數，避免一兩筆租約左右結果。`;
    return;
  }
  if (v == null && X.price) {
    title(`${a} ${ym(p)}`, `${KIND[S.kind]}成交太少`);
    $('why').textContent = `可計價的成交只有 ${X.n(a, I)} 件。不到 ${FEW} 件不列中位數，避免一兩筆交易左右結果。`;
    return;
  }
  if (v == null) {
    title(`${a} ${ym(p)}`, '沒有資料');
    $('why').textContent = S.area && val(X.all) != null ? from ? cityOnly : `${X.all}的行政區資料不足，目前只有全市數字。` : '這一期缺資料，不推估也不補零，其他期別不受影響。';
    return;
  }
  title(`${a} ${ym(p)}`, `${X.short} ${f(v)}${X.pts ? '' : ' '}${X.unit}${ok ? '，' : ''}`, ok ? X.vs + say(c) : '');
  if (X.long) {
    const same = nums(X.periods.map((q, i) => mo(q) === mo(p) ? val(a, i) : null));
    if (same.length > 2 && same.filter(x => x === v).length === 1) for (const [w, m] of [[X.price ? '低' : '少', Math.min(...same)], [X.price ? '高' : '多', Math.max(...same)]])
      if (v === m) t.push(`這是${X.wide && S.wide && !partial() ? ' ' + ym(X.first) + '以來' : X.wide ? '近 5 年' : '有資料'}的 ${same.length} 個${isQ(p) ? '' : ' '}${span(p)}裡最${w}的一次。`);
  }
  if (X.few && !S.area && cancelShare() != null) t.push(`占同季預售屋買賣申報 ${f(L.presale_filings.values[X.all][L.presale_filings.periods.indexOf(p)])} 件的 ${cancelShare().toFixed(1)}%。`);
  if (X.rent) t.push(...rentWhy(a));
  else if (X.price) t.push(`依 ${f(X.n(a, I))} 件成交計算。`);
  if (S.area && X.rent) {} else if (S.area && X.price) { if (val(X.all)) t.push(`${X.all}是 ${f(val(X.all))} ${X.unit}。`); }
  else if (S.area) { if (val(X.all)) t.push(`占全市 ${(v / val(X.all) * 100).toFixed(1)}%。`); }
  else {
    const d = diffs(), n = d.filter(x => x[1] > 0).length, q = d.filter(x => x[1] < 0).length;
    t.push(Y ? hasAreas(Y[0].k) ? `每月只有全市數字，各區是 ${ym(Y[0].periods[Y[1]])}${isYear(Y[0].periods[0]) ? '全年' : ''}。` : '各行政區的移轉棟數資料不足，目前只有全市數字。' : d.length ? `${d.length} 區${X.price ? '可比較' : ''}，${n} 區${X.vs}${X.price ? '高' : '增加'}，${q} 區${X.price ? '低' : '減少'}${d.length - n - q ? `，${d.length - n - q} 區持平` : ''}。`
      : X.list.every(x => val(x) == null) ? cityOnly : `沒有可${X.vs.replace('比', '比的')}資料，所以不計算變化。`);
  }
  $('why').textContent = t.join('');
}
function timeline() {
  const s = $('tl'), W = Math.max(s.getBoundingClientRect().width, 280), H = 148, P = X.periods, a = S.area || X.all, v = P.map((_, i) => val(a, i));
  const up = 20, dn = 24, lf = 54, max = top0(v), st = (W - lf) / P.length, y = n => H - dn - (H - up - dn) * n / max, gap = Math.min(st * .22, 14), dense = P.length > 30 || isQ(P[0]), fine = st < 4;
  const every = Math.ceil(38 / (isYear(P[0]) ? st : st * (isQ(P[0]) ? 4 : 12))); // 年份標籤放不下時隔年標
  let h = HATCH;
  for (const q of [0, .5, 1]) h += `<line x1="${lf}" x2="${W}" y1="${y(max * q)}" y2="${y(max * q)}" stroke="var(--line)"/><text x="${lf - 6}" y="${y(max * q) + 4}" text-anchor="end">${max < 5 ? (max * q).toFixed(1) : f(Math.round(max * q))}</text>`;
  P.forEach((p, i) => {
    const x = lf + i * st, same = !X.long || fine || i === I || mo(p) === mo(P[I]);
    h += v[i] == null ? `<rect x="${x + gap / 2}" y="${up}" width="${st - gap}" height="${H - up - dn}" fill="url(#hatch)" opacity=".6"/>`
      : `<rect x="${x + gap / 2}" y="${y(v[i])}" width="${st - gap}" height="${Math.max(H - dn - y(v[i]), v[i] ? 1 : 0)}" rx="${Math.min(3, st / 5)}" fill="${i === I ? 'var(--on)' : 'var(--bar)'}" opacity="${same ? 1 : .55}"/>`;
    if (isYear(p) ? (P.length - 1 - i) % every === 0 : dense ? mo(p) === 1 && +p.slice(0, 4) % every === 0 && x < W - 30 : W / P.length > 34 || i % 3 === 0) h += `<text x="${dense ? x : x + st / 2}" y="${H - 6}" ${dense ? '' : 'text-anchor="middle"'}>${dense ? p.slice(0, 4) : isYear(p) ? p : mo(p) + ' 月'}</text>`;
  });
  if (fine) { const w = 3, x = lf + (I + .5) * st - w / 2; h += `<rect x="${x}" y="${v[I] == null ? up : y(v[I])}" width="${w}" height="${H - dn - (v[I] == null ? up : y(v[I]))}" fill="var(--on)"/>`; }
  if (v[I] != null) h += `<text x="${Math.max(lf + 20, Math.min(W - 22, lf + (I + .5) * st))}" y="${y(v[I]) - 6}" text-anchor="middle" style="fill:var(--ink);font-weight:700">${f(v[I])}</text>`;
  s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.innerHTML = h;
  const at = e => Math.max(0, Math.min(P.length - 1, Math.floor((e.clientX - s.getBoundingClientRect().left - lf) / st)));
  s.onpointermove = e => { const i = at(e); tip(e, `${ym(P[i])}<br>${a} ${v[i] == null ? X.n ? lack(a, i) : '缺資料' : f(v[i]) + ' ' + X.unit}`); };
  s.onpointerleave = () => tip();
  s.onclick = e => go(at(e) - I);
  $('range').hidden = !X.wide;
  if (X.wide) seg('range', [[0, '近 5 年'], [1, older === 'busy' ? '讀取中…' : `${X.first.slice(0, 4)} 年起`]], +S.wide, k => { S.wide = !!+k; if (older === 'failed') older = ''; if (partial()) loadAll(); draw(); });
  s.onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: -12, ArrowUp: 12 }[e.key]; if (d) { e.preventDefault(); go(d); } };
  for (const [k, x] of [['min', 0], ['max', P.length - 1], ['now', I], ['text', ym(P[I]) + ' ' + (v[I] == null ? '缺資料' : f(v[I]) + ' ' + X.unit)]]) s.setAttribute('aria-value' + k, x);
  $('now').textContent = ym(P[I]); $('prev').disabled = I === 0; $('next').disabled = I === P.length - 1;
  $('tlh').textContent = `${a}，${X.name}（${X.unit}）`;
  $('tln').textContent = (older === 'failed' && X.home && !X.rent ? '較早的資料暫時讀不到，請稍後再試。' : '') + '點任一期，整頁跟著換。' + (X.long && !fine && P.length > 12 ? `較深的柱子是各年的${isQ(P[I]) ? '' : ' '}${span(P[I])}。` : '') + (v.includes(null) ? X.price ? `斜線是${X.rent ? '樣本' : '成交'}不到 ${FEW} 件的${X.rent ? '季' : '月份'}。` : '斜線是缺資料的期別。' : '') + (X.rent ? X.pts ? `最近一期是 ${ym(P.at(-1))}，要等該季的買賣登記到齊才計算。` : rolling() ? `每一期都合併當季和前三季，所以第一期是 ${ym(P[0])}。` : `資料從 ${ym(P[0])}開始，更早的檔案分不出整戶和社會住宅。` : X.home ? `最近一期是 ${ym(P.at(-1))}，因為成交要等登記後才公布，更近的月份還不完整。` : '');
}
const map = () => districts(drawMap), heat = () => districts(drawHeat);
function drawMap() {
  const s = $('map'), box = S.zoom ? BOX[CITY[S.city]] : [0, 0, 640, 600], k = box[2] / (s.getBoundingClientRect().width || 600);
  const own = geo.filter(g => g.c === S.city), sel = own.find(g => g.n === S.area), fs = 13 * k, put = [];
  s.setAttribute('viewBox', box.join(' '));
  let h = HATCH + geo.filter(g => g.c !== S.city).map(g => `<path class="o" d="${g.p}" data-o="${g.c}"/>`).join('')
    + own.map(g => `<path d="${g.p}" data-a="${g.n}" fill="${fill(g.n)}" tabindex="0" role="button" aria-label="${g.n} ${val(g.n) == null ? lack(g.n) : f(val(g.n)) + ' ' + X.unit}"/>`).join('')
    + (sel ? `<path class="s" d="${sel.p}" style="fill:none;pointer-events:none"/>` : '');
  // 標籤依序放，會重疊或超出畫面的就不放（仍可點選查看）。
  const label = (t, x, y, css = '') => {
    const w = t.length * fs + 4 * k, q = [x - w / 2, y - fs, x + w / 2, y + fs * .3];
    if (q[0] < box[0] || q[2] > box[0] + box[2] || q[1] < box[1] || q[3] > box[1] + box[3] || put.some(p => p[0] < q[2] && p[2] > q[0] && p[1] < q[3] && p[3] > q[1])) return;
    put.push(q); h += `<text x="${x}" y="${y}" style="font-size:${fs}px;stroke-width:${3 * k}px;${css}">${t}</text>`;
  };
  if (sel) label(sel.n, sel.x[0], sel.x[1] + fs * .35, 'font-weight:700');
  const near = (n, first) => SPOTS[n] && CITY[S.city] !== n && (n === '台北市') === first && label(n, SPOTS[n][0], SPOTS[n][1] + (first ? fs * .35 : 0), 'fill:var(--mute)');
  CITY.forEach(n => near(n, true));
  [...own].sort((a, b) => (val(b.n) || 0) - (val(a.n) || 0)).forEach(g => { if (g !== sel) label(short(g.n), g.x[0], g.x[1] + fs * .35); });
  CITY.forEach(n => near(n, false));
  s.innerHTML = h;
  s.onpointermove = e => districts(() => { const { a, o } = e.target.dataset; tip(e, a ? `<b>${a}</b><br>${val(a) == null ? lack(a) : f(val(a)) + ' ' + X.unit + '<br>' + X.vs + ' ' + change(a)}` : o ? CITY[o] + (X.home || ['nt', 'ann', 'mon'].includes(X.k) ? '，請切換城市查看' : '統計口徑不同，請切換城市查看') : ''); });
  s.onpointerleave = () => tip();
  s.onclick = e => { if (e.target.dataset.a) pick(e.target.dataset.a); };
  s.onkeydown = e => { const a = e.target.dataset.a; if (a && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(a); s.querySelector(`[data-a="${a}"]`).focus(); } };
  $('zoom').textContent = S.zoom ? '看全圖' : '放大市區'; $('zoom').onclick = () => { S.zoom = 1 - S.zoom; map(); };
  $('maph').textContent = (Y ? ym(X.periods[I]) + '各區' : '各區') + X.name + (X.list.some(a => val(a) != null) ? '' : '：資料不足'); $('mode').hidden = !!X.few;
  if (X.home) seg('mode', [['qty', X.pts ? '投報率' : X.rent ? '租金' : X.price ? '價格' : '件數'], ['yoy', X.vs]], S.level, m => { S.level = m; draw(); });
  else if (!X.few) seg('mode', [['yoy', X.vs], ['qty', X.k === 'amt' ? '金額' : X.unit + '數']], S.mode, m => { S.mode = m; draw(); });
  const c = X.cuts;
  $('key').innerHTML = byChange() ? changeKey(X.pts) + (X.min ? `<span><i class="dot"></i>基期不到 ${X.min}</span>` : '')
    : [X.few ? '0' : `不到 ${f(c[0])}`, ...c.slice(1).map((b, i) => `${f(c[i])} 到 ${f(X.few ? b - 1 : b)}`), `${f(c[3])} 以上`].map((t, i) => swatch(`var(--s${i})`, t)).join('') + `<span>${X.unit}</span><span><i class="hat"></i>${X.price ? `${X.rent ? '樣本' : '成交'}不到 ${FEW} 件` : '沒有資料'}</span>`;
  $('apart').textContent = X.none ? `${X.all}${NOTE_NONE[X.k] || '沒有找到這項公開統計'}。` : CITY[S.city] !== '台北市' && !isNT() && APART(X.k) ? APART(X.k) : X.rent ? rentNote() : X.home ? {
    hu: '一般住宅的實價登錄成交，依交易月計算。單價已扣掉車位的價格和面積，車位沒有分開登記的成交不算進單價。',
    ht: '一般住宅的實價登錄成交，依交易月計算。總價含車位，會受坪數影響，比較房價請看單價。',
    hn: '一般住宅的實價登錄成交，依交易月計算。不含親友等特殊交易，也不含預售屋完工後的交屋登記，所以和移轉棟數不能相加或直接比較。',
  }[X.k] + ({ new: '新成屋是完工不滿 2 年就成交的房子。', existing: '中古屋是完工滿 2 年的房子。', presale: '預售屋不含已全部解約的合約。' }[S.kind]) : { nt: '買賣移轉登記棟數，含非住宅與新屋交屋。台北的「每月移轉」是同一種統計，可以比全市；台北各區只有全年數字，所以地圖只替目前選的城市上色。', mon: '每月移轉沒有分區資料。', ann: `${Y ? '每月移轉沒有分區資料，所以地圖用全年數字，點一區看它的歷年變化。' : ''}買賣移轉登記棟數，含非住宅與新屋交屋，和新北是同一種統計。它跟新聞稿的交易件數是兩種統計，不能接成同一條線。`, can: '買方和建商終止預售屋契約、向地政局申報的件數，算在申報的那一季，不是簽約的那一季。各區一季只有幾件，看長期比看單季可靠。新北市沒有公布同樣的統計。' }[X.k] || '這是臺北市地政局新聞稿的實價登錄交易件數與總額。件數比移轉登記棟數少很多，是兩種統計，不能互相比較；要看長期或和新北比，請看「每月移轉」。';
}
function movers() {
  const d = diffs(); if (!d.length) return '';
  const col = (t, l) => `<div><h3>${X.vs}${t}</h3>${l.slice(0, 4).map(([n, x]) => `<p><button data-a="${n}">${n}</button><b class="${cl(x)}">${x > 0 ? '+' : '−'}${f(Math.abs(x))}</b></p>`).join('') || '<p class="mute">沒有</p>'}</div>`;
  return `<div class="mv">${col(X.pts ? '升最多' : X.price ? '漲最多' : '增加最多', d.filter(x => x[1] > 0))}${col(X.pts ? '降最多' : X.price ? '跌最多' : '減少最多', d.filter(x => x[1] < 0).reverse())}</div><p class="mute">${X.price ? `單位：${X.pts ? '百分點' : '%'}。只列兩期都有 ${X.enough || FEW} 件以上${X.rent ? '樣本' : '成交'}的區。` : '單位：' + X.unit}</p>`;
}
// 解約件數占同季預售屋買賣申報件數；兩者的簽約時間不同，只看相對多寡。
function cancelShare(i = I) {
  const d = L.presale_filings, n = d?.values[X.all]?.[d.periods.indexOf(X.periods[i])], v = val(X.all, i);
  return n && v != null ? v / n * 100 : null;
}
// 件數很少的指標比增減件數，不比百分比。
const delta = a => val(a) == null || val(a, I - X.back) == null ? null : val(a) - val(a, I - X.back);
const last4 = (a, i = I) => { const v = [0, 1, 2, 3].map(j => val(a, i - j)); return v.includes(null) ? null : v.reduce((x, y) => x + y, 0); };
function side() {
  const hm = (...q) => windowed(home(...q)), a = S.area || X.all, v = val(a), P = X.periods, whole = val(X.all), d = diffs();
  const rank = S.area && v != null ? X.list.filter(x => val(x) > v).length + 1 : 0;
  const place = S.area ? ['全市排名與占比', rank && whole ? `第 ${rank}，占 ${(v / whole * 100).toFixed(1)}%` : '—'] : [X.vs + (X.price ? '高的區' : '增加的區'), d.length ? `${d.filter(x => x[1] > 0).length} / ${X.list.length} 區` : '—'];
  const facts = [[X.vs, pc(chg(a)), cl(chg(a))]];
  let h = `<div class="bar"><h2>${a}</h2>${S.area ? '<button id="back">回全市</button>' : ''}</div><div class="big">${v == null ? X.price ? '樣本不足' : '缺資料' : f(v) + `<small>${X.unit}</small>`}</div>`, more = '';
  if (X.rent) {
    const [fs, html] = rentSide(a); facts.splice(0, 1, ...fs); more = html;
  } else if (X.price) {
    const u = hm('hu'), t = hm('ht'), hi = P.map((p, i) => [val(a, i), p]).filter(r => r[0] != null).sort((x, y) => y[0] - x[0])[0], avg = H.areas[a]?.[S.kind]?.m[I + X.off], show = (m, d) => m.get(a, I) == null ? '樣本不足' : f(m.get(a, I)) + d;
    const off = hi && v != null ? rate(hi[0], v, 0) : null, m3 = [0, 1, 2].map(j => val(a, I - j)), y3 = [12, 13, 14].map(j => val(a, I - j)), q = [...m3, ...y3].includes(null) ? null : rate(mean(y3), mean(m3), 0);
    facts.push(['近 3 個月平均比去年同期', q == null ? '期間有缺，不計算' : pc(q), cl(q)], X.k === 'hu' ? ['單價平均數', v == null || avg == null ? '樣本不足' : f(avg) + ' 萬元/坪'] : ['單價中位數', show(u, ' 萬元/坪')],
      X.k === 'hu' ? ['總價中位數（含車位）', show(t, ' 萬元')] : place, ['成交件數', f(hm('hn').get(a, I)) + ' 件'], ['這段期間最高', hi ? `${f(hi[0])}，${ym(hi[1])}` : '—'], ['和最高時相比', off == null ? '—' : pc(off), cl(off)]);
    if (X.k === 'ht' && S.area) facts.splice(3, 1);
    const at = (m, k) => { const q = home(m, k); return q.get(a, q.periods.indexOf(P[I])); };
    more = `<h3>${mo(P[I])} 月三種房屋的${HOME[X.k].name}</h3>` + (() => { const r = Object.keys(KIND).map(k => [k, at(X.k, k)]); return r.map(([k, x]) => bar(KIND[k], x, top0(r.map(y => y[1])), k === S.kind, P[I] < H.first?.[k] ? '無資料' : undefined)).join(''); })();
    const same = P.map((p, i) => [p, val(a, i), i]).filter(([p]) => mo(p) === mo(P[I]));
    if (same.length > 1) more += `<h3 style="margin-top:18px">歷年 ${mo(P[I])} 月</h3>` + same.map(([p, x, i]) => bar(p.slice(0, 4) + ' 年', x, top0(same.map(r => r[1])), i === I)).join('');
    if (!S.area) more += movers();
  } else if (X.long) {
    const m = chg(a, 1), w = P.slice(Math.max(0, I - 11), I + 1).map((_, j) => val(a, Math.max(0, I - 11) + j));
    facts.push(['比上月', pc(m), cl(m)], ['近 12 個月平均', w.length === 12 && !w.includes(null) ? f(Math.round(mean(w))) + ' ' + X.unit : '期間有缺，不計算'], place);
    const same = P.map((p, i) => [p, val(a, i), i]).filter(([p]) => mo(p) === mo(P[I]));
    if (same.length > 1) more = `<h3>歷年 ${mo(P[I])} 月</h3><p class="mute">同月相比，才不會被過年和交屋旺季誤導。</p>` + same.map(([p, x, i]) => bar(p.slice(0, 4) + ' 年', x, top0(same.map(r => r[1])), i === I)).join('');
    if (X.k === 'mon') {
      const y = [0, 12].map(b => { const v = Array.from({ length: 12 }, (_, j) => val(a, I - b - j)); return v.includes(null) ? null : v.reduce((p, q) => p + q, 0); }), c = rate(y[1], y[0], X.min);
      facts.splice(-2, 2, ['近 12 個月合計', y[0] == null ? '期間有缺，不計算' : f(y[0]) + ' 棟'], ['合計比前一年', pc(c), cl(c)]);
    }
    if (!S.area) more += districts(() => { const t = movers(); return Y && t ? `<h3 style="margin-top:18px">${ym(X.periods[I])}各區${isYear(X.periods[I]) ? '全年' : ''}移轉</h3>` + t : t; });
  } else if (X.k === 'can') {
    const s = cancelShare(), y = last4(a), was = last4(a, I - 4), c = rate(was, y, X.min);
    if (!S.area) facts.push(['占同季預售申報', s == null ? '沒有申報數' : s.toFixed(1) + '%']);
    facts.push(['近 4 季合計', y == null ? '期間有缺，不計算' : f(y) + ' 件'], ['近 4 季比前 4 季', pc(c), cl(c)]);
    const l = S.area ? P.map((q, i) => [qtr(q), val(a, i), i === I]).filter(r => r[1] != null) : X.list.map(x => [x, last4(x), false]).filter(r => r[1] != null).sort((x, z) => z[1] - x[1]);
    more = l.length ? `<h3>${S.area ? '各季件數' : '各區近 4 季合計'}</h3>` + l.map(([n, x, on]) => bar(n, x, top0(l.map(r => r[1])), on)).join('') : '<p class="mute">行政區資料不滿 4 季，還不能合計。</p>';
  } else if (X.k === 'ann') {
    facts.push(place);
    const l = X.list.map(x => [x, val(x)]).sort((x, y) => (y[1] ?? -1) - (x[1] ?? -1));
    more = l.map(([n, x]) => bar(n, x, top0(l.map(r => r[1])), n === S.area)).join('');
  } else {
    const p = P[I], look = k => { const m = metric(k); return m ? m.get(a, m.periods.indexOf(p)) : null; }, tx = look('tx'), am = look('amt');
    facts.push(X.k === 'tx' ? ['交易總額', am == null ? '—' : f(am) + ' 億元'] : ['交易件數', tx == null ? '—' : f(tx) + ' 件'], ['平均每件總額', tx && am != null ? f(Math.round(am / tx * 1e4)) + ' 萬元' : '—'], place);
    const n = Math.max(0, P.length - 6), l = P.slice(n).map((q, j) => [q, val(a, n + j), n + j]);
    more = (S.area ? '<h3>最近幾個月</h3>' + l.map(([q, x, i]) => bar(mo(q) + ' 月', x, top0(l.map(r => r[1])), i === I)).join('') : movers()) + '<p class="mute" style="margin-top:12px">平均每件總額是總額除以件數，會受大坪數或高價案影響，不等於單價。</p>';
  }
  $('side').innerHTML = h + '<div class="facts">' + facts.map(([t, x, c]) => `<div><span>${t}</span><b class="${c || ''}">${x}</b></div>`).join('') + '</div>' + more;
  if (S.area) $('back').onclick = () => pick(S.area);
  $('side').querySelectorAll('.mv button').forEach(b => { b.onclick = () => pick(b.dataset.a); });
  $('side').querySelectorAll('.rk').forEach(b => { b.onclick = () => { const k = b.dataset.rk; pickRentKind(k === X.rk ? 'all' : k); $('side').querySelector(`[data-rk="${k}"]`)?.focus({ preventScroll: true }); }; });
}
function drawHeat() {
  const strip = X.long && X.k !== 'mon' && X.periods.length > 2, P = X.periods, n = P.length, V = a => P.map((_, i) => val(a, i));
  const hit = X.list.filter(a => a.includes(S.find)), rows = strip ? hit.filter(a => X.price ? nums(V(a)).length >= P.length / 2 : mean(V(a)) >= 10) : hit, low = hit.filter(a => !rows.includes(a));
  const K = a => { const c = X.few ? delta(a) : chg(a); return c == null || isNaN(c) ? -Infinity : c; };
  rows.sort((a, b) => S.sort === 'n' ? a.localeCompare(b, 'zh-TW') : S.sort === 'd' ? (K(b) > K(a) ? 1 : K(b) < K(a) ? -1 : 0) : (val(b) ?? -1) - (val(a) ?? -1));
  $('heath').textContent = strip ? `各區${n === 60 ? '五年' : X.wide ? ` ${P[0].slice(0, 4)} 年起` : isQ(P[0]) ? ` ${n} 季` : ` ${n} 個月`}熱度` : `${ym(P[I])}各區比較`;
  $('heatn').textContent = strip && X.price ? `顏色是${X.rent ? rolling() ? '每一期' : '每一季' : '每個月'}和該區自己期間平均的差距，藍色較低，橘色較高。點一列看該區。` : strip ? '顏色是每個月和該區自己期間平均的差距，大區小區都看得出冷熱。點一列看該區。' : X.list.every(a => val(a) == null) ? '這一期只有全市數字，沒有各區資料。' : (Y ? '每月移轉沒有分區資料，這裡是全年棟數。' : '') + '點一列看該區。';
  const max = top0(rows.map(a => val(a))), box = $('heat'), money = box.classList.toggle('money', X.k === 'rt'), every = Math.ceil(36 / ((box.clientWidth - (innerWidth <= 560 ? money ? 205 : 190 : 330)) / n * (isQ(P[0]) ? 4 : 12)));
  let h = strip && rows.length ? `<div class="r h"><span></span><div class="yr">${P.map((p, i) => mo(p) === 1 && +p.slice(0, 4) % every === 0 ? `<span style="left:${i / n * 100}%">${p.slice(0, 4)}</span>` : '').join('')}</div><span>${X.rent ? rolling() ? '本期' : '本季' : '本月'}</span><span>比去年</span></div>` : '';
  h += rows.map(a => {
    const l = V(a), m = mean(l), v = val(a), c = X.few ? delta(a) : chg(a);
    const cells = strip ? l.map((x, i) => x == null ? `<rect x="${i + .05}" width=".9" height="1" fill="var(--none)"/><path d="M${i + .1} .95L${i + .9} .05" stroke="var(--mute)" stroke-width="1" vector-effect="non-scaling-stroke"/>` : `<rect x="${i + .05}" width=".9" height="1" fill="${tint((x - m) / m * 100)}"/>`).join('')
      : `<rect y=".15" height=".7" width="${v == null ? n : v / max * n}" fill="var(--${v == null ? 'none' : 'on'})"/>`;
    return `<button class="r ${a === S.area ? 'on' : ''}" data-a="${a}"><span>${a}</span><svg viewBox="0 0 ${n} 1" preserveAspectRatio="none">${cells}</svg><span>${f(v)}</span><span class="${cl(c)}">${c == null || isNaN(c) ? '—' : X.few ? (c > 0 ? '+' : c < 0 ? '−' : '') + Math.abs(c) : pc(c).replace(' 個百分點', '')}</span></button>`;
  }).join('') || (low.length ? '' : '<p class="note">沒有符合的行政區</p>');
  const first = () => box.querySelector('.r[data-a] svg');
  box.innerHTML = h + (strip && rows.length ? '<div class="cur" id="cur"></div>' : '');
  if (strip && rows.length) { const g = first().getBoundingClientRect(), b = box.getBoundingClientRect(); $('cur').style.cssText = `left:${g.left - b.left + g.width * I / n - 2}px;width:${g.width / n + 4}px`; }
  box.onpointermove = e => {
    const r = strip && e.target.closest('.r[data-a]'); if (!r) return tip();
    const g = r.querySelector('svg').getBoundingClientRect(), i = Math.floor((e.clientX - g.left) / g.width * n), a = r.dataset.a; if (i < 0 || i >= n) return tip();
    tip(e, `<b>${a}</b> ${ym(P[i])}<br>${val(a, i) == null ? X.n ? lack(a, i) : '缺資料' : f(val(a, i)) + ' ' + X.unit}<br>期間平均 ${f(X.pts ? +mean(V(a)).toFixed(2) : Math.round(mean(V(a))))} ${X.unit}`);
  };
  box.onpointerleave = () => tip();
  box.onclick = e => {
    const a = e.target.closest('.r[data-a]')?.dataset.a; if (!a) return;
    pick(a); box.querySelector(`[data-a="${a}"]`).focus({ preventScroll: true });
    if (S.area && innerWidth <= 860) $('side').scrollIntoView({ block: 'start' });
  };
  $('hkey').innerHTML = strip && rows.length ? changeKey() : '';
  $('small').textContent = X.none || X.list.every(a => val(a) == null) && !X.price ? `${X.all}各行政區的${X.name}：資料不足。` : !strip ? `右欄${X.vs}${X.few ? '增減的' + X.unit + '數' : ''}。` : low.length && X.price ? `另有 ${low.length} 區超過一半的${X.rent ? '季樣本' : '月份成交'}不到 ${FEW} 件，不畫熱度：${low.join('、')}。` : low.length ? `另有 ${low.length} 區每月平均不到 10 ${X.unit}，不畫熱度，避免一兩棟看起來像大漲大跌。本月：${low.map(a => a + ' ' + f(val(a))).join('、')}。` : '';
  $('export').onclick = () => districts(() => {
    const q = [...rows, ...low, ...(X.home ? [X.all] : [])], head = X.home ? `${X.name}（${X.unit}）` : `行政區（${X.unit}）`, csv = [[head, ...P], ...q.flatMap(a => [[a, ...V(a).map(x => x ?? '')], ...(X.rk ? [['lo', '25%'], ['hi', '75%']].map(([k, t]) => [`${a}，${t}`, ...P.map(p => kindCell(a, X.rk, p)[k] ?? '')]) : [])])].map(r => r.join(',')).join('\r\n'), a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = (X.rent ? `${FILE[CITY[S.city]]}-${{ ru: 'rent-per-ping', rt: 'monthly-rent', ry: 'gross-yield' }[X.k]}${X.rk ? '-' + X.rk : ''}` : X.home ? `${FILE[CITY[S.city]]}-${S.kind}-${{ hu: 'unit-price', ht: 'total-price', hn: 'deals' }[X.k]}` : FILE[CITY[S.city]] + { nt: '-transfers', mon: '-transfers-monthly', tx: '-transactions', amt: '-amount', ann: '-transfers-annual', can: '-presale-cancellations' }[X.k]) + '-' + P[0].replace('-', '') + '-' + P[n - 1].replace('-', '') + '.csv';
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}
function index() {
  const s = $('tpx'), d = L.housing_price_index; s.onpointermove = s.onpointerleave = null;
  if (X.rent && rentSocial(s)) { s.hidden = false; return; }
  s.hidden = isNT() || X.home || !d && CITY[S.city] === '台北市'; if (s.hidden) return;
  if (CITY[S.city] !== '台北市') { s.innerHTML = `<h2>住宅價格指數</h2>${LACK(`${CITY[S.city]}沒有同樣的每月分類指數（大樓、公寓、小宅）。`)}<p class="mute"><a href="#index">到「價格指數」看${CITY[S.city]}目前有的指數</a></p>`; return; }
  const from = Math.max(0, d.periods.length - SHORT), P = d.periods.slice(from), n = P.length - 1; // 完整歷史在價格指數頁
  s.innerHTML = `<h2>住宅價格指數</h2><p class="mute">台北市，${ym(P[0])}到 ${ym(P[n])}。單位是點，各類別的線各自縮放，只看走勢。</p><div class="scroll"><table><thead><tr><th>類別</th><th>走勢</th><th>${mo(P[n])} 月</th><th>比上月</th></tr></thead><tbody>${['全市', '大樓', '公寓', '小宅'].filter(k => d.values[k]).map(k => {
    const v = d.values[k].slice(from), lo = Math.min(...nums(v)), hi = Math.max(...nums(v)), c = rate(v[n - 1], v[n], 0); let pen = 'M', path = '';
    v.forEach((x, i) => { if (x == null) { pen = 'M'; return; } path += `${pen}${4 + i / (n || 1) * 102} ${26 - (x - lo) / (hi - lo || 1) * 22}`; pen = 'L'; });
    return `<tr><td>${k}</td><td><svg class="sp" style="margin-left:auto" viewBox="0 0 110 30" role="img" aria-label="${v.map(f).join('、')}"><path d="${path}" fill="none" stroke="var(--on)" stroke-width="2"/></svg></td><td>${v[n] == null ? '—' : v[n].toFixed(2)}</td><td class="${cl(c)}">${pc(c)}</td></tr>`;
  }).join('')}</tbody></table></div><p class="mute">${source(1)}　<a href="#index">兩市與各區的完整歷史</a></p>`;
}

// ---------- 房貸與資金、資料查核 ----------
const table = (heads, rows) => '<div class="scroll"><table><thead><tr>' + heads.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map(v => '<td>' + v + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
const source = i => { const [org, date, name, url] = data.sources[i]; return `<a target="_blank" rel="noopener" href="${url}">${org} ↗</a>　${date} · ${name}`; };
const group = (name, html) => `<article class="block"><h2>${name}</h2>${html}</article>`;
const gap = i => `<div class="line"><b>${data.gaps[i][0]}</b>　<span class="tag wait">未接入</span><p>${U && data.gaps[i][0] === '新屋供給' ? (L.presale_cancellations ? (CITY.includes('新北市') ? '新北預售解約、預售銷售率' : '預售解約、預售銷售率') : '預售解約及銷售率') + '、首次銷售去化月數' + (T ? '' : '、繼承移轉') : M && data.gaps[i][0] === '家庭財務' ? (EARN ? '薪資明細' : '所得與薪資明細') + '、信貸與股票融資' : data.gaps[i][1]}</p></div>`;
function credit() {
  return (M ? loanPage() : group('新承做房貸　' + qtr(data.periods.loans), table(['地區', '加權核貸成數', '平均利率'], data.loans.map(([n, a, b]) => [n, a + '%', b + '%'])) + '<p>全市新承做房貸，未分第二戶。這是政策調整前的歷史資料。</p><small>' + source(2) + '</small>'))
    + group('政策生效日　2026/12/18', table(['項目', '原規定', '新規定'], [['重貼現率', '2%', '2.125%'], ['一般第二戶上限', '7 成', '取消上限'], ['第三戶以上、餘屋上限', '3 成', '4 成'], ['台北高價住宅門檻', '7,000 萬', '8,000 萬'], ['新北高價住宅門檻', '6,000 萬', '7,000 萬'], ...(CITIES.some(c => LUXURY.at[c] === 5000) ? [['其他縣市高價住宅門檻', '4,000 萬', '5,000 萬']] : [])]) + '<p>第二戶仍無寬限期，實際成數由銀行審核。尚無完整政策後月份可供比較。</p><small>' + source(3) + '</small>')
    + group(M ? '其他授信與財務資料' : '授信與負擔能力', [1, 2, 3, 6].map(gap).join(''));
}
function quality() {
  const rows = data.districts, NT = data.totals.ntpc, sum = i => rows.reduce((s, r) => s + r[i], 0), td = data.taipeiDistricts;
  const ok = new Set(rows.map(r => r[0])).size === 29 && rows.length === 29 && NT.every((v, i) => sum(i + 1) === v);
  const cover = CITY.flatMap((n, c) => Object.keys(SPEC).filter(k => n === '新北市' ? k === 'nt' : k !== 'nt' || hasM('nt', c)).map(k => metric(k, c))).map(m => {
    if (m.none) return [m.all + m.name, '資料不足', '—', '—'];
    const miss = m.periods.filter((_, i) => m.get(m.all, i) == null), part = m.periods.filter((_, i) => m.list.every(a => m.get(a, i) != null));
    return [m.all + (m.k === 'nt' && m.all !== '新北市' ? '各區每月' : '') + m.name, ym(m.periods[0]) + '到 ' + ym(m.periods.at(-1)), miss.map(ym).join('、') || '無', part.length ? `${part.length} 期` : '無'];
  });
  const has = H ? group('實價登錄房價', `<div class="line"><b>雙北 41 區預售屋、新成屋、中古屋</b>　<span class="tag">已接入</span><p>${ym(H.first?.existing || H.periods[0])}到 ${ym(H.periods.at(-1))}，依交易月計算。${H.first?.new > H.first?.existing ? `新成屋從 ${ym(H.first.new)}開始，更早的登記分不出預售屋交屋。` : ''}${H.first?.presale > H.first?.existing ? `預售屋從 ${ym(H.first.presale)}開始，更早只有代銷業者申報，不完整。` : ''}只算一般住宅，排除親友等特殊交易。單價已拆車位，總價含車位。成交不到 ${FEW} 件不列價格。最近 6 個月會隨補登記的案件修訂。</p><small><a target="_blank" rel="noopener" href="https://plvr.land.moi.gov.tw/DownloadOpenData">內政部不動產成交案件實際資訊 ↗</a></small></div>`) : '';
  const sup = U ? group('住宅供給量', Object.values({ a: U.home_permit_floor && ['住宅建照與使照', `${ym(U.home_permit_floor.periods[0])}到 ${ym(U.home_permit_floor.periods.at(-1))}，每月，樓地板面積與件數。`, U.home_permit_floor], b: U.unsold_new_homes && ['待售新成屋', `${yq(U.unsold_new_homes.periods[0])}到${yq(U.unsold_new_homes.periods.at(-1))}，每半年公布兩季。`, U.unsold_new_homes], c: U.low_use_homes && ['低度使用住宅', `${yh(U.low_use_homes.periods[0])}到${yh(U.low_use_homes.periods.at(-1))}，每半年一次。`, U.low_use_homes] }).filter(Boolean).map(([n, t, d]) => `<div class="line"><b>${n}</b>　<span class="tag">已接入</span><p>${t}只有${CITIES.join('、')}的全市數字。</p><small><a target="_blank" rel="noopener" href="${d.source_url}">內政部統計處 ↗</a></small></div>`).join('') + (NC ? ncQuality() : '')) : '';
  return (CITY.includes('新北市') ? group('快照核對', `<div class="line"><span class="tag ${ok ? '' : 'wait'}">${ok ? '加總一致' : '核對異常'}</span>　新北市 29 區 · ${data.periods.ntpc.map((p, i) => mo(p) + ' 月 ' + f(NT[i]) + ' 棟').join('、')}</div><p>${data.origin === 'd1' ? '數據是 ' + data.date.replaceAll('-', '/') + ' 擷取的公開資料，並於頁面再核對區數與兩月加總。' : '目前顯示內建人工核對快照' + (origin === '內建快照' ? '' : '（' + origin + '）') + '。僅檢查本機快照的區數與兩月加總。'}</p>`) : '')
    + group('期別與缺漏', table(['指標', '期間', '缺全市值', '各區齊全'], cover) + '<p>缺漏期別在圖上以斜線表示，不補零也不推估。</p>')
    + group('公開資料來源', data.sources.map((_, i) => i < 2 && !CITY.includes('台北市') ? '' : '<div class="line">' + source(i) + '</div>').join('') + (NEWS.length ? `<div class="line"><b>${NEWS.join('、')}</b><p>內政部（實價登錄、移轉、戶政、社會經濟統計）、聯徵中心、財政部、主計總處的縣市檔案；桃園、台南、新竹市和基隆另有市府公開資料。各頁都有寫出處。標「推估」的是本站用公開資料算的。</p></div>` : ''))
    + (td && CITY.includes('台北市') ? group('已接入分區統計', `<div class="line"><b>台北市 12 區交易件數與總額</b>　<span class="tag">已接入</span><p>${td.periods.map(ym).join('、')}，取自臺北市地政局新聞稿附件，12 區加總與全市一致。</p></div>` + table(['行政區', ym(td.period) + ' 件數', '總額（億元）'], td.rows.map(([n, a, b]) => [n, f(a), b == null ? '—' : b.toFixed(2)]))) : '')
    + (L.presale_cancellations && CITY.includes('台北市') ? group('預售屋解約', `<div class="line"><b>台北市解約申報件數</b>　<span class="tag">已接入</span><p>${ym(L.presale_cancellations.periods[0])}到 ${ym(L.presale_cancellations.periods.at(-1))}，每季一次。行政區從 2025 年第 1 季開始，更早只有全市。</p><small><a target="_blank" rel="noopener" href="https://land.gov.taipei/News.aspx?n=0ABE9F8A3E5B75C2">臺北市政府地政局 預售建案資訊動態季報 ↗</a></small></div><div class="line"><b>新北市解約件數</b>　<span class="tag wait">未接入</span><p>新北市的季報沒有解約件數。${NEWS.length ? `${NEWS.join('、')}也沒有每季的解約統計。` : ''}內政部的實價登錄下載檔雖有解約欄，但檔案產生後才解約的多半沒有補上，數字會少很多，所以不採用。</p></div>`) : '')
    + has + (TYPES ? typeQuality() : '') + rentQuality() + (N ? idxQuality() + costQuality() + anQuality() : '') + sup + (W ? renewQuality() : '') + (T ? moveQuality() : '') + (FOLKS ? folkQuality() : '') + (EARN ? earnQuality() : '') + (BUY ? buyQuality() : '') + (G ? landQuality() : '') + (AG ? ageQuality() : '') + (M ? loanQuality() : '') + (LH ? laQuality() : '') + group('資料缺口', data.gaps.map((_, i) => i || !H ? gap(i) : '').join(''));
}

// ---------- 組頁 ----------
function draw() {
  tip(); sync();
  seg('city', CITY.map((n, i) => [i, n]), S.city, x => { S.city = +x; S.area = null; S.zoom = +!!ZOOMED[CITY[x]]; draw(); });
  $('topic').hidden = !H && !R; $('kind').hidden = !X.home || !!X.rent && !R.kindYears; $('kind').setAttribute('aria-label', X.rent ? '房型' : '房屋類型'); $('what').hidden = !X.home && isNT();
  if (H || R) seg('topic', [['deal', '交易量'], ...(H ? [['price', '房價']] : []), ...(R ? [['rent', '租金']] : [])], S.topic, x => { S.topic = x; draw(); });
  if (X.rent) { if (R.kindYears) seg('kind', Object.entries(KIND_TAB), S.rk, pickRentKind); seg('what', Object.entries(RENT).map(([k, r]) => [k, r.tab]), S.rent, x => { S.rent = x; if (x !== 'rt') S.rk = 'all'; draw(); }); }
  else if (X.home) { seg('kind', Object.entries(KIND), S.kind, x => { S.kind = x; draw(); }); seg('what', Object.entries(HOME).map(([k, h]) => [k, h.tab]), S.what, x => { S.what = x; draw(); }); }
  else if (!isNT()) seg('what', ['mon', ...(hasM('nt') ? ['nt'] : []), 'ann', 'tx', 'amt', 'can'].map(m => [m, SPEC[m].tab]), X.k, m => { S.met = m; if (m === 'mon') S.area = null; draw(); });
  $('sort').options[0].textContent = X.pts ? '依本期投報率排序' : X.rent ? '依本期租金排序' : X.price ? '依本期價格排序' : '依本期數量排序';
  if (partial() && older !== 'failed') loadAll();
  head(); timeline(); map(); side(); heat(); index();
}
// ---------- 載入 ----------
// 先讀快照與數列，畫面就能用；目前這一頁要的資料同時讀，其他頁的在背景讀完，切換時不必等。
// FEEDS：各介面的資料放進哪個變數，沒有完整資料時是 null。NEED：每一頁要等哪些介面，第一個沒有資料就不出現這一頁。
const FEEDS = {
  prices: d => { H = d; }, rents: d => { R = d; }, types: d => { TYPES = d; }, index: d => { N = d?.series || null; BUILD = d?.costs || null; RENTS = d?.rents?.taipei && d.rents.national ? d.rents : null; },
  supply: d => { U = d?.series || null; NC = d?.newcases && Object.keys(d.newcases).length ? d.newcases : null; }, renewal: d => { W = d; }, transfers: d => { T = d; },
  people: d => { FOLKS = d; }, income: d => { EARN = d; }, buyers: d => { BUY = d?.series || null; }, land: d => { G = d?.series || null; }, ages: d => { AG = d?.cities || null; }, mortgage: d => { M = d?.series || null; LOANS = d?.districts || null; }, layouts: d => { LAY = d; }, loanareas: d => { LH = d; },
};
// 試算頁都用同一組介面，切換角色不必再等。
const CALC = ['index', 'mortgage', 'transfers', 'supply', 'rents', 'prices', 'layouts', 'land'];
const NEED = { ...Object.fromEntries([...ROLES, 'links'].map(k => [k, CALC])), overview: ['prices', 'rents'], thermo: ['transfers', 'index', 'supply'], types: ['types'], index: ['index'], supply: ['supply'], renewal: ['renewal'], causes: ['transfers'], people: ['people', 'income'], buyers: ['buyers'], land: ['land'], ages: ['ages'],
  credit: ['mortgage', 'supply', 'transfers', 'income', 'loanareas'], loans: ['loanareas'], quality: Object.keys(FEEDS) };
// 有些頁要幾個介面都有資料才算得出來（MUST），還沒讀完時先列出。其他頁只看第一個介面。
const BASIS = CALC.slice(0, 4), PRICED = [...BASIS, 'rents'], MUST = { buy: PRICED, sell: PRICED, rent: PRICED, let: PRICED, build: [...PRICED, 'layouts'], cmp: PRICED, links: BASIS, thermo: NEED.thermo }, must = page => MUST[page] || NEED[page].slice(0, 1);
const READY = { ...AN_OK, thermo: () => thReady() };
const HAS = { ...Object.fromEntries(Object.keys(MUST).map(k => [k, () => MUST[k].some(n => state[n] !== 'done') || READY[k]()])), types: () => TYPES, index: () => N, supply: () => U, renewal: () => W, causes: () => T, people: () => FOLKS, buyers: () => BUY, land: () => G, ages: () => AG, loans: () => LH };
const state = {}, jobs = {}; // 各介面：busy 讀取中、done 讀完、failed 讀不到
let base = 'busy'; // 快照：busy 讀取中、ok 用正式資料、off 用內建快照
// 還沒讀到的頁先列出，確定沒有資料才拿掉。
const hasTab = k => true; // 每一頁都保留，沒有資料的頁寫「資料不足」
const empty = k => base === 'off' && k !== 'overview' && k !== 'credit' && k !== 'quality' || !!HAS[k] && !HAS[k]();
// 首頁是上次選的角色，第一次來是買房；沒有資料或介面受阻時改用市場總覽，總覽有內建快照，一定畫得出來。
const homePage = () => [keep('role'), 'buy'].find(k => ROLES.includes(k) && hasTab(k)) || 'overview';
const current = () => { const h = location.hash.slice(1); return PAGES.some(p => p[0] === h) && hasTab(h) ? h : homePage(); };
const waiting = page => base !== 'off' && NEED[page].some(n => !['done', 'failed'].includes(state[n]));
let first = Promise.resolve();
function load(name) {
  if (state[name]) return jobs[name];
  state[name] = 'busy';
  return jobs[name] = get(name).then(d => ['done', d], () => ['failed', null]).then(async ([s, d]) => {
    await first; if (base !== 'ok') return;
    FEEDS[name](d?.complete ? d : null); state[name] = s;
    const page = shown; if (page !== current() || NEED[page].includes(name) && (page === 'overview' || !waiting(page))) render(); else tabs(page);
  });
}
const loadPage = page => base === 'off' ? null : Promise.all(NEED[page].map(load));
let shown = current(), listed = '';
function tabs(page) {
  const menu = MENU.map(([name, all]) => ({ name, all, tabs: all.map(([t, pages]) => [t, pages.filter(hasTab)]).filter(t => t[1].length) })).filter(m => m.tabs.length), on = menu.find(m => m.tabs.some(t => t[1].includes(page))), key = page + menu.map(m => m.tabs);
  if (key === listed) return; listed = key;
  const button = (k, t, now) => `<button ${now ? `aria-current="${now}"` : ''} onclick="location.hash='${HREF}${k}'">${t}</button>`, sub = $('sub'), want = ROLES.includes(page), pair = on.tabs.find(t => t[1].includes(page))[1];
  // 只有一個分頁時不出現下排；總覽少了其他資料時也是。
  const two = !want && on.all.length > 1 && (page !== 'overview' || on.tabs.length > 1);
  // 點分類會開啟該類的第一頁；已經在這一類時留在目前這一頁。
  $('menu').innerHTML = menu.map(m => m.name === MENU[0][0] ? `<button ${want ? 'aria-current="page"' : ''} aria-haspopup="dialog" onclick="wantOpen()">${m.name}</button>` : button(m === on ? page : m.tabs[0][1][0], m.name, m === on && (two ? 'true' : 'page'))).join('');
  sub.hidden = !two; sub.setAttribute('aria-label', on.name);
  sub.innerHTML = two ? on.tabs.map(([t, pages]) => pages.includes(page) ? button(page, t, 'page') : button(pages[0], t)).join('') : '';
  $('twinbar').hidden = pair.length < 2;
  if (pair.length > 1) seg('twin', pair.map(k => [k, PAGES.find(p => p[0] === k)[1]]), page, k => { location.hash = k; });
}
function render() {
  const page = shown = current(), over = page === 'overview';
  tabs(page); loadPage(page);
  if (ROLES.includes(page) && location.hash === '#' + page) keep('role', page); // 下次直接開這個角色
  if (data.version) $('ver').textContent = 'v' + data.version.replace(/\.0$/, '');
  $('datadate').textContent = (data.data_date || data.date).replaceAll('-', '/'); // 最近一批驗證通過的資料是哪天取得的
  document.querySelector('.stamp').textContent = '公開資料擷取　' + data.date.replaceAll('-', '/') + (data.origin === 'd1' ? '' : '　·　' + (base === 'busy' ? '最新資料載入中…' : origin));
  $('ovw').hidden = $('ctl').hidden = !over; $('page').hidden = over;
  if (over) { draw(); if (base === 'busy') $('why').textContent = '最新資料載入中…'; return; }
  X = {}; // 其他頁的變化一律用百分比，不沿用總覽的指標（毛投報率用百分點）
  tip(); title(PAGES.find(p => p[0] === page)[1]);
  const lost = HAS[page] && must(page).some(n => state[n] === 'failed');
  if (lost || waiting(page)) {
    $('why').textContent = ''; $('page').innerHTML = lost ? '<p class="load">這一頁的資料暫時讀不到。<button id="again">再試一次</button></p>' : '<p class="load" role="status">資料載入中…</p>';
    if (lost) $('again').onclick = () => { NEED[page].forEach(n => { if (state[n] === 'failed') delete state[n]; }); render(); };
    return;
  }
  if (empty(page)) { $('why').textContent = ''; $('page').innerHTML = group(PAGES.find(p => p[0] === page)[1], LACK(`${CITIES.join('、')}目前沒有這一頁需要的公開資料。`)); return; }
  $('why').textContent = AN_OK[page] ? anWhy(page) : page === 'thermo' ? thWhy() : page === 'types' ? tyWhy() : page === 'index' ? idxWhy() : page === 'supply' ? supplyWhy() : page === 'causes' ? moveWhy() : page === 'people' ? folkWhy() : page === 'buyers' ? buyWhy() : page === 'land' ? landWhy() : page === 'ages' ? ageWhy() : page === 'loans' ? laWhy() : page === 'renewal' ? renewWhy() : page === 'credit' && M ? loanWhy() : '統計快照，' + data.date;
  $('page').innerHTML = AN_OK[page] ? anPage(page) : page === 'thermo' ? thPage() : page === 'types' ? typePage() : page === 'index' ? idxPage() : page === 'supply' ? supplyPage() : page === 'causes' ? movePage() : page === 'people' ? folkPage() : page === 'buyers' ? buyPage() : page === 'land' ? landPage() : page === 'ages' ? agePage() : page === 'loans' ? laPage() : page === 'renewal' ? renewPage() : page === 'credit' ? credit() : quality();
  if (AN_OK[page]) anDraw(page); else if (page === 'thermo') thDraw(); else if (page === 'types') typeDraw(); else if (page === 'index') idxDraw(); else if (page === 'supply') supplyDraw(); else if (page === 'causes') moveDraw(); else if (page === 'people') folkDraw(); else if (page === 'buyers') buyDraw(); else if (page === 'land') landDraw(); else if (page === 'ages') ageDraw(); else if (page === 'loans') laDraw(); else if (page === 'renewal') renewDraw(); else if (page === 'credit' && M) loanDraw();
}
$('prev').onclick = () => go(-1); $('next').onclick = () => go(1);
$('sort').onchange = e => { S.sort = e.target.value; heat(); };
$('find').oninput = e => { S.find = e.target.value.trim(); heat(); };
ON(document, 'scroll', () => tip());
let width = innerWidth;
ON(window, 'resize', () => { if (innerWidth !== width) { width = innerWidth; render(); } });
HASH.fn = () => { scrollTo(0, 0); render(); };
// 伺服器版：D1 有完整已驗證批次才換掉內建快照，失敗時保留內建快照與原期別並標示原因。
if (base === 'busy') first = Promise.all([get('snapshot'), get('series').catch(() => null)]).then(([d, s]) => {
  if (!d.complete) { base = 'off'; origin = '資料不完整'; return render(); }
  data = { ...snapshot, ...d, sources: [...d.sources, ...snapshot.sources.slice(3)] }; base = 'ok'; origin = '公開資料'; L = s?.complete ? s.series : fromSnapshot(data); S.at = {}; render();
}).catch(() => { base = 'off'; origin = '資料讀取失敗'; render(); });
render();
// 背景讀其他頁，一次兩個，不和目前這一頁搶資料庫。
const others = async () => { for (const n in FEEDS) if (!state[n]) await load(n); };
first.then(() => loadPage(shown)).then(() => { if (base === 'ok') { others(); others(); } });

'use strict';
// 都更與社宅頁：各區每年核定的都市更新與危老重建案，以及社會住宅的完工、興建與規劃戶數。資料取自 /api/v1/renewal。
// 共用 app.js 的 f、tip、top0、group、table、seg、CITY、geo，supply.js 的 niceTop，transfers.js 的 moveSave。
let W = null; // 沒有資料時不出現這一頁
const RENEW = { span: 5, kind: 'renewal', city: 0, cities: CITIES, kinds: { renewal: '都市更新', unsafe: '危老重建' }, stages: { done: '已完工', building: '興建中', planned: '規劃中' } };
const cityKey = c => ID[c] === 'ntpc' ? 'ntpc' : ID[c];
const renewList = c => geo.filter(g => CITY[g.c] === c).map(g => g.n);
const cityDay = d => d ? `${+d.slice(0, 4)} 年 ${+d.slice(5, 7)} 月 ${+d.slice(8)} 日` : '';
const plan = (kind, c) => W.plans[kind]?.[c];
const kindsIn = () => Object.keys(RENEW.kinds).filter(k => W.plans[k]);
// 一區逐年件數；segs 不給就是全部狀態相加。某年沒有資料是 null。
function yearly(p, area, segs) {
  const v = p.values[area] || {};
  return p.years.map((_, i) => (segs || Object.keys(v)).reduce((s, k) => s == null || v[k]?.[i] == null ? null : s + v[k][i], 0));
}
// 清冊只到年中的那一年不完整：不放進近 5 年、近 10 年，圖上用淺色。
const partYear = p => p.through?.endsWith('-12-31') ? null : p.years.at(-1);
function renewYears(kind) {
  const ps = RENEW.cities.map(c => plan(kind, c)).filter(Boolean), first = Math.min(...ps.map(p => +p.years[0])), last = Math.max(...ps.map(p => +p.years.at(-1)));
  const full = Math.min(...ps.map(p => +p.years.at(-1) - (partYear(p) ? 1 : 0))), from = RENEW.span ? Math.max(first, full - RENEW.span + 1) : first, to = RENEW.span ? full : last;
  return { from, to, last, name: `${from} 到 ${to} 年` };
}
function within(kind, c, area, segs) {
  const p = plan(kind, c); if (!p) return null;
  const { from, to } = renewYears(kind), v = yearly(p, area, segs).filter((_, i) => +p.years[i] >= from && +p.years[i] <= to);
  return v.length && !v.includes(null) ? v.reduce((a, b) => a + b, 0) : null;
}
const sumOf = v => v.includes(null) || !v.length ? null : v.reduce((a, b) => a + b, 0);
const cityWithin = (kind, c, segs) => sumOf(renewList(c).map(a => within(kind, c, a, segs)));

// 社會住宅：市府名單加上中央（國家住都中心）名單，兩份沒有重複的案子。
const socialOf = c => [W.social[cityKey(c)], W.social.central];
const socialReady = () => !!W.social.central;
// 只有戶數、沒有寫進度的市府清單（桃園、台南）。
const cityOwn = (c, a) => W.social[cityKey(c)]?.areas[a]?.listed?.[0] || 0, listedAll = c => renewList(c).reduce((s, a) => s + cityOwn(c, a), 0), noCity = c => !W.social[cityKey(c)];
const homes = (c, area, stage) => socialOf(c).reduce((s, x) => s + (x?.areas[area]?.[stage]?.[0] || 0), 0);
const cityHomes = (c, stage) => [c, ...renewList(c)].reduce((s, a) => s + homes(c, a, stage), 0);

function renewWhy() {
  const kinds = kindsIn(), k = kinds.includes(RENEW.kind) ? RENEW.kind : kinds[0];
  if (k) return `${renewYears(k).name}核定的${RENEW.kinds[k]}案：` + RENEW.cities.filter(c => plan(k, c)).map(c => `${c} ${f(cityWithin(k, c))} 件`).join('，') + '。';
  return socialReady() ? '已完工的社會住宅：' + RENEW.cities.map(c => `${c} ${f(cityHomes(c, 'done'))} 戶`).join('，') + '。' : '';
}
const sourceLine = list => `<small>${list.map(([n, u, t]) => `<a target="_blank" rel="noopener" href="${u}">${n} ↗</a>${t ? '　' + t : ''}`).join('<br>')}</small>`;
const planSources = () => kindsIn().flatMap(k => RENEW.cities.filter(c => plan(k, c)).map(c => [`${c}${RENEW.kinds[k]}清冊`, plan(k, c).source_url, plan(k, c).through ? '到 ' + cityDay(plan(k, c).through) : '']));
const socialSources = () => [['taipei', '台北市都市發展局'], ['ntpc', '新北市城鄉發展局'], ['taoyuan', '桃園市政府'], ['tainan', '臺南市政府都市發展局'], ['central', '國家住都中心']].filter(([k]) => W.social[k]).map(([k, n]) => [n, W.social[k].source_url, W.social[k].period.replace('-', ' 年 ').replace(' 0', ' ') + ' 月擷取']);

function districtTable(c) {
  const kinds = kindsIn().filter(k => plan(k, c)); if (!kinds.length) return LACK(`${c}沒有查到含行政區和核定年份的都更、危老完整清冊。`);
  const split = c === '台北市', heads = ['行政區'], cols = [];
  for (const k of kinds) {
    heads.push(k === 'renewal' ? '都更' : '危老'); cols.push(a => within(k, c, a));
    if (split) { heads.push(k === 'renewal' ? '都更已完工' : '危老已失效'); cols.push(a => within(k, c, a, [k === 'renewal' ? 'done' : 'void'])); }
  }
  const rows = renewList(c).map(a => [a, ...cols.map(g => g(a))]).sort((x, y) => sumOf(kinds.map((_, i) => y[1 + i * (split ? 2 : 1)])) - sumOf(kinds.map((_, i) => x[1 + i * (split ? 2 : 1)])));
  return table(heads, [['全市', ...cols.map((_, i) => sumOf(rows.map(r => r[i + 1])))], ...rows].map(r => [r[0], ...r.slice(1).map(f)]));
}
function socialTable(c) {
  const st = Object.keys(RENEW.stages), own = listedAll(c) > 0, row = (name, area) => [name, ...st.map(s => homes(c, area, s)), ...(own ? [cityOwn(c, area)] : [])], rest = row('不分區', c);
  const rows = renewList(c).map(a => row(a, a)).sort((x, y) => sumOf(y.slice(1)) - sumOf(x.slice(1)));
  return table(['行政區', ...Object.values(RENEW.stages), ...(own ? ['市府清單（未分進度）'] : [])], [['全市', ...st.map(s => cityHomes(c, s)), ...(own ? [listedAll(c)] : [])], ...rows, ...(sumOf(rest.slice(1)) ? [rest] : [])].map(r => [r[0], ...r.slice(1).map(f)]));
}
const cityPick = id => `<div class="bar" style="margin-top:12px;justify-content:flex-start"><div class="seg" id="${id}" role="group" aria-label="城市"></div></div>`;
function renewPage() {
  const c = CITY[RENEW.city], kinds = kindsIn(), none = CITIES.filter(x => !Object.keys(RENEW.kinds).some(k => plan(k, x))); let h = '';
  if (!kinds.length) h += group('每年核定的都市更新案', LACK(`${CITIES.join('、')}沒有查到含行政區和核定年份的都更、危老完整清冊，只有部分案件名單，加總會低估，所以不列。`));
  if (kinds.length) {
    if (!kinds.includes(RENEW.kind)) RENEW.kind = kinds[0];
    const k = RENEW.kind, y = renewYears(k), ps = RENEW.cities.filter(x => plan(k, x)), part = ps.filter(x => partYear(plan(k, x)));
    h += `<div class="bar" style="padding-top:24px"><p class="mute">兩市的刻度相同，可以直接比較。</p><div class="tools"><div class="seg" id="rkind" role="group" aria-label="種類"></div><div class="seg" id="rspan" role="group" aria-label="期間"></div></div></div>`
      + group(`每年核定的${RENEW.kinds[k]}案`, `<p>${k === 'renewal' ? '都市更新要先通過事業計畫才能拆除重建' : '危老重建是老舊或危險房子的重建，程序比都市更新簡單，基地通常也比較小。2017 年才開始'}。從核定到完工通常還要好幾年，核定後也可能延後或沒有動工。</p><div class="cols">${ps.map(x => `<div><h3 style="margin-top:16px">${x}</h3><svg class="sup" data-c="${x}" role="img" aria-label="${x}每年核定的${RENEW.kinds[k]}案"></svg></div>`).join('')}</div>${CITIES.some(x => !plan(k, x)) ? LACK(`${CITIES.filter(x => !plan(k, x)).join('、')}沒有查到完整的${RENEW.kinds[k]}核定清冊。`) : ''}${part.length ? `<p>${y.last} 年還不完整，圖上用淺色：${part.map(x => `${x}的清冊到 ${cityDay(plan(k, x).through) || '擷取日'}`).join('，')}。</p>` : ''}`)
      + group('各行政區的都更與危老', `${cityPick('rcity')}<p>${[...new Set(kinds.map(x => renewYears(x).name))].join('；')}核定的件數，由多到少排列。</p><div class="fit">${districtTable(c)}</div><p>${c === '台北市' ? '已完工與已失效都是目前的狀態，已經算在前一欄裡面。已失效多半是核准後沒有在期限內申請建照。' : c === '新北市' ? '新北市的清冊沒有寫哪些案子已經動工、完工或失效。' : plan('renewal', c) ? `${c}用市府的都市更新核定成果，只算更新事業計畫。` : ''}件數不等於戶數，一件可能是十幾戶，也可能是幾百戶。</p><button id="renewcsv">下載各區每年 CSV</button><br>${sourceLine(planSources())}`);
  }
  if (socialReady()) {
    const shared = W.social.taipei?.areas['台北市']?.shared?.[0];
    h += group('社會住宅', `<p>市府和中央興辦的合計，單位是戶。</p><div class="cols">${RENEW.cities.map(x => `<div><h3 style="margin-top:16px">${x}</h3>${table(Object.values(RENEW.stages), [Object.keys(RENEW.stages).map(s => `<b>${f(cityHomes(x, s))}</b>`)])}${listedAll(x) ? `<p>市府清單另有 ${f(listedAll(x))} 戶，沒有寫進度，單獨列在下表。</p>` : noCity(x) ? '<p class="mute">只有中央興辦的戶數，市府興辦的資料不足。</p>' : ''}</div>`).join('')}</div>${cityPick('scity')}<div class="fit">${socialTable(c)}</div>`
      + `<p>興建中包含已經發包、還沒開工的案子。規劃中只算得到已經公布戶數的案子，實際會更多。${c === '台北市' ? (shared ? `另外有 ${f(shared)} 戶來自都更與捷運聯開分回，市府沒有分行政區和進度，所以沒有放進表裡。` : '') : c === '新北市' ? '「不分區」是市府只公布合計、或橫跨幾個區的案子。' : ''}</p><button id="socialcsv">下載社會住宅 CSV</button><br>${sourceLine(socialSources())}`);
  }
  return h;
}
function renewDraw() {
  const city = id => $(id) && seg(id, CITY.map((n, i) => [i, n]), RENEW.city, x => { RENEW.city = +x; render(); });
  city('rcity'); city('scity');
  if ($('socialcsv')) $('socialcsv').onclick = () => moveSave(`social-housing-${W.social.central.period}.csv`, [['城市', '行政區', '興辦', '進度', '戶數', '案數', '資料月份'],
    ...RENEW.cities.flatMap(c => socialOf(c).flatMap((x, i) => !x ? [] : [...renewList(c), c].flatMap(a => Object.entries(x.areas[a] || {}).map(([s, [v, n]]) => [c, a === c ? '不分區' : a, i ? '中央' : '市府', RENEW.stages[s] || (s === 'listed' ? '市府清單（未分進度）' : '都更與聯開分回（不分進度）'), v, n, x.period]))))]);
  if (!kindsIn().length) return;
  seg('rkind', kindsIn().map(k => [k, RENEW.kinds[k]]), RENEW.kind, x => { RENEW.kind = x; render(); });
  seg('rspan', [[5, '近 5 年'], [10, '近 10 年'], [0, '全部']], RENEW.span, x => { RENEW.span = +x; render(); });
  const { from, last } = renewYears(RENEW.kind), P = Array.from({ length: last - from + 1 }, (_, i) => String(from + i)), n = P.length;
  const all = Object.fromEntries(RENEW.cities.filter(c => plan(RENEW.kind, c)).map(c => { const p = plan(RENEW.kind, c), by = renewList(c).map(a => yearly(p, a)); return [c, P.map(y => { const i = p.years.indexOf(y); return i < 0 ? null : sumOf(by.map(v => v[i])); })]; }));
  const top = niceTop(top0(Object.values(all).flat())), H = 210, up = 18, dn = 24, lf = 44;
  document.querySelectorAll('svg.sup').forEach(s => {
    const c = s.dataset.c, v = all[c], p = plan(RENEW.kind, c), wide = Math.max(s.getBoundingClientRect().width, 260), st = (wide - lf) / n, y = x => H - dn - (H - up - dn) * x / top, skip = Math.ceil(n * 40 / (wide - lf)), part = i => P[i] === partYear(p);
    let g = ''; for (const q of [0, .5, 1]) g += `<line x1="${lf}" x2="${wide}" y1="${y(top * q)}" y2="${y(top * q)}" stroke="var(--line)"/><text x="${lf - 6}" y="${y(top * q) + 4}" text-anchor="end">${f(top * q)}</text>`;
    v.forEach((x, i) => {
      const w = Math.min(st * .72, 44), mid = lf + (i + .5) * st;
      if (x != null) g += `<rect x="${mid - w / 2}" y="${y(x)}" width="${w}" height="${H - dn - y(x)}" rx="2" fill="var(--on)" ${part(i) ? 'opacity=".4"' : ''}/>` + (st > 26 ? `<text x="${mid}" y="${y(x) - 5}" text-anchor="middle">${f(x)}</text>` : '');
      if ((n - 1 - i) % skip === 0) g += `<text x="${mid}" y="${H - 6}" text-anchor="middle">${P[i]}</text>`;
    });
    s.setAttribute('viewBox', `0 0 ${wide} ${H}`); s.innerHTML = g;
    s.onpointermove = e => { const i = Math.max(0, Math.min(n - 1, Math.floor((e.clientX - s.getBoundingClientRect().left - lf) / st))); tip(e, `<b>${c}</b> ${P[i]} 年${part(i) ? `（到 ${cityDay(p.through)}）` : ''}<br>${v[i] == null ? '沒有資料' : `核定${RENEW.kinds[RENEW.kind]} ${f(v[i])} 件`}`); };
    s.onpointerleave = () => tip();
  });
  const names = { approved: '未開工', building: '施工中', done: '已完工', valid: '有效', void: '已失效', all: '未分' };
  $('renewcsv').onclick = () => moveSave(`renewal-approvals-${last}.csv`, [['城市', '行政區', '種類', '核定年', '目前狀態', '件數', '清冊截止日'],
    ...kindsIn().flatMap(k => RENEW.cities.filter(c => plan(k, c)).flatMap(c => { const p = plan(k, c); return renewList(c).flatMap(a => Object.entries(p.values[a] || {}).flatMap(([s, v]) => p.years.map((y, i) => [c, a, RENEW.kinds[k], y, names[s] || s, v[i], p.through]))); }))]);
}
function renewQuality() {
  const line = (name, text, src) => `<div class="line"><b>${name}</b>　<span class="tag">已接入</span><p>${text}</p>${sourceLine(src)}</div>`;
  return group('都更、危老與社會住宅', (kindsIn().length ? line('雙北 41 區核定的都市更新與危老重建案', '一案算在核定的那一年，依市府公布的完整清冊計算。' + (CITY.includes('台北市') ? '台北市的都更清冊不含已撤銷的案子。' : ''), planSources()) : '')
    + (Object.keys(W.social).length ? line('雙北社會住宅戶數', '來源只公布現況，所以每月存一次，從第一次匯入開始累積。' + (CITY.includes('新北市') ? '新北市的行政區依案名判斷。' : ''), socialSources()) : ''));
}

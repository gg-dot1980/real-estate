'use strict';
// 繼承與法拍頁：建物所有權移轉的原因（買賣、拍賣、繼承、贈與、夫妻贈與）。資料取自 /api/v1/transfers。
// 全市是月資料；行政區以年比較，新北另有最近 12 個月。共用 app.js 的 f、rate、pc、cl、tip、ym、nums、top0、group、table、seg、HATCH、CITY，與 supply.js 的 roll、ends、niceTop。
let T = null; // 沒有資料時不出現這一頁
const MOVE = { years: 10, few: 50, per: false, city: 0, at: null, lines: { inherit: ['繼承', 'var(--k1)'], gift: ['贈與', 'var(--k2)'], auction: ['法拍', 'var(--k0)'] }, cities: CITIES, page: 'https://i.land.ntpc.gov.tw/landsar/landsta/' };
const plus = (a, b) => a == null || b == null ? null : a + b;
const per100 = (v, sale) => v == null || sale == null || sale < MOVE.few ? null : v / sale * 100; // 買賣太少不算比重
const both = v => ({ sale: v.sale, inherit: v.inherit, auction: v.auction, gift: Array.isArray(v.gift) ? v.gift.map((x, i) => plus(x, v.spouse[i])) : plus(v.gift, v.spouse) }); // 贈與含夫妻贈與
const share = x => x == null ? '—' : x.toFixed(1);

// 每個月往前 12 個月的合計，避開單月起伏。
function moveSeries() {
  const out = {};
  for (const c of MOVE.cities) { const v = both(T.cities[c]), r = {}; for (const k in v) r[k] = roll(v[k]); out[c] = { n: r, per: Object.fromEntries(Object.keys(MOVE.lines).map(k => [k, r[k].map((x, i) => per100(x, r.sale[i]))])) }; }
  return out;
}
function moveWhy() {
  const s = moveSeries(), i = T.periods.length - 1;
  return `到 ${ym(T.periods[i])}的 12 個月，每 100 棟買賣對應的繼承：` + MOVE.cities.map(c => `${c} ${share(s[c].per.inherit[i])} 棟`).join('，') + '。';
}
function movePage() {
  const s = moveSeries(), i = T.periods.length - 1;
  return `<div class="bar" style="padding-top:24px"><p class="mute">兩市口徑和刻度相同，可以直接比較。</p><div class="tools"><div class="seg" id="mper" role="group" aria-label="數字"></div><div class="seg" id="mrange" role="group" aria-label="期間"></div></div></div>`
    + group('全市近 12 個月合計', `<p>房子換主人不只靠買賣。每一點是往前 12 個月的合計，因為單月起伏很大。</p><div class="cols">${MOVE.cities.map(c => {
      const { n, per } = s[c], row = (name, v, x) => { const d = rate(v[i - 12], v[i], 10); return [name, f(v[i]), `<span class="${cl(d)}">${pc(d)}</span>`, x]; };
      return `<div><h3 style="margin-top:16px">${c}</h3><div class="fit">${table(['原因', '棟數', '比前一年', '每 100 棟買賣'], [row('買賣', n.sale, ''), ...Object.entries(MOVE.lines).map(([k, [name, color]]) => row(`<i class="sw" style="background:${color}"></i>${name}`, n[k], share(per[k][i])))])}</div><svg class="sup" data-c="${c}" role="img" aria-label="${c}繼承、贈與、法拍，近 12 個月合計"></svg></div>`;
    }).join('')}</div><p>贈與含夫妻之間的贈與。買賣含新屋交屋和非住宅，所以交屋多的年份，比重會偏低。信託、判決、分割等其他原因沒有列出。</p><small><a target="_blank" rel="noopener" href="${T.source_url}">內政部統計處 ↗</a>　${ym(T.periods[0])}到 ${ym(T.periods[i])}</small><br><button id="movecsv" style="margin-top:12px">下載每月 CSV</button>`)
    + moveDistricts();
}
// 行政區表格目前選的城市與期別。
function movePick() {
  const c = MOVE.city, d = T.districts[CITY[c]]; if (!d) return { c, d: null, opts: [], at: null, rows: [] };
  const opts = [...(d.recent ? [['recent', '近 12 個月']] : []), ...[...d.years].reverse().map(y => [y, y + ' 年'])];
  const at = opts.some(o => o[0] === MOVE.at) ? MOVE.at : d.years.at(-1) || opts[0]?.[0], i = d.years.indexOf(at);
  const rows = Object.entries(at === 'recent' ? d.recent.values : d.values).map(([a, v]) => { const x = both(at === 'recent' ? v : Object.fromEntries(Object.entries(v).map(([k, l]) => [k, l[i]]))); return { a, ...x, per: per100(x.inherit, x.sale) }; }).sort((x, y) => (y.per ?? -1) - (x.per ?? -1) || (y.sale ?? -1) - (x.sale ?? -1));
  return { c, d, opts, at, rows };
}
function moveDistricts() {
  const { c, d, opts, at, rows } = movePick(), name = CITY[c]; if (!d) return group('各行政區', `<div class="bar" style="margin-top:12px;justify-content:flex-start"><div class="seg" id="mcity" role="group" aria-label="城市"></div></div>${LACK(`${name}沒有公布各行政區的繼承、贈與、法拍棟數，目前只有上面的全市數字。`)}`);
  const all = k => rows.some(r => r[k] == null) ? null : rows.reduce((s, r) => s + r[k], 0), total = { a: '全市', sale: all('sale'), inherit: all('inherit'), gift: all('gift'), auction: all('auction') };
  total.per = per100(total.inherit, total.sale);
  const cells = r => [r.a, f(r.sale), f(r.inherit), f(r.gift), f(r.auction), `<b>${share(r.per)}</b>`];
  return group('各行政區', `<div class="bar" style="margin-top:12px;justify-content:flex-start"><div class="seg" id="mcity" role="group" aria-label="城市"></div><select id="mat" aria-label="期間">${opts.map(([k, t]) => `<option value="${k}" ${k === at ? 'selected' : ''}>${t}</option>`).join('')}</select></div><div class="fit">${table(['行政區', '買賣', '繼承', '贈與', '法拍', '每 100 棟買賣的繼承'], [total, ...rows].map(cells))}</div>`
    + `<p>${at === 'recent' ? `${ym(d.recent.from)}到 ${ym(d.recent.to)}。` : ''}依最後一欄由高到低排列。買賣很少的區，比重容易大起大落，不到 ${MOVE.few} 棟就不計算，排在最後。${name === '新北市' ? rows.some(r => r.gift == null) ? '新北各區的贈與從 2022 年才有資料。' : '' : name === '台北市' ? '台北各區每年公布一次，沒有月資料。' : name === '桃園市' ? '桃園各區只公布買賣棟數，繼承、贈與、法拍的資料不足。' : '台南各區只公布買賣和部分年份的法拍，繼承、贈與的資料不足；2019 年和 2024、2025 年缺月份，所以沒有列。'}</p><small><a target="_blank" rel="noopener" href="${name === '新北市' ? MOVE.page : d.source_url}">${{ 新北市: '新北市土地建物登記統計', 台北市: '臺北市地政統計年刊' }[name] || name + '政府開放資料'} ↗</a></small><br><button id="movetab" style="margin-top:12px">下載這張表 CSV</button>`);
}
function moveSave(name, rows) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\uFEFF' + rows.map(r => r.map(v => v ?? '').join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
// 重畫整頁會讓選單失去焦點，畫完放回去。
const moveAgain = id => { render(); $(id)?.focus(); };
function moveDraw() {
  seg('mper', [[0, '棟數'], [1, '每 100 棟買賣']], +MOVE.per, x => { MOVE.per = !!+x; render(); });
  seg('mrange', [[5, '近 5 年'], [10, '近 10 年'], [0, '全部']], MOVE.years, x => { MOVE.years = +x; render(); });
  const all = moveSeries(), from = MOVE.years ? Math.max(0, T.periods.length - MOVE.years * 12) : 11, P = T.periods.slice(from), n = P.length, keys = Object.keys(MOVE.lines), pick = c => MOVE.per ? all[c].per : all[c].n, unit = MOVE.per ? '' : ' 棟';
  const top = niceTop(top0(MOVE.cities.flatMap(c => keys.flatMap(k => pick(c)[k].slice(from))))), H = 210, up = 14, dn = 24, lf = 56, rt = 8;
  document.querySelectorAll('svg.sup').forEach(s => {
    const c = s.dataset.c, lines = keys.map(k => [k, pick(c)[k].slice(from)]), W = Math.max(s.getBoundingClientRect().width, 260), st = (W - lf - rt) / n, x = i => lf + (i + .5) * st, y = v => H - dn - (H - up - dn) * v / top;
    let g = ''; for (const q of [0, .5, 1]) g += `<line x1="${lf}" x2="${W}" y1="${y(top * q)}" y2="${y(top * q)}" stroke="var(--line)"/><text x="${lf - 6}" y="${y(top * q) + 4}" text-anchor="end">${f(top * q)}</text>`;
    const years = P.map((p, i) => [p, i]).filter(([p]) => p.endsWith('-01')), skip = Math.ceil(years.length * 40 / (W - lf));
    years.forEach(([p, i], j) => { if (j % skip === 0 && lf + i * st < W - 30) g += `<text x="${lf + i * st}" y="${H - 6}">${p.slice(0, 4)}</text>`; });
    for (const [k, v] of lines) { let pen = 'M', path = ''; v.forEach((a, i) => { if (a == null) { pen = 'M'; return; } path += `${pen}${x(i).toFixed(1)} ${y(a).toFixed(1)}`; pen = 'L'; }); g += `<path d="${path}" fill="none" stroke="${MOVE.lines[k][1]}" stroke-width="2" stroke-linejoin="round"/>`; }
    s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.innerHTML = g + `<line class="x" y1="${up}" y2="${H - dn}" stroke="var(--mute)" visibility="hidden"/>`;
    const l = s.querySelector('.x');
    s.onpointermove = e => {
      const i = Math.max(0, Math.min(n - 1, Math.floor((e.clientX - s.getBoundingClientRect().left - lf) / st)));
      l.setAttribute('x1', x(i)); l.setAttribute('x2', x(i)); l.setAttribute('visibility', 'visible');
      tip(e, `<b>${c}</b> 到 ${ym(P[i])}的 12 個月<br>${MOVE.per ? '每 100 棟買賣<br>' : ''}` + lines.map(([k, v]) => `${MOVE.lines[k][0]} ${v[i] == null ? '缺資料' : (MOVE.per ? share(v[i]) : f(v[i])) + unit}`).join('<br>'));
    };
    s.onpointerleave = () => { tip(); l.setAttribute('visibility', 'hidden'); };
  });
  const NAMES = { sale: '買賣', auction: '法拍', inherit: '繼承', gift: '贈與', spouse: '夫妻贈與' };
  $('movecsv').onclick = () => { const cols = MOVE.cities.flatMap(c => Object.keys(NAMES).map(k => [c, k])); moveSave(`transfer-causes-${T.periods[0].replace('-', '')}-${T.periods.at(-1).replace('-', '')}.csv`, [['月份', ...cols.map(([c, k]) => c + NAMES[k])], ...T.periods.map((p, i) => [p, ...cols.map(([c, k]) => T.cities[c][k][i])])]); };
  const { c, at, rows } = movePick(), list = CITY.map((x, i) => [i, x]);
  seg('mcity', list, c, x => { MOVE.city = +x; render(); });
  if (!$('mat')) return;
  $('mat').onchange = e => { MOVE.at = e.target.value; moveAgain('mat'); };
  $('movetab').onclick = () => moveSave(`transfer-causes-${FILE[CITY[c]]}-${at === 'recent' ? 'last12' : at}.csv`, [['行政區', '買賣', '繼承', '贈與（含夫妻）', '法拍', '每100棟買賣的繼承'], ...rows.map(r => [r.a, r.sale, r.inherit, r.gift, r.auction, r.per?.toFixed(1)])]);
}
function moveQuality() {
  const d = T.districts, line = (n, t, u, org) => `<div class="line"><b>${n}</b>　<span class="tag">已接入</span><p>${t}</p><small><a target="_blank" rel="noopener" href="${u}">${org} ↗</a></small></div>`, span = v => `${v.years[0]} 到 ${v.years.at(-1)} 年`;
  return group('繼承、贈與與法拍移轉', line('全市每月棟數', `${ym(T.periods[0])}到 ${ym(T.periods.at(-1))}。更早的統計沒有把拍賣和夫妻贈與分開，不收錄。`, T.source_url, '內政部統計處')
    + (d['新北市'] ? line('新北市 29 區', `${span(d['新北市'])}，由每月資料加總，12 個月齊全才列。贈與從 2022 年開始。`, MOVE.page, '新北市政府地政局') : '')
    + (d['台北市'] ? line('台北市 12 區', `${span(d['台北市'])}，每年一次，不拆成月。`, d['台北市'].source_url, '臺北市政府地政局') : '')
    + NEWS.map(c => d[c] ? line(`${c}各區`, `${span(d[c])}，由每月資料加總，12 個月齊全才列。${c === '桃園市' ? '只有買賣' : '只有買賣和法拍'}。`, d[c].source_url, `${c}政府`) : `<div class="line"><b>${c}各區</b>　<span class="tag wait">資料不足</span></div>`).join('')
    + '<p>公開統計沒有逐戶編號，查不到繼承後幾年內又賣掉的比例。</p>');
}

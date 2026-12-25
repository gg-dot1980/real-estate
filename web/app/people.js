'use strict';
// 人口與所得頁：每千戶成交量（41 區同一把尺）、人口與家戶變化，取自 /api/v1/people；房價與所得、失業率、房屋稅類別取自 /api/v1/income（earn、tax、own 開頭的部分）。
// 共用 app.js 的 f、cl、tip、ym、nums、top0、group、table、seg、swatch、geo、CITY，supply.js 的 grow、yh，transfers.js 的 moveSave。
let FOLKS = null, EARN = null; // 沒有 FOLKS 時不出現這一頁，沒有 EARN 時少了所得那幾段
const FOLK = { what: 'transfers', year: null, city: 'all', sort: 'rate', cities: CITIES, few: 50, fewPrice: 100, lines: { households: ['戶數', 'var(--k0)'], people: ['人口', 'var(--k1)'] },
  what2: { transfers: { name: '買賣移轉', unit: '棟', cuts: [15, 20, 25, 35] }, deals: { name: '中古屋成交', unit: '件', cuts: [5, 7, 9, 11] } } };
const signed = (v, d = 0) => v == null ? '—' : v === 0 ? '0' : (v > 0 ? '+' : '−') + Math.abs(v).toLocaleString('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d });
const cityOf = a => FOLK.cities.find(c => c === a) || CITY[geo.find(g => g.n === a).c];
const heads = d => d.young.map((v, i) => [v, d.work[i], d.old[i]].includes(null) ? null : v + d.work[i] + d.old[i]);
const turn = (a, b) => a == null || !b ? null : (a / b - 1) * 100;

// 目前選的成交數字：now、before 都是 { 區: [件數, 平均戶數, 每千戶] }。
function folkSales() {
  const T = FOLKS.sales.transfers, D = FOLKS.sales.deals, what = FOLK.what === 'deals' ? D ? 'deals' : 'transfers' : T ? 'transfers' : 'deals', s = FOLK.what2[what];
  if (what === 'deals') return { ...s, what, now: D.now, before: D.before, when: `${ym(D.from)}到 ${ym(D.to)}`, tag: `${D.from.replace('-', '')}-${D.to.replace('-', '')}` };
  const years = Object.keys(T).sort(), y = years.includes(FOLK.year) ? FOLK.year : years.filter(k => FOLK.cities.every(c => T[k][c])).at(-1) || years.at(-1);
  return { ...s, what, years, y, now: T[y], before: T[String(+y - 1)] || null, when: `${y} 年`, tag: y };
}
function folkWhy() {
  if (FOLKS.sales.transfers || FOLKS.sales.deals) { const s = folkSales(); return `${s.when}，每千戶${s.name}：` + FOLK.cities.map(c => `${c} ${s.now[c] ? s.now[c][2].toFixed(1) : '—'} ${s.unit}`).join('，') + '。'; }
  return `${ym(FOLKS.periods.at(-1))}底：` + FOLK.cities.map(c => `${c} ${f(FOLKS.cities[c].households.at(-1))} 戶`).join('，') + '。';
}
function folkPage() {
  return (FOLKS.sales.transfers || FOLKS.sales.deals ? folkMapHtml() : '') + (EARN ? earnPage() : '') + folkTrend() + folkTable();
}
function folkMapHtml() {
  const s = folkSales(), rows = Object.keys(FOLKS.districts).map(a => ({ a, v: s.now[a], d: s.before && s.now[a] && s.before[a]?.[0] >= FOLK.few ? turn(s.now[a][2], s.before[a][2]) : null })).filter(r => FOLK.city === 'all' || cityOf(r.a) === FOLK.city).sort((x, y) => (y.v?.[2] ?? -1) - (x.v?.[2] ?? -1));
  const cells = (n, v, d) => [n, `<b>${v ? v[2].toFixed(1) : '—'}</b>`, f(v?.[0]), f(v?.[1]), `<span class="${cl(d)}">${d == null ? '—' : grow(d)}</span>`], c = s.cuts;
  const total = FOLK.cities.filter(x => FOLK.city === 'all' || x === FOLK.city).map(x => cells(x, s.now[x], s.before?.[x] && s.now[x] ? turn(s.now[x][2], s.before[x][2]) : null));
  return group('每千戶成交量', `<p>大區成交多，常常只是因為住的人多。除以戶數之後，大區小區才能公平比較。兩市口徑相同，用同一個色階。</p>
<div class="pick" style="margin-top:14px"><div class="seg" id="fwhat" role="group" aria-label="看什麼"></div><div class="seg" id="fcity" role="group" aria-label="城市"></div>${s.what === 'transfers' ? `<select id="fyear" aria-label="年份">${[...s.years].reverse().map(y => `<option ${y === s.y ? 'selected' : ''} value="${y}">${y} 年</option>`).join('')}</select>` : ''}</div>
<div class="main" style="padding-bottom:0"><div class="stick"><div class="map"><svg id="fmap" viewBox="0 0 640 600" role="img" aria-label="雙北各區每千戶${s.name}"></svg></div><div class="key">${[`不到 ${c[0]}`, ...c.slice(1).map((b, i) => `${c[i]} 到 ${b}`), `${c[3]} 以上`].map((t, i) => swatch(`var(--s${i})`, t)).join('')}<span>${s.unit}，每千戶</span></div>
<p class="note">${s.what === 'transfers' ? '買賣移轉是登記完成的棟數，含新屋交屋和非住宅。所以有新建案集中交屋的年份，數字會特別高。' : '中古屋成交取自實價登錄，只算一般住宅，不含親友等特殊交易。新屋交屋不會混進來，比較看得出原本房子的換手。'}戶數是設籍的戶數，不是實際住戶。${s.what === 'transfers' && FOLK.cities.some(c => rows.some(r => cityOf(r.a) === c) && rows.filter(r => cityOf(r.a) === c).every(r => !r.v)) ? `<b>${FOLK.cities.filter(c => rows.some(r => cityOf(r.a) === c) && rows.filter(r => cityOf(r.a) === c).every(r => !r.v)).join('、')}沒有這一年的各區移轉棟數，資料不足，可以改看「中古屋成交」。</b>` : ''}</p></div>
<div class="fit slim4"><h3>${s.when}</h3>${table(['行政區', '每千戶', s.unit + '數', '平均戶數', s.what === 'deals' ? '比前 12 個月' : '比前一年'], [...total, ...rows.map(r => cells(r.a, r.v, r.d))])}<p class="mute">最後一欄是每千戶數字的變化，前一期不到 ${FOLK.few} ${s.unit}就不計算。</p><button id="fcsv" style="margin-top:12px">下載這張表 CSV</button></div></div>`);
}
function folkTrend() {
  const y = FOLKS.periods[0], n = FOLKS.periods.length - 1;
  return group('人口與家戶的變化', `<p>人口減少，不代表需要的房子變少。每戶人數變少時，戶數還是會增加。圖是和 ${ym(y)}相比的變化。</p><div class="key">${Object.values(FOLK.lines).map(([t, c]) => `<span><i style="background:${c}"></i>${t}</span>`).join('')}</div><div class="cols">${FOLK.cities.map(c => {
    const d = FOLKS.cities[c], pop = heads(d), old = d.old[n] / pop[n] * 100, was = d.old[0] / pop[0] * 100, h = turn(d.households[n], d.households[n - 12]), p = turn(pop[n], pop[n - 12]);
    return `<div><h3 style="margin-top:16px">${c}</h3><div class="facts"><div><span>戶數</span><b>${f(d.households[n])}</b><span class="${cl(h)}">比一年前 ${grow(h)}</span></div><div><span>人口</span><b>${f(pop[n])}</b><span class="${cl(p)}">比一年前 ${grow(p)}</span></div><div><span>平均每戶</span><b>${(pop[n] / d.households[n]).toFixed(2)} 人</b><span>${y.slice(0, 4)} 年是 ${(pop[0] / d.households[0]).toFixed(2)} 人</span></div><div><span>65 歲以上</span><b>${old.toFixed(1)}%</b><span>${y.slice(0, 4)} 年是 ${was.toFixed(1)}%</span></div></div><svg class="sup" data-t="trend" data-c="${c}" role="img" aria-label="${c}戶數與人口，和 ${ym(y)}相比的變化"></svg></div>`;
  }).join('')}</div>${FOLKS.periods.includes('2025-03') ? '<p>2025 年 2、3、5 月戶數突然多出一截，新北特別明顯。當時房屋稅改為自住房屋要設戶籍，期限是 <a target="_blank" rel="noopener" href="https://www.etax.nat.gov.tw/etwmain/announcement/news/RPvYRgz">3 月 24 日</a>，時間相符，所以那段增加不一定是真的多了住戶。</p>' : ''}<small><a target="_blank" rel="noopener" href="${FOLKS.source_url}">內政部戶政司 ↗</a>　${ym(y)}到 ${ym(FOLKS.periods[n])}</small><br><button id="ftrend" style="margin-top:12px">下載每月 CSV</button>`);
}
const FOLKSORT = { net: '依遷入淨額排序', house: '依戶數變化排序', old: '依 65 歲以上比率排序', n: '依戶數排序' };
function folkRows() {
  const i = FOLKS.points.length - 1, last = FOLKS.points[i], back = FOLKS.points.indexOf(`${+last.slice(0, 4) - 1}${last.slice(4)}`), prev = back >= 0 ? back : i - 1; // 一年前的同月沒有就用前一個 12 月
  const rows = Object.entries(FOLKS.districts).filter(([a]) => FOLK.city === 'all' || cityOf(a) === FOLK.city).map(([a, d]) => { const p = heads(d), net = d.recent && d.recent.in != null && d.recent.out != null ? d.recent.in - d.recent.out : null; return { a, h: d.households[i], size: p[i] / d.households[i], house: turn(d.households[i], d.households[prev]), net, per: net == null ? null : net / p[i] * 1000, old: d.old[i] / p[i] * 100, n: d.households[i] }; });
  const k = FOLK.sort2 || 'net', key = { net: 'per', house: 'house', old: 'old', n: 'n' }[k];
  return { prev, rows: rows.sort((x, y) => (y[key] ?? -1e9) - (x[key] ?? -1e9)) };
}
function folkTable() {
  const { prev, rows } = folkRows(), r = FOLKS.recent;
  return group('各行政區的人口動向', `<div class="tools" style="margin-top:12px"><select id="fsort" aria-label="排序">${Object.entries(FOLKSORT).map(([k, t]) => `<option value="${k}" ${k === (FOLK.sort2 || 'net') ? 'selected' : ''}>${t}</option>`).join('')}</select><button id="ftab">下載這張表 CSV</button></div><div class="fit slim">${table(['行政區', '戶數', '每戶人數', '戶數變化', '淨遷入', '每千人淨遷入', '65 歲以上'], rows.map(x => [x.a, f(x.h), x.size.toFixed(2), `<span class="${cl(x.house)}">${grow(x.house)}</span>`, signed(x.net), `<b class="${cl(x.per)}">${signed(x.per, 1)}</b>`, x.old.toFixed(1) + '%']))}</div>
<p>${r ? `淨遷入是 ${ym(r.from)}到 ${ym(r.to)}遷入減遷出的人數，包含同市其他區，不含在同一區內搬家。` : ''}戶數變化是和 ${ym(FOLKS.points[prev])}相比。戶籍不一定等於實際居住地，學區和設籍福利也會影響遷徙。</p><small><a target="_blank" rel="noopener" href="${FOLKS.moves_url || FOLKS.source_url}">內政部戶政司 ↗</a>　${ym(FOLKS.points.at(-1))}底</small>`);
}
// 兩市並排的折線圖，刻度相同。lines(城市) 回傳 [{ name, color, v, say }]；相對變化圖顯示正負號，say 是提示裡的原始數字。
// cut 是制度改變的第一期：線在這裡斷開並畫虛線，前後不相連；單獨一期畫成圓點。
function folkCharts(kind, T, lines, { step, rel = true, cut = -1 }) {
  const n = T.length, sets = Object.fromEntries(FOLK.cities.map(c => [c, lines(c)])), vals = Object.values(sets).flatMap(l => l.flatMap(x => nums(x.v)));
  while (vals.length && (Math.max(...vals) - Math.min(0, ...vals)) / step > 8) step *= 2;
  const hi = Math.max(step, Math.ceil(Math.max(...vals) / step) * step), lo = Math.min(0, Math.floor(Math.min(...vals) / step) * step), H = 210, up = 14, dn = 24, lf = 48, rt = 8, pct = (v, d) => (rel ? signed(v, d) : v.toFixed(d)) + '%';
  document.querySelectorAll(`#page svg.sup[data-t="${kind}"]`).forEach(s => {
    const set = sets[s.dataset.c], W = Math.max(s.getBoundingClientRect().width, 260), st = (W - lf - rt) / n, x = i => lf + (i + .5) * st, y = v => up + (H - up - dn) * (hi - v) / (hi - lo);
    let g = ''; for (let q = lo; q <= hi; q += step) g += `<line x1="${lf}" x2="${W}" y1="${y(q)}" y2="${y(q)}" stroke="var(--${q ? 'line' : 'mute'})"/><text x="${lf - 6}" y="${y(q) + 4}" text-anchor="end">${pct(q, 0)}</text>`;
    const years = T.map((p, i) => [p, i]).filter(([p]) => p.length === 4 || /(-01|H1)$/.test(p)), skip = Math.ceil(years.length * 40 / (W - lf)); years.forEach(([p, i], j) => { if (j % skip === 0 && lf + i * st < W - 30) g += `<text x="${lf + i * st}" y="${H - 6}">${p.slice(0, 4)}</text>`; });
    for (const l of set) { let pen = 'M', path = ''; l.v.forEach((v, i) => { if (i === cut) pen = 'M'; if (v == null) { pen = 'M'; return; } if (cut >= 0 && (i === cut || l.v[i - 1] == null) && (i + 1 === cut || l.v[i + 1] == null)) g += `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="4" fill="${l.color}"/>`; path += `${pen}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; pen = 'L'; }); g += `<path d="${path}" fill="none" stroke="${l.color}" stroke-width="2" stroke-linejoin="round"/>`; }
    if (cut > 0) g += `<line x1="${lf + cut * st}" x2="${lf + cut * st}" y1="${up}" y2="${H - dn}" stroke="var(--mute)" stroke-dasharray="4 3"/><text x="${lf + cut * st - 4}" y="${H - dn - 6}" text-anchor="end">新制</text>`;
    s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.innerHTML = g + `<line class="x" y1="${up}" y2="${H - dn}" stroke="var(--mute)" visibility="hidden"/>`;
    const m = s.querySelector('.x');
    s.onpointermove = e => { const i = Math.max(0, Math.min(n - 1, Math.floor((e.clientX - s.getBoundingClientRect().left - lf) / st))); m.setAttribute('x1', x(i)); m.setAttribute('x2', x(i)); m.setAttribute('visibility', 'visible'); tip(e, `<b>${s.dataset.c}</b> ${T[i][4] === 'H' ? yh(T[i]) : ym(T[i])}<br>` + set.map(l => `${l.name} ${l.v[i] == null ? '缺資料' : l.say ? `${l.say(i)}（${pct(l.v[i], 1)}）` : pct(l.v[i], 1)}`).join('<br>')); };
    s.onpointerleave = () => { tip(); m.setAttribute('visibility', 'hidden'); };
  });
}
const folkAgain = id => { render(); $(id)?.focus(); };
function folkDraw() {
  if ($('fmap')) {
    const s = folkSales(), own = g => FOLK.city === 'all' || CITY[g.c] === FOLK.city, map = $('fmap'), k = 640 / (map.getBoundingClientRect().width || 640), fs = 13 * k, put = [];
    const both = [...(FOLKS.sales.transfers ? [['transfers', '買賣移轉（年）']] : []), ...(FOLKS.sales.deals ? [['deals', '中古屋成交（近 12 個月）']] : [])];
    seg('fwhat', both, s.what, x => { FOLK.what = x; render(); }); seg('fcity', [['all', '全部'], ...FOLK.cities.map(c => [c, c])], FOLK.city, x => { FOLK.city = x; render(); });
    if ($('fyear')) $('fyear').onchange = e => { FOLK.year = e.target.value; folkAgain('fyear'); };
    let h = HATCH + geo.map(g => own(g) ? `<path d="${g.p}" data-a="${g.n}" fill="${s.now[g.n] ? `var(--s${s.cuts.filter(c => s.now[g.n][2] >= c).length})` : 'url(#hatch)'}"/>` : `<path class="o" d="${g.p}"/>`).join('');
    for (const g of geo.filter(own).sort((a, b) => (s.now[b.n]?.[2] ?? 0) - (s.now[a.n]?.[2] ?? 0))) { const t = short(g.n), w = t.length * fs + 4 * k, q = [g.x[0] - w / 2, g.x[1] - fs / 2, g.x[0] + w / 2, g.x[1] + fs]; if (put.some(p => p[0] < q[2] && p[2] > q[0] && p[1] < q[3] && p[3] > q[1])) continue; put.push(q); h += `<text x="${g.x[0]}" y="${g.x[1] + fs * .35}" style="font-size:${fs}px;stroke-width:${3 * k}px">${t}</text>`; }
    map.innerHTML = h;
    map.onpointermove = e => { const a = e.target.dataset.a, v = a && s.now[a]; tip(e, a ? `<b>${a}</b><br>${v ? `每千戶 ${v[2].toFixed(1)} ${s.unit}<br>${f(v[0])} ${s.unit}，平均 ${f(v[1])} 戶` : '缺資料'}` : ''); };
    map.onpointerleave = () => tip();
    $('fcsv').onclick = () => moveSave(`per-1000-households-${s.what}-${s.tag}.csv`, [['城市', '行政區', '每千戶', s.name + s.unit + '數', '平均戶數'], ...Object.keys(FOLKS.districts).map(a => [cityOf(a), a, ...(s.now[a] ? [s.now[a][2], s.now[a][0], s.now[a][1]] : ['', '', ''])])]);
  }
  const T = FOLKS.periods, keys = Object.keys(FOLK.lines), part = Object.fromEntries(FOLK.cities.map(c => [c, { households: FOLKS.cities[c].households, people: heads(FOLKS.cities[c]) }]));
  folkCharts('trend', T, c => keys.map(k => ({ name: FOLK.lines[k][0], color: FOLK.lines[k][1], v: part[c][k].map(x => turn(x, part[c][k][0])), say: i => f(part[c][k][i]) })), { step: 5 });
  if (EARN) earnDraw();
  $('fsort').onchange = e => { FOLK.sort2 = e.target.value; folkAgain('fsort'); };
  $('ftab').onclick = () => moveSave(`people-${FOLKS.points.at(-1).replace('-', '')}.csv`, [['城市', '行政區', '戶數', '每戶人數', '戶數變化%', '近12個月淨遷入', '每千人淨遷入', '65歲以上%'], ...folkRows().rows.map(x => [cityOf(x.a), x.a, x.h, x.size.toFixed(2), x.house?.toFixed(2), x.net, x.per?.toFixed(2), x.old.toFixed(1)])]);
  $('ftrend').onclick = () => { const cols = [['households', '戶數'], ['young', '0到14歲'], ['work', '15到64歲'], ['old', '65歲以上'], ['in', '遷入'], ['out', '遷出']]; moveSave(`people-monthly-${T[0].replace('-', '')}-${T.at(-1).replace('-', '')}.csv`, [['月份', ...FOLK.cities.flatMap(c => cols.map(([, t]) => c + t))], ...T.map((p, i) => [p, ...FOLK.cities.flatMap(c => cols.map(([k]) => FOLKS.cities[c][k][i]))])]); };
}
function folkQuality() {
  const line = (n, t, u) => `<div class="line"><b>${n}</b>　<span class="tag">已接入</span><p>${t}</p><small><a target="_blank" rel="noopener" href="${u}">內政部戶政司 ↗</a></small></div>`;
  return group('人口與家戶', line('雙北 41 區戶數與年齡別人口', `${ym(FOLKS.periods[0])}到 ${ym(FOLKS.periods.at(-1))}，每月。由村里資料加總，每月都和內政部統計處的全市數字核對。`, FOLKS.source_url)
    + (FOLKS.moves_url ? line('雙北 41 區遷入遷出', `${FOLKS.years.length ? FOLKS.years[0] + ' 年起，' : ''}每月。全市的遷入遷出由各區加總，包含同市各區之間的搬遷。`, FOLKS.moves_url) : ''));
}

// ---------- 所得與就業 ----------
const wanY = v => v == null ? '—' : f(Math.round(v / 1e3) / 10) + ' 萬元';
function earnBase() {
  const S = EARN.survey, R = EARN.price; if (!S || !R) return null;
  const years = R.years.filter(y => S.periods.includes(y) && FOLK.cities.every(c => S.values[c]?.median[S.periods.indexOf(y)] != null && R.values[c]?.[R.years.indexOf(y)] != null)), at = (d, a, y) => d[a]?.[y] ?? null; if (years.length < 2) return null;
  return { years, pay: (c, y) => at({ [c]: S.values[c].median }, c, S.periods.indexOf(y)), cost: (c, y) => at(R.values, c, R.years.indexOf(y)) };
}
function earnRows() {
  const T = EARN.tax, R = EARN.price; if (!T || !R) return null;
  const years = T.periods.filter(y => R.years.includes(y)), a = years[0], b = years.at(-1); if (years.length < 2) return null;
  const rows = Object.keys(T.values).filter(x => FOLK.city === 'all' || cityOf(x) === FOLK.city).map(x => { const v = T.values[x].median, pay = turn(v[T.periods.indexOf(b)], v[T.periods.indexOf(a)]), i = R.years.indexOf(a), j = R.years.indexOf(b), n = R.deals[x], cost = !n || n[i] < FOLK.fewPrice || n[j] < FOLK.fewPrice ? null : turn(R.values[x][j], R.values[x][i]); return { a: x, now: v[T.periods.indexOf(b)], pay, cost, gap: cost == null ? null : cost - pay }; }).sort((x, y) => (y.gap ?? -1e9) - (x.gap ?? -1e9));
  return { from: a, to: b, rows };
}
function earnPage() {
  const E = earnBase(), D = earnRows(), J = EARN.jobless; let h = '';
  const col = (t, c) => `<span><i style="background:${c}"></i>${t}</span>`;
  if (E) { const a = E.years[0], b = E.years.at(-1);
    h += group('房價跑得比收入快嗎', `<p>和 ${a} 年相比，中古屋單價與家庭可支配所得各漲了多少。兩者都沒有扣掉物價。</p><div class="key">${col('中古屋單價', 'var(--k0)')}${col('可支配所得', 'var(--k1)')}</div><div class="cols">${FOLK.cities.map(c => { const p = turn(E.cost(c, b), E.cost(c, a)), q = turn(E.pay(c, b), E.pay(c, a)); return `<div><h3 style="margin-top:16px">${c}</h3><div class="facts"><div><span>${b} 年中古屋單價</span><b>${f(E.cost(c, b))} 萬元/坪</b><span>比 ${a} 年 ${grow(p)}</span></div><div><span>${b} 年每戶可支配所得</span><b>${wanY(E.pay(c, b))}</b><span>比 ${a} 年 ${grow(q)}</span></div></div><svg class="sup" data-t="earn" data-c="${c}" role="img" aria-label="${c}中古屋單價與可支配所得，和 ${a} 年相比的變化"></svg></div>`; }).join('')}</div><p>所得是家庭收支調查的中位數，抽樣調查，單一年度的小幅變動不要太在意。單價是各月中位數依成交件數加權的全年平均，會受當年成交的房屋組成影響。</p><small><a target="_blank" rel="noopener" href="${EARN.survey.source_url}">主計總處家庭收支調查 ↗</a>　${b} 年</small><br><button id="earncsv" style="margin-top:12px">下載每年 CSV</button>`); }
  if (D) h += group('各區的房價與所得漲幅', `<p>${D.from} 年到 ${D.to} 年。最後一欄是房價漲幅減所得漲幅，越高代表房價漲得比當地所得快越多。</p>${`<div class="fit">${table(['行政區', D.to + ' 年所得（萬元）', '所得漲幅', '房價漲幅', '差距（百分點）'], D.rows.map(r => [r.a, (r.now / 10).toFixed(1), grow(r.pay), r.cost == null ? '—' : grow(r.cost), `<b>${signed(r.gap, 1)}</b>`]))}</div>`}<p>所得是綜合所得稅每個申報戶的中位數，依戶籍地計算。它不含免稅和分離課稅的所得，也不等於家庭收入，所以金額不要和上面的可支配所得比較。${D.from} 年以前算法不同，不能接在一起。稅務資料大約晚兩年半公布。中古屋成交任一年不到 ${FOLK.fewPrice} 件的區，不計算房價漲幅。</p><small><a target="_blank" rel="noopener" href="${EARN.tax.source_url}">財政部財政資訊中心 ↗</a>　${D.to} 年</small><br><button id="earntab" style="margin-top:12px">下載這張表 CSV</button>`);
  if (J) { const n = J.periods.length - 1; h += group('失業率', `<div class="cols">${FOLK.cities.map(c => { const v = J.values[c].all, d = v[n - 2] == null ? null : Math.round((v[n] - v[n - 2]) * 10) / 10; return `<div><h3 style="margin-top:16px">${c}</h3><div class="big">${v[n].toFixed(1)}<small>%</small></div><p class="mute">${d == null ? '' : d ? `比去年同期${d > 0 ? '高' : '低'} ${Math.abs(d).toFixed(1)} 個百分點` : '和去年同期相同'}　全國 ${J.values['全國'].all[n].toFixed(1)}%</p><svg class="sup" data-t="jobless" data-c="${c}" role="img" aria-label="${c}失業率，最近一期 ${v[n].toFixed(1)}%"></svg></div>`; }).join('')}</div><p>每半年一個數字，是抽樣調查，兩市差 0.1、0.2 個百分點不算有差別。</p><small><a target="_blank" rel="noopener" href="${J.source_url}">主計總處人力資源調查 ↗</a>　${yh(J.periods[n])}</small>`); }
  return h + taxPage() + ownPage();
}
// 自住與非自住房屋（房屋稅使用類別）：2025 年度起自住要設戶籍，前後不能直接比，所以比例圖在那裡斷開，也不算跨越新制的變化。
const TAXNEW = '2025';
const TAXK = [['sole', '全國唯一自住', '1%'], ['self', '其他自住，3 戶以內', '1.2%'], ['welfare', '公益出租', '1.2%'], ['rented', '達標出租、繼承共有', '1.5%～2.4%'], ['unsold2', '建商待售，2 年內', '2%～3.6%'], ['unsold', '建商待售，超過 2 年', '2%～4.8%'], ['other', '其他非自住', '2%～4.8%'], ['uncounted', '不計入全國戶數', '依類別']];
const taxAt = (d, c, k, y) => { const i = d.periods.indexOf(y); return i < 0 ? null : d.values[c][k][i]; };
const taxShare = (d, c, y) => { const a = taxAt(d, c, 'self', y), b = taxAt(d, c, 'other', y); return a == null || b == null ? null : b / (a + b) * 100; };
const taxYears = () => { const X = EARN.housetax; return X.cases.periods.filter(y => X.amount.periods.includes(y) && FOLK.cities.every(c => taxShare(X.cases, c, y) != null && taxShare(X.amount, c, y) != null)); };
const perCase = (n, a) => n ? f(Math.round(a * 1000 / n)) + ' 元' : '—';
function taxPage() {
  const X = EARN.housetax, T = X ? taxYears() : []; if (!T.length) return '';
  const y = T.at(-1), old = T.filter(p => p < TAXNEW).at(-1), fresh = y >= TAXNEW, C = X.cases, A = X.amount, K = X.kinds && [X.kinds.cases, X.kinds.amount].every(d => d.periods.includes(y)) ? X.kinds : null;
  const head = c => `<div class="facts"><div><span>非自住占住家件數</span><b>${taxShare(C, c, y).toFixed(1)}%</b><span>${fresh ? old ? `新制，舊制 ${old} 年度是 ${taxShare(C, c, old).toFixed(1)}%` : '新制' : ''}</span></div><div><span>非自住占住家稅額</span><b>${taxShare(A, c, y).toFixed(1)}%</b><span>${f(Math.round(taxAt(A, c, 'other', y) / 1e4) / 10)} 億元</span></div><div><span>自住，含公益出租</span><b>${f(taxAt(C, c, 'self', y))} 件</b><span>平均每件 ${perCase(taxAt(C, c, 'self', y), taxAt(A, c, 'self', y))}</span></div><div><span>非自住</span><b>${f(taxAt(C, c, 'other', y))} 件</b><span>平均每件 ${perCase(taxAt(C, c, 'other', y), taxAt(A, c, 'other', y))}</span></div></div>`;
  const kinds = c => K ? `<div class="fit taxk">${table(['類別與法定稅率', '件數', '平均每件稅額'], TAXK.map(([k, t, r]) => [`${t}<br><span class="mute">${r}</span>`, f(taxAt(K.cases, c, k, y)), perCase(taxAt(K.cases, c, k, y), taxAt(K.amount, c, k, y))]))}</div>` : '';
  return group('自住與非自住房屋', `<p>${y} 年度的房屋稅，把住家分成自住和非自住。非自住的稅率較高，包括出租、空著和沒有設戶籍的房子。${T.length > 1 ? '線圖是非自住占住家件數的比例。' : ''}</p>${fresh && old ? `<p><b>${TAXNEW} 年度的跳升，不代表突然多了這麼多非自住房屋。</b>新制規定自住要設戶籍，沒設的就改算非自住，所以新制和舊制不能直接比。</p>` : ''}<div class="cols">${FOLK.cities.map(c => `<div><h3 style="margin-top:16px">${c}</h3>${head(c)}${T.length > 1 ? `<svg class="sup" data-t="tax" data-c="${c}" role="img" aria-label="${c}非自住占住家件數的比例，${T[0]} 到 ${y} 年度"></svg>` : ''}${kinds(c)}</div>`).join('')}</div>
<ul class="own"><li>件數是房屋稅的課稅件數，不等於房屋棟數或戶數。</li><li>免稅的房子沒有再分自住或非自住，不算在比例裡。${y} 年度${FOLK.cities.map(c => `${c}有 ${f(taxAt(C, c, 'exempt', y))} 件`).join('，')}。</li><li>${y} 年度是 ${y - 1} 年 7 月到 ${y} 年 6 月。稅額只有房屋稅，不含地價稅。</li>${K ? '<li>法定稅率是全國的範圍，實際稅率由兩市各自訂定。「全國唯一自住」還要房屋現值在一定金額以下，超過的算在其他自住。每件稅額也受房屋大小、屋齡和地段影響，不只看稅率。</li>' : ''}</ul>
<small><a target="_blank" rel="noopener" href="${C.source_url}">財政部財政資訊中心 ↗</a>　${y} 年度${fresh ? '　<a target="_blank" rel="noopener" href="https://www.etax.nat.gov.tw/etwmain/announcement/news/PpKgYrM">財政部說明新制 ↗</a>' : ''}</small><br><button id="taxcsv" style="margin-top:12px">下載每年 CSV</button>`);
}
function taxDraw() {
  const X = EARN.housetax; if (!X || !$('taxcsv')) return;
  const T = taxYears(), C = X.cases, A = X.amount, all = Array.from({ length: +T.at(-1) - +T[0] + 1 }, (_, i) => String(+T[0] + i));
  if (T.length > 1) folkCharts('tax', all, c => [{ name: '非自住占比', color: 'var(--k1)', v: all.map(y => T.includes(y) ? taxShare(C, c, y) : null) }], { step: 5, rel: false, cut: all.indexOf(TAXNEW) });
  const names = [['self', '自住含公益出租'], ['other', '非自住']], sub = X.kinds ? TAXK : [], v = (d, c, k, y) => taxAt(d, c, k, y) ?? '';
  $('taxcsv').onclick = () => moveSave(`house-tax-self-use-${T[0]}-${T.at(-1)}.csv`, [['年度', '制度', '城市', ...names.flatMap(([, t]) => [t + '件數', t + '稅額（千元）']), '非自住占件數%', '免稅件數', ...sub.flatMap(([, t]) => [t.replace('，', '') + '件數', t.replace('，', '') + '稅額（千元）'])],
    ...T.flatMap(y => FOLK.cities.map(c => [y, y >= TAXNEW ? '新制' : '舊制', c, ...names.flatMap(([k]) => [v(C, c, k, y), v(A, c, k, y)]), taxShare(C, c, y).toFixed(2), v(C, c, 'exempt', y), ...sub.flatMap(([k]) => [v(X.kinds.cases, c, k, y), v(X.kinds.amount, c, k, y)])]))]);
}
// 非自住房屋持有人數：兩市各自歸戶，不能相加。戶數只算非自住的房子，所以不稱為多屋族。
const OWN = [['h1', '1 戶'], ['h2', '2 戶'], ['h3', '3 戶'], ['h4', '4 戶'], ['h5', '5 戶以上']];
const ownSum = (c, i, from = 0) => OWN.slice(from).reduce((s, [k]) => s + EARN.owners.values[c][k][i], 0);
function ownPage() {
  const O = EARN.owners; if (!O) return '';
  const n = O.periods.length - 1, a = O.periods[0], b = O.periods[n], fact = (t, c, from) => `<div><span>${t}</span><b>${f(ownSum(c, n, from))} 人</b><span>${n ? `比 ${a} 年度 ${grow(turn(ownSum(c, n, from), ownSum(c, 0, from)))}` : ''}</span></div>`;
  return group('非自住房屋持有人數', `<p>${b} 年度，名下有「非自住」住家用房屋的人，也就是房屋稅不是按自住或公益出租課的房子。${n ? `線圖是人數和 ${a} 年度相比的變化。` : ''}</p>${n ? `<div class="key">${swatch('var(--k0)', '只有 1 戶的人')}${swatch('var(--k1)', '有 2 戶以上的人')}</div>` : ''}<div class="cols">${FOLK.cities.map(c => `<div><h3 style="margin-top:16px">${c}</h3><div class="facts">${fact('全部', c, 0)}${fact('2 戶以上', c, 1)}${fact('5 戶以上', c, 4)}</div>${n ? `<svg class="sup" data-t="own" data-c="${c}" role="img" aria-label="${c}非自住房屋持有人數，和 ${a} 年度相比的變化"></svg>` : ''}</div>`).join('')}</div>
<div class="fit">${table(['持有戶數', ...FOLK.cities.flatMap(c => [c, `比 ${a}`])], OWN.map(([k, t]) => [t, ...FOLK.cities.flatMap(c => { const v = O.values[c][k]; return [f(v[n]), n ? grow(turn(v[n], v[0])) : '—']; })]))}</div>
<ul class="own"><li>戶數只算非自住的房子，不含自住的。所以「1 戶」的人可能另外還有自己住的房子。</li><li>兩市分開統計，在兩市都有房子的人各算一次，所以兩個數字不能相加。在其他縣市的房子也不算在內。</li><li>不含公司等法人持有的房屋，也不含多人共有的房屋。</li><li>${b} 年度是 ${b - 1} 年 7 月到 ${b} 年 6 月。財政部從 2025 年度起只公布全國數字，兩市的資料停在 2024 年度。</li></ul>
<small><a target="_blank" rel="noopener" href="${O.source_url}">財政部財政資訊中心 ↗</a>　${b} 年度</small><br><button id="owncsv" style="margin-top:12px">下載每年 CSV</button>`);
}
function ownDraw() {
  const O = EARN.owners; if (!O) return;
  if (O.periods.length > 1) folkCharts('own', O.periods, c => [['只有 1 戶', 'var(--k0)', i => O.values[c].h1[i]], ['2 戶以上', 'var(--k1)', i => ownSum(c, i, 1)]].map(([name, color, get]) => ({ name, color, v: O.periods.map((_, i) => turn(get(i), get(0))), say: i => f(get(i)) + ' 人' })), { step: 10 });
  $('owncsv').onclick = () => moveSave(`non-owner-occupied-home-owners-${O.periods[0]}-${O.periods.at(-1)}.csv`, [['年度', '城市', '合計（人）', ...OWN.map(([, t]) => t)], ...O.periods.flatMap((p, i) => FOLK.cities.map(c => [p, c, ownSum(c, i), ...OWN.map(([k]) => O.values[c][k][i])]))]);
}
function earnDraw() {
  taxDraw(); ownDraw();
  const E = earnBase(), J = EARN.jobless, D = earnRows();
  if (E) {
    const a = E.years[0];
    folkCharts('earn', E.years, c => [['中古屋單價', 'var(--k0)', y => E.cost(c, y), v => f(v) + ' 萬元/坪'], ['可支配所得', 'var(--k1)', y => E.pay(c, y), wanY]].map(([name, color, get, show]) => ({ name, color, v: E.years.map(y => turn(get(y), get(a))), say: i => show(get(E.years[i])) })), { step: 10 });
    $('earncsv').onclick = () => { const S = EARN.survey, R = EARN.price, years = [...new Set([...S.periods, ...R.years])].sort(), at = (l, v, y) => v?.[l.indexOf(y)] ?? ''; moveSave(`income-and-price-${years[0]}-${years.at(-1)}.csv`, [['年份', ...FOLK.cities.flatMap(c => [c + '可支配所得中位數（元）', c + '可支配所得平均數（元）', c + '中古屋單價（萬元/坪）'])], ...years.map(y => [y, ...FOLK.cities.flatMap(c => [at(S.periods, S.values[c].median, y), at(S.periods, S.values[c].mean, y), at(R.years, R.values[c], y)])])]); };
  }
  if (D) $('earntab').onclick = () => moveSave(`district-income-${D.from}-${D.to}.csv`, [['城市', '行政區', D.to + '年申報所得中位數（千元）', '所得漲幅%', '房價漲幅%', '差距（百分點）'], ...D.rows.map(r => [cityOf(r.a), r.a, r.now, r.pay?.toFixed(1), r.cost?.toFixed(1), r.gap?.toFixed(1)])]);
  if (J) folkCharts('jobless', J.periods, c => [{ name: '失業率', color: 'var(--k1)', v: J.values[c].all }], { step: 1, rel: false });
}
function earnQuality() {
  const line = (n, t, d, org) => d ? `<div class="line"><b>${n}</b>　<span class="tag">已接入</span><p>${t}</p><small><a target="_blank" rel="noopener" href="${d.source_url}">${org} ↗</a></small></div>` : '', { survey: S, tax: T, jobless: J, owners: O, housetax: X } = EARN, C = X?.cases;
  return group('所得與就業', line('兩市每戶可支配所得', S && `${ym(S.periods[0])}到 ${ym(S.periods.at(-1))}，每年一次，抽樣調查，沒有行政區數字。`, S, '主計總處') + line('41 區每個申報戶所得', T && `${ym(T.periods[0])}到 ${ym(T.periods.at(-1))}，每年一次。更早的算法不同，不收錄。`, T, '財政部財政資訊中心') + line('兩市失業率', J && `${yh(J.periods[0])}到${yh(J.periods.at(-1))}，每半年一次，沒有行政區數字。`, J, '主計總處') + line('兩市非自住房屋持有人數', O && `${O.periods[0]} 到 ${O.periods.at(-1)} 年度，沒有行政區數字。財政部從 2025 年度起只公布全國數字，不再分縣市。`, O, '財政部財政資訊中心') + line('兩市自住與非自住房屋', C && `${C.periods[0]} 到 ${C.periods.at(-1)} 年度的房屋稅件數與稅額，每年一次，沒有行政區數字。${C.periods.at(-1) >= TAXNEW ? '2025 年度起自住要設戶籍，不能和以前直接比。' : ''}`, C, '財政部財政資訊中心'));
}

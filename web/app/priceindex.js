'use strict';
// 價格指數頁：兩市官方住宅價格指數。資料取自 /api/v1/index。
// 台北 107 年（2018）＝100，新北 114 年（2025）＝100，數值不能直接相比；只有「兩市走勢」一張圖把新北換算成 2018 年平均＝100。
// 共用 app.js 的 rate、cl、tip、ym、mean、group、table、seg，supply.js 的 grow、ends，與 transfers.js 的 moveSave。
const baseName = s => typeof s.base === 'number' ? s.base + ' 年' : s.base.replace(/ 月$/, ' 月');
let N = null; // 沒有資料時不出現這一頁
const IDX = { years: 10, view: 'td', base: '2018', cities: CITIES.map(c => [ID[c], c, COLOR[c]]),
  kinds: { taipei: [['大樓', 'var(--k1)'], ['公寓', 'var(--k0)'], ['小宅', 'var(--k2)']], ntpc: [['大樓', 'var(--k1)'], ['公寓', 'var(--k0)']], tainan: [['大樓', 'var(--k1)'], ['透天', 'var(--k0)']], taoyuan_official: [['大樓', 'var(--k1)', '全市']] },
  org: { taipei: '臺北市政府地政局', ntpc: '新北市政府地政局', tainan: '臺南市政府地政局', hsinchu: '新竹市政府地政處', ...Object.fromEntries(CITY.filter(c => EST.includes(c)).map(c => [ID[c], '本站用實價登錄推估'])), taoyuan_official: '桃園市政府地政局' }, page: 'https://i.land.ntpc.gov.tw/iland/index.php/market-analysis/hpi/hpi-search' };
const ZONES = ['板橋土城', '中和永和', '三重蘆洲', '新莊', '新店', '樹林三峽鶯歌', '汐止', '淡水'], PROJECTS = ['新成屋', '北大特區', '淡海新市鎮', '林口新市鎮', '副都心及頭前重劃區'];
// 有官方指數、但年份不夠長或只含一類住宅的城市：數字看官方的，長期走勢的線仍用本站推估。
const idxOff = k => N[k + '_official'] && IDX.org[k + '_official'] ? k + '_official' : k;
const idxOrg = k => k.startsWith('taoyuan_official') ? IDX.org.taoyuan_official : k === 'hsinchu_official' ? IDX.org.hsinchu : IDX.org[k.split('_')[0]];
// 表格的看法：[按鈕, 數列, 要列的項目, 第一欄名稱]
const VIEWS = { td: ['台北 12 區', 'taipei_districts', s => Object.keys(s.values).filter(k => k !== '台北市'), '行政區'], nz: ['新北次分區', 'ntpc', () => ZONES, '次分區'],
  np: ['新北新成屋與開發區', 'ntpc_quarter', () => PROJECTS, '項目'], td2: ['台南各區', 'tainan_districts', s => Object.keys(s.values), '地區'], ho: ['新竹市官方指數', 'hsinchu_official', s => Object.keys(s.values), '算法'],
  ty: ['桃園官方每月', 'taoyuan_official', s => Object.keys(s.values), '地區'], tq: ['桃園官方每季', 'taoyuan_official_quarter', s => Object.keys(s.values), '地區'], nm: ['新北捷運沿線', 'ntpc_quarter', s => Object.keys(s.values).filter(k => !PROJECTS.includes(k)), '路線'] };
const pt = v => v == null ? '—' : v.toFixed(2);
const isQs = s => idxPer(s) === 4, estTag = s => s.est ? '<span class="tag wait">推估</span>' : '';
const idxPer = s => s.periods.at(-1)[4] === 'Q' ? 4 : 12;
const idxFrom = s => IDX.years ? Math.max(0, s.periods.length - IDX.years * idxPer(s)) : 0;
const idxSource = k => k.startsWith('ntpc') ? IDX.page : N[k].source_url;

// 新北換算成 2018 年平均＝100，才能和台北畫在同一張圖。
function idxCommon(k) {
  const s = N[k], v = s.values['全市'], b = mean(v.filter((_, i) => s.periods[i].startsWith(IDX.base)));
  return v.map(x => x == null ? null : x / b * 100);
}
function idxRow(s, name) {
  const v = s.values[name], i = ends(v), y = idxPer(s), peak = Math.max(...v.filter(x => x != null)), at = v.indexOf(peak);
  return { name, v: v[i], prev: rate(v[i - 1], v[i], 0), year: rate(v[i - y], v[i], 0), five: rate(v[i - 5 * y], v[i], 0), peak: rate(peak, v[i], 0), when: s.periods[at], top: at === i };
}
const idxPct = c => `<span class="${Math.abs(c) < .05 ? '' : cl(c)}">${grow(c)}</span>`;
function idxWhy() {
  return IDX.cities.map(([city, c]) => { const k = idxOff(city), r = idxRow(N[k], '全市'); return `${c} ${ym(N[k].periods.at(-1))}${isQs(N[k]) ? '比去年同季' : '比去年同月'}${r.year == null ? '缺比較期' : Math.abs(r.year) < .05 ? '持平' : `${r.year > 0 ? '漲' : '跌'} ${Math.abs(r.year).toFixed(1)}%`}`; }).join('，') + '。';
}
function idxPage() {
  const key = l => `<div class="key">${l.map(([n, c]) => `<span><i style="background:${c}"></i>${n}</span>`).join('')}</div>`;
  const facts = ([city, c]) => { const k = idxOff(city), s = N[k], r = idxRow(s, '全市'); return `<div><h3 style="margin-top:16px">${c}　${ym(s.periods.at(-1))} ${estTag(s)}</h3><div class="big">${pt(r.v)}<small>點</small></div><p class="mute">${baseName(s)}＝100　${isQs(s) ? '比去年同季' : '比去年同月'} <b class="${cl(r.year)}">${grow(r.year)}</b>　${isQs(s) ? '比上季' : '比上月'} <b class="${cl(r.prev)}">${grow(r.prev)}</b></p><p class="mute">${r.top ? `目前是 ${s.periods[0].slice(0, 4)} 年以來最高` : `最高是 ${ym(r.when)}，現在比那時 <b class="${cl(r.peak)}">${grow(r.peak)}</b>`}</p>${k === city ? '' : `<p class="mute">官方指數只含住宅大樓，最近兩個月是試編值。${isQs(N[city]) ? '含各類中古屋的' : ''}本站推估指數到 ${ym(N[city].periods.at(-1))}，比去年同季 ${grow(idxRow(N[city], '全市').year)}。</p>`}</div>`; };
  const kinds = ([city, c]) => { const k = idxOff(city), s = N[k]; if (!IDX.kinds[k]) return `<div><h3 style="margin-top:16px">${c}</h3>${LACK(`${c}沒有分類住宅的價格指數。各房型的單價中位數可以看<a href="#types">房型價格</a>。`)}</div>`; return `<div><h3 style="margin-top:16px">${c}（${baseName(s)}＝100）</h3>${key(IDX.kinds[k])}<svg class="sup" data-i="${k}" role="img" aria-label="${c}各類住宅的價格指數"></svg><div class="fit">${table(['住宅類型', '指數', '比上月', '比去年同月', '比五年前'], IDX.kinds[k].map(([n, , v]) => { const r = idxRow(s, v || n); return [n, pt(r.v), idxPct(r.prev), idxPct(r.year), idxPct(r.five)]; }))}</div></div>`; };
  return `<div class="bar" style="padding-top:24px"><p class="mute">指數把房子的條件固定，看同樣的房子貴了多少。中位數會受當月賣了哪些房子影響，指數比較不會。</p><div class="seg" id="irange" role="group" aria-label="期間"></div></div>`
    + group('兩市走勢', `<div class="cols">${IDX.cities.map(facts).join('')}</div><p style="margin-top:16px">${CITIES.length > 1 ? '各縣市的指數各自編製，基準不同，上面的點數不能直接比高低。下圖都換算成 2018 年平均為 100，只比漲跌幅度。' : '下圖換算成 2018 年平均為 100，只看漲跌幅度。'}${CITIES.some(c => EST.includes(c)) ? `標「推估」的是本站用實價登錄中古屋單價，固定各行政區的比重算出來的，每一點是近四季，不是官方指數。${N.taoyuan_official ? '桃園市官方指數從 2020 年 7 月才有，換算不到 2018 年，所以圖上的線用推估的。' : ''}` : ''}</p>${key(IDX.cities.map(([, c, x]) => [c, x]))}<svg class="sup" data-i="both" role="img" aria-label="兩市全市住宅價格指數，2018 年平均為 100"></svg>${CITY.includes('新北市') ? '<p>新北單月起伏較大，看方向請以幾個月為準。</p>' : ''}<small>${[...new Set(IDX.cities.flatMap(([k]) => [...new Set([idxOff(k), k])]).map(k => `<a target="_blank" rel="noopener" href="${idxSource(k)}">${IDX.org[k]} ↗</a>`))].join('　')}</small><br><button id="idxcsv" style="margin-top:12px">下載每月 CSV</button>`)
    + group('各類住宅的價格指數', `<p>大樓、公寓、小宅各有自己的房價指數，看哪一類住宅漲得多。${CITY.includes('新北市') ? '新北市沒有公布小宅。' : ''}</p><div class="cols">${IDX.cities.map(kinds).join('')}</div>`)
    + idxAreas()
    + costBlock(); // 不是房價，放在所有房價指數之後
}
const idxViews = () => Object.entries(VIEWS).filter(([, v]) => N[v[1]]);
function idxPick() {
  const list = idxViews(); if (!list.length) return null; const k = list.some(([x]) => x === IDX.view) ? IDX.view : list[0][0], [name, key, names, head] = VIEWS[k], s = N[key];
  return { k, name, key, s, head, rows: names(s).map(n => idxRow(s, n)).sort((a, b) => (b.year ?? -1e9) - (a.year ?? -1e9)) };
}
function idxAreas() {
  const lost = CITIES.filter(c => !['台北市', '新北市', '台南市'].includes(c) && !(c === '桃園市' && N.taoyuan_official)), miss = lost.length ? LACK(`${lost.join('、')}沒有各行政區的價格指數。各區的單價和漲跌可以看<a href="#overview">市場總覽</a>和<a href="#types">房型價格</a>。`) : ''; if (!idxPick()) return group('分區', miss);
  const { k, key, s, head, rows } = idxPick(), q = idxPer(s) === 4, note = { td: '台北各區每季公布一次。', nz: '新北官方每月只公布這 8 個次分區，沒有 29 區各自的指數。', np: '每季公布一次。', nm: '每季公布一次。', td2: '', ho: '新竹市政府公布的指數只有全市，分成單季和四季滾動兩種算法。', ty: '只含住宅大樓。官方每月只公布全市和這 3 區，最近兩個月是試編值，之後會調整。', tq: '只含住宅大樓，全市和 7 個區每季公布一次，其他區沒有每季指數。' }[k];
  return group('分區', `<div class="bar" style="margin-top:12px;justify-content:flex-start"><div class="seg" id="iview" role="group" aria-label="分區" style="flex-wrap:wrap"></div></div><div class="fit names">${table([head, '指數', q ? '比上季' : '比上月', q ? '比去年同季' : '比去年同月', '比五年前', '比最高點'], rows.map(r => [r.name, pt(r.v), idxPct(r.prev), idxPct(r.year), idxPct(r.five), r.top ? '最高' : idxPct(r.peak)]))}</div><p>${ym(s.periods.at(-1))}，${baseName(s)}＝100，依一年變化由高到低排列。指數高不代表房價高，只代表從基準年以來漲得多。${note}</p><small><a target="_blank" rel="noopener" href="${idxSource(key)}">${idxOrg(key)} ↗</a></small><br><button id="idxtab" style="margin-top:12px">下載這組歷史 CSV</button>${miss}`);
}
// lines：[名稱, 顏色, 數值, 提示用的官方原值]。刻度不從 0 開始，因為看的是相對基準年的變化。
function idxChart(svg, P, lines, note) {
  const W = Math.max(svg.getBoundingClientRect().width, 260), H = 210, up = 14, dn = 24, lf = 40, rt = 8, n = P.length, st = (W - lf - rt) / n;
  const all = lines.flatMap(l => l[2]).filter(v => v != null), span = Math.max(...all) - Math.min(...all), step = [2, 5, 10, 20, 50].find(s => span / s <= 5) || 100;
  const lo = Math.floor(Math.min(...all) / step) * step, hi = Math.max(lo + step, Math.ceil(Math.max(...all) / step) * step), x = i => lf + (i + .5) * st, y = v => H - dn - (H - up - dn) * (v - lo) / (hi - lo);
  let g = ''; for (let t = lo; t <= hi; t += step) g += `<line x1="${lf}" x2="${W}" y1="${y(t)}" y2="${y(t)}" stroke="${t === 100 ? 'var(--mute)' : 'var(--line)'}"/><text x="${lf - 6}" y="${y(t) + 4}" text-anchor="end">${t}</text>`;
  const years = P.map((p, i) => [p, i]).filter(([p]) => /(-01|Q1)$/.test(p)), skip = Math.ceil(years.length * 40 / (W - lf));
  years.forEach(([p, i], j) => { if (j % skip === 0 && lf + i * st < W - 30) g += `<text x="${lf + i * st}" y="${H - 6}">${p.slice(0, 4)}</text>`; });
  for (const [, color, v] of lines) { let pen = 'M', path = ''; v.forEach((a, i) => { if (a == null) { pen = 'M'; return; } path += `${pen}${x(i).toFixed(1)} ${y(a).toFixed(1)}`; pen = 'L'; }); g += `<path d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`; }
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = g + `<line class="x" y1="${up}" y2="${H - dn}" stroke="var(--mute)" visibility="hidden"/>`;
  const l = svg.querySelector('.x');
  svg.onpointermove = e => {
    const i = Math.max(0, Math.min(n - 1, Math.floor((e.clientX - svg.getBoundingClientRect().left - lf) / st)));
    l.setAttribute('x1', x(i)); l.setAttribute('x2', x(i)); l.setAttribute('visibility', 'visible');
    tip(e, `<b>${ym(P[i])}</b><br>` + lines.map(([name, , v]) => `${name} ${v[i] == null ? '尚未公布' : v[i].toFixed(1)}`).join('<br>') + (note ? `<br>${note}` : ''));
  };
  svg.onpointerleave = () => { tip(); l.setAttribute('visibility', 'hidden'); };
}
// 兩市公布進度不同，以較長的期間為準，還沒公布的月份留空。
function idxBoth() {
  const src = IDX.cities.map(([k]) => N[k]), mix = src.some(s => idxPer(s) === 4) && src.some(s => idxPer(s) === 12); // 有的每月、有的每季：每季的放在該季最後一個月，線接起來
  if (mix) return idxMixed();
  const P = [...new Set(IDX.cities.flatMap(([k]) => N[k].periods))].sort();
  return { periods: P, lines: IDX.cities.map(([k, c, color]) => { const v = idxCommon(k), at = new Map(N[k].periods.map((p, i) => [p, i])); return [c, color, P.map(p => v[at.get(p)] ?? null)]; }) };
}
// 每季的指數一年只有 4 點，中間兩個月用直線補，只用來畫線。
function idxMixed() {
  const all = IDX.cities.map(([k, c, color]) => { const s = N[k], v = idxCommon(k); return [c, color, idxPer(s) === 12 ? new Map(s.periods.map((p, i) => [p, v[i]])) : new Map(s.periods.flatMap((p, i) => { const y = +p.slice(0, 4), m = +p[5] * 3, at = j => { const t = y * 12 + m - 1 - j; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`; }, b = v[i - 1] ?? null; return [[at(0), v[i]], ...(b == null || v[i] == null ? [] : [[at(1), v[i] - (v[i] - b) / 3], [at(2), v[i] - (v[i] - b) * 2 / 3]])]; }))]; });
  const P = [...new Set(all.flatMap(l => [...l[2].keys()]))].sort(); return { periods: P, lines: all.map(([c, color, m]) => [c, color, P.map(p => m.get(p) ?? null)]) };
}
function idxDraw() {
  seg('irange', [[5, '近 5 年'], [10, '近 10 年'], [0, CITY.includes('台北市') || CITY.includes('台南市') ? '2012 年起' : '全部']], IDX.years, x => { IDX.years = +x; render(); });
  if (idxPick()) seg('iview', idxViews().map(([k, v]) => [k, v[0]]), idxPick().k, x => { IDX.view = x; render(); });
  document.querySelectorAll('svg.sup').forEach(svg => {
    const k = svg.dataset.i, s = k === 'both' ? idxBoth() : N[k], from = idxFrom(s), lines = k === 'both' ? s.lines : IDX.kinds[k].map(([n, c, v]) => [n, c, s.values[v || n]]);
    idxChart(svg, s.periods.slice(from), lines.map(([n, c, v]) => [n, c, v.slice(from)]), k === 'both' ? '2018 年平均＝100' : '');
  });
  costDraw();
  const save = (name, P, cols) => moveSave(`${name}-${P[0].replace('-', '')}-${P.at(-1).replace('-', '')}.csv`, [['期別', ...cols.map(c => c[0])], ...P.map((p, i) => [p, ...cols.map(c => c[1][i])])]);
  $('idxcsv').onclick = () => { const { periods: P, lines } = idxBoth(); save('price-index', P, [...IDX.cities.flatMap(([k, c]) => ['全市', ...(IDX.kinds[k] || []).map(x => x[0])].map(n => [`${c}${n}（${baseName(N[k])}=100${N[k].est ? '，推估' : ''}）`, P.map(p => N[k].values[n][N[k].periods.indexOf(idxPer(N[k]) === 4 && p[4] === '-' ? `${p.slice(0, 4)}Q${Math.ceil(+p.slice(5) / 3)}` : p)])])), ...lines.filter(l => l[0] === '新北市').map(l => ['新北市全市（換算2018=100）', l[2].map(v => v?.toFixed(2))])]); };
  if ($('idxtab')) $('idxtab').onclick = () => { const { k, s, rows } = idxPick(); save({ td: 'price-index-taipei-districts', nz: 'price-index-newtaipei-zones', np: 'price-index-newtaipei-projects', nm: 'price-index-newtaipei-mrt', td2: 'price-index-tainan-districts', ho: 'price-index-hsinchu-official', ty: 'price-index-taoyuan-official', tq: 'price-index-taoyuan-official-quarter' }[k], s.periods, rows.map(r => [`${r.name}（${baseName(s)}=100）`, s.values[r.name]])); };
}
function idxQuality() {
  const line = (n, k, t) => N[k] ? `<div class="line"><b>${n}</b>　<span class="tag">已接入</span><p>${ym(N[k].periods[0])}到 ${ym(N[k].periods.at(-1))}，${baseName(N[k])}＝100。${N[k].est ? '本站推估，不是官方指數。' : ''}${t}</p><small><a target="_blank" rel="noopener" href="${idxSource(k)}">${idxOrg(k)} ↗</a></small></div>` : '';
  return group('住宅價格指數', line('台北市每月', 'taipei', '全市、大樓、公寓、小宅。') + line('台北市 12 區每季', 'taipei_districts', '') + line('新北市每月', 'ntpc', '全市、大樓、公寓與 8 個次分區。官方每季重算，舊月份的數字也會跟著改。') + line('新北市每季', 'ntpc_quarter', '新成屋、4 個整體開發區與 8 段捷運沿線。') + NEWS.map(c => line(c, ID[c], '')).join('') + line('台南市各區每月', 'tainan_districts', '') + line('新竹市官方每季', 'hsinchu_official', '') + line('桃園市官方每月', 'taoyuan_official', '只含住宅大樓，全市與桃園、中壢、龜山 3 區。每月重編，舊月份的數字也會跟著改。') + line('桃園市官方每季', 'taoyuan_official_quarter', '只含住宅大樓，全市與 7 個區。') + '<p>兩市的標準住宅和基準年不同，不能拿點數直接比高低。</p>');
}

'use strict';
// 公告地價頁：公告土地現值（每年）與公告地價（重新規定地價的年份）的調幅，以及各區平均公告土地現值。資料取自 /api/v1/land。
// 共用 app.js 的 f、cl、tip、group、table、seg、CITY，與 transfers.js 的 moveSave。
let G = null; // 沒有資料時不出現這一頁
const LAND = { city: 0, year: null, cities: CITIES, color: COLOR, change: Object.fromEntries(CITY.map(c => [c, ID[c] + '_land_change'])), avg: Object.fromEntries(CITY.map(c => [c, ID[c] + '_land_avg'])), from: '2011', span: 5,
  links: { 台北市: [['臺北市地政局：調幅', 'https://land.gov.taipei/cp.aspx?n=D797FC5DB1EBDC0E'], ['總額與面積', 'https://data.gov.tw/dataset/132976']], 新北市: [['新北市地政局：調幅', 'https://data.gov.tw/dataset/124333'], ['總額與面積', 'https://i.land.ntpc.gov.tw/landsar/landsta/']], 基隆市: [['基隆市政府地政處：各區調幅', 'https://data.gov.tw/']], 台南市: [['臺南市政府地政局：各區調幅', 'https://data.tainan.gov.tw/']] } };
const landAt = (m, a, s, y) => { const d = G[m], i = d ? d.periods.indexOf(y) : -1; return i < 0 ? null : d.values[a]?.[s]?.[i] ?? null; };
const landPc = (v, dp = 2) => v == null ? '—' : `<span class="${cl(v)}">${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(dp)}%</span>`;
const perPing = v => v == null ? null : v * 3.305785 / 1e4; // 元/平方公尺 → 萬元/坪
const pingText = v => v == null ? '—' : v < 10 ? v.toFixed(2) : v.toFixed(1);
// 最近 5 次公告土地現值調幅連乘；中間有缺就不算。
function landSum(m, a, y) {
  let k = 1; for (let i = 0; i < LAND.span; i++) { const v = landAt(m, a, 'value', String(+y - i)); if (v == null) return null; k *= 1 + v / 100; }
  return (k - 1) * 100;
}
const landLast = kind => { const d = G.city_land_change; return d.periods.filter((y, i) => LAND.cities.every(c => d.values[c]?.[kind]?.[i] != null)).at(-1); };
function landWhy() {
  const say = (kind, name) => { const y = landLast(kind); return y ? `${y} 年${name}調幅：${LAND.cities.map(c => `${c} ${landPc(landAt('city_land_change', c, kind, y)).replace(/<[^>]+>/g, '')}`).join('，')}。` : ''; };
  return say('value', '公告土地現值') + say('price', '公告地價');
}
function landPage() {
  const has = c => G[LAND.change[c]] || G[LAND.avg[c]];
  return `<div class="bar" style="padding-top:24px"><p class="mute">這是政府公告的地價，用來計稅，不是成交價。每年 1 月 1 日公告。</p></div>`
    + group('兩市調幅', `<div class="cols"><div><h3 style="margin-top:16px">公告土地現值</h3><p class="mute">賣地時用來算土地增值稅，每年公告。</p><svg class="sup" data-g="value" role="img" aria-label="兩市公告土地現值每年調幅"></svg></div><div><h3 style="margin-top:16px">公告地價</h3><p class="mute">持有土地時用來算地價稅。2017 年以前每 3 年公告一次，之後每 2 年一次。</p><svg class="sup" data-g="price" role="img" aria-label="兩市公告地價歷次調幅"></svg></div></div>`
      + `<div class="key">${LAND.cities.map(c => `<span><i style="background:${LAND.color[c]}"></i>${c}</span>`).join('')}</div><p>調幅是和上一次公告比。公告地價隔 2 到 3 年才調一次，不能直接和每年的現值調幅比大小。</p><small><a target="_blank" rel="noopener" href="https://data.gov.tw/dataset/24814">內政部：公告土地現值調幅 ↗</a>　<a target="_blank" rel="noopener" href="https://data.gov.tw/dataset/24812">公告地價調幅 ↗</a></small><br><button id="landcsv" style="margin-top:12px">下載兩市 CSV</button>`)
    + landDistricts();
}
// 行政區表格目前選的城市與年份。
function landPick() {
  const ok = CITY.map(c => !!(G[LAND.change[c]] || G[LAND.avg[c]])), c = LAND.city, city = CITY[c], ch = LAND.change[city], av = LAND.avg[city];
  const years = [...new Set([...(G[ch]?.periods || []), ...(G[av]?.periods || [])])].sort().reverse(), y = years.includes(LAND.year) ? LAND.year : years[0];
  const names = [...new Set([...Object.keys(G[ch]?.values || {}), ...Object.keys(G[av]?.values || {})])];
  const rows = names.map(a => ({ a: a === city ? '全市' : a, value: landAt(ch, a, 'value', y), price: landAt(ch, a, 'price', y), sum: G[ch] ? landSum(ch, a, y) : null, avg: perPing(landAt(av, a, 'urban', y)) }));
  // 公布的全市調幅各年都有；新北沒有各區調幅時，全市那一列仍可由內政部的數字補上。
  const all = rows.find(r => r.a === '全市'); if (all) { all.value ??= landAt('city_land_change', city, 'value', y); all.price ??= landAt('city_land_change', city, 'price', y); all.sum ??= landSum('city_land_change', city, y); }
  const key = G[ch] ? 'value' : 'avg'; rows.sort((p, q) => (q.a === '全市') - (p.a === '全市') || (q[key] ?? -1e9) - (p[key] ?? -1e9));
  return { c, city, ch, av, years, y, rows, ok, key };
}
function landDistricts() {
  const { city, ch, av, years, y, rows, ok, c } = landPick();
  if (!ok[c]) return group('各行政區', `<div class="bar" style="margin-top:12px;justify-content:flex-start"><div class="seg" id="lcity" role="group" aria-label="城市"></div></div>${LACK(`${city}沒有各行政區的公告土地現值調幅和平均現值，目前只有上面的全市調幅。`)}`);
  const cols = [['行政區', r => r.a], ...(G[ch] ? [['現值調幅', r => landPc(r.value)], [`近 ${LAND.span} 年<br>累計`, r => landPc(r.sum, 1)], ['公告地價調幅', r => landPc(r.price)]] : []), ...(G[av] ? [['平均現值<br>萬元/坪', r => `<b>${pingText(r.avg)}</b>`]] : [])];
  return group('各行政區', `<div class="bar" style="margin-top:12px;justify-content:flex-start"><div class="seg" id="lcity" role="group" aria-label="城市"></div><select id="lyear" aria-label="年份">${years.map(k => `<option ${k === y ? 'selected' : ''}>${k}</option>`).join('')}</select></div><div class="fit">${table(cols.map(k => k[0]), rows.map(r => cols.map(k => k[1](r))))}</div>`
    + `<p>${G[ch] ? `依現值調幅由高到低排列。${rows.some(r => r.price != null) ? '' : `${y} 年沒有公告新的公告地價。`}` : `依平均現值由高到低排列。`}</p>`
    + (G[av] ? '' : `<p>${city}各區的平均現值資料不足${rows.some(r => r.price != null) || city !== '台南市' ? '' : '，也沒有各區的公告地價調幅'}。</p>`) + (G[av] ? `<p>平均現值是都市土地的公告土地現值總額除以面積，包含道路、公園和山坡保護區，所以山區多的行政區會偏低。${city === '新北市' && y === '2023' ? '2023 年鶯歌區的原始總額明顯有誤，鶯歌區和全市都不列平均。' : ''}</p>` : '')
    + `<small>${LAND.links[city].map(([n, u]) => `<a target="_blank" rel="noopener" href="${u}">${n} ↗</a>`).join('　')}</small><br><button id="landtab" style="margin-top:12px">下載這張表 CSV</button>`);
}
function landDraw() {
  const d = G.city_land_change;
  document.querySelectorAll('svg.sup[data-g]').forEach(s => {
    const k = s.dataset.g, P = d.periods.filter((y, i) => y >= LAND.from && LAND.cities.some(c => d.values[c]?.[k]?.[i] != null)), V = LAND.cities.map(c => P.map(y => landAt('city_land_change', c, k, y))), all = V.flat().filter(v => v != null); if (!all.length) return;
    const st = [1, 2, 5, 10, 20].find(q => (Math.max(...all, 0) - Math.min(...all, 0)) / q <= 5) || 50, y0 = Math.floor(Math.min(...all, 0) / st) * st, y1 = Math.ceil(Math.max(...all, 0) / st) * st;
    const W = Math.max(s.getBoundingClientRect().width, 260), H = 210, up = 14, dn = 24, lf = 48, rt = 8, w = (W - lf - rt) / P.length, y = v => H - dn - (H - up - dn) * (v - y0) / (y1 - y0), b = Math.min(w * .76 / LAND.cities.length, 22);
    let g = ''; for (let q = y0; q <= y1; q += st) g += `<line x1="${lf}" x2="${W}" y1="${y(q)}" y2="${y(q)}" stroke="var(--${q ? 'line' : 'mute'})"/><text x="${lf - 6}" y="${y(q) + 4}" text-anchor="end">${q < 0 ? '−' : ''}${Math.abs(q)}%</text>`;
    const skip = Math.ceil(P.length * 40 / (W - lf));
    P.forEach((p, i) => {
      const x = lf + (i + .5) * w; if ((P.length - 1 - i) % skip === 0) g += `<text x="${x}" y="${H - 6}" text-anchor="middle">${p}</text>`;
      LAND.cities.forEach((c, j) => { const v = V[j][i]; if (v != null) g += `<rect x="${(x + (j - LAND.cities.length / 2) * b).toFixed(1)}" width="${(b - 1).toFixed(1)}" y="${Math.min(y(v), y(0)).toFixed(1)}" height="${Math.max(Math.abs(y(v) - y(0)), 1).toFixed(1)}" fill="${LAND.color[c]}"/>`; });
    });
    s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.innerHTML = g;
    s.onpointermove = e => { const i = Math.max(0, Math.min(P.length - 1, Math.floor((e.clientX - s.getBoundingClientRect().left - lf) / w))); tip(e, `<b>${P[i]} 年</b><br>` + LAND.cities.map((c, j) => `${c} ${V[j][i] == null ? '缺資料' : (V[j][i] < 0 ? '−' : '+') + Math.abs(V[j][i]).toFixed(2) + '%'}`).join('<br>')); };
    s.onpointerleave = () => tip();
  });
  $('landcsv').onclick = () => moveSave(`land-value-change-${d.periods[0]}-${d.periods.at(-1)}.csv`, [['年', ...LAND.cities.flatMap(c => [c + '公告土地現值調幅%', c + '公告地價調幅%'])], ...d.periods.map(y => [y, ...LAND.cities.flatMap(c => ['value', 'price'].map(k => landAt('city_land_change', c, k, y)))])]);
  const { c, y, rows, ok } = landPick(); seg('lcity', CITY.map((n, i) => [i, n]), c, x => { LAND.city = +x; render(); });
  if (!$('lyear')) return;
  const again = () => { render(); $('lyear')?.focus(); };
  $('lyear').onchange = e => { LAND.year = e.target.value; again(); };
  $('landtab').onclick = () => moveSave(`land-value-${FILE[CITY[c]]}-${y}.csv`, [['行政區', '公告土地現值調幅%', `近${LAND.span}年累計%`, '公告地價調幅%', '都市土地平均公告土地現值（萬元/坪）'], ...rows.map(r => [r.a, r.value, r.sum?.toFixed(2), r.price, r.avg?.toFixed(2)])]);
}
function landQuality() {
  const line = (m, n, t, org, u) => { const d = G[m]; return d ? `<div class="line"><b>${n}</b>　<span class="tag">已接入</span><p>${d.periods[0]} 到 ${d.periods.at(-1)} 年。${t}</p><small><a target="_blank" rel="noopener" href="${u}">${org} ↗</a></small></div>` : ''; };
  return group('公告土地現值與公告地價', line('city_land_change', '兩市調幅', '公告地價從 2013 年開始有資料。', '內政部地政司', 'https://data.gov.tw/dataset/24814') + line('taipei_land_change', '台北市 12 區調幅', '全市平均和內政部的數字相同。', '臺北市政府地政局', LAND.links['台北市'][0][1])
    + line('ntpc_land_change', '新北市 29 區調幅', '全市和內政部的數字相同。2024、2025 年的原始檔把各區的現值調幅排錯了列，已對照各區總額放回正確的行政區。', '新北市政府地政局', LAND.links['新北市'][0][1]) + line('taipei_land_avg', '台北市 12 區平均現值', '全市由各區加總，和內政部的總額相同。', '臺北市政府地政局', LAND.links['台北市'][1][1]) + line('ntpc_land_avg', '新北市 29 區平均現值', '各區加總等於全市。2023 年鶯歌區的原始總額是前一年的 3.35 倍，隔年又恢復，和公布的調幅不符，所以那一年的鶯歌區和全市不收錄。', '新北市政府地政局', LAND.links['新北市'][1][1]) + ['基隆市', '台南市'].filter(c => CITY.includes(c)).map(c => line(LAND.change[c], `${c}各區調幅`, '', `${c}政府`, LAND.links[c][0][1])).join(''));
}

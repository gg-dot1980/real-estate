'use strict';
// 屋齡頁：各行政區已登記建物的屋齡分布。資料取自 /api/v1/ages，每月一期快照，只顯示最新一期。
// 共用 app.js 的 f、ym、tip、seg、group、CITY，geo.js 的 geo，與 transfers.js 的 moveSave。
let AG = null; // 沒有資料時不出現這一頁
const AGES = { from: 30, hole: 10, city: 'all', cut: { 30: ['y30', 'y40', 'y50'], 40: ['y40', 'y50'], 50: ['y50'] }, bands: ['lt10', 'y10', 'y20', 'y30', 'y40', 'y50'],
  show: [['不到 10 年', ['lt10']], ['10 到 29 年', ['y10', 'y20']], ['30 到 39 年', ['y30']], ['40 到 49 年', ['y40']], ['50 年以上', ['y50']]],
  page: { '新北市': 'https://i.land.ntpc.gov.tw/landsar/landsta/', '台北市': 'https://cloud.land.gov.taipei/urland/ur_index.html', '桃園市': 'https://data.tycg.gov.tw/', '台南市': 'https://data.tainan.gov.tw/' } };
const ageSum = (v, l) => l.reduce((s, k) => s + v[k], 0);
const agePct = x => x == null ? '—' : x.toFixed(1) + '%';

// 每區最新一期：n 有屋齡的棟數、old 各門檻比例、none 沒有完工日期的比例（台北分不出來，為 null）。
function ageRows() {
  const make = (a, c, v) => { const n = ageSum(v, AGES.bands), all = n + (v.undated ?? 0); return { a, c, v, n, none: v.undated == null || !all ? null : v.undated / all * 100, old: Object.fromEntries(Object.entries(AGES.cut).map(([k, l]) => [k, n ? ageSum(v, l) / n * 100 : null])) }; };
  const list = [], city = [];
  for (const c of CITY) {
    const d = AG[c]; if (!d) continue;
    const i = d.periods.length - 1, now = Object.entries(d.values).map(([a, v]) => [a, Object.fromEntries(Object.entries(v).map(([k, l]) => [k, l[i]]))]);
    list.push(...now.map(([a, v]) => make(a, c, v)));
    city.push(make(c, c, Object.fromEntries(Object.keys(now[0][1]).map(k => [k, now.reduce((s, [, v]) => s + v[k], 0)]))));
  }
  return { list, city };
}
const ageWhen = () => [...new Set(Object.values(AG).map(d => ym(d.periods.at(-1))))].join('、');
function ageWhy() { return !Object.keys(AG).length ? '各行政區的屋齡資料不足。' : `${ageWhen()}，屋齡 30 年以上的建物：` + ageRows().city.map(r => `${r.a} ${agePct(r.old[30])}`).join('，') + '。'; }
const ageCuts = { 30: [40, 50, 60, 70], 40: [20, 30, 40, 50], 50: [5, 10, 20, 30] };
const ageFill = v => v == null ? 'var(--none)' : `var(--s${ageCuts[AGES.from].filter(c => v >= c).length})`;
const ageBar = r => `<span class="agebar" role="img" aria-label="${AGES.show.map(([t, l]) => `${t} ${agePct(ageSum(r.v, l) / r.n * 100)}`).join('、')}">${AGES.show.map(([, l], i) => `<i style="width:${ageSum(r.v, l) / r.n * 100}%;background:var(--s${i})"></i>`).join('')}</span>`;
const ageTip = r => `<b>${r.a}</b>　${f(r.n)} 棟<br>` + AGES.show.map(([t, l]) => `${t} ${agePct(ageSum(r.v, l) / r.n * 100)}`).join('<br>') + (r.none >= 5 ? `<br>另有 ${agePct(r.none)} 沒有完工日期` : '');
const ageKey = () => `<div class="key">${AGES.show.map(([t], i) => `<span><i style="background:var(--s${i})"></i>${t}</span>`).join('')}</div>`;
const agePicked = () => { const { list } = ageRows(); return list.filter(r => AGES.city === 'all' || r.c === CITY[AGES.city]).sort((x, y) => (y.old[AGES.from] ?? -1) - (x.old[AGES.from] ?? -1)); };

function agePage() {
  const miss = CITIES.filter(x => !AG[x]), { city } = ageRows(), rows = agePicked(), c = ageCuts[AGES.from], row = r => `<button class="r age" data-a="${r.a}"><span>${r.a}</span>${ageBar(r)}<b>${agePct(r.old[AGES.from])}${r.c !== r.a && r.none >= AGES.hole ? '＊' : ''}</b><span>${f(r.n)}</span></button>`, head = '<div class="r age h"><span></span><span></span><span>' + AGES.from + ' 年以上</span><span>棟數</span></div>';
  return `<div class="bar" style="padding-top:24px"><p class="mute">包含住宅、店面和辦公室等所有已登記建物。</p><div class="tools"><div class="seg" id="agefrom" role="group" aria-label="老屋的門檻"></div><div class="seg" id="agecity" role="group" aria-label="城市"></div></div></div>`
    + group('全市', head + city.map(row).join('') + ageKey() + (miss.length ? LACK(`${miss.join('、')}沒有公布各行政區的屋齡結構。`) : ''))
    + group('各行政區', `<div class="main" style="padding-block:14px 0"><div><h3>屋齡 ${AGES.from} 年以上的比例</h3><div class="map"><svg id="agemap" viewBox="0 0 640 600" role="img" aria-label="雙北各區屋齡 ${AGES.from} 年以上的比例，數字見旁邊的列表"></svg></div><div class="key">${[`不到 ${c[0]}%`, ...c.slice(1).map((b, i) => `${c[i]} 到 ${b}%`), `${c[3]}% 以上`].map((t, i) => `<span><i style="background:var(--s${i})"></i>${t}</span>`).join('')}</div>
<p class="note">${!CITY.includes('台北市') ? '' : AGES.from === 50 ? '台北把沒有完工日期的建物也算在 50 年以上，這個門檻的比例會偏高，不適合和新北直接比。' : '台北和新北都依完工日期計算，可以大致比較。台北把沒有完工日期的建物算成 50 年以上，全市比例最多高估約 1.3 個百分點。'}${rows.some(r => r.none >= AGES.hole) ? '標＊的區有一成以上的建物沒有完工日期，比例只供參考。' : ''}${NEWS.some(c => AG[c]) ? `${NEWS.filter(c => AG[c]).join('、')}的來源是住宅戶數，不含店面和辦公室，和其他縣市的棟數不同。` : ''}</p></div><div id="agelist">${head}${rows.map(row).join('') || LACK('這個縣市沒有公布各行政區的屋齡結構。')}</div></div><button id="agecsv" style="margin-top:14px">下載 CSV</button>`)
    + ageHoles();
}
// 沒有完工日期的建物比較多的區，比例只能代表有日期的那一部分。
function ageHoles() {
  const holes = ageRows().list.filter(r => r.none >= AGES.hole).sort((x, y) => y.none - x.none);
  return group('看這些數字要注意', `${holes.length ? `<p>標＊的區有一成以上的建物沒有登記完工日期，沒有算進比例，實際老屋比例可能不同：${holes.map(r => `${r.a} ${Math.round(r.none)}%`).join('、')}。</p>` : ''}${CITY.includes('台北市') ? '' : NEWS.some(c => AG[c]) ? `<p>${NEWS.filter(c => AG[c]).join('、')}統計的是住宅戶數，由市府公布。</p>` : ''}<p>棟數是建號數，一戶公寓通常是一個建號。沒有辦理登記的老房子不在統計裡。</p>${CITY.includes('台北市') ? `<p>台北的來源按土地列出，同一棟樓跨好幾筆土地時會重複，本站把同一段內數字完全相同的合併，所以台北的棟數是估計值。</p><p>新北只有完工年度，屋齡是今年減完工年，所以每年一月會一次多一歲。台北的屋齡四捨五入到整年。</p>` : ''}<small>${CITY.filter(c => AG[c]).map(c => `<a target="_blank" rel="noopener" href="${AGES.page[c]}">${c}政府地政局 ↗</a>`).join('　')}</small>`);
}
function ageDraw() {
  seg('agefrom', [30, 40, 50].map(k => [k, k + ' 年以上']), AGES.from, x => { AGES.from = +x; render(); });
  seg('agecity', [['all', '全部'], ...CITY.map((n, i) => [i, n])], AGES.city, x => { AGES.city = x === 'all' ? x : +x; render(); });
  const by = new Map(ageRows().list.map(r => [r.a, r])), s = $('agemap'), on = g => by.has(g.n) && (AGES.city === 'all' || g.c === AGES.city);
  const fs = 13 * 640 / (s.getBoundingClientRect().width || 600), put = []; let names = '';
  for (const g of geo.filter(on).sort((x, y) => by.get(y.n).n - by.get(x.n).n)) {
    const t = short(g.n), w = t.length * fs, [x, y] = g.x, q = [x - w / 2, y - fs, x + w / 2, y + fs * .3];
    if (q[0] < 0 || q[2] > 640 || put.some(p => p[0] < q[2] && p[2] > q[0] && p[1] < q[3] && p[3] > q[1])) continue;
    put.push(q); names += `<text x="${x}" y="${y + fs * .35}" style="font-size:${fs}px;stroke-width:${fs / 4}px">${t}</text>`;
  }
  s.innerHTML = geo.map(g => on(g) ? `<path d="${g.p}" data-a="${g.n}" fill="${ageFill(by.get(g.n).old[AGES.from])}"/>` : `<path class="o" d="${g.p}"/>`).join('') + names;
  for (const c of CITY) if (AG[c]) by.set(c, ageRows().city.find(r => r.a === c));
  const show = e => { const r = by.get(e.target.closest('[data-a]')?.dataset.a); tip(e, r && ageTip(r)); };
  $('page').querySelectorAll('.r.age[data-a]').forEach(b => { b.onpointermove = b.onclick = show; b.onpointerleave = () => tip(); });
  s.onpointermove = s.onclick = show; s.onpointerleave = () => tip();
  $('agecsv').onclick = () => moveSave(`building-age-${(Object.values(AG)[0]?.periods.at(-1) || 'none').replace('-', '')}.csv`, [['城市', '行政區', '有屋齡的棟數', '不到10年', '10-19年', '20-29年', '30-39年', '40-49年', '50年以上', '沒有完工日期', '30年以上比例', '40年以上比例', '50年以上比例'],
    ...agePicked().map(r => [r.c, r.a, r.n, ...AGES.bands.map(k => r.v[k]), r.v.undated, ...[30, 40, 50].map(k => r.old[k]?.toFixed(1))])]);
}
function ageQuality() {
  const { city } = ageRows();
  return group('屋齡結構', city.map(r => `<div class="line"><b>${r.a}</b>　<span class="tag">已接入</span><p>${ym(AG[r.a].periods.at(-1))}，${Object.keys(AG[r.a].values).length} 區，${f(r.n)} 棟${r.none == null ? NEWS.includes(r.a) ? '（住宅戶數）' : '（合併重複後的估計值），沒有完工日期的算在 50 年以上' : `有完工日期，另外 ${agePct(r.none)} 沒有`}。</p><small><a target="_blank" rel="noopener" href="${AGES.page[r.a]}">${r.a}政府地政局 ↗</a></small></div>`).join('') + '<p>來源只提供當下的狀況，查不到過去的屋齡。本站從 2026 年 12 月起每月存一期。</p>');
}

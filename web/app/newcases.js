'use strict';
// 供給量頁的「預售新案」：建商銷售前向地政局申報備查的建案數與戶數，每季。資料取自 /api/v1/supply 的 newcases。
// 共用 app.js 的 f、rate、cl、tip、seg、group、table、HATCH，supply.js 的 SUPPLY、yq、grow、cut、niceTop，與 transfers.js 的 moveSave。
let NC = null; // 沒有資料時不出現這一段
const CASES = { show: 'homes', unit: { homes: '戶', cases: '案' }, urls: { 台北市: 'https://land.gov.taipei/cp.aspx?n=17F8A9BC695A6843', 新北市: 'https://i.land.ntpc.gov.tw/iland/index.php/market-analysis/rp/pre-sale-qr', list: 'https://plvr.land.moi.gov.tw/DownloadOpenData' } };
// 各區相加；任何一區缺值就是缺值。
const ncAdd = d => d && d.periods.map((_, i) => Object.values(d.values).reduce((s, v) => s == null || v.all[i] == null ? null : s + v.all[i], 0));
// → { P 各期, own 季報, list 清冊（新北）, v 圖上的值, from 從第幾期起用清冊, area(區, i) }
function ncData(city, k) {
  const tp = city === '台北市', id = ID[city], main = NC[`${id}_presale_${k}`], extra = tp ? null : NC[`${id}_presale_list_${k}`], n = p => +p.slice(0, 4) * 4 + +p[5];
  const all = [main, extra].filter(Boolean).flatMap(d => d.periods); if (!all.length) return null;
  const a = all.reduce((x, y) => x < y ? x : y), b = all.reduce((x, y) => x > y ? x : y), P = Array.from({ length: n(b) - n(a) + 1 }, (_, i) => { const t = n(a) + i - 1; return `${Math.floor(t / 4)}Q${t % 4 + 1}`; });
  const put = (d, v) => P.map(p => d ? v[d.periods.indexOf(p)] ?? null : null), own = put(main, ncAdd(main)), list = put(extra, ncAdd(extra));
  const end = own.findLastIndex(x => x != null), start = own.findIndex(x => x != null), at = start < 0 ? 0 : start, from = extra && end < P.length - 1 ? end + 1 - at : P.length - at;
  const only = !main && extra; if (only) { const v = ncAdd(extra), PP = extra.periods; return { P: PP, own: PP.map(() => null), list: v, from: 0, v, only: true, area: (x, i) => extra.values[x]?.all[i] ?? null, areas: Object.keys(extra.values).filter(x => !isCity(x)) }; }
  const cutAt = x => x.slice(at), PP = cutAt(P);
  return { P: PP, own: cutAt(own), list: cutAt(list), from, v: PP.map((_, i) => i < from ? own[at + i] : list[at + i]), area: (x, i) => { const d = from < PP.length ? extra : main, j = d.periods.indexOf(PP[i]); return d.values[x]?.all[j] ?? null; }, areas: Object.keys((from < PP.length ? extra : main).values).filter(x => !isCity(x)) };
}
// 比較時兩期用同一個來源：最新一期是清冊，就全部用清冊。
const ncSame = d => d.from < d.P.length ? d.list : d.v;
const ncYear = (v, i) => { const w = i < 3 ? [null] : v.slice(i - 3, i + 1); return w.includes(null) ? null : w.reduce((a, b) => a + b, 0); };
// 清冊和季報都有的最近 8 季，清冊少幾 %。
function ncGap(k) {
  const d = ncData('新北市', k), i = d.P.map((_, j) => j).filter(j => d.own[j] != null && d.list[j] != null).slice(-8), t = v => i.reduce((s, j) => s + v[j], 0);
  return i.length ? { n: i.length, pct: (1 - t(d.list) / t(d.own)) * 100 } : null;
}
function ncBlock(city) {
  const k = CASES.show, u = CASES.unit[k], d = ncData(city, k); if (!d) return '';
  const s = ncSame(d), i = s.length - 1, other = k === 'homes' ? 'cases' : 'homes', o = ncData(city, other), y = rate(s[i - 4], s[i], 10), r = ncYear(s, i), ry = rate(ncYear(s, i - 4), r, 10), ov = o && ncSame(o)[o.P.indexOf(d.P[i])];
  return `<div><h3 style="margin-top:16px">${city}　${yq(d.P[i])}</h3><div class="big">${f(s[i])}<small>${u}</small></div><p class="mute">${ov == null ? '' : `${f(ov)} ${CASES.unit[other]}　`}比去年同季 <b class="${cl(y)}">${grow(y)}</b></p>
<div class="facts"><div><span>近一年合計</span><b>${r == null ? '—' : f(r) + ' ' + u}</b></div><div><span>比前一年</span><b class="${cl(ry)}">${grow(ry)}</b></div></div><svg class="sup nc" data-c="${city}" role="img" aria-label="${city}每季預售新案${u}數，最近一季 ${f(s[i])} ${u}"></svg></div>`;
}
function ncTable(city) {
  const c = ncData(city, 'cases'), h = city !== '台北市' ? ncData(city, 'homes') : null, i = c.P.length - 1;
  const year = (d, a) => ncYear(d.P.map((_, j) => d.area(a, j)), i), rows = c.areas.map(a => ({ a, q: c.area(a, i), y: year(c, a), hq: h?.area(a, i), hy: h && year(h, a) })).sort((x, y) => (h ? y.hy - x.hy : 0) || y.y - x.y || y.q - x.q), none = rows.filter(r => !r.y);
  return `<div><h3 style="margin-top:16px">${city}</h3><div class="fit">${table(['行政區', '本季案數', '近一年案數', ...(h ? ['本季戶數', '近一年戶數'] : [])], rows.filter(r => r.y).map(r => [r.a, f(r.q), f(r.y), ...(h ? [f(r.hq), f(r.hy)] : [])]))}</div>${none.length ? `<p class="mute">近一年沒有新案：${none.map(r => r.a).join('、')}。</p>` : ''}${h ? '' : '<p class="mute">台北市的季報沒有各區戶數。</p>'}</div>`;
}
function ncPart() {
  const nt = CITIES.includes('新北市') && ncData('新北市', 'cases'), listed = nt && nt.from < nt.P.length, gc = listed && ncGap('cases'), gh = listed && ncGap('homes'), less = g => `${g.pct < 0 ? '多' : '少'} ${Math.abs(g.pct).toFixed(0)}%`;
  const others = SUPPLY.cities.filter(c => ncData(c, 'cases')?.only), more = others.length ? `<p class="note">${others.join('、')}用內政部的預售備查建案清冊逐案計算，沒有另外的市府季報。最近幾季可能修訂。</p>` : '';
  const note = more + (listed ? `<p class="note">新北市的季報只出到 ${yq(nt.P[nt.from - 1])}。之後改用內政部的預售備查建案清冊逐案計算，圖上顏色較淡。${gc && gh ? `清冊會漏掉後來撤銷或沒有登記日期的建案，兩邊都有的最近 ${gc.n} 季，清冊的案數${less(gc)}、戶數${less(gh)}。` : ''}新北市的增減都用清冊比清冊。</p>` : '');
  return group('預售新案', `<div class="bar"><p>建商開賣預售屋之前，要先向地政局申報備查。這裡是每季新申報的量，可以看出接下來會有多少新的預售屋上市。</p><div class="seg" id="ncshow" role="group" aria-label="戶數或案數"></div></div><div class="cols">${SUPPLY.cities.map(ncBlock).join('')}</div>${listed ? '<div class="key"><span><i style="background:var(--bar)"></i>市府季報</span><span><i style="background:var(--bar);opacity:.45"></i>內政部清冊</span>' + (CASES.show === 'homes' ? '<span><i class="hat"></i>台北市的季報當時沒有公布戶數</span>' : '') + '</div>' : ''}${note}
<div class="cols">${SUPPLY.cities.map(c => ncData(c, 'cases') ? ncTable(c) : '').join('')}</div><p>申報不等於開賣，也不等於賣出。包含少數廠辦和商辦。一季只要多一兩個大案，戶數就會跳很多，要看近一年合計。</p><small>${SUPPLY.cities.filter(c => CASES.urls[c]).map(c => `<a target="_blank" rel="noopener" href="${CASES.urls[c]}">${c}地政局 ↗</a>`).join('　')}　<a target="_blank" rel="noopener" href="${CASES.urls.list}">內政部預售備查建案 ↗</a></small><br><button id="nccsv" style="margin-top:12px">下載每季 CSV</button>`);
}
// 兩市共用同一個刻度和同一段期間。
function ncDraw() {
  if (!NC) return;
  seg('ncshow', [['homes', '戶數'], ['cases', '案數']], CASES.show, x => { CASES.show = x; render(); });
  const u = CASES.unit[CASES.show], sets = Object.fromEntries(SUPPLY.cities.map(c => [c, ncData(c, CASES.show)]).filter(x => x[1])), H = 210, up = 14, dn = 24, lf = 56, rt = 8;
  const span = Object.values(sets).reduce((a, d) => d.P.length > a.length ? d.P : a, []), P = span.slice(cut(span, 4)), at = d => P.map(p => d.P.indexOf(p)), top = niceTop(Math.max(...Object.values(sets).flatMap(d => at(d).map(i => d.v[i] ?? 0))));
  document.querySelectorAll('svg.nc').forEach(s => {
    const c = s.dataset.c, d = sets[c], ix = at(d), n = P.length, W = Math.max(s.getBoundingClientRect().width, 260), st = (W - lf - rt) / n, y = v => H - dn - (H - up - dn) * v / top;
    let g = HATCH.replace('id="hatch"', 'id="nchatch"'); for (const q of [0, .5, 1]) g += `<line x1="${lf}" x2="${W}" y1="${y(top * q)}" y2="${y(top * q)}" stroke="var(--line)"/><text x="${lf - 6}" y="${y(top * q) + 4}" text-anchor="end">${f(top * q)}</text>`;
    P.forEach((p, i) => { if (p.endsWith('Q1')) g += `<text x="${lf + i * st}" y="${H - 6}">${p.slice(0, 4)}</text>`; });
    ix.forEach((j, i) => { const v = d.v[j], w = Math.max(st - 2, 1), l = lf + i * st + 1; g += v == null ? `<rect x="${l}" y="${up}" width="${w}" height="${H - up - dn}" fill="url(#nchatch)" opacity=".6"/>` : `<rect x="${l}" y="${y(v)}" width="${w}" height="${H - dn - y(v)}" rx="${Math.min(3, w / 3)}" fill="${i === n - 1 ? 'var(--on)' : 'var(--bar)'}"${j >= d.from && !d.only ? ' opacity=".45"' : ''}/>`; });
    s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.innerHTML = g;
    s.onpointermove = e => { const i = Math.max(0, Math.min(n - 1, Math.floor((e.clientX - s.getBoundingClientRect().left - lf) / st))), j = ix[i], v = d.v[j]; tip(e, `<b>${c}</b> ${yq(P[i])}<br>${v == null ? '缺資料' : `${f(v)} ${u}${j >= d.from ? '<br>內政部清冊' : ''}`}`); };
    s.onpointerleave = () => tip();
  });
  $('nccsv').onclick = () => {
    const names = { taipei_presale_cases: ['台北市', '案數', '市府季報'], taipei_presale_homes: ['台北市', '戶數', '市府季報'], ntpc_presale_cases: ['新北市', '案數', '市府季報'], ntpc_presale_homes: ['新北市', '戶數', '市府季報'], ntpc_presale_list_cases: ['新北市', '案數', '內政部清冊'], ntpc_presale_list_homes: ['新北市', '戶數', '內政部清冊'], ...Object.fromEntries(NEWS.flatMap(c => [[`${ID[c]}_presale_list_cases`, [c, '案數', '內政部清冊']], [`${ID[c]}_presale_list_homes`, [c, '戶數', '內政部清冊']]])) };
    const rows = Object.entries(names).filter(([m]) => NC[m]).flatMap(([m, [c, k, s]]) => NC[m].periods.flatMap((p, i) => { const v = NC[m].values, all = ncAdd(NC[m])[i]; return [...(v[c] ? [] : [[p, c, '全市', k, all ?? '', s]]), ...Object.keys(v).map(a => [p, c, a === c ? '全市' : a, k, v[a].all[i] ?? '', s])]; }));
    moveSave('presale-new-projects.csv', [['季', '城市', '行政區', '項目', '數量', '來源'], ...rows]);
  };
}
function ncQuality() {
  const line = (c, d, t) => d ? `<div class="line"><b>${c}</b>　<span class="tag">已接入</span><p>${yq(d.periods[0])}到${yq(d.periods.at(-1))}，每季。${t}</p></div>` : '';
  return line('預售新案　台北市', NC.taipei_presale_cases, `各區只有案數。全市戶數從${NC.taipei_presale_homes ? yq(NC.taipei_presale_homes.periods[0]) : '—'}開始，更早的季報沒有公布。`) + line('預售新案　新北市季報', NC.ntpc_presale_cases, '各區案數與戶數。之後市府沒有再出這份季報。') + line('預售新案　新北市清冊', NC.ntpc_presale_list_cases, '由內政部預售備查建案清冊逐案計算，每月更新，最近幾季可能修訂。') + NEWS.map(c => line(`預售新案　${c}清冊`, NC[`${ID[c]}_presale_list_cases`], '由內政部預售備查建案清冊逐案計算，最近幾季可能修訂。')).join('');
}

'use strict';
// 供給量頁：住宅建照、使照（月）與待售新成屋（季）。資料取自 /api/v1/supply，只到縣市層級。
// 共用 app.js 的 f、rate、pc、cl、tip、ym、mo、group、table、bar、seg、HATCH。
let U = null; // 沒有供給資料時不出現這一頁
const SUPPLY = { years: 10, kinds: { build: ['建照', '核准興建', 'var(--k0)'], use: ['使照', '完工', 'var(--k1)'] }, cities: ['台北市', '新北市'] };
const wan = m2 => m2 == null ? null : m2 / 3.305785 / 1e4; // 平方公尺 → 萬坪
const yq = p => `${p.slice(0, 4)} 年第 ${p[5]} 季`;
const roll = v => v.map((_, i) => { const w = v.slice(Math.max(0, i - 11), i + 1); return w.length < 12 || w.includes(null) ? null : w.reduce((a, b) => a + b, 0); });
const ends = a => { let i = a.length - 1; while (i >= 0 && a[i] == null) i--; return i; };
const cut = (P, n) => SUPPLY.years ? Math.max(0, P.length - SUPPLY.years * n) : 0;
const niceTop = v => { const e = 10 ** Math.floor(Math.log10(v || 1)); return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map(k => k * e).find(x => x >= v); };

function supplySeries() {
  const fl = U.home_permit_floor, un = U.unsold_new_homes;
  return { fl, un, roll: fl && Object.fromEntries(SUPPLY.cities.map(c => [c, Object.fromEntries(Object.keys(SUPPLY.kinds).map(k => [k, roll(fl.values[c][k]).map(wan)]))])) };
}
function supplyWhy() {
  const { un } = supplySeries(); if (!un) return '雙北住宅的核准興建與完工量，只有全市數字。';
  const t = SUPPLY.cities.map(c => { const v = un.values[c].all, i = v.length - 1, d = v[i - 4] == null ? null : v[i] - v[i - 4]; return `${c} ${f(v[i])} 宅${d == null ? '' : d ? `，比一年前${d > 0 ? '多' : '少'} ${f(Math.abs(d))}` : '，和一年前相同'}`; });
  return `${yq(un.periods.at(-1))}底待售新成屋：${t.join('；')}。`;
}
function supplyPage() {
  const { fl, un, roll: R } = supplySeries(), city = (h, fn) => `<div class="cols">${SUPPLY.cities.map(c => `<div><h3 style="margin-top:16px">${c}</h3>${fn(c)}</div>`).join('')}</div>`;
  let h = `<div class="bar" style="padding-top:24px"><p class="mute">這些統計只到縣市，沒有行政區數字。兩市口徑和刻度相同，可以直接比較。</p><div class="seg" id="srange" role="group" aria-label="期間"></div></div>`;
  if (un) h += group('待售新成屋', `<p>屋齡 5 年內、還維持第一次登記、可能要賣但還沒賣掉的房子。內政部每半年公布兩季，不是每月資料，目前可查到 ${yq(un.periods[0])}。</p>` + city('', c => {
    const v = un.values[c].all, i = v.length - 1, y = rate(v[i - 4], v[i], 0), q = rate(v[i - 1], v[i], 0);
    return `<div class="big">${f(v[i])}<small>宅</small></div><p class="mute">比去年同季 <b class="${cl(y)}">${pc(y)}</b>　比上季 <b class="${cl(q)}">${pc(q)}</b></p><svg class="sup" data-c="${c}" data-t="un" role="img" aria-label="${c}待售新成屋，最近一季 ${f(v[i])} 宅"></svg>`;
  }) + `<small><a target="_blank" rel="noopener" href="${un.source_url}">內政部內政統計通報 ↗</a>　${yq(un.periods.at(-1))}</small>`);
  if (fl) h += group('住宅建照與使照', `<p>建照是核准興建，使照是蓋完可以使用。兩者都用近 12 個月合計的總樓地板面積，因為單月常被一兩個大案拉高。</p><div class="key">${Object.values(SUPPLY.kinds).map(([n, t, c]) => `<span><i style="background:${c}"></i>${n}（${t}）</span>`).join('')}</div>` + city('', c => {
    const i = ends(R[c].use), b = R[c].build, u = R[c].use;
    return `<div class="facts">${[['build', b], ['use', u]].map(([k, v]) => `<div><span>近 12 個月${SUPPLY.kinds[k][0]}</span><b>${v[i] == null ? "—" : v[i].toFixed(1)} 萬坪</b><span class="${cl(rate(v[i - 12], v[i], 0))}">比前一年 ${pc(rate(v[i - 12], v[i], 0))}</span></div>`).join('')}</div><svg class="sup" data-c="${c}" data-t="fl" role="img" aria-label="${c}住宅建照與使照，近 12 個月合計"></svg>`;
  }) + `<p>面積含公設、陽台和停車空間，不等於銷售坪數。只算用途為住宅的建物。建照核准後可能延後、變更或不蓋，不能當成一定會完工的量。</p><small><a target="_blank" rel="noopener" href="${fl.source_url}">內政部統計處 ↗</a>　到 ${ym(fl.periods.at(-1))}</small>`) + group('各年合計', supplyYears(fl)) ;
  return h;
}
function supplyYears(fl) {
  const cs = U.home_permit_cases, years = [...new Set(fl.periods.map(p => p.slice(0, 4)))].reverse();
  const sum = (d, c, k, y) => { const v = d.periods.map((p, i) => p.slice(0, 4) === y ? d.values[c][k][i] : undefined).filter(x => x !== undefined); return v.includes(null) || !v.length ? null : v.reduce((a, b) => a + b, 0); };
  const part = y => { const m = fl.periods.filter(p => p.startsWith(y)); return m.length < 12 ? `（${mo(m[0])}–${mo(m.at(-1))} 月）` : ''; };
  const cell = (c, k, y) => { const a = sum(fl, c, k, y), n = cs && sum(cs, c, k, y); return a == null ? '—' : `${wan(a).toFixed(1)}${n == null ? '' : `　${f(n)} 件`}`; };
  return '<p>單位：萬坪與執照件數。一件執照可能是一戶，也可能是上百戶。</p>' + table(['年', ...SUPPLY.cities.flatMap(c => ['建照', '使照'].map(k => c + k))], years.map(y => [y + part(y), ...SUPPLY.cities.flatMap(c => ['build', 'use'].map(k => cell(c, k, y)))])) + '<button id="supcsv">下載每月 CSV</button>';
}
// 兩市共用同一個刻度，才看得出規模差異。
function supplyDraw() {
  seg('srange', [[5, '近 5 年'], [10, '近 10 年'], [0, '全部']], SUPPLY.years, x => { SUPPLY.years = +x; render(); });
  const { fl, un, roll: R } = supplySeries(), H = 210, up = 14, dn = 24, lf = 56, rt = 8;
  document.querySelectorAll('svg.sup').forEach(s => {
    const c = s.dataset.c, bars = s.dataset.t === 'un', d = bars ? un : fl, from = cut(d.periods, bars ? 4 : 12), P = d.periods.slice(from), n = P.length;
    const lines = bars ? [['all', un.values[c].all.slice(from)]] : Object.keys(SUPPLY.kinds).map(k => [k, R[c][k].slice(from)]);
    const every = bars ? SUPPLY.cities.map(x => un.values[x].all) : SUPPLY.cities.flatMap(x => Object.values(R[x])), top = niceTop(Math.max(...every.flatMap(v => nums(v.slice(from)))));
    const W = Math.max(s.getBoundingClientRect().width, 260), st = (W - lf - rt) / n, x = i => lf + (i + .5) * st, y = v => H - dn - (H - up - dn) * v / top;
    let g = HATCH; for (const q of [0, .5, 1]) g += `<line x1="${lf}" x2="${W}" y1="${y(top * q)}" y2="${y(top * q)}" stroke="var(--line)"/><text x="${lf - 6}" y="${y(top * q) + 4}" text-anchor="end">${f(top * q)}</text>`;
    const years = P.map((p, i) => [p, i]).filter(([p]) => p.endsWith(bars ? 'Q1' : '-01')), skip = Math.ceil(years.length * 40 / (W - lf));
    years.forEach(([p, i], j) => { if (j % skip === 0) g += `<text x="${lf + i * st}" y="${H - 6}">${p.slice(0, 4)}</text>`; });
    if (bars) lines[0][1].forEach((v, i) => { const w = Math.max(st - 2, 1), l = lf + i * st + 1; g += v == null ? `<rect x="${l}" y="${up}" width="${w}" height="${H - up - dn}" fill="url(#hatch)" opacity=".6"/>` : `<rect x="${l}" y="${y(v)}" width="${w}" height="${H - dn - y(v)}" rx="${Math.min(3, w / 3)}" fill="${i === n - 1 ? 'var(--on)' : 'var(--bar)'}"/>`; });
    else for (const [k, v] of lines) { let pen = 'M', path = ''; v.forEach((a, i) => { if (a == null) { pen = 'M'; return; } path += `${pen}${x(i).toFixed(1)} ${y(a).toFixed(1)}`; pen = 'L'; }); g += `<path d="${path}" fill="none" stroke="${SUPPLY.kinds[k][2]}" stroke-width="2" stroke-linejoin="round"/>`; }
    s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.innerHTML = g + `<line class="x" y1="${up}" y2="${H - dn}" stroke="var(--mute)" visibility="hidden"/>`;
    s.onpointermove = e => {
      const i = Math.max(0, Math.min(n - 1, Math.floor((e.clientX - s.getBoundingClientRect().left - lf) / st))), l = s.querySelector('.x');
      if (!bars) { l.setAttribute('x1', x(i)); l.setAttribute('x2', x(i)); l.setAttribute('visibility', 'visible'); }
      tip(e, `<b>${c}</b> ${bars ? yq(P[i]) : `到 ${ym(P[i])}的 12 個月`}<br>` + lines.map(([k, v]) => bars ? v[i] == null ? '缺資料' : f(v[i]) + ' 宅' : `${SUPPLY.kinds[k][0]} ${v[i] == null ? '缺資料' : v[i].toFixed(1) + ' 萬坪'}`).join('<br>'));
    };
    s.onpointerleave = () => { tip(); s.querySelector('.x').setAttribute('visibility', 'hidden'); };
  });
  const b = $('supcsv'); if (b) b.onclick = () => {
    const cs = U.home_permit_cases, cols = SUPPLY.cities.flatMap(c => Object.keys(SUPPLY.kinds).flatMap(k => [[`${c}${SUPPLY.kinds[k][0]}樓地板面積（平方公尺）`, fl, c, k], [`${c}${SUPPLY.kinds[k][0]}件數`, cs, c, k]])).filter(r => r[1]);
    const csv = [['月份', ...cols.map(r => r[0])], ...fl.periods.map(p => [p, ...cols.map(([, d, c, k]) => d.values[c][k][d.periods.indexOf(p)] ?? '')])].map(r => r.join(',')).join('\r\n'), a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' })); a.download = `home-permits-${fl.periods[0].replace('-', '')}-${fl.periods.at(-1).replace('-', '')}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
}

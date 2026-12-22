'use strict';
// 房貸與資金頁：房價負擔能力（季）、新承做房貸（季）、五大銀行購屋貸款利率（月，全國）。資料取自 /api/v1/mortgage，只到縣市層級。
// 共用 app.js 的 f、rate、pc、cl、tip、ym、qtr、nums、group、table、seg、source、data，與 supply.js 的 ends。
let M = null; // 沒有資料時沿用快照表格
const LOAN = { years: 10, lines: { 台北市: 'var(--k0)', 新北市: 'var(--k1)', 全國: 'var(--mute)' },
  charts: {
    burden: ['housing_loan_burden', '房貸負擔率', '%', 2], pir: ['housing_price_income', '房價所得比', '倍', 2],
    ltv: ['new_mortgage_ltv', '核貸成數', '%', 2], rate: ['new_mortgage_rate', '平均利率', '%', 2], bank: ['house_loan_rate', '五大銀行購屋貸款利率', '%', 3],
  } };
const loanAreas = d => Object.keys(LOAN.lines).filter(a => d.values[a]);
const loanVal = (d, a, i) => d.values[a]?.all[i] ?? null;
const step = d => isQ(d.periods[0]) ? 4 : 12;
// 差距用百分點或倍數表示，不算變化率。
const gapTo = (d, a, back, u, dp) => { const i = d.periods.length - 1, x = loanVal(d, a, i), y = loanVal(d, a, i - back); if (x == null || y == null) return ['—', '']; const v = +(x - y).toFixed(dp); return [(v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(dp) + (u === '%' ? ' 個百分點' : ' ' + u), cl(v)]; };

function loanWhy() {
  const b = M.housing_loan_burden, r = M.house_loan_rate, t = [];
  if (b) t.push(`${ym(b.periods.at(-1))}房貸負擔率：台北市 ${loanVal(b, '台北市', b.periods.length - 1)}%，新北市 ${loanVal(b, '新北市', b.periods.length - 1)}%。`);
  if (r) t.push(`${ym(r.periods.at(-1))}五大銀行購屋貸款利率 ${loanVal(r, '全國', r.periods.length - 1).toFixed(3)}%。`);
  return t.join('');
}
function loanChart(k) {
  const [m, name, u, dp] = LOAN.charts[k], d = M[m]; if (!d) return '';
  const as = loanAreas(d), i = d.periods.length - 1;
  return `<div><h3 style="margin-top:16px">${name}　<span class="mute">${ym(d.periods[i])}${isGuess(d, d.periods[i]) ? '，推算' : ''}</span></h3>` + table(['地區', '最新', '比一年前'], as.map(a => { const [t, c] = gapTo(d, a, step(d), u, dp), x = loanVal(d, a, i); return [`<i class="sw" style="background:${LOAN.lines[a]}"></i>${a}`, x == null ? '—' : x.toFixed(dp) + (u === '%' ? '%' : ' ' + u), `<span class="${c}">${t}</span>`]; }))
    + (i ? `<svg class="sup" data-m="${k}" role="img" aria-label="${name}走勢，${ym(d.periods[0])}到 ${ym(d.periods[i])}"></svg>` : '') + '</div>';
}
const isGuess = (d, p) => !!d.proxy?.includes(p);
const loanSource = (d, org) => `<a target="_blank" rel="noopener" href="${d.source_url}">${org} ↗</a>　到 ${ym(d.periods.at(-1))}`;
// 某季全市新承做房貸利率：有歷史數列時用同一季，否則只有快照那一季。
const cityLoanRate = (city, p) => { const d = M?.new_mortgage_rate; return d ? loanVal(d, city, d.periods.indexOf(p)) : p === data.periods.loans ? data.loans.find(l => l[0] === city)?.[2] ?? null : null; };
function loanPage() {
  const b = M.housing_loan_burden, p = M.housing_price_income, l = M.new_mortgage_ltv, r = M.new_mortgage_rate, h = M.house_loan_rate;
  let out = `<div class="bar" style="padding-top:24px"><p class="mute">這些統計只到縣市或全國，沒有行政區數字。</p><div class="seg" id="lrange" role="group" aria-label="期間"></div></div>`;
  if (b || p) out += group('房價負擔能力', `<p>房貸負擔率是中位數所得家庭買中位數價格的房子時，每月房貸占可支配所得的比率，以貸款 7 成、20 年本息均攤計算。內政部的分級：30% 以下可合理負擔，50% 以上負擔能力過低。房價所得比是房價等於幾年的可支配所得。</p><div class="cols">${loanChart('burden')}${loanChart('pir')}</div>`
    + `<small>${b ? loanSource(b, '內政部地政司') : ''}</small><p>更新的季別要從內政部網站人工下載，所以會比其他資料晚。</p>${p?.proxy ? `<p>房價所得比 ${ym(p.proxy[0])}到 ${ym(p.proxy.at(-1))}是本站推算（虛線）：內政部這段期間的新聞稿沒有列出，由同季房貸負擔率反推。用同樣方法算有公布的季別，差距在 0.05 倍以內。</p>` : ''}`);
  if (l || r) out += group('新承做房貸', `<p>當季新辦房貸的平均，未分第二戶。成數以鑑估值加權。</p><div class="cols">${loanChart('ltv')}${loanChart('rate')}</div><small>${loanSource(l || r, '聯徵中心')}</small>`);
  if (h) {
    const v = h.values['全國'].all.slice(loanFrom(h)), P = h.periods.slice(loanFrom(h)), hi = Math.max(...nums(v)), lo = Math.min(...nums(v));
    out += group('五大銀行購屋貸款利率', `<p>台銀、合庫、土銀、華銀、一銀當月新辦購屋貸款的加權平均，是全國數字。含政策優惠房貸，所以可能比一般人拿到的利率低。</p>${loanChart('bank')}<p>這段期間最高 ${hi.toFixed(3)}%（${ym(P[v.lastIndexOf(hi)])}），最低 ${lo.toFixed(3)}%（${ym(P[v.lastIndexOf(lo)])}）。</p><small>${loanSource(h, '中央銀行')}</small>`);
  }
  return out + '<p style="margin-top:20px"><button id="loancsv">下載 CSV</button></p>';
}
const loanFrom = d => LOAN.years ? Math.max(0, d.periods.length - LOAN.years * step(d)) : 0;
function loanQuality() {
  const n = { housing_loan_burden: '房貸負擔率', housing_price_income: '房價所得比', new_mortgage_ltv: '新承做房貸核貸成數', new_mortgage_rate: '新承做房貸利率', house_loan_rate: '五大銀行購屋貸款利率' };
  return group('房貸與負擔能力', table(['指標', '期間', '缺期'], Object.keys(n).filter(k => M[k]).map(k => { const d = M[k], miss = d.periods.filter((_, i) => loanAreas(d).some(a => loanVal(d, a, i) == null)); return [n[k], ym(d.periods[0]) + '到 ' + ym(d.periods.at(-1)), miss.map(ym).join('、') || '無']; })) + '<p>來源沒有公布的期別留空，不推估。內政部新聞稿的附表是圖片，數字由人工轉錄，並用表上的季變動與年變動核對。</p>');
}
// 每張圖各自縮放，不從零開始，因為只比較走勢；兩市與全國在同一張圖上，刻度相同。
function loanDraw() {
  seg('lrange', [[5, '近 5 年'], [10, '近 10 年'], [0, '全部']], LOAN.years, x => { LOAN.years = +x; render(); });
  document.querySelectorAll('svg.sup[data-m]').forEach(s => {
    const [m, , u, dp] = LOAN.charts[s.dataset.m], d = M[m], from = loanFrom(d), P = d.periods.slice(from), n = P.length, as = loanAreas(d), V = as.map(a => d.values[a].all.slice(from));
    const all = nums(V.flat()), lo = Math.min(...all), hi = Math.max(...all), e = 10 ** Math.floor(Math.log10((hi - lo) / 3 || 1)), st = [1, 2, 5, 10].map(k => k * e).find(k => (hi - lo) / k <= 4) || 1;
    const y0 = Math.floor(lo / st) * st, y1 = Math.max(Math.ceil(hi / st) * st, y0 + st), W = Math.max(s.getBoundingClientRect().width, 260), H = 210, up = 14, dn = 24, lf = 48, rt = 10;
    const x = i => lf + (n > 1 ? i / (n - 1) : .5) * (W - lf - rt), y = v => H - dn - (H - up - dn) * (v - y0) / (y1 - y0);
    let g = ''; for (let q = y0; q <= y1 + st / 1e3; q += st) g += `<line x1="${lf}" x2="${W}" y1="${y(q)}" y2="${y(q)}" stroke="var(--line)"/><text x="${lf - 6}" y="${y(q) + 4}" text-anchor="end">${f(+q.toFixed(4))}</text>`;
    const marks = P.map((p, i) => [p, i]).filter(([p]) => p.endsWith(isQ(p) ? 'Q1' : '-01')), skip = Math.ceil(marks.length * 44 / (W - lf));
    marks.forEach(([p, i], j) => { if (j % skip === 0 && x(i) < W - 30) g += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${p.slice(0, 4)}</text>`; });
    V.forEach((v, k) => { let pen = 'M', path = ''; v.forEach((a, i) => { if (a == null) { pen = 'M'; return; } path += `${pen}${x(i).toFixed(1)} ${y(a).toFixed(1)}`; pen = 'L'; if (v[i - 1] == null && v[i + 1] == null) g += `<circle cx="${x(i)}" cy="${y(a)}" r="3" fill="${LOAN.lines[as[k]]}"/>`; }); const line = (q, dash) => q && `<path d="${q}" fill="none" stroke="${LOAN.lines[as[k]]}" stroke-width="2" stroke-linejoin="round"${dash ? ' stroke-dasharray="5 4"' : ''}/>`;
      if (!d.proxy) { g += line(path); return; }
      // 兩端任一點是推算值，這一段就畫虛線；連續同樣式的線段併成一條。
      const pt = i => `${x(i).toFixed(1)} ${y(v[i]).toFixed(1)}`; let run = '', was = null;
      for (let i = 1; i < n; i++) {
        if (v[i] == null || v[i - 1] == null) { g += line(run, was); run = ''; was = null; continue; }
        const dash = isGuess(d, P[i]) || isGuess(d, P[i - 1]);
        if (dash !== was) { g += line(run, was); run = 'M' + pt(i - 1); was = dash; }
        run += 'L' + pt(i);
      }
      g += line(run, was); });
    s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.innerHTML = g + `<line class="x" y1="${up}" y2="${H - dn}" stroke="var(--mute)" visibility="hidden"/>`;
    s.onpointermove = ev => {
      const i = Math.max(0, Math.min(n - 1, Math.round((ev.clientX - s.getBoundingClientRect().left - lf) / (W - lf - rt) * (n - 1)))), l = s.querySelector('.x');
      l.setAttribute('x1', x(i)); l.setAttribute('x2', x(i)); l.setAttribute('visibility', 'visible');
      tip(ev, `<b>${ym(P[i])}</b>${isGuess(d, P[i]) ? ' 推算' : ''}<br>` + as.map((a, k) => `${a} ${V[k][i] == null ? '缺資料' : V[k][i].toFixed(dp) + (u === '%' ? '%' : ' ' + u)}`).join('<br>'));
    };
    s.onpointerleave = () => { tip(); s.querySelector('.x').setAttribute('visibility', 'hidden'); };
  });
  $('loancsv').onclick = () => {
    const rows = Object.values(LOAN.charts).filter(([m]) => M[m]).flatMap(([m, name, u]) => M[m].periods.flatMap((p, i) => loanAreas(M[m]).map(a => [p, a, name, loanVal(M[m], a, i) ?? '', u, isGuess(M[m], p) ? '本站推算' : '官方公布'])));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\uFEFF' + [['期別', '地區', '指標', '數值', '單位', '性質'], ...rows].map(r => r.join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = 'mortgage-affordability.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
}

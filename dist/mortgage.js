'use strict';
// 房貸與資金頁：房價負擔能力（季）、新承做房貸（季）、五大銀行購屋貸款利率、新承做金額與房貸、建築貸款餘額（月，全國）。資料取自 /api/v1/mortgage，只到縣市層級。
// 共用 app.js 的 f、rate、pc、cl、tip、ym、qtr、nums、group、table、seg、source、data，與 supply.js 的 ends。
let M = null; // 沒有資料時沿用快照表格
const LOAN = { years: 10, lines: { 台北市: 'var(--k0)', 新北市: 'var(--k1)', 全國: 'var(--mute)', 購置住宅貸款: 'var(--d0)', 建築貸款: 'var(--ink)', 當月: 'var(--d2)', '近 12 個月平均': 'var(--d0)' },
  charts: {
    burden: ['housing_loan_burden', '房貸負擔率', '%', 2], pir: ['housing_price_income', '房價所得比', '倍', 2],
    ltv: ['new_mortgage_ltv', '核貸成數', '%', 2], rate: ['new_mortgage_rate', '平均利率', '%', 2], bank: ['house_loan_rate', '五大銀行購屋貸款利率', '%', 3],
    grow: ['fund_growth', '餘額比一年前增減', '%', 2], fresh: ['fund_new', '五大銀行新承做房貸金額', '億元', 0],
  },
  // 資金面原始數列，單位百萬元。前兩項畫圖前先換算，見 fundData。
  funds: { house_loan_balance: '購置住宅貸款餘額', construction_loan_balance: '建築貸款餘額', house_loan_amount: '五大銀行新承做房貸金額' } };
// 1993-07 建築貸款餘額單月增加逾六成，之後一年的年增率都超過 100%，會把其他年份壓平，所以年增率圖從 1997 年畫起。
const GROWTH_FROM = '1997-01';
// 2008-11 起五大銀行由彰銀換成土銀，前後金額不能直接比，跨過這個月的 12 個月平均留空。
const FIVE_BANKS = '2008-11';
function fundData() {
  const out = {}, h = M.house_loan_balance, c = M.construction_loan_balance, a = M.house_loan_amount, yoy = v => v.map((x, i) => x == null || v[i - 12] == null ? null : rate(v[i - 12], x, 0));
  if (h && c && h.periods.join() === c.periods.join()) {
    const k = Math.max(12, h.periods.indexOf(GROWTH_FROM)), g = d => ({ all: yoy(d.values['全國'].all).slice(k) });
    out.fund_growth = { periods: h.periods.slice(k), values: { 購置住宅貸款: g(h), 建築貸款: g(c) } };
  }
  if (a) {
    const v = a.values['全國'].all.map(x => x == null ? null : x / 100), k = a.periods.indexOf(FIVE_BANKS);
    out.fund_new = { periods: a.periods, values: { 當月: { all: v }, '近 12 個月平均': { all: roll(v).map((x, i) => x == null || k > 0 && i >= k && i < k + 11 ? null : x / 12) } } };
  }
  return out;
}
const loanData = m => M[m] || fundData()[m];
const loanAreas = d => Object.keys(LOAN.lines).filter(a => d.values[a]);
const loanVal = (d, a, i) => d.values[a]?.all[i] ?? null;
const step = d => isQ(d.periods[0]) ? 4 : 12;
// 差距用百分點或倍數表示，不算變化率。
const gapTo = (d, a, back, u, dp) => { const i = d.periods.length - 1, x = loanVal(d, a, i), y = loanVal(d, a, i - back); if (x == null || y == null) return ['—', '']; const v = +(x - y).toFixed(dp); return [(v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(dp) + (u === '%' ? ' 個百分點' : ' ' + u), cl(v)]; };

function loanWhy() {
  const b = M.housing_loan_burden, r = M.house_loan_rate, t = [];
  if (b) t.push(`${ym(b.periods.at(-1))}房貸負擔率：台北市 ${loanVal(b, '台北市', b.periods.length - 1).toFixed(2)}%，新北市 ${loanVal(b, '新北市', b.periods.length - 1).toFixed(2)}%。`);
  if (r) t.push(`${ym(r.periods.at(-1))}五大銀行購屋貸款利率 ${loanVal(r, '全國', r.periods.length - 1).toFixed(3)}%。`);
  const h = M.house_loan_balance, c = M.construction_loan_balance;
  if (h && c) t.push(`${ym(h.periods.at(-1))}底全國房貸餘額比一年前 ${fundPc(fundGap(h))}，建築貸款 ${fundPc(fundGap(c))}。`);
  return t.join('');
}
// 自己的百分比寫法：app.js 的 pc 會跟著總覽選的指標改用百分點。
const fundPc = r => r == null ? '缺比較期' : Math.abs(r) < .05 ? '持平' : (r > 0 ? '+' : '−') + Math.abs(r).toFixed(1) + '%';
const fundGap = d => { const v = d.values['全國'].all; return rate(v.at(-13), v.at(-1), 0); };
const trillion = v => (v / 1e6).toFixed(2) + ' 兆元', hundredM = v => f(Math.round(v / 100)) + ' 億元';
const fundSvg = (k, label) => `<svg class="sup" data-m="${k}" role="img" aria-label="${label}"></svg>`;
const fundName = a => `<i class="sw" style="background:${LOAN.lines[a]}"></i>${a}`;
function fundBlock() {
  const h = M.house_loan_balance, c = M.construction_loan_balance, a = M.house_loan_amount, D = fundData(); let out = '';
  const diff = r => `<span class="${cl(r)}">${fundPc(r)}</span>`;
  if (D.fund_growth) out += `<div><h3 style="margin-top:16px">貸款餘額　<span class="mute">${ym(h.periods.at(-1))}底</span></h3>` + table(['項目', '餘額', '比一年前'], [['購置住宅貸款', h], ['建築貸款', c]].map(([n, d]) => [fundName(n), trillion(d.values['全國'].all.at(-1)), diff(fundGap(d))]))
    + `<p class="mute">下圖是餘額比一年前增減的百分比${h.periods[0] < GROWTH_FROM ? '，從 1997 年畫起。更早的餘額在 CSV' : ''}。</p>${fundSvg('grow', '購置住宅貸款與建築貸款餘額的年增減率走勢')}<small>${loanSource(h, '中央銀行')}</small></div>`;
  if (D.fund_new) {
    const v = a.values['全國'].all, avg = D.fund_new.values['近 12 個月平均'].all, i = v.length - 1;
    out += `<div><h3 style="margin-top:16px">五大銀行新承做房貸　<span class="mute">${ym(a.periods[i])}</span></h3>` + table(['項目', '金額', '比一年前'], [[fundName('當月'), hundredM(v[i]), diff(fundGap(a))], [fundName('近 12 個月平均'), avg[i] == null ? '—' : f(Math.round(avg[i])) + ' 億元', diff(rate(avg[i - 12], avg[i], 0))]])
      + `<p class="mute">下圖單位是億元。單月受工作天數和農曆年影響，看平均較準。</p>${fundSvg('fresh', '五大銀行新承做房貸金額走勢')}<small>${loanSource(a, '中央銀行')}</small></div>`;
  }
  return out && group('全國房貸與建築貸款', `<p>這些是全國數字，不是雙北。餘額是還沒還清的貸款總額，建築貸款是借給建商買地和蓋房子的錢。餘額增加得變慢或減少，可能是銀行收緊，也可能是借的人變少或還款變多。</p><div class="cols">${out}</div><p>新承做金額只含五家銀行，不是全體銀行的總額。${a && a.periods[0] < FIVE_BANKS ? '2008 年 11 月起五大銀行由彰銀換成土銀，前後金額不能直接比。' : ''}</p>`);
}
function loanChart(k) {
  const [m, name, u, dp] = LOAN.charts[k], d = M[m]; if (!d) return '';
  const as = loanAreas(d), i = d.periods.length - 1;
  return `<div><h3 style="margin-top:16px">${name}　<span class="mute">${ym(d.periods[i])}</span></h3>` + table(['地區', '最新', '比一年前'], as.map(a => { const [t, c] = gapTo(d, a, step(d), u, dp), x = loanVal(d, a, i); return [`<i class="sw" style="background:${LOAN.lines[a]}"></i>${a}`, x == null ? '—' : x.toFixed(dp) + (u === '%' ? '%' : ' ' + u), `<span class="${c}">${t}</span>`]; }))
    + (i ? `<svg class="sup" data-m="${k}" role="img" aria-label="${name}走勢，${ym(d.periods[0])}到 ${ym(d.periods[i])}"></svg>` : '') + '</div>';
}
const loanSource = (d, org) => `<a target="_blank" rel="noopener" href="${d.source_url}">${org} ↗</a>　到 ${ym(d.periods.at(-1))}`;
// 某季全市新承做房貸利率：有歷史數列時用同一季，否則只有快照那一季。
const cityLoanRate = (city, p) => { const d = M?.new_mortgage_rate; return d ? loanVal(d, city, d.periods.indexOf(p)) : p === data.periods.loans ? data.loans.find(l => l[0] === city)?.[2] ?? null : null; };
function loanPage() {
  const b = M.housing_loan_burden, p = M.housing_price_income, l = M.new_mortgage_ltv, r = M.new_mortgage_rate, h = M.house_loan_rate;
  let out = `<div class="bar" style="padding-top:24px"><p class="mute">這一頁的統計只到縣市或全國。</p><div class="seg" id="lrange" role="group" aria-label="期間"></div></div>`;
  if (b || p) out += group('房價負擔能力', `<p>房貸負擔率是中位數所得家庭買中位數價格的房子時，每月房貸占可支配所得的比率，以貸款 7 成、20 年本息均攤計算。內政部的分級：30% 以下可合理負擔，50% 以上負擔能力過低。房價所得比是房價等於幾年的可支配所得。</p><div class="cols">${loanChart('burden')}${loanChart('pir')}</div>`
    + `<small>${b ? loanSource(b, '內政部地政司') : ''}</small><p>更新的季別要從內政部網站人工下載，所以會比其他資料晚。</p>`);
  if (l || r) out += group('新承做房貸', `<p>當季新辦房貸的平均，未分第二戶。成數以鑑估值加權。${LH ? '行政區的數字和 2009 年以來的走勢，看<a href="#loans">各區房貸</a>。' : ''}</p><div class="cols">${loanChart('ltv')}${loanChart('rate')}</div><small>${loanSource(l || r, '聯徵中心')}</small>`);
  if (h) {
    const v = h.values['全國'].all.slice(loanFrom(h)), P = h.periods.slice(loanFrom(h)), hi = Math.max(...nums(v)), lo = Math.min(...nums(v));
    out += group('五大銀行購屋貸款利率', `<p>台銀、合庫、土銀、華銀、一銀當月新辦購屋貸款的加權平均，是全國數字。含政策優惠房貸，所以可能比一般人拿到的利率低。</p>${loanChart('bank')}<p>這段期間最高 ${hi.toFixed(3)}%（${ym(P[v.lastIndexOf(hi)])}），最低 ${lo.toFixed(3)}%（${ym(P[v.lastIndexOf(lo)])}）。</p><small>${loanSource(h, '中央銀行')}</small>`);
  }
  out += fundBlock();
  return out + '<p style="margin-top:20px"><button id="loancsv">下載 CSV</button></p>';
}
const loanFrom = d => LOAN.years ? Math.max(0, d.periods.length - LOAN.years * step(d)) : 0;
function loanQuality() {
  const n = { housing_loan_burden: '房貸負擔率', housing_price_income: '房價所得比', new_mortgage_ltv: '新承做房貸核貸成數', new_mortgage_rate: '新承做房貸利率', house_loan_rate: '五大銀行購屋貸款利率', ...LOAN.funds };
  return group('房貸與負擔能力', table(['指標', '期間', '缺期'], Object.keys(n).filter(k => M[k]).map(k => { const d = M[k], miss = d.periods.filter((_, i) => loanAreas(d).some(a => loanVal(d, a, i) == null)); return [n[k], ym(d.periods[0]) + '到 ' + ym(d.periods.at(-1)), miss.map(ym).join('、') || '無']; })) + '<p>來源沒有公布的期別留空，不推估。2022 年第 3 季以前的內政部負擔能力附表多是圖片，數字由人工轉錄。所有季別都用表上的季變動與年變動核對。</p>');
}
// 折線圖。lines：[名稱, 顏色, 數值]，缺值斷線，前後都缺的單點畫成圓點。
function loanLines(s, P, lines, u, dp) {
  const n = P.length, V = lines.map(l => l[2]);
  s.onpointermove = s.onpointerleave = null;
  if (!nums(V.flat()).length) { s.innerHTML = '<text x="0" y="60">這段期間沒有資料</text>'; return; }
  const all = nums(V.flat()), lo = Math.min(...all), hi = Math.max(...all), e = 10 ** Math.floor(Math.log10((hi - lo) / 3 || 1)), st = [1, 2, 5, 10].map(k => k * e).find(k => (hi - lo) / k <= 4) || 1;
  const y0 = Math.floor(lo / st) * st, y1 = Math.max(Math.ceil(hi / st) * st, y0 + st), W = Math.max(s.getBoundingClientRect().width, 260), H = 210, up = 14, dn = 24, lf = 48, rt = 10;
  const x = i => lf + (n > 1 ? i / (n - 1) : .5) * (W - lf - rt), y = v => H - dn - (H - up - dn) * (v - y0) / (y1 - y0);
  let g = ''; for (let q = y0; q <= y1 + st / 1e3; q += st) g += `<line x1="${lf}" x2="${W}" y1="${y(q)}" y2="${y(q)}" stroke="var(--line)"/><text x="${lf - 6}" y="${y(q) + 4}" text-anchor="end">${f(+q.toFixed(4))}</text>`;
  const marks = P.map((p, i) => [p, i]).filter(([p]) => p.endsWith(isQ(p) ? 'Q1' : '-01')), skip = Math.ceil(marks.length * 44 / (W - lf));
  marks.forEach(([p, i], j) => { if (j % skip === 0 && x(i) < W - 30) g += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${p.slice(0, 4)}</text>`; });
  V.forEach((v, k) => { let pen = 'M', path = ''; v.forEach((a, i) => { if (a == null) { pen = 'M'; return; } path += `${pen}${x(i).toFixed(1)} ${y(a).toFixed(1)}`; pen = 'L'; if (v[i - 1] == null && v[i + 1] == null) g += `<circle cx="${x(i)}" cy="${y(a)}" r="3" fill="${lines[k][1]}"/>`; }); g += `<path d="${path}" fill="none" stroke="${lines[k][1]}" stroke-width="2" stroke-linejoin="round"/>`; });
  s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.innerHTML = g + `<line class="x" y1="${up}" y2="${H - dn}" stroke="var(--mute)" visibility="hidden"/>`;
  s.onpointermove = ev => {
    const i = Math.max(0, Math.min(n - 1, Math.round((ev.clientX - s.getBoundingClientRect().left - lf) / (W - lf - rt) * (n - 1)))), l = s.querySelector('.x');
    l.setAttribute('x1', x(i)); l.setAttribute('x2', x(i)); l.setAttribute('visibility', 'visible');
    tip(ev, `<b>${ym(P[i])}</b><br>` + lines.map(([a], k) => `${a} ${V[k][i] == null ? '缺資料' : V[k][i].toFixed(dp) + (u === '%' ? '%' : ' ' + u)}`).join('<br>'));
  };
  s.onpointerleave = () => { tip(); s.querySelector('.x').setAttribute('visibility', 'hidden'); };
}
// 每張圖各自縮放，不從零開始，因為只比較走勢；兩市與全國在同一張圖上，刻度相同。
function loanDraw() {
  seg('lrange', [[5, '近 5 年'], [10, '近 10 年'], [0, '全部']], LOAN.years, x => { LOAN.years = +x; render(); });
  document.querySelectorAll('svg.sup[data-m]').forEach(s => {
    const [m, , u, dp] = LOAN.charts[s.dataset.m], d = loanData(m), from = loanFrom(d);
    loanLines(s, d.periods.slice(from), loanAreas(d).map(a => [a, LOAN.lines[a], d.values[a].all.slice(from)]), u, dp);
  });
  $('loancsv').onclick = () => {
    const rows = [...Object.values(LOAN.charts), ...Object.entries(LOAN.funds).map(([m, n]) => [m, n, '百萬元'])].filter(([m]) => M[m]).flatMap(([m, name, u]) => M[m].periods.flatMap((p, i) => loanAreas(M[m]).map(a => [p, a, name, loanVal(M[m], a, i) ?? '', u])));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\uFEFF' + [['期別', '地區', '指標', '數值', '單位'], ...rows].map(r => r.join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = 'mortgage-affordability.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
}

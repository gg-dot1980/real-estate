'use strict';
// 市場溫度計：成交量、房價、預售新案與解約合成一個冷熱燈號，兩市各一個。計算在 linkstats.js 的 thermo，這裡只負責畫面。
// 資料取自 transfers、index、supply 三個介面與 series 的 presale_cancellations。共用 app.js 的 f、ym、group、tip、CITY、L，transfers.js 的 T、moveSave，priceindex.js 的 N，newcases.js 的 NC、ncAdd。
const TH = { cities: CITIES, lights: { cold: ['冷', 'var(--d0)'], cool: ['偏冷', 'var(--d1)'], mid: ['普通', 'var(--d3)'], warm: ['偏熱', 'var(--d5)'], hot: ['熱', 'var(--d6)'] },
  names: { sale: '成交量', hpi: '房價', cases: '預售新案', cancel: '預售解約' } };
let thMemo = {};
function thData() {
  const can = L.presale_cancellations, from = [T, N, NC, can];
  if (thMemo.from && from.every((x, i) => x === thMemo.from[i])) return thMemo.out;
  const out = {};
  for (const c of TH.cities) {
    const tp = c === '台北市', h = N?.[ID[c]], cases = NC?.[tp ? 'taipei_presale_cases' : `${ID[c]}_presale_list_cases`], sale = T?.cities[c]?.sale; // 新北各期都用清冊，不和季報接在一起
    out[c] = h?.values['全市'] && cases && sale ? LS.thermo({ sale: LS.monthly(T.periods, sale, 'sum'), hpi: h.periods[0][4] === 'Q' ? LS.quarterly(h.periods, h.values['全市']) : LS.monthly(h.periods, h.values['全市'], 'mean'), cases: LS.quarterly(cases.periods, ncAdd(cases)), cancel: tp && can ? LS.quarterly(can.periods, can.values[c]) : null }) : null;
  }
  thMemo = { from, out }; return out;
}
const thReady = () => Object.values(thData()).every(Boolean);
const thWord = s => TH.lights[LS.light(s)][0], thQ = k => ym(LS.qs(k)), thLamp = k => `<i class="lamp" style="background:${TH.lights[k][1]}"></i>`;
const thMore = (a, b, up = '多', down = '少') => { const c = rate(b, a, 0); return c == null || isNaN(c) ? '' : flat(c) ? '和一年前差不多' : `比一年前${c > 0 ? up : down} ${Math.abs(c).toFixed(1)}%`; };
const thSay = { sale: i => [`近一年 ${f(i.now)} 棟`, thMore(i.now, i.before)], hpi: i => [flat(i.now) ? '和一年前差不多' : `比一年前${i.now < 0 ? '跌' : '漲'} ${Math.abs(i.now).toFixed(1)}%`, i.before == null ? '' : flat(i.before) ? '一年前是持平' : `一年前是${i.before < 0 ? '跌' : '漲'} ${Math.abs(i.before).toFixed(1)}%`],
  cases: i => [`近一年 ${f(i.now)} 案`, thMore(i.now, i.before)], cancel: i => [`當季 ${f(i.now)} 件`, i.before == null ? '' : `一年前 ${f(i.before)} 件`] };

function thWhy() {
  const d = thData();
  return TH.cities.map(c => `${c} ${thQ(d[c].K)}${d[c].items.some(i => i.late) ? '的初步燈號' : ''}是「${thWord(d[c].score)}」`).join('，') + '。都是和自己的過去比，不是比哪一市房價高。';
}
// 燈號那一季之後已經公布的月份，不算進燈號。新北的月報比全國統計早，補在後面。
function thLatest(c, K) {
  const m = new Map(T.periods.map((p, i) => [p, T.cities[c].sale[i]])), nt = c === '新北市' && metric('nt', CITY.indexOf(c));
  if (nt) nt.periods.forEach((p, i) => { const v = nt.get(nt.all, i); if (!m.has(p) && v != null) m.set(p, v); });
  return [...m].filter(([p, v]) => v != null && LS.qi(p) > K).map(([p, v]) => { const r = rate(m.get(`${p.slice(0, 4) - 1}${p.slice(4)}`), v, 10); return `${mo(p)} 月 ${f(v)} 棟${r == null || isNaN(r) ? '' : `（比去年同月${flat(r) ? '持平' : `${r > 0 ? '多' : '少'} ${Math.abs(r).toFixed(1)}%`}）`}`; });
}
function thCard(c) {
  const o = thData()[c], late = o.items.filter(i => i.late), next = thLatest(c, o.K), d = o.prev == null ? 0 : o.score - o.prev;
  return `<div class="role th" data-c="${c}"><h3>${c}<span class="mute">${thQ(o.K)}${late.length ? '（初步）' : ''}</span></h3><div class="big">${thLamp(o.light)}${TH.lights[o.light][0]}<small>${o.score.toFixed(0)} 分</small></div>
<p>${Math.abs(d) < 3 ? '和上一季差不多' : d > 0 ? '比上一季熱' : '比上一季冷'}${o.prev == null ? '' : `（${o.prev.toFixed(0)} 分）`}${o.year == null ? '' : `，一年前是「${thWord(o.year)}」（${o.year.toFixed(0)} 分）`}。</p>
<div class="sc five" role="img" aria-label="${o.score.toFixed(0)} 分，換算法在 ${o.lo.toFixed(0)} 到 ${o.hi.toFixed(0)} 分之間"><i style="left:${o.lo}%;width:${o.hi - o.lo}%"></i><u style="left:${o.score}%"></u></div><div class="five-ends">${Object.values(TH.lights).map(l => `<span>${l[0]}</span>`).join('')}</div>
<p class="mute">${o.robust ? '框線是換算法的範圍，燈號都一樣。' : `框線是換算法的範圍，會落在「${thWord(o.lo)}」到「${thWord(o.hi)}」之間。`}</p>
<div class="ths">${o.items.map(i => { const [a, b] = thSay[i.id](i); return `<div><b>${TH.names[i.id]}</b><span>${a}${b ? `<small>${b}</small>` : ''}${i.late ? `<small>先用 ${thQ(i.q)}</small>` : ''}</span><em>${thLamp(i.light)}${TH.lights[i.light][0]}</em></div>`; }).join('')}</div>
${next.length ? `<p class="note">燈號之後的買賣移轉：${next.join('、')}。</p>` : ''}</div>`;
}
function thPage() {
  const d = thData(), tp = d['台北市'] || { items: [] }, more = CITIES.filter(c => c !== '台北市'), first = (c, id) => { const h = d[c].hist.find(([k]) => d[c].parts(k).some(p => p[0] === id)); return h ? thQ(h[0]) : null; }, joins = [['新案', first(CITIES[0], 'cases')], ['台北市的解約', CITY.includes('台北市') ? first('台北市', 'cancel') : null]].filter(x => x[1]);
  return `<aside class="est"><strong>計算推估，僅供參考</strong><p>本站用官方公開資料計算，不是官方燈號，也不預測房價。</p></aside>`
    + group('現在的燈號', `<p>每一項都和自己的過去比，看現在算多還是少。所以成交量就算比去年略多，和過去十年比仍可能偏冷。</p><div class="cols">${TH.cities.map(thCard).join('')}</div>${more.length && (tp.items.some(i => i.id === 'cancel') || !CITY.includes('台北市')) ? `<p>${more.join('、')}沒有每季的預售解約件數，資料不足，所以少一項。${CITIES.length > 1 ? '各縣市的分數不能直接相比。' : ''}</p>` : ''}${CITIES.some(c => EST.includes(c)) ? `<p><span class="tag wait">推估</span>　${CITIES.filter(c => EST.includes(c)).join('、')}的房價用本站推估的指數。</p>` : ''}`)
    + group('歷年燈號', `<p>每一根是一季，越高越熱。</p><div class="key">${Object.values(TH.lights).map(([t, c]) => `<span><i style="background:${c}"></i>${t}</span>`).join('')}</div><div class="cols">${TH.cities.map(c => `<div><h3 style="margin-top:16px">${c}</h3><svg class="sup" data-c="${c}" role="img" aria-label="${c}歷年燈號，${thQ(d[c].hist[0][0])}到 ${thQ(d[c].K)}"></svg></div>`).join('')}</div>${joins.length ? `<p>早期只有成交量和房價。${joins.map(([n, q]) => `${n}從 ${q}`).join('，')}起才算進來。</p>` : ''}<button id="thcsv" style="margin-top:12px">下載歷年分數 CSV</button>`)
    + `<article class="block how"><h2>怎麼算</h2><p><b>分數</b>每一項都看目前比自己過去 40 季的多少季熱，換成 0 到 100 分，再平均。每 20 分換一個燈號。</p><p><b>四項指標</b>成交量是近一年買賣移轉棟數，房價是住宅價格指數比一年前的漲跌，預售新案是近一年新申報的案數，預售解約是當季申報件數，越多越冷。</p><p><b>比重</b>成交量和房價各算兩份。新案和解約只有幾年資料，各算一份，也只能和這幾年比。</p><p><b>框線</b>改成四項一樣重、只比近 5 年，或拿掉任一項時，分數的範圍。</p><p><b>會慢一點</b>移轉登記比簽約晚約一到兩個月，近一年合計也比單季慢反應，所以市場轉向時，燈號通常較晚才變。</p><p><b>初步</b>有一項還沒公布時，先用它的前一季，公布後會重算。</p>
<p><b>來源</b>${[[T, '買賣移轉'], ...CITIES.map(c => [N[ID[c]], `${c}房價指數`]), ...CITIES.map(c => [NC[c === '台北市' ? 'taipei_presale_cases' : `${ID[c]}_presale_list_cases`], `${c}預售新案`]), [tp.items.some(i => i.id === 'cancel') && { source_url: 'https://land.gov.taipei/News.aspx?n=0ABE9F8A3E5B75C2' }, '台北市預售解約']].filter(x => x[0]?.source_url).map(([x, n]) => `<a target="_blank" rel="noopener" href="${x.source_url}">${n} ↗</a>`).join('　')}</p></article>`;
}
function thDraw() {
  const d = thData(), k0 = Math.min(...TH.cities.map(c => d[c].hist[0][0])), n = Math.max(...TH.cities.map(c => d[c].K)) - k0 + 1, H = 210, up = 10, dn = 24, lf = 34;
  document.querySelectorAll('#page svg.sup').forEach(s => {
    const o = d[s.dataset.c], m = new Map(o.hist), W = Math.max(s.getBoundingClientRect().width, 260), st = (W - lf) / n, y = v => H - dn - (H - up - dn) * v / 100;
    let g = ''; for (const q of [0, 20, 40, 60, 80, 100]) g += `<line x1="${lf}" x2="${W}" y1="${y(q)}" y2="${y(q)}" stroke="var(--line)"/><text x="${lf - 6}" y="${y(q) + 4}" text-anchor="end">${q}</text>`;
    for (let i = 0; i < n; i++) {
      const v = m.get(k0 + i), x = lf + i * st;
      if (v != null) g += `<rect x="${x + st * .1}" y="${y(Math.max(v, 1.5))}" width="${st * .8}" height="${H - dn - y(Math.max(v, 1.5))}" rx="1.5" fill="${TH.lights[LS.light(v)][1]}"/>`;
      if ((k0 + i) % 4 === 0 && (k0 + i) / 4 % Math.ceil(38 / (st * 4)) === 0 && x < W - 30) g += `<text x="${x}" y="${H - 6}">${(k0 + i) / 4}</text>`;
    }
    s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.innerHTML = g;
    s.onpointermove = e => { const k = k0 + Math.max(0, Math.min(n - 1, Math.floor((e.clientX - s.getBoundingClientRect().left - lf) / st))), v = m.get(k); tip(e, `<b>${thQ(k)}</b><br>` + (v == null ? '沒有分數' : `${thWord(v)}，${v.toFixed(0)} 分<br>` + o.parts(k).map(([id, p]) => `${TH.names[id]} ${p.toFixed(0)}`).join('<br>'))); };
    s.onpointerleave = () => tip();
  });
  $('thcsv').onclick = () => moveSave('market-thermometer.csv', [['城市', '季', '分數', '燈號', ...Object.values(TH.names).map(x => x + '分數')], ...TH.cities.flatMap(c => d[c].hist.map(([k, v]) => { const p = Object.fromEntries(d[c].parts(k)); return [c, LS.qs(k), v.toFixed(1), thWord(v), ...Object.keys(TH.names).map(id => p[id]?.toFixed(1))]; }))]);
}

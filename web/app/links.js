'use strict';
// 「我想🔍」的六個試算頁（want.js 的 ROLES）和「連動與政策」頁。計算在 linkstats.js，資料取自 index、mortgage、transfers、supply、rents 五個介面，這裡只負責畫面。
// 共用 app.js 的 f、rate、cl、tip、ym、seg、group、table、N、BUILD、M、T、U、R，與 transfers.js 的 moveSave。
let RENTS = null; // 房租指數與消費者物價，取自 /api/v1/index 的 rents。沒有時不出現「比較買或租」和房租的連動
const AN = { city: CITIES.includes(keep('city')) ? keep('city') : CITIES[0], pair: 'ltv|sale', scene: 'half', open: false, input: {},
  names: { rate: '房貸利率', ltv: '核貸成數', sale: '成交量', hpi: '房價', permit: '住宅建照', cost: '營造成本', cloan: '全國建築貸款', rent: '房租', cpi: '消費者物價' },
  kinds: { yes: ['看得出來', 5, ''], part: ['部分期間有', 3.5, ''], maybe: ['可能有', 2.5, '7 5'], no: ['看不出來', 1.5, '2 5'] },
  levels: { hard: '比過去難', mid: '和過去差不多', easy: '比過去容易' },
  fields: [['price', '房價（萬元）'], ['yield', '毛投報率（%）'], ['ltv', '貸款成數（%）'], ['rate', '房貸利率（%）'], ['rentUp', '房租每年漲（%）'], ['up', '房價每年漲（%）'], ['term', '貸款年限（年）'], ['invest', '投資報酬率（%）'], ['hold', '每年持有成本占房價（%）'], ['buyCost', '買進成本占房價（%）'], ['sellCost', '賣出成本占房價（%）']] };
const CBC = 'https://www.cbc.gov.tw/tw/', LTV_RULES = CBC + 'dl-196466-e9ba3d2799e24813837e657c90003e2b.html', RATE_RULES = CBC + 'dl-231296-5b92d6e68718415aa725ee1bc226ba22.html', DEC18 = CBC + 'cp-302-197347-b0c83-1.html', YOUTH = 'https://www.mof.gov.tw/singlehtml/384fb3077bb349ea973e7fc6f13b6974?cntId=';
// 人工整理自官方公告，有新措施要在這裡加一行。
const POLICY = [
  ['2026-12-18', '放寬', '第 2 戶房貸取消成數上限，第 3 戶以上、法人、豪宅與餘屋貸款提高到 4 成', DEC18],
  ['2026-12-18', '升息', '央行升息半碼，重貼現率到 2.125%', DEC18],
  ['2026-09-18', '放寬', '第 2 戶房貸提高到 7 成', LTV_RULES],
  ['2026-08-01', '補貼', '青安 3.0：一般 1,000 萬、新婚 1,200 萬、育兒 1,500 萬元；台北房價上限 3,500 萬、新北 2,500 萬元，並加上年齡與所得條件', YOUTH + '482aa9c142b34abc83750cb64c15cb11'],
  ['2026-03-20', '放寬', '第 2 戶房貸提高到 6 成', LTV_RULES],
  ['2024-09-20', '收緊', '第 2 戶降到 5 成並擴及全國，第 3 戶以上、法人、豪宅與餘屋貸款 3 成', LTV_RULES],
  ['2024-06-14', '收緊', '雙北等 8 縣市第 2 戶房貸降到 6 成', LTV_RULES],
  ['2024-03', '升息', '央行升息半碼，重貼現率到 2%', RATE_RULES],
  ['2023-08-01', '補貼', '新青安：額度 1,000 萬元、最長 40 年、寬限期 5 年，利率補貼共 1.5 碼', YOUTH + '53d6694072ee4bb6991738a1c35dced2'],
  ['2023-06-16', '收緊', '雙北等 8 縣市第 2 戶房貸最高 7 成', LTV_RULES],
  ['2022-03', '升息', '央行開始升息，到 2023 年 3 月共 5 次、0.75 個百分點', RATE_RULES],
  ['2021-12-17', '收緊', '第 3 戶以上房貸與餘屋貸款降到 4 成', LTV_RULES],
  ['2021-09-24', '收緊', '雙北等 8 縣市第 2 戶房貸取消寬限期', LTV_RULES],
  ['2021-03-19', '收緊', '第 3 戶房貸降到 5.5 成，第 4 戶以上 5 成', LTV_RULES],
  ['2020-12-08', '收緊', '央行第一度信用管制：自然人第 3 戶以上房貸最高 6 成，並限制公司法人、豪宅、購地與餘屋貸款', LTV_RULES],
];

// ---------- 資料 ----------
let anMemo = {};
function anData() {
  const from = [N, BUILD, RENTS, M, T, U, R];
  if (anMemo.from && from.every((x, i) => x === anMemo.from[i])) return anMemo;
  const C = LS.build({ index: N, costs: BUILD, rents: RENTS, mortgage: M, transfers: T, supply: U, deals: R });
  return anMemo = { from, C };
}
const anOnce = (k, fn) => { const d = anData(); return d[k] ??= fn(d.C); }; // 相關計算較花時間，同一份資料只算一次
const anRel = () => anOnce('rel', C => LS.relations(C, LS.BUY)), anRentRel = () => anOnce('rentRel', C => LS.relations(C, LS.RENTING, 2010 * 4));
const anRoles = c => anOnce('role' + c, C => LS.difficulty(C[c])), anYield = c => anOnce('yield' + c, C => LS.yields(C[c]));
const anReady = () => { const { C } = anData(); return !!C && Object.keys(C).every(anRoles); };
const anRenting = () => { const { C } = anData(); return !!C && Object.values(C).every(s => s.rent) && Object.keys(C).every(anYield); };
// 各頁要有哪些資料才算得出來。
const anAll = fn => { const { C } = anData(); return !!C && Object.keys(C).every(fn); };
const AN_OK = { buy: () => anAll(anDeal), sell: () => anAll(anDeal), rent: () => anAll(startRent), let: () => anAll(c => startRent(c) && anDeal(c)?.y > 0), build: () => anAll(c => anDeal(c) && startBuilder(c, LUXURY.at[c])), cmp: () => anRenting(), links: () => anReady() };

// ---------- 用詞 ----------
const anSign = (v, d = 2) => v == null ? '—' : (+v.toFixed(d) > 0 ? '+' : +v.toFixed(d) < 0 ? '−' : '') + Math.abs(v).toFixed(d);
const anNum = (v, d) => v == null ? '—' : (v < 0 ? '−' : '') + Math.abs(v).toLocaleString('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d });
const anLag = l => l ? l + ' 季後' : '同一季', anQ = k => ym(LS.qs(k)), anUnit = m => m === 'rate' || m === 'ltv' ? '百分點' : '%', anColor = r => r > 0 ? 'var(--d6)' : 'var(--d0)', anKey = o => o.x + '|' + o.y;
const anMoves = m => m === 'hpi' ? '房價漲得比較快時' : m === 'cpi' ? '物價漲得比較快時' : m === 'rent' ? '房租漲得比較快時' : AN.names[m] + '上升時';
const anThen = o => ['hpi', 'rent'].includes(o.y) ? `${AN.names[o.y]}漲幅多半${o.best.r > 0 ? '變大' : '變小'}` : `${AN.names[o.y]}多半${o.best.r > 0 ? '增加' : '下降'}`;
const anSay = o => o.k === 'no' ? `看不出${AN.names[o.x]}和之後的${AN.names[o.y]}有穩定關係` : `${anMoves(o.x)}，${anLag(o.best.lag)}的${anThen(o)}`;
const anWeak = o => o.parts.filter(s => s.r != null && (Math.sign(s.r) !== Math.sign(o.best.r) || Math.abs(s.r) < .3)).map(s => s.name + ' 年');
function anNote(o) {
  const w = anWeak(o).join('、');
  return o.k === 'yes' ? '每段期間方向都一致。' : o.k === 'part' ? `整體成立，但${w}幾乎看不到，或方向相反。` : (o.k === 'maybe' ? '證據還差一點' : '還不能排除是巧合') + (w ? `，而且${w}的關係很弱或方向相反。` : '，雖然各段期間方向一致。');
}
const AN_ORDER = { yes: 0, part: 1, maybe: 2, no: 3 }, anSort = l => [...l].sort((a, b) => AN_ORDER[a.k] - AN_ORDER[b.k] || a.q - b.q);
const anOf = (list, c) => anSort(list.filter(o => o.c === c));

const AN_WHY = { buy: '要準備多少錢、每個月付多少、買得到哪些房子，以及買和租哪個比較省。', sell: '扣掉仲介費、稅和剩下的貸款，賣掉房子還剩多少。', rent: '預算租得到哪些行政區、能領多少租金補貼、簽約要準備多少錢。', let: '扣掉稅、修繕和空租後，租金占房價多少，哪種出租方式留下最多。', build: '賣一戶預售屋，土地、營造、其他費用和利潤各占多少。' };
function anWhy(page) {
  if (AN_WHY[page]) return AN_WHY[page];
  const c = AN.city;
  if (page === 'links') {
    const o = anOf(anRel(), c)[0], r = anRoles(c), of = l => r.list.filter(x => x.level === l).map(x => x.name).join('、');
    return `${c} ${anQ(r.K)}和自己過去十年比，` + Object.entries(AN.levels).map(([l, t]) => of(l) && `${t}的是${of(l)}`).filter(Boolean).join('；') + `。最明顯的關係：${anSay(o)}（${AN.kinds[o.k][0]}）。`;
  }
  const g = anGap(c), k = Math.max(...g.keys()), past = g.get(k - 24), by = {}; // past：6 年前
  if (!anBad(anInput(c)).length) for (const x of anScenes(c)) (by[anVerdict(anRun(c, x.up))] ||= []).push(x.text);
  return `${c} 30 坪的房子，${Object.entries(by).map(([v, l]) => `${l.join('或')}時，${v}`.replace('%時', '% 時')).join('；')}。`.replace(/^.*，。$/, '') + `${c} ${anQ(k)}推估毛投報率比房貸利率${anGapSay(g.get(k))}${past == null ? '' : `，${anQ(k - 24)}是${anGapSay(past)}`}。還沒扣稅費、修繕和空租。`;
}
const anGapSay = v => Math.abs(v) < .005 ? '一樣' : `${v > 0 ? '高' : '低'} ${Math.abs(v).toFixed(2)} 個百分點`;
const anRentName = c => c === '台北市' ? '台北市' : '全國';
const anRentNow = c => { const s = anData().C[c], a = LS.pct(s.rent), b = LS.pct(s.cpi), k = Math.min(Math.max(...a.keys()), Math.max(...b.keys())); return [k, a.get(k), b.get(k)]; };
const anGap = c => { const s = anData().C[c], e = anYield(c).est; return new Map([...e].filter(([k]) => s.rate.has(k)).map(([k, v]) => [k, v - s.rate.get(k)])); };

// ---------- 組頁 ----------
const AN_CMP = ['買的累計淨成本：自備款、本息、持有和買賣成本、房地合一稅，扣掉賣房並還清貸款後拿回的錢。租的是付出的房租。', '兩邊付出的錢，都加上原本可以賺的投資報酬（預設每年 2%），才能公平比較。', '結果隨假設改變，不是預測。'];
const anHow = {
  buy: ['依滑桿的總價，算出一次要付和每個月要付的錢，每項都標明依據和來源。'], sell: ['依滑桿的賣價、持有年數、買價和貸款計算，沒填的數字用估計值。'],
  rent: ['依滑桿的月租，對照各區租約，再乘上法定上限的月數。'], let: ['依滑桿的月租和房價，扣掉各項稅費計算。'], build: ['從房價扣掉利潤和各項成本，倒推買得起多少錢的土地。'], cmp: AN_CMP,
  links: ['誰和誰一起動：每一季和一年前比，看兩個項目在 0 到 8 季後是否同步，再排除巧合。', '難易度：每個指標排在自己過去 40 季的哪個位置，再平均成 0 到 100 分。', '房租和物價用官方指數，從 2010 年算起，關係強弱的算法相同。', '看到一起動，不代表前者造成後者。'],
};
function anPage(page) {
  const c = zoneAt(page), cmp = anRenting() ? anBuyRent(page) : '';
  const body = { buy: () => startDeal(c) + cmp, sell: () => sellBlock(c), rent: () => rentFind(c) + kindRents(c) + startLease(c) + cmp, let: () => landlordBlock(c) + startOwner(c), build: () => startMake(c), cmp: anCmp, links: () => anLinks() + (anRenting() ? anRent() : '') }[page]();
  return `<aside class="est"><strong>計算推估，僅供參考</strong><p>本頁由本站用官方公開資料計算，不是官方公布的數字，也不是投資或購屋建議。<button id="anmore">看計算方式</button></p></aside>
<div class="pick typick"><div class="seg" id="ancity" role="group" aria-label="城市"></div></div>${ZONE_PAGES.includes(page) ? zonePicker() : ''}` + body + anMethod(page) + '<p style="margin:20px 0"><button id="ancsv">下載本頁計算結果 CSV</button></p>';
}
const anKinds = () => `<div class="key">${Object.values(AN.kinds).map(k => `<span><svg class="ln" viewBox="0 0 34 10" aria-hidden="true"><path d="M0 5H34" stroke="currentColor" stroke-width="${k[1]}" stroke-dasharray="${k[2]}"/></svg>${k[0]}</span>`).join('')}<span><i style="background:var(--d6)"></i>同向</span><span><i style="background:var(--d0)"></i>反向</span></div>`;
const anRow = (o, tag, attr = '') => `<${tag} ${attr}><span>${AN.names[o.x]} → ${AN.names[o.y]}</span><span>${AN.kinds[o.k][0]}</span><em>最明顯在${o.best.lag ? ' ' : ''}${anLag(o.best.lag)}，相關 ${anSign(o.best.r)}</em></${tag}>`;
function anLinks() {
  const r = anRoles(AN.city), late = POLICY.filter(p => LS.qi(p[0].slice(0, 7)) > r.K);
  const net = group('誰和誰一起動', `<p>都和一年前同一季相比。箭頭是時間先後，不代表前者造成後者。點一條線或一列看細節。</p><div class="cols anc"><div><svg id="annet" role="group" aria-label="四個項目的先後關係圖"></svg>${anKinds()}<div class="rl" id="anlist"></div></div><div id="andet" aria-live="polite"></div></div>`);
  return group('現在對誰比較難', `<p>以 ${anQ(r.K)}為準，和自己過去十年的每一季比。越靠右，代表比越多季難。這是條件的難易度，不是意願。</p><div class="cols">${r.list.map(x => anCard(x, r.K)).join('')}</div>`)
    + group('政策時間點', `${late.length ? `<p>標「還沒反映」的措施，生效時間晚於上面難易度用的資料期。</p>` : ''}${anPolicy(late)}`) + net;
}
function anPolicy(late) {
  const row = p => `<div class="ev"><time>${p[0].replaceAll('-', '/')}</time><b>${p[1]}</b><span>${p[2]}${late.includes(p) ? '　<span class="tag wait">還沒反映</span>' : ''}　<a target="_blank" rel="noopener" href="${p[3]}">來源 ↗</a></span></div>`, shown = Math.max(late.length, 5);
  return POLICY.slice(0, shown).map(row).join('') + `<details class="more"><summary>更早的 ${POLICY.length - shown} 項</summary>${POLICY.slice(shown).map(row).join('')}</details>`;
}
function anCard(o, K) {
  const d = o.score - (o.prev ?? o.score), u = i => i.unit;
  const heat = s => s < 20 ? 0 : s < 100 / 3 ? 1 : s < 45 ? 2 : s <= 55 ? 3 : s < 200 / 3 ? 4 : s <= 80 ? 5 : 6, first = o.hist[0], last = o.hist.at(-1), next = o.items.some(i => i.next != null);
  return `<div class="role"><h3>${o.name}<b>${AN.levels[o.level]}</b></h3><p class="mute">${o.score.toFixed(0)} 分，${o.prev == null ? '沒有一年前的分數' : `一年前 ${o.prev.toFixed(0)} 分，${Math.abs(d) < 10 ? '差不多' : d > 0 ? '現在更難' : '現在比較容易'}`}。${o.robust ? '換算法結論相同。' : '換算法結論會變，先當參考。'}</p>
<div class="sc" role="img" aria-label="${o.score.toFixed(0)} 分，不同算法在 ${o.lo.toFixed(0)} 到 ${o.hi.toFixed(0)} 分之間"><i style="left:${o.lo}%;width:${o.hi - o.lo}%"></i><u style="left:${o.score}%"></u></div><div class="two-ends"><span>比過去容易</span><span>比過去難</span></div>
<div class="fit names">${table(['指標', `${LS.qs(K).replace('Q', ' Q')}<br>一年前`, '比過去多少季難', ...(next ? [LS.qs(K + 1).replace('Q', ' Q')] : [])], o.items.map(i => [i.label + (i.scope ? `<br><span class="mute">${i.scope}</span>` : ''), `${anNum(i.now, i.dp)}${u(i)}<br><span class="mute">${anNum(i.prev, i.dp)}${i.prev == null ? '' : u(i)}</span>`, `${i.pc.toFixed(0)}%<br><span class="mute">共 ${i.n} 季</span>`, ...(next ? [i.next == null ? '未公布' : anNum(i.next, i.dp) + u(i)] : [])]))}</div>
<div class="strip" aria-hidden="true">${o.hist.map(([k, s]) => `<i style="background:var(--d${heat(s)})" data-t="${anQ(k)}：${s.toFixed(0)} 分"></i>`).join('')}</div><div class="two-ends"><span>${anQ(first[0])}</span><span>${anQ(last[0])}</span></div>${roleLinks(o.name)}</div>`;
}
function anRent() {
  const c = AN.city, list = anOf(anRentRel(), c), strong = list.filter(o => o.k !== 'no');
  return group('房租和物價', `<p>${anRentName(c)}房租指數和全國消費者物價，比一年前增加的百分比。</p><div class="key"><span><i style="background:var(--on)"></i>房租</span><span><i style="background:var(--k0)"></i>消費者物價</span></div><svg class="sup" id="anrent" role="img" aria-label="房租指數與消費者物價的年增率走勢"></svg><p>房租指數包含還在住的舊租約，所以變動比新簽的租金慢。新簽租金請看<a href="#overview">市場總覽</a>的「租金」。</p>`)
    + group('什麼和房租一起動', `<p>${strong.length ? strong.map(o => anSay(o) + `（${AN.kinds[o.k][0]}）`).join('；') + '。其他項目看不出穩定關係。' : `目前看不出${[...new Set(list.map(o => AN.names[o.x === 'rent' ? o.y : o.x]))].join('、')}和房租有穩定的先後關係。數字最高的是${AN.names[list[0].x]}，但還不能排除是巧合。`}</p><div class="rl still">${list.map(o => anRow(o, 'div')).join('')}</div><p>租金補貼沒有放進計算：各縣市核准戶數一年只有一筆，而補貼擴大的那幾年物價也在漲，分不出是誰的影響。</p>`);
}
function anCmp() {
  const c = AN.city, g = anGap(c), k = Math.max(...g.keys()), s = anData().C[c];
  return anBuyRent('cmp') + group('投報率對照房貸利率', `<p>${anQ(k)}推估毛投報率 ${anYield(c).est.get(k).toFixed(2)}%，新承做房貸利率 ${s.rate.get(k).toFixed(2)}%。圓點是實價登錄算出的單季投報率。</p><div class="key"><span><i style="background:var(--on)"></i>推估毛投報率</span><span><i style="background:var(--k0)"></i>房貸利率</span><span><i class="ring"></i>單季投報率</span></div><svg class="sup" id="angap" role="img" aria-label="推估毛投報率與房貸利率走勢"></svg><p>投報率是用整間房價算的。貸款 7 成時，租金仍可能高於房貸利息，但自備款也有成本。</p>`) + anDistricts();
}
// 各區近四季投報率減全市房貸利率。近四季資料還沒匯入時不出現。件數不到 30 的區不列。
const AN_FEW = 30;
function anDistrictRows(c) {
  const Y = R?.year, k = Y ? Y.areas[c]?.y.findLastIndex(v => v != null) ?? -1 : -1, rate = k < 0 ? null : anData().C[c].rate.get(LS.qi(Y.periods[k])); if (rate == null) return null;
  const all = areas(CITY.indexOf(c)).map(a => [a, Y.areas[a]?.y[k] ?? null, Y.areas[a]?.yn[k] ?? 0]), rows = all.filter(r => r[1] != null && r[2] >= AN_FEW).sort((a, b) => b[1] - a[1]);
  return { p: Y.periods[k], rate, rows, few: all.length - rows.length };
}
function anDistricts() {
  const d = anDistrictRows(AN.city); if (!d?.rows.length) return '';
  const max = Math.max(...d.rows.map(r => Math.abs(r[1] - d.rate)), .1);
  return group('各區投報率和房貸利率差多少', `<p>到 ${ym(d.p)}為止的近四季毛投報率，減全市房貸利率 ${d.rate.toFixed(2)}%，單位是百分點。${d.few ? `不到 ${AN_FEW} 件的 ${d.few} 區不列。` : ''}</p><div class="dr h"><span></span><span class="two-ends"><span>低於利率</span><span>高於利率</span></span><span>差距</span><span>件數</span></div>${d.rows.map(([a, y, n]) => { const v = y - d.rate; return `<div class="dr"><span>${a}</span><div><u></u><i style="width:${50 * Math.abs(v) / max}%;${v < 0 ? 'right' : 'left'}:50%;background:${v < 0 ? 'var(--d0)' : 'var(--d6)'}"></i></div><b>${anSign(v)}</b><span>${f(n)}</span></div>`; }).join('')}<p>出租和成交的房子不一定同一類，所以只看大概高低。</p>`);
}
function anMethod(page) {
  const p = (t, x) => `<p><b>${t}</b>${x}</p>`, link = (d, n) => d ? `<a target="_blank" rel="noopener" href="${d.source_url}">${n} ↗</a>` : '', e = page === 'cmp' && anYield(AN.city), compare = page === 'cmp' || anRenting() && ['buy', 'rent'].includes(page);
  const kinds = p('四種判斷', '「看得出來」是排除巧合後仍成立，而且每段期間方向一致。「部分期間有」是整體成立，但有一段幾乎消失。「可能有」是證據還差一點。其餘列為「看不出來」。剛好在門檻邊緣的，往保守的一級算。')
    + p('排除巧合', `每組看 0 到 8 季的落後期，再把資料分段打散重排 5,000 次，計算碰巧挑出同樣高數字的機會。兩市的買賣 ${anRel().length} 組${anRenting() ? `、房租 ${anRentRel().length} 組` : ''}各自一起檢驗，所以再用 Benjamini–Hochberg 校正。機會低於 5% 才算成立，5% 到 10% 列為「可能有」。`);
  const S1 = { index: CITIES.map(c => [N[ID[c]], `${c}房價指數`]), loan: [[M.new_mortgage_ltv, '新承做房貸']], deals: [[{ source_url: 'https://plvr.land.moi.gov.tw/DownloadOpenData' }, '實價登錄']], cost: [[BUILD?.taipei, '台北市營造成本'], [BUILD?.ntpc, '新北市營造成本'], [NEWS.length ? BUILD?.national : null, '全國營造成本']], rent: [[RENTS?.taipei, '台北市房租指數'], [RENTS?.national, '全國物價與房租指數']] };
  const src = { buy: ['deals', 'loan', 'index'], sell: ['deals', 'index', 'loan'], rent: ['deals', 'rent'], let: ['deals'], build: ['deals', 'cost'], cmp: ['deals', 'rent', 'index', 'loan'], links: ['index', 'loan', 'cost', 'rent'] }[page].flatMap(k => S1[k]).concat(page === 'links' ? [[M.housing_loan_burden, '房貸負擔率'], [M.house_loan_balance, '房貸與建築貸款'], [T, '買賣移轉'], [U.home_permit_floor, '住宅建照']] : []);
  return `<details class="block how" id="anhow"><summary>計算方式、限制和來源</summary><ul>${anHow[page].map(t => `<li>${t}</li>`).join('')}</ul>${START_HOW[page]?.() || ''}${page === 'links' ? kinds
    + p('比較的數字', '利率和成數用百分點差，其他用變動率，都和一年前同一季比，避免季節影響。')
    + p('成數上升不等於貸款變寬', '首購和自住買方變多時，平均成數也會上升。所以成數和成交量同步，可能是貸款條件，也可能是買方組成改變。')
    + p('成交量是登記日', '比簽約晚約一到兩個月，也含預售屋完工後的交屋。')
    + p('難易度分數', '每個指標先換成「比過去 40 季的多少季難」，再平均。67 分以上算比過去難，33 分以下算比過去容易。框線是換成全部歷史、近 5 年，或拿掉任一指標時的範圍。框線越寬，結論越不可靠。')
    + p('還缺的資料', '屋主的開價與銷售天數、建商的土地成本、銀行的核貸率。銀行的金額變少，可能是銀行收緊，也可能是借的人變少。')
    + (anRenting() ? p('哪些數字借用全國', `只有台北市有自己的房租指數，其他縣市用全國指數，只能當背景。${NEWS.length ? `${NEWS.join('、')}的營造成本也用全國指數。` : ''}${CITIES.some(c => EST.includes(c)) ? `${CITIES.filter(c => EST.includes(c)).join('、')}沒有夠長的官方房價指數，用本站推估的指數。` : ''}`) : '')
    : (e ? p('推估毛投報率', `實價登錄租金從 2023 年第 4 季才有，更早的年份用房租指數除以房價指數往回推，再對齊有實際值的 ${e.n} 季。這幾季裡，推估值和實際值平均差 ${e.error.toFixed(2)} 個百分點。${AN.city !== '台北市' ? `${AN.city}用全國房租指數，` : ''}越早的年份越只能看大方向。`)
      + p('毛投報率', '一年租金除以房價。沒有扣稅、管理費、修繕和空租，也不含房價漲跌。') : '') + (compare ? p('買和租的累計淨成本', '買的一邊付自備款、每月本息和持有成本，住到那一年就用當時的房價賣掉，還清貸款，拿回的錢從成本扣掉。租的一邊只付房租。兩邊付出的錢都加上原本可以賺的投資報酬，金額是那一年的錢，沒有換算成現在的幣值。')
      + p('預設假設', '貸款 30 年，沒有寬限期，投資報酬每年 2%，持有成本（稅、管理費、修繕）每年是買價的 0.5%，買進成本是仲介費 2% 加上契稅等稅費，和「我想買房」相同，賣出成本是仲介費 4%。仲介費都用最大值，直接向建商買時買進成本會少 2 個百分點。沒有算房貸利息扣除額、租金補貼和搬家費用。房租和房價每年固定比例變動，實際會有高低。有寬限期時前幾年付得少、期滿後付得多，總利息也較多，住得越久，買的累計成本比圖上略高。')
      + p('房地合一稅', `賣價扣掉買價、買進成本和賣出費用，賺的部分才課稅，賠錢賣不用繳。持有 2 年內 45%、超過 2 年到 5 年 35%、超過 5 年到 10 年 20%、超過 10 年 15%。預設買來自住：本人、配偶或未成年子女設籍，持有並連續住滿 6 年，賣出前 6 年沒有出租或營業，也沒有用過這項優惠，賺 400 萬元內免稅，超過的部分 10%。不符合時，請在「進階」取消勾選。沒有算土地增值稅，也沒有從賺的錢扣掉土地公告現值的漲價，因為每間不同。換屋時的重購退稅也沒算。${link({ source_url: REF.gain[2] }, '財政部說明')}`)
      + p('過去的漲幅不代表未來', '「漲」的兩種情境來自過去十年，那段期間房價多半上漲。請把「房價不漲」也一起看。') : '')}
<p><b>來源</b>${src.map(([d, n]) => link(d, n)).filter(Boolean).join('　')}</p></details>`;
}

// ---------- 畫圖 ----------
function anDraw(page) {
  seg('ancity', zoneTabs(page), zoneTab(page), c => { const go = () => { if (c !== '+') { AN.city = c; keep('city', c); } }; if (ZONE_PAGES.includes(page)) zoneSet(() => { go(); ZONE.on = c === '+'; }); else { go(); render(); } });
  if (ZONE_PAGES.includes(page)) zoneBind();
  $('anmore').onclick = () => { const e = $('anhow'); e.open = true; e.scrollIntoView(); e.querySelector('summary').focus({ preventScroll: true }); };
  $('ancsv').onclick = () => anSave(page);
  const { C } = anData(), s = C[AN.city];
  startDraw(zoneAt(page));
  if (page === 'links') {
    anPick();
    document.querySelectorAll('.strip').forEach(x => { x.onpointermove = e => tip(e, e.target.dataset.t); x.onpointerleave = () => tip(); });
    if ($('anrent')) anLines($('anrent'), [['房租', 'var(--on)', LS.pct(s.rent)], ['物價', 'var(--k0)', LS.pct(s.cpi)]], { from: 2010 * 4, zero: true });
  }
  if ($('angap')) { const e = anYield(AN.city).est; anLines($('angap'), [['推估投報率', 'var(--on)', new Map([...e].filter(([k]) => s.rate.has(k)))], ['房貸利率', 'var(--k0)', new Map([...s.rate].filter(([k]) => e.has(k)))], ['實際投報率', 'var(--ink)', s.yield, true]]); }
  if ($('anform')) anForm();
}
// 折線圖，單位都是 %。series：[名稱, 顏色, 季 → 值, 是否畫成圓點]。
function anLines(svg, series, { from = -Infinity, zero = false, unit = '%', dp = 2, H = 230 } = {}) {
  const keys = series.flatMap(x => [...x[2].keys()]).filter(k => k >= from), k0 = Math.min(...keys), n = Math.max(...keys) - k0 + 1, vals = series.flatMap(x => [...x[2]].filter(r => r[0] >= from).map(r => r[1])).concat(zero ? 0 : []);
  const lo = Math.min(...vals), hi = Math.max(...vals), e = 10 ** Math.floor(Math.log10((hi - lo) / 3 || 1)), st = [1, 2, 5, 10].map(k => k * e).find(k => (hi - lo) / k <= 4), y0 = Math.floor(lo / st) * st, y1 = Math.max(Math.ceil(hi / st) * st, y0 + st);
  const W = Math.max(svg.getBoundingClientRect().width, 260), lf = 46, rt = 10, up = 12, dn = 24, x = i => lf + i / Math.max(n - 1, 1) * (W - lf - rt), y = v => H - dn - (H - up - dn) * (v - y0) / (y1 - y0), at = (m, i) => m.get(k0 + i);
  let h = ''; for (let q = y0; q <= y1 + st / 1e3; q += st) { const v = +q.toFixed(4); h += `<line x1="${lf}" x2="${W - rt}" y1="${y(q)}" y2="${y(q)}" stroke="var(--${v === 0 ? 'mute' : 'line'})"/><text x="${lf - 6}" y="${y(q) + 4}" text-anchor="end">${v < 0 ? '−' : ''}${f(Math.abs(v))}</text>`; }
  const marks = Array.from({ length: n }, (_, i) => i).filter(i => (k0 + i) % 4 === 0), skip = Math.ceil(marks.length * 46 / (W - lf));
  marks.forEach((i, j) => { if (j % skip === 0 && x(i) < W - 22) h += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${(k0 + i) / 4}</text>`; });
  for (const [, color, m, dots] of series) {
    if (dots) { for (let i = 0; i < n; i++) if (m.has(k0 + i)) h += `<circle cx="${x(i)}" cy="${y(at(m, i))}" r="4" fill="var(--bg)" stroke="${color}" stroke-width="1.5"/>`; continue; }
    let d = '', pen = 'M'; for (let i = 0; i < n; i++) { const v = at(m, i); if (v == null) { pen = 'M'; continue; } d += `${pen}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; pen = 'L'; }
    h += `<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`;
  }
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.style.height = H + 'px'; svg.innerHTML = h + `<line class="x" y1="${up}" y2="${H - dn}" stroke="var(--mute)" visibility="hidden"/>`;
  svg.onpointermove = ev => {
    const i = Math.max(0, Math.min(n - 1, Math.round((ev.clientX - svg.getBoundingClientRect().left - lf) / (W - lf - rt) * (n - 1)))), l = svg.querySelector('.x');
    l.setAttribute('x1', x(i)); l.setAttribute('x2', x(i)); l.setAttribute('visibility', 'visible');
    tip(ev, `<b>${anQ(k0 + i)}</b><br>` + series.filter(r => !r[3] || r[2].has(k0 + i)).map(([t, , m]) => `${t} ${at(m, i) == null ? '缺資料' : (at(m, i) < 0 ? '−' : '') + Math.abs(at(m, i)).toFixed(dp) + (unit === '%' ? '%' : ' ' + unit)}`).join('<br>'));
  };
  svg.onpointerleave = () => { tip(); svg.querySelector('.x').setAttribute('visibility', 'hidden'); };
}
// 關係圖：四個方塊，左邊是貸款條件，右邊是成交量與房價。
function anNet(list) {
  const s = $('annet'), W = s.getBoundingClientRect().width || 340, H = 350, bw = Math.min(112, W * .31), bh = 48, L = bw / 2 + 2, Q = W - bw / 2 - 2, top = 30, low = H - 30, P = { rate: [L, top], sale: [Q, top], ltv: [L, low], hpi: [Q, low] };
  const edge = ([a, b, off]) => {
    const o = list.find(r => r.x === a && r.y === b); if (!o) return '';
    const [x1, y1] = P[a], [x2, y2] = P[b], k = AN.kinds[o.k], on = AN.pair === anKey(o); let p, x, y, anchor = 'middle', pre = '';
    if (y1 === y2) { const d = Math.sign(x2 - x1); p = [x1 + d * (bw / 2 + 3), y1, x2 - d * (bw / 2 + 5), y2]; x = (p[0] + p[2]) / 2; y = y1 - 14; }
    else if (x1 === x2) { const d = Math.sign(y2 - y1), mid = (y1 + y2) / 2; p = [x1 + off, y1 + d * (bh / 2 + 3), x2 + off, y2 - d * (bh / 2 + 5)]; if (off) { x = Q - 24; anchor = 'end'; y = mid + (off < 0 ? 52 : 80); pre = off < 0 ? '量→價 ' : '價→量 '; } else { x = x1 + 9; anchor = 'start'; y = mid + 12; } }
    else { p = [x1 + bw * .32, y1 - bh / 2 - 3, x2 - bw * .42, y2 + bh / 2 + 6]; const mx = (p[0] + p[2]) / 2, my = (p[1] + p[3]) / 2; y = my - 42; x = mx + (p[2] - p[0]) * 42 / (p[1] - p[3]) - 14; anchor = 'end'; }
    const d = `M${p[0]} ${p[1]}L${p[2]} ${p[3]}`;
    return `<g class="e${on ? ' on' : ''}" data-k="${anKey(o)}" tabindex="0" role="button" aria-pressed="${on}" aria-label="${anSay(o)}，${k[0]}"><path class="hit" d="${d}"/><path d="${d}" stroke="${anColor(o.best.r)}" stroke-width="${k[1]}" stroke-dasharray="${k[2]}" marker-end="url(#anm${o.best.r > 0 ? 0 : 1})"/><text x="${x}" y="${y + 4}" style="text-anchor:${anchor}">${pre}${anSign(o.best.r)}・${o.best.lag ? o.best.lag + ' 季後' : '同季'}</text></g>`;
  };
  s.setAttribute('viewBox', `0 0 ${W} ${H}`);
  s.innerHTML = `<defs>${['var(--d6)', 'var(--d0)'].map((c, i) => `<marker id="anm${i}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="13" markerHeight="13" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L10 5L0 10z" fill="${c}"/></marker>`).join('')}</defs>`
    + [['rate', 'sale', 0], ['rate', 'ltv', 0], ['ltv', 'sale', 0], ['sale', 'hpi', -16], ['hpi', 'sale', 18], ['hpi', 'ltv', 0]].map(edge).join('')
    + Object.entries(P).map(([k, [x, y]]) => `<g class="n"><rect x="${x - bw / 2}" y="${y - bh / 2}" width="${bw}" height="${bh}" rx="9"/><text x="${x}" y="${y + 6}">${AN.names[k]}</text></g>`).join('');
}
function anPick() {
  const list = anOf(anRel(), AN.city), o = list.find(r => anKey(r) === AN.pair) || list[0]; AN.pair = anKey(o);
  anNet(list);
  // 看不出來的收起來，選到其中一組或讀者打開過就保持展開。
  const row = r => anRow(r, 'button', `data-k="${anKey(r)}" aria-pressed="${r === o}"`), none = list.filter(r => r.k === 'no'), open = o.k === 'no' || $('anlist').querySelector('details')?.open;
  $('anlist').innerHTML = list.filter(r => r.k !== 'no').map(row).join('') + (none.length ? `<details${open ? ' open' : ''}><summary>看不出來的 ${none.length} 組</summary>${none.map(row).join('')}</details>` : '');
  const nat = m => m === 'cloan' ? '' : AN.city, s = anData().C[AN.city], shown = m => new Map([...(m === 'rate' || m === 'ltv' ? s[m] : LS.pct(s[m]))].flatMap(([k, v]) => m === 'rate' || m === 'ltv' ? s[m].has(k - 4) ? [[k, v - s[m].get(k - 4)]] : [] : [[k, v]])), from = Math.max(o.span[0], 2010 * 4);
  $('andet').innerHTML = `<h3>${anSay(o)}</h3><p class="mute">${AN.city}，${AN.kinds[o.k][0]}。${anNote(o)}</p>${[o.x, o.y].map((m, i) => `<h4>${nat(m)}${AN.names[m]}比一年前（${anUnit(m)}）</h4><svg id="anl${i}" role="img" aria-label="${AN.names[m]}的年變動走勢"></svg>`).join('')}
<h4>隔幾季最同步</h4><svg id="anlag" role="img" aria-label="各落後期的相關係數：${o.lags.map(l => `${anLag(l.lag)} ${anSign(l.r)}`).join('、')}"></svg><p class="mute">橫軸是落後季數。1 是完全同步，0 是無關，負數是反向。直線是可能範圍。</p>
<h4>各段期間分開看（${anLag(o.best.lag)}）</h4><div class="per">${o.parts.map(z => `<div>${z.name}<b>${z.r == null ? '季數不足' : anSign(z.r)}</b>${z.n} 季</div>`).join('')}</div>`;
  [o.x, o.y].forEach((m, i) => anLines($('anl' + i), [[AN.names[m], 'var(--on)', shown(m)]], { from, zero: true, unit: anUnit(m), H: 140 }));
  anLags($('anlag'), o);
  const pick = e => { const g = e.target.closest('[data-k]'); if (!g) return; AN.pair = g.dataset.k; const inList = !!e.target.closest('#anlist'); anPick(); document.querySelector(`${inList ? '#anlist' : '#annet'} [data-k="${AN.pair}"]`)?.focus({ preventScroll: true }); if (inList && innerWidth <= 860) $('andet').scrollIntoView(); };
  $('annet').onclick = $('anlist').onclick = pick; $('annet').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(e); } };
}
function anLags(s, o) {
  const W = Math.max(s.getBoundingClientRect().width, 260), H = 170, l = 36, t = 10, b = 24, w = (W - l - 6) / o.lags.length, Y = v => t + (H - t - b) * (1 - v) / 2, bar = Math.min(22, w * .6);
  s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.style.height = H + 'px';
  s.innerHTML = [1, 0, -1].map(v => `<path d="M${l} ${Y(v)}H${W - 6}" stroke="var(--${v ? 'line' : 'mute'})"/><text x="${l - 6}" y="${Y(v) + 5}" text-anchor="end">${v < 0 ? '−1' : v}</text>`).join('')
    + o.lags.map((z, i) => { const x = l + w * (i + .5); return `<g data-i="${i}"><rect x="${l + w * i}" width="${w}" height="${H}" fill="transparent"/><rect x="${x - bar / 2}" y="${Math.min(Y(0), Y(z.r))}" width="${bar}" height="${Math.max(1, Math.abs(Y(z.r) - Y(0)))}" rx="2" fill="${anColor(z.r)}" opacity="${z.lag === o.best.lag ? 1 : .4}"/><path d="M${x} ${Y(z.ci[0])}V${Y(z.ci[1])}" stroke="var(--ink)" stroke-width="1.5"/><text x="${x}" y="${H - 5}" text-anchor="middle">${z.lag}</text></g>`; }).join('');
  s.onpointermove = e => { const g = e.target.closest('g'); if (!g) return tip(); const z = o.lags[g.dataset.i]; tip(e, `${anLag(z.lag)}：相關 ${anSign(z.r)}，可能範圍 ${anSign(z.ci[0])} 到 ${anSign(z.ci[1])}`); };
  s.onpointerleave = () => tip();
}

// ---------- 買或租 ----------
const AN_YEARS = 20, AN_STAYS = [5, 10, 20];
function anDefaults(c) {
  const town = zoneCities(c)[0], s = anData().C[town], k = Math.max(...s.yield.keys()), last = m => s[m].get(Math.max(...s[m].keys())), deal = anDeal(c), own = c === PICKED ? zoneLoan() : null;
  const price = Math.round(deal.p * 30), ltv = +(own?.ltv ?? s.ltv.get(k) ?? last('ltv')).toFixed(1), rate = own?.rate ?? s.rate.get(k) ?? last('rate');
  return { price, yield: deal.y, ltv, rate, rentUp: +zoneBlend(c, n => LS.growth(anData().C[n].rent) ?? 1).toFixed(1), up: NaN, term: 30, invest: 2, hold: .5, buyCost: +LS.entry({ price, ltv, rate, ...buyFees(c) }).costs.toFixed(1), sellCost: 4, self: true };
}
// 全市最近的中位數單價（萬元）和毛投報率。有近四季資料就用近四季，和市場總覽一致，也比單季穩定。
function anDeal(c) {
  if (c === PICKED) return zoneDeal();
  for (const [d, pooled] of [[R?.year, true], [R, false]]) { const a = d?.areas?.[c], j = a?.y ? a.y.findLastIndex((v, i) => v != null && a.p[i] != null) : -1; if (j >= 0) return { p: a.p[j], y: a.y[j], period: d.periods[j], pooled }; }
  return null;
}
const anInput = c => AN.input[c] ||= anDefaults(c);
// 房價情境：不漲、過去十年平均的一半、過去十年平均，另有讀者自己填的。
function anScenes(c) {
  const avg = +zoneBlend(c, n => LS.growth(anData().C[n].hpi) ?? 2).toFixed(1), own = anInput(c).up, text = v => v === 0 ? '房價不漲' : `每年${v < 0 ? '跌' : '漲'} ${Math.abs(v)}%`;
  return [['zero', 0], ['half', +(avg / 2).toFixed(1)], ['avg', avg], ...(Number.isFinite(own) ? [['own', own]] : [])].map(([k, up]) => ({ k, up, text: text(up) + (k === 'own' ? '（自訂）' : '') }));
}
const anScene = c => { const l = anScenes(c); return l.find(s => s.k === AN.scene) || l[1]; };
const anRun = (c, up) => LS.buyOrRent({ ...anInput(c), up }, AN_YEARS);
const anBad = x => AN.fields.filter(([k]) => k === 'up' && Number.isNaN(x.up) ? false : !Number.isFinite(x[k]) || x[k] < AN_LIMIT[k][0] || x[k] > AN_LIMIT[k][1]);
const AN_LIMIT = { price: [1, 1e6], yield: [0, 30], ltv: [0, 100], rate: [0, 30], up: [-20, 20], rentUp: [0, 20], term: [1, 50], invest: [0, 30], hold: [0, 20], buyCost: [0, 50], sellCost: [0, 50] };
// 一句結論：從第幾年起買比較省。
function anVerdict(r) {
  const y = m => Math.ceil(m / 12), end = AN_YEARS * 12, last = r.better.at(-1);
  if (!last) return `${AN_YEARS} 年內都是租比較省`;
  if (last[1] === end) return last[0] <= 12 ? '住滿 1 年後，買就比較省' : `住滿約 ${y(last[0])} 年後，買比較省`;
  return `只有住約 ${y(last[0])} 到 ${Math.floor(last[1] / 12)} 年時買比較省，更久又是租比較省`;
}
function anBuyRent(page) {
  const c = zoneAt(page), towns = zoneCities(c).join('、'), own = c === PICKED;
  return group('買和租，哪個比較省', `<p>同一間 30 坪的房子，比較住幾年後，買和租各自一共花掉多少。買的一邊已經扣掉賣房拿回的錢，也算進賣房要繳的房地合一稅。預設用${own && !anDeal(c).own ? zoneTowns() : nameOf(c)}中位數，總價約 ${f(anDefaults(c).price)} 萬元${page === 'cmp' ? '' : '，不跟著上面的滑桿變'}，可以在「進階」改。</p><div class="pick anscene"><div class="seg" id="anscene" role="group" aria-label="房價情境"></div></div><p class="mute">${anScenes(c).filter(s => s.k !== 'zero' && s.k !== 'own').map(s => `${s.up}% 是${towns}房價指數過去十年平均年漲幅${s.k === 'half' ? '的一半' : ''}`).join('，')}。過去的漲幅不代表未來。${own ? `房價和房租的漲幅沒有各區的長期資料，用${towns}的${zoneCities(c).length > 1 ? '，依成交件數加權' : ''}。${anDeal(c).ownYield ? '' : `所選區域的租約太少，毛投報率用${zoneTowns()}的。`}` : ''}</p><div id="anres" aria-live="polite"></div>
<details class="more" id="anadv"${AN.open ? ' open' : ''}><summary>進階：換成自己的條件</summary><p class="mute">前五項的預設值取自官方資料，貸款年限以後是假設。「房價每年漲」留空就用上面的情境，填了會多一個自訂情境。</p><form id="anform" class="fm"></form></details>`);
}
function anForm() {
  const c = zoneAt(shown), x = anInput(c);
  $('anform').innerHTML = AN.fields.map(([k, t]) => `<label for="an-${k}">${t}<input id="an-${k}" type="number" inputmode="decimal" step="any" value="${Number.isFinite(x[k]) ? x[k] : ''}"></label>`).join('') + `<label class="chk" for="an-self"><input id="an-self" type="checkbox"${x.self ? ' checked' : ''}><span>買來自住，賣的時候符合房地合一稅的自住優惠</span></label>` + '<button type="button" id="anreset">恢復預設值</button>';
  $('anadv').ontoggle = () => { AN.open = $('anadv').open; };
  $('anreset').onclick = () => { delete AN.input[c]; AN.scene = 'half'; anForm(); $('anreset').focus(); };
  $('anform').onsubmit = e => e.preventDefault();
  $('anform').oninput = e => { const k = e.target.id.slice(3); if (!(k in x)) return; if (k === 'self') { x.self = e.target.checked; return anCalc(); } x[k] = e.target.value === '' ? NaN : +e.target.value; if (k === 'up') AN.scene = Number.isFinite(x.up) ? 'own' : 'half'; anCalc(); };
  anCalc();
}
function anCalc() {
  const c = zoneAt(shown), bad = anBad(anInput(c)), wan = v => f(Math.round(Math.abs(v))) + ' 萬';
  if (bad.length) { $('anres').innerHTML = `<p class="note">請檢查${bad.map(([, t]) => `「${t.replace(/（.*/, '')}」`).join('、')}：年限要在 1 到 50 年，成數不超過 100%，除了房價漲幅都不能是負的。</p>`; return; }
  const list = anScenes(c), now = anScene(c), r = anRun(c, now.up), yuan = v => f(Math.round(v * 1e4)) + ' 元';
  seg('anscene', list.map(s => [s.k, s.text]), now.k, k => { AN.scene = k; anCalc(); });
  const cell = (q, y) => { const [b, t] = q.path[y * 12], d = Math.round(t - b); return d === 0 ? '一樣' : `<b class="${d > 0 ? 'wb' : 'wr'}">${d > 0 ? '買' : '租'}省</b><br>${wan(d)}`; };
  $('anres').innerHTML = `<p class="verdict">${`${now.text}時`.replace('%時', '% 時')}，${anVerdict(r)}。</p><div class="cols"><div><div class="key"><span><i style="background:var(--k0)"></i>買</span><span><i style="background:var(--on)"></i>租</span><span>住到那一年的累計淨成本，萬元</span></div><svg id="ancost" role="img" aria-label="${now.text}時，住 0 到 ${AN_YEARS} 年買和租的累計淨成本。${anVerdict(r)}"></svg><p class="mute">橫軸是住幾年。線越低越省${r.path.some(p => p[0] < 0) ? '，低於 0 代表賣房後還有賺' : ''}。${anTax(r)}</p></div>
<div><h3 style="margin-top:14px">三種房價情境一起看</h3><div class="fit">${table(['房價', ...AN_STAYS.map(y => `住 ${y} 年`)], list.map(s => { const q = anRun(c, s.up); return [s.k === now.k ? `<b>${s.text}</b>` : s.text, ...AN_STAYS.map(y => cell(q, y))]; }))}</div>
<h3 style="margin-top:20px">第一個月要付</h3><p>買 <b>${yuan(r.buy)}</b>，租 <b>${yuan(r.rent)}</b>。買還要先準備自備款 <b>${f(Math.round(r.down))} 萬元</b>。</p></div></div>`;
  anCost($('ancost'), r);
}
// 賣房的稅，挑第 5 年和自住優惠的第 6 年說明。
function anTax(r) {
  const say = y => { const v = r.tax[y * 12]; return v < .5 ? '不用繳' : `約 ${f(Math.round(v))} 萬元`; }, [a, b] = [5, 6].map(say);
  if (r.tax.every(v => v < .5)) return '這個情境賣房不用繳房地合一稅。';
  return `買的線已含房地合一稅：住 5 年就賣${a}，住滿 6 年${a === b ? '也' : ''}${b}。`;
}
function anCost(s, r) {
  const W = Math.max(s.getBoundingClientRect().width, 260), H = 300, lf = 52, rt = 34, up = 14, dn = 40, n = r.path.length - 1, vals = r.path.flat(), lo = Math.min(0, ...vals), hi = Math.max(...vals, 1);
  const e = 10 ** Math.floor(Math.log10((hi - lo) / 3)), st = [1, 2, 5, 10].map(k => k * e).find(k => (hi - lo) / k <= 5), y0 = Math.floor(lo / st) * st, y1 = Math.ceil(hi / st) * st, x = k => lf + k / n * (W - lf - rt), y = v => H - dn - (H - up - dn) * (v - y0) / (y1 - y0), money = v => (v < 0 ? '−' : '') + f(Math.round(Math.abs(v)));
  let h = ''; for (let q = y0; q <= y1 + st / 1e3; q += st) h += `<line x1="${lf}" x2="${W - rt}" y1="${y(q)}" y2="${y(q)}" stroke="var(--${Math.abs(q) < st / 1e3 ? 'mute' : 'line'})"/><text x="${lf - 6}" y="${y(q) + 4}" text-anchor="end">${money(q)}</text>`;
  for (let k = 0; k <= n; k += 60) h += `<text x="${x(k)}" y="${H - dn + 18}" text-anchor="middle">${k / 12}</text>`;
  h += `<text x="${(lf + W - rt) / 2}" y="${H - 4}" text-anchor="middle">住幾年</text>`;
  [['買', 'var(--k0)'], ['租', 'var(--on)']].forEach(([, color], i) => { h += `<path d="${r.path.map((p, k) => `${k ? 'L' : 'M'}${x(k).toFixed(1)} ${y(p[i]).toFixed(1)}`).join('')}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round"/>`; });
  const end = r.path[n].map(y), gap = Math.abs(end[0] - end[1]) < 16 ? 8 : 0; ['買', '租'].forEach((t, i) => { h += `<text class="end" x="${W - rt + 6}" y="${end[i] + 5 + (end[i] > end[1 - i] ? gap : -gap)}">${t}</text>`; });
  const cross = r.better.at(-1)?.[0]; // 買開始比較省的那一點
  if (cross > 0) { const cy = y(r.path[cross][1]), right = x(cross) < W * .55; h += `<line x1="${x(cross)}" x2="${x(cross)}" y1="${up}" y2="${H - dn}" stroke="var(--ink)" stroke-dasharray="3 4"/><circle cx="${x(cross)}" cy="${cy}" r="6" fill="var(--bg)" stroke="var(--ink)" stroke-width="2.5"/><text class="end" x="${x(cross) + (right ? 8 : -8)}" y="${up + 12}" text-anchor="${right ? 'start' : 'end'}">約 ${Math.max(1, Math.ceil(cross / 12))} 年起買比較省</text>`; }
  s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.style.height = H + 'px'; s.innerHTML = h + `<line class="x" y1="${up}" y2="${H - dn}" stroke="var(--mute)" visibility="hidden"/>`;
  s.onpointermove = ev => {
    const k = 12 * Math.max(0, Math.min(n / 12, Math.round((ev.clientX - s.getBoundingClientRect().left - lf) / (W - lf - rt) * n / 12))), l = s.querySelector('.x'), [b, t] = r.path[k];
    l.setAttribute('x1', x(k)); l.setAttribute('x2', x(k)); l.setAttribute('visibility', 'visible');
    tip(ev, `<b>住 ${k / 12} 年</b><br>買 ${money(b)} 萬元${r.tax[k] >= .5 ? `（含房地合一稅 ${money(r.tax[k])}）` : ''}<br>租 ${money(t)} 萬元<br>${Math.round(b) === Math.round(t) ? '一樣' : `${b < t ? '買' : '租'}省 ${money(Math.abs(b - t))} 萬元`}`);
  };
  s.onpointerleave = () => { tip(); s.querySelector('.x').setAttribute('visibility', 'hidden'); };
}

// ---------- 下載與資料查核 ----------
function anSave(page) {
  const c = zoneAt(page), { C } = anData(), s = C[c], v = (x, d) => x == null ? '' : +x.toFixed(d), q = k => LS.qs(k), file = FILE[c] || 'districts';
  const rel = list => list.map(o => [o.c, AN.names[o.x], AN.names[o.y], AN.kinds[o.k][0], o.best.lag, v(o.best.r, 3), v(o.best.ci[0], 3), v(o.best.ci[1], 3), o.best.n, v(o.p, 4), v(o.q, 4), ...o.parts.map(z => v(z.r, 3))]);
  const head = list => ['城市', '先看的項目', '後看的項目', '判斷', '落後季數', '相關係數', '可能範圍下限', '可能範圍上限', '配對季數', '巧合機會', '校正後', ...list[0].parts.map(z => z.name)];
  const cmp = () => !anRenting() || anBad(anInput(c)).length ? [] : [['住幾年', ...anScenes(c).flatMap(x => [`${x.text} 買（萬元）`, `${x.text} 租（萬元）`, `${x.text} 其中房地合一稅（萬元）`])], ...Array.from({ length: AN_YEARS + 1 }, (_, i) => [i, ...anScenes(c).flatMap(x => { const q = anRun(c, x.up); return [...q.path[i * 12], q.tax[i * 12]].map(z => v(z, 1)); })]), []];
  const rows = {
    links() {
      const r = anRoles(c), a = anRenting() && LS.pct(s.rent), b = a && LS.pct(s.cpi);
      return [head(anRel()), ...rel(anOf(anRel(), c)), [], ['城市', '季', '角色', '分數', '不同算法最低', '不同算法最高', '指標', '範圍', '數值', '一年前', '比過去多少季難%', '比較季數'], ...r.list.flatMap(o => o.items.map(i => [c, q(r.K), o.name, v(o.score, 1), v(o.lo, 1), v(o.hi, 1), i.label, i.scope || c, v(i.now, 3), v(i.prev, 3), v(i.pc, 1), i.n])),
        ...(a ? [[], head(anRentRel()), ...rel(anOf(anRentRel(), c)), [], ['季', `${anRentName(c)}房租指數年增%`, '全國消費者物價年增%'], ...[...a.keys()].sort((x, y) => x - y).map(k => [q(k), v(a.get(k), 2), v(b.get(k), 2)])] : [])];
    },
    cmp() {
      const e = anYield(c).est, d = anDistrictRows(c);
      return [...cmp(), ['季', '推估毛投報率%', '實際毛投報率%', '新承做房貸利率%', '推估差距（百分點）'], ...[...e.keys()].sort((x, y) => x - y).map(k => [q(k), v(e.get(k), 3), s.yield.get(k), s.rate.get(k), s.rate.has(k) ? v(e.get(k) - s.rate.get(k), 3) : '']), ...(d?.rows.length ? [[], ['行政區', `近四季毛投報率%（到${d.p}）`, '件數', '全市房貸利率%'], ...d.rows.map(r => [...r, d.rate])] : [])];
    },
    buy: () => [...startRows(c, page), ...zoneRows(c), ...cmp()], rent: () => [...startRows(c, page), ...rentFindRows(c), ...kindRentRows(c), ...cmp()],
  }[page] || (() => startRows(c, page));
  moveSave(`housing-${{ buy: 'buying', sell: 'selling', rent: 'renting', let: 'letting', build: 'building', cmp: 'buy-or-rent', links: 'links' }[page]}-${file}.csv`, rows());
}
function anQuality() {
  if (!RENTS) return '';
  const line = (d, n, t) => d ? `<div class="line"><b>${n}</b>　<span class="tag">已接入</span><p>${ym(d.periods[0])}到 ${ym(d.periods.at(-1))}，每月，${d.base} 年＝100。${t}</p><small><a target="_blank" rel="noopener" href="${d.source_url}">官方資料集 ↗</a></small></div>` : '';
  return group('房租指數與物價', line(RENTS.taipei, '台北市房租指數', '臺北市主計處消費者物價的房租類。') + line(RENTS.national, '全國房租與消費者物價指數', '主計總處編製。台北市以外沒有自己的房租指數，分析時用全國數字。') + '<p>房租指數包含還在住的舊租約，和實價登錄的新簽租金不同。</p>');
}

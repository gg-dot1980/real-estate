'use strict';
// 「我想租房」的用預算找房：每月預算對照各區各房型的月租，再試算租金補貼。月租取自 /api/v1/rents 的 kinds（算法在 tools/rentkinds.mjs），沒有這份資料時整段不出現。
// 共用 start.js 的 dial、dialAt、refOf，app.js 的 f、ym、areas、group。補貼規則是人工整理，內政部修正時改 SUBSIDY。
const RH_KINDS = [['room', '雅房'], ['suite', '分租套房'], ['one', '獨立套房或 1 房'], ['two', '2 房'], ['three', '3 房'], ['four', '4 房以上']];
const RH = { kind: {}, add: false, people: 1, who: 'young', kids: 1, weak: 'none' }, RH_FEW = 30; // 不到幾筆要提醒
const rhData = () => R?.kinds?.areas || null, rhName = k => RH_KINDS.find(x => x[0] === k)[1];

// ---------- 租金補貼 ----------
// 300 億元中央擴大租金補貼，內政部 2026 年 10 月 6 日修正的附表。grade 是第一、二、三級每月上限，far 是新北 11 個區。
// income 是每人每月平均所得上限 [一般, 新婚或有未成年子女]，rent 是月租上限。倍數只取最高的一項。
const SUBSIDY = {
  income: { 台北市: [62232, 72604], 新北市: [53250, 62125], 桃園市: [51558, 60151], 台中市: [49293, 57509], 台南市: [46545, 54303], 高雄市: [50910, 59395], 新竹市: [46545, 54303], 新竹縣: [46545, 54303], 基隆市: [46545, 54303] }, rent: { 台北市: 55000, 新北市: 45000, 桃園市: 45000, 台中市: 45000, 台南市: 40000, 高雄市: 40000, 新竹市: 45000, 新竹縣: 45000, 基隆市: 39000 },
  grade: { 台北市: [8000, 5000, 3000], 新北市: [5000, 4000, 2400], 桃園市: [5000, 4000, 2400], 台中市: [5000, 4000, 2400], 台南市: [4000, 3600, 2200], 高雄市: [4000, 3600, 2200], 新竹市: [5000, 4000, 2400], 新竹縣: [5000, 4000, 2400], 基隆市: [3600, 3200, 2000], far: [3600, 3200, 2000] },
  far: { 新北市: ['三芝區', '平溪區', '石門區', '石碇區', '坪林區', '金山區', '烏來區', '貢寮區', '瑞芳區', '萬里區', '雙溪區'], 台中市: ['東勢區', '神岡區', '大安區', '大肚區', '外埔區', '石岡區', '后里區', '和平區', '梧棲區', '清水區', '新社區', '霧峰區'], 台南市: ['下營區', '將軍區', '學甲區', '關廟區', '七股區', '大內區', '山上區', '六甲區', '北門區', '左鎮區', '玉井區', '白河區', '官田區', '東山區', '南化區', '後壁區', '楠西區', '龍崎區'], 高雄市: ['內門區', '六龜區', '田寮區', '甲仙區', '杉林區', '那瑪夏區', '茂林區', '桃源區'] },
  times: { young: 1.2, wed: 1.5, wedOld: 1.3, social: 1.2, mid: 1.4, low: 1.4, kids: n => 1.2 + .2 * n, baby: n => 1.5 + .5 * n },
};
const RH_REF = {
  rule: ['法定標準', '三百億元中央擴大租金補貼專案計畫作業規定的附表（內政部，2026 年 10 月 6 日修正）', 'https://gazette.nat.gov.tw/EG_FileManager/eguploadpub/eg032185/ch02/type2/gov10/num1/images/Eg01.pdf'],
  open: ['官方公告', '2027 年度從 1 月 1 日上午 9 時受理到 12 月 31 日下午 5 時，已在領的人由國土管理署帶入，不用重新申請', 'https://rent-allowance.udd.gov.taipei/News/Detail/3051'],
  台北市: ['臺北市另外加碼', '臺北幸福租：已核准中央補貼、全家設籍並租在臺北市的人，單身青年每月再加 1,000 元，45 歲以下沒有子女的已婚家庭 2,500 元，每名 12 歲以下子女 1,000 元。要另外申請，受理期間看市府公告（2026 年 3 月核定）', 'https://rent-allowance.udd.gov.taipei/documents/grade/%E8%87%BA%E5%8C%97%E5%B9%B8%E7%A6%8F%E7%A7%9F-%E6%B0%91%E9%96%93%E7%A7%9F%E5%B1%8B%E7%A7%9F%E9%87%91%E5%8A%A0%E7%A2%BC%E8%A3%9C%E8%B2%BC%E8%A8%88%E7%95%AB%E5%8F%8A%E9%99%84%E8%A1%A8.pdf'],
  新北市: ['新北市另有方案', '新北市青年租金補貼：18 到 39 歲，單身、新婚或有未成年子女，在新北設籍、就學或就業。不能和中央補貼同時領，兩個都符合時可以比較金額再選', 'https://www.linkou.ris.ca.ntpc.gov.tw/Content/Upload/file/20261008/6392706552206725211946375.pdf'],
};
// 一個家庭在一個地方每月最多能領多少。people 是家庭成員數：本人、配偶、未成年子女（含胎兒）、受監護的人。
function subsidyFor({ city, area = '', people, who, kids = 0, weak = 'none' }) {
  const S1 = SUBSIDY, [one, two, three] = S1.grade[S1.far[city]?.includes(area) ? 'far' : city], family = ['wed', 'wedOld', 'kids', 'baby'].includes(who);
  const grade = (weak === 'low' && people >= 2) || (weak === 'mid' && people >= 3) ? one : people === 1 && who === 'young' && weak === 'none' ? three : two;
  const own = S1.times[who], times = Math.max(1, typeof own === 'function' ? own(kids) : own || 1, S1.times[weak] || 1);
  return { most: Math.round(grade * times), income: S1.income[city][family ? 1 : 0], rent: S1.rent[city] };
}
// 加上補貼後付得起的月租。月租超過上限就不能領，所以最多加到上限。
const subsidyReach = (budget, s) => Math.max(budget, Math.min(s.rent, budget + s.most));

// ---------- 預算對照月租 ----------
const rhMine = (c, area) => subsidyFor({ city: c === PICKED ? townOf(area) : c, area, people: RH.people, who: RH.who, kids: RH.kids, weak: RH.weak });
const rhBudget = (c, area, add = RH.add) => { const v = dialAt('rent', c); return add ? subsidyReach(v, rhMine(c, area)) : v; };
// 一種房型在各區：yes 過半的租約在預算內，some 只有較便宜的在預算內（至少四分之一），no 不容易。few 是不到 10 筆、不列的區。
function rhSplit(c, kind, add) {
  const out = { yes: [], some: [], no: [], few: [] };
  for (const a of zoneAreas(c)) {
    const x = rhData()[a]?.[kind]; if (!x) continue; if (x.length === 1) { out.few.push(a); continue; }
    const [n, lo, mid, hi, ping] = x, b = rhBudget(c, a, add); out[b >= mid ? 'yes' : b >= lo ? 'some' : 'no'].push({ a, n, lo, mid, hi, ping, b });
  }
  for (const l of [out.yes, out.some, out.no]) l.sort((x, y) => x.mid - y.mid || (x.a < y.a ? -1 : 1));
  return out;
}
const rhAll = s => s.yes.length + s.some.length + s.no.length;
// 沒選房型時，用至少三分之一的區過半租得到的最大房型；都沒有就用最小的。
function rhKind(c) {
  if (RH.kind[c]) return RH.kind[c];
  const ok = RH_KINDS.filter(([k]) => { const s = rhSplit(c, k); return s.yes.length && s.yes.length * 3 >= rhAll(s); }); return ok.length ? ok.at(-1)[0] : 'room';
}
const rhNames = l => [...l].sort((x, y) => y.n - x.n).slice(0, 3).map(x => x.a).join('、'); // 租約最多的三區
function rhSay(c, k, s) {
  const head = `每月 ${f(dialAt('rent', c))} 元${RH.add ? '加上補貼' : ''}找${/^\d/.test(rhName(k)) ? ' ' : ''}${rhName(k)}，`;
  if (c === PICKED) {
    const names = l => l.length > 4 ? `${rhNames(l)}等 ${l.length} 區` : l.map(x => x.a).join('、'), part = [[s.yes, '過半的租約在預算內'], [s.some, '要挑比較便宜的'], [s.no, '不容易租到']].filter(([l]) => l.length).map(([l, t]) => names(l) + t);
    return head + (part.length ? part.join('；') + '。' : '所選的區都不到 10 筆租約，無法比較。');
  }
  if (s.yes.length) return `${head}${c}有 ${s.yes.length} 區過半的租約在預算內，例如${rhNames(s.yes)}。${s.some.length ? `另外 ${s.some.length} 區要挑比較便宜的。` : ''}`;
  if (s.some.length) return `${head}只能挑比較便宜的，例如${rhNames(s.some)}。`;
  return `${head}${c}各區都不容易，可以看小一點的房型，或把預算調高。`;
}
function rhRows(l, max) {
  const at = v => (100 * Math.min(v, max) / max).toFixed(2);
  return l.map(x => `<div class="rh" role="img" aria-label="${x.a}，月租中位數 ${f(x.mid)} 元，中間一半在 ${f(x.lo)} 到 ${f(x.hi)} 元，${f(x.n)} 筆"><span>${x.a}</span><div><i class="${x.b >= x.mid ? 'yes' : x.b >= x.lo ? 'some' : ''}" style="left:${at(x.lo)}%;width:${(at(x.hi) - at(x.lo)).toFixed(2)}%"></i><s style="left:${at(x.mid)}%"></s><u style="left:${at(x.b)}%"></u></div><b>${f(x.mid)}</b><em>${f(x.n)} 筆${x.n < RH_FEW ? '＊' : ''}</em></div>`).join('');
}
function rhList(s, picked) {
  const all = [...s.yes, ...s.some, ...s.no]; if (!all.length) return '<p>這種房型在這些行政區都不到 10 筆租約，無法比較。</p>';
  const max = Math.max(...all.map(x => x.hi)) * 1.04, part = (t, l) => l.length ? `<h4>${t}（${l.length} 區）</h4>${rhRows(l, max)}` : '', ping = all.filter(x => x.ping).map(x => x.ping);
  const axis = '<div class="rh h"><span></span><span></span><b>中位數</b><em>租約</em></div>';
  return `<div class="key rhk"><span><i class="yes"></i>過半在預算內</span><span><i class="some"></i>要挑便宜的</span><span><i class="no"></i>不容易</span><span><s></s>月租中位數</span><span><u></u>${RH.add ? '預算加補貼' : '你的預算'}</span></div>${axis}${part('過半的租約在預算內', s.yes)}${part('只有比較便宜的在預算內', s.some)}`
    + (s.no.length ? `<details class="more" data-rhno${s.yes.length + s.some.length && !picked ? '' : ' open'}><summary>不容易租到的 ${s.no.length} 區</summary>${rhRows(s.no, max)}</details>` : '')
    + `<p class="mute">橫條是中間一半租約的月租範圍，單位是元。${ping.length ? `坪數多在 ${Math.min(...ping)} 到 ${Math.max(...ping)} 坪，各區不同。` : ''}${all.some(x => x.n < RH_FEW) ? `＊不到 ${RH_FEW} 筆，參考性較低。` : ''}${s.few.length ? `不到 10 筆的${s.few.length > 5 ? ` ${s.few.length} 區` : s.few.join('、')}不列。` : ''}</p>`;
}

// ---------- 畫面 ----------
const RH_WHO = { solo: [['young', '單身，未滿 40 歲'], ['old', '單身，40 歲以上']], more: [['none', '沒有下面的情況'], ['wed', '新婚 2 年內，2026 年起登記'], ['wedOld', '新婚 2 年內，2025 年底前登記'], ['kids', '有未成年子女，都在 2025 年底前出生'], ['baby', '有未成年子女，2026 年起有新生兒']] };
const RH_WEAK = [['none', '沒有'], ['social', '社會弱勢（65 歲以上、身心障礙、原住民等）'], ['mid', '中低收入戶'], ['low', '低收入戶']];
const rhPick = (id, name, list, now) => `<label>${name}<select id="${id}">${list.map(([v, t]) => `<option value="${v}"${String(v) === String(now) ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
const rhHasKids = () => RH.who === 'kids' || RH.who === 'baby';
const rhForm = () => rhPick('rhpeople', '家庭人數', [1, 2, 3, 4, 5, 6].map(n => [n, `${n} 人`]), RH.people) + rhPick('rhwho', '家庭狀況', RH.people === 1 ? RH_WHO.solo : RH_WHO.more, RH.who)
  + (rhHasKids() ? rhPick('rhkids', '未成年子女（含胎兒）', Array.from({ length: RH.people - 1 }, (_, i) => [i + 1, `${i + 1} 名`]), RH.kids) : '') + rhPick('rhweak', '弱勢身分', RH_WEAK, RH.weak);
// 補貼金額相同的區放在一起：[名稱, 補貼上限與條件]。整個縣市時分成一般和較遠的區，複選時只列所選的區所在的。
function rhGrades(c) {
  const out = []; for (const n of zoneCities(c)) { const far = SUBSIDY.far[n] || [], mine = zoneAreas(c).filter(a => townOf(a) === n), isFar = mine.filter(a => far.includes(a)); if (isFar.length < mine.length) out.push([n, rhMine(n, '')]); if (isFar.length) out.push([c === PICKED ? isFar.join('、') : `${isFar.slice(0, 2).join('、')}等 ${isFar.length} 個較遠的區`, rhMine(n, isFar[0])]); }
  return out;
}
function rhSubsidy(c, kind) {
  const list = rhGrades(c), each = zoneCities(c).map(n => [n, rhMine(n, '')]), budget = dialAt('rent', c), a = rhSplit(c, kind, false).yes.length, b = rhSplit(c, kind, true).yes.length, one = each.length === 1;
  const per = fn => one ? fn(each[0][1]) : each.map(([n, s]) => `${n} ${fn(s)}`).join('、'), year = s => `${f(Math.floor(s.income * 12 * RH.people / 1e3) / 10)} 萬元`;
  return `<p class="verdict">每月最多補貼${list.length > 1 && !one ? '：' : ' '}${list.map(([n, s], i) => `${one && !i ? '' : n + (one ? '是 ' : ' ')}${f(s.most)} 元`).join(one ? '，' : '、')}。</p><p>${each.every(([, s]) => budget >= s.rent) ? `月租超過${one ? ' ' : ''}${per(s => f(s.rent) + ' 元')}就不能申請，所以這個預算加上補貼也不會變多。` : b > a ? `加上補貼，${rhName(kind)}過半租得到的區從 ${a} 個變成 ${b} 個。` : `加上補貼，${rhName(kind)}過半租得到的區還是 ${a} 個。`}</p>
<ul class="rhc"><li>每人每月平均所得低於${one ? ' ' : ''}${per(s => f(s.income) + ' 元')}，${RH.people > 1 ? `${RH.people} 人合計` : ''}一年低於${one ? ' ' : ''}${per(year)}</li><li>月租不超過${one ? ' ' : ''}${per(s => f(s.rent) + ' 元')}，補貼也不會超過實際租金</li><li>全家都沒有自己的房子</li><li>租的是合法住宅，房東不是家人或直系親屬</li></ul>`;
}
const rhReady = c => zoneCities(c).some(n => rhData()?.[n]);
function rentFind(c) {
  if (!rhReady(c)) return '';
  const K = R.kinds, extra = zoneCities(c).map(n => RH_REF[n] || ['其他加碼', `${n}有沒有另外的租金補貼，資料不足，請向市府或縣府確認`]);
  return group('用預算找房', `<p>拖動每月預算，看${c === PICKED ? '所選的' : c + '哪些'}行政區${c === PICKED ? '租不租得到' : '租得到'}。預算是房租，水電另計。</p>${dial('rent', c)}<div class="lay rhl" id="rhkinds" role="group" aria-label="房型"></div><p class="mute">區數是過半租約在預算內的行政區，點房型看各區。</p><p class="verdict" id="rhsay" aria-live="polite"></p><div id="rhlist"></div>
<h3 class="rhs">你可能領到的租金補貼</h3><p>中央的租金補貼，2027 年度 1 月 1 日開始受理。選你的情況，看每月最多領多少。</p><div class="fm rhf" id="rhform">${rhForm()}</div><div id="rhsub" aria-live="polite"></div><label class="rhadd"><input type="checkbox" id="rhadd"${RH.add ? ' checked' : ''}>把補貼加進上面的預算</label>
<details class="more"><summary>資料怎麼來，和補貼的依據</summary><div class="start"><p>月租是實價登錄 ${ym(K.from)}到 ${ym(K.to)}簽的租約，房東或仲介申報的才有，不是現在招租的物件。月租可能含管理費、網路費或車位。獨立套房和整戶不含社會住宅、包租和轉租；雅房和分租套房包含業者轉租給租客的租約。</p><p>補貼是上限的試算，實際資格和金額由政府核定。同時符合幾種加碼時，只用最高的一種。新生兒的倍數依未成年子女總數計算，是本站對附表的解讀。家庭人數只算本人、配偶、未成年子女（含胎兒）和受監護的人。</p><p>符合資格的人也可以申請社會住宅包租代管，租金通常比市價低，但不能和租金補貼同時領。</p><div class="refs">${[RH_REF.rule, RH_REF.open, ...extra].map(refOf).join('')}</div></div></details>`);
}
function rentFindDraw(c) {
  if (!document.getElementById('rhlist')) return;
  const kind = rhKind(c), s = rhSplit(c, kind), box = $('rhlist'), opened = box.querySelector('[data-rhno]')?.open && box.dataset.kind === c + kind;
  $('rhkinds').innerHTML = RH_KINDS.map(([k, name]) => { const x = rhSplit(c, k), n = rhAll(x); return `<button type="button" data-kind="${k}" aria-pressed="${k === kind}"><b>${name}</b><span>${x.yes.length} 區</span><i style="width:${n ? 100 * x.yes.length / n : 0}%"></i></button>`; }).join('');
  $('rhsay').textContent = rhSay(c, kind, s); box.innerHTML = rhList(s, c === PICKED); box.dataset.kind = c + kind; if (opened && box.querySelector('[data-rhno]')) box.querySelector('[data-rhno]').open = true;
  $('rhsub').innerHTML = rhSubsidy(c, kind);
  $('rhkinds').onclick = e => { const k = e.target.closest('[data-kind]')?.dataset.kind; if (!k) return; RH.kind[c] = k; rentFindDraw(c); $('rhkinds').querySelector(`[data-kind="${k}"]`).focus({ preventScroll: true }); };
  $('rhadd').onchange = e => { RH.add = e.target.checked; rentFindDraw(c); };
  $('rhform').onchange = e => {
    const { id, value } = e.target;
    if (id === 'rhpeople') { const was = RH.people; RH.people = +value; if ((was === 1) !== (RH.people === 1)) RH.who = RH.people === 1 ? 'young' : 'none'; } else if (id === 'rhwho') RH.who = value; else if (id === 'rhkids') RH.kids = +value; else RH.weak = value;
    RH.kids = Math.min(RH.kids, Math.max(1, RH.people - 1)); $('rhform').innerHTML = rhForm(); $(id)?.focus({ preventScroll: true }); rentFindDraw(c);
  };
}
// 下載檔：每區每種房型的月租範圍，不受預算影響。
const rentFindRows = c => rhReady(c) ? [['行政區', '房型', '租約筆數', '月租 25%', '月租中位數', '月租 75%', '坪數中位數', '期間'], ...zoneAreas(c).flatMap(a => RH_KINDS.filter(([k]) => rhData()[a]?.[k]?.length > 1).map(([k, name]) => { const [n, lo, mid, hi, ping] = rhData()[a][k]; return [a, name, n, lo, mid, hi, ping ?? '', `${R.kinds.from} 到 ${R.kinds.to}`]; })), []] : [];

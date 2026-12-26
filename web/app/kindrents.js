'use strict';
// 「我想租房」的各區六種房型：每區一列，展開看六種房型的月租中位數。
// 近 4 季滿 10 筆用實際租約（R.kinds），太少的用推估（R.kindEst，算法在 tools/rentkind-est.mjs），近三年都沒有租約的不列數字。
const KR_FIRST = 8; // 先列幾區，其餘收起來
const KR = { open: {}, all: false }; // 讀者開關過的列；頁面重畫（例如背景資料讀完）時照樣打開
const krAreas = c => areas(rhCode(c));
// 一格：real 有中位數與範圍；est 是推估；none 沒有。n 是近 4 季的筆數。
function krCell(a, k) {
  const x = rhData()[a]?.[k], e = R.kindEst?.areas[a]?.[k], n = x?.[0] || 0;
  return x?.length > 1 ? { is: 'real', n, lo: x[1], mid: x[2], hi: x[3] } : e ? { is: 'guess', n: e[1], old: e[2], mid: e[0] } : { is: 'nil', n };
}
const krWhole = a => { const Y = R.year?.areas[a], i = (R.year?.periods.length || 0) - 1; return Y && (Y.tn[i] ?? 0) >= FEW ? Y.t[i] : null; }; // 整戶中位數，和市場總覽相同
const krCount = a => RH_KINDS.reduce((s, [k]) => s + krCell(a, k).n, 0);
function krRow(a, open) {
  const cells = RH_KINDS.map(([k, name]) => ({ k, name, ...krCell(a, k) })), max = Math.max(1, ...cells.map(x => x.hi || x.mid || 0)) * 1.02, at = v => +(100 * v / max).toFixed(2), whole = krWhole(a), lack = cells.filter(x => x.is === 'nil').map(x => KIND_TAB[x.k]);
  const line = x => `<div class="kr ${x.is}"><span>${KIND_TAB[x.k]}</span><b>${x.is === 'real' ? f(x.mid) : `<em class="tag wait">推估</em>約 ${f(x.mid)}`}</b><i>${x.is === 'real' ? `<u style="left:${at(x.lo)}%;width:${(at(x.hi) - at(x.lo)).toFixed(2)}%"></u>` : ''}<s style="left:${at(x.mid)}%"></s></i><small>${x.is === 'real' ? `中間一半 ${f(x.lo)} 到 ${f(x.hi)}，${f(x.n)} 筆` : `近四季 ${x.n} 筆${x.old ? `，更早 ${x.old} 筆` : ''}`}</small></div>`;
  return `<details class="krd"${open ? ' open' : ''}><summary><b>${a}</b><span>${whole == null ? '整戶樣本不足' : `整戶中位數 ${f(whole)}`}</span></summary>${lack.length < cells.length ? `<div class="krs">${cells.filter(x => x.is !== 'nil').map(line).join('')}</div>` : ''}${lack.length ? `<p class="mute krn">${lack.length === cells.length ? '六種房型' : lack.join('、').replace('套房、1 房', '獨立套房或 1 房')}的租約太少，不推估。</p>` : ''}</details>`;
}
function kindRents(c) {
  if (!rhReady(c) || !R.kindEst) return '';
  const list = [...krAreas(c)].sort((a, b) => krCount(b) - krCount(a)), rows = l => l.map((a, i) => krRow(a, KR.open[a] ?? (KR.all || l === top && !i))).join(''), top = list.slice(0, KR_FIRST), rest = list.slice(KR_FIRST);
  const has = list.some(a => RH_KINDS.some(([k]) => krCell(a, k).is === 'guess')), E = R.kindEst;
  return group('各區每種房型的月租', `<p>點行政區展開六種房型的月租中位數，單位是元。依租約多寡排列。</p><div class="tools" style="margin:10px 0"><button type="button" data-krall aria-expanded="${KR.all}">${KR.all ? '全部收起' : '全部展開'}</button></div><div id="krlist">${rows(top)}${rest.length ? `<details class="more krm"${KR.all || rest.some(a => KR.open[a]) ? ' open' : ''}><summary>其他 ${rest.length} 區</summary>${rows(rest)}</details>` : ''}</div>
<p class="mute">橫條是中間一半租約的範圍，直線是中位數。整戶中位數不含雅房、分租套房和獨立套房。</p>${has ? `<details class="more"><summary>「推估」怎麼算，準不準</summary><div class="start"><p>近四季不到 10 筆租約的房型才用推估。先看該區的房價，和該區其他房型的租金，比全市高或低多少，再用該區這種房型自己的租約修正，包含 ${ym(E.from)}以來較早的租約。</p><p>拿租約夠多的房型測試，只留少數幾筆來推估，大約 ${Math.round(E.within / 5) * 5}% 的結果和實際中位數差在 20% 以內。偏遠的區沒有足夠租約可以驗證，誤差可能更大。</p><p>${ym(E.from)}以來沒有租約，或資料少到無法判斷的房型不推估。推估值不會用在地圖、排行和上面的預算找房。</p></div></details>` : ''}`);
}
ON(document, 'click', e => {
  const one = e.target.closest?.('.krd > summary'); if (one) { KR.open[one.firstElementChild.textContent] = !one.parentNode.open; return; }
  const b = e.target.closest?.('[data-krall]'); if (!b) return; const open = b.getAttribute('aria-expanded') !== 'true';
  KR.all = open; KR.open = open ? {} : Object.fromEntries([...document.querySelectorAll('.krd > summary > b')].map(x => [x.textContent, false]));
  $('krlist').querySelectorAll('details').forEach(d => { d.open = open; }); b.setAttribute('aria-expanded', open); b.textContent = open ? '全部收起' : '全部展開';
});
// 下載檔：推估的格子另列，和實際租約分開。
const kindRentRows = c => { const l = rhReady(c) && R.kindEst ? krAreas(c).flatMap(a => RH_KINDS.map(([k, name]) => [a, name, krCell(a, k)]).filter(x => x[2].is === 'guess')) : []; return l.length ? [['行政區', '房型', '月租中位數（推估）', '近四季筆數', '更早的筆數'], ...l.map(([a, name, x]) => [a, name, x.mid, x.n, x.old]), []] : []; };

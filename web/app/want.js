'use strict';
// 「我想🔍」：左上角的選單，選一個目的就跳到對應的頁面和分頁。五個角色的試算各自一頁，內容在 links.js、start.js、sell.js、landlord.js、renthomes.js。
// 共用 app.js 的 S、H、R、state、hasTab、areas、render，在開啟選單時才用到。
const ROLES = ['buy', 'sell', 'rent', 'let', 'build', 'cmp'];
// 記住上次的角色和城市，只存在讀者自己的瀏覽器。不能存的時候照樣能用。
const keep = (k, v) => { try { return v === undefined ? localStorage.getItem('housing-' + k) : localStorage.setItem('housing-' + k, v); } catch { return null; } };
// [頁面, 名稱, 說明, 要一起切換的總覽狀態]
const WANT = [
  ['算自己的', [['buy', '買房', '要準備多少、每月付多少'], ['sell', '賣房', '扣掉稅和貸款，實拿多少'], ['rent', '租房', '預算租得到哪裡、租金補貼'], ['let', '出租', '房東的淨投報率'], ['build', '蓋房', '建商的成本和利潤'], ['cmp', '比較買或租', '住幾年後哪個省']]],
  ['看行情', [['overview', '各區房價', '', { topic: 'price' }], ['overview', '各區租金', '', { topic: 'rent' }], ['overview', '成交量', '', { topic: 'deal' }], ['index', '房價漲跌'], ['thermo', '市場冷熱'], ['credit', '房貸利率'], ['supply', '新房供給'], ['links', '政策影響']]],
];
const wantFeed = { price: ['prices', () => H], rent: ['rents', () => R] };
const wantOn = ([k, , , set]) => hasTab(k) && (!wantFeed[set?.topic] || base !== 'off' && (state[wantFeed[set.topic][0]] !== 'done' || !!wantFeed[set.topic][1]()));

function wantOpen() {
  let box = $('want');
  if (!box) {
    box = Object.assign(document.createElement('dialog'), { id: 'want' }); box.setAttribute('aria-labelledby', 'wanth'); document.body.append(box);
    box.onclick = e => {
      if (e.target === box) return box.close(); // 點到外面
      const b = e.target.closest('button'); if (!b) return;
      if (b.id === 'wantx') return box.close();
      if (b.id === 'wantgo') { const [city, area] = $('wantarea').value.split('/'); return wantGo('overview', { topic: H ? 'price' : 'deal', city: +city, area: area || null }); }
      const [i, j] = b.dataset.i.split('/'), [k, , , set] = WANT[i][1][j]; wantGo(k, set && { ...set, area: null });
    };
  }
  const now = current();
  box.innerHTML = `<div class="wt"><h2 id="wanth">我想…</h2><button id="wantx" aria-label="關閉">✕</button></div>` + WANT.map(([name, list], i) => {
    const on = list.map((x, j) => [x, j]).filter(([x]) => wantOn(x));
    return on.length ? `<h3>${name}</h3><div class="wl${i ? ' small' : ''}">${on.map(([[k, t, note, set], j]) => `<button data-i="${i}/${j}"${k === now && !set ? ' aria-current="page"' : ''}><b>${t}</b>${note ? `<span>${note}</span>` : ''}</button>`).join('')}</div>` : '';
  }).join('') + `<h3><label for="wantarea">查某一區</label></h3><div class="wa"><select id="wantarea">${CITIES.map(n => CITY.indexOf(n)).map(c => `<optgroup label="${CITY[c]}">${areas(c).map(a => `<option value="${c}/${a}">${a}</option>`).join('')}</optgroup>`).join('')}</select><button id="wantgo">查看</button></div>`;
  box.showModal();
}
function wantGo(page, set) {
  if (set) Object.assign(S, set, set.city == null ? {} : { zoom: +!!ZOOMED[CITY[set.city]] });
  $('want').close();
  if (location.hash === '#' + page) { scrollTo(0, 0); render(); } else location.hash = page;
  $('h1').tabIndex = -1; $('h1').focus({ preventScroll: true });
}

// 往下捲超過一個畫面才出現的「回到最上面」。
const topButton = document.getElementById('totop'), topShow = () => { topButton.hidden = scrollY < innerHeight; };
topButton.onclick = () => { scrollTo(0, 0); $('h1').tabIndex = -1; $('h1').focus({ preventScroll: true }); };
ON(window, 'scroll', topShow);
window.wantOpen = wantOpen;

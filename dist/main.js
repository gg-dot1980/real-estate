// 全國圖只負責選分區；選好後載入該分區的觀測站（app-<分區>.js，由 tools/site.mjs 產生）。
// 正式站：/taiwan 是全國圖，/<分區>#<頁> 是分區裡的頁面。預覽（沒有 data-paths）：#taiwan、#<分區>/<頁>。
const REGIONS = [["taipei-newtaipei","雙北",["taipei","newtaipei"]],["keelung-taipei-newtaipei","基北",["taipei","newtaipei","keelung"]],["taipei-newtaipei-taoyuan","北桃",["taipei","newtaipei","taoyuan"]],["taoyuan-hsinchu","桃竹",["taoyuan","hsinchu","hsinchucounty"]],["taichung","台中",["taichung"]],["tainan-kaohsiung","南高",["tainan","kaohsiung"]]], NAMES = {"taipei":"台北市","newtaipei":"新北市","keelung":"基隆市","taoyuan":"桃園市","hsinchu":"新竹市","hsinchucounty":"新竹縣","taichung":"台中市","tainan":"台南市","kaohsiung":"高雄市"}, COVER = [["keelung",70,["官方房價指數","各區買賣移轉","各區繼承、贈與、法拍","各區屋齡","都更與危老","預售解約","自己的營造成本指數"],[["社會住宅","只有中央興辦的"],["各區公告現值","只有調幅，沒有每坪現值"]]],["taipei",100,[],[]],["newtaipei",96,["預售解約"],[]],["taoyuan",80,["各區繼承、贈與、法拍","都更與危老","各區公告現值","預售解約","自己的營造成本指數"],[["官方房價指數","只含住宅大樓"]]],["hsinchu",69,["各區買賣移轉","各區繼承、贈與、法拍","各區屋齡","都更與危老","各區公告現值","預售解約","自己的營造成本指數"],[["各區房貸","只有全市"],["官方房價指數","只含六層以上電梯大樓，沒有分區"],["社會住宅","只有中央興辦的"]]],["hsinchucounty",69,["官方房價指數","各區買賣移轉","各區繼承、贈與、法拍","各區屋齡","都更與危老","各區公告現值","預售解約","自己的營造成本指數"],[["社會住宅","只有中央興辦的"]]],["taichung",69,["官方房價指數","各區買賣移轉","各區繼承、贈與、法拍","各區屋齡","都更與危老","各區公告現值","預售解約","自己的營造成本指數"],[["社會住宅","只有中央興辦的"]]],["tainan",85,["預售解約","自己的營造成本指數"],[["各區買賣移轉","中間缺 2019、2024、2025 年"],["各區繼承、贈與、法拍","只有法拍"],["都更與危老","只有都更"],["各區公告現值","只有調幅，沒有每坪現值"]]],["kaohsiung",69,["官方房價指數","各區買賣移轉","各區繼承、贈與、法拍","各區屋齡","都更與危老","各區公告現值","預售解約","自己的營造成本指數"],[["社會住宅","只有中央興辦的"]]]];
const PATHS = 'paths' in document.documentElement.dataset && location.protocol.startsWith('http');
const V = new URL(document.currentScript.src, location.href).search;
const root = document.getElementById('root'), by = id => document.getElementById(id);
const href = key => (PATHS ? '/' : '#') + key;
let open = null, going = '', city = '', job = 0;
const text = s => { try { return decodeURIComponent(s); } catch { return ''; } };
const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = () => { s.remove(); ok(); }; s.onerror = no; document.head.append(s); });
const cache = {};

function route() {
  if (PATHS) {
    const at = location.pathname.replace(/^\/|\/+$/g, ''), region = REGIONS.find(r => r[0] === at);
    if (region) return going === at ? open?.fn?.() : enter(region);
    // 舊的分享連結是 /#overview，指的都是雙北。沒有 # 的首頁就是全國圖。
    if (at !== 'taiwan' && location.hash.length > 1) { history.replaceState(null, '', '/' + REGIONS[0][0] + location.hash); return enter(REGIONS[0]); }
    if (at !== 'taiwan') history.replaceState(null, '', '/taiwan');
    if (going !== 'taiwan') nation();
    return;
  }
  const [head] = text(location.hash.slice(1)).split('/'), region = REGIONS.find(r => r[0] === head);
  if (region) return going === head ? open?.fn?.() : enter(region);
  // 頁面裡的連結寫成 #types：補上目前的分區。舊版的 #分區-縣市-主題 轉到該分區首頁。
  if (open && /^[a-z]+$/.test(head) && head !== 'taiwan') { history.replaceState(null, '', `#${open.key}/${head}`); return open.fn?.(); }
  const old = [...REGIONS].sort((a, b) => b[0].length - a[0].length).find(r => head.startsWith(r[0] + '-'));
  if (old) { history.replaceState(null, '', '#' + old[0]); return enter(old); }
  nation();
}
function go(key) { if (PATHS) { history.pushState(null, '', '/' + key); route(); } else location.hash = key; }
function leave(next) { open?.stop.abort(); open = null; going = next; by('want')?.remove(); return ++job; }
async function enter([key, name]) {
  const me = leave(key);
  root.replaceChildren(by('region').content.cloneNode(true));
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) walk.currentNode.data = walk.currentNode.data.replaceAll('@@', name);
  root.querySelectorAll('[aria-label*="@@"]').forEach(e => e.setAttribute('aria-label', e.getAttribute('aria-label').replaceAll('@@', name)));
  const home = root.querySelector('.home'); home.href = href('taiwan'); home.onclick = e => inPage(e, 'taiwan');
  document.title = name + '房市觀測站'; scrollTo(0, 0);
  const stop = new AbortController(), OPT = { key, stop, signal: stop.signal, city: NAMES[city] || '', paths: PATHS, v: V };
  city = '';
  try { if (!cache[key]) { await script(`app-${key}.js${V}`); cache[key] = window.startRegion; } }
  catch { if (me === job) { going = ''; by('page').innerHTML = '<p class="load" role="alert">這個分區暫時讀不到，請重新整理。</p>'; } return; }
  if (me !== job) return;
  open = OPT; cache[key](OPT);
}
// 一般點擊不重新載入；另開分頁等操作照瀏覽器原本的方式。
function inPage(e, key) { if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); go(key); }

function tip(e, t) {
  let box = by('ntip'); if (!box) { box = Object.assign(document.createElement('div'), { id: 'ntip' }); box.setAttribute('role', 'status'); root.append(box); }
  box.textContent = t || ''; box.style.cssText = t ? `position:fixed;z-index:9;pointer-events:none;padding:6px 10px;border-radius:6px;background:var(--ink);color:var(--bg);font-size:14px;left:${Math.min(e.clientX + 12, innerWidth - 150)}px;top:${e.clientY + 14}px` : 'display:none';
}
let MAP = null;
async function nation() {
  const me = leave('taiwan'); root.replaceChildren(by('nation').content.cloneNode(true)); document.title = '台灣房市觀測站'; scrollTo(0, 0);
  const link = (r, body) => `<a href="${href(r[0])}" data-r="${r[0]}">${body}</a>`;
  by('reg').innerHTML = REGIONS.map(r => `<li>${link(r, `<b>${r[1]}</b><span>${r[2].map(x => NAMES[x]).join('、')}</span>`)}</li>`).join('');
  const lit = list => root.querySelectorAll('#nm path[data-c]').forEach(p => p.classList.toggle('s', list.includes(p.dataset.c)));
  by('reg').onpointerover = e => lit(REGIONS.find(r => r[0] === e.target.closest('a')?.dataset.r)?.[2] || []); by('reg').onpointerleave = () => lit([]);
  by('reg').onfocusin = by('reg').onpointerover;
  by('reg').onclick = e => { const a = e.target.closest('a'); if (a) { city = ''; inPage(e, a.dataset.r); } };
  by('say').onclick = e => { const a = e.target.closest('a'); if (a) inPage(e, a.dataset.r); };
  // 依六個分區分組，組內由北到南（COVER 的順序）。同一個縣市在幾個分區就出現幾次。
  const row = ([c, p, none, part]) => `<li><details><summary><b>${NAMES[c]}</b><span class="cb"><i style="width:${p}%"></i></span><em>${p}%</em></summary><div>${none.length + part.length ? '' : '<p>27 項都有。</p>'}${none.length ? `<p><b>還沒有</b>　${none.join('、')}</p>` : ''}${part.length ? `<p><b>只有部分</b>　${part.map(([n, why]) => `${n}（${why}）`).join('、')}</p>` : ''}</div></details></li>`;
  by('cover').innerHTML = REGIONS.map(r => `<h3>${r[1]}</h3><ul>${COVER.filter(x => r[2].includes(x[0])).map(row).join('')}</ul>`).join('');
  try { MAP ||= await fetch('data/nation.json' + V).then(r => r.ok ? r.json() : Promise.reject()); } catch { if (me === job) by('nm').textContent = '地圖暫時讀不到，請從分區名稱進入。'; return; }
  if (me !== job) return;
  const draw = (g, first) => g.c.map(([id, , d]) => id ? `<path d="${d}" data-c="${id}" ${first ? 'tabindex="0" role="button"' : ''} aria-label="${NAMES[id]}"/>` : `<path d="${d}"/>`).join('');
  const names = (g, list) => g.c.filter(c => list.includes(c[0])).map(c => `<text x="${c[3][0]}" y="${c[3][1]}">${NAMES[c[0]].slice(0, c[0].startsWith('hsinchu') ? 3 : 2)}</text>`).join('');
  const { isle: z, north: n } = MAP;
  by('nm').innerHTML = `<div class="nat"><figure><svg viewBox="0 0 ${z.w} ${z.h}" role="group" aria-label="台灣縣市地圖">${draw(z, 1)}<rect class="f" x="146" y="1" width="228" height="194"/>${names(z, ['taichung', 'tainan', 'kaohsiung'])}</svg></figure><figure><svg class="z" viewBox="0 0 ${n.w} ${n.h}" role="group" aria-label="北部放大圖">${draw(n)}${names(n, ['taipei', 'newtaipei', 'keelung', 'taoyuan', 'hsinchu', 'hsinchucounty'])}</svg><figcaption>北部放大（左圖虛線範圍）</figcaption></figure></div>`;
  const pick = id => {
    const list = REGIONS.filter(r => r[2].includes(id)); city = id;
    if (list.length === 1) return go(list[0][0]);
    lit([id]); by('say').innerHTML = `<p><b>${NAMES[id]}</b>在 ${list.length} 個分區裡，選一個進入：</p><div class="chips">${list.map(r => link(r, r[1])).join('')}</div>`; by('say').scrollIntoView({ block: 'nearest' });
  };
  by('nm').onclick = e => e.target.dataset.c && pick(e.target.dataset.c);
  by('nm').onkeydown = e => { if (e.target.dataset?.c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(e.target.dataset.c); } };
  by('nm').onpointermove = e => tip(e, NAMES[e.target.dataset?.c]); by('nm').onpointerleave = () => tip();
}
addEventListener('hashchange', route);
// 上一頁、下一頁換了路徑時沒有 hashchange；同一頁裡只換 # 時由 hashchange 處理。
if (PATHS) addEventListener('popstate', () => { if (going !== location.pathname.replace(/^\/|\/+$/g, '')) route(); });
route();

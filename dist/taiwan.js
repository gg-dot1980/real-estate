'use strict';
// 全國總圖（/taiwan）：只選位置，再連到生活圈的網站。加減生活圈改 C 這張清單就好；ok 是已開放，id 就是網址。
{
const G=taiwangeo;
const C=[
{id:'taipei-newtaipei',n:'北北',a:['台北市','新北市'],t:'現有網站的全部內容：價格、租金、供給、房貸與人口所得。',ok:1},
{id:'keelung-taipei-newtaipei',n:'基北',a:['基隆市','台北市','新北市'],t:'適合想往基隆找較低總價的人。'},
{id:'taipei-newtaipei-taoyuan',n:'北桃',a:['台北市','新北市','桃園市'],t:'適合往桃園、機捷沿線找房的人。'},
{id:'taoyuan-hsinchu',n:'桃竹',a:['桃園市','新竹縣','新竹市'],t:'適合在科技園區通勤或換屋的人。'},
{id:'taichung',n:'台中',a:['台中市'],t:'單獨看台中，和自己的過去比。'},
{id:'tainan-kaohsiung',n:'南高',a:['台南市','高雄市'],t:'南部兩大市場並排比較。'}];
// 放大圖：w 是 [西, 南, 東, 北] 經緯度，要和 taiwangeo.js 的範圍一致；t 是標籤位置，第三個值 1 代表尚未規劃。
const Z={
north:{n:'北部',w:[120.82,24.38,122.03,25.33],t:{基隆市:[331,62],台北市:[238,92],新北市:[220,190],桃園市:[128,150],新竹市:[42,196],新竹縣:[118,232],苗栗縣:[50,300,1],宜蘭縣:[285,290,1]}},
mid:{n:'中部',w:[120.02,23.42,121.523,24.6],t:{台中市:[215,118],苗栗縣:[238,42,1],彰化縣:[125,192,1],南投縣:[242,235,1],雲林縣:[105,262,1],嘉義縣:[118,325,1],花蓮縣:[362,215,1]}},
south:{n:'南部',w:[119.85,22.25,121.57,23.6],t:{台南市:[112,120],高雄市:[178,152],嘉義縣:[132,42,1],屏東縣:[190,262,1],台東縣:[290,185,1],花蓮縣:[335,50,1]}}};
const zoneOf=c=>['台中市','彰化縣','南投縣','雲林縣','苗栗縣'].includes(c)?'mid':['台南市','高雄市','嘉義縣','嘉義市','屏東縣','台東縣'].includes(c)?'south':['花蓮縣','澎湖縣','金門縣','連江縣'].includes(c)?null:'north';
const LI={台中市:[133,172],台南市:[50,340],高雄市:[112,358],苗栗縣:[142,140,1],彰化縣:[74,215,1],南投縣:[145,232,1],雲林縣:[66,258,1],嘉義縣:[82,292,1],屏東縣:[120,458,1],台東縣:[165,385,1],花蓮縣:[208,240,1],宜蘭縣:[246,118,1]};
const $=i=>document.getElementById(i),of=c=>C.filter(x=>x.a.includes(c));
let cur=C[0],county='',here='',zone='north';
const short=c=>c==='新竹市'?'竹市':c==='新竹縣'?'竹縣':c.slice(0,2);
const paths=o=>Object.entries(o).filter(([k])=>k!=='_h').map(([k,d])=>`<path data-c="${k}" d="${d}"><title>${k}</title></path>`).join('');
const labels=L=>Object.entries(L).map(([k,[x,y,m]])=>`<text data-t="${k}" class="${m?'minor':''}" x="${x}" y="${y}">${short(k)}</text>`).join('');
$('isle').setAttribute('viewBox',`0 0 300 ${G.isle._h}`);
const sx=300/(122.06-119.98),sy=G.isle._h/(25.33-21.86);
$('isle').innerHTML=paths(G.isle)+`<rect id="frame" rx="4"/>`+labels(LI);
$('seg').innerHTML=Object.entries(Z).map(([k,z])=>`<button data-z="${k}">${z.n}</button>`).join('');
$('seg').onclick=e=>{const k=e.target.dataset.z;if(k){show(k);draw()}};
$('far').innerHTML=['澎湖縣','金門縣','連江縣'].map(k=>`<figure><svg viewBox="0 0 100 ${G[k]._h}">${paths({[k]:G[k][k]})}</svg><figcaption>${short(k)}</figcaption></figure>`).join('');
function bind(q){document.querySelectorAll(q).forEach(p=>{p.tabIndex=0;p.setAttribute('role','button');p.setAttribute('aria-label',p.dataset.c);p.onclick=()=>tap(p.dataset.c);p.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();tap(p.dataset.c)}}})}
function show(k){zone=k;const z=Z[k],[w,s,e,n]=z.w,svg=$('zoom'),fr=$('frame');svg.setAttribute('viewBox',`0 0 400 ${G[k]._h}`);svg.setAttribute('aria-label',z.n+'放大圖');svg.innerHTML=paths(G[k])+labels(z.t);bind('#zoom path');
 for(const [a,v] of [['x',Math.max(1,(w-119.98)*sx)],['y',(25.33-n)*sy+1],['width',(Math.min(e,122.05)-Math.max(w,119.987))*sx],['height',(n-s)*sy]])fr.setAttribute(a,v);
 $('seg').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.z===k))}
// 選到的縣市不在目前的放大圖裡才換區，已經看得到就不動。
function follow(c){const k=zoneOf(c);if(k&&k!==zone&&!Z[zone].t[c])show(k)}
bind('#isle path,#far path');
function tap(c){county=c;const o=of(c);if(o.length&&!o.includes(cur))cur=o[0];follow(c);draw()}
function pick(id,keep){cur=C.find(x=>x.id===id)||C[0];if(!keep&&!cur.a.includes(county))county='';follow(cur.a[0]);draw()}
function draw(){
 const near=here&&of(here)[0];
 document.querySelectorAll('path[data-c]').forEach(p=>{const c=p.dataset.c;p.setAttribute('class',(cur.a.includes(c)?'on':of(c).length?'in':'')+(c===county?' pick':''))});
 document.querySelectorAll('text[data-t]').forEach(t=>t.classList.toggle('on',cur.a.includes(t.dataset.t)&&t.dataset.t!=='基隆市'));
 const o=county?of(county):[];
 $('say').innerHTML=!county?`<span><b>${cur.n}</b>：${cur.a.join('、')}</span>`:!o.length?`<span><b>${county}</b>還沒有規劃生活圈。</span>`:`<span><b>${county}</b>${o.length>1?`在 ${o.length} 個生活圈裡`:'的生活圈'}</span>`+o.map(x=>`<button data-id="${x.id}" aria-pressed="${x===cur}">${x.n}</button>`).join('');
 $('list').innerHTML=C.map(x=>`<li class="${x===cur?'cur':''}"><button class="row" data-id="${x.id}" aria-expanded="${x===cur}"><b>${x.n}</b><small>${x.a.join('、')}${x===near?`<i>你在這一帶</i>`:''}</small><em class="${x.ok?'ok':''}">${x.ok?'已開放':'準備中'}</em></button>${x===cur?`<div class="more"><p>${x.t}</p><p><code>/${x.id}</code></p>${x.ok?'<a class="btn" href="'+x.id+'">進入'+x.n+'</a>':x.a.includes('台北市')?'<p>台北和新北的資料，可以先<button class="lnk" data-id="taipei-newtaipei">看北北</button>。</p>':''}</div>`:''}</li>`).join('');
}
document.addEventListener('click',e=>{const b=e.target.closest('button[data-id]');if(!b)return;const row=b.classList.contains('row'),id=b.dataset.id;pick(id);document.querySelector(row||b.classList.contains('lnk')?`.row[data-id="${id}"]`:`#say [data-id="${id}"]`)?.focus({preventScroll:true})});
// 定位只在使用者按下按鈕後進行，座標只在瀏覽器裡和縣市界線比對，不送出、不儲存。
const WIN={isle:[119.98,21.86,122.06,25.33],澎湖縣:[119.45,23.49,119.73,23.72],金門縣:[118.17,24.36,118.52,24.55],連江縣:[119.87,26.12,120.02,26.25]};
function countyAt(lon,lat){for(const [k,[w,s,e,n]] of Object.entries(WIN)){if(lon<w||lon>e||lat<s||lat>n)continue;const svg=document.querySelector(k==='isle'?'#isle':`#far path[data-c="${k}"]`).closest('svg'),q=svg.createSVGPoint();q.x=(lon-w)/(e-w)*(k==='isle'?300:100);q.y=(n-lat)/(n-s)*G[k]._h;const p=[...svg.querySelectorAll('path')].find(p=>p.isPointInFill(q));if(p)return p.dataset.c}return ''}
$('loc').onclick=()=>{const say=t=>{$('msg').textContent=t};if(!navigator.geolocation)return say('這個瀏覽器不能定位，請直接點地圖。');say('定位中…');
 navigator.geolocation.getCurrentPosition(({coords:p})=>{const c=countyAt(p.longitude,p.latitude);if(!c)return say('你的位置不在地圖範圍內，或太靠近海岸，請直接點地圖。');here=county=c;cur=of(c)[0]||C[0];follow(c);draw();say(of(c).length?`你在${c}附近。位置只在這個瀏覽器裡比對，不會送出或儲存。`:`你在${c}附近，那裡還沒有規劃生活圈。`)},
 e=>say(e.code===1?'沒有取得定位同意，請直接點地圖。':'現在無法定位，請直接點地圖。'),{timeout:10000,maximumAge:600000})};
show(zone);draw();
}

'use strict';
const $=s=>document.querySelector(s), pages=['市場總覽','區域比較','房貸與資金','資料查核'];
const names=['overview','districts','credit','quality'];
let data=snapshot, city=0, order=2, direction=1, page=0, origin='內建快照';
const mon=p=>+p.slice(5)+' 月', ym=p=>p.slice(0,4)+' 年 '+mon(p), qtr=p=>p.replace('Q',' Q'), sum=i=>data.districts.reduce((s,r)=>s+r[i],0);
const per=()=>city?data.periods.taipei:data.periods.ntpc;
const number=n=>n.toLocaleString('zh-TW'), signed=n=>(n>0?'+':'')+n;
const delta=(n,suffix='')=>'<b class="'+(n>0?'pos':n<0?'neg':'')+'">'+signed(n)+suffix+'</b>';
const pct=(a,b)=>a===0?'—':delta(+(100*(b-a)/a).toFixed(2),'%');
const cityRows=()=>city?data.taipei:data.districts;
const sorted=(list,k)=>[...list].sort((a,b)=>k===0?a[0].localeCompare(b[0],'zh-TW'):k===3?Math.abs(b[2]-b[1])-Math.abs(a[2]-a[1]):b[k]-a[k]);
const skyline='<svg viewBox="0 0 130 126" fill="none" stroke="#73ddd1"><path d="M0 125V94H10V68H26V109H36V83H51V124M55 124L60 96H57L54 84H58L54 72H58L54 60H58L54 48H58L54 36H60V28H64V18H68V4V18H72V28H76V36H82L78 48H82L78 60H82L78 72H82L78 84H82L79 96H76L81 124M60 96H76M58 48H78M58 60H78M58 72H78M58 84H78M60 36H76M87 125V88L98 78L109 88V116H115V60H130M15 75V104M21 75V104M93 90V119M100 90V119M121 69V118"/></svg>';
function cards(list){return '<section class="cards">'+list.map(([name,val,unit,sub],i)=>'<article class="'+(i?'':'hero')+'">'+(i?'':skyline)+'<div>'+name+'</div><div class="metric">'+val+'<span>'+unit+'</span></div><small>'+sub+'</small></article>').join('')+'</section>'}
function table(headers,rows){return '<div class="scroll"><table><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'}
function source(i){const [org,date,title,url]=data.sources[i];return '<a target="_blank" rel="noopener" href="'+url+'">'+org+' ↗</a>　'+date+' · '+title}
function group(title,html){return '<article class="block"><h2>'+title+'</h2>'+html+'</article>'}
const gap=i=>'<div class="line"><b>'+data.gaps[i][0]+'</b>　<span class="tag wait">未接入</span><p>'+data.gaps[i][1]+'</p></div>';
function overview(){
 const rows=cityRows(), unit=city?'點':'棟', months=per().map(mon), k=data.taipeiKpi, [t0,t1]=[sum(1),sum(2)], idx=data.taipei[0];
 const kpi=city?[['住宅價格指數',idx[2],'點',pct(idx[1],idx[2])+'　月變動'],['實價登錄交易',number(k.transactions[1]),'件',pct(...k.transactions)+'　月變動'],['交易總額',k.amount[1],'億元','上月 '+k.amount[0]+' 億元'],['交易量增加',k.up,'區','另有 '+k.down+' 區減少']]:
 [['買賣移轉',number(t1),'棟',pct(t0,t1)+'　月變動'],['較上月增減',(t1<t0?'−':t1>t0?'+':'')+number(Math.abs(t1-t0)),'棟',months[0]+'共 '+number(t0)+' 棟'],['移轉量增加',rows.filter(r=>r[2]>r[1]).length,'區','共 29 個行政區'],['移轉量減少',rows.filter(r=>r[2]<r[1]).length,'區',rows.filter(r=>r[2]===r[1]).length+' 區持平']];
 return cards(kpi)+'<section class="grid"><article><div class="row"><h2>'+(city?'住宅價格指數比較':'買賣移轉量前八區')+'</h2><small>單位 · '+unit+'</small></div><div class="legend">'+months.map((m,i)=>'<span><i style="background:'+(i?'#087f77':'#bdcfd8')+'"></i>'+m+'</span>').join('')+'</div><div class="plot"></div><div class="hint"></div></article><article><div class="row"><h2>'+(city?'各類指數月變動':'移轉棟數增減')+'</h2>'+(city?'':'<select id="dir" aria-label="增減排序"><option value="1">增加最多</option><option value="-1">減少最多</option></select>')+'</div><div id="rank"></div><button class="link" onclick="location.hash=\'districts\'">查看完整比較 →</button></article></section>'+group('統計口徑','<div class="line">'+(city?'住宅價格指數以點表示。交易件數與交易總額採全市實價登錄統計。':'全市建物買賣移轉含非住宅及交屋登記，與台北市實價登錄交易件數分開呈現。')+'</div><small>'+source(city)+'</small>')
}
function plot(){
 const list=city?data.taipei:sorted(data.districts,2).slice(0,8), max=city?160:800;
 const describe=([name,a,b])=>name+'　'+a+' → '+b+(city?' 點':' 棟')+'　月變動 '+pct(a,b);
 $('.plot').innerHTML=Array.from({length:5},(_,i)=>'<div class="tick" style="bottom:'+25*i+'%"><span>'+max*i/4+'</span></div>').join('')+list.map(([name,a,b])=>'<button class="group" aria-label="'+name+' 前月 '+a+' 本月 '+b+'"><label>'+name.replace(/區$/,'')+'</label><span class="bar" style="background:#bdcfd8;height:'+a/max*100+'%"></span><span class="bar" style="background:#087f77;height:'+b/max*100+'%"></span><b style="bottom:'+(Math.max(a,b)/max*100+2)+'%">'+b+'</b></button>').join('');
 $('.hint').innerHTML=describe(list[0]);
 document.querySelectorAll('.group').forEach((g,i)=>g.onmouseenter=g.onfocus=g.onclick=()=>$('.hint').innerHTML=describe(list[i]));
 function rank(){
 const r=city?list:[...data.districts].sort((a,b)=>direction*((b[2]-b[1])-(a[2]-a[1]))).slice(0,4);
 $('#rank').innerHTML=r.map(([name,a,b],i)=>'<div class="row rank"><div><i>0'+(i+1)+'</i>'+name+'<small>'+a+' → '+b+'</small></div>'+(city?pct(a,b):delta(b-a,' 棟'))+'</div>').join('')
 }
 if($('#dir')){$('#dir').value=direction;$('#dir').onchange=e=>{direction=+e.target.value;rank()}}rank()
}
function compare(){
 return group(city?'台北市住宅價格指數':'新北市買賣移轉棟數','<div class="tools line"><input type="search" aria-label="搜尋" placeholder="'+(city?'搜尋類別':'搜尋行政區')+'"><select id="sort" aria-label="排序"><option value="2">本期由高到低</option><option value="1">上期由高到低</option><option value="3">變化絕對值</option><option value="0">名稱排序</option></select><button id="export">下載 CSV</button></div><div id="result"></div><small>'+source(city)+'</small>')+(city?group('行政區資料',gap(0)):'')
}
function wireTable(){
 const heads=[city?'類別':'行政區',...per().map(mon),'增減','月變動'];
 function fill(){
 const rows=sorted(cityRows(),order).filter(r=>r[0].includes($('input').value.trim()));
 $('#result').innerHTML=rows.length?table(heads,rows.map(([n,a,b])=>[n,a,b,delta(+(b-a).toFixed(2)),pct(a,b)])):'<p class="line">沒有符合的項目</p>';
 $('#export').disabled=!rows.length;
 $('#export').onclick=()=>{const link=document.createElement('a');link.href=URL.createObjectURL(new Blob(['\uFEFF'+[heads,...rows.map(([n,a,b])=>[n,a,b,+(b-a).toFixed(2),a?((b-a)/a*100).toFixed(2)+'%':''])].map(r=>r.join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));link.download=(city?'taipei-index-':'newtaipei-transfers-')+per()[1].replace('-','')+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)}
 }
 $('#sort').value=order;$('#sort').onchange=e=>{order=+e.target.value;fill()};$('input').oninput=fill;fill()
}
function credit(){return group('新承做房貸　'+qtr(data.periods.loans),table(['地區','加權核貸成數','平均利率'],data.loans.map(([n,a,b])=>[n,a+'%',b+'%']))+'<p>全市新承做房貸，未分第二戶。這是政策調整前的歷史資料。</p><small>'+source(2)+'</small>')+group('政策生效日　2026/12/18',table(['項目','原規定','新規定'],[['重貼現率','2%','2.125%'],['一般第二戶上限','7 成','取消上限'],['第三戶以上、餘屋上限','3 成','4 成'],['台北高價住宅門檻','7,000 萬','8,000 萬'],['新北高價住宅門檻','6,000 萬','7,000 萬']])+'<p>第二戶仍無寬限期，實際成數由銀行審核。尚無完整政策後月份可供比較。</p><small>'+source(3)+'</small>')+group('授信與負擔能力',[1,2,3,6].map(gap).join(''))}
function quality(){
 const rows=data.districts, T=data.totals.ntpc, ok=new Set(rows.map(r=>r[0])).size===29&&rows.length===29&&T.every((v,i)=>sum(i+1)===v);
 return group('快照核對','<div class="line"><span class="tag '+(ok?'':'wait')+'">'+(ok?'加總一致':'核對異常')+'</span>　新北市 29 區 · '+data.periods.ntpc.map((p,i)=>mon(p)+' '+number(T[i])+' 棟').join('、')+'</div><p>'+(data.origin==='d1'?'數據取自 D1 已驗證批次（批次序 '+data.batch_seq+'），並於頁面再核對區數與兩月加總。':'目前顯示內建人工核對快照'+(origin==='內建快照'?'':'（'+origin+'）')+'。僅檢查本機快照的區數與兩月加總。')+'</p>')+group('公開資料來源',data.sources.map((_,i)=>'<div class="line">'+source(i)+'</div>').join(''))+(data.taipeiDistricts?group('已接入分區統計','<div class="line"><b>台北市 12 區交易件數與總額</b>　<span class="tag">已接入</span><p>'+data.taipeiDistricts.periods.map(ym).join('、')+'，取自臺北市地政局新聞稿附件，12 區加總與全市一致。</p></div>'+table(['行政區',ym(data.taipeiDistricts.period)+' 件數','總額（億元）'],data.taipeiDistricts.rows.map(([n,a,b])=>[n,number(a),b==null?'—':b.toFixed(2)]))):'')+group('資料缺口',data.gaps.map((_,i)=>gap(i)).join(''))
}
function render(){
 page=Math.max(0,names.indexOf(location.hash.slice(1)));
 $('nav').innerHTML=pages.map((p,i)=>'<button class="'+(i===page?'on':'')+'" onclick="location.hash=\''+names[i]+'\'">'+p+'</button>').join('');
 if(data.version)$('#ver').textContent='v'+data.version.replace(/\.0$/,'');
 $('.stamp').textContent=(data.origin==='d1'?'D1 已驗證　':'資料快照　')+data.date+(data.origin==='d1'?'':'　·　'+origin);
 $('main').innerHTML='<div class="row title"><div><h1>'+pages[page]+'</h1><div class="muted">'+(page<2?(city?'台北市　/　'+ym(per()[1])+'　·　實價登錄':'新北市　/　'+ym(per()[1])+'　·　移轉登記'):'統計快照　/　'+data.date)+'</div></div>'+(page<2?'<div class="tabs">'+['新北市','台北市'].map((n,i)=>'<button class="'+(city===i?'on':'')+'" onclick="city='+i+';render()">'+n+'</button>').join('')+'</div>':'')+'</div>'+[overview,compare,credit,quality][page]();
 if(page===0)plot();if(page===1)wireTable()
}
window.onhashchange=render;render();
// Server version: replace the bundled snapshot with D1 verified batches when complete.
// On failure keep the bundled, manually verified snapshot and its original periods.
if(location.protocol!=='file:')fetch('api/v1/snapshot',{cache:'no-store',credentials:'same-origin'}).then(r=>r.ok?r.json():Promise.reject(r.status)).then(d=>{
 if(!d.complete){origin='D1 尚無完整已驗證批次';return render()}
 data={...snapshot,...d,sources:[...d.sources,...snapshot.sources.slice(3)]};origin='D1';render()
}).catch(()=>{origin='資料介面受阻';render()})

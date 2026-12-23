const assert=require('node:assert/strict');
const data=require('node:vm').runInNewContext(require('node:fs').readFileSync('dist/data.js','utf8')+'\nsnapshot');
assert.equal(data.districts.length,29);
assert.equal(new Set(data.districts.map(r=>r[0])).size,29);
for(const [i,total] of [[1,4347],[2,3800]]){
 assert(data.districts.every(r=>Number.isInteger(r[i])&&r[i]>=0));
 assert.equal(data.districts.reduce((s,r)=>s+r[i],0),total);
}
assert.equal(data.taipei.length,4);
assert.equal(((data.taipei[0][2]/data.taipei[0][1]-1)*100).toFixed(2),'-1.14');
assert(data.loans.length===2&&data.loans.every(([,a,b])=>a>0&&a<=100&&b>0));
console.log('Snapshot checks passed');
// v0.2: page labels and totals come from the snapshot, not from app.js.
assert.deepEqual(JSON.parse(JSON.stringify(data.periods)),{ntpc:['2026-10','2026-11'],taipei:['2026-08','2026-09'],loans:'2026Q2'});
assert.deepEqual([...data.totals.ntpc],[4347,3800]);
const app=require('node:fs').readFileSync('dist/app.js','utf8');
for(const literal of ['4347','4,347','3,800','131.67','130.17','485','423','2026 年','8 月','11 月'])assert(!app.includes(literal),'hard-coded figure in app.js: '+literal);
console.log('Label checks passed');
// 首頁先讀的介面寫在 index.html，要和 app.js 的 NEED.analysis 一致，否則會重複或漏讀。
const list=s=>JSON.parse('['+s.replaceAll("'",'"')+']').sort(),html=require('node:fs').readFileSync('dist/index.html','utf8');
assert.deepEqual(list(html.match(/for \(const n of \[(.*?)\]/)[1]),list(app.match(/\banalysis: \[(.*?)\]/)[1]));
console.log('Home preload checks passed');

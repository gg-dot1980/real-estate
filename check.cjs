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

// Converts the manually verified static snapshot (web/app/data.js) into import batches
// that keep each figure's original statistical period. Output: data/batches/*.json
// Usage: node tools/snapshot-to-batches.mjs [web/app/data.js] [data/batches]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import vm from 'node:vm';

const [file = 'web/app/data.js', out = 'data/batches'] = process.argv.slice(2);
const s = vm.runInNewContext(readFileSync(file, 'utf8') + '\nsnapshot');
const tag = s.date.replace(/-/g, '');
const note = `人工核對快照 ${s.date}（dist/data.js）；數值與期別依快照原樣匯入`;
const base = (metric, source_id, period, source_url, extra = {}) => ({
  batch_id: `snapshot-${tag}-${metric.replace(/_/g, '-')}-${period.toLowerCase()}`, metric, source_id, period, source_url,
  quality: 'official', fetched_at: s.date, published_at: null, source_version: `snapshot-${s.date}`, raw_summary: note, ...extra });
const url = i => s.sources[i][3];
const P = s.periods;
const batches = [];
P.ntpc.forEach((p, i) => batches.push(base('building_transfers', 'ntpc-land', p, url(0), {
  expect: { areas: 29, total: s.totals.ntpc[i] }, rows: s.districts.map(r => ({ area: r[0], value: r[i + 1] })) })));
P.taipei.forEach((p, i) => {
  batches.push(base('housing_price_index', 'taipei-land', p, url(1), { rows: s.taipei.map(r => ({ area: '台北市', segment: r[0], value: r[i + 1] })) }));
  batches.push(base('taipei_transactions', 'taipei-land', p, url(1), { rows: [{ area: '台北市', value: s.taipeiKpi.transactions[i] }] }));
  batches.push(base('taipei_transaction_amount', 'taipei-land', p, url(1), { rows: [{ area: '台北市', value: s.taipeiKpi.amount[i] }] }));
});
batches.push(base('taipei_district_change', 'taipei-land', P.taipei[1], url(1), {
  rows: [{ area: '台北市', segment: 'up', value: s.taipeiKpi.up }, { area: '台北市', segment: 'down', value: s.taipeiKpi.down }] }));
batches.push(base('new_mortgage_ltv', 'jcic-cbc', P.loans, url(2), { rows: s.loans.map(r => ({ area: r[0], value: r[1] })) }));
batches.push(base('new_mortgage_rate', 'jcic-cbc', P.loans, url(2), { rows: s.loans.map(r => ({ area: r[0], value: r[2] })) }));
mkdirSync(out, { recursive: true });
for (const b of batches) writeFileSync(`${out}/${b.batch_id}.json`, JSON.stringify(b, null, 1) + '\n');
console.log(`${batches.length} batches written to ${out}`);

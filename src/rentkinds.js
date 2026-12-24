// Checks the doc of a home_rent_kinds batch. The page prints its numbers, so nothing else may pass:
// areas are known districts or cities, and every cell is [leases] or [leases, 25%, median, 75%, ping or null].
import { CITIES, NTPC_DISTRICTS, RENT_KINDS, TAIPEI_DISTRICTS } from './registry.js';

const DISTRICTS = { 台北市: TAIPEI_DISTRICTS, 新北市: NTPC_DISTRICTS }, MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const num = v => typeof v === 'number' && Number.isFinite(v) && v > 0, isObject = o => !!o && typeof o === 'object' && !Array.isArray(o);
const cell = c => Array.isArray(c) && Number.isInteger(c[0]) && c[0] > 0 && (c.length === 1 || (c.length === 5 && c.slice(1, 4).every(num) && c[1] <= c[2] && c[2] <= c[3] && (c[4] === null || num(c[4]))));
const lastMonth = q => `${q.slice(0, 4)}-${String(+q.slice(5) * 3).padStart(2, '0')}`;

// rows: the counts of the batch. Returns the first problem, or null.
export function rentKindProblem(doc, rows, period) {
  if (!isObject(doc) || Object.keys(doc).sort().join() !== 'areas,from,to' || !isObject(doc.areas)) return 'shape';
  if (!MONTH.test(doc.from) || doc.to !== lastMonth(period) || doc.from >= doc.to) return 'months';
  const known = [...CITIES, ...TAIPEI_DISTRICTS, ...NTPC_DISTRICTS];
  for (const [a, kinds] of Object.entries(doc.areas))
    if (!known.includes(a) || !isObject(kinds) || !Object.entries(kinds).every(([k, c]) => RENT_KINDS.includes(k) && cell(c))) return 'area ' + String(a).slice(0, 10);
  const n = (a, k) => doc.areas[a]?.[k]?.[0] || 0;
  for (const c of CITIES) for (const k of RENT_KINDS) {
    const want = rows.find(r => r.area === c && r.segment === k)?.value;
    if (n(c, k) !== want || DISTRICTS[c].reduce((s, a) => s + n(a, k), 0) !== want) return `${c} ${k} count`;
  }
  return null;
}

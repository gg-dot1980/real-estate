// Checks the doc of a home_layouts batch. The page prints its keys and numbers, so nothing else may pass:
// every string is a layout code or a month, every other leaf is a number of 0 or more (or null).
import { CITIES, HOME_SEGMENTS, LAYOUT_KEYS, NTPC_DISTRICTS, TAIPEI_DISTRICTS } from './registry.js';

const CODE = /^(1|\d{1,2}-\d{1,2})$/, MONTH = /^\d{4}-(0[1-9]|1[0-2])$/, DISTRICTS = { 台北市: TAIPEI_DISTRICTS, 新北市: NTPC_DISTRICTS };
const num = v => typeof v === 'number' && Number.isFinite(v) && v >= 0, nums = (v, n) => Array.isArray(v) && v.length === n && v.every(num);
const keys = (o, list) => !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length === list.length && list.every(k => Object.hasOwn(o, k));
const orNull = (v, ok) => v === null || ok(v);
const between = (v, lo, hi) => v.length >= lo && v.length <= hi;

const top = existing => t => Array.isArray(t) && between(t, 6, existing ? 7 : 6) && CODE.test(t[0]) && t.slice(1).every(num);
const areaCell = existing => c => Array.isArray(c) && (c.length === 1 ? num(c[0]) : between(c, 4, existing ? 5 : 4) && CODE.test(c[1]) && [c[0], ...c.slice(2)].every(num));
const size = s => keys(s, ['ping', 'unit', 'price', 'spaces', 'car', 'at']) && num(s.ping) && s.ping > 0 && nums(s.unit, 3) && nums(s.price, 3) && [0, 1, 2].includes(s.spaces) && (s.spaces ? nums(s.car, 2) : s.car === null)
  && Array.isArray(s.at) && s.at.length <= 200 && s.at.every(num);
const layout = l => keys(l, ['key', 'deals', 'cases', 'ping', 'unit', 'price', 'cars', 'bundle', 'share', 'sizes']) && LAYOUT_KEYS.includes(l.key) && num(l.deals) && num(l.cases)
  && nums(l.ping, 3) && nums(l.unit, 3) && nums(l.price, 3) && nums(l.cars, 3) && nums(l.bundle, 2) && orNull(l.share, v => nums(v, 2)) && Array.isArray(l.sizes) && [1, 3].includes(l.sizes.length) && l.sizes.every(size);

// rows: the counts of the batch. Returns the first problem, or null.
export function layoutProblem(doc, rows, period) {
  if (!keys(doc, ['from', 'to', 'grid', 'homes', 'builder'])) return 'shape';
  if (!MONTH.test(doc.from) || doc.to !== period || doc.from >= doc.to) return 'months';
  const n = doc.grid?.length; if (!(n >= 2 && n <= 60) || !nums(doc.grid, n) || doc.grid.some((g, i) => i && g <= doc.grid[i - 1])) return 'grid';
  if (!keys(doc.homes, CITIES) || !keys(doc.builder, CITIES)) return 'cities';
  for (const c of CITIES) {
    if (!keys(doc.homes[c], HOME_SEGMENTS)) return c + ' segments';
    for (const s of HOME_SEGMENTS) {
      const h = doc.homes[c][s], old = s === 'existing';
      if (!keys(h, ['all', 'blank', 'at', 'areas']) || !num(h.all) || !num(h.blank) || h.all + h.blank !== rows.find(r => r.area === c && r.segment === s)?.value) return `${c} ${s} count`;
      if (!Array.isArray(h.at) || h.at.length !== n || !h.at.every(x => Array.isArray(x) && x.length === 2 && num(x[0]) && Array.isArray(x[1]) && x[1].length <= 3 && x[1].every(top(old)))) return `${c} ${s} prices`;
      if (!h.areas || typeof h.areas !== 'object' || !Object.entries(h.areas).every(([a, v]) => DISTRICTS[c].includes(a) && Array.isArray(v) && v.length === n && v.every(areaCell(old)))) return `${c} ${s} districts`;
    }
    const b = doc.builder[c];
    if (!keys(b, ['blank', 'flat', 'lift', 'layouts']) || !num(b.blank) || ![b.flat, b.lift].every(v => orNull(v, x => nums(x, 2)))) return c + ' builder';
    if (!Array.isArray(b.layouts) || !b.layouts.length || !b.layouts.every(layout) || new Set(b.layouts.map(l => l.key)).size !== b.layouts.length) return c + ' layouts';
  }
  return null;
}

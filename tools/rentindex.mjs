// 房租指數與消費者物價總指數：臺北市主計處（房租）與主計總處（房租、總指數），每月，1981 年起。都是 110 年（2021）＝100。
// Parsers are pure (text in, Map out). costPass in costs.mjs does the fetching and sends only months that changed.
import { ParseError } from './sources.mjs';
import { COST_BASE, checked } from './costs.mjs';

const need = (c, msg) => { if (!c) throw new ParseError(msg); };
const NUM = /^\d+(\.\d+)?$/, SIGNED = /^-?\d+(\.\d+)?$/;
export const RENT_INDEX_FIRST = '1981-01';

// 每年另有一列年平均，用來核對。第一年沒有上一年可比，來源把年增率寫成 0。
export function parseTaipeiRentIndex(text) {
  const [head, ...rows] = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim()).map(l => l.split(',').map(c => c.replace(/^"|"$/g, '').trim())), months = new Map(), years = new Map();
  need(head?.join() === '統計期,原始值[統計數值],年增率[%],縣市別代碼', 'taipei rent index: unexpected columns ' + String(head).slice(0, 80));
  for (const r of rows) {
    const m = r[0].match(/^(\d{2,3})年(?: *(\d{1,2})月)?$/);
    need(m && r.length === 4 && r[3] === '63000' && NUM.test(r[1]) && SIGNED.test(r[2]), 'taipei rent index: bad row ' + r.join().slice(0, 60));
    const y = String(+m[1] + 1911), [map, key, v] = m[2] ? [months, `${y}-${m[2].padStart(2, '0')}`, { rent: [+r[1], +r[2]] }] : [years, y, +r[1]];
    need(!map.has(key), 'taipei rent index: repeated ' + key); map.set(key, v);
  }
  const out = checked('taipei rent index', months, RENT_INDEX_FIRST);
  for (const [y, v] of years) { const m = [...out].filter(([p]) => p.startsWith(y)).map(x => x[1].rent); need(m.length < 12 || Math.abs(m.reduce((a, b) => a + b, 0) / 12 - v) < .02, `taipei rent index: ${y} months do not average to the year`); }
  return out;
}

const ITEMS = { 總指數: 'all', '1.房租': 'rent' };
export function parseNationalCpi(xml) {
  const cells = new Map();
  for (const [, item, base, time, freq, type, value] of String(xml).matchAll(/<Obs>\s*<Item>([^<]*?)\(指數基期：民國(\d+)年=100\)<\/Item>\s*<TIME_PERIOD>([^<]*)<\/TIME_PERIOD>\s*<FREQ>([^<]*)<\/FREQ>\s*<TYPE>([^<]*)<\/TYPE>\s*<Item_VALUE>([^<]*)<\/Item_VALUE>\s*<\/Obs>/g)) {
    const s = ITEMS[item]; if (!s) continue;
    const t = time.match(/^(\d{4})M(0[1-9]|1[0-2])$/), k = type === '原始值' ? 0 : type === '年增率(%)' ? 1 : -1;
    need(t && freq === 'M' && k >= 0, `national cpi: unexpected record ${item} ${time} ${type}`.slice(0, 120));
    need(+base + 1911 === COST_BASE, `national cpi: base is ${base}年`);
    const p = `${t[1]}-${t[2]}`, row = cells.get(p) || cells.set(p, {}).get(p), c = row[s] ||= [undefined, undefined];
    need(c[k] === undefined, `national cpi: repeated ${type} for ${s} ${p}`);
    need(k ? value === '' || SIGNED.test(value) : NUM.test(value), `national cpi: bad ${type} for ${s} ${p}`);
    c[k] = value === '' ? null : +value;
  }
  for (const [p, row] of cells) for (const s of Object.values(ITEMS)) need(row[s] && row[s][0] !== undefined, `national cpi: ${p} has no ${s}`);
  return checked('national cpi', cells, RENT_INDEX_FIRST);
}

export const RENT_INDEX_SOURCES = {
  taipei: { metric: 'taipei_rent_index', name: '台北房租指數', org: '臺北市政府主計處 消費者物價房租類指數', area: '台北市', sets: [131825], host: 'tsis.dbas.gov.taipei', parse: ([t]) => parseTaipeiRentIndex(t) },
  national: { metric: 'national_cpi', name: '全國物價與房租指數', org: '行政院主計總處 消費者物價基本分類指數', area: '全國', sets: [6019], host: 'ws.dgbas.gov.tw', parse: ([t]) => parseNationalCpi(t) },
};

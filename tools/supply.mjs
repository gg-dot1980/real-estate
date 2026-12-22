// 供給量來源：內政部統計處的建照、使照統計 CSV，以及內政統計通報的待售新成屋表。
// Parsers are pure (text in, batches out); fetching lives in fetch-sources.mjs.
import { finalize, ParseError } from './sources.mjs';

const CITIES = [['臺北市', '台北市'], ['新北市', '新北市']]; // 來源用「臺」，本站用「台」
const need = (c, msg) => { if (!c) throw new ParseError(msg); };
const pad = n => String(n).padStart(2, '0');
// 來源的「-」是絕對 0，空白才是缺值。
const count = s => { const t = String(s ?? '').trim().replace(/,/g, ''); return /^[-–]$/.test(t) ? 0 : /^\d+$/.test(t) ? +t : null; };

// ---------- 建照與使照（按區域別及用途別分，月） ----------
const PERMIT_FUNID = { build: 'c0850101', use: 'c0850201' };
export const PERMIT_KINDS = Object.keys(PERMIT_FUNID);
const PERMIT_TITLE = { build: '建造執照統計', use: '使用執照統計' };
const PERMIT_NAME = { build: '建造執照', use: '使用執照' };
export const PERMIT_FIRST = '2006-01';
const rocYm = p => `${+p.slice(0, 4) - 1911}${p.slice(5)}`;
export const PERMIT_URL = (kind, from, to) => `https://statis.moi.gov.tw/micst/webMain.aspx?sys=220&kind=21&type=1&funid=${PERMIT_FUNID[kind]}&cycle=41&outmode=12&utf=1&compmode=0&outkind=3&fldspc=0,36,&codspc0=0,2,3,2,6,1,9,1,12,1,15,18,&ym=${rocYm(from)}&ymt=${rocYm(to)}`;

function csvRow(line) { return [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m => (m[1] ?? m[2] ?? '').trim()); }

// Three blocks per month (件數, 總樓地板面積, 工程造價), each a total row followed by one row per use class.
// Returns Map period → { cases: {city: n}, floor: {city: ㎡} } for 住宿類(H類)/住宅. Every block must add up to its own total.
export function parsePermitCsv(text, kind) {
  const [head, ...lines] = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim()).map(csvRow);
  need(head?.[0] === PERMIT_TITLE[kind], `permit: expected ${PERMIT_TITLE[kind]}, got ${String(head?.[0]).slice(0, 30)}`);
  const col = CITIES.map(([name]) => head.findIndex(h => h.startsWith(name)));
  need(col.every(c => c > 0), 'permit: city columns not found');
  const out = new Map();
  let block = null;
  const close = () => {
    if (!block) return;
    const { period, field, total, sum, home } = block;
    need(home, `permit: ${period} ${field} has no 住宅 row`);
    CITIES.forEach(([, city], i) => need(sum[i] === total[i], `permit: ${period} ${field} ${city} classes ${sum[i]} != total ${total[i]}`));
    if (!out.has(period)) out.set(period, {});
    out.get(period)[field] = Object.fromEntries(CITIES.map(([, city], i) => [city, home[i]]));
    block = null;
  };
  for (const r of lines) {
    const m = r[0].match(/^(\d{2,3})年\s*(\d{1,2})月\s*\/\s*(.+)$/);
    const t = r[0].match(/\/\s*(件數|總樓地板面積|工程造價)/);
    if (t) close();
    if (!m) { if (t) block = null; continue; } // 年度或累計列
    const period = `${+m[1] + 1911}-${pad(m[2])}`, v = col.map(c => count(r[c]));
    if (t) { block = t[1] === '工程造價' ? null : { period, field: t[1] === '件數' ? 'cases' : 'floor', total: v, sum: v.map(() => 0), home: null }; if (block) need(!v.includes(null), `permit: ${period} blank total`); continue; }
    if (!block) continue;
    need(block.period === period && !v.includes(null), `permit: ${period} blank or misplaced row ${m[3].slice(0, 20)}`);
    v.forEach((x, i) => { block.sum[i] += x; });
    if (/\/\s*住宅$/.test(m[3])) block.home = v;
  }
  close();
  need(out.size, 'permit: no monthly rows');
  for (const [p, v] of out) need(v.cases && v.floor, `permit: ${p} incomplete`);
  return out;
}

// One batch per metric and month, carrying both kinds, so 建照 and 使照 of a month are always published together.
export function buildPermitBatches(parsed, { from, to, fetched_at }) {
  const out = [], months = [...parsed.build.keys()].filter(p => parsed.use.has(p) && p >= from && p <= to).sort();
  for (const period of months) for (const [metric, field, what] of [['home_permit_floor', 'floor', '總樓地板面積'], ['home_permit_cases', 'cases', '件數']]) {
    const rows = CITIES.flatMap(([, area]) => PERMIT_KINDS.map(segment => ({ area, segment, value: parsed[segment].get(period)[field][area] })));
    // 不寫入抓取範圍或檔案雜湊：數值沒變時批號相同，重跑不會產生新批次。
    out.push(finalize({ metric, source_id: 'moi-permit', period, source_url: PERMIT_URL('build', period, period), quality: 'official', fetched_at, expect: { areas: 2 },
      raw_summary: `內政部統計處 核發建築物${PERMIT_KINDS.map(k => PERMIT_NAME[k]).join('、')}統計，按區域別及用途別分，住宿類（H類）住宅，${what}`, rows }));
  }
  return out;
}

// ---------- 待售新成屋（內政統計通報，每半年公布兩季） ----------
// Finds "表 N 111 年第 3 季至 112 年第 4 季…待售新成屋宅數" and reads one value per quarter for each city.
// All counties must add up to 全國 in every quarter.
export function parseUnsoldText(text) {
  const t = String(text).normalize('NFKC'), lines = t.split('\n');
  const at = lines.findIndex((l, i) => /^\s*表\s*\d+/.test(l) && /年第\s*\d\s*季至.*待售新成屋宅數/.test(l + (lines[i + 1] || '')));
  need(at >= 0, 'unsold: table not found');
  const m = (lines[at] + lines[at + 1]).match(/(\d{3})\s*年第\s*(\d)\s*季至\s*(\d{3})\s*年第\s*(\d)\s*季/);
  need(m, 'unsold: table range not found');
  const n0 = +m[1] * 4 + +m[2] - 1, n = +m[3] * 4 + +m[4] - 1 - n0 + 1;
  need(n >= 2 && n <= 12, 'unsold: bad range');
  const quarters = Array.from({ length: n }, (_, i) => `${Math.floor((n0 + i) / 4) + 1911}Q${(n0 + i) % 4 + 1}`);
  let country = null; const county = new Map();
  for (const l of lines.slice(at + 2)) {
    if (/資料來源|^\s*表\s*\d/.test(l)) break;
    const r = l.trim().match(/^(全國|[\u4e00-\u9fff]{2}[縣市])\s+(.+)$/); if (!r) continue;
    const v = r[2].split(/\s+/).slice(0, n).map(count);
    need(v.length === n && !v.includes(null), `unsold: ${r[1]} has a bad row`);
    if (r[1] === '全國') country = v; else county.set(r[1], v);
  }
  need(country && county.size === 22, `unsold: ${county.size}/22 counties`);
  quarters.forEach((q, i) => { const s = [...county.values()].reduce((a, v) => a + v[i], 0); need(s === country[i], `unsold: ${q} counties ${s} != 全國 ${country[i]}`); });
  return quarters.map((period, i) => ({ period, values: Object.fromEntries(CITIES.map(([name, city]) => [city, county.get(name)[i]])) }));
}

export function buildUnsoldBatches(items, { source_url, published_at, fetched_at }) {
  return items.map(({ period, values }) => finalize({ metric: 'unsold_new_homes', source_id: 'moi-bulletin', period, source_url, quality: 'official', fetched_at, published_at, expect: { areas: 2 },
    raw_summary: '內政部內政統計通報「待售新成屋」：屋齡 5 年內、仍維持第一次登記且有銷售可能性的住宅', rows: Object.entries(values).map(([area, value]) => ({ area, value })) }));
}

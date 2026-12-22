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

// One row per month and area, three blocks of columns (件數, 總樓地板面積, 工程造價), each a total followed by the use classes.
// Returns Map period → { cases: {city: n}, floor: {city: ㎡} } for 住宿類(H類)/住宅. Classes must add up to the total,
// and twelve months must add up to the year row.
export function parsePermitCsv(text, kind) {
  const [head, ...rows] = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim()).map(csvRow);
  need(head?.[0] === PERMIT_TITLE[kind], `permit: expected ${PERMIT_TITLE[kind]}, got ${String(head?.[0]).slice(0, 30)}`);
  const start = ['件數', '總樓地板面積', '工程造價'].map(t => head.findIndex(h => h.startsWith(t)));
  need(start[0] === 1 && start[1] > start[0] && start[2] > start[1], 'permit: column blocks not found');
  const blocks = [['cases', start[0], start[1]], ['floor', start[1], start[2]]].map(([field, from, to]) => {
    const home = head.findIndex((h, i) => i > from && i < to && /\/\s*住宅$/.test(h));
    need(home > 0, `permit: ${field} has no 住宅 column`); return { field, from, to, home };
  });
  const out = new Map(), year = new Map();
  for (const r of rows) {
    const m = r[0].match(/^(\d{2,3})年\s*(?:(\d{1,2})月)?\s*\/\s*(.+)$/), city = m && CITIES.find(([name]) => name === m[3])?.[1];
    if (!city) continue; // 其他縣市與累計列
    const period = `${+m[1] + 1911}${m[2] ? '-' + pad(m[2]) : ''}`, into = m[2] ? out : year;
    if (!into.has(period)) into.set(period, { cases: {}, floor: {} });
    for (const { field, from, to, home } of blocks) {
      const v = Array.from({ length: to - from }, (_, i) => count(r[from + i]));
      need(!v.includes(null), `permit: ${period} ${city} ${field} has a blank or bad cell`);
      const sum = v.slice(1).reduce((a, b) => a + b, 0);
      need(sum === v[0], `permit: ${period} ${city} ${field} classes ${sum} != total ${v[0]}`);
      into.get(period)[field][city] = v[home - from];
    }
  }
  need(out.size, 'permit: no monthly rows');
  for (const [p, v] of out) for (const { field } of blocks) need(Object.keys(v[field]).length === CITIES.length, `permit: ${p} incomplete`);
  for (const [y, v] of year) {
    const months = [...out].filter(([p]) => p.startsWith(y + '-'));
    if (months.length === 12) for (const { field } of blocks) for (const [, city] of CITIES) {
      const sum = months.reduce((a, [, x]) => a + x[field][city], 0);
      need(sum === v[field][city], `permit: ${y} ${city} ${field} months ${sum} != year ${v[field][city]}`);
    }
  }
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
export const BULLETIN_LIST = page => `https://www.moi.gov.tw/News.aspx?n=9&sms=9009&page=${page}&PageSize=200`;
const FILE = (u, n) => `https://ws.moi.gov.tw/Download.ashx?u=${u}&n=${n}`;
// 已從新聞列表下架、但檔案仍在的通報，供回補歷史。每份含六季，後一份優先。
export const BULLETIN_ARCHIVE = [
  FILE('LzAwMS9VcGxvYWQvNDAwL3JlbGZpbGUvMC8xNDg5Ny9jOGJmZTdjZC05ODViLTQwNWUtYTE3NC0yMTYwMzhkMzM0ZDIucGRm', 'MTEw5bm056ysMzjpgLHlhafmlL/ntbHoqIjpgJrloLFf5L2O5bqm5qGI6YCa5aCxLnBkZg%3D%3D'), // 110 年第 38 週
  FILE('LzAwMS9VcGxvYWQvNDAwL3JlbGZpbGUvMC8xNTg0MS81OWI4MTU4NS02NjViLTQxNTgtYTQ0OC05MDlkMzk4ZTllZDMucGRm', 'MTEx5bm056ysMjjpgLHlhafmlL/ntbHoqIjpgJrloLFf5L2O5bqm55So6Zu7LnBkZg%3D%3D'), // 111 年第 28 週
  FILE('LzAwMS9VcGxvYWQvNDAwL3JlbGZpbGUvMC8xNjIxNC9mMDNmMjVjYi0yODdmLTQ0MzItYmEyMS02ZDUwNzQxZGM0YzUucGRm', 'MTEx5bm056ysNDbpgLHlhafmlL%2FntbHoqIjpgJrloLFf5L2O5bqm5qGILnBkZg%3D%3D'), // 111 年第 46 週
  FILE('LzAwMS9VcGxvYWQvNDAwL3JlbGZpbGUvMC8xNzczNy9jMzE2OTgzZC0zMmVjLTRjOWItODBhMC0xZTU0NTQxOWE3Y2QucGRm', 'MTEy5bm056ysMjnpgLHlhafmlL%2FntbHoqIjpgJrloLFf5L2O5bqm5L2%2F55SoLnBkZg%3D%3D'), // 112 年第 29 週
  FILE('LzAwMS9VcGxvYWQvNDAwL3JlbGZpbGUvMC8yMTIxMy81NDEzMjBjZS1jZmFlLTRlNDYtODlmZC0wYTY2NWVkNjAwYjYucGRm', 'MTEz5bm056ysNTHpgLHlhafmlL%2FntbHoqIjpgJrloLFf5L2O5bqm5L2%2F55SoLnBkZg%3D%3D'), // 113 年第 51 週
  FILE('LzAwMS9VcGxvYWQvNDAwL3JlbGZpbGUvMC8yMjI3NS9jNTAwMmI4YS03MTg5LTQwMDAtOTRmOC00MDY0ZjE2ZjQzZDgucGRm', 'MTE05bm056ysMzHpgLHlhafmlL%2FntbHoqIjpgJrloLFf5L2O5bqm55So6Zu7LnBkZg%3D%3D'), // 114 年第 31 週
];
// Bulletins on the news list whose title mentions 待售新成屋, newest first.
export function parseBulletinList(html) {
  const ids = [...String(html).matchAll(/href="News_Content\.aspx\?n=9&(?:amp;)?s=(\d+)"\s+title="([^"]*統計通報[^"]*待售新成屋[^"]*)"/g)].map(m => +m[1]);
  return [...new Set(ids)].sort((a, b) => b - a).map(s => `https://www.moi.gov.tw/News_Content.aspx?n=9&s=${s}`);
}
export function findBulletinPdf(html) {
  const m = String(html).match(/href="(https:\/\/ws\.moi\.gov\.tw\/Download\.ashx\?[^"]+)"[^>]*title="[^"]*統計通報[^"]*\.pdf"/);
  return m ? m[1].replace(/&amp;/g, '&') : null;
}

// The first full date in a bulletin is its release date.
export function bulletinDate(text) {
  const d = String(text).normalize('NFKC').match(/(\d{3})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  return d ? `${+d[1] + 1911}-${pad(d[2])}-${pad(d[3])}` : null;
}

// Reads the table "N 年第 a 季至 M 年第 b 季…各縣市待售新成屋宅數" (called 新建餘屋(待售)住宅 until 2022 Q2): one value per quarter,
// then the change on the previous quarter. All 22 counties must add up to 全國.
export function parseUnsoldText(text) {
  const t = String(text).normalize('NFKC'), lines = t.split('\n');
  const at = lines.findIndex((l, i) => /^\s*表\s*\d+/.test(l) && /年第\s*\d\s*季至.*(待售新成屋|新建餘屋\(待售\)住宅)宅數/.test(l + (lines[i + 1] || '')));
  need(at >= 0, 'unsold: table not found');
  const m = (lines[at] + lines[at + 1]).match(/(\d{3})\s*年第\s*(\d)\s*季至\s*(\d{3})\s*年第\s*(\d)\s*季/);
  need(m, 'unsold: table range not found');
  const n0 = +m[1] * 4 + +m[2] - 1, n = +m[3] * 4 + +m[4] - n0;
  need(n >= 2 && n <= 12, 'unsold: bad range');
  const quarters = Array.from({ length: n }, (_, i) => `${Math.floor((n0 + i) / 4) + 1911}Q${(n0 + i) % 4 + 1}`), area = new Map();
  for (const l of lines.slice(at + 2)) {
    if (/資料來源|^\s*表\s*\d/.test(l)) break;
    const r = l.trim().match(/^(全\s*國|[\u4e00-\u9fff]{2}[縣市])\s+(.+)$/); if (!r) continue;
    const c = r[2].split(/\s+/), v = c.slice(0, n).map(count), d = Number((c[n] || '').replace(/,/g, '').replace(/^[-–]$/, '0'));
    need(v.length === n && !v.includes(null), `unsold: ${r[1]} has a bad row`);
    need(v[n - 1] - v[n - 2] === d, `unsold: ${r[1]} change ${v[n - 1] - v[n - 2]} != ${c[n]}`);
    area.set(r[1].replace(/\s/g, ''), v);
  }
  const country = area.get('全國'); area.delete('全國');
  need(country && area.size === 22, `unsold: ${area.size}/22 counties`);
  quarters.forEach((q, i) => { const s = [...area.values()].reduce((a, v) => a + v[i], 0); need(s === country[i], `unsold: ${q} counties ${s} != 全國 ${country[i]}`); });
  return { published_at: bulletinDate(t), items: quarters.map((period, i) => ({ period, values: Object.fromEntries(CITIES.map(([name, city]) => [city, area.get(name)[i]])) })) };
}

// docs: oldest first; a later bulletin replaces the quarters it repeats, because it carries the ministry's revisions.
export function buildUnsoldBatches(docs, { fetched_at }) {
  const latest = new Map();
  for (const { items, ...doc } of docs) for (const it of items) latest.set(it.period, { ...it, ...doc });
  return [...latest.values()].sort((a, b) => a.period < b.period ? -1 : 1).map(({ period, values, source_url, published_at, raw_sha256 }) => finalize({ metric: 'unsold_new_homes', source_id: 'moi-bulletin', period, source_url, quality: 'official', fetched_at, published_at, raw_sha256, expect: { areas: 2 },
    raw_summary: '內政部內政統計通報「待售新成屋」（2022 年第 2 季以前稱「新建餘屋（待售）住宅」）：屋齡 5 年內、仍維持第一次登記且有銷售可能性的住宅', rows: Object.entries(values).map(([area, value]) => ({ area, value })) }));
}

// ---------- 低度使用（用電）住宅 ----------
// Half-yearly table in the same bulletins: 房屋稅籍住宅類數量, 低度使用宅數 and 比率 for three half-years.
// 2020H1 and 2019 were published only once, in September 2021; the next bulletin revised 2020H2 (臺北市 67,669 -> 62,671)
// without them, so they are not comparable with what follows and are left out.
export const LOW_USE_FIRST = '2020H2';
export const nextHalf = p => p.endsWith('H1') ? p.slice(0, 5) + '2' : `${+p.slice(0, 4) + 1}H1`;
export const halfOf = ym => `${ym.slice(0, 4)}H${+ym.slice(5, 7) > 6 ? 2 : 1}`;
export function parseLowUseText(text) {
  const t = String(text).normalize('NFKC'), lines = t.split('\n');
  const at = lines.findIndex(l => /^\s*表\s*\d+.*全國低度使用\s*\(用電\)\s*住宅宅數、比率/.test(l));
  need(at >= 0, 'low use: table not found');
  const first = lines.findIndex((l, i) => i > at && /^\s*全\s*國\s/.test(l));
  need(first > 0, 'low use: 全國 not found');
  // The 2021 bulletin names the billing months instead: 5、6 月 is the first half, 11、12 月 the second.
  const head = lines.slice(at + 1, first).join('\n').matchAll(/(\d{3})\s*年\s*(上半年|下半年|5、6\s*月|11、12\s*月)/g);
  const halves = [...head].map(m => `${+m[1] + 1911}H${/^(上|5)/.test(m[2]) ? 1 : 2}`), area = new Map();
  need(halves.length === 3 && new Set(halves).size === 3, `low use: ${halves.length}/3 half-years`);
  for (const l of lines.slice(first)) {
    if (/資料來源|^\s*表\s*\d/.test(l)) break;
    const r = l.trim().match(/^(全\s*國|[\u4e00-\u9fff]{2}[縣市])\s+(.+)$/); if (!r) continue;
    const c = r[2].split(/\s+/); need(c.length === 9, `low use: ${r[1]} has ${c.length}/9 columns`);
    area.set(r[1].replace(/\s/g, ''), halves.map((h, i) => {
      const all = count(c[i * 3]), low = count(c[i * 3 + 1]), pct = c[i * 3 + 2], d = (pct.split('.')[1] || '').length;
      need(all > 0 && low != null && low <= all && /^\d+(\.\d+)?$/.test(pct), `low use: ${r[1]} ${h} has a bad cell`);
      // One-decimal tables were rounded from two decimals (新竹縣 2023H2: 8.446 -> 8.45 -> 8.5).
      need(Math.abs(low / all * 100 - +pct) <= .5 / 10 ** d + (d < 2 ? .005 : 0) + 1e-9, `low use: ${r[1]} ${h} ${low}/${all} != ${pct}%`);
      return { low, all };
    }));
  }
  const country = area.get('全國'); area.delete('全國');
  need(country && area.size === 22, `low use: ${area.size}/22 counties`);
  halves.forEach((h, i) => { for (const k of ['low', 'all']) { const s = [...area.values()].reduce((a, v) => a + v[i][k], 0); need(s === country[i][k], `low use: ${h} counties ${s} != 全國 ${country[i][k]}`); } });
  return { items: halves.map((period, i) => ({ period, values: Object.fromEntries(CITIES.map(([name, city]) => [city, area.get(name)[i]])) })) };
}

// Same rule as the unsold homes: docs oldest first, the latest bulletin wins.
export function buildLowUseBatches(docs, { fetched_at }) {
  const latest = new Map();
  for (const { items, ...doc } of docs) for (const it of items) if (it.period >= LOW_USE_FIRST) latest.set(it.period, { ...it, ...doc });
  return [...latest.values()].sort((a, b) => a.period < b.period ? -1 : 1).map(({ period, values, source_url, published_at, raw_sha256 }) => finalize({ metric: 'low_use_homes', source_id: 'moi-bulletin', period, source_url, quality: 'official', fetched_at, published_at, raw_sha256, expect: { areas: 2 },
    raw_summary: '內政部內政統計通報「低度使用（用電）住宅」：房屋稅籍住宅中，平均每月用電 60 度以下的宅數（low）與房屋稅籍住宅總數（all）', rows: Object.entries(values).flatMap(([area, v]) => ['low', 'all'].map(segment => ({ area, segment, value: v[segment] }))) }));
}

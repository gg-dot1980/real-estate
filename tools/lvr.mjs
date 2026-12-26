// 內政部實價登錄批次檔（plvr.land.moi.gov.tw）→ 雙北 41 區住宅成交件數、單價與總價。
// Pure functions (text in, batches out). Downloading and unzipping live in fetch-sources.mjs.
import { NTPC_DISTRICTS, TAIPEI_DISTRICTS, RENT_SEGMENTS, HOME_FROM, homeSegments, HOME_TYPES, TYPE_SEGMENTS, SIZE_BANDS, SIZE_SEGMENTS, AGE_BANDS, HOME_AGE_SEGMENTS } from '../src/registry.js';
import { addMonths, finalize, ParseError } from './sources.mjs';

export const LVR_BASE = 'https://plvr.land.moi.gov.tw/';
export const LVR_LIST = LVR_BASE + 'DownloadHistory_ajax_list';
export const LVR_SEASON = s => `${LVR_BASE}DownloadSeason?season=${s}&type=zip&fileName=lvr_landcsv.zip`;
// 2012 年 8 月 1 日起的登記案件才須申報。
export const LVR_FIRST = HOME_FROM.existing;
export const LVR_HISTORY = d => `${LVR_BASE}DownloadHistory?type=history&fileName=${d}`;
export const LVR_CURRENT = LVR_BASE + 'Download?type=zip&fileName=lvr_landcsv.zip';
// a = 臺北市, f = 新北市; _a = 買賣, _b = 預售屋.
export const LVR_FILES = ['a_lvr_land_a.csv', 'a_lvr_land_b.csv', 'f_lvr_land_a.csv', 'f_lvr_land_b.csv'];
// _c = 租賃. Same packages, but selected by contract date, one month behind the sales.
export const LVR_RENT_FILES = ['a_lvr_land_c.csv', 'f_lvr_land_c.csv'];
export const CITY = { a: ['台北市', TAIPEI_DISTRICTS], f: ['新北市', NTPC_DISTRICTS] };

export const PING = 3.305785;       // 平方公尺 / 坪
export const NEW_MAX_AGE = 2; // 新成屋：交易日距建築完成日不滿 2 年
const MIN_AREA = 10;         // 平方公尺；更小的是零碎持分（2015 年 9 月中正區有上百筆 0.02 平方公尺的），不是一間房子
const SANE = [5, 500];       // 萬元/坪；範圍外視為登錄錯誤，不進單價
// 不代表市場行情的交易，件數與價格都不計。
export const SPECIAL = /特殊關係|二親等|債權債務|債務抵償|急買急賣|標讓售|協議價購|地清|標售|合建案|瑕疵|凶宅|民情風俗|地上權|持分買賣/;
const HOME_TYPE = /^(住宅大樓|華廈|公寓|透天厝|套房)/;
const TYPES = { 住宅大樓: 'tower', 華廈: 'mid', 公寓: 'walkup', 透天厝: 'house', 套房: 'studio' };
const HANDOVER = /預售屋、或土地及建物分件登記/;

const need = (c, msg) => { if (!c) throw new ParseError('lvr: ' + msg); };
const pad = n => String(n).padStart(2, '0');

// Registration range covered by a package, from build_time.xml. Used to prove there is no gap between packages.
export function parseLvrRange(xml) {
  const m = String(xml).match(/登記日期\s*自?\s*(\d+)年(\d+)月(\d+)日?\s*至\s*(\d+)年(\d+)月(\d+)日之買賣/);
  need(m, 'registration range not found');
  const iso = i => `${+m[i] + 1911}-${pad(m[i + 1])}-${pad(m[i + 2])}`;
  return { from: iso(1), to: iso(4) };
}
export const parseLvrHistory = html => [...new Set([...String(html).matchAll(/downloadLast\('(\d{8})'\)/g)].map(m => m[1]))].sort();
export function assertContiguous(ranges) {
  const r = [...ranges].sort((a, b) => a.from < b.from ? -1 : 1);
  for (let i = 1; i < r.length; i++) {
    need(r[i].from === dayAfter(r[i - 1].to), `packages not contiguous: ${r[i - 1].to} → ${r[i].from}`);
  }
  return { from: r[0].from, to: r.at(-1).to };
}
// 民國年加季別。季檔的登記截止日改過兩次：106S3 以前到 1、4、7、10 月底，109S2 以前到 2、5、8、11 月 10 日，之後到 3、6、9、12 月 10 日。
function seasonEnd(y, s) {
  const n = (y - 1911) * 10 + s;
  if (n >= 1093) return `${y}-${pad(s * 3)}-10`;
  if (n >= 1064) return `${y}-${pad(s * 3 - 1)}-10`;
  return `${y}-${pad(s * 3 - 2)}-${s === 2 ? 30 : 31}`;
}
const dayAfter = d => new Date(Date.parse(d) + 86400e3).toISOString().slice(0, 10);
export function seasonsBetween(fromDate, toDate) {
  const out = [];
  for (let y = +fromDate.slice(0, 4) - 1; y <= +toDate.slice(0, 4) + 1; y++) for (let s = 1; s <= 4; s++) {
    const end = seasonEnd(y, s), start = dayAfter(s === 1 ? seasonEnd(y - 1, 4) : seasonEnd(y, s - 1));
    if (end >= fromDate && start <= toDate) out.push({ season: `${y - 1911}S${s}`, from: start, to: end });
  }
  return out;
}
// 買賣要登記後才公布。登記截止月往前 4 個月，歷年約 95% 的件數已到齊；更近的月份不發布。
export const lastLvrPeriod = registeredTo => addMonths(registeredTo.slice(0, 7), -4);

export function day(s) { // 民國 YYYMMDD
  const m = /^(\d{2,3})(\d{2})(\d{2})$/.exec(s || ''); if (!m) return null;
  const mm = Math.min(Math.max(+m[2], 1), 12), dd = Math.min(Math.max(+m[3], 1), 28);
  return { ym: `${+m[1] + 1911}-${pad(mm)}`, t: Date.UTC(+m[1] + 1911, mm - 1, dd) };
}
export const isHome = d => HOME_TYPE.test(d['建物型態']) && (/住/.test(d['主要用途']) || (/^(見其他登記事項|見使用執照)$/.test(d['主要用途']) && +d['建物現況格局-房'] > 0));

// 單戶大樓、華廈、公寓的格局與車位，給 layouts.mjs 用。沒填格局時房、衛都是 0。common 是公設比（預售檔沒有主建物面積，是 null）。
function layoutOf(d, area, carArea, carPrice) {
  const one = /建物1車位(\d+)/.exec(d['交易筆棟數']); if (!one || d['建物型態'].startsWith('透天厝')) return null;
  const cars = +one[1], own = +d['主建物面積'] + +(d['附屬建物面積'] || 0) + +(d['陽台面積'] || 0), share = 1 - own / (area - carArea);
  return { rooms: +d['建物現況格局-房'] || 0, baths: +d['建物現況格局-衛'] || 0, cars, ping: (cars === 0 || carArea > 0) && area > carArea ? (area - carArea) / PING : null,
    carPing: carArea / PING, carPrice: carPrice / 1e4, carType: d['車位類別'] || '', project: (d['建案名稱'] || '').trim(), common: +d['主建物面積'] > 0 && (cars === 0 || carArea > 0) && share > 0 && share < .7 ? share : null };
}

// One CSV → [{ id, pub, city, area, ym, segment, unit, total }]. Unit price is null when the parking space cannot be separated.
// layout: also read rooms, parking and project (home), only needed for the last twelve months.
// cities：檔名代號對應的 [縣市, 行政區]。九縣市的檔由 deals.mjs 讀。
export function parseLvrCsv(text, file, pub = '', { layout = false, cities = CITY } = {}) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean); // the files never quote fields
  // 2019 年以前的買賣檔把這一欄寫成「車位移轉總面積(平方公尺)」。
  const head = lines[0].split(',').map(h => h.replace('(平方公尺)', '平方公尺')), presale = file.endsWith('_b.csv'), [city, districts] = cities[file[0]], out = [];
  for (const h of ['鄉鎮市區', '交易標的', '交易年月日', '建物型態', '主要用途', '建築完成年月', '建物移轉總面積平方公尺', '總價元', '車位移轉總面積平方公尺', '車位總價元', '備註', '編號'])
    need(head.includes(h), `${file} lacks column ${h}`);
  if (layout) for (const h of ['交易筆棟數', '建物現況格局-房', '建物現況格局-衛', ...(presale ? ['建案名稱', '車位類別'] : ['主建物面積'])]) need(head.includes(h), `${file} lacks column ${h}`);
  for (const line of lines.slice(2)) {
    const v = line.split(','), d = Object.fromEntries(head.map((h, i) => [h, v[i] ?? '']));
    if (!d['交易標的'].startsWith('房地') || !isHome(d) || SPECIAL.test(d['備註']) || (presale && /解約/.test(d['解約情形'] || ''))) continue;
    if (+d['建物移轉總面積平方公尺'] < MIN_AREA) continue;
    need(districts.includes(d['鄉鎮市區']), `${file} unknown district ${d['鄉鎮市區']}`);
    const sold = day(d['交易年月日']); if (!sold) continue;
    let segment = 'presale', age = null;
    if (!presale) {
      const built = day(d['建築完成年月']);
      // 預售屋交屋：價格是當年簽約價，且已計入預售屋，不重複算。
      if (HANDOVER.test(d['備註']) || (built && sold.t < built.t)) continue;
      // 沒有完工日的多為早年公寓與透天，歸中古屋。
      segment = built && sold.t - built.t < NEW_MAX_AGE * 365.25 * 86400e3 ? 'new' : 'existing';
      if (built) age = (sold.t - built.t) / (365.25 * 86400e3);
    }
    const single = /建物1車位/.test(d['交易筆棟數']), price = +d['總價元'], pa = +d['車位移轉總面積平方公尺'], pp = +d['車位總價元'], area = +d['建物移轉總面積平方公尺'];
    const split = !d['交易標的'].includes('車位') || (pa > 0 && pp > 0);
    const u = single && split && area > pa ? (price - pp) / 1e4 / ((area - pa) / PING) : null;
    out.push({ id: d['編號'], pub, city, area: d['鄉鎮市區'], ym: sold.ym, segment, unit: u >= SANE[0] && u <= SANE[1] ? u : null, total: single && price > 0 ? price / 1e4 : null,
      type: TYPES[HOME_TYPE.exec(d['建物型態'])[0]], size: single && split && area > pa ? (area - pa) / PING : null, age, ...(layout ? { home: layoutOf(d, area, pa, pp) } : {}) });
  }
  return out;
}

export function median(a) {
  const s = [...a].sort((x, y) => x - y), n = s.length;
  return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : null;
}
const round = (v, d) => +v.toFixed(d);

// Deals → four batches per month. Areas without a priced deal get no price row (never zero); counts of 0 are real zeros.
export function buildLvrBatches(deals, { from, to, fetched_at }) {
  // The same 編號 can be republished with corrected fields: the newest package (`pub`) wins.
  const byId = new Map(), cell = new Map(), out = [];
  for (const d of deals) if (!byId.has(d.id) || (byId.get(d.id).pub || '') < (d.pub || '')) byId.set(d.id, d);
  for (const d of byId.values()) {
    if (d.ym < from || d.ym > to) continue;
    for (const a of [d.area, d.city]) {
      const k = d.ym + '|' + a + '|' + d.segment;
      if (!cell.has(k)) cell.set(k, { n: 0, unit: [], total: [] });
      const c = cell.get(k); c.n++;
      if (d.unit != null) c.unit.push(d.unit);
      if (d.total != null) c.total.push(d.total);
    }
  }
  const districts = [...TAIPEI_DISTRICTS, ...NTPC_DISTRICTS], cities = [CITY.a[0], CITY.f[0]];
  for (let ym = from; ym <= to; ym = addMonths(ym, 1)) {
    const segments = homeSegments(ym); // 早年分不清或申報不全的類別不列
    const at = (a, s) => cell.get(ym + '|' + a + '|' + s);
    // 不寫入來源批次日期：數值沒變時批號相同，重跑不會產生新批次。
    const common = { source_id: 'moi-lvr', period: ym, source_url: LVR_BASE, quality: 'official', fetched_at };
    const note = `內政部實價登錄批次檔，${ym} 交易的一般住宅`;
    const rows = (areas, f) => areas.flatMap(area => segments.map(segment => { const c = at(area, segment), r = f(c); return r && { area, segment, ...r }; })).filter(Boolean);
    const total = cities.reduce((s, c) => s + segments.reduce((t, g) => t + (at(c, g)?.n || 0), 0), 0);
    const mk = (metric, r, extra, what) => { if (r.length) out.push(finalize({ ...common, metric, raw_summary: `${note}；${what}`, ...extra, rows: r })); };
    mk('home_sales', rows(districts, c => ({ value: c?.n || 0 })), { expect: { areas: districts.length, total } }, `雙北 ${total} 件`);
    const all = [...districts, ...cities];
    mk('home_unit_price', rows(all, c => c?.unit.length && { value: round(median(c.unit), 2), sample: c.unit.length }), {}, '單價中位數，已拆車位');
    mk('home_unit_price_mean', rows(all, c => c?.unit.length && { value: round(c.unit.reduce((a, b) => a + b, 0) / c.unit.length, 2), sample: c.unit.length }), {}, '單價平均數，已拆車位');
    mk('home_total_price', rows(all, c => c?.total.length && { value: round(median(c.total), 1), sample: c.total.length }), {}, '總價中位數，含車位');
  }
  return out;
}

// ---------- 房型、坪數、屋齡 ----------
export const TYPE_FIRST = '2021Q2'; // 近 4 季都在 2020 年 7 月之後；那個月起「套房」併入大樓、華廈等，之前的分類不同
const SIZE_FROM = [0, 15, 25, 35, 50], MAX_ROWS = 200; // 一批的列數上限，避免單次請求寫入過多
export const windowStart = q => addMonths(quarterStart(q), -9); // 近 4 季的第一個月
const sizeBand = v => SIZE_BANDS[SIZE_FROM.filter(x => v >= x).length - 1];
const ageBand = v => AGE_BANDS[Math.min(5, Math.floor(v / 10))];

// Existing homes → batches per quarter; each covers the four quarters that end there. Counts include every deal, prices only those with a unit price.
// Deals without a completion date are left out of the age bands.
export function buildTypeBatches(deals, { from, to, fetched_at }) {
  const districts = [...TAIPEI_DISTRICTS, ...NTPC_DISTRICTS], all = [...districts, CITY.a[0], CITY.f[0]], out = [];
  const homes = newest(deals).filter(d => d.segment === 'existing');
  for (let q = from; q <= to; q = nextQuarter(q)) {
    const start = windowStart(q), end = addMonths(quarterStart(q), 2), count = new Map(), price = new Map(); let seen = 0, other = 0;
    const add = (area, seg, v) => { const k = area + '|' + seg; if (!price.has(k)) price.set(k, []); price.get(k).push(v); };
    for (const d of homes) {
      if (d.ym < start || d.ym > end) continue;
      seen++; if (!HOME_TYPES.includes(d.type)) { other++; continue; } // 2020 年 7 月後仍寫「套房」的極少數舊格式
      count.set(d.area + '|' + d.type, (count.get(d.area + '|' + d.type) || 0) + 1);
      if (d.unit == null) continue;
      const lift = d.type === 'tower' || d.type === 'mid', groups = ['all', ...(lift ? ['lift'] : d.type === 'walkup' ? ['walkup'] : [])];
      const segs = [...new Set([...groups, d.type]), ...groups.map(g => g + '-' + sizeBand(d.size)), ...(d.age == null ? [] : groups.map(g => g + '-' + ageBand(d.age)))];
      for (const area of [d.area, d.city]) for (const s of segs) add(area, s, d.unit);
    }
    need(other <= seen / 100, `${q}: ${other} of ${seen} deals have no comparable type`);
    const common = { source_id: 'moi-lvr', period: q, source_url: LVR_BASE, quality: 'official', fetched_at };
    const note = `內政部實價登錄批次檔，${start} 至 ${end} 交易的中古屋（近 4 季）`;
    const counts = districts.flatMap(area => HOME_TYPES.map(segment => ({ area, segment, value: count.get(area + '|' + segment) || 0 }))), total = [...count.values()].reduce((a, b) => a + b, 0);
    out.push(finalize({ ...common, metric: 'home_type_sales', raw_summary: `${note}；雙北 ${total} 件`, expect: { areas: districts.length, total }, rows: counts }));
    for (const [metric, segments, what] of [['home_type_price', TYPE_SEGMENTS, '房型'], ['home_size_price', SIZE_SEGMENTS, '坪數'], ['home_age_price', HOME_AGE_SEGMENTS, '屋齡']])
      for (let i = 0, n = Math.floor(MAX_ROWS / segments.length); i < all.length; i += n) {
        const rows = all.slice(i, i + n).flatMap(area => segments.map(segment => { const v = price.get(area + '|' + segment); return v && { area, segment, value: round(median(v), 2), sample: v.length }; })).filter(Boolean);
        if (rows.length) out.push(finalize({ ...common, metric, raw_summary: `${note}；依${what}的單價中位數，已拆車位`, rows }));
      }
  }
  return out;
}

// ---------- 租賃 ----------
export const RENT_FIRST = '2023Q4';  // 出租型態、租賃住宅服務兩欄從 2023 年 8 月中的契約起才有，之前分不出整戶與社會住宅
const RENT_SANE = [200, 6000];       // 元/坪/月；範圍外視為登錄錯誤
export const YIELD_MIN = 10;         // 租金與房價都要滿 10 件才算投報率
// 近 4 季合計。社會住宅的登錄租金是簽約全額（未扣政府補助），第 4 期計畫的上限是市價 9 折（代管）、8 折（包租），除回去就近似市價。
export const RENT4_FIRST = '2024Q3', SOCIAL_MIN = 30;
const SOCIAL_RATE = { 社會住宅代管: .9, 社會住宅包租轉租: .8 };
const MIX_AGES = [10, 20, 30, 40], MIX_SIZES = [15, 25, 35]; // 房型、屋齡、坪數分組；沒有完工日的多為老屋，歸 40 年以上
const PART_AREA = /未計入共有|部分範圍/; // 面積不是整戶權狀面積，單價會偏高

export function parseRentRange(xml) {
  const m = String(xml).match(/(?:訂約|申報)日期\s*自?\s*(\d+)年(\d+)月(\d+)日?\s*至\s*(\d+)年(\d+)月(\d+)日之租賃/);
  need(m, 'rent contract range not found');
  const iso = i => `${+m[i] + 1911}-${pad(m[i + 1])}-${pad(m[i + 2])}`;
  return { from: iso(1), to: iso(4) };
}
export const quarterOf = ym => `${ym.slice(0, 4)}Q${Math.ceil(+ym.slice(5, 7) / 3)}`;
const quarterStart = q => `${q.slice(0, 4)}-${pad(+q.slice(5) * 3 - 2)}`;
export const nextQuarter = q => quarterOf(addMonths(quarterStart(q), 3));
// Last quarter that ends on or before `month`.
export const lastFullQuarter = month => quarterOf(addMonths(month, 1 - 3));

// Whole-home residential leases → [{ id, pub, city, area, q, segment, unit, total }]. Null when the file predates the lease-type columns.
export function parseRentCsv(text, file, pub = '', cities = CITY) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  const head = lines[0].split(','), [city, districts] = cities[file[0]], out = [];
  if (!head.includes('出租型態')) return null;
  for (const h of ['鄉鎮市區', '交易標的', '租賃年月日', '租賃筆棟數', '建物型態', '主要用途', '建物總面積平方公尺', '建物現況格局-房', '建築完成年月', '總額元', '備註', '編號', '租賃住宅服務'])
    need(head.includes(h), `${file} lacks column ${h}`);
  for (const line of lines.slice(2)) {
    const v = line.split(','), d = Object.fromEntries(head.map((h, i) => [h, v[i] ?? '']));
    if (!/^(租賃房屋|建物|房地)/.test(d['交易標的']) || d['出租型態'] !== '整棟(戶)出租' || !isHome(d) || SPECIAL.test(d['備註'])) continue;
    need(districts.includes(d['鄉鎮市區']), `${file} unknown district ${d['鄉鎮市區']}`);
    const signed = day(d['租賃年月日']); if (!signed) continue;
    const svc = d['租賃住宅服務'], segment = /^社會住宅/.test(svc) || /社會住宅包租代管/.test(d['備註']) ? 'social' : /^一般(包租|轉租)/.test(svc) ? 'sublet' : 'market';
    const single = /建物1車位/.test(d['租賃筆棟數']), whole = single && !PART_AREA.test(d['備註']), rent = +d['總額元'], area = +d['建物總面積平方公尺'];
    // 含車位的租約幾乎都沒有把車位租金分開，和房價一樣不進單價。
    const built = day(d['建築完成年月']), age = built && signed.t >= built.t ? (signed.t - built.t) / (365.25 * 86400e3) : null;
    const u = whole && !d['交易標的'].includes('車位') && !/車位[1-9]/.test(d['租賃筆棟數']) && area > 0 ? rent / (area / PING) : null;
    out.push({ id: d['編號'], pub, city, area: d['鄉鎮市區'], q: quarterOf(signed.ym), segment, unit: u >= RENT_SANE[0] && u <= RENT_SANE[1] ? u : null, total: whole && rent >= 1000 ? rent : null,
      rate: SOCIAL_RATE[svc] ?? null, mix: [TYPES[HOME_TYPE.exec(d['建物型態'])[0]], MIX_AGES.filter(x => (age ?? 40) >= x).length, MIX_SIZES.filter(x => area / PING >= x).length].join('-') });
  }
  return out;
}

export const newest = list => { const m = new Map(); for (const d of list) if (!m.has(d.id) || (m.get(d.id).pub || '') < (d.pub || '')) m.set(d.id, d); return [...m.values()]; };
// Leases and sales → batches per quarter. Rents cover from..to; the yield stops at yieldTo, the last quarter whose sales are registered.
export function buildRentBatches(leases, deals, { from, to, yieldTo, fetched_at }) {
  const rentAt = new Map(), priceAt = new Map(), out = [], push = (m, k, f) => { if (!m.has(k)) m.set(k, { n: {}, unit: [], total: [] }); f(m.get(k)); };
  for (const d of newest(leases)) for (const a of [d.area, d.city]) push(rentAt, d.q + '|' + a, c => {
    c.n[d.segment] = (c.n[d.segment] || 0) + 1;
    if (d.segment !== 'market') return;
    if (d.unit != null) c.unit.push(d.unit);
    if (d.total != null) c.total.push(d.total);
  });
  for (const d of newest(deals)) if (d.segment === 'existing' && d.unit != null) for (const a of [d.area, d.city]) push(priceAt, quarterOf(d.ym) + '|' + a, c => c.unit.push(d.unit));
  const districts = [...TAIPEI_DISTRICTS, ...NTPC_DISTRICTS], all = [...districts, CITY.a[0], CITY.f[0]];
  for (let q = from; q <= to; q = nextQuarter(q)) {
    const at = a => rentAt.get(q + '|' + a), pr = a => priceAt.get(q + '|' + a)?.unit || [];
    const common = { source_id: 'moi-lvr', period: q, source_url: LVR_BASE, quality: 'official', fetched_at };
    const note = `內政部實價登錄批次檔，${q} 訂約的整戶住宅租賃`;
    const mk = (metric, rows, what, extra = {}) => { if (rows.length) out.push(finalize({ ...common, metric, raw_summary: `${note}；${what}`, ...extra, rows })); };
    const counts = districts.flatMap(area => RENT_SEGMENTS.map(segment => ({ area, segment, value: at(area)?.n[segment] || 0 })));
    const total = [CITY.a[0], CITY.f[0]].reduce((s, c) => s + RENT_SEGMENTS.reduce((t, g) => t + (at(c)?.n[g] || 0), 0), 0);
    mk('home_rentals', counts, `雙北 ${total} 件，含社會住宅與包租轉租`, { expect: { areas: districts.length, total } });
    const med = (get, d) => all.map(area => { const v = get(area); return v?.length && { area, segment: 'all', value: round(median(v), d), sample: v.length }; }).filter(Boolean);
    mk('home_rent_unit', med(a => at(a)?.unit, 0), '一般市場租金單價中位數（元/坪/月），不含附車位的租約');
    mk('home_rent_total', med(a => at(a)?.total, 0), '一般市場月租金中位數，含附車位的租約');
    if (q > yieldTo) continue;
    const ok = all.map(area => ({ area, rent: at(area)?.unit || [], price: pr(area) })).filter(x => x.rent.length >= YIELD_MIN && x.price.length >= YIELD_MIN);
    mk('home_rent_yield', ok.map(x => ({ area: x.area, segment: 'all', value: round(median(x.rent) * 12 / 1e4 / median(x.price) * 100, 2), sample: Math.min(x.rent.length, x.price.length) })), '毛投報率＝租金單價中位數×12÷同季中古屋單價中位數');
    mk('home_rent_yield_price', ok.map(x => ({ area: x.area, segment: 'all', value: round(median(x.price), 2), sample: x.price.length })), '計算投報率所用的同季中古屋單價中位數');
  }
  return out;
}

// Social rents ÷ their discount, reweighted so that type, age and size match the area's own market leases. Null when either side is too small.
export function socialEstimate(market, social) {
  if (market.length < YIELD_MIN || social.length < SOCIAL_MIN) return null;
  const share = l => { const m = new Map(); for (const d of l) m.set(d.mix, (m.get(d.mix) || 0) + 1 / l.length); return m; };
  const want = share(market), have = share(social), v = social.map(d => [d.unit / d.rate, (want.get(d.mix) || 0) / have.get(d.mix)]).filter(x => x[1] > 0).sort((a, b) => a[0] - b[0]);
  const half = v.reduce((s, x) => s + x[1], 0) / 2; let sum = 0;
  for (const [value, w] of v) if ((sum += w) >= half - 1e-9) return value;
  return null; // no social home resembles a market one
}

// Leases and sales → batches per quarter; each covers the four quarters that end there.
export function buildRent4Batches(leases, deals, { from, to, yieldTo, fetched_at }) {
  const out = [], all = [...TAIPEI_DISTRICTS, ...NTPC_DISTRICTS, CITY.a[0], CITY.f[0]], homes = newest(leases), sold = newest(deals).filter(d => d.segment === 'existing' && d.unit != null);
  const group = l => { const m = new Map(all.map(a => [a, []])); for (const d of l) for (const a of [d.area, d.city]) m.get(a).push(d); return m; };
  for (let q = from; q <= to; q = nextQuarter(q)) {
    const start = windowStart(q), end = addMonths(quarterStart(q), 2), first = quarterOf(start), within = homes.filter(d => d.q >= first && d.q <= q);
    const market = group(within.filter(d => d.segment === 'market')), social = group(within.filter(d => d.segment === 'social' && d.unit != null && d.rate)), units = a => market.get(a).filter(d => d.unit != null);
    const common = { source_id: 'moi-lvr', period: q, source_url: LVR_BASE, quality: 'official', fetched_at };
    const mk = (metric, rows, what) => { rows = rows.filter(Boolean); if (rows.length) out.push(finalize({ ...common, metric, raw_summary: `內政部實價登錄批次檔，${start} 至 ${end} 訂約的整戶住宅租賃（近 4 季）；${what}`, rows })); };
    const row = (area, v, d, sample = v.length) => v.length ? { area, segment: 'all', value: round(median(v), d), sample } : null;
    mk('home_rent4_unit', all.map(a => row(a, units(a).map(d => d.unit), 0)), '一般市場租金單價中位數（元/坪/月），不含附車位的租約');
    mk('home_rent4_total', all.map(a => row(a, market.get(a).filter(d => d.total != null).map(d => d.total), 0)), '一般市場月租金中位數，含附車位的租約');
    mk('home_rent4_social', NTPC_DISTRICTS.map(area => { const v = socialEstimate(units(area), social.get(area)); return v && { area, segment: 'all', value: round(v, 0), sample: social.get(area).length }; }), '估算值：社會住宅租金除以 0.9（代管）或 0.8（包租轉租），再依一般租約的房型、屋齡、坪數加權');
    if (q > yieldTo) continue;
    const price = group(sold.filter(d => d.ym >= start && d.ym <= end));
    const ok = all.map(area => ({ area, rent: units(area).map(d => d.unit), price: price.get(area).map(d => d.unit) })).filter(x => x.rent.length >= YIELD_MIN && x.price.length >= YIELD_MIN);
    mk('home_rent4_yield', ok.map(x => ({ area: x.area, segment: 'all', value: round(median(x.rent) * 12 / 1e4 / median(x.price) * 100, 2), sample: Math.min(x.rent.length, x.price.length) })), '毛投報率＝租金單價中位數×12÷同期中古屋單價中位數');
    mk('home_rent4_yield_price', ok.map(x => row(x.area, x.price, 2)), '計算投報率所用的同期中古屋單價中位數');
  }
  return out;
}

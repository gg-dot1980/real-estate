// 內政部實價登錄批次檔（plvr.land.moi.gov.tw）→ 雙北 41 區住宅成交件數、單價與總價。
// Pure functions (text in, batches out). Downloading and unzipping live in fetch-sources.mjs.
import { NTPC_DISTRICTS, TAIPEI_DISTRICTS, HOME_SEGMENTS } from '../src/registry.js';
import { addMonths, finalize, ParseError } from './sources.mjs';

export const LVR_BASE = 'https://plvr.land.moi.gov.tw/';
export const LVR_LIST = LVR_BASE + 'DownloadHistory_ajax_list';
export const LVR_SEASON = s => `${LVR_BASE}DownloadSeason?season=${s}&type=zip&fileName=lvr_landcsv.zip`;
export const LVR_HISTORY = d => `${LVR_BASE}DownloadHistory?type=history&fileName=${d}`;
export const LVR_CURRENT = LVR_BASE + 'Download?type=zip&fileName=lvr_landcsv.zip';
// a = 臺北市, f = 新北市; _a = 買賣, _b = 預售屋.
export const LVR_FILES = ['a_lvr_land_a.csv', 'a_lvr_land_b.csv', 'f_lvr_land_a.csv', 'f_lvr_land_b.csv'];
const CITY = { a: ['台北市', TAIPEI_DISTRICTS], f: ['新北市', NTPC_DISTRICTS] };

const PING = 3.305785;       // 平方公尺 / 坪
export const NEW_MAX_AGE = 2; // 新成屋：交易日距建築完成日不滿 2 年
const SANE = [5, 500];       // 萬元/坪；範圍外視為登錄錯誤，不進單價
// 不代表市場行情的交易，件數與價格都不計。
const SPECIAL = /特殊關係|二親等|債權債務|債務抵償|急買急賣|標讓售|協議價購|地清|標售|合建案|瑕疵|凶宅|民情風俗|地上權|持分買賣/;
const HOME_TYPE = /^(住宅大樓|華廈|公寓|透天厝|套房)/;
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
    const next = new Date(Date.parse(r[i - 1].to) + 86400e3).toISOString().slice(0, 10);
    need(r[i].from === next, `packages not contiguous: ${r[i - 1].to} → ${r[i].from}`);
  }
  return { from: r[0].from, to: r.at(-1).to };
}
// 民國年加季別；S1 收 12/11–3/10 的登記，以下類推。
export function seasonsBetween(fromDate, toDate) {
  const out = [];
  for (let y = +fromDate.slice(0, 4) - 1; y <= +toDate.slice(0, 4) + 1; y++) for (let s = 1; s <= 4; s++) {
    const end = `${y}-${pad(s * 3)}-10`, start = s === 1 ? `${y - 1}-12-11` : `${y}-${pad(s * 3 - 3)}-11`;
    if (end >= fromDate && start <= toDate) out.push({ season: `${y - 1911}S${s}`, from: start, to: end });
  }
  return out;
}
// 買賣要登記後才公布。登記截止月往前 4 個月，歷年約 95% 的件數已到齊；更近的月份不發布。
export const lastLvrPeriod = registeredTo => addMonths(registeredTo.slice(0, 7), -4);

function day(s) { // 民國 YYYMMDD
  const m = /^(\d{2,3})(\d{2})(\d{2})$/.exec(s || ''); if (!m) return null;
  const mm = Math.min(Math.max(+m[2], 1), 12), dd = Math.min(Math.max(+m[3], 1), 28);
  return { ym: `${+m[1] + 1911}-${pad(mm)}`, t: Date.UTC(+m[1] + 1911, mm - 1, dd) };
}
const isHome = d => HOME_TYPE.test(d['建物型態']) && (/住/.test(d['主要用途']) || (/^(見其他登記事項|見使用執照)$/.test(d['主要用途']) && +d['建物現況格局-房'] > 0));

// One CSV → [{ id, pub, city, area, ym, segment, unit, total }]. Unit price is null when the parking space cannot be separated.
export function parseLvrCsv(text, file, pub = '') {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean); // the files never quote fields
  const head = lines[0].split(','), presale = file.endsWith('_b.csv'), [city, districts] = CITY[file[0]], out = [];
  for (const h of ['鄉鎮市區', '交易標的', '交易年月日', '建物型態', '主要用途', '建築完成年月', '建物移轉總面積平方公尺', '總價元', '車位移轉總面積平方公尺', '車位總價元', '備註', '編號'])
    need(head.includes(h), `${file} lacks column ${h}`);
  for (const line of lines.slice(2)) {
    const v = line.split(','), d = Object.fromEntries(head.map((h, i) => [h, v[i] ?? '']));
    if (!d['交易標的'].startsWith('房地') || !isHome(d) || SPECIAL.test(d['備註']) || (presale && /解約/.test(d['解約情形'] || ''))) continue;
    need(districts.includes(d['鄉鎮市區']), `${file} unknown district ${d['鄉鎮市區']}`);
    const sold = day(d['交易年月日']); if (!sold) continue;
    let segment = 'presale';
    if (!presale) {
      const built = day(d['建築完成年月']);
      // 預售屋交屋：價格是當年簽約價，且已計入預售屋，不重複算。
      if (HANDOVER.test(d['備註']) || (built && sold.t < built.t)) continue;
      // 沒有完工日的多為早年公寓與透天，歸中古屋。
      segment = built && sold.t - built.t < NEW_MAX_AGE * 365.25 * 86400e3 ? 'new' : 'existing';
    }
    const single = /建物1車位/.test(d['交易筆棟數']), price = +d['總價元'], pa = +d['車位移轉總面積平方公尺'], pp = +d['車位總價元'], area = +d['建物移轉總面積平方公尺'];
    const split = !d['交易標的'].includes('車位') || (pa > 0 && pp > 0);
    const u = single && split && area > pa ? (price - pp) / 1e4 / ((area - pa) / PING) : null;
    out.push({ id: d['編號'], pub, city, area: d['鄉鎮市區'], ym: sold.ym, segment, unit: u >= SANE[0] && u <= SANE[1] ? u : null, total: single && price > 0 ? price / 1e4 : null });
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
    const at = (a, s) => cell.get(ym + '|' + a + '|' + s);
    // 不寫入來源批次日期：數值沒變時批號相同，重跑不會產生新批次。
    const common = { source_id: 'moi-lvr', period: ym, source_url: LVR_BASE, quality: 'official', fetched_at };
    const note = `內政部實價登錄批次檔，${ym} 交易的一般住宅`;
    const rows = (areas, f) => areas.flatMap(area => HOME_SEGMENTS.map(segment => { const c = at(area, segment), r = f(c); return r && { area, segment, ...r }; })).filter(Boolean);
    const total = cities.reduce((s, c) => s + HOME_SEGMENTS.reduce((t, g) => t + (at(c, g)?.n || 0), 0), 0);
    const mk = (metric, r, extra, what) => { if (r.length) out.push(finalize({ ...common, metric, raw_summary: `${note}；${what}`, ...extra, rows: r })); };
    mk('home_sales', rows(districts, c => ({ value: c?.n || 0 })), { expect: { areas: districts.length, total } }, `雙北 ${total} 件`);
    const all = [...districts, ...cities];
    mk('home_unit_price', rows(all, c => c?.unit.length && { value: round(median(c.unit), 2), sample: c.unit.length }), {}, '單價中位數，已拆車位');
    mk('home_unit_price_mean', rows(all, c => c?.unit.length && { value: round(c.unit.reduce((a, b) => a + b, 0) / c.unit.length, 2), sample: c.unit.length }), {}, '單價平均數，已拆車位');
    mk('home_total_price', rows(all, c => c?.total.length && { value: round(median(c.total), 1), sample: c.total.length }), {}, '總價中位數，含車位');
  }
  return out;
}

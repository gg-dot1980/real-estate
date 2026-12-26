// 各區各房型的月租：租客用預算找房（買賣租賃的「租屋」）。每期是到該季為止的近 4 季，整份統計放在一批的 doc，一次換掉。
// 和整戶租金（home_rent*）不同，這裡也收套房和雅房，看的是一間房子每月付多少，不換算每坪。
import { TAIPEI_DISTRICTS, NTPC_DISTRICTS, RENT_KINDS } from '../src/registry.js';
import { CITY, LVR_BASE, PING, SPECIAL, day, isHome, newest, quarterOf, windowStart } from './lvr.mjs';
import { addMonths, finalize, ParseError } from './sources.mjs';

const CITIES = { 台北市: TAIPEI_DISTRICTS, 新北市: NTPC_DISTRICTS }, MIN_CELL = 10;
const need = (c, msg) => { if (!c) throw new ParseError('lvr: ' + msg); };

// 分租的雅房、套房多由包租業者轉租給租客，那就是租客實際付的租金，所以收「一般轉租」。
// 整戶和獨立套房的轉租多是商務住宅或企業承租，和一般租屋不同，不收；「一般包租」是房東租給業者的價格，社會住宅有折扣，一律不收。
function kindOf(d) {
  const mode = d['出租型態'], svc = d['租賃住宅服務'], rooms = +d['建物現況格局-房'] || 0;
  if (/^社會住宅|^一般包租/.test(svc) || /社會住宅包租代管/.test(d['備註'])) return null;
  if (mode === '分租雅房') return 'room';
  if (mode === '分租套房') return 'suite';
  if (/^一般轉租/.test(svc) || !/建物1車位/.test(d['租賃筆棟數'])) return null;
  if (mode === '獨立套房' || (mode === '整棟(戶)出租' && rooms === 1)) return 'one';
  return mode === '整棟(戶)出租' && rooms > 1 ? ['two', 'three', 'four'][Math.min(rooms, 4) - 2] : null; // 沒填房數的分不出房型
}

// One rent CSV → [{ id, pub, city, area, q, kind, rent, ping }]. Null when the file predates the lease-type columns.
// cities：檔名代號對應的 [縣市, 行政區]。九縣市的檔由 rentkind-years.mjs 讀。
export function parseRentKinds(text, file, pub = '', cities = CITY) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean), head = lines[0].split(','), [city, districts] = cities[file[0]], out = [];
  if (!head.includes('出租型態')) return null;
  for (const h of ['鄉鎮市區', '交易標的', '租賃年月日', '租賃筆棟數', '建物型態', '主要用途', '建物總面積平方公尺', '建物現況格局-房', '總額元', '備註', '編號', '租賃住宅服務']) need(head.includes(h), `${file} lacks column ${h}`);
  for (const line of lines.slice(2)) {
    const v = line.split(','), d = Object.fromEntries(head.map((h, i) => [h, v[i] ?? '']));
    if (!/^(租賃房屋|建物|房地)/.test(d['交易標的']) || !isHome(d) || SPECIAL.test(d['備註'])) continue;
    const kind = kindOf(d), signed = day(d['租賃年月日']), rent = +d['總額元']; if (!kind || !signed || !(rent >= 1000)) continue;
    need(districts.includes(d['鄉鎮市區']), `${file} unknown district ${d['鄉鎮市區']}`);
    // 分租登記的常是整戶面積；含車位的面積包含車位。兩種都不拿來算坪數。
    const area = +d['建物總面積平方公尺'], own = kind !== 'room' && kind !== 'suite' && area > 0 && !d['交易標的'].includes('車位') && !/未計入共有|部分範圍/.test(d['備註']);
    out.push({ id: d['編號'], pub, city, area: d['鄉鎮市區'], q: quarterOf(signed.ym), kind, rent, ping: own ? area / PING : null });
  }
  return out;
}

const at = (sorted, p) => { const i = p * (sorted.length - 1), k = Math.floor(i); return sorted[k] + (i - k) * ((sorted[k + 1] ?? sorted[k]) - sorted[k]); };
// [筆數, 25%、中位數、75% 的月租, 坪數中位數]，不到 10 筆只留筆數。
export function cell(list) {
  if (list.length < MIN_CELL) return [list.length];
  const rents = list.map(d => d.rent).sort((a, b) => a - b), ping = list.filter(d => d.ping).map(d => d.ping).sort((a, b) => a - b);
  return [list.length, ...[.25, .5, .75].map(p => Math.round(at(rents, p))), ping.length >= MIN_CELL ? Math.round(at(ping, .5)) : null];
}

// Leases of the four quarters ending at `period` → one batch. Rows count the leases used, per city and kind; the rents are in doc.
export function buildRentKindBatch(leases, { period, fetched_at }) {
  const from = windowStart(period), to = addMonths(from, 11), used = newest(leases).filter(d => d.q >= quarterOf(from) && d.q <= period), areas = {}, rows = [];
  for (const [city, districts] of Object.entries(CITIES)) for (const kind of RENT_KINDS) {
    const mine = used.filter(d => d.city === city && d.kind === kind); rows.push({ area: city, segment: kind, value: mine.length });
    for (const a of [city, ...districts]) { const l = a === city ? mine : mine.filter(d => d.area === a); if (l.length) (areas[a] ||= {})[kind] = cell(l); }
  }
  const total = rows.reduce((s, r) => s + r.value, 0); need(total, `no leases by kind from ${from} to ${to}`);
  return finalize({ source_id: 'moi-lvr', metric: 'home_rent_kinds', period, source_url: LVR_BASE, quality: 'official', fetched_at,
    raw_summary: `內政部實價登錄批次檔，${from} 至 ${to} 訂約的住宅租賃（近 4 季），依房型；雙北 ${total} 件；各區月租在 doc`, expect: { areas: 2, total }, rows, doc: { from, to, areas } });
}

// 屋齡結構：各行政區已登記建物依建築完成日期分組。兩市來源都是當下的快照，沒有歷史，每月存一期。
// Parsers are pure (JSON in, batches out); fetching lives in fetch-sources.mjs.
import { AGE_BANDS, NTPC_DISTRICTS, TAIPEI_DISTRICTS } from '../src/registry.js';
import { finalize, ParseError } from './sources.mjs';

const need = (c, msg) => { if (!c) throw new ParseError(msg); };
const sum = a => a.reduce((x, y) => x + y, 0);
export const bandOf = age => age < 10 ? 'lt10' : age < 20 ? 'y10' : age < 30 ? 'y20' : age < 40 ? 'y30' : age < 50 ? 'y40' : 'y50';
const empty = segments => Object.fromEntries(segments.map(s => [s, 0]));

// ---------- 新北市地政局 地政統計資料查詢：每區一份，每個建築完成年度一列 ----------
export const NTPC_AGE_PAGE = 'https://i.land.ntpc.gov.tw/landsar/landsta/';
export const NTPC_AGE_URL = code => `https://i.land.ntpc.gov.tw/api/buildswa/api/HY_DD16YCountM/All?TName=${code}`;
export const NTPC_AGE_CHECK = 'https://i.land.ntpc.gov.tw/api/landwa/api/Stat_BuildYear_All'; // 同機關另一份統計，只含有完工日期的建物
export const NTPC_CODES = { 新莊區: '01', 林口區: '02', 五股區: '03', 蘆洲區: '04', 三重區: '05', 泰山區: '06', 新店區: '07', 石碇區: '08', 深坑區: '09', 坪林區: '10', 烏來區: '11', 板橋區: '14', 三峽區: '15', 鶯歌區: '16', 樹林區: '17',
  中和區: '18', 土城區: '19', 瑞芳區: '21', 平溪區: '22', 雙溪區: '23', 貢寮區: '24', 金山區: '25', 萬里區: '26', 淡水區: '27', 汐止區: '28', 三芝區: '30', 石門區: '31', 八里區: '32', 永和區: '33' };

// files: {區: rows}, check: rows of the second statistic. year: the ROC year ages are counted from.
export function parseNtpcAges(files, check, year) {
  need(Array.isArray(check) && check.length, 'ntpc-age: check file is empty');
  return Object.fromEntries(NTPC_DISTRICTS.map(area => {
    const code = NTPC_CODES[area], rows = files[area], out = empty([...AGE_BANDS, 'undated']), seen = new Set();
    need(Array.isArray(rows) && rows.length, `ntpc-age: ${area} is empty`);
    for (const r of rows) {
      need(r.DD46 === code && Number.isInteger(r.DD16Y) && Number.isInteger(r.BuildCount) && r.BuildCount >= 0 && !seen.has(r.DD16Y), `ntpc-age: ${area} has a bad row`);
      seen.add(r.DD16Y);
      // 來源以 1 代表沒有建築完成日；0 或晚於今年是登錄錯誤，一樣當成不知道屋齡。
      out[r.DD16Y <= 1 || r.DD16Y > year ? 'undated' : bandOf(year - r.DD16Y)] += r.BuildCount;
    }
    const dated = sum(AGE_BANDS.map(b => out[b])), other = sum(check.filter(r => r.DD46 === code).map(r => r.CT));
    need(Math.abs(dated - other) <= Math.max(50, other * .02), `ntpc-age: ${area} ${dated} dated buildings, the other statistic has ${other}`);
    return [area, out];
  }));
}

// ---------- 臺北市地政局 都更／地政資訊平台「屋齡概況」圖層：每筆土地一列 ----------
export const TAIPEI_AGE_LAYER = 'https://maps.land.gov.taipei/server/rest/services/Dynamic3857/BuildStat_Fage/MapServer/0';
export const TAIPEI_AGE_PAGE = 1000; // 圖層一次最多回 1,000 列
const query = p => `${TAIPEI_AGE_LAYER}/query?${new URLSearchParams({ ...p, f: 'json' })}`, stat = (statisticType, onStatisticField, outStatisticFieldName) => ({ statisticType, onStatisticField, outStatisticFieldName });
export const TAIPEI_AGE_TOTALS = query({ where: '1=1', groupByFieldsForStatistics: 'AA46', outStatistics: JSON.stringify([stat('sum', 'ct', 'buildings'), stat('count', 'OBJECTID', 'parcels'), stat('min', 'OBJECTID', 'first'), stat('max', 'OBJECTID', 'last')]) });
export const TAIPEI_AGE_ROWS = from => query({ where: `OBJECTID>=${from} AND OBJECTID<${from + TAIPEI_AGE_PAGE}`, outFields: 'OBJECTID,AA46,AA48,fageavg,fagemin,fagemax,sumdd08,ct,DD12,DD13H', returnGeometry: 'false' });
export const TAIPEI_CODES = { '01': '松山區', '02': '大安區', '03': '中正區', '05': '萬華區', '09': '大同區', '10': '中山區', '11': '文山區', '13': '南港區', '14': '內湖區', '15': '士林區', '16': '北投區', '17': '信義區' };
export function arcgisRows(text) {
  const d = JSON.parse(text); need(!d.error && Array.isArray(d.features), `taipei-age: ${d.error?.message || 'no features'}`);
  return d.features.map(x => x.attributes);
}

// A building that stands on several parcels is listed once per parcel with the same figures, so rows of one section that agree on
// every building figure count once. Without this the city has about 19% more buildings than it should.
export function parseTaipeiAges(rows, totals) {
  need(totals.length === 12 && totals.every(t => TAIPEI_CODES[t.AA46]), `taipei-age: ${totals.length}/12 districts`);
  const raw = {}, ids = new Set(), seen = new Set(), out = Object.fromEntries(TAIPEI_DISTRICTS.map(a => [a, empty(AGE_BANDS)]));
  for (const r of rows) {
    need(TAIPEI_CODES[r.AA46] && [r.ct, r.fageavg, r.fagemin, r.fagemax].every(v => Number.isInteger(v) && v >= 0) && !ids.has(r.OBJECTID), `taipei-age: bad row ${r.OBJECTID}`);
    ids.add(r.OBJECTID); const t = raw[r.AA46] ||= { buildings: 0, parcels: 0 }; t.buildings += r.ct; t.parcels++;
    const key = [r.AA48, r.ct, Number(r.sumdd08).toFixed(2), r.fageavg, r.fagemin, r.fagemax, r.DD12, r.DD13H].join('|');
    if (seen.has(key)) continue;
    seen.add(key); out[TAIPEI_CODES[r.AA46]][bandOf(r.fageavg)] += r.ct;
  }
  for (const t of totals) need(raw[t.AA46]?.buildings === t.buildings && raw[t.AA46].parcels === t.parcels, `taipei-age: ${TAIPEI_CODES[t.AA46]} rows do not add up to the layer's own total`);
  return out;
}

const toRows = values => Object.entries(values).flatMap(([area, v]) => Object.entries(v).map(([segment, value]) => ({ area, segment, value })));
export function buildNtpcAgeBatch(values, { period, fetched_at }) {
  const rows = toRows(values);
  return finalize({ metric: 'ntpc_building_age', source_id: 'ntpc-land', period, source_url: NTPC_AGE_PAGE, quality: 'official', fetched_at, expect: { areas: 29, total: sum(rows.map(r => r.value)) },
    raw_summary: '新北市地政局 地政統計資料查詢「屋齡資訊」，已登記建物的建號數，依建築完成年度分組；沒有完工日期者另列', rows });
}
export function buildTaipeiAgeBatch(values, { period, fetched_at }) {
  const rows = toRows(values);
  return finalize({ metric: 'taipei_building_age', source_id: 'taipei-land', period, source_url: TAIPEI_AGE_LAYER, quality: 'proxy', fetched_at, expect: { areas: 12, total: sum(rows.map(r => r.value)) },
    raw_summary: '臺北市地政局 都更／地政資訊平台「屋齡概況」圖層，每筆土地的建號數與平均屋齡；同一段內數字完全相同的土地視為同一棟，只計一次', rows });
}

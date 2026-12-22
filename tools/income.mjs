// 所得與就業，三個來源：
//   主計總處「家庭收支調查」第 2 表：兩市與全國每戶可支配所得，平均數與中位數（年）
//   財政部財政資訊中心「綜稅綜合所得總額全國各縣市鄉鎮村里統計分析表」：41 區每個申報戶的所得中位數（年）
//   主計總處「人力資源調查縣市別失業率」：兩市與全國（半年）
// Parsers are pure (text or bytes in, batches out); fetching lives in fetch-sources.mjs.
import { NTPC_DISTRICTS, TAIPEI_DISTRICTS } from '../src/registry.js';
import { finalize, ParseError } from './sources.mjs';
import { readXls } from './xls.mjs';

const need = (c, msg) => { if (!c) throw new ParseError(msg); };
const clean = v => String(v ?? '').normalize('NFKC').replace(/\s+/g, '');
const AREAS = { 總平均: '全國', 新北市: '新北市', 臺北市: '台北市' };

// ---------- 家庭收支調查 ----------
export const SURVEY_FIRST = '2011'; // 更早的新北市是臺北縣
export const SURVEY_LIST = 'https://www.stat.gov.tw/News.aspx?n=3908&sms=11530';
export const SURVEY_PAGE = id => `https://www.stat.gov.tw/News_Content.aspx?n=3908&s=${id}`;
export function parseSurveyList(html) {
  const out = new Map([...String(html).matchAll(/News_Content\.aspx\?n=3908&(?:amp;)?s=(\d+)"[^>]*title="(\d{2,3})年"/g)].map(m => [String(+m[2] + 1911), m[1]]));
  need(out.size, 'survey: no year on the list'); return out;
}
export function findSurveyTable(html) {
  const m = String(html).match(/https:\/\/ws\.dgbas\.gov\.tw\/[\w./-]*\/49\.xls(?=")/); need(m, 'survey: table 2 (49.xls) not linked'); return m[0];
}
// The table runs over several blocks (sheets in the older files), each with its own heading row. Average receipts minus non-consumption
// expenditure must equal average disposable income, which ties the first block to the later one.
export function parseSurvey(buf, year) {
  const got = {}, title = `民國${+year - 1911}年`; let dated = false;
  for (const s of readXls(buf)) {
    let cols = null;
    for (let r = 0; r < 200; r++) {
      const v = Array.from({ length: 9 }, (_, c) => s.cell(r, c)), t = v.map(clean);
      const d = t[0].match(/^民國\d+年$/); if (d) { need(d[0] === title, `survey: table is for ${d[0]}, not ${title}`); dated = true; cols = null; }
      if (t.includes('新北市') && t.includes('臺北市') && t.includes('總平均')) { cols = Object.keys(AREAS).map(k => [AREAS[k], t.indexOf(k)]); continue; }
      const key = /^(一|二)、所得收入總計(\(平均數\))?$/.test(t[0]) ? 'receipts' : /^(二|三)、非消費支出$/.test(t[0]) ? 'fees' : t[0] === '可支配所得(平均數)' ? 'mean' : t[0] === '可支配所得(中位數)' ? 'median' : null;
      if (!cols || !key) continue;
      need(!got[key], `survey: ${t[0]} appears twice`);
      got[key] = Object.fromEntries(cols.map(([a, c]) => { need(typeof v[c] === 'number' && v[c] > 0, `survey: bad ${key} for ${a}`); return [a, v[c]]; }));
    }
  }
  need(dated && ['receipts', 'fees', 'mean', 'median'].every(k => got[k]), `survey: ${year} incomplete (${Object.keys(got)})`);
  for (const a of Object.values(AREAS)) {
    need(Math.abs(got.receipts[a] - got.fees[a] - got.mean[a]) <= 2, `survey: ${year} ${a} receipts ${got.receipts[a]} - ${got.fees[a]} != ${got.mean[a]}`);
    need(got.median[a] < got.mean[a], `survey: ${year} ${a} median above mean`);
  }
  return { mean: got.mean, median: got.median };
}
export const buildSurveyBatch = (period, v, meta) => finalize({ metric: 'household_income', source_id: 'dgbas-fies', period, quality: 'official', published_at: null, ...meta, expect: { areas: 3 },
  raw_summary: '主計總處 家庭收支調查 第 2 表 平均每戶家庭收支按區域別分，可支配所得平均數與中位數（元，每戶每年）',
  rows: Object.values(AREAS).flatMap(area => ['median', 'mean'].map(segment => ({ area, segment, value: Math.round(v[segment][area]) }))) });

// ---------- 綜合所得稅，行政區 ----------
export const TAX_SET = 103066, TAX_FIRST = '2019'; // 2019 年起所得總額的算法不同，中位數比前一年低兩成左右，不能接
export function parseTaxList(json) {
  const out = new Map();
  for (const r of JSON.parse(json)?.result?.distribution || []) { const m = String(r.resourceDescription).match(/^(\d{3})年度/), u = String(r.resourceDownloadUrl); if (m && /^https:\/\/www\.fia\.gov\.tw\/.+\.csv$/.test(u)) out.set(String(+m[1] + 1911), u); }
  need(out.size, 'tax: no file in the dataset'); return out;
}
// Village rows plus a 合計 row per district, in thousand NT$. The villages must add up to the 合計 row (each is rounded, so allow 1 per village).
export function parseTax(text) {
  const rows = String(text).replace(/\uFEFF/g, '').split(/\r?\n/).filter(l => l.trim()).map(l => l.split(',').map(c => c.replace(/^"|"$/g, '').trim()));
  need(['村里', '納稅單位(戶)', '綜合所得總額', '平均數', '中位數'].every((h, i) => rows[0][i + 1] === h), `tax: unexpected columns ${rows[0].slice(0, 6)}`);
  const part = {}, out = {};
  for (const r of rows.slice(1)) {
    const m = r[0].match(/^(臺北市|新北市)(.+區)$/); if (!m) continue;
    need((m[1] === '臺北市' ? TAIPEI_DISTRICTS : NTPC_DISTRICTS).includes(m[2]), `tax: unknown district ${r[0]}`);
    const [units, sum, mean, median] = r.slice(2, 6).map(x => { need(/^\d+$/.test(x), `tax: bad value in ${r[0]} ${r[1]}`); return +x; });
    if (r[1] === '合計') { need(!out[m[2]], `tax: ${m[2]} twice`); out[m[2]] = { units, sum, mean, median }; }
    else { const p = part[m[2]] ||= { units: 0, sum: 0, n: 0 }; p.units += units; p.sum += sum; p.n++; }
  }
  need(Object.keys(out).length === 41, `tax: ${Object.keys(out).length} districts instead of 41`);
  for (const [a, v] of Object.entries(out)) need(part[a]?.units === v.units && Math.abs(part[a].sum - v.sum) <= part[a].n && Math.abs(v.sum / v.units - v.mean) <= 1, `tax: ${a} villages do not add up`);
  return out;
}
export const buildTaxBatch = (period, v, meta) => finalize({ metric: 'district_income', source_id: 'fia-tax', period, source_url: `https://data.gov.tw/dataset/${TAX_SET}`, quality: 'official', published_at: null, ...meta, expect: { areas: 41 },
  raw_summary: '財政部財政資訊中心 綜稅綜合所得總額全國各縣市鄉鎮村里統計分析表，各區合計列（千元，每申報戶）；樣本數為申報戶數',
  rows: [...TAIPEI_DISTRICTS, ...NTPC_DISTRICTS].flatMap(area => ['median', 'mean'].map(segment => ({ area, segment, value: v[area][segment], sample: v[area].units }))) });

// ---------- 失業率 ----------
export const JOBLESS_SET = 6640, JOBLESS_FIRST = '2001H1';
export function parseJoblessList(json) {
  const u = (JSON.parse(json)?.result?.distribution || []).map(r => String(r.resourceDownloadUrl)).find(x => /^https:\/\/ws\.dgbas\.gov\.tw\/.+\.xml$/.test(x)); need(u, 'jobless: no XML in the dataset'); return u;
}
export function parseJobless(xml) {
  const out = new Map(), tags = { 全國: '臺灣地區_Taiwan_Area_百分比', 新北市: '新北市_New_Taipei_City_百分比', 台北市: '臺北市_Taipei_City_百分比' };
  for (const [, b] of String(xml).matchAll(/<縣市別失業率>([\s\S]*?)<\/縣市別失業率>/g)) {
    const at = t => b.match(new RegExp(`<${t}>\\s*([^<]*?)\\s*</${t}>`))?.[1] ?? '', m = at('年月別_Year_and_month').match(/^(\d{4})\s*(Jan\.-June|July-Dec\.)$/);
    if (!m) continue; // 全年平均與按月列
    const p = m[1] + (m[2][1] === 'a' ? 'H1' : 'H2'); if (p < JOBLESS_FIRST) continue;
    out.set(p, Object.fromEntries(Object.entries(tags).map(([a, t]) => { need(/^\d+(\.\d+)?$/.test(at(t)), `jobless: no ${a} value for ${p}`); return [a, +at(t)]; })));
  }
  need(out.size, 'jobless: no half-year row'); return out;
}
export const buildJoblessBatch = (period, v, meta) => finalize({ metric: 'unemployment_rate', source_id: 'dgbas-labour', period, source_url: `https://data.gov.tw/dataset/${JOBLESS_SET}`, quality: 'official', published_at: null, ...meta, expect: { areas: 3 },
  raw_summary: '主計總處 人力資源調查 縣市別失業率，半年平均（%）；全國為臺灣地區', rows: Object.entries(v).map(([area, value]) => ({ area, value })) });

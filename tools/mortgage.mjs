// 房貸與負擔來源：中央銀行五大銀行新承做購屋貸款利率（全國，月）、新承做房貸金額、房貸與建築貸款餘額（全國，月），內政部房價負擔能力指標（季）。
// Parsers are pure (text in, batches out); fetching lives in fetch-sources.mjs.
import { finalize, ParseError } from './sources.mjs';

const need = (c, msg) => { if (!c) throw new ParseError(msg); };
const same = (a, b) => Math.abs(a - b) < 0.0151; // 表列值各自四捨五入到小數兩位，差距可達 0.01

// ---------- 五大銀行新承做購屋貸款利率 ----------
export const LOAN_RATE_URL = 'https://www.cbc.gov.tw/public/data/OpenData/%E7%B6%93%E7%A0%94%E8%99%95/EH45M01.csv';
export const LOAN_RATE_FIRST = '1997-01';
// 央行開放資料月 CSV：依欄名取值，月份須連續。尚未開始統計的月份以「-」表示，只容許出現在最前面。
function parseCbcMonthly(text, tag, cols) {
  const [head, ...rows] = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim()).map(l => l.split(',').map(c => c.replace(/^"|"$/g, '').trim()));
  const at = Object.entries(cols).map(([k, name]) => [k, head?.indexOf(name) ?? -1]);
  need(head?.[0] === '期間' && at.every(([, i]) => i > 0), tag + ': header changed: ' + String(head).slice(0, 60));
  const out = new Map();
  for (const r of rows) {
    const m = r[0].match(/^(\d{4})M(0[1-9]|1[0-2])$/); need(m, `${tag}: bad period ` + r[0].slice(0, 20));
    if (!out.size && at.every(([, i]) => r[i] === '-')) continue;
    const p = `${m[1]}-${m[2]}`; need(!out.has(p), `${tag}: repeated ` + p);
    out.set(p, Object.fromEntries(at.map(([k, i]) => { need(/^\d+(\.\d+)?$/.test(r[i] ?? ''), `${tag}: ${r[0]} has a blank or bad ${k}`); return [k, +r[i]]; })));
  }
  const ps = [...out.keys()].sort(), n = p => +p.slice(0, 4) * 12 + +p.slice(5);
  need(ps.length && n(ps.at(-1)) - n(ps[0]) === ps.length - 1, tag + ': months are not contiguous');
  return out;
}
export const parseLoanRateCsv = text => new Map([...parseCbcMonthly(text, 'loan-rate', { rate: '購屋貸款-利率' })].map(([p, v]) => [p, v.rate]));
export function buildLoanRateBatches(parsed, { from, fetched_at }) {
  return [...parsed].filter(([p]) => p >= from).map(([period, value]) => finalize({ metric: 'house_loan_rate', source_id: 'cbc-loan', period, source_url: LOAN_RATE_URL, quality: 'official', fetched_at,
    raw_summary: '中央銀行 五大銀行新承做放款金額與利率（EH45M01），購屋貸款利率，全國加權平均', rows: [{ area: '全國', value }] }));
}

// ---------- 全國資金面：新承做房貸金額、購置住宅貸款餘額、建築貸款餘額（百萬元，月） ----------
export const LOAN_BALANCE_URL = 'https://www.cbc.gov.tw/public/data/OpenData/%E7%B6%93%E7%A0%94%E8%99%95/EF99M01.csv';
export const FUND_METRICS = {
  house_loan_amount: { url: LOAN_RATE_URL, note: '中央銀行 五大銀行新承做放款金額與利率（EH45M01），購屋貸款金額。2008 年 10 月以前五大銀行含彰銀、不含土銀' },
  house_loan_balance: { url: LOAN_BALANCE_URL, note: '中央銀行 消費者貸款及建築貸款餘額（EF99M01），購置住宅貸款，月底餘額' },
  construction_loan_balance: { url: LOAN_BALANCE_URL, note: '中央銀行 消費者貸款及建築貸款餘額（EF99M01），建築貸款，月底餘額' },
};
export const parseLoanAmountCsv = text => parseCbcMonthly(text, 'loan-amount', { house_loan_amount: '購屋貸款-金額' });
export function parseLoanBalanceCsv(text) {
  const cols = { house_loan_balance: '消費者貸款-購置住宅貸款', construction_loan_balance: '建築貸款' };
  const out = parseCbcMonthly(text, 'loan-balance', Object.fromEntries(Object.entries(cols).map(([k, name]) => [k, name + '-原始值'])));
  // 用來源自己的年增率核對餘額，欄位錯置或數字缺漏就不匯入。
  const rows = new Map(String(text).replace(/^\uFEFF/, '').split(/\r?\n/).map(l => l.split(',').map(c => c.replace(/^"|"$/g, '').trim())).map(r => [r[0].replace('M', '-'), r])), head = rows.get('期間');
  for (const [k, name] of Object.entries(cols)) {
    const i = head.indexOf(name + '-年增率'); need(i > 0, 'loan-balance: no growth column for ' + name);
    for (const [p, v] of out) {
      const b = out.get(`${p.slice(0, 4) - 1}${p.slice(4)}`); if (!b) continue;
      need(Math.abs((v[k] / b[k] - 1) * 100 - parseFloat(rows.get(p)[i])) < 0.0001, `loan-balance: ${p} ${name} does not match its yearly growth`);
    }
  }
  return out;
}
export function buildFundBatches(parsed, { from, fetched_at }) {
  return [...parsed].filter(([p]) => p >= from).flatMap(([period, v]) => Object.entries(v).map(([metric, value]) => finalize({ metric, source_id: 'cbc-loan', period, source_url: FUND_METRICS[metric].url, quality: 'official', fetched_at,
    raw_summary: FUND_METRICS[metric].note + '，全國', rows: [{ area: '全國', value }] })));
}

// ---------- 房價負擔能力（內政部地政司） ----------
// 2021Q2～2022Q3 取自新聞稿，附表多為圖片，由人工轉錄。2022Q4 起取自「房價負擔能力指標統計成果」PDF（文字檔），由人從不動產資訊平台下載，
// 因為該平台拒絕自動程式。每格附來源表列的季變動與年變動，checkAfford 逐格核對。新的一季加在最後一列即可。
// [負擔率, 季變動, 年變動, 房價所得比, 季變動, 年變動]
const PRESS = s => s.startsWith?.('https:') ? s : `https://www.moi.gov.tw/News_Content.aspx?n=4&s=${s}`;
const PLATFORM = 'https://pip.moi.gov.tw/', LAND_2025Q3 = 'https://www.land.moi.gov.tw/upload/w-20260223105009.pdf';
export const AFFORD = [
  ['2021Q2', 236997, { 全國: [36.27, -0.27, 1.63, 9.07, -0.06, 0.41], 新北市: [48.48, -0.53, 2.44, 12.13, -0.12, 0.62], 台北市: [63.11, 0.94, 5.54, 15.79, 0.25, 1.40] }],
  ['2021Q3', 256958, { 全國: [36.90, 0.63, 0.14, 9.24, 0.17, 0.05], 新北市: [48.46, -0.02, -0.17, 12.13, 0.00, -0.03], 台北市: [63.35, 0.24, 2.21, 15.86, 0.07, 0.57] }],
  ['2021Q4', 260113, { 全國: [37.83, 0.93, 1.02, 9.46, 0.22, 0.26], 新北市: [50.02, 1.56, 1.66, 12.52, 0.39, 0.43], 台北市: [65.09, 1.74, 1.97, 16.29, 0.43, 0.51] }],
  ['2022Q1', 263424, { 全國: [38.35, 0.52, 1.81, 9.58, 0.12, 0.45], 新北市: [51.45, 1.43, 2.44, 12.85, 0.33, 0.60], 台北市: [64.91, -0.18, 2.74, 16.22, -0.07, 0.68] }],
  ['2022Q2', 266122, { 全國: [39.62, 1.27, 3.35, 9.69, 0.11, 0.62], 新北市: [52.41, 0.96, 3.93, 12.82, -0.04, 0.69], 台北市: [66.12, 1.21, 3.01, 16.17, -0.05, 0.38] }],
  ['2022Q3', 275117, { 全國: [40.55, 0.93, 3.65, 9.80, 0.11, 0.56], 新北市: [53.66, 1.25, 5.20, 12.96, 0.14, 0.83], 台北市: [67.07, 0.95, 3.72, 16.20, 0.03, 0.34] }],
  ['2022Q4', PLATFORM, { 全國: [40.25, -0.30, 2.42, 9.61, -0.19, 0.15], 新北市: [53.10, -0.56, 3.08, 12.68, -0.28, 0.16], 台北市: [66.06, -1.01, 0.97, 15.77, -0.43, -0.52] }],
  ['2023Q1', PLATFORM, { 全國: [41.19, 0.94, 2.84, 9.72, 0.11, 0.14], 新北市: [54.13, 1.03, 2.68, 12.77, 0.09, -0.08], 台北市: [64.50, -1.56, -0.41, 15.22, -0.55, -1.00] }],
  ['2023Q2', PLATFORM, { 全國: [42.09, 0.90, 2.47, 9.82, 0.10, 0.13], 新北市: [55.41, 1.28, 3.00, 12.93, 0.16, 0.11], 台北市: [66.54, 2.04, 0.42, 15.52, 0.30, -0.65] }],
  ['2023Q3', PLATFORM, { 全國: [42.25, 0.16, 1.70, 9.86, 0.04, 0.06], 新北市: [55.35, -0.06, 1.69, 12.92, -0.01, -0.04], 台北市: [67.13, 0.59, 0.06, 15.67, 0.15, -0.53] }],
  ['2023Q4', PLATFORM, { 全國: [42.66, 0.41, 2.41, 9.97, 0.11, 0.36], 新北市: [56.01, 0.66, 2.91, 13.09, 0.17, 0.41], 台北市: [67.22, 0.09, 1.16, 15.71, 0.04, -0.06] }],
  ['2024Q1', PLATFORM, { 全國: [44.30, 1.64, 3.11, 10.35, 0.38, 0.63], 新北市: [57.18, 1.17, 3.05, 13.36, 0.27, 0.59], 台北市: [68.82, 1.60, 4.32, 16.08, 0.37, 0.86] }],
  ['2024Q2', PLATFORM, { 全國: [46.02, 1.72, 3.93, 10.65, 0.30, 0.83], 新北市: [59.27, 2.09, 3.86, 13.71, 0.35, 0.78], 台北市: [70.69, 1.87, 4.15, 16.36, 0.28, 0.84] }],
  ['2024Q3', PLATFORM, { 全國: [46.80, 0.78, 4.55, 10.82, 0.17, 0.96], 新北市: [60.69, 1.42, 5.34, 14.03, 0.32, 1.11], 台北市: [71.82, 1.13, 4.69, 16.60, 0.24, 0.93] }],
  ['2024Q4', PLATFORM, { 全國: [46.62, -0.18, 3.96, 10.76, -0.06, 0.79], 新北市: [61.01, 0.32, 5.00, 14.08, 0.05, 0.99], 台北市: [71.21, -0.61, 3.99, 16.43, -0.17, 0.72] }],
  ['2025Q1', PLATFORM, { 全國: [44.53, -2.09, 0.23, 10.24, -0.52, -0.11], 新北市: [58.68, -2.33, 1.50, 13.49, -0.59, 0.13], 台北市: [68.94, -2.27, 0.12, 15.85, -0.58, -0.23] }],
  ['2025Q2', PLATFORM, { 全國: [43.12, -1.41, -2.90, 9.89, -0.35, -0.76], 新北市: [56.85, -1.83, -2.42, 13.03, -0.46, -0.68], 台北市: [67.23, -1.71, -3.46, 15.41, -0.44, -0.95] }],
  ['2025Q3', LAND_2025Q3, { 全國: [42.42, -0.70, -4.38, 9.71, -0.18, -1.11], 新北市: [56.77, -0.08, -3.92, 12.99, -0.04, -1.04], 台北市: [65.47, -1.76, -6.35, 14.98, -0.43, -1.62] }],
  ['2025Q4', PLATFORM, { 全國: [40.75, -1.67, -5.87, 9.32, -0.39, -1.44], 新北市: [54.52, -2.25, -6.49, 12.47, -0.52, -1.61], 台北市: [63.92, -1.55, -7.29, 14.62, -0.36, -1.81] }],
  ['2026Q1', PLATFORM, { 全國: [41.46, 0.71, -3.07, 9.47, 0.15, -0.77], 新北市: [55.30, 0.78, -3.38, 12.63, 0.16, -0.86], 台北市: [64.41, 0.49, -4.53, 14.72, 0.10, -1.13] }],
  ['2026Q2', PLATFORM, { 全國: [42.37, 0.91, -0.75, 9.69, 0.22, -0.20], 新北市: [55.81, 0.51, -1.04, 12.76, 0.13, -0.27], 台北市: [66.50, 2.09, -0.73, 15.20, 0.48, -0.21] }],
];
export function checkAfford(table = AFFORD) {
  table.forEach(([p, , v], i) => {
    for (const [area, r] of Object.entries(v)) for (const o of [0, 3]) for (const [back, col] of [[1, 1], [4, 2]]) {
      const b = table[i - back]?.[2][area]; if (r[o] == null || b?.[o] == null) continue;
      need(same(r[o] - b[o], r[o + col]), `afford: ${p} ${area} ${r[o]} - ${b[o]} != ${r[o + col]}`);
    }
  });
  return table;
}
export function buildAffordBatches({ from = '0', fetched_at }, table = AFFORD) {
  return checkAfford(table).filter(([p]) => p >= from).flatMap(([period, s, v]) => [['housing_loan_burden', 0, '房貸負擔率'], ['housing_price_income', 3, '房價所得比']]
    .map(([metric, o, name]) => finalize({ metric, source_id: 'moi-afford', period, source_url: PRESS(s), quality: 'official', fetched_at, expect: { areas: 3 },
      raw_summary: typeof s === 'string' ? `內政部地政司房價負擔能力統計 PDF，「${name}」` : `內政部地政司新聞稿附表「${name}」，由人工轉錄並以表列季變動、年變動核對`, rows: Object.entries(v).map(([area, r]) => ({ area, value: r[o] })) })));
}

// ---------- 聯徵中心 表四 房貸統計分析表-縣市別（流量），ODS，2009Q1 起 ----------
export const JCIC_PAGE = 'https://www.jcic.org.tw/main_ch/docDetail.aspx?uid=217&pid=190&docid=333';
export const JCIC_FIRST = '2009Q1';
export function findJcicTable(html) {
  const m = String(html).match(/<a title='表四 房貸統計分析表-縣市別\(流量\)\.ods[^']*' href='(fileRename\/fileRename\.aspx\?[\w=&;%]+)'/);
  return m ? 'https://www.jcic.org.tw/main_ch/' + m[1].replace(/&amp;/g, '&') : null;
}
export function odsRows(xml) {
  return [...String(xml).matchAll(/<table:table-row\b[^>]*?(?:\/>|>([\s\S]*?)<\/table:table-row>)/g)].map(([, row]) => {
    const cells = [];
    for (const [, attr, body] of (row || '').matchAll(/<table:(?:covered-)?table-cell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/table:(?:covered-)?table-cell>)/g)) {
      const n = Math.min(+(attr.match(/number-columns-repeated="(\d+)"/)?.[1] || 1), 30), text = (body || '').replace(/<[^>]+>/g, '').trim();
      for (let i = 0; i < n; i++) cells.push(text);
    }
    return cells;
  });
}
export function parseJcicOds(xml) {
  const rows = odsRows(xml), at = rows.findIndex(r => r[0] === '期別' && r[1] === '縣市'), head = rows[at];
  need(at > 0 && /縣市別\(流量\)/.test(rows[0].join('')), 'jcic: table title or header not found');
  const col = name => { const i = head.indexOf(name); need(i > 0, 'jcic: no column ' + name); return i; };
  const cols = { ltv: col('核貸成數(%)-加權平均'), rate: col('平均貸款利率(%)'), n: col('樣本數') }, out = new Map();
  for (const r of rows.slice(at + 1)) {
    if (r[1] !== '台北市' && r[1] !== '新北市') continue;
    need(/^\d{4}Q[1-4]$/.test(r[0]), 'jcic: bad period ' + r[0]);
    const v = Object.fromEntries(Object.entries(cols).map(([k, i]) => { const s = (r[i] || '').replace(/,/g, ''); need(/^\d+(\.\d+)?$/.test(s), `jcic: ${r[0]} ${r[1]} has a bad ${k}`); return [k, +s]; }));
    if (!out.has(r[0])) out.set(r[0], {});
    need(!out.get(r[0])[r[1]], `jcic: repeated ${r[0]} ${r[1]}`); out.get(r[0])[r[1]] = v;
  }
  const n = p => +p.slice(0, 4) * 4 + +p.slice(5), ps = [...out.keys()].sort();
  need(ps.length && n(ps.at(-1)) - n(ps[0]) === ps.length - 1, 'jcic: quarters are not contiguous');
  for (const p of ps) need(Object.keys(out.get(p)).length === 2, `jcic: ${p} incomplete`);
  return out;
}
export function buildJcicBatches(parsed, { from, fetched_at }) {
  return [...parsed].filter(([p]) => p >= from).flatMap(([period, v]) => [['new_mortgage_ltv', 'ltv', '核貸成數-加權平均'], ['new_mortgage_rate', 'rate', '平均貸款利率']].map(([metric, k, name]) => finalize({ metric, source_id: 'jcic-cbc', period, source_url: JCIC_PAGE, quality: 'official', fetched_at, expect: { areas: 2 },
    raw_summary: `財團法人金融聯合徵信中心 表四 房貸統計分析表-縣市別（流量），${name}`, rows: Object.entries(v).map(([area, x]) => ({ area, value: x[k], sample: x.n })) })));
}

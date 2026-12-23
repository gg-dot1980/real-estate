// 各行政區新承做房貸：聯徵中心表五（貸款、鑑價、成數、利率）與表十八（鑑價占成交價），兩市合計取自表四與表十七。季，2009Q1 起。
// 來源不列不到 10 筆的行政區，所以每一季的區數不一定相同，缺的區不補值。
import { finalize, ParseError } from './sources.mjs';
import { JCIC_PAGE, odsRows } from './mortgage.mjs';
import { CITIES, TAIPEI_DISTRICTS, NTPC_DISTRICTS } from '../src/registry.js';

const need = (c, msg) => { if (!c) throw new ParseError('loanarea: ' + msg); };
const LIST = { 台北市: TAIPEI_DISTRICTS, 新北市: NTPC_DISTRICTS }, FEW = 10, qn = p => +p.slice(0, 4) * 4 + +p.slice(5);
const BASIC = { n: '樣本數', loan: '平均授信額度(千元)', appraisal: '平均鑑估值(千元)', ltv: '核貸成數(%)-加權平均', rate: '平均貸款利率(%)' }, RATIO = { n: '樣本數', ratio: '鑑價成數(%)' };
export const LOAN_TABLES = {
  city: { file: '表四 房貸統計分析表-縣市別(流量)', cols: BASIC },
  area: { file: '表五 房貸統計分析表-鄉鎮市區別(流量)', cols: BASIC, area: true },
  cityRatio: { file: '表十七 房貸鑑估成數統計分析表-縣市別(流量)', cols: RATIO },
  areaRatio: { file: '表十八 房貸鑑估成數統計分析表-鄉鎮市區別(流量)', cols: RATIO, area: true },
};
export function findLoanTable(html, { file }) {
  const m = [...String(html).matchAll(/<a title='([^']*)' href='(fileRename\/fileRename\.aspx\?[\w=&;%]+)'/g)].find(([, title]) => title.startsWith(file + '.ods'));
  return m ? 'https://www.jcic.org.tw/main_ch/' + m[2].replace(/&amp;/g, '&') : null;
}
// 回傳 Map：「季|地區」→ 數值。
export function parseLoanTable(xml, { file, cols, area }) {
  const bare = s => String(s ?? '').replace(/\s/g, ''), rows = odsRows(xml), at = rows.findIndex(r => /^(資料)?期別$/.test(r[0]) && /^縣市別?$/.test(r[1])), head = (rows[at] || []).map(bare), out = new Map();
  need(at > 0 && bare(rows[0].join('')).startsWith(bare(file.replace(' ', '-'))), file + ' title or header not found');
  need(!area || head[2] === '行政區域', file + ' has no district column');
  const pos = Object.entries(cols).map(([k, name]) => { const i = head.indexOf(name); need(i > 0, `${file} has no column ${name}`); return [k, i]; });
  for (const r of rows.slice(at + 1)) {
    if (!CITIES.includes(r[1])) continue;
    const name = area ? r[2] : r[1], key = `${r[0]}|${name}`;
    need(/^\d{4}Q[1-4]$/.test(r[0]), 'bad period ' + r[0]); need(!area || LIST[r[1]].includes(name), `unknown district ${r[1]}${name}`); need(!out.has(key), 'repeated ' + key);
    out.set(key, Object.fromEntries(pos.map(([k, i]) => { const s = String(r[i] ?? '').replace(/,/g, ''); need(/^\d+(\.\d+)?$/.test(s), `${key} has a bad ${k}`); return [k, +s]; })));
  }
  return out;
}
// 四張表併成 季 → 地區 → 數值，並互相核對：同一格的筆數相同、成數等於貸款除以鑑價、各區相加等於全市（少掉的只能是不到 10 筆的區）。
export function mergeLoanTables({ city, area, cityRatio, areaRatio }) {
  const out = new Map();
  for (const [name, main, extra] of [['city', city, cityRatio], ['district', area, areaRatio]]) {
    need(main.size === extra.size, `${name} tables have ${main.size} and ${extra.size} rows`);
    for (const [key, v] of main) {
      const x = extra.get(key), [p, a] = key.split('|'); need(x?.n === v.n, `${key} differs between tables`);
      need(Math.abs(100 * v.loan / v.appraisal - v.ltv) < .1, `${key} ratio ${v.ltv} is not loan / appraisal`);
      if (!out.has(p)) out.set(p, {}); out.get(p)[a] = { ...v, ratio: x.ratio };
    }
  }
  const ps = [...out.keys()].sort(); need(ps.length && qn(ps.at(-1)) - qn(ps[0]) === ps.length - 1, 'quarters are not contiguous');
  for (const p of ps) for (const c of CITIES) {
    const at = out.get(p), all = at[c], have = LIST[c].filter(a => at[a]); need(all, `${p} has no ${c}`);
    const n = have.reduce((s, a) => s + at[a].n, 0), left = all.n - n; need(have.length && left >= 0 && left <= (LIST[c].length - have.length) * (FEW - 1), `${p} ${c}: districts add up to ${n}, not ${all.n}`);
    for (const k of ['loan', 'appraisal']) need(Math.abs(have.reduce((s, a) => s + at[a].n * at[a][k], 0) / n / all[k] - 1) < .01, `${p} ${c}: district ${k} does not average to the city`);
  }
  return new Map(ps.map(p => [p, out.get(p)]));
}
const METRIC = { district_loan_amount: [['loan', 'appraisal'], '表四、表五，平均授信額度與平均鑑估值'], district_loan_ratio: [['ltv', 'ratio'], '表四、表五核貸成數-加權平均，表十七、表十八鑑價成數'], district_loan_rate: [['rate'], '表四、表五，平均貸款利率'] };
export const LOAN_AREA_METRICS = Object.keys(METRIC);
export function buildLoanAreaBatches(parsed, { from, fetched_at }) {
  return [...parsed].filter(([p]) => p >= from).flatMap(([period, v]) => Object.entries(METRIC).map(([metric, [keys, note]]) => finalize({ metric, source_id: 'jcic-cbc', period, source_url: JCIC_PAGE, quality: 'official', fetched_at, expect: { areas: Object.keys(v).length },
    raw_summary: `財團法人金融聯合徵信中心 房貸統計分析表（流量）${note}。不到 ${FEW} 筆的行政區來源不列`,
    rows: Object.entries(v).flatMap(([area, x]) => keys.map(k => ({ area, ...(keys.length > 1 && { segment: k }), value: x[k], sample: x.n }))) })));
}

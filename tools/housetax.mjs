// 房屋稅使用類別：財政部財政資訊中心「財稅資訊地方稅統計表」表 22（件數）與表 19（稅額），兩市，104 年度起每年。
// 年度 N 是 N-1 年 7 月到 N 年 6 月。114 年度（2025）起依新制細分住家用八類，自住要設戶籍，所以自住與非自住不能和以前直接比。
import { finalize, ParseError } from './sources.mjs';
import { HOUSE_TAX_KINDS, HOUSE_TAX_SEGMENTS, HOUSE_TAX_NEW } from '../src/registry.js';

const need = (c, msg) => { if (!c) throw new ParseError(msg); };
const SITE = 'https://www.fia.gov.tw', book = id => `${SITE}/singlehtml/43?cntId=${id}`, file = id => `${SITE}/download/${id}`;
const pdf = (id, cases, amount) => ({ cases: { page: book(id), url: file(cases) }, amount: { page: book(id), url: file(amount) } });
const csv = (cases, amount) => ({ cases: { page: 'https://data.gov.tw/dataset/20341', url: file(cases), csv: true }, amount: { page: 'https://data.gov.tw/dataset/20338', url: file(amount), csv: true } });
// 2015、2016 只有開放資料的 CSV；之後讀 PDF，因為 2023 年度 CSV 的千分位是壞的。
export const HOUSE_TAX_FILES = {
  2015: csv('0e5171895ee9496384ec7545af129d99', '4dc2acf2cb884b0b99df8de3718bc779'),
  2016: csv('2ff5bea309fd4a1da332c5dca5b8fd0c', '42332084d88e481687149817d479ca23'),
  2017: pdf('fia_4118_43', 'fia_4843', 'fia_4706'),
  2018: pdf('fia_4698_43', 'fia_5612', 'fia_5609'),
  2019: pdf('fia_5448_43', '227bf4d4b8d74708bbbc6d804943548e', 'fia_6973'),
  2020: pdf('23fdf164997b451da1e6caea33bc28d9', '886ed33b34a44112952bbbbba8b268d8', '195014c1b8cd42fca94f3647abe8174c'),
  2021: pdf('2561d891cd864e7f8d2ee36741cfbe42', '117b9805b0764f789581528c3aaeb266', '814abc7f80024b719c89ef4e8255adfa'),
  2022: pdf('07e0a133bcaa46eba372770378d679a9', '705f54afac6b4f7280849997ebd8ef51', '0fa43e0a084a4f49a8448b8e41b6efbe'),
  2023: pdf('3bc34cfba3aa4bcfb83f45e6954e2372', '33341735a4824a5b84a97c5bb657add1', '672c6a24483d44b69a597a50035f5862'),
  2024: pdf('9efe346a459c449d8111084e20386759', '15cf914a9dfc4b35a88eb81c0fb308ae', '10780167c93b4964bef0a682c80902eb'),
  2025: pdf('0b1cd314ab8a4b779973ade9338d2248', 'fdce155cc42d42a08647b07960b63414', 'eb114e3c7ad34e439ac24628ad53921d'),
};
export const HOUSE_TAX_LIST = SITE + '/multiplehtml/43';
export const HOUSE_TAX_TABLES = {
  cases: { metric: 'house_tax_cases', kinds: 'home_tax_kind_cases', name: '表 22 房屋稅使用類別件數（件）' },
  amount: { metric: 'house_tax_amount', kinds: 'home_tax_kind_amount', name: '表 19 房屋稅使用類別稅額（千元）' },
};
const CITY = { 台北市: ['臺北市', 'Taipei City'], 新北市: ['新北市', 'New Taipei City'] };
const TAIL = { cases: ['營業減半', '非住家非營業用', '免稅'], amount: ['營業用減半', '非住家非營業用'] };
const HOME = y => y >= HOUSE_TAX_NEW ? ['全國單一自住用', '自住用(3戶以內)', '公益出租用', '出租申報', '房屋2年以內', '待銷售房屋超過2年', '起造人以外', '不計入全國總持有'] : y === 2024 ? ['自住用', '公益出租用', '非自住用'] : ['自住或公益出租用', '非自住用'];

// 名單頁只列最新的幾筆；回傳名單上晚於 after 的年度。
export function findHouseTaxBooks(html, after) {
  return [...String(html).matchAll(/singlehtml\/43\?cntId=(\w+)"[^>]*title='(\d{3})年財稅資訊地方稅統計表'/g)].map(m => [String(+m[2] + 1911), m[1]]).filter(([y]) => y > after).sort();
}
export function findHouseTaxPdf(html, table) {
  const m = String(html).match(new RegExp(`href="/download/(\\w+)"[^>]*title="[^"]*使用類別${table === 'cases' ? '件數' : '稅額'}統計表[^"]*\\.pdf"`)); need(m, `housetax: no ${table} PDF on the page`); return file(m[1]);
}

// Each row is a total and its share of the country, then a value and its share of the total for every category. The shares and the sum tie the numbers to their columns.
export function parseHouseTax(text, year, table) {
  const t = String(text).normalize('NFKC').replace(/\r/g, ''), flat = t.replace(/\s+/g, ''), y = +year, isCsv = /^\uFEFF?統計年度/.test(flat), out = {};
  if (isCsv) need(flat.includes('住家_自住或公益出租用') && flat.includes(table === 'cases' ? '合計_戶數' : '合計_稅額'), `housetax: not the ${year} ${table} file`);
  else {
    need(new RegExp(`${y - 1911}年度(臺閩地區)?房屋稅使用類別${table === 'cases' ? '(件數|戶數)' : '稅額'}統計表`).test(flat), `housetax: not the ${year} ${table} table`);
    for (const h of [...HOME(y), ...TAIL[table]]) need(flat.includes(h), `housetax: ${year} column ${h} not found`);
  }
  const homes = HOME(y).length, n = homes + 4 + (table === 'cases' ? 1 : 0);
  for (const [area, [zh, en]] of Object.entries(CITY)) {
    const rows = [...t.matchAll(isCsv ? new RegExp(`^"?${y - 1911}"?,"?${zh}"?,(.*)$`, 'gm') : new RegExp(`^[ \\t]*${zh}[ \\t]*([\\d,.% \\t]*)$(?:\\s*^[ \\t]*${en}[ \\t]*([\\d,.% \\t]*)$)?`, 'gm'))];
    need(rows.length === 1, `housetax: ${rows.length} rows for ${area}`);
    const v = isCsv ? rows[0][1].split(',').map(x => x.replace(/"/g, '').trim()) : `${rows[0][1]} ${rows[0][2] || ''}`.replace(/%/g, ' ').trim().split(/\s+/);
    // 表 22 最後另有「第 15 條第 1 項第 9 款」一欄（2017 年度的 PDF 沒有），是免稅與其他欄的一部分，不在合計內。
    need([n + 1, ...(table === 'cases' ? [n + 2] : [])].includes(v.length / 2) && v.every((x, i) => i % 2 ? /^\d+(\.\d+)?$/.test(x) : /^(\d+|\d{1,3}(,\d{3})+)$/.test(x)), `housetax: bad row for ${area}`);
    const num = v.map(x => +x.replace(/,/g, '')), total = num[0], parts = Array.from({ length: n }, (_, i) => num[2 + i * 2]);
    const sum = parts.reduce((a, b) => a + b, 0); need(Math.abs(sum - total) <= (table === 'amount' ? n : 0), `housetax: ${area} categories add up to ${sum}, not ${total}`); // 稅額各欄各自四捨五入到千元
    parts.forEach((x, i) => need(Math.abs(x / total * 100 - num[3 + i * 2]) < .0151, `housetax: ${area} share ${i + 1} does not match`));
    const add = l => l.reduce((a, b) => a + b, 0), cut = y >= HOUSE_TAX_NEW ? 3 : homes - 1;
    out[area] = { groups: [add(parts.slice(0, cut)), add(parts.slice(cut, homes)), ...parts.slice(homes)], kinds: y >= HOUSE_TAX_NEW ? parts.slice(0, homes) : null };
  }
  return out;
}
export function buildHouseTaxBatches(period, table, v, meta) {
  const T = HOUSE_TAX_TABLES[table], cities = Object.keys(CITY), segs = HOUSE_TAX_SEGMENTS.filter(s => table === 'cases' || s !== 'exempt');
  const make = (metric, key, names) => { const rows = cities.flatMap(area => names.map((segment, i) => ({ area, segment, value: v[area][key][i] })));
    return finalize({ metric, source_id: 'fia-tax', period, quality: 'official', published_at: null, ...meta, expect: { areas: 2, total: rows.reduce((s, r) => s + r.value, 0) },
      raw_summary: `財政部財政資訊中心 財稅資訊地方稅統計表 ${T.name}，${period - 1911} 年度${key === 'kinds' ? '，住家用八類' : ''}`, rows }); };
  return [make(T.metric, 'groups', segs), ...(v[cities[0]].kinds ? [make(T.kinds, 'kinds', HOUSE_TAX_KINDS)] : [])];
}

const textOf = buf => { try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('big5').decode(buf); } };
// Reads only the years the site does not have yet, table by table, plus newer books on the list page. --since reads again from that year.
export async function houseTaxPass({ get, pdfToText, sha256, since, fetched_at, enabled, actual }) {
  const out = { batches: [], releases: [], checks: [], notes: [] };
  if (!enabled) { out.notes.push('站台尚未提供 house_tax_cases 指標，房屋稅使用類別略過'); return out; }
  const page = async url => { const r = await get(url); if (r.status !== 200) throw new Error(r.error || 'HTTP ' + r.status); return r.buf; };
  const files = { ...HOUSE_TAX_FILES }, fail = (metric, period, e) => {
    out.checks.push({ metric, area: '_batch', period, status: 'unavailable', reason: ('fetch_or_parse_failed: ' + e.message).slice(0, 280) }); out.notes.push(`${period} ${metric} 失敗：${e.message}`); };
  try { for (const [y, id] of findHouseTaxBooks(textOf(await page(HOUSE_TAX_LIST)), Object.keys(files).at(-1))) files[y] = { cases: { page: book(id) }, amount: { page: book(id) } }; }
  catch (e) { out.notes.push('房屋稅新年度名單讀取失敗：' + e.message); }
  for (const [table, T] of Object.entries(HOUSE_TAX_TABLES)) {
    const have = [T.metric, T.kinds].map(actual);
    for (const [y, f] of Object.entries(files)) {
      if (since ? y < since.slice(0, 4) : y <= (have[0] || '') && (+y < HOUSE_TAX_NEW || y <= (have[1] || ''))) continue;
      try {
        const buf = await page(f[table].url || findHouseTaxPdf(textOf(await page(f[table].page)), table));
        out.batches.push(...buildHouseTaxBatches(y, table, parseHouseTax(f[table].csv ? textOf(buf) : pdfToText(buf), y, table), { source_url: f[table].page, raw_sha256: sha256(buf), fetched_at }));
      } catch (e) { fail(T.metric, y, e); }
    }
  }
  const years = [...new Set(out.batches.map(b => b.period))].sort();
  out.notes.push(years.length ? `房屋稅使用類別 ${years[0]} 至 ${years.at(-1)}，${out.batches.length} 批` : '房屋稅使用類別沒有新的年度');
  return out;
}

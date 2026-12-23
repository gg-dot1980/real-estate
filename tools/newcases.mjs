// 預售新案：建商銷售前向地政局申報備查的建案數與總戶數，依申報季（RE-029）。
// 兩市季報是主要來源。新北季報只出到 2025Q2，之後改用內政部「預售備查建案」清冊逐案計算，另存指標，不和季報混用。
// Pure functions: text in, batches out.
import { NTPC_DISTRICTS, TAIPEI_DISTRICTS } from '../src/registry.js';
import { finalize, ParseError, sha256 } from './sources.mjs';
import { earlierTotals } from './presale.mjs';

const need = (c, msg) => { if (!c) throw new ParseError('newcases: ' + msg); };
const n = s => +String(s).replace(/,/g, ''), sum = a => a.reduce((x, y) => x + y, 0);
const roc = s => `${+s.slice(0, 3) + 1911}Q${s.at(-1)}`, toRoc = p => `${+p.slice(0, 4) - 1911}${p.slice(4)}`; // 114Q3 ↔ 2025Q3
const back = (q, k) => { const t = +q.slice(0, 4) * 4 + +q[5] - 1 - k; return `${Math.floor(t / 4)}Q${t % 4 + 1}`; };
const ints = l => /^[\d,\s]+$/.test(l) ? l.trim().split(/\s+/).map(n) : null;

// 建案資訊動態季報: every report since 110Q3 on one page. The titles of the summaries end in 摘要.
export const NEWCASE_TAIPEI = 'https://land.gov.taipei/cp.aspx?n=17F8A9BC695A6843';
export function parseTaipeiReportList(html) {
  const out = new Map();
  for (const m of String(html).matchAll(/<a href="(https:\/\/www-ws\.gov\.taipei\/[^"]+\.pdf)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const t = m[2].replace(/<[^>]*>|&nbsp;|\s/g, '').match(/^臺北市(\d{3})年第([1-4])季預售建案資訊動態季報$/);
    if (t) out.set(roc(t[1] + 'Q' + t[2]), m[1]);
  }
  return [...out].map(([period, url]) => ({ period, url })).sort((a, b) => a.period < b.period ? -1 : 1);
}
// → { period, published_at, total, rows, homes: null | { period: { q, half, year } } }
export function parseTaipeiReport(text, period) {
  const all = String(text).normalize('NFKC'), flat = all.replace(/\s+/g, ''), me = toRoc(period), before = toRoc(back(period, 1));
  const lines = all.split('\n').map(l => l.trim()), at = lines.findIndex(l => new RegExp(`^表\\s*\\d\\s*、?\\s*${me.slice(0, 3)}\\s*年第\\s*${me.at(-1)}\\s*季預售建案資訊-12\\s*行政區`).test(l));
  need(at >= 0, `district table of ${period} not found`);
  const end = lines.findIndex((l, i) => i > at && l.startsWith('資料來源')), body = lines.slice(at + 1, end).filter(Boolean), first = period === '2021Q3', rows = new Map();
  need(end > at, 'district table has no end'); need(first || body.join('').includes(me) && body.join('').includes(before), 'district table columns');
  body.forEach((l, i) => {
    const area = l.match(/^(全市|\S\S區)/)?.[1]; if (!area) return;
    need(!rows.has(area), 'duplicate ' + area);
    // The count of each kind and the total stand on the line above the name, the previous quarter on the line below.
    const cur = ints(body[i - 1].replace(/^件數/, ''));
    need(cur?.length === 4 && cur[3] === cur[0] + cur[1] + cur[2], `${area}: ${body[i - 1]}`);
    rows.set(area, cur[3]);
  });
  // A district without cases in both quarters is left out (named in a note under the table); the city total below proves it.
  need(rows.has('全市') && rows.size >= 8 && [...rows.keys()].every(a => a === '全市' || TAIPEI_DISTRICTS.includes(a)), `district table has ${rows.size} of 13 rows`);
  const at0 = a => rows.get(a) ?? 0;
  const total = rows.get('全市'), said = flat.match(first ? /第3季全市預售建案資訊申報件數(\d+)件/ : /全市申報備查的預售建案共計?(\d+)案/) || flat.match(/全市預售建案申報資訊總計(\d+)件/);
  need(sum(TAIPEI_DISTRICTS.map(at0)) === total, `districts do not add up to ${total}`);
  need(said && +said[1] === total, `text says ${said?.[1]}, table ${total}`);
  const pub = flat.match(/(?:發布|發稿)日期:?(\d{3})年(\d{1,2})月(\d{1,2})日/);
  return { period, published_at: pub ? `${+pub[1] + 1911}-${pub[2].padStart(2, '0')}-${pub[3].padStart(2, '0')}` : null, total,
    rows: TAIPEI_DISTRICTS.map(area => ({ area, value: at0(area) })), homes: parseHomes(all, period) };
}
// 總戶數 is only in reports since 2025Q3: this quarter, the one before and a year ago, each with its two- and four-quarter sums.
function parseHomes(all, period) {
  const at = all.search(/表\s*2\s*、[^\n]*預售屋申報備查總戶數統計/); if (at < 0) { need(period < '2025Q3', 'total homes not found'); return null; }
  const t = all.slice(at, at + all.slice(at).search(/資料來源/)), v = [...t.matchAll(/數值\s+([\d,]+)\s+([\d,]+)\s+([\d,]+)/g)], ps = [period, back(period, 1), back(period, 4)];
  need(v.length === 3 && ps.every(p => t.replace(/\s/g, '').includes(`(${toRoc(p)})`)), 'total homes: table layout');
  const said = all.replace(/\s+/g, '').match(/申報備查總戶數共計([\d,]+)戶/); need(said && n(said[1]) === n(v[0][1]), 'total homes: text and table differ');
  return Object.fromEntries(ps.map((p, i) => [p, { q: n(v[i][1]), half: n(v[i][2]), year: n(v[i][3]) }]));
}

export const NEWCASE_NTPC = 'https://i.land.ntpc.gov.tw/iland/index.php/market-analysis/rp/pre-sale-qr';
// One row per report; 111Q4 is split over several files and the table is in one of them.
export function parseNtpcReportList(html) {
  const out = [];
  for (const row of String(html).split(/<tr[ >]/)) {
    const t = row.replace(/<[^>]*>|&nbsp;/g, ' ').match(/(\d{3})年第([1-4])季(?!\s*-)/), urls = [...row.matchAll(/href="(\/iland\/images\/[^"]+\.pdf)"/g)].map(m => new URL(m[1].replace(/&amp;/g, '&'), NEWCASE_NTPC).href);
    if (t && urls.length) out.push({ period: roc(t[1] + 'Q' + t[2]), urls });
  }
  return out.sort((a, b) => a.period < b.period ? -1 : 1);
}
// → [{ period, total: [cases, homes], rows: [[area, cases, homes]] }] for the report's quarter and the one before, or null when the table is a picture.
export function parseNtpcReport(text, period) {
  const lines = String(text).normalize('NFKC').split('\n').map(l => l.trim()).filter(Boolean), at = lines.findIndex(l => /各行政區預售屋建案資訊申報一覽表/.test(l));
  need(at >= 0, `district table of ${period} not found`);
  need(lines[at].replace(/\s/g, '').includes(`${toRoc(period).slice(0, 3)}年第${period[5]}季`), 'table is not ' + period);
  const got = new Map();
  for (let i = at + 1; i < lines.length && !/^資料來源/.test(lines[i]); i++) {
    const m = lines[i].match(/^(全市|\S\S區)\s+(.*)$/); if (!m) continue;
    need(!got.has(m[1]), 'duplicate ' + m[1]);
    const flat = m[2].split(/\s+/).filter(x => /^[\d,]+$/.test(x)).map(n);
    // Cases are added up from the kinds: in 2024Q2 the 總件數 of 樹林區 (2) misses its 1 non-residential case, and only 3 fits the city total.
    if (flat.length === 8) got.set(m[1], [[flat[0] + flat[2], flat[6]], [flat[1] + flat[3], flat[7]]]);
    else { // Until 111Q3 the two quarters stand above and below the name.
      const a = ints(lines[i - 1]), b = ints(lines[i + 1]); need(a?.length === 6 && b?.length === 6, `${m[1]}: ${lines[i]}`);
      got.set(m[1], [a, b].map(v => [sum(v.slice(0, 4)), v[5]]));
    }
  }
  if (!got.size) return null;
  // The 2022 reports leave out districts without cases; the city totals prove that nothing else is missing.
  need(got.has('全市') && got.size >= 15 && [...got.keys()].every(a => a === '全市' || NTPC_DISTRICTS.includes(a)), `district table has ${got.size} of 30 rows`);
  return [back(period, 1), period].map((p, i) => ntpcQuarter(p, got.get('全市')[i], a => got.get(a)?.[i] ?? [0, 0]));
}
function ntpcQuarter(period, total, of) {
  const rows = NTPC_DISTRICTS.map(a => [a, ...of(a)]);
  for (const k of [1, 2]) need(sum(rows.map(r => r[k])) === total[k - 1], `${period} districts add up to ${sum(rows.map(r => r[k]))}, not ${total[k - 1]}`);
  return { period, total, rows };
}
// The tables of 2023Q4, 2024Q3 and 2024Q4 are pictures. The next report repeats 2023Q4 and 2024Q4 as text; 2024Q3 was read from the picture (page 10) and adds up to both printed city totals.
const READ = { 板橋區: [4, 316], 土城區: [4, 461], 中和區: [4, 662], 永和區: [2, 276], 新莊區: [1, 35], 泰山區: [1, 189], 五股區: [1, 71], 林口區: [12, 1242], 三重區: [9, 1474], 蘆洲區: [3, 100], 新店區: [3, 758], 樹林區: [2, 78], 三峽區: [1, 38], 鶯歌區: [3, 231], 淡水區: [2, 2265], 八里區: [3, 328] };
export const NEWCASE_READ = { '2024Q3': () => ntpcQuarter('2024Q3', [55, 8524], a => READ[a] ?? [0, 0]) };

// 內政部 預售備查建案: every case filed since 2021-07, made anew on the 1st of each month. f = 新北市.
export const NEWCASE_LIST = 'https://plvr.land.moi.gov.tw/Download?type=zip&PayType=saleremark&fileName=lvr_buildcasecsv.zip';
export const NEWCASE_LIST_FILE = 'f_lvr_buildcase.csv';
const DATE = /^1\d\d(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/;
// The case number holds the filing date, one letter per digit, last digit first (…PJPHGG… = 1100705). It equals 申報備查日期 in every row that has both, so it can stand in for a missing date.
export function caseNumberDate(id) {
  const s = String(id).trim(); if (!/^[A-Z]{6}[A-Z]{6}[A-Z]{3}\d\d[A-Z]{2}$/.test(s)) return null;
  const d = [...s.slice(6, 12)].map((c, i) => c.charCodeAt(0) - 75 + i); // 0 is K, J, I, H, G, F from the first place to the sixth
  const t = '1' + d.reverse().join(''); return d.every(x => x >= 0 && x <= 9) && DATE.test(t) ? t : null;
}
// The file does not quote commas and line breaks inside a field, so a record is found by its district and read by content, not by column number.
export function parseCaseList(csv) {
  const lines = String(csv).replace(/^\uFEFF/, '').split(/\r?\n/); need(/^鄉鎮市區,建案名稱,坐落街道,起造人,層棟戶數,.*申報備查日期,銷售期間/.test(lines[0]) && lines[1].startsWith('TOWN,'), 'case list: header changed');
  const recs = []; for (const l of lines.slice(2)) if (NTPC_DISTRICTS.includes(l.split(',')[0])) recs.push(l); else if (l) { need(recs.length, 'case list: first row'); recs[recs.length - 1] += l; }
  const cases = [], undated = []; let filled = 0, both = 0;
  for (const r of recs) {
    const f = r.split(','), sale = f.findIndex(x => /^(自售|代銷)[:：]/.test(x)); need(sale > 5, 'case list: ' + r.slice(0, 60));
    const homes = f.slice(4, sale).find(x => /^\d+$/.test(x.trim())), date = f[sale - 1].trim(), id = caseNumberDate(f.at(-1));
    need(homes != null && (!date || DATE.test(date)), 'case list: ' + r.slice(0, 60));
    if (date && id) { need(date === id, `case number says ${id}, not ${date}`); both++; }
    const d = date || id; if (!d) { undated.push(+homes); continue; }
    if (!date) filled++;
    cases.push({ area: f[0], homes: +homes, month: `${+d.slice(0, 3) + 1911}-${d.slice(3, 5)}`, period: `${+d.slice(0, 3) + 1911}Q${Math.ceil(+d.slice(3, 5) / 3)}`, line: r });
  }
  need(both > 100, 'case list: case numbers no longer hold the date');
  return { cases, undated: undated.length, filled };
}

const batch = (metric, source_id, period, rows, d, what) => finalize({ metric, source_id, period, source_url: d.url, quality: 'official', fetched_at: d.fetched_at, published_at: d.published_at ?? null, raw_sha256: d.raw_sha256,
  source_version: `${d.version}-${d.raw_sha256.slice(0, 12)}`, expect: { areas: rows.length, ...(rows.length > 1 ? { total: sum(rows.map(r => r.value)) } : {}) }, raw_summary: what, rows });
// docs: parsed reports plus { url, raw_sha256 }, oldest first.
export function buildTaipeiCases(docs, { from, fetched_at }) {
  const out = docs.filter(d => d.period >= from).map(d => batch('taipei_presale_cases', 'taipei-land', d.period, d.rows, { ...d, fetched_at, version: 'taipei-newcase-' + d.period }, `臺北市地政局 ${d.period} 預售建案資訊動態季報；申報備查 ${d.total} 案，12 區`));
  const withHomes = docs.filter(d => d.homes), direct = new Map(withHomes.map(d => [d.period, d]));
  if (withHomes.length) for (const [p, value] of [...earlierTotals(withHomes.map(d => ({ totals: d.homes })))].sort((a, b) => a[0] < b[0] ? -1 : 1)) if (p >= from) {
    const own = direct.get(p), d = own || withHomes.find(x => x.homes[p]) || withHomes[0];
    out.push(batch('taipei_presale_homes', 'taipei-land', p, [{ area: '台北市', value }], { ...d, published_at: own ? d.published_at : null, fetched_at, version: 'taipei-newcase-' + d.period }, `臺北市地政局 ${d.period} 預售建案資訊動態季報；申報備查總戶數${own || d.homes[p] ? '' : '，由累計半年與累計一年戶數推得'}`));
  }
  return out;
}
const split = (d, metrics, source, version, what) => metrics.map((m, k) => batch(m, source, d.period, d.rows.map(r => ({ area: r[0], value: r[k + 1] })), { ...d, version }, what));
// quarters: { period, total, rows, url, raw_sha256, published_at, report }, one per quarter.
export const buildNtpcCases = (quarters, { from, fetched_at }) => quarters.filter(q => q.period >= from).flatMap(q => split({ ...q, fetched_at }, ['ntpc_presale_cases', 'ntpc_presale_homes'], 'ntpc-land', 'ntpc-newcase-' + q.report,
  `新北市地政局 ${q.report} 預售建案資訊動態季報；申報備查 ${q.total[0]} 件、${q.total[1]} 戶，29 區${NEWCASE_READ[q.period] ? '，原表為圖片，人工判讀並與全市總數核對' : ''}`));
// Only quarters that ended before the file was made. The hash covers the quarter's own rows, so a quarter that did not change is a replay next month.
export function buildCaseList(list, { from, to, fetched_at }) {
  const out = [], periods = [...new Set(list.cases.map(c => c.period))].filter(p => p >= from && p <= to).sort();
  for (const period of periods) {
    const mine = list.cases.filter(c => c.period === period), rows = NTPC_DISTRICTS.map(a => { const v = mine.filter(c => c.area === a); return [a, v.length, sum(v.map(c => c.homes))]; });
    out.push(...split({ period, rows, url: NEWCASE_LIST, raw_sha256: sha256(mine.map(c => c.line).join('\n')), fetched_at }, ['ntpc_presale_list_cases', 'ntpc_presale_list_homes'], 'moi-lvr', 'moi-buildcase', `內政部預售備查建案清冊，依申報備查日期歸季；${mine.length} 案`));
  }
  return out;
}

const lastMonth = q => `${q.slice(0, 4)}-${String(+q[5] * 3).padStart(2, '0')}`;
// Default: a report the site does not have yet, else the newest Taipei one again; the last 8 quarters of the case list, whose missing dates are filled in later.
// With --since: everything from that quarter on. Each source fails on its own.
export async function newcasePass({ get, pdfToText, unzip, since, now, fetched_at, enabled, actual, expectedAt, quarterOf, thisMonth }) {
  const out = { batches: [], releases: [], checks: [], notes: [] };
  if (!enabled) { out.notes.push('站台尚未提供 taipei_presale_cases 指標，預售新案略過'); return out; }
  const read = async u => { const r = await get(u); if (r.status !== 200) throw new Error(`${u}: ${r.error || 'HTTP ' + r.status}`); return r.buf; };
  const from = since ? quarterOf(since) : null, note = 'expected_at 為估計';
  const part = async (source_id, metrics, name, fn) => {
    const next = actual(metrics[0]) ? back(actual(metrics[0]), -1) : '2021Q3';
    try { await fn(next); } catch (e) {
      for (const metric of metrics) out.checks.push({ source_id, metric, area: '_batch', period: next, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message.slice(0, 200) });
      out.notes.push(`${name}失敗：${e.message}`);
    }
  };
  await part('taipei-land', ['taipei_presale_cases', 'taipei_presale_homes'], '台北預售新案', async next => {
    const list = parseTaipeiReportList((await read(NEWCASE_TAIPEI)).toString('utf8')); need(list.length, 'no Taipei report listed');
    const docs = []; for (const it of list.filter((i, k) => since || i.period >= next || k === list.length - 1)) { const buf = await read(it.url); docs.push({ ...parseTaipeiReport(pdfToText(buf), it.period), url: NEWCASE_TAIPEI, raw_sha256: sha256(buf) }); }
    const last = docs.at(-1), after = back(last.period, -1);
    out.batches.push(...buildTaipeiCases(docs, { from: from ?? docs[0].period, fetched_at }));
    for (const metric of ['taipei_presale_cases', 'taipei_presale_homes']) {
      out.releases.push({ source_id: 'taipei-land', metric, period: last.period, expected_at: expectedAt('taipei-land', last.period), published_at: last.published_at, note }, { source_id: 'taipei-land', metric, period: after, expected_at: expectedAt('taipei-land', after), note });
      if (new Date(expectedAt('taipei-land', after)) <= now) out.checks.push({ source_id: 'taipei-land', metric, area: '_batch', period: after, status: 'missing', reason: 'not_published' });
    }
    out.notes.push(`台北預售新案到 ${last.period}`);
  });
  await part('ntpc-land', ['ntpc_presale_cases', 'ntpc_presale_homes'], '新北預售新案季報', async next => {
    const list = parseNtpcReportList((await read(NEWCASE_NTPC)).toString('utf8')); need(list.length, 'no New Taipei report listed');
    // The first row covers three quarters in one sum; its last quarter is in the next report.
    const todo = list.filter(i => i.period > '2022Q1' && (since || i.period >= next)), quarters = new Map();
    for (const it of todo) {
      let got; for (const url of it.urls) { const buf = await read(url), text = pdfToText(buf); if (it.urls.length === 1 || text.includes('申報一覽表')) { got = { text, url, raw_sha256: sha256(buf) }; break; } }
      need(got, it.period + ' table file not found');
      const src = { url: got.url, raw_sha256: got.raw_sha256, report: it.period }, qs = parseNtpcReport(got.text, it.period) || (NEWCASE_READ[it.period] ? [NEWCASE_READ[it.period]()] : []);
      // A quarter's own report counts; the next one only fills in for a table that was a picture. (The 2025Q2 report repeats 2025Q1 with the non-residential cases of 2024Q4, so 汐止區 has 1 case with 0 homes.)
      for (const q of qs) { const old = quarters.get(q.period); if (!old) quarters.set(q.period, { ...q, ...src }); else if (JSON.stringify(old.rows) !== JSON.stringify(q.rows)) out.notes.push(`新北 ${q.period} 的分區數字，${it.period} 季報和原季報不同，採原季報`); }
      if (!qs.length) out.notes.push(`新北 ${it.period} 的分區表是圖片`);
    }
    for (const it of todo) if (!quarters.has(it.period)) for (const metric of ['ntpc_presale_cases', 'ntpc_presale_homes']) out.checks.push({ source_id: 'ntpc-land', metric, area: '_batch', period: it.period, status: 'unavailable', reason: 'district table is a picture' });
    out.batches.push(...buildNtpcCases([...quarters.values()].sort((a, b) => a.period < b.period ? -1 : 1), { from: from ?? next, fetched_at }));
    out.notes.push(`新北預售新案季報最新一份是 ${list.at(-1).period}，讀取 ${todo.length} 份`);
  });
  await part('moi-lvr', ['ntpc_presale_list_cases', 'ntpc_presale_list_homes'], '新北預售備查建案清冊', async () => {
    const buf = await read(NEWCASE_LIST), list = parseCaseList(unzip(buf, [NEWCASE_LIST_FILE])[NEWCASE_LIST_FILE]), latest = list.cases.reduce((m, c) => c.month > m ? c.month : m, '');
    let to = back(quarterOf(thisMonth), 1); if (latest < lastMonth(to)) to = back(to, 1); // the file is from before the quarter ended
    out.batches.push(...buildCaseList(list, { from: from ?? back(to, 7), to, fetched_at }));
    const after = back(to, -1), due = `${back(after, -1).slice(0, 4)}-${String(+back(after, -1)[5] * 3 - 2).padStart(2, '0')}-02T09:30:00Z`;
    for (const metric of ['ntpc_presale_list_cases', 'ntpc_presale_list_homes']) { out.releases.push({ source_id: 'moi-lvr', metric, period: after, expected_at: due, note: '清冊每月 1 日重新產製' }); if (new Date(due) <= now) out.checks.push({ source_id: 'moi-lvr', metric, area: '_batch', period: after, status: 'missing', reason: 'not_published' }); }
    out.notes.push(`新北預售備查建案清冊到 ${to}，${list.cases.length} 案，另有 ${list.undated} 案沒有備查日期未計入`);
  });
  return out;
}

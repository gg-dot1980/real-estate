// 買方輪廓（RE-026）：新承做購屋貸款的借款人年齡、年收入與房屋屋齡，按季，只到縣市層級。
// 全國取自聯徵中心公開的 ODS（表三、表七、表十九）；兩市只有「住宅貸款統計查詢網」查得到，那是一般的網頁表單，不需登入或驗證碼。
import { finalize, ParseError, expectedAt } from './sources.mjs';
import { JCIC_PAGE, JCIC_FIRST, odsRows } from './mortgage.mjs';
import { quarterOf, nextQuarter } from './lvr.mjs';
import { BUYER_GROUPS } from '../src/registry.js';

const need = (c, msg) => { if (!c) throw new ParseError(msg); };
export const QUERY_URL = 'https://member.jcic.org.tw/main_member/MorgageQuery.aspx';
const FIELD = 'ctl00$ContentPlaceHolder1$', CITY_CODE = { 台北市: 'A', 新北市: 'F' };
// table：全國 ODS 的表名；field：查詢網的欄位；pad：查詢網選項值的位數。
export const BUYER_KINDS = {
  buyer_age: { table: '表三 房貸統計分析表-年齡別 (流量)', head: '年齡', field: 'F_PERSON_AGE', pad: 2, name: '借款人年齡' },
  buyer_income: { table: '表十九 房貸統計分析表-年收入(流量)', head: '年收入(萬)', field: 'F_PERSON_INCOME', pad: 3, name: '借款人年收入' },
  buyer_home_age: { table: '表七 房貸統計分析表-屋齡 (流量)', head: '屋齡', field: 'F_BUILDING_AGE', pad: 2, name: '房屋屋齡' },
};
const qn = p => +p.slice(0, 4) * 4 + +p.slice(5), count = s => { const v = String(s ?? '').replace(/,/g, ''); need(/^\d+$/.test(v), 'buyers: bad count ' + String(s).slice(0, 20)); return +v; };
const contiguous = (ps, tag) => need(ps.length && qn(ps.at(-1)) - qn(ps[0]) === ps.length - 1, tag + ': quarters are not contiguous');
const unescape = s => String(s).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

export function findBuyerTable(html, metric) {
  const at = String(html).indexOf(`<a title='${BUYER_KINDS[metric].table}.ods`), m = at >= 0 && String(html).slice(at).match(/^<a title='[^']*' href='(fileRename\/fileRename\.aspx\?[\w=&;%]+)'/);
  return m ? 'https://www.jcic.org.tw/main_ch/' + unescape(m[1]) : null;
}
// 全國各組筆數。來源的組距較細，併成 BUYER_GROUPS。holes 是某季缺了哪一列（其他季有），由 fillHoles 處理。
export function parseBuyerOds(xml, metric) {
  const kind = BUYER_KINDS[metric], rows = odsRows(xml), at = rows.findIndex(r => r[0] === '期別' && r[1] === kind.head), groups = BUYER_GROUPS[metric], out = new Map(), seen = new Set(), bins = new Map(), holes = new Map();
  need(at > 0 && rows[at][2] === '樣本數' && /\(流量\)/.test(rows[0].join('')), `${metric}: title or header not found`);
  for (const r of rows.slice(at + 1)) {
    if (!r[0]) continue;
    need(/^\d{4}Q[1-4]$/.test(r[0]), `${metric}: bad period ${r[0].slice(0, 20)}`);
    const m = unescape(r[1]).match(/^(?:(\d+)-(\d+)|>(\d+))$/); need(m, `${metric}: bad group ${r[1].slice(0, 20)}`);
    const lo = +(m[1] ?? m[3]), hi = m[2] ? +m[2] : Infinity, g = Object.entries(groups).find(([, [a, b]]) => lo >= a && hi <= (b ?? Infinity));
    need(g, `${metric}: ${r[1]} does not fit a group`); need(!seen.has(r[0] + r[1]), `${metric}: repeated ${r[0]} ${r[1]}`); seen.add(r[0] + r[1]); bins.set(r[1], g[0]);
    if (!out.has(r[0])) out.set(r[0], Object.fromEntries(Object.keys(groups).map(k => [k, null])));
    const v = out.get(r[0]); v[g[0]] = (v[g[0]] ?? 0) + count(r[2]);
  }
  contiguous([...out.keys()].sort(), metric);
  for (const [p, v] of out) {
    need(!Object.values(v).includes(null), `${metric}: ${p} has an empty group`);
    const miss = [...bins].filter(([b]) => !seen.has(p + b)); if (miss.length) holes.set(p, miss.map(([, g]) => g));
  }
  return { rows: out, holes };
}
const sum = v => Object.values(v).reduce((a, b) => a + b, 0);
// 三張全國表的樣本相同，每季總筆數應該一致。來源偶爾漏列一組（2012Q1 的 75-80 歲、2022Q4 的 400 萬以上、2025Q2 的 0-20 萬），
// 只漏一組時，差額就是那一組的筆數；其他不一致一律拒收。
export function fillHoles(parsed) {
  const list = Object.entries(parsed), out = {}, quarters = [...list[0][1].rows.keys()].sort().join();
  for (const [metric, { rows, holes }] of list) {
    need([...rows.keys()].sort().join() === quarters, `${metric}: different quarters from ${list[0][0]}`);
    out[metric] = new Map([...rows].map(([p, v]) => {
      const total = Math.max(...list.map(([, x]) => sum(x.rows.get(p)))), short = total - sum(v), hole = holes.get(p) ?? [];
      if (!short) return [p, v];
      need(hole.length === 1, `${metric}: ${p} is ${short} short of the other tables`); return [p, { ...v, [hole[0]]: v[hole[0]] + short }];
    }));
  }
  return out;
}

// ---------- 查詢網 ----------
export const isQueryPage = html => String(html).includes(`name="${FIELD}F_PERSON_AGE_S"`) && String(html).includes('__VIEWSTATE');
export function lastQueryQuarter(html) {
  const s = String(html).match(/F_DATA_PERIOD_E"[\s\S]*?<\/select>/)?.[0] ?? '', q = [...s.matchAll(/value="(\d{4}Q[1-4])"/g)].map(m => m[1]).sort();
  need(q.length, 'query: no quarters listed'); return q.at(-1);
}
// 進階條件（年齡、收入、屋齡）只有在頁面的「進階」區塊展開時才生效，展開狀態由 RadPane2_ClientState 帶回伺服器。
const OPEN = JSON.stringify({ _originalWidth: '', _originalHeight: '18%', _collapsedDirection: 1, _scrollLeft: 0, _scrollTop: 0, _expandedSize: 0, width: 1200, height: 357, collapsed: false, contentUrl: '', minWidth: 20, maxWidth: 10000, minHeight: 20, maxHeight: 10000, locked: false });
export function queryForm(html, { city, from, to, metric, group }) {
  const f = new URLSearchParams();
  for (const m of String(html).matchAll(/<input type="hidden" name="([^"]+)" id="[^"]*" value="([^"]*)"/g)) f.set(unescape(m[1]), unescape(m[2]));
  const v = { F_DATA_TYPE: '1', F_DATA_PERIOD_S: from, F_DATA_PERIOD_E: to, F_BUILDING_CITY: CITY_CODE[city], F_BUILDING_CLASS: '00', F_STATISTICS: '1', F_PERSON_EDUCATION: '00', F_BUILDING_AGE_S: '00', F_BUILDING_AGE_E: 'ZZ', F_PERSON_GENDER: '0', F_PERSON_AGE_S: '00', F_PERSON_AGE_E: 'ZZ', F_PERSON_INCOME_S: '00', F_PERSON_INCOME_E: 'ZZ', bt_Query: '查詢' };
  if (metric) {
    const { field, pad } = BUYER_KINDS[metric], [a, b] = BUYER_GROUPS[metric][group], code = n => String(n).padStart(pad, '0');
    v[field + '_S'] = code(a); v[field + '_E'] = b == null ? 'ZZ' : code(b); v.bt_Query = '進階查詢';
    f.set('ctl00_ContentPlaceHolder1_RadPane2_ClientState', OPEN);
  }
  for (const [k, x] of Object.entries(v)) f.set(FIELD + k, x);
  return f.toString();
}
// 結果表：期別 → 樣本數。第一列「資料期間統計」是整段期間的合計，拿來核對。
export function parseQueryResult(html, { from, to }) {
  const s = String(html), at = s.indexOf('_gvPaging"'), out = new Map(); let total = null; need(at > 0, 'query: no result table');
  for (const [, tr] of s.slice(at).matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const n = tr.match(/gvPaging_MG_COUNT_\d+">([^<]*)</)?.[1]; if (n == null) continue;
    const c = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => unescape(m[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, '')), p = c[1];
    if (p === '資料期間統計') { total = count(n); continue; }
    need(/^\d{4}Q[1-4]$/.test(p) && c[2] === '平均數' && !out.has(p), 'query: unexpected row ' + String(p).slice(0, 20)); out.set(p, count(n));
  }
  const ps = [...out.keys()].sort(); contiguous(ps, 'query'); need(ps[0] === from && ps.at(-1) === to, `query: asked ${from}-${to}, got ${ps[0]}-${ps.at(-1)}`);
  if (total != null) need([...out.values()].reduce((a, b) => a + b, 0) === total, 'query: quarters do not add up to the total');
  return out;
}

// 查詢網由多台伺服器輪流服務，表單狀態只有發出它的那一台認得；換了一台會回 404 頁面，這時重開一次查詢頁再送。
export const pause = { ms: 500 };
async function openQuery(fetchImpl, wait = ms => new Promise(r => setTimeout(r, ms))) {
  let page, jar;
  const send = async body => {
    const res = await fetchImpl(QUERY_URL, { method: body ? 'POST' : 'GET', body, signal: AbortSignal.timeout(120e3), headers: { 'user-agent': 'housing-observatory-fetch/1.0', ...(jar?.size && { cookie: [...jar].map(c => c.join('=')).join('; ') }), ...(body && { 'content-type': 'application/x-www-form-urlencoded', referer: QUERY_URL }) } });
    for (const c of res.headers.getSetCookie?.() ?? []) { const [k, ...v] = c.split(';')[0].split('='); jar.set(k, v.join('=')); }
    return { status: res.status, html: await res.text() };
  };
  const open = async () => { jar = new Map(); const r = await send(); need(r.status === 200 && isQueryPage(r.html), `query: HTTP ${r.status}, form not found`); page = r.html; };
  await open();
  return { last: () => lastQueryQuarter(page), ask: async o => {
    let why;
    for (let i = 0; i < 4; i++) {
      await wait(pause.ms * (i ? 4 : 1));
      try { if (i) await open(); const r = await send(queryForm(page, o)); need(r.status === 200 && isQueryPage(r.html), `query: HTTP ${r.status}, no result page`); return parseQueryResult(r.html, o); } catch (e) { why = e; }
    }
    throw why;
  } };
}
// 各組相加應等於全市總筆數。實測只有新北 2026Q1 三個項目都少同一筆，加了進階條件就查不到它，來源沒有說明原因。
// 所以容許少 UNLISTED 筆以內，記在 notes；多出來或少更多都拒收。
const UNLISTED = 9;
export async function readCities(query, { from, to, notes = [] }) {
  const out = Object.fromEntries(Object.keys(BUYER_KINDS).map(m => [m, {}]));
  for (const city of Object.keys(CITY_CODE)) {
    const all = await query.ask({ city, from, to });
    for (const metric of Object.keys(BUYER_KINDS)) {
      const got = {}; for (const group of Object.keys(BUYER_GROUPS[metric])) got[group] = await query.ask({ city, from, to, metric, group });
      out[metric][city] = new Map([...all].map(([p, total]) => {
        const v = Object.fromEntries(Object.entries(got).map(([g, m]) => [g, m.get(p)]));
        const short = total - sum(v); if (short > 0 && short <= UNLISTED) notes.push(`${metric} ${city} ${p} 有 ${short} 筆不在任何一組`);
        need(short >= 0 && short <= UNLISTED, `${metric}: ${city} ${p} groups add up to ${sum(v)}, the city has ${total}`); return [p, v];
      }));
    }
  }
  return out;
}
export function buildBuyerBatches(national, cities, { from, to, fetched_at }) {
  return Object.entries(BUYER_KINDS).flatMap(([metric, { name, table }]) => [...national[metric]].filter(([p]) => p >= from && p <= to).sort().map(([period, nation]) => {
    const areas = { 台北市: cities[metric]['台北市'].get(period), 新北市: cities[metric]['新北市'].get(period), 全國: nation };
    need(Object.keys(nation).every(g => areas.台北市[g] + areas.新北市[g] <= nation[g]), `${metric}: ${period} the two cities exceed the whole country`);
    return finalize({ metric, source_id: 'jcic-cbc', period, source_url: QUERY_URL, quality: 'official', fetched_at, expect: { areas: 3 },
      raw_summary: `財團法人金融聯合徵信中心 新承做購屋貸款樣本數，依${name}。兩市取自住宅貸款統計查詢網，全國取自${table.replace(/ /g, '')}`,
      rows: Object.entries(areas).flatMap(([area, v]) => Object.entries(v).map(([segment, value]) => ({ area, segment, value }))) });
  }));
}

// 一次要送 32 個查詢，所以只在新的一季該公布、或指定 --since 時才讀；新的一季出來時重讀最近 8 季以收錄修訂。
export async function buyersPass({ fetchImpl, get, unzip, since, now, enabled, actual }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, metrics = Object.keys(BUYER_KINDS);
  if (!enabled) { out.notes.push('站台尚未支援買方輪廓，略過'); return out; }
  let next = actual ? nextQuarter(actual) : JCIC_FIRST;
  if (actual && !since && new Date(expectedAt('jcic-cbc', next)) > now) { out.notes.push(`買方輪廓已有 ${actual}，下一季預計 ${expectedAt('jcic-cbc', next).slice(0, 10)}`); return out; }
  const note = 'expected_at 為估計（季後第 3 個月上旬）', release = period => metrics.forEach(metric => out.releases.push({ source_id: 'jcic-cbc', metric, period, expected_at: expectedAt('jcic-cbc', period), note }));
  try {
    const page = await get(JCIC_PAGE); if (page.status !== 200) throw new Error(page.error || `HTTP ${page.status}`);
    const parsed = {};
    for (const metric of metrics) {
      const url = findBuyerTable(page.buf.toString('utf8'), metric); if (!url) throw new Error(metric + ' link not found');
      const r = await get(url); if (r.status !== 200 || r.buf.subarray(0, 2).toString('latin1') !== 'PK') throw new Error(r.error || `HTTP ${r.status} not an ODS`);
      parsed[metric] = parseBuyerOds(unzip(r.buf, ['content.xml'])['content.xml'], metric);
    }
    const national = fillHoles(parsed), query = await openQuery(fetchImpl), ps = [...national.buyer_age.keys()].sort(), to = [ps.at(-1), query.last()].sort()[0]; // 兩邊都有的最近一季
    if (actual && !since && to <= actual) { release(next); for (const metric of metrics) out.checks.push({ metric, area: '_batch', period: next, status: 'missing', reason: 'not_published' }); out.notes.push(`買方輪廓 ${next} 尚未公布`); return out; }
    const from = [since ? quarterOf(since) : actual ? ps.at(ps.indexOf(to) - 7) : JCIC_FIRST, JCIC_FIRST].sort()[1];
    need(from <= to, `buyers: ${from} is after the last quarter ${to}`);
    out.batches.push(...buildBuyerBatches(national, await readCities(query, { from, to, notes: out.notes }), { from, to, fetched_at: now.toISOString().replace(/\.\d+Z$/, 'Z') }));
    out.notes.push(`買方輪廓 ${from} 到 ${to}，${out.batches.length} 批`); next = nextQuarter(to); release(to); release(next);
  } catch (e) {
    for (const metric of metrics) out.checks.push({ metric, area: '_batch', period: next, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message.slice(0, 200) });
    out.notes.push('買方輪廓失敗：' + e.message);
  }
  return out;
}

#!/usr/bin/env node
// Incremental fetch of the New Taipei (ntpc-land) and Taipei (taipei-land) land administration sources.
// Each run: read the site's verified periods, fetch the latest published document(s) plus anything newer,
// parse and build content-addressed batches, import them through the signed maintenance API (the site validates
// district count, totals and ranges; rejected batches never replace the previous verified version), and record
// not-yet-published / unavailable periods as checks with retry_at. Re-running with unchanged sources writes nothing new.
//
//   RE_BASE=https://<site> RE_DEV_KEY_B64_ENV=DC_READER_KEY node tools/fetch-sources.mjs [options]
//   options: --dry-run          parse and print, no writes (no key needed; RE_BASE optional)
//            --since YYYY-MM    backfill from this period (yearbook: from that year; default: latest verified period on the site)
//            --source ntpc|taipei|yearbook|lvr|permit|unsold|loan|funds|jcic|loanarea|buyers|afford|landreg|causes|people|survey|tax|jobless|owners|housetax|presale|newcases|landcity|landtaipei|landntpc|landavgtaipei|landavgntpc|index-taipei|index-ntpc|cost-taipei|cost-ntpc|cost-national|ntpc-age|taipei-age|renewal|social   only one source (yearbook = Taipei annual 地政統計, lvr = 內政部實價登錄, permit = 建照與使照, unsold = 待售新成屋與低度使用住宅,
//                                landcity / landtaipei / landntpc = 公告土地現值與公告地價調幅：兩市、台北各區、新北各區；landavgtaipei / landavgntpc = 各區平均公告土地現值,
//                                loan = 五大銀行購屋貸款利率, funds = 新承做房貸金額與房貸、建築貸款餘額, jcic = 聯徵中心新承做房貸, loanarea = 各行政區新承做房貸, buyers = 新承做房貸的借款人年齡、年收入與屋齡, afford = 房價負擔能力, only with --since, landreg = 內政部 全市移轉原因, causes = 新北各區移轉原因, people = 41 區人口、家戶與遷入遷出, survey = 家庭可支配所得, tax = 各區申報所得, jobless = 失業率, owners = 非自住房屋持有人數（2020～2024 年度，固定清單）, housetax = 房屋稅使用類別的件數與稅額（2015 年度起，新年度自動找）, presale = 台北預售屋解約, newcases = 兩市預售新案的建案數與戶數, index-taipei、index-ntpc = 住宅價格指數, cost-taipei、cost-ntpc、cost-national = 營造工程物價指數, ntpc-age、taipei-age = 各區屋齡，只有當月快照, renewal = 都市更新與危老重建, social = 社會住宅)
//            --out DIR          also write built batches to DIR
//            --report FILE      write the run report (JSON, no secrets) to FILE
// Needs pdftotext (poppler-utils) for the PDFs and unzip for 實價登錄.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NTPC_PDFS, NTPC_HOME, TAIPEI_LIST, TAIPEI_ITEM, parseNtpcPdfText, parseTaipeiList, parseTaipeiRelease, findTaipeiKeyPdf, parseTaipeiKeyPdfText, finalize, TAIPEI_YEARBOOK_LIST, TAIPEI_YEARBOOK_READ, parseTaipeiYearbookList, parseTaipeiYearbookText, expectedAt, addMonths, sha256 } from './sources.mjs';
import { LVR_FIRST, LVR_LIST, LVR_SEASON, LVR_HISTORY, LVR_CURRENT, LVR_FILES, parseLvrRange, parseLvrHistory, parseLvrCsv, assertContiguous, seasonsBetween, lastLvrPeriod, buildLvrBatches,
  LVR_RENT_FILES, RENT_FIRST, parseRentRange, parseRentCsv, quarterOf, lastFullQuarter, nextQuarter, buildRentBatches, buildRent4Batches, RENT4_FIRST, TYPE_FIRST, windowStart, buildTypeBatches } from './lvr.mjs';
import { buildLayoutBatch, layoutStart } from './layouts.mjs';
import { buildRentKindBatch, parseRentKinds } from './rentkinds.mjs';
import { PERMIT_KINDS, PERMIT_URL, parsePermitCsv, buildPermitBatches, BULLETIN_LIST, BULLETIN_ARCHIVE, parseBulletinList, findBulletinPdf, bulletinDate, parseUnsoldText, buildUnsoldBatches, parseLowUseText, buildLowUseBatches, nextHalf, halfOf } from './supply.mjs';
import { TAIPEI_DISTRICTS, METRICS } from '../src/registry.js';
import { LOAN_RATE_URL, LOAN_RATE_FIRST, parseLoanRateCsv, buildLoanRateBatches, LOAN_BALANCE_URL, FUND_METRICS, parseLoanAmountCsv, parseLoanBalanceCsv, buildFundBatches, buildAffordBatches, JCIC_PAGE, JCIC_FIRST, findJcicTable, parseJcicOds, buildJcicBatches } from './mortgage.mjs';
import { CITY_FIRST, CITY_URL, parseCityCsv, buildCityBatches, NTPC_REPORT, NTPC_REPORT_OLD, NTPC_REPORT_FIRST, NTPC_REPORT_XLS, parseNtpcReport, parseNtpcOldReport, buildNtpcBatches, taipeiReadRows, parseTaipeiYearbookCauses, buildTaipeiBatch } from './transfers.mjs';
import { PEOPLE_FIRST, MOVES_FIRST, PEOPLE_SETS, MOVES_SETS, DATASET_API, parseDataset, parsePeople, parseMoves, CHECKS, parseCheck, assertCity, buildPeopleBatches, buildMovesBatch } from './people.mjs';
import { SURVEY_FIRST, SURVEY_LIST, SURVEY_PAGE, parseSurveyList, findSurveyTable, parseSurvey, buildSurveyBatch, TAX_SET, TAX_FIRST, parseTaxList, parseTax, buildTaxBatch, JOBLESS_SET, parseJoblessList, parseJobless, buildJoblessBatch } from './income.mjs';
import { PRESALE_ARCHIVE, parsePresaleList, findPresaleFile, presaleDate, odtText, parsePresaleText, buildPresaleBatches } from './presale.mjs';
import { CITY_LAND_URL, parseCityLandCsv, TAIPEI_LAND_URL, TAIPEI_LAND_FIRST, parseTaipeiLandHtml, buildLandChange, NTPC_LAND_URL, NTPC_LAND_FIRST, parseNtpcLand, assertNoLandJump, buildNtpcLandAvg, NTPC_LAND_CHANGE_URL, parseNtpcLandChange, TAIPEI_LAND_DATASET, parseTaipeiLandList, parseTaipeiLand, buildTaipeiLandAvg } from './land.mjs';
import { indexPass } from './price-index.mjs';
import { costPass, COST_SOURCES } from './costs.mjs';
import { RENT_INDEX_SOURCES } from './rentindex.mjs';
import { buyersPass } from './buyers.mjs';
import { LOAN_TABLES, LOAN_AREA_METRICS, findLoanTable, parseLoanTable, mergeLoanTables, buildLoanAreaBatches } from './loanarea.mjs';
import { ownersPass } from './owners.mjs';
import { houseTaxPass } from './housetax.mjs';
import { newcasePass } from './newcases.mjs';
import { NTPC_AGE_URL, NTPC_AGE_CHECK, NTPC_CODES, parseNtpcAges, buildNtpcAgeBatch, TAIPEI_AGE_TOTALS, TAIPEI_AGE_ROWS, TAIPEI_AGE_PAGE, arcgisRows, parseTaipeiAges, buildTaipeiAgeBatch } from './ages.mjs';
import { RENEWAL_SOURCES, buildRenewalBatches } from './renewal.mjs';
import { SOCIAL_TAIPEI, SOCIAL_TAIPEI_COUNT, SOCIAL_NTPC, SOCIAL_CENTRAL, parseSocialTaipei, parseSocialNtpc, centralList, centralUrl, parseCentralCase, buildSocialBatch } from './social.mjs';
import { keyFromEnv, makeCaller } from './dev-client.mjs';

const TPE_OFFSET = 8 * 3600e3;
const isoZ = d => new Date(d).toISOString().replace(/\.\d+Z$/, 'Z');
const tpe = d => new Date(new Date(d).getTime() + TPE_OFFSET); // read with getUTC*
const tpeMonth = d => tpe(d).toISOString().slice(0, 7);
// Next weekday 17:30 Taipei strictly after `now` (the DEV maintenance slot).
export function nextSlot(now) {
  const t = tpe(now);
  let d = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), 17, 30));
  if (d <= t) d = new Date(d.getTime() + 86400e3);
  while ([0, 6].includes(d.getUTCDay())) d = new Date(d.getTime() + 86400e3);
  return isoZ(d.getTime() - TPE_OFFSET);
}

export const backoff = { ms: 1000 }; // first wait between tries; tests shorten it
async function get(fetchImpl, url, tries = 3, timeout = 45e3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetchImpl(url, { headers: { 'user-agent': 'housing-observatory-fetch/1.0' }, signal: AbortSignal.timeout(timeout) });
      const buf = Buffer.from(await res.arrayBuffer());
      if (res.status >= 500 && res.status !== 500) throw new Error('HTTP ' + res.status); // 502-504: transient
      return { status: res.status, buf, type: res.headers.get('content-type') || '', lastModified: res.headers.get('last-modified') };
    } catch (e) { last = e; if (i < tries - 1) await new Promise(r => setTimeout(r, backoff.ms * 2 ** i)); }
  }
  return { status: 0, error: String(last?.message || last) };
}

export function pdftotext(buf) {
  const dir = mkdtempSync(join(tmpdir(), 'ntpc-'));
  try {
    writeFileSync(join(dir, 'in.pdf'), buf);
    const r = spawnSync('pdftotext', ['-layout', join(dir, 'in.pdf'), '-'], { encoding: 'utf8' });
    if (r.error || r.status !== 0) throw new Error('pdftotext failed: ' + (r.error?.message || r.stderr));
    return r.stdout;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// Reads only the named entries, straight to memory; nothing from the archive is written to disk.
export function unzipText(buf, names) {
  const dir = mkdtempSync(join(tmpdir(), 'lvr-'));
  try {
    writeFileSync(join(dir, 'in.zip'), buf);
    return Object.fromEntries(names.map(n => {
      const read = f => spawnSync('unzip', ['-p', join(dir, 'in.zip'), f], { maxBuffer: 256 * 1024 * 1024 });
      let r = read(n);
      // Seasons up to 106S4 carry the same sentence in build.ttt, in Big5.
      if (n === 'build_time.xml' && r.status !== 0) { r = read('build.ttt'); if (r.status === 0) return [n, new TextDecoder('big5').decode(r.stdout)]; }
      if (r.error || r.status !== 0) throw new Error(`unzip ${n} failed: ` + (r.error?.message || r.status));
      return [n, r.stdout.toString('utf8')];
    }));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const isPdf = r => r && r.status === 200 && r.buf.subarray(0, 5).toString('latin1') === '%PDF-';
const LVR_METRICS = ['home_sales', 'home_unit_price', 'home_unit_price_mean', 'home_total_price'];
const TYPE_METRICS = ['home_type_sales', 'home_type_price', 'home_size_price', 'home_age_price'];
const RENT_METRICS = ['home_rentals', 'home_rent_unit', 'home_rent_total', 'home_rent_yield', 'home_rent_yield_price'];
const RENT4_METRICS = ['home_rent4_unit', 'home_rent4_total', 'home_rent4_social', 'home_rent4_yield', 'home_rent4_yield_price'];
const TAIPEI_METRICS = ['taipei_transactions', 'taipei_transaction_amount', 'housing_price_index', 'taipei_district_change'];

// One source pass. Returns { batches, releases, checks, notes }.
async function ntpcPass({ fetchImpl, pdfToText, from, now }) {
  const out = { batches: [], releases: [], checks: [], notes: [] };
  const last = addMonths(tpeMonth(now), -1), fetched_at = isoZ(now);
  for (let ym = from; ym <= last; ym = addMonths(ym, 1)) {
    let url, r;
    for (url of NTPC_PDFS(ym)) { r = await get(fetchImpl, url); if (r.status === 0 || isPdf(r)) break; }
    const exp = expectedAt('ntpc-land', ym), due = new Date(exp) <= now;
    if (isPdf(r)) {
      const file = decodeURIComponent(new URL(url).pathname.replace('/iland/images/', ''));
      const published_at = r.lastModified ? tpe(r.lastModified).toISOString().slice(0, 10) : null;
      try {
        const bs = parseNtpcPdfText(pdfToText(r.buf), { ym, file, source_url: url, raw_sha256: sha256(r.buf), published_at, fetched_at });
        out.batches.push(...bs);
        out.releases.push({ source_id: 'ntpc-land', metric: 'building_transfers', period: ym, expected_at: exp, published_at, note: 'expected_at 為估計（次月 1–2 日上架）' });
        out.notes.push(`${file} 取得，${bs.map(b => `${b.period} 全市 ${b.expect.total}`).join('、')}`);
      } catch (e) {
        out.checks.push({ metric: 'building_transfers', area: '_batch', period: ym, status: 'unavailable', reason: 'parse_failed: ' + e.message });
        out.notes.push(`${ym}.pdf 解析失敗：${e.message}`);
      }
      continue;
    }
    // Not found (the site answers 500 for a missing file) vs. source down.
    const home = r.status === 0 ? r : await get(fetchImpl, NTPC_HOME, 1);
    const sourceUp = r.status !== 0 && home.status === 200;
    out.releases.push({ source_id: 'ntpc-land', metric: 'building_transfers', period: ym, expected_at: exp, note: 'expected_at 為估計（次月 1–2 日上架）' });
    out.checks.push({ metric: 'building_transfers', area: '_batch', period: ym,
      status: !sourceUp ? 'unavailable' : due ? 'missing' : 'pending',
      reason: !sourceUp ? `source_unreachable: ${r.error || 'HTTP ' + r.status}` : `not_published: HTTP ${r.status}` });
    out.notes.push(`${ym}.pdf 未取得（${sourceUp ? (due ? '逾預計日' : '未到預計日') : '來源無法連線'}）`);
  }
  // The running month is not checked yet; only its expected release is announced.
  const cur = addMonths(last, 1);
  out.releases.push({ source_id: 'ntpc-land', metric: 'building_transfers', period: cur, expected_at: expectedAt('ntpc-land', cur), note: 'expected_at 為估計（次月 1–2 日上架）' });
  return out;
}

async function taipeiPass({ fetchImpl, pdfToText, from, now, districtAmount }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, fetched_at = isoZ(now);
  const list = await get(fetchImpl, TAIPEI_LIST);
  const items = list.status === 200 ? parseTaipeiList(list.buf.toString('utf8')) : [];
  const down = list.status !== 200;
  if (!down && !items.length) out.notes.push('新聞列表無月報項目（版面可能變更）');
  for (const it of items.filter(i => i.period >= from).sort((a, b) => a.period < b.period ? -1 : 1)) {
    const url = TAIPEI_ITEM(it.s), r = await get(fetchImpl, url);
    try {
      if (r.status !== 200) throw new Error(r.error || 'HTTP ' + r.status);
      const bs = parseTaipeiRelease(r.buf.toString('utf8'), { period: it.period, source_url: url, fetched_at });
      out.batches.push(...bs);
      const published_at = bs.find(b => b.period === it.period).published_at;
      for (const metric of TAIPEI_METRICS) out.releases.push({ source_id: 'taipei-land', metric, period: it.period, expected_at: expectedAt('taipei-land', it.period), published_at, note: 'expected_at 為估計（資料月後第 3 個月下旬）' });
      out.notes.push(`${it.period} 新聞稿（${published_at}）取得`);
      out.batches.push(...await taipeiDistricts({ fetchImpl, pdfToText, html: r.buf.toString('utf8'), period: it.period, url, published_at, fetched_at, bs, districtAmount, notes: out.notes }));
    } catch (e) {
      for (const metric of TAIPEI_METRICS) out.checks.push({ metric, area: '_batch', period: it.period, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message });
      out.notes.push(`${it.period} 新聞稿失敗：${e.message}`);
    }
  }
  // Next period after the newest listed (or after `from` when the list is unavailable) is pending until published.
  const newest = items.map(i => i.period).sort().pop();
  let next = newest ? addMonths(newest, 1) : from;
  while (true) {
    const exp = expectedAt('taipei-land', next), due = new Date(exp) <= now;
    const window = tpeMonth(now) >= addMonths(next, 3); // checks start in the month the release is expected
    for (const metric of TAIPEI_METRICS) {
      out.releases.push({ source_id: 'taipei-land', metric, period: next, expected_at: exp, note: 'expected_at 為估計（資料月後第 3 個月下旬）' });
      if (window || down) out.checks.push({ metric, area: '_batch', period: next, status: down ? 'unavailable' : due ? 'missing' : 'pending',
        reason: down ? `source_unreachable: ${list.error || 'HTTP ' + list.status}` : 'not_published' });
    }
    out.notes.push(`${next} 新聞稿未取得（${down ? '來源無法連線' : due ? '逾預計日' : '未到預計日，預計 ' + exp.slice(0, 10)}）`);
    if (!due || down) break;
    next = addMonths(next, 1); // overdue: also track the following month once it is due
  }
  return out;
}

// Taipei yearbook (地政統計年刊): per-district building transfers by sale for each year newer than `from`.
async function yearbookPass({ fetchImpl, pdfToText, from, now, enabled, causes }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, fetched_at = isoZ(now), metric = 'taipei_building_transfers';
  if (!enabled) { out.notes.push('站台尚未提供 taipei_building_transfers 指標，年刊略過'); return out; }
  const base = { metric, source_id: 'taipei-land', source_url: TAIPEI_YEARBOOK_LIST, quality: 'official', fetched_at };
  for (const [period, y] of Object.entries(TAIPEI_YEARBOOK_READ)) if (period >= from) {
    out.batches.push(finalize({ ...base, period, published_at: null, raw_sha256: y.sha256, source_version: `taipei-yearbook-${period}-${y.sha256.slice(0, 12)}`, expect: { areas: 12, total: y.total },
      raw_summary: `臺北市地政局「${y.file}」PDF 第 ${y.page} 頁 建物所有權登記「買賣」棟數，逐頁讀表；全市 ${y.total} 棟`, rows: TAIPEI_DISTRICTS.map((area, i) => ({ area, value: y.values[i] })) }));
    if (causes) out.batches.push(buildTaipeiBatch(period, taipeiReadRows(period, y.values), { ...base, published_at: null, raw_sha256: y.sha256, source_version: `taipei-yearbook-${period}-${y.sha256.slice(0, 12)}` }));
    out.notes.push(`${period} 年刊（讀表），買賣 ${y.total} 棟`);
  }
  const list = await get(fetchImpl, TAIPEI_YEARBOOK_LIST);
  const items = list.status === 200 ? parseTaipeiYearbookList(list.buf.toString('utf8')) : [];
  for (const it of items.filter(i => i.year >= from && !TAIPEI_YEARBOOK_READ[i.year]).sort((a, b) => a.year < b.year ? -1 : 1)) {
    const r = await get(fetchImpl, it.url);
    try {
      if (!isPdf(r)) throw new Error(r.error || 'HTTP ' + r.status + ' not a PDF');
      const text = pdfToText(r.buf), d = parseTaipeiYearbookText(text, it.year), raw_sha256 = sha256(r.buf);
      const file = { published_at: r.lastModified ? tpe(r.lastModified).toISOString().slice(0, 10) : null, raw_sha256, source_version: `taipei-yearbook-${it.year}-${raw_sha256.slice(0, 12)}` };
      out.batches.push(finalize({ ...base, period: it.year, ...file, expect: { areas: 12, total: d.total },
        raw_summary: `臺北市地政局 ${+it.year - 1911}年地政統計 表十 建物所有權登記「買賣」棟數；全市 ${d.total} 棟（${it.url.slice(0, 160)}）`, rows: d.rows }));
      out.releases.push({ source_id: 'taipei-land', metric, period: it.year, expected_at: expectedAt('taipei-land', it.year), note: 'expected_at 為估計（次年 5–6 月）' });
      out.notes.push(`${it.year} 年刊取得，買賣 ${d.total} 棟`);
      if (causes) try { out.batches.push(buildTaipeiBatch(it.year, parseTaipeiYearbookCauses(text, it.year), { ...base, ...file })); }
      catch (e) { out.checks.push({ metric: 'taipei_transfer_causes', area: '_batch', period: it.year, status: 'unavailable', reason: 'parse_failed: ' + e.message }); out.notes.push(`${it.year} 年刊移轉原因失敗：${e.message}`); }
    } catch (e) {
      out.checks.push({ metric, area: '_batch', period: it.year, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message });
      out.notes.push(`${it.year} 年刊失敗：${e.message}`);
    }
  }
  const newest = items.map(i => i.year).sort().pop();
  const next = newest ? String(+newest + 1) : from, exp = expectedAt('taipei-land', next);
  out.releases.push({ source_id: 'taipei-land', metric, period: next, expected_at: exp, note: 'expected_at 為估計（次年 5–6 月）' });
  if (list.status !== 200 || isoZ(now) >= `${+next + 1}-05-01`) out.checks.push({ metric, area: '_batch', period: next,
    status: list.status !== 200 ? 'unavailable' : new Date(exp) <= now ? 'missing' : 'pending', reason: list.status !== 200 ? 'source_unreachable' : 'not_published' });
  out.notes.push(`${next} 年刊未取得（預計 ${exp.slice(0, 10)}）`);
  return out;
}

// 全市移轉原因 (內政部): one CSV with every month. The last 12 published months are rebuilt by default to pick up revisions.
async function landregPass({ fetchImpl, since, now, enabled, actual }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, metric = 'city_transfer_causes', last = addMonths(tpeMonth(now), -1), note = 'expected_at 為估計（資料月後第 2 個月上旬）';
  if (!enabled) { out.notes.push('站台尚未提供 city_transfer_causes 指標，全市移轉原因略過'); return out; }
  const from = since ? (since > CITY_FIRST ? since : CITY_FIRST) : addMonths(actual || last, -11);
  let next = actual ? addMonths(actual, 1) : last;
  try {
    const r = await get(fetchImpl, CITY_URL(from, last), 3, 180e3);
    if (r.status !== 200) throw new Error(r.error || 'HTTP ' + r.status);
    out.batches.push(...buildCityBatches(parseCityCsv(r.buf.toString('utf8')), { from, fetched_at: isoZ(now) }));
    const got = out.batches.map(b => b.period); if (!got.length) throw new Error('no month in range');
    next = addMonths(got.at(-1), 1); out.notes.push(`全市移轉原因 ${got[0]} 至 ${got.at(-1)}，${got.length} 個月`);
    for (const period of [got.at(-1), next]) out.releases.push({ source_id: 'moi-landreg', metric, period, expected_at: expectedAt('moi-landreg', period), note });
    if (new Date(expectedAt('moi-landreg', next)) <= now) out.checks.push({ metric, area: '_batch', period: next, status: 'missing', reason: 'not_published' });
  } catch (e) {
    out.checks.push({ metric, area: '_batch', period: next, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message.slice(0, 200) });
    out.notes.push(`全市移轉原因失敗：${e.message}`);
  }
  return out;
}

// 都市更新與危老: four complete lists. Any year can change (a case starts, finishes or lapses), so all years are rebuilt; a list already imported is skipped.
async function renewalPass({ fetchImpl, pdfToText, since, now, enabled, latest }) {
  const out = { batches: [], releases: [], checks: [], notes: [] };
  if (!enabled) { out.notes.push('站台尚未提供 taipei_renewal_cases 指標，都更與危老略過'); return out; }
  const read = async url => { const r = await get(fetchImpl, url, 3, 120e3); if (r.status !== 200) throw new Error(r.error || 'HTTP ' + r.status); return r.buf; };
  for (const [metric, s] of Object.entries(RENEWAL_SOURCES)) try {
    const file = s.find ? s.find((await read(s.page)).toString('utf8')) : s.page, buf = await read(file), list = s.parse(s.find ? pdfToText(buf) : buf.toString('utf8'));
    const built = buildRenewalBatches(metric, list, { from: since?.slice(0, 4), fetched_at: isoZ(now), raw_sha256: sha256(buf), file });
    const same = !since && built.at(-1)?.batch_id === latest(metric);
    if (!same) out.batches.push(...built);
    out.notes.push(`${s.name} ${list.cases.length} 案，到 ${list.through}${same ? '，與站上相同' : ''}`);
  } catch (e) {
    out.checks.push({ metric, source_id: s.source_id, area: '_batch', period: tpeMonth(now).slice(0, 4), status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message.slice(0, 200) });
    out.notes.push(`${s.name}失敗：${e.message}`);
  }
  return out;
}

// 社會住宅: the pages show today's state only, so each source is stored once a month (again within the month with --source social).
async function socialPass({ fetchImpl, now, force, enabled, actual }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, period = tpeMonth(now), fetched_at = isoZ(now);
  if (!enabled) { out.notes.push('站台尚未提供 taipei_social_homes 指標，社會住宅略過'); return out; }
  const read = async url => { const r = await get(fetchImpl, url, 3, 60e3); if (r.status !== 200) throw new Error(r.error || 'HTTP ' + r.status); return r.buf.toString('utf8'); };
  const jobs = {
    taipei_social_homes: ['taipei-social', '台北市社會住宅', async () => ({ source_url: SOCIAL_TAIPEI, cases: parseSocialTaipei(JSON.parse(await read(SOCIAL_TAIPEI)), JSON.parse(await read(SOCIAL_TAIPEI_COUNT))) })],
    ntpc_social_homes: ['ntpc-social', '新北市社會住宅', async () => ({ source_url: SOCIAL_NTPC, ...parseSocialNtpc(await read(SOCIAL_NTPC)) })],
    central_social_homes: ['hurc-social', '中央興辦社會住宅', async () => {
      const list = centralList(await read(SOCIAL_CENTRAL + 'A')), cases = [];
      for (let i = 0; i < list.length; i += 4) cases.push(...await Promise.all(list.slice(i, i + 4).map(async c => parseCentralCase(await read(centralUrl(c.id)), c))));
      return { source_url: SOCIAL_CENTRAL, cases };
    }],
  };
  for (const [metric, [source_id, name, run]] of Object.entries(jobs)) {
    if (!force && actual(metric) >= period) { out.notes.push(`${name} ${period} 已匯入`); continue; }
    try {
      const { cases, ...doc } = await run(); out.batches.push(buildSocialBatch(metric, cases, { period, fetched_at, ...doc }));
      out.notes.push(`${name} ${cases.length} 案，${cases.reduce((a, c) => a + c.units, 0)} 戶`);
    } catch (e) {
      out.checks.push({ metric, source_id, area: '_batch', period, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message.slice(0, 200) }); out.notes.push(`${name}失敗：${e.message}`);
    }
  }
  return out;
}

// 新北各區移轉原因: one workbook per month from 2022, one file for 2015-2021. The newest imported month is read again for corrections.
async function causesPass({ fetchImpl, unzip, since, now, enabled, actual }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, metric = 'ntpc_transfer_causes', last = addMonths(tpeMonth(now), -1), fetched_at = isoZ(now);
  if (!enabled) { out.notes.push('站台尚未提供 ntpc_transfer_causes 指標，新北移轉原因略過'); return out; }
  const from = [since || actual || addMonths(last, -1), NTPC_REPORT_FIRST].sort().at(-1), due = p => `${addMonths(p, 1)}-15T09:30:00Z`, note = 'expected_at 為估計（次月上旬，表定次月 15 日前）';
  const file = (r, source_url) => ({ source_url, raw_sha256: sha256(r.buf), published_at: r.lastModified ? tpe(r.lastModified).toISOString().slice(0, 10) : null, fetched_at });
  const failed = (period, e) => { out.checks.push({ metric, area: '_batch', period, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message.slice(0, 200) }); out.notes.push(`${period} 新北移轉原因失敗：${e.message}`); };
  if (from < NTPC_REPORT_XLS) try {
    const r = await get(fetchImpl, NTPC_REPORT_OLD, 3, 120e3); if (r.status !== 200) throw new Error(r.error || 'HTTP ' + r.status);
    const x = unzip(r.buf, ['xl/worksheets/sheet1.xml', 'xl/sharedStrings.xml']), old = parseNtpcOldReport(x['xl/worksheets/sheet1.xml'], x['xl/sharedStrings.xml']);
    for (const [period, v] of old) if (period >= from) out.batches.push(...buildNtpcBatches(period, v, file(r, NTPC_REPORT_OLD)));
    out.notes.push(`新北移轉原因舊檔 ${[...old.keys()].filter(p => p >= from).length} 個月`);
  } catch (e) { failed(from, e); }
  const got = [];
  const months = []; for (let ym = from > NTPC_REPORT_XLS ? from : NTPC_REPORT_XLS; ym <= last; ym = addMonths(ym, 1)) months.push(ym);
  const files = new Map(), queue = [...months];
  await Promise.all(Array.from({ length: 4 }, async () => { for (let ym; (ym = queue.shift());) files.set(ym, await get(fetchImpl, NTPC_REPORT(ym), 3, 90e3)); }));
  for (const ym of months) {
    const r = files.get(ym);
    out.releases.push({ source_id: 'ntpc-land', metric, period: ym, expected_at: due(ym), ...(r.status === 200 && r.lastModified ? { published_at: tpe(r.lastModified).toISOString().slice(0, 10) } : {}), note });
    if (r.status === 404) { out.checks.push({ metric, area: '_batch', period: ym, status: new Date(due(ym)) <= now ? 'missing' : 'pending', reason: 'not_published' }); out.notes.push(`${ym} 新北登記報表未公布`); continue; }
    try { if (r.status !== 200) throw new Error(r.error || 'HTTP ' + r.status); out.batches.push(...buildNtpcBatches(ym, parseNtpcReport(r.buf, ym), file(r, NTPC_REPORT(ym)))); got.push(ym); } catch (e) { failed(ym, e); }
  }
  if (got.length) out.notes.push(`新北移轉原因 ${got[0]} 至 ${got.at(-1)}，${got.length} 個月`);
  return out;
}

// 人口、家戶與遷徙: one national village file per month (4 MB), found through the dataset list. By default the newest imported month is read again
// and anything newer is added. A month is refused when the districts do not add up to the city figures 內政部統計處 publishes separately.
async function peoplePass({ fetchImpl, since, now, enabled, actual }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, last = addMonths(tpeMonth(now), -1), fetched_at = isoZ(now), note = 'expected_at 為估計（次月中旬前）';
  if (!enabled) { out.notes.push('站台尚未提供 households 指標，人口家戶略過'); return out; }
  const text = async (url, wait) => { const r = await get(fetchImpl, url, 3, wait); if (r.status !== 200) throw new Error(r.error || 'HTTP ' + r.status); return r.buf; };
  const jobs = [
    { metrics: ['households', 'population'], sets: PEOPLE_SETS, first: PEOPLE_FIRST, checks: ['households', 'ages'], parse: parsePeople, build: buildPeopleBatches, name: '人口家戶' },
    { metrics: ['population_moves'], sets: MOVES_SETS, first: MOVES_FIRST, checks: ['moves'], parse: parseMoves, build: (...a) => [buildMovesBatch(...a)], name: '遷入遷出' },
  ];
  for (const j of jobs) {
    const from = [since || actual(j.metrics[0]) || last, j.first].sort().at(-1), months = [], got = [], built = new Map();
    for (let ym = from; ym <= last; ym = addMonths(ym, 1)) months.push(ym);
    const failed = (period, status, reason) => { for (const metric of j.metrics) out.checks.push({ metric, area: '_batch', period, status, reason: reason.slice(0, 280) }); out.notes.push(`${period} ${j.name}：${reason}`); };
    try {
      const files = new Map(), official = new Map();
      for (const set of j.sets) if (set === j.sets[0] || from < '2018-01') for (const [p, url] of parseDataset((await text(DATASET_API(set), 90e3)).toString('utf8'))) files.set(p, { url, set });
      for (const k of j.checks) for (const [p, v] of parseCheck((await text(CHECKS[k].url(from, last), 120e3)).toString('utf8'), k)) { const o = official.get(p) || official.set(p, {}).get(p); for (const c in v) o[c] = { ...o[c], ...v[c] }; }
      const queue = [...months];
      await Promise.all(Array.from({ length: 4 }, async () => {
        for (let ym; (ym = queue.shift());) {
          const f = files.get(ym); if (!f) { built.set(ym, null); continue; }
          try {
            const buf = await text(f.url, 120e3), values = j.parse(buf.toString('utf8'), ym); assertCity(values, official.get(ym), ym);
            built.set(ym, j.build(ym, values, f.set, { file: f.url, raw_sha256: sha256(buf), published_at: null, fetched_at }));
          } catch (e) { built.set(ym, e); }
        }
      }));
    } catch (e) { failed(months[0] || last, 'unavailable', 'fetch_or_parse_failed: ' + e.message); continue; }
    for (const ym of months) {
      const b = built.get(ym), due = expectedAt('moi-ris', ym);
      if (ym >= addMonths(last, -2)) for (const metric of j.metrics) out.releases.push({ source_id: 'moi-ris', metric, period: ym, expected_at: due, note }); // a backfill would exceed the limit of one call
      if (Array.isArray(b)) { out.batches.push(...b); got.push(ym); } else if (b) failed(ym, 'unavailable', 'fetch_or_parse_failed: ' + b.message); else failed(ym, new Date(due) <= now ? 'missing' : 'pending', 'not_published');
    }
    if (got.length) out.notes.push(`${j.name} ${got[0]} 至 ${got.at(-1)}，${got.length} 個月`);
  }
  return out;
}

// 所得與就業: three small sources with the same shape. list() finds the published periods, load() turns one into a batch.
// By default the newest imported period is read again and anything newer is added.
const yearly = p => String(+p + 1);
const INCOME = {
  survey: { metric: 'household_income', source: 'dgbas-fies', name: '家庭可支配所得', first: SURVEY_FIRST, at: p => p.slice(0, 4), next: yearly,
    list: async text => parseSurveyList((await text(SURVEY_LIST)).toString('utf8')),
    load: async (text, p, id, meta) => { const buf = await text(findSurveyTable((await text(SURVEY_PAGE(id))).toString('utf8'))); return buildSurveyBatch(p, parseSurvey(buf, p), { source_url: SURVEY_PAGE(id), raw_sha256: sha256(buf), ...meta }); } },
  tax: { metric: 'district_income', source: 'fia-tax', name: '各區申報所得', first: TAX_FIRST, at: p => p.slice(0, 4), next: yearly,
    list: async text => parseTaxList((await text(DATASET_API(TAX_SET))).toString('utf8')),
    load: async (text, p, url, meta) => { const buf = await text(url); return buildTaxBatch(p, parseTax(buf.toString('utf8')), { raw_sha256: sha256(buf), ...meta }); } },
  jobless: { metric: 'unemployment_rate', source: 'dgbas-labour', name: '失業率', first: '2001H1', at: halfOf, next: nextHalf,
    list: async text => parseJobless((await text(parseJoblessList((await text(DATASET_API(JOBLESS_SET))).toString('utf8')))).toString('utf8')),
    load: async (text, p, v, meta) => buildJoblessBatch(p, v, meta) },
};
async function incomePass(kind, { fetchImpl, since, now, enabled, actual }) {
  const s = INCOME[kind], out = { batches: [], releases: [], checks: [], notes: [] }, { metric } = s, fetched_at = isoZ(now), note = 'expected_at 為估計';
  if (!enabled) { out.notes.push(`站台尚未提供 ${metric} 指標，${s.name}略過`); return out; }
  const text = async url => { const r = await get(fetchImpl, url, 3, 90e3); if (r.status !== 200) throw new Error(`${url}: ${r.error || 'HTTP ' + r.status}`); return r.buf; };
  const failed = (period, e) => { out.checks.push({ metric, area: '_batch', period, status: 'unavailable', reason: ('fetch_or_parse_failed: ' + e.message).slice(0, 280) }); out.notes.push(`${period} ${s.name}失敗：${e.message}`); };
  let next = actual ? s.next(actual) : s.at(addMonths(tpeMonth(now), -24));
  try {
    const all = await s.list(text), newest = [...all.keys()].sort().at(-1), from = [since ? s.at(since) : actual || newest, s.first].sort().at(-1), wanted = [...all.keys()].filter(p => p >= from).sort();
    for (const p of wanted) try { out.batches.push(await s.load(text, p, all.get(p), { fetched_at })); } catch (e) { failed(p, e); }
    next = s.next(newest);
    if (out.batches.length) out.notes.push(`${s.name} ${out.batches[0].period} 至 ${out.batches.at(-1).period}，${out.batches.length} 期`);
    for (const period of [newest, next]) out.releases.push({ source_id: s.source, metric, period, expected_at: expectedAt(s.source, period), note });
    if (new Date(expectedAt(s.source, next)) <= now) out.checks.push({ metric, area: '_batch', period: next, status: 'missing', reason: 'not_published' });
  } catch (e) { failed(next, e); }
  return out;
}

// 公告土地現值 and 公告地價: announced every 1 January. The newest imported year is read again for corrections; the three sources are separate passes.
async function landPass({ metric, source_id, first, since, now, enabled, actual, name, load }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, note = 'expected_at 為估計（每年 1 月 1 日公告）', exp = y => expectedAt(source_id, y, metric);
  if (!enabled) { out.notes.push(`站台尚未提供 ${metric} 指標，${name}略過`); return out; }
  const thisYear = tpeMonth(now).slice(0, 4), from = [since ? since.slice(0, 4) : actual || String(+thisYear - 1), first].sort().at(-1);
  let next = actual ? String(+actual + 1) : from;
  try {
    out.batches.push(...await load({ from, to: thisYear, fetched_at: isoZ(now), failed: (y, e) => { out.checks.push({ metric, area: '_batch', period: y, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message.slice(0, 200) }); out.notes.push(`${name} ${y} 失敗：${e.message}`); } }));
    const got = out.batches.map(b => b.period).sort(); if (!got.length && !out.checks.length) throw new Error('no year in range');
    if (got.length) {
      if (String(+got.at(-1) + 1) > next) next = String(+got.at(-1) + 1);
      out.notes.push(`${name} ${got[0]} 至 ${got.at(-1)}，${got.length} 年`);
      out.releases.push({ source_id, metric, period: got.at(-1), expected_at: exp(got.at(-1)), note });
    }
    out.releases.push({ source_id, metric, period: next, expected_at: exp(next), note });
    if (new Date(exp(next)) <= now && !out.checks.some(c => c.period === next)) out.checks.push({ metric, area: '_batch', period: next, status: 'missing', reason: 'not_published' });
  } catch (e) {
    out.checks.push({ metric, area: '_batch', period: next, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message.slice(0, 200) }); out.notes.push(`${name}失敗：${e.message}`);
  }
  return out;
}
const landText = async (fetchImpl, url) => { const r = await get(fetchImpl, url); if (r.status !== 200) throw new Error(r.error || 'HTTP ' + r.status); return r.buf.toString('utf8'); };
// One file per year. The year before `from` is read too, only to compare with.
async function landYears(fetchImpl, { from, to, first, fetched_at, failed, url, parse, build }) {
  const out = []; let prev = null;
  for (let y = +from > +first ? +from - 1 : +from; y <= +to; y++) {
    const year = String(y), source_url = url(year);
    try {
      const r = source_url ? await get(fetchImpl, source_url, 3, 90e3) : { status: 404 };
      if (r.status === 404) { prev = null; continue; } if (r.status !== 200) throw new Error(r.error || 'HTTP ' + r.status);
      const by = parse(r.buf, year); if (prev) assertNoLandJump(prev, by, year); prev = by;
      if (year >= from) out.push(build(year, by, { source_url, raw_sha256: sha256(r.buf), published_at: r.lastModified ? tpe(r.lastModified).toISOString().slice(0, 10) : null, fetched_at }));
    } catch (e) { prev = null; if (year >= from) failed(year, e); }
  }
  return out;
}
const LAND_PASSES = {
  landcity: { metric: 'city_land_change', source_id: 'moi-land', first: '2011', name: '兩市地價調幅', load: fetchImpl => async ({ from, fetched_at }) => {
    const [value, price] = await Promise.all(['value', 'price'].map(async k => parseCityLandCsv(await landText(fetchImpl, CITY_LAND_URL[k]))));
    return buildLandChange('city_land_change', 'moi-land', { value, price }, { from, fetched_at, source_url: CITY_LAND_URL.value, org: '內政部地政司 歷年公告土地現值與公告地價調幅統計' });
  } },
  landtaipei: { metric: 'taipei_land_change', source_id: 'taipei-land', first: TAIPEI_LAND_FIRST, name: '台北各區地價調幅', load: (fetchImpl, since) => async ({ from, fetched_at }) => {
    const kinds = {}, at = new Map();
    for (const k of ['value', 'price']) { kinds[k] = new Map(); for (const url of since ? TAIPEI_LAND_URL[k] : TAIPEI_LAND_URL[k].slice(0, 1)) for (const [y, v] of parseTaipeiLandHtml(await landText(fetchImpl, url))) { kinds[k].set(y, v); if (k === 'value') at.set(y, url); } }
    for (const y of [...kinds.price.keys()]) if (!kinds.value.has(y)) kinds.price.delete(y); // 只讀最新一頁現值時，公告地價頁會有更早的年份
    return buildLandChange('taipei_land_change', 'taipei-land', kinds, { from, fetched_at, source_url: y => at.get(y), org: '臺北市地政局 公告土地現值與公告地價歷年調整表', city: '台北市' });
  } },
  landntpc: { metric: 'ntpc_land_change', source_id: 'ntpc-land', first: '2016', name: '新北各區地價調幅', load: fetchImpl => async ({ from, fetched_at }) =>
    buildLandChange('ntpc_land_change', 'ntpc-land', parseNtpcLandChange(await landText(fetchImpl, NTPC_LAND_CHANGE_URL)), { from, fetched_at, source_url: NTPC_LAND_CHANGE_URL, org: '新北市地政局 公告土地現值暨公告地價調整情形表', city: '新北市' }) },
  landavgtaipei: { metric: 'taipei_land_avg', source_id: 'taipei-land', first: '2012', name: '台北各區平均公告土地現值', load: fetchImpl => async o => {
    const urls = parseTaipeiLandList(await landText(fetchImpl, TAIPEI_LAND_DATASET));
    return landYears(fetchImpl, { ...o, first: '2012', url: y => urls.get(y), parse: parseTaipeiLand, build: buildTaipeiLandAvg });
  } },
  landavgntpc: { metric: 'ntpc_land_avg', source_id: 'ntpc-land', first: NTPC_LAND_FIRST, name: '新北各區平均公告土地現值', load: fetchImpl => o => landYears(fetchImpl, { ...o, first: NTPC_LAND_FIRST, url: NTPC_LAND_URL, parse: parseNtpcLand, build: buildNtpcLandAvg }) },
};

// 實價登錄: published on day 1, 11 and 21. Season files plus the later 10-day packages must cover registrations without a gap.
// By default the last 6 published months are rebuilt, because late registrations keep adding deals.
const LVR_REBUILD = 6;
async function lvrPass({ fetchImpl, unzip, since, now, enabled, rent, rent4, rentKinds, types, layouts, verifiedAt }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, fetched_at = isoZ(now), today = tpe(now).toISOString().slice(0, 10);
  if (!enabled) { out.notes.push('站台尚未提供 home_sales 指標，實價登錄略過'); return out; }
  const d = +today.slice(8), latest = today.slice(0, 8) + (d >= 21 ? '21' : d >= 11 ? '11' : '01');
  if (!since && verifiedAt && tpe(verifiedAt).toISOString().slice(0, 10) >= latest) { out.notes.push(`${latest} 批次已匯入，略過`); return out; }
  let to = addMonths(today.slice(0, 7), -4);
  try {
    const ranges = [], deals = [], leases = [], kinds = [], rentRanges = []; let layoutFrom = ''; // 格局只看最近 12 個月，更早的檔不讀格局欄位
    const load = async url => {
      const r = await get(fetchImpl, url, 3, 180e3);
      if (r.status !== 200 || r.buf.subarray(0, 2).toString('latin1') !== 'PK') throw new Error(`${url.split('?')[1]}: ${r.error || 'HTTP ' + r.status + ' not a zip'}`);
      const t = unzip(r.buf, ['build_time.xml', ...LVR_FILES, ...(rent ? LVR_RENT_FILES : [])]), range = parseLvrRange(t['build_time.xml']);
      ranges.push(range); for (const f of LVR_FILES) for (const x of parseLvrCsv(t[f], f, range.to, { layout: layouts && range.to >= layoutFrom })) deals.push(x);
      if (rent) {
        const rows = LVR_RENT_FILES.map(f => parseRentCsv(t[f], f, range.to)); // null: older layout without the lease type
        if (rows.every(Boolean)) { rentRanges.push(parseRentRange(t['build_time.xml'])); for (const l of rows) for (const x of l) leases.push(x);
          if (rentKinds) for (const f of LVR_RENT_FILES) for (const x of parseRentKinds(t[f], f, range.to)) kinds.push(x); }
      }
      return range;
    };
    const current = await load(LVR_CURRENT);
    to = lastLvrPeriod(current.to);
    layoutFrom = layoutStart(to) + '-01';
    const from = !since ? addMonths(to, 1 - LVR_REBUILD) : since < LVR_FIRST ? LVR_FIRST : since;
    // 房型每期看近 4 季，所以要多讀 9 個月以上的成交。
    const typeFrom = quarterOf(from) > TYPE_FIRST ? quarterOf(from) : TYPE_FIRST, typeTo = lastFullQuarter(to);
    let start = types && typeFrom <= typeTo && windowStart(typeFrom) < from ? windowStart(typeFrom) : from;
    // 近 4 季租金同樣要往前多讀 9 個月的租約與成交。
    const rentFrom = firstRent(from), rent4From = rentFrom > RENT4_FIRST ? rentFrom : RENT4_FIRST;
    if (rent && rent4 && windowStart(rent4From) < start) start = windowStart(rent4From);
    if (rent && rentKinds) { const m = windowStart(lastFullQuarter(to)); if (m < start) start = m; } // 各房型只做最新一季
    if (layouts && layoutStart(to) < start) start = layoutStart(to);
    const list = await get(fetchImpl, LVR_LIST);
    if (list.status !== 200) throw new Error('history list: ' + (list.error || 'HTTP ' + list.status));
    let first = current.from;
    for (const day of parseLvrHistory(list.buf.toString('utf8'))) { const r = await load(LVR_HISTORY(day)); if (r.from < first) first = r.from; }
    const before = new Date(Date.parse(first) - 86400e3).toISOString().slice(0, 10);
    for (const s of seasonsBetween(start + '-01', before)) await load(LVR_SEASON(s.season));
    const cover = assertContiguous(ranges);
    if (cover.from > start + '-01') throw new Error(`packages start at ${cover.from}, after ${start}-01`);
    out.batches.push(...buildLvrBatches(deals, { from, to, fetched_at }));
    for (const metric of LVR_METRICS) for (const period of [to, addMonths(to, 1)])
      out.releases.push({ source_id: 'moi-lvr', metric, period, expected_at: expectedAt('moi-lvr', period), note: '交易月後第 4 個月發布，約 95% 已登記；之後 6 個月內仍會修訂' });
    out.notes.push(`實價登錄 ${ranges.length} 個檔，登記 ${cover.from} 至 ${cover.to}，產出 ${from} 至 ${to}`);
    if (types) typePass({ out, deals, from: typeFrom, to: typeTo, fetched_at });
    if (layouts) layoutPass({ out, deals, to, fetched_at });
    if (rent) rentPass({ out, leases, deals, rentRanges, from, to, rent4From: rent4 && rent4From, fetched_at, kinds: rentKinds && kinds });
  } catch (e) {
    for (const metric of LVR_METRICS) out.checks.push({ metric, area: '_batch', period: to, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message });
    out.notes.push(`實價登錄失敗：${e.message}`);
  }
  return out;
}

// 建照與使照: one CSV per kind for the whole range. The last 12 published months are rebuilt by default to pick up revisions.
const PERMIT_METRICS = ['home_permit_floor', 'home_permit_cases'], PERMIT_REBUILD = 12;
async function permitPass({ fetchImpl, since, now, enabled, actual }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, fetched_at = isoZ(now), last = addMonths(tpeMonth(now), -1), note = 'expected_at 為估計（資料月後第 2 個月底）';
  if (!enabled) { out.notes.push('站台尚未提供 home_permit_floor 指標，建照使照略過'); return out; }
  const from = since || addMonths(actual || last, 1 - PERMIT_REBUILD), parsed = {};
  let next = actual ? addMonths(actual, 1) : last;
  try {
    for (const kind of PERMIT_KINDS) {
      const r = await get(fetchImpl, PERMIT_URL(kind, from, last), 3, 120e3);
      if (r.status !== 200) throw new Error(`${kind}: ${r.error || 'HTTP ' + r.status}`);
      parsed[kind] = parsePermitCsv(r.buf.toString('utf8'), kind);
    }
    out.batches.push(...buildPermitBatches(parsed, { from, to: last, fetched_at }));
    const got = [...new Set(out.batches.map(b => b.period))];
    if (!got.length) throw new Error('no month published in both files');
    for (const metric of PERMIT_METRICS) out.releases.push({ source_id: 'moi-permit', metric, period: got.at(-1), expected_at: expectedAt('moi-permit', got.at(-1)), note });
    next = addMonths(got.at(-1), 1);
    out.notes.push(`建照使照 ${got[0]} 至 ${got.at(-1)}，${got.length} 個月`);
    const exp = expectedAt('moi-permit', next);
    for (const metric of PERMIT_METRICS) {
      out.releases.push({ source_id: 'moi-permit', metric, period: next, expected_at: exp, note });
      if (new Date(exp) <= now) out.checks.push({ metric, area: '_batch', period: next, status: 'missing', reason: 'not_published' });
    }
  } catch (e) {
    for (const metric of PERMIT_METRICS) out.checks.push({ metric, area: '_batch', period: next, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message });
    out.notes.push(`建照使照失敗：${e.message}`);
  }
  return out;
}

// 待售新成屋: two quarters every half year in a PDF bulletin. By default the newest bulletin on the news list; with --since also the archive.
async function unsoldPass({ fetchImpl, pdfToText, since, now, enabled, actual, lowUse, lowUseActual }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, fetched_at = isoZ(now), note = 'expected_at 為估計（上半年次年 2 月、下半年次年 7 月）';
  const yearAgo = addMonths(tpeMonth(now), -12);
  // Two tables from the same PDFs. Each is parsed on its own, so a layout change in one does not stop the other.
  const tables = [
    { metric: 'unsold_new_homes', name: '待售新成屋', on: enabled, parse: parseUnsoldText, build: buildUnsoldBatches, step: nextQuarter, at: quarterOf, next: actual ? nextQuarter(actual) : quarterOf(yearAgo) },
    { metric: 'low_use_homes', name: '低度使用住宅', on: lowUse, parse: parseLowUseText, build: buildLowUseBatches, step: nextHalf, at: halfOf, next: lowUseActual ? nextHalf(lowUseActual) : halfOf(yearAgo) },
  ].filter(t => t.on || (out.notes.push(`站台尚未提供 ${t.metric} 指標，${t.name}略過`), false));
  const failed = (t, e) => {
    out.checks.push({ metric: t.metric, area: '_batch', period: t.next, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message.slice(0, 200) });
    out.notes.push(`${t.name}失敗：${e.message}`);
  };
  if (!tables.length) return out;
  const docs = [], urls = since ? [...BULLETIN_ARCHIVE] : [];
  try {
    const html = async u => { const r = await get(fetchImpl, u); if (r.status !== 200) throw new Error(`${u}: ${r.error || 'HTTP ' + r.status}`); return r.buf.toString('utf8'); };
    const pages = (await Promise.all([1, 2].map(p => html(BULLETIN_LIST(p))))).flatMap(parseBulletinList);
    for (const p of (since ? pages.reverse() : pages.slice(0, 1))) { const u = findBulletinPdf(await html(p)); if (!u) throw new Error('no PDF on ' + p); urls.push(u); }
    if (!pages.length) out.notes.push('新聞列表目前沒有待售新成屋通報');
    for (const source_url of urls) {
      const r = await get(fetchImpl, source_url);
      if (!isPdf(r)) throw new Error(r.error || `HTTP ${r.status} not a PDF`);
      const text = pdfToText(r.buf);
      docs.push({ text, source_url, published_at: bulletinDate(text), raw_sha256: sha256(r.buf) });
    }
  } catch (e) { for (const t of tables) failed(t, e); return out; }
  for (const t of tables) {
    try {
      const built = t.build(docs.map(({ text, ...doc }) => ({ ...doc, items: t.parse(text).items })), { fetched_at }).filter(b => !since || b.period >= t.at(since));
      out.batches.push(...built);
      if (built.length) {
        const last = built.at(-1);
        out.releases.push({ source_id: 'moi-bulletin', metric: t.metric, period: last.period, expected_at: expectedAt('moi-bulletin', last.period), published_at: last.published_at, note });
        if (t.step(last.period) > t.next) t.next = t.step(last.period);
        out.notes.push(`${t.name} ${built[0].period} 至 ${last.period}，${urls.length} 份通報`);
      }
      const exp = expectedAt('moi-bulletin', t.next);
      out.releases.push({ source_id: 'moi-bulletin', metric: t.metric, period: t.next, expected_at: exp, note });
      if (new Date(exp) <= now) out.checks.push({ metric: t.metric, area: '_batch', period: t.next, status: 'missing', reason: 'not_published' });
    } catch (e) { failed(t, e); }
  }
  return out;
}

// 五大銀行新承做購屋貸款利率: one CSV with every month since 1997. The last 12 months are rebuilt by default to pick up revisions.
async function loanPass({ fetchImpl, since, now, enabled, actual }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, metric = 'house_loan_rate', note = 'expected_at 為估計（資料月次月下旬）';
  if (!enabled) { out.notes.push('站台尚未提供 house_loan_rate 指標，購屋貸款利率略過'); return out; }
  let next = actual ? addMonths(actual, 1) : addMonths(tpeMonth(now), -1);
  try {
    const r = await get(fetchImpl, LOAN_RATE_URL);
    if (r.status !== 200) throw new Error(r.error || 'HTTP ' + r.status);
    const parsed = parseLoanRateCsv(r.buf.toString('utf8')), last = [...parsed.keys()].sort().at(-1);
    out.batches.push(...buildLoanRateBatches(parsed, { from: since || (actual ? addMonths(last, -11) : LOAN_RATE_FIRST), fetched_at: isoZ(now) }));
    out.notes.push(`購屋貸款利率到 ${last}，${out.batches.length} 個月`);
    next = addMonths(last, 1);
    for (const period of [last, next]) out.releases.push({ source_id: 'cbc-loan', metric, period, expected_at: expectedAt('cbc-loan', period), note });
    if (new Date(expectedAt('cbc-loan', next)) <= now) out.checks.push({ metric, area: '_batch', period: next, status: 'missing', reason: 'not_published' });
  } catch (e) {
    out.checks.push({ metric, area: '_batch', period: next, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message.slice(0, 200) });
    out.notes.push(`購屋貸款利率失敗：${e.message}`);
  }
  return out;
}

// 全國資金面: new house lending (same CSV as the rate) and loan balances. Each file fails on its own; the last 12 months are rebuilt by default.
async function fundsPass({ fetchImpl, since, now, enabled, actual }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, note = 'expected_at 為估計（資料月次月下旬）';
  if (!enabled) { out.notes.push('站台尚未提供 house_loan_balance 指標，資金面略過'); return out; }
  for (const [url, parse] of [[LOAN_RATE_URL, parseLoanAmountCsv], [LOAN_BALANCE_URL, parseLoanBalanceCsv]]) {
    const metrics = Object.keys(FUND_METRICS).filter(m => FUND_METRICS[m].url === url), have = actual(metrics[0]);
    let next = have ? addMonths(have, 1) : addMonths(tpeMonth(now), -1);
    try {
      const r = await get(fetchImpl, url);
      if (r.status !== 200) throw new Error(r.error || 'HTTP ' + r.status);
      const parsed = parse(r.buf.toString('utf8')), last = [...parsed.keys()].sort().at(-1);
      const batches = buildFundBatches(parsed, { from: since || (have ? addMonths(last, -11) : '0'), fetched_at: isoZ(now) });
      out.batches.push(...batches); out.notes.push(`${metrics.join('、')} 到 ${last}，${batches.length} 批`);
      next = addMonths(last, 1);
      for (const metric of metrics) {
        for (const period of [last, next]) out.releases.push({ source_id: 'cbc-loan', metric, period, expected_at: expectedAt('cbc-loan', period), note });
        if (new Date(expectedAt('cbc-loan', next)) <= now) out.checks.push({ metric, area: '_batch', period: next, status: 'missing', reason: 'not_published' });
      }
    } catch (e) {
      for (const metric of metrics) out.checks.push({ metric, area: '_batch', period: next, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message.slice(0, 200) });
      out.notes.push(`${metrics.join('、')} 失敗：${e.message}`);
    }
  }
  return out;
}

// 聯徵中心 表四: one ODS with every quarter since 2009. The last 8 quarters are rebuilt by default to pick up revisions.
const JCIC_METRICS = ['new_mortgage_ltv', 'new_mortgage_rate'];
async function jcicPass({ fetchImpl, unzip, since, now, enabled, actual }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, note = 'expected_at 為估計（季後第 3 個月上旬）';
  if (!enabled) { out.notes.push('站台尚未支援聯徵中心來源，新承做房貸略過'); return out; }
  let next = actual ? nextQuarter(actual) : quarterOf(addMonths(tpeMonth(now), -5));
  try {
    const page = await get(fetchImpl, JCIC_PAGE), url = page.status === 200 && findJcicTable(page.buf.toString('utf8'));
    if (!url) throw new Error(page.error || `HTTP ${page.status}, 表四 link not found`);
    const r = await get(fetchImpl, url);
    if (r.status !== 200 || r.buf.subarray(0, 2).toString('latin1') !== 'PK') throw new Error(r.error || `HTTP ${r.status} not an ODS`);
    const parsed = parseJcicOds(unzip(r.buf, ['content.xml'])['content.xml']), ps = [...parsed.keys()].sort(), last = ps.at(-1);
    out.batches.push(...buildJcicBatches(parsed, { from: since ? quarterOf(since) : ps.at(-8) ?? JCIC_FIRST, fetched_at: isoZ(now) }));
    out.notes.push(`新承做房貸到 ${last}，${out.batches.length} 批`);
    next = nextQuarter(last);
    for (const metric of JCIC_METRICS) {
      for (const period of [last, next]) out.releases.push({ source_id: 'jcic-cbc', metric, period, expected_at: expectedAt('jcic-cbc', period), note });
      if (new Date(expectedAt('jcic-cbc', next)) <= now) out.checks.push({ metric, area: '_batch', period: next, status: 'missing', reason: 'not_published' });
    }
  } catch (e) {
    for (const metric of JCIC_METRICS) out.checks.push({ metric, area: '_batch', period: next, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message.slice(0, 200) });
    out.notes.push(`新承做房貸失敗：${e.message}`);
  }
  return out;
}

// 聯徵中心 表四、五、十七、十八: new loans by district. The files hold every quarter since 2009, so they are only read when the next quarter is due; the last 8 quarters are rebuilt.
async function loanAreaPass({ fetchImpl, unzip, since, now, enabled, actual }) {
  const out = { batches: [], releases: [], checks: [], notes: [] };
  if (!enabled) { out.notes.push('站台尚未提供 district_loan_rate 指標，各區房貸略過'); return out; }
  let next = actual ? nextQuarter(actual) : JCIC_FIRST;
  if (actual && !since && new Date(expectedAt('jcic-cbc', next)) > now) { out.notes.push(`各區房貸已有 ${actual}，下一季預計 ${expectedAt('jcic-cbc', next).slice(0, 10)}`); return out; }
  try {
    const page = await get(fetchImpl, JCIC_PAGE), tables = {}; if (page.status !== 200) throw new Error(page.error || `HTTP ${page.status}`);
    for (const [k, t] of Object.entries(LOAN_TABLES)) {
      const url = findLoanTable(page.buf.toString('utf8'), t); if (!url) throw new Error(t.file + ' link not found');
      const r = await get(fetchImpl, url, 3, 90e3); if (r.status !== 200 || r.buf.subarray(0, 2).toString('latin1') !== 'PK') throw new Error(r.error || `${t.file}: HTTP ${r.status} not an ODS`);
      tables[k] = parseLoanTable(unzip(r.buf, ['content.xml'])['content.xml'], t);
    }
    const parsed = mergeLoanTables(tables), ps = [...parsed.keys()], last = ps.at(-1);
    out.batches.push(...buildLoanAreaBatches(parsed, { from: since ? quarterOf(since) : actual ? ps.at(-8) ?? JCIC_FIRST : JCIC_FIRST, fetched_at: isoZ(now) }));
    out.notes.push(`各區房貸到 ${last}，${Object.keys(parsed.get(last)).length - 2} 區有資料，${out.batches.length} 批`);
    next = nextQuarter(last);
    for (const metric of LOAN_AREA_METRICS) {
      for (const period of [last, next]) out.releases.push({ source_id: 'jcic-cbc', metric, period, expected_at: expectedAt('jcic-cbc', period), note: 'expected_at 為估計（季後第 3 個月上旬）' });
      if (new Date(expectedAt('jcic-cbc', next)) <= now) out.checks.push({ metric, area: '_batch', period: next, status: 'missing', reason: 'not_published' });
    }
  } catch (e) {
    for (const metric of LOAN_AREA_METRICS) out.checks.push({ metric, area: '_batch', period: next, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message.slice(0, 200) });
    out.notes.push(`各區房貸失敗：${e.message}`);
  }
  return out;
}

// 房價負擔能力: transcribed from press releases, so it is only sent when asked for with --since.
function affordPass({ since, now, enabled }) {
  const out = { batches: [], releases: [], checks: [], notes: [] };
  if (!enabled || !since) { out.notes.push(enabled ? '房價負擔能力只在 --since 回補時匯入，略過' : '站台尚未提供 housing_loan_burden 指標，房價負擔能力略過'); return out; }
  out.batches.push(...buildAffordBatches({ from: quarterOf(since), fetched_at: isoZ(now) }));
  out.notes.push(`房價負擔能力 ${out.batches.length} 批`);
  return out;
}

// 台北預售屋解約: a quarterly report attached to a news release. By default the newest report on the news list; with --since also the archive.
const PRESALE_METRICS = ['presale_cancellations', 'presale_filings'];
async function presalePass({ fetchImpl, pdfToText, unzip, since, now, enabled, actual }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, note = 'expected_at 為估計（季後第 2 個月上旬）';
  if (!enabled) { out.notes.push('站台尚未提供 presale_cancellations 指標，台北預售屋解約略過'); return out; }
  let next = actual ? nextQuarter(actual) : PRESALE_ARCHIVE[0].period;
  try {
    const page = async u => { const r = await get(fetchImpl, u); if (r.status !== 200) throw new Error(`${u}: ${r.error || 'HTTP ' + r.status}`); return r.buf.toString('utf8'); };
    const list = parsePresaleList(await page(TAIPEI_LIST)), all = new Map([...(since || !list.length ? PRESALE_ARCHIVE : []), ...list].map(i => [i.period, i]));
    const items = [...all.values()].filter(i => i.period >= PRESALE_ARCHIVE[0].period).sort((a, b) => a.period < b.period ? -1 : 1), docs = [];
    for (const it of since ? items : items.filter(i => i.period >= next || i === items.at(-1))) {
      const html = await page(it.url), file = findPresaleFile(html); if (!file) throw new Error(`${it.period}: no report attached`);
      const r = await get(fetchImpl, file.url, 3, 90e3); if (r.status !== 200) throw new Error(`${it.period} report: ${r.error || 'HTTP ' + r.status}`);
      docs.push({ ...parsePresaleText(file.type === 'odt' ? odtText(unzip(r.buf, ['content.xml'])['content.xml']) : pdfToText(r.buf), it.period), url: it.url, published_at: presaleDate(html), raw_sha256: sha256(r.buf) });
    }
    const last = docs.at(-1); next = nextQuarter(last.period);
    // Without --since only the quarters in the newest reports' own tables are sent, so an older total is not re-derived from fewer reports.
    out.batches.push(...buildPresaleBatches(docs, { from: since ? quarterOf(since) : [...docs[0].districts.keys()][0], fetched_at: isoZ(now) }));
    for (const metric of PRESALE_METRICS) {
      out.releases.push({ source_id: 'taipei-land', metric, period: last.period, expected_at: expectedAt('taipei-land', last.period), published_at: last.published_at, note }, { source_id: 'taipei-land', metric, period: next, expected_at: expectedAt('taipei-land', next), note });
      if (new Date(expectedAt('taipei-land', next)) <= now) out.checks.push({ metric, area: '_batch', period: next, status: 'missing', reason: 'not_published' });
    }
    out.notes.push(`台北預售屋解約到 ${last.period}，${docs.length} 份季報`);
  } catch (e) {
    for (const metric of PRESALE_METRICS) out.checks.push({ metric, area: '_batch', period: next, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message.slice(0, 200) });
    out.notes.push(`台北預售屋解約失敗：${e.message}`);
  }
  return out;
}

// 屋齡: both sources show today's register only, so each month is read once and a month that was not read cannot be filled in later.
async function agePass({ fetchImpl, now, metric, enabled, again, actual }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, period = tpeMonth(now), fetched_at = isoZ(now), year = +period.slice(0, 4) - 1911;
  if (!enabled) { out.notes.push(`站台尚未提供 ${metric} 指標，屋齡略過`); return out; }
  if (!again && actual(metric) >= period) { out.notes.push(`${metric} ${period} 已有，略過`); return out; }
  const read = async url => { const r = await get(fetchImpl, url); if (r.status !== 200) throw new Error(r.error || 'HTTP ' + r.status); return r.buf.toString('utf8'); };
  // A few requests at a time; the first failure stops the rest.
  const each = async (list, fn) => { const res = [], todo = [...list.entries()]; await Promise.all(Array.from({ length: 4 }, async () => { for (let t; (t = todo.shift());) { try { res[t[0]] = await fn(t[1]); } catch (e) { todo.length = 0; throw e; } } })); return res; };
  const build = {
    ntpc_building_age: async () => {
      const names = Object.keys(NTPC_CODES), files = await each(names, async a => JSON.parse(await read(NTPC_AGE_URL(NTPC_CODES[a]))));
      return buildNtpcAgeBatch(parseNtpcAges(Object.fromEntries(names.map((a, i) => [a, files[i]])), JSON.parse(await read(NTPC_AGE_CHECK)), year), { period, fetched_at });
    },
    taipei_building_age: async () => {
      const totals = arcgisRows(await read(TAIPEI_AGE_TOTALS)), first = Math.min(...totals.map(t => t.first)), last = Math.max(...totals.map(t => t.last));
      const from = Array.from({ length: Math.ceil((last - first + 1) / TAIPEI_AGE_PAGE) }, (_, i) => first + i * TAIPEI_AGE_PAGE);
      return buildTaipeiAgeBatch(parseTaipeiAges((await each(from, async n => arcgisRows(await read(TAIPEI_AGE_ROWS(n))))).flat(), totals), { period, fetched_at });
    },
  };
  try { const b = await build[metric](); out.batches.push(b); out.notes.push(`${metric} ${period}，共 ${b.expect.total} 棟`); }
  catch (e) { out.checks.push({ metric, area: '_batch', period, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message.slice(0, 200) }); out.notes.push(`${metric} 失敗：${e.message}`); }
  return out;
}

// 房型、坪數、屋齡 from the same deals. A problem here is recorded for these metrics and leaves the prices intact.
function typePass({ out, deals, from, to, fetched_at }) {
  try {
    out.batches.push(...buildTypeBatches(deals, { from, to, fetched_at }));
    for (const metric of TYPE_METRICS) for (const period of [to, nextQuarter(to)])
      out.releases.push({ source_id: 'moi-lvr', metric, period, expected_at: expectedAt('moi-lvr', `${period.slice(0, 4)}-${String(+period.slice(5) * 3).padStart(2, '0')}`), note: '等該季買賣約 95% 登記後才計算' });
    out.notes.push(from <= to ? `房型 ${from} 至 ${to}，每期為近 4 季` : `房型尚無新的一季（最近 ${to}）`);
  } catch (e) {
    for (const metric of TYPE_METRICS) out.checks.push({ metric, area: '_batch', period: to, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message });
    out.notes.push(`房型失敗：${e.message}`);
  }
}

// 房型格局 from the same deals: one batch, the twelve months ending at the newest published month. A problem here leaves the prices intact.
function layoutPass({ out, deals, to, fetched_at }) {
  const metric = 'home_layouts';
  try {
    out.batches.push(buildLayoutBatch(deals, { to, fetched_at }));
    for (const period of [to, addMonths(to, 1)]) out.releases.push({ source_id: 'moi-lvr', metric, period, expected_at: expectedAt('moi-lvr', period), note: '和房價同時更新，每期是到該月為止的 12 個月' });
    out.notes.push(`房型格局 ${layoutStart(to)} 至 ${to}`);
  } catch (e) {
    out.checks.push({ metric, area: '_batch', period: to, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message });
    out.notes.push(`房型格局失敗：${e.message}`);
  }
}

// 租賃 from the same packages, by quarter of contract. A problem here is recorded for the rent metrics and leaves the prices intact.
const firstRent = from => { const q = quarterOf(addMonths(from, 2)); return q > RENT_FIRST ? q : RENT_FIRST; };
function rentPass({ out, leases, deals, rentRanges, from, to, rent4From, fetched_at, kinds }) {
  const metrics = [...RENT_METRICS, ...(rent4From ? RENT4_METRICS : []), ...(kinds ? ['home_rent_kinds'] : [])];
  let last = quarterOf(to);
  try {
    const cover = assertContiguous(rentRanges), end = new Date(Date.parse(cover.to) + 86400e3).toISOString().slice(0, 7); // month after the last fully covered one
    last = lastFullQuarter(addMonths(end, -1));
    const first = firstRent(from), yieldTo = lastFullQuarter(to);
    if (cover.from > `${first.slice(0, 4)}-${String(+first.slice(5) * 3 - 2).padStart(2, '0')}-01`) throw new Error(`leases start at ${cover.from}, after ${first}`);
    if (rent4From && cover.from > windowStart(rent4From) + '-01') throw new Error(`leases start at ${cover.from}, after ${windowStart(rent4From)}`);
    out.batches.push(...buildRentBatches(leases, deals, { from: first, to: last, yieldTo, fetched_at }));
    if (rent4From) out.batches.push(...buildRent4Batches(leases, deals, { from: rent4From, to: last, yieldTo, fetched_at }));
    if (kinds) out.batches.push(buildRentKindBatch(kinds, { period: last, fetched_at }));
    for (const metric of metrics) for (const period of [last, nextQuarter(last)]) {
      const m = `${period.slice(0, 4)}-${String(+period.slice(5) * 3).padStart(2, '0')}`, late = metric.includes('_yield');
      out.releases.push({ source_id: 'moi-lvr', metric, period, expected_at: late ? expectedAt('moi-lvr', m) : `${addMonths(m, 2)}-11T09:30:00Z`, note: late ? '等該季買賣約 95% 登記後才計算' : '該季契約於季末後第 2 個月 11 日前後公布完' });
    }
    out.notes.push(`租賃契約 ${cover.from} 至 ${cover.to}，租金產出 ${first} 至 ${last}，投報率至 ${yieldTo}`);
  } catch (e) {
    for (const metric of metrics) out.checks.push({ metric, area: '_batch', period: last, status: 'unavailable', reason: 'fetch_or_parse_failed: ' + e.message });
    out.notes.push(`租金失敗：${e.message}`);
  }
}

// 12-district transactions (and amounts when the site accepts them) from the release's "動態資訊重點整理" PDF.
// Batches are checked by the site against the city totals from the release text. Failure here leaves the city values intact.
async function taipeiDistricts({ fetchImpl, pdfToText, html, period, url, published_at, fetched_at, bs, districtAmount, notes }) {
  const pdfUrl = findTaipeiKeyPdf(html);
  if (!pdfUrl) { notes.push(`${period} 無重點整理附件，行政區明細缺`); return []; }
  const r = await get(fetchImpl, pdfUrl);
  if (r.status !== 200 || r.buf.subarray(0, 5).toString('latin1') !== '%PDF-') { notes.push(`${period} 重點整理附件未取得（${r.error || 'HTTP ' + r.status}）`); return []; }
  let d;
  try { d = parseTaipeiKeyPdfText(pdfToText(r.buf), period); } catch (e) { notes.push(`${period} 重點整理解析失敗：${e.message}`); return []; }
  const city = metric => bs.find(b => b.metric === metric && b.period === period).rows[0].value;
  const raw_sha256 = sha256(r.buf);
  const mk = (metric, rows, total, what) => finalize({ metric, source_id: 'taipei-land', period, source_url: url, quality: 'official', fetched_at, published_at, raw_sha256,
    source_version: `taipei-keypdf-${published_at}-${raw_sha256.slice(0, 12)}`, expect: { areas: 12, total },
    raw_summary: `臺北市地政局 ${published_at} 新聞稿附件「動態資訊重點整理」${what}（${pdfUrl.slice(0, 160)}）`, rows });
  const out = [mk('taipei_transactions', d.transactions, city('taipei_transactions'), '行政區買賣交易件數')];
  if (districtAmount) out.push(mk('taipei_transaction_amount', d.amount, city('taipei_transaction_amount'), '行政區買賣交易總額'));
  notes.push(`${period} 行政區明細 12 區取得${districtAmount ? '（件數、總額）' : '（件數；總額待站台 0.3.0）'}`);
  return out;
}

const versionAtLeast = (v, min) => { const a = String(v || '').split('.').map(Number), b = min.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i]; } return true; };

const SOURCE_NAMES = ['ntpc', 'taipei', 'yearbook', 'lvr', 'permit', 'unsold', 'loan', 'funds', 'jcic', 'loanarea', 'buyers', 'afford', 'landreg', 'causes', 'people', 'survey', 'tax', 'jobless', 'owners', 'housetax', 'presale', 'newcases', 'landcity', 'landtaipei', 'landntpc', 'landavgtaipei', 'landavgntpc', 'index-taipei', 'index-ntpc', ...Object.keys(COST_SOURCES).map(c => 'cost-' + c), ...Object.keys(RENT_INDEX_SOURCES).map(c => 'rentindex-' + c), 'ntpc-age', 'taipei-age', 'renewal', 'social'];
export async function runFetch({ api, fetchImpl = fetch, pdfToText = pdftotext, unzip = unzipText, now = new Date(), since, sources = SOURCE_NAMES, dryRun = false, districtAmount, yearbook, lvr, rent, rent4, rentKinds, types, layouts, permit, unsold, lowUse, loan, funds, jcic, loanarea, afford, landreg, causes, people, survey, tax, jobless, presale, land, index, ages, renewal, social, costs, rentIndex, buyers, owners, housetax, newcases }) {
  const runTag = isoZ(now).replace(/[-:]/g, '').toLowerCase();
  let status = null;
  if (api) { const s = await api('GET', '/api/v1/status'); if (s.status === 200) status = s.body; else throw new Error('status read failed: HTTP ' + s.status); }
  const actual = m => status?.metrics?.find(x => x.metric === m)?.actual_period ?? null;
  const fallback = addMonths(tpeMonth(now), -2);
  const report = { run: runTag, now: isoZ(now), dry_run: dryRun, retry_at: nextSlot(now), sources: {} };
  const passes = {
    ntpc: () => ntpcPass({ fetchImpl, pdfToText, now, from: since || actual('building_transfers') || fallback }),
    taipei: () => taipeiPass({ fetchImpl, pdfToText, now, districtAmount: districtAmount ?? versionAtLeast(status?.version, '0.3.0'), from: since || actual('housing_price_index') || addMonths(fallback, -2) }),
  };
  const lists = m => !!status?.metrics?.some(x => x.metric === m);
  const latestYear = actual('taipei_building_transfers');
  passes.yearbook = () => yearbookPass({ fetchImpl, pdfToText, now, enabled: yearbook ?? !!status?.metrics?.some(m => m.metric === 'taipei_building_transfers'),
    causes: causes ?? lists('taipei_transfer_causes'),
    from: since ? since.slice(0, 4) : latestYear ? String(+latestYear + 1) : String(+tpeMonth(now).slice(0, 4) - 1) });
  const home = status?.metrics?.find(m => m.metric === 'home_sales');
  passes.lvr = () => lvrPass({ fetchImpl, unzip, now, since, enabled: lvr ?? !!home, rent: rent ?? !!status?.metrics?.some(m => m.metric === 'home_rentals'), rent4: rent4 ?? lists('home_rent4_unit'), rentKinds: rentKinds ?? lists('home_rent_kinds'), types: types ?? lists('home_type_sales'), layouts: layouts ?? lists('home_layouts'), verifiedAt: home?.verified_at });
  passes.permit = () => permitPass({ fetchImpl, now, since, enabled: permit ?? !!status?.metrics?.some(m => m.metric === 'home_permit_floor'), actual: actual('home_permit_floor') });
  passes.unsold = () => unsoldPass({ fetchImpl, pdfToText, now, since, enabled: unsold ?? !!status?.metrics?.some(m => m.metric === 'unsold_new_homes'), actual: actual('unsold_new_homes'),
    lowUse: lowUse ?? !!status?.metrics?.some(m => m.metric === 'low_use_homes'), lowUseActual: actual('low_use_homes') });
  passes.loan = () => loanPass({ fetchImpl, now, since, enabled: loan ?? !!status?.metrics?.some(m => m.metric === 'house_loan_rate'), actual: actual('house_loan_rate') });
  passes.funds = () => fundsPass({ fetchImpl, now, since, enabled: funds ?? !!status?.metrics?.some(m => m.metric === 'house_loan_balance'), actual });
  // The site has listed new_mortgage_ltv since v0.2, but accepts this source only together with house_loan_rate (v0.7).
  passes.jcic = () => jcicPass({ fetchImpl, unzip, now, since, enabled: jcic ?? !!status?.metrics?.some(m => m.metric === 'house_loan_rate'), actual: actual('new_mortgage_ltv') });
  passes.loanarea = () => loanAreaPass({ fetchImpl, unzip, now, since, enabled: loanarea ?? lists('district_loan_rate'), actual: actual('district_loan_rate') });
  passes.buyers = () => buyersPass({ fetchImpl, get: url => get(fetchImpl, url, 3, 90e3), unzip, now, since, enabled: buyers ?? lists('buyer_age'), actual: actual('buyer_age') });
  passes.afford = () => affordPass({ now, since, enabled: afford ?? !!status?.metrics?.some(m => m.metric === 'housing_loan_burden') });
  passes.landreg = () => landregPass({ fetchImpl, now, since, enabled: landreg ?? lists('city_transfer_causes'), actual: actual('city_transfer_causes') });
  passes.causes = () => causesPass({ fetchImpl, unzip, now, since, enabled: causes ?? lists('ntpc_transfer_causes'), actual: actual('ntpc_transfer_causes') });
  passes.presale = () => presalePass({ fetchImpl, pdfToText, unzip, now, since, enabled: presale ?? lists('presale_cancellations'), actual: actual('presale_cancellations') });
  passes.newcases = () => newcasePass({ get: url => get(fetchImpl, url, 3, 90e3), pdfToText, unzip, since, now, fetched_at: isoZ(now), enabled: newcases ?? lists('taipei_presale_cases'), actual, expectedAt, quarterOf, thisMonth: tpeMonth(now) });
  passes.people = () => peoplePass({ fetchImpl, now, since, enabled: people ?? lists('households'), actual });
  for (const [kind, on] of Object.entries({ survey, tax, jobless })) passes[kind] = () => incomePass(kind, { fetchImpl, now, since, enabled: on ?? lists(INCOME[kind].metric), actual: actual(INCOME[kind].metric) });
  passes.owners = () => ownersPass({ get: url => get(fetchImpl, url, 3, 90e3), pdfToText, sha256, since, fetched_at: isoZ(now), enabled: owners ?? lists('extra_home_owners'), actual: actual('extra_home_owners') });
  passes.housetax = () => houseTaxPass({ get: url => get(fetchImpl, url, 3, 90e3), pdfToText, sha256, since, fetched_at: isoZ(now), enabled: housetax ?? lists('house_tax_cases'), actual });
  for (const [k, { load, ...p }] of Object.entries(LAND_PASSES)) passes[k] = () => landPass({ ...p, load: load(fetchImpl, since), since, now, enabled: land ?? lists(p.metric), actual: actual(p.metric) });
  const indexOf = city => async () => {
    const enabled = index ?? lists('ntpc_price_index'), site = enabled && api && !since ? await api('GET', '/api/v1/index') : null;
    if (site && site.status !== 200) throw new Error('index read failed: HTTP ' + site.status);
    return indexPass({ city, get: (url, tries = 3, timeout = 90e3) => get(fetchImpl, url, tries, timeout), pdfToText, now, since, enabled, current: site?.body });
  };
  passes['index-taipei'] = indexOf('taipei'); passes['index-ntpc'] = indexOf('ntpc');
  for (const [city, { metric }] of Object.entries(COST_SOURCES)) passes['cost-' + city] = async () => {
    const enabled = costs ?? lists(metric), site = enabled && api && !since ? await api('GET', '/api/v1/index') : null;
    if (site && site.status !== 200) throw new Error('index read failed: HTTP ' + site.status);
    return costPass({ city, get: url => get(fetchImpl, url, 3, 90e3), now, since, enabled, current: site?.body });
  };
  for (const [k, source] of Object.entries(RENT_INDEX_SOURCES)) passes['rentindex-' + k] = async () => {
    const enabled = rentIndex ?? lists(source.metric), site = enabled && api && !since ? await api('GET', '/api/v1/index') : null;
    if (site && site.status !== 200) throw new Error('index read failed: HTTP ' + site.status);
    return costPass({ source, have: site?.body.rents?.[k], get: url => get(fetchImpl, url, 3, 90e3), now, since, enabled });
  };
  for (const city of ['ntpc', 'taipei']) passes[city + '-age'] = () => agePass({ fetchImpl, now, metric: city + '_building_age', enabled: ages ?? lists(city + '_building_age'), again: !!since, actual });
  passes.renewal = () => renewalPass({ fetchImpl, pdfToText, now, since, enabled: renewal ?? lists('taipei_renewal_cases'), latest: m => status?.metrics?.find(x => x.metric === m)?.latest_batch });
  passes.social = () => socialPass({ fetchImpl, now, force: sources.length === 1, enabled: social ?? lists('taipei_social_homes'), actual });
  const sourceId = { 'ntpc-age': 'ntpc-land', 'taipei-age': 'taipei-land', ntpc: 'ntpc-land', taipei: 'taipei-land', yearbook: 'taipei-land', lvr: 'moi-lvr', permit: 'moi-permit', unsold: 'moi-bulletin', loan: 'cbc-loan', funds: 'cbc-loan', jcic: 'jcic-cbc', loanarea: 'jcic-cbc', buyers: 'jcic-cbc', afford: 'moi-afford', landreg: 'moi-landreg', causes: 'ntpc-land', presale: 'taipei-land', people: 'moi-ris', owners: 'fia-tax', housetax: 'fia-tax', ...Object.fromEntries(Object.entries(INCOME).map(([k, s]) => [k, s.source])), landcity: 'moi-land', landtaipei: 'taipei-land', landntpc: 'ntpc-land', landavgtaipei: 'taipei-land', landavgntpc: 'ntpc-land', 'index-taipei': 'taipei-land', 'index-ntpc': 'ntpc-land', ...Object.fromEntries(Object.entries(COST_SOURCES).map(([c, s]) => ['cost-' + c, METRICS[s.metric].source])), ...Object.fromEntries(Object.entries(RENT_INDEX_SOURCES).map(([k, s]) => ['rentindex-' + k, METRICS[s.metric].source])) };
  for (const name of sources) {
    const p = await passes[name](), rep = { notes: p.notes, batches: [], checks: p.checks.length };
    report.sources[name] = rep;
    rep.built = p.batches;
    if (dryRun || !api) continue;
    if (p.releases.length) {
      const r = await api('POST', '/api/v1/dev/releases', { releases: p.releases });
      rep.releases = r.status === 200 || r.status === 201 ? r.body.upserted : `HTTP ${r.status} ${JSON.stringify(r.body)}`;
    }
    for (const b of p.batches) {
      const r = await api('POST', '/api/v1/dev/batches', b);
      rep.batches.push({ batch_id: b.batch_id, metric: b.metric, period: b.period, http: r.status, status: r.body?.status ?? r.body?.error ?? null,
        replay: !!r.body?.idempotent_replay, new_revisions: r.body?.new_revisions ?? null, problems: r.body?.problems?.length ? r.body.problems : undefined });
    }
    // Checks are filed per source; passes that read several sources name it on each check.
    for (const source_id of new Set(p.checks.map(c => c.source_id || sourceId[name]))) {
      const mine = p.checks.filter(c => (c.source_id || sourceId[name]) === source_id), hasUnavailable = mine.some(c => c.status === 'unavailable');
      const r = await api('POST', '/api/v1/dev/checks', { run_id: `fetch-${name}-${sourceId[name] ? '' : source_id + '-'}${runTag}`, source_id,
        status: hasUnavailable && !p.batches.length ? 'failed' : 'partial', detail: p.notes.join('；').slice(0, 480),
        checks: mine.map(({ source_id: _, ...c }) => ({ ...c, retry_at: report.retry_at })) });
      rep.checks_recorded = r.status < 300 ? r.body : `HTTP ${r.status} ${JSON.stringify(r.body)}`;
    }
  }
  return report;
}

async function main() {
  const argv = process.argv.slice(2), arg = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const dryRun = argv.includes('--dry-run'), since = arg('--since'), out = arg('--out'), reportFile = arg('--report');
  if (since && !/^\d{4}-(0[1-9]|1[0-2])$/.test(since)) throw new Error('--since must be YYYY-MM');
  const sources = arg('--source') ? [arg('--source')] : SOURCE_NAMES;
  if (sources.some(s => !SOURCE_NAMES.includes(s))) throw new Error('--source must be one of ' + SOURCE_NAMES.join(', '));
  const base = process.env.RE_BASE;
  const key = dryRun ? null : await keyFromEnv();
  if (!dryRun && !key) throw new Error('set RE_DEV_KEY_B64_ENV or RE_DEV_KEY_FILE (or use --dry-run)');
  const api = base ? makeCaller(base, key) : null;
  if (!dryRun && !api) throw new Error('RE_BASE is required');
  const only = dryRun && arg('--source');
  const report = await runFetch({ api, since, sources, dryRun, ...(only === 'lvr' ? { lvr: true, rent: true, rent4: true, rentKinds: true, types: true, layouts: true } : only === 'permit' ? { permit: true } : only === 'yearbook' ? { yearbook: true, causes: true } : only === 'unsold' ? { unsold: true, lowUse: true } : only?.startsWith?.('land') && only !== 'landreg' ? { land: true } : ['loan', 'funds', 'jcic', 'loanarea', 'buyers', 'afford', 'landreg', 'causes', 'people', 'survey', 'tax', 'jobless', 'owners', 'housetax', 'presale', 'newcases', 'renewal', 'social'].includes(only) ? { [only]: true } : only?.startsWith?.('index-') ? { index: true } : only?.startsWith?.('cost-') ? { costs: true } : only?.startsWith?.('rentindex-') ? { rentIndex: true } : ['ntpc-age', 'taipei-age'].includes(only) ? { ages: true } : {}) });
  if (out) {
    mkdirSync(out, { recursive: true });
    for (const s of Object.values(report.sources)) for (const b of s.built) writeFileSync(join(out, b.batch_id + '.json'), JSON.stringify(b, null, 1) + '\n');
  }
  for (const s of Object.values(report.sources)) { s.built = s.built.map(b => `${b.batch_id} (${b.rows.length} rows)`); }
  const text = JSON.stringify(report, null, 1);
  if (reportFile) writeFileSync(reportFile, text + '\n');
  console.log(text);
  const bad = Object.values(report.sources).some(s => s.batches.some(b => b.http >= 400 || b.status === 'rejected'));
  if (bad) process.exitCode = 1;
}
if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e.message); process.exit(1); });

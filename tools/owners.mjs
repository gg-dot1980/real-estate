// 非自住住家用房屋持有人數：財政部財政資訊中心「財稅資訊地方稅統計表」表 23-A（縣市歸戶），兩市，109～113 年度。
// 114 年度起來源只公布全國歸戶，沒有縣市，所以年度與檔案是固定清單，不會自動往後找。
import { finalize, ParseError } from './sources.mjs';
import { OWNER_SEGMENTS } from '../src/registry.js';

const need = (c, msg) => { if (!c) throw new ParseError(msg); };
const book = (id, pdf) => ({ page: `https://www.fia.gov.tw/singlehtml/43?cntId=${id}`, pdf: `https://www.fia.gov.tw/download/${pdf}` });
export const OWNER_FILES = {
  2020: book('23fdf164997b451da1e6caea33bc28d9', '5d399d30b3af4a3b85b79f23861f72be'),
  2021: book('2561d891cd864e7f8d2ee36741cfbe42', 'c9d0a12a0ad24a65a00cd091c75d99e6'),
  2022: book('07e0a133bcaa46eba372770378d679a9', 'cd2c934d3d4a45919f147dbca5908e10'),
  2023: book('3bc34cfba3aa4bcfb83f45e6954e2372', 'dd6091d0a27e47599d7dee8a6eaf1e7f'),
  2024: book('9efe346a459c449d8111084e20386759', 'eae5ff87568944eab0616cd9c3f52f78'),
};
const CITY = { 台北市: ['臺北市', 'Taipei City'], 新北市: ['新北市', 'New Taipei City'] };

// PDF text, because the 2023 CSV has broken thousands separators. The six numbers stand beside the Chinese name, or (2020) beside the English one.
export function parseOwners(text, year) {
  const t = String(text).normalize('NFKC'), title = `${year - 1911}年度非自住住家用房屋稅籍個人歸戶統計表(縣市歸戶)`, out = {};
  need(t.replace(/\s+/g, '').includes(title), `owners: not the ${year} city table`);
  for (const [area, [zh, en]] of Object.entries(CITY)) {
    const rows = [...t.matchAll(new RegExp(`^\\s*${zh}([\\d,\\s]*?)\\s${en}([\\d,\\s]*?)$`, 'gm'))]; need(rows.length === 1, `owners: ${rows.length} rows for ${area}`);
    const v = (rows[0][1] + ' ' + rows[0][2]).trim().split(/\s+/); need(v.length === 6 && v.every(x => /^\d{1,3}(,\d{3})*$/.test(x)), `owners: bad row for ${area}`);
    const [total, ...parts] = v.map(x => +x.replace(/,/g, '')); need(parts.reduce((a, b) => a + b, 0) === total, `owners: ${area} groups do not add up to ${total}`);
    out[area] = parts;
  }
  return out;
}
export const buildOwnersBatch = (period, v, meta) => finalize({ metric: 'extra_home_owners', source_id: 'fia-tax', period, source_url: OWNER_FILES[period].page, quality: 'official', published_at: null, ...meta, expect: { areas: 2 },
  raw_summary: `財政部財政資訊中心 財稅資訊地方稅統計表 表 23-A，${period - 1911} 年度非自住住家用房屋稅籍個人歸戶（縣市歸戶），依持有戶數（人）`,
  rows: Object.entries(v).flatMap(([area, parts]) => OWNER_SEGMENTS.map((segment, i) => ({ area, segment, value: parts[i] }))) });

// Reads only the years the site does not have yet; --since reads again from that year.
export async function ownersPass({ get, pdfToText, sha256, since, fetched_at, enabled, actual }) {
  const out = { batches: [], releases: [], checks: [], notes: [] }, metric = 'extra_home_owners';
  if (!enabled) { out.notes.push(`站台尚未提供 ${metric} 指標，非自住房屋持有人數略過`); return out; }
  for (const p of Object.keys(OWNER_FILES).filter(y => since ? y >= since.slice(0, 4) : !actual || y > actual)) try {
    const r = await get(OWNER_FILES[p].pdf); if (r.status !== 200) throw new Error(r.error || 'HTTP ' + r.status);
    out.batches.push(buildOwnersBatch(p, parseOwners(pdfToText(r.buf), +p), { raw_sha256: sha256(r.buf), fetched_at }));
  } catch (e) {
    out.checks.push({ metric, area: '_batch', period: p, status: 'unavailable', reason: ('fetch_or_parse_failed: ' + e.message).slice(0, 280) }); out.notes.push(`${p} 非自住房屋持有人數失敗：${e.message}`);
  }
  out.notes.push(out.batches.length ? `非自住房屋持有人數 ${out.batches[0].period} 至 ${out.batches.at(-1).period}，${out.batches.length} 年` : '非自住房屋持有人數沒有新的年度（來源自 2025 年度起不分縣市）');
  return out;
}

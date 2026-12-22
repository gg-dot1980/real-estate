// Minimal reader for the two spreadsheet formats 新北市地政局 publishes: .xls (BIFF8 inside an OLE2 container) and .xlsx parts already unzipped to text.
// Reads cell values only (numbers, strings, cached formula results); formatting, dates and charts are ignored.
import { ParseError } from './sources.mjs';
const need = (c, msg) => { if (!c) throw new ParseError('xls: ' + msg); };

// The Workbook stream of an OLE2 file.
function workbookStream(b) {
  need(b.length > 512 && b.readUInt32LE(0) === 0xe011cfd0 && b.readUInt32LE(4) === 0xe11ab1a1, 'not an OLE2 file');
  const size = 1 << b.readUInt16LE(30), END = 0xfffffffa, sector = i => { const o = (i + 1) * size; need(o + size <= b.length + size - 1, 'sector outside file'); return b.subarray(o, o + size); };
  const difat = Array.from({ length: 109 }, (_, i) => b.readUInt32LE(76 + i * 4));
  for (let s = b.readUInt32LE(68), n = b.readUInt32LE(72); s < END && n-- > 0;) { const d = sector(s); for (let i = 0; i < size / 4 - 1; i++) difat.push(d.readUInt32LE(i * 4)); s = d.readUInt32LE(size - 4); }
  const fat = difat.filter(s => s < END).map(sector), next = i => fat[Math.floor(i / (size / 4))].readUInt32LE(i % (size / 4) * 4);
  const chain = first => { const out = [], limit = b.length / size + 1; for (let s = first; s < END; s = next(s)) { need(out.length < limit, 'sector loop'); out.push(sector(s)); } return Buffer.concat(out); };
  const dir = chain(b.readUInt32LE(48));
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const name = dir.toString('utf16le', o, o + Math.max(0, dir.readUInt16LE(o + 64) - 2));
    // Streams under 4096 bytes live elsewhere; a real report is never that small.
    if (name === 'Workbook' && dir[o + 66] === 2) { const len = dir.readUInt32LE(o + 120); need(len >= 4096, 'workbook too small'); return chain(dir.readUInt32LE(o + 116)).subarray(0, len); }
  }
  throw new ParseError('xls: no Workbook stream');
}

// Shared strings may break across CONTINUE records; a broken string restarts with its own 8/16-bit flag.
function sharedStrings(parts) {
  let p = 0, o = 8; const out = [], total = parts[0].readUInt32LE(4);
  const hop = () => { while (p < parts.length && o >= parts[p].length) { o -= parts[p].length; p++; } };
  const u8 = () => { hop(); return parts[p][o++]; }, u16 = () => u8() | u8() << 8, u32 = () => u16() + u16() * 65536;
  while (out.length < total) {
    const len = u16(); let flag = u8(), left = len, s = '';
    const runs = flag & 8 ? u16() : 0, ext = flag & 4 ? u32() : 0;
    while (left) {
      if (o >= parts[p].length) { p++; o = 0; flag = parts[p][o++]; }
      const w = flag & 1 ? 2 : 1, n = Math.min(left, Math.floor((parts[p].length - o) / w)); need(n > 0, 'bad shared string');
      s += parts[p].toString(w === 2 ? 'utf16le' : 'latin1', o, o + n * w); o += n * w; left -= n;
    }
    o += runs * 4 + ext; out.push(s);
  }
  return out;
}
const rk = v => { const x = v & 2 ? v >> 2 : (() => { const b = Buffer.alloc(8); b.writeInt32LE(v & ~3, 4); return b.readDoubleLE(0); })(); return v & 1 ? x / 100 : x; };

// Returns [{ name, cell(row, column) }], both counted from 0; an empty cell is null.
export function readXls(buf) {
  const w = workbookStream(buf), record = o => ({ id: w.readUInt16LE(o), data: w.subarray(o + 4, o + 4 + w.readUInt16LE(o + 2)), end: o + 4 + w.readUInt16LE(o + 2) });
  need(w.readUInt16LE(4) === 0x600, 'not BIFF8');
  const sheets = []; let sst = [];
  for (let o = 0; o + 4 <= w.length;) {
    const r = record(o); o = r.end;
    if (r.id === 0x0a) break;
    need(r.id !== 0x2f, 'file is encrypted');
    if (r.id === 0x85) sheets.push({ at: r.data.readUInt32LE(0), name: r.data.toString(r.data[7] & 1 ? 'utf16le' : 'latin1', 8, 8 + r.data[6] * (r.data[7] & 1 ? 2 : 1)) });
    if (r.id === 0xfc) { const parts = [r.data]; for (let n; o + 4 <= w.length && (n = record(o)).id === 0x3c; o = n.end) parts.push(n.data); sst = sharedStrings(parts); }
  }
  return sheets.map(({ at, name }) => {
    const cells = new Map(), put = (d, v, c = d.readUInt16LE(2)) => cells.set(d.readUInt16LE(0) * 256 + c, v); let depth = 0, formula = null;
    for (let o = at; o + 4 <= w.length;) {
      const { id, data: d, end } = record(o); o = end;
      if (id === 0x809) depth++; else if (id === 0x0a) { if (--depth <= 0) break; }
      if (depth > 1) continue; // an embedded chart
      if (id === 0xfd) put(d, sst[d.readUInt32LE(6)]);
      else if (id === 0x203) put(d, d.readDoubleLE(6));
      else if (id === 0x27e) put(d, rk(d.readInt32LE(6)));
      else if (id === 0xbd) for (let i = 4, c = d.readUInt16LE(2); i + 6 <= d.length - 2; i += 6) put(d, rk(d.readInt32LE(i + 2)), c++);
      else if (id === 0x06) { if (d.readUInt16LE(12) !== 0xffff) put(d, d.readDoubleLE(6)); else if (d[6] === 0) formula = d; } // text results follow in their own record
      else if (id === 0x207 && formula) { put(formula, d[2] & 1 ? d.toString('utf16le', 3, 3 + d.readUInt16LE(0) * 2) : d.toString('latin1', 3, 3 + d.readUInt16LE(0))); formula = null; }
    }
    return { name, cell: (r, c) => cells.get(r * 256 + c) ?? null };
  });
}

// First worksheet of an .xlsx as rows of { A: value, B: value }.
export function readXlsxRows(sheetXml, stringsXml) {
  const text = s => [...s.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map(m => m[1]).join('').replace(/&(lt|gt|quot|apos|amp);/g, (_, e) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e]);
  const strings = [...String(stringsXml).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => text(m[1]));
  return [...String(sheetXml).matchAll(/<row [^>]*>([\s\S]*?)<\/row>/g)].map(([, r]) => Object.fromEntries([...r.matchAll(/<c r="([A-Z]+)\d+"([^>]*)>([\s\S]*?)<\/c>/g)].map(([, col, attr, body]) => {
    const v = body.match(/<v>([^<]*)<\/v>/)?.[1];
    return [col, /t="s"/.test(attr) ? strings[+v] : /t="inlineStr"/.test(attr) ? text(body) : v == null ? null : /t="str"/.test(attr) ? v : +v];
  })));
}

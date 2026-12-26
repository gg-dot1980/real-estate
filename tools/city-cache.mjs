// 用 node --import 載入：七個縣市讀的多半是同一批全國檔案，每個網址在一次執行裡只下載一次。查詢網（有登入狀態的表單）不快取。
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.RE_CITY_CACHE, real = globalThis.fetch;
if (dir) globalThis.fetch = async (url, o = {}) => {
  if ((o.method || 'GET') !== 'GET' || String(url).includes('member.jcic.org.tw')) return real(url, o);
  const f = join(dir, createHash('sha256').update(String(url)).digest('hex').slice(0, 32));
  if (existsSync(f)) { const { type, modified } = JSON.parse(readFileSync(f + '.json', 'utf8')); return new Response(readFileSync(f), { headers: { 'content-type': type, ...(modified && { 'last-modified': modified }) } }); }
  const r = await real(url, o), buf = Buffer.from(await r.arrayBuffer()), type = r.headers.get('content-type') || '', modified = r.headers.get('last-modified');
  if (r.status === 200 && buf.length) { const tmp = `${f}.${process.pid}`; writeFileSync(f + '.json', JSON.stringify({ type, modified })); writeFileSync(tmp, buf); renameSync(tmp, f); }
  return new Response(buf.length ? buf : null, { status: r.status, headers: { 'content-type': type, ...(modified && { 'last-modified': modified }) } });
};

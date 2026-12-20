// Ed25519 request signing shared by the site (verify) and the DEV client (sign).
// Uses only WebCrypto, available in Workers and Node >= 20.
import { LIMITS } from './registry.js';

export const SCHEME = 'RE-DEV-SIG-v1';
export const PURPOSE = 'housing-maintenance';
const SPKI_PREFIX = '302a300506032b6570032100';

const enc = new TextEncoder();
export const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const fromHex = s => Uint8Array.from(s.match(/../g).map(h => parseInt(h, 16)));
export function b64decode(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/').replace(/[\s=]+/g, '');
  const bin = atob(s + '='.repeat((4 - s.length % 4) % 4));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}
export function b64url(buf) {
  let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function sha256hex(data) {
  return hex(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? enc.encode(data) : data));
}

// Accepts an OpenSSH public key line, a PEM SPKI block, raw base64/base64url or hex (32 bytes).
export function parsePublicKey(text) {
  const s = String(text || '').trim();
  if (!s) throw new Error('empty public key');
  let raw;
  if (s.startsWith('ssh-ed25519 ')) {
    const wire = b64decode(s.split(/\s+/)[1]);
    const dv = new DataView(wire.buffer, wire.byteOffset);
    const tlen = dv.getUint32(0);
    if (new TextDecoder().decode(wire.slice(4, 4 + tlen)) !== 'ssh-ed25519') throw new Error('not ssh-ed25519');
    const klen = dv.getUint32(4 + tlen);
    raw = wire.slice(8 + tlen, 8 + tlen + klen);
  } else if (s.includes('BEGIN PUBLIC KEY')) {
    const der = b64decode(s.replace(/-----[^-]+-----/g, ''));
    if (hex(der.slice(0, 12)) !== SPKI_PREFIX) throw new Error('not an Ed25519 SPKI key');
    raw = der.slice(12);
  } else if (/^[0-9a-f]{64}$/i.test(s)) raw = fromHex(s);
  else raw = b64decode(s);
  if (raw.length !== 32) throw new Error('Ed25519 public key must be 32 bytes');
  return raw;
}

export async function keyId(raw) { return (await sha256hex(raw)).slice(0, 16); }

export function canonical({ host, method, path, query, timestamp, nonce, bodySha }) {
  const q = [...new URLSearchParams(query || '')].sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)
    .map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
  return [SCHEME, 'purpose:' + PURPOSE, 'host:' + host, 'method:' + method.toUpperCase(), 'path:' + path, 'query:' + q,
    'timestamp:' + timestamp, 'nonce:' + nonce, 'content-sha256:' + bodySha].join('\n');
}

export class AuthError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

// Verifies a maintenance request. Returns { keyId }. Throws AuthError otherwise.
// Nonce storage is done by the caller (see worker.js) so verification stays pure.
export async function verifyRequest(request, bodyBytes, env, nowSec) {
  if (!env.RE_DEV_PUBLIC_KEY) throw new AuthError(503, 'maintenance_disabled_no_public_key');
  const url = new URL(request.url);
  if (url.protocol !== 'https:') throw new AuthError(403, 'https_required');
  if (env.RE_SITE_HOST && url.host !== env.RE_SITE_HOST) throw new AuthError(403, 'wrong_site');
  const h = name => request.headers.get(name) || '';
  const timestamp = h('x-re-timestamp'), nonce = h('x-re-nonce'), bodySha = h('x-re-content-sha256').toLowerCase(), sig = h('x-re-signature'), kid = h('x-re-key-id');
  if (!timestamp || !nonce || !bodySha || !sig || !kid) throw new AuthError(401, 'missing_signature_headers');
  if (!/^\d{10}$/.test(timestamp)) throw new AuthError(401, 'bad_timestamp');
  if (Math.abs(nowSec - Number(timestamp)) > LIMITS.clockSkewSec) throw new AuthError(401, 'expired_or_future_timestamp');
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(nonce)) throw new AuthError(401, 'bad_nonce');
  let raw;
  try { raw = parsePublicKey(env.RE_DEV_PUBLIC_KEY); } catch { throw new AuthError(503, 'maintenance_disabled_bad_public_key'); }
  const expectedKid = await keyId(raw);
  if (kid !== expectedKid) throw new AuthError(401, 'unknown_key');
  if (bodySha !== await sha256hex(bodyBytes)) throw new AuthError(401, 'body_digest_mismatch');
  const message = canonical({ host: url.host, method: request.method, path: url.pathname, query: url.search, timestamp, nonce, bodySha });
  let ok = false;
  try {
    const key = await crypto.subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
    ok = await crypto.subtle.verify({ name: 'Ed25519' }, key, b64decode(sig), enc.encode(message));
  } catch { ok = false; }
  if (!ok) throw new AuthError(401, 'bad_signature');
  return { keyId: expectedKid, nonce, expiresAt: Number(timestamp) + LIMITS.clockSkewSec };
}

// Client side: sign with a WebCrypto Ed25519 private CryptoKey.
export async function signHeaders({ url, method, body = '', privateKey, publicRaw, nowSec = Math.floor(Date.now() / 1000), nonce }) {
  const u = new URL(url);
  const bytes = typeof body === 'string' ? enc.encode(body) : body;
  const bodySha = await sha256hex(bytes);
  nonce = nonce || b64url(crypto.getRandomValues(new Uint8Array(18)));
  const timestamp = String(nowSec);
  const message = canonical({ host: u.host, method, path: u.pathname, query: u.search, timestamp, nonce, bodySha });
  const sig = await crypto.subtle.sign({ name: 'Ed25519' }, privateKey, enc.encode(message));
  return {
    'x-re-timestamp': timestamp, 'x-re-nonce': nonce, 'x-re-content-sha256': bodySha,
    'x-re-key-id': await keyId(publicRaw), 'x-re-signature': b64url(sig),
  };
}

#!/usr/bin/env node
// DEV maintenance client. Signs requests with the Slime DEV Ed25519 private key that stays
// on the DEV machine. The key is read from a file and never printed or sent.
//
//   RE_BASE=https://<site> RE_DEV_KEY_FILE=~/.ssh/slime_dev_ed25519 node tools/dev-client.mjs <command> [files...]
//   commands: pubkey | whoami | status | snapshot | audit | import <batch.json...> | checks <run.json> | releases <releases.json>
import { readFileSync } from 'node:fs';
import { createPrivateKey, createPublicKey, webcrypto } from 'node:crypto';
import { signHeaders } from '../src/auth.js';

const PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

export function loadPrivateKey(text) {
  text = String(text).trim();
  if (text.includes('BEGIN OPENSSH PRIVATE KEY')) {
    const buf = Buffer.from(text.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''), 'base64');
    let o = 15; // "openssh-key-v1\0"
    if (buf.subarray(0, 15).toString('latin1') !== 'openssh-key-v1\0') throw new Error('not an OpenSSH key');
    const str = () => { const n = buf.readUInt32BE(o); o += 4; const v = buf.subarray(o, o + n); o += n; return v; };
    if (str().toString() !== 'none') throw new Error('encrypted OpenSSH key: export an unencrypted copy to a private temp file or use PKCS8 PEM');
    str(); str(); o += 4; str(); // kdf, kdfopts, nkeys, public
    const priv = str(); o = 0;
    const p = priv, rd = () => { const n = p.readUInt32BE(o); o += 4; const v = p.subarray(o, o + n); o += n; return v; };
    o = 8; if (rd().toString() !== 'ssh-ed25519') throw new Error('not ssh-ed25519'); rd();
    const seed = rd().subarray(0, 32);
    return createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, seed]), format: 'der', type: 'pkcs8' });
  }
  return createPrivateKey(text);
}

export async function signer(keyObject) {
  if (keyObject.asymmetricKeyType !== 'ed25519') throw new Error('key is not Ed25519');
  const der = keyObject.export({ format: 'der', type: 'pkcs8' });
  const privateKey = await webcrypto.subtle.importKey('pkcs8', der, { name: 'Ed25519' }, false, ['sign']);
  const publicRaw = new Uint8Array(createPublicKey(keyObject).export({ format: 'der', type: 'spki' }).subarray(12));
  return { privateKey, publicRaw };
}

async function main() {
  const [cmd, ...files] = process.argv.slice(2);
  const base = process.env.RE_BASE, keyFile = process.env.RE_DEV_KEY_FILE;
  if (!cmd) { console.error('usage: see header of tools/dev-client.mjs'); process.exit(2); }
  const key = keyFile ? await signer(loadPrivateKey(readFileSync(keyFile.replace(/^~/, process.env.HOME), 'utf8'))) : null;
  if (cmd === 'pubkey') { if (!key) throw new Error('RE_DEV_KEY_FILE not set'); console.log(Buffer.from(key.publicRaw).toString('base64')); return; }
  if (!base || !base.startsWith('https://')) throw new Error('RE_BASE must be an https URL');
  const call = async (method, path, body) => {
    const url = new URL(path, base).toString(), text = body ? JSON.stringify(body) : '';
    const headers = { 'content-type': 'application/json' };
    if (path.startsWith('/api/v1/dev/')) { if (!key) throw new Error('RE_DEV_KEY_FILE not set'); Object.assign(headers, await signHeaders({ url, method, body: text, ...key })); }
    const res = await fetch(url, { method, headers, body: body ? text : undefined });
    const out = await res.text();
    console.log(res.status, out.length > 4000 ? out.slice(0, 4000) + '…' : out);
    if (!res.ok) process.exitCode = 1;
  };
  const read = f => JSON.parse(readFileSync(f, 'utf8'));
  if (cmd === 'whoami') return call('GET', '/api/v1/dev/whoami');
  if (cmd === 'audit') return call('GET', '/api/v1/dev/audit');
  if (cmd === 'status') return call('GET', '/api/v1/status');
  if (cmd === 'snapshot') return call('GET', '/api/v1/snapshot');
  if (cmd === 'import') { for (const f of files) await call('POST', '/api/v1/dev/batches', read(f)); return; }
  if (cmd === 'checks') return call('POST', '/api/v1/dev/checks', read(files[0]));
  if (cmd === 'releases') return call('POST', '/api/v1/dev/releases', read(files[0]));
  throw new Error('unknown command ' + cmd);
}
if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e.message); process.exit(1); });

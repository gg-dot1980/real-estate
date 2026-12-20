// Minimal D1-compatible wrapper over node:sqlite for local tests and the test database.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';

class Stmt {
  constructor(db, sql, args = []) { this.db = db; this.sql = sql; this.args = args; }
  bind(...args) { return new Stmt(this.db, this.sql, args.map(a => a === undefined ? null : a)); }
  _s() { return this.db.prepare(this.sql); }
  async all() { return { success: true, results: this._s().all(...this.args).map(r => ({ ...r })) }; }
  async first() { const r = this._s().get(...this.args); return r ? { ...r } : null; }
  async run() { const r = this._s().run(...this.args); return { success: true, meta: { changes: Number(r.changes) } }; }
  _runSync() { this._s().run(...this.args); }
}

export function openD1(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys=ON');
  return {
    raw: db,
    prepare: sql => new Stmt(db, sql),
    exec: async sql => { db.exec(sql); },
    batch: async stmts => {
      db.exec('BEGIN');
      try { const out = stmts.map(s => (s._runSync(), { success: true })); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}

export function migrate(d1, dir = new URL('../migrations/', import.meta.url)) {
  for (const f of readdirSync(dir).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort()) d1.raw.exec(readFileSync(new URL(f, dir), 'utf8'));
}

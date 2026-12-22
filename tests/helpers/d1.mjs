// A small stand-in for Cloudflare D1 on top of node:sqlite, enough for the
// queries in src/server: prepare/bind/first/all/run and batch (one transaction).
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

class Statement {
  constructor(db, sql, params = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }
  bind(...params) {
    return new Statement(this.db, this.sql, params);
  }
  // D1 accepts ?1, ?2 … ; node:sqlite binds them positionally as well.
  stmt() {
    return this.db.prepare(this.sql);
  }
  async first() {
    return this.stmt().get(...this.params) ?? null;
  }
  async all() {
    return { results: this.stmt().all(...this.params), success: true, meta: {} };
  }
  async run() {
    const r = this.stmt().run(...this.params);
    return { results: [], success: true, meta: { changes: Number(r.changes) } };
  }
  runSync() {
    if (/^\s*(select|with)\b/i.test(this.sql) || /\breturning\b/i.test(this.sql)) {
      return { results: this.stmt().all(...this.params), success: true, meta: {} };
    }
    const r = this.stmt().run(...this.params);
    return { results: [], success: true, meta: { changes: Number(r.changes) } };
  }
}

export function createD1() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../../migrations/', import.meta.url);
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) {
    db.exec(readFileSync(new URL(name, dir), 'utf8'));
  }
  return {
    raw: db,
    prepare: (sql) => new Statement(db, sql),
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const out = statements.map((s) => s.runSync());
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

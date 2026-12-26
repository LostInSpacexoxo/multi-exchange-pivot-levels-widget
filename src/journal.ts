import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { day, type Query } from './domain.js';

export const caps = Object.freeze({ order: 100, hour: 250, day: 500, open: 3 });

function transaction<T>(work: (db: DatabaseSync) => T) {
  const dir = join(homedir(), '.pivot-levels');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, 'orders.sqlite'));
  try {
    db.exec(`PRAGMA busy_timeout=5000;
PRAGMA synchronous=FULL;
BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS orders(
id INTEGER PRIMARY KEY, created INTEGER NOT NULL, owner TEXT NOT NULL, exchange TEXT NOT NULL,
asset TEXT NOT NULL, cents INTEGER NOT NULL CHECK(cents BETWEEN 1 AND 10000), plan TEXT NOT NULL,
state TEXT NOT NULL CHECK(state IN ('pending','open','canceling','unknown','closed')), remote TEXT,
UNIQUE(owner,exchange,asset,remote)
) STRICT;`);
    const result = work(db);
    db.exec('COMMIT');
    return result;
  } finally {
    db.close();
  }
}

export function budget(q: Query, cents: number, submission?: { owner: string; plan: string }) {
  return transaction((db) => {
    const now = Date.now();
    const usage = db
      .prepare(`SELECT
coalesce(sum(cents) FILTER (WHERE created>=?),0) AS hour,
coalesce(sum(cents) FILTER (WHERE created>=?),0) AS today,
count(*) FILTER (WHERE state!='closed') AS active,
count(*) FILTER (WHERE exchange=? AND asset=? AND state IN ('unknown','pending','canceling')) AS uncertain
FROM orders`)
      .get(now - 3600000, day(now), q.exchange, q.asset);
    const checks = {
      order: cents > 0 && cents <= caps.order * 100,
      hour: Number(usage?.hour) + cents <= caps.hour * 100,
      day: Number(usage?.today) + cents <= caps.day * 100,
      open: Number(usage?.active) < caps.open,
      resolved: usage?.uncertain === 0,
    };
    let id = 0;
    if (submission) {
      if (!Object.values(checks).every(Boolean))
        throw new Error('Safety check failed, limit or unresolved order');
      id = Number(
        db
          .prepare(
            "INSERT INTO orders(created,owner,exchange,asset,cents,plan,state) VALUES(?,?,?,?,?,?,'pending')",
          )
          .run(now, submission.owner, q.exchange, q.asset, cents, submission.plan).lastInsertRowid,
      );
    }
    return { checks, id };
  });
}
export function claim(q: Query, owner: string, orderId: string, live: boolean) {
  return transaction((db) => {
    const row = db
      .prepare("SELECT id FROM orders WHERE owner=? AND exchange=? AND asset=? AND remote=? AND state='open'")
      .get(owner, q.exchange, q.asset, orderId);
    if (!row) throw new Error('No matching open owned order');
    const id = Number(row.id);
    if (live) db.prepare("UPDATE orders SET state='canceling' WHERE id=?").run(id);
    return id;
  });
}
export function finish(id: number, state: 'open' | 'closed' | 'unknown', remote?: string) {
  transaction((db) => {
    const r = db
      .prepare(
        "UPDATE orders SET state=?,remote=coalesce(?,remote) WHERE id=? AND state IN ('pending','canceling')",
      )
      .run(state, remote ?? null, id);
    if (r.changes !== 1) throw new Error('Invalid journal transition');
  });
}

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import { openDatabase } from '../src/server/db.js';

describe('carpool migration to There and Back', () => {
  it('turns each old car into a There car and a Back car, keeping everything', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabin-cars-'));
    const dbPath = path.join(dir, 'cabin.db');
    try {
      // A database as it was before this change: the old carpools table only.
      const old = new DatabaseSync(dbPath);
      old.exec(`
        CREATE TABLE trips (id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL,
          password_hash TEXT NOT NULL, password_enc TEXT NOT NULL, created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL);
        CREATE TABLE carpools (id TEXT PRIMARY KEY, trip_id TEXT NOT NULL, driver_name TEXT NOT NULL,
          departing_from TEXT NOT NULL DEFAULT '', departure_time TEXT NOT NULL DEFAULT '',
          return_time TEXT NOT NULL DEFAULT '', seats INTEGER NOT NULL DEFAULT 3,
          passengers_json TEXT NOT NULL DEFAULT '[]', notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL);
        INSERT INTO trips VALUES ('t1', 'tahoe', 'Tahoe', '', '', '2026-01-01', '2026-01-01');
        INSERT INTO carpools VALUES ('c1', 't1', 'Alice', 'SF Mission', 'Fri 2pm', 'Sun 11am', 3,
          '["Bob"]', 'AWD', '2026-01-02');
      `);
      old.close();

      const db = openDatabase(dbPath);
      const rows = db
        .prepare('SELECT direction, name, riders_json, notes FROM carpools ORDER BY direction DESC')
        .all() as Array<{ direction: string; name: string; riders_json: string; notes: string }>;
      assert.equal(rows.length, 2);
      const riders = [
        { name: 'Alice', note: 'SF Mission' },
        { name: 'Bob', note: '' },
        { name: '', note: '' },
        { name: '', note: '' },
      ];
      assert.deepEqual(
        rows.map((r) => [r.direction, JSON.parse(r.riders_json), r.notes]),
        [
          ['there', riders, 'Leaving Fri 2pm\nAWD'],
          ['back', riders, 'Returning Sun 11am\nAWD'],
        ],
      );
      db.close();

      // Running it again changes nothing.
      const again = openDatabase(dbPath);
      assert.equal((again.prepare('SELECT COUNT(*) AS n FROM carpools').get() as { n: number }).n, 2);
      again.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

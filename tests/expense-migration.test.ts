import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { it } from 'node:test';
import { openDatabase } from '../src/server/db.js';
import { loadTripState, type TripRow } from '../src/server/routes/trip.js';
import { calculateSettlements } from '../src/shared/settlement.js';

it('preserves legacy expenses, participants, and balances when reopening the database', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabin-expense-migration-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dbPath = path.join(dir, 'cabin.db');
  const old = openDatabase(dbPath);
  try {
    old.exec(`
      ALTER TABLE expenses DROP COLUMN kind;
      ALTER TABLE expenses DROP COLUMN recipient_person_id;
      ALTER TABLE expenses DROP COLUMN paid_date;
      ALTER TABLE expenses DROP COLUMN splits_json;

      INSERT INTO trips (id, slug, title, password_hash, password_enc, created_at, updated_at)
        VALUES ('trip', 'demo', 'Demo cabin', '', '', '2027-01-16', '2027-01-16');
      INSERT INTO people (id, trip_id, name, created_at, updated_at)
        VALUES ('alice', 'trip', 'Alice', '2027-01-16', '2027-01-16'),
               ('bob', 'trip', 'Bob', '2027-01-16', '2027-01-16');
      INSERT INTO expenses
        VALUES ('even', 'trip', 'alice', 'Groceries', 10000, 1, '2027-01-16'),
               ('individual', 'trip', 'alice', 'Lift ticket', 2500, 0, '2027-01-17');
      INSERT INTO expense_participants VALUES ('individual', 'bob');
    `);
  } finally {
    old.close();
  }

  for (let open = 0; open < 2; open++) {
    const db = openDatabase(dbPath);
    try {
      const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get('trip') as unknown as TripRow;
      const state = loadTripState(db, trip, false, false);
      assert.deepEqual(state.expenses.map((expense) => [
        expense.id, expense.kind, expense.toPersonId, expense.splits, expense.participantIds,
      ]), [
        ['individual', 'expense', null, [], ['bob']],
        ['even', 'expense', null, [], []],
      ]);
      const settlement = calculateSettlements(state.people, state.expenses, 'hub', null);
      assert.equal(settlement.totalSpentCents, 12500);
      assert.deepEqual(settlement.transfers.map((transfer) => [
        transfer.fromPersonId, transfer.toPersonId, transfer.amountCents,
      ]), [['bob', 'alice', 7500]]);
    } finally {
      db.close();
    }
  }
});

import assert from 'node:assert/strict';
import { it } from 'node:test';
import { expenseCreateSchema, paymentCreateSchema } from '../src/shared/schemas.js';

const alice = '11111111-1111-4111-8111-111111111111';
const bob = '22222222-2222-4222-8222-222222222222';

it('validates payment people, cents, dates, and the optional note', () => {
  const payment = { fromPersonId: alice, toPersonId: bob, amountCents: 4000, date: '2028-02-29' };
  assert.equal(paymentCreateSchema.parse(payment).note, '');
  assert.equal(paymentCreateSchema.parse({ ...payment, note: '  Groceries  ' }).note, 'Groceries');
  for (const invalid of [
    { toPersonId: alice },
    { toPersonId: 'missing' },
    { amountCents: 0 },
    { amountCents: 1.5 },
    { date: '2027-02-29' },
    { date: '' },
    { note: 'a'.repeat(241) },
  ]) {
    assert.equal(paymentCreateSchema.safeParse({ ...payment, ...invalid }).success, false);
  }
});

it('accepts legacy even splits and validates uneven percentages and participants', () => {
  const expense = {
    payerPersonId: alice, description: 'Groceries', amountCents: 4001,
    splitEveryone: false, participantIds: [alice, bob],
  };
  assert.deepEqual(expenseCreateSchema.parse(expense).splits, []);
  const splits = [{ personId: alice, percent: 60.25 }, { personId: bob, percent: 39.75 }];
  assert.deepEqual(expenseCreateSchema.parse({ ...expense, splits }).splits, splits);
  for (const invalid of [
    { participantIds: [alice], splits },
    { splits: [{ personId: alice, percent: 99.99 }] },
    { splits: [{ personId: alice, percent: 60.001 }, { personId: bob, percent: 39.999 }] },
    { splits: [{ personId: alice, percent: 50 }, { personId: alice, percent: 50 }] },
    { splits: [{ personId: alice, percent: 101 }, { personId: bob, percent: -1 }] },
  ]) {
    assert.equal(expenseCreateSchema.safeParse({ ...expense, ...invalid }).success, false);
  }
});

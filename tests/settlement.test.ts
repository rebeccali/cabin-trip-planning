import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calculateSettlements } from '../src/shared/settlement.js';
import type { Expense, Person } from '../src/shared/types.js';

function makePerson(id: string, name: string, venmo = ''): Person {
  return {
    id,
    tripId: 't1',
    name,
    likelihood: 100,
    contact: '',
    venmo,
    dietary: '',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

function makeExpense(
  id: string,
  payerPersonId: string,
  amountCents: number,
  splitEveryone: boolean,
  participantIds: string[] = [],
): Expense {
  return {
    id,
    tripId: 't1',
    payerPersonId,
    description: `item-${id}`,
    amountCents,
    splitEveryone,
    participantIds,
    createdAt: '2026-01-01T00:00:00Z',
  };
}

function assertBalancesSettleToZero(
  balances: ReadonlyArray<{ personId: string; netCents: number }>,
  transfers: ReadonlyArray<{ fromPersonId: string; toPersonId: string; amountCents: number }>,
) {
  const sum = balances.reduce((s, b) => s + b.netCents, 0);
  assert.equal(sum, 0, 'net balances must sum to 0');

  const remaining = new Map(balances.map((b) => [b.personId, b.netCents]));
  for (const t of transfers) {
    assert.ok(t.amountCents > 0, 'transfer amount must be positive');
    assert.notEqual(t.fromPersonId, t.toPersonId, 'cannot transfer to self');
    remaining.set(t.fromPersonId, (remaining.get(t.fromPersonId) ?? 0) + t.amountCents);
    remaining.set(t.toPersonId, (remaining.get(t.toPersonId) ?? 0) - t.amountCents);
  }
  for (const [pid, rem] of remaining.entries()) {
    assert.equal(rem, 0, `person ${pid} must settle to exactly 0 cents, got ${rem}`);
  }
}

describe('calculateSettlements', () => {
  it('handles indivisible cent remainders without losing a penny', () => {
    const people = [
      makePerson('p1', 'Alice', 'alice'),
      makePerson('p2', 'Bob'),
      makePerson('p3', 'Cara'),
    ];
    const expenses = [makeExpense('e1', 'p1', 1000, true)];

    const res = calculateSettlements(people, expenses, 'hub', null);
    assert.equal(res.totalSpentCents, 1000);
    assert.equal(res.hubPersonId, 'p1');
    assert.equal(res.transfers.length, 2);
    assertBalancesSettleToZero(res.balances, res.transfers);
  });

  it('defaults hub to the person who paid the single largest expense', () => {
    // Bob pays 4 small expenses totaling $400 ($100 each)
    // Alice pays 1 large expense of $350 (e.g. Airbnb deposit)
    // Largest single expense belongs to Alice -> Alice is default hub!
    const people = [
      makePerson('p1', 'Alice', 'alice-v'),
      makePerson('p2', 'Bob', 'bob-v'),
      makePerson('p3', 'Cara', 'cara-v'),
    ];
    const expenses = [
      makeExpense('e1', 'p2', 10000, true),
      makeExpense('e2', 'p2', 10000, true),
      makeExpense('e3', 'p2', 10000, true),
      makeExpense('e4', 'p2', 10000, true),
      makeExpense('e5', 'p1', 35000, true),
    ];

    const res = calculateSettlements(people, expenses, 'hub', null);
    assert.equal(res.hubPersonId, 'p1');
    assertBalancesSettleToZero(res.balances, res.transfers);
    for (const t of res.transfers) {
      assert.ok(t.fromPersonId === 'p1' || t.toPersonId === 'p1');
    }
  });

  it('routes all settlements through an explicitly chosen hub person accurately', () => {
    const people = [
      makePerson('p1', 'Host', 'host-venmo'),
      makePerson('p2', 'Alice', 'alice-v'),
      makePerson('p3', 'Bob', 'bob-v'),
      makePerson('p4', 'Cara', 'cara-v'),
    ];
    const expenses = [
      makeExpense('e1', 'p1', 40000, true),
      makeExpense('e2', 'p2', 20000, true),
    ];

    const res = calculateSettlements(people, expenses, 'hub', 'p1');
    assert.equal(res.hubPersonId, 'p1');
    assert.equal(res.transfers.length, 3);
    assertBalancesSettleToZero(res.balances, res.transfers);

    const aliceReimburse = res.transfers.find((t) => t.toPersonId === 'p2');
    assert.equal(aliceReimburse?.amountCents, 5000);
    assert.equal(aliceReimburse?.toVenmo, 'alice-v');
  });
});

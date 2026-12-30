import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  allocateUnevenCents,
  buildAmountSplits,
  calculateSettlements,
  copySplits,
  refitSplits,
  validateUnevenSplits,
  withPercents,
} from '../src/shared/settlement.js';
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

describe('payments and uneven splits', () => {
  it('credits the sender and debits the recipient without increasing trip spending', () => {
    const people = [makePerson('a', 'Alice'), makePerson('b', 'Bob')];
    const expense = makeExpense('expense', 'b', 10000, true);
    const payment: Expense = {
      ...makeExpense('payment', 'a', 4000, false),
      kind: 'payment',
      toPersonId: 'b',
    };
    const result = calculateSettlements(people, [expense, payment], 'hub', null);
    assert.equal(result.totalSpentCents, 10000);
    assert.equal(result.hubPersonId, 'b');
    assert.deepEqual(result.balances.map((b) => [b.paidCents, b.shareCents, b.netCents]), [
      [0, 5000, -1000],
      [10000, 5000, 1000],
    ]);
    assert.equal(result.transfers[0]?.amountCents, 1000);
    assertBalancesSettleToZero(result.balances, result.transfers);
  });

  it('uses approved percentages and distributes fractional cents by largest remainder', () => {
    const people = ['a', 'b', 'c', 'd'].map((id) => makePerson(id, id));
    const splits = [
      { personId: 'b', percent: 33.33 },
      { personId: 'a', percent: 33.33 },
      { personId: 'c', percent: 33.34 },
      { personId: 'd', percent: 0 },
    ];
    assert.equal(validateUnevenSplits(splits).valid, true);
    assert.equal(validateUnevenSplits(splits.slice(0, 2)).valid, false);
    assert.equal(validateUnevenSplits([{ personId: 'a', percent: 100.001 }]).valid, false);
    const shares = allocateUnevenCents(1001, splits);
    assert.deepEqual(people.map((p) => shares.get(p.id)), [334, 333, 334, 0]);
    assert.equal([...shares.values()].reduce((sum, cents) => sum + cents, 0), 1001);

    const expense = { ...makeExpense('expense', 'a', 1001, true), splits };
    const result = calculateSettlements(people, [expense], 'hub', null);
    assert.deepEqual(result.balances.map((b) => b.shareCents), [334, 333, 334, 0]);
    assertBalancesSettleToZero(result.balances, result.transfers);
  });
});

describe('ratio, dollar and copied splits', () => {
  const ratio = withPercents([
    { personId: 'a', weight: 2, basis: 'ratio' },
    { personId: 'b', weight: 1, basis: 'ratio' },
  ]);

  it('allocates ratios from exact weights, not rounded percentages', () => {
    assert.deepEqual(ratio.map((s) => s.percent), [66.67, 33.33]);
    assert.deepEqual([...allocateUnevenCents(3_000_000, ratio)], [['a', 2_000_000], ['b', 1_000_000]]);
    assert.deepEqual(copySplits(ratio), ratio);
  });

  it('allocates the rest evenly and re-divides it when the amount changes', () => {
    const splits = buildAmountSplits(10_000, [{ personId: 'a', cents: 4000 }], ['b', 'c', 'd'])!;
    assert.deepEqual(splits.map((s) => s.weight), [4000, 2000, 2000, 2000]);
    assert.equal(validateUnevenSplits(splits).valid, true);
    assert.deepEqual(refitSplits(10_001, splits)!.map((s) => s.weight), [4000, 2001, 2000, 2000]);
    assert.equal(refitSplits(3999, splits), null);
    assert.equal(buildAmountSplits(10_000, [{ personId: 'a', cents: 4000 }], []), null);
  });

  it('copies dollar splits as exact proportions', () => {
    const copied = copySplits(buildAmountSplits(9000, [{ personId: 'a', cents: 3000 }], ['b', 'c'])!);
    assert.ok(copied.every((s) => s.basis === undefined));
    assert.deepEqual([...allocateUnevenCents(3_000_000, copied).values()], [1_000_000, 1_000_000, 1_000_000]);
  });

  it('keeps shares exact when both the amount and the weights are at their largest', () => {
    const splits = buildAmountSplits(100_000_000, [{ personId: 'a', cents: 1 }], ['b'])!;
    assert.deepEqual([...allocateUnevenCents(100_000_000, copySplits(splits)).values()], [1, 99_999_999]);
  });
});

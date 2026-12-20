import { PERCENT_BPS_TOTAL, percentToBps } from './schemas.js';
import type {
  Expense,
  ExpenseSplit,
  Person,
  PersonBalance,
  SettlementMode,
  SettlementResult,
  SettlementTransfer,
} from './types.js';

/** Formats a percentage cleanly without trailing zeros (e.g. 60 -> "60%", 33.33 -> "33.33%"). */
export function formatPercent(percent: number): string {
  const rounded = Math.round(percent * 100) / 100;
  return `${rounded}%`;
}

export interface UnevenSplitValidation {
  valid: boolean;
  totalBps: number;
  totalPercent: number;
  error?: string;
}

/** Validates that percentage splits are finite, within [0, 100], unique per person, and sum to 100%. */
export function validateUnevenSplits(splits: readonly ExpenseSplit[]): UnevenSplitValidation {
  if (splits.length === 0) {
    return { valid: false, totalBps: 0, totalPercent: 0, error: 'Add at least one person' };
  }
  const seen = new Set<string>();
  let totalBps = 0;
  for (const s of splits) {
    if (seen.has(s.personId)) {
      return {
        valid: false,
        totalBps,
        totalPercent: totalBps / 100,
        error: 'Duplicate person in split',
      };
    }
    seen.add(s.personId);
    if (!Number.isFinite(s.percent) || s.percent < 0 || s.percent > 100) {
      return {
        valid: false,
        totalBps,
        totalPercent: totalBps / 100,
        error: 'Percentages must be between 0% and 100%',
      };
    }
    if (Math.abs(s.percent * 100 - Math.round(s.percent * 100)) >= 1e-6) {
      return {
        valid: false,
        totalBps,
        totalPercent: totalBps / 100,
        error: 'Percentages can have at most 2 decimal places',
      };
    }
    totalBps += percentToBps(s.percent);
  }
  const totalPercent = totalBps / 100;
  if (totalBps !== PERCENT_BPS_TOTAL) {
    return {
      valid: false,
      totalBps,
      totalPercent,
      error: 'Total percentage must equal 100%',
    };
  }
  return { valid: true, totalBps, totalPercent: 100 };
}

/**
 * Allocates `amountCents` across `splits` using exact integer basis points and the
 * Largest Remainder Method (Hamilton's method), guaranteeing that 0% entries get 0 cents
 * and allocated cents always sum strictly to `amountCents`.
 */
export function allocateUnevenCents(
  amountCents: number,
  splits: readonly ExpenseSplit[],
): Map<string, number> {
  const result = new Map<string, number>();
  if (amountCents <= 0 || splits.length === 0) {
    for (const s of splits) result.set(s.personId, 0);
    return result;
  }

  const active: Array<{
    personId: string;
    bps: number;
    floorCents: number;
    remainder: number;
  }> = [];

  let totalBps = 0;
  for (const s of splits) {
    const bps = Number.isFinite(s.percent) && s.percent > 0 ? percentToBps(s.percent) : 0;
    if (bps > 0) {
      totalBps += bps;
      active.push({ personId: s.personId, bps, floorCents: 0, remainder: 0 });
    } else {
      result.set(s.personId, 0);
    }
  }

  if (totalBps <= 0 || active.length === 0) {
    return result;
  }

  let distributed = 0;
  for (const entry of active) {
    const numerator = amountCents * entry.bps;
    entry.floorCents = Math.floor(numerator / totalBps);
    entry.remainder = numerator % totalBps;
    distributed += entry.floorCents;
  }

  const leftover = amountCents - distributed;
  active.sort(
    (a, b) =>
      b.remainder - a.remainder ||
      b.bps - a.bps ||
      a.personId.localeCompare(b.personId),
  );

  for (let i = 0; i < active.length; i++) {
    const entry = active[i]!;
    const cents = entry.floorCents + (i < leftover ? 1 : 0);
    result.set(entry.personId, (result.get(entry.personId) ?? 0) + cents);
  }

  return result;
}

/**
 * Computes exact integer-cent balances and settlements for a trip.
 *
 * Default mode is 'hub' (everything routes through one central person — by default
 * the payer of the single largest expense).
 */
export function calculateSettlements(
  people: readonly Person[],
  expenses: readonly Expense[],
  mode: SettlementMode = 'hub',
  requestedHubPersonId: string | null = null,
): SettlementResult {
  const byId = new Map<string, Person>();
  for (const p of people) {
    byId.set(p.id, p);
  }

  const paid = new Map<string, number>();
  const share = new Map<string, number>();
  const paymentsSent = new Map<string, number>();
  const paymentsReceived = new Map<string, number>();
  const maxSingleExpense = new Map<string, number>();
  for (const p of people) {
    paid.set(p.id, 0);
    share.set(p.id, 0);
    paymentsSent.set(p.id, 0);
    paymentsReceived.set(p.id, 0);
    maxSingleExpense.set(p.id, 0);
  }

  const allIds = people.map((p) => p.id).sort();
  let totalSpentCents = 0;

  for (const exp of expenses) {
    if (!byId.has(exp.payerPersonId) || exp.amountCents <= 0) continue;

    if (exp.kind === 'payment') {
      const toId = exp.toPersonId;
      if (!toId || !byId.has(toId) || toId === exp.payerPersonId) continue;
      paymentsSent.set(exp.payerPersonId, (paymentsSent.get(exp.payerPersonId) ?? 0) + exp.amountCents);
      paymentsReceived.set(toId, (paymentsReceived.get(toId) ?? 0) + exp.amountCents);
      continue;
    }

    if (exp.splits && exp.splits.length > 0) {
      const validSplits = exp.splits.filter(
        (s) => byId.has(s.personId) && Number.isFinite(s.percent) && percentToBps(s.percent) > 0,
      );
      if (validSplits.length === 0) continue;

      totalSpentCents += exp.amountCents;
      paid.set(exp.payerPersonId, (paid.get(exp.payerPersonId) ?? 0) + exp.amountCents);
      maxSingleExpense.set(
        exp.payerPersonId,
        Math.max(maxSingleExpense.get(exp.payerPersonId) ?? 0, exp.amountCents),
      );

      const allocated = allocateUnevenCents(exp.amountCents, validSplits);
      for (const [pid, owed] of allocated.entries()) {
        share.set(pid, (share.get(pid) ?? 0) + owed);
      }
      continue;
    }

    const rawParticipants = exp.splitEveryone
      ? allIds
      : exp.participantIds.filter((id) => byId.has(id));
    const uniqueParticipants = Array.from(new Set(rawParticipants)).sort();
    if (uniqueParticipants.length === 0) continue;

    totalSpentCents += exp.amountCents;
    paid.set(exp.payerPersonId, (paid.get(exp.payerPersonId) ?? 0) + exp.amountCents);
    maxSingleExpense.set(
      exp.payerPersonId,
      Math.max(maxSingleExpense.get(exp.payerPersonId) ?? 0, exp.amountCents),
    );

    const k = uniqueParticipants.length;
    const base = Math.floor(exp.amountCents / k);
    const rem = exp.amountCents % k;

    for (let i = 0; i < k; i++) {
      const pid = uniqueParticipants[i]!;
      const owed = base + (i < rem ? 1 : 0);
      share.set(pid, (share.get(pid) ?? 0) + owed);
    }
  }

  const balances: PersonBalance[] = people.map((p) => {
    const paidCents = paid.get(p.id) ?? 0;
    const shareCents = share.get(p.id) ?? 0;
    const sentCents = paymentsSent.get(p.id) ?? 0;
    const receivedCents = paymentsReceived.get(p.id) ?? 0;
    return {
      personId: p.id,
      name: p.name,
      venmo: p.venmo,
      paidCents,
      shareCents,
      paymentsSentCents: sentCents,
      paymentsReceivedCents: receivedCents,
      netCents: paidCents - shareCents + sentCents - receivedCents,
    };
  });

  const hub = resolveHubPerson(balances, maxSingleExpense, requestedHubPersonId);
  if (!hub) {
    return { mode: 'hub', hubPersonId: null, totalSpentCents, balances, transfers: [] };
  }
  const transfers = settleViaHub(balances, hub);
  return { mode: 'hub', hubPersonId: hub.personId, totalSpentCents, balances, transfers };
}

function resolveHubPerson(
  balances: readonly PersonBalance[],
  maxSingleExpense: ReadonlyMap<string, number>,
  requestedHubPersonId: string | null,
): PersonBalance | null {
  if (balances.length === 0) return null;
  if (requestedHubPersonId) {
    const found = balances.find((b) => b.personId === requestedHubPersonId);
    if (found) return found;
  }
  // Default hub: person who paid the largest single expense (tie-break by total paid, net, name)
  return (
    [...balances].sort((a, b) => {
      const maxA = maxSingleExpense.get(a.personId) ?? 0;
      const maxB = maxSingleExpense.get(b.personId) ?? 0;
      if (maxB !== maxA) return maxB - maxA;
      if (b.paidCents !== a.paidCents) return b.paidCents - a.paidCents;
      if (b.netCents !== a.netCents) return b.netCents - a.netCents;
      return a.name.localeCompare(b.name);
    })[0] ?? null
  );
}

function settleViaHub(
  balances: readonly PersonBalance[],
  hub: PersonBalance,
): SettlementTransfer[] {
  const inbound: SettlementTransfer[] = [];
  const outbound: SettlementTransfer[] = [];

  for (const b of balances) {
    if (b.personId === hub.personId || b.netCents === 0) continue;
    if (b.netCents < 0) {
      inbound.push({
        fromPersonId: b.personId,
        fromName: b.name,
        fromVenmo: b.venmo,
        toPersonId: hub.personId,
        toName: hub.name,
        toVenmo: hub.venmo,
        amountCents: -b.netCents,
      });
    } else {
      outbound.push({
        fromPersonId: hub.personId,
        fromName: hub.name,
        fromVenmo: hub.venmo,
        toPersonId: b.personId,
        toName: b.name,
        toVenmo: b.venmo,
        amountCents: b.netCents,
      });
    }
  }

  inbound.sort((a, b) => b.amountCents - a.amountCents || a.fromName.localeCompare(b.fromName));
  outbound.sort((a, b) => b.amountCents - a.amountCents || a.toName.localeCompare(b.toName));
  return [...inbound, ...outbound];
}

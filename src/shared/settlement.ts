import type {
  Expense,
  Person,
  PersonBalance,
  SettlementMode,
  SettlementResult,
  SettlementTransfer,
} from './types.js';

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
  const maxSingleExpense = new Map<string, number>();
  for (const p of people) {
    paid.set(p.id, 0);
    share.set(p.id, 0);
    maxSingleExpense.set(p.id, 0);
  }

  const allIds = people.map((p) => p.id).sort();
  let totalSpentCents = 0;

  for (const exp of expenses) {
    if (!byId.has(exp.payerPersonId) || exp.amountCents <= 0) continue;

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
    return {
      personId: p.id,
      name: p.name,
      venmo: p.venmo,
      paidCents,
      shareCents,
      netCents: paidCents - shareCents,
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

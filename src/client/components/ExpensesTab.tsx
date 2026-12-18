import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Pencil,
  Plus,
  Receipt,
  Trash2,
} from 'lucide-react';
import { calculateSettlements } from '../../shared/settlement.js';
import type { Expense, TripState } from '../../shared/types.js';
import { api, ApiError } from '../lib/api';
import { formatMoneyExact, parseDollarsToCents, venmoPayUrl } from '../lib/format';
import { LinkifiedText } from './LinkifiedText';

interface ExpensesTabProps {
  state: TripState;
  onRefresh: () => Promise<void>;
}

export function ExpensesTab({ state, onRefresh }: ExpensesTabProps) {
  const { trip, people, expenses, settlementChecks } = state;

  const [payerPersonId, setPayerPersonId] = useState('');
  const [description, setDescription] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [splitMode, setSplitMode] = useState<'everyone' | 'individuals'>('everyone');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const peopleById = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  useEffect(() => {
    const validIds = new Set(people.map((p) => p.id));
    setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
    setPayerPersonId((prev) => {
      if (prev && validIds.has(prev)) return prev;
      return people[0]?.id ?? '';
    });
  }, [people]);

  const selectedPayer = payerPersonId ? peopleById.get(payerPersonId) ?? null : null;

  const settlement = useMemo(
    () => calculateSettlements(people, expenses, 'hub', trip.settlementHubPersonId),
    [people, expenses, trip.settlementHubPersonId],
  );

  const checksByKey = useMemo(() => {
    const map = new Map<string, { amountCents: number; paidAt: string }>();
    for (const c of settlementChecks) {
      map.set(`${c.fromPersonId}->${c.toPersonId}`, {
        amountCents: c.amountCents,
        paidAt: c.paidAt,
      });
    }
    return map;
  }, [settlementChecks]);

  const settledCount = useMemo(
    () =>
      settlement.transfers.filter((t) => {
        const c = checksByKey.get(`${t.fromPersonId}->${t.toPersonId}`);
        return c && c.amountCents === t.amountCents;
      }).length,
    [settlement.transfers, checksByKey],
  );

  const toggleIndividual = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!payerPersonId) {
      setError('Add people in Details & Crew first.');
      return;
    }
    const amountCents = parseDollarsToCents(amountStr);
    if (amountCents === null || amountCents <= 0) {
      setError('Enter a valid positive dollar amount.');
      return;
    }
    const splitEveryone = splitMode === 'everyone';
    if (!splitEveryone && selectedIds.length === 0) {
      setError('Check at least one individual.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        payerPersonId,
        description: description.trim(),
        amountCents,
        splitEveryone,
        participantIds: splitEveryone ? [] : selectedIds,
      };
      if (editingId) {
        await api.updateExpense(trip.slug, editingId, payload);
      } else {
        await api.createExpense(trip.slug, payload);
      }
      resetForm();
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save expense');
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setDescription('');
    setAmountStr('');
    setSplitMode('everyone');
    setSelectedIds([]);
    setError(null);
  };

  /** Reopens an expense in the Log Expense form; saving updates it in place. */
  const handleEditExpense = (exp: Expense) => {
    setEditingId(exp.id);
    setPayerPersonId(exp.payerPersonId);
    setDescription(exp.description);
    setAmountStr((exp.amountCents / 100).toFixed(2));
    setSplitMode(exp.splitEveryone ? 'everyone' : 'individuals');
    setSelectedIds(exp.splitEveryone ? [] : exp.participantIds);
    setError(null);
    document.getElementById('log-expense')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleDeleteExpense = async (id: string) => {
    if (id === editingId) resetForm();
    await api.deleteExpense(trip.slug, id);
    await onRefresh();
  };

  const handleChangeHub = async (personId: string) => {
    if (
      settlementChecks.length > 0 &&
      !window.confirm(
        'Are you sure? Transfers already marked paid will be recorded as new expenses, and settle-up starts over through the new person.',
      )
    ) {
      return;
    }
    await api.setSettlementHub(trip.slug, personId);
    await onRefresh();
  };



  const handleTogglePaid = async (
    fromPersonId: string,
    toPersonId: string,
    amountCents: number,
    paid: boolean,
  ) => {
    await api.setSettlementCheck(trip.slug, {
      fromPersonId,
      toPersonId,
      amountCents,
      paid,
    });
    await onRefresh();
  };

  const handleCopySummary = async () => {
    const hubName = peopleById.get(settlement.hubPersonId ?? '')?.name ?? 'one person';
    const lines = [
      `${trip.title} — Settlement (through ${hubName})`,
      `Total spent: ${formatMoneyExact(settlement.totalSpentCents)}`,
      '',
      ...settlement.transfers.map((t) => {
        const chk = checksByKey.get(`${t.fromPersonId}->${t.toPersonId}`);
        const done = chk && chk.amountCents === t.amountCents ? '[x]' : '[ ]';
        const fromTag = t.fromVenmo ? ` (@${t.fromVenmo})` : '';
        const toTag = t.toVenmo ? ` (@${t.toVenmo})` : '';
        return `${done} ${t.fromName}${fromTag} → ${t.toName}${toTag}: ${formatMoneyExact(t.amountCents)}`;
      }),
    ];
    await navigator.clipboard.writeText(lines.join('\n'));
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2000);
  };

  return (
    <div className="space-y-9">
      {/* Top Row: Log Expense (Left) + Itemized Expenses (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Log Expense */}
        <section
          id="log-expense"
          className="lg:col-span-5 bg-[var(--c-surface)] rounded-2xl p-5 space-y-4 scroll-mt-40"
        >
          <h2 className="text-xl font-semibold text-[var(--c-ink)]">
            {editingId ? 'Edit Expense' : 'Log Expense'}
          </h2>

          {people.length === 0 ? (
            <div className="py-6 text-center text-xs text-[#6B7770]">
              Add crew members in Details & Crew to log expenses.
            </div>
          ) : (
            <form onSubmit={handleAddExpense} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#57645C] mb-1">
                    Paid By *
                  </label>
                  <select
                    required
                    value={payerPersonId}
                    onChange={(e) => setPayerPersonId(e.target.value)}
                    className="w-full rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                  >
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#57645C] mb-1">
                    Venmo (from Crew)
                  </label>
                  <div className="rounded-xl border border-[var(--c-border)] bg-[var(--c-bg)] px-3 py-2 text-sm text-[#4F5D55] truncate">
                    {selectedPayer?.venmo ? (
                      <span className="font-mono text-xs text-[var(--c-accent)]">
                        @{selectedPayer.venmo}
                      </span>
                    ) : (
                      <span className="text-xs text-[#8D9791]">Not set</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#57645C] mb-1">Item *</label>
                  <input
                    type="text"
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Airbnb, groceries, firewood..."
                    className="w-full rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#57645C] mb-1">
                    Amount ($) *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    placeholder="142.50"
                    className="w-full rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm tabular-nums focus:outline-none focus:border-[var(--c-accent)]"
                  />
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <div className="text-xs font-semibold text-[var(--c-ink)]">Split between</div>
                <div className="grid grid-cols-2 gap-2">
                  <label
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium cursor-pointer transition-colors ${
                      splitMode === 'everyone'
                        ? 'bg-white border-[var(--c-accent)] text-[var(--c-ink)]'
                        : 'border-[#DDD6C8] bg-[var(--c-bg)]/70 text-[#6B7770] hover:bg-white'
                    }`}
                  >
                    <input
                      type="radio"
                      name="splitMode"
                      checked={splitMode === 'everyone'}
                      onChange={() => setSplitMode('everyone')}
                      className="accent-[var(--c-accent)]"
                    />
                    Everyone ({people.length})
                  </label>

                  <label
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium cursor-pointer transition-colors ${
                      splitMode === 'individuals'
                        ? 'bg-white border-[var(--c-accent)] text-[var(--c-ink)]'
                        : 'border-[#DDD6C8] bg-[var(--c-bg)]/70 text-[#6B7770] hover:bg-white'
                    }`}
                  >
                    <input
                      type="radio"
                      name="splitMode"
                      checked={splitMode === 'individuals'}
                      onChange={() => {
                        setSplitMode('individuals');
                        setSelectedIds([]);
                      }}
                      className="accent-[var(--c-accent)]"
                    />
                    Individuals
                  </label>
                </div>

                {splitMode === 'individuals' && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {people.map((person) => {
                      const checked = selectedIds.includes(person.id);
                      return (
                        <label
                          key={person.id}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer select-none transition-colors ${
                            checked
                              ? 'bg-[var(--c-accent-soft)] border-[var(--c-accent)]/50 text-[var(--c-ink)] font-medium'
                              : 'bg-white border-[#E0D9CC] text-[#6B7770]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleIndividual(person.id)}
                            className="accent-[var(--c-accent)] rounded"
                          />
                          {person.name}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {error && (
                <div className="rounded-xl border border-[#DFB6A8] bg-[#FDF4F0] px-3.5 py-2 text-xs text-[#8F3A1E]">
                  {error}
                </div>
              )}

              <div className="flex gap-2">
                {editingId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="rounded-xl border border-[#DCD4C6] bg-white hover:bg-[var(--c-bg)] text-sm font-medium text-[#57645C] px-4 py-2.5 cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] disabled:opacity-50 text-white text-sm font-medium py-2.5 transition-colors cursor-pointer"
                >
                  {editingId ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                  {submitting ? 'Saving...' : editingId ? 'Save Changes' : 'Add Expense'}
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Right: Itemized Expenses */}
        <section className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-2xl font-semibold text-[var(--c-ink)]">
              Itemized Expenses ({expenses.length})
            </h2>
            <span className="text-xs text-[#6B7770] tabular-nums">
              Total:{' '}
              <strong className="text-[var(--c-ink)]">
                {formatMoneyExact(settlement.totalSpentCents)}
              </strong>
            </span>
          </div>

          {expenses.length === 0 ? (
            <div className="border-t border-[var(--c-border)] py-10 text-center text-sm text-[#6B7770]">
              <Receipt className="w-8 h-8 text-[#A3ACA6] mx-auto mb-2" />
              No expenses logged yet.
            </div>
          ) : (
            <>
              <div className="hidden sm:block">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#DCD4C6] text-[11px] uppercase tracking-wider text-[#637068]">
                      <th className="py-2.5 pr-3 font-semibold">Item</th>
                      <th className="py-2.5 px-2.5 font-semibold">Paid By</th>
                      <th className="py-2.5 px-2.5 font-semibold">Split</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">Amount</th>
                      <th className="py-2.5 pl-2 w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E7E1D6] text-sm">
                    {expenses.map((exp) => {
                      const payer = peopleById.get(exp.payerPersonId);
                      return (
                        <tr key={exp.id}>
                          <td className="py-3 pr-3 font-medium text-[var(--c-ink)] break-words">
                            <LinkifiedText inline text={exp.description} />
                          </td>
                          <td className="py-3 px-2.5 text-[#4F5D55]">
                            <span className="inline-flex items-center gap-1.5 flex-wrap">
                              <span>{payer?.name ?? 'Unknown'}</span>
                              {payer?.venmo && (
                                <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#EFEAE0] text-[#57645C] font-mono">
                                  @{payer.venmo}
                                </span>
                              )}
                            </span>
                          </td>
                          <td className="py-3 px-2.5 text-xs text-[#57645C]">
                            {exp.splitEveryone ? (
                              <span className="inline-flex px-2 py-0.5 rounded-full bg-[var(--c-accent-soft)] text-[var(--c-accent)] font-medium whitespace-nowrap">
                                Everyone ({people.length})
                              </span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {exp.participantIds.map((pid) => (
                                  <span
                                    key={pid}
                                    className="px-2 py-0.5 rounded-full bg-[#EFEAE0] text-[#4F5D55]"
                                  >
                                    {peopleById.get(pid)?.name ?? 'Removed'}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-2.5 text-right font-semibold tabular-nums text-[var(--c-ink)] whitespace-nowrap">
                            {formatMoneyExact(exp.amountCents)}
                          </td>
                          <td className="py-3 pl-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleEditExpense(exp)}
                              className="p-1.5 rounded-lg text-[#57645C] hover:bg-[var(--c-surface)] cursor-pointer"
                              title="Edit expense"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteExpense(exp.id)}
                              className="p-1.5 rounded-lg text-[#9E4B32] hover:bg-[#FDF4F0] cursor-pointer"
                              title="Delete expense"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="sm:hidden divide-y divide-[#E7E1D6] border-t border-[#E7E1D6]">
                {expenses.map((exp) => {
                  const payer = peopleById.get(exp.payerPersonId);
                  return (
                    <div key={exp.id} className="py-3.5 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium text-sm text-[var(--c-ink)] min-w-0 break-words">
                          <LinkifiedText inline text={exp.description} />
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-semibold text-sm tabular-nums text-[var(--c-ink)]">
                            {formatMoneyExact(exp.amountCents)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleEditExpense(exp)}
                            className="p-1 rounded-lg text-[#57645C] hover:bg-[var(--c-surface)] cursor-pointer"
                            title="Edit expense"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteExpense(exp.id)}
                            className="p-1 rounded-lg text-[#9E4B32] hover:bg-[#FDF4F0] cursor-pointer"
                            title="Delete expense"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#57645C]">
                        <span>Paid by {payer?.name ?? 'Unknown'}</span>
                        {payer?.venmo && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#EFEAE0] text-[#57645C] font-mono">
                            @{payer.venmo}
                          </span>
                        )}
                        <span>·</span>
                        {exp.splitEveryone ? (
                          <span className="px-2 py-0.5 rounded-full bg-[var(--c-accent-soft)] text-[var(--c-accent)] font-medium">
                            Everyone ({people.length})
                          </span>
                        ) : (
                          exp.participantIds.map((pid) => (
                            <span
                              key={pid}
                              className="px-2 py-0.5 rounded-full bg-[#EFEAE0] text-[#4F5D55]"
                            >
                              {peopleById.get(pid)?.name ?? 'Removed'}
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Bottom Section: Settle Up & Net Balances side by side */}
      <section className="border-t border-[var(--c-border)] pt-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl font-semibold text-[var(--c-ink)]">Settle Up</h2>
            {people.length > 0 && (
              <div className="inline-flex items-center gap-2 rounded-xl bg-[var(--c-warm)] px-3 py-1.5 text-xs">
                <span className="font-medium text-[#7F4026]">Through:</span>
                <select
                  value={settlement.hubPersonId ?? ''}
                  onChange={(e) => void handleChangeHub(e.target.value)}
                  className="rounded-lg border border-[#DFC6AA] bg-white px-2 py-0.5 text-xs font-medium text-[var(--c-ink)] focus:outline-none"
                >
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.venmo ? ` (@${p.venmo})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {settlement.transfers.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-[var(--c-accent)] bg-[var(--c-accent-soft)] px-2.5 py-1 rounded-full tabular-nums">
                {settledCount} / {settlement.transfers.length} paid
              </span>
              <button
                type="button"
                onClick={handleCopySummary}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCD4C6] bg-white hover:bg-[var(--c-surface)] text-xs font-medium text-[var(--c-ink)] px-3 py-1.5 cursor-pointer"
              >
                {copiedSummary ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" /> Copy
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Transfers Checklist */}
          <div className="lg:col-span-7 space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-[#6B7770] font-semibold">
              Transfers
            </div>
            {settlement.transfers.length === 0 ? (
              <div className="border-t border-[var(--c-border)] py-8 text-center text-sm text-[#6B7770]">
                {expenses.length === 0 ? 'No expenses yet.' : 'All settled up.'}
              </div>
            ) : (
              <div className="divide-y divide-[var(--c-border)] border-t border-[var(--c-border)]">
                {settlement.transfers.map((t) => {
                  const key = `${t.fromPersonId}->${t.toPersonId}`;
                  const chk = checksByKey.get(key);
                  const isPaid = Boolean(chk && chk.amountCents === t.amountCents);
                  const priorAmount =
                    chk && chk.amountCents !== t.amountCents ? chk.amountCents : null;
                  const payLink = venmoPayUrl(
                    t.toVenmo,
                    t.amountCents,
                    `${trip.title} cabin split`,
                  );

                  return (
                    <div
                      key={key}
                      className={`py-3.5 flex flex-wrap items-center justify-between gap-3 ${
                        isPaid ? 'opacity-65' : ''
                      }`}
                    >
                      <label className="flex items-start sm:items-center gap-3 cursor-pointer select-none min-w-0">
                        <input
                          type="checkbox"
                          checked={isPaid}
                          onChange={(e) =>
                            void handleTogglePaid(
                              t.fromPersonId,
                              t.toPersonId,
                              t.amountCents,
                              e.target.checked,
                            )
                          }
                          aria-label={`Mark ${t.fromName} to ${t.toName} paid`}
                          className="mt-1 sm:mt-0 w-4 h-4 rounded accent-[var(--c-accent)] shrink-0"
                        />
                        <div className="flex flex-wrap items-center gap-1.5 text-sm">
                          <span
                            className={`font-semibold text-[var(--c-ink)] ${isPaid ? 'line-through' : ''}`}
                          >
                            {t.fromName}
                          </span>
                          {t.fromVenmo && (
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#EFEAE0] text-[#57645C] font-mono">
                              @{t.fromVenmo}
                            </span>
                          )}
                          <ArrowRight className="w-3.5 h-3.5 text-[var(--c-highlight)] mx-0.5 shrink-0" />
                          <span
                            className={`font-semibold text-[var(--c-ink)] ${isPaid ? 'line-through' : ''}`}
                          >
                            {t.toName}
                          </span>
                          {t.toVenmo && (
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#EFEAE0] text-[#57645C] font-mono">
                              @{t.toVenmo}
                            </span>
                          )}
                        </div>
                      </label>

                      <div className="flex items-center gap-2.5 ml-7 sm:ml-0">
                        {priorAmount !== null && (
                          <span className="text-[11px] text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full">
                            {formatMoneyExact(priorAmount)} earlier
                          </span>
                        )}
                        <span
                          className={`text-base font-semibold tabular-nums ${
                            isPaid ? 'text-[#7B8B82] line-through' : 'text-[var(--c-accent)]'
                          }`}
                        >
                          {formatMoneyExact(t.amountCents)}
                        </span>
                        {payLink && !isPaid && (
                          <a
                            href={payLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] text-white text-xs font-medium px-2.5 py-1 transition-colors"
                          >
                            Venmo <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Net Balances side-by-side */}
          <div className="lg:col-span-5 space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-[#6B7770] font-semibold">
              Net Balances
            </div>
            {settlement.balances.length === 0 || expenses.length === 0 ? (
              <div className="border-t border-[var(--c-border)] py-8 text-center text-sm text-[#6B7770]">
                Balances appear once expenses are added.
              </div>
            ) : (
              <div className="divide-y divide-[var(--c-border)] border-t border-[var(--c-border)] text-xs">
                {settlement.balances.map((b) => (
                  <div
                    key={b.personId}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="font-medium text-sm text-[var(--c-ink)]">{b.name}</span>
                      {b.venmo && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#EFEAE0] text-[#57645C] font-mono">
                          @{b.venmo}
                        </span>
                      )}
                      <span className="text-[#85918A] tabular-nums">
                        paid {formatMoneyExact(b.paidCents)} · share {formatMoneyExact(b.shareCents)}
                      </span>
                    </div>
                    <span
                      className={`font-semibold text-sm tabular-nums ${
                        b.netCents > 0
                          ? 'text-emerald-700'
                          : b.netCents < 0
                            ? 'text-[#A24426]'
                            : 'text-[#6B7770]'
                      }`}
                    >
                      {b.netCents > 0 ? '+' : ''}
                      {formatMoneyExact(b.netCents)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}


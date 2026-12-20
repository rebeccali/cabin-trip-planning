import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowRightLeft,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Pencil,
  Percent,
  Plus,
  Receipt,
  Trash2,
} from 'lucide-react';
import { PERCENT_BPS_TOTAL, percentToBps } from '../../shared/schemas.js';
import {
  allocateUnevenCents,
  calculateSettlements,
  formatPercent,
  validateUnevenSplits,
} from '../../shared/settlement.js';
import type { Expense, ExpenseSplit, Person, TripState } from '../../shared/types.js';
import { api, ApiError } from '../lib/api';
import {
  formatDateRange,
  formatMoney,
  formatMoneyExact,
  parseDollarsToCents,
  venmoPayUrl,
} from '../lib/format';
import { LinkifiedText } from './LinkifiedText';

interface ExpensesTabProps {
  state: TripState;
  onRefresh: () => Promise<void>;
}

function todayIsoDate(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export function formatUnevenSplitSummary(
  splits: readonly ExpenseSplit[],
  peopleById: ReadonlyMap<string, Person>,
): string {
  const parts = splits
    .filter((s) => percentToBps(s.percent) > 0)
    .map((s) => `${peopleById.get(s.personId)?.name ?? 'Removed'} ${formatPercent(s.percent)}`);
  return `uneven: ${parts.join(', ')}`;
}

export function ExpensesTab({ state, onRefresh }: ExpensesTabProps) {
  const { trip, people, expenses, settlementChecks } = state;

  // Progressive disclosure: 'expense' is the simple default form; 'payment' opens only when chosen.
  const [activeForm, setActiveForm] = useState<'expense' | 'payment'>('expense');
  const [logMenuOpen, setLogMenuOpen] = useState(false);
  const logMenuRef = useRef<HTMLDivElement | null>(null);

  // Expense form state
  const [payerPersonId, setPayerPersonId] = useState('');
  const [description, setDescription] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [splitMode, setSplitMode] = useState<'everyone' | 'individuals'>('everyone');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Uneven split state (draft only takes effect on Approve)
  const [approvedSplits, setApprovedSplits] = useState<ExpenseSplit[] | null>(null);
  const [unevenOpen, setUnevenOpen] = useState(false);
  const [draftPercents, setDraftPercents] = useState<Record<string, string>>({});

  // Payment form state
  const [fromPersonId, setFromPersonId] = useState('');
  const [toPersonId, setToPersonId] = useState('');
  const [paymentAmountStr, setPaymentAmountStr] = useState('');
  const [paymentNote, setPaymentNote] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayIsoDate);
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);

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
    setFromPersonId((prev) => {
      if (prev && validIds.has(prev)) return prev;
      return people[0]?.id ?? '';
    });
    setToPersonId((prev) => {
      if (prev && validIds.has(prev)) return prev;
      return people[1]?.id ?? people[0]?.id ?? '';
    });
  }, [people]);

  // Close the "Log expense / payment" menu on outside click or Escape
  useEffect(() => {
    if (!logMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (logMenuRef.current && !logMenuRef.current.contains(e.target as Node)) {
        setLogMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLogMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [logMenuOpen]);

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

  // Participants eligible for the uneven split editor
  const unevenParticipants = useMemo(() => {
    if (splitMode === 'everyone') return people;
    if (selectedIds.length > 0) {
      const set = new Set(selectedIds);
      return people.filter((p) => set.has(p.id));
    }
    return people;
  }, [people, splitMode, selectedIds]);

  const liveExpenseAmountCents = useMemo(() => parseDollarsToCents(amountStr), [amountStr]);

  // Parse draft percentage strings and compute live validation + per-person cents
  const unevenDraftState = useMemo(() => {
    const entries: ExpenseSplit[] = [];
    let hasInvalidInput = false;
    let totalBps = 0;

    for (const person of unevenParticipants) {
      const raw = (draftPercents[person.id] ?? '').trim();
      if (raw === '') {
        entries.push({ personId: person.id, percent: 0 });
        continue;
      }
      if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) {
        hasInvalidInput = true;
        entries.push({ personId: person.id, percent: 0 });
        continue;
      }
      const num = Number(raw);
      if (!Number.isFinite(num) || num < 0 || num > 100) {
        hasInvalidInput = true;
        entries.push({ personId: person.id, percent: 0 });
        continue;
      }
      entries.push({ personId: person.id, percent: num });
      totalBps += percentToBps(num);
    }

    const validation = validateUnevenSplits(entries);
    const canApprove = !hasInvalidInput && validation.valid;

    const liveAmounts = new Map<string, number>();
    const amt = liveExpenseAmountCents && liveExpenseAmountCents > 0 ? liveExpenseAmountCents : 0;
    if (amt > 0) {
      if (canApprove) {
        const allocated = allocateUnevenCents(amt, entries);
        for (const [pid, cents] of allocated.entries()) {
          liveAmounts.set(pid, cents);
        }
      } else {
        for (const entry of entries) {
          const bps = percentToBps(entry.percent);
          liveAmounts.set(entry.personId, bps > 0 ? Math.round((amt * bps) / PERCENT_BPS_TOTAL) : 0);
        }
      }
    } else {
      for (const person of unevenParticipants) {
        liveAmounts.set(person.id, 0);
      }
    }

    return {
      entries,
      hasInvalidInput,
      totalBps,
      totalPercent: totalBps / 100,
      canApprove,
      liveAmounts,
    };
  }, [unevenParticipants, draftPercents, liveExpenseAmountCents]);

  const openUnevenEditor = () => {
    const initial: Record<string, string> = {};
    if (approvedSplits && approvedSplits.length > 0) {
      const byPerson = new Map(approvedSplits.map((s) => [s.personId, s.percent]));
      for (const p of unevenParticipants) {
        const pct = byPerson.get(p.id);
        initial[p.id] = pct !== undefined && pct > 0 ? String(Math.round(pct * 100) / 100) : '';
      }
    } else {
      for (const p of unevenParticipants) {
        initial[p.id] = '';
      }
    }
    setDraftPercents(initial);
    setUnevenOpen(true);
  };

  const handleCancelUneven = () => {
    setUnevenOpen(false);
    setDraftPercents({});
  };

  const handleApproveUneven = () => {
    if (!unevenDraftState.canApprove) return;
    const nonZero = unevenDraftState.entries
      .filter((s) => percentToBps(s.percent) > 0)
      .map((s) => ({ personId: s.personId, percent: Math.round(s.percent * 100) / 100 }));
    if (splitMode === 'individuals' && selectedIds.length === 0) {
      setSelectedIds(nonZero.map((s) => s.personId));
    }
    setApprovedSplits(nonZero);
    setUnevenOpen(false);
  };

  const toggleIndividual = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter((selectedId) => selectedId !== id));
      if (approvedSplits?.some((split) => split.personId === id)) setApprovedSplits(null);
    } else {
      setSelectedIds([...selectedIds, id]);
    }
  };

  const resetExpenseForm = () => {
    setEditingId(null);
    setDescription('');
    setAmountStr('');
    setSplitMode('everyone');
    setSelectedIds([]);
    setApprovedSplits(null);
    setUnevenOpen(false);
    setDraftPercents({});
    setError(null);
  };

  const resetPaymentForm = () => {
    setEditingPaymentId(null);
    setFromPersonId(people[0]?.id ?? '');
    setToPersonId(people[1]?.id ?? people[0]?.id ?? '');
    setPaymentAmountStr('');
    setPaymentNote('');
    setPaymentDate(todayIsoDate());
    setError(null);
  };

  const handleChooseFormMode = (mode: 'expense' | 'payment') => {
    setLogMenuOpen(false);
    setError(null);
    if (mode === 'expense') {
      resetPaymentForm();
      setActiveForm('expense');
    } else {
      setUnevenOpen(false);
      resetPaymentForm();
      setActiveForm('payment');
    }
  };

  const handleCancelPayment = () => {
    resetPaymentForm();
    setActiveForm('expense');
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (unevenOpen) return;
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
        splits: approvedSplits ?? [],
      };
      if (editingId) {
        await api.updateExpense(trip.slug, editingId, payload);
      } else {
        await api.createExpense(trip.slug, payload);
      }
      resetExpenseForm();
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save expense');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fromPersonId || !toPersonId) {
      setError('Select both sender and recipient.');
      return;
    }
    if (fromPersonId === toPersonId) {
      setError('Sender and recipient must be different people.');
      return;
    }
    const amountCents = parseDollarsToCents(paymentAmountStr);
    if (amountCents === null || amountCents <= 0) {
      setError('Enter a valid positive dollar amount.');
      return;
    }
    if (!paymentDate) {
      setError('Pick a payment date.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        fromPersonId,
        toPersonId,
        amountCents,
        note: paymentNote.trim(),
        date: paymentDate,
      };
      if (editingPaymentId) {
        await api.updatePayment(trip.slug, editingPaymentId, payload);
      } else {
        await api.createPayment(trip.slug, payload);
      }
      resetPaymentForm();
      setActiveForm('expense');
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save payment');
    } finally {
      setSubmitting(false);
    }
  };

  /** Reopens an expense or payment in its form; saving updates it in place. */
  const handleEditEntry = (exp: Expense) => {
    setError(null);
    setLogMenuOpen(false);
    if (exp.kind === 'payment') {
      resetExpenseForm();
      setActiveForm('payment');
      setEditingPaymentId(exp.id);
      setFromPersonId(exp.payerPersonId);
      setToPersonId(exp.toPersonId ?? '');
      setPaymentAmountStr((exp.amountCents / 100).toFixed(2));
      setPaymentNote(exp.description);
      setPaymentDate(exp.paidDate || exp.createdAt.slice(0, 10) || todayIsoDate());
    } else {
      resetPaymentForm();
      setActiveForm('expense');
      setEditingId(exp.id);
      setPayerPersonId(exp.payerPersonId);
      setDescription(exp.description);
      setAmountStr((exp.amountCents / 100).toFixed(2));
      setSplitMode(exp.splitEveryone ? 'everyone' : 'individuals');
      setSelectedIds(exp.splitEveryone ? [] : exp.participantIds);
      setApprovedSplits(exp.splits && exp.splits.length > 0 ? exp.splits : null);
      setUnevenOpen(false);
      setDraftPercents({});
    }
    document.getElementById('log-expense')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleDeleteEntry = async (exp: Expense) => {
    if (exp.id === editingId) resetExpenseForm();
    if (exp.id === editingPaymentId) {
      resetPaymentForm();
      setActiveForm('expense');
    }
    if (exp.kind === 'payment') {
      await api.deletePayment(trip.slug, exp.id);
    } else {
      await api.deleteExpense(trip.slug, exp.id);
    }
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
    senderId: string,
    recipientId: string,
    amountCents: number,
    paid: boolean,
  ) => {
    await api.setSettlementCheck(trip.slug, {
      fromPersonId: senderId,
      toPersonId: recipientId,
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

  const formHeading =
    activeForm === 'payment'
      ? editingPaymentId
        ? 'Edit Payment'
        : 'Log Payment'
      : editingId
        ? 'Edit Expense'
        : 'Log Expense';

  return (
    <div className="space-y-9">
      {/* Top Row: Log Expense / Payment (Left) + Itemized Expenses (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Log Expense / Payment */}
        <section
          id="log-expense"
          className="min-w-0 lg:col-span-5 bg-[var(--c-surface)] rounded-2xl p-5 space-y-4 scroll-mt-40"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-semibold text-[var(--c-ink)]">{formHeading}</h2>

            {people.length > 0 && (
              <div className="relative ml-auto" ref={logMenuRef}>
                <button
                  type="button"
                  onClick={() => setLogMenuOpen((v) => !v)}
                  aria-controls="log-entry-options"
                  aria-expanded={logMenuOpen}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4CBB8] bg-white hover:bg-[var(--c-bg)] text-xs font-medium text-[var(--c-ink)] px-3 min-h-11 transition-colors cursor-pointer"
                >
                  <span>Log expense / payment</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-[#6B7770] transition-transform ${
                      logMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {logMenuOpen && (
                  <div
                    id="log-entry-options"
                    role="group"
                    aria-label="Log expense or payment"
                    className="absolute right-0 mt-1.5 w-56 max-w-[calc(100vw-3rem)] rounded-xl border border-[var(--c-border)] bg-white shadow-lg p-1.5 z-20 space-y-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => handleChooseFormMode('expense')}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 min-h-11 py-2 text-left text-xs transition-colors cursor-pointer ${
                        activeForm === 'expense'
                          ? 'bg-[var(--c-surface)] text-[var(--c-ink)] font-semibold'
                          : 'text-[#4F5D55] hover:bg-[#F7F5F0]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Receipt className="w-3.5 h-3.5 text-[var(--c-accent)] shrink-0" />
                        <span>
                          <span className="block">Expense</span>
                          <span className="block text-[11px] font-normal text-[#6B7770]">
                            Split a shared cost
                          </span>
                        </span>
                      </span>
                      {activeForm === 'expense' && (
                        <Check className="w-3.5 h-3.5 text-[var(--c-accent)] shrink-0" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleChooseFormMode('payment')}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 min-h-11 py-2 text-left text-xs transition-colors cursor-pointer ${
                        activeForm === 'payment'
                          ? 'bg-[var(--c-surface)] text-[var(--c-ink)] font-semibold'
                          : 'text-[#4F5D55] hover:bg-[#F7F5F0]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <ArrowRightLeft className="w-3.5 h-3.5 text-[#8F3E1E] shrink-0" />
                        <span>
                          <span className="block">Payment</span>
                          <span className="block text-[11px] font-normal text-[#6B7770]">
                            One person paid another
                          </span>
                        </span>
                      </span>
                      {activeForm === 'payment' && (
                        <Check className="w-3.5 h-3.5 text-[var(--c-accent)] shrink-0" />
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {people.length === 0 ? (
            <div className="py-6 text-center text-xs text-[#6B7770]">
              Add crew members in Details & Crew to log expenses.
            </div>
          ) : activeForm === 'payment' ? (
            people.length < 2 ? (
              <div className="space-y-3 py-3">
                <p className="text-xs text-[#6B7770]">
                  Add at least two crew members in Details & Crew to log a payment between people.
                </p>
                <button
                  type="button"
                  onClick={handleCancelPayment}
                  className="rounded-xl border border-[#DCD4C6] bg-white hover:bg-[var(--c-bg)] text-xs font-medium text-[#57645C] px-3.5 py-2 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <form onSubmit={handleSavePayment} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="payment-from"
                      className="block text-xs font-medium text-[#57645C] mb-1"
                    >
                      From *
                    </label>
                    <select
                      id="payment-from"
                      required
                      value={fromPersonId}
                      onChange={(e) => {
                        const nextFrom = e.target.value;
                        setFromPersonId(nextFrom);
                        if (nextFrom === toPersonId) {
                          const other = people.find((p) => p.id !== nextFrom);
                          if (other) setToPersonId(other.id);
                        }
                      }}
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
                    <label
                      htmlFor="payment-to"
                      className="block text-xs font-medium text-[#57645C] mb-1"
                    >
                      To *
                    </label>
                    <select
                      id="payment-to"
                      required
                      value={toPersonId}
                      onChange={(e) => {
                        const nextTo = e.target.value;
                        setToPersonId(nextTo);
                        if (nextTo === fromPersonId) {
                          const other = people.find((p) => p.id !== nextTo);
                          if (other) setFromPersonId(other.id);
                        }
                      }}
                      className="w-full rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                    >
                      {people.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="payment-amount"
                      className="block text-xs font-medium text-[#57645C] mb-1"
                    >
                      Amount ($) *
                    </label>
                    <input
                      id="payment-amount"
                      type="text"
                      inputMode="decimal"
                      required
                      value={paymentAmountStr}
                      onChange={(e) => setPaymentAmountStr(e.target.value)}
                      placeholder="40.00"
                      className="w-full rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm tabular-nums focus:outline-none focus:border-[var(--c-accent)]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="payment-date"
                      className="block text-xs font-medium text-[#57645C] mb-1"
                    >
                      Date *
                    </label>
                    <input
                      id="payment-date"
                      type="date"
                      required
                      value={paymentDate}
                      onChange={(e) => setPaymentDate(e.target.value)}
                      className="w-full rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="payment-note"
                    className="block text-xs font-medium text-[#57645C] mb-1"
                  >
                    Note (optional)
                  </label>
                  <input
                    id="payment-note"
                    type="text"
                    maxLength={240}
                    value={paymentNote}
                    onChange={(e) => setPaymentNote(e.target.value)}
                    placeholder="Venmo, cash for groceries..."
                    className="w-full rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                  />
                </div>

                {error && (
                  <div className="rounded-xl border border-[#DFB6A8] bg-[#FDF4F0] px-3.5 py-2 text-xs text-[#8F3A1E]">
                    {error}
                  </div>
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleCancelPayment}
                    className="rounded-xl border border-[#DCD4C6] bg-white hover:bg-[var(--c-bg)] text-sm font-medium text-[#57645C] px-4 py-2.5 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] disabled:opacity-50 text-white text-sm font-medium py-2.5 transition-colors cursor-pointer"
                  >
                    {editingPaymentId ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                    {submitting
                      ? 'Saving...'
                      : editingPaymentId
                        ? 'Save Changes'
                        : 'Log Payment'}
                  </button>
                </div>
              </form>
            )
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
                  <label htmlFor="expense-item" className="block text-xs font-medium text-[#57645C] mb-1">Item *</label>
                  <input
                    type="text"
                    required
                    id="expense-item"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Airbnb, groceries, firewood..."
                    className="w-full rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                  />
                </div>

                <div>
                  <label htmlFor="expense-amount" className="block text-xs font-medium text-[#57645C] mb-1">
                    Amount ($) *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    id="expense-amount"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    placeholder="142.50"
                    className="w-full rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm tabular-nums focus:outline-none focus:border-[var(--c-accent)]"
                  />
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[var(--c-ink)]">Split between</div>
                  {!unevenOpen && (
                    <button
                      type="button"
                      onClick={openUnevenEditor}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#D4CBB8] bg-white hover:bg-[var(--c-bg)] px-2.5 min-h-11 text-xs font-medium text-[var(--c-ink)] transition-colors cursor-pointer"
                    >
                      <Percent className="w-3 h-3 text-[var(--c-accent)]" />
                      <span>Uneven split</span>
                    </button>
                  )}
                </div>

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
                      onChange={() => {
                        setSplitMode('everyone');
                        setApprovedSplits(null);
                        handleCancelUneven();
                      }}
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
                        setApprovedSplits(null);
                        handleCancelUneven();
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

                {approvedSplits && !unevenOpen && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--c-accent)]/35 bg-white px-3 py-2 text-xs">
                    <span className="text-[var(--c-ink)] font-medium break-words min-w-0">
                      {formatUnevenSplitSummary(approvedSplits, peopleById)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setApprovedSplits(null)}
                      className="text-xs font-medium text-[#8F3E1E] hover:underline cursor-pointer shrink-0"
                    >
                      Even split
                    </button>
                  </div>
                )}

                {unevenOpen && (
                  <div
                    role="region"
                    aria-label="Uneven split percentages"
                    className="rounded-xl border border-[#D8CEBC] bg-white p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--c-ink)]">
                        Uneven split (%)
                      </span>
                      <span className="text-[11px] text-[#6B7770]">
                        {liveExpenseAmountCents && liveExpenseAmountCents > 0
                          ? `Splitting ${formatMoneyExact(liveExpenseAmountCents)}`
                          : 'Enter Amount ($) to see live shares'}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {unevenParticipants.map((person) => {
                        const liveCents = unevenDraftState.liveAmounts.get(person.id) ?? 0;
                        return (
                          <div
                            key={person.id}
                            className="flex items-center justify-between gap-2"
                          >
                            <label
                              htmlFor={`uneven-pct-${person.id}`}
                              className="text-xs font-medium text-[var(--c-ink)] truncate min-w-0 flex-1"
                            >
                              {person.name}
                            </label>
                            <div className="flex items-center gap-1 shrink-0">
                              <input
                                id={`uneven-pct-${person.id}`}
                                type="text"
                                inputMode="decimal"
                                aria-label={`${person.name} percentage`}
                                value={draftPercents[person.id] ?? ''}
                                onChange={(e) =>
                                  setDraftPercents((prev) => ({
                                    ...prev,
                                    [person.id]: e.target.value,
                                  }))
                                }
                                placeholder="0"
                                className="w-16 rounded-lg border border-[#DCD4C6] bg-[var(--c-bg)] px-2 py-1.5 text-right text-xs tabular-nums focus:bg-white focus:outline-none focus:border-[var(--c-accent)]"
                              />
                              <span className="text-xs text-[#6B7770]">%</span>
                            </div>
                            <span className="w-20 text-right text-xs font-semibold tabular-nums text-[var(--c-ink)] shrink-0">
                              {formatMoneyExact(liveCents)}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <div className="pt-2.5 border-t border-[#EAE4D8] flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold tabular-nums">
                        <span
                          className={
                            unevenDraftState.canApprove ? 'text-emerald-700' : 'text-[#9E4B32]'
                          }
                        >
                          Total: {formatPercent(unevenDraftState.totalPercent)}
                        </span>
                        {!unevenDraftState.canApprove && (
                          <span className="ml-1.5 font-normal text-[#6B7770]">
                            {unevenDraftState.hasInvalidInput
                              ? '(check numbers)'
                              : unevenDraftState.totalBps < PERCENT_BPS_TOTAL
                                ? `(${formatPercent((PERCENT_BPS_TOTAL - unevenDraftState.totalBps) / 100)} left)`
                                : `(${formatPercent((unevenDraftState.totalBps - PERCENT_BPS_TOTAL) / 100)} over)`}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 ml-auto">
                        <button
                          type="button"
                          onClick={handleCancelUneven}
                          className="rounded-lg border border-[#DCD4C6] bg-white hover:bg-[var(--c-bg)] px-3 min-h-11 text-xs font-medium text-[#57645C] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={!unevenDraftState.canApprove}
                          onClick={handleApproveUneven}
                          className="rounded-lg bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-white px-3 min-h-11 text-xs font-medium transition-colors cursor-pointer"
                        >
                          Approve
                        </button>
                      </div>
                    </div>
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
                    onClick={resetExpenseForm}
                    className="rounded-xl border border-[#DCD4C6] bg-white hover:bg-[var(--c-bg)] text-sm font-medium text-[#57645C] px-4 py-2.5 cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  disabled={submitting || unevenOpen}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] disabled:opacity-50 text-white text-sm font-medium py-2.5 transition-colors cursor-pointer"
                >
                  {editingId ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                  {submitting ? 'Saving...' : editingId ? 'Save Changes' : 'Add Expense'}
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Right: Itemized Expenses & Payments */}
        <section className="min-w-0 lg:col-span-7 space-y-4">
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
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#DCD4C6] text-[11px] uppercase tracking-wider text-[#637068]">
                      <th className="py-2.5 pr-3 font-semibold">Item</th>
                      <th className="py-2.5 px-2.5 font-semibold">Paid By</th>
                      <th className="py-2.5 px-2.5 font-semibold">Split</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">Amount</th>
                      <th className="py-2.5 pl-2 w-16" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E7E1D6] text-sm">
                    {expenses.map((exp) => {
                      const payer = peopleById.get(exp.payerPersonId);
                      if (exp.kind === 'payment') {
                        const recipient = exp.toPersonId ? peopleById.get(exp.toPersonId) : null;
                        const fromName = payer?.name ?? 'Unknown';
                        const toName = recipient?.name ?? 'Unknown';
                        return (
                          <tr key={exp.id} className="bg-[#FAF6EE]/90">
                            <td className="py-3 pr-3 pl-2 text-[var(--c-ink)] break-words">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F5E4D9] text-[#8F3E1E] border border-[#E5C5B2] text-[11px] font-semibold">
                                  <ArrowRightLeft className="w-3 h-3" /> Payment
                                </span>
                                <span className="font-semibold">
                                  {fromName} paid {toName} {formatMoney(exp.amountCents)}
                                </span>
                              </div>
                              {(exp.description || exp.paidDate) && (
                                <div className="mt-0.5 text-xs text-[#6B7770] flex flex-wrap items-center gap-1.5">
                                  {exp.paidDate && (
                                    <span>{formatDateRange(exp.paidDate, '')}</span>
                                  )}
                                  {exp.paidDate && exp.description && <span>·</span>}
                                  {exp.description && (
                                    <LinkifiedText inline text={exp.description} />
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-2.5 text-[#4F5D55]">
                              <span>{fromName}</span>
                            </td>
                            <td className="py-3 px-2.5 text-xs text-[#8F3E1E] font-medium">
                              <span className="inline-flex items-center gap-1">
                                <ArrowRight className="w-3 h-3" /> {toName}
                              </span>
                            </td>
                            <td className="py-3 px-2.5 text-right font-semibold tabular-nums text-[#8F3E1E] whitespace-nowrap">
                              {formatMoneyExact(exp.amountCents)}
                            </td>
                            <td className="py-3 pl-2 pr-1 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => handleEditEntry(exp)}
                                className="p-2.5 rounded-lg text-[#57645C] hover:bg-[var(--c-surface)] cursor-pointer"
                                title="Edit payment"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteEntry(exp)}
                                className="p-2.5 rounded-lg text-[#9E4B32] hover:bg-[#FDF4F0] cursor-pointer"
                                title="Delete payment"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      }

                      const hasUneven = Boolean(exp.splits && exp.splits.length > 0);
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
                            {hasUneven ? (
                              <span className="inline-flex px-2.5 py-0.5 rounded-full bg-[var(--c-accent-soft)] text-[var(--c-accent)] font-medium break-words">
                                {formatUnevenSplitSummary(exp.splits!, peopleById)}
                              </span>
                            ) : exp.splitEveryone ? (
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
                              onClick={() => handleEditEntry(exp)}
                              className="p-2.5 rounded-lg text-[#57645C] hover:bg-[var(--c-surface)] cursor-pointer"
                              title="Edit expense"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteEntry(exp)}
                              className="p-2.5 rounded-lg text-[#9E4B32] hover:bg-[#FDF4F0] cursor-pointer"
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
                  if (exp.kind === 'payment') {
                    const recipient = exp.toPersonId ? peopleById.get(exp.toPersonId) : null;
                    const fromName = payer?.name ?? 'Unknown';
                    const toName = recipient?.name ?? 'Unknown';
                    return (
                      <div
                        key={exp.id}
                        className="py-3.5 px-2.5 -mx-1 rounded-xl bg-[#FAF6EE]/90 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F5E4D9] text-[#8F3E1E] border border-[#E5C5B2] text-[11px] font-semibold">
                              <ArrowRightLeft className="w-3 h-3" /> Payment
                            </span>
                            <div className="font-semibold text-sm text-[var(--c-ink)] break-words">
                              {fromName} paid {toName} {formatMoney(exp.amountCents)}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleEditEntry(exp)}
                              className="p-2.5 rounded-lg text-[#57645C] hover:bg-[var(--c-surface)] cursor-pointer"
                              title="Edit payment"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteEntry(exp)}
                              className="p-2.5 rounded-lg text-[#9E4B32] hover:bg-[#FDF4F0] cursor-pointer"
                              title="Delete payment"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        {(exp.paidDate || exp.description) && (
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#6B7770] break-words">
                            {exp.paidDate && <span>{formatDateRange(exp.paidDate, '')}</span>}
                            {exp.paidDate && exp.description && <span>·</span>}
                            {exp.description && <LinkifiedText inline text={exp.description} />}
                          </div>
                        )}
                      </div>
                    );
                  }

                  const hasUneven = Boolean(exp.splits && exp.splits.length > 0);
                  return (
                    <div key={exp.id} className="py-3.5 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium text-sm text-[var(--c-ink)] min-w-0 break-words">
                          <LinkifiedText inline text={exp.description} />
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-semibold text-sm tabular-nums text-[var(--c-ink)]">
                            {formatMoneyExact(exp.amountCents)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleEditEntry(exp)}
                            className="p-2.5 rounded-lg text-[#57645C] hover:bg-[var(--c-surface)] cursor-pointer"
                            title="Edit expense"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteEntry(exp)}
                            className="p-2.5 rounded-lg text-[#9E4B32] hover:bg-[#FDF4F0] cursor-pointer"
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
                        {hasUneven ? (
                          <span className="px-2 py-0.5 rounded-full bg-[var(--c-accent-soft)] text-[var(--c-accent)] font-medium break-words">
                            {formatUnevenSplitSummary(exp.splits!, peopleById)}
                          </span>
                        ) : exp.splitEveryone ? (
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
          <div className="min-w-0 lg:col-span-7 space-y-2">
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
                        {(b.paymentsSentCents ?? 0) > 0 &&
                          ` · sent ${formatMoneyExact(b.paymentsSentCents!)}`}
                        {(b.paymentsReceivedCents ?? 0) > 0 &&
                          ` · rec'd ${formatMoneyExact(b.paymentsReceivedCents!)}`}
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

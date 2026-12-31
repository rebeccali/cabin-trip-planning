import React, { useMemo, useState } from 'react';
import { Check, Minus, Plus } from 'lucide-react';
import { PERCENT_BPS_TOTAL, percentToBps } from '../../shared/schemas.js';
import {
  allocateUnevenCents,
  buildAmountSplits,
  formatPercent,
  isAmountSplit,
  splitWeight,
  validateUnevenSplits,
  withPercents,
} from '../../shared/settlement.js';
import type { ExpenseSplit, Person } from '../../shared/types.js';
import { formatMoneyExact } from '../lib/format';

type SplitType = 'ratio' | 'amount' | 'percent';

const SPLIT_TYPES: ReadonlyArray<{ id: SplitType; label: string }> = [
  { id: 'ratio', label: 'Ratio' },
  { id: 'amount', label: 'Dollars' },
  { id: 'percent', label: 'Percent' },
];
const MAX_SHARES = 99;

interface UnevenSplitEditorProps {
  participants: readonly Person[];
  /** The expense amount, or 0 when none is entered yet. */
  amountCents: number;
  /** The split being edited, or null to start a new one. */
  initial: readonly ExpenseSplit[] | null;
  onCancel: () => void;
  onApprove: (splits: ExpenseSplit[]) => void;
}

interface Draft {
  /** The split to approve, or null while the draft doesn't add up. */
  splits: ExpenseSplit[] | null;
  shares: ReadonlyMap<string, number>;
  status: string;
}

function initialType(initial: readonly ExpenseSplit[] | null): SplitType {
  if (!initial || initial.length === 0 || initial[0]!.basis === 'ratio') return 'ratio';
  return isAmountSplit(initial) ? 'amount' : 'percent';
}

/** Editor for an uneven split; the draft only takes effect on Approve. */
export function UnevenSplitEditor({
  participants,
  amountCents,
  initial,
  onCancel,
  onApprove,
}: UnevenSplitEditorProps) {
  const [type, setType] = useState<SplitType>(() => initialType(initial));
  // Each type keeps its own draft, so switching back and forth loses nothing.
  const [ratios, setRatios] = useState<Record<string, number>>(() => {
    if (!initial || initialType(initial) !== 'ratio') return {};
    const byId = new Map(initial.map((s) => [s.personId, splitWeight(s)]));
    return Object.fromEntries(participants.map((p) => [p.id, byId.get(p.id) ?? 0]));
  });
  const [dollars, setDollars] = useState<Record<string, string>>(() => {
    if (!initial || initialType(initial) !== 'amount') return {};
    const byId = new Map(initial.map((s) => [s.personId, s]));
    return Object.fromEntries(
      participants.map((p) => {
        const s = byId.get(p.id);
        return [p.id, s?.basis === 'rest' ? '' : ((s?.weight ?? 0) / 100).toFixed(2)];
      }),
    );
  });
  const [allocateRest, setAllocateRest] = useState(
    () => initial?.some((s) => s.basis === 'rest') ?? false,
  );
  const [percents, setPercents] = useState<Record<string, string>>(() =>
    initial && initialType(initial) === 'percent'
      ? Object.fromEntries(
          initial.filter((s) => s.percent > 0).map((s) => [s.personId, String(s.percent)]),
        )
      : {},
  );

  const ratioOf = (id: string) => ratios[id] ?? 1;
  const blankIds = participants.filter((p) => !(dollars[p.id] ?? '').trim()).map((p) => p.id);

  const draft = useMemo<Draft>(() => {
    if (type === 'ratio') {
      const splits = withPercents(
        participants
          .map((p) => ({
            personId: p.id,
            weight: ratios[p.id] ?? 1,
            basis: 'ratio' as const,
          }))
          .filter((s) => s.weight > 0),
      );
      const total = splits.reduce((sum, s) => sum + splitWeight(s), 0);
      return {
        splits: total > 0 ? splits : null,
        shares: allocateUnevenCents(amountCents, splits),
        status:
          total > 0
            ? `${total} ${total === 1 ? 'share' : 'shares'}${
                amountCents > 0 ? `, ${amountCents % total ? '~' : ''}${formatMoneyExact(Math.round(amountCents / total))} each` : ''
              }`
            : 'Give someone at least 1 share',
      };
    }

    if (type === 'amount') {
      const fixed: Array<{ personId: string; cents: number }> = [];
      const blank: string[] = [];
      let invalid = false;
      for (const p of participants) {
        const raw = (dollars[p.id] ?? '').replace(/[$,\s]/g, '');
        if (!raw) blank.push(p.id);
        else if (/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw)) {
          fixed.push({ personId: p.id, cents: Math.round(Number(raw) * 100) });
        } else invalid = true;
      }
      const left = amountCents - fixed.reduce((sum, f) => sum + f.cents, 0);
      const splits = invalid
        ? null
        : buildAmountSplits(amountCents, fixed, allocateRest ? blank : []);
      return {
        // Someone fixed at $0 owes nothing; "rest" people stay so a new amount can reach them.
        splits: splits?.filter((s) => s.basis === 'rest' || splitWeight(s) > 0) ?? null,
        shares: new Map(
          splits
            ? splits.map((s) => [s.personId, splitWeight(s)])
            : fixed.map((f) => [f.personId, f.cents]),
        ),
        status: invalid
          ? 'Check the dollar amounts'
          : amountCents <= 0
            ? 'Enter Amount ($) first'
            : splits
              ? `Total: ${formatMoneyExact(amountCents)}`
              : left < 0
                ? `${formatMoneyExact(-left)} over`
                : `${formatMoneyExact(left)} left`,
      };
    }

    let invalid = false;
    const entries: ExpenseSplit[] = participants.map((p) => {
      const raw = (percents[p.id] ?? '').trim();
      const percent = Number(raw);
      if (raw && (!/^\d+(?:\.\d{1,2})?$/.test(raw) || percent > 100)) {
        invalid = true;
        return { personId: p.id, percent: 0 };
      }
      return { personId: p.id, percent };
    });
    const { valid, totalBps } = validateUnevenSplits(entries);
    const ok = valid && !invalid;
    const nonZero = entries.filter((s) => s.percent > 0);
    // An untouched copy of a dollar split keeps its exact weights rather than rounded percentages.
    const unchanged =
      initial !== null &&
      initialType(initial) === 'percent' &&
      nonZero.length === initial.filter((s) => s.percent > 0).length &&
      nonZero.every((s) => initial.some((i) => i.personId === s.personId && i.percent === s.percent));
    const splits = ok ? (unchanged ? [...initial] : nonZero) : null;
    return {
      splits,
      shares: splits
        ? allocateUnevenCents(amountCents, splits)
        : new Map(
            entries.map((s) => [
              s.personId,
              Math.round((amountCents * percentToBps(s.percent)) / PERCENT_BPS_TOTAL),
            ]),
          ),
      status: invalid
        ? 'Check the percentages'
        : ok
          ? 'Total: 100%'
          : totalBps < PERCENT_BPS_TOTAL
            ? `Total: ${formatPercent(totalBps / 100)} (${formatPercent((PERCENT_BPS_TOTAL - totalBps) / 100)} left)`
            : `Total: ${formatPercent(totalBps / 100)} (${formatPercent((totalBps - PERCENT_BPS_TOTAL) / 100)} over)`,
    };
  }, [type, participants, ratios, dollars, allocateRest, percents, amountCents, initial]);

  const stepRatio = (id: string, by: number) =>
    setRatios((prev) => ({
      ...prev,
      [id]: Math.min(MAX_SHARES, Math.max(0, (prev[id] ?? 1) + by)),
    }));

  const inputClass =
    'rounded-lg border border-[#DCD4C6] bg-[var(--c-bg)] px-2 min-h-9 text-right text-xs tabular-nums focus:bg-white focus:outline-none focus:border-[var(--c-accent)]';
  const stepClass =
    'inline-flex items-center justify-center w-11 h-11 text-[var(--c-accent)] hover:bg-[var(--c-bg)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer';

  return (
    <div
      role="region"
      aria-label="Uneven split editor"
      className="rounded-xl border border-[#D8CEBC] bg-white p-3 space-y-2.5"
    >
      <div
        role="group"
        aria-label="Split type"
        className="grid grid-cols-3 rounded-lg border border-[#DCD4C6] overflow-hidden"
      >
        {SPLIT_TYPES.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={type === t.id}
            onClick={() => setType(t.id)}
            className={`min-h-11 text-xs font-medium transition-colors cursor-pointer ${
              type === t.id
                ? 'bg-[var(--c-accent)] text-white'
                : 'bg-white text-[#57645C] hover:bg-[var(--c-bg)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="text-[11px] text-[#6B7770]">
        {amountCents > 0
          ? `Splitting ${formatMoneyExact(amountCents)}`
          : 'Enter Amount ($) to see live shares'}
      </div>

      <div className={type === 'ratio' ? 'space-y-1' : 'space-y-1.5'}>
        {participants.map((person) => (
          <div key={person.id} className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--c-ink)] truncate min-w-0 flex-1">
              {person.name}
            </span>

            {type === 'ratio' && (
              <div className="flex items-center shrink-0 rounded-lg border border-[#DCD4C6]">
                <button
                  type="button"
                  aria-label={`Fewer shares for ${person.name}`}
                  disabled={ratioOf(person.id) <= 0}
                  onClick={() => stepRatio(person.id, -1)}
                  className={stepClass}
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <output
                  aria-label={`${person.name} shares`}
                  className="w-6 text-center text-sm font-semibold tabular-nums text-[var(--c-ink)]"
                >
                  {ratioOf(person.id)}
                </output>
                <button
                  type="button"
                  aria-label={`More shares for ${person.name}`}
                  disabled={ratioOf(person.id) >= MAX_SHARES}
                  onClick={() => stepRatio(person.id, 1)}
                  className={stepClass}
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {type === 'amount' && (
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-xs text-[#6B7770]">$</span>
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label={`${person.name} dollars`}
                  value={dollars[person.id] ?? ''}
                  onChange={(e) =>
                    setDollars((prev) => ({ ...prev, [person.id]: e.target.value }))
                  }
                  placeholder={allocateRest ? 'rest' : '0.00'}
                  className={`w-20 ${inputClass}`}
                />
              </div>
            )}

            {type === 'percent' && (
              <div className="flex items-center gap-1 shrink-0">
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label={`${person.name} percentage`}
                  value={percents[person.id] ?? ''}
                  onChange={(e) =>
                    setPercents((prev) => ({ ...prev, [person.id]: e.target.value }))
                  }
                  placeholder="0"
                  className={`w-16 ${inputClass}`}
                />
                <span className="text-xs text-[#6B7770]">%</span>
              </div>
            )}

            <span className="w-18 text-right text-xs font-semibold tabular-nums text-[var(--c-ink)] shrink-0">
              {formatMoneyExact(draft.shares.get(person.id) ?? 0)}
            </span>
          </div>
        ))}
      </div>

      {type === 'amount' && blankIds.length > 0 && (
        <button
          type="button"
          aria-pressed={allocateRest}
          onClick={() => setAllocateRest((v) => !v)}
          className={`w-full inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 min-h-11 text-xs font-medium cursor-pointer ${
            allocateRest
              ? 'border-[var(--c-accent)] bg-[var(--c-accent-soft)] text-[var(--c-ink)]'
              : 'border-[#D4CBB8] bg-white text-[var(--c-ink)] hover:bg-[var(--c-bg)]'
          }`}
        >
          {allocateRest && <Check className="w-3.5 h-3.5 text-[var(--c-accent)]" />}
          {allocateRest ? 'Rest split evenly' : 'Allocate the rest'} ({blankIds.length}{' '}
          {blankIds.length === 1 ? 'person' : 'people'})
        </button>
      )}

      <div className="pt-2.5 border-t border-[#EAE4D8] flex flex-wrap items-center justify-between gap-2">
        <span
          className={`text-xs font-semibold tabular-nums ${
            draft.splits ? 'text-emerald-700' : 'text-[#9E4B32]'
          }`}
        >
          {draft.status}
        </span>
        <div className="flex items-center gap-2 ml-auto">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-[#DCD4C6] bg-white hover:bg-[var(--c-bg)] px-3 min-h-11 text-xs font-medium text-[#57645C] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!draft.splits}
            onClick={() => draft.splits && onApprove(draft.splits)}
            className="rounded-lg bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-white px-3 min-h-11 text-xs font-medium transition-colors cursor-pointer"
          >
            Approve
          </button>
        </div>
      </div>
    </div>
  );
}

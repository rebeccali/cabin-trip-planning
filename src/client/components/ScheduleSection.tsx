import React, { useState } from 'react';
import { Pencil, X } from 'lucide-react';
import type { ScheduleItem, TripState } from '../../shared/types.js';
import { formatShortMealDate } from '../../shared/recipes.js';
import {
  formatScheduleEntry,
  parseScheduleEntry,
  sortScheduleItems,
  tripDays,
} from '../../shared/schedule.js';
import { api, ApiError } from '../lib/api';
import { LinkifiedText } from './LinkifiedText';

const lineInput =
  'w-full min-w-0 bg-transparent rounded px-1 py-0.5 text-[13px] leading-snug placeholder:text-[#A3ACA6] hover:bg-[var(--c-surface)] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[var(--c-accent)]';

/**
 * A compact grid with one column per trip day, wrapping to a new row after 7 days
 * (fewer per row on smaller screens). Type "9am pancakes" to add a timed entry.
 */
export function ScheduleSection({
  state,
  onRefresh,
}: {
  state: TripState;
  onRefresh: () => Promise<void>;
}) {
  const { trip, schedule } = state;
  const days = tripDays(trip.startDate, trip.endDate);
  // Entries left on a day that is no longer in the trip dates stay visible.
  const extraDays = [...new Set(schedule.map((s) => s.day))].filter((d) => !days.includes(d));
  const allDays = [...days, ...extraDays].sort();
  const n = allDays.length;

  return (
    <section className="space-y-2" aria-label="Schedule">
      <div className="flex flex-wrap items-baseline gap-x-3 border-b border-[var(--c-border)] pb-1.5">
        <h2 className="text-2xl font-semibold text-[var(--c-ink)]">Schedule</h2>
        <span className="text-xs text-[#6B7770]">
          Type in a day. Start with a time (“9am pancakes”) to sort it.
        </span>
      </div>
      {n === 0 ? (
        <p className="py-4 text-center text-sm text-[#6B7770]">
          Set the trip dates under Crew to get a day-by-day schedule.
        </p>
      ) : (
        <div
          className="grid grid-cols-2 sm:[grid-template-columns:repeat(var(--cols-sm),minmax(0,1fr))] lg:[grid-template-columns:repeat(var(--cols-lg),minmax(0,1fr))] border-l border-t border-[var(--c-border)]"
          style={
            {
              '--cols-sm': Math.min(n, 4),
              '--cols-lg': Math.min(n, 7),
            } as React.CSSProperties
          }
        >
          {allDays.map((day) => (
            <DayColumn
              key={day}
              slug={trip.slug}
              day={day}
              outsideTrip={!days.includes(day)}
              items={sortScheduleItems(schedule.filter((s) => s.day === day))}
              onRefresh={onRefresh}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function DayColumn({
  slug,
  day,
  outsideTrip,
  items,
  onRefresh,
}: {
  slug: string;
  day: string;
  outsideTrip: boolean;
  items: ScheduleItem[];
  onRefresh: () => Promise<void>;
}) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const label = formatShortMealDate(day);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    setError(null);
    try {
      await api.createScheduleItem(slug, { day, ...parseScheduleEntry(draft) });
      setDraft('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add');
    }
  };

  return (
    <div className="bg-white/70 min-w-0 flex flex-col border-r border-b border-[var(--c-border)]">
      <h3 className="px-2 py-1 text-xs font-semibold text-[var(--c-ink)] bg-[var(--c-surface)]/80 border-b border-[var(--c-border)]">
        {label}
        {outsideTrip && <span className="ml-1 font-normal text-[#8F3A1E]">(not in dates)</span>}
      </h3>
      <ul className="px-1 pt-0.5">
        {items.map((item) => (
          <ScheduleLine key={item.id} slug={slug} item={item} onRefresh={onRefresh} />
        ))}
      </ul>
      <form onSubmit={add} className="px-1 pb-1 mt-auto">
        <input
          type="text"
          value={draft}
          maxLength={540}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => {
            if (draft.trim()) void add(e);
          }}
          placeholder="+ add"
          aria-label={`Add to ${label}`}
          className={lineInput}
        />
        {error && <p className="text-[11px] text-[#8F3A1E] px-1">{error}</p>}
      </form>
    </div>
  );
}

function ScheduleLine({
  slug,
  item,
  onRefresh,
}: {
  slug: string;
  item: ScheduleItem;
  onRefresh: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<string | null>(null);

  const remove = async () => {
    setEditing(null);
    await api.deleteScheduleItem(slug, item.id);
    await onRefresh();
  };

  const save = async () => {
    if (editing === null) return;
    const line = editing.trim();
    setEditing(null);
    if (!line) return remove();
    const next = parseScheduleEntry(line);
    if (next.time === item.time && next.text === item.text) return;
    await api.updateScheduleItem(slug, item.id, next);
    await onRefresh();
  };

  if (editing !== null) {
    return (
      <li className="flex items-center gap-0.5">
        <input
          autoFocus
          type="text"
          value={editing}
          maxLength={540}
          onChange={(e) => setEditing(e.target.value)}
          onBlur={() => void save()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') setEditing(null);
          }}
          aria-label="Edit entry"
          className={lineInput}
        />
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void remove()}
          aria-label={`Remove ${item.text}`}
          title="Remove"
          className="p-0.5 rounded text-[#9E4B32] hover:bg-[#FDF4F0] cursor-pointer shrink-0"
        >
          <X className="w-3 h-3" />
        </button>
      </li>
    );
  }

  return (
    <li className="group flex items-start gap-0.5 rounded px-1 py-0.5 hover:bg-[var(--c-surface)]">
      <div
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('a')) return;
          setEditing(formatScheduleEntry(item));
        }}
        className="min-w-0 flex-1 text-[13px] leading-snug text-[var(--c-ink)] cursor-text break-words"
      >
        {item.time && (
          <span className="mr-1 text-[11px] font-semibold tabular-nums text-[var(--c-accent)]">
            {item.time}
          </span>
        )}
        <LinkifiedText inline text={item.text} />
      </div>
      <button
        type="button"
        onClick={() => setEditing(formatScheduleEntry(item))}
        aria-label={`Edit ${item.text}`}
        title="Edit"
        className="p-0.5 rounded text-[#85918A] [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus:opacity-100 focus:opacity-100 hover:text-[var(--c-accent)] cursor-pointer shrink-0"
      >
        <Pencil className="w-3 h-3" />
      </button>
    </li>
  );
}

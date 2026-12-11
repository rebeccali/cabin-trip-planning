import React, { useState } from 'react';
import { Backpack, Pencil, User, Users } from 'lucide-react';
import type { TripState } from '../../shared/types.js';
import { api, ApiError } from '../lib/api';
import { parsePackingList, splitByNames } from '../lib/names';
import { LinkifiedText } from './LinkifiedText';

interface PackingTabProps {
  state: TripState;
  onRefresh: () => Promise<void>;
}

type ListKey = 'packingShared' | 'packingIndividual';

const LISTS: Array<{
  key: ListKey;
  title: string;
  hint: string;
  placeholder: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    key: 'packingShared',
    title: 'Shared gear',
    hint: 'Things the group needs once. Add a name to say who is bringing it.',
    placeholder: '# Kitchen\nCast iron pan - Alice\nCoffee grinder\n\n# Fun\nBluetooth speaker - Bob\nBoard games',
    icon: Users,
  },
  {
    key: 'packingIndividual',
    title: 'Individual gear',
    hint: 'What everyone should pack for themselves.',
    placeholder: '# Clothes\nWarm layers\nRain jacket\n\n# Hot tub\nSwimsuit\nTowel',
    icon: User,
  },
];

/** Number of items (not headings) across both lists, for the tab badge. */
export function packingItemCount(trip: TripState['trip']): number {
  return [trip.packingShared, trip.packingIndividual]
    .flatMap(parsePackingList)
    .filter((l) => l.kind === 'item').length;
}

export function PackingTab({ state, onRefresh }: PackingTabProps) {
  const crew = state.people.map((p) => p.name);
  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-[var(--c-ink)]">Stuff to bring</h2>
        <p className="text-sm text-[#6B7770] mt-1">
          Plain lists, one thing per line. Start a line with <code className="font-mono">#</code>{' '}
          to make a subheading. Crew names show up as name tags.
        </p>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {LISTS.map((list) => (
          <PackingList
            key={list.key}
            list={list}
            slug={state.trip.slug}
            value={state.trip[list.key]}
            crew={crew}
            onRefresh={onRefresh}
          />
        ))}
      </div>
    </div>
  );
}

function PackingList({
  list,
  slug,
  value,
  crew,
  onRefresh,
}: {
  list: (typeof LISTS)[number];
  slug: string;
  value: string;
  crew: string[];
  onRefresh: () => Promise<void>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lines = parsePackingList(value);
  const Icon = list.icon;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (draft === null) return;
    setSaving(true);
    setError(null);
    try {
      await api.updateTripDetails(slug, { [list.key]: draft });
      await onRefresh();
      setDraft(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save list');
    } finally {
      setSaving(false);
    }
  };

  const withNames = (text: string) =>
    splitByNames(text, crew).map((part, i) =>
      part.kind === 'name' ? (
        <span
          key={i}
          className="inline-flex items-center rounded-full bg-white border border-[#E5DEC9] px-2 py-px mx-0.5 text-xs text-[var(--c-ink)] align-[1px]"
        >
          {part.name}
        </span>
      ) : (
        <React.Fragment key={i}>{part.text}</React.Fragment>
      ),
    );

  return (
    <section className="rounded-2xl border border-[var(--c-border)] bg-white/70 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-lg font-semibold text-[var(--c-ink)]">
            <Icon className="w-4 h-4 text-[var(--c-accent)]" /> {list.title}
          </h3>
          <p className="text-xs text-[#6B7770] mt-0.5">{list.hint}</p>
        </div>
        {draft === null && (
          <button
            type="button"
            onClick={() => setDraft(value)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--c-border)] bg-white hover:bg-[var(--c-surface)] px-2.5 py-1.5 text-xs text-[#57645C] cursor-pointer shrink-0"
          >
            <Pencil className="w-3.5 h-3.5" /> Edit
          </button>
        )}
      </div>

      {draft !== null ? (
        <form onSubmit={save} className="mt-3 space-y-2.5">
          <textarea
            autoFocus
            value={draft}
            maxLength={20000}
            rows={Math.min(24, Math.max(8, draft.split('\n').length + 2))}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setDraft(null);
            }}
            placeholder={list.placeholder}
            aria-label={list.title}
            className="w-full rounded-xl border border-[#DCD4C6] bg-white px-3 py-2.5 text-sm leading-relaxed resize-y focus:outline-none focus:border-[var(--c-accent)]"
          />
          {error && <p className="text-xs text-[#8F3A1E]">{error}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="rounded-lg border border-[var(--c-border)] bg-white hover:bg-[var(--c-surface)] px-3 py-1.5 text-xs text-[#57645C] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] disabled:opacity-50 text-white px-3 py-1.5 text-xs font-medium cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      ) : lines.length === 0 ? (
        <button
          type="button"
          onClick={() => setDraft('')}
          className="mt-3 w-full rounded-xl border border-dashed border-[#CFC6B6] py-8 text-center text-sm text-[#6B7770] hover:bg-white cursor-pointer"
        >
          <Backpack className="w-6 h-6 text-[#A3ACA6] mx-auto mb-2" />
          Nothing yet. Tap to start the list.
        </button>
      ) : (
        <div className="mt-3 text-sm text-[var(--c-ink)] break-words">
          {groupLines(lines).map((group, gi) => (
            <div key={gi} className={gi > 0 || group.heading ? 'mt-3' : ''}>
              {group.heading && (
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7770] mb-1">
                  <LinkifiedText inline text={group.heading} renderText={withNames} />
                </h4>
              )}
              <ul className="list-disc pl-5 space-y-1 marker:text-[#A3ACA6]">
                {group.items.map((item, ii) => (
                  <li key={ii} className="leading-relaxed">
                    <LinkifiedText inline text={item} renderText={withNames} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function groupLines(lines: ReturnType<typeof parsePackingList>) {
  const groups: Array<{ heading: string | null; items: string[] }> = [];
  for (const line of lines) {
    if (line.kind === 'heading') groups.push({ heading: line.text, items: [] });
    else {
      if (groups.length === 0) groups.push({ heading: null, items: [] });
      groups[groups.length - 1]!.items.push(line.text);
    }
  }
  return groups;
}

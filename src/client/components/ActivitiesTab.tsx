import React, { useState } from 'react';
import { Check, Compass, ExternalLink, Link2, NotebookPen, Pencil, Plus, Trash2 } from 'lucide-react';
import type { Activity, TripState } from '../../shared/types.js';
import { api, ApiError } from '../lib/api';
import { safeHref } from '../lib/format';
import { LinkifiedText } from './LinkifiedText';
import { ScheduleSection } from './ScheduleSection';

interface ActivitiesTabProps {
  state: TripState;
  onRefresh: () => Promise<void>;
}

export function ActivitiesTab({ state, onRefresh }: ActivitiesTabProps) {
  const { trip, activities, people } = state;
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [addedBy, setAddedBy] = useState('');
  const [showExtras, setShowExtras] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setError(null);
    setAdding(true);
    try {
      await api.createActivity(trip.slug, {
        text: text.trim(),
        url: url.trim(),
        addedBy: addedBy.trim(),
      });
      setText('');
      setUrl('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add activity');
    } finally {
      setAdding(false);
    }
  };

  const handleToggle = async (act: Activity) => {
    await api.updateActivity(trip.slug, act.id, { done: !act.done });
    await onRefresh();
  };

  const handleDelete = async (act: Activity) => {
    await api.deleteActivity(trip.slug, act.id);
    await onRefresh();
  };

  const openItems = activities.filter((a) => !a.done);
  const doneItems = activities.filter((a) => a.done);

  return (
    <div className="space-y-8">
      <div className="max-w-3xl mx-auto space-y-6">
        <h2 className="text-2xl font-semibold text-[var(--c-ink)]">Activities</h2>

        <form onSubmit={handleAdd} className="space-y-3">
          <div className="flex gap-2">
            <input
              type="text"
              required
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Add an activity..."
              className="flex-1 min-w-0 rounded-xl border border-[#DCD4C6] bg-white px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--c-accent)]/20 focus:border-[var(--c-accent)]"
            />
            <button
              type="button"
              onClick={() => setShowExtras((v) => !v)}
              className={`rounded-xl border px-3 text-xs font-medium cursor-pointer transition-colors shrink-0 ${
                showExtras
                  ? 'border-[var(--c-accent)] bg-[var(--c-accent-soft)] text-[var(--c-accent)]'
                  : 'border-[#DCD4C6] bg-white text-[#6B7770] hover:bg-[var(--c-surface)]'
              }`}
              title="Optional link or author"
            >
              <Link2 className="w-4 h-4" />
            </button>
            <button
              type="submit"
              disabled={adding}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] disabled:opacity-50 text-white text-sm font-medium px-4 py-2.5 cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" /> Add
            </button>
          </div>

          {showExtras && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="Link (optional)"
                className="rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-xs focus:outline-none focus:border-[var(--c-accent)]"
              />
              <input
                type="text"
                list="activity-people-list"
                value={addedBy}
                onChange={(e) => setAddedBy(e.target.value)}
                placeholder="Added by (optional)"
                className="rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-xs focus:outline-none focus:border-[var(--c-accent)]"
              />
              <datalist id="activity-people-list">
                {people.map((p) => (
                  <option key={p.id} value={p.name} />
                ))}
              </datalist>
            </div>
          )}

          {error && <p className="text-xs text-[#8F3A1E]">{error}</p>}
        </form>

        <div className="border-t border-[var(--c-border)]">
          {activities.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#6B7770]">
              <Compass className="w-8 h-8 text-[#A3ACA6] mx-auto mb-2.5" />
              No activities yet.
            </div>
          ) : (
            <ul className="divide-y divide-[#E7E1D6]">
              {[...openItems, ...doneItems].map((act) => (
                <ActivityRow
                  key={act.id}
                  act={act}
                  onToggle={() => handleToggle(act)}
                  onDelete={() => handleDelete(act)}
                  onSave={async (patch) => {
                    await api.updateActivity(trip.slug, act.id, patch);
                    await onRefresh();
                  }}
                />
              ))}
            </ul>
          )}
        </div>
      </div>

      <ScheduleSection state={state} onRefresh={onRefresh} />
    </div>
  );
}

interface ActivityPatch {
  text?: string;
  url?: string;
  notes?: string;
}

function ActivityRow({
  act,
  onToggle,
  onDelete,
  onSave,
}: {
  act: Activity;
  onToggle: () => void;
  onDelete: () => void;
  onSave: (patch: ActivityPatch) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(act.text);
  const [url, setUrl] = useState(act.url);
  const [notes, setNotes] = useState(act.notes);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const href = safeHref(act.url);

  const startEditing = () => {
    setText(act.text);
    setUrl(act.url);
    setNotes(act.notes);
    setError(null);
    setEditing(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await onSave({ text: text.trim(), url: url.trim(), notes: notes.trim() });
      setEditing(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save activity');
    } finally {
      setSaving(false);
    }
  };

  return (
    <li className="py-3.5 group">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onToggle}
            className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
              act.done
                ? 'bg-[var(--c-accent)] border-[var(--c-accent)] text-white'
                : 'border-[#C9C0B0] bg-white hover:border-[var(--c-accent)]'
            }`}
          >
            {act.done && <Check className="w-3.5 h-3.5" />}
          </button>

          <div className="min-w-0 flex-1">
            <p
              className={`text-sm leading-relaxed break-words ${
                act.done ? 'line-through text-[#8D9791]' : 'text-[var(--c-ink)]'
              }`}
            >
              <LinkifiedText inline text={act.text} />
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-[#6B7770]">
              {href && (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--c-accent)] hover:underline"
                >
                  Link <ExternalLink className="w-3 h-3" />
                </a>
              )}
              {act.addedBy && <span>{act.addedBy}</span>}
              {!editing && !act.notes && (
                <button
                  type="button"
                  onClick={startEditing}
                  className="inline-flex items-center gap-1 text-[#6B7770] hover:text-[var(--c-accent)] cursor-pointer"
                >
                  <NotebookPen className="w-3 h-3" /> Add notes
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center shrink-0">
          {!editing && (
            <button
              type="button"
              onClick={startEditing}
              className="p-1.5 rounded-lg text-[#57645C] opacity-70 group-hover:opacity-100 hover:bg-[var(--c-surface)] transition-opacity cursor-pointer"
              title="Edit activity and notes"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onDelete}
            className="p-1.5 rounded-lg text-[#9E4B32] opacity-70 group-hover:opacity-100 hover:bg-[#FDF4F0] transition-opacity cursor-pointer"
            title="Delete activity"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {editing ? (
        <form
          onSubmit={handleSave}
          className="mt-3 sm:ml-8 rounded-xl border border-[var(--c-border)] bg-white p-3 space-y-2.5"
        >
          <input
            type="text"
            required
            value={text}
            maxLength={400}
            onChange={(e) => setText(e.target.value)}
            aria-label="Activity"
            className="w-full rounded-lg border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
          />
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Link (optional)"
            aria-label="Link"
            className="w-full rounded-lg border border-[#DCD4C6] bg-white px-3 py-2 text-xs focus:outline-none focus:border-[var(--c-accent)]"
          />
          <textarea
            autoFocus
            value={notes}
            maxLength={10000}
            rows={6}
            onChange={(e) => setNotes(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditing(false);
            }}
            placeholder="Notes: plans, timing, what to book, links..."
            aria-label="Notes"
            className="w-full rounded-lg border border-[#DCD4C6] bg-white px-3 py-2 text-sm leading-relaxed resize-y focus:outline-none focus:border-[var(--c-accent)]"
          />
          {error && <p className="text-xs text-[#8F3A1E]">{error}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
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
      ) : (
        act.notes && (
          <div
            onClick={(e) => {
              // Clicking a link opens it; clicking anywhere else in the card edits.
              if ((e.target as HTMLElement).closest('a')) return;
              startEditing();
            }}
            className="mt-2.5 sm:ml-8 rounded-xl border border-[var(--c-border)] bg-[var(--c-surface)] px-3.5 py-3 text-sm leading-relaxed text-[var(--c-ink)] hover:border-[var(--c-accent)]/40 cursor-text"
            title="Edit notes"
          >
            <LinkifiedText text={act.notes} />
          </div>
        )
      )}
    </li>
  );
}

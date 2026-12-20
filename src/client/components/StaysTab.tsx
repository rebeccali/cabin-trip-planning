import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Bath,
  BedDouble,
  DoorOpen,
  ExternalLink,
  Flame,
  MapPin,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Waves,
  X,
} from 'lucide-react';
import type { Stay, StayExtractionResult, TripState, TriStateBool } from '../../shared/types.js';
import { api, ApiError } from '../lib/api';
import { formatMoney, parseDollarsToCents, safeHref } from '../lib/format';
import { LinkifiedText } from './LinkifiedText';

interface StaysTabProps {
  state: TripState;
  onRefresh: () => Promise<void>;
  navigate: (to: string) => void;
}

type SortKey = 'newest' | 'price' | 'distance' | 'beds' | 'bedrooms';

interface StayFormState {
  name: string;
  url: string;
  imageUrl: string;
  priceTotal: string;
  pricePerNight: string;
  datesText: string;
  location: string;
  distanceFromOrigin: string;
  distanceMinutes: string;
  beds: string;
  bedrooms: string;
  bathrooms: string;
  maxGuests: string;
  hasHotTub: TriStateBool;
  hasSauna: TriStateBool;
  notes: string;
  aiSummary: string;
}

const EMPTY_FORM: StayFormState = {
  name: '',
  url: '',
  imageUrl: '',
  priceTotal: '',
  pricePerNight: '',
  datesText: '',
  location: '',
  distanceFromOrigin: '',
  distanceMinutes: '',
  beds: '',
  bedrooms: '',
  bathrooms: '',
  maxGuests: '',
  hasHotTub: null,
  hasSauna: null,
  notes: '',
  aiSummary: '',
};

function stayToForm(s: Stay): StayFormState {
  return {
    name: s.name,
    url: s.url,
    imageUrl: s.imageUrl,
    priceTotal: s.priceTotalCents != null ? String(s.priceTotalCents / 100) : '',
    pricePerNight: s.pricePerNightCents != null ? String(s.pricePerNightCents / 100) : '',
    datesText: s.datesText,
    location: s.location,
    distanceFromOrigin: s.distanceFromOrigin,
    distanceMinutes: s.distanceMinutes != null ? String(s.distanceMinutes) : '',
    beds: s.beds != null ? String(s.beds) : '',
    bedrooms: s.bedrooms != null ? String(s.bedrooms) : '',
    bathrooms: s.bathrooms != null ? String(s.bathrooms) : '',
    maxGuests: s.maxGuests != null ? String(s.maxGuests) : '',
    hasHotTub: s.hasHotTub,
    hasSauna: s.hasSauna,
    notes: s.notes,
    aiSummary: s.aiSummary,
  };
}

function mergeExtraction(prev: StayFormState, ext: StayExtractionResult): StayFormState {
  return {
    name: ext.name ?? prev.name,
    url: ext.url ?? prev.url,
    imageUrl: ext.imageUrl ?? prev.imageUrl,
    priceTotal:
      ext.priceTotalCents != null ? String(ext.priceTotalCents / 100) : prev.priceTotal,
    pricePerNight:
      ext.pricePerNightCents != null
        ? String(ext.pricePerNightCents / 100)
        : prev.pricePerNight,
    datesText: ext.datesText || prev.datesText,
    location: ext.location || prev.location,
    distanceFromOrigin: ext.distanceFromOrigin || prev.distanceFromOrigin,
    distanceMinutes:
      ext.distanceMinutes != null ? String(ext.distanceMinutes) : prev.distanceMinutes,
    beds: ext.beds != null ? String(ext.beds) : prev.beds,
    bedrooms: ext.bedrooms != null ? String(ext.bedrooms) : prev.bedrooms,
    bathrooms: ext.bathrooms != null ? String(ext.bathrooms) : prev.bathrooms,
    maxGuests: ext.maxGuests != null ? String(ext.maxGuests) : prev.maxGuests,
    hasHotTub: ext.hasHotTub !== undefined ? ext.hasHotTub : prev.hasHotTub,
    hasSauna: ext.hasSauna !== undefined ? ext.hasSauna : prev.hasSauna,
    notes: ext.notes || prev.notes,
    aiSummary: ext.aiSummary || prev.aiSummary,
  };
}

export function StaysTab({ state, onRefresh, navigate }: StaysTabProps) {
  const { trip, stays, people } = state;

  const [originCity, setOriginCity] = useState(trip.originCity);
  const [savingOrigin, setSavingOrigin] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<StayFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [aiInput, setAiInput] = useState('');
  const [extracting, setExtracting] = useState(false);

  const [sortKey, setSortKey] = useState<SortKey>('newest');
  const [sortAsc, setSortAsc] = useState(true);
  const [filterHotTub, setFilterHotTub] = useState(false);
  const [filterSauna, setFilterSauna] = useState(false);

  const likelyHeadcount = useMemo(() => {
    const going = people.filter((p) => p.likelihood >= 50).length;
    return going > 0 ? going : people.length;
  }, [people]);

  const filteredStays = useMemo(() => {
    let list = [...stays];
    if (filterHotTub) list = list.filter((s) => s.hasHotTub === true);
    if (filterSauna) list = list.filter((s) => s.hasSauna === true);

    const numCmp = (a: number | null, b: number | null) => {
      if (a === null && b === null) return 0;
      if (a === null) return 1;
      if (b === null) return -1;
      return sortAsc ? a - b : b - a;
    };

    list.sort((a, b) => {
      if (sortKey === 'newest') return b.createdAt.localeCompare(a.createdAt);
      if (sortKey === 'price') {
        return numCmp(
          a.priceTotalCents ?? a.pricePerNightCents,
          b.priceTotalCents ?? b.pricePerNightCents,
        );
      }
      if (sortKey === 'distance') return numCmp(a.distanceMinutes, b.distanceMinutes);
      if (sortKey === 'beds') return numCmp(a.beds, b.beds);
      if (sortKey === 'bedrooms') return numCmp(a.bedrooms, b.bedrooms);
      return 0;
    });

    return list;
  }, [stays, filterHotTub, filterSauna, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((v) => !v);
    } else {
      setSortKey(key);
      setSortAsc(key === 'price' || key === 'distance');
    }
  };

  const handleSaveOriginCity = async () => {
    if (originCity.trim() === trip.originCity) return;
    setSavingOrigin(true);
    try {
      await api.updateTripDetails(trip.slug, { originCity: originCity.trim() });
      await onRefresh();
    } finally {
      setSavingOrigin(false);
    }
  };

  const openNewForm = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setAiInput('');
    setError(null);
    setShowForm(true);
  };

  const openEditForm = (stay: Stay) => {
    setEditingId(stay.id);
    setForm(stayToForm(stay));
    setAiInput(stay.url || stay.notes || '');
    setError(null);
    setShowForm(true);
  };

  const handleAskGemini = async () => {
    if (aiInput.trim().length < 3) {
      setError('Paste an Airbnb or Vrbo URL, listing text, or notes first.');
      return;
    }
    setError(null);
    setExtracting(true);
    try {
      const { extracted } = await api.extractStay(
        trip.slug,
        aiInput.trim(),
        originCity.trim() || trip.originCity,
      );
      setForm((prev) => mergeExtraction(prev, extracted));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Assistant could not extract listing details.');
    } finally {
      setExtracting(false);
    }
  };

  const handleSaveStay = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const parseIntOrNull = (v: string) => {
        const trimmed = v.trim();
        if (!trimmed) return null;
        const n = Number.parseInt(trimmed, 10);
        return Number.isFinite(n) && n >= 0 ? n : null;
      };
      const parseFloatOrNull = (v: string) => {
        const trimmed = v.trim();
        if (!trimmed) return null;
        const n = Number.parseFloat(trimmed);
        return Number.isFinite(n) && n >= 0 ? n : null;
      };

      const payload = {
        name: form.name.trim(),
        url: form.url.trim(),
        imageUrl: form.imageUrl.trim(),
        priceTotalCents: parseDollarsToCents(form.priceTotal),
        pricePerNightCents: parseDollarsToCents(form.pricePerNight),
        datesText: form.datesText.trim(),
        location: form.location.trim(),
        distanceFromOrigin: form.distanceFromOrigin.trim(),
        distanceMinutes: parseIntOrNull(form.distanceMinutes),
        beds: parseIntOrNull(form.beds),
        bedrooms: parseIntOrNull(form.bedrooms),
        bathrooms: parseFloatOrNull(form.bathrooms),
        maxGuests: parseIntOrNull(form.maxGuests),
        hasHotTub: form.hasHotTub,
        hasSauna: form.hasSauna,
        notes: form.notes.trim(),
        aiSummary: form.aiSummary.trim(),
      };

      if (editingId) {
        await api.updateStay(trip.slug, editingId, payload);
      } else {
        await api.createStay(trip.slug, payload);
      }
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save stay');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteStay = async (stay: Stay) => {
    if (!window.confirm(`Remove "${stay.name}" from stays?`)) return;
    await api.deleteStay(trip.slug, stay.id);
    await onRefresh();
  };

  const handleChooseStay = async (stay: Stay) => {
    const patch: Record<string, unknown> = { chosenStayId: stay.id };
    if (!trip.address && stay.location) {
      patch.address = stay.location;
    }
    await api.updateTripDetails(trip.slug, patch);
    await onRefresh();
    navigate(`/${trip.slug}/details`);
  };

  const originLabel = originCity.trim() || trip.originCity || 'Origin City';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-2xl font-semibold text-[var(--c-ink)]">Stays</h2>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 rounded-xl border border-[#DFD7C8] bg-white px-3 py-1.5 text-xs">
            <MapPin className="w-3.5 h-3.5 text-[var(--c-highlight)]" />
            <span className="text-[#6B7770]">From:</span>
            <input
              type="text"
              value={originCity}
              onChange={(e) => setOriginCity(e.target.value)}
              onBlur={handleSaveOriginCity}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              placeholder="Origin city"
              className="w-28 sm:w-36 bg-transparent text-[var(--c-ink)] font-medium focus:outline-none"
            />
            {savingOrigin && <span className="text-[10px] text-[#85918A]">saving...</span>}
          </div>

          <button
            type="button"
            onClick={openNewForm}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] text-[var(--c-bg)] text-sm font-medium px-4 py-2 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Cabin
          </button>
        </div>
      </div>

      {showForm && (
        <div className="bg-white border border-[#D8CEBC] rounded-2xl shadow-sm overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 bg-[#F6F2E9] border-b border-[#E7E1D6]">
            <h3 className="font-display text-lg font-semibold text-[var(--c-ink)]">
              {editingId ? 'Edit Cabin' : 'Add Cabin'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1 rounded-lg hover:bg-[#EAE3D5] text-[#57645C] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 space-y-5">
            <div className="rounded-xl border border-[#D7E4DD] bg-[#F2F7F4] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--c-accent)]">
                  <Sparkles className="w-4 h-4 text-[var(--c-accent)]" />
                  <span>Listing autofill</span>
                </div>
                {!state.geminiConfigured && (
                  <span className="text-[11px] text-amber-800 bg-amber-100/80 px-2 py-0.5 rounded-full">
                    Link details only
                  </span>
                )}
              </div>
              <textarea
                rows={3}
                value={aiInput}
                onChange={(e) => setAiInput(e.target.value)}
                placeholder="Paste an Airbnb or Vrbo link. Include a quote if available, e.g. $1,200 total."
                className="w-full rounded-xl border border-[#CBDAD1] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--c-accent)]/25"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={extracting || !aiInput.trim()}
                  onClick={handleAskGemini}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] disabled:opacity-50 text-white text-xs font-medium px-3.5 py-2 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {extracting ? 'Extracting...' : 'Autofill stay'}
                </button>
              </div>
              {form.aiSummary && (
                <p className="text-xs text-[var(--c-accent)] bg-white/80 rounded-lg px-3 py-2 border border-[#D7E4DD] break-words">
                  <LinkifiedText inline text={form.aiSummary} />
                </p>
              )}
            </div>

            {error && (
              <div className="rounded-xl border border-[#DFB6A8] bg-[#FDF4F0] px-4 py-2.5 text-xs text-[#8F3A1E]">
                {error}
              </div>
            )}

            <form onSubmit={handleSaveStay} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#57645C] mb-1">Name *</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full rounded-xl border border-[#DCD4C6] bg-[var(--c-bg)] px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#57645C] mb-1">URL</label>
                  <input
                    type="url"
                    value={form.url}
                    onChange={(e) => setForm({ ...form, url: e.target.value })}
                    placeholder="https://www.airbnb.com/rooms/..."
                    className="w-full rounded-xl border border-[#DCD4C6] bg-[var(--c-bg)] px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-[#57645C] mb-1">
                    Cover photo URL (optional)
                  </label>
                  <input
                    type="url"
                    value={form.imageUrl}
                    onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                    placeholder="https://..."
                    className="w-full rounded-xl border border-[#DCD4C6] bg-[var(--c-bg)] px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                  />
                  {form.imageUrl && (
                    <img key={form.imageUrl} src={form.imageUrl} alt="Listing cover preview"
                      referrerPolicy="no-referrer" onError={e => { e.currentTarget.hidden = true; }}
                      className="mt-2 rounded-xl w-48 max-w-full aspect-video object-cover" />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#57645C] mb-1">
                    Total Price ($)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={form.priceTotal}
                    onChange={(e) => setForm({ ...form, priceTotal: e.target.value })}
                    className="w-full rounded-xl border border-[#DCD4C6] bg-[var(--c-bg)] px-3 py-2 text-sm tabular-nums focus:outline-none focus:border-[var(--c-accent)]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#57645C] mb-1">
                    Per Night ($)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={form.pricePerNight}
                    onChange={(e) => setForm({ ...form, pricePerNight: e.target.value })}
                    className="w-full rounded-xl border border-[#DCD4C6] bg-[var(--c-bg)] px-3 py-2 text-sm tabular-nums focus:outline-none focus:border-[var(--c-accent)]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#57645C] mb-1">Dates</label>
                  <input
                    type="text"
                    value={form.datesText}
                    onChange={(e) => setForm({ ...form, datesText: e.target.value })}
                    className="w-full rounded-xl border border-[#DCD4C6] bg-[var(--c-bg)] px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#57645C] mb-1">Location</label>
                  <input
                    type="text"
                    value={form.location}
                    onChange={(e) => setForm({ ...form, location: e.target.value })}
                    className="w-full rounded-xl border border-[#DCD4C6] bg-[var(--c-bg)] px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#57645C] mb-1">
                    Distance from {originLabel}
                  </label>
                  <input
                    type="text"
                    value={form.distanceFromOrigin}
                    onChange={(e) => setForm({ ...form, distanceFromOrigin: e.target.value })}
                    className="w-full rounded-xl border border-[#DCD4C6] bg-[var(--c-bg)] px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#57645C] mb-1">Drive Mins</label>
                  <input
                    type="number"
                    min={0}
                    value={form.distanceMinutes}
                    onChange={(e) => setForm({ ...form, distanceMinutes: e.target.value })}
                    className="w-full rounded-xl border border-[#DCD4C6] bg-[var(--c-bg)] px-3 py-2 text-sm tabular-nums focus:outline-none focus:border-[var(--c-accent)]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-[#57645C] mb-1">Bedrooms</label>
                    <input
                      type="number"
                      min={0}
                      value={form.bedrooms}
                      onChange={(e) => setForm({ ...form, bedrooms: e.target.value })}
                      className="w-full rounded-xl border border-[#DCD4C6] bg-[var(--c-bg)] px-2.5 py-2 text-sm tabular-nums focus:outline-none focus:border-[var(--c-accent)]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#57645C] mb-1">Beds</label>
                    <input
                      type="number"
                      min={0}
                      value={form.beds}
                      onChange={(e) => setForm({ ...form, beds: e.target.value })}
                      className="w-full rounded-xl border border-[#DCD4C6] bg-[var(--c-bg)] px-2.5 py-2 text-sm tabular-nums focus:outline-none focus:border-[var(--c-accent)]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-[#57645C] mb-1">Baths</label>
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      value={form.bathrooms}
                      onChange={(e) => setForm({ ...form, bathrooms: e.target.value })}
                      className="w-full rounded-xl border border-[#DCD4C6] bg-[var(--c-bg)] px-2.5 py-2 text-sm tabular-nums focus:outline-none focus:border-[var(--c-accent)]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#57645C] mb-1">Sleeps</label>
                    <input
                      type="number"
                      min={0}
                      value={form.maxGuests}
                      onChange={(e) => setForm({ ...form, maxGuests: e.target.value })}
                      className="w-full rounded-xl border border-[#DCD4C6] bg-[var(--c-bg)] px-2.5 py-2 text-sm tabular-nums focus:outline-none focus:border-[var(--c-accent)]"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <TriStateToggle
                  label="Hot Tub"
                  value={form.hasHotTub}
                  onChange={(v) => setForm({ ...form, hasHotTub: v })}
                />
                <TriStateToggle
                  label="Sauna"
                  value={form.hasSauna}
                  onChange={(v) => setForm({ ...form, hasSauna: v })}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#57645C] mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full rounded-xl border border-[#DCD4C6] bg-[var(--c-bg)] px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="rounded-xl border border-[#DCD4C6] bg-white hover:bg-[var(--c-surface)] text-sm px-4 py-2 text-[#57645C] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] disabled:opacity-50 text-white text-sm font-medium px-5 py-2 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Add to Table'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {stays.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setFilterHotTub(false);
                setFilterSauna(false);
              }}
              className={`px-3 py-1.5 rounded-full border transition-colors cursor-pointer ${
                !filterHotTub && !filterSauna
                  ? 'bg-[var(--c-accent)] text-white border-[var(--c-accent)]'
                  : 'bg-white text-[#57645C] border-[#DFD7C8] hover:bg-[var(--c-surface)]'
              }`}
            >
              All ({stays.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterHotTub((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border transition-colors cursor-pointer ${
                filterHotTub
                  ? 'bg-[var(--c-highlight)] text-white border-[var(--c-highlight)]'
                  : 'bg-white text-[#57645C] border-[#DFD7C8] hover:bg-[var(--c-surface)]'
              }`}
            >
              <Waves className="w-3.5 h-3.5" /> Hot Tub
            </button>
            <button
              type="button"
              onClick={() => setFilterSauna((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border transition-colors cursor-pointer ${
                filterSauna
                  ? 'bg-[var(--c-highlight)] text-white border-[var(--c-highlight)]'
                  : 'bg-white text-[#57645C] border-[#DFD7C8] hover:bg-[var(--c-surface)]'
              }`}
            >
              <Flame className="w-3.5 h-3.5" /> Sauna
            </button>
          </div>

          {likelyHeadcount > 0 && (
            <span className="text-xs text-[#6B7770]">
              Per-person estimates assume <strong>{likelyHeadcount}</strong> likely guests
            </span>
          )}
        </div>
      )}

      {stays.length === 0 ? (
        <div className="bg-white border border-dashed border-[#D8D0C1] rounded-2xl p-12 text-center">
          <Sparkles className="w-8 h-8 text-[#85918A] mx-auto mb-3" />
          <p className="text-sm text-[#6B7770] mb-5">No cabins added yet.</p>
          <button
            type="button"
            onClick={openNewForm}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] text-white text-sm font-medium px-4 py-2.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add Cabin
          </button>
        </div>
      ) : (
        <>
          <div className="hidden md:block border-t border-[var(--c-border)] overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr className="border-b border-[#DCD4C6] text-[11px] uppercase tracking-wider text-[#637068]">
                  <th className="py-3 pr-4 font-semibold">Cabin & Notes</th>
                  <th className="py-3 px-3 font-semibold">
                    <button
                      type="button"
                      onClick={() => toggleSort('price')}
                      className="inline-flex items-center gap-1 hover:text-[var(--c-ink)] cursor-pointer"
                    >
                      Price <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3 font-semibold">Dates</th>
                  <th className="py-3 px-3 font-semibold">
                    <button
                      type="button"
                      onClick={() => toggleSort('distance')}
                      className="inline-flex items-center gap-1 hover:text-[var(--c-ink)] cursor-pointer"
                    >
                      Location & Dist. ({originLabel}) <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3 font-semibold">
                    <button
                      type="button"
                      onClick={() => toggleSort('bedrooms')}
                      className="inline-flex items-center gap-1 hover:text-[var(--c-ink)] cursor-pointer"
                    >
                      Layout <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3 font-semibold">Amenities</th>
                  <th className="py-3 pl-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E1D6] text-sm">
                {filteredStays.map((stay) => {
                  const href = safeHref(stay.url);
                  const perPerson =
                    stay.priceTotalCents != null && likelyHeadcount > 0
                      ? Math.round(stay.priceTotalCents / likelyHeadcount)
                      : null;

                  return (
                    <tr key={stay.id} className="align-top transition-colors">
                      <td className="py-3.5 pr-4 max-w-[260px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-[var(--c-ink)] break-words">
                            <LinkifiedText inline text={stay.name} />
                          </span>
                          {href && (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[var(--c-accent)] hover:underline inline-flex items-center gap-0.5 text-xs"
                              title="Open listing"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                        {stay.notes && (
                          <p className="text-xs text-[#57645C] mt-1 leading-relaxed whitespace-pre-wrap break-words">
                            <LinkifiedText inline text={stay.notes} />
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap tabular-nums">
                        <div className="font-semibold text-[var(--c-ink)]">
                          {formatMoney(stay.priceTotalCents)}
                        </div>
                        {stay.pricePerNightCents != null && (
                          <div className="text-xs text-[#6B7770]">
                            {formatMoney(stay.pricePerNightCents)}/night
                          </div>
                        )}
                        {perPerson != null && (
                          <div className="text-[11px] text-[var(--c-accent)] font-medium mt-0.5">
                            ~{formatMoney(perPerson)}/ea
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap text-xs text-[#4F5D55]">
                        {stay.datesText ? (
                          <LinkifiedText inline text={stay.datesText} />
                        ) : (
                          <span className="text-[#A3ACA6]">—</span>
                        )}
                      </td>

                      <td className="py-3.5 px-3">
                        <div className="text-xs font-medium text-[var(--c-ink)] break-words">
                          {stay.location ? (
                            <LinkifiedText inline text={stay.location} />
                          ) : (
                            <span className="text-[#A3ACA6]">—</span>
                          )}
                        </div>
                        {stay.distanceFromOrigin && (
                          <div className="text-xs text-[#6B7770] mt-0.5 tabular-nums break-words">
                            <LinkifiedText inline text={stay.distanceFromOrigin} />
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap text-xs text-[#4F5D55] tabular-nums space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1" title="Bedrooms">
                            <DoorOpen className="w-3.5 h-3.5 text-[#85918A]" />
                            {stay.bedrooms ?? '—'} BR
                          </span>
                          <span className="inline-flex items-center gap-1" title="Beds">
                            <BedDouble className="w-3.5 h-3.5 text-[#85918A]" />
                            {stay.beds ?? '—'} beds
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[#6B7770]">
                          {stay.bathrooms != null && (
                            <span className="inline-flex items-center gap-1">
                              <Bath className="w-3 h-3" /> {stay.bathrooms} ba
                            </span>
                          )}
                          {stay.maxGuests != null && <span>Sleeps {stay.maxGuests}</span>}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <div className="flex flex-col gap-1 items-start text-[11px]">
                          <AmenityBadge label="Hot Tub" value={stay.hasHotTub} />
                          <AmenityBadge label="Sauna" value={stay.hasSauna} />
                        </div>
                      </td>

                      <td className="py-3.5 pl-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleChooseStay(stay)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--c-accent)] bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] text-white px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer"
                          >
                            Choose
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditForm(stay)}
                            className="p-1.5 rounded-lg hover:bg-[#EFEAE0] text-[#57645C] cursor-pointer"
                            title="Edit stay"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteStay(stay)}
                            className="p-1.5 rounded-lg hover:bg-[#FDF4F0] text-[#9E4B32] cursor-pointer"
                            title="Delete stay"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Stays (< md) */}
          <div className="md:hidden border-t border-[var(--c-border)] divide-y divide-[var(--c-border)]">
            {filteredStays.map((stay) => {
              const href = safeHref(stay.url);
              const perPerson =
                stay.priceTotalCents != null && likelyHeadcount > 0
                  ? Math.round(stay.priceTotalCents / likelyHeadcount)
                  : null;
              return (
                <div key={stay.id} className="py-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-[var(--c-ink)] break-words">
                          <LinkifiedText inline text={stay.name} />
                        </span>
                        {href && (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[var(--c-accent)]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                      {(stay.location || stay.distanceFromOrigin) && (
                        <div className="text-xs text-[#6B7770] mt-0.5 break-words">
                          <LinkifiedText
                            inline
                            text={[stay.location, stay.distanceFromOrigin].filter(Boolean).join(' · ')}
                          />
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <div className="font-semibold text-sm text-[var(--c-ink)]">
                        {formatMoney(stay.priceTotalCents)}
                      </div>
                      {perPerson != null && (
                        <div className="text-[11px] text-[var(--c-accent)]">~{formatMoney(perPerson)}/ea</div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#4F5D55]">
                    {stay.datesText && (
                      <span className="break-words">
                        <LinkifiedText inline text={stay.datesText} />
                      </span>
                    )}
                    <span>{stay.bedrooms ?? '—'} BR</span>
                    <span>{stay.beds ?? '—'} beds</span>
                    <AmenityBadge label="Hot Tub" value={stay.hasHotTub} />
                    <AmenityBadge label="Sauna" value={stay.hasSauna} />
                  </div>

                  {stay.notes && (
                    <p className="text-xs text-[#57645C] whitespace-pre-wrap break-words leading-relaxed">
                      <LinkifiedText inline text={stay.notes} />
                    </p>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleChooseStay(stay)}
                      className="rounded-lg bg-[var(--c-accent)] text-white text-xs font-medium px-3 py-1.5 cursor-pointer"
                    >
                      Choose
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(stay)}
                      className="rounded-lg border border-[#DCD4C6] bg-white text-xs px-3 py-1.5 text-[#4F5D55] cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteStay(stay)}
                      className="p-1.5 rounded-lg text-[#9E4B32] cursor-pointer ml-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function AmenityBadge({ label, value }: { label: string; value: TriStateBool }) {
  if (value === true) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200/80 font-medium">
        ✓ {label}
      </span>
    );
  }
  if (value === false) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F5F2EC] text-[#8A948E] line-through">
        {label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--c-bg)] text-[#9EA7A1] border border-[#EAE4D8]">
      ? {label}
    </span>
  );
}

function TriStateToggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: TriStateBool;
  onChange: (next: TriStateBool) => void;
}) {
  const opts: Array<{ label: string; val: TriStateBool }> = [
    { label: 'Unknown', val: null },
    { label: 'Yes', val: true },
    { label: 'No', val: false },
  ];
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="font-medium text-[#57645C]">{label}:</span>
      <div className="inline-flex rounded-lg border border-[#DCD4C6] bg-[var(--c-bg)] p-0.5">
        {opts.map((opt) => (
          <button
            key={opt.label}
            type="button"
            onClick={() => onChange(opt.val)}
            className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
              value === opt.val
                ? 'bg-[var(--c-accent)] text-white font-medium'
                : 'text-[#57645C] hover:text-[var(--c-ink)]'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

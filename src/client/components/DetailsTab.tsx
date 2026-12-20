import React, { useEffect, useRef, useState } from 'react';
import {
  Bath,
  BedDouble,
  Calendar,
  DoorOpen,
  ExternalLink,
  Flame,
  MapPin,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  UserPlus,
  Utensils,
  Waves,
  X,
} from 'lucide-react';
import type { Person, TripState } from '../../shared/types.js';
import { api, ApiError } from '../lib/api';
import {
  formatDateRange,
  formatMoney,
  getListingProviderLabel,
  googleMapsUrl,
  safeHref,
} from '../lib/format';
import { findLinks } from '../lib/links';
import { FieldLinks, LinkifiedText } from './LinkifiedText';

interface DetailsTabProps {
  state: TripState;
  onRefresh: () => Promise<void>;
  navigate: (to: string) => void;
}

export function DetailsTab({ state, onRefresh, navigate }: DetailsTabProps) {
  const { trip, stays, people } = state;
  const chosenStay = stays.find((s) => s.id === trip.chosenStayId) ?? null;

  const hasSavedLogistics = Boolean(
    chosenStay || trip.startDate || trip.endDate || trip.address || trip.logisticsNotes,
  );
  const [editingDetails, setEditingDetails] = useState(!hasSavedLogistics);
  const hadSavedLogisticsRef = useRef(hasSavedLogistics);

  useEffect(() => {
    if (!hadSavedLogisticsRef.current && hasSavedLogistics) {
      setEditingDetails(false);
    }
    hadSavedLogisticsRef.current = hasSavedLogistics;
  }, [hasSavedLogistics]);

  const [startDate, setStartDate] = useState(trip.startDate);
  const [endDate, setEndDate] = useState(trip.endDate);
  const [address, setAddress] = useState(trip.address);
  const [logisticsNotes, setLogisticsNotes] = useState(trip.logisticsNotes);
  const [coverImageUrl, setCoverImageUrl] = useState(chosenStay?.imageUrl ?? '');
  const [savingDetails, setSavingDetails] = useState(false);

  useEffect(() => {
    setStartDate(trip.startDate);
    setEndDate(trip.endDate);
    setAddress(trip.address);
    setLogisticsNotes(trip.logisticsNotes);
  }, [trip.startDate, trip.endDate, trip.address, trip.logisticsNotes]);

  useEffect(() => {
    setCoverImageUrl(chosenStay?.imageUrl ?? '');
  }, [chosenStay?.imageUrl]);

  const [showAddPerson, setShowAddPerson] = useState(false);
  const [newName, setNewName] = useState('');
  const [newContact, setNewContact] = useState('');
  const [newVenmo, setNewVenmo] = useState('');
  const [newDietary, setNewDietary] = useState('');
  const [newLikelihood, setNewLikelihood] = useState(100);
  const [personError, setPersonError] = useState<string | null>(null);
  const [addingPerson, setAddingPerson] = useState(false);

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDetails(true);
    try {
      await api.updateTripDetails(trip.slug, {
        startDate,
        endDate,
        address: address.trim(),
        logisticsNotes: logisticsNotes.trim(),
      });
      if (chosenStay && coverImageUrl.trim() !== chosenStay.imageUrl) {
        await api.updateStay(trip.slug, chosenStay.id, {
          imageUrl: coverImageUrl.trim(),
        });
      }
      setEditingDetails(false);
      await onRefresh();
    } finally {
      setSavingDetails(false);
    }
  };

  const handleChangeStay = async () => {
    await api.updateTripDetails(trip.slug, { chosenStayId: null });
    await onRefresh();
    navigate(`/${trip.slug}/stays`);
  };

  const handleAddPerson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setPersonError(null);
    setAddingPerson(true);
    try {
      await api.createPerson(trip.slug, {
        name: newName.trim(),
        likelihood: newLikelihood,
        contact: newContact.trim(),
        venmo: newVenmo.trim().replace(/^@+/, ''),
        dietary: newDietary.trim(),
      });
      setNewName('');
      setNewContact('');
      setNewVenmo('');
      setNewDietary('');
      setNewLikelihood(100);
      setShowAddPerson(false);
      await onRefresh();
    } catch (err) {
      setPersonError(err instanceof ApiError ? err.message : 'Could not add person');
    } finally {
      setAddingPerson(false);
    }
  };

  const expectedHeadcount = people.reduce((sum, p) => sum + p.likelihood / 100, 0);
  const definiteCount = people.filter((p) => p.likelihood >= 80).length;
  const chosenHref = chosenStay ? safeHref(chosenStay.url) : null;
  const linkAddressAsMap = !findLinks(trip.address).length && !/@|:\/\//.test(trip.address);
  const chosenImg = chosenStay ? safeHref(chosenStay.imageUrl) : null;

  return (
    <div className="space-y-9">
      {/* Top Hero Section: Chosen Stay + Unified Details Bar */}
      <section className="space-y-4">
        {chosenStay && (
          <div className="space-y-3.5">
            <div className="space-y-0.5">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--c-accent)]">
                <Star className="w-3.5 h-3.5 fill-current" /> Chosen Stay
              </div>
              <h2 className="text-2xl sm:text-3xl font-semibold text-[var(--c-ink)] break-words">
                <LinkifiedText inline text={chosenStay.name} />
              </h2>
            </div>

            {chosenImg && (
              <div className="overflow-hidden rounded-2xl bg-[#EFEAE0] max-h-72 sm:max-h-80">
                <img
                  src={chosenImg}
                  alt={chosenStay.name}
                  loading="lazy"
                  className="w-full h-56 sm:h-72 object-cover"
                />
              </div>
            )}
          </div>
        )}

        {/* Unified Info + Dates + Action Buttons Bar */}
        {!editingDetails ? (
          <div className="bg-[var(--c-surface)] rounded-xl p-4 sm:p-5 space-y-3.5">
            {/* Dates + Address */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-[var(--c-ink)]">
              <span className="inline-flex items-center gap-1.5 font-medium [overflow-wrap:anywhere] min-w-0">
                <Calendar className="w-4 h-4 text-[var(--c-accent)] shrink-0" />
                <LinkifiedText
                  inline
                  text={
                    trip.startDate || trip.endDate
                      ? formatDateRange(trip.startDate, trip.endDate)
                      : chosenStay?.datesText || formatDateRange(trip.startDate, trip.endDate)
                  }
                />
              </span>
              {trip.address &&
                (!linkAddressAsMap ? (
                  <span className="inline-flex flex-wrap items-center gap-1.5 text-[var(--c-ink)] [overflow-wrap:anywhere] min-w-0">
                    <MapPin className="w-4 h-4 text-[var(--c-highlight)] shrink-0" />
                    <LinkifiedText inline text={trip.address} />
                  </span>
                ) : (
                  <a
                    href={googleMapsUrl(trip.address)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[var(--c-accent)] hover:underline break-words min-w-0"
                  >
                    <MapPin className="w-4 h-4 text-[var(--c-highlight)] shrink-0" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{trip.address}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                ))}
            </div>

            {/* Stay Layout, Price, Amenities & Notes */}
            {chosenStay && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs sm:text-sm text-[#35483E]">
                {(chosenStay.location || chosenStay.distanceFromOrigin) && (
                  <span className="inline-flex flex-wrap items-center gap-1 font-medium break-words min-w-0">
                    <MapPin className="w-3.5 h-3.5 text-[var(--c-highlight)] shrink-0" />
                    {chosenStay.location && <LinkifiedText inline text={chosenStay.location} />}
                    {chosenStay.distanceFromOrigin && (
                      <span className="text-[#6B7770] font-normal">
                        {chosenStay.location ? (
                          <>(<LinkifiedText inline text={chosenStay.distanceFromOrigin} />)</>
                        ) : (
                          <LinkifiedText inline text={chosenStay.distanceFromOrigin} />
                        )}
                      </span>
                    )}
                  </span>
                )}
                {chosenStay.priceTotalCents != null && (
                  <span className="font-semibold tabular-nums">
                    {formatMoney(chosenStay.priceTotalCents)} total
                    {chosenStay.pricePerNightCents != null &&
                      ` · ${formatMoney(chosenStay.pricePerNightCents)}/night`}
                  </span>
                )}
                {chosenStay.bedrooms != null && (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <DoorOpen className="w-3.5 h-3.5 text-[#6B7770]" /> {chosenStay.bedrooms} BR
                  </span>
                )}
                {chosenStay.beds != null && (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <BedDouble className="w-3.5 h-3.5 text-[#6B7770]" /> {chosenStay.beds} beds
                  </span>
                )}
                {chosenStay.bathrooms != null && (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Bath className="w-3.5 h-3.5 text-[#6B7770]" /> {chosenStay.bathrooms} ba
                  </span>
                )}
                {chosenStay.maxGuests != null && (
                  <span className="tabular-nums">Sleeps {chosenStay.maxGuests}</span>
                )}
                {chosenStay.hasHotTub === true && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white text-[var(--c-accent)] text-xs font-medium">
                    <Waves className="w-3 h-3" /> Hot Tub
                  </span>
                )}
                {chosenStay.hasSauna === true && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white text-[var(--c-accent)] text-xs font-medium">
                    <Flame className="w-3 h-3" /> Sauna
                  </span>
                )}
              </div>
            )}

            {(chosenStay?.notes || trip.logisticsNotes) && (
              <div className="space-y-1 text-xs sm:text-sm text-[#4F5D55]">
                {chosenStay?.notes && (
                  <p className="whitespace-pre-wrap break-words leading-relaxed">
                    <LinkifiedText inline text={chosenStay.notes} />
                  </p>
                )}
                {trip.logisticsNotes && (
                  <p className="whitespace-pre-wrap break-words leading-relaxed">
                    <LinkifiedText inline text={trip.logisticsNotes} />
                  </p>
                )}
              </div>
            )}

            {/* Equal-sized distinct buttons inside the unified div */}
            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--c-border)]">
              {chosenHref && (
                <a
                  href={chosenHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-white bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] rounded-lg px-3 py-1.5 transition-colors"
                >
                  {getListingProviderLabel(chosenHref)}
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              <button
                type="button"
                onClick={() => setEditingDetails(true)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--c-ink)] bg-white hover:bg-[var(--c-bg)] border border-[#D4CBB8] rounded-lg px-3 py-1.5 transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" /> Edit details
              </button>
              {chosenStay && (
                <button
                  type="button"
                  onClick={handleChangeStay}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8F3E1E] bg-[#F5E4D9] hover:bg-[#EDD4C5] border border-[#E5C5B2] rounded-lg px-3 py-1.5 transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Change stay
                </button>
              )}
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSaveDetails}
            className="bg-[var(--c-surface)] rounded-xl p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-[var(--c-ink)]">
                Dates & Address
              </h3>
              {hasSavedLogistics && (
                <button
                  type="button"
                  onClick={() => setEditingDetails(false)}
                  className="p-1 rounded-lg hover:bg-[#E7E0D3] text-[#57645C] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-[#57645C] mb-1">Check-in</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#57645C] mb-1">Check-out</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#57645C] mb-1">Address</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Street address"
                  className="w-full rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                />
                <FieldLinks text={address} className="mt-1 px-1" />
              </div>
            </div>

            {chosenStay && (
              <div>
                <label className="block text-xs font-medium text-[#57645C] mb-1">
                  Stay Cover Photo URL (optional)
                </label>
                <input
                  type="url"
                  value={coverImageUrl}
                  onChange={(e) => setCoverImageUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                />
                <FieldLinks text={coverImageUrl} className="mt-1 px-1" />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#57645C] mb-1">Notes</label>
              <textarea
                rows={2}
                value={logisticsNotes}
                onChange={(e) => setLogisticsNotes(e.target.value)}
                placeholder="Check-in time, door code, Wi-Fi, parking..."
                className="w-full rounded-xl border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
              />
              <FieldLinks text={logisticsNotes} className="mt-1 px-1" />
            </div>

            <div className="flex justify-end gap-2">
              {hasSavedLogistics && (
                <button
                  type="button"
                  onClick={() => setEditingDetails(false)}
                  className="rounded-xl border border-[#DCD4C6] bg-white hover:bg-[var(--c-bg)] text-sm px-4 py-2 text-[#57645C] cursor-pointer"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={savingDetails}
                className="rounded-xl bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] disabled:opacity-50 text-white text-sm font-medium px-4 py-2 transition-colors cursor-pointer"
              >
                {savingDetails ? 'Saving...' : 'Save Details'}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Crew Section */}
      <section className="border-t border-[var(--c-border)] pt-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-3">
            <h2 className="text-2xl font-semibold text-[var(--c-ink)]">Crew</h2>
            <span className="text-xs text-[#6B7770] tabular-nums">
              <strong className="text-[var(--c-ink)]">{definiteCount}</strong> likely ·{' '}
              <strong className="text-[var(--c-accent)]">{expectedHeadcount.toFixed(1)}</strong> expected
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowAddPerson((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] text-white text-sm font-medium px-3.5 py-2 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add Person
          </button>
        </div>

        {showAddPerson && (
          <form onSubmit={handleAddPerson} className="rounded-xl bg-[var(--c-surface)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#637068]">
                Add Person
              </span>
              <button
                type="button"
                onClick={() => setShowAddPerson(false)}
                className="p-1 rounded-lg hover:bg-[#E5DEC9] text-[#57645C] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#57645C] mb-1">Name *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Alex"
                  className="w-full rounded-lg border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#57645C] mb-1">Contact</label>
                <input
                  type="text"
                  value={newContact}
                  onChange={(e) => setNewContact(e.target.value)}
                  placeholder="Phone / email"
                  className="w-full rounded-lg border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#57645C] mb-1">Venmo</label>
                <div className="flex items-center rounded-lg border border-[#DCD4C6] bg-white px-3 py-2 text-sm">
                  <span className="text-[#85918A] mr-0.5">@</span>
                  <input
                    type="text"
                    value={newVenmo}
                    onChange={(e) => setNewVenmo(e.target.value.replace(/^@+/, ''))}
                    placeholder="handle"
                    className="w-full bg-transparent focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#57645C] mb-1">
                  Dietary restrictions
                </label>
                <input
                  type="text"
                  value={newDietary}
                  onChange={(e) => setNewDietary(e.target.value)}
                  placeholder="Vegetarian, allergies..."
                  className="w-full rounded-lg border border-[#DCD4C6] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--c-accent)]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#57645C] mb-1">
                  Likelihood: <span className="tabular-nums font-semibold">{newLikelihood}%</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={newLikelihood}
                  onChange={(e) => setNewLikelihood(Number(e.target.value))}
                  className="w-full cabin-slider mt-1.5"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddPerson(false)}
                className="rounded-xl border border-[#DCD4C6] bg-white hover:bg-[var(--c-bg)] text-sm px-3.5 py-1.5 text-[#57645C] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={addingPerson}
                className="rounded-xl bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] disabled:opacity-50 text-white text-sm font-medium px-4 py-1.5 cursor-pointer"
              >
                {addingPerson ? 'Adding...' : 'Add Person'}
              </button>
            </div>
          </form>
        )}

        {personError && (
          <div className="rounded-xl border border-[#DFB6A8] bg-[#FDF4F0] px-4 py-2.5 text-xs text-[#8F3A1E]">
            {personError}
          </div>
        )}

        {people.length === 0 ? (
          <div className="text-center py-10 text-sm text-[#6B7770]">
            <UserPlus className="w-7 h-7 mx-auto mb-2 text-[#A3ACA6]" />
            No one added yet.
          </div>
        ) : (
          <div className="divide-y divide-[#E7E1D6]">
            {people.map((person) => (
              <PersonRow
                key={person.id}
                slug={trip.slug}
                person={person}
                onRefresh={onRefresh}
                onError={setPersonError}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function PersonRow({
  slug,
  person,
  onRefresh,
  onError,
}: {
  slug: string;
  person: Person;
  onRefresh: () => Promise<void>;
  onError: (msg: string | null) => void;
}) {
  const [likelihood, setLikelihood] = useState(person.likelihood);
  const [name, setName] = useState(person.name);
  const [contact, setContact] = useState(person.contact);
  const [venmo, setVenmo] = useState(person.venmo);
  const [dietary, setDietary] = useState(person.dietary);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setLikelihood(person.likelihood);
    setName(person.name);
    setContact(person.contact);
    setVenmo(person.venmo);
    setDietary(person.dietary);
  }, [person.likelihood, person.name, person.contact, person.venmo, person.dietary]);

  const handleSliderChange = (val: number) => {
    setLikelihood(val);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(async () => {
      try {
        await api.updatePerson(slug, person.id, { likelihood: val });
        await onRefresh();
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Failed to update likelihood');
      }
    }, 220);
  };

  const handleFieldBlur = async () => {
    if (!name.trim()) setName(person.name);
    if (
      (name.trim() || person.name) === person.name &&
      contact.trim() === person.contact &&
      venmo.trim() === person.venmo &&
      dietary.trim() === person.dietary
    ) {
      return;
    }
    onError(null);
    try {
      await api.updatePerson(slug, person.id, {
        name: name.trim() || person.name,
        contact: contact.trim(),
        venmo: venmo.trim(),
        dietary: dietary.trim(),
      });
      await onRefresh();
    } catch (err) {
      setName(person.name);
      onError(err instanceof ApiError ? err.message : 'Failed to update person');
    }
  };

  const handleDelete = async () => {
    onError(null);
    try {
      await api.deletePerson(slug, person.id);
      await onRefresh();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Could not remove person');
    }
  };

  const badgeTone =
    likelihood >= 80
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : likelihood >= 50
        ? 'bg-amber-50 text-amber-800 border-amber-200'
        : 'bg-[var(--c-surface)] text-[#6B7770] border-[#E0D9CC]';

  return (
    <div className="py-3.5 flex flex-col lg:flex-row lg:items-center gap-3">
      <div className="lg:w-36 shrink-0 min-w-0">
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-1 min-w-0 flex-1">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={handleFieldBlur}
              aria-label="Name"
              className="peer min-w-0 w-full font-medium text-[var(--c-ink)] bg-transparent rounded-md -ml-1.5 px-1.5 py-0.5 hover:bg-[var(--c-surface)] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[var(--c-accent)]"
            />
            <Pencil className="w-3 h-3 shrink-0 text-[#A3ACA6] peer-focus:hidden" />
          </label>
          <button
            type="button"
            onClick={handleDelete}
            className="lg:hidden p-1.5 rounded-lg hover:bg-[#FDF4F0] text-[#9E4B32] cursor-pointer"
            title={`Remove ${person.name}`}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
        <FieldLinks text={name} className="mt-0.5" />
      </div>

      {/* Contact, Venmo, Dietary first */}
      <div className="grid grid-cols-1 sm:grid-cols-3 lg:flex lg:flex-1 lg:items-start gap-2 min-w-0">
        <div className="lg:flex-1 min-w-0">
          <div className="flex items-center gap-1.5 rounded-lg border border-[#E5DEC9] bg-white px-2.5 py-1.5 min-w-0">
            <Phone className="w-3.5 h-3.5 text-[#85918A] shrink-0" />
            <input
              type="text"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              onBlur={handleFieldBlur}
              placeholder="Phone / email"
              className="w-full min-w-0 bg-transparent text-xs text-[var(--c-ink)] focus:outline-none"
            />
          </div>
          <FieldLinks text={contact} className="mt-1 px-1" />
        </div>
        <div className="flex items-center lg:w-32 shrink-0 rounded-lg border border-[#E5DEC9] bg-white px-2.5 py-1.5">
          <span className="text-xs text-[#85918A] mr-0.5">@</span>
          <input
            type="text"
            value={venmo}
            onChange={(e) => setVenmo(e.target.value.replace(/^@+/, ''))}
            onBlur={handleFieldBlur}
            placeholder="venmo"
            className="w-full min-w-0 bg-transparent text-xs text-[var(--c-ink)] focus:outline-none"
          />
        </div>
        <div className="lg:flex-1 min-w-0">
          <div className="flex items-center gap-1.5 rounded-lg border border-[#E5DEC9] bg-white px-2.5 py-1.5 min-w-0">
            <Utensils className="w-3.5 h-3.5 text-[var(--c-highlight)] shrink-0" />
            <input
              type="text"
              value={dietary}
              onChange={(e) => setDietary(e.target.value)}
              onBlur={handleFieldBlur}
              placeholder="Dietary"
              className="w-full min-w-0 bg-transparent text-xs text-[var(--c-ink)] focus:outline-none"
            />
          </div>
          <FieldLinks text={dietary} className="mt-1 px-1" />
        </div>
      </div>

      {/* Compact likelihood slider at the end (after dietary restrictions) */}
      <div className="flex items-center gap-2 lg:w-44 shrink-0">
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={likelihood}
          onChange={(e) => handleSliderChange(Number(e.target.value))}
          aria-label={`${person.name} likelihood`}
          className="w-24 sm:w-28 lg:w-24 cabin-slider cursor-pointer"
        />
        <span
          className={`w-12 shrink-0 text-center text-[11px] font-semibold tabular-nums py-0.5 rounded-full border ${badgeTone}`}
        >
          {likelihood}%
        </span>
        <button
          type="button"
          onClick={handleDelete}
          className="hidden lg:inline-flex p-1.5 rounded-lg hover:bg-[#FDF4F0] text-[#9E4B32] cursor-pointer ml-auto"
          title={`Remove ${person.name}`}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

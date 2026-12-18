import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Car, Check, Copy, Plus, Trash2, Users, X } from 'lucide-react';
import type { CarDirection, CarRider, Carpool, TripState } from '../../shared/types.js';
import { api, ApiError } from '../lib/api';
import { carColorSlots, legRoster } from '../lib/names';
import { FieldLinks } from './LinkifiedText';

interface CarpoolTabProps {
  state: TripState;
  onRefresh: () => Promise<void>;
}

const MAX_SEATS = 16;

const LEGS: Record<
  CarDirection,
  { title: string; subtitle: string; noteLabel: string; notePlaceholder: string; other: CarDirection }
> = {
  there: {
    title: 'There',
    subtitle: 'Getting to the cabin',
    noteLabel: 'Pickup / notes',
    notePlaceholder: 'Pickup spot, time, bags…',
    other: 'back',
  },
  back: {
    title: 'Back',
    subtitle: 'Heading home',
    noteLabel: 'Drop-off / notes',
    notePlaceholder: 'Drop-off spot, time…',
    other: 'there',
  },
};

const inputCls =
  'w-full min-w-0 bg-transparent rounded-md px-2 py-1.5 text-sm placeholder:text-[#A3ACA6] hover:bg-[var(--c-surface)] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[var(--c-accent)]';

/** Soft heading color plus a stronger accent per car slot. */
const CAR_COLORS: ReadonlyArray<{ bg: string; accent: string }> = [
  { bg: '#E3EEF7', accent: '#3F6E96' },
  { bg: '#F6E3E6', accent: '#A34B5E' },
  { bg: '#F4EBD3', accent: '#8E6412' },
  { bg: '#E0EEE3', accent: '#3E7A4C' },
  { bg: '#ECE6F6', accent: '#6B559A' },
  { bg: '#DCEFEC', accent: '#2F7A72' },
  { bg: '#F8E5DA', accent: '#A55A35' },
  { bg: '#E6E9EE', accent: '#4F5B68' },
];

export function CarpoolTab({ state, onRefresh }: CarpoolTabProps) {
  const { trip, people, carpools } = state;
  const crewNames = useMemo(() => people.map((p) => p.name), [people]);
  const colorSlots = useMemo(() => carColorSlots(carpools), [carpools]);
  const comingNames = useMemo(
    () => people.filter((p) => p.likelihood > 0).map((p) => p.name),
    [people],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-2xl font-semibold text-[var(--c-ink)]">Carpooling</h2>
        <span className="text-xs text-[#6B7770]">
          Cars can differ each way. Copy a car across, then tweak it.
        </span>
      </div>

      <datalist id="car-crew-list">
        {people.map((p) => (
          <option key={p.id} value={p.name} />
        ))}
      </datalist>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {(['there', 'back'] as const).map((direction) => (
          <LegSection
            key={direction}
            slug={trip.slug}
            direction={direction}
            cars={carpools.filter((c) => c.direction === direction)}
            otherLegCount={carpools.filter((c) => c.direction !== direction).length}
            colorSlots={colorSlots}
            crewNames={crewNames}
            comingNames={comingNames}
            onRefresh={onRefresh}
          />
        ))}
      </div>
    </div>
  );
}

function LegSection({
  slug,
  direction,
  cars,
  otherLegCount,
  colorSlots,
  crewNames,
  comingNames,
  onRefresh,
}: {
  slug: string;
  direction: CarDirection;
  cars: Carpool[];
  otherLegCount: number;
  colorSlots: Map<string, number>;
  crewNames: string[];
  comingNames: string[];
  onRefresh: () => Promise<void>;
}) {
  const leg = LEGS[direction];
  const other = LEGS[leg.other];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const roster = useMemo(
    () =>
      legRoster(
        cars.map((c) => c.riders.map((r) => r.name)),
        crewNames,
        comingNames,
      ),
    [cars, crewNames, comingNames],
  );

  const run = async (fn: () => Promise<unknown>, failMsg: string) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : failMsg);
    } finally {
      setBusy(false);
    }
  };

  const addCar = () =>
    run(() => api.createCarpool(slug, { direction, seats: 4 }), 'Could not add car');

  const copyAll = () =>
    run(async () => {
      for (const car of cars) {
        await api.createCarpool(slug, {
          direction: leg.other,
          name: car.name,
          riders: car.riders,
          notes: car.notes,
        });
      }
    }, 'Could not copy cars');

  const filled = cars.reduce((n, c) => n + c.riders.filter((r) => r.name.trim()).length, 0);
  const total = cars.reduce((n, c) => n + c.riders.length, 0);

  return (
    <section className="space-y-2 min-w-0" aria-label={`${leg.title} cars`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--c-border)] pb-1.5">
        <div className="flex items-baseline gap-2 min-w-0">
          <h3 className="text-lg font-semibold text-[var(--c-ink)]">{leg.title}</h3>
          <span className="text-xs text-[#6B7770] truncate">
            {leg.subtitle} · {cars.length} {cars.length === 1 ? 'car' : 'cars'}
            {total > 0 && ` · ${filled}/${total} seats`}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {cars.length > 0 && otherLegCount === 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void copyAll()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--c-border)] bg-white hover:bg-[var(--c-surface)] disabled:opacity-50 px-2.5 py-1.5 text-xs text-[#57645C] cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" /> Copy all to {other.title}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void addCar()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--c-accent)] hover:bg-[var(--c-accent-hover)] disabled:opacity-50 text-white text-xs font-medium px-2.5 py-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add car
          </button>
        </div>
      </div>

      {error && <p className="text-xs text-[#8F3A1E]">{error}</p>}

      <RosterStrip roster={roster} anyoneComing={comingNames.length > 0} />

      {cars.length === 0 ? (
        <div className="py-4 text-center text-sm text-[#6B7770]">
          No cars {direction === 'there' ? 'heading up' : 'heading home'} yet.
        </div>
      ) : (
        <LegTable
          slug={slug}
          cars={cars}
          direction={direction}
          colorSlots={colorSlots}
          onRefresh={onRefresh}
        />
      )}
    </section>
  );
}

function RosterStrip({
  roster,
  anyoneComing,
}: {
  roster: ReturnType<typeof legRoster>;
  anyoneComing: boolean;
}) {
  return (
    <div className="space-y-1">
      {roster.notInCar.length > 0 ? (
        <div className="bg-[var(--c-warm)] rounded-lg px-2 py-1 flex flex-wrap items-center gap-1">
          <span className="text-xs font-semibold text-[#8C4529] mr-0.5 inline-flex items-center gap-1">
            <Users className="w-3.5 h-3.5" /> Not in a car yet ({roster.notInCar.length}):
          </span>
          {roster.notInCar.map((n) => (
            <span key={n} className="text-xs px-2 py-px rounded-full bg-white text-[var(--c-ink)]">
              {n}
            </span>
          ))}
        </div>
      ) : (
        anyoneComing && (
          <p className="text-xs text-[var(--c-accent)] inline-flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5" /> Everyone coming is in a car.
          </p>
        )
      )}
      {roster.inSeveralCars.length > 0 && (
        <p className="text-xs text-[#8F3A1E]">
          In more than one car: {roster.inSeveralCars.join(', ')}
        </p>
      )}
      {roster.notOnCrew.length > 0 && (
        <p className="text-xs text-[#6B7770]">
          Not on the crew list (not counted above): {roster.notOnCrew.join(', ')}
        </p>
      )}
    </div>
  );
}

function sameRiders(a: readonly CarRider[], b: readonly CarRider[]): boolean {
  return (
    a.length === b.length &&
    a.every((r, i) => r.name.trim() === b[i]!.name && r.note.trim() === b[i]!.note)
  );
}

/** Editing state and actions for one car. */
function useCarEditor(
  slug: string,
  car: Carpool,
  direction: CarDirection,
  onRefresh: () => Promise<void>,
  containerRef: React.RefObject<HTMLElement | null>,
) {
  const leg = LEGS[direction];
  const other = LEGS[leg.other];
  const [name, setName] = useState(car.name);
  const [riders, setRiders] = useState<CarRider[]>(car.riders);
  const [notes, setNotes] = useState(car.notes);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Take in changes from others, unless someone is typing in this car right now.
  const serverKey = JSON.stringify([car.name, car.riders, car.notes]);
  useEffect(() => {
    if (containerRef.current?.contains(document.activeElement)) return;
    setName(car.name);
    setRiders(car.riders);
    setNotes(car.notes);
  }, [serverKey]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 2500);
    return () => clearTimeout(t);
  }, [flash]);

  const save = async (payload: Parameters<typeof api.updateCarpool>[2]) => {
    setError(null);
    try {
      await api.updateCarpool(slug, car.id, payload);
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save');
    }
  };

  const saveIfChanged = () => {
    const payload: Parameters<typeof api.updateCarpool>[2] = {};
    if (name.trim() !== car.name) payload.name = name.trim();
    if (notes.trim() !== car.notes) payload.notes = notes.trim();
    if (!sameRiders(riders, car.riders)) {
      payload.riders = riders.map((r) => ({ name: r.name.trim(), note: r.note.trim() }));
    }
    if (Object.keys(payload).length > 0) void save(payload);
  };

  const setRider = (i: number, patch: Partial<CarRider>) =>
    setRiders((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const addSeat = () => {
    if (riders.length >= MAX_SEATS) return;
    const next = [...riders, { name: '', note: '' }];
    setRiders(next);
    void save({ riders: next, name: name.trim(), notes: notes.trim() });
  };

  const removeSeat = (i: number) => {
    const next = riders.filter((_, j) => j !== i);
    setRiders(next);
    void save({ riders: next, name: name.trim(), notes: notes.trim() });
  };

  const copyToOther = async () => {
    setError(null);
    try {
      await api.createCarpool(slug, {
        direction: leg.other,
        name: name.trim(),
        riders: riders.map((r) => ({ name: r.name.trim(), note: r.note.trim() })),
        notes: notes.trim(),
      });
      setFlash(`Copied to ${other.title}`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not copy car');
    }
  };

  const deleteCar = async () => {
    await api.deleteCarpool(slug, car.id);
    await onRefresh();
  };

  return {
    leg,
    other,
    name,
    setName,
    riders,
    setRider,
    notes,
    setNotes,
    confirmDelete,
    setConfirmDelete,
    flash,
    error,
    saveIfChanged,
    addSeat,
    removeSeat,
    copyToOther,
    deleteCar,
    filled: riders.filter((r) => r.name.trim()).length,
  };
}

type CarEditor = ReturnType<typeof useCarEditor>;

const tightInput =
  'w-full min-w-0 bg-transparent rounded px-1.5 py-0.5 text-sm placeholder:text-[#B2BBB5] hover:bg-[var(--c-surface)] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[var(--c-accent)]';

function CarActions({ ed, label }: { ed: CarEditor; label: string }) {
  return (
    <span className="inline-flex items-center gap-0.5 shrink-0">
      <button
        type="button"
        onClick={() => void ed.copyToOther()}
        title={`Copy this car to ${ed.other.title}`}
        aria-label={`Copy ${label} to ${ed.other.title}`}
        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[#57645C] hover:bg-[var(--c-surface)] cursor-pointer"
      >
        <Copy className="w-3 h-3" /> {ed.other.title}
      </button>
      {ed.confirmDelete ? (
        <>
          <button
            type="button"
            onClick={() => void ed.deleteCar()}
            className="rounded bg-[#9E4B32] text-white px-1.5 py-0.5 text-[11px] cursor-pointer"
          >
            Delete
          </button>
          <button
            type="button"
            onClick={() => ed.setConfirmDelete(false)}
            aria-label="Keep car"
            className="p-0.5 rounded text-[#57645C] hover:bg-[var(--c-surface)] cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => ed.setConfirmDelete(true)}
          title={`Remove ${label}`}
          aria-label={`Remove ${label}`}
          className="p-1 rounded text-[#9E4B32] hover:bg-[#FDF4F0] cursor-pointer"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      )}
    </span>
  );
}

function SeatName({ ed, i, r }: { ed: CarEditor; i: number; r: CarRider }) {
  return (
    <input
      type="text"
      list="car-crew-list"
      value={r.name}
      maxLength={80}
      onChange={(e) => ed.setRider(i, { name: e.target.value })}
      onBlur={ed.saveIfChanged}
      placeholder={i === 0 ? 'Driver?' : 'Open seat'}
      aria-label={i === 0 ? 'Driver' : `Seat ${i + 1}`}
      className={`${tightInput} ${i === 0 ? 'font-semibold' : ''}`}
    />
  );
}

function SeatNote({ ed, i, r }: { ed: CarEditor; i: number; r: CarRider }) {
  return (
    <div className="min-w-0">
      <input
        type="text"
        value={r.note}
        maxLength={500}
        onChange={(e) => ed.setRider(i, { note: e.target.value })}
        onBlur={ed.saveIfChanged}
        placeholder={i === 0 ? ed.leg.notePlaceholder : ''}
        aria-label={`${i === 0 ? 'Driver' : `Seat ${i + 1}`} ${ed.leg.noteLabel.toLowerCase()}`}
        className={`${tightInput} text-[13px] text-[#57645C]`}
      />
      <FieldLinks text={r.note} className="px-1.5 pb-0.5" />
    </div>
  );
}

function RemoveSeat({ ed, i }: { ed: CarEditor; i: number }) {
  if (i === 0) return <span className="w-5" />;
  return (
    <button
      type="button"
      onClick={() => ed.removeSeat(i)}
      title="Remove this seat"
      aria-label={`Remove seat ${i + 1}`}
      className="w-5 h-5 flex items-center justify-center rounded text-[#B2BBB5] hover:text-[#9E4B32] hover:bg-[#FDF4F0] cursor-pointer"
    >
      <X className="w-3 h-3" />
    </button>
  );
}

/** Every car on a leg in one table; each car is a colored header row plus its seats. */
function LegTable({
  slug,
  cars,
  direction,
  colorSlots,
  onRefresh,
}: {
  slug: string;
  cars: Carpool[];
  direction: CarDirection;
  colorSlots: Map<string, number>;
  onRefresh: () => Promise<void>;
}) {
  const leg = LEGS[direction];
  return (
    <div className="rounded-lg border border-[var(--c-border)] bg-white/60 overflow-hidden">
      <table className="w-full table-fixed border-collapse text-sm">
        <colgroup>
          <col className="w-[38%] sm:w-[32%]" />
          <col />
          <col className="w-6" />
        </colgroup>
        <thead>
          <tr className="text-[10px] uppercase tracking-wider text-[#85918A] text-left">
            <th className="font-medium px-2 py-1">Who</th>
            <th className="font-medium px-2 py-1">{leg.noteLabel}</th>
            <th />
          </tr>
        </thead>
        {cars.map((car, i) => (
          <CarTableGroup
            key={car.id}
            slug={slug}
            car={car}
            index={i}
            direction={direction}
            color={CAR_COLORS[(colorSlots.get(car.id) ?? i) % CAR_COLORS.length]!}
            onRefresh={onRefresh}
          />
        ))}
      </table>
    </div>
  );
}

function CarTableGroup({
  slug,
  car,
  index,
  direction,
  color,
  onRefresh,
}: {
  slug: string;
  car: Carpool;
  index: number;
  direction: CarDirection;
  color: { bg: string; accent: string };
  onRefresh: () => Promise<void>;
}) {
  const ref = useRef<HTMLTableSectionElement>(null);
  const ed = useCarEditor(slug, car, direction, onRefresh, ref);
  const label = ed.name.trim() || `Car ${index + 1}`;

  return (
    <tbody ref={ref} data-testid="car-card" className="border-t-2 border-[var(--c-border)]">
      <tr style={{ backgroundColor: color.bg }}>
        <td
          colSpan={3}
          className="px-1.5 py-0.5 border-l-4"
          style={{ borderLeftColor: color.accent }}
        >
          <div className="flex flex-wrap items-center gap-x-1.5">
            <Car className="w-3.5 h-3.5 shrink-0" style={{ color: color.accent }} />
            <input
              type="text"
              value={ed.name}
              maxLength={80}
              onChange={(e) => ed.setName(e.target.value)}
              onBlur={ed.saveIfChanged}
              placeholder={`Car ${index + 1}`}
              aria-label="Car name"
              className={`${tightInput} font-semibold text-[var(--c-ink)] flex-1 sm:w-36 sm:flex-none`}
            />
            <div className="min-w-0 order-last basis-full pl-6 sm:order-none sm:basis-0 sm:flex-1 sm:pl-0">
              <input
                type="text"
                value={ed.notes}
                maxLength={4000}
                onChange={(e) => ed.setNotes(e.target.value)}
                onBlur={ed.saveIfChanged}
                placeholder="Car notes…"
                aria-label={`${label} notes`}
                title={ed.notes}
                className={`${tightInput} text-xs text-[#57645C]`}
              />
              <FieldLinks text={ed.notes} className="px-1.5 pb-0.5" />
            </div>
            <span className="text-[11px] tabular-nums text-[#85918A] shrink-0">
              {ed.filled}/{ed.riders.length}
            </span>
            <CarActions ed={ed} label={label} />
          </div>
          {(ed.flash || ed.error) && (
            <p className={`text-[11px] px-1.5 ${ed.error ? 'text-[#8F3A1E]' : 'text-[var(--c-accent)]'}`}>
              {ed.error ?? ed.flash}
            </p>
          )}
        </td>
      </tr>
      {ed.riders.map((r, i) => (
        <tr key={i} className="border-t border-[var(--c-border)]/60">
          <td className="px-0.5 py-0 border-l-4" style={{ borderLeftColor: color.bg }}>
            <SeatName ed={ed} i={i} r={r} />
          </td>
          <td className="px-0.5 py-0">
            <SeatNote ed={ed} i={i} r={r} />
          </td>
          <td className="px-0.5 py-0 align-middle">
            <RemoveSeat ed={ed} i={i} />
          </td>
        </tr>
      ))}
      {ed.riders.length < MAX_SEATS && (
        <tr>
          <td colSpan={3} className="px-1 py-0 border-l-4" style={{ borderLeftColor: color.bg }}>
            <button
              type="button"
              onClick={ed.addSeat}
              className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[11px] text-[var(--c-accent)] hover:bg-[var(--c-accent-soft)] cursor-pointer"
            >
              <Plus className="w-3 h-3" /> seat
            </button>
          </td>
        </tr>
      )}
    </tbody>
  );
}

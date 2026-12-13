import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Check, ExternalLink, Plus, Trash2, X } from 'lucide-react';
import type { Flight, FlightInput, TripState } from '../../shared/types.js';
import { api } from '../lib/api';

const primary =
  'inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--c-accent)] text-white px-4 py-2 text-sm font-medium cursor-pointer disabled:opacity-50';
const secondary =
  'inline-flex items-center gap-1.5 rounded-xl border border-[var(--c-border)] px-3 py-2 text-sm cursor-pointer hover:bg-[var(--c-surface)]';
const input =
  'block w-full min-w-0 mt-1 rounded-lg border border-[var(--c-border)] bg-white p-2 text-sm';
const dates = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC',
});
// Preserve airport wall times regardless of the viewer's time zone.
const localTime = (value: string) => dates.format(new Date(value + 'Z'));

export function FlightList({
  flights,
  people,
  actions,
}: Pick<TripState, 'flights' | 'people'> & { actions?: (flight: Flight) => ReactNode }) {
  return (
    <div className="grid gap-5 md:grid-cols-2">
      {(['there', 'back'] as const).map((direction) => {
        const options = flights.filter((f) => f.direction === direction);
        if (!options.length) return null;
        return (
          <section key={direction} className="min-w-0 space-y-3">
            <h3 className="font-semibold text-[var(--c-ink)]">
              {direction === 'there' ? 'There' : 'Back home'}
            </h3>
            {options.map((f) => (
              <article
                key={f.id}
                className={`rounded-2xl bg-white border p-4 space-y-3 text-sm [overflow-wrap:anywhere] ${f.selected ? 'border-[var(--c-accent)]' : 'border-[var(--c-border)]'}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--c-accent)] font-medium">
                  <span>{f.flightNumber || 'Flight option'}</span>
                  <span>{f.fare}</span>
                </div>
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                  <div>
                    <strong className="text-lg">{f.origin}</strong>
                    <div className="text-xs text-[#57645C]">{localTime(f.departure)}</div>
                  </div>
                  <ArrowRight aria-label="to" className="w-4 text-[#85918A]" />
                  <div className="text-right">
                    <strong className="text-lg">{f.destination}</strong>
                    <div className="text-xs text-[#57645C]">
                      {f.arrival ? localTime(f.arrival) : 'Arrival TBD'}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {people
                    .filter((p) => f.passengerIds.includes(p.id))
                    .map((p) => (
                      <span
                        key={p.id}
                        className="rounded-full bg-[var(--c-accent-soft)] px-2.5 py-1 text-xs text-[var(--c-accent)]"
                      >
                        {p.name}
                      </span>
                    ))}
                  {!f.passengerIds.length && (
                    <span className="text-xs text-[#6B7770]">No travelers tagged</span>
                  )}
                </div>
                {f.notes && <p className="whitespace-pre-wrap">{f.notes}</p>}
                {f.url && (
                  <a
                    className="inline-flex items-center gap-1 text-[var(--c-accent)] underline"
                    href={f.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Flight link <ExternalLink size={14} />
                  </a>
                )}
                {actions?.(f)}
              </article>
            ))}
          </section>
        );
      })}
    </div>
  );
}

export function FlightsTab({
  state,
  onRefresh,
}: {
  state: TripState;
  onRefresh: () => Promise<void>;
}) {
  const { trip, flights, people } = state;
  const [editor, setEditor] = useState<Flight | 'new' | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = editor && editor !== 'new' ? editor : null;
  useEffect(() => {
    if (editor) dialog.current?.showModal();
  }, [editor]);
  async function run(action: () => Promise<unknown>) {
    setError('');
    setBusy(true);
    try {
      await action();
      await onRefresh();
      setEditor(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save flight');
    } finally {
      setBusy(false);
    }
  }
  const message = error && (
    <p role="alert" className="text-sm text-red-700">
      {error}
    </p>
  );
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold text-[var(--c-ink)]">Flights</h2>
          <p className="text-sm text-[#57645C]">
            Select as many flights as you need. They’ll appear in Transport. Times are local to each
            airport.
          </p>
        </div>
        <button
          className={primary}
          disabled={busy}
          onClick={() => {
            setError('');
            setEditor('new');
          }}
        >
          <Plus size={16} />
          Add flight
        </button>
      </div>
      {!editor && message}
      {!flights.length && (
        <p className="rounded-2xl border border-dashed border-[var(--c-border)] py-10 px-4 text-center text-sm text-[#57645C]">
          Add one flight per leg to compare routes, times and fares.
        </p>
      )}
      <FlightList
        flights={flights}
        people={people}
        actions={(f) => (
          <fieldset
            disabled={busy}
            className="flex flex-wrap items-center gap-2 border-t border-[var(--c-border)] pt-3"
          >
            <button
              className={f.selected ? primary : secondary}
              aria-pressed={f.selected}
              onClick={() => run(() => api.selectFlight(trip.slug, f.id, !f.selected))}
            >
              {f.selected ? (
                <>
                  <Check size={16} />
                  Selected
                </>
              ) : (
                'Select flight'
              )}
            </button>
            <button
              className={secondary}
              onClick={() => {
                setError('');
                setEditor(f);
              }}
            >
              Edit
            </button>
            <button
              className="ml-auto cursor-pointer p-2 text-[#9c4838]"
              aria-label="Delete flight"
              onClick={() => {
                if (confirm(`Delete ${f.origin} → ${f.destination} on ${localTime(f.departure)}?`))
                  void run(() => api.deleteFlight(trip.slug, f.id));
              }}
            >
              <Trash2 size={16} />
            </button>
          </fieldset>
        )}
      />
      {editor && (
        <dialog
          ref={dialog}
          aria-labelledby="flight-title"
          onCancel={(e) => {
            if (busy) e.preventDefault();
            else setEditor(null);
          }}
          className="m-auto w-[min(32rem,94vw)] max-h-[90dvh] rounded-2xl p-5 backdrop:bg-black/30"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const field = (key: keyof FlightInput) => String(data.get(key) ?? '');
              const flight: FlightInput = {
                direction: field('direction') === 'back' ? 'back' : 'there',
                origin: field('origin'),
                destination: field('destination'),
                flightNumber: field('flightNumber'),
                departure: field('departure'),
                arrival: field('arrival'),
                fare: field('fare'),
                url: field('url'),
                notes: field('notes'),
                passengerIds: data.getAll('passengerIds').map(String),
              };
              void run(() => api.saveFlight(trip.slug, flight, current?.id));
            }}
          >
            <fieldset disabled={busy} className="space-y-4 text-sm min-w-0">
              <div className="flex items-center justify-between">
                <h3 id="flight-title" className="text-xl font-semibold">
                  {current ? 'Edit flight' : 'Add flight'}
                </h3>
                <button
                  type="button"
                  aria-label="Cancel"
                  className="cursor-pointer p-1"
                  onClick={() => setEditor(null)}
                >
                  <X size={20} />
                </button>
              </div>
              <label className="block">
                Direction
                <select name="direction" className={input} defaultValue={current?.direction}>
                  <option value="there">There</option>
                  <option value="back">Back home</option>
                </select>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label>
                  From
                  <input
                    name="origin"
                    className={input}
                    required
                    maxLength={100}
                    placeholder="JFK"
                    defaultValue={current?.origin}
                  />
                </label>
                <label>
                  To
                  <input
                    name="destination"
                    className={input}
                    required
                    maxLength={100}
                    placeholder="SFO"
                    defaultValue={current?.destination}
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="min-w-0">
                  Departure (local)
                  <input
                    name="departure"
                    type="datetime-local"
                    className={input}
                    required
                    defaultValue={current?.departure}
                  />
                </label>
                <label className="min-w-0">
                  Arrival (local, optional)
                  <input
                    name="arrival"
                    type="datetime-local"
                    className={input}
                    defaultValue={current?.arrival}
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label>
                  Airline / flight
                  <input
                    name="flightNumber"
                    className={input}
                    maxLength={80}
                    placeholder="Delta DL 123"
                    defaultValue={current?.flightNumber}
                  />
                </label>
                <label>
                  Fare
                  <input
                    name="fare"
                    className={input}
                    maxLength={50}
                    placeholder="$220 per person"
                    defaultValue={current?.fare}
                  />
                </label>
              </div>
              <fieldset>
                <legend className="mb-2">Who’s flying?</legend>
                <div className="flex flex-wrap gap-2">
                  {!people.length && (
                    <p className="text-xs text-[#57645C]">Add people in Crew to tag them here.</p>
                  )}
                  {people.map((p) => (
                    <label
                      key={p.id}
                      className="flex gap-2 items-center rounded-full bg-[var(--c-surface)] px-3 py-1.5 cursor-pointer [overflow-wrap:anywhere]"
                    >
                      <input
                        type="checkbox"
                        name="passengerIds"
                        className="accent-[var(--c-accent)]"
                        value={p.id}
                        defaultChecked={current?.passengerIds.includes(p.id)}
                      />
                      {p.name}
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="block">
                Flight link
                <input
                  name="url"
                  type="url"
                  maxLength={2000}
                  className={input}
                  placeholder="https://"
                  defaultValue={current?.url}
                />
              </label>
              <label className="block">
                Notes
                <textarea
                  name="notes"
                  className={input}
                  maxLength={2000}
                  defaultValue={current?.notes}
                />
              </label>
              {message}
              <button className={primary + ' w-full'}>Save flight</button>
            </fieldset>
          </form>
        </dialog>
      )}
    </div>
  );
}

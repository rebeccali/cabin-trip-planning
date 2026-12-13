import { useRef, useState } from 'react';
import { ArrowRight, Check, ExternalLink, Plus, Trash2, Sparkles } from 'lucide-react';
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

export function FlightList({ flights, people }: Pick<TripState, 'flights' | 'people'>) {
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
              </article>
            ))}
          </section>
        );
      })}
    </div>
  );
}

type Props = { state: TripState; onRefresh: () => Promise<void> };

export function FlightsTab({ state, onRefresh }: Props) {
  const { trip, flights, people } = state;
  const [editor, setEditor] = useState<Flight | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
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
  function editRow(f?: Flight) {
    return (
      <tr key={f?.id ?? 'new'} className="block lg:table-row">
        <td colSpan={6} className="block lg:table-cell bg-[var(--c-surface)] p-4">
          <FlightEditor
            state={state}
            current={f}
            busy={busy}
            error={error}
            cancel={() => {
              setEditor(null);
              setError('');
            }}
            save={(data) => run(() => api.saveFlight(trip.slug, data, f?.id))}
          />
        </td>
      </tr>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold text-[var(--c-ink)]">Flights</h2>
          <p className="text-sm text-[#57645C]">
            Selected flights appear in Transport. All times are local to each airport.
          </p>
        </div>
        <button
          className={primary}
          disabled={busy || !!editor}
          onClick={() => {
            setError('');
            setEditor('new');
          }}
        >
          <Plus size={16} />
          Add flight
        </button>
      </div>
      {!editor && error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="rounded-2xl overflow-hidden border border-[var(--c-border)] bg-white">
        <table
          aria-label="Flight options"
          className="block lg:table w-full table-fixed text-sm text-left [overflow-wrap:anywhere]"
        >
          <thead className="hidden lg:table-header-group text-xs text-[#57645C] bg-[var(--c-surface)]">
            <tr>
              {['Flight', 'Departure', 'Arrival', 'Fare', 'Travelers', ''].map((title, i) => (
                <th key={title} className={'p-3 ' + (i === 5 ? 'w-56' : i === 3 ? 'w-24' : '')}>
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="block lg:table-row-group divide-y divide-[var(--c-border)]">
            {editor === 'new' && editRow()}
            {!flights.length && !editor && (
              <tr className="block lg:table-row">
                <td
                  colSpan={6}
                  className="block lg:table-cell py-10 px-4 text-center text-[#57645C]"
                >
                  Add one flight per leg to compare routes, times and fares.
                </td>
              </tr>
            )}
            {flights.map((f) =>
              editor !== 'new' && editor?.id === f.id ? (
                editRow(editor)
              ) : (
                <tr
                  key={f.id}
                  className={`grid grid-cols-2 gap-3 p-4 lg:table-row [&>td]:lg:p-3 ${f.selected ? 'bg-[var(--c-accent-soft)]' : ''}`}
                >
                  <td>
                    <div className="text-xs text-[#57645C]">
                      {f.direction === 'there' ? 'There' : 'Back home'}
                    </div>
                    {f.url ? (
                      <a
                        href={f.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[var(--c-accent)] underline"
                      >
                        {f.flightNumber || 'Flight link'}{' '}
                        <ExternalLink className="inline" size={12} />
                      </a>
                    ) : (
                      f.flightNumber || '—'
                    )}
                  </td>
                  <td>
                    <strong>{f.origin}</strong>
                    <div className="text-xs text-[#57645C]">{localTime(f.departure)}</div>
                  </td>
                  <td>
                    <strong>{f.destination}</strong>
                    <div className="text-xs text-[#57645C]">
                      {f.arrival ? localTime(f.arrival) : 'Arrival TBD'}
                    </div>
                  </td>
                  <td className="row-start-1 col-start-2 lg:table-cell font-medium">
                    {f.fare || '—'}
                  </td>
                  <td className="col-span-2">
                    {people
                      .filter((p) => f.passengerIds.includes(p.id))
                      .map((p) => p.name)
                      .join(', ') || 'No travelers tagged'}
                    {f.notes && (
                      <p className="text-xs whitespace-pre-wrap text-[#57645C] mt-1">{f.notes}</p>
                    )}
                  </td>
                  <td className="col-span-2">
                    <fieldset
                      disabled={busy || !!editor}
                      className="flex items-center gap-2 disabled:opacity-50"
                    >
                      <button
                        className={f.selected ? primary : secondary}
                        aria-pressed={f.selected}
                        onClick={() => run(() => api.selectFlight(trip.slug, f.id, !f.selected))}
                      >
                        {f.selected ? (
                          <>
                            <Check size={15} />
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
                        className="ml-auto cursor-pointer p-1 text-[#9c4838]"
                        aria-label="Delete flight"
                        onClick={() => {
                          if (
                            confirm(
                              `Delete ${f.origin} → ${f.destination} on ${localTime(f.departure)}?`,
                            )
                          )
                            void run(() => api.deleteFlight(trip.slug, f.id));
                        }}
                      >
                        <Trash2 size={16} />
                      </button>
                    </fieldset>
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FlightEditor({
  state,
  current,
  busy,
  error,
  cancel,
  save,
}: {
  state: TripState;
  current?: Flight;
  busy: boolean;
  error: string;
  cancel: () => void;
  save: (data: FlightInput) => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  async function autofill() {
    const el = form.current!;
    const data = new FormData(el);
    const url = String(data.get('url')).trim();
    if (!url) {
      setNotice('Paste a public flight link first.');
      return;
    }
    setLoading(true);
    setNotice('');
    try {
      const { extracted } = await api.extractFlight(
        state.trip.slug,
        url,
        data.get('direction') === 'back' ? 'back' : 'there',
      );
      let count = 0;
      for (const [key, value] of Object.entries(extracted)) {
        const field = el.elements.namedItem(key);
        if (field instanceof HTMLInputElement && !field.value && value) {
          field.value = value;
          count++;
        }
      }
      setNotice(
        count
          ? 'Review the filled fields and enter any missing details.'
          : Object.keys(extracted).length
            ? 'No blank fields matched. Clear a field to fill it again.'
            : 'No flight details found. Try a direct flight link or fill in the row manually.',
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Unable to read this link.');
    } finally {
      setLoading(false);
    }
  }
  return (
    <form
      ref={form}
      aria-label={current ? 'Edit flight' : 'New flight'}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const get = (key: string) => String(data.get(key) ?? '');
        const arrivalDate = get('arrivalDate'),
          arrivalTime = get('arrivalTime');
        if (!!arrivalDate !== !!arrivalTime) {
          setNotice('Enter both the arrival date and time, or clear both.');
          return;
        }
        save({
          url: get('url'),
          direction: get('direction') === 'back' ? 'back' : 'there',
          origin: get('origin'),
          destination: get('destination'),
          departure: get('departureDate') + 'T' + get('departureTime'),
          arrival: arrivalDate ? arrivalDate + 'T' + arrivalTime : '',
          flightNumber: get('flightNumber'),
          fare: get('fare'),
          notes: get('notes'),
          passengerIds: data.getAll('passengerIds').map(String),
        });
      }}
    >
      <fieldset
        disabled={busy || loading}
        className="min-w-0 space-y-3 text-xs text-[var(--c-ink)]"
      >
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto] items-end">
          <label className="min-w-0">
            Paste flight link
            <input
              autoFocus={!current}
              type="url"
              name="url"
              placeholder="https://"
              maxLength={2000}
              defaultValue={current?.url}
              className={input}
            />
          </label>
          <label>
            Direction
            <select className={input} name="direction" defaultValue={current?.direction}>
              <option value="there">There</option>
              <option value="back">Back home</option>
            </select>
          </label>
          <button type="button" className={primary} onClick={autofill}>
            <Sparkles size={15} />
            {loading ? 'Reading link…' : 'Autofill from link'}
          </button>
        </div>
        <p className="text-[#57645C]">
          Use a public link for one flight.{' '}
          {state.geminiConfigured ? 'Autofill may send this link to Gemini. ' : ''}For a round trip,
          choose the direction before autofilling.
        </p>
        {notice && (
          <p role="status" className="font-medium text-[var(--c-accent)]">
            {notice}
          </p>
        )}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <label>
            Airline / flight
            <input
              className={input}
              name="flightNumber"
              maxLength={80}
              defaultValue={current?.flightNumber}
              placeholder="DL 123"
            />
          </label>
          <label>
            Fare
            <input
              className={input}
              name="fare"
              maxLength={50}
              defaultValue={current?.fare}
              placeholder="$220"
            />
          </label>
          <label>
            From
            <input
              className={input}
              name="origin"
              required
              maxLength={100}
              defaultValue={current?.origin}
              placeholder="JFK"
            />
          </label>
          <label>
            To
            <input
              className={input}
              name="destination"
              required
              maxLength={100}
              defaultValue={current?.destination}
              placeholder="SFO"
            />
          </label>
          {(['departure', 'arrival'] as const).map((leg) => (
            <div key={leg} className="col-span-2 grid grid-cols-2 gap-3">
              {(['date', 'time'] as const).map((type) => (
                <label key={type} className="min-w-0">
                  {leg === 'departure' ? 'Departure' : 'Arrival'} {type}
                  {leg === 'arrival' ? ' (optional)' : ''}
                  <input
                    className={input}
                    type={type}
                    name={leg + (type === 'date' ? 'Date' : 'Time')}
                    required={leg === 'departure'}
                    defaultValue={current?.[leg].split('T')[type === 'date' ? 0 : 1]}
                  />
                </label>
              ))}
            </div>
          ))}
        </div>
        <fieldset>
          <legend className="mb-2">Who’s flying?</legend>
          <div className="flex flex-wrap gap-2">
            {!state.people.length && <p>Add people in Crew to tag them here.</p>}
            {state.people.map((p) => (
              <label
                key={p.id}
                className="flex items-center gap-2 rounded-full bg-white px-3 py-2 cursor-pointer"
              >
                <input
                  type="checkbox"
                  name="passengerIds"
                  value={p.id}
                  defaultChecked={current?.passengerIds.includes(p.id)}
                />
                {p.name}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block">
          Notes
          <textarea
            className={input}
            name="notes"
            maxLength={2000}
            rows={1}
            defaultValue={current?.notes}
          />
        </label>
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
      </fieldset>
      <div className="flex justify-end gap-2 mt-3">
        <button type="button" disabled={busy} onClick={cancel} className={secondary}>
          Cancel
        </button>
        <button className={primary} disabled={loading || busy}>
          Save flight
        </button>
      </div>
    </form>
  );
}

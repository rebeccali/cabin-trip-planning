import { useRef, useState } from 'react';
import { Check, ExternalLink, Plus, Trash2, Sparkles } from 'lucide-react';
import type { Flight, FlightInput, TripState } from '../../shared/types.js';
import { api } from '../lib/api';
import { safeHref } from '../lib/format';
import { LinkifiedText } from './LinkifiedText';

const primary =
  'inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--c-accent)] text-white px-4 py-2 text-sm font-medium cursor-pointer disabled:opacity-50';
const secondary =
  'inline-flex items-center gap-1.5 rounded-xl border border-[var(--c-border)] px-3 py-2 text-sm cursor-pointer hover:bg-[var(--c-surface)]';
const input =
  'block w-full min-w-0 mt-1 rounded-lg border border-[var(--c-border)] bg-white p-2 text-sm';
// Local calendar days describe the date change, not elapsed travel time.
function parts(value = '') {
  if (value.includes(':') && !value.includes('T')) return { date: '', time: value };
  const [date = '', time = ''] = value.split('T');
  return { date, time };
}
function localTime(value: string) {
  const { date, time } = parts(value);
  const label = date
    ? new Date(date + 'T00:00Z').toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      })
    : 'Date TBD';
  if (!time) return date ? label + ' · Time TBD' : 'TBD';
  const hour = Number(time.slice(0, 2));
  return label + ' · ' + (hour % 12 || 12) + time.slice(2) + (hour < 12 ? ' AM' : ' PM');
}

function Itinerary({ flight: f }: { flight: Flight }) {
  const start = parts(f.departure).date;
  const end = parts(f.arrival).date;
  const days = start && end ? (Date.parse(end) - Date.parse(start)) / 86400000 : 0;
  const stops = f.stops
    .split(/[,→]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const route = [f.origin || 'TBD', ...stops, f.destination || 'TBD'].join(' → ');
  const href = safeHref(f.url);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap justify-between items-baseline gap-x-3">
        <strong className="text-lg text-[var(--c-ink)]">{route}</strong>
        <strong className="text-lg text-[var(--c-accent)]">{f.fare || 'Fare TBD'}</strong>
      </div>
      <div className="flex flex-wrap gap-x-2 gap-y-1 items-center font-medium tabular-nums">
        <span>{localTime(f.departure)}</span>
        <span aria-label="to">→</span>
        <span>{localTime(f.arrival)}</span>
        {days !== 0 && (
          <span className="rounded-md bg-[var(--c-warm)] px-1.5 py-0.5 text-xs text-[var(--c-highlight)]">
            {days > 0 ? '+' : ''}
            {days} {Math.abs(days) === 1 ? 'day' : 'days'}
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#57645C]">
        {f.duration && <strong>{f.duration}</strong>}
        {stops.length > 0 && (
          <span>
            {stops.length} {stops.length === 1 ? 'stop' : 'stops'}
          </span>
        )}
        {f.airlines && <span>{f.airlines}</span>}
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--c-accent)] underline"
          >
            {f.flightNumber || 'Flight link'} <ExternalLink className="inline" size={12} />
          </a>
        ) : (
          f.flightNumber
        )}
      </div>
    </div>
  );
}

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
                <Itinerary flight={f} />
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
                {f.notes && (
                  <p className="whitespace-pre-wrap break-words">
                    <LinkifiedText inline text={f.notes} />
                  </p>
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
        <td colSpan={3} className="block lg:table-cell bg-[var(--c-surface)] p-4">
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
              <th className="p-3">Itinerary & fare</th>
              <th className="p-3 w-1/5">Travelers & notes</th>
              <th className="p-3 w-60">Selection</th>
            </tr>
          </thead>
          <tbody className="block lg:table-row-group divide-y divide-[var(--c-border)]">
            {editor === 'new' && editRow()}
            {!flights.length && !editor && (
              <tr className="block lg:table-row">
                <td
                  colSpan={3}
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
                  <td className="col-span-2">
                    <div className="mb-1 text-xs font-semibold text-[var(--c-accent)]">
                      {f.direction === 'there' ? 'There' : 'Back home'}
                    </div>
                    <Itinerary flight={f} />
                  </td>
                  <td className="col-span-2">
                    {people
                      .filter((p) => f.passengerIds.includes(p.id))
                      .map((p) => p.name)
                      .join(', ') || 'No travelers tagged'}
                    {f.notes && (
                      <p className="text-xs whitespace-pre-wrap break-words text-[#57645C] mt-1">
                        <LinkifiedText inline text={f.notes} />
                      </p>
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
                              `Delete ${f.origin || 'TBD'} → ${f.destination || 'TBD'} on ${localTime(f.departure)}?`,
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
        String(data.get('details') ?? ''),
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
        const local = (leg: string) =>
          [get(leg + 'Date'), get(leg + 'Time')].filter(Boolean).join('T');
        save({
          url: get('url'),
          direction: get('direction') === 'back' ? 'back' : 'there',
          origin: get('origin'),
          destination: get('destination'),
          departure: local('departure'),
          arrival: local('arrival'),
          stops: get('stops'),
          airlines: get('airlines'),
          duration: get('duration'),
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
        <label className="block">
          Paste itinerary text with the link (optional)
          <textarea
            name="details"
            rows={2}
            maxLength={4000}
            className={input}
            placeholder="$838 · 4:25 PM Jan 13 → 5:50 AM Jan 15 · 16 hr 15 min"
          />
        </label>
        <p className="text-[#57645C]">
          Use a public link for one itinerary.{' '}
          {state.geminiConfigured ? 'Autofill may send this link to Gemini. ' : ''}For a round trip,
          choose the direction before autofilling. Save partial details and fill in the rest later.
        </p>
        {notice && (
          <p role="status" className="font-medium text-[var(--c-accent)]">
            {notice}
          </p>
        )}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <label>
            Flight numbers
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
              maxLength={100}
              defaultValue={current?.destination}
              placeholder="SFO"
            />
          </label>
          <label className="col-span-2">
            Airlines
            <input
              className={input}
              name="airlines"
              maxLength={200}
              defaultValue={current?.airlines}
              placeholder="United + Air New Zealand"
            />
          </label>
          <label>
            Stops in order
            <input
              className={input}
              name="stops"
              maxLength={120}
              defaultValue={current?.stops}
              placeholder="LAX, SYD"
            />
          </label>
          <label>
            Total travel time
            <input
              className={input}
              name="duration"
              maxLength={40}
              defaultValue={current?.duration}
              placeholder="16 hr 15 min"
            />
          </label>
          {(['departure', 'arrival'] as const).map((leg) => (
            <div key={leg} className="col-span-2 grid grid-cols-2 gap-3">
              {(['date', 'time'] as const).map((type) => (
                <label key={type} className="min-w-0">
                  {leg === 'departure' ? 'Departure' : 'Arrival'} {type}
                  <input
                    className={input}
                    type={type}
                    name={leg + (type === 'date' ? 'Date' : 'Time')}
                    defaultValue={parts(current?.[leg])[type]}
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

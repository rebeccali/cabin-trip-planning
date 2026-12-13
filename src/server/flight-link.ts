import { googleBooking, googleSegments } from './google-flights.js';
import { z } from 'zod';
import type { FlightInput, FlightSuggestion } from '../shared/types.js';
import type { AppConfig } from './config.js';
import { readFlightPage } from './gemini.js';

const date = z.string().date();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const airport = z.string().trim().min(2).max(100);
const fields = {
  origin: airport,
  destination: airport,
  departureDate: date,
  arrivalDate: date,
  departureTime: time,
  arrivalTime: time,
  flightNumber: z.string().trim().min(1).max(80),
  airlines: z.string().trim().min(1).max(200),
  stops: z.string().trim().min(1).max(120),
  duration: z.string().trim().min(1).max(40),
  fare: z.string().trim().min(1).max(50),
};
function valid(value: unknown): FlightSuggestion {
  if (!value || typeof value !== 'object') return {};
  const result: FlightSuggestion = {};
  for (const key of Object.keys(fields) as (keyof FlightSuggestion)[]) {
    const parsed = fields[key].safeParse(Reflect.get(value, key));
    if (parsed.success) result[key] = parsed.data;
  }
  return result;
}

export function flightLinkFields(url: URL, direction: FlightInput['direction']): FlightSuggestion {
  const query = new URLSearchParams();
  url.searchParams.forEach((v, k) => query.set(k.toLowerCase(), v));
  const get = (...names: string[]) => names.map((n) => query.get(n)).find(Boolean);
  const route = url.pathname.match(
    /\/flights\/([A-Z]{3})-([A-Z]{3})\/(\d{4}-\d\d-\d\d)(?:\/(\d{4}-\d\d-\d\d))?/i,
  );
  const backDate = get('returndate', 'return_date') || route?.[4];
  const reverse = direction === 'back' && !!backDate;
  const from = get('origin', 'from', 'originairportcode') || route?.[1];
  const to = get('destination', 'to', 'destinationairportcode') || route?.[2];
  const [departureDate, departureTime] = (
    get('departure', 'departuredate', 'departdate', 'date', 'departure_date') ||
    route?.[3] ||
    ''
  ).split('T');
  const [arrivalDate, arrivalTime] = (get('arrival', 'arrivaldate', 'arrival_date') || '').split(
    'T',
  );
  if (reverse) return valid({ origin: to, destination: from, departureDate: backDate });
  // Google Flights embeds selected segments in its base64url tfs parameter.
  // Match only explicitly encoded segments, never guess from the list of results.
  if (/(^|\.)google\.com$/.test(url.hostname) && query.has('tfs')) {
    return valid(googleSegments(query.get('tfs')!, direction));
  }
  return valid({
    origin: from,
    destination: to,
    departureDate,
    departureTime: departureTime || get('departuretime'),
    arrivalDate,
    arrivalTime: arrivalTime || get('arrivaltime'),
    flightNumber: get('flightnumber', 'flight_number', 'flight'),
    fare: get('fare'),
    airlines: get('airlines', 'airline'),
    stops: get('via', 'stops'),
    duration: get('duration'),
  });
}

// Marketing carriers for common flight codes when the page has no preview.
const carriers: Record<string, string> = {
  AA: 'American Airlines',
  AC: 'Air Canada',
  AS: 'Alaska Airlines',
  BA: 'British Airways',
  DL: 'Delta',
  FJ: 'Fiji Airways',
  HA: 'Hawaiian Airlines',
  JQ: 'Jetstar',
  NZ: 'Air New Zealand',
  QF: 'Qantas',
  SQ: 'Singapore Airlines',
  UA: 'United',
  WN: 'Southwest',
};

export async function extractFlight(
  config: AppConfig,
  url: URL,
  direction: FlightInput['direction'],
  details = '',
) {
  const booking = await googleBooking(url);
  const embedded = flightLinkFields(booking.url, direction);
  if (embedded.flightNumber && !embedded.airlines) {
    const names = embedded.flightNumber.split(' + ').map((n) => carriers[n.slice(0, 2)]);
    if (names.every(Boolean)) embedded.airlines = [...new Set(names)].join(' + ');
  }
  Object.assign(
    embedded,
    valid({ airlines: booking.airlines }),
    copiedFlightDetails(details, embedded.departureDate),
  );
  if (
    !config.geminiApiKey ||
    (embedded.departureTime && embedded.arrivalTime && embedded.flightNumber && embedded.fare)
  )
    return embedded;
  try {
    const page = valid(await readFlightPage(config, booking.url.href, direction));
    for (const key of ['origin', 'destination', 'departureDate', 'flightNumber'] as const) {
      if (
        page[key] &&
        embedded[key] &&
        page[key]?.replaceAll(' ', '').toUpperCase() !==
          embedded[key]?.replaceAll(' ', '').toUpperCase()
      )
        return embedded;
    }
    return { ...page, ...embedded };
  } catch {
    return embedded;
  }
}

// Copied quotes stay local to the app. Use explicit local dates or the
// displayed +N day offset, never subtract airport-local times for duration.
export function copiedFlightDetails(text: string, departureDate?: string): FlightSuggestion {
  const result: FlightSuggestion = {};
  const fare = text.match(/(?:[A-Z]{2,3}\s*)?\$\s*\d[\d,]*(?:\.\d\d)?/);
  if (fare) result.fare = fare[0].replace(/,$/, '');
  const duration = text.match(
    /\b(\d{1,3})\s*h(?:ours?|rs?)?\s*(?:([0-5]?\d)\s*m(?:in(?:ute)?s?)?)?\b/i,
  );
  if (duration)
    result.duration = duration[1] + ' hr' + (duration[2] ? ' ' + duration[2] + ' min' : '');
  const times = [
    ...text.matchAll(/\b(1[0-2]|0?[1-9]):([0-5]\d)\s*([ap])\.?m\.?(?:\s*\+([1-3]))?/gi),
  ];
  if (times.length === 2) {
    const clock = (m: RegExpMatchArray) =>
      String((Number(m[1]) % 12) + (m[3]!.toLowerCase() === 'p' ? 12 : 0)).padStart(2, '0') +
      ':' +
      m[2];
    result.departureTime = clock(times[0]!);
    result.arrivalTime = clock(times[1]!);
    if (departureDate) {
      const days = [
        ...text.matchAll(
          /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2})\b/gi,
        ),
      ];
      const start = new Date(departureDate + 'T00:00Z');
      const end = new Date(start);
      if (times[1]![4]) end.setUTCDate(end.getUTCDate() + Number(times[1]![4]));
      else if (days.length === 2) {
        const month =
          'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(days[1]![1]!.toLowerCase()) / 3;
        end.setUTCMonth(month, Number(days[1]![2]));
        if (start.getUTCMonth() === 11 && month === 0)
          end.setUTCFullYear(start.getUTCFullYear() + 1);
      } else return valid(result);
      if (Math.abs(end.getTime() - start.getTime()) <= 4 * 86400000)
        result.arrivalDate = end.toISOString().slice(0, 10);
    }
  }
  return valid(result);
}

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
    const bytes = Buffer.from(query.get('tfs')!, 'base64url').toString('latin1');
    const segments = [
      ...bytes.matchAll(
        /\x0a\x03([A-Z]{3})\x12\x0a(\d{4}-\d\d-\d\d)\x1a\x03([A-Z]{3})\x2a\x02([A-Z0-9]{2})\x32[\x01-\x05](\d{1,5})/g,
      ),
    ];
    const segment =
      segments.length === 1
        ? segments[0]
        : segments.length === 2 &&
            segments[0]?.[1] === segments[1]?.[3] &&
            segments[0]?.[3] === segments[1]?.[1]
          ? segments[direction === 'there' ? 0 : 1]
          : null;
    if (segment)
      return valid({
        origin: segment[1],
        departureDate: segment[2],
        destination: segment[3],
        flightNumber: segment[4] + ' ' + segment[5],
      });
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
  });
}

export async function extractFlight(
  config: AppConfig,
  url: URL,
  direction: FlightInput['direction'],
) {
  const embedded = flightLinkFields(url, direction);
  if (
    !config.geminiApiKey ||
    (embedded.departureTime && embedded.arrivalTime && embedded.flightNumber && embedded.fare)
  )
    return embedded;
  try {
    const page = valid(await readFlightPage(config, url.href, direction));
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

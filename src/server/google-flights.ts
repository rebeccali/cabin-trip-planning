import type { FlightSuggestion } from '../shared/types.js';

// Only request the public Google Flights share and booking pages. Validate each
// hop separately and never follow a redirect to a login or third-party site.
export async function googleBooking(link: URL, request = fetch) {
  let url = link;
  const signal = AbortSignal.timeout(6500);
  try {
    for (let i = 0; i < 3; i++) {
      if (
        url.origin !== 'https://www.google.com' ||
        url.username ||
        url.password ||
        !/^\/travel\/flights\/(s\/[a-zA-Z0-9_-]+|booking)\/?$/.test(url.pathname)
      )
        break;
      const response = await request(url.href, {
        redirect: 'manual',
        signal,
        headers: { 'Accept-Language': 'en-US' },
      });
      const location = response.headers.get('location');
      if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) {
        await response.body?.cancel();
        if (response.status < 300 || response.status >= 400 || !location) break;
        const next = new URL(location, url);
        if (next.origin !== url.origin || !next.pathname.startsWith('/travel/flights/')) break;
        url = next;
        continue;
      }
      const reader = response.body?.getReader();
      if (!reader) break;
      let head = '';
      const decoder = new TextDecoder();
      while (head.length < 512000 && !head.includes('</head>')) {
        const { done, value } = await reader.read();
        if (done) break;
        head += decoder.decode(value, { stream: true });
      }
      void reader.cancel().catch(() => {});
      const airlines = head.match(
        /<meta property="og:description" content="Departing [^"]*? with ([^"]+)"/i,
      )?.[1];
      return { url, airlines: airlines?.replaceAll('&amp;', '&').replace(/ and /g, ' + ') };
    }
  } catch {
    /* The redirect can still provide the itinerary. */
  }
  return { url };
}

// Each selected journey in tfs has a date followed by one or more encoded
// segments. Keep connections together even when the next flight is on another day.
export function googleSegments(encoded: string, direction: 'there' | 'back'): FlightSuggestion {
  const bytes = Buffer.from(encoded, 'base64url').toString('latin1');
  const groups = bytes.split(/\x12\x0a\d{4}-\d\d-\d\d(?=\x22)/);
  const legs = groups.length === 1 ? groups : groups.slice(1);
  if (legs.length > 2) return {};
  const leg = legs.length === 2 && direction === 'back' ? legs[1] : legs[0];
  const segments = [
    ...(leg ?? '').matchAll(
      /\x0a\x03([A-Z]{3})\x12\x0a(\d{4}-\d\d-\d\d)\x1a\x03([A-Z]{3})\x2a\x02([A-Z0-9]{2})\x32([\x01-\x05])(\d{1,5})/g,
    ),
  ];
  if (
    !segments.length ||
    segments.some(
      (s, i) => s[5]!.charCodeAt(0) !== s[6]!.length || (i > 0 && s[1] !== segments[i - 1]![3]),
    )
  )
    return {};
  const fields: FlightSuggestion = {
    origin: segments[0]![1],
    departureDate: segments[0]![2],
    destination: segments.at(-1)![3],
    flightNumber: segments.map((s) => s[4] + ' ' + s[6]).join(' + '),
  };
  if (segments.length > 1)
    fields.stops = segments
      .slice(0, -1)
      .map((s) => s[3])
      .join(', ');
  return fields;
}

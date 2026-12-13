import { z } from 'zod';
import type { StayExtractionResult } from '../shared/types.js';

const hosts = [
  'airbnb.com',
  'airbnb.ca',
  'airbnb.co.uk',
  'abnb.me',
  'vrbo.com',
  'homeaway.com',
  'hipcamp.com',
  'booking.com',
];
function listingUrl(raw: string, base?: URL) {
  try {
    const url = new URL(raw, base);
    const host = url.hostname;
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return;
    if (host !== 'vrbo.onelink.me' && !hosts.some((h) => host === h || host.endsWith('.' + h)))
      return;
    // Vrbo share redirects include tracking data and a second, nested URL.
    if (host === 'www.vrbo.com' && /^\/\d+(ha)?\/?$/i.test(url.pathname)) {
      for (const key of [...url.searchParams.keys()]) {
        if (
          ![
            'startDate',
            'endDate',
            'adults',
            'children',
            'pets',
            'unitId',
            'currency',
            'arrival',
            'departure',
          ].includes(key)
        )
          url.searchParams.delete(key);
      }
    }
    return url;
  } catch {
    return;
  }
}

function decode(value: string) {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#(?:39|x27);/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .trim();
}

function dates(url: URL) {
  const q = url.searchParams;
  const from = q.get('startDate') || q.get('check_in') || q.get('arrival');
  const to = q.get('endDate') || q.get('check_out') || q.get('departure');
  if (
    from &&
    to &&
    from < to &&
    z.string().date().safeParse(from).success &&
    z.string().date().safeParse(to).success
  )
    return from + ' – ' + to;
}

function readMetadata(html: string, url: URL): StayExtractionResult {
  const fields = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\s[^>]{1,8192}>/gi)) {
    const attrs = new Map<string, string>();
    for (const [, key, , value] of tag.matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/gs))
      attrs.set(key!.toLowerCase(), decode(value!));
    const key = (
      attrs.get('itemprop') ||
      attrs.get('property') ||
      attrs.get('name')
    )?.toLowerCase();
    const value = attrs.get('content');
    if (key && value && !fields.has(key)) fields.set(key, value);
  }
  const result: StayExtractionResult = {};
  // Airbnb also publishes schema.org lodging metadata.
  for (const [, raw] of html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      const data = JSON.parse(raw!);
      for (const entry of [data].flat().concat(data?.['@graph'] ?? [])) {
        if (
          !/^(VacationRental|Accommodation|Apartment|House|LodgingBusiness|Hotel|Product)$/i.test(
            entry?.['@type'],
          )
        )
          continue;
        // Accept a single explicitly nightly USD offer, never a generic
        // starting price, aggregate lowPrice, or an unrelated currency.
        const offer = entry.offers;
        const rate = offer?.priceSpecification;
        if (
          (rate?.priceCurrency ?? offer?.priceCurrency) === 'USD' &&
          /^(night|per night|nightly)$/i.test(rate?.unitText)
        ) {
          const cents = Math.round(Number(rate.price) * 100);
          if (cents > 0 && cents <= 10_000_000) result.pricePerNightCents = cents;
        }
        const image = Array.isArray(entry.image) ? entry.image[0] : entry.image;
        for (const [key, value] of Object.entries({
          name: entry.name,
          image: image?.url ?? image,
          addresslocality: entry.address?.addressLocality,
          addressregion: entry.address?.addressRegion,
        })) {
          if (typeof value === 'string' && !fields.has(key)) fields.set(key, value);
        }
      }
    } catch {
      /* malformed structured data should not discard the other fields */
    }
  }
  const name = fields.get('name') || fields.get('og:title') || fields.get('twitter:title');
  if (name) result.name = name.slice(0, 200);
  const city = fields.get('addresslocality') || fields.get('og:locality');
  const region = fields.get('addressregion') || fields.get('og:region');
  if (city) result.location = [city, region].filter(Boolean).join(', ').slice(0, 200);
  if (!city && name && url.hostname.includes('airbnb.')) {
    const place = name.match(/^[^·]+? in ([^·|]+?)(?: ·| - |$)/i)?.[1]?.trim();
    if (place) result.location = place.slice(0, 200);
  }
  const image = fields.get('image') || fields.get('og:image') || fields.get('twitter:image');
  if (image && URL.canParse(image, url.href)) {
    const resolved = new URL(image, url);
    if (resolved.protocol === 'https:' && resolved.href.length <= 2000)
      result.imageUrl = resolved.href;
  }
  const description = fields.get('og:description') || fields.get('twitter:description');
  if (description) result.notes = description.slice(0, 1500);
  return result;
}

// Only amounts with an explicit unit are useful. Tracking codes and search
// snippets are not quotes for the requested dates.
export function quotedPrices(text: string): StayExtractionResult {
  const out: StayExtractionResult = {};
  const amount =
    '(?:USD\\s*\\$?|US\\$|(?<![A-Za-z])\\$)\\s*([0-9][0-9,]*(?:\\.\\d{1,2})?)(?![\\d.,])';
  for (const [key, label, max] of [
    ['priceTotalCents', 'total(?: price| cost| for \\d+ nights?)?', 100000000],
    ['pricePerNightCents', '(?:per night|/\\s*night|nightly(?: rate)?|night)', 10000000],
  ] as const) {
    const match =
      text.match(new RegExp(amount + '\\s*' + label + '\\b', 'i')) ||
      text.match(new RegExp('\\b' + label + '\\s*:?\\s*' + amount, 'i'));
    if (match?.[1]) {
      const cents = Math.round(Number(match[1].replaceAll(',', '')) * 100);
      if (cents > 0 && cents <= max) out[key] = cents;
    }
  }
  return out;
}

export async function fetchListing(raw: string, request = fetch): Promise<StayExtractionResult> {
  let current = listingUrl(raw);
  const result: StayExtractionResult = {};
  const signal = AbortSignal.timeout(8000);
  try {
    for (let i = 0; current && i < 5; i++) {
      if (current.href.length <= 2000) result.url = current.href;
      const range = dates(current);
      if (range) result.datesText = range;
      const response = await request(current.href, {
        redirect: 'manual',
        signal,
        headers: { Accept: 'text/html,application/xhtml+xml' },
      });
      if (response.status >= 300 && response.status < 400) {
        const next = response.headers.get('location');
        await response.body?.cancel();
        current = next ? listingUrl(next, current) : undefined;
        continue;
      }
      if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) {
        await response.body?.cancel();
        break;
      }
      const reader = response.body?.getReader();
      if (!reader) break;
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (size < 2 * 1024 * 1024) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.length;
      }
      void reader.cancel().catch(() => {});
      const html = Buffer.concat(chunks).toString('utf8');
      const meta = readMetadata(html, current);
      const visible = html
        .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<[^>]*>/g, ' ');
      return {
        ...result,
        ...meta,
        ...quotedPrices([meta.notes, decode(visible)].join(' ').replace(/\s+/g, ' ')),
      };
    }
  } catch {
    /* Preserve dates from the redirect even if the page is unavailable. */
  }
  return result;
}

export async function fetchListingPreviewImage(url: string) {
  return (await fetchListing(url)).imageUrl ?? '';
}

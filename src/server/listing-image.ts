const ALLOWED_HOST_SUFFIXES = [
  'airbnb.com',
  'airbnb.ca',
  'airbnb.co.uk',
  'abnb.me',
  'vrbo.com',
  'homeaway.com',
  'hipcamp.com',
  'booking.com',
];

function isAllowedListingUrl(rawUrl: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
    host.includes(':')
  ) {
    return null;
  }
  const ok = ALLOWED_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`),
  );
  return ok ? parsed : null;
}

/**
 * Best-effort, SSRF-hardened OpenGraph image extractor for allowlisted
 * vacation rental listing domains (Airbnb, VRBO, Hipcamp, Booking).
 * Never throws; returns '' if blocked, unavailable, or non-allowlisted.
 */
export async function fetchListingPreviewImage(rawUrl: string): Promise<string> {
  let current = isAllowedListingUrl(rawUrl);
  if (!current) return '';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    for (let redirects = 0; redirects < 4; redirects++) {
      const res = await fetch(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; CabinPlanner/1.0)',
          Accept: 'text/html,application/xhtml+xml',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) return '';
        const nextUrl = new URL(loc, current).toString();
        current = isAllowedListingUrl(nextUrl);
        if (!current) return '';
        continue;
      }

      if (!res.ok) return '';
      const contentType = res.headers.get('content-type') ?? '';
      if (!contentType.toLowerCase().includes('text/html')) return '';

      // Read at most 256 KB so huge pages cannot exhaust memory
      const reader = res.body?.getReader();
      if (!reader) return '';
      const chunks: Uint8Array[] = [];
      let total = 0;
      const limit = 256 * 1024;
      while (total < limit) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        chunks.push(value);
        total += value.byteLength;
      }
      void reader.cancel().catch(() => {});

      const html = Buffer.concat(chunks).toString('utf8');
      const imgUrl = extractOgImage(html, current);
      return imgUrl;
    }
    return '';
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

function extractOgImage(html: string, baseUrl: URL): string {
  const patterns = [
    /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i,
    /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image["']/i,
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (!m?.[1]) continue;
    const raw = m[1].replace(/&amp;/g, '&').trim();
    try {
      const resolved = new URL(raw, baseUrl);
      if (resolved.protocol === 'https:') {
        return resolved.toString();
      }
    } catch {
      // ignore invalid URL
    }
  }
  return '';
}

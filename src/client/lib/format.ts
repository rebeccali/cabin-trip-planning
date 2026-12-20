export function formatMoney(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '—';
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents) / 100;
  return `${sign}$${abs.toLocaleString('en-US', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatMoneyExact(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents) / 100;
  return `${sign}$${abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function parseDollarsToCents(input: string): number | null {
  const cleaned = input.replace(/[$,\s]/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100);
}

export function safeHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if ((u.protocol === 'http:' || u.protocol === 'https:') && !u.username && !u.password) {
      return u.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function venmoPayUrl(handle: string, amountCents: number, note: string): string | null {
  const clean = handle.replace(/^@+/, '').trim();
  if (!clean || !/^[a-zA-Z0-9._-]{1,50}$/.test(clean)) return null;
  const amount = (amountCents / 100).toFixed(2);
  const url = new URL(`https://venmo.com/${encodeURIComponent(clean)}`);
  url.searchParams.set('txn', 'pay');
  url.searchParams.set('amount', amount);
  url.searchParams.set('note', note);
  return url.toString();
}

export function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function googleMapsUrl(address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

export function getListingProviderLabel(rawUrl: string | null | undefined): string {
  if (!rawUrl) return 'View Listing';
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (host.includes('airbnb') || host === 'abnb.me') return 'Airbnb Listing';
    if (host.includes('vrbo') || host.includes('homeaway')) return 'VRBO Listing';
    if (host.includes('hipcamp')) return 'Hipcamp Listing';
    if (host.includes('booking.com')) return 'Booking.com Listing';
    return 'View Listing';
  } catch {
    return 'View Listing';
  }
}

export function formatDateRange(start: string, end: string): string {
  if (!start && !end) return 'Dates TBD';
  const fmt = (iso: string) => {
    const d = new Date(`${iso}T12:00:00`);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };
  if (start && end) return `${fmt(start)} – ${fmt(end)}`;
  return fmt(start || end);
}

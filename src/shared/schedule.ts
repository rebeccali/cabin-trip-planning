function parseIsoDate(iso: string): Date | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Every day of the trip, start and end included (capped at 31 days). */
export function tripDays(startDate: string, endDate: string): string[] {
  const start = parseIsoDate(startDate);
  if (!start) return [];
  const end = parseIsoDate(endDate);
  const days: string[] = [];
  const cur = new Date(start.getTime());
  do {
    days.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  } while (end && cur <= end && days.length < 31);
  return days;
}

/**
 * Minutes after midnight for loose times like "9am", "9:30", "2:15 pm", "14:00" or
 * "noon". Anything else ("after lunch", "") returns null and sorts after timed items.
 */
export function timeSortKey(time: string): number | null {
  const t = time.trim().toLowerCase();
  if (!t) return null;
  if (t.startsWith('noon')) return 12 * 60;
  if (t.startsWith('midnight')) return 0;
  const m = t.match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?|a|p)?\b/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (h > 23 || min > 59) return null;
  const mer = m[3]?.[0];
  if (mer === 'p' && h < 12) h += 12;
  if (mer === 'a' && h === 12) h = 0;
  return h * 60 + min;
}

/** Timed items in time order first, then untimed ones in the order they were added. */
export function sortScheduleItems<T extends { time: string; createdAt: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const ka = timeSortKey(a.time);
    const kb = timeSortKey(b.time);
    if (ka !== null && kb !== null && ka !== kb) return ka - kb;
    if (ka !== null && kb === null) return -1;
    if (ka === null && kb !== null) return 1;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

/**
 * Splits one typed line into an optional leading time and the rest:
 * "9am pancakes" -> { time: "9am", text: "pancakes" }. Only clear times count
 * (am/pm, a colon, noon, midnight), so "3 hikes" stays as plain text.
 */
export function parseScheduleEntry(line: string): { time: string; text: string } {
  const s = line.trim();
  const m = s.match(
    /^((?:\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)|\d{1,2}:\d{2}|noon|midnight))(?![\p{L}\p{N}])[\s,:-]*(.*)$/iu,
  );
  if (!m || !m[2]!.trim()) return { time: '', text: s };
  return { time: m[1]!.trim(), text: m[2]!.trim() };
}

/** The line shown when editing an entry: "9am Pancakes". */
export function formatScheduleEntry(item: { time: string; text: string }): string {
  return item.time ? `${item.time} ${item.text}` : item.text;
}

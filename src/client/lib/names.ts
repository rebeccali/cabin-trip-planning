function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export type NamePart = { kind: 'text'; text: string } | { kind: 'name'; text: string; name: string };

/**
 * Splits text around whole-word mentions of crew names (case-insensitive, accent-safe),
 * so they can be shown as name chips. Longer names win over shorter ones ("Al" vs "Alice").
 */
export function splitByNames(text: string, crew: string[]): NamePart[] {
  const names = [...new Set(crew.map((n) => n.trim()).filter(Boolean))].sort(
    (a, b) => b.length - a.length,
  );
  if (names.length === 0 || !text) return [{ kind: 'text', text }];

  const re = new RegExp(
    `(?<![\\p{L}\\p{N}])(${names.map(escapeRegExp).join('|')})(?![\\p{L}\\p{N}])`,
    'giu',
  );
  const parts: NamePart[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const start = m.index ?? 0;
    if (start > last) parts.push({ kind: 'text', text: text.slice(last, start) });
    const name = names.find((n) => n.toLowerCase() === m[0].toLowerCase()) ?? m[0];
    parts.push({ kind: 'name', text: m[0], name });
    last = start + m[0].length;
  }
  if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) });
  return parts;
}

export type PackingLine = { kind: 'heading'; text: string } | { kind: 'item'; text: string };

/** One item per line; "# Heading" (any number of #) starts a subheading. Bullets are optional. */
export function parsePackingList(text: string): PackingLine[] {
  const lines: PackingLine[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const heading = line.match(/^#+\s*(.*)$/);
    if (heading) {
      if (heading[1]) lines.push({ kind: 'heading', text: heading[1] });
      continue;
    }
    const item = line.replace(/^(?:[-*•]|\[[ xX]?\])\s+/, '').trim();
    if (item) lines.push({ kind: 'item', text: item });
  }
  return lines;
}

export interface LegRoster {
  /** Crew who are coming but aren't in any car on this leg. */
  notInCar: string[];
  /** Crew who appear in more than one car on this leg. */
  inSeveralCars: string[];
  /** Typed names that don't match anyone on the crew list. */
  notOnCrew: string[];
}

/**
 * Works out who is and isn't in a car on one leg. Seat names are free text, so a
 * crew member counts as seated when their full name appears as a whole word in a
 * seat ("bob", "Bob + dog", "Sam & Bob"), or their first name does when no one
 * else on the crew shares it ("Alice" for "Alice Chen").
 */
export function legRoster(
  carSeatNames: readonly (readonly string[])[],
  crew: readonly string[],
  coming: readonly string[] = crew,
): LegRoster {
  const fullNames = [...new Set(crew.map((n) => n.trim()).filter(Boolean))];
  const aliasTo = new Map<string, string>();
  for (const n of fullNames) aliasTo.set(n.toLowerCase(), n);
  const firstCounts = new Map<string, number>();
  for (const n of fullNames) {
    const first = n.split(/\s+/)[0]!.toLowerCase();
    firstCounts.set(first, (firstCounts.get(first) ?? 0) + 1);
  }
  for (const n of fullNames) {
    const first = n.split(/\s+/)[0]!;
    const key = first.toLowerCase();
    if (first !== n && firstCounts.get(key) === 1 && !aliasTo.has(key)) aliasTo.set(key, n);
  }
  const aliases = [...aliasTo.keys()];

  const carsPerPerson = new Map<string, number>();
  const notOnCrew: string[] = [];
  for (const seats of carSeatNames) {
    const inThisCar = new Set<string>();
    for (const raw of seats) {
      const text = raw.trim();
      if (!text) continue;
      const found = splitByNames(text, aliases).filter((p) => p.kind === 'name');
      if (found.length === 0) {
        if (!notOnCrew.some((x) => x.toLowerCase() === text.toLowerCase())) notOnCrew.push(text);
        continue;
      }
      for (const p of found) inThisCar.add(aliasTo.get(p.text.toLowerCase())!);
    }
    for (const person of inThisCar) carsPerPerson.set(person, (carsPerPerson.get(person) ?? 0) + 1);
  }

  const comingSet = new Set(coming.map((n) => n.trim().toLowerCase()));
  return {
    notInCar: fullNames.filter((n) => comingSet.has(n.toLowerCase()) && !carsPerPerson.has(n)),
    inSeveralCars: fullNames.filter((n) => (carsPerPerson.get(n) ?? 0) > 1),
    notOnCrew,
  };
}

/**
 * Gives each car a color slot so the same car looks the same on There and Back.
 * A car is "the same" when its name matches, or, when it has no name, when its
 * driver matches. Cars without either, and repeats on one leg, get their own slot.
 */
export function carColorSlots(
  cars: readonly { id: string; direction: string; name: string; riders: readonly { name: string }[] }[],
): Map<string, number> {
  const slots = new Map<string, number>();
  const byKey = new Map<string, number>();
  let next = 0;
  for (const leg of ['there', 'back']) {
    const usedOnLeg = new Set<number>();
    for (const car of cars.filter((c) => c.direction === leg)) {
      const name = car.name.trim().toLowerCase().replace(/\s+/g, ' ');
      const driver = (car.riders[0]?.name ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
      const key = name ? `name:${name}` : driver ? `driver:${driver}` : '';
      let slot = key ? byKey.get(key) : undefined;
      if (slot === undefined || usedOnLeg.has(slot)) {
        slot = next++;
        if (key && !byKey.has(key)) byKey.set(key, slot);
      }
      usedOnLeg.add(slot);
      slots.set(car.id, slot);
    }
  }
  return slots;
}

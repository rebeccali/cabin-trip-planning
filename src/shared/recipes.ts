import type { Recipe, RecipeIngredient } from './types.js';

export interface ParsedIngredient {
  name: string;
  quantity: number | null;
  unit: string;
}

export interface AggregatedGroceryItem {
  key: string;
  displayName: string;
  quantities: Array<{ amount: number | null; unit: string }>;
  allChecked: boolean;
  ingredientIds: string[];
  sources: Array<{ recipeId: string; recipeName: string }>;
}

const UNICODE_FRACTIONS: Record<string, string> = {
  '¼': ' 1/4',
  '½': ' 1/2',
  '¾': ' 3/4',
  '⅓': ' 1/3',
  '⅔': ' 2/3',
  '⅛': ' 1/8',
  '⅜': ' 3/8',
  '⅝': ' 5/8',
  '⅞': ' 7/8',
};

const UNIT_ALIASES: Record<string, string> = {
  cup: 'cup',
  cups: 'cup',
  c: 'cup',
  tbsp: 'tbsp',
  tbs: 'tbsp',
  tablespoon: 'tbsp',
  tablespoons: 'tbsp',
  tsp: 'tsp',
  teaspoon: 'tsp',
  teaspoons: 'tsp',
  oz: 'oz',
  ounce: 'oz',
  ounces: 'oz',
  lb: 'lb',
  lbs: 'lb',
  pound: 'lb',
  pounds: 'lb',
  g: 'g',
  gram: 'g',
  grams: 'g',
  kg: 'kg',
  kilogram: 'kg',
  kilograms: 'kg',
  ml: 'ml',
  milliliter: 'ml',
  milliliters: 'ml',
  l: 'l',
  liter: 'l',
  liters: 'l',
  clove: 'clove',
  cloves: 'clove',
  can: 'can',
  cans: 'can',
  bunch: 'bunch',
  bunches: 'bunch',
  head: 'head',
  heads: 'head',
  stalk: 'stalk',
  stalks: 'stalk',
  slice: 'slice',
  slices: 'slice',
  sprig: 'sprig',
  sprigs: 'sprig',
  pinch: 'pinch',
  pinches: 'pinch',
  stick: 'stick',
  sticks: 'stick',
  bag: 'bag',
  bags: 'bag',
  box: 'box',
  boxes: 'box',
  bottle: 'bottle',
  bottles: 'bottle',
  jar: 'jar',
  jars: 'jar',
  pkg: 'pkg',
  pack: 'pkg',
  package: 'pkg',
  packages: 'pkg',
  pint: 'pint',
  pints: 'pint',
  quart: 'quart',
  quarts: 'quart',
};

const IRREGULAR_SINGULARS: Record<string, string> = {
  potatoes: 'potato',
  tomatoes: 'tomato',
  mangoes: 'mango',
  mangos: 'mango',
  avocados: 'avocado',
  jalapenos: 'jalapeno',
  jalapeños: 'jalapeño',
  chilies: 'chili',
  chillies: 'chili',
  chiles: 'chile',
  berries: 'berry',
  strawberries: 'strawberry',
  blueberries: 'blueberry',
  raspberries: 'raspberry',
  blackberries: 'blackberry',
  cranberries: 'cranberry',
  cherries: 'cherry',
  anchovies: 'anchovy',
  leaves: 'leaf',
  loaves: 'loaf',
  halves: 'half',
  radishes: 'radish',
  peaches: 'peach',
  bunches: 'bunch',
  cloves: 'clove',
  olives: 'olive',
  chives: 'chive',
  scallions: 'scallion',
  shallots: 'shallot',
  mushrooms: 'mushroom',
  onions: 'onion',
  carrots: 'carrot',
  lemons: 'lemon',
  limes: 'lime',
  oranges: 'orange',
  apples: 'apple',
  bananas: 'banana',
  pears: 'pear',
  peppers: 'pepper',
  cucumbers: 'cucumber',
  zucchinis: 'zucchini',
  eggs: 'egg',
  tortillas: 'tortilla',
  buns: 'bun',
  rolls: 'roll',
  bagels: 'bagel',
  croissants: 'croissant',
  sausages: 'sausage',
  steaks: 'steak',
  breasts: 'breast',
  thighs: 'thigh',
  fillets: 'fillet',
};

const KEEP_PLURAL_OR_S = new Set([
  'hummus',
  'couscous',
  'asparagus',
  'citrus',
  'molasses',
  'swiss',
  'bass',
  'oats',
  'grits',
  'greens',
  'chips',
  'noodles',
  'beans',
  'peas',
  'lentils',
  'capers',
  'sprinkles',
  'flakes',
  'breadcrumbs',
  'crumbs',
  'crackers',
  'pretzels',
  'raisins',
  'dates',
  'nuts',
  'walnuts',
  'almonds',
  'pecans',
  'peanuts',
  'cashews',
  'pistachios',
  'seeds',
  'herbs',
  'spices',
  'nibs',
  'olives',
  'pickles',
  'fries',
  'tots',
  'marshmallows',
  'marshmallows',
  'cheetos',
  'doritos',
  'oreos',
  'smores',
]);

/**
 * Singularizes the final word of an ingredient name (e.g. "yukon gold potatoes" -> "yukon gold potato")
 * while preserving culinary words that naturally end in "s" (hummus, asparagus, oats, chips, etc.).
 */
export function singularizeIngredient(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';
  const words = trimmed.split(' ');
  const last = words[words.length - 1]!;
  const lower = last.toLowerCase();

  let singularLower = lower;
  if (IRREGULAR_SINGULARS[lower]) {
    singularLower = IRREGULAR_SINGULARS[lower]!;
  } else if (KEEP_PLURAL_OR_S.has(lower) || lower.length <= 3) {
    return trimmed;
  } else if (lower.endsWith('ies') && lower.length > 4) {
    singularLower = `${lower.slice(0, -3)}y`;
  } else if (/(?:ch|sh|x|z)es$/.test(lower)) {
    singularLower = lower.slice(0, -2);
  } else if (lower.endsWith('oes') && lower.length > 4) {
    singularLower = lower.slice(0, -2);
  } else if (lower.endsWith('s') && !lower.endsWith('ss') && !lower.endsWith('us') && !lower.endsWith('is')) {
    singularLower = lower.slice(0, -1);
  }

  if (singularLower === lower) return trimmed;
  // Preserve leading capitalization if present
  const replacement =
    last[0] && last[0] === last[0].toUpperCase() && last[0] !== last[0].toLowerCase()
      ? singularLower.charAt(0).toUpperCase() + singularLower.slice(1)
      : singularLower;
  words[words.length - 1] = replacement;
  return words.join(' ');
}

/**
 * Parses a pasted multi-line recipe ingredient list into structured { quantity, unit, name }.
 * Handles bullets, mixed numbers ("1 1/2"), fractions ("3/4"), unicode fractions ("½"),
 * decimals ("2.5"), common cooking units, and plural -> singular normalization.
 */
export function parseIngredientLines(rawText: string): ParsedIngredient[] {
  const results: ParsedIngredient[] = [];
  for (const rawLine of rawText.split(/\r?\n/)) {
    let line = rawLine.trim().replace(/^[-*•□☐✓]+\s*/, '').trim();
    if (!line) continue;

    // Expand unicode fractions
    for (const [glyph, replacement] of Object.entries(UNICODE_FRACTIONS)) {
      line = line.replaceAll(glyph, replacement);
    }
    line = line.replace(/\s+/g, ' ').trim();

    let quantity: number | null = null;
    let rest = line;

    const mixedMatch = rest.match(/^(\d+)\s+(\d+)\/(\d+)\b(.*)$/);
    const fracMatch = !mixedMatch ? rest.match(/^(\d+)\/(\d+)\b(.*)$/) : null;
    const numMatch = !mixedMatch && !fracMatch ? rest.match(/^(\d+(?:\.\d+)?)\b(.*)$/) : null;

    if (mixedMatch) {
      const whole = Number(mixedMatch[1]);
      const num = Number(mixedMatch[2]);
      const den = Number(mixedMatch[3]);
      if (den > 0) quantity = whole + num / den;
      rest = mixedMatch[4]!.trim();
    } else if (fracMatch) {
      const num = Number(fracMatch[1]);
      const den = Number(fracMatch[2]);
      if (den > 0) quantity = num / den;
      rest = fracMatch[3]!.trim();
    } else if (numMatch) {
      quantity = Number(numMatch[1]);
      rest = numMatch[2]!.trim();
    }

    let unit = '';
    if (quantity !== null && rest) {
      const unitMatch = rest.match(/^([a-zA-Z]+)\.?\s+(.*)$/);
      if (unitMatch) {
        const candidate = unitMatch[1]!.toLowerCase();
        const canonical = UNIT_ALIASES[candidate];
        if (canonical) {
          unit = canonical;
          rest = unitMatch[2]!.replace(/^of\s+/i, '').trim();
        }
      }
    }

    const name = singularizeIngredient((rest || line).trim());
    if (!name) continue;
    results.push({ name, quantity, unit });
  }
  return results;
}

export function normalizeUnit(unit: string): string {
  const lower = unit.trim().toLowerCase().replace(/\.$/, '');
  return UNIT_ALIASES[lower] ?? lower;
}

export function normalizeIngredientName(name: string): string {
  return singularizeIngredient(name).toLowerCase();
}

export function formatQuantity(q: number | null): string {
  if (q === null || !Number.isFinite(q)) return '';
  const rounded = Math.round(q * 100) / 100;
  const whole = Math.floor(rounded);
  const frac = rounded - whole;

  const common: Array<[number, string]> = [
    [0.25, '¼'],
    [0.33, '⅓'],
    [0.5, '½'],
    [0.67, '⅔'],
    [0.75, '¾'],
  ];
  for (const [val, glyph] of common) {
    if (Math.abs(frac - val) < 0.03) {
      return whole > 0 ? `${whole} ${glyph}` : glyph;
    }
  }
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

/**
 * Aggregates all ingredients across all recipes (applying each recipe's scale multiplier),
 * summing quantities with matching canonical units and keeping source recipe links.
 */
export function aggregateGroceries(recipes: readonly Recipe[]): AggregatedGroceryItem[] {
  interface Bucket {
    key: string;
    displayName: string;
    byUnit: Map<string, number | null>;
    ingredientIds: string[];
    checkedCount: number;
    sources: Map<string, string>;
  }

  const buckets = new Map<string, Bucket>();

  for (const recipe of recipes) {
    const scale = Number.isFinite(recipe.scale) && recipe.scale > 0 ? recipe.scale : 1;
    for (const ing of recipe.ingredients) {
      const key = normalizeIngredientName(ing.name);
      if (!key) continue;

      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          key,
          displayName: ing.name.trim(),
          byUnit: new Map(),
          ingredientIds: [],
          checkedCount: 0,
          sources: new Map(),
        };
        buckets.set(key, bucket);
      }

      bucket.ingredientIds.push(ing.id);
      if (ing.checked) bucket.checkedCount += 1;
      bucket.sources.set(recipe.id, recipe.name);

      const unitKey = normalizeUnit(ing.unit);
      if (ing.quantity !== null && Number.isFinite(ing.quantity)) {
        const scaled = ing.quantity * scale;
        const prev = bucket.byUnit.get(unitKey);
        bucket.byUnit.set(unitKey, (prev ?? 0) + scaled);
      } else if (!bucket.byUnit.has(unitKey)) {
        bucket.byUnit.set(unitKey, null);
      }
    }
  }

  const items: AggregatedGroceryItem[] = [];
  for (const b of buckets.values()) {
    const quantities: Array<{ amount: number | null; unit: string }> = [];
    for (const [unit, amount] of b.byUnit.entries()) {
      // Skip null entry if another entry has a numeric amount
      if (amount === null && b.byUnit.size > 1) continue;
      quantities.push({ amount, unit });
    }
    items.push({
      key: b.key,
      displayName: b.displayName,
      quantities,
      allChecked: b.ingredientIds.length > 0 && b.checkedCount === b.ingredientIds.length,
      ingredientIds: b.ingredientIds,
      sources: Array.from(b.sources.entries()).map(([recipeId, recipeName]) => ({
        recipeId,
        recipeName,
      })),
    });
  }

  return items.sort((a, b) => {
    if (a.allChecked !== b.allChecked) return a.allChecked ? 1 : -1;
    return a.displayName.localeCompare(b.displayName);
  });
}

/**
 * Generates an array of ISO date strings (YYYY-MM-DD) for dinner nights
 * between startDate (inclusive) and endDate (exclusive, since check-out day has no dinner).
 * If startDate === endDate, returns [startDate].
 */
export function getTripDinnerDates(startDate: string, endDate: string): string[] {
  if (!startDate) return [];
  const start = parseIsoDate(startDate);
  if (!start) return [];

  const end = endDate ? parseIsoDate(endDate) : null;
  if (!end || end <= start) {
    return [formatIsoDate(start)];
  }

  const dates: string[] = [];
  const cur = new Date(start.getTime());
  // Cap at 31 days to avoid runaway loops on bogus dates
  while (cur < end && dates.length < 31) {
    dates.push(formatIsoDate(cur));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return dates;
}

/**
 * Generates all trip dates from startDate through endDate inclusive (for adding breakfasts/lunches on checkout day).
 */
export function getAllTripDates(startDate: string, endDate: string): string[] {
  if (!startDate) return [];
  const start = parseIsoDate(startDate);
  if (!start) return [];
  const end = endDate ? parseIsoDate(endDate) : start;
  if (!end || end < start) return [formatIsoDate(start)];

  const dates: string[] = [];
  const cur = new Date(start.getTime());
  while (cur <= end && dates.length < 32) {
    dates.push(formatIsoDate(cur));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return dates;
}

export function formatShortMealDate(iso: string): string {
  const d = parseIsoDate(iso);
  if (!d) return iso;
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function parseIsoDate(iso: string): Date | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatIsoDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function countCheckedGroceries(ingredients: readonly RecipeIngredient[]): number {
  return ingredients.filter((i) => i.checked).length;
}

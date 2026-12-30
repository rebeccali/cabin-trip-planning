import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Hono, type Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import { formatShortMealDate, getTripDinnerDates } from '../../shared/recipes.js';
import { isThemeId } from '../../shared/themes.js';
import {
  activityCreateSchema,
  activityPatchSchema,
  carpoolCreateSchema,
  scheduleCreateSchema,
  schedulePatchSchema,
  carpoolPatchSchema,
  dietaryCreateSchema,
  expenseCreateSchema,
  ingredientPatchSchema,
  mealCreateSchema,
  mealPatchSchema,
  paymentCreateSchema,
  personCreateSchema,
  personPatchSchema,
  recipeCreateSchema,
  recipeIngredientInputSchema,
  recipePatchSchema,
  settlementCheckSchema,
  settlementHubSchema,
  flightDirection,
  flightSchema,
  flightSelectionSchema,
  safeUrlSchema,
  stayExtractRequestSchema,
  stayInputSchema,
  stayPatchSchema,
  unlockTripSchema,
  updateTripDetailsSchema,
} from '../../shared/schemas.js';
import { splitWeight } from '../../shared/settlement.js';
import type {
  Activity,
  BedsTable,
  ScheduleItem,
  CarRider,
  Carpool,
  DietaryRestriction,
  Expense,
  ExpenseSplit,
  Meal,
  Person,
  Recipe,
  RecipeIngredient,
  SettlementCheck,
  Flight,
  Stay,
  TripDetails,
  TripGateResponse,
  TripState,
  TriStateBool,
} from '../../shared/types.js';
import type { CfAccessVerifier } from '../cf-access.js';
import type { AppConfig } from '../config.js';
import { verifyPassword } from '../crypto.js';
import { withTransaction } from '../db.js';
import type { TripEventBus } from '../events.js';
import { fetchListingPreviewImage } from '../listing-image.js';
import { extractListing } from '../stay-link.js';
import { extractFlight } from '../flight-link.js';
import { grantTripAccess, hasTripAccess } from '../middleware/auth.js';
import { getClientIp } from '../middleware/security.js';
import { RateLimiter } from '../rate-limit.js';

export interface TripRow {
  id: string;
  slug: string;
  title: string;
  password_hash: string;
  password_version: number;
  origin_city: string;
  chosen_stay_id: string | null;
  start_date: string;
  end_date: string;
  address: string;
  logistics_notes: string;
  packing_shared: string;
  packing_individual: string;
  settlement_mode: string;
  settlement_hub_person_id: string | null;
  theme: string;
  flights_enabled: number;
  flights_finalized: number;
  beds_enabled: number;
  beds_json: string;
  updated_at: string;
}

interface StayRow {
  id: string;
  trip_id: string;
  name: string;
  url: string;
  image_url: string;
  price_total_cents: number | null;
  price_per_night_cents: number | null;
  dates_text: string;
  location: string;
  distance_from_origin: string;
  distance_minutes: number | null;
  beds: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  max_guests: number | null;
  has_hot_tub: number | null;
  has_sauna: number | null;
  notes: string;
  ai_summary: string;
  created_at: string;
  updated_at: string;
}

interface PersonRow {
  id: string;
  trip_id: string;
  name: string;
  likelihood: number;
  contact: string;
  venmo: string;
  dietary: string;
  created_at: string;
  updated_at: string;
}

interface CarpoolRow {
  id: string;
  trip_id: string;
  direction: string;
  name: string;
  riders_json: string | null;
  notes: string;
  created_at: string;
}

interface ActivityRow {
  id: string;
  trip_id: string;
  text: string;
  url: string;
  added_by: string;
  notes: string;
  done: number;
  sort_order: number;
  created_at: string;
}

interface DietaryRow {
  id: string;
  trip_id: string;
  person_name: string;
  restriction: string;
  created_at: string;
}

interface MealRow {
  id: string;
  trip_id: string;
  meal_date: string;
  meal_type: string;
  meal_label: string;
  dish: string;
  lead_chef: string;
  sous_chef: string;
  cleaners: string;
  notes: string;
  sort_order: number;
  created_at: string;
}

interface RecipeRow {
  id: string;
  trip_id: string;
  meal_id: string | null;
  name: string;
  scale: number;
  notes: string;
  created_at: string;
}

interface RecipeIngredientRow {
  id: string;
  recipe_id: string;
  trip_id: string;
  name: string;
  quantity: number | null;
  unit: string;
  checked: number;
  sort_order: number;
}

interface ExpenseRow {
  id: string;
  trip_id: string;
  kind: string;
  payer_person_id: string;
  recipient_person_id: string | null;
  description: string;
  amount_cents: number;
  paid_date: string;
  split_everyone: number;
  splits_json: string;
  created_at: string;
}

interface SettlementCheckRow {
  from_person_id: string;
  to_person_id: string;
  amount_cents: number;
  paid_at: string;
}

const batchToggleSchema = z.object({
  ingredientIds: z.array(z.string().uuid()).min(1).max(200),
  checked: z.boolean(),
});

export function createTripRoutes(
  db: DatabaseSync,
  config: AppConfig,
  cfVerifier: CfAccessVerifier,
  eventBus: TripEventBus,
): Hono {
  const router = new Hono();
  const unlockLimiter = new RateLimiter(15, 15 * 60 * 1000);
  const aiLimiter = new RateLimiter(25, 60 * 60 * 1000);

  function findTripBySlug(slug: string): TripRow | undefined {
    return db
      .prepare(
        `SELECT id, slug, title, password_hash, password_version, origin_city,
                chosen_stay_id, start_date, end_date, address, logistics_notes,
                packing_shared, packing_individual,
                settlement_mode, settlement_hub_person_id, theme, flights_enabled, flights_finalized, beds_enabled, beds_json,
                updated_at
         FROM trips WHERE slug = ?`,
      )
      .get(slug.toLowerCase()) as TripRow | undefined;
  }

  /**
   * Meals, carpools and dietary notes refer to crew by name, so a rename follows
   * through to them (exact matches only, including within the comma-separated
   * sous chef and cleaner lists).
   */
  function renameInTripText(tripId: string, from: string, to: string): void {
    const swapList = (list: string) =>
      list
        .split(',')
        .map((n) => (n.trim() === from ? to : n.trim()))
        .filter(Boolean)
        .join(', ');

    db.prepare('UPDATE meals SET lead_chef = ? WHERE trip_id = ? AND lead_chef = ?').run(
      to,
      tripId,
      from,
    );
    const meals = db
      .prepare('SELECT id, sous_chef, cleaners FROM meals WHERE trip_id = ?')
      .all(tripId) as Array<{ id: string; sous_chef: string; cleaners: string }>;
    const updMeal = db.prepare('UPDATE meals SET sous_chef = ?, cleaners = ? WHERE id = ?');
    for (const m of meals) {
      updMeal.run(swapList(m.sous_chef), swapList(m.cleaners), m.id);
    }

    const carpools = db
      .prepare('SELECT id, riders_json FROM carpools WHERE trip_id = ?')
      .all(tripId) as Array<{ id: string; riders_json: string | null }>;
    const updCarpool = db.prepare('UPDATE carpools SET riders_json = ? WHERE id = ?');
    for (const cp of carpools) {
      const riders = parseRiders(cp.riders_json);
      if (!riders.some((r) => r.name === from)) continue;
      updCarpool.run(
        JSON.stringify(riders.map((r) => (r.name === from ? { ...r, name: to } : r))),
        cp.id,
      );
    }

    db.prepare(
      'UPDATE dietary_restrictions SET person_name = ? WHERE trip_id = ? AND person_name = ?',
    ).run(to, tripId, from);
  }

  /** A trip with no password hash is open: anyone with the link gets in. */
  function tripAccess(c: Parameters<typeof hasTripAccess>[0], trip: TripRow) {
    return hasTripAccess(c, config, cfVerifier, {
      id: trip.id,
      passwordVersion: trip.password_version,
      open: trip.password_hash === '',
    });
  }

  async function requireTripAuth(
    c: Parameters<typeof hasTripAccess>[0],
  ): Promise<{ ok: false; response: Response } | { ok: true; trip: TripRow; isAdmin: boolean }> {
    const slug = c.req.param('slug') ?? '';
    const trip = findTripBySlug(slug);
    if (!trip) {
      return { ok: false, response: c.json({ error: 'Trip not found' }, 404) };
    }
    const access = await tripAccess(c, trip);
    if (!access.authorized) {
      return { ok: false, response: c.json({ error: 'Trip password required' }, 401) };
    }
    return { ok: true, trip, isAdmin: access.isAdmin };
  }

  /**
   * Ensures a Dinner row exists for each night in [startDate, endDate).
   * Preserves any existing meals cleanly without overwriting user edits.
   */
  function syncDinnerMealsForDates(tripId: string, startDate: string, endDate: string): void {
    const dates = getTripDinnerDates(startDate, endDate);
    if (dates.length === 0) return;

    const existing = db
      .prepare("SELECT meal_date FROM meals WHERE trip_id = ? AND meal_type = 'Dinner' AND meal_date != ''")
      .all(tripId) as Array<{ meal_date: string }>;
    const existingDates = new Set(existing.map((r) => r.meal_date));

    const maxRow = db
      .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_ord FROM meals WHERE trip_id = ?')
      .get(tripId) as { max_ord: number };
    let order = maxRow.max_ord;
    const now = new Date().toISOString();

    const ins = db.prepare(
      `INSERT INTO meals (
        id, trip_id, meal_date, meal_type, meal_label, dish, lead_chef, sous_chef, cleaners, notes, sort_order, created_at
      ) VALUES (?, ?, ?, 'Dinner', ?, '', '', '', '', '', ?, ?)`,
    );

    for (const iso of dates) {
      if (existingDates.has(iso)) continue;
      order += 1;
      const label = `${formatShortMealDate(iso)} · Dinner`;
      ins.run(crypto.randomUUID(), tripId, iso, label, order, now);
    }
  }

  // --- Public gate & unlock endpoints ---

  router.get('/:slug/gate', async (c) => {
    const slug = c.req.param('slug').toLowerCase();
    const trip = findTripBySlug(slug);
    if (!trip) {
      const res: TripGateResponse = {
        exists: false,
        slug,
        authenticated: false,
        isAdmin: false,
      };
      return c.json(res, 404);
    }
    const access = await tripAccess(c, trip);
    const res: TripGateResponse = {
      exists: true,
      slug: trip.slug,
      title: trip.title,
      authenticated: access.authorized,
      isAdmin: access.isAdmin,
    };
    return c.json(res);
  });

  router.post('/:slug/unlock', async (c) => {
    const slug = c.req.param('slug').toLowerCase();
    const ip = getClientIp(c.req.raw.headers);
    const rate = unlockLimiter.check(`${ip}:${slug}`);
    if (!rate.allowed) {
      c.header('Retry-After', String(rate.retryAfterSec));
      return c.json(
        { error: `Too many attempts. Try again in ${rate.retryAfterSec}s.` },
        429,
      );
    }

    const trip = findTripBySlug(slug);
    if (!trip) {
      return c.json({ error: 'Trip not found' }, 404);
    }
    if (trip.password_hash === '') {
      return c.json({ ok: true });
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = unlockTripSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'Password is required' }, 400);
    }

    if (!(await verifyPassword(parsed.data.password, trip.password_hash))) {
      return c.json({ error: 'Incorrect password' }, 401);
    }

    grantTripAccess(c, config, trip.id, trip.password_version);
    return c.json({ ok: true });
  });

  // --- Full Trip State & Live SSE ---

  router.get('/:slug/state', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;
    const state = loadTripState(db, auth.trip, auth.isAdmin, Boolean(config.geminiApiKey));
    if (!state.trip.flightsEnabled) state.flights = [];
    else if (state.trip.flightsFinalized) state.flights = state.flights.filter((f) => f.selected);
    return c.json(state);
  });

  router.get('/:slug/events', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    return streamSSE(c, async (stream) => {
      let closed = false;
      const unsubscribe = eventBus.subscribe(auth.trip.id, (ev) => {
        if (closed) return;
        void stream.writeSSE({ event: 'trip_update', data: JSON.stringify(ev) });
      });

      stream.onAbort(() => {
        closed = true;
        unsubscribe();
      });

      await stream.writeSSE({ event: 'connected', data: JSON.stringify({ ok: true }) });
      while (!closed) {
        await stream.sleep(25_000);
        if (!closed) {
          await stream.writeSSE({ event: 'ping', data: '' });
        }
      }
      unsubscribe();
    });
  });

  // --- Trip Details ---

  router.patch('/:slug/details', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const raw = await c.req.json().catch(() => null);
    const parsed = updateTripDetailsSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid details update' }, 400);
    }

    const d = parsed.data;
    if (d.chosenStayId) {
      const stay = db
        .prepare('SELECT id FROM stays WHERE id = ? AND trip_id = ?')
        .get(d.chosenStayId, auth.trip.id);
      if (!stay) return c.json({ error: 'Selected stay not found in this trip' }, 400);
    }

    const cols: string[] = [];
    const vals: Array<string | null> = [];
    const fieldMap: Array<[keyof typeof d, string]> = [
      ['title', 'title'],
      ['originCity', 'origin_city'],
      ['chosenStayId', 'chosen_stay_id'],
      ['startDate', 'start_date'],
      ['endDate', 'end_date'],
      ['address', 'address'],
      ['logisticsNotes', 'logistics_notes'],
      ['packingShared', 'packing_shared'],
      ['packingIndividual', 'packing_individual'],
      ['settlementMode', 'settlement_mode'],
      ['theme', 'theme'],
    ];

    for (const [key, col] of fieldMap) {
      if (d[key] !== undefined) {
        cols.push(`${col} = ?`);
        vals.push(d[key] as string | null);
      }
    }
    if (d.bedsEnabled !== undefined) {
      cols.push('beds_enabled = ?');
      vals.push(d.bedsEnabled ? '1' : '0');
    }
    if (d.beds !== undefined) {
      cols.push('beds_json = ?');
      vals.push(JSON.stringify(normalizeBeds(d.beds)));
    }

    if (cols.length > 0) {
      withTransaction(db, () => {
        cols.push('updated_at = ?');
        vals.push(new Date().toISOString());
        vals.push(auth.trip.id);
        db.prepare(`UPDATE trips SET ${cols.join(', ')} WHERE id = ?`).run(...vals);

        if (d.startDate !== undefined || d.endDate !== undefined) {
          const nextStart = d.startDate ?? auth.trip.start_date;
          const nextEnd = d.endDate ?? auth.trip.end_date;
          syncDinnerMealsForDates(auth.trip.id, nextStart, nextEnd);
        }
      });
      eventBus.publish(auth.trip.id, 'details');
    }

    return c.json({ ok: true });
  });

  function limitExtraction(c: Context, tripId: string) {
    const rate = aiLimiter.check(`${getClientIp(c.req.raw.headers)}:${tripId}`);
    if (!rate.allowed) {
      c.header('Retry-After', String(rate.retryAfterSec));
      return c.json({ error: `Assistant rate limit reached. Try again in ${rate.retryAfterSec}s.` }, 429);
    }
  }

  router.post('/:slug/flights/extract', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;
    if (!auth.trip.flights_enabled || auth.trip.flights_finalized) {
      return c.json({ error: 'Flight planning is closed' }, 409);
    }
    const limited = limitExtraction(c, auth.trip.id);
    if (limited) return limited;
    const parsed = z.object({
      url: safeUrlSchema.refine(value => {
        if (!URL.canParse(value)) return false;
        const url = new URL(value);
        return !url.username && !url.password;
      }),
      direction: flightDirection,
      details: z.string().trim().max(4000).default(''),
    }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Paste a public flight link first.' }, 400);
    const extracted = await extractFlight(config, new URL(parsed.data.url), parsed.data.direction, parsed.data.details);
    return c.json({ extracted });
  });

  // Each option has an independent selection so travelers can mix routes and legs.
  router.on(['POST', 'PUT', 'PATCH', 'DELETE'], '/:slug/flights/:flightId?', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;
    const tripId = auth.trip.id;
    const method = c.req.method;
    const flightId = c.req.param('flightId');
    if (method === 'POST' ? flightId : !flightId) {
      return c.json({ error: 'Invalid flight path' }, 405);
    }

    const raw = method === 'DELETE' ? null : await c.req.json().catch(() => null);
    const trip = findTripBySlug(auth.trip.slug);
    if (trip?.id !== tripId || !trip.flights_enabled || trip.flights_finalized) {
      return c.json({ error: 'Flight planning is closed' }, 409);
    }
    if (flightId && !db.prepare('SELECT 1 FROM flights WHERE id = ? AND trip_id = ?').get(flightId, tripId)) {
      return c.json({ error: 'Flight not found' }, 404);
    }

    const id = flightId ?? crypto.randomUUID();
    if (method === 'DELETE') {
      db.prepare('DELETE FROM flights WHERE id = ? AND trip_id = ?').run(id, tripId);
    } else if (method === 'PATCH') {
      const parsed = flightSelectionSchema.safeParse(raw);
      if (!parsed.success) return c.json({ error: 'Invalid selection' }, 400);
      db.prepare('UPDATE flights SET selected = ? WHERE id = ? AND trip_id = ?')
        .run(Number(parsed.data.selected), id, tripId);
    } else {
      const parsed = flightSchema.safeParse(raw);
      if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid flight' }, 400);
      const f = parsed.data;
      const passengers = new Set(f.passengerIds);
      const member = db.prepare('SELECT 1 FROM people WHERE id = ? AND trip_id = ?');
      for (const person of passengers) {
        if (!member.get(person, tripId)) return c.json({ error: 'Passenger is not in this crew' }, 400);
      }
      withTransaction(db, () => {
        const fields = [f.direction, f.origin, f.destination, f.flightNumber, f.departure,
          f.arrival, f.fare, f.url, f.notes, f.airlines, f.stops, f.duration];
        if (flightId) {
          db.prepare(`UPDATE flights SET direction=?, origin=?, destination=?, flight_number=?,
            departure=?, arrival=?, fare=?, url=?, notes=?, airlines=?, stops=?, duration=? WHERE id=? AND trip_id=?`)
            .run(...fields, id, tripId);
          db.prepare('DELETE FROM flight_passengers WHERE flight_id = ?').run(id);
        } else {
          db.prepare(`INSERT INTO flights (direction, origin, destination, flight_number,
            departure, arrival, fare, url, notes, airlines, stops, duration, id, trip_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
            .run(...fields, id, tripId);
        }
        const tag = db.prepare('INSERT INTO flight_passengers (flight_id, person_id) VALUES (?, ?)');
        for (const person of passengers) tag.run(id, person);
      });
    }
    eventBus.publish(tripId, 'flights');
    return c.json({ id }, method === 'POST' ? 201 : 200);
  });

  // --- Stays ---

  router.post('/:slug/stays', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const raw = await c.req.json().catch(() => null);
    const parsed = stayInputSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid stay data' }, 400);
    }

    const s = parsed.data;
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO stays (
        id, trip_id, name, url, image_url, price_total_cents, price_per_night_cents,
        dates_text, location, distance_from_origin, distance_minutes,
        beds, bedrooms, bathrooms, max_guests, has_hot_tub, has_sauna,
        notes, ai_summary, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      auth.trip.id,
      s.name,
      s.url,
      s.imageUrl,
      s.priceTotalCents ?? null,
      s.pricePerNightCents ?? null,
      s.datesText,
      s.location,
      s.distanceFromOrigin,
      s.distanceMinutes ?? null,
      s.beds ?? null,
      s.bedrooms ?? null,
      s.bathrooms ?? null,
      s.maxGuests ?? null,
      boolToSqlite(s.hasHotTub),
      boolToSqlite(s.hasSauna),
      s.notes,
      s.aiSummary,
      now,
      now,
    );

    if (!s.imageUrl && s.url) {
      const tripId = auth.trip.id;
      void fetchListingPreviewImage(s.url).then((img) => {
        if (!img) return;
        try {
          db.prepare("UPDATE stays SET image_url = ? WHERE id = ? AND image_url = ''").run(img, id);
          eventBus.publish(tripId, 'stays');
        } catch {
          // ignore if DB closed in tests
        }
      });
    }

    eventBus.publish(auth.trip.id, 'stays');
    return c.json({ id }, 201);
  });

  router.patch('/:slug/stays/:stayId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const stayId = c.req.param('stayId');
    const existing = db
      .prepare('SELECT id FROM stays WHERE id = ? AND trip_id = ?')
      .get(stayId, auth.trip.id);
    if (!existing) return c.json({ error: 'Stay not found' }, 404);

    const raw = await c.req.json().catch(() => null);
    const parsed = stayPatchSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid stay update' }, 400);
    }

    const d = parsed.data;
    const cols: string[] = [];
    const vals: Array<string | number | null> = [];

    const setCol = (col: string, val: string | number | null | undefined) => {
      if (val !== undefined) {
        cols.push(`${col} = ?`);
        vals.push(val);
      }
    };

    setCol('name', d.name);
    setCol('url', d.url);
    setCol('image_url', d.imageUrl);
    setCol('price_total_cents', d.priceTotalCents);
    setCol('price_per_night_cents', d.pricePerNightCents);
    setCol('dates_text', d.datesText);
    setCol('location', d.location);
    setCol('distance_from_origin', d.distanceFromOrigin);
    setCol('distance_minutes', d.distanceMinutes);
    setCol('beds', d.beds);
    setCol('bedrooms', d.bedrooms);
    setCol('bathrooms', d.bathrooms);
    setCol('max_guests', d.maxGuests);
    if (d.hasHotTub !== undefined) setCol('has_hot_tub', boolToSqlite(d.hasHotTub));
    if (d.hasSauna !== undefined) setCol('has_sauna', boolToSqlite(d.hasSauna));
    setCol('notes', d.notes);
    setCol('ai_summary', d.aiSummary);

    if (cols.length > 0) {
      cols.push('updated_at = ?');
      vals.push(new Date().toISOString());
      vals.push(stayId, auth.trip.id);
      db.prepare(`UPDATE stays SET ${cols.join(', ')} WHERE id = ? AND trip_id = ?`).run(...vals);
      eventBus.publish(auth.trip.id, 'stays');
    }

    return c.json({ ok: true });
  });

  router.delete('/:slug/stays/:stayId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const stayId = c.req.param('stayId');
    withTransaction(db, () => {
      db.prepare('UPDATE trips SET chosen_stay_id = NULL WHERE id = ? AND chosen_stay_id = ?').run(
        auth.trip.id,
        stayId,
      );
      db.prepare('DELETE FROM stays WHERE id = ? AND trip_id = ?').run(stayId, auth.trip.id);
    });

    eventBus.publish(auth.trip.id, 'stays');
    return c.json({ ok: true });
  });

  router.post('/:slug/stays/extract', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const limited = limitExtraction(c, auth.trip.id);
    if (limited) return limited;
    const raw = await c.req.json().catch(() => null);
    const parsed = stayExtractRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid assistant input' }, 400);
    }

    const originCity = parsed.data.originCity ?? auth.trip.origin_city;
    try {
      const extracted = await extractListing(config, parsed.data.rawInput, originCity);
      return c.json({ extracted });
    } catch (err) {
      console.error('[gemini]', err);
      return c.json({ error: 'The assistant could not read that listing. Try again or fill it in by hand.' }, 502);
    }
  });

  // --- People (Likelihood + Contact + Venmo + Dietary) ---

  router.post('/:slug/people', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const raw = await c.req.json().catch(() => null);
    const parsed = personCreateSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid person data' }, 400);
    }

    const existing = db
      .prepare('SELECT id FROM people WHERE trip_id = ? AND name = ? COLLATE NOCASE')
      .get(auth.trip.id, parsed.data.name);
    if (existing) {
      return c.json({ error: `${parsed.data.name} is already on the list` }, 409);
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO people (id, trip_id, name, likelihood, contact, venmo, dietary, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      auth.trip.id,
      parsed.data.name,
      parsed.data.likelihood,
      parsed.data.contact,
      parsed.data.venmo,
      parsed.data.dietary,
      now,
      now,
    );

    eventBus.publish(auth.trip.id, 'people');
    return c.json({ id }, 201);
  });

  router.patch('/:slug/people/:personId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const personId = c.req.param('personId');
    const existing = db
      .prepare('SELECT name FROM people WHERE id = ? AND trip_id = ?')
      .get(personId, auth.trip.id) as { name: string } | undefined;
    if (!existing) return c.json({ error: 'Person not found' }, 404);

    const raw = await c.req.json().catch(() => null);
    const parsed = personPatchSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid person update' }, 400);
    }

    const d = parsed.data;
    if (d.name !== undefined) {
      const dupe = db
        .prepare('SELECT id FROM people WHERE trip_id = ? AND name = ? COLLATE NOCASE AND id != ?')
        .get(auth.trip.id, d.name, personId);
      if (dupe) return c.json({ error: `Another person is already named ${d.name}` }, 409);
    }

    const cols: string[] = [];
    const vals: Array<string | number> = [];
    if (d.name !== undefined) {
      cols.push('name = ?');
      vals.push(d.name);
    }
    if (d.likelihood !== undefined) {
      cols.push('likelihood = ?');
      vals.push(d.likelihood);
    }
    if (d.contact !== undefined) {
      cols.push('contact = ?');
      vals.push(d.contact);
    }
    if (d.venmo !== undefined) {
      cols.push('venmo = ?');
      vals.push(d.venmo);
    }
    if (d.dietary !== undefined) {
      cols.push('dietary = ?');
      vals.push(d.dietary);
    }

    if (cols.length > 0) {
      cols.push('updated_at = ?');
      vals.push(new Date().toISOString());
      vals.push(personId, auth.trip.id);
      withTransaction(db, () => {
        db.prepare(`UPDATE people SET ${cols.join(', ')} WHERE id = ? AND trip_id = ?`).run(...vals);
        if (d.name !== undefined && d.name !== existing.name) {
          renameInTripText(auth.trip.id, existing.name, d.name);
        }
      });
      eventBus.publish(auth.trip.id, 'people');
    }

    return c.json({ ok: true });
  });

  router.delete('/:slug/people/:personId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const personId = c.req.param('personId');
    const paidCount = db
      .prepare(
        'SELECT COUNT(*) AS cnt FROM expenses WHERE trip_id = ? AND (payer_person_id = ? OR recipient_person_id = ?)',
      )
      .get(auth.trip.id, personId, personId) as { cnt: number };

    const splitRows = db
      .prepare("SELECT splits_json FROM expenses WHERE trip_id = ? AND splits_json != ''")
      .all(auth.trip.id) as Array<{ splits_json: string }>;
    const inUnevenSplit = splitRows.some((r) =>
      parseExpenseSplits(r.splits_json).some((s) => s.personId === personId),
    );

    if (paidCount.cnt > 0 || inUnevenSplit) {
      return c.json(
        {
          error:
            'Cannot remove this person because they are listed on one or more expenses or payments. Delete or update those entries first.',
        },
        409,
      );
    }

    withTransaction(db, () => {
      db.prepare(
        'UPDATE trips SET settlement_hub_person_id = NULL WHERE id = ? AND settlement_hub_person_id = ?',
      ).run(auth.trip.id, personId);
      db.prepare('DELETE FROM people WHERE id = ? AND trip_id = ?').run(personId, auth.trip.id);
    });

    eventBus.publish(auth.trip.id, 'people');
    return c.json({ ok: true });
  });

  // --- Carpools ---

  router.post('/:slug/carpools', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const raw = await c.req.json().catch(() => null);
    const parsed = carpoolCreateSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid car' }, 400);
    }

    const d = parsed.data;
    const riders =
      d.riders ?? Array.from({ length: d.seats }, () => ({ name: '', note: '' }));
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO carpools (
        id, trip_id, driver_name, seats, passengers_json, notes, created_at, direction, name, riders_json
      ) VALUES (?, ?, ?, ?, '[]', ?, ?, ?, ?, ?)`,
    ).run(
      id,
      auth.trip.id,
      riders[0]?.name ?? '',
      riders.length,
      d.notes,
      now,
      d.direction,
      d.name,
      JSON.stringify(riders),
    );

    eventBus.publish(auth.trip.id, 'carpools');
    return c.json({ id }, 201);
  });

  router.patch('/:slug/carpools/:carpoolId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const carpoolId = c.req.param('carpoolId');
    const raw = await c.req.json().catch(() => null);
    const parsed = carpoolPatchSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid car update' }, 400);
    }

    const d = parsed.data;
    const cols: string[] = [];
    const vals: Array<string | number> = [];

    if (d.direction !== undefined) {
      cols.push('direction = ?');
      vals.push(d.direction);
    }
    if (d.name !== undefined) {
      cols.push('name = ?');
      vals.push(d.name);
    }
    if (d.riders !== undefined) {
      cols.push('riders_json = ?', 'driver_name = ?', 'seats = ?');
      vals.push(JSON.stringify(d.riders), d.riders[0]?.name ?? '', d.riders.length);
    }
    if (d.notes !== undefined) {
      cols.push('notes = ?');
      vals.push(d.notes);
    }

    if (cols.length > 0) {
      vals.push(carpoolId, auth.trip.id);
      const info = db
        .prepare(`UPDATE carpools SET ${cols.join(', ')} WHERE id = ? AND trip_id = ?`)
        .run(...vals);
      if (info.changes === 0) return c.json({ error: 'Car not found' }, 404);
      eventBus.publish(auth.trip.id, 'carpools');
    }

    return c.json({ ok: true });
  });

  router.delete('/:slug/carpools/:carpoolId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const carpoolId = c.req.param('carpoolId');
    db.prepare('DELETE FROM carpools WHERE id = ? AND trip_id = ?').run(carpoolId, auth.trip.id);
    eventBus.publish(auth.trip.id, 'carpools');
    return c.json({ ok: true });
  });

  // --- Activities ---

  router.post('/:slug/activities', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const raw = await c.req.json().catch(() => null);
    const parsed = activityCreateSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid activity' }, 400);
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const maxRow = db
      .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_ord FROM activities WHERE trip_id = ?')
      .get(auth.trip.id) as { max_ord: number };

    db.prepare(
      `INSERT INTO activities (id, trip_id, text, url, added_by, notes, done, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    ).run(
      id,
      auth.trip.id,
      parsed.data.text,
      parsed.data.url,
      parsed.data.addedBy,
      parsed.data.notes,
      maxRow.max_ord + 1,
      now,
    );

    eventBus.publish(auth.trip.id, 'activities');
    return c.json({ id }, 201);
  });

  router.patch('/:slug/activities/:activityId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const activityId = c.req.param('activityId');
    const raw = await c.req.json().catch(() => null);
    const parsed = activityPatchSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid activity update' }, 400);
    }

    const d = parsed.data;
    const cols: string[] = [];
    const vals: Array<string | number> = [];
    if (d.text !== undefined) {
      cols.push('text = ?');
      vals.push(d.text);
    }
    if (d.url !== undefined) {
      cols.push('url = ?');
      vals.push(d.url);
    }
    if (d.addedBy !== undefined) {
      cols.push('added_by = ?');
      vals.push(d.addedBy);
    }
    if (d.notes !== undefined) {
      cols.push('notes = ?');
      vals.push(d.notes);
    }
    if (d.done !== undefined) {
      cols.push('done = ?');
      vals.push(d.done ? 1 : 0);
    }

    if (cols.length > 0) {
      vals.push(activityId, auth.trip.id);
      const info = db
        .prepare(`UPDATE activities SET ${cols.join(', ')} WHERE id = ? AND trip_id = ?`)
        .run(...vals);
      if (info.changes === 0) return c.json({ error: 'Activity not found' }, 404);
      eventBus.publish(auth.trip.id, 'activities');
    }

    return c.json({ ok: true });
  });

  // --- Day-by-day schedule ---

  router.post('/:slug/schedule', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const raw = await c.req.json().catch(() => null);
    const parsed = scheduleCreateSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid schedule item' }, 400);
    }
    const d = parsed.data;
    const id = crypto.randomUUID();
    db.prepare(
      'INSERT INTO schedule_items (id, trip_id, day, time, text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(id, auth.trip.id, d.day, d.time, d.text, new Date().toISOString());
    eventBus.publish(auth.trip.id, 'schedule');
    return c.json({ id }, 201);
  });

  router.patch('/:slug/schedule/:itemId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const raw = await c.req.json().catch(() => null);
    const parsed = schedulePatchSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid schedule update' }, 400);
    }
    const d = parsed.data;
    const cols: string[] = [];
    const vals: string[] = [];
    for (const key of ['day', 'time', 'text'] as const) {
      if (d[key] !== undefined) {
        cols.push(`${key} = ?`);
        vals.push(d[key]!);
      }
    }
    if (cols.length > 0) {
      const info = db
        .prepare(`UPDATE schedule_items SET ${cols.join(', ')} WHERE id = ? AND trip_id = ?`)
        .run(...vals, c.req.param('itemId'), auth.trip.id);
      if (info.changes === 0) return c.json({ error: 'Schedule item not found' }, 404);
      eventBus.publish(auth.trip.id, 'schedule');
    }
    return c.json({ ok: true });
  });

  router.delete('/:slug/schedule/:itemId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;
    db.prepare('DELETE FROM schedule_items WHERE id = ? AND trip_id = ?').run(
      c.req.param('itemId'),
      auth.trip.id,
    );
    eventBus.publish(auth.trip.id, 'schedule');
    return c.json({ ok: true });
  });

  router.delete('/:slug/activities/:activityId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const activityId = c.req.param('activityId');
    db.prepare('DELETE FROM activities WHERE id = ? AND trip_id = ?').run(activityId, auth.trip.id);
    eventBus.publish(auth.trip.id, 'activities');
    return c.json({ ok: true });
  });

  // --- Dietary Restrictions ---

  router.post('/:slug/dietary', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const raw = await c.req.json().catch(() => null);
    const parsed = dietaryCreateSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid dietary restriction' },
        400,
      );
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO dietary_restrictions (id, trip_id, person_name, restriction, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(id, auth.trip.id, parsed.data.personName, parsed.data.restriction, now);

    eventBus.publish(auth.trip.id, 'meals');
    return c.json({ id }, 201);
  });

  router.delete('/:slug/dietary/:dietaryId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const dietaryId = c.req.param('dietaryId');
    db.prepare('DELETE FROM dietary_restrictions WHERE id = ? AND trip_id = ?').run(
      dietaryId,
      auth.trip.id,
    );
    eventBus.publish(auth.trip.id, 'meals');
    return c.json({ ok: true });
  });

  // --- Meals ---

  router.post('/:slug/meals', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const raw = await c.req.json().catch(() => null);
    const parsed = mealCreateSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid meal' }, 400);
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const maxRow = db
      .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_ord FROM meals WHERE trip_id = ?')
      .get(auth.trip.id) as { max_ord: number };

    const m = parsed.data;
    db.prepare(
      `INSERT INTO meals (
        id, trip_id, meal_date, meal_type, meal_label, dish, lead_chef, sous_chef, cleaners, notes, sort_order, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      auth.trip.id,
      m.mealDate,
      m.mealType,
      m.mealLabel,
      m.dish,
      m.leadChef,
      m.sousChef,
      m.cleaners,
      m.notes,
      maxRow.max_ord + 1,
      now,
    );

    eventBus.publish(auth.trip.id, 'meals');
    return c.json({ id }, 201);
  });

  router.patch('/:slug/meals/:mealId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const mealId = c.req.param('mealId');
    const raw = await c.req.json().catch(() => null);
    const parsed = mealPatchSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid meal update' }, 400);
    }

    const d = parsed.data;
    const cols: string[] = [];
    const vals: string[] = [];
    const pairs: Array<[keyof typeof d, string]> = [
      ['mealDate', 'meal_date'],
      ['mealType', 'meal_type'],
      ['mealLabel', 'meal_label'],
      ['dish', 'dish'],
      ['leadChef', 'lead_chef'],
      ['sousChef', 'sous_chef'],
      ['cleaners', 'cleaners'],
      ['notes', 'notes'],
    ];
    for (const [k, col] of pairs) {
      if (d[k] !== undefined) {
        cols.push(`${col} = ?`);
        vals.push(d[k]!);
      }
    }

    if (cols.length > 0) {
      vals.push(mealId, auth.trip.id);
      const info = db
        .prepare(`UPDATE meals SET ${cols.join(', ')} WHERE id = ? AND trip_id = ?`)
        .run(...vals);
      if (info.changes === 0) return c.json({ error: 'Meal not found' }, 404);
      eventBus.publish(auth.trip.id, 'meals');
    }

    return c.json({ ok: true });
  });

  router.delete('/:slug/meals/:mealId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const mealId = c.req.param('mealId');
    db.prepare('DELETE FROM meals WHERE id = ? AND trip_id = ?').run(mealId, auth.trip.id);
    eventBus.publish(auth.trip.id, 'meals');
    return c.json({ ok: true });
  });

  // --- Recipes & Grocery Ingredients ---

  router.post('/:slug/recipes', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const raw = await c.req.json().catch(() => null);
    const parsed = recipeCreateSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid recipe' }, 400);
    }

    const d = parsed.data;
    if (d.mealId) {
      const meal = db
        .prepare('SELECT id FROM meals WHERE id = ? AND trip_id = ?')
        .get(d.mealId, auth.trip.id);
      if (!meal) return c.json({ error: 'Linked meal not found' }, 400);
    }

    const recipeId = crypto.randomUUID();
    const now = new Date().toISOString();

    withTransaction(db, () => {
      db.prepare(
        `INSERT INTO recipes (id, trip_id, meal_id, name, scale, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(recipeId, auth.trip.id, d.mealId, d.name, d.scale, d.notes, now);

      const insIng = db.prepare(
        `INSERT INTO recipe_ingredients (id, recipe_id, trip_id, name, quantity, unit, checked, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      );
      d.ingredients.forEach((ing, idx) => {
        insIng.run(
          crypto.randomUUID(),
          recipeId,
          auth.trip.id,
          ing.name,
          ing.quantity ?? null,
          ing.unit,
          idx + 1,
        );
      });
    });

    eventBus.publish(auth.trip.id, 'meals');
    return c.json({ id: recipeId }, 201);
  });

  router.patch('/:slug/recipes/:recipeId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const recipeId = c.req.param('recipeId');
    const raw = await c.req.json().catch(() => null);
    const parsed = recipePatchSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid recipe update' }, 400);
    }

    const d = parsed.data;
    const cols: string[] = [];
    const vals: Array<string | number | null> = [];
    if (d.name !== undefined) {
      cols.push('name = ?');
      vals.push(d.name);
    }
    if (d.mealId !== undefined) {
      if (d.mealId) {
        const meal = db
          .prepare('SELECT id FROM meals WHERE id = ? AND trip_id = ?')
          .get(d.mealId, auth.trip.id);
        if (!meal) return c.json({ error: 'Linked meal not found' }, 400);
      }
      cols.push('meal_id = ?');
      vals.push(d.mealId);
    }
    if (d.scale !== undefined) {
      cols.push('scale = ?');
      vals.push(d.scale);
    }
    if (d.notes !== undefined) {
      cols.push('notes = ?');
      vals.push(d.notes);
    }

    if (cols.length > 0) {
      vals.push(recipeId, auth.trip.id);
      const info = db
        .prepare(`UPDATE recipes SET ${cols.join(', ')} WHERE id = ? AND trip_id = ?`)
        .run(...vals);
      if (info.changes === 0) return c.json({ error: 'Recipe not found' }, 404);
      eventBus.publish(auth.trip.id, 'meals');
    }

    return c.json({ ok: true });
  });

  router.delete('/:slug/recipes/:recipeId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const recipeId = c.req.param('recipeId');
    db.prepare('DELETE FROM recipes WHERE id = ? AND trip_id = ?').run(recipeId, auth.trip.id);
    eventBus.publish(auth.trip.id, 'meals');
    return c.json({ ok: true });
  });

  router.post('/:slug/recipes/:recipeId/ingredients', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const recipeId = c.req.param('recipeId');
    const exists = db
      .prepare('SELECT id FROM recipes WHERE id = ? AND trip_id = ?')
      .get(recipeId, auth.trip.id);
    if (!exists) return c.json({ error: 'Recipe not found' }, 404);

    const raw = await c.req.json().catch(() => null);
    const parsed = recipeIngredientInputSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid ingredient' }, 400);
    }

    const maxRow = db
      .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_ord FROM recipe_ingredients WHERE recipe_id = ?')
      .get(recipeId) as { max_ord: number };

    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO recipe_ingredients (id, recipe_id, trip_id, name, quantity, unit, checked, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
    ).run(
      id,
      recipeId,
      auth.trip.id,
      parsed.data.name,
      parsed.data.quantity ?? null,
      parsed.data.unit,
      maxRow.max_ord + 1,
    );

    eventBus.publish(auth.trip.id, 'meals');
    return c.json({ id }, 201);
  });

  router.patch('/:slug/ingredients/:ingredientId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const ingredientId = c.req.param('ingredientId');
    const raw = await c.req.json().catch(() => null);
    const parsed = ingredientPatchSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid ingredient update' }, 400);
    }

    const d = parsed.data;
    const cols: string[] = [];
    const vals: Array<string | number | null> = [];
    if (d.name !== undefined) {
      cols.push('name = ?');
      vals.push(d.name);
    }
    if (d.quantity !== undefined) {
      cols.push('quantity = ?');
      vals.push(d.quantity);
    }
    if (d.unit !== undefined) {
      cols.push('unit = ?');
      vals.push(d.unit);
    }
    if (d.checked !== undefined) {
      cols.push('checked = ?');
      vals.push(d.checked ? 1 : 0);
    }

    if (cols.length > 0) {
      vals.push(ingredientId, auth.trip.id);
      const info = db
        .prepare(`UPDATE recipe_ingredients SET ${cols.join(', ')} WHERE id = ? AND trip_id = ?`)
        .run(...vals);
      if (info.changes === 0) return c.json({ error: 'Ingredient not found' }, 404);
      eventBus.publish(auth.trip.id, 'meals');
    }

    return c.json({ ok: true });
  });

  router.post('/:slug/ingredients/toggle-batch', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const raw = await c.req.json().catch(() => null);
    const parsed = batchToggleSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'Invalid toggle payload' }, 400);
    }

    const checkedInt = parsed.data.checked ? 1 : 0;
    withTransaction(db, () => {
      const stmt = db.prepare(
        'UPDATE recipe_ingredients SET checked = ? WHERE id = ? AND trip_id = ?',
      );
      for (const id of parsed.data.ingredientIds) {
        stmt.run(checkedInt, id, auth.trip.id);
      }
    });

    eventBus.publish(auth.trip.id, 'meals');
    return c.json({ ok: true });
  });

  router.post('/:slug/groceries/misc', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const raw = await c.req.json().catch(() => null);
    const parsed = recipeIngredientInputSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid grocery item' }, 400);
    }

    const id = withTransaction(db, () => {
      let misc = db
        .prepare("SELECT id FROM recipes WHERE trip_id = ? AND name = 'Misc' COLLATE NOCASE")
        .get(auth.trip.id) as { id: string } | undefined;

      if (!misc) {
        const recipeId = crypto.randomUUID();
        db.prepare(
          `INSERT INTO recipes (id, trip_id, meal_id, name, scale, notes, created_at)
           VALUES (?, ?, NULL, 'Misc', 1, '', ?)`,
        ).run(recipeId, auth.trip.id, new Date().toISOString());
        misc = { id: recipeId };
      }

      const maxRow = db
        .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_ord FROM recipe_ingredients WHERE recipe_id = ?')
        .get(misc.id) as { max_ord: number };

      const ingId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO recipe_ingredients (id, recipe_id, trip_id, name, quantity, unit, checked, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      ).run(
        ingId,
        misc.id,
        auth.trip.id,
        parsed.data.name,
        parsed.data.quantity ?? null,
        parsed.data.unit,
        maxRow.max_ord + 1,
      );
      return ingId;
    });

    eventBus.publish(auth.trip.id, 'meals');
    return c.json({ id }, 201);
  });

  router.delete('/:slug/ingredients/:ingredientId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const ingredientId = c.req.param('ingredientId');
    db.prepare('DELETE FROM recipe_ingredients WHERE id = ? AND trip_id = ?').run(
      ingredientId,
      auth.trip.id,
    );
    eventBus.publish(auth.trip.id, 'meals');
    return c.json({ ok: true });
  });

  // --- Expenses, Payments & Settlement Checklist ---

  /** Inserts an expense, or replaces one in place when expenseId is given. */
  function saveExpense(
    tripId: string,
    expenseId: string | null,
    d: z.infer<typeof expenseCreateSchema>,
  ): { id: string } | { error: string; status: 400 | 404 } {
    const inTrip = db.prepare('SELECT id FROM people WHERE id = ? AND trip_id = ?');
    if (!inTrip.get(d.payerPersonId, tripId)) {
      return { error: 'Selected payer is not in this trip', status: 400 };
    }
    for (const s of d.splits) {
      if (!inTrip.get(s.personId, tripId)) {
        return { error: 'Every person in uneven split must belong to this trip', status: 400 };
      }
    }
    const nonZeroSplits = d.splits
      .filter((s) => splitWeight(s) > 0)
      .map((s) => ({ ...s, percent: Math.round(s.percent * 100) / 100 }));
    const rawParticipantIds =
      !d.splitEveryone && d.participantIds.length === 0 && nonZeroSplits.length > 0
        ? nonZeroSplits.map((s) => s.personId)
        : d.participantIds;
    const participants = d.splitEveryone
      ? []
      : [...new Set(rawParticipantIds)].filter((pid) => inTrip.get(pid, tripId));
    if (!d.splitEveryone && participants.length === 0) {
      return { error: 'Select at least one valid person', status: 400 };
    }
    if (!d.splitEveryone && nonZeroSplits.length > 0) {
      const partSet = new Set(participants);
      for (const s of nonZeroSplits) {
        if (!partSet.has(s.personId)) {
          return { error: 'Uneven split person must be one of the selected participants', status: 400 };
        }
      }
    }
    const splitsJson = nonZeroSplits.length > 0 ? JSON.stringify(nonZeroSplits) : '';

    return withTransaction(db, () => {
      const values = [
        d.payerPersonId,
        d.description,
        d.amountCents,
        d.splitEveryone ? 1 : 0,
        splitsJson,
      ];
      let id = expenseId;
      if (id) {
        const res = db
          .prepare(
            `UPDATE expenses
             SET payer_person_id = ?, description = ?, amount_cents = ?, split_everyone = ?, splits_json = ?,
                 kind = 'expense', recipient_person_id = NULL, paid_date = ''
             WHERE id = ? AND trip_id = ? AND kind = 'expense'`,
          )
          .run(...values, id, tripId);
        if (res.changes === 0) return { error: 'Expense not found', status: 404 } as const;
        db.prepare('DELETE FROM expense_participants WHERE expense_id = ?').run(id);
      } else {
        id = crypto.randomUUID();
        db.prepare(
          `INSERT INTO expenses (
             id, trip_id, kind, payer_person_id, recipient_person_id, description,
             amount_cents, paid_date, split_everyone, splits_json, created_at
           ) VALUES (?, ?, 'expense', ?, NULL, ?, ?, '', ?, ?, ?)`,
        ).run(id, tripId, ...values, new Date().toISOString());
      }
      const insPart = db.prepare(
        'INSERT INTO expense_participants (expense_id, person_id) VALUES (?, ?)',
      );
      for (const pid of participants) insPart.run(id, pid);
      return { id };
    });
  }

  /** Inserts a one-to-one payment, or replaces one in place when paymentId is given. */
  function savePayment(
    tripId: string,
    paymentId: string | null,
    d: z.infer<typeof paymentCreateSchema>,
  ): { id: string } | { error: string; status: 400 | 404 } {
    const inTrip = db.prepare('SELECT id FROM people WHERE id = ? AND trip_id = ?');
    if (!inTrip.get(d.fromPersonId, tripId)) {
      return { error: 'Selected sender is not in this trip', status: 400 };
    }
    if (!inTrip.get(d.toPersonId, tripId)) {
      return { error: 'Selected recipient is not in this trip', status: 400 };
    }

    return withTransaction(db, () => {
      const values = [d.fromPersonId, d.toPersonId, d.note, d.amountCents, d.date];
      let id = paymentId;
      if (id) {
        const res = db
          .prepare(
            `UPDATE expenses
             SET payer_person_id = ?, recipient_person_id = ?, description = ?, amount_cents = ?,
                 paid_date = ?, split_everyone = 0, splits_json = ''
             WHERE id = ? AND trip_id = ? AND kind = 'payment'`,
          )
          .run(...values, id, tripId);
        if (res.changes === 0) return { error: 'Payment not found', status: 404 } as const;
        db.prepare('DELETE FROM expense_participants WHERE expense_id = ?').run(id);
      } else {
        id = crypto.randomUUID();
        db.prepare(
          `INSERT INTO expenses (
             id, trip_id, kind, payer_person_id, recipient_person_id, description,
             amount_cents, paid_date, split_everyone, splits_json, created_at
           ) VALUES (?, ?, 'payment', ?, ?, ?, ?, ?, 0, '', ?)`,
        ).run(id, tripId, ...values, new Date().toISOString());
      }
      db.prepare(
        `DELETE FROM settlement_checks
         WHERE trip_id = ? AND from_person_id = ? AND to_person_id = ? AND amount_cents = ?`,
      ).run(tripId, d.fromPersonId, d.toPersonId, d.amountCents);
      return { id };
    });
  }

  const handleSaveExpense = async (c: Context) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const parsed = expenseCreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid expense' }, 400);
    }
    const expenseId = c.req.param('expenseId') ?? null;
    const result = saveExpense(auth.trip.id, expenseId, parsed.data);
    if ('error' in result) return c.json({ error: result.error }, result.status);

    eventBus.publish(auth.trip.id, 'expenses');
    return c.json(result, expenseId ? 200 : 201);
  };
  router.post('/:slug/expenses', handleSaveExpense);
  router.put('/:slug/expenses/:expenseId', handleSaveExpense);

  const handleSavePayment = async (c: Context) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const parsed = paymentCreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid payment' }, 400);
    }
    const paymentId = c.req.param('paymentId') ?? null;
    const result = savePayment(auth.trip.id, paymentId, parsed.data);
    if ('error' in result) return c.json({ error: result.error }, result.status);

    eventBus.publish(auth.trip.id, 'expenses');
    return c.json(result, paymentId ? 200 : 201);
  };
  router.post('/:slug/payments', handleSavePayment);
  router.put('/:slug/payments/:paymentId', handleSavePayment);

  router.delete('/:slug/payments/:paymentId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const paymentId = c.req.param('paymentId');
    db.prepare("DELETE FROM expenses WHERE id = ? AND trip_id = ? AND kind = 'payment'").run(
      paymentId,
      auth.trip.id,
    );
    eventBus.publish(auth.trip.id, 'expenses');
    return c.json({ ok: true });
  });

  router.delete('/:slug/expenses/:expenseId', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const expenseId = c.req.param('expenseId');
    db.prepare("DELETE FROM expenses WHERE id = ? AND trip_id = ? AND kind = 'expense'").run(
      expenseId,
      auth.trip.id,
    );
    eventBus.publish(auth.trip.id, 'expenses');
    return c.json({ ok: true });
  });

  /**
   * Changes who settles up through. Transfers already marked paid would no longer
   * line up with the new hub, so each is recorded as an expense (sender paid, receiver
   * owes) and the checklist starts over.
   */
  router.put('/:slug/settlements/hub', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const parsed = settlementHubSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid hub person' }, 400);
    const hubId = parsed.data.personId;
    if (!db.prepare('SELECT id FROM people WHERE id = ? AND trip_id = ?').get(hubId, auth.trip.id)) {
      return c.json({ error: 'Selected hub person not found in this trip' }, 400);
    }

    withTransaction(db, () => {
      const checks = db
        .prepare(
          `SELECT sc.from_person_id, sc.to_person_id, sc.amount_cents, f.name AS from_name, t.name AS to_name
           FROM settlement_checks sc
           JOIN people f ON f.id = sc.from_person_id
           JOIN people t ON t.id = sc.to_person_id
           WHERE sc.trip_id = ? AND sc.amount_cents > 0
           ORDER BY sc.paid_at`,
        )
        .all(auth.trip.id) as Array<{
        from_person_id: string;
        to_person_id: string;
        amount_cents: number;
        from_name: string;
        to_name: string;
      }>;
      const insExpense = db.prepare(
        `INSERT INTO expenses (id, trip_id, payer_person_id, description, amount_cents, split_everyone, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?)`,
      );
      const insPart = db.prepare('INSERT INTO expense_participants (expense_id, person_id) VALUES (?, ?)');
      const now = new Date().toISOString();
      for (const chk of checks) {
        const id = crypto.randomUUID();
        const description = `Settle-up: ${chk.from_name} → ${chk.to_name}`;
        insExpense.run(id, auth.trip.id, chk.from_person_id, description, chk.amount_cents, now);
        insPart.run(id, chk.to_person_id);
      }
      db.prepare('DELETE FROM settlement_checks WHERE trip_id = ?').run(auth.trip.id);
      db.prepare('UPDATE trips SET settlement_hub_person_id = ?, updated_at = ? WHERE id = ?').run(
        hubId,
        now,
        auth.trip.id,
      );
    });

    eventBus.publish(auth.trip.id, 'expenses');
    return c.json({ ok: true });
  });

  router.put('/:slug/settlements/check', async (c) => {
    const auth = await requireTripAuth(c);
    if (!auth.ok) return auth.response;

    const raw = await c.req.json().catch(() => null);
    const parsed = settlementCheckSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'Invalid settlement check' }, 400);
    }

    const d = parsed.data;
    if (d.paid) {
      db.prepare(
        `INSERT INTO settlement_checks (trip_id, from_person_id, to_person_id, amount_cents, paid_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(trip_id, from_person_id, to_person_id)
         DO UPDATE SET amount_cents = excluded.amount_cents, paid_at = excluded.paid_at`,
      ).run(auth.trip.id, d.fromPersonId, d.toPersonId, d.amountCents, new Date().toISOString());
    } else {
      db.prepare(
        'DELETE FROM settlement_checks WHERE trip_id = ? AND from_person_id = ? AND to_person_id = ?',
      ).run(auth.trip.id, d.fromPersonId, d.toPersonId);
    }

    eventBus.publish(auth.trip.id, 'expenses');
    return c.json({ ok: true });
  });

  return router;
}

function boolToSqlite(val: TriStateBool | undefined): number | null {
  if (val === undefined || val === null) return null;
  return val ? 1 : 0;
}

function sqliteToBool(val: number | null): TriStateBool {
  if (val === null || val === undefined) return null;
  return val === 1;
}

const DEFAULT_BEDS: BedsTable = {
  columns: ['Bed', 'Room', 'Who', 'Notes'],
  rows: [
    ['', '', '', ''],
    ['', '', '', ''],
    ['', '', '', ''],
  ],
  widths: [null, null, null, null],
};

/** Pads or trims every row to the number of columns. */
function normalizeBeds(t: BedsTable): BedsTable {
  const n = t.columns.length;
  return {
    columns: t.columns.map((c) => c.trim()),
    rows: t.rows.map((r) => Array.from({ length: n }, (_, i) => (r[i] ?? '').trim())),
    widths: Array.from({ length: n }, (_, i) => {
      const w = t.widths?.[i];
      return typeof w === 'number' && Number.isFinite(w) ? Math.round(w) : null;
    }),
  };
}

function parseBeds(json: string | null | undefined): BedsTable {
  if (!json) return DEFAULT_BEDS;
  try {
    const v = JSON.parse(json) as Partial<BedsTable>;
    if (!Array.isArray(v.columns) || v.columns.length === 0 || !Array.isArray(v.rows)) {
      return DEFAULT_BEDS;
    }
    return normalizeBeds({
      columns: v.columns.map(String),
      rows: v.rows.filter(Array.isArray).map((r) => r.map(String)),
      widths: Array.isArray(v.widths) ? v.widths : undefined,
    });
  } catch {
    return DEFAULT_BEDS;
  }
}

function parseRiders(json: string | null): CarRider[] {
  if (!json) return [{ name: '', note: '' }];
  try {
    const v: unknown = JSON.parse(json);
    if (!Array.isArray(v)) return [{ name: '', note: '' }];
    const riders = v
      .filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null)
      .map((x) => ({
        name: typeof x.name === 'string' ? x.name : '',
        note: typeof x.note === 'string' ? x.note : '',
      }));
    return riders.length > 0 ? riders : [{ name: '', note: '' }];
  } catch {
    return [{ name: '', note: '' }];
  }
}

function parseExpenseSplits(json: string | null | undefined): ExpenseSplit[] {
  if (!json) return [];
  try {
    const v: unknown = JSON.parse(json);
    if (!Array.isArray(v)) return [];
    return v
      .filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null)
      .filter(
        (x) =>
          typeof x.personId === 'string' &&
          typeof x.percent === 'number' &&
          Number.isFinite(x.percent) &&
          (x.percent > 0 || (Number.isSafeInteger(x.weight) && (x.weight as number) > 0)),
      )
      .map((x) => ({
        personId: x.personId as string,
        percent: Math.round((x.percent as number) * 100) / 100,
        ...(Number.isSafeInteger(x.weight) ? { weight: x.weight as number } : {}),
        ...(x.basis === 'ratio' || x.basis === 'amount' || x.basis === 'rest'
          ? { basis: x.basis }
          : {}),
      }));
  } catch {
    return [];
  }
}

function safeParseStringArray(json: string): string[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function loadTripState(
  db: DatabaseSync,
  tripRow: TripRow,
  isAdmin: boolean,
  geminiConfigured: boolean,
): TripState {
  const trip: TripDetails = {
    id: tripRow.id,
    slug: tripRow.slug,
    title: tripRow.title,
    originCity: tripRow.origin_city,
    chosenStayId: tripRow.chosen_stay_id,
    startDate: tripRow.start_date,
    endDate: tripRow.end_date,
    address: tripRow.address,
    logisticsNotes: tripRow.logistics_notes,
    packingShared: tripRow.packing_shared,
    packingIndividual: tripRow.packing_individual,
    settlementMode: 'hub',
    settlementHubPersonId: tripRow.settlement_hub_person_id,
    theme: isThemeId(tripRow.theme) ? tripRow.theme : 'pine',
    flightsEnabled: Boolean(tripRow.flights_enabled),
    flightsFinalized: Boolean(tripRow.flights_finalized),
    bedsEnabled: Boolean(tripRow.beds_enabled),
    beds: parseBeds(tripRow.beds_json),
    updatedAt: tripRow.updated_at,
  };

  const flightRows = db.prepare(`
    SELECT f.id, direction, origin, destination, flight_number AS flightNumber,
           departure, arrival, fare, url, notes, airlines, stops, duration, selected,
           (SELECT json_group_array(person_id) FROM flight_passengers WHERE flight_id = f.id) AS passengers
    FROM flights f WHERE trip_id = ? ORDER BY length(departure) < 10, departure, f.rowid
  `).all(tripRow.id) as unknown as Array<Omit<Flight, 'selected' | 'passengerIds'> & {
    selected: number;
    passengers: string;
  }>;
  const flights = flightRows.map(({ selected, passengers, ...fields }) => ({
    ...fields, selected: Boolean(selected), passengerIds: JSON.parse(passengers) as string[],
  }));

  const stayRows = db
    .prepare('SELECT * FROM stays WHERE trip_id = ? ORDER BY created_at DESC')
    .all(tripRow.id) as unknown as StayRow[];

  const stays: Stay[] = stayRows.map((r) => ({
    id: r.id,
    tripId: r.trip_id,
    name: r.name,
    url: r.url,
    imageUrl: r.image_url ?? '',
    priceTotalCents: r.price_total_cents,
    pricePerNightCents: r.price_per_night_cents,
    datesText: r.dates_text,
    location: r.location,
    distanceFromOrigin: r.distance_from_origin,
    distanceMinutes: r.distance_minutes,
    beds: r.beds,
    bedrooms: r.bedrooms,
    bathrooms: r.bathrooms,
    maxGuests: r.max_guests,
    hasHotTub: sqliteToBool(r.has_hot_tub),
    hasSauna: sqliteToBool(r.has_sauna),
    notes: r.notes,
    aiSummary: r.ai_summary,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const personRows = db
    .prepare('SELECT * FROM people WHERE trip_id = ? ORDER BY created_at ASC')
    .all(tripRow.id) as unknown as PersonRow[];

  const people: Person[] = personRows.map((r) => ({
    id: r.id,
    tripId: r.trip_id,
    name: r.name,
    likelihood: r.likelihood,
    contact: r.contact,
    venmo: r.venmo,
    dietary: r.dietary ?? '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const carpoolRows = db
    .prepare('SELECT * FROM carpools WHERE trip_id = ? ORDER BY created_at ASC')
    .all(tripRow.id) as unknown as CarpoolRow[];

  const carpools: Carpool[] = carpoolRows.map((r) => ({
    id: r.id,
    tripId: r.trip_id,
    direction: r.direction === 'back' ? 'back' : 'there',
    name: r.name ?? '',
    riders: parseRiders(r.riders_json),
    notes: r.notes,
    createdAt: r.created_at,
  }));

  const activityRows = db
    .prepare('SELECT * FROM activities WHERE trip_id = ? ORDER BY done ASC, sort_order ASC, created_at ASC')
    .all(tripRow.id) as unknown as ActivityRow[];

  const activities: Activity[] = activityRows.map((r) => ({
    id: r.id,
    tripId: r.trip_id,
    text: r.text,
    url: r.url,
    addedBy: r.added_by,
    notes: r.notes,
    done: r.done === 1,
    sortOrder: r.sort_order,
    createdAt: r.created_at,
  }));

  const dietaryRows = db
    .prepare('SELECT * FROM dietary_restrictions WHERE trip_id = ? ORDER BY created_at ASC')
    .all(tripRow.id) as unknown as DietaryRow[];

  const dietaryRestrictions: DietaryRestriction[] = dietaryRows.map((r) => ({
    id: r.id,
    tripId: r.trip_id,
    personName: r.person_name,
    restriction: r.restriction,
    createdAt: r.created_at,
  }));

  const mealRows = db
    .prepare(
      `SELECT * FROM meals WHERE trip_id = ?
       ORDER BY
         CASE WHEN meal_date = '' THEN 1 ELSE 0 END ASC,
         meal_date ASC,
         CASE meal_type
           WHEN 'Breakfast' THEN 1
           WHEN 'Brunch' THEN 2
           WHEN 'Lunch' THEN 3
           WHEN 'Dinner' THEN 4
           ELSE 5
         END ASC,
         sort_order ASC,
         created_at ASC`,
    )
    .all(tripRow.id) as unknown as MealRow[];

  const meals: Meal[] = mealRows.map((r) => ({
    id: r.id,
    tripId: r.trip_id,
    mealDate: r.meal_date ?? '',
    mealType: r.meal_type || 'Dinner',
    mealLabel: r.meal_label,
    dish: r.dish,
    leadChef: r.lead_chef,
    sousChef: r.sous_chef,
    cleaners: r.cleaners,
    notes: r.notes,
    sortOrder: r.sort_order,
    createdAt: r.created_at,
  }));

  const recipeRows = db
    .prepare('SELECT * FROM recipes WHERE trip_id = ? ORDER BY created_at ASC')
    .all(tripRow.id) as unknown as RecipeRow[];

  const ingRows = db
    .prepare('SELECT * FROM recipe_ingredients WHERE trip_id = ? ORDER BY sort_order ASC')
    .all(tripRow.id) as unknown as RecipeIngredientRow[];

  const ingsByRecipe = new Map<string, RecipeIngredient[]>();
  for (const r of ingRows) {
    const list = ingsByRecipe.get(r.recipe_id) ?? [];
    list.push({
      id: r.id,
      recipeId: r.recipe_id,
      tripId: r.trip_id,
      name: r.name,
      quantity: r.quantity,
      unit: r.unit,
      checked: r.checked === 1,
      sortOrder: r.sort_order,
    });
    ingsByRecipe.set(r.recipe_id, list);
  }

  const recipes: Recipe[] = recipeRows.map((r) => ({
    id: r.id,
    tripId: r.trip_id,
    mealId: r.meal_id,
    name: r.name,
    scale: r.scale,
    notes: r.notes,
    ingredients: ingsByRecipe.get(r.id) ?? [],
    createdAt: r.created_at,
  }));

  const expenseRows = db
    .prepare('SELECT * FROM expenses WHERE trip_id = ? ORDER BY created_at DESC')
    .all(tripRow.id) as unknown as ExpenseRow[];

  const partRows = db
    .prepare(
      `SELECT ep.expense_id, ep.person_id
       FROM expense_participants ep
       JOIN expenses e ON e.id = ep.expense_id
       WHERE e.trip_id = ?`,
    )
    .all(tripRow.id) as unknown as Array<{ expense_id: string; person_id: string }>;

  const partsByExpense = new Map<string, string[]>();
  for (const row of partRows) {
    const list = partsByExpense.get(row.expense_id) ?? [];
    list.push(row.person_id);
    partsByExpense.set(row.expense_id, list);
  }

  const expenses: Expense[] = expenseRows.map((r) => ({
    id: r.id,
    tripId: r.trip_id,
    kind: r.kind === 'payment' ? 'payment' : 'expense',
    payerPersonId: r.payer_person_id,
    toPersonId: r.recipient_person_id ?? null,
    description: r.description,
    amountCents: r.amount_cents,
    paidDate: r.paid_date ?? '',
    splitEveryone: r.split_everyone === 1,
    participantIds: partsByExpense.get(r.id) ?? [],
    splits: parseExpenseSplits(r.splits_json),
    createdAt: r.created_at,
  }));

  const checkRows = db
    .prepare('SELECT from_person_id, to_person_id, amount_cents, paid_at FROM settlement_checks WHERE trip_id = ?')
    .all(tripRow.id) as unknown as SettlementCheckRow[];

  const settlementChecks: SettlementCheck[] = checkRows.map((r) => ({
    fromPersonId: r.from_person_id,
    toPersonId: r.to_person_id,
    amountCents: r.amount_cents,
    paidAt: r.paid_at,
  }));

  return {
    trip,
    flights,
    stays,
    people,
    carpools,
    activities,
    schedule: (
      db
        .prepare('SELECT * FROM schedule_items WHERE trip_id = ? ORDER BY day ASC, created_at ASC')
        .all(tripRow.id) as Array<{
        id: string;
        trip_id: string;
        day: string;
        time: string;
        text: string;
        created_at: string;
      }>
    ).map(
      (r): ScheduleItem => ({
        id: r.id,
        tripId: r.trip_id,
        day: r.day,
        time: r.time,
        text: r.text,
        createdAt: r.created_at,
      }),
    ),
    dietaryRestrictions,
    meals,
    recipes,
    expenses,
    settlementChecks,
    isAdmin,
    geminiConfigured,
  };
}

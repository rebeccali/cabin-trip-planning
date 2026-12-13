import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { createTripSchema, updateTripAdminSchema } from '../../shared/schemas.js';
import type { TripSummary } from '../../shared/types.js';
import type { CfAccessVerifier } from '../cf-access.js';
import type { AppConfig } from '../config.js';
import { decryptSecret, encryptSecret, hashPassword } from '../crypto.js';
import type { TripEventBus } from '../events.js';
import { getAdminSession } from '../middleware/auth.js';
import { RateLimiter } from '../rate-limit.js';
import type { SiteUpdater } from '../self-update.js';

interface TripAdminRow {
  flights_enabled: number;
  flights_finalized: number;
  id: string;
  slug: string;
  title: string;
  origin_city: string;
  start_date: string;
  end_date: string;
  address: string;
  password_enc: string;
  created_at: string;
  updated_at: string;
  stays_count: number;
  people_count: number;
  activities_count: number;
  meals_count: number;
  expenses_count: number;
}

export function createAdminRoutes(
  db: DatabaseSync,
  config: AppConfig,
  cfVerifier: CfAccessVerifier,
  updater: SiteUpdater,
  eventBus: TripEventBus,
): Hono {
  const router = new Hono();
  const updateLimiter = new RateLimiter(5, 10 * 60 * 1000);

  // Enforce Cloudflare Access JWT admin authentication for every /api/admin route
  router.use('*', async (c, next) => {
    const admin = await getAdminSession(c, config, cfVerifier);
    if (!admin) {
      return c.json({ error: 'Admin authentication required' }, 401);
    }
    return next();
  });

  router.get('/trips', (c) => {
    const rows = db
      .prepare(
        `SELECT
          t.id, t.slug, t.title, t.origin_city, t.start_date, t.end_date, t.address,
          t.flights_enabled, t.flights_finalized, t.password_enc, t.created_at, t.updated_at,
          (SELECT COUNT(*) FROM stays WHERE trip_id = t.id) AS stays_count,
          (SELECT COUNT(*) FROM people WHERE trip_id = t.id) AS people_count,
          (SELECT COUNT(*) FROM activities WHERE trip_id = t.id) AS activities_count,
          (SELECT COUNT(*) FROM meals WHERE trip_id = t.id) AS meals_count,
          (SELECT COUNT(*) FROM expenses WHERE trip_id = t.id) AS expenses_count
        FROM trips t
        ORDER BY t.created_at DESC`,
      )
      .all() as unknown as TripAdminRow[];

    const trips: TripSummary[] = rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      flightsEnabled: Boolean(r.flights_enabled),
      flightsFinalized: Boolean(r.flights_finalized),
      title: r.title,
      originCity: r.origin_city,
      startDate: r.start_date,
      endDate: r.end_date,
      address: r.address,
      password: r.password_enc ? safeDecrypt(r.password_enc, config.appSecret) : '',
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      counts: {
        stays: r.stays_count,
        people: r.people_count,
        activities: r.activities_count,
        meals: r.meals_count,
        expenses: r.expenses_count,
      },
    }));

    return c.json({ trips });
  });

  router.post('/trips', async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = createTripSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid trip payload' }, 400);
    }

    const { slug, title, password, originCity } = parsed.data;
    const existing = db.prepare('SELECT id FROM trips WHERE slug = ?').get(slug);
    if (existing) {
      return c.json({ error: `A trip already exists at /${slug}` }, 409);
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    // Empty password = open trip: no hash, no stored copy.
    const passwordHash = password ? await hashPassword(password) : '';
    const passwordEnc = password ? encryptSecret(password, config.appSecret) : '';

    db.prepare(
      `INSERT INTO trips (
        id, slug, title, password_hash, password_enc, password_version,
        origin_city, flights_enabled, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
    ).run(id, slug, title, passwordHash, passwordEnc, originCity, Number(parsed.data.flightsEnabled), now, now);

    return c.json({ id, slug, title, originCity, password, createdAt: now }, 201);
  });

  router.patch('/trips/:id', async (c) => {
    const id = c.req.param('id');
    const existing = db
      .prepare('SELECT id, password_version FROM trips WHERE id = ?')
      .get(id) as { id: string; password_version: number } | undefined;

    if (!existing) {
      return c.json({ error: 'Trip not found' }, 404);
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = updateTripAdminSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid update' }, 400);
    }

    const updates: string[] = [];
    const values: Array<string | number> = [];

    if (parsed.data.flightsEnabled !== undefined) {
      updates.push('flights_enabled = ?');
      values.push(Number(parsed.data.flightsEnabled));
    }
    if (parsed.data.flightsFinalized !== undefined) {
      if (parsed.data.flightsFinalized &&
          !db.prepare('SELECT 1 FROM flights WHERE trip_id = ? AND selected = 1').get(id)) {
        return c.json({ error: 'Select at least one flight on the trip first.' }, 400);
      }
      updates.push('flights_finalized = ?');
      values.push(Number(parsed.data.flightsFinalized));
    }
    if (parsed.data.title !== undefined) {
      updates.push('title = ?');
      values.push(parsed.data.title);
    }
    if (parsed.data.originCity !== undefined) {
      updates.push('origin_city = ?');
      values.push(parsed.data.originCity);
    }
    if (parsed.data.password !== undefined) {
      updates.push('password_hash = ?', 'password_enc = ?', 'password_version = password_version + 1');
      const pw = parsed.data.password;
      values.push(
        pw ? await hashPassword(pw) : '',
        pw ? encryptSecret(pw, config.appSecret) : '',
      );
    }

    if (updates.length > 0) {
      updates.push('updated_at = ?');
      values.push(new Date().toISOString());
      values.push(id);
      db.prepare(`UPDATE trips SET ${updates.join(', ')} WHERE id = ?`).run(...values);
      eventBus.publish(id);
    }

    return c.json({ ok: true });
  });

  // --- Update the site from GitHub (pull, build, restart) ---

  router.get('/site-update', (c) => c.json(updater.getStatus()));

  router.post('/site-update', async (c) => {
    const limit = updateLimiter.check('site-update');
    if (!limit.allowed) {
      c.header('Retry-After', String(limit.retryAfterSec));
      return c.json({ error: 'Too many update checks. Try again in a few minutes.' }, 429);
    }
    try {
      return c.json(await updater.start());
    } catch (err) {
      return c.json({ error: (err as Error).message, status: updater.getStatus() }, 409);
    }
  });

  router.delete('/trips/:id', (c) => {
    const id = c.req.param('id');
    const info = db.prepare('DELETE FROM trips WHERE id = ?').run(id);
    if (info.changes === 0) {
      return c.json({ error: 'Trip not found' }, 404);
    }
    return c.json({ ok: true });
  });

  return router;
}

function safeDecrypt(ciphertext: string, key: Buffer): string {
  try {
    return decryptSecret(ciphertext, key);
  } catch {
    return '[unavailable — APP_SECRET changed]';
  }
}

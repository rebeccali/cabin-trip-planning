import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { loadTripState, type TripRow } from './routes/trip.js';

/** Local calendar date (YYYY-MM-DD) on the server's clock. */
function localDate(d: Date): string {
  return d.toLocaleDateString('en-CA');
}

/** Keep snapshotting this many days past the end date to catch the final settle-up. */
const DAYS_AFTER_TRIP = 3;

/**
 * Writes one JSON snapshot per trip per day, from its start date until DAYS_AFTER_TRIP
 * days after it ends, to <dir>/<slug>/<YYYY-MM-DD>.json. An existing file for today is left alone, so this
 * is safe to call as often as you like. Returns the paths it wrote.
 */
export function backupActiveTrips(db: DatabaseSync, dir: string, now = new Date()): string[] {
  const today = localDate(now);
  const trips = db
    .prepare(
      `SELECT * FROM trips
       WHERE start_date != ''
         AND ? BETWEEN start_date AND date(COALESCE(NULLIF(end_date, ''), start_date), ?)`,
    )
    .all(today, `+${DAYS_AFTER_TRIP} days`) as unknown as TripRow[];

  const written: string[] = [];
  for (const trip of trips) {
    const file = path.join(dir, trip.slug, `${today}.json`);
    if (fs.existsSync(file)) continue;
    const { isAdmin: _a, geminiConfigured: _g, ...state } = loadTripState(db, trip, false, false);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ backedUpAt: now.toISOString(), ...state }, null, 2));
    written.push(file);
  }
  return written;
}

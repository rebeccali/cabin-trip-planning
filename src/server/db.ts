import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_enc TEXT NOT NULL,
  password_version INTEGER NOT NULL DEFAULT 1,
  origin_city TEXT NOT NULL DEFAULT '',
  chosen_stay_id TEXT,
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  logistics_notes TEXT NOT NULL DEFAULT '',
  settlement_mode TEXT NOT NULL DEFAULT 'hub',
  settlement_hub_person_id TEXT,
  theme TEXT NOT NULL DEFAULT 'pine',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS flights (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  direction TEXT NOT NULL,
  origin TEXT NOT NULL,
  destination TEXT NOT NULL,
  flight_number TEXT NOT NULL,
  departure TEXT NOT NULL,
  arrival TEXT NOT NULL,
  fare TEXT NOT NULL,
  url TEXT NOT NULL,
  notes TEXT NOT NULL,
  selected INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_flights_trip ON flights(trip_id);

CREATE TABLE IF NOT EXISTS flight_passengers (
  flight_id TEXT NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  PRIMARY KEY (flight_id, person_id)
);

CREATE TABLE IF NOT EXISTS stays (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  price_total_cents INTEGER,
  price_per_night_cents INTEGER,
  dates_text TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  distance_from_origin TEXT NOT NULL DEFAULT '',
  distance_minutes INTEGER,
  beds INTEGER,
  bedrooms INTEGER,
  bathrooms REAL,
  max_guests INTEGER,
  has_hot_tub INTEGER,
  has_sauna INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  ai_summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_stays_trip ON stays(trip_id);

CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  likelihood INTEGER NOT NULL DEFAULT 100,
  contact TEXT NOT NULL DEFAULT '',
  venmo TEXT NOT NULL DEFAULT '',
  dietary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(trip_id, name COLLATE NOCASE)
);

CREATE INDEX IF NOT EXISTS idx_people_trip ON people(trip_id);

CREATE TABLE IF NOT EXISTS carpools (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  driver_name TEXT NOT NULL,
  departing_from TEXT NOT NULL DEFAULT '',
  departure_time TEXT NOT NULL DEFAULT '',
  return_time TEXT NOT NULL DEFAULT '',
  seats INTEGER NOT NULL DEFAULT 3,
  passengers_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_carpools_trip ON carpools(trip_id);

CREATE TABLE IF NOT EXISTS activities (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  added_by TEXT NOT NULL DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activities_trip ON activities(trip_id);

CREATE TABLE IF NOT EXISTS schedule_items (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  time TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_schedule_trip ON schedule_items(trip_id);

CREATE TABLE IF NOT EXISTS dietary_restrictions (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  person_name TEXT NOT NULL,
  restriction TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_dietary_trip ON dietary_restrictions(trip_id);

CREATE TABLE IF NOT EXISTS meals (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  meal_date TEXT NOT NULL DEFAULT '',
  meal_type TEXT NOT NULL DEFAULT 'Dinner',
  meal_label TEXT NOT NULL,
  dish TEXT NOT NULL DEFAULT '',
  lead_chef TEXT NOT NULL DEFAULT '',
  sous_chef TEXT NOT NULL DEFAULT '',
  cleaners TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_meals_trip ON meals(trip_id);

CREATE TABLE IF NOT EXISTS recipes (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  meal_id TEXT REFERENCES meals(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  scale REAL NOT NULL DEFAULT 1,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_recipes_trip ON recipes(trip_id);

CREATE TABLE IF NOT EXISTS recipe_ingredients (
  id TEXT PRIMARY KEY,
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  quantity REAL,
  unit TEXT NOT NULL DEFAULT '',
  checked INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_recipe_ingredients_recipe ON recipe_ingredients(recipe_id);
CREATE INDEX IF NOT EXISTS idx_recipe_ingredients_trip ON recipe_ingredients(trip_id);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'expense',
  payer_person_id TEXT NOT NULL REFERENCES people(id) ON DELETE RESTRICT,
  recipient_person_id TEXT REFERENCES people(id) ON DELETE RESTRICT,
  description TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  paid_date TEXT NOT NULL DEFAULT '',
  split_everyone INTEGER NOT NULL DEFAULT 1,
  splits_json TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_expenses_trip ON expenses(trip_id);

CREATE TABLE IF NOT EXISTS expense_participants (
  expense_id TEXT NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  PRIMARY KEY (expense_id, person_id)
);

CREATE TABLE IF NOT EXISTS settlement_checks (
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  from_person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  to_person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL,
  paid_at TEXT NOT NULL,
  PRIMARY KEY (trip_id, from_person_id, to_person_id)
);
`;

function ensureColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function openDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    // Owner-only: the database holds contacts and Venmo handles.
    fs.mkdirSync(path.dirname(dbPath), { recursive: true, mode: 0o700 });
  }
  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA_SQL);

  // Idempotent column migrations for existing databases
  ensureColumn(db, 'trips', 'theme', "TEXT NOT NULL DEFAULT 'pine'");
  ensureColumn(db, 'stays', 'image_url', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'people', 'dietary', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'meals', 'meal_date', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'meals', 'meal_type', "TEXT NOT NULL DEFAULT 'Dinner'");
  ensureColumn(db, 'trips', 'packing_shared', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'trips', 'packing_individual', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'activities', 'notes', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'carpools', 'direction', "TEXT NOT NULL DEFAULT 'there'");
  ensureColumn(db, 'carpools', 'name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'carpools', 'riders_json', 'TEXT');
  for (const field of ['airlines', 'stops', 'duration']) {
    ensureColumn(db, 'flights', field, "TEXT NOT NULL DEFAULT ''");
  }
  ensureColumn(db, 'trips', 'flights_enabled', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'trips', 'flights_finalized', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'trips', 'beds_enabled', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'trips', 'beds_json', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'expenses', 'kind', "TEXT NOT NULL DEFAULT 'expense'");
  ensureColumn(db, 'expenses', 'recipient_person_id', 'TEXT REFERENCES people(id) ON DELETE RESTRICT');
  ensureColumn(db, 'expenses', 'paid_date', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'expenses', 'splits_json', "TEXT NOT NULL DEFAULT ''");
  migrateLegacyCarpools(db);

  return db;
}

function parseNames(json: string): string[] {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Cars used to be one record for both legs (driver, passengers, departing from,
 * leave and return times). Each legacy car (riders_json IS NULL) becomes a
 * "there" car and a "back" car with the same people. The departure spot goes on
 * the driver's seat note and the times go into the car notes. Old columns are
 * left in place, so nothing is lost.
 */
export function migrateLegacyCarpools(db: DatabaseSync): number {
  const legacy = db
    .prepare(
      `SELECT id, trip_id, driver_name, departing_from, departure_time, return_time, seats,
              passengers_json, notes, created_at
       FROM carpools WHERE riders_json IS NULL`,
    )
    .all() as Array<{
    id: string;
    trip_id: string;
    driver_name: string;
    departing_from: string;
    departure_time: string;
    return_time: string;
    seats: number;
    passengers_json: string;
    notes: string;
    created_at: string;
  }>;
  if (legacy.length === 0) return 0;

  const update = db.prepare(
    "UPDATE carpools SET direction = 'there', riders_json = ?, notes = ?, seats = ? WHERE id = ?",
  );
  const insert = db.prepare(
    `INSERT INTO carpools (id, trip_id, driver_name, departing_from, departure_time, return_time,
       seats, passengers_json, notes, created_at, direction, name, riders_json)
     VALUES (?, ?, ?, '', '', '', ?, '[]', ?, ?, 'back', '', ?)`,
  );
  const join = (...parts: string[]) => parts.map((p) => p.trim()).filter(Boolean).join('\n');

  withTransaction(db, () => {
    for (const car of legacy) {
      const passengers = parseNames(car.passengers_json);
      const riders = [
        { name: car.driver_name, note: car.departing_from },
        ...passengers.map((name) => ({ name, note: '' })),
      ];
      // `seats` counted passenger seats; keep the open ones as empty rows.
      while (riders.length < car.seats + 1 && riders.length < 16) riders.push({ name: '', note: '' });
      const ridersJson = JSON.stringify(riders);
      const thereNotes = join(car.departure_time && `Leaving ${car.departure_time}`, car.notes);
      const backNotes = join(car.return_time && `Returning ${car.return_time}`, car.notes);
      update.run(ridersJson, thereNotes, riders.length, car.id);
      insert.run(
        crypto.randomUUID(),
        car.trip_id,
        car.driver_name,
        riders.length,
        backNotes,
        car.created_at,
        ridersJson,
      );
    }
  });
  return legacy.length;
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createApp } from '../src/server/app.js';
import { backupActiveTrips } from '../src/server/backup.js';
import { loadConfig } from '../src/server/config.js';
import { openDatabase } from '../src/server/db.js';
import type { TripState } from '../src/shared/types.js';

function createTestHarness() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' }) as { kty: string; n: string; e: string };

  const team = 'example-team';
  const aud = 'test-cabin-aud';
  const adminEmail = 'owner@example.com';

  const config = loadConfig({
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: '3847',
    BASE_URL: 'http://127.0.0.1:3847',
    APP_SECRET: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    CF_ACCESS_TEAM: team,
    CF_ACCESS_AUD: aud,
    ADMIN_EMAIL: adminEmail,
    DEV_BYPASS_AUTH: 'false',
  });

  const db = openDatabase(':memory:');
  const app = createApp({
    db,
    config,
    staticDir: '/nonexistent',
    jwksFetcher: async () => [{ ...jwk, kid: 'k1', alg: 'RS256' }],
  });

  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'k1' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      iss: `https://${team}.cloudflareaccess.com`,
      aud: [aud],
      exp: Math.floor(Date.now() / 1000) + 3600,
      email: adminEmail,
    }),
  ).toString('base64url');
  const sig = crypto
    .sign('RSA-SHA256', Buffer.from(`${header}.${payload}`, 'ascii'), privateKey)
    .toString('base64url');
  const adminJwt = `${header}.${payload}.${sig}`;

  return { app, db, config, adminJwt };
}

function extractCookiePair(res: Response, name: string): string {
  const setCookies = res.headers.getSetCookie();
  for (const sc of setCookies) {
    if (sc.startsWith(`${name}=`)) {
      return sc.split(';')[0]!;
    }
  }
  throw new Error(`Cookie ${name} not found in Set-Cookie`);
}

describe('Cabin Trip Planner API end-to-end', () => {
  it('redirects / to /admin, enforces Cloudflare Access JWT on /api/admin, and simple password on /<slug>', async () => {
    const { app, db, adminJwt } = createTestHarness();
    try {
      // Root `/` redirects cleanly to `/admin`
      const rootRes = await app.request('/');
      assert.equal(rootRes.status, 302);
      assert.equal(rootRes.headers.get('location'), '/admin');

      // Unauthenticated admin list -> 401
      const unauth = await app.request('/api/admin/trips');
      assert.equal(unauth.status, 401);

      // Authenticated admin via Cloudflare Access JWT creates a trip
      const createRes = await app.request('/api/admin/trips', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cf-Access-Jwt-Assertion': adminJwt,
        },
        body: JSON.stringify({
          slug: 'tahoe-2027',
          title: 'Tahoe Cabin 2027',
          password: 'cedar-snow-27',
          originCity: 'San Francisco, CA',
        }),
      });
      assert.equal(createRes.status, 201);
      const created = (await createRes.json()) as { id: string; slug: string };

      // Guest gate needs NO Cloudflare Access JWT
      const gateRes = await app.request('/api/trips/tahoe-2027/gate');
      assert.equal(gateRes.status, 200);
      const gate = (await gateRes.json()) as { title: string; authenticated: boolean };
      assert.equal(gate.title, 'Tahoe Cabin 2027');
      assert.equal(gate.authenticated, false);

      const lockedState = await app.request('/api/trips/tahoe-2027/state');
      assert.equal(lockedState.status, 401);

      const goodUnlock = await app.request('/api/trips/tahoe-2027/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'cedar-snow-27' }),
      });
      assert.equal(goodUnlock.status, 200);
      const guestCookie = extractCookiePair(goodUnlock, 'cabin_trips');

      // Setting check-in / check-out dates auto-generates dinner meals for each night
      const detailsRes = await app.request('/api/trips/tahoe-2027/details', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
        body: JSON.stringify({ startDate: '2027-01-15', endDate: '2027-01-18', theme: 'coastal' }),
      });
      assert.equal(detailsRes.status, 200);

      const p1Res = await app.request('/api/trips/tahoe-2027/people', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
        body: JSON.stringify({
          name: 'Alice',
          contact: '555-1111',
          venmo: '@alice-pay',
          dietary: 'No shellfish',
        }),
      });
      assert.equal(p1Res.status, 201);
      const p1 = (await p1Res.json()) as { id: string };

      const p2Res = await app.request('/api/trips/tahoe-2027/people', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
        body: JSON.stringify({ name: 'Bob', likelihood: 80, dietary: 'Vegetarian' }),
      });
      assert.equal(p2Res.status, 201);
      const p2 = (await p2Res.json()) as { id: string };

      const carRes = await app.request('/api/trips/tahoe-2027/carpools', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
        body: JSON.stringify({
          direction: 'there',
          name: 'Subaru',
          riders: [
            { name: 'Alice', note: 'SF' },
            { name: 'Bob', note: 'Oakland BART' },
            { name: '', note: '' },
          ],
          notes: 'Leaving Fri 2pm',
        }),
      });
      assert.equal(carRes.status, 201);
      const emptyCarRes = await app.request('/api/trips/tahoe-2027/carpools', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
        body: JSON.stringify({ direction: 'back' }),
      });
      assert.equal(emptyCarRes.status, 201);
      const emptyCar = (await emptyCarRes.json()) as { id: string };
      const growRes = await app.request(`/api/trips/tahoe-2027/carpools/${emptyCar.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
        body: JSON.stringify({ riders: [{ name: 'Bob' }, { name: 'Alice', note: 'Home' }] }),
      });
      assert.equal(growRes.status, 200);

      const recRes = await app.request('/api/trips/tahoe-2027/recipes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
        body: JSON.stringify({
          name: 'Risotto',
          scale: 2,
          ingredients: [
            { name: 'Arborio rice', quantity: 2, unit: 'cup' },
            { name: 'Garlic', quantity: 4, unit: 'clove' },
          ],
        }),
      });
      assert.equal(recRes.status, 201);

      const miscRes = await app.request('/api/trips/tahoe-2027/groceries/misc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
        body: JSON.stringify({ name: 'ice', quantity: 2, unit: 'bag' }),
      });
      assert.equal(miscRes.status, 201);

      const expRes = await app.request('/api/trips/tahoe-2027/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
        body: JSON.stringify({
          payerPersonId: p1.id,
          description: 'Groceries',
          amountCents: 12000,
          splitEveryone: true,
          participantIds: [],
        }),
      });
      assert.equal(expRes.status, 201);

      const chkRes = await app.request('/api/trips/tahoe-2027/settlements/check', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
        body: JSON.stringify({
          fromPersonId: p2.id,
          toPersonId: p1.id,
          amountCents: 6000,
          paid: true,
        }),
      });
      assert.equal(chkRes.status, 200);

      const stateRes = await app.request('/api/trips/tahoe-2027/state', {
        headers: { Cookie: guestCookie },
      });
      assert.equal(stateRes.status, 200);
      const state = (await stateRes.json()) as TripState;
      assert.equal(state.trip.theme, 'coastal');
      assert.equal(state.meals.length, 3);
      assert.equal(state.people[0]?.likelihood, 100); // default likelihood
      assert.equal(state.people[0]?.dietary, 'No shellfish');
      assert.equal(state.carpools.length, 2);
      const there = state.carpools.find((c) => c.direction === 'there')!;
      assert.equal(there.name, 'Subaru');
      assert.equal(there.riders.length, 3);
      const back = state.carpools.find((c) => c.direction === 'back')!;
      assert.deepEqual(back.riders, [
        { name: 'Bob', note: '' },
        { name: 'Alice', note: 'Home' },
      ]);
      assert.equal(state.recipes.length, 2);
      assert.equal(state.recipes[1]?.name, 'Misc');
      assert.equal(state.settlementChecks.length, 1);

      // Existing expenses can be edited in place, including the split
      const expenseId = state.expenses[0]!.id;
      const editExpense = (body: object) =>
        app.request(`/api/trips/tahoe-2027/expenses/${expenseId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
          body: JSON.stringify({ payerPersonId: p1.id, description: 'Groceries', ...body }),
        });
      const splitRes = await editExpense({
        amountCents: 9000,
        splitEveryone: false,
        participantIds: [p2.id],
      });
      assert.equal(splitRes.status, 200);
      const edited = (await (
        await app.request('/api/trips/tahoe-2027/state', { headers: { Cookie: guestCookie } })
      ).json()) as TripState;
      assert.deepEqual(edited.expenses[0]?.participantIds, [p2.id]);
      // Ratio weights survive a round trip, even when a share rounds to 0%
      const ratioSplits = [
        { personId: p1.id, percent: 100, weight: 99_999, basis: 'ratio' },
        { personId: p2.id, percent: 0, weight: 1, basis: 'ratio' },
      ];
      const ratioRes = await editExpense({ amountCents: 12400, splitEveryone: true, splits: ratioSplits });
      assert.equal(ratioRes.status, 200);
      const ratioState = (await (
        await app.request('/api/trips/tahoe-2027/state', { headers: { Cookie: guestCookie } })
      ).json()) as TripState;
      assert.deepEqual(ratioState.expenses[0]?.splits, ratioSplits);
      const backRes = await editExpense({ amountCents: 12400, splitEveryone: true, participantIds: [] });
      assert.equal(backRes.status, 200);

      // Changing who settles up through records paid transfers as expenses and resets checks
      const hubRes = await app.request('/api/trips/tahoe-2027/settlements/hub', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
        body: JSON.stringify({ personId: p2.id }),
      });
      assert.equal(hubRes.status, 200);
      const afterHub = (await (
        await app.request('/api/trips/tahoe-2027/state', { headers: { Cookie: guestCookie } })
      ).json()) as TripState;
      assert.equal(afterHub.trip.settlementHubPersonId, p2.id);
      assert.equal(afterHub.settlementChecks.length, 0);
      assert.deepEqual(
        afterHub.expenses.map((e) => [e.description, e.amountCents, e.payerPersonId, e.participantIds]),
        [
          ['Settle-up: Bob → Alice', 6000, p2.id, [p1.id]],
          ['Groceries', 12400, p1.id, []],
        ],
      );

      // Beds tab is off by default; turning it on keeps a plain table
      assert.equal(afterHub.trip.bedsEnabled, false);
      assert.deepEqual(afterHub.trip.beds.columns, ['Bed', 'Room', 'Who', 'Notes']);
      const bedsRes = await app.request('/api/trips/tahoe-2027/details', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
        body: JSON.stringify({
          bedsEnabled: true,
          beds: {
            columns: ['Bed', 'Who', 'Size'],
            rows: [['Loft', 'Alice'], ['Couch', 'Bob', 'Full', 'extra']],
            widths: [220, null],
          },
        }),
      });
      assert.equal(bedsRes.status, 200);

      // Day-by-day schedule
      const schedRes = await app.request('/api/trips/tahoe-2027/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
        body: JSON.stringify({ day: '2027-01-16', time: '9am', text: 'Pancakes' }),
      });
      assert.equal(schedRes.status, 201);
      const sched = (await schedRes.json()) as { id: string };
      const badSched = await app.request('/api/trips/tahoe-2027/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
        body: JSON.stringify({ day: 'Saturday', text: 'Hike' }),
      });
      assert.equal(badSched.status, 400);
      await app.request(`/api/trips/tahoe-2027/schedule/${sched.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
        body: JSON.stringify({ time: '9:30am' }),
      });
      const withExtras = (await (
        await app.request('/api/trips/tahoe-2027/state', { headers: { Cookie: guestCookie } })
      ).json()) as TripState;
      assert.equal(withExtras.trip.bedsEnabled, true);
      assert.deepEqual(withExtras.trip.beds, {
        columns: ['Bed', 'Who', 'Size'],
        rows: [
          ['Loft', 'Alice', ''],
          ['Couch', 'Bob', 'Full'],
        ],
        widths: [220, null, null],
      });
      assert.deepEqual(
        withExtras.schedule.map((i) => [i.day, i.time, i.text]),
        [['2027-01-16', '9:30am', 'Pancakes']],
      );

      // Renaming a crew member follows through to meals and carpools
      const mealId = afterHub.meals[0]!.id;
      await app.request(`/api/trips/tahoe-2027/meals/${mealId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
        body: JSON.stringify({ leadChef: 'Bob', sousChef: 'Alice, Bob', cleaners: 'Bob' }),
      });
      const renameRes = await app.request(`/api/trips/tahoe-2027/people/${p2.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
        body: JSON.stringify({ name: 'Robert' }),
      });
      assert.equal(renameRes.status, 200);
      const renamed = (await (
        await app.request('/api/trips/tahoe-2027/state', { headers: { Cookie: guestCookie } })
      ).json()) as TripState;
      const meal = renamed.meals.find((m) => m.id === mealId)!;
      assert.deepEqual([meal.leadChef, meal.sousChef, meal.cleaners], ['Robert', 'Alice, Robert', 'Robert']);
      assert.deepEqual(
        renamed.carpools.map((c) => c.riders.map((r) => r.name)),
        [
          ['Alice', 'Robert', ''],
          ['Robert', 'Alice'],
        ],
      );

      // Daily backups run from the start date to 3 days after the end date, once per day
      const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabin-backup-'));
      try {
        const during = new Date('2027-01-16T12:00:00');
        assert.equal(backupActiveTrips(db, backupDir, new Date('2027-01-14T12:00:00')).length, 0);
        const [file] = backupActiveTrips(db, backupDir, during);
        assert.equal(file, path.join(backupDir, 'tahoe-2027', '2027-01-16.json'));
        assert.equal(JSON.parse(fs.readFileSync(file!, 'utf8')).expenses.length, 2);
        assert.equal(backupActiveTrips(db, backupDir, during).length, 0);
        assert.equal(backupActiveTrips(db, backupDir, new Date('2027-01-21T12:00:00')).length, 1);
        assert.equal(backupActiveTrips(db, backupDir, new Date('2027-01-22T12:00:00')).length, 0);
      } finally {
        fs.rmSync(backupDir, { recursive: true, force: true });
      }

      // Admin with CF_Authorization cookie auto-enters trip without password
      const adminTripRes = await app.request('/api/trips/tahoe-2027/state', {
        headers: { Cookie: `CF_Authorization=${adminJwt}` },
      });
      assert.equal(adminTripRes.status, 200);

      // Rotating password immediately invalidates old guest cookie
      const rotateRes = await app.request(`/api/admin/trips/${created.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Cf-Access-Jwt-Assertion': adminJwt,
        },
        body: JSON.stringify({ password: 'new-password-99' }),
      });
      assert.equal(rotateRes.status, 200);

      const revokedState = await app.request('/api/trips/tahoe-2027/state', {
        headers: { Cookie: guestCookie },
      });
      assert.equal(revokedState.status, 401);

      // Cross-origin & unsafe URL checks
      const csrfRes = await app.request('/api/admin/trips', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cf-Access-Jwt-Assertion': adminJwt,
          Origin: 'https://evil.example.com',
          Host: 'cabin.example.com',
        },
        body: JSON.stringify({ slug: 'x-trip', title: 'Bad', password: 'abc' }),
      });
      assert.equal(csrfRes.status, 403);

      const xssStay = await app.request('/api/trips/tahoe-2027/stays', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cf-Access-Jwt-Assertion': adminJwt,
        },
        body: JSON.stringify({ name: 'Bad Link', url: 'javascript:alert(1)' }),
      });
      assert.equal(xssStay.status, 400);
    } finally {
      db.close();
    }
  });

  it('only lets the admin trigger a site update, and it is off outside production', async () => {
    const { app, db, adminJwt } = createTestHarness();
    try {
      const anon = await app.request('/api/admin/site-update', {
        method: 'POST',
        headers: { Origin: 'http://127.0.0.1:3847' },
      });
      assert.equal(anon.status, 401);
      const admin = await app.request('/api/admin/site-update', {
        method: 'POST',
        headers: { Origin: 'http://127.0.0.1:3847', 'Cf-Access-Jwt-Assertion': adminJwt },
      });
      assert.equal(admin.status, 409);
      assert.match(((await admin.json()) as { error: string }).error, /turned off/);
      const status = await app.request('/api/admin/site-update', {
        headers: { 'Cf-Access-Jwt-Assertion': adminJwt },
      });
      assert.equal(((await status.json()) as { enabled: boolean }).enabled, false);
    } finally {
      db.close();
    }
  });

  it('lets anyone with the link into a trip that has no password, and enforces 10+ chars otherwise', async () => {
    const { app, db, adminJwt } = createTestHarness();
    const adminPost = (path: string, method: string, body: unknown) =>
      app.request(path, {
        method,
        headers: { 'Content-Type': 'application/json', 'Cf-Access-Jwt-Assertion': adminJwt },
        body: JSON.stringify(body),
      });
    try {
      const shortPw = await adminPost('/api/admin/trips', 'POST', {
        slug: 'short-pw',
        title: 'Short',
        password: 'too-short',
      });
      assert.equal(shortPw.status, 400);

      const openRes = await adminPost('/api/admin/trips', 'POST', {
        slug: 'open-trip-k3x9q2m7p1zd',
        title: 'Open Trip',
        password: '',
      });
      assert.equal(openRes.status, 201);
      const { id } = (await openRes.json()) as { id: string };

      const gate = (await (await app.request('/api/trips/open-trip-k3x9q2m7p1zd/gate')).json()) as {
        authenticated: boolean;
      };
      assert.equal(gate.authenticated, true);
      assert.equal((await app.request('/api/trips/open-trip-k3x9q2m7p1zd/state')).status, 200);

      const list = (await (
        await app.request('/api/admin/trips', { headers: { 'Cf-Access-Jwt-Assertion': adminJwt } })
      ).json()) as { trips: Array<{ id: string; password: string }> };
      assert.equal(list.trips.find((t) => t.id === id)?.password, '');

      // Adding a password locks it; removing it opens it again
      assert.equal((await adminPost(`/api/admin/trips/${id}`, 'PATCH', { password: 'pine-ridge-42' })).status, 200);
      assert.equal((await app.request('/api/trips/open-trip-k3x9q2m7p1zd/state')).status, 401);
      assert.equal((await adminPost(`/api/admin/trips/${id}`, 'PATCH', { password: '' })).status, 200);
      assert.equal((await app.request('/api/trips/open-trip-k3x9q2m7p1zd/state')).status, 200);
    } finally {
      db.close();
    }
  });

  it('keeps activity notes and the shared / individual packing lists', async () => {
    const { app, db, adminJwt } = createTestHarness();
    const req = (path: string, method: string, body?: unknown) =>
      app.request(path, {
        method,
        headers: { 'Content-Type': 'application/json', 'Cf-Access-Jwt-Assertion': adminJwt },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const state = async () =>
      (await (await req('/api/trips/bring-trip/state', 'GET')).json()) as TripState;
    try {
      assert.equal(
        (await req('/api/admin/trips', 'POST', { slug: 'bring-trip', title: 'Bring', password: '' })).status,
        201,
      );

      const act = (await (
        await req('/api/trips/bring-trip/activities', 'POST', { text: 'Hike' })
      ).json()) as { id: string };
      assert.equal((await state()).activities[0]!.notes, '');
      const notes = 'Meet at 9.\nMap: https://example.com/trail';
      assert.equal((await req(`/api/trips/bring-trip/activities/${act.id}`, 'PATCH', { notes })).status, 200);
      assert.equal((await state()).activities[0]!.notes, notes);

      let trip = (await state()).trip;
      assert.equal(trip.packingShared, '');
      assert.equal(trip.packingIndividual, '');
      const shared = '# Kitchen\nCast iron pan - Alice';
      assert.equal((await req('/api/trips/bring-trip/details', 'PATCH', { packingShared: shared })).status, 200);
      assert.equal(
        (await req('/api/trips/bring-trip/details', 'PATCH', { packingIndividual: 'Swimsuit' })).status,
        200,
      );
      trip = (await state()).trip;
      assert.equal(trip.packingShared, shared);
      assert.equal(trip.packingIndividual, 'Swimsuit');
    } finally {
      db.close();
    }
  });
});

it('keeps independent flights and crew tags through finalizing, disabling and reopening', async () => {
  const { app, db, adminJwt } = createTestHarness();
  const request = async (path: string, method: string, body?: unknown, status = 200) => {
    const response = await app.request('/api/' + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(path.startsWith('admin/') ? { 'Cf-Access-Jwt-Assertion': adminJwt } : {}),
      },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, status, method + ' ' + path + ' ' + JSON.stringify(data));
    return data;
  };
  try {
    const { id } = await request('admin/trips', 'POST', { slug: 'ski', title: 'Ski' }, 201);
    const settings = 'admin/trips/' + id;
    const flights = 'trips/ski/flights';
    const state = (): Promise<TripState> => request('trips/ski/state', 'GET');
    const option = { direction: 'there', origin: 'JFK', destination: 'DEN', departure: '2027-01-02T10:30' };
    assert.equal((await state()).trip.flightsEnabled, false);
    const extract = flights + '/extract';
    const link = { url: 'https://example.org/?from=JFK&to=DEN&date=2027-01-02', direction: 'there' };
    await request(extract, 'POST', link, 409);
    await request(flights, 'POST', option, 409);
    await request(settings, 'PATCH', { flightsEnabled: true });
    await request(extract, 'POST', { ...link, url: 'javascript:alert(1)' }, 400);
    assert.deepEqual((await request(extract, 'POST', link)).extracted, {
      origin: 'JFK', destination: 'DEN', departureDate: '2027-01-02',
    });
    assert.deepEqual((await state()).flights, []);
    await request(settings, 'PATCH', { flightsFinalized: true }, 400);
    await request(flights, 'POST', {}, 400);
    await request(flights, 'POST', { departure: '29:00' }, 400);
    const draft = await request(flights, 'POST', { url: link.url }, 201);
    assert.equal((await state()).flights[0]?.departure, '');
    await request(flights + '/' + draft.id, 'PUT', {
      departure: '2027-01-13', arrival: '05:50', stops: 'LAX',
      duration: '16 hr 15 min', airlines: 'United + Air New Zealand',
    });
    const partial = (await state()).flights[0]!;
    assert.equal(partial.departure, '2027-01-13');
    assert.equal(partial.arrival, '05:50');
    assert.equal(partial.stops, 'LAX');
    assert.equal(partial.duration, '16 hr 15 min');
    assert.equal(partial.airlines, 'United + Air New Zealand');
    await request(flights + '/' + draft.id, 'DELETE');
    const alice = await request('trips/ski/people', 'POST', { name: 'Alice' }, 201);
    const bob = await request('trips/ski/people', 'POST', { name: 'Bob' }, 201);
    await request('admin/trips', 'POST', { slug: 'sea', title: 'Sea', flightsEnabled: true }, 201);
    await request('trips/sea/flights', 'POST', { ...option, passengerIds: [alice.id] }, 400);
    await request(flights, 'POST', { ...option, url: 'javascript:alert(1)' }, 400);
    const out = await request(flights, 'POST', { ...option, passengerIds: [alice.id] }, 201);
    const alt = await request(flights, 'POST', { ...option, origin: 'BOS' }, 201);
    const home = await request(flights, 'POST', {
      ...option, direction: 'back', origin: 'DEN', destination: 'JFK',
      departure: '2027-01-05T10:00', passengerIds: [alice.id, bob.id],
    }, 201);
    await request('trips/sea/flights/' + out.id, 'PATCH', { selected: true }, 404);
    for (const flight of [out, home]) {
      await request(flights + '/' + flight.id, 'PATCH', { selected: true });
    }
    await request(flights + '/' + out.id, 'PUT', { ...option, passengerIds: [bob.id] });
    await request(settings, 'PATCH', { flightsFinalized: true });
    await request(extract, 'POST', link, 409);
    const chosen = (await state()).flights;
    assert.deepEqual(chosen.map(f => f.id), [out.id, home.id]);
    assert.deepEqual(chosen[0]?.passengerIds, [bob.id]);
    assert.deepEqual(new Set(chosen[1]?.passengerIds), new Set([alice.id, bob.id]));
    await request(flights + '/' + out.id, 'DELETE', undefined, 409);
    await request(settings, 'PATCH', { flightsEnabled: false });
    assert.deepEqual((await state()).flights, []);
    await request(settings, 'PATCH', { flightsEnabled: true, flightsFinalized: false });
    assert.equal((await state()).flights.length, 3);
    await request(flights + '/' + alt.id, 'DELETE');
    await request('trips/ski/people/' + bob.id, 'DELETE');
    assert.deepEqual((await state()).flights.map(f => f.passengerIds), [[], [alice.id]]);
  } finally {
    db.close();
  }
});

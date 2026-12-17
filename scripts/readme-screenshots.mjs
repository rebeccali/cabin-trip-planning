#!/usr/bin/env node
/**
 * Regenerates the README screenshots in docs/screenshots/.
 *
 * Boots the built server on a throwaway SQLite DB, seeds a fictional demo event
 * ("Snowed-In New Year's 2027", eight friends at a Lake Tahoe cabin) through the public
 * API, and captures every tab on desktop plus a few phone views.
 *
 * Usage:
 *   npm run build && npm run screenshots
 *   CHROME_PATH=/usr/bin/google-chrome npm run screenshots   # use a local Chrome
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const OUT_DIR = path.resolve('docs/screenshots');
const SLUG = 'tahoe-new-years-demo';
const DESKTOP = { width: 1280, height: 860 };
const PHONE = { width: 390, height: 844 };
const MAX_DESKTOP_HEIGHT = 1500;

async function api(baseUrl, method, url, body) {
  const res = await fetch(`${baseUrl}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  assert.ok(res.ok, `${method} ${url} failed with ${res.status}: ${await res.clone().text()}`);
  return res.status === 204 ? null : res.json();
}

async function waitForHealth(baseUrl, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${baseUrl}/health`)).ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Server failed to become healthy at ${baseUrl}`);
}

async function seedDemoEvent(baseUrl) {
  const post = (url, body) => api(baseUrl, 'POST', `/api/trips/${SLUG}${url}`, body);
  const patch = (url, body) => api(baseUrl, 'PATCH', `/api/trips/${SLUG}${url}`, body);

  // A second, earlier trip so the admin dashboard shows more than one event.
  await api(baseUrl, 'POST', '/api/admin/trips', {
    slug: 'joshua-tree-birthday-demo',
    title: "Maya's 30th · Joshua Tree",
    originCity: 'Los Angeles, CA',
  });
  const birthday = (url, body) => api(baseUrl, 'POST', `/api/trips/joshua-tree-birthday-demo${url}`, body);
  await api(baseUrl, 'PATCH', '/api/trips/joshua-tree-birthday-demo/details', {
    startDate: '2027-03-12',
    endDate: '2027-03-14',
    address: 'Joshua Tree, CA',
    theme: 'desert',
  });
  await birthday('/stays', { name: 'Desert Moon Ranch House', location: 'Joshua Tree, CA', priceTotalCents: 96000, maxGuests: 8 });
  await birthday('/stays', { name: 'Starlight Dome + Cowboy Tub', location: 'Yucca Valley, CA', priceTotalCents: 112000, maxGuests: 6 });
  for (const name of ['Maya', 'Leo', 'Ines', 'Kofi', 'Wren']) await birthday('/people', { name });
  await birthday('/activities', { text: 'Sunrise hike to Ryan Mountain', addedBy: 'Leo' });

  await api(baseUrl, 'POST', '/api/admin/trips', {
    slug: SLUG,
    title: "Snowed-In New Year's 2027",
    originCity: 'San Francisco, CA',
    flightsEnabled: true,
  });

  // --- Stays to compare ---
  const stays = [];
  for (const stay of [
    {
      name: 'Cedar Ridge A-Frame',
      location: 'Truckee, CA',
      priceTotalCents: 268000,
      pricePerNightCents: 67000,
      datesText: 'Dec 30 – Jan 3',
      distanceFromOrigin: '3h 10m · 185 mi',
      distanceMinutes: 190,
      bedrooms: 4,
      beds: 6,
      bathrooms: 3,
      maxGuests: 10,
      hasHotTub: true,
      hasSauna: true,
      notes: 'Wood stove, big dining table, 10 min to Northstar. AWD recommended.',
    },
    {
      name: 'Lakeview Lodge with Game Room',
      location: 'Tahoe City, CA',
      priceTotalCents: 312000,
      pricePerNightCents: 78000,
      datesText: 'Dec 30 – Jan 3',
      distanceFromOrigin: '3h 25m · 195 mi',
      distanceMinutes: 205,
      bedrooms: 5,
      beds: 7,
      bathrooms: 3.5,
      maxGuests: 12,
      hasHotTub: true,
      hasSauna: false,
      notes: 'Pool table and lake views. Steep driveway, chains required in storms.',
    },
    {
      name: 'Pine Hollow Cabin',
      location: 'South Lake Tahoe, CA',
      priceTotalCents: 198000,
      pricePerNightCents: 49500,
      datesText: 'Dec 30 – Jan 3',
      distanceFromOrigin: '3h 35m · 190 mi',
      distanceMinutes: 215,
      bedrooms: 3,
      beds: 5,
      bathrooms: 2,
      maxGuests: 8,
      hasHotTub: false,
      hasSauna: false,
      notes: 'Cheapest, but tight for eight. Walkable to Heavenly gondola.',
    },
  ]) {
    stays.push(await post('/stays', stay));
  }

  // --- Crew ---
  const crew = [
    { name: 'Rosa', contact: '555-0142', venmo: 'rosa-m', dietary: '', likelihood: 100 },
    { name: 'Dev', contact: 'dev@example.com', venmo: 'dev-k', dietary: 'Vegetarian', likelihood: 100 },
    { name: 'Priya', contact: '555-0177', venmo: 'priya-s', dietary: 'No shellfish', likelihood: 100 },
    { name: 'Marcus', contact: '555-0109', venmo: 'marcus-t', dietary: '', likelihood: 90 },
    { name: 'Hana', contact: 'hana@example.com', venmo: 'hana-y', dietary: 'Gluten-free', likelihood: 100 },
    { name: 'Theo', contact: '555-0165', venmo: 'theo-b', dietary: '', likelihood: 75 },
    { name: 'Jules', contact: '555-0123', venmo: 'jules-r', dietary: 'Vegan', likelihood: 100 },
    { name: 'Sam', contact: 'sam@example.com', venmo: 'sam-w', dietary: '', likelihood: 50 },
  ];
  const people = {};
  for (const person of crew) people[person.name] = await post('/people', person);

  await patch('/details', {
    startDate: '2026-12-30',
    endDate: '2027-01-03',
    address: '1234 Cedar Ridge Rd, Truckee, CA 96161',
    logisticsNotes:
      'Check-in 4pm Wed, checkout 11am Sun. Driveway fits 3 cars, the rest park on the street.\n' +
      'Door code goes out in the group chat the morning of. Bring chains!',
    theme: 'pine',
    settlementMode: 'hub',
    packingShared:
      '# Kitchen\nCast iron pan - Rosa\nCoffee grinder + beans - Dev\nStand mixer for the cake - Hana\n' +
      '# Fun\nBluetooth speaker - Marcus\nBoard games (Wingspan, Codenames) - Priya\nSparklers + champagne for midnight - Jules\n' +
      '# House\nExtra firewood - Theo\nFirst aid kit - Rosa',
    packingIndividual:
      'Warm layers + snow boots\nSwimsuit for the hot tub\nHeadlamp\nSki / snowboard gear (if renting, book by Dec 20)\nSomething sparkly for NYE',
    bedsEnabled: true,
    beds: {
      columns: ['Room', 'Bed', 'Who', 'Notes'],
      rows: [
        ['Primary', 'King', 'Rosa + Dev', 'Ensuite bath'],
        ['Loft', 'Queen', 'Priya + Marcus', 'Ladder access'],
        ['Bunk room', 'Bunk (top)', 'Theo', ''],
        ['Bunk room', 'Bunk (bottom)', 'Sam', 'Arriving Thu night'],
        ['Den', 'Queen sofa bed', 'Hana + Jules', 'Next to the wood stove'],
      ],
    },
  });

  // --- Flights (Hana and Jules fly in from Seattle) ---
  await post('/flights', {
    direction: 'there',
    origin: 'SEA',
    destination: 'RNO',
    airlines: 'Alaska',
    flightNumber: 'AS 1204',
    departure: '2026-12-30T09:15',
    arrival: '2026-12-30T11:05',
    duration: '1 hr 50 min',
    fare: '$189',
    notes: 'Marcus can grab them from Reno on his way up.',
    passengerIds: [people.Hana.id, people.Jules.id],
  });
  await post('/flights', {
    direction: 'there',
    origin: 'SEA',
    destination: 'RNO',
    airlines: 'Southwest',
    flightNumber: 'WN 2231',
    stops: 'OAK',
    departure: '2026-12-30T06:40',
    arrival: '2026-12-30T11:55',
    duration: '5 hr 15 min',
    fare: '$142',
  });
  await post('/flights', {
    direction: 'back',
    origin: 'RNO',
    destination: 'SEA',
    airlines: 'Alaska',
    flightNumber: 'AS 1211',
    departure: '2027-01-03T16:30',
    arrival: '2027-01-03T18:25',
    duration: '1 hr 55 min',
    fare: '$164',
    passengerIds: [people.Hana.id, people.Jules.id],
  });

  // --- Carpools ---
  await post('/carpools', {
    direction: 'there',
    name: "Rosa's Outback",
    riders: [
      { name: 'Rosa', note: 'Leaving the Mission Wed 11:00 AM' },
      { name: 'Dev', note: '' },
      { name: 'Priya', note: 'Pickup at Rockridge BART, about 11:30' },
      { name: '', note: '' },
    ],
    notes: 'AWD + chains. Grocery stop at Safeway in Truckee.',
  });
  await post('/carpools', {
    direction: 'there',
    name: "Marcus's 4Runner",
    riders: [
      { name: 'Marcus', note: 'Oakland, leaving 9:00 AM' },
      { name: 'Hana', note: 'Reno airport pickup, 11:15' },
      { name: 'Jules', note: 'Reno airport pickup, 11:15' },
      { name: 'Theo', note: 'Sacramento, on the way' },
    ],
    notes: 'Roof box for skis.',
  });
  await post('/carpools', {
    direction: 'back',
    name: "Rosa's Outback",
    riders: [
      { name: 'Rosa', note: '' },
      { name: 'Dev', note: '' },
      { name: 'Priya', note: '' },
      { name: 'Sam', note: 'Drop at Emeryville' },
    ],
    notes: 'Leaving Sun right after checkout.',
  });
  await post('/carpools', {
    direction: 'back',
    name: "Marcus's 4Runner",
    riders: [
      { name: 'Marcus', note: '' },
      { name: 'Hana', note: 'Reno airport by 2:30' },
      { name: 'Jules', note: 'Reno airport by 2:30' },
      { name: '', note: '' },
    ],
  });

  // --- Activities + schedule ---
  const activities = [
    {
      text: 'Ski day at Northstar',
      addedBy: 'Marcus',
      url: 'https://www.northstarcalifornia.com/',
      notes: 'Lift tickets are cheaper bought 7+ days ahead. Rentals at the village.',
    },
    {
      text: 'Snowshoe to Donner Lake overlook',
      addedBy: 'Priya',
      notes: 'About 4 miles round trip. Rent snowshoes in town the day before.',
    },
    { text: 'Hot tub + stargazing', addedBy: 'Jules', notes: 'Clear skies forecast for Thursday.' },
    { text: 'NYE dinner party + midnight toast', addedBy: 'Rosa', notes: 'Dress code: sparkly or flannel.' },
    { text: 'Board game tournament', addedBy: 'Dev', notes: 'Winner picks Saturday dinner music.' },
    { text: 'Sledding at Tahoe Donner', addedBy: 'Theo', notes: '' },
  ];
  for (const activity of activities) await post('/activities', activity);

  for (const [day, time, text] of [
    ['2026-12-30', '4 pm', 'Check in, unpack, light the stove'],
    ['2026-12-30', '7 pm', 'Taco night (Dev + Priya cooking)'],
    ['2026-12-31', '9 am', 'Ski day at Northstar, first chair crew leaves at 8'],
    ['2026-12-31', '7 pm', 'NYE dinner party'],
    ['2026-12-31', '11:55 pm', 'Sparklers + champagne on the deck'],
    ['2027-01-01', '11 am', 'Slow brunch'],
    ['2027-01-01', '2 pm', 'Snowshoe to Donner Lake overlook'],
    ['2027-01-01', '8 pm', 'Board game tournament'],
    ['2027-01-02', '10 am', 'Sledding at Tahoe Donner'],
    ['2027-01-02', '9 pm', 'Hot tub + stargazing'],
    ['2027-01-03', '10 am', 'Clean up, pack the cars'],
  ]) {
    await post('/schedule', { day, time, text });
  }

  // --- Meals (dinner slots are created from the trip dates) ---
  let state = await api(baseUrl, 'GET', `/api/trips/${SLUG}/state`);
  const dinners = state.meals.filter((m) => m.mealType === 'Dinner').sort((a, b) => a.mealDate.localeCompare(b.mealDate));
  const plans = [
    { dish: 'Build-your-own tacos', leadChef: 'Dev', sousChef: 'Priya', cleaners: 'Marcus, Theo' },
    { dish: 'NYE: braised short ribs + mushroom risotto', leadChef: 'Rosa', sousChef: 'Hana, Jules', cleaners: 'Dev, Sam' },
    { dish: 'Chili bar with cornbread', leadChef: 'Marcus', sousChef: 'Theo', cleaners: 'Rosa, Priya' },
    { dish: 'Homemade pizza night', leadChef: 'Hana', sousChef: 'Sam', cleaners: 'Jules, Dev' },
  ];
  const dinnerIds = [];
  for (const [i, meal] of dinners.entries()) {
    if (plans[i]) await patch(`/meals/${meal.id}`, plans[i]);
    dinnerIds.push(meal.id);
  }
  await post('/meals', { mealType: 'Brunch', mealLabel: 'Jan 1 · Brunch', mealDate: '2027-01-01', dish: 'Pancakes + bacon (and tofu scramble)', leadChef: 'Jules', cleaners: 'Hana' });

  await post('/recipes', {
    name: 'Build-your-own tacos',
    mealId: dinnerIds[0] ?? null,
    scale: 2,
    ingredients: [
      { name: 'corn tortillas', quantity: 24, unit: '' },
      { name: 'black beans', quantity: 2, unit: 'can' },
      { name: 'ground beef', quantity: 1, unit: 'lb' },
      { name: 'avocado', quantity: 3, unit: '' },
      { name: 'lime', quantity: 3, unit: '' },
      { name: 'cotija', quantity: 8, unit: 'oz' },
    ],
  });
  await post('/recipes', {
    name: 'Mushroom risotto',
    mealId: dinnerIds[1] ?? null,
    scale: 2,
    ingredients: [
      { name: 'arborio rice', quantity: 2, unit: 'cup' },
      { name: 'cremini mushrooms', quantity: 1, unit: 'lb' },
      { name: 'parmesan', quantity: 4, unit: 'oz' },
      { name: 'vegetable stock', quantity: 6, unit: 'cup' },
      { name: 'lime', quantity: 1, unit: '' },
    ],
  });
  for (const misc of [
    { name: 'ice', quantity: 3, unit: 'bag' },
    { name: 'coffee beans', quantity: 2, unit: 'lb' },
    { name: 'champagne', quantity: 4, unit: 'bottle' },
    { name: 'oat milk', quantity: 2, unit: 'carton' },
  ]) {
    await post('/groceries/misc', misc);
  }

  // --- Expenses, settled through Rosa ---
  const everyone = { splitEveryone: true, participantIds: [] };
  await post('/expenses', { payerPersonId: people.Rosa.id, description: 'Cabin rental (4 nights)', amountCents: 268000, ...everyone });
  await post('/expenses', { payerPersonId: people.Dev.id, description: 'Safeway groceries', amountCents: 41275, ...everyone });
  await post('/expenses', { payerPersonId: people.Marcus.id, description: 'Gas + chains', amountCents: 9840, ...everyone });
  await post('/expenses', {
    payerPersonId: people.Priya.id,
    description: 'Lift tickets (skiers only)',
    amountCents: 76500,
    splitEveryone: false,
    participantIds: [people.Priya.id, people.Marcus.id, people.Theo.id],
  });
  await post('/expenses', { payerPersonId: people.Jules.id, description: 'Champagne + sparklers', amountCents: 8600, ...everyone });
  await api(baseUrl, 'PUT', `/api/trips/${SLUG}/settlements/hub`, { personId: people.Rosa.id });

  return { stays, chosenStayId: stays[0].id };
}

async function shot(page, baseUrl, route, file, { maxHeight } = {}) {
  await page.goto(`${baseUrl}${route}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  // Demo screenshots shouldn't show the local-dev auth badge.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('span')) {
      if (el.textContent?.trim() === 'Local Dev Bypass') el.remove();
    }
  });
  const out = path.join(OUT_DIR, file);
  if (maxHeight) {
    // Crop to the bottom of the last visible content, not the min-h-screen background.
    const height = await page.evaluate(() => {
      let bottom = 0;
      for (const el of document.querySelectorAll('body *')) {
        if (el.children.length) continue;
        const r = el.getBoundingClientRect();
        if (r.width && r.height) bottom = Math.max(bottom, r.bottom + window.scrollY);
      }
      return Math.ceil(bottom + 48);
    });
    const width = page.viewportSize().width;
    await page.screenshot({ path: out, fullPage: true, clip: { x: 0, y: 0, width, height: Math.min(height, maxHeight) } });
  } else {
    await page.screenshot({ path: out });
  }
  console.log(`✔ ${path.relative(process.cwd(), out)}`);
}

async function main() {
  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    console.error('Playwright is required. Install with: npm i -D playwright && npx playwright install chromium');
    process.exit(1);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const port = 3948;
  const baseUrl = `http://127.0.0.1:${port}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trip-planner-shots-'));
  const server = spawn('node', ['dist/server/server/index.js'], {
    env: {
      ...process.env,
      NODE_ENV: 'development',
      DEV_BYPASS_AUTH: 'true',
      HOST: '127.0.0.1',
      PORT: String(port),
      BASE_URL: baseUrl,
      DATA_DIR: tmpDir,
      GEMINI_API_KEY: '',
    },
    stdio: 'pipe',
  });

  let browser;
  try {
    await waitForHealth(baseUrl);
    const { chosenStayId } = await seedDemoEvent(baseUrl);
    const setChosen = (id) => api(baseUrl, 'PATCH', `/api/trips/${SLUG}/details`, { chosenStayId: id });

    browser = await playwright.chromium.launch(
      process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
    );

    const desktop = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: 2 });
    const page = await desktop.newPage();
    await shot(page, baseUrl, '/admin', 'admin.png', { maxHeight: MAX_DESKTOP_HEIGHT });
    await setChosen(null);
    await shot(page, baseUrl, `/${SLUG}/stays`, 'stays.png', { maxHeight: MAX_DESKTOP_HEIGHT });
    await setChosen(chosenStayId);
    for (const tab of ['details', 'flights', 'carpool', 'activities', 'meals', 'packing', 'expenses', 'beds']) {
      await shot(page, baseUrl, `/${SLUG}/${tab}`, `${tab}.png`, { maxHeight: MAX_DESKTOP_HEIGHT });
    }
    await desktop.close();

    const phone = await browser.newContext({
      viewport: PHONE,
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
    });
    const phonePage = await phone.newPage();
    for (const tab of ['details', 'activities', 'expenses']) {
      await shot(phonePage, baseUrl, `/${SLUG}/${tab}`, `phone-${tab}.png`);
    }
    await phone.close();
  } finally {
    if (browser) await browser.close();
    server.kill('SIGTERM');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

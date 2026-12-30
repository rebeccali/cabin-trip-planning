#!/usr/bin/env node
/**
 * Mobile responsive CI check targeting Google Pixel 7a (412x915), iPhones (390x844, 375x667)
 * and iPad mini (768x1024).
 *
 * Boots the built production server on an ephemeral local port with a temporary SQLite DB,
 * seeds realistic trip data, and verifies across all views:
 *   - zero console errors or uncaught page errors
 *   - zero horizontal overflow (scrollWidth <= innerWidth)
 *   - key interactive elements stay within viewport bounds
 *   - every trip tab is visible on screen without scrolling the tab bar
 *
 * Usage:
 *   npm run build && npm run test:mobile
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEVICES = [
  { name: 'Google Pixel 7a', width: 412, height: 915, dpr: 2.625 },
  { name: 'iPhone 15 / 14', width: 390, height: 844, dpr: 3 },
  { name: 'iPhone SE', width: 375, height: 667, dpr: 2 },
  { name: 'iPad mini', width: 768, height: 1024, dpr: 2 },
];

async function waitForHealth(baseUrl, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Server failed to become healthy at ${baseUrl}`);
}

async function seedDemoTrip(baseUrl) {
  const post = async (url, body) => {
    const res = await fetch(`${baseUrl}${url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.ok(res.ok, `POST ${url} failed with ${res.status}`);
    return res.json();
  };

  await post('/api/admin/trips', {
    slug: 'mobile-ci',
    flightsEnabled: true,
    title: 'Tahoe Cabin Weekend 2027',
    password: 'pine-mobile-27',
    originCity: 'San Francisco, CA',
  });

  const stay = await post('/api/trips/mobile-ci/stays', {
    name: 'Cedar Ridge A-Frame with Hot Tub',
    url: 'https://www.airbnb.com/rooms/123456',
    priceTotalCents: 245000,
    pricePerNightCents: 81600,
    datesText: 'Jan 15–18',
    location: 'Truckee, CA · example.org/truckee',
    distanceFromOrigin: '3h 15m · 185 mi',
    bedrooms: 4,
    beds: 6,
    bathrooms: 2.5,
    maxGuests: 10,
    hasHotTub: true,
    hasSauna: true,
    notes: 'AWD recommended in winter. Road conditions: example.org/roads',
  });

  const p1 = await post('/api/trips/mobile-ci/people', {
    name: 'Alice',
    contact: '555-0101',
    venmo: 'alice-pay',
    dietary: 'No shellfish',
  });
  const p2 = await post('/api/trips/mobile-ci/people', {
    name: 'Bob',
    contact: 'bob@example.com',
    venmo: 'bob-v',
    dietary: 'Vegetarian',
  });

  await fetch(`${baseUrl}/api/trips/mobile-ci/details`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      startDate: '2027-01-15',
      endDate: '2027-01-18',
      address: '1234 Pine Ridge Rd, Truckee, CA 96161',
      logisticsNotes: 'Check-in at 4 pm. Cabin guide: https://example.com/cabin-guide',
      packingShared:
        '# Kitchen\nCast iron pan - Alice\nCoffee grinder (https://example.com/a-very-long-product-link-that-should-wrap-nicely-on-phones)\n# Fun\nBluetooth speaker - Bob',
      packingIndividual: 'Warm layers\nSwimsuit for the hot tub\nHeadlamp',
      // Beds on too, so the Stays view checks the 9-tab nav (two rows on phones).
      bedsEnabled: true,
      beds: {
        columns: ['Bed', 'Room', 'Who', 'Notes'],
        rows: [
          ['Queen', 'Loft', 'Alice', 'Ladder, not great for bad knees'],
          ['Bunk (top)', 'Kids room', 'Bob', ''],
        ],
      },
    }),
  });

  await post('/api/trips/mobile-ci/carpools', {
    direction: 'there',
    name: "Alice's Subaru",
    riders: [
      { name: 'Alice', note: 'San Francisco Mission, leaving Fri 2:00 PM' },
      { name: 'Bob', note: 'Oakland BART (MacArthur), about 2:30 PM' },
      { name: '', note: '' },
    ],
    notes: 'AWD + ski rack. Stopping in Truckee for groceries.',
  });

  await post('/api/trips/mobile-ci/carpools', {
    direction: 'back',
    riders: [{ name: 'Bob', note: '' }, { name: 'Alice', note: 'Drop at home' }],
    notes: 'Leaving Sun 11:00 AM',
  });

  for (const [time, text] of [
    ['9am', 'Pancakes'],
    ['', 'Snowshoe to the lake if the weather holds, bring microspikes and thermoses'],
    ['7:30 pm', 'Board games'],
  ]) {
    await post('/api/trips/mobile-ci/schedule', { day: '2027-01-16', time, text });
  }

  await post('/api/trips/mobile-ci/activities', {
    text: 'Sunset snowshoe hike at Emerald Bay Overlook',
    addedBy: 'Alice',
    notes:
      'Rent snowshoes in Truckee the day before.\nTrail map: https://www.parks.ca.gov/?page_id=506&a-very-long-query-string=that-should-wrap-on-phones\nBring headlamps for the walk back.',
  });


  await post('/api/trips/mobile-ci/recipes', {
    name: 'Mushroom Risotto',
    scale: 2,
    ingredients: [
      { name: 'arborio rice', quantity: 2, unit: 'cup' },
      { name: 'potato', quantity: 4, unit: '' },
    ],
  });

  await post('/api/trips/mobile-ci/groceries/misc', {
    name: 'ice',
    quantity: 2,
    unit: 'bag',
  });

  await post('/api/trips/mobile-ci/expenses', {
    payerPersonId: p1.id,
    description: 'Airbnb deposit + groceries',
    amountCents: 32000,
    splitEveryone: true,
    participantIds: [],
  });

  await post('/api/trips/mobile-ci/expenses', {
    payerPersonId: p2.id,
    description: 'Firewood bundle',
    amountCents: 4000,
    splitEveryone: true,
    participantIds: [],
  });

  return { stayId: stay.id };
}

async function main() {
  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    console.error(
      'Playwright is required to run mobile checks. Install with: npm i -D playwright && npx playwright install chromium',
    );
    process.exit(1);
  }

  const port = 3947;
  const baseUrl = `http://127.0.0.1:${port}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabin-mobile-ci-'));

  const server = spawn('node', ['dist/server/server/index.js'], {
    env: {
      ...process.env,
      NODE_ENV: 'development',
      DEV_BYPASS_AUTH: 'true',
      HOST: '127.0.0.1',
      PORT: String(port),
      BASE_URL: baseUrl,
      DATA_DIR: tmpDir,
    },
    stdio: 'pipe',
  });

  let browser;
  try {
    await waitForHealth(baseUrl);
    const { stayId } = await seedDemoTrip(baseUrl);

    browser = await playwright.chromium.launch(
      process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
    );

    for (const device of DEVICES) {
      const context = await browser.newContext({
        viewport: { width: device.width, height: device.height },
        deviceScaleFactor: device.dpr,
        isMobile: true,
        hasTouch: true,
      });
      const page = await context.newPage();
      const errors = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
      });
      page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

      const routesBeforeChoose = ['/', '/mobile-ci/stays'];
      const routesAfterChoose = [
        '/mobile-ci/flights',
        '/mobile-ci/details',
        '/mobile-ci/carpool',
        '/mobile-ci/activities',
        '/mobile-ci/meals',
        '/mobile-ci/packing',
        '/mobile-ci/expenses',
        '/mobile-ci/beds',
      ];

      // Ensure stay is unchosen when checking Stays tab
      await fetch(`${baseUrl}/api/trips/mobile-ci/details`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chosenStayId: null }),
      });

      for (const route of routesBeforeChoose) {
        await verifyRoute(page, baseUrl, route, device);
      }

      // Choose stay and verify chosen-stay top view + all remaining tabs
      await fetch(`${baseUrl}/api/trips/mobile-ci/details`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chosenStayId: stayId }),
      });

      for (const route of routesAfterChoose) {
        await verifyRoute(page, baseUrl, route, device);
      }

      await checkExpenseForms(page, baseUrl, device);

      // Check the wide table as well as its stacked phone layout.
      if (device === DEVICES.at(-1)) {
        await page.setViewportSize({ width: 1280, height: 900 });
        await verifyRoute(page, baseUrl, '/mobile-ci/flights', device);
        await page.getByRole('button', { name: 'Add flight' }).click();
        const form = page.getByRole('form', { name: 'New flight' });
        assert.ok(await form.evaluate(el => el.getBoundingClientRect().right <= innerWidth));
        await page.setViewportSize({ width: device.width, height: device.height });
      }
      await page.goto(`${baseUrl}/mobile-ci/flights`);
      await page.getByRole('button', { name: 'Add flight' }).click();
      const row = page.getByRole('table', { name: 'Flight options' }).getByRole('form', { name: 'New flight' });
      assert.equal(await page.getByRole('dialog').count(), 0);
      await row.getByLabel('Paste flight link').fill(
        'https://example.org/flights?from=JFK&to=RNO&departure=2027-01-15T09:30&fare=USD299&flightNumber=AA123',
      );
      await row.getByLabel('Paste itinerary text').fill('$838, 9:30am Jan 15 → 5:50am Jan 17, 16hr 15min');
      await row.getByLabel('Stops in order').fill('LAX');
      await row.getByLabel('Fare').fill('$245');
      await row.getByLabel('Alice').check();
      await row.getByRole('button', { name: 'Autofill from link' }).click();
      await row.getByRole('status').waitFor({ timeout: 5000 });
      assert.equal(await row.getByLabel('From').inputValue(), 'JFK');
      assert.equal(await row.getByLabel('To', { exact: true }).inputValue(), 'RNO');
      assert.equal(await row.getByLabel('Departure date').inputValue(), '2027-01-15');
      assert.equal(await row.getByLabel('Departure time').inputValue(), '09:30');
      assert.equal(await row.getByLabel('Fare').inputValue(), '$245');
      assert.equal(await row.getByLabel('Arrival date').inputValue(), '2027-01-17');
      assert.equal(await row.getByLabel('Total travel time').inputValue(), '16 hr 15 min');
      assert.ok(await row.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await row.getByRole('button', { name: 'Save flight' }).click();
      await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
      const edit = page.getByRole('form', { name: 'Edit flight' });
      assert.ok(await edit.getByLabel('Alice').isChecked());
      await edit.getByRole('button', { name: 'Cancel' }).click();
      await page.getByRole('button', { name: 'Select flight', exact: true }).click();
      await page.locator('header nav button').filter({ hasText: 'Transport' }).click();
      const itinerary = page.locator('article').filter({ hasText: 'Alice' });
      await itinerary.first().waitFor();
      if (device === DEVICES.at(-1)) {
        assert.match(await itinerary.first().innerText(), /JFK → LAX → RNO/);
        assert.match(await itinerary.first().innerText(), /[+]2 days/);
        await page.locator('header nav button').filter({ hasText: 'Flights' }).click();
        await page.getByRole('button', { name: 'Add flight' }).click();
        await row.getByLabel('Departure date').fill('2027-01-13');
        await row.getByLabel('Arrival time').fill('05:50');
        await row.getByRole('button', { name: 'Save flight' }).click();
        const partial = page.getByRole('row').filter({ hasText: 'Time TBD' });
        await partial.getByRole('button', { name: 'Edit', exact: true }).click();
        assert.equal(await edit.getByLabel('Departure time').inputValue(), '');
        assert.equal(await edit.getByLabel('Arrival date').inputValue(), '');
        assert.equal(await edit.getByLabel('Arrival time').inputValue(), '05:50');
        await edit.getByRole('button', { name: 'Cancel' }).click();
        await page.locator('header nav button').filter({ hasText: 'Transport' }).click();
        const admin = await context.newPage();
        await admin.goto(`${baseUrl}/admin`);
        const finalized = admin.getByRole('checkbox', { name: /Flights selected/ });
        await finalized.click();
        const tab = page.locator('header nav button').filter({ hasText: 'Flights' });
        await tab.waitFor({ state: 'detached', timeout: 5000 });
        await itinerary.first().waitFor();
        await finalized.click();
        await tab.waitFor({ timeout: 5000 });
      }

      assert.deepEqual(errors, [], `${device.name} had runtime errors: ${errors.join('; ')}`);
      await context.close();
      console.log(`✔ ${device.name} (${device.width}x${device.height}) — all views clean`);
    }
  } finally {
    if (browser) await browser.close();
    server.kill('SIGTERM');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function checkExpenseForms(page, baseUrl, device) {
  await page.goto(`${baseUrl}/mobile-ci/details`);
  const guide = page.getByRole('link', { name: 'https://example.com/cabin-guide' });
  assert.equal(await guide.getAttribute('rel'), 'noopener noreferrer');
  assert.equal(await guide.getAttribute('target'), '_blank');

  await page.goto(`${baseUrl}/mobile-ci/expenses`);
  const picker = page.getByRole('button', { name: 'Log expense / payment' });
  const paymentDate = page.getByLabel('Date *');
  const editor = page.getByRole('region', { name: 'Uneven split editor' });

  async function checkWidth() {
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      `${device.name} expense form overflows`,
    );
  }

  assert.equal(await editor.count(), 0);
  assert.equal(await paymentDate.count(), 0);
  await picker.click();
  const payment = page.getByRole('button', { name: /^Payment One person/ });
  await payment.waitFor();
  assert.ok(await payment.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth && rect.height >= 44;
  }));
  await checkWidth();
  await payment.click();
  await paymentDate.waitFor();
  await checkWidth();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(await paymentDate.count(), 0);

  await picker.click();
  await payment.click();
  await page.getByLabel('Amount ($) *').fill('40');
  await paymentDate.fill('2027-01-16');
  await page.getByRole('button', { name: 'Log Payment', exact: true }).click();
  const editPayment = page.getByRole('button', { name: 'Edit payment' });
  await editPayment.click();
  assert.equal(await paymentDate.inputValue(), '2027-01-16');
  await page.getByLabel('Amount ($) *').fill('41.25');
  await page.getByRole('button', { name: 'Save Changes' }).click();
  const updated = page.getByText('Alice paid Bob $41.25', { exact: true }).filter({ visible: true });
  await updated.waitFor();
  await page.getByRole('button', { name: 'Delete payment' }).click();
  await updated.waitFor({ state: 'hidden' });

  const visibleText = (text) => page.getByText(text, { exact: true }).filter({ visible: true });
  const addExpense = page.getByRole('button', { name: 'Add Expense' });
  const uneven = page.getByRole('button', { name: 'Uneven split', exact: true });
  const copy = page.getByRole('button', { name: 'Copy uneven split', exact: true });
  const approve = editor.getByRole('button', { name: 'Approve' });
  const checkTapTargets = async () =>
    assert.deepEqual(
      await editor.locator('button').evaluateAll((els) =>
        els
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.left < 0 || r.right > innerWidth || r.height < 43.5;
          })
          .map((el) => el.textContent || el.getAttribute('aria-label')),
      ),
      [],
      `${device.name} split editor buttons are off screen or too small`,
    );

  await copy.click();
  await page.getByText('No other expense has an uneven split yet.').waitFor();

  // Ratio is the default and starts everyone at 1 share.
  await page.getByLabel('Item *').fill('Ratio demo');
  await page.getByLabel('Amount ($) *').fill('100.01');
  await uneven.click();
  assert.equal(await editor.getByLabel('Alice shares', { exact: true }).innerText(), '1');
  await editor.getByRole('button', { name: 'More shares for Alice' }).click();
  await editor.getByText('$66.67', { exact: true }).waitFor();
  await editor.getByText('$33.34', { exact: true }).waitFor();
  await checkTapTargets();
  await checkWidth();
  await editor.getByRole('button', { name: 'Cancel' }).click();
  assert.equal(await editor.count(), 0);
  await uneven.click();
  assert.equal(await editor.getByLabel('Alice shares', { exact: true }).innerText(), '1');
  await editor.getByRole('button', { name: 'More shares for Alice' }).click();
  await approve.click();
  await addExpense.click();
  await visibleText('Ratio demo').waitFor();
  await page.reload();
  await visibleText('ratio: Alice 2, Bob 1').waitFor();

  // Copying a ratio applies it to a different total.
  await page.getByLabel('Item *').fill('Copied demo');
  await page.getByLabel('Amount ($) *').fill('30');
  await copy.click();
  await checkWidth();
  await page.getByRole('group', { name: 'Copy uneven split from' }).getByRole('button').click();
  await visibleText('Alice $20.00 · Bob $10.00').waitFor();
  await addExpense.click();
  await visibleText('Copied demo').waitFor();

  // Dollars: fix one person, allocate the rest, and follow a later amount change.
  await page.getByLabel('Item *').fill('Dollar demo');
  await page.getByLabel('Amount ($) *').fill('50');
  await uneven.click();
  await editor.getByRole('button', { name: 'Dollars' }).click();
  await editor.getByLabel('Alice dollars').fill('20');
  await editor.getByText('$30.00 left').waitFor();
  assert.equal(await approve.isDisabled(), true);
  await editor.getByRole('button', { name: /^Allocate the rest/ }).click();
  await editor.getByText('Total: $50.00').waitFor();
  await checkTapTargets();
  await checkWidth();
  await approve.click();
  await page.getByLabel('Amount ($) *').fill('10');
  await addExpense.click();
  await page.getByText(/^The dollar split no longer adds up/).waitFor();
  await page.getByLabel('Amount ($) *').fill('60');
  await addExpense.click();
  await visibleText('Dollar demo').waitFor();
  await visibleText('uneven: Alice $20.00, Bob $40.00').waitFor();

  // Percent still works.
  await page.getByLabel('Item *').fill('Percent demo');
  await page.getByLabel('Amount ($) *').fill('100.01');
  await uneven.click();
  await editor.getByRole('button', { name: 'Percent' }).click();
  await editor.getByLabel('Alice percentage').fill('60');
  assert.equal(await approve.isDisabled(), true);
  await editor.getByLabel('Bob percentage').fill('40');
  await editor.getByText('Total: 100%').waitFor();
  await checkTapTargets();
  await checkWidth();
  await approve.click();
  await addExpense.click();
  await visibleText('Percent demo').waitFor();
  await visibleText('uneven: Alice 60%, Bob 40%').waitFor();

  for (const name of ['Ratio demo', 'Copied demo', 'Dollar demo', 'Percent demo']) {
    const row = visibleText(name).locator(
      'xpath=ancestor::*[self::tr or (self::div and .//button[@title="Delete expense"])][1]',
    );
    await row.getByRole('button', { name: 'Delete expense' }).click();
    await visibleText(name).waitFor({ state: 'hidden' });
  }
}

async function verifyRoute(page, baseUrl, route, device) {
  await page.goto(`${baseUrl}${route}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(150);

  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));

  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth + 1,
    `${device.name} horizontal overflow on ${route}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  );

  // A tab hidden off the edge of a scrollable tab bar is unreachable in practice.
  const hiddenTabs = await page.$$eval('header nav button', (buttons) =>
    buttons
      .filter((b) => {
        const r = b.getBoundingClientRect();
        return r.left < 0 || r.right > window.innerWidth;
      })
      .map((b) => b.textContent.trim()),
  );
  assert.deepEqual(hiddenTabs, [], `${device.name} tabs off screen on ${route}: ${hiddenTabs.join(', ')}`);

  // Each tab's label must fit inside its own button (no text spilling into the next tab).
  const clippedTabs = await page.$$eval('header nav button', (buttons) =>
    buttons.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent.trim()),
  );
  assert.deepEqual(clippedTabs, [], `${device.name} tab labels clipped on ${route}: ${clippedTabs.join(', ')}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

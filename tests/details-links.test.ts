import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DetailsTab } from '../src/client/components/DetailsTab.js';
import type { TripState } from '../src/shared/types.js';

const state: TripState = {
  trip: {
    id: 'trip', slug: 'demo', title: 'Cabin', originCity: '', chosenStayId: 'stay',
    startDate: '', endDate: '', address: 'Map at example.com/map',
    logisticsNotes: 'Guide: https://example.com/check-in. Email guide@example.net.',
    packingShared: '', packingIndividual: '', settlementMode: 'hub', settlementHubPersonId: null,
    theme: 'pine', bedsEnabled: false, beds: { columns: [], rows: [] }, updatedAt: '',
    flightsEnabled: false, flightsFinalized: false,
  },
  stays: [{
    id: 'stay', tripId: 'trip', name: 'Cabin at example.com/cabin',
    url: 'https://guest:secret@example.net/private', imageUrl: '',
    priceTotalCents: null, pricePerNightCents: null,
    datesText: 'Availability: www.example.com/calendar', location: 'Trailhead example.org/trail',
    distanceFromOrigin: 'Route: example.org/drive', distanceMinutes: null,
    beds: null, bedrooms: null, bathrooms: null, maxGuests: null, hasHotTub: null, hasSauna: null,
    notes: 'Stay instructions: example.com/stay-guide', aiSummary: '', createdAt: '', updatedAt: '',
  }],
  people: [{
    id: 'person', tripId: 'trip', name: 'Alice example.com/profile',
    contact: 'example.com/contact', dietary: 'example.com/diet', venmo: '',
    likelihood: 100, createdAt: '', updatedAt: '',
  }],
  flights: [], carpools: [], activities: [], schedule: [], dietaryRestrictions: [], meals: [],
  recipes: [], expenses: [], settlementChecks: [], isAdmin: false, geminiConfigured: false,
};

function render(address: string) {
  return renderToStaticMarkup(createElement(DetailsTab, {
    state: { ...state, trip: { ...state.trip, address } },
    onRefresh: async () => {},
    navigate: () => {},
  }));
}

it('renders safe anchors for chosen-stay details and editable crew fields', () => {
  const html = render(state.trip.address);
  const anchors = html.match(/<a\b[^>]*>/g) ?? [];
  for (const href of [
    'https://example.com/cabin', 'https://www.example.com/calendar', 'https://example.com/map',
    'https://example.org/trail', 'https://example.org/drive', 'https://example.com/check-in',
    'https://example.com/stay-guide', 'https://example.com/profile', 'https://example.com/contact',
    'https://example.com/diet',
  ]) {
    const anchor = anchors.find((tag) => tag.includes(`href="${href}"`));
    assert.ok(anchor, `missing link for ${href}`);
    assert.match(anchor, /target="_blank"/);
    assert.match(anchor, /rel="noopener noreferrer"/);
  }
  assert.ok(anchors.every((tag) => !tag.includes('example.net')));
});

it('keeps ordinary address map links while leaving emails and credential URLs as text', () => {
  assert.match(render('12 Pine Rd'), /https:\/\/www\.google\.com\/maps/);
  for (const address of ['hi@example.net', 'https://guest:secret@example.net/private']) {
    const html = render(address);
    assert.ok(html.includes(address));
    assert.doesNotMatch(html, /<a\b[^>]*example\.net|https:\/\/www\.google\.com\/maps/);
  }
});

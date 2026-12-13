import assert from 'node:assert/strict';
import { it } from 'node:test';
import { fetchListing, quotedPrices } from '../src/server/listing-image.js';
import { flightLinkFields } from '../src/server/flight-link.js';

const html = (markup: string) => new Response(markup, { headers: { 'content-type': 'text/html' } });
it('resolves Vrbo shares, keeps booking dates and reads the property microdata', async () => {
  const calls: string[] = [];
  const result = await fetchListing('https://vrbo.onelink.me/ItNz/example', async (url) => {
    calls.push(String(url));
    if (calls.length === 1)
      return Response.redirect(
        'https://www.vrbo.com/123ha?startDate=2027-01-14&endDate=2027-01-29&adults=4&deep_link_value=tracking',
      );
    return html(`<meta itemProp="image" content="https://media.vrbo.com/cover.jpg?w=598&amp;fit=1"/>
 <meta itemProp="name" content="Hillside retreat"/>
 <meta itemProp="addressLocality" content="Dunedin City"/>
 <meta itemProp="addressRegion" content="Otago"/>
 <script>const promo='$123 total'</script>`);
  });
  assert.equal(calls.length, 2);
  assert.deepEqual(result, {
    url: 'https://www.vrbo.com/123ha?startDate=2027-01-14&endDate=2027-01-29&adults=4',
    name: 'Hillside retreat',
    datesText: '2027-01-14 – 2027-01-29',
    location: 'Dunedin City, Otago',
    imageUrl: 'https://media.vrbo.com/cover.jpg?w=598&fit=1',
  });
});
it('uses Airbnb structured data, local check-in dates and labeled quotes', async () => {
  const result = await fetchListing(
    'https://www.airbnb.com/rooms/1?check_in=2027-02-03&check_out=2027-02-06',
    async () =>
      html(`
 <script type="application/ld+json">{"@type":"VacationRental","address":{"addressLocality":"Hudson","addressRegion":"NY"},"image":["https://images.example/a.jpg"]}</script>
 <meta content="Home in Hudson · ★4.8" property="og:title">
 <span>$350</span> per night · Total: <b>$1,105.50</b>`),
  );
  assert.equal(result.imageUrl, 'https://images.example/a.jpg');
  assert.equal(result.location, 'Hudson, NY');
  assert.equal(result.datesText, '2027-02-03 – 2027-02-06');
  assert.equal(result.priceTotalCents, 110550);
  assert.equal(result.pricePerNightCents, 35000);
});
it('checks every redirect and preserves only known details on a blocked page', async () => {
  let calls = 0;
  const result = await fetchListing(
    'https://www.vrbo.com/123?startDate=2027-01-14&endDate=2027-01-29',
    async () => {
      calls++;
      return Response.redirect('https://vrbo.com.example.org/123');
    },
  );
  assert.equal(calls, 1);
  assert.equal(result.datesText, '2027-01-14 – 2027-01-29');
  assert.deepEqual(quotedPrices('NZ$123 total, paid $55 deposit'), {});
  assert.deepEqual(quotedPrices('$1,200 total'), { priceTotalCents: 120000 });
});
it('selects the requested leg without inventing times', () => {
  const link = new URL('https://www.kayak.com/flights/JFK-RNO/2027-01-15/2027-01-18');
  assert.deepEqual(flightLinkFields(link, 'back'), {
    origin: 'RNO',
    destination: 'JFK',
    departureDate: '2027-01-18',
  });
  const segment = Buffer.from(
    '\x0a\x03JFK\x12\x0a2027-01-15\x1a\x03RNO\x2a\x02AA\x32\x03123',
  ).toString('base64url');
  assert.deepEqual(
    flightLinkFields(new URL('https://www.google.com/travel/flights?tfs=' + segment), 'there'),
    { origin: 'JFK', destination: 'RNO', flightNumber: 'AA 123', departureDate: '2027-01-15' },
  );
  assert.deepEqual(
    flightLinkFields(new URL('https://example.org/?date=2027-02-30&departureTime=25:00'), 'there'),
    {},
  );
});

it('keeps connecting segments together and reads copied local times, duration and fare', async () => {
  const { googleBooking } = await import('../src/server/google-flights.js');
  const { copiedFlightDetails } = await import('../src/server/flight-link.js');
  const tfs =
    'CAIQAhpsEgoyMDI3LTAxLTEzIiAKA1NGTxIKMjAyNy0wMS0xMxoDTEFYKgJVQTIEMTc1NCIdCgNMQVgSCjIwMjctMDEtMTMaA0FLTCoCTloyATVgkA1qDAgDEggvbS8wZDZscHIMCAISCC9tLzAxMnRzQAFIAXABggELCP___________wGYAQI';
  const share = new URL('https://www.google.com/travel/flights/s/example');
  const booking = await googleBooking(share, async (url) =>
    String(url) === share.href
      ? Response.redirect('https://www.google.com/travel/flights/booking?tfs=' + tfs)
      : html(
          '<meta property="og:description" content="Departing Wed, Jan 13 with United and Air New Zealand">',
        ),
  );
  assert.equal(booking.airlines, 'United + Air New Zealand');
  const leg = flightLinkFields(booking.url, 'there');
  assert.deepEqual(leg, {
    origin: 'SFO',
    stops: 'LAX',
    destination: 'AKL',
    departureDate: '2027-01-13',
    flightNumber: 'UA 1754 + NZ 5',
  });
  const quote = copiedFlightDetails(
    '$838, 4:25pm Jan 13 -> 5:50AM Jan 15, 16hr 15min',
    leg.departureDate,
  );
  assert.deepEqual(quote, {
    fare: '$838',
    departureTime: '16:25',
    arrivalTime: '05:50',
    arrivalDate: '2027-01-15',
    duration: '16 hr 15 min',
  });
  assert.equal(
    copiedFlightDetails('4:25 PM – 5:50 AM+2', leg.departureDate).arrivalDate,
    '2027-01-15',
  );
  let calls = 0;
  await googleBooking(share, async () => {
    calls++;
    return Response.redirect('https://example.com/travel/flights/booking');
  });
  assert.equal(calls, 1);
});

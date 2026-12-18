import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findLinks } from '../src/client/lib/links.js';

describe('findLinks', () => {
  it('links http and https URLs', () => {
    const http = findLinks('Check http://example.com/path?a=1&b=2#top for details');
    assert.deepEqual(http, [
      {
        start: 6,
        end: 41,
        text: 'http://example.com/path?a=1&b=2#top',
        href: 'http://example.com/path?a=1&b=2#top',
      },
    ]);

    const https = findLinks('Map: https://www.parks.ca.gov/?page_id=506');
    assert.deepEqual(https, [
      {
        start: 5,
        end: 42,
        text: 'https://www.parks.ca.gov/?page_id=506',
        href: 'https://www.parks.ca.gov/?page_id=506',
      },
    ]);
  });

  it('links www. URLs with https:// href and preserves typed text', () => {
    const links = findLinks('See www.airbnb.com/rooms/12345 and WWW.Example.Travel/go');
    assert.deepEqual(links, [
      {
        start: 4,
        end: 30,
        text: 'www.airbnb.com/rooms/12345',
        href: 'https://www.airbnb.com/rooms/12345',
      },
      {
        start: 35,
        end: 56,
        text: 'WWW.Example.Travel/go',
        href: 'https://www.example.travel/go',
      },
    ]);
  });

  it('links bare domains with and without paths for common TLDs', () => {
    assert.deepEqual(findLinks('Hike alltrails.com/trail/foo today'), [
      {
        start: 5,
        end: 28,
        text: 'alltrails.com/trail/foo',
        href: 'https://alltrails.com/trail/foo',
      },
    ]);

    assert.deepEqual(findLinks('Visit example.org or docs.google.com/doc or bbc.co.uk/news'), [
      {
        start: 6,
        end: 17,
        text: 'example.org',
        href: 'https://example.org/',
      },
      {
        start: 21,
        end: 40,
        text: 'docs.google.com/doc',
        href: 'https://docs.google.com/doc',
      },
      {
        start: 44,
        end: 58,
        text: 'bbc.co.uk/news',
        href: 'https://bbc.co.uk/news',
      },
    ]);

    for (const tld of ['com', 'org', 'net', 'edu', 'gov', 'io', 'co', 'us', 'uk', 'ca', 'nz', 'au', 'app', 'dev']) {
      const host = `site.${tld}`;
      const res = findLinks(`check ${host}`);
      assert.equal(res.length, 1, `expected ${host} to be linked`);
      assert.equal(res[0]!.text, host);
      assert.equal(res[0]!.href, `https://${host}/`);
    }
  });

  it('trims trailing punctuation and unbalanced parentheses while keeping balanced ones', () => {
    assert.deepEqual(findLinks('Try example.org, or https://alltrails.com/trail/foo!'), [
      {
        start: 4,
        end: 15,
        text: 'example.org',
        href: 'https://example.org/',
      },
      {
        start: 20,
        end: 51,
        text: 'https://alltrails.com/trail/foo',
        href: 'https://alltrails.com/trail/foo',
      },
    ]);

    assert.deepEqual(findLinks('(see https://en.wikipedia.org/wiki/Lake_Tahoe_(California).).'), [
      {
        start: 5,
        end: 58,
        text: 'https://en.wikipedia.org/wiki/Lake_Tahoe_(California)',
        href: 'https://en.wikipedia.org/wiki/Lake_Tahoe_(California)',
      },
    ]);

    assert.deepEqual(findLinks('(alltrails.com/trail/foo!) and [example.org].'), [
      {
        start: 1,
        end: 24,
        text: 'alltrails.com/trail/foo',
        href: 'https://alltrails.com/trail/foo',
      },
      {
        start: 32,
        end: 43,
        text: 'example.org',
        href: 'https://example.org/',
      },
    ]);
  });

  it('does not link email addresses, including slash-containing ones, while allowing /@handle paths', () => {
    assert.deepEqual(findLinks('Email me@example.com or alice.smith+tag@sub.example.org'), []);
    assert.deepEqual(findLinks('Contact john.co@gmail.com or mailto:bob@example.com'), []);
    assert.deepEqual(findLinks('www.example.com@evil.org and example.com!foo@example.org'), []);
    assert.deepEqual(findLinks('foo?www.example.com@evil.org'), []);
    assert.deepEqual(findLinks('foo/bar@example.com and me@example.com/x and x.com/a@b.com'), []);
    assert.deepEqual(findLinks('https://user:pw@evil.com and https://user@evil.com'), []);
    assert.deepEqual(findLinks('Profile medium.com/@user and https://medium.com/@user'), [
      {
        start: 8,
        end: 24,
        text: 'medium.com/@user',
        href: 'https://medium.com/@user',
      },
      {
        start: 29,
        end: 53,
        text: 'https://medium.com/@user',
        href: 'https://medium.com/@user',
      },
    ]);
    assert.deepEqual(findLinks('example.com/search?q=@user and example.com/page#@top'), [
      {
        start: 0,
        end: 26,
        text: 'example.com/search?q=@user',
        href: 'https://example.com/search?q=@user',
      },
      {
        start: 31,
        end: 52,
        text: 'example.com/page#@top',
        href: 'https://example.com/page#@top',
      },
    ]);
  });

  it('handles explicit URL boundaries after labels and comma/semicolon separators', () => {
    assert.deepEqual(findLinks('Map:https://example.com'), [
      {
        start: 4,
        end: 23,
        text: 'https://example.com',
        href: 'https://example.com/',
      },
    ]);

    assert.deepEqual(findLinks('https://a.com,https://b.com;http://c.org'), [
      {
        start: 0,
        end: 13,
        text: 'https://a.com',
        href: 'https://a.com/',
      },
      {
        start: 14,
        end: 27,
        text: 'https://b.com',
        href: 'https://b.com/',
      },
      {
        start: 28,
        end: 40,
        text: 'http://c.org',
        href: 'http://c.org/',
      },
    ]);

    assert.deepEqual(findLinks('https://www.google.com/maps/@39.3,-120.2,12z'), [
      {
        start: 0,
        end: 44,
        text: 'https://www.google.com/maps/@39.3,-120.2,12z',
        href: 'https://www.google.com/maps/@39.3,-120.2,12z',
      },
    ]);
  });

  it('handles very long inputs without quadratic slowdown', () => {
    const parens = `https://x.com/${')'.repeat(50_000)}`;
    assert.deepEqual(findLinks(parens), [
      {
        start: 0,
        end: 14,
        text: 'https://x.com/',
        href: 'https://x.com/',
      },
    ]);

    // Repeated bare domains and long delimiter-free tokens before '@'
    assert.ok(Array.isArray(findLinks('a.com.'.repeat(20_000))));
    assert.equal(findLinks(`${'a.com,'.repeat(20_000)}me@example.com`).length, 20_000);
    assert.deepEqual(findLinks(`${'a'.repeat(50_000)}@example.com`), []);
    assert.deepEqual(findLinks(`${'a'.repeat(50_000)} @example.com`), []);
  });

  it('does not link javascript:, data:, ftp:, or other unsafe/non-http schemes', () => {
    assert.deepEqual(findLinks('javascript:alert(1)'), []);
    assert.deepEqual(findLinks('javascript:example.com'), []);
    assert.deepEqual(findLinks('javascript:https://example.com'), []);
    assert.deepEqual(findLinks('javascript://example.com/%0aalert(1)'), []);
    assert.deepEqual(findLinks('data:text/html,<script>alert(1)</script>'), []);
    assert.deepEqual(findLinks('ftp://example.com/file'), []);
  });

  it('does not link abbreviations, decimals, unknown TLDs, or path fragments', () => {
    assert.deepEqual(findLinks('Bring snacks, e.g. trail mix, around 3.5 miles (v1.2.3).'), []);
    assert.deepEqual(findLinks('Skip example.xyz, example.com.invalid, www.foo, foo/bar.com, foo_example.com'), []);
  });

  it('finds multiple links in one string in order', () => {
    const text = 'Compare http://a.com, https://b.org/1, www.c.net/2 and d.io/3\nDone.';
    assert.deepEqual(
      findLinks(text).map((l) => [l.text, l.href]),
      [
        ['http://a.com', 'http://a.com/'],
        ['https://b.org/1', 'https://b.org/1'],
        ['www.c.net/2', 'https://www.c.net/2'],
        ['d.io/3', 'https://d.io/3'],
      ],
    );
  });

  it('returns an empty array for text with no links', () => {
    assert.deepEqual(findLinks(''), []);
    assert.deepEqual(findLinks('Sunset snowshoe hike at Emerald Bay Overlook'), []);
  });
});

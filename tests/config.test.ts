import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import { createApp } from '../src/server/app.js';
import { loadConfig } from '../src/server/config.js';
import { openDatabase } from '../src/server/db.js';

describe('custom domain configuration & backwards compatibility', () => {
  const validSecret = 'a'.repeat(64);

  it('derives allowedOrigins and secureCookies from any custom BASE_URL', () => {
    const cfg = loadConfig({
      NODE_ENV: 'production',
      BASE_URL: 'https://trips.example.org/',
      ALLOWED_ORIGINS: 'https://alt.example.org, https://extra.example.net/',
      APP_SECRET: validSecret,
      CF_ACCESS_TEAM: 'example-team',
      CF_ACCESS_AUD: 'aud-1, aud-2',
      ADMIN_EMAIL: 'Admin@Example.org',
    });

    assert.equal(cfg.baseUrl, 'https://trips.example.org');
    assert.equal(cfg.secureCookies, true);
    assert.equal(cfg.adminEmail, 'admin@example.org');
    assert.deepEqual(cfg.cfAccessAuds, ['aud-1', 'aud-2']);
    assert.equal(cfg.selfUpdate, true);
    assert.ok(cfg.allowedOrigins.has('https://trips.example.org'));
    assert.ok(cfg.allowedOrigins.has('https://alt.example.org'));
    assert.ok(cfg.allowedOrigins.has('https://extra.example.net'));
    assert.equal(cfg.allowedOrigins.has('http://127.0.0.1:3847'), false);
  });

  it('honors SELF_UPDATE=0 in production and requires a 32+ char APP_SECRET', () => {
    const cfg = loadConfig({
      NODE_ENV: 'production',
      BASE_URL: 'https://trips.example.org',
      APP_SECRET: validSecret,
      SELF_UPDATE: '0',
    });
    assert.equal(cfg.selfUpdate, false);

    assert.throws(() =>
      loadConfig({
        NODE_ENV: 'production',
        BASE_URL: 'https://trips.example.org',
        APP_SECRET: 'too-short',
      }),
    );
  });

  it('accepts same-origin mutations for configured custom BASE_URL and rejects other origins', async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = publicKey.export({ format: 'jwk' }) as { kty: string; n: string; e: string };
    const team = 'example-team';
    const aud = 'test-aud';
    const adminEmail = 'host@example.org';

    const config = loadConfig({
      NODE_ENV: 'production',
      BASE_URL: 'https://trips.example.org',
      APP_SECRET: validSecret,
      CF_ACCESS_TEAM: team,
      CF_ACCESS_AUD: aud,
      ADMIN_EMAIL: adminEmail,
      SELF_UPDATE: '0',
    });

    const db = openDatabase(':memory:');
    try {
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

      const allowed = await app.request('https://trips.example.org/api/admin/trips', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cf-Access-Jwt-Assertion': adminJwt,
          Origin: 'https://trips.example.org',
        },
        body: JSON.stringify({
          slug: 'custom-domain-trip',
          title: 'Custom Domain Trip',
          password: '',
        }),
      });
      assert.equal(allowed.status, 201);

      const rejected = await app.request('https://trips.example.org/api/admin/trips', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cf-Access-Jwt-Assertion': adminJwt,
          Origin: 'https://evil.example.net',
        },
        body: JSON.stringify({
          slug: 'blocked-trip',
          title: 'Blocked',
          password: '',
        }),
      });
      assert.equal(rejected.status, 403);
    } finally {
      db.close();
    }
  });
});

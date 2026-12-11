import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createApp } from '../src/server/app.js';
import { loadConfig } from '../src/server/config.js';
import { openDatabase } from '../src/server/db.js';

describe('dev host guard', () => {
  const app = createApp({
    db: openDatabase(':memory:'),
    config: loadConfig({ NODE_ENV: 'development', DEV_BYPASS_AUTH: 'true' }),
    staticDir: '/nonexistent',
  });

  it('serves localhost and 127.0.0.1', async () => {
    assert.equal((await app.request('http://localhost:3847/health')).status, 200);
    assert.equal((await app.request('http://127.0.0.1:3847/health')).status, 200);
  });

  it('rejects other hostnames (DNS rebinding)', async () => {
    const res = await app.request('http://evil.example.com:3847/api/admin/trips');
    assert.equal(res.status, 403);
  });

  it('refuses to start with the bypass on in production', () => {
    assert.throws(() =>
      loadConfig({ NODE_ENV: 'production', DEV_BYPASS_AUTH: 'true', APP_SECRET: 'x'.repeat(32) }),
    );
  });
});

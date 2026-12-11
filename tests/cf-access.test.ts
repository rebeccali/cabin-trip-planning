import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import { CfAccessVerifier } from '../src/server/cf-access.js';

function signRs256(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  privateKey: crypto.KeyObject,
): string {
  const h = Buffer.from(JSON.stringify(header)).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`, 'ascii'), privateKey);
  return `${h}.${p}.${sig.toString('base64url')}`;
}

describe('CfAccessVerifier', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' }) as { kty: string; n: string; e: string };
  const team = 'example-team';
  const aud = 'test-aud-tag-123';
  const adminEmail = 'owner@example.com';

  const verifier = new CfAccessVerifier(
    { team, audiences: [aud], adminEmail },
    async () => [{ ...jwk, kid: 'kid-1', alg: 'RS256' }],
  );

  const now = Math.floor(Date.now() / 1000);
  const validPayload = {
    iss: `https://${team}.cloudflareaccess.com`,
    aud: [aud],
    exp: now + 600,
    email: 'Owner@Example.com',
  };

  it('accepts a valid RS256 Cloudflare Access JWT for ADMIN_EMAIL', async () => {
    const jwt = signRs256({ alg: 'RS256', kid: 'kid-1' }, validPayload, privateKey);
    const res = await verifier.verify(jwt, now);
    assert.deepEqual(res, { email: adminEmail });
  });

  it('rejects wrong email, wrong aud, wrong iss, expired, alg:none, and tampered tokens', async () => {
    const wrongEmail = signRs256(
      { alg: 'RS256', kid: 'kid-1' },
      { ...validPayload, email: 'attacker@example.com' },
      privateKey,
    );
    assert.equal(await verifier.verify(wrongEmail, now), null);

    const wrongAud = signRs256(
      { alg: 'RS256', kid: 'kid-1' },
      { ...validPayload, aud: ['other-app'] },
      privateKey,
    );
    assert.equal(await verifier.verify(wrongAud, now), null);

    const wrongIss = signRs256(
      { alg: 'RS256', kid: 'kid-1' },
      { ...validPayload, iss: 'https://evil.cloudflareaccess.com' },
      privateKey,
    );
    assert.equal(await verifier.verify(wrongIss, now), null);

    const expired = signRs256(
      { alg: 'RS256', kid: 'kid-1' },
      { ...validPayload, exp: now - 10 },
      privateKey,
    );
    assert.equal(await verifier.verify(expired, now), null);

    const algNone = `${Buffer.from(JSON.stringify({ alg: 'none', kid: 'kid-1' })).toString('base64url')}.${Buffer.from(JSON.stringify(validPayload)).toString('base64url')}.`;
    assert.equal(await verifier.verify(algNone, now), null);

    const valid = signRs256({ alg: 'RS256', kid: 'kid-1' }, validPayload, privateKey);
    const tampered = `${valid.slice(0, -3)}xxx`;
    assert.equal(await verifier.verify(tampered, now), null);
  });
});

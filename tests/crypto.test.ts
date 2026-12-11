import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  signToken,
  verifyPassword,
  verifyToken,
} from '../src/server/crypto.js';

describe('crypto helpers', () => {
  const key = crypto.createHash('sha256').update('unit-test-secret-key').digest();

  it('signs and verifies tokens and rejects tampering', () => {
    const token = signToken({ email: 'me@example.com', exp: 9999999999 }, key);
    const decoded = verifyToken<{ email: string; exp: number }>(token, key);
    assert.deepEqual(decoded, { email: 'me@example.com', exp: 9999999999 });

    const tampered = token.slice(0, -2) + (token.endsWith('aa') ? 'bb' : 'aa');
    assert.equal(verifyToken(tampered, key), null);

    const wrongKey = crypto.createHash('sha256').update('other-key').digest();
    assert.equal(verifyToken(token, wrongKey), null);
  });

  it('hashes and verifies trip passwords with scrypt', async () => {
    const hash = await hashPassword('pine-ridge-42');
    assert.ok(hash.startsWith('scrypt$'));
    assert.equal(await verifyPassword('pine-ridge-42', hash), true);
    assert.equal(await verifyPassword('pine-ridge-43', hash), false);
    assert.equal(await verifyPassword('', hash), false);
  });

  it('encrypts and decrypts secrets with AES-256-GCM', () => {
    const enc = encryptSecret('my-cabin-pass', key);
    assert.ok(!enc.includes('my-cabin-pass'));
    assert.equal(decryptSecret(enc, key), 'my-cabin-pass');

    const wrongKey = crypto.createHash('sha256').update('wrong-key').digest();
    assert.throws(() => decryptSecret(enc, wrongKey));
  });
});

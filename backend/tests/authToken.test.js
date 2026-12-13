import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAuthToken, verifyAuthToken } from '../src/utils/authToken.js';

describe('authToken utilities', () => {
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalAuthSecret = process.env.AUTH_SECRET;
  const originalAdminKey = process.env.ADMIN_API_KEY;

  beforeEach(() => {
    process.env.JWT_SECRET = 'unit-test-jwt-secret-key';
    delete process.env.AUTH_SECRET;
    delete process.env.ADMIN_API_KEY;
  });

  afterEach(() => {
    process.env.JWT_SECRET = originalJwtSecret;
    process.env.AUTH_SECRET = originalAuthSecret;
    process.env.ADMIN_API_KEY = originalAdminKey;
  });

  it('issues and verifies a signed HS256 token', () => {
    const token = createAuthToken({
      id: 42,
      email: 'customer@example.com',
      role: 'CUSTOMER',
    });

    const parts = token.split('.');
    assert.equal(parts.length, 3);

    const payload = verifyAuthToken(token);
    assert.ok(payload);
    assert.equal(payload.sub, 42);
    assert.equal(payload.email, 'customer@example.com');
    assert.equal(payload.role, 'CUSTOMER');
    assert.equal(payload.exp - payload.iat, 7 * 24 * 60 * 60);
  });

  it('rejects tampered payload or signature', () => {
    const token = createAuthToken({ id: 7, email: 'user@example.com', role: 'CUSTOMER' });
    const [header, payload, signature] = token.split('.');

    const tamperedPayload = Buffer.from(
      JSON.stringify({ sub: 7, email: 'user@example.com', role: 'ADMIN', exp: 9999999999 })
    ).toString('base64url');

    assert.equal(verifyAuthToken(`${header}.${tamperedPayload}.${signature}`), null);

    const flippedSig = `${signature.slice(0, -1)}${signature.endsWith('a') ? 'b' : 'a'}`;
    assert.equal(verifyAuthToken(`${header}.${payload}.${flippedSig}`), null);
  });

  it('rejects expired or malformed tokens', () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const originalNow = Date.now;
    try {
      Date.now = () => (nowSec - 8 * 24 * 60 * 60) * 1000;
      const expired = createAuthToken({ id: 1, email: 'a@b.com', role: 'CUSTOMER' });
      Date.now = originalNow;

      assert.equal(verifyAuthToken(expired), null);
      assert.equal(verifyAuthToken(null), null);
      assert.equal(verifyAuthToken('not.a.valid.jwt.string'), null);
      assert.equal(verifyAuthToken('onlytwo.parts'), null);
    } finally {
      Date.now = originalNow;
    }
  });

  it('throws if no signing secret is configured', () => {
    delete process.env.JWT_SECRET;
    assert.throws(
      () => createAuthToken({ id: 1, email: 'a@b.com', role: 'CUSTOMER' }),
      /JWT_SECRET/
    );
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../src/utils/password.js';

describe('password utilities', () => {
  it('hashes passwords with unique per-call random salts', async () => {
    const hashA = await hashPassword('StrongPass!123');
    const hashB = await hashPassword('StrongPass!123');

    assert.match(hashA, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    assert.match(hashB, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    assert.notEqual(hashA, hashB);
  });

  it('verifies matching password and rejects wrong password', async () => {
    const stored = await hashPassword('MySecretPass#99');

    assert.equal(await verifyPassword('MySecretPass#99', stored), true);
    assert.equal(await verifyPassword('WrongPass#99', stored), false);
  });

  it('rejects malformed, empty, or non-string stored hashes', async () => {
    assert.equal(await verifyPassword('anything', null), false);
    assert.equal(await verifyPassword('anything', ''), false);
    assert.equal(await verifyPassword('anything', 'bcrypt$abc$def'), false);
    assert.equal(await verifyPassword('anything', 'scrypt$$deadbeef'), false);
    assert.equal(await verifyPassword('anything', 'scrypt$salt$short'), false);
  });
});

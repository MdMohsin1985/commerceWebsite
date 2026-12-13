import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAuthToken } from '../src/utils/authToken.js';
import { optionalAuth, requireAuth } from '../src/middleware/userAuth.js';
import { requireAdmin } from '../src/middleware/adminAuth.js';

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

describe('auth & admin middleware', () => {
  const origJwt = process.env.JWT_SECRET;
  const origAdminKey = process.env.ADMIN_API_KEY;

  beforeEach(() => {
    process.env.JWT_SECRET = 'middleware-test-secret';
    process.env.ADMIN_API_KEY = 'super-secret-admin-key';
  });

  afterEach(() => {
    process.env.JWT_SECRET = origJwt;
    process.env.ADMIN_API_KEY = origAdminKey;
  });

  it('requireAuth returns 401 when missing or invalid token', () => {
    const res1 = createMockRes();
    let nextCalled = false;
    requireAuth({ headers: {} }, res1, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(res1.statusCode, 401);

    const res2 = createMockRes();
    requireAuth({ headers: { authorization: 'Bearer invalid.token.here' } }, res2, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(res2.statusCode, 401);
  });

  it('requireAuth populates req.user for valid Bearer JWT', () => {
    const token = createAuthToken({ id: 11, email: 'buyer@test.com', role: 'CUSTOMER' });
    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = createMockRes();
    let nextCalled = false;

    requireAuth(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.equal(req.user.sub, 11);
    assert.equal(req.user.email, 'buyer@test.com');
  });

  it('optionalAuth passes through anonymously when unauthenticated and attaches user when signed in', () => {
    const anonReq = { headers: {} };
    let anonNext = false;
    optionalAuth(anonReq, createMockRes(), () => {
      anonNext = true;
    });
    assert.equal(anonNext, true);
    assert.equal(anonReq.user, undefined);

    const token = createAuthToken({ id: 12, email: 'user@test.com', role: 'CUSTOMER' });
    const authReq = { headers: { authorization: `Bearer ${token}` } };
    let authNext = false;
    optionalAuth(authReq, createMockRes(), () => {
      authNext = true;
    });
    assert.equal(authNext, true);
    assert.equal(authReq.user.sub, 12);
  });

  it('requireAdmin authorizes valid x-admin-key and rejects invalid key', () => {
    const resBad = createMockRes();
    let badNext = false;
    requireAdmin({ headers: { 'x-admin-key': 'wrong-key' } }, resBad, () => {
      badNext = true;
    });
    assert.equal(badNext, false);
    assert.equal(resBad.statusCode, 401);

    const resOk = createMockRes();
    let okNext = false;
    requireAdmin({ headers: { 'x-admin-key': 'super-secret-admin-key' } }, resOk, () => {
      okNext = true;
    });
    assert.equal(okNext, true);
  });

  it('requireAdmin rejects customer JWT with 403 and allows admin role or admin email JWT', () => {
    const customerToken = createAuthToken({ id: 2, email: 'other@example.com', role: 'CUSTOMER' });
    const resCustomer = createMockRes();
    let customerNext = false;
    requireAdmin({ headers: { authorization: `Bearer ${customerToken}` } }, resCustomer, () => {
      customerNext = true;
    });
    assert.equal(customerNext, false);
    assert.equal(resCustomer.statusCode, 403);

    const adminToken = createAuthToken({ id: 4, email: 'mohsinsang@gmail.com', role: 'CUSTOMER' });
    const reqAdmin = { headers: { authorization: `Bearer ${adminToken}` } };
    let adminNext = false;
    requireAdmin(reqAdmin, createMockRes(), () => {
      adminNext = true;
    });
    assert.equal(adminNext, true);
    assert.equal(reqAdmin.user.sub, 4);
  });
});

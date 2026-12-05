import crypto from 'node:crypto';

/**
 * Verifies the `x-admin-key` header against `process.env.ADMIN_API_KEY`
 * using constant-time comparison and rejects requests if no key is configured.
 */
export function requireAdmin(req, res, next) {
  const configuredKey = process.env.ADMIN_API_KEY;
  const providedKey = req.headers['x-admin-key'];

  if (!configuredKey || typeof providedKey !== 'string') {
    return res.status(401).json({ error: 'Unauthorized: invalid x-admin-key' });
  }

  const expectedBuf = Buffer.from(configuredKey, 'utf8');
  const providedBuf = Buffer.from(providedKey, 'utf8');

  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    return res.status(401).json({ error: 'Unauthorized: invalid x-admin-key' });
  }

  next();
}

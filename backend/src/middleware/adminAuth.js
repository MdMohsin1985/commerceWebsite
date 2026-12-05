import crypto from 'node:crypto';
import { verifyAuthToken } from '../utils/authToken.js';

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'mohsinsang@gmail.com').trim().toLowerCase();

/**
 * Authorizes admin routes via either:
 * 1. Valid `x-admin-key` header matching `process.env.ADMIN_API_KEY` (for scripts/automation), or
 * 2. Signed-in user JWT (`Authorization: Bearer <token>`) belonging to the admin email / ADMIN role.
 */
export function requireAdmin(req, res, next) {
  const configuredKey = process.env.ADMIN_API_KEY;
  const providedKey = req.headers['x-admin-key'];

  if (configuredKey && typeof providedKey === 'string') {
    const expectedBuf = Buffer.from(configuredKey, 'utf8');
    const providedBuf = Buffer.from(providedKey, 'utf8');
    if (
      expectedBuf.length === providedBuf.length &&
      crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      return next();
    }
    return res.status(401).json({ error: 'Unauthorized: invalid x-admin-key' });
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    const payload = verifyAuthToken(token);
    if (!payload) {
      return res.status(401).json({ error: 'Unauthorized: invalid or expired token' });
    }
    const isAdminAccount =
      payload.role === 'ADMIN' ||
      (typeof payload.email === 'string' && payload.email.toLowerCase() === ADMIN_EMAIL);

    if (!isAdminAccount) {
      return res.status(403).json({ error: 'Forbidden: admin access required' });
    }
    req.user = payload;
    return next();
  }

  return res.status(401).json({ error: 'Unauthorized: admin authentication required' });
}

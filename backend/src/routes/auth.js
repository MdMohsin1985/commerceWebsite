import crypto from 'node:crypto';
import express from 'express';
import { pool } from '../config/db.js';
import { hashPassword, verifyPassword } from '../utils/password.js';
import { createAuthToken } from '../utils/authToken.js';
import { requireAuth } from '../middleware/userAuth.js';
import { sendPasswordResetEmail } from '../services/email.js';

const router = express.Router();
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESET_CODE_REGEX = /^\d{6}$/;

function hashResetCode(code) {
  return crypto.createHash('sha256').update(code).digest('hex');
}

// POST /api/auth/signup — Register new user with scrypt-hashed password
router.post('/signup', async (req, res, next) => {
  try {
    const { name, email, password } = req.body || {};

    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const rawPassword = typeof password === 'string' ? password : '';

    if (cleanName.length < 2 || cleanName.length > 100) {
      return res.status(400).json({ error: 'Name must be between 2 and 100 characters' });
    }
    if (!EMAIL_REGEX.test(cleanEmail) || cleanEmail.length > 255) {
      return res.status(400).json({ error: 'Valid email address is required' });
    }
    if (rawPassword.length < 6 || rawPassword.length > 128) {
      return res.status(400).json({ error: 'Password must be between 6 and 128 characters' });
    }

    const passwordHash = await hashPassword(rawPassword);

    const { rows } = await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'CUSTOMER')
       RETURNING id, name, email, role, created_at;`,
      [cleanName, cleanEmail, passwordHash]
    );

    const user = rows[0];
    const token = createAuthToken(user);

    return res.status(201).json({
      message: 'Account created successfully',
      token,
      user,
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }
    next(err);
  }
});

// POST /api/auth/login — Authenticate user against stored scrypt hash
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const rawPassword = typeof password === 'string' ? password : '';

    if (!cleanEmail || !rawPassword) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const { rows } = await pool.query(
      `SELECT id, name, email, password_hash, role, created_at
       FROM users
       WHERE email = $1;`,
      [cleanEmail]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const record = rows[0];
    const isValid = await verifyPassword(rawPassword, record.password_hash);
    if (!isValid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const user = {
      id: record.id,
      name: record.name,
      email: record.email,
      role: record.role,
      created_at: record.created_at,
    };
    const token = createAuthToken(user);

    return res.json({
      message: 'Signed in successfully',
      token,
      user,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/forgot-password — Generate single-use 6-digit reset code (15m TTL)
router.post('/forgot-password', async (req, res, next) => {
  try {
    const cleanEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!EMAIL_REGEX.test(cleanEmail) || cleanEmail.length > 255) {
      return res.status(400).json({ error: 'Valid email address is required' });
    }

    const userRes = await pool.query(
      `SELECT id, name, email FROM users WHERE email = $1;`,
      [cleanEmail]
    );

    if (userRes.rows.length === 0) {
      return res.json({
        message: 'If an account exists for that email, a reset code has been sent.',
      });
    }

    const user = userRes.rows[0];
    const resetCode = String(crypto.randomInt(100000, 1000000));
    const tokenHash = hashResetCode(resetCode);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE password_reset_tokens
         SET used_at = NOW()
         WHERE user_id = $1 AND used_at IS NULL;`,
        [user.id]
      );
      await client.query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '15 minutes');`,
        [user.id, tokenHash]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    const emailResult = await sendPasswordResetEmail({
      to: user.email,
      name: user.name,
      code: resetCode,
    });

    if (!emailResult.sent && !emailResult.skipped) {
      return res.status(502).json({
        error: `Failed to send reset email: ${emailResult.error || 'Brevo error'}`,
      });
    }

    if (emailResult.skipped) {
      console.log(`[AUTH] Brevo not configured; reset code for ${user.email}: ${resetCode} (valid 15m)`);
    }

    return res.json({
      message: emailResult.sent
        ? 'Password reset code sent to your email. Please check your inbox.'
        : 'Brevo not configured; use the PoC reset code shown below.',
      ...(emailResult.skipped && process.env.NODE_ENV !== 'production'
        ? { dev_reset_code: resetCode }
        : {}),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/reset-password — Verify 6-digit code & update encrypted password
router.post('/reset-password', async (req, res, next) => {
  const { email, code, newPassword } = req.body || {};
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const cleanCode = typeof code === 'string' ? code.trim() : '';
  const rawNewPassword = typeof newPassword === 'string' ? newPassword : '';

  if (!EMAIL_REGEX.test(cleanEmail) || cleanEmail.length > 255) {
    return res.status(400).json({ error: 'Valid email address is required' });
  }
  if (!RESET_CODE_REGEX.test(cleanCode)) {
    return res.status(400).json({ error: 'Enter the 6-digit reset code' });
  }
  if (rawNewPassword.length < 6 || rawNewPassword.length > 128) {
    return res.status(400).json({ error: 'New password must be between 6 and 128 characters' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const userRes = await client.query(
      `SELECT id FROM users WHERE email = $1;`,
      [cleanEmail]
    );
    if (userRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Invalid or expired reset code' });
    }

    const userId = userRes.rows[0].id;
    const tokenHash = hashResetCode(cleanCode);

    const tokenRes = await client.query(
      `SELECT id
       FROM password_reset_tokens
       WHERE user_id = $1
         AND token_hash = $2
         AND used_at IS NULL
         AND expires_at > NOW()
       FOR UPDATE;`,
      [userId, tokenHash]
    );

    if (tokenRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Invalid or expired reset code' });
    }

    const passwordHash = await hashPassword(rawNewPassword);

    await client.query(
      `UPDATE users
       SET password_hash = $1, updated_at = NOW()
       WHERE id = $2;`,
      [passwordHash, userId]
    );

    await client.query(
      `UPDATE password_reset_tokens
       SET used_at = NOW()
       WHERE id = $1;`,
      [tokenRes.rows[0].id]
    );

    await client.query('COMMIT');
    return res.json({
      message: 'Password reset successfully. Please sign in with your new password.',
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// GET /api/auth/me — Fetch current authenticated user profile
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, email, role, created_at
       FROM users
       WHERE id = $1;`,
      [req.user.sub]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'User account not found' });
    }

    return res.json({ user: rows[0] });
  } catch (err) {
    next(err);
  }
});

export default router;

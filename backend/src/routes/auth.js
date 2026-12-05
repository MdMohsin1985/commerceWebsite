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
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'mohsinsang@gmail.com').trim().toLowerCase();
const USER_PUBLIC_COLUMNS =
  'id, name, email, phone, address_line1, address_line2, city, state, postal_code, country, role, created_at';

function formatUser(row) {
  return {
    ...row,
    role: row.email.toLowerCase() === ADMIN_EMAIL ? 'ADMIN' : row.role,
  };
}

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

    const role = cleanEmail === ADMIN_EMAIL ? 'ADMIN' : 'CUSTOMER';
    const { rows } = await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, $4)
       RETURNING ${USER_PUBLIC_COLUMNS};`,
      [cleanName, cleanEmail, passwordHash, role]
    );

    const user = formatUser(rows[0]);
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
      `SELECT ${USER_PUBLIC_COLUMNS}, password_hash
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

    const { password_hash: _unusedHash, ...publicFields } = record;
    const user = formatUser(publicFields);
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
      `SELECT ${USER_PUBLIC_COLUMNS}
       FROM users
       WHERE id = $1;`,
      [req.user.sub]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'User account not found' });
    }

    return res.json({ user: formatUser(rows[0]) });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/auth/profile — Update signed-in user's name and phone
router.patch('/profile', requireAuth, async (req, res, next) => {
  try {
    const { name, phone } = req.body || {};
    const cleanName = typeof name === 'string' ? name.trim() : '';
    if (cleanName.length < 2 || cleanName.length > 100) {
      return res.status(400).json({ error: 'Name must be between 2 and 100 characters' });
    }

    let cleanPhone = null;
    if (phone !== undefined && phone !== null && String(phone).trim() !== '') {
      const digits = String(phone).replace(/\D/g, '');
      if (digits.length < 10 || digits.length > 15) {
        return res.status(400).json({ error: 'Phone number must be 10 to 15 digits' });
      }
      cleanPhone = digits;
    }

    const { rows } = await pool.query(
      `UPDATE users
       SET name = $1, phone = $2, updated_at = NOW()
       WHERE id = $3
       RETURNING ${USER_PUBLIC_COLUMNS};`,
      [cleanName, cleanPhone, req.user.sub]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'User account not found' });
    }

    return res.json({ message: 'Profile updated successfully', user: formatUser(rows[0]) });
  } catch (err) {
    next(err);
  }
});

// PUT /api/auth/address — Save signed-in user's shipping address
router.put('/address', requireAuth, async (req, res, next) => {
  try {
    const {
      address_line1,
      address_line2 = '',
      city,
      state,
      postal_code,
      country = 'India',
    } = req.body || {};

    const line1 = typeof address_line1 === 'string' ? address_line1.trim() : '';
    const line2 = typeof address_line2 === 'string' ? address_line2.trim() : '';
    const cleanCity = typeof city === 'string' ? city.trim() : '';
    const cleanState = typeof state === 'string' ? state.trim() : '';
    const cleanPostal = typeof postal_code === 'string' ? postal_code.trim() : '';
    const cleanCountry = typeof country === 'string' && country.trim() ? country.trim() : 'India';

    if (!line1 || line1.length > 200) {
      return res.status(400).json({ error: 'Address Line 1 is required (max 200 characters)' });
    }
    if (line2.length > 200) {
      return res.status(400).json({ error: 'Address Line 2 must be at most 200 characters' });
    }
    if (!cleanCity || cleanCity.length > 100) {
      return res.status(400).json({ error: 'City is required (max 100 characters)' });
    }
    if (!cleanState || cleanState.length > 100) {
      return res.status(400).json({ error: 'State is required (max 100 characters)' });
    }
    if (!cleanPostal || cleanPostal.length > 20) {
      return res.status(400).json({ error: 'Postal / PIN code is required (max 20 characters)' });
    }

    const { rows } = await pool.query(
      `UPDATE users
       SET address_line1 = $1,
           address_line2 = $2,
           city = $3,
           state = $4,
           postal_code = $5,
           country = $6,
           updated_at = NOW()
       WHERE id = $7
       RETURNING ${USER_PUBLIC_COLUMNS};`,
      [line1, line2, cleanCity, cleanState, cleanPostal, cleanCountry.slice(0, 80), req.user.sub]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'User account not found' });
    }

    return res.json({ message: 'Address saved successfully', user: formatUser(rows[0]) });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/change-password — Authenticated password reset/change
router.post('/change-password', requireAuth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    const rawCurrent = typeof currentPassword === 'string' ? currentPassword : '';
    const rawNew = typeof newPassword === 'string' ? newPassword : '';

    if (!rawCurrent) {
      return res.status(400).json({ error: 'Current password is required' });
    }
    if (rawNew.length < 6 || rawNew.length > 128) {
      return res.status(400).json({ error: 'New password must be between 6 and 128 characters' });
    }

    const userRes = await pool.query(
      `SELECT id, password_hash FROM users WHERE id = $1;`,
      [req.user.sub]
    );
    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: 'User account not found' });
    }

    const valid = await verifyPassword(rawCurrent, userRes.rows[0].password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }

    const nextHash = await hashPassword(rawNew);
    await pool.query(
      `UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2;`,
      [nextHash, req.user.sub]
    );

    return res.json({ message: 'Password updated successfully.' });
  } catch (err) {
    next(err);
  }
});

export default router;

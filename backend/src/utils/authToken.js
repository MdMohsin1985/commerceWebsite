import crypto from 'node:crypto';

const TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

function getSigningSecret() {
  const secret = process.env.JWT_SECRET || process.env.AUTH_SECRET || process.env.ADMIN_API_KEY;
  if (!secret) {
    throw new Error('JWT_SECRET (or AUTH_SECRET / ADMIN_API_KEY) must be configured for user authentication.');
  }
  return secret;
}

function toBase64Url(input) {
  return Buffer.from(input, 'utf8').toString('base64url');
}

/**
 * Issues a signed HS256 JWT containing user ID, email, and role.
 */
export function createAuthToken(user) {
  const now = Math.floor(Date.now() / 1000);
  const header = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = toBase64Url(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      role: user.role,
      iat: now,
      exp: now + TOKEN_TTL_SECONDS,
    })
  );

  const signingInput = `${header}.${payload}`;
  const signature = crypto
    .createHmac('sha256', getSigningSecret())
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signature}`;
}

/**
 * Verifies a signed HS256 JWT and returns its payload, or null if invalid/expired.
 */
export function verifyAuthToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [header, payload, signature] = parts;
  if (!header || !payload || !signature) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`${header}.${payload}`)
    .digest('base64url');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const now = Math.floor(Date.now() / 1000);
    if (!decoded || typeof decoded.sub !== 'number' || typeof decoded.exp !== 'number' || decoded.exp < now) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

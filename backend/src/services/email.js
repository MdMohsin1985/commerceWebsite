const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

export function isBrevoConfigured() {
  return Boolean(process.env.BREVO_API_KEY && process.env.BREVO_SENDER_EMAIL);
}

/**
 * Sends a 6-digit password reset code via Brevo Transactional Email API v3.
 * Returns `{ sent: true, messageId }` on success, `{ sent: false, skipped: true }`
 * when Brevo env vars are missing, or `{ sent: false, error }` on failure.
 */
export async function sendPasswordResetEmail({ to, name, code }) {
  if (!isBrevoConfigured()) {
    return { sent: false, skipped: true };
  }

  const senderEmail = process.env.BREVO_SENDER_EMAIL.trim();
  const senderName = (process.env.BREVO_SENDER_NAME || 'Fitness Store').trim();
  const displayName = name ? `Hi ${name},` : 'Hi,';

  try {
    const res = await fetch(BREVO_ENDPOINT, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': process.env.BREVO_API_KEY.trim(),
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: to, name: name || to }],
        subject: 'Your Password Reset Code',
        textContent: `${displayName}\n\nYour 6-digit password reset code is: ${code}\n\nThis code expires in 15 minutes. If you did not request a password reset, you can safely ignore this email.`,
        htmlContent: `
          <div style="font-family: system-ui, -apple-system, sans-serif; max-width: 480px; margin: 0 auto; padding: 20px; color: #1e293b;">
            <h2 style="margin: 0 0 12px; color: #0f172a;">Password Reset Code</h2>
            <p style="margin: 0 0 16px;">${displayName}</p>
            <p style="margin: 0 0 16px;">Use the 6-digit code below to reset your password:</p>
            <div style="font-size: 28px; font-weight: 700; letter-spacing: 6px; padding: 14px 20px; background: #e0f2fe; color: #0c4a6e; border-radius: 8px; text-align: center; margin-bottom: 16px;">
              ${code}
            </div>
            <p style="margin: 0; font-size: 13px; color: #475569;">
              This code expires in 15 minutes. If you didn't request this, you can safely ignore this email.
            </p>
          </div>
        `,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error('[BREVO] API error:', res.status, data);
      return { sent: false, error: data.message || `Brevo HTTP ${res.status}` };
    }

    console.log(`[BREVO] Password reset email sent to ${to} (messageId: ${data.messageId})`);
    return { sent: true, messageId: data.messageId };
  } catch (err) {
    console.error('[BREVO] Network error:', err.message);
    return { sent: false, error: err.message };
  }
}


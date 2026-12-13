import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isBrevoConfigured, sendPasswordResetEmail } from '../src/services/email.js';
import { buildInvoicePdfBuffer } from '../src/services/invoice.js';

describe('Brevo email service & PDF invoice service', () => {
  const origKey = process.env.BREVO_API_KEY;
  const origSender = process.env.BREVO_SENDER_EMAIL;
  const origFetch = global.fetch;

  afterEach(() => {
    process.env.BREVO_API_KEY = origKey;
    process.env.BREVO_SENDER_EMAIL = origSender;
    global.fetch = origFetch;
  });

  it('skips sending when Brevo credentials are missing', async () => {
    delete process.env.BREVO_API_KEY;
    delete process.env.BREVO_SENDER_EMAIL;

    assert.equal(isBrevoConfigured(), false);
    const result = await sendPasswordResetEmail({
      to: 'user@example.com',
      name: 'Mohsin',
      code: '123456',
    });
    assert.deepEqual(result, { sent: false, skipped: true });
  });

  it('sends password reset email via Brevo API and returns messageId on 201', async () => {
    process.env.BREVO_API_KEY = 'test-brevo-key';
    process.env.BREVO_SENDER_EMAIL = 'noreply@example.com';

    let capturedRequest = null;
    global.fetch = async (url, init) => {
      capturedRequest = { url, init, body: JSON.parse(init.body) };
      return new Response(JSON.stringify({ messageId: '<msg-123@brevo>' }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    };

    const result = await sendPasswordResetEmail({
      to: 'mohsin@example.com',
      name: 'Mohsin',
      code: '654321',
    });

    assert.deepEqual(result, { sent: true, messageId: '<msg-123@brevo>' });
    assert.equal(capturedRequest.url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(capturedRequest.init.headers['api-key'], 'test-brevo-key');
    assert.match(capturedRequest.body.textContent, /654321/);
  });

  it('surfaces Brevo API and network errors cleanly without throwing', async () => {
    process.env.BREVO_API_KEY = 'bad-key';
    process.env.BREVO_SENDER_EMAIL = 'noreply@example.com';

    global.fetch = async () =>
      new Response(JSON.stringify({ message: 'Key not found' }), { status: 401 });
    const apiErr = await sendPasswordResetEmail({ to: 'a@b.com', name: 'A', code: '111111' });
    assert.deepEqual(apiErr, { sent: false, error: 'Key not found' });

    global.fetch = async () => {
      throw new Error('Network offline');
    };
    const netErr = await sendPasswordResetEmail({ to: 'a@b.com', name: 'A', code: '111111' });
    assert.deepEqual(netErr, { sent: false, error: 'Network offline' });
  });

  it('generates a valid PDF invoice buffer with header and EOF markers', async () => {
    const buffer = await buildInvoicePdfBuffer({
      order: {
        order_number: 'ORD-TEST-0001',
        customer_name: 'Mohsin',
        customer_phone: '918825508918',
        status: 'PARTIALLY_REFUNDED',
        total_paise: 1800,
        refunded_paise: 500,
        refundable_paise: 1300,
        created_at: '2026-12-06T10:00:00.000Z',
        items: [
          {
            sku: 'POC-GLOVES-01',
            name: 'Boxing Gloves',
            quantity: 1,
            refunded_quantity: 0,
            unit_price_paise: 1300,
          },
          {
            sku: 'POC-ROPE-02',
            name: 'Skipping Rope',
            quantity: 1,
            refunded_quantity: 1,
            unit_price_paise: 500,
          },
        ],
        refunds: [
          {
            razorpay_refund_id: 'rfnd_test_01',
            amount_paise: 500,
            status: 'PROCESSED',
          },
        ],
      },
      payment: {
        razorpay_payment_id: 'pay_test_01',
        created_at: '2026-12-06T10:01:00.000Z',
      },
      customerAccount: {
        email: 'mohsinsang@gmail.com',
        address_line1: '123 Fitness Street',
        city: 'Bengaluru',
        state: 'Karnataka',
        postal_code: '560001',
        country: 'India',
      },
    });

    assert.equal(Buffer.isBuffer(buffer), true);
    assert.ok(buffer.length > 500);
    const header = buffer.subarray(0, 5).toString('utf8');
    const tail = buffer.subarray(-20).toString('utf8');
    assert.equal(header, '%PDF-');
    assert.match(tail, /%%EOF/);
  });
});

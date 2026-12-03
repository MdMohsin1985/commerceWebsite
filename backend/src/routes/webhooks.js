import express from 'express';
import crypto from 'crypto';
import { pool } from '../config/db.js';
import { sendOrderConfirmationWhatsApp } from '../services/whatsapp.js';

const router = express.Router();

// Helper to verify HMAC-SHA256 signatures safely
function verifyHmacSignature(payloadString, signature, secret) {
  if (!signature || !secret) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(payloadString)
    .digest('hex');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

// POST /api/webhooks/razorpay — Server-to-Server Payment Capture Webhook
// NOTE: Requires express.raw({ type: 'application/json' }) mounted before express.json() in server.js
router.post('/razorpay', async (req, res, next) => {
  const signature = req.headers['x-razorpay-signature'];
  const rawBody = req.body instanceof Buffer ? req.body.toString('utf8') : JSON.stringify(req.body);

  if (!verifyHmacSignature(rawBody, signature, process.env.RAZORPAY_WEBHOOK_SECRET)) {
    console.warn('Rejected webhook with invalid signature');
    return res.status(401).json({ error: 'Invalid webhook signature' });
  }

  const event = JSON.parse(rawBody);
  const eventType = event.event;

  // Acknowledge non-payment events cleanly so Razorpay stops retrying
  if (eventType !== 'payment.captured' && eventType !== 'payment.failed') {
    return res.json({ status: 'ignored', event: eventType });
  }

  const paymentEntity = event.payload?.payment?.entity;
  if (!paymentEntity) {
    return res.status(400).json({ error: 'Malformed payment payload' });
  }

  const {
    id: razorpayPaymentId,
    order_id: razorpayOrderId,
    amount: amountPaise,
    error_description: failureReason,
  } = paymentEntity;

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Idempotency check: has this payment ID already been processed?
    const existingPayment = await client.query(
      `SELECT id FROM payments WHERE razorpay_payment_id = $1;`,
      [razorpayPaymentId]
    );

    if (existingPayment.rows.length > 0) {
      await client.query('COMMIT');
      return res.json({ status: 'already_processed', payment_id: razorpayPaymentId });
    }

    // 2. Lock matching order row
    const orderRes = await client.query(
      `SELECT id, order_number, customer_name, customer_phone, total_paise, status
       FROM orders
       WHERE razorpay_order_id = $1
       FOR UPDATE;`,
      [razorpayOrderId]
    );

    if (orderRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: `No order found for razorpay_order_id ${razorpayOrderId}` });
    }

    const order = orderRes.rows[0];

    if (eventType === 'payment.captured') {
      // 3a. Record captured payment & flip order to PAID
      await client.query(
        `INSERT INTO payments (order_id, razorpay_payment_id, razorpay_signature, amount_paise, status)
         VALUES ($1, $2, $3, $4, 'CAPTURED');`,
        [order.id, razorpayPaymentId, signature, amountPaise]
      );

      await client.query(
        `UPDATE orders
         SET status = 'PAID', updated_at = NOW()
         WHERE id = $1;`,
        [order.id]
      );

      await client.query('COMMIT');

      // 4. Fire WhatsApp confirmation outside DB transaction
      const waResult = await sendOrderConfirmationWhatsApp({
        phone: order.customer_phone,
        customerName: order.customer_name,
        orderNumber: order.order_number,
        amountPaise: order.total_paise,
      });

      return res.json({
        status: 'captured',
        order_number: order.order_number,
        whatsapp: waResult.sent ? 'sent' : 'skipped_or_failed',
      });
    } else {
      // 3b. Record failed payment & restore reserved stock!
      await client.query(
        `INSERT INTO payments (order_id, razorpay_payment_id, razorpay_signature, amount_paise, status, failure_reason)
         VALUES ($1, $2, $3, $4, 'FAILED', $5);`,
        [order.id, razorpayPaymentId, signature, amountPaise, failureReason || 'Payment failed']
      );

      if (order.status === 'CREATED') {
        await client.query(
          `UPDATE orders SET status = 'FAILED', updated_at = NOW() WHERE id = $1;`,
          [order.id]
        );

        // Release reserved inventory back to products
        await client.query(
          `UPDATE products p
           SET stock_qty = p.stock_qty + oi.quantity
           FROM order_items oi
           WHERE oi.order_id = $1 AND p.id = oi.product_id;`,
          [order.id]
        );
      }

      await client.query('COMMIT');
      return res.json({ status: 'failed_recorded', order_number: order.order_number });
    }
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

export default router;
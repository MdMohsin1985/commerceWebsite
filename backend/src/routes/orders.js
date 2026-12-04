import { sendOrderConfirmationWhatsApp, sendRefundConfirmationWhatsApp } from '../services/whatsapp.js';
import express from 'express';
import crypto from 'crypto';
import { pool } from '../config/db.js';
import { redis } from '../config/redis.js';
import { razorpay } from '../config/razorpay.js';

const router = express.Router();
const CACHE_KEY = 'catalog:products:active';

// POST /api/orders/create — Concurrency-Safe Checkout
router.post('/create', async (req, res, next) => {
  const { customer_name, customer_phone, items } = req.body;

  if (!customer_name || !customer_phone || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'customer_name, customer_phone, and non-empty items[] are required' });
  }

  // Normalize phone to 9198XXXXXXXX format for Meta WhatsApp API
  const normalizedPhone = String(customer_phone).replace(/\D/g, '');
  if (normalizedPhone.length < 10) {
    return res.status(400).json({ error: 'Invalid customer_phone format' });
  }

  // Sort product IDs ascending before locking to prevent deadlocks across concurrent carts
  const sortedItems = [...items]
    .map((i) => ({ product_id: Number(i.product_id), quantity: Number(i.quantity) }))
    .sort((a, b) => a.product_id - b.product_id);

  if (sortedItems.some((i) => !Number.isInteger(i.product_id) || !Number.isInteger(i.quantity) || i.quantity <= 0)) {
    return res.status(400).json({ error: 'Each item requires a valid product_id and positive integer quantity' });
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    let totalPaise = 0;
    const verifiedLineItems = [];

    // 1. Lock each product row in ascending ID order & validate stock
    for (const item of sortedItems) {
      const { rows } = await client.query(
        `SELECT id, sku, name, price_paise, stock_qty, is_active
         FROM products
         WHERE id = $1
         FOR UPDATE;`,
        [item.product_id]
      );

      if (rows.length === 0 || !rows[0].is_active) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: `Product ${item.product_id} not found or inactive` });
      }

      const product = rows[0];

      if (product.stock_qty < item.quantity) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: 'Insufficient stock',
          product_id: product.id,
          name: product.name,
          available: product.stock_qty,
          requested: item.quantity,
        });
      }

      totalPaise += product.price_paise * item.quantity;
      verifiedLineItems.push({
        product_id: product.id,
        name: product.name,
        quantity: item.quantity,
        unit_price_paise: product.price_paise,
      });
    }

    // 2. Decrement stock atomically inside the transaction
    for (const item of verifiedLineItems) {
      await client.query(
        `UPDATE products
         SET stock_qty = stock_qty - $1
         WHERE id = $2;`,
        [item.quantity, item.product_id]
      );
    }

    // 3. Create internal order & line items
    const orderNumber = `ORD-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const orderInsert = await client.query(
      `INSERT INTO orders (order_number, customer_name, customer_phone, total_paise, status)
       VALUES ($1, $2, $3, $4, 'CREATED')
       RETURNING id, order_number, total_paise, status, created_at;`,
      [orderNumber, customer_name.trim(), normalizedPhone, totalPaise]
    );
    const order = orderInsert.rows[0];

    for (const item of verifiedLineItems) {
      await client.query(
        `INSERT INTO order_items (order_id, product_id, quantity, unit_price_paise)
         VALUES ($1, $2, $3, $4);`,
        [order.id, item.product_id, item.quantity, item.unit_price_paise]
      );
    }

    // 4. Create matching Razorpay order (if Razorpay fails, catch block rolls back stock!)
    const rzpOrder = await razorpay.orders.create({
      amount: totalPaise,
      currency: 'INR',
      receipt: order.order_number,
      notes: {
        internal_order_id: String(order.id),
        customer_phone: normalizedPhone,
      },
    });

    await client.query(
      `UPDATE orders
       SET razorpay_order_id = $1, updated_at = NOW()
       WHERE id = $2;`,
      [rzpOrder.id, order.id]
    );

    await client.query('COMMIT');

    // 5. Bust stale Redis product cache so updated stock reflects immediately
    await redis.del(CACHE_KEY);

    return res.status(201).json({
      message: 'Order created and stock reserved',
      order: {
        ...order,
        razorpay_order_id: rzpOrder.id,
        items: verifiedLineItems,
      },
      razorpay: {
        key_id: process.env.RAZORPAY_KEY_ID,
        order_id: rzpOrder.id,
        amount: rzpOrder.amount,
        currency: rzpOrder.currency,
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// GET /api/orders/:orderNumber — Order Status & Line Items Lookup
router.get('/:orderNumber', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT o.id, o.order_number, o.customer_name, o.customer_phone, o.total_paise,
              o.status, o.razorpay_order_id, o.created_at, o.updated_at,
              COALESCE(
                json_agg(
                  json_build_object(
                    'product_id', oi.product_id,
                    'name', p.name,
                    'quantity', oi.quantity,
                    'unit_price_paise', oi.unit_price_paise
                  )
                ) FILTER (WHERE oi.id IS NOT NULL),
                '[]'
              ) AS items
       FROM orders o
       LEFT JOIN order_items oi ON oi.order_id = o.id
       LEFT JOIN products p ON p.id = oi.product_id
       WHERE o.order_number = $1
       GROUP BY o.id;`,
      [req.params.orderNumber]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }

    return res.json({ order: rows[0] });
  } catch (err) {
    next(err);
  }
});

// GET /api/orders — Admin list of recent orders (for M6 Admin Dashboard)
router.get('/', async (req, res, next) => {
  try {
    if (req.headers['x-admin-key'] !== process.env.ADMIN_API_KEY) {
      return res.status(401).json({ error: 'Unauthorized: invalid x-admin-key' });
    }

    const { rows } = await pool.query(
      `SELECT id, order_number, customer_name, customer_phone, total_paise, status, razorpay_order_id, created_at
       FROM orders
       ORDER BY created_at DESC
       LIMIT 50;`
    );

    return res.json({ orders: rows });
  } catch (err) {
    next(err);
  }
});

// POST /api/orders/:orderNumber/refund — Process Full Refund & Restore Stock
router.post('/:orderNumber/refund', async (req, res, next) => {
  const { reason = 'Customer requested refund', evidence_url = null } = req.body || {};
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Lock order row
    const orderRes = await client.query(
      `SELECT id, order_number, customer_name, customer_phone, total_paise, status
       FROM orders
       WHERE order_number = $1
       FOR UPDATE;`,
      [req.params.orderNumber]
    );

    if (orderRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Order not found' });
    }

    const order = orderRes.rows[0];

    if (order.status !== 'PAID') {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Cannot refund order in status "${order.status}". Only PAID orders can be refunded.`,
      });
    }

    // 2. Fetch captured payment record
    const payRes = await client.query(
      `SELECT id, razorpay_payment_id, amount_paise
       FROM payments
       WHERE order_id = $1 AND status = 'CAPTURED'
       ORDER BY id DESC
       LIMIT 1;`,
      [order.id]
    );

    if (payRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'No captured payment found for this order' });
    }

    const payment = payRes.rows[0];

    // 3. Call Razorpay Refunds API (for simulated pay_test_ IDs, create a mock refund ID)
    let razorpayRefundId;
    if (payment.razorpay_payment_id.startsWith('pay_test_')) {
      razorpayRefundId = `rfnd_sim_${Date.now()}`;
    } else {
      const rzpRefund = await razorpay.payments.refund(payment.razorpay_payment_id, {
        amount: payment.amount_paise,
        notes: { order_number: order.order_number, reason },
      });
      razorpayRefundId = rzpRefund.id;
    }

    // 4. Record refund, update order status, and restore inventory
    const refundInsert = await client.query(
      `INSERT INTO refunds (order_id, payment_id, razorpay_refund_id, amount_paise, reason, evidence_url, status)
      VALUES ($1, $2, $3, $4, $5, $6, 'PROCESSED')
      RETURNING id, razorpay_refund_id, amount_paise, reason, evidence_url, status, created_at;`,
      [order.id, payment.id, razorpayRefundId, payment.amount_paise, reason, evidence_url]
    );

    await client.query(
      `UPDATE orders
       SET status = 'REFUNDED', updated_at = NOW()
       WHERE id = $1;`,
      [order.id]
    );

    await client.query(
      `UPDATE products p
       SET stock_qty = p.stock_qty + oi.quantity
       FROM order_items oi
       WHERE oi.order_id = $1 AND p.id = oi.product_id;`,
      [order.id]
    );

    await client.query('COMMIT');

    // 5. Invalidate Redis catalog cache so restored stock shows immediately
    await redis.del(CACHE_KEY);

    // 6. Send WhatsApp refund alert
    const waResult = await sendRefundConfirmationWhatsApp({
      phone: order.customer_phone,
      customerName: order.customer_name,
      orderNumber: order.order_number,
      amountPaise: payment.amount_paise,
      refundId: razorpayRefundId,
    });

    return res.json({
      message: 'Refund processed and stock restored',
      order_number: order.order_number,
      refund: refundInsert.rows[0],
      whatsapp: waResult.sent ? 'sent' : 'skipped_or_failed',
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// POST /api/orders/verify-payment — Instant Browser Checkout Signature Verification
router.post('/verify-payment', async (req, res, next) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({ error: 'Missing Razorpay verification fields' });
  }

  const expectedSignature = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');

  if (expectedSignature !== razorpay_signature) {
    return res.status(401).json({ error: 'Invalid payment signature' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existing = await client.query(
      `SELECT id FROM payments WHERE razorpay_payment_id = $1;`,
      [razorpay_payment_id]
    );

    const orderRes = await client.query(
      `SELECT id, order_number, customer_name, customer_phone, total_paise, status
       FROM orders
       WHERE razorpay_order_id = $1
       FOR UPDATE;`,
      [razorpay_order_id]
    );

    if (orderRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Order not found' });
    }

    const order = orderRes.rows[0];

    if (existing.rows.length === 0) {
      await client.query(
        `INSERT INTO payments (order_id, razorpay_payment_id, razorpay_signature, amount_paise, status)
         VALUES ($1, $2, $3, $4, 'CAPTURED');`,
        [order.id, razorpay_payment_id, razorpay_signature, order.total_paise]
      );

      await client.query(
        `UPDATE orders SET status = 'PAID', updated_at = NOW() WHERE id = $1;`,
        [order.id]
      );
    }

    await client.query('COMMIT');

    if (existing.rows.length === 0) {
      await sendOrderConfirmationWhatsApp({
        phone: order.customer_phone,
        customerName: order.customer_name,
        orderNumber: order.order_number,
        amountPaise: order.total_paise,
      });
    }

    return res.json({ status: 'PAID', order_number: order.order_number });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// POST /api/orders/:orderNumber/cancel — Release stock for abandoned CREATED orders
router.post('/:orderNumber/cancel', async (req, res, next) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const orderRes = await client.query(
      `SELECT id, order_number, status
       FROM orders
       WHERE order_number = $1
       FOR UPDATE;`,
      [req.params.orderNumber]
    );

    if (orderRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Order not found' });
    }

    const order = orderRes.rows[0];
    if (order.status !== 'CREATED') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Cannot cancel order in "${order.status}" status` });
    }

    await client.query(
      `UPDATE orders SET status = 'FAILED', updated_at = NOW() WHERE id = $1;`,
      [order.id]
    );

    await client.query(
      `UPDATE products p
       SET stock_qty = p.stock_qty + oi.quantity
       FROM order_items oi
       WHERE oi.order_id = $1 AND p.id = oi.product_id;`,
      [order.id]
    );

    await client.query('COMMIT');
    await redis.del(CACHE_KEY);

    return res.json({ status: 'CANCELLED', order_number: order.order_number });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

export default router;
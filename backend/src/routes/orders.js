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

export default router;
import { sendOrderConfirmationWhatsApp, sendRefundConfirmationWhatsApp } from '../services/whatsapp.js';
import express from 'express';
import crypto from 'crypto';
import { pool } from '../config/db.js';
import { invalidateCatalogCache } from '../config/cache.js';
import { razorpay } from '../config/razorpay.js';
import { requireAdmin } from '../middleware/adminAuth.js';
import { optionalAuth, requireAuth } from '../middleware/userAuth.js';

const router = express.Router();

function mergeOrderItems(items) {
  const byProduct = new Map();
  for (const raw of items) {
    const productId = Number(raw.product_id);
    const quantity = Number(raw.quantity);
    if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(quantity) || quantity <= 0) {
      return null;
    }
    byProduct.set(productId, (byProduct.get(productId) ?? 0) + quantity);
  }
  return Array.from(byProduct.entries())
    .map(([product_id, quantity]) => ({ product_id, quantity }))
    .sort((a, b) => a.product_id - b.product_id);
}

function resolveRefundSelections(requestedItems, orderItems) {
  const byOrderItemId = new Map(orderItems.map((row) => [row.id, row]));
  const byProductId = new Map(orderItems.map((row) => [row.product_id, row]));

  if (requestedItems === undefined) {
    const allRemaining = orderItems
      .map((row) => ({
        orderItem: row,
        quantity: row.quantity - row.refunded_quantity,
      }))
      .filter((entry) => entry.quantity > 0);

    if (allRemaining.length === 0) {
      return { error: 'No refundable items remaining on this order', status: 400 };
    }
    return { selections: allRemaining };
  }

  if (!Array.isArray(requestedItems) || requestedItems.length === 0) {
    return { error: 'Select at least one product to refund in items[]', status: 400 };
  }

  const aggregatedQtyByOrderItemId = new Map();

  for (const entry of requestedItems) {
    const hasOrderItemId = entry?.order_item_id !== undefined && entry?.order_item_id !== null;
    const orderItem = hasOrderItemId
      ? byOrderItemId.get(Number(entry.order_item_id))
      : byProductId.get(Number(entry?.product_id));

    if (!orderItem) {
      return { error: 'One or more selected items do not belong to this order', status: 400 };
    }

    const remaining = orderItem.quantity - orderItem.refunded_quantity;
    if (remaining <= 0) {
      return {
        error: `"${orderItem.name}" has already been fully refunded`,
        status: 409,
      };
    }

    const requestedQty =
      entry?.quantity === undefined || entry?.quantity === null
        ? remaining
        : Number(entry.quantity);

    if (!Number.isInteger(requestedQty) || requestedQty <= 0) {
      return {
        error: `Invalid refund quantity for "${orderItem.name}"`,
        status: 400,
      };
    }

    const nextTotal = (aggregatedQtyByOrderItemId.get(orderItem.id) ?? 0) + requestedQty;
    if (nextTotal > remaining) {
      return {
        error: `Cannot refund ${nextTotal} of "${orderItem.name}" (only ${remaining} refundable remaining)`,
        status: 409,
      };
    }

    aggregatedQtyByOrderItemId.set(orderItem.id, nextTotal);
  }

  const selections = Array.from(aggregatedQtyByOrderItemId.entries()).map(([id, quantity]) => ({
    orderItem: byOrderItemId.get(id),
    quantity,
  }));

  return { selections };
}

// POST /api/orders/create — Concurrency-Safe Checkout
router.post('/create', optionalAuth, async (req, res, next) => {
  const { customer_name, customer_phone, items } = req.body;

  if (!customer_name || !customer_phone || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'customer_name, customer_phone, and non-empty items[] are required' });
  }

  // Normalize phone to 9198XXXXXXXX format for Meta WhatsApp API
  const normalizedPhone = String(customer_phone).replace(/\D/g, '');
  if (normalizedPhone.length < 10) {
    return res.status(400).json({ error: 'Invalid customer_phone format' });
  }

  // Merge duplicate product IDs and sort ascending before locking to prevent deadlocks
  const sortedItems = mergeOrderItems(items);

  if (!sortedItems || sortedItems.length === 0) {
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
      `INSERT INTO orders (order_number, user_id, customer_name, customer_phone, total_paise, status)
       VALUES ($1, $2, $3, $4, $5, 'CREATED')
       RETURNING id, order_number, total_paise, status, created_at;`,
      [orderNumber, req.user?.sub ?? null, customer_name.trim(), normalizedPhone, totalPaise]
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
    await invalidateCatalogCache();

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

// GET /api/orders/my — Signed-in user's recent orders
router.get('/my', requireAuth, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, order_number, total_paise, status, created_at
       FROM orders
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 25;`,
      [req.user.sub]
    );
    return res.json({ orders: rows });
  } catch (err) {
    next(err);
  }
});

// GET /api/orders/:orderNumber — Order Status, Line Items & Refund History Lookup
router.get('/:orderNumber', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT o.id, o.order_number, o.customer_name, o.customer_phone, o.total_paise,
              o.status, o.razorpay_order_id, o.created_at, o.updated_at,
              COALESCE(
                json_agg(
                  json_build_object(
                    'order_item_id', oi.id,
                    'product_id', oi.product_id,
                    'sku', p.sku,
                    'name', p.name,
                    'image_url', p.image_url,
                    'quantity', oi.quantity,
                    'refunded_quantity', oi.refunded_quantity,
                    'refundable_quantity', (oi.quantity - oi.refunded_quantity),
                    'unit_price_paise', oi.unit_price_paise
                  )
                  ORDER BY oi.id ASC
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

    const order = rows[0];

    const refundsRes = await pool.query(
      `SELECT r.id, r.razorpay_refund_id, r.amount_paise, r.reason, r.evidence_url, r.status, r.created_at,
              COALESCE(
                json_agg(
                  json_build_object(
                    'order_item_id', ri.order_item_id,
                    'product_id', oi.product_id,
                    'name', p.name,
                    'quantity', ri.quantity,
                    'unit_price_paise', ri.unit_price_paise
                  )
                  ORDER BY ri.id ASC
                ) FILTER (WHERE ri.id IS NOT NULL),
                '[]'
              ) AS items
       FROM refunds r
       LEFT JOIN refund_items ri ON ri.refund_id = r.id
       LEFT JOIN order_items oi ON oi.id = ri.order_item_id
       LEFT JOIN products p ON p.id = oi.product_id
       WHERE r.order_id = $1
       GROUP BY r.id
       ORDER BY r.created_at DESC, r.id DESC;`,
      [order.id]
    );

    const refundedPaise = refundsRes.rows
      .filter((r) => r.status === 'PROCESSED')
      .reduce((sum, r) => sum + r.amount_paise, 0);

    return res.json({
      order: {
        ...order,
        refunded_paise: refundedPaise,
        refundable_paise: Math.max(0, order.total_paise - refundedPaise),
        refunds: refundsRes.rows,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/orders — Admin list of recent orders with optional status & search filters
router.get('/', requireAdmin, async (req, res, next) => {
  try {
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    const conditions = [];
    const params = [];

    if (statusFilter && statusFilter !== 'ALL') {
      params.push(statusFilter);
      conditions.push(`o.status = $${params.length}`);
    }

    if (search) {
      params.push(`%${search}%`);
      conditions.push(
        `(o.order_number ILIKE $${params.length} OR o.customer_name ILIKE $${params.length} OR o.customer_phone ILIKE $${params.length})`
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const { rows } = await pool.query(
      `SELECT o.id, o.order_number, o.customer_name, o.customer_phone, o.total_paise,
              o.status, o.razorpay_order_id, o.created_at,
              COALESCE(SUM(r.amount_paise) FILTER (WHERE r.status = 'PROCESSED'), 0)::INTEGER AS refunded_paise,
              COUNT(DISTINCT r.id) FILTER (WHERE r.status = 'PROCESSED')::INTEGER AS refund_count
       FROM orders o
       LEFT JOIN refunds r ON r.order_id = o.id
       ${whereClause}
       GROUP BY o.id
       ORDER BY o.created_at DESC
       LIMIT 50;`,
      params
    );

    return res.json({ orders: rows });
  } catch (err) {
    next(err);
  }
});

// POST /api/orders/:orderNumber/refund — Process Full or Item-Level Partial Refund & Restore Stock
router.post('/:orderNumber/refund', async (req, res, next) => {
  const { reason = 'Customer requested refund', evidence_url = null, items } = req.body || {};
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

    if (order.status !== 'PAID' && order.status !== 'PARTIALLY_REFUNDED') {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Cannot refund order in status "${order.status}". Only PAID or PARTIALLY_REFUNDED orders can be refunded.`,
      });
    }

    // 2. Lock order items and resolve selected items/quantities
    const itemsRes = await client.query(
      `SELECT oi.id, oi.product_id, oi.quantity, oi.refunded_quantity, oi.unit_price_paise, p.name
       FROM order_items oi
       JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = $1
       ORDER BY oi.id ASC
       FOR UPDATE OF oi;`,
      [order.id]
    );

    const resolved = resolveRefundSelections(items, itemsRes.rows);
    if (resolved.error) {
      await client.query('ROLLBACK');
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const { selections } = resolved;
    const refundAmountPaise = selections.reduce(
      (sum, sel) => sum + sel.quantity * sel.orderItem.unit_price_paise,
      0
    );

    // 3. Fetch captured payment record & verify remaining refundable amount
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

    const refundedSumRes = await client.query(
      `SELECT COALESCE(SUM(amount_paise), 0)::INTEGER AS refunded_paise
       FROM refunds
       WHERE order_id = $1 AND status = 'PROCESSED';`,
      [order.id]
    );
    const alreadyRefundedPaise = refundedSumRes.rows[0].refunded_paise;

    if (alreadyRefundedPaise + refundAmountPaise > payment.amount_paise) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: `Refund amount (${refundAmountPaise}) exceeds remaining captured payment balance (${payment.amount_paise - alreadyRefundedPaise})`,
      });
    }

    // 4. Call Razorpay Refunds API (for simulated pay_test_ IDs, create a mock refund ID)
    let razorpayRefundId;
    if (payment.razorpay_payment_id.startsWith('pay_test_')) {
      razorpayRefundId = `rfnd_sim_${Date.now()}`;
    } else {
      const rzpRefund = await razorpay.payments.refund(payment.razorpay_payment_id, {
        amount: refundAmountPaise,
        notes: {
          order_number: order.order_number,
          reason,
          items: selections.map((s) => `${s.orderItem.product_id}x${s.quantity}`).join(','),
        },
      });
      razorpayRefundId = rzpRefund.id;
    }

    // 5. Record refund, refund line items, update order_items, restore stock, and set order status
    const refundInsert = await client.query(
      `INSERT INTO refunds (order_id, payment_id, razorpay_refund_id, amount_paise, reason, evidence_url, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'PROCESSED')
       RETURNING id, razorpay_refund_id, amount_paise, reason, evidence_url, status, created_at;`,
      [order.id, payment.id, razorpayRefundId, refundAmountPaise, reason, evidence_url]
    );
    const refund = refundInsert.rows[0];

    const refundedItemsSummary = [];
    for (const sel of selections) {
      await client.query(
        `INSERT INTO refund_items (refund_id, order_item_id, quantity, unit_price_paise)
         VALUES ($1, $2, $3, $4);`,
        [refund.id, sel.orderItem.id, sel.quantity, sel.orderItem.unit_price_paise]
      );

      await client.query(
        `UPDATE order_items
         SET refunded_quantity = refunded_quantity + $1
         WHERE id = $2;`,
        [sel.quantity, sel.orderItem.id]
      );

      await client.query(
        `UPDATE products
         SET stock_qty = stock_qty + $1
         WHERE id = $2;`,
        [sel.quantity, sel.orderItem.product_id]
      );

      refundedItemsSummary.push({
        order_item_id: sel.orderItem.id,
        product_id: sel.orderItem.product_id,
        name: sel.orderItem.name,
        quantity: sel.quantity,
        unit_price_paise: sel.orderItem.unit_price_paise,
      });
    }

    const refundedQtyByItemId = new Map(selections.map((s) => [s.orderItem.id, s.quantity]));
    const isFullyRefunded = itemsRes.rows.every(
      (row) => row.refunded_quantity + (refundedQtyByItemId.get(row.id) ?? 0) >= row.quantity
    );
    const nextOrderStatus = isFullyRefunded ? 'REFUNDED' : 'PARTIALLY_REFUNDED';

    await client.query(
      `UPDATE orders
       SET status = $1, updated_at = NOW()
       WHERE id = $2;`,
      [nextOrderStatus, order.id]
    );

    await client.query('COMMIT');

    // 6. Invalidate Redis catalog cache so restored stock shows immediately
    await invalidateCatalogCache();

    // 7. Send WhatsApp refund alert for the actual refunded amount
    const waResult = await sendRefundConfirmationWhatsApp({
      phone: order.customer_phone,
      customerName: order.customer_name,
      orderNumber: order.order_number,
      amountPaise: refundAmountPaise,
      refundId: razorpayRefundId,
    });

    return res.json({
      message: isFullyRefunded
        ? 'Full refund processed and stock restored'
        : 'Partial refund processed for selected items and stock restored',
      order_number: order.order_number,
      order_status: nextOrderStatus,
      refund,
      refunded_items: refundedItemsSummary,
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
    await invalidateCatalogCache();

    return res.json({ status: 'CANCELLED', order_number: order.order_number });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

export default router;
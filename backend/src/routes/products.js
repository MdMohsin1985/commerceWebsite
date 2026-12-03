import express from 'express';
import { pool } from '../config/db.js';
import { redis } from '../config/redis.js';

const router = express.Router();
const CACHE_KEY = 'catalog:products:active';
const CACHE_TTL_SECONDS = 300; // 5 minutes

// GET /api/products — Cache-Aside Read
router.get('/', async (req, res, next) => {
  const start = performance.now();
  try {
    // 1. Check Redis first
    const cached = await redis.get(CACHE_KEY);
    if (cached) {
      const durationMs = (performance.now() - start).toFixed(2);
      res.set('X-Cache', 'HIT');
      res.set('X-Response-Time', `${durationMs}ms`);
      return res.json({ source: 'redis', latency_ms: Number(durationMs), products: JSON.parse(cached) });
    }

    // 2. Cache MISS -> Query Neon PostgreSQL
    const { rows } = await pool.query(
      `SELECT id, sku, name, description, price_paise, stock_qty, image_url
       FROM products
       WHERE is_active = TRUE
       ORDER BY id ASC;`
    );

    // 3. Populate Redis with TTL
    await redis.set(CACHE_KEY, JSON.stringify(rows), 'EX', CACHE_TTL_SECONDS);

    const durationMs = (performance.now() - start).toFixed(2);
    res.set('X-Cache', 'MISS');
    res.set('X-Response-Time', `${durationMs}ms`);
    return res.json({ source: 'postgres', latency_ms: Number(durationMs), products: rows });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/products/:id — Admin Update + Cache Invalidation
router.patch('/:id', async (req, res, next) => {
  try {
    if (req.headers['x-admin-key'] !== process.env.ADMIN_API_KEY) {
      return res.status(401).json({ error: 'Unauthorized: invalid x-admin-key' });
    }

    const { id } = req.params;
    const { price_paise, stock_qty } = req.body;

    const { rows } = await pool.query(
      `UPDATE products
       SET price_paise = COALESCE($1, price_paise),
           stock_qty = COALESCE($2, stock_qty)
       WHERE id = $3
       RETURNING id, sku, name, price_paise, stock_qty;`,
      [price_paise ?? null, stock_qty ?? null, id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Product not found' });
    }

    // Invalidate stale catalog cache immediately
    await redis.del(CACHE_KEY);

    return res.json({ message: 'Product updated & cache invalidated', product: rows[0] });
  } catch (err) {
    next(err);
  }
});

export default router;
import express from 'express';
import { pool } from '../config/db.js';
import { redis } from '../config/redis.js';
import {
  CATALOG_CACHE_KEY,
  CATALOG_CACHE_TTL_SECONDS,
  invalidateCatalogCache,
} from '../config/cache.js';
import { requireAdmin } from '../middleware/adminAuth.js';

const router = express.Router();
const PRODUCT_COLUMNS =
  'id, sku, name, description, price_paise, stock_qty, image_url, is_active, sort_order, created_at';

function isValidHttpUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

// GET /api/products — Public Cache-Aside Read (active products only)
router.get('/', async (req, res, next) => {
  const start = performance.now();
  try {
    const cached = await redis.get(CATALOG_CACHE_KEY);
    if (cached) {
      const durationMs = (performance.now() - start).toFixed(2);
      res.set('X-Cache', 'HIT');
      res.set('X-Response-Time', `${durationMs}ms`);
      return res.json({ source: 'redis', latency_ms: Number(durationMs), products: JSON.parse(cached) });
    }

    const { rows } = await pool.query(
      `SELECT id, sku, name, description, price_paise, stock_qty, image_url, sort_order
       FROM products
       WHERE is_active = TRUE
       ORDER BY sort_order ASC, id ASC;`
    );

    await redis.set(CATALOG_CACHE_KEY, JSON.stringify(rows), 'EX', CATALOG_CACHE_TTL_SECONDS);

    const durationMs = (performance.now() - start).toFixed(2);
    res.set('X-Cache', 'MISS');
    res.set('X-Response-Time', `${durationMs}ms`);
    return res.json({ source: 'postgres', latency_ms: Number(durationMs), products: rows });
  } catch (err) {
    next(err);
  }
});

// GET /api/products/all — Admin list of all products (hidden first, then active by sort_order)
router.get('/all', requireAdmin, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT ${PRODUCT_COLUMNS}
       FROM products
       ORDER BY is_active ASC, sort_order ASC, id ASC;`
    );
    return res.json({ products: rows });
  } catch (err) {
    next(err);
  }
});

// POST /api/products — Admin Create Product + Cache Invalidation
router.post('/', requireAdmin, async (req, res, next) => {
  try {
    const {
      sku,
      name,
      description = '',
      price_paise,
      stock_qty = 0,
      image_url,
      is_active = true,
    } = req.body || {};

    const cleanSku = typeof sku === 'string' ? sku.trim() : '';
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanDescription = typeof description === 'string' ? description.trim() : '';
    const cleanImageUrl = typeof image_url === 'string' ? image_url.trim() : '';
    const price = Number(price_paise);
    const stock = Number(stock_qty);

    if (!cleanSku || cleanSku.length > 50) {
      return res.status(400).json({ error: 'sku is required (max 50 characters)' });
    }
    if (!cleanName || cleanName.length > 150) {
      return res.status(400).json({ error: 'name is required (max 150 characters)' });
    }
    if (!Number.isInteger(price) || price <= 0) {
      return res.status(400).json({ error: 'price_paise must be a positive integer' });
    }
    if (!Number.isInteger(stock) || stock < 0) {
      return res.status(400).json({ error: 'stock_qty must be a non-negative integer' });
    }
    if (!isValidHttpUrl(cleanImageUrl)) {
      return res.status(400).json({ error: 'image_url must be a valid http/https URL' });
    }
    if (typeof is_active !== 'boolean') {
      return res.status(400).json({ error: 'is_active must be a boolean' });
    }

    const { rows } = await pool.query(
      `INSERT INTO products (sku, name, description, price_paise, stock_qty, image_url, is_active, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM products))
       RETURNING ${PRODUCT_COLUMNS};`,
      [cleanSku, cleanName, cleanDescription, price, stock, cleanImageUrl, is_active]
    );

    await invalidateCatalogCache();

    return res.status(201).json({
      message: 'Product created & cache invalidated',
      product: rows[0],
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A product with this SKU already exists' });
    }
    next(err);
  }
});

// POST /api/products/reorder — Admin Reorder Products + Cache Invalidation
router.post('/reorder', requireAdmin, async (req, res, next) => {
  const rawIds = req.body?.orderedIds;
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    return res.status(400).json({ error: 'orderedIds must be a non-empty array of product IDs' });
  }

  const orderedIds = rawIds.map((id) => Number(id));
  if (
    orderedIds.some((id) => !Number.isInteger(id) || id <= 0) ||
    new Set(orderedIds).size !== orderedIds.length
  ) {
    return res.status(400).json({ error: 'orderedIds must contain unique positive integer IDs' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existingRes = await client.query(
      `SELECT id FROM products ORDER BY sort_order ASC, id ASC FOR UPDATE;`
    );
    const existingIds = existingRes.rows.map((r) => r.id);
    const existingSet = new Set(existingIds);

    if (orderedIds.some((id) => !existingSet.has(id))) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'One or more product IDs do not exist' });
    }

    const providedSet = new Set(orderedIds);
    const fullSequence = [...orderedIds, ...existingIds.filter((id) => !providedSet.has(id))];

    for (let idx = 0; idx < fullSequence.length; idx += 1) {
      await client.query(`UPDATE products SET sort_order = $1 WHERE id = $2;`, [
        idx + 1,
        fullSequence[idx],
      ]);
    }

    const updatedRes = await client.query(
      `SELECT ${PRODUCT_COLUMNS}
       FROM products
       ORDER BY is_active ASC, sort_order ASC, id ASC;`
    );

    await client.query('COMMIT');
    await invalidateCatalogCache();

    return res.json({
      message: 'Product order updated & cache invalidated',
      products: updatedRes.rows,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// PATCH /api/products/:id — Admin Update + Cache Invalidation
router.patch('/:id', requireAdmin, async (req, res, next) => {
  try {
    const productId = Number(req.params.id);
    if (!Number.isInteger(productId) || productId <= 0) {
      return res.status(400).json({ error: 'Invalid product id' });
    }

    const { sku, name, description, price_paise, stock_qty, image_url, is_active } = req.body || {};

    let cleanSku = null;
    if (sku !== undefined) {
      cleanSku = typeof sku === 'string' ? sku.trim() : '';
      if (!cleanSku || cleanSku.length > 50) {
        return res.status(400).json({ error: 'sku must be a non-empty string (max 50 chars)' });
      }
    }

    let cleanName = null;
    if (name !== undefined) {
      cleanName = typeof name === 'string' ? name.trim() : '';
      if (!cleanName || cleanName.length > 150) {
        return res.status(400).json({ error: 'name must be a non-empty string (max 150 chars)' });
      }
    }

    let cleanDescription = null;
    if (description !== undefined) {
      if (typeof description !== 'string') {
        return res.status(400).json({ error: 'description must be a string' });
      }
      cleanDescription = description.trim();
    }

    let cleanPrice = null;
    if (price_paise !== undefined && price_paise !== null) {
      cleanPrice = Number(price_paise);
      if (!Number.isInteger(cleanPrice) || cleanPrice <= 0) {
        return res.status(400).json({ error: 'price_paise must be a positive integer' });
      }
    }

    let cleanStock = null;
    if (stock_qty !== undefined && stock_qty !== null) {
      cleanStock = Number(stock_qty);
      if (!Number.isInteger(cleanStock) || cleanStock < 0) {
        return res.status(400).json({ error: 'stock_qty must be a non-negative integer' });
      }
    }

    let cleanImageUrl = null;
    if (image_url !== undefined) {
      cleanImageUrl = typeof image_url === 'string' ? image_url.trim() : '';
      if (!isValidHttpUrl(cleanImageUrl)) {
        return res.status(400).json({ error: 'image_url must be a valid http/https URL' });
      }
    }

    let cleanIsActive = null;
    if (is_active !== undefined && is_active !== null) {
      if (typeof is_active !== 'boolean') {
        return res.status(400).json({ error: 'is_active must be a boolean' });
      }
      cleanIsActive = is_active;
    }

    const { rows } = await pool.query(
      `UPDATE products
       SET sku = COALESCE($1, sku),
           name = COALESCE($2, name),
           description = COALESCE($3, description),
           price_paise = COALESCE($4, price_paise),
           stock_qty = COALESCE($5, stock_qty),
           image_url = COALESCE($6, image_url),
           is_active = COALESCE($7, is_active)
       WHERE id = $8
       RETURNING ${PRODUCT_COLUMNS};`,
      [
        cleanSku,
        cleanName,
        cleanDescription,
        cleanPrice,
        cleanStock,
        cleanImageUrl,
        cleanIsActive,
        productId,
      ]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Product not found' });
    }

    await invalidateCatalogCache();

    return res.json({ message: 'Product updated & cache invalidated', product: rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A product with this SKU already exists' });
    }
    next(err);
  }
});

export default router;

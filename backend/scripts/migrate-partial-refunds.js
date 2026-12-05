import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const { Client } = pg;

const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('Missing DATABASE_URL_UNPOOLED / DATABASE_URL in .env');
}

const client = new Client({ connectionString });

await client.connect();
try {
  await client.query('BEGIN');

  await client.query(`
    ALTER TABLE orders
    DROP CONSTRAINT IF EXISTS orders_status_check;
  `);

  await client.query(`
    ALTER TABLE orders
    ADD CONSTRAINT orders_status_check
    CHECK (status IN ('CREATED', 'PAID', 'PARTIALLY_REFUNDED', 'FAILED', 'REFUND_REQUESTED', 'REFUNDED'));
  `);

  await client.query(`
    ALTER TABLE order_items
    ADD COLUMN IF NOT EXISTS refunded_quantity INTEGER NOT NULL DEFAULT 0;
  `);

  await client.query(`
    ALTER TABLE order_items
    DROP CONSTRAINT IF EXISTS order_items_refunded_quantity_check;
  `);

  await client.query(`
    ALTER TABLE order_items
    ADD CONSTRAINT order_items_refunded_quantity_check
    CHECK (refunded_quantity >= 0 AND refunded_quantity <= quantity);
  `);

  await client.query(`
    ALTER TABLE refunds
    ADD COLUMN IF NOT EXISTS evidence_url TEXT;
  `);

  await client.query(`
    CREATE TABLE IF NOT EXISTS refund_items (
      id SERIAL PRIMARY KEY,
      refund_id INTEGER NOT NULL REFERENCES refunds(id) ON DELETE CASCADE,
      order_item_id INTEGER NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise > 0)
    );
  `);

  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_refund_items_refund_id ON refund_items(refund_id);
  `);

  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_refund_items_order_item_id ON refund_items(order_item_id);
  `);

  // Backfill refunded_quantity for any historical orders already marked REFUNDED
  await client.query(`
    UPDATE order_items oi
    SET refunded_quantity = oi.quantity
    FROM orders o
    WHERE oi.order_id = o.id
      AND o.status = 'REFUNDED'
      AND oi.refunded_quantity = 0;
  `);

  await client.query('COMMIT');
  console.log('Partial refund schema migration applied successfully.');
} catch (err) {
  await client.query('ROLLBACK');
  console.error('Migration failed:', err);
  process.exitCode = 1;
} finally {
  await client.end();
}

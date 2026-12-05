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
    ALTER TABLE products
    ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
  `);

  // Initialize deterministic sort_order for existing products that still have 0
  await client.query(`
    WITH ranked AS (
      SELECT id, ROW_NUMBER() OVER (ORDER BY sort_order ASC, id ASC) AS seq
      FROM products
    )
    UPDATE products p
    SET sort_order = ranked.seq
    FROM ranked
    WHERE p.id = ranked.id
      AND p.sort_order = 0;
  `);

  await client.query('COMMIT');
  console.log('Product sort_order migration applied successfully.');
} catch (err) {
  await client.query('ROLLBACK');
  console.error('Migration failed:', err);
  process.exitCode = 1;
} finally {
  await client.end();
}

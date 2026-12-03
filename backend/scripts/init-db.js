import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import pg from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const { Pool } = pg;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

try {
  const schemaSql = fs.readFileSync(path.resolve(__dirname, '../db/schema.sql'), 'utf8');
  const seedSql = fs.readFileSync(path.resolve(__dirname, '../db/seed.sql'), 'utf8');

  console.log('Applying schema.sql...');
  await pool.query(schemaSql);

  console.log('Applying seed.sql...');
  await pool.query(seedSql);

  const { rows } = await pool.query('SELECT id, sku, name, price_paise, stock_qty FROM products ORDER BY id;');
  console.log('LAB 1 COMPLETE — SEEDED PRODUCTS:');
  console.table(rows);
} catch (err) {
  console.error('DB INIT FAILED:', err.message);
} finally {
  await pool.end();
}
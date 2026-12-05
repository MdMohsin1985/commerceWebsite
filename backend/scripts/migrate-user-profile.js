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
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS address_line1 VARCHAR(200),
    ADD COLUMN IF NOT EXISTS address_line2 VARCHAR(200),
    ADD COLUMN IF NOT EXISTS city VARCHAR(100),
    ADD COLUMN IF NOT EXISTS state VARCHAR(100),
    ADD COLUMN IF NOT EXISTS postal_code VARCHAR(20),
    ADD COLUMN IF NOT EXISTS country VARCHAR(80) NOT NULL DEFAULT 'India';
  `);

  await client.query('COMMIT');
  console.log('User profile/address migration applied successfully.');
} catch (err) {
  await client.query('ROLLBACK');
  console.error('Migration failed:', err);
  process.exitCode = 1;
} finally {
  await client.end();
}

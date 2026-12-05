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
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      email VARCHAR(255) UNIQUE NOT NULL,
      phone VARCHAR(15),
      password_hash TEXT NOT NULL,
      role VARCHAR(20) NOT NULL DEFAULT 'CUSTOMER'
        CHECK (role IN ('CUSTOMER', 'ADMIN')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await client.query(`
    ALTER TABLE users
    ALTER COLUMN phone DROP NOT NULL;
  `);

  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
  `);

  await client.query(`
    ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
  `);

  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id);
  `);

  await client.query('COMMIT');
  console.log('Users table migration applied successfully.');
} catch (err) {
  await client.query('ROLLBACK');
  console.error('Migration failed:', err);
  process.exitCode = 1;
} finally {
  await client.end();
}

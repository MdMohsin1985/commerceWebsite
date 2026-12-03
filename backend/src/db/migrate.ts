import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { loadEnv } from "../config/env.js";

const { Client } = pg;

/**
 * Runs schema migrations over the direct/unpooled connection (`DATABASE_URL_UNPOOLED`)
 * per Neon best practices, avoiding PgBouncer transaction-pooling limitations for DDL.
 */
export async function runMigrations(): Promise<void> {
  const env = loadEnv();
  const client = new Client({
    connectionString: env.databaseUrlUnpooled,
  });

  await client.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS products (
        id SERIAL PRIMARY KEY,
        slug TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
        stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  } finally {
    await client.end();
  }
}

const currentFile = path.resolve(fileURLToPath(import.meta.url)).toLowerCase();
const entryFile = process.argv[1] ? path.resolve(process.argv[1]).toLowerCase() : "";

if (entryFile === currentFile) {
  runMigrations()
    .then(() => {
      console.log("Database migrations applied.");
    })
    .catch((err) => {
      console.error("Migration failed:", err);
      process.exitCode = 1;
    });
}

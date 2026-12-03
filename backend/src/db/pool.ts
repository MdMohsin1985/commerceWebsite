import pg from "pg";
import { loadEnv } from "../config/env.js";

const { Pool } = pg;

const env = loadEnv();

/**
 * Shared connection pool using Neon's pooled connection string (`DATABASE_URL`).
 * Reused across requests in this long-running Node.js server.
 */
export const pool = new Pool({
  connectionString: env.databaseUrl,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

pool.on("error", (err) => {
  console.error("Unexpected Postgres pool error:", err);
});

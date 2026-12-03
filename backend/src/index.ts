import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { loadEnv } from "./config/env.js";
import { pool } from "./db/pool.js";

const PRODUCT_COLUMNS =
  "id, slug, name, description, price_cents, stock, created_at";

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function isPgErrorWithCode(err: unknown, code: string): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: string }).code === code
  );
}

async function handleRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  const method = req.method ?? "GET";

  if (method === "GET" && url.pathname === "/health") {
    const result = await pool.query<{
      ok: number;
      database: string;
      user: string;
      version: string;
    }>(
      'SELECT 1 AS ok, current_database() AS database, current_user AS "user", version() AS version'
    );
    const row = result.rows[0];
    sendJson(res, 200, {
      status: "ok",
      branch: process.env.NEON_BRANCH ?? null,
      postgres: row,
    });
    return;
  }

  if (method === "GET" && url.pathname === "/api/products") {
    const rawLimit = Number(url.searchParams.get("limit") ?? "50");
    const limit = Number.isInteger(rawLimit)
      ? Math.min(Math.max(rawLimit, 1), 100)
      : 50;
    const result = await pool.query(
      `SELECT ${PRODUCT_COLUMNS} FROM products ORDER BY id ASC LIMIT $1`,
      [limit]
    );
    sendJson(res, 200, { products: result.rows });
    return;
  }

  if (method === "POST" && url.pathname === "/api/products") {
    let body: Record<string, unknown>;
    try {
      const parsed = await readJsonBody(req);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        sendJson(res, 400, { error: "Request body must be a JSON object" });
        return;
      }
      body = parsed as Record<string, unknown>;
    } catch {
      sendJson(res, 400, { error: "Invalid JSON body" });
      return;
    }

    const slug = typeof body.slug === "string" ? body.slug.trim() : "";
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const description =
      typeof body.description === "string" ? body.description.trim() : "";
    const priceCents = body.price_cents;
    const stock = body.stock ?? 0;

    if (
      !slug ||
      !name ||
      typeof priceCents !== "number" ||
      !Number.isInteger(priceCents) ||
      priceCents < 0 ||
      typeof stock !== "number" ||
      !Number.isInteger(stock) ||
      stock < 0
    ) {
      sendJson(res, 400, {
        error:
          "Required: non-empty string `slug` and `name`, non-negative integer `price_cents`, optional non-negative integer `stock`.",
      });
      return;
    }

    try {
      const result = await pool.query(
        `INSERT INTO products (slug, name, description, price_cents, stock)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING ${PRODUCT_COLUMNS}`,
        [slug, name, description, priceCents, stock]
      );
      sendJson(res, 201, { product: result.rows[0] });
    } catch (err) {
      if (isPgErrorWithCode(err, "23505")) {
        sendJson(res, 409, { error: `Product with slug "${slug}" already exists` });
        return;
      }
      throw err;
    }
    return;
  }

  if (method === "DELETE" && url.pathname.startsWith("/api/products/")) {
    const slug = decodeURIComponent(url.pathname.slice("/api/products/".length));
    if (!slug) {
      sendJson(res, 400, { error: "Product slug is required" });
      return;
    }
    const result = await pool.query(
      `DELETE FROM products WHERE slug = $1 RETURNING ${PRODUCT_COLUMNS}`,
      [slug]
    );
    if (result.rowCount === 0) {
      sendJson(res, 404, { error: `Product "${slug}" not found` });
      return;
    }
    sendJson(res, 200, { deleted: result.rows[0] });
    return;
  }

  sendJson(res, 404, { error: "Not found" });
}

const env = loadEnv();

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((err) => {
    console.error("Unhandled request error:", err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: "Internal server error" });
    } else {
      res.end();
    }
  });
});

server.listen(env.port, () => {
  console.log(`Backend listening on http://localhost:${env.port}`);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`Received ${signal}, shutting down...`);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

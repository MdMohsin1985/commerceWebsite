import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../..");

// Load root .env / .env.local if present without overriding injected runtime env vars
dotenv.config({ path: path.join(repoRoot, ".env") });
dotenv.config({ path: path.join(repoRoot, ".env.local") });

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === "") {
    throw new Error(
      `Missing required environment variable ${name}. Run \`neon deploy\` or \`neon env pull\` in the project root.`
    );
  }
  return value;
}

export interface AppEnv {
  port: number;
  databaseUrl: string;
  databaseUrlUnpooled: string;
  neonBranch: string | undefined;
}

export function loadEnv(): AppEnv {
  const rawPort = process.env.PORT ?? "3001";
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid PORT value: ${rawPort}`);
  }

  return {
    port,
    databaseUrl: requireEnv("DATABASE_URL"),
    databaseUrlUnpooled: requireEnv("DATABASE_URL_UNPOOLED"),
    neonBranch: process.env.NEON_BRANCH,
  };
}

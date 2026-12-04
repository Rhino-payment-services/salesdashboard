import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function connectionString() {
  if (process.env.DIRECT_URL) return process.env.DIRECT_URL;
  const env = readFileSync(join(root, ".env"), "utf8");
  const line = env.split("\n").find((item) => item.startsWith("DIRECT_URL="));
  if (!line) throw new Error("DIRECT_URL is missing from .env");
  return line.slice("DIRECT_URL=".length).trim().replace(/^["']|["']$/g, "");
}

function poolConfig() {
  const raw = connectionString();
  const url = new URL(raw);
  url.searchParams.delete("sslmode");
  url.searchParams.delete("schema");
  return {
    connectionString: url.toString(),
    ssl: { rejectUnauthorized: false },
    max: 4
  };
}

export const pool = new pg.Pool(poolConfig());

export function query(text, params) {
  return pool.query(text, params);
}

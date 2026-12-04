import { createReadStream, existsSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { pool, query } from "./db.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const port = Number(process.env.PORT || 4173);
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8"
};

function send(response, status, body, type) {
  response.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  response.end(body);
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, "http://localhost");
    if (url.pathname === "/api/summary") {
      const result = await query(`
        SELECT count(*)::int AS transactions,
               count(*) FILTER (WHERE status = 'SUCCESS')::int AS successful,
               min(day)::text AS start,
               max(day)::text AS end,
               coalesce(sum(amount) FILTER (WHERE status = 'SUCCESS'), 0) AS tpv
        FROM sales.transactions
      `);
      send(response, 200, JSON.stringify(result.rows[0]), "application/json; charset=utf-8");
      return;
    }

    const requested = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
    const path = normalize(join(root, requested));
    if (!path.startsWith(root) || !existsSync(path)) {
      send(response, 404, "Not found", "text/plain; charset=utf-8");
      return;
    }
    response.writeHead(200, { "content-type": types[extname(path)] || "application/octet-stream" });
    createReadStream(path).pipe(response);
  } catch (error) {
    send(response, 500, error.message || "Database error", "text/plain; charset=utf-8");
  }
});

server.listen(port, () => {
  console.log("Sales dashboard http://localhost:" + port);
});

process.on("SIGINT", async () => {
  await pool.end();
  process.exit(0);
});

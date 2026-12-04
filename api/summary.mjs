import { query } from "../server/db.mjs";

export default async function handler(request, response) {
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    response.status(405).json({ error: "GET only" });
    return;
  }
  try {
    const result = await query(`
      SELECT count(*)::int AS transactions,
             count(*) FILTER (WHERE status = 'SUCCESS')::int AS successful,
             min(day)::text AS start,
             max(day)::text AS end,
             coalesce(sum(amount) FILTER (WHERE status = 'SUCCESS'), 0) AS tpv
      FROM sales.transactions
    `);
    response.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=300");
    response.status(200).json(result.rows[0]);
  } catch (error) {
    response.status(500).json({ error: "Database query failed" });
  }
}

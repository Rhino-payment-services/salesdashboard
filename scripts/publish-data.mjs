import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { query } from "../server/db.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = join(root, "data");

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function emptyBucket(key, label, start, end) {
  return {
    key, label, start, end,
    attempts: 0, success: 0, failed: 0, other: 0,
    volume: 0, revenue: 0, subsidies: 0, netIncome: 0,
    telecom: 0, partnerFee: 0, tax: 0, totalFee: 0,
    customers: 0, customerIds: [],
    byType: [], byChannel: [], byPartner: []
  };
}

function monthEnd(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  const last = new Date(year, month, 0);
  const day = String(last.getDate()).padStart(2, "0");
  return monthKey + "-" + day;
}

function weekBounds(dayKey) {
  const [year, month, day] = dayKey.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  const start = new Date(date);
  start.setDate(date.getDate() - ((date.getDay() + 1) % 7));
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  const format = (value) => {
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    return value.getFullYear() + "-" + m + "-" + d;
  };
  const label = (value) => value.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return { key: format(start), start: format(start), end: format(end), label: label(start) + " – " + label(end) };
}

async function main() {
  const days = await query(`
    SELECT day::text AS day,
           count(*)::int AS attempts,
           count(*) FILTER (WHERE status = 'SUCCESS')::int AS success,
           count(*) FILTER (WHERE status = 'FAILED')::int AS failed,
           count(*) FILTER (WHERE status NOT IN ('SUCCESS', 'FAILED'))::int AS other,
           coalesce(sum(amount) FILTER (WHERE status = 'SUCCESS'), 0) AS volume,
           coalesce(sum(CASE WHEN rukapay_fee > 0 THEN rukapay_fee ELSE 0 END) FILTER (WHERE status = 'SUCCESS'), 0) AS revenue,
           coalesce(sum(CASE WHEN rukapay_fee < 0 THEN abs(rukapay_fee) ELSE 0 END) FILTER (WHERE status = 'SUCCESS'), 0) AS subsidies,
           coalesce(sum(telecom_fee) FILTER (WHERE status = 'SUCCESS'), 0) AS telecom,
           coalesce(sum(partner_fee) FILTER (WHERE status = 'SUCCESS'), 0) AS partner_fee,
           coalesce(sum(government_tax) FILTER (WHERE status = 'SUCCESS'), 0) AS tax,
           coalesce(sum(total_fee) FILTER (WHERE status = 'SUCCESS'), 0) AS total_fee,
           count(DISTINCT sender_customer_id) FILTER (WHERE status = 'SUCCESS' AND sender_customer_id IS NOT NULL)::int AS customers
    FROM sales.transactions
    GROUP BY day
    ORDER BY day
  `);
  const customers = await query(`
    SELECT day::text AS day, array_agg(DISTINCT sender_customer_id ORDER BY sender_customer_id) AS ids
    FROM sales.transactions
    WHERE status = 'SUCCESS' AND sender_customer_id IS NOT NULL
    GROUP BY day
  `);
  const dims = await query(`
    SELECT day::text AS day, 'type' AS kind, coalesce(nullif(type, ''), 'Unspecified') AS name,
           count(*)::int AS orders, coalesce(sum(amount), 0) AS volume,
           coalesce(sum(CASE WHEN rukapay_fee > 0 THEN rukapay_fee ELSE 0 END), 0) AS revenue
    FROM sales.transactions WHERE status = 'SUCCESS' GROUP BY 1, 3
    UNION ALL
    SELECT day::text, 'channel', coalesce(nullif(channel, ''), 'Unspecified'),
           count(*)::int, coalesce(sum(amount), 0),
           coalesce(sum(CASE WHEN rukapay_fee > 0 THEN rukapay_fee ELSE 0 END), 0)
    FROM sales.transactions WHERE status = 'SUCCESS' GROUP BY 1, 3
    UNION ALL
    SELECT day::text, 'partner', coalesce(nullif(partner, ''), 'Unspecified'),
           count(*)::int, coalesce(sum(amount), 0),
           coalesce(sum(CASE WHEN rukapay_fee > 0 THEN rukapay_fee ELSE 0 END), 0)
    FROM sales.transactions WHERE status = 'SUCCESS' GROUP BY 1, 3
  `);

  const customerIds = new Map(customers.rows.map((row) => [row.day, row.ids || []]));
  const dimMap = new Map();
  for (const row of dims.rows) {
    const key = row.day + "|" + row.kind;
    const list = dimMap.get(key) || [];
    list.push({
      name: row.name,
      orders: row.orders,
      volume: round2(row.volume),
      revenue: round2(row.revenue)
    });
    dimMap.set(key, list);
  }

  const dayBuckets = [];
  const weekBuckets = new Map();
  const monthBuckets = new Map();
  const yearBuckets = new Map();

  function absorb(bucket, row, ids) {
    bucket.attempts += row.attempts;
    bucket.success += row.success;
    bucket.failed += row.failed;
    bucket.other += row.other;
    bucket.volume = round2(bucket.volume + Number(row.volume));
    bucket.revenue = round2(bucket.revenue + Number(row.revenue));
    bucket.subsidies = round2(bucket.subsidies + Number(row.subsidies));
    bucket.netIncome = round2(bucket.revenue - bucket.subsidies);
    bucket.telecom = round2(bucket.telecom + Number(row.telecom));
    bucket.partnerFee = round2(bucket.partnerFee + Number(row.partner_fee));
    bucket.tax = round2(bucket.tax + Number(row.tax));
    bucket.totalFee = round2(bucket.totalFee + Number(row.total_fee));
    if (ids) {
      const set = new Set(bucket.customerIds);
      ids.forEach((id) => set.add(id));
      bucket.customerIds = [...set].sort((a, b) => a - b);
      bucket.customers = bucket.customerIds.length;
    }
  }

  for (const row of days.rows) {
    const label = new Date(row.day + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    const bucket = emptyBucket(row.day, label, row.day, row.day);
    const ids = customerIds.get(row.day) || [];
    absorb(bucket, row, ids);
    bucket.byType = (dimMap.get(row.day + "|type") || []).sort((a, b) => b.revenue - a.revenue);
    bucket.byChannel = (dimMap.get(row.day + "|channel") || []).sort((a, b) => b.revenue - a.revenue);
    bucket.byPartner = (dimMap.get(row.day + "|partner") || []).sort((a, b) => b.revenue - a.revenue);
    dayBuckets.push(bucket);

    const week = weekBounds(row.day);
    const weekBucket = weekBuckets.get(week.key) || emptyBucket(week.key, week.label, week.start, week.end);
    absorb(weekBucket, row, ids);
    weekBuckets.set(week.key, weekBucket);

    const monthKey = row.day.slice(0, 7);
    const monthLabel = new Date(row.day + "T00:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    const monthBucket = monthBuckets.get(monthKey) || emptyBucket(monthKey, monthLabel, monthKey + "-01", monthEnd(monthKey));
    absorb(monthBucket, row, ids);
    monthBuckets.set(monthKey, monthBucket);

    const yearKey = row.day.slice(0, 4);
    const yearBucket = yearBuckets.get(yearKey) || emptyBucket(yearKey, yearKey, yearKey + "-01-01", yearKey + "-12-31");
    absorb(yearBucket, row, ids);
    yearBuckets.set(yearKey, yearBucket);
  }

  function stripIds(bucket) {
    const copy = { ...bucket };
    delete copy.customerIds;
    return copy;
  }

  const start = dayBuckets[0] ? dayBuckets[0].key : "2026-01-01";
  const end = dayBuckets.length ? dayBuckets[dayBuckets.length - 1].key : "2026-12-31";
  const parsed = days.rows.reduce((total, row) => total + row.attempts, 0);
  const performance = {
    currency: "UGX",
    company: "RukaPay",
    range: { start, end },
    sources: ["sales.transactions"],
    directory: { merchants: [], partners: [], salesVolumeFilled: 0 },
    coverage: {
      rows: parsed,
      parsed,
      skipped: 0,
      merchants: 0,
      merchantsMatched: 0,
      attributedOrders: 0,
      attributedVolume: 0,
      nameCollisions: 0
    },
    grains: {
      day: dayBuckets,
      week: [...weekBuckets.values()].map(stripIds),
      month: [...monthBuckets.values()].map(stripIds),
      year: [...yearBuckets.values()].map(stripIds)
    },
    sales: []
  };

  const ledger = await query(`
    SELECT transaction_id AS id, day::text AS day, month, receiver_name AS name, partner,
           'Unassigned' AS rep, amount AS tpv, total_fee AS gross,
           CASE WHEN rukapay_fee > 0 THEN rukapay_fee ELSE 0 END AS net
    FROM sales.transactions
    WHERE status = 'SUCCESS'
    ORDER BY day, transaction_id
  `);

  const masters = {
    merchants: [],
    partners: [],
    assignments: [],
    repMap: [],
    pipeline: [],
    setup: { reps: ["Unassigned"], merchantsPerRepPerWeek: 3 }
  };

  mkdirSync(dataDir, { recursive: true });
  writeFileSync(join(dataDir, "performance.js"), "window.PERFORMANCE = " + JSON.stringify(performance) + ";\n");
  writeFileSync(join(dataDir, "ledger.js"), "window.LEDGER = " + JSON.stringify({ txns: ledger.rows }) + ";\n");
  writeFileSync(join(dataDir, "masters.js"), "window.MASTERS = " + JSON.stringify(masters) + ";\n");
  console.log("days", dayBuckets.length, "transactions", parsed, "successful", ledger.rows.length, "range", start, end);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});

const data = window.PERFORMANCE;
const STORAGE_KEY = "company-performance-targets-v1";

const metricMeta = {
  volume: { label: "TPV", money: true },
  gross: { label: "Gross Revenue", money: true },
  revenue: { label: "Net Revenue", money: true },
  orders: { label: "Orders", money: false },
  customers: { label: "Customers", money: false }
};

const state = { grain: "month", metric: "volume", rangeFrom: "", rangeTo: "" };

const PLAN = {
  week: { tpv: 237000000, gross: 10700000, rukapay: 5000000, merchants: 16, partners: 2 },
  month: { tpv: 948000000, gross: 42000000, rukapay: 20000000, merchants: 64, partners: 5 },
  year: { tpv: 12324000000, gross: 556000000, rukapay: 260000000, merchants: 832, partners: 80 }
};

const REP_WEEKLY = {
  Allan: { merchants: 3, gross: 57572.5 },
  "Daniel Wakabi": { merchants: 3, gross: 26714.5 },
  Denise: { merchants: 3, gross: 41461 },
  "Mutorine Silas": { merchants: 3, gross: 116937.5 },
  Portia: { merchants: 3, gross: 93026.5 },
  Sharif: { merchants: 3, gross: 118127 },
  EMMANUEL: { merchants: 0, gross: 1035 },
  "Service Provider": { merchants: 0, gross: 0 },
  Unassigned: { merchants: 3, gross: 133220.93 },
  "Team Lead": { merchants: 0, gross: 5750216.03 }
};

function money(value) {
  const amount = Number(value) || 0;
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  if (abs >= 1e9) return sign + "UGX " + (abs / 1e9).toFixed(2) + "B";
  if (abs >= 1e6) return sign + "UGX " + (abs / 1e6).toFixed(2) + "M";
  if (abs >= 1e3) return sign + "UGX " + (abs / 1e3).toFixed(1) + "K";
  return sign + "UGX " + Math.round(abs).toLocaleString("en-UG");
}

function exact(value) {
  const amount = Number(value) || 0;
  const sign = amount < 0 ? "-" : "";
  return sign + "UGX " + Math.round(Math.abs(amount)).toLocaleString("en-UG");
}

function count(value) {
  return Math.round(Number(value) || 0).toLocaleString("en-UG");
}

function metricValue(period, metric) {
  if (!period) return 0;
  if (metric === "gross") return Number(period.totalFee) || 0;
  if (metric === "orders") return Number(period.success) || 0;
  return Number(period[metric]) || 0;
}

function formatMetric(metric, value) {
  return metricMeta[metric].money ? money(value) : count(value);
}

function parseKey(key) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function formatKey(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return date.getFullYear() + "-" + month + "-" + day;
}

function addDays(key, amount) {
  const date = parseKey(key);
  date.setDate(date.getDate() + amount);
  return formatKey(date);
}

function emptyDay(key) {
  const label = parseKey(key).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return {
    key: key,
    label: label,
    start: key,
    end: key,
    attempts: 0,
    success: 0,
    failed: 0,
    other: 0,
    volume: 0,
    revenue: 0,
    subsidies: 0,
    netIncome: 0,
    telecom: 0,
    partnerFee: 0,
    tax: 0,
    totalFee: 0,
    customers: 0,
    byType: [],
    byChannel: [],
    byPartner: []
  };
}

let cachedDays = null;
function daySeries() {
  if (cachedDays) return cachedDays;
  const byKey = new Map(data.grains.day.map((day) => [day.key, day]));
  const days = [];
  const cursor = parseKey(data.range.start);
  const last = parseKey(data.range.end);
  while (cursor <= last) {
    const key = formatKey(cursor);
    days.push(byKey.get(key) || emptyDay(key));
    cursor.setDate(cursor.getDate() + 1);
  }
  cachedDays = days;
  return days;
}

function clampKey(key) {
  if (!key || key < "2025-01-01") return "2025-01-01";
  if (key > "2027-12-31") return "2027-12-31";
  return key;
}

function inclusiveDays(from, to) {
  return Math.round((parseKey(to) - parseKey(from)) / 86400000) + 1;
}

function addMonths(key, amount) {
  const date = parseKey(key);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + amount);
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, last));
  return formatKey(date);
}

function weekStartKey(dateKey) {
  const date = parseKey(dateKey);
  date.setDate(date.getDate() - ((date.getDay() + 1) % 7));
  return formatKey(date);
}

function prettyDay(key) {
  return parseKey(key).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function prettyDate(key) {
  return parseKey(key).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function customerIdsOf(day) {
  if (day.customerIds == null) return [];
  return Array.isArray(day.customerIds) ? day.customerIds : [day.customerIds];
}

function addDim(map, rows) {
  (rows || []).forEach((row) => {
    const current = map.get(row.name) || { name: row.name, orders: 0, volume: 0, revenue: 0 };
    current.orders += Number(row.orders) || 0;
    current.volume += Number(row.volume) || 0;
    current.revenue += Number(row.revenue) || 0;
    map.set(row.name, current);
  });
}

function aggregateDays(days, key, label, start, end) {
  const customers = new Set();
  const types = new Map();
  const channels = new Map();
  const partners = new Map();
  const bucket = {
    key: key || "",
    label: label || "",
    start: start || "",
    end: end || "",
    attempts: 0,
    success: 0,
    failed: 0,
    other: 0,
    volume: 0,
    revenue: 0,
    subsidies: 0,
    netIncome: 0,
    telecom: 0,
    partnerFee: 0,
    tax: 0,
    totalFee: 0,
    customers: 0,
    byType: [],
    byChannel: [],
    byPartner: []
  };
  days.forEach((day) => {
    ["attempts", "success", "failed", "other", "volume", "revenue", "subsidies", "netIncome", "telecom", "partnerFee", "tax", "totalFee"].forEach((field) => {
      bucket[field] += Number(day[field]) || 0;
    });
    customerIdsOf(day).forEach((id) => customers.add(id));
    addDim(types, day.byType);
    addDim(channels, day.byChannel);
    addDim(partners, day.byPartner);
  });
  bucket.customers = customers.size;
  bucket.byType = [...types.values()];
  bucket.byChannel = [...channels.values()];
  bucket.byPartner = [...partners.values()];
  return bucket;
}

function daysBetween(from, to) {
  return daySeries().filter((day) => day.key >= from && day.key <= to);
}

function isFullRange() {
  return state.rangeFrom === data.range.start && state.rangeTo === data.range.end;
}

function yearBucket() {
  return data.grains.year[0];
}

function scopeBucket() {
  const days = daysBetween(state.rangeFrom, state.rangeTo);
  const label = prettyDate(state.rangeFrom) + " – " + prettyDate(state.rangeTo);
  return aggregateDays(days, state.rangeFrom + ":" + state.rangeTo, label, state.rangeFrom, state.rangeTo);
}

function previousScope() {
  const span = inclusiveDays(state.rangeFrom, state.rangeTo);
  const priorTo = addDays(state.rangeFrom, -1);
  if (priorTo < data.range.start) return null;
  const priorFrom = clampKey(addDays(priorTo, -(span - 1)));
  const days = daysBetween(priorFrom, priorTo);
  if (!days.length) return null;
  return aggregateDays(days, priorFrom, prettyDate(priorFrom) + " – " + prettyDate(priorTo), priorFrom, priorTo);
}

function chartPeriods() {
  const days = daysBetween(state.rangeFrom, state.rangeTo);
  if (state.grain === "day") return days;
  const groups = new Map();
  days.forEach((day) => {
    let key;
    let label;
    let start;
    let end;
    if (state.grain === "week") {
      start = weekStartKey(day.key);
      end = addDays(start, 6);
      key = start;
      label = prettyDay(start) + " – " + prettyDay(end);
    } else if (state.grain === "month") {
      key = day.key.slice(0, 7);
      start = key + "-01";
      const [year, month] = key.split("-").map(Number);
      end = formatKey(new Date(year, month, 0));
      label = parseKey(start).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    } else {
      key = day.key.slice(0, 4);
      start = key + "-01-01";
      end = key + "-12-31";
      label = key;
    }
    if (!groups.has(key)) groups.set(key, { key: key, label: label, start: start, end: end, days: [] });
    groups.get(key).days.push(day);
  });
  return [...groups.values()].map((group) => aggregateDays(group.days, group.key, group.label, group.start, group.end));
}

function successRate(bucket) {
  const decided = bucket.success + bucket.failed;
  return decided ? bucket.success / decided : 0;
}

function percent(value) {
  return (value * 100).toFixed(value >= 0.1 || value === 0 ? 0 : 1) + "%";
}

function signedPercent(value) {
  const points = (value * 100).toFixed(1);
  return (value > 0 ? "+" : "") + points + "%";
}

function loadTargets() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    return { company: saved.company || {}, reps: saved.reps || {} };
  } catch (error) {
    return { company: {}, reps: {} };
  }
}

function saveTargets(targets) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(targets));
  const note = document.getElementById("save-note");
  note.textContent = "Targets saved in this browser.";
}

function parseTarget(raw) {
  if (raw === undefined || raw === null) return null;
  const text = String(raw).replace(/,/g, "").trim();
  if (!text) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

function attainment(actual, raw) {
  const target = parseTarget(raw);
  if (target === null) return null;
  return actual / target;
}

function attainmentHtml(ratio) {
  if (ratio === null) return '<span class="hint">Set a target</span>';
  const tone = ratio >= 1 ? "good" : ratio >= 0.7 ? "warn" : "bad";
  const width = Math.max(0, Math.min(100, ratio * 100));
  return '<div class="attain ' + tone + '"><span>' + percent(ratio) + '</span><div class="track"><div class="fill ' + (tone === "good" ? "" : tone) + '" style="width:' + width + '%"></div></div></div>';
}

function setPressed(container, attr, value) {
  container.querySelectorAll("button").forEach((button) => {
    const on = button.dataset[attr] === value;
    button.classList.toggle("is-active", on);
    button.setAttribute("aria-selected", on ? "true" : "false");
  });
}

function renderDynamic() {
  const list = chartPeriods();
  const scope = scopeBucket();
  const prior = previousScope();
  const days = inclusiveDays(state.rangeFrom, state.rangeTo);
  document.getElementById("range-label").textContent = prettyDate(state.rangeFrom) + " – " + prettyDate(state.rangeTo) + " · UGX";
  document.getElementById("clear-selection").disabled = isFullRange();
  setPressed(document.getElementById("grain"), "grain", state.grain);
  setPressed(document.getElementById("metrics"), "metric", state.metric);
  syncDateControl();

  document.getElementById("scope-line").textContent = isFullRange()
    ? "All loaded activity · " + prettyDate(data.range.start) + " to " + prettyDate(data.range.end) + " · " + data.coverage.parsed.toLocaleString("en-UG") + " transactions"
    : scope.label + " · " + days.toLocaleString("en-UG") + (days === 1 ? " day" : " days") + (prior ? " · compared with " + prior.label : "");

  renderKpis(scope, prior);
  renderChart(list);
  renderFeeSplit(scope);
  renderBreakdowns(scope);
  renderScorecard();
}

function renderKpis(scope, prior) {
  const cards = [
    ["TPV", money(scope.volume), "volume", exact(scope.volume)],
    ["Gross Revenue", money(scope.totalFee), "totalFee", "Total fees"],
    ["Net Revenue", money(scope.revenue), "revenue", "RukaPay revenue"],
    ["Orders", count(scope.success), "success", percent(successRate(scope)) + " success"],
    ["Customers", count(scope.customers), "customers", "Distinct senders"],
    ["Fee subsidies", money(scope.subsidies), "subsidies", "Company-borne fee cost"]
  ];
  document.getElementById("kpis").innerHTML = cards.map(([label, value, field, detail]) => {
    let delta = "";
    if (prior && field !== "subsidies") {
      const base = Number(prior[field]) || 0;
      const now = Number(scope[field]) || 0;
      if (base !== 0) {
        const change = (now - base) / Math.abs(base);
        const tone = change > 0.005 ? "up" : change < -0.005 ? "down" : "flat";
        const extra = field === "success" ? " · " + percent(successRate(scope)) + " success" : "";
        delta = '<em class="delta ' + tone + '">' + signedPercent(change) + " vs " + prior.label + extra + "</em>";
      }
    } else if (!prior) {
      delta = '<em class="delta flat">' + detail + "</em>";
    } else {
      delta = '<em class="delta flat">' + detail + "</em>";
    }
    return '<article class="kpi"><span>' + label + "</span><strong>" + value + "</strong>" + delta + "</article>";
  }).join("");
}

function niceMax(value) {
  if (value <= 0) return 1;
  const padded = value * 1.12;
  const power = Math.pow(10, Math.floor(Math.log10(padded)));
  const step = padded / power > 5 ? power : padded / power > 2 ? power / 2 : power / 5;
  return Math.ceil(padded / step) * step;
}

function renderChart(list) {
  const meta = metricMeta[state.metric];
  document.getElementById("chart-title").textContent = meta.label + " by " + state.grain;
  document.getElementById("chart-note").textContent = "Showing " + prettyDate(state.rangeFrom) + " to " + prettyDate(state.rangeTo) + ". Select a bar to set the range to that " + state.grain + ". Weeks run Saturday to Friday.";

  const values = list.map((period) => metricValue(period, state.metric));
  const top = niceMax(Math.max(0, ...values));
  const barW = state.grain === "day" ? 18 : state.grain === "week" ? 32 : 64;
  const gap = state.grain === "day" ? 8 : 14;
  const height = 280;
  const padL = 72;
  const padB = state.grain === "month" ? 36 : 52;
  const padT = 12;
  const width = Math.max(640, padL + 16 + list.length * (barW + gap));
  const innerH = height - padT - padB;
  const ticks = 4;
  let shapes = "";
  for (let i = 0; i <= ticks; i++) {
    const y = padT + innerH - (innerH * i) / ticks;
    const label = meta.money ? money(top * i / ticks).replace("UGX ", "") : count(top * i / ticks);
    shapes += '<line x1="' + padL + '" y1="' + y + '" x2="' + (width - 8) + '" y2="' + y + '" stroke="#d5deea"/>';
    shapes += '<text class="axis" x="' + (padL - 8) + '" y="' + (y + 4) + '" text-anchor="end">' + label + "</text>";
  }
  list.forEach((period, index) => {
    const value = values[index];
    const h = top ? (value / top) * innerH : 0;
    const x = padL + index * (barW + gap);
    const y = padT + innerH - h;
    const on = list.length === 1;
    shapes += '<rect class="bar' + (on ? " is-selected" : "") + '" data-key="' + period.key + '" x="' + x + '" y="' + y + '" width="' + barW + '" height="' + Math.max(h, 0) + '" rx="5" fill="' + (on ? "#001F5F" : "#8aa4c8") + '"><title>' + period.label + ": " + formatMetric(state.metric, value) + "</title></rect>";
    const label = state.grain === "day" ? period.label.split(" ")[0] : period.label;
    shapes += '<text class="bar-label" x="' + (x + barW / 2) + '" y="' + (height - 16) + '" text-anchor="' + (state.grain === "month" || state.grain === "year" ? "middle" : "end") + '" transform="' + (state.grain === "month" || state.grain === "year" ? "" : "rotate(-55 " + (x + barW / 2) + " " + (height - 16) + ")") + '">' + label + "</text>";
  });
  document.getElementById("chart").innerHTML = '<svg viewBox="0 0 ' + width + " " + height + '" width="' + width + '" height="' + height + '" role="img" aria-label="' + meta.label + ' chart">' + shapes + "</svg>" + periodTable(list);
  const bar = document.querySelector("#chart .bar.is-selected");
  if (bar) {
    const scroller = document.getElementById("chart");
    scroller.scrollLeft = bar.x.baseVal.value - scroller.clientWidth / 2;
  }
}

function periodTable(list) {
  const rows = list.map((period) => {
    return "<tr data-key=\"" + period.key + "\"><td>" + period.label + "</td><td>" + exact(period.volume) + "</td><td>" + exact(period.totalFee) + "</td><td>" + exact(period.revenue) + "</td><td>" + count(period.success) + "</td><td>" + count(period.customers) + "</td><td>" + percent(successRate(period)) + "</td></tr>";
  }).join("");
  return '<div class="period-table-wrap"><table><thead><tr><th>Period</th><th>TPV</th><th>Gross Revenue</th><th>Net Revenue</th><th>Orders</th><th>Customers</th><th>Success rate</th></tr></thead><tbody>' + rows + "</tbody></table></div>";
}

function renderFeeSplit(scope) {
  const parts = [
    ["Company revenue", scope.revenue, "company"],
    ["Telecom share", scope.telecom, "telecom"],
    ["Partner share", scope.partnerFee, "partner"],
    ["Government tax", scope.tax, "tax"]
  ];
  const whole = parts.reduce((sum, part) => sum + (Number(part[1]) || 0), 0);
  const rows = parts.map(([label, value, kind]) => {
    const width = whole ? Math.max(0, (value / whole) * 100) : 0;
    return '<div class="fee-row"><div class="fee-label">' + label + '</div><div class="meter ' + kind + '"><span style="width:' + width + '%"></span></div><strong>' + exact(value) + "</strong></div>";
  }).join("");
  document.getElementById("fee-split").innerHTML = rows + '<p class="fee-total">Fees recorded on successful transactions: ' + exact(scope.totalFee) + ". Subsidies of " + exact(scope.subsidies) + " are already outside company revenue.</p>";
}

function dimValue(row) {
  if (state.metric === "orders" || state.metric === "customers") return row.orders;
  if (state.metric === "volume") return row.volume;
  return row.revenue;
}

function renderMix(title, rows) {
  const ranked = rows.slice().sort((a, b) => dimValue(b) - dimValue(a)).slice(0, 6);
  const max = Math.max(1, ...ranked.map(dimValue));
  const body = ranked.map((row) => {
    const value = dimValue(row);
    const shown = state.metric === "orders" || state.metric === "customers" ? count(value) : exact(value);
    return '<div class="mix-row"><div class="mix-label">' + row.name + '</div><div class="meter"><span style="width:' + (value / max) * 100 + '%"></span></div><strong>' + shown + "</strong></div>";
  }).join("");
  return '<article class="card"><div class="card-head"><h2>' + title + "</h2><p>Successful transactions in the selected period.</p></div>" + body + "</article>";
}

function renderBreakdowns(scope) {
  document.getElementById("breakdowns").innerHTML = [
    renderMix("By type", scope.byType),
    renderMix("By channel", scope.byChannel),
    renderMix("By partner", scope.byPartner)
  ].join("");
}

function millions(value) {
  const amount = Number(value) || 0;
  const sign = amount < 0 ? "-" : "";
  return sign + (Math.abs(amount) / 1e6).toLocaleString("en-UG", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "m";
}

function periodCaption(bucket) {
  if (!bucket) return "";
  const partial = bucket.start < data.range.start || bucket.end > data.range.end;
  return bucket.label + (partial ? " · only days inside " + prettyDate(data.range.start) + "–" + prettyDate(data.range.end) : "");
}

function anchorDate() {
  return state.rangeTo || data.range.end;
}

function bucketCovering(grain, dateKey) {
  return data.grains[grain].find((period) => period.start <= dateKey && period.end >= dateKey) || null;
}

function scoreLine(label, target, actual, moneyLine) {
  if (actual === null) {
    return "<tr><td>" + label + "</td><td>" + (moneyLine ? millions(target) : count(target)) + "</td><td>—</td><td>—</td><td>—</td></tr>";
  }
  const variance = target - actual;
  const ratio = target ? actual / target : null;
  return "<tr><td>" + label + "</td><td>" + (moneyLine ? millions(target) : count(target)) + "</td><td>" + (moneyLine ? millions(actual) : count(actual)) + "</td><td>" + (moneyLine ? millions(variance) : count(variance)) + "</td><td>" + attainmentHtml(ratio) + "</td></tr>";
}

function renderScorecard() {
  const anchor = anchorDate();
  const week = bucketCovering("week", anchor);
  const month = bucketCovering("month", anchor);
  const year = yearBucket();
  const panels = [
    ["Weekly target", week, PLAN.week, periodCaption(week)],
    ["Monthly target", month, PLAN.month, periodCaption(month)],
    ["Annual target", year, PLAN.year, "Full-year plan · actual is " + prettyDate(data.range.start) + "–" + prettyDate(data.range.end)]
  ];
  document.getElementById("target-scorecard").innerHTML = panels.map(([title, bucket, plan, caption]) => {
    const rows = [
      scoreLine("TPV", plan.tpv, bucket ? bucket.volume : 0, true),
      scoreLine("Gross Revenue", plan.gross, bucket ? bucket.totalFee : 0, true),
      scoreLine("Net Revenue", plan.rukapay, bucket ? bucket.revenue : 0, true),
      scoreLine("Merchants joined", plan.merchants, null, false),
      scoreLine("Partners joined", plan.partners, null, false)
    ].join("");
    return '<article class="target-panel"><h3>' + title + '</h3><p class="hint">' + caption + '</p><table><thead><tr><th>Line</th><th>Target</th><th>Actual</th><th>Variance</th><th>% Ach</th></tr></thead><tbody>' + rows + "</tbody></table></article>";
  }).join("");
  const note = document.getElementById("save-note");
  if (note) note.textContent = "Targets are the plan rates from the performance sheet. The weekly panel is the Saturday–Friday week that contains the To date, and the monthly panel is that calendar month. Variance is target minus actual. Annual actual covers " + prettyDate(data.range.start) + " through " + prettyDate(data.range.end) + ".";
}

function exactish(field, value) {
  return field === "orders" ? count(value) : exact(value);
}

function escapeAttr(value) {
  return String(value).replace(/"/g, "&quot;");
}

function repTarget(rep, field) {
  const targets = loadTargets();
  return (targets.reps[rep] || {})[field] || "";
}

function sumSales(groupName) {
  return data.sales.filter((rep) => rep.group === groupName).reduce((total, rep) => {
    total.orders += rep.total.orders;
    total.volume += rep.total.volume;
    total.revenue += rep.total.revenue;
    return total;
  }, { orders: 0, volume: 0, revenue: 0 });
}

function renderTeam() {
  const team = document.getElementById("team");
  if (team) {
    const fieldReps = data.sales.filter((rep) => rep.group === "field");
    const unassigned = data.sales.filter((rep) => rep.group === "unassigned");
    const houseReps = data.sales.filter((rep) => rep.group === "house");
    team.innerHTML = [
      repGroup("Field", fieldReps),
      repGroup("Unassigned merchants", unassigned),
      repGroup("House accounts", houseReps)
    ].join("");
  }

  const internal = document.getElementById("internal");
  if (internal) {
    const internalReps = data.sales.filter((rep) => rep.group === "internal");
    internal.innerHTML = internalReps.map((rep) => repCard(rep, false)).join("");
  }
  renderDirectory();
}

function repGroup(title, reps) {
  if (!reps.length) return "";
  return '<p class="group-label">' + title + "</p>" + reps.map((rep) => repCard(rep, true)).join("");
}

function repCard(rep, withTargets) {
  const active = (rep.activeNames || []).slice(0, 8).map((name) => "<span>" + escapeHtml(name) + "</span>").join("");
  const rest = (rep.merchantNames || []).slice(0, 40).map(escapeHtml).join(", ");
  const plan = REP_WEEKLY[rep.rep];
  const targets = withTargets && plan
    ? '<div class="rep-targets"><div class="stat"><span>Merchants / week</span><b>' + count(plan.merchants) + '</b></div><div class="stat"><span>Gross Revenue / week</span><b>' + exact(plan.gross) + '</b></div><div class="stat"><span>Gross Revenue / month</span><b>' + exact(plan.gross * 4) + '</b></div><div class="stat"><span>Gross Revenue / year</span><b>' + exact(plan.gross * 52) + '</b></div></div>'
    : "";
  return '<article class="rep"><div class="rep-top"><div><h3>' + escapeHtml(rep.rep) + "</h3><p class=\"hint\">" + count(rep.merchants) + " merchants · " + count(rep.activeMerchants) + ' with a matching transaction</p></div></div><div class="rep-stats"><div class="stat"><span>TPV</span><b>' + exact(rep.total.volume) + '</b></div><div class="stat"><span>Net Revenue</span><b>' + exact(rep.total.revenue) + '</b></div><div class="stat"><span>Orders</span><b>' + count(rep.total.orders) + '</b></div><div class="stat"><span>Customers</span><b>' + count(rep.total.customers) + "</b></div></div>" + targets + '<div class="chips">' + active + "</div><details><summary>Merchant book</summary><p>" + rest + "</p></details></article>";
}

function renderDirectory() {
  const directory = data.directory || { merchants: [], partners: [], salesVolumeFilled: 0 };
  document.getElementById("directory-note").textContent = directory.salesVolumeFilled
    ? "Sales volume is filled for " + directory.salesVolumeFilled + " merchants in this workbook."
    : "The sales-volume column in this workbook is empty, so these names are a directory. They are not used as targets.";
  const merchants = directory.merchants.map((merchant) => "<li>" + escapeHtml(merchant.name) + "</li>").join("");
  const partners = directory.partners.map((partner) => "<li>" + escapeHtml(partner.name) + "</li>").join("");
  document.getElementById("directory").innerHTML = "<div><h3>Merchants</h3><ul>" + merchants + "</ul></div><div><h3>Partners</h3><ul>" + partners + "</ul></div>";
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

function updateCompanyAttainment(monthKey) {
  const month = data.grains.month.find((item) => item.key === monthKey);
  const row = document.querySelector('#company-targets input[data-month="' + monthKey + '"]').closest("tr");
  row.querySelector('[data-attain="volume"]').innerHTML = attainmentHtml(attainment(month.volume, companyTarget(monthKey, "volume")));
  row.querySelector('[data-attain="revenue"]').innerHTML = attainmentHtml(attainment(month.revenue, companyTarget(monthKey, "revenue")));
  row.querySelector('[data-attain="orders"]').innerHTML = attainmentHtml(attainment(month.success, companyTarget(monthKey, "orders")));
  renderTargetFoot();
}

function updateRepAttainment(repName) {
  const rep = data.sales.find((item) => item.rep === repName);
  document.querySelectorAll('[data-rep-attain="' + CSS.escape(repName) + '"]').forEach((node) => {
    const actual = node.dataset.field === "volume" ? rep.total.volume : rep.total.revenue;
    node.innerHTML = attainmentHtml(attainment(actual, repTarget(repName, node.dataset.field)));
  });
}

function onTargetInput(event) {
  const input = event.target;
  if (!input.classList.contains("target")) return;
  const targets = loadTargets();
  if (input.dataset.month) {
    targets.company[input.dataset.month] = targets.company[input.dataset.month] || {};
    targets.company[input.dataset.month][input.dataset.field] = input.value;
    saveTargets(targets);
    updateCompanyAttainment(input.dataset.month);
    return;
  }
  if (input.dataset.rep) {
    targets.reps[input.dataset.rep] = targets.reps[input.dataset.rep] || {};
    targets.reps[input.dataset.rep][input.dataset.field] = input.value;
    saveTargets(targets);
    updateRepAttainment(input.dataset.rep);
  }
}

function syncDateControl() {
  const from = document.getElementById("range-from");
  const to = document.getElementById("range-to");
  from.min = "2025-01-01";
  from.max = "2027-12-31";
  to.min = "2025-01-01";
  to.max = "2027-12-31";
  from.value = state.rangeFrom;
  to.value = state.rangeTo;
  document.getElementById("prev-period").disabled = state.rangeFrom <= "2025-01-01";
  document.getElementById("next-period").disabled = state.rangeTo >= "2027-12-31";
  const note = document.getElementById("period-note");
  if (note) note.textContent = prettyDate(state.rangeFrom) + " – " + prettyDate(state.rangeTo);
}

function setRange(from, to) {
  let start = clampKey(from);
  let end = clampKey(to);
  if (start > end) {
    const swap = start;
    start = end;
    end = swap;
  }
  state.rangeFrom = start;
  state.rangeTo = end;
  renderDynamic();
  if (window.refreshViews) window.refreshViews();
}

function shiftWindow(direction) {
  if (state.grain === "month") {
    setRange(addMonths(state.rangeFrom, direction), addMonths(state.rangeTo, direction));
    return;
  }
  if (state.grain === "year") {
    setRange(addMonths(state.rangeFrom, 12 * direction), addMonths(state.rangeTo, 12 * direction));
    return;
  }
  const step = state.grain === "week" ? 7 : 1;
  setRange(addDays(state.rangeFrom, step * direction), addDays(state.rangeTo, step * direction));
}

function applyPeriod(key) {
  const period = chartPeriods().find((item) => item.key === key);
  if (!period) return;
  const start = period.start < data.range.start ? data.range.start : period.start;
  const end = period.end > data.range.end ? data.range.end : period.end;
  setRange(start, end);
}

document.getElementById("grain").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  state.grain = button.dataset.grain;
  renderDynamic();
});

document.getElementById("metrics").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  state.metric = button.dataset.metric;
  renderDynamic();
});

document.getElementById("clear-selection").addEventListener("click", () => {
  setRange(data.range.start, data.range.end);
});

document.getElementById("range-from").addEventListener("change", (event) => {
  setRange(event.target.value, state.rangeTo);
});

document.getElementById("range-to").addEventListener("change", (event) => {
  setRange(state.rangeFrom, event.target.value);
});

document.getElementById("prev-period").addEventListener("click", () => {
  shiftWindow(-1);
});

document.getElementById("next-period").addEventListener("click", () => {
  shiftWindow(1);
});

document.getElementById("chart").addEventListener("click", (event) => {
  const node = event.target.closest("[data-key]");
  if (!node) return;
  applyPeriod(node.dataset.key);
});

window.dashboardState = state;
window.PERFORMANCE_PLAN = PLAN;
state.rangeFrom = data.range.start;
state.rangeTo = data.range.end;
renderTeam();
renderDynamic();

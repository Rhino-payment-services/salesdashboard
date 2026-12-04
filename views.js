const STORE_KEY = "rukapay-master-data-v1";

const viewState = {
  view: "company",
  from: "",
  to: "",
  rep: "All",
  activity: "All",
  query: ""
};

function loadBook() {
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved) return JSON.parse(saved);
  } catch (error) {
    localStorage.removeItem(STORE_KEY);
  }
  return JSON.parse(JSON.stringify(window.MASTERS));
}

let book = loadBook();

function syncBook() {
  const byCode = new Map();
  const byName = new Map();
  (book.assignments || []).forEach((row) => {
    if (row.code) byCode.set(String(row.code).trim(), row.rep);
    if (row.merchant) byName.set(String(row.merchant).trim().toLowerCase(), row.rep);
  });
  (book.merchants || []).forEach((merchant) => {
    const rep = (merchant.code && byCode.get(String(merchant.code).trim())) || byName.get(String(merchant.name).trim().toLowerCase());
    if (rep) merchant.rep = rep;
  });
  const partnerRep = new Map();
  (book.repMap || []).forEach((row) => {
    if (String(row.type || "").toLowerCase() === "partner") partnerRep.set(String(row.name).trim().toLowerCase(), row.rep);
  });
  (book.partners || []).forEach((partner) => {
    const rep = partnerRep.get(String(partner.name).trim().toLowerCase());
    if (rep) partner.rep = rep;
  });
}

syncBook();

const ASSIGN_KEY = "rukapay-assignments-v1";
let ledger = (window.LEDGER && window.LEDGER.txns ? window.LEDGER.txns : []).map((txn) => Object.assign({}, txn));
const seenIds = new Set(ledger.map((txn) => txn.id));
let assignments = {};
try { assignments = JSON.parse(localStorage.getItem(ASSIGN_KEY) || "{}"); } catch (error) { assignments = {}; }

function saveAssignments() {
  localStorage.setItem(ASSIGN_KEY, JSON.stringify(assignments));
}

function merchantKey(name) {
  return String(name || "").trim().toLowerCase();
}

function assignmentFor(name) {
  return assignments[merchantKey(name)] || {};
}

function repForTxn(txn) {
  const override = assignmentFor(txn.name).rep;
  return override || txn.rep || "Unassigned";
}

function isDeactivated(name) {
  return Boolean(name) && assignmentFor(name).active === false;
}

function ledgerMonths() {
  return [...new Set(ledger.map((txn) => txn.month).filter(Boolean))].sort();
}

function selectedMonths() {
  const available = ledgerMonths();
  if (!viewState.months || !viewState.months.length) viewState.months = available.slice();
  const keep = viewState.months.filter((month) => available.indexOf(month) !== -1);
  return keep.length ? keep : available;
}

function txnDay(txn) {
  if (txn.day) return txn.day;
  return txn.month ? txn.month + "-01" : "";
}

function activeRange() {
  const dash = window.dashboardState || {};
  const from = dash.rangeFrom || "2026-01-01";
  const to = dash.rangeTo || "2026-03-31";
  return from <= to ? { from: from, to: to } : { from: to, to: from };
}

function txnsBetween(from, to, skipOff) {
  return ledger.filter((txn) => {
    const day = txnDay(txn);
    if (!day || day < from || day > to) return false;
    if (skipOff && isDeactivated(txn.name)) return false;
    return true;
  });
}

function visibleTxns() {
  const range = activeRange();
  return txnsBetween(range.from, range.to, true);
}

function rollup(txns, keyOf) {
  const map = new Map();
  txns.forEach((txn) => {
    const key = keyOf(txn) || "Unassigned";
    const row = map.get(key) || { key: key, tpv: 0, gross: 0, net: 0, count: 0, last: "", rep: "" };
    row.tpv += Number(txn.tpv) || 0;
    row.gross += Number(txn.gross) || 0;
    row.net += Number(txn.net) || 0;
    row.count += 1;
    if (txn.rep) row.rep = txn.rep;
    if (txn.month > row.last) row.last = txn.month;
    map.set(key, row);
  });
  return [...map.values()];
}

function monthFilters() {
  const chosen = new Set(selectedMonths());
  if (!ledgerMonths().length) return '<p class="hint">No transaction months yet. Upload a file with a Transaction ID column.</p>';
  return '<div class="filters" id="month-filters">' + ledgerMonths().map((month) => {
    return '<label><input type="checkbox" data-month="' + month + '"' + (chosen.has(month) ? " checked" : "") + "> " + monthLabel(month) + "</label>";
  }).join("") + "</div>";
}

function bindMonths() {
  const box = document.getElementById("month-filters");
  if (!box) return;
  box.addEventListener("change", () => {
    const months = [...box.querySelectorAll("[data-month]:checked")].map((node) => node.dataset.month);
    viewState.months = months.length ? months : ledgerMonths();
    renderActive();
  });
}

function moneyCells(row) {
  return "<td>" + exactText(row.tpv) + "</td><td>" + exactText(row.gross) + "</td><td>" + exactText(row.net) + "</td>";
}

function fieldReps() {
  return (book.setup && book.setup.reps ? book.setup.reps : []).filter((name) => name && name.length < 40 && name.indexOf("must match") === -1);
}

function isInternal(rep) {
  return /internal|test|n\/a|duplicate|service provider/i.test(rep || "");
}

function moneyText(value) {
  const amount = Number(value) || 0;
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  if (abs >= 1e9) return sign + "UGX " + (abs / 1e9).toFixed(2) + "B";
  if (abs >= 1e6) return sign + "UGX " + (abs / 1e6).toFixed(2) + "M";
  if (abs >= 1e3) return sign + "UGX " + (abs / 1e3).toFixed(1) + "K";
  return sign + "UGX " + Math.round(abs).toLocaleString("en-UG");
}

function exactText(value) {
  const amount = Number(value) || 0;
  const sign = amount < 0 ? "-" : "";
  return sign + "UGX " + Math.round(Math.abs(amount)).toLocaleString("en-UG");
}

function countText(value) {
  return Number(value || 0).toLocaleString("en-UG");
}

function kpi(label, value, detail) {
  return '<article class="kpi"><span>' + label + "</span><strong>" + value + '</strong><em class="delta flat">' + detail + "</em></article>";
}

function pct(value) {
  if (!Number.isFinite(value)) return "—";
  return (value * 100).toFixed(value >= 0.1 || value === 0 ? 0 : 1) + "%";
}

function escapeText(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

function parseDay(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  if (/^\d+(\.\d+)?$/.test(text)) {
    const serial = Number(text);
    if (serial > 20000 && serial < 80000) {
      const date = new Date(Date.UTC(1899, 11, 30));
      date.setUTCDate(date.getUTCDate() + Math.floor(serial));
      return date.toISOString().slice(0, 10);
    }
  }
  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    const month = String(parsed.getMonth() + 1).padStart(2, "0");
    const day = String(parsed.getDate()).padStart(2, "0");
    return parsed.getFullYear() + "-" + month + "-" + day;
  }
  return "";
}

function monthKey(record) {
  const joined = parseDay(record.joined);
  if (joined) return joined.slice(0, 7);
  const month = String(record.month || "");
  const match = month.match(/^(\d{4}-\d{2})/);
  return match ? match[1] : "";
}

function monthLabel(key) {
  const [year, month] = key.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
}

function inRange(record) {
  const joined = parseDay(record.joined);
  if (!joined) return false;
  return joined >= viewState.from && joined <= viewState.to;
}

function ensureRange() {
  const dates = []
    .concat(book.merchants || [], book.partners || [])
    .map((row) => parseDay(row.joined))
    .filter(Boolean)
    .sort();
  if (!viewState.from) viewState.from = dates[0] || "2026-01-01";
  if (!viewState.to) viewState.to = dates[dates.length - 1] || "2026-12-31";
  if (viewState.from > viewState.to) viewState.to = viewState.from;
}

function periodDays() {
  const start = new Date(viewState.from + "T00:00:00");
  const end = new Date(viewState.to + "T00:00:00");
  return Math.round((end - start) / 86400000) + 1;
}

function joinTarget() {
  const weekly = Number(book.setup && book.setup.merchantsPerRepPerWeek) || 0;
  return weekly * (periodDays() / 7);
}

function repRows() {
  const map = new Map();
  function slot(name) {
    const rep = name || "Unassigned";
    if (!map.has(rep)) {
      map.set(rep, { rep: rep, merchants: 0, active: 0, joined: 0, tpv: 0, fees: 0, transactions: 0, partners: 0, partnersJoined: 0 });
    }
    return map.get(rep);
  }
  fieldReps().forEach(slot);
  (book.merchants || []).forEach((merchant) => {
    const row = slot(merchant.rep);
    row.merchants += 1;
    if (String(merchant.activity).toLowerCase() === "active" || Number(merchant.tpv) > 0) row.active += 1;
    if (inRange(merchant)) row.joined += 1;
    row.tpv += Number(merchant.tpv) || 0;
    row.fees += Number(merchant.fees) || 0;
    row.transactions += Number(merchant.transactions) || 0;
  });
  (book.partners || []).forEach((partner) => {
    const row = slot(partner.rep);
    row.partners += 1;
    if (inRange(partner)) row.partnersJoined += 1;
  });
  return [...map.values()].sort((a, b) => b.tpv - a.tpv || a.rep.localeCompare(b.rep));
}

function sourceNote() {
  const range = activeRange();
  return "Showing " + prettyDate(range.from) + " to " + prettyDate(range.to) + ". TPV, Gross Revenue, and Net Revenue are successful transactions in that range. Duplicate Transaction IDs are kept once. Deactivated merchants are left out.";
}

function renderSales() {
  const txns = visibleTxns();
  const totals = rollup(txns, () => "all")[0] || { tpv: 0, gross: 0, net: 0, count: 0 };
  const months = rollup(txns, (txn) => txn.month).sort((a, b) => a.key.localeCompare(b.key));
  const reps = rollup(txns, (txn) => repForTxn(txn)).filter((row) => !isInternal(row.key)).sort((a, b) => b.tpv - a.tpv);
  const max = Math.max(1, ...reps.map((row) => row.tpv));
  const bars = reps.map((row) => '<div class="rank-row"><span>' + escapeText(row.key) + '</span><div class="meter"><span style="width:' + (row.tpv / max) * 100 + '%"></span></div><strong>' + moneyText(row.tpv) + "</strong></div>").join("");
  const monthRows = months.map((row) => "<tr><td>" + monthLabel(row.key) + "</td>" + moneyCells(row) + "<td>" + countText(row.count) + "</td></tr>").join("");
  const repRowsHtml = reps.map((row) => "<tr><td>" + escapeText(row.key) + "</td>" + moneyCells(row) + "<td>" + countText(row.count) + "</td></tr>").join("");
  document.getElementById("sales-view").innerHTML = [
    '<p class="scope">' + sourceNote() + "</p>",
    '<section class="kpis">',
    kpi("TPV", moneyText(totals.tpv), countText(totals.count) + " successful transactions"),
    kpi("Gross Revenue", moneyText(totals.gross), "Total fees"),
    kpi("Net Revenue", moneyText(totals.net), "RukaPay revenue"),
    "</section>",
    '<article class="card"><div class="card-head"><h2>Sales book by month</h2><p>Each row is one month from the uploaded transactions.</p></div><div class="period-table-wrap"><table><thead><tr><th>Month</th><th>TPV</th><th>Gross Revenue</th><th>Net Revenue</th><th>Transactions</th></tr></thead><tbody>' + monthRows + "</tbody></table></div></article>",
    '<article class="card"><div class="card-head"><h2>Sales book by rep</h2><p>A merchant’s transactions follow the sales person currently assigned to that merchant.</p></div>' + bars + '<div class="period-table-wrap"><table><thead><tr><th>Rep</th><th>TPV</th><th>Gross Revenue</th><th>Net Revenue</th><th>Transactions</th></tr></thead><tbody>' + repRowsHtml + "</tbody></table></div></article>"
  ].join("");
}

function monthStart(day) {
  return day.slice(0, 7) + "-01";
}

function monthEnd(day) {
  const [year, month] = day.split("-").map(Number);
  const last = new Date(year, month, 0).getDate();
  return day.slice(0, 7) + "-" + String(last).padStart(2, "0");
}

function earlier(a, b) { return a < b ? a : b; }

function joinedCount(list, from, to) {
  return (list || []).filter((row) => {
    const joined = parseDay(row.joined);
    return joined && joined >= from && joined <= to;
  }).length;
}

function measure(from, to) {
  const totals = txnsBetween(from, to, false).reduce((sum, txn) => {
    sum.tpv += Number(txn.tpv) || 0;
    sum.gross += Number(txn.gross) || 0;
    sum.net += Number(txn.net) || 0;
    return sum;
  }, { tpv: 0, gross: 0, net: 0 });
  totals.merchants = joinedCount(book.merchants, from, to);
  totals.partners = joinedCount(book.partners, from, to);
  return totals;
}

function planBook() {
  return window.PERFORMANCE_PLAN || { week: {}, month: {}, year: {} };
}

const COMPARE_LINES = [
  { label: "Merchants joined", key: "merchants", money: false, target: "merchants" },
  { label: "Partners joined", key: "partners", money: false, target: "partners" },
  { label: "Gross Revenue", key: "gross", money: true, target: "gross" },
  { label: "TPV", key: "tpv", money: true, target: "tpv" },
  { label: "Net Revenue", key: "net", money: true, target: "rukapay" }
];

function millions(value) {
  return ((Number(value) || 0) / 1e6).toLocaleString("en-UG", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function signedMillions(value) {
  const n = (Number(value) || 0) / 1e6;
  const body = Math.abs(n).toLocaleString("en-UG", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (n > 0.0000001) return "+" + body;
  if (n < -0.0000001) return "-" + body;
  return body;
}

function signedCount(value) {
  const n = Math.round(Number(value) || 0);
  const body = Math.abs(n).toLocaleString("en-UG");
  if (n > 0) return "+" + body;
  if (n < 0) return "-" + body;
  return body;
}

function lineValue(row, line) {
  return line.money ? millions(row[line.key]) : countText(row[line.key]);
}

function lineDelta(value, line) {
  return line.money ? signedMillions(value) : signedCount(value);
}

function ratioText(part, whole) {
  if (!whole) return "—";
  return Math.round((part / whole) * 100) + "%";
}

function targetTone(part, whole) {
  if (!whole) return "";
  const ratio = part / whole;
  if (ratio >= 1) return "good";
  if (ratio >= 0.7) return "mid";
  return "bad";
}

function changeTone(value) {
  if (value > 0.0000001) return "good";
  if (value < -0.0000001) return "bad";
  return "";
}

function cmpCell(text, tone) {
  return "<td" + (tone ? ' class="' + tone + '"' : "") + ">" + text + "</td>";
}

function dateRows(columns) {
  return "<tr><th>From</th>" + columns.map((column) => "<td>" + (column.from ? prettyDate(column.from) : "") + "</td>").join("") + "</tr><tr><th>To</th>" + columns.map((column) => "<td>" + (column.to ? prettyDate(column.to) : "") + "</td>").join("") + "</tr>";
}

function targetStrip(asOf) {
  const plan = planBook();
  const weekFrom = weekStartKey(asOf);
  const monthFrom = monthStart(asOf);
  const yearFrom = asOf.slice(0, 4) + "-01-01";
  const cards = [
    ["Week", weekFrom, asOf, plan.week],
    ["Month to date", monthFrom, asOf, plan.month],
    ["Year to date", yearFrom, asOf, plan.year]
  ];
  return cards.map((card) => {
    const actual = measure(card[1], card[2]);
    const rows = COMPARE_LINES.map((line) => {
      const target = Number(card[3][line.target]) || 0;
      return "<tr><td>" + line.label + "</td><td>" + lineValue(actual, line) + "</td><td>" + (line.money ? millions(target) : countText(target)) + "</td>" + cmpCell(ratioText(actual[line.key], target), targetTone(actual[line.key], target)) + "</tr>";
    }).join("");
    return '<article class="card"><div class="card-head"><h2>' + card[0] + '</h2><p>' + prettyDate(card[1]) + " – " + prettyDate(card[2]) + ". Money is UGX millions.</p></div><div class=\"period-table-wrap cmp\"><table><thead><tr><th>Lines</th><th>Actual</th><th>Target</th><th>% of target</th></tr></thead><tbody>" + rows + "</tbody></table></div></article>";
  }).join("");
}

function renderCompare() {
  const asOf = activeRange().to;
  const plan = planBook();
  const thisFrom = monthStart(asOf);
  const prevAsOf = addMonths(asOf, -1);
  const prevFrom = monthStart(prevAsOf);
  const prevEnd = monthEnd(prevAsOf);
  const selected = measure(thisFrom, asOf);
  const same = measure(prevFrom, prevAsOf);
  const full = measure(prevFrom, prevEnd);
  const monthColumns = [
    { from: thisFrom, to: asOf },
    { from: prevFrom, to: prevAsOf },
    {},
    {},
    { from: prevFrom, to: prevEnd },
    {},
    {},
    {},
    {}
  ];
  const monthBody = COMPARE_LINES.map((line) => {
    const now = selected[line.key];
    const prior = same[line.key];
    const change = now - prior;
    const target = Number(plan.month[line.target]) || 0;
    return "<tr><th>" + line.label + "</th><td>" + lineValue(selected, line) + "</td><td>" + lineValue(same, line) + "</td>" + cmpCell(lineDelta(change, line), changeTone(change)) + cmpCell(ratioText(change, prior), changeTone(change)) + "<td>" + lineValue(full, line) + "</td><td>" + (line.money ? millions(target) : countText(target)) + "</td>" + cmpCell(lineDelta(now - target, line), changeTone(now - target)) + cmpCell(ratioText(now, target), targetTone(now, target)) + cmpCell(ratioText(full[line.key], target), targetTone(full[line.key], target)) + "</tr>";
  }).join("");
  const weekFrom = weekStartKey(asOf);
  const prevWeekFrom = addDays(weekFrom, -7);
  const prevWeekTo = addDays(weekFrom, -1);
  const thisWeek = measure(weekFrom, asOf);
  const lastWeek = measure(prevWeekFrom, prevWeekTo);
  const weekColumns = [
    { from: weekFrom, to: asOf },
    { from: prevWeekFrom, to: prevWeekTo },
    {},
    {},
    {},
    {},
    {},
    {}
  ];
  const weekBody = COMPARE_LINES.map((line) => {
    const now = thisWeek[line.key];
    const prior = lastWeek[line.key];
    const change = now - prior;
    const target = Number(plan.week[line.target]) || 0;
    return "<tr><th>" + line.label + "</th><td>" + lineValue(thisWeek, line) + "</td><td>" + lineValue(lastWeek, line) + "</td>" + cmpCell(lineDelta(change, line), changeTone(change)) + cmpCell(ratioText(change, prior), changeTone(change)) + "<td>" + (line.money ? millions(target) : countText(target)) + "</td>" + cmpCell(lineDelta(now - target, line), changeTone(now - target)) + cmpCell(ratioText(now, target), targetTone(now, target)) + cmpCell(ratioText(prior, target), targetTone(prior, target)) + "</tr>";
  }).join("");
  const months = [];
  for (let index = 1; index <= 12; index++) {
    const key = asOf.slice(0, 4) + "-" + String(index).padStart(2, "0");
    const start = key + "-01";
    const endFull = monthEnd(start);
    months.push({ key: key, start: start, end: earlier(endFull, asOf), future: start > asOf });
  }
  const monthActuals = months.map((month) => month.future ? null : measure(month.start, month.end));
  const trendHead = months.map((month) => "<th>" + monthLabel(month.key) + "</th>").join("");
  const trendDates = "<tr><th>From</th>" + months.map((month) => "<td>" + (month.future ? "" : prettyDate(month.start)) + "</td>").join("") + "</tr><tr><th>To</th>" + months.map((month) => "<td>" + (month.future ? "" : prettyDate(month.end)) + "</td>").join("") + "</tr>";
  const trendBody = COMPARE_LINES.map((line) => {
    return "<tr><th>" + line.label + "</th>" + monthActuals.map((row) => "<td>" + (row ? lineValue(row, line) : "") + "</td>").join("") + "</tr>";
  }).join("");
  const trendChange = COMPARE_LINES.map((line) => {
    return "<tr><th>" + line.label + "</th>" + monthActuals.map((row, index) => {
      if (!row || index === 0 || !monthActuals[index - 1]) return "<td></td>";
      const change = row[line.key] - monthActuals[index - 1][line.key];
      return cmpCell(ratioText(change, monthActuals[index - 1][line.key]), changeTone(change));
    }).join("") + "</tr>";
  }).join("");
  const monthTargetBody = COMPARE_LINES.map((line) => {
    const target = Number(plan.month[line.target]) || 0;
    return "<tr><th>" + line.label + "</th>" + months.map(() => "<td>" + (line.money ? millions(target) : countText(target)) + "</td>").join("") + "</tr>";
  }).join("") + '<tr><th colspan="' + (months.length + 1) + '">% of target achieved</th></tr>' + COMPARE_LINES.map((line) => {
    const target = Number(plan.month[line.target]) || 0;
    return "<tr><th>" + line.label + "</th>" + monthActuals.map((row) => row ? cmpCell(ratioText(row[line.key], target), targetTone(row[line.key], target)) : "<td></td>").join("") + "</tr>";
  }).join("");
  const weeks = [];
  const thisWeekStart = weekStartKey(asOf);
  for (let index = 7; index >= 0; index--) {
    const start = addDays(thisWeekStart, -7 * index);
    const friday = addDays(start, 6);
    weeks.push({ start: start, end: index === 0 ? earlier(friday, asOf) : friday, label: "Wk " + prettyDay(start) });
  }
  const weekActuals = weeks.map((week) => measure(week.start, week.end));
  const weekHead = weeks.map((week) => "<th>" + week.label + "</th>").join("");
  const weekDates = "<tr><th>From</th>" + weeks.map((week) => "<td>" + prettyDate(week.start) + "</td>").join("") + "</tr><tr><th>To</th>" + weeks.map((week) => "<td>" + prettyDate(week.end) + "</td>").join("") + "</tr>";
  const weekTrend = COMPARE_LINES.map((line) => "<tr><th>" + line.label + "</th>" + weekActuals.map((row) => "<td>" + lineValue(row, line) + "</td>").join("") + "</tr>").join("");
  const weekChange = COMPARE_LINES.map((line) => "<tr><th>" + line.label + "</th>" + weekActuals.map((row, index) => {
    if (index === 0) return "<td></td>";
    const change = row[line.key] - weekActuals[index - 1][line.key];
    return cmpCell(ratioText(change, weekActuals[index - 1][line.key]), changeTone(change));
  }).join("") + "</tr>").join("");
  const weekTarget = COMPARE_LINES.map((line) => {
    const target = Number(plan.week[line.target]) || 0;
    return "<tr><th>" + line.label + "</th>" + weeks.map(() => "<td>" + (line.money ? millions(target) : countText(target)) + "</td>").join("") + "</tr>";
  }).join("") + '<tr><th colspan="9">% of target achieved</th></tr>' + COMPARE_LINES.map((line) => {
    const target = Number(plan.week[line.target]) || 0;
    return "<tr><th>" + line.label + "</th>" + weekActuals.map((row) => cmpCell(ratioText(row[line.key], target), targetTone(row[line.key], target))).join("") + "</tr>";
  }).join("");
  document.getElementById("compare-view").innerHTML = [
    '<p class="scope">Comparisons follow the To date. Money is shown in UGX millions. Green is at or above target, amber is at least 70%, and red is below that. A change is green when it is up and red when it is down.</p>',
    '<section class="grid-3">' + targetStrip(asOf) + "</section>",
    '<article class="card"><div class="card-head"><h2>Month on month</h2><p>' + monthLabel(asOf.slice(0, 7)) + " to date against the same days last month.</p></div><div class=\"period-table-wrap cmp\"><table><thead><tr><th>Lines</th><th>" + monthLabel(asOf.slice(0, 7)) + " (to date)</th><th>" + monthLabel(prevFrom.slice(0, 7)) + " (same days)</th><th>Change</th><th>% change</th><th>" + monthLabel(prevFrom.slice(0, 7)) + " (full month)</th><th>Month target</th><th>Ahead / behind</th><th>% of target</th><th>Last month % of target</th></tr></thead><tbody>" + dateRows(monthColumns) + monthBody + "</tbody></table></div></article>",
    '<article class="card"><div class="card-head"><h2>Week on week</h2><p>The Saturday–Friday week that contains the To date, against the week before.</p></div><div class="period-table-wrap cmp"><table><thead><tr><th>Lines</th><th>This week</th><th>Previous week</th><th>Change</th><th>% change</th><th>Week target</th><th>Ahead / behind</th><th>% of target</th><th>Last week % of target</th></tr></thead><tbody>' + dateRows(weekColumns) + weekBody + "</tbody></table></div></article>",
    '<article class="card"><div class="card-head"><h2>Month by month</h2><p>Year of the To date. The current month runs through the To date. Later months stay blank.</p></div><div class="period-table-wrap cmp"><table><thead><tr><th>Lines</th>' + trendHead + "</tr></thead><tbody>" + trendDates + trendBody + '<tr><th colspan="' + (months.length + 1) + '">Month on month % change</th></tr>' + trendChange + "</tbody></table></div></article>",
    '<article class="card"><div class="card-head"><h2>Week by week</h2><p>The last 8 Saturday–Friday weeks up to the To date.</p></div><div class="period-table-wrap cmp"><table><thead><tr><th>Lines</th>' + weekHead + "</tr></thead><tbody>" + weekDates + weekTrend + '<tr><th colspan="9">Week on week % change</th></tr>' + weekChange + "</tbody></table></div></article>",
    '<article class="card"><div class="card-head"><h2>Month by month against target</h2><p>The monthly target is the same each month. % of target uses the actual in that column.</p></div><div class="period-table-wrap cmp"><table><thead><tr><th>Lines</th>' + trendHead + '</tr></thead><tbody><tr><th colspan="' + (months.length + 1) + '">Target per month</th></tr>' + monthTargetBody + "</tbody></table></div></article>",
    '<article class="card"><div class="card-head"><h2>Week by week against target</h2></div><div class="period-table-wrap cmp"><table><thead><tr><th>Lines</th>' + weekHead + '</tr></thead><tbody><tr><th colspan="9">Target per week</th></tr>' + weekTarget + "</tbody></table></div></article>"
  ].join("");
}

function merchantRanks() {
  const query = viewState.query.trim().toLowerCase();
  return rollup(visibleTxns().filter((txn) => txn.name), (txn) => txn.name).map((row) => {
    row.rep = assignmentFor(row.key).rep || row.rep || "Unassigned";
    return row;
  }).filter((row) => {
    if (viewState.rep !== "All" && row.rep !== viewState.rep) return false;
    if (!query) return true;
    return (row.key + " " + row.rep).toLowerCase().indexOf(query) !== -1;
  }).sort((a, b) => b.tpv - a.tpv);
}

function renderMerchants() {
  const range = activeRange();
  const ranged = txnsBetween(range.from, range.to, true);
  const pack = (txns) => txns.reduce((sum, txn) => {
    sum.tpv += Number(txn.tpv) || 0;
    sum.gross += Number(txn.gross) || 0;
    sum.net += Number(txn.net) || 0;
    sum.count += 1;
    return sum;
  }, { tpv: 0, gross: 0, net: 0, count: 0 });
  const merchantPack = pack(ranged.filter((txn) => txn.name));
  const partnerPack = pack(ranged.filter((txn) => txn.partner));
  const merchants = book.merchants || [];
  const partners = book.partners || [];
  const merchantActive = merchants.filter((row) => String(row.activation || "").toLowerCase() === "activated").length;
  const partnerActive = partners.filter((row) => String(row.status || "").toUpperCase() === "ACTIVE").length;
  const rows = merchantRanks();
  const reps = [...new Set(rows.map((row) => row.rep))].sort();
  const options = ['<option>All</option>'].concat(reps.map((rep) => '<option' + (rep === viewState.rep ? " selected" : "") + ">" + escapeText(rep) + "</option>")).join("");
  const body = rows.slice(0, 200).map((row) => {
    return "<tr><td>" + escapeText(row.key) + "</td><td>" + escapeText(row.rep) + "</td>" + moneyCells(row) + "<td>" + countText(row.count) + "</td><td>" + (row.last ? monthLabel(row.last) : "—") + "</td></tr>";
  }).join("");
  const extra = rows.length > 200 ? '<p class="hint">Showing the first 200 of ' + countText(rows.length) + " merchants.</p>" : "";
  const rate = (part, whole) => whole ? Math.round((part / whole) * 100) + "%" : "—";
  document.getElementById("merchants-view").innerHTML = [
    '<p class="scope">' + sourceNote() + " Merchant TPV is transactions matched to a merchant name. Partner TPV is transactions matched to a partner name.</p>",
    '<section class="kpis">',
    kpi("Total merchants", countText(merchants.length), rate(merchantActive, merchants.length) + " activation rate"),
    kpi("Merchant TPV", moneyText(merchantPack.tpv), countText(merchantPack.count) + " transactions"),
    kpi("Merchant Gross Revenue", moneyText(merchantPack.gross), "Total fees"),
    kpi("Merchant Net Revenue", moneyText(merchantPack.net), "RukaPay revenue"),
    kpi("Total partners", countText(partners.length), rate(partnerActive, partners.length) + " activation rate"),
    kpi("Partner TPV", moneyText(partnerPack.tpv), countText(partnerPack.count) + " transactions"),
    kpi("Partner Gross Revenue", moneyText(partnerPack.gross), "Total fees"),
    kpi("Partner Net Revenue", moneyText(partnerPack.net), "RukaPay revenue"),
    "</section>",
    '<div class="filters"><label>Rep <select id="merchant-rep">' + options + '</select></label><input id="merchant-query" type="search" placeholder="Search merchant" value="' + escapeText(viewState.query) + '"></div>',
    '<article class="card"><div class="card-head"><h2>Merchant ranking</h2><p>Sorted by TPV in the selected range.</p></div>' + extra + '<div class="period-table-wrap"><table><thead><tr><th>Merchant</th><th>Sales rep</th><th>TPV</th><th>Gross Revenue</th><th>Net Revenue</th><th>Transactions</th><th>Last month</th></tr></thead><tbody>' + body + "</tbody></table></div></article>"
  ].join("");
  document.getElementById("merchant-rep").addEventListener("change", (event) => {
    viewState.rep = event.target.value;
    renderMerchants();
  });
  document.getElementById("merchant-query").addEventListener("input", (event) => {
    viewState.query = event.target.value;
    const pos = event.target.selectionStart;
    renderMerchants();
    const again = document.getElementById("merchant-query");
    again.focus();
    if (pos != null) again.setSelectionRange(pos, pos);
  });
}

function askConfirm(options) {
  const modal = document.getElementById("confirm-modal");
  const form = document.getElementById("confirm-form");
  const reasonWrap = document.getElementById("reason-wrap");
  const reason = document.getElementById("confirm-reason");
  const error = document.getElementById("confirm-error");
  document.getElementById("confirm-title").textContent = options.title;
  document.getElementById("confirm-body").textContent = options.body;
  reasonWrap.hidden = !options.reason;
  reason.value = "";
  error.textContent = "";
  modal.hidden = false;
  if (options.reason) reason.focus();
  return new Promise((resolve) => {
    const cancel = document.getElementById("confirm-cancel");
    function close(result) {
      modal.hidden = true;
      form.removeEventListener("submit", onSubmit);
      cancel.removeEventListener("click", onCancel);
      resolve(result);
    }
    function onCancel() { close(null); }
    function onSubmit(event) {
      event.preventDefault();
      const text = reason.value.trim();
      if (options.reason && !text) {
        error.textContent = "Enter a reason before deactivating this merchant.";
        reason.focus();
        return;
      }
      close({ reason: text });
    }
    form.addEventListener("submit", onSubmit);
    cancel.addEventListener("click", onCancel);
  });
}

function renderAssign() {
  const range = activeRange();
  const named = rollup(ledger.filter((txn) => txn.name), (txn) => txn.name);
  const inRange = new Map(rollup(txnsBetween(range.from, range.to, false).filter((txn) => txn.name), (txn) => txn.name).map((row) => [row.key, row]));
  const rows = named.map((row) => {
    const current = inRange.get(row.key);
    return {
      key: row.key,
      rep: row.rep,
      tpv: current ? current.tpv : 0,
      gross: current ? current.gross : 0,
      net: current ? current.net : 0,
      last: row.last,
      quiet: !current
    };
  }).sort((a, b) => a.key.localeCompare(b.key));
  const reps = fieldReps().concat(["Unassigned"]);
  const body = rows.map((row, index) => {
    const saved = assignmentFor(row.key);
    const current = saved.rep || row.rep || "Unassigned";
    const off = saved.active === false;
    const choices = [...new Set(reps.concat([current, "Unassigned"]))].map((rep) => '<option' + (rep === current ? " selected" : "") + ">" + escapeText(rep) + "</option>").join("");
    const note = off && saved.reason ? '<div class="hint">Deactivated: ' + escapeText(saved.reason) + "</div>" : "";
    const quiet = row.quiet ? '<span class="hint">no transaction in this range</span>' : "";
    return "<tr" + (off ? ' class="is-off"' : "") + "><td>" + escapeText(row.key) + " " + quiet + note + "</td><td><select data-assign=\"" + index + "\">" + choices + "</select></td>" + moneyCells(row) + "<td>" + (row.last ? monthLabel(row.last) : "—") + '</td><td><button type="button" class="text-btn" data-active="' + index + '">' + (off ? "Activate" : "Deactivate") + "</button></td></tr>";
  }).join("");
  document.getElementById("assign-view").innerHTML = '<p class="scope">' + sourceNote() + " Reassignment and deactivation both ask you to confirm. Deactivation needs a reason. Deactivated merchants leave the sales book and the ranking.</p><article class=\"card\"><div class=\"period-table-wrap\"><table><thead><tr><th>Merchant</th><th>Sales rep</th><th>TPV</th><th>Gross Revenue</th><th>Net Revenue</th><th>Last month</th><th></th></tr></thead><tbody>" + body + "</tbody></table></div></article>";
  const names = rows.map((row) => row.key);
  document.querySelectorAll("#assign-view select").forEach((select) => {
    select.dataset.current = select.value;
    select.addEventListener("change", async () => {
      const name = names[Number(select.dataset.assign)];
      const previous = select.dataset.current;
      const next = select.value;
      const ok = await askConfirm({ title: "Confirm reassignment", body: "Move " + name + " to " + next + "?", reason: false });
      if (!ok) {
        select.value = previous;
        return;
      }
      const current = assignmentFor(name);
      assignments[merchantKey(name)] = { rep: next, active: current.active !== false, reason: current.reason || "" };
      saveAssignments();
      select.dataset.current = next;
    });
  });
  document.querySelectorAll("#assign-view [data-active]").forEach((button) => {
    button.addEventListener("click", async () => {
      const name = names[Number(button.dataset.active)];
      const current = assignmentFor(name);
      const select = button.closest("tr").querySelector("select");
      if (current.active === false) {
        const ok = await askConfirm({ title: "Confirm activation", body: "Activate " + name + " and return their transactions to the sales book and the ranking?", reason: false });
        if (!ok) return;
        assignments[merchantKey(name)] = { rep: select.value, active: true, reason: "" };
      } else {
        const ok = await askConfirm({ title: "Confirm deactivation", body: "Deactivate " + name + "? They leave the sales book and the merchant ranking. Their transactions stay stored.", reason: true });
        if (!ok) return;
        assignments[merchantKey(name)] = { rep: select.value, active: false, reason: ok.reason };
      }
      saveAssignments();
      renderAssign();
    });
  });
}


function renderUpload() {
  const counts = [
    ["Merchants", (book.merchants || []).length],
    ["Partners", (book.partners || []).length],
    ["Sale rep assignments", (book.assignments || []).length],
    ["Rep map", (book.repMap || []).length],
    ["Pipeline", (book.pipeline || []).length]
  ];
  document.getElementById("upload-view").innerHTML = [
    '<article class="card"><div class="card-head"><h2>Upload data</h2><p>Upload a workbook or CSV. Rows with a Transaction ID update the sales book, comparisons, and merchant ranking. A Transaction ID already stored is skipped, so the same export cannot be counted twice. Phone and email columns are not kept. Merchant, partner, rep, and pipeline sheets can be uploaded as well.</p></div>',
    '<div class="drop"><strong>Drop an Excel workbook or CSV here</strong><input id="upload-file" type="file" accept=".xlsx,.csv,text/csv" multiple><p id="upload-status" class="hint">Stored ' + countText(ledger.length) + ' successful transactions across ' + ledgerMonths().map(monthLabel).join(', ') + '. ' + counts.map((item) => item[1].toLocaleString("en-UG") + " " + item[0].toLowerCase()).join(", ") + ".</p></div>",
    '<p><button type="button" class="text-btn" id="reset-upload">Restore the original lists</button> <button type="button" class="text-btn" id="clear-txns">Remove uploaded transactions</button></p>',
    "<ul>" + counts.map((item) => "<li><strong>" + item[0] + "</strong>: " + countText(item[1]) + "</li>").join("") + "</ul></article>"
  ].join("");
  const input = document.getElementById("upload-file");
  input.addEventListener("change", () => {
    takeFiles(input.files);
  });
  document.getElementById("reset-upload").addEventListener("click", () => {
    localStorage.removeItem(STORE_KEY);
    book = JSON.parse(JSON.stringify(window.MASTERS));
    syncBook();
    viewState.from = "";
    viewState.to = "";
    setStatus("Restored the lists that shipped with the dashboard.");
    renderUpload();
  });
  document.getElementById("clear-txns").addEventListener("click", () => {
    clearUploadedTxns();
  });
}

function setStatus(message) {
  const node = document.getElementById("upload-status");
  if (node) node.textContent = message;
}

function bindRange() {
  const from = document.getElementById("master-from");
  const to = document.getElementById("master-to");
  if (!from || !to) return;
  from.addEventListener("change", () => {
    viewState.from = from.value || viewState.from;
    if (viewState.from > viewState.to) viewState.to = viewState.from;
    renderActive();
  });
  to.addEventListener("change", () => {
    viewState.to = to.value || viewState.to;
    if (viewState.to < viewState.from) viewState.from = viewState.to;
    renderActive();
  });
}

function showView(name) {
  viewState.view = name;
  document.querySelectorAll("#app-nav button").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.view === name);
  });
  document.getElementById("company-view").hidden = name !== "company";
  ["sales", "compare", "merchants", "assign", "upload"].forEach((view) => {
    document.getElementById(view + "-view").hidden = view !== name;
  });
  renderActive();
}

function renderActive() {
  if (viewState.view === "sales") renderSales();
  if (viewState.view === "compare") renderCompare();
  if (viewState.view === "merchants") renderMerchants();
  if (viewState.view === "assign") renderAssign();
  if (viewState.view === "upload") renderUpload();
}

document.getElementById("app-nav").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  showView(button.dataset.view);
});

function headerKey(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function normName(value) {
  return String(value || "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

function nameIndex() {
  const map = new Map();
  (book.merchants || []).forEach((merchant) => {
    const key = normName(merchant.name);
    if (key.length >= 4 && !map.has(key)) map.set(key, { name: merchant.name, rep: merchant.rep || "Unassigned" });
  });
  return map;
}

function dayFromCell(value) {
  const text = String(value || "").trim().replace(/^"+|"+$/g, "");
  const dated = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dated) return dated[3] + "-" + dated[2].padStart(2, "0") + "-" + dated[1].padStart(2, "0");
  const iso = text.match(/^(20\d{2})-(\d{2})-(\d{2})/);
  if (iso) return iso[0];
  return "";
}

function partnerIndex() {
  const map = new Map();
  (book.partners || []).forEach((partner) => {
    const key = normName(partner.name);
    if (key.length >= 4 && !map.has(key)) map.set(key, partner.name);
  });
  return map;
}

function monthFromCell(value) {
  const text = String(value || "").trim();
  const dated = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dated) return dated[3] + "-" + dated[2].padStart(2, "0");
  const iso = text.match(/^(20\d{2})-(\d{2})/);
  if (iso) return iso[1] + "-" + iso[2];
  return "";
}

function openLedgerDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("rukapay-ledger", 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("txns")) request.result.createObjectStore("txns", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function storeTxns(rows) {
  openLedgerDb().then((db) => {
    const tx = db.transaction("txns", "readwrite");
    const store = tx.objectStore("txns");
    rows.forEach((row) => store.put(row));
  }).catch(() => {});
}

function loadStoredTxns() {
  openLedgerDb().then((db) => {
    const request = db.transaction("txns", "readonly").objectStore("txns").getAll();
    request.onsuccess = () => {
      (request.result || []).forEach((row) => {
        if (!row || !row.id || seenIds.has(row.id)) return;
        seenIds.add(row.id);
        if (!row.skip && row.month) ledger.push(row);
      });
      viewState.months = ledgerMonths();
      if (viewState.view !== "company") renderActive();
    };
  }).catch(() => {});
}

function clearUploadedTxns() {
  const seedIds = new Set(((window.LEDGER && window.LEDGER.txns) || []).map((txn) => txn.id));
  ledger = ledger.filter((txn) => seedIds.has(txn.id));
  seenIds.clear();
  ledger.forEach((txn) => seenIds.add(txn.id));
  viewState.months = ledgerMonths();
  openLedgerDb().then((db) => {
    const tx = db.transaction("txns", "readwrite");
    tx.objectStore("txns").clear();
    tx.oncomplete = () => {
      renderUpload();
      setStatus("Removed transactions added from uploads. The original months remain.");
    };
  }).catch(() => setStatus("Could not clear uploaded transactions."));
}

function addTransactions(matrix) {
  if (!matrix || !matrix.length) return null;
  const headers = matrix[0].map(headerKey);
  const idCol = headers.indexOf("transactionid");
  if (idCol < 0) return null;
  const col = (name) => headers.indexOf(name);
  const statusCol = col("status");
  const amountCol = col("amount");
  const grossCol = col("totalfee");
  const netCol = col("rukapayfee");
  const senderCol = col("sendername");
  const receiverCol = col("receivername");
  const dateCol = ["dateandtime", "datetime", "date", "transactiondate"].map((name) => col(name)).find((index) => index >= 0);
  const monthCol = ["month", "txnmonth"].map((name) => col(name)).find((index) => index >= 0);
  const partners = partnerIndex();
  const names = nameIndex();
  let added = 0;
  let dupes = 0;
  let held = 0;
  const fresh = [];
  for (let i = 1; i < matrix.length; i++) {
    const row = matrix[i] || [];
    const id = String(row[idCol] || "").trim();
    if (!id) continue;
    if (seenIds.has(id)) { dupes++; continue; }
    seenIds.add(id);
    const status = statusCol < 0 ? "SUCCESS" : String(row[statusCol] || "").trim().toUpperCase();
    const day = dayFromCell(dateCol == null ? "" : row[dateCol]);
    const month = monthFromCell(monthCol == null ? "" : row[monthCol]) || (day ? day.slice(0, 7) : "") || monthFromCell(dateCol == null ? "" : row[dateCol]);
    if (status !== "SUCCESS" || !month) {
      fresh.push({ id: id, skip: true });
      held++;
      continue;
    }
    const receiver = normName(receiverCol >= 0 ? row[receiverCol] : "");
    const sender = normName(senderCol >= 0 ? row[senderCol] : "");
    const match = (receiver.length >= 4 && names.get(receiver)) || (sender.length >= 4 && names.get(sender)) || null;
    const rail = normName(headers.indexOf("partner") >= 0 ? row[headers.indexOf("partner")] : "");
    const partner = (receiver.length >= 4 && partners.get(receiver)) || (sender.length >= 4 && partners.get(sender)) || (rail.length >= 4 && partners.get(rail)) || "";
    const fee = Number(String(netCol >= 0 ? row[netCol] : "0").replace(/,/g, "")) || 0;
    const txn = {
      id: id,
      day: day || (month + "-01"),
      month: month,
      name: match ? match.name : "",
      partner: partner,
      rep: match && match.rep ? match.rep : "Unassigned",
      tpv: Math.round((Number(String(amountCol >= 0 ? row[amountCol] : "0").replace(/,/g, "")) || 0) * 100) / 100,
      gross: Math.round((Number(String(grossCol >= 0 ? row[grossCol] : "0").replace(/,/g, "")) || 0) * 100) / 100,
      net: fee > 0 ? Math.round(fee * 100) / 100 : 0
    };
    ledger.push(txn);
    fresh.push(txn);
    added++;
  }
  if (fresh.length) storeTxns(fresh);
  viewState.months = ledgerMonths();
  return "Transactions: " + added.toLocaleString("en-UG") + " added, " + dupes.toLocaleString("en-UG") + " duplicates skipped, " + held.toLocaleString("en-UG") + " not counted.";
}

function num(value) {
  const text = String(value == null ? "" : value).replace(/,/g, "").trim();
  if (!text || text.toLowerCase() === "tbc") return null;
  const amount = Number(text);
  return Number.isFinite(amount) ? amount : null;
}

function rowsFromMatrix(matrix) {
  if (!matrix.length) return [];
  const headers = matrix[0].map(headerKey);
  return matrix.slice(1).map((line) => {
    const row = {};
    headers.forEach((header, index) => {
      if (header) row[header] = line[index] == null ? "" : String(line[index]).trim();
    });
    return row;
  }).filter((row) => Object.values(row).some(Boolean));
}

function pick(row, keys) {
  for (let i = 0; i < keys.length; i++) {
    if (row[keys[i]] != null && row[keys[i]] !== "") return row[keys[i]];
  }
  return "";
}

function merchantsFrom(rows) {
  return rows.map((row) => {
    const name = pick(row, ["name", "merchant"]);
    if (!name || name.toLowerCase() === "name") return null;
    const joined = parseDay(pick(row, ["joineddate", "joined"]));
    return {
      name: name,
      owner: pick(row, ["owner"]),
      status: pick(row, ["status"]),
      joined: joined,
      month: pick(row, ["month"]) || joined.slice(0, 7),
      code: pick(row, ["merchantcode", "code"]),
      activation: pick(row, ["activationstatus", "activation"]),
      tpv: num(pick(row, ["totalprocessedvalueugx", "totalprocessedvalue", "tpv"])) || 0,
      activity: pick(row, ["activitystatus", "activity"]),
      fees: num(pick(row, ["totalfeesugx", "totalfees", "fees"])) || 0,
      transactions: num(pick(row, ["transactioncount", "transactions"])) || 0,
      rep: pick(row, ["salesrep", "salesperson", "rep"]) || "Unassigned",
      onboarded: num(pick(row, ["onboarded"])) || 0
    };
  }).filter(Boolean);
}

function partnersFrom(rows) {
  return rows.map((row) => {
    const name = pick(row, ["name"]);
    if (!name || name.toLowerCase() === "name") return null;
    const joined = parseDay(pick(row, ["joineddate", "joined"]));
    return {
      name: name,
      status: pick(row, ["status"]),
      type: pick(row, ["type"]),
      joined: joined,
      month: pick(row, ["month"]) || joined.slice(0, 7),
      rep: pick(row, ["salesrep", "rep"]) || "Unassigned",
      onboarded: num(pick(row, ["onboarded"])) || 0
    };
  }).filter(Boolean);
}

function assignmentsFrom(rows) {
  return rows.map((row) => {
    const merchant = pick(row, ["merchant", "name"]);
    if (!merchant) return null;
    return {
      merchant: merchant,
      code: pick(row, ["merchantcode", "code"]),
      rep: pick(row, ["salesperson", "salesrep", "rep"]) || "Unassigned"
    };
  }).filter(Boolean);
}

function repMapFrom(rows) {
  return rows.map((row) => {
    const name = pick(row, ["namemerchantorpartner", "name"]);
    if (!name) return null;
    return {
      name: name,
      rep: pick(row, ["salesrep", "rep"]) || "Unassigned",
      type: pick(row, ["type"])
    };
  }).filter(Boolean);
}

function pipelineFrom(rows) {
  return rows.map((row) => {
    const project = pick(row, ["project"]);
    if (!project) return null;
    const mrr = num(pick(row, ["mrr"]));
    return {
      project: project,
      value: pick(row, ["strategicvalue", "value"]),
      owner: pick(row, ["owner"]),
      status: pick(row, ["status"]),
      mrr: mrr,
      mrrLabel: pick(row, ["mrr"]),
      goLive: parseDay(pick(row, ["expgolive", "golive"])) || pick(row, ["expgolive", "golive"])
    };
  }).filter(Boolean);
}

function applySheet(name, matrix) {
  const key = name.toLowerCase().replace(/\s+/g, " ").trim();
  if (key.indexOf("transaction") !== -1) return "skipped Transactions";
  const rows = rowsFromMatrix(matrix);
  if (key === "merchants") {
    book.merchants = merchantsFrom(rows);
    return book.merchants.length + " merchants";
  }
  if (key === "partners") {
    book.partners = partnersFrom(rows);
    return book.partners.length + " partners";
  }
  if (key === "sale rep" || key === "sales rep") {
    book.assignments = assignmentsFrom(rows);
    return book.assignments.length + " sale-rep rows";
  }
  if (key === "rep map") {
    book.repMap = repMapFrom(rows);
    return book.repMap.length + " rep-map rows";
  }
  if (key === "pipeline") {
    book.pipeline = pipelineFrom(rows);
    return book.pipeline.length + " pipeline rows";
  }
  return "";
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { row.push(cell); cell = ""; }
    else if (char === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (char !== "\r") cell += char;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((line) => line.some((value) => String(value).trim() !== ""));
}

async function readZip(buffer) {
  const view = new DataView(buffer);
  let eocd = -1;
  const min = Math.max(0, buffer.byteLength - 22 - 65536);
  for (let i = buffer.byteLength - 22; i >= min; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("That file is not an Excel workbook.");
  const count = view.getUint16(eocd + 10, true);
  let cursor = view.getUint32(eocd + 16, true);
  const entries = [];
  for (let n = 0; n < count; n++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break;
    const method = view.getUint16(cursor + 10, true);
    const compSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buffer, cursor + 46, nameLen));
    entries.push({ name: name, method: method, compSize: compSize, localOffset: localOffset });
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  async function read(name) {
    const entry = entries.find((item) => item.name === name);
    if (!entry) return "";
    const nameLen = view.getUint16(entry.localOffset + 26, true);
    const extraLen = view.getUint16(entry.localOffset + 28, true);
    const start = entry.localOffset + 30 + nameLen + extraLen;
    const compressed = new Uint8Array(buffer, start, entry.compSize);
    if (entry.method === 0) return new TextDecoder().decode(compressed);
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    return new TextDecoder().decode(bytes);
  }
  read.entries = entries;
  return read;
}

function sharedStrings(xml) {
  const values = [];
  const pattern = /<si>([\s\S]*?)<\/si>/g;
  let match;
  while ((match = pattern.exec(xml))) {
    const parts = [];
    const text = /<t[^>]*>([\s\S]*?)<\/t>/g;
    let part;
    while ((part = text.exec(match[1]))) parts.push(part[1]);
    values.push(parts.join("").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'"));
  }
  return values;
}

function sheetMatrix(xml, strings) {
  const rows = new Map();
  const pattern = /<c r="([A-Z]+)(\d+)"([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let match;
  while ((match = pattern.exec(xml))) {
    const col = match[1].split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
    const rowNum = Number(match[2]);
    const attrs = match[3];
    const inner = match[4] || "";
    const valueMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
    let value = valueMatch ? valueMatch[1] : "";
    if (/t="s"/.test(attrs) && value !== "") value = strings[Number(value)] || "";
    if (!rows.has(rowNum)) rows.set(rowNum, []);
    rows.get(rowNum)[col] = value;
  }
  return [...rows.keys()].sort((a, b) => a - b).map((key) => rows.get(key).map((cell) => cell == null ? "" : cell));
}

async function workbookSheets(buffer) {
  const read = await readZip(buffer);
  const workbook = await read("xl/workbook.xml");
  const rels = await read("xl/_rels/workbook.xml.rels");
  const relation = {};
  const relPattern = /Id="([^"]+)"[^>]*Target="([^"]+)"/g;
  let rel;
  while ((rel = relPattern.exec(rels))) relation[rel[1]] = rel[2];
  const strings = sharedStrings(await read("xl/sharedStrings.xml"));
  const sheets = [];
  const sheetPattern = /<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g;
  let sheet;
  while ((sheet = sheetPattern.exec(workbook))) {
    const name = sheet[1];
    if (/transaction/i.test(name)) {
      const target = relation[sheet[2]];
      if (!target) continue;
      let path = target.replace(/^\//, "");
      if (path.indexOf("xl/") !== 0) path = "xl/" + path.replace(/^\.\.\//, "");
      const entry = read.entries.find((item) => item.name === path);






      if (entry && entry.compSize > 26214400) {
        sheets.push({ name: name, tooBig: true });
        continue;
      }
      const xml = await read(path);
      if (xml) sheets.push({ name: name, matrix: sheetMatrix(xml, strings) });
      continue;
    }
    const target = relation[sheet[2]];
    if (!target) continue;
    if (!/^(merchants|partners|sale rep|sales rep|rep map|pipeline)$/i.test(name)) continue;
    let path = target.replace(/^\//, "");
    if (path.indexOf("xl/") !== 0) path = "xl/" + path.replace(/^\.\.\//, "");
    const xml = await read(path);
    if (!xml) continue;
    sheets.push({ name: name, matrix: sheetMatrix(xml, strings) });
  }
  return sheets;
}

async function takeFiles(files) {
  const notes = [];
  setStatus("Reading files and checking Transaction IDs.");
  for (const file of files) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".csv")) {
      const matrix = parseCsv(await file.text());
      const ingested = addTransactions(matrix);
      if (ingested) notes.push(file.name + ": " + ingested);
      else {
        const guess = file.name.replace(/\.csv$/i, "");
        const applied = applySheet(guess, matrix);
        notes.push(applied || ("Could not match " + file.name + ". Include a Transaction ID column, or name the file Merchants, Partners, Sale Rep, Rep Map, or Pipeline."));
      }
    } else if (lower.endsWith(".xlsx")) {
      const sheets = await workbookSheets(await file.arrayBuffer());
      sheets.forEach((sheet) => {
        if (sheet.tooBig) {
          notes.push(sheet.name + " is too large to read inside the browser. Export that sheet as CSV and upload the CSV.");
          return;
        }
        const ingested = addTransactions(sheet.matrix || []);
        if (ingested) notes.push(sheet.name + ": " + ingested);
        else {
          const applied = applySheet(sheet.name, sheet.matrix || []);
          if (applied) notes.push(sheet.name + ": " + applied);
        }
      });
    } else notes.push(file.name + " was not used. Upload .xlsx or .csv.");
  }
  syncBook();
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(book));
    notes.push("Saved in this browser.");
  } catch (error) {
    notes.push("The lists are loaded for this visit, but this browser could not store them.");
  }
  viewState.from = "";
  viewState.to = "";
  renderUpload();
  setStatus(notes.filter(Boolean).join(" "));
}

loadStoredTxns();

window.refreshViews = function () {
  if (viewState.view !== "company") renderActive();
};

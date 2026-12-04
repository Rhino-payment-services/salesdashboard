#!/usr/bin/env python3
"""Load the RukaPay transaction workbook into sales.transactions.

Phone and email columns are not written. A sender is stored only as an
anonymous integer so the dashboard can count distinct customers.
"""

import csv
import os
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse
from xml.etree import ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parents[1]
WORKBOOK = Path(
    os.environ.get(
        "SALES_WORKBOOK",
        "/Users/user/Downloads/RukaPay_Transactions_February_to_November_2026_compressed.xlsx",
    )
)
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def clean_url(url):
    parsed = urlparse(url.strip().strip('"').strip("'"))
    query = [(key, value) for key, value in parse_qsl(parsed.query) if key != "schema"]
    return urlunparse(parsed._replace(query=urlencode(query)))


def read_direct_url():
    env_file = ROOT / ".env"
    if env_file.exists():
        for line in env_file.read_text().splitlines():
            if line.startswith("DIRECT_URL="):
                return clean_url(line.split("=", 1)[1])
    source = Path("/Users/user/rukadesk/.env")
    found = None
    for line in source.read_text().splitlines():
        if line.startswith("DIRECT_URL="):
            found = clean_url(line.split("=", 1)[1])
    if not found:
        raise SystemExit("No DIRECT_URL in salesdashboard/.env or rukadesk/.env")
    pooler = found
    # Keep a pooler URL for later app use. The session URL is the one we write.
    database_url = pooler.replace(":5432/", ":6543/")
    if "pgbouncer=true" not in database_url:
        join = "&" if "?" in database_url else "?"
        database_url += join + "pgbouncer=true"
    env_file.write_text(
        "DIRECT_URL=" + pooler + "\nDATABASE_URL=" + database_url + "\n"
    )
    os.chmod(env_file, 0o600)
    return pooler


def col_index(ref):
    letters = "".join(ch for ch in ref if ch.isalpha())
    number = 0
    for ch in letters:
        number = number * 26 + (ord(ch) - 64)
    return number - 1


def load_strings(archive):
    strings = []
    for event, elem in ET.iterparse(archive.open("xl/sharedStrings.xml"), events=("end",)):
        if elem.tag == NS + "si":
            strings.append("".join(node.text or "" for node in elem.iter(NS + "t")))
            elem.clear()
    return strings


def cell_value(cell, strings):
    node = cell.find(NS + "v")
    if node is None or node.text is None:
        return ""
    if cell.get("t") == "s":
        return strings[int(node.text)]
    return node.text


def number(value):
    text = (value or "").strip().replace(",", "")
    if not text:
        return "0"
    try:
        return str(round(float(text), 2))
    except ValueError:
        return "0"


def parse_when(value):
    text = (value or "").strip().strip('"')
    if not text:
        return None
    patterns = (
        "%d/%m/%Y, %H:%M:%S",
        "%Y-%m-%dT%H:%M:%S.%fZ",
        "%Y-%m-%dT%H:%M:%SZ",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d",
    )
    for pattern in patterns:
        try:
            return datetime.strptime(text, pattern)
        except ValueError:
            continue
    if "T" in text:
        try:
            return datetime.strptime(text[:19], "%Y-%m-%dT%H:%M:%S")
        except ValueError:
            return None
    return None


def apply_schema(url):
    schema = (ROOT / "db" / "schema.sql").read_text()
    result = subprocess.run(["psql", url, "-v", "ON_ERROR_STOP=1"], input=schema, text=True, capture_output=True)
    if result.returncode != 0:
        error = re.sub(r":[^:@/\s]+@", ":***@", result.stderr)
        raise SystemExit(error)


def main():
    if not WORKBOOK.exists():
        raise SystemExit("Workbook not found: " + str(WORKBOOK))
    url = read_direct_url()
    print("Applying schema", flush=True)
    apply_schema(url)

    print("Reading workbook", flush=True)
    archive = zipfile.ZipFile(WORKBOOK)
    strings = load_strings(archive)
    customers = {}
    next_customer = 1
    seen = set()
    written = 0
    skipped = 0

    fields = [
        "transaction_id", "reference", "source_month", "source_file", "type", "channel",
        "status", "direction", "amount", "currency", "telecom_fee", "partner_fee",
        "rukapay_fee", "government_tax", "total_fee", "net_amount", "sender_name",
        "receiver_name", "bank_name", "payout_method", "destination", "partner",
        "occurred_at", "day", "month", "sender_customer_id",
    ]
    # Column positions in the All Transactions sheet.
    wanted = {
        0: "source_month", 1: "source_file", 2: "reference", 4: "transaction_id",
        5: "type", 6: "channel", 7: "status", 8: "direction", 9: "amount",
        10: "currency", 11: "telecom_fee", 12: "partner_fee", 13: "rukapay_fee",
        15: "government_tax", 16: "total_fee", 17: "net_amount", 18: "sender_name",
        19: "sender_contact", 20: "receiver_name", 22: "bank_name", 23: "payout_method",
        24: "destination", 25: "partner", 26: "occurred_at",
    }

    csv_path = ROOT / "data" / "transactions.csv"
    csv_path.parent.mkdir(exist_ok=True)
    with csv_path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        for event, elem in ET.iterparse(archive.open("xl/worksheets/sheet2.xml"), events=("end",)):
            if elem.tag != NS + "row":
                continue
            if elem.get("r") == "1":
                elem.clear()
                continue
            raw = {}
            for cell in elem.findall(NS + "c"):
                index = col_index(cell.get("r") or "A")
                key = wanted.get(index)
                if key:
                    raw[key] = cell_value(cell, strings).strip()
            elem.clear()
            transaction_id = raw.get("transaction_id") or ""
            if not transaction_id or transaction_id in seen:
                skipped += 1
                continue
            when = parse_when(raw.get("occurred_at", ""))
            if when is None:
                skipped += 1
                continue
            seen.add(transaction_id)
            contact = raw.get("sender_contact") or ""
            customer_id = ""
            if contact:
                customer_id = customers.get(contact)
                if customer_id is None:
                    customer_id = next_customer
                    customers[contact] = customer_id
                    next_customer += 1
            writer.writerow({
                "transaction_id": transaction_id,
                "reference": raw.get("reference", ""),
                "source_month": raw.get("source_month", ""),
                "source_file": raw.get("source_file", ""),
                "type": raw.get("type", ""),
                "channel": raw.get("channel", ""),
                "status": (raw.get("status") or "").upper(),
                "direction": raw.get("direction", ""),
                "amount": number(raw.get("amount")),
                "currency": raw.get("currency", ""),
                "telecom_fee": number(raw.get("telecom_fee")),
                "partner_fee": number(raw.get("partner_fee")),
                "rukapay_fee": number(raw.get("rukapay_fee")),
                "government_tax": number(raw.get("government_tax")),
                "total_fee": number(raw.get("total_fee")),
                "net_amount": number(raw.get("net_amount")),
                "sender_name": raw.get("sender_name", ""),
                "receiver_name": raw.get("receiver_name", ""),
                "bank_name": raw.get("bank_name", ""),
                "payout_method": raw.get("payout_method", ""),
                "destination": raw.get("destination", ""),
                "partner": raw.get("partner", ""),
                "occurred_at": when.strftime("%Y-%m-%d %H:%M:%S"),
                "day": when.strftime("%Y-%m-%d"),
                "month": when.strftime("%Y-%m"),
                "sender_customer_id": customer_id,
            })
            written += 1
            if written % 50000 == 0:
                print("parsed", written, flush=True)

    print("parsed", written, "skipped", skipped, flush=True)
    print("Loading into Postgres", flush=True)
    copy_sql = """
TRUNCATE sales.transactions;
\\copy sales.transactions (transaction_id, reference, source_month, source_file, type, channel, status, direction, amount, currency, telecom_fee, partner_fee, rukapay_fee, government_tax, total_fee, net_amount, sender_name, receiver_name, bank_name, payout_method, destination, partner, occurred_at, day, month, sender_customer_id) FROM '{path}' WITH (FORMAT csv, HEADER true, FORCE_NULL (sender_customer_id))
SELECT status, count(*) FROM sales.transactions GROUP BY status ORDER BY 2 DESC;
""".format(path=str(csv_path).replace("'", "''"))
    result = subprocess.run(["psql", url, "-v", "ON_ERROR_STOP=1"], input=copy_sql, text=True, capture_output=True)
    if result.returncode != 0:
        error = re.sub(r":[^:@/\s]+@", ":***@", result.stderr)
        raise SystemExit(error)
    print(result.stdout)
    csv_path.unlink(missing_ok=True)
    print("imported", written)


if __name__ == "__main__":
    main()

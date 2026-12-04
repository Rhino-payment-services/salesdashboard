-- Sales dashboard tables. Kept in their own schema so they sit beside
-- the RukaDesk tables in public without sharing names.
CREATE SCHEMA IF NOT EXISTS sales;

CREATE TABLE IF NOT EXISTS sales.transactions (
  transaction_id text PRIMARY KEY,
  reference text,
  source_month text,
  source_file text,
  type text,
  channel text,
  status text,
  direction text,
  amount numeric(18, 2) NOT NULL DEFAULT 0,
  currency text,
  telecom_fee numeric(18, 2) NOT NULL DEFAULT 0,
  partner_fee numeric(18, 2) NOT NULL DEFAULT 0,
  rukapay_fee numeric(18, 2) NOT NULL DEFAULT 0,
  government_tax numeric(18, 2) NOT NULL DEFAULT 0,
  total_fee numeric(18, 2) NOT NULL DEFAULT 0,
  net_amount numeric(18, 2) NOT NULL DEFAULT 0,
  sender_name text,
  receiver_name text,
  bank_name text,
  payout_method text,
  destination text,
  partner text,
  occurred_at timestamp,
  day date,
  month text,
  sender_customer_id integer,
  imported_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS transactions_day_idx ON sales.transactions (day);
CREATE INDEX IF NOT EXISTS transactions_status_day_idx ON sales.transactions (status, day);
CREATE INDEX IF NOT EXISTS transactions_month_idx ON sales.transactions (month);

CREATE TABLE IF NOT EXISTS sales.merchants (
  id bigserial PRIMARY KEY,
  name text NOT NULL,
  owner text,
  status text,
  joined date,
  month text,
  code text,
  activation text,
  activity text,
  fees numeric(18, 2),
  transactions integer,
  tpv numeric(18, 2),
  rep text,
  onboarded numeric(18, 2),
  UNIQUE (name, code)
);

CREATE TABLE IF NOT EXISTS sales.partners (
  id bigserial PRIMARY KEY,
  name text NOT NULL UNIQUE,
  joined date,
  month text,
  rep text
);

CREATE TABLE IF NOT EXISTS sales.assignments (
  merchant_key text PRIMARY KEY,
  rep text,
  active boolean NOT NULL DEFAULT true,
  reason text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Esquema de varo en D1 (SQLite), portado de prisma/schema.prisma del backend.
-- Una sola persona: sin tabla users ni columnas user_id (lo que antes era
-- único por usuario ahora es único a secas). Fechas en texto ISO 8601 UTC,
-- como las devolvía la API Nest; los Decimal de Postgres son REAL (pesos con
-- centavos) y los cambios de saldo se redondean a centavos al escribirlos.

CREATE TABLE transactions (
  id       TEXT PRIMARY KEY,
  amount   REAL NOT NULL,
  type     TEXT NOT NULL,              -- INCOME | EXPENSE
  category TEXT NOT NULL,
  note     TEXT,
  date     TEXT NOT NULL
);
CREATE INDEX transactions_date ON transactions (date);

CREATE TABLE categories (
  id   TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL                   -- INCOME | EXPENSE | BOTH
);

CREATE TABLE financial_objectives (
  id                TEXT PRIMARY KEY,
  type              TEXT NOT NULL,     -- SAVING_GOAL | DEBT_PAYOFF
  name              TEXT NOT NULL,
  target_amount     REAL NOT NULL,
  current_amount    REAL NOT NULL DEFAULT 0,
  saving_allocation REAL,              -- SAVING_GOAL
  due_date          TEXT,              -- DEBT_PAYOFF
  statement_day     INTEGER,           -- DEBT_PAYOFF
  next_payment      REAL,              -- DEBT_PAYOFF: próximo pago capturado a mano
  interest_rate     REAL,              -- SAVING_GOAL como cuenta: rendimiento anual en %
  balance_date      TEXT,              -- SAVING_GOAL como cuenta: último "Actualizar saldo"
  credit_limit      REAL,              -- DEBT_PAYOFF
  created_at        TEXT NOT NULL
);

CREATE TABLE objective_entries (
  id             TEXT PRIMARY KEY,
  objective_id   TEXT NOT NULL REFERENCES financial_objectives (id),
  amount         REAL NOT NULL,
  type           TEXT NOT NULL,        -- ADD | WITHDRAW | PAYMENT | INCREASE
  note           TEXT,
  installments   INTEGER NOT NULL DEFAULT 1,
  purchase_date  TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  transaction_id TEXT UNIQUE REFERENCES transactions (id) ON DELETE SET NULL
);
CREATE INDEX objective_entries_objective ON objective_entries (objective_id, type);

CREATE TABLE objective_forecast_snapshots (
  id               TEXT PRIMARY KEY,
  objective_id     TEXT NOT NULL REFERENCES financial_objectives (id),
  projected_date   TEXT NOT NULL,
  monthly_rate     REAL NOT NULL,
  confidence_score REAL NOT NULL,
  created_at       TEXT NOT NULL
);
CREATE INDEX objective_forecast_snapshots_objective ON objective_forecast_snapshots (objective_id, created_at);

CREATE TABLE recurring_transactions (
  id                TEXT PRIMARY KEY,
  amount            REAL NOT NULL,
  type              TEXT NOT NULL,     -- INCOME | EXPENSE
  category          TEXT NOT NULL,
  note              TEXT,
  frequency         TEXT NOT NULL,     -- DAILY | WEEKLY | BIWEEKLY | MONTHLY | BIMONTHLY | YEARLY
  start_date        TEXT NOT NULL,
  end_date          TEXT,
  last_generated_at TEXT,
  is_active         INTEGER NOT NULL DEFAULT 1,
  created_at        TEXT NOT NULL
);

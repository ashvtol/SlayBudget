-- net worth: balances you set on an account, assets and loans you add by hand (each with dated values, which are its
-- history), and savings goals. Statement balances stay on imports (migration 21).
CREATE TABLE account_balances (
    id         INTEGER PRIMARY KEY,
    source_id  INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
    cents      INTEGER NOT NULL,          -- held positive, owed negative
    on_date    TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX account_balances_source ON account_balances(source_id, on_date);

CREATE TABLE assets (
    id         INTEGER PRIMARY KEY,
    profile_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
    name       TEXT NOT NULL,
    kind       TEXT NOT NULL CHECK (kind IN ('home', 'vehicle', 'cash', 'metals', 'investments', 'other')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE TABLE asset_values (
    id       INTEGER PRIMARY KEY,
    asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    cents    INTEGER NOT NULL,
    on_date  TEXT NOT NULL
);
CREATE INDEX asset_values_asset ON asset_values(asset_id, on_date);

CREATE TABLE debts (
    id            INTEGER PRIMARY KEY,
    profile_id    INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
    name          TEXT NOT NULL,
    kind          TEXT NOT NULL CHECK (kind IN ('mortgage', 'car', 'student', 'personal', 'other')),
    apr_bp        INTEGER,                 -- 6.10% = 610
    payment_cents INTEGER,
    paid_by       INTEGER REFERENCES recurrings(id) ON DELETE SET NULL,
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE TABLE debt_balances (
    id      INTEGER PRIMARY KEY,
    debt_id INTEGER NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
    cents   INTEGER NOT NULL,              -- owed, positive
    on_date TEXT NOT NULL
);
CREATE INDEX debt_balances_debt ON debt_balances(debt_id, on_date);

CREATE TABLE goals (
    id           INTEGER PRIMARY KEY,
    profile_id   INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
    name         TEXT NOT NULL,
    target_cents INTEGER NOT NULL,
    by_date      TEXT,
    have_cents   INTEGER,                  -- progress by hand, when not linked to an account
    source_id    INTEGER REFERENCES sources(id) ON DELETE SET NULL,
    created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

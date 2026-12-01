-- brokerage-import-more: a holding can be crypto (BTC the coin is not a stock ticker) or an option (kept with its sign).
-- holdings is rebuilt to widen its kind; nothing refers to it, and its rows are copied as they are.
CREATE TABLE holdings_new (
    id              INTEGER PRIMARY KEY,
    snapshot_id     INTEGER NOT NULL REFERENCES holdings_snapshots(id) ON DELETE CASCADE,
    symbol          TEXT NOT NULL,
    description     TEXT NOT NULL,
    kind            TEXT NOT NULL CHECK (kind IN ('cash', 'ticker', 'fund', 'crypto', 'option')),
    quantity_micros INTEGER,
    price_micros    INTEGER,
    value_cents     INTEGER NOT NULL,
    cost_cents      INTEGER
);
INSERT INTO holdings_new SELECT id, snapshot_id, symbol, description, kind, quantity_micros, price_micros, value_cents, cost_cents FROM holdings;
DROP TABLE holdings;
ALTER TABLE holdings_new RENAME TO holdings;
CREATE INDEX holdings_snapshot ON holdings(snapshot_id);

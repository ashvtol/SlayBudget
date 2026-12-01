-- brokerage-import: what an investment account held on a day, from a positions file or a statement. One snapshot per
-- account per day; an "opening" snapshot is a statement's opening value (a total, no holdings). Removing the import
-- removes its snapshots.
CREATE TABLE holdings_snapshots (
    id          INTEGER PRIMARY KEY,
    source_id   INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
    as_of       TEXT NOT NULL,
    import_id   INTEGER REFERENCES imports(id) ON DELETE CASCADE,
    total_cents INTEGER NOT NULL,
    cost_cents  INTEGER,
    opening     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX holdings_snapshots_source ON holdings_snapshots(source_id, as_of);

CREATE TABLE holdings (
    id              INTEGER PRIMARY KEY,
    snapshot_id     INTEGER NOT NULL REFERENCES holdings_snapshots(id) ON DELETE CASCADE,
    symbol          TEXT NOT NULL,
    description     TEXT NOT NULL,
    kind            TEXT NOT NULL CHECK (kind IN ('cash', 'ticker', 'fund')),
    quantity_micros INTEGER,   -- millionths of a share
    price_micros    INTEGER,   -- millionths of a dollar
    value_cents     INTEGER NOT NULL,
    cost_cents      INTEGER
);
CREATE INDEX holdings_snapshot ON holdings(snapshot_id);

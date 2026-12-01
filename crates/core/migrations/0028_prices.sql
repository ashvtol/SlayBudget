-- price-updates: daily closes for held symbols (opt-in; fetched by the app, public data) and what each symbol is.
CREATE TABLE prices (
    symbol       TEXT NOT NULL,
    day          TEXT NOT NULL,
    close_micros INTEGER NOT NULL,
    PRIMARY KEY (symbol, day)
) WITHOUT ROWID;
CREATE TABLE price_symbols (
    symbol     TEXT PRIMARY KEY,
    kind       TEXT,
    currency   TEXT,
    fetched_at TEXT,
    failed_at  TEXT
);

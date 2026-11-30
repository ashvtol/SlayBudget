-- Indexes found by the benchmarks (npm run bench): a 500-row import into 20,000 transactions took 2.8 s, now 0.5 s.
-- Split parents (the "not a split" rule used across the app) from a small partial index instead of a scan of every row.
CREATE INDEX IF NOT EXISTS idx_transactions_parent ON transactions(parent_id) WHERE parent_id IS NOT NULL;
-- One account's rows over a few days (possible duplicates on import).
CREATE INDEX IF NOT EXISTS idx_transactions_source_date ON transactions(source_id, posted_on);
-- Your rows in a category, by merchant (why a category was chosen).
CREATE INDEX IF NOT EXISTS idx_transactions_category_source ON transactions(category_id, category_source, merchant) WHERE parent_id IS NULL;

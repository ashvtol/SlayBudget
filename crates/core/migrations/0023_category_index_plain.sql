-- 0022 made the category index partial ("where parent_id is null"); SQLite then chose it for every "parent_id IS NULL"
-- query, slower than a plain scan (the transactions list +43%, the dashboard +67% at 20,000 transactions, found by the
-- benchmarks). A plain index serves only the queries that look up a category.
DROP INDEX IF EXISTS idx_transactions_category_source;
CREATE INDEX idx_transactions_category_source ON transactions(category_id, category_source, merchant);

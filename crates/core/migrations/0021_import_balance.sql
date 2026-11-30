-- A statement's closing balance when its file says one: held is positive, owed negative, on balance_on. Net worth
-- reads it later; NULL for imports from before this, and for files without a balance.
ALTER TABLE imports ADD COLUMN balance_cents INTEGER;
ALTER TABLE imports ADD COLUMN balance_on TEXT;

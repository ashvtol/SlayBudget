-- The date a bill's charge counts on when it was paid a few days before or after the month it's for (rent due on the
-- 1st, paid on the 31st): the due date it pays. NULL means its own posted date. Kept by recurrings::refresh_counts_on.
ALTER TABLE transactions ADD COLUMN counts_on TEXT;

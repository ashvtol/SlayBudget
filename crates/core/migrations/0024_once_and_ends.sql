-- set-aside: one-time bills and installments. A one-time bill is stored as frequency 'yearly' (every_years 1) with a
-- due date, as migration 17 stored every 2 to 4 years, so the frequency CHECK (and the table) stays as it is.
ALTER TABLE recurrings ADD COLUMN due_on TEXT;      -- set only for a one-time bill
ALTER TABLE recurrings ADD COLUMN save_from TEXT;   -- a one-time bill's start-saving date; NULL = the day it was added
ALTER TABLE recurrings ADD COLUMN ends_on TEXT;     -- a repeating bill's last payment (included)
ALTER TABLE recurrings ADD COLUMN first_due TEXT;   -- a hand-added bill's first payment, before charges link
ALTER TABLE recurrings ADD COLUMN profile_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL;

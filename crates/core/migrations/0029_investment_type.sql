-- foreign_keys: off
-- account-types: an account can be an investment account. sources is rebuilt to widen account_type (SQLite's 12-step
-- rebuild): foreign keys are off while it runs so dropping the old table doesn't cascade to what points at an account,
-- and the runner checks foreign keys before committing. Every row is copied as it is.
CREATE TABLE sources_new (
    id           INTEGER PRIMARY KEY,
    profile_id   INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    kind         TEXT NOT NULL CHECK (kind IN ('csv', 'pdf', 'ofx', 'bank', 'manual')),
    institution  TEXT,
    currency     TEXT NOT NULL DEFAULT 'USD',
    color        TEXT,
    created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    account_type TEXT CHECK (account_type IN ('card', 'checking', 'savings', 'investment')),
    default_tag_id INTEGER REFERENCES tags(id) ON DELETE SET NULL,
    UNIQUE (profile_id, name)
);
INSERT INTO sources_new (id, profile_id, name, kind, institution, currency, color, created_at, account_type, default_tag_id)
    SELECT id, profile_id, name, kind, institution, currency, color, created_at, account_type, default_tag_id FROM sources;
DROP TABLE sources;
ALTER TABLE sources_new RENAME TO sources;

-- Drafts must preserve an explicitly entered zero so finalization can report it
-- as invalid. Finalization validation remains responsible for height/weight rules.
ALTER TABLE measurements DROP CONSTRAINT IF EXISTS measurements_value_check;
ALTER TABLE measurements ADD CONSTRAINT measurements_value_check CHECK (value >= 0);

INSERT INTO schema_migrations(version) VALUES('002_allow_zero_draft_measurements') ON CONFLICT DO NOTHING;

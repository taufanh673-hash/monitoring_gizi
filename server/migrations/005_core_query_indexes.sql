CREATE INDEX IF NOT EXISTS idx_schedules_period_unit ON exam_schedules(period,unit_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_users_username_lower ON users(lower(username));
CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users(lower(email));
CREATE INDEX IF NOT EXISTS idx_rule_versions_active ON rule_versions(effective_from DESC,version DESC);

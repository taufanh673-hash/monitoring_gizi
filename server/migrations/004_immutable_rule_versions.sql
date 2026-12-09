CREATE OR REPLACE FUNCTION reject_rule_version_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'rule_versions are immutable; insert a new version';
  RETURN OLD;
END;
$$;
DROP TRIGGER IF EXISTS rule_versions_immutable ON rule_versions;
CREATE TRIGGER rule_versions_immutable BEFORE UPDATE OR DELETE ON rule_versions
FOR EACH ROW EXECUTE FUNCTION reject_rule_version_mutation();

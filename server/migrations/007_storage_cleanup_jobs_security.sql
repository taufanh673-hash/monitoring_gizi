-- Harden the cleanup outbox added by migration 006.
-- The Express backend connects as the owning postgres role; no client API role
-- needs direct access to this internal queue.
BEGIN;

ALTER TABLE public.storage_cleanup_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storage_cleanup_jobs FROM PUBLIC;

DO $migration$
DECLARE
  role_name text;
  sequence_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.storage_cleanup_jobs FROM %I', role_name);
    END IF;
  END LOOP;

  sequence_name := pg_get_serial_sequence('public.storage_cleanup_jobs', 'id');
  IF sequence_name IS NOT NULL THEN
    EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM PUBLIC', sequence_name);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM %I', sequence_name, role_name);
      END IF;
    END LOOP;
  END IF;
END
$migration$;

DO $validate$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'storage_cleanup_jobs'
      AND c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'RLS is not enabled on storage_cleanup_jobs';
  END IF;
  IF has_table_privilege('anon', 'public.storage_cleanup_jobs', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     OR has_table_privilege('authenticated', 'public.storage_cleanup_jobs', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
    RAISE EXCEPTION 'Client role still has privileges on storage_cleanup_jobs';
  END IF;
END
$validate$;

INSERT INTO public.schema_migrations(version)
VALUES ('007_storage_cleanup_jobs_security')
ON CONFLICT (version) DO NOTHING;

COMMIT;

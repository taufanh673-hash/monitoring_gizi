import 'dotenv/config';
import pg from 'pg';
import { readFile } from 'node:fs/promises';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const migrations = [
  { version: '000_core_schema', file: '000_core_schema.sql' },
  { version: '001_foundation', file: '001_foundation.sql' },
  { version: '002_allow_zero_draft_measurements', file: '002_allow_zero_draft_measurements.sql' },
  { version: '003_calculation_completeness_metric', file: '003_calculation_completeness_metric.sql' },
  { version: '004_immutable_rule_versions', file: '004_immutable_rule_versions.sql' },
  { version: '005_core_query_indexes', file: '005_core_query_indexes.sql' },
  { version: '006_storage_cleanup_jobs', file: '006_storage_cleanup_jobs.sql' },
  { version: '007_storage_cleanup_jobs_security', file: '007_storage_cleanup_jobs_security.sql' },
];

try {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL wajib diatur pada server/.env.');
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version varchar(80) PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
  )`);

  for (const migration of migrations) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [7242026]);
      const applied = await client.query('SELECT 1 FROM schema_migrations WHERE version=$1', [migration.version]);
      if (applied.rowCount) {
        await client.query('COMMIT');
        console.log(`Migration ${migration.version} sudah diterapkan; dilewati.`);
        continue;
      }
      const sql = (await readFile(new URL(`../migrations/${migration.file}`, import.meta.url), 'utf8')).replace(/^\uFEFF/, '');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(version) VALUES($1) ON CONFLICT(version) DO NOTHING', [migration.version]);
      await client.query('COMMIT');
      console.log(`Migration ${migration.version} diterapkan.`);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
} catch (error) {
  console.error('Migrasi gagal:', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}

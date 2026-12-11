import { readdir, stat, unlink } from 'node:fs/promises';
import path from 'node:path';

export async function enqueueStorageDeletion(client, storageKey) {
  await client.query(
    'INSERT INTO storage_cleanup_jobs(storage_key) VALUES($1) ON CONFLICT(storage_key) DO NOTHING',
    [path.basename(storageKey)],
  );
}

export async function countPendingStorageDeletions(pool, storageKeys) {
  const keys = [...new Set(storageKeys.map((key) => path.basename(key)))];
  if (!keys.length) return 0;
  const result = await pool.query(
    'SELECT count(*)::int AS total FROM storage_cleanup_jobs WHERE completed_at IS NULL AND storage_key=ANY($1::text[])',
    [keys],
  );
  return result.rows[0].total;
}

export async function processPendingStorageDeletions(pool, attachmentDir, batchSize = 25) {
  const client = await pool.connect();
  let completed = 0;
  let pending = 0;
  try {
    await client.query('BEGIN');
    const jobs = await client.query(
      [
        'SELECT id,storage_key,attempts FROM storage_cleanup_jobs',
        'WHERE completed_at IS NULL AND next_attempt_at <= now()',
        'ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED',
      ].join(' '),
      [batchSize],
    );
    for (const job of jobs.rows) {
      try {
        await unlink(path.join(attachmentDir, path.basename(job.storage_key)));
        await client.query(
          'UPDATE storage_cleanup_jobs SET attempts=attempts+1,last_error_code=NULL,completed_at=now() WHERE id=$1',
          [job.id],
        );
        completed += 1;
      } catch (error) {
        if (error.code === 'ENOENT') {
          await client.query(
            'UPDATE storage_cleanup_jobs SET attempts=attempts+1,last_error_code=NULL,completed_at=now() WHERE id=$1',
            [job.id],
          );
          completed += 1;
          continue;
        }
        const attempts = Number(job.attempts) + 1;
        const retrySeconds = Math.min(3600, 2 ** Math.min(attempts, 10));
        await client.query(
          [
            'UPDATE storage_cleanup_jobs SET attempts=$2,next_attempt_at=$3,last_error_code=$4',
            'WHERE id=$1',
          ].join(' '),
          [job.id, attempts, new Date(Date.now() + retrySeconds * 1000), String(error.code || 'UNKNOWN').slice(0, 80)],
        );
        pending += 1;
      }
    }
    const unresolved = await client.query('SELECT count(*)::int AS total FROM storage_cleanup_jobs WHERE completed_at IS NULL');
    await client.query('COMMIT');
    return { attempted: jobs.rowCount, completed, pending: unresolved.rows[0].total };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function inspectAttachmentStorage(pool, attachmentDir) {
  const refs = await pool.query('SELECT storage_key FROM attachments');
  let diskFiles = [];
  try {
    diskFiles = await readdir(attachmentDir, { withFileTypes: true });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const pending = await pool.query(
    'SELECT storage_key FROM storage_cleanup_jobs WHERE completed_at IS NULL',
  );
  const referenced = new Set(refs.rows.map((row) => path.basename(row.storage_key)));
  const queued = new Set(pending.rows.map((row) => path.basename(row.storage_key)));
  let missingRecords = 0;
  for (const storageKey of referenced) {
    try {
      const info = await stat(path.join(attachmentDir, storageKey));
      if (!info.isFile()) missingRecords += 1;
    } catch (error) {
      if (error.code === 'ENOENT') missingRecords += 1;
      else throw error;
    }
  }
  const orphanFiles = diskFiles.filter((entry) => entry.isFile()
    && !referenced.has(entry.name) && !queued.has(entry.name)).length;
  return { missingRecords, orphanFiles, pendingDeletes: queued.size };
}

export async function cleanupStaleOrphanFiles(pool, attachmentDir, maxAgeMs = 24 * 60 * 60 * 1000) {
  let entries = [];
  try { entries = await readdir(attachmentDir, { withFileTypes: true }); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const [refs, pending] = await Promise.all([
    pool.query('SELECT storage_key FROM attachments'),
    pool.query('SELECT storage_key FROM storage_cleanup_jobs WHERE completed_at IS NULL'),
  ]);
  const referenced = new Set(refs.rows.map((row) => path.basename(row.storage_key)));
  const queued = new Set(pending.rows.map((row) => path.basename(row.storage_key)));
  let removed = 0;
  let failed = 0;
  const generatedName = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|pdf)$/i;
  for (const entry of entries) {
    if (!entry.isFile() || !generatedName.test(entry.name) || referenced.has(entry.name) || queued.has(entry.name)) continue;
    const filePath = path.join(attachmentDir, entry.name);
    try {
      const info = await stat(filePath);
      if (Date.now() - info.mtimeMs < maxAgeMs) continue;
      await unlink(filePath);
      removed += 1;
    } catch (error) { if (error.code !== 'ENOENT') failed += 1; }
  }
  return { removed, failed };
}

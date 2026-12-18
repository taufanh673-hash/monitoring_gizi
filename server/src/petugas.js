import asyncHandler from './asyncHandler.js';
import express, { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { calculateNutritionResults } from './calculationService.js';
import { countPendingStorageDeletions, enqueueStorageDeletion, processPendingStorageDeletions } from './storageLifecycle.js';

const router = Router();
const attachmentDir = process.env.ATTACHMENT_DIR || fileURLToPath(new URL('../uploads/', import.meta.url));
const attachmentTypes = new Map([['image/jpeg','.jpg'],['image/png','.png'],['application/pdf','.pdf']]);
async function removeStoredFile(storageKey) {
  try { await unlink(path.join(attachmentDir, path.basename(storageKey))); return true; }
  catch (error) {
    if (error.code === 'ENOENT') return true;
    console.error('Berkas lampiran tidak dapat dihapus:', error.message);
    return false;
  }
}
const allowedScheduleStatuses = new Set(['scheduled', 'open', 'completed', 'cancelled']);
const allowedFollowupStatuses = new Set(['open', 'assigned', 'in_progress', 'completed', 'cancelled']);
const allowedActivityFactors = new Set([1.2, 1.375, 1.55, 1.725, 1.9]);
const dateOnly = (value) => {
  const text = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const parsed = new Date(`${text}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text;
};
const monthDate = (value) => /^\d{4}-\d{2}$/.test(String(value || '')) && Number(String(value).slice(5, 7)) >= 1 && Number(String(value).slice(5, 7)) <= 12 ? `${value}-01` : null;

async function writeAudit(client, req, action, entityType, entityId, before, after) {
  await client.query(`INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,before_json,after_json,ip)
    VALUES($1,$2,$3,$4,$5,$6,$7)`, [req.user.id, action, entityType, String(entityId),
    before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after), req.ip]);
}

router.use((req, res, next) => {
  if (req.user.roles.includes('petugas_gizi')) return next();
  req.app.locals.audit(req, 'access.denied', 'authorization', req.originalUrl, null, {
    method: req.method, required_roles: ['petugas_gizi'],
  }).catch(() => {}).finally(() => res.status(403).json({ message: 'Akses khusus Petugas Gizi diperlukan.' }));
});

router.get('/dashboard', asyncHandler(async (req, res, next) => {
  try {
    const granularity = req.query.granularity === 'year' ? 'year' : 'month';
    const defaultPeriod = new Date().toISOString().slice(0, granularity === 'year' ? 4 : 7);
    const period = String(req.query.period || defaultPeriod);
    const startDate = granularity === 'year'
      ? (/^\d{4}$/.test(period) ? `${period}-01-01` : null)
      : monthDate(period);
    if (!startDate) return res.status(400).json({ message: 'Periode dashboard tidak valid.' });
    const start = new Date(`${startDate}T00:00:00Z`);
    if (granularity === 'year') start.setUTCFullYear(start.getUTCFullYear() + 1);
    else start.setUTCMonth(start.getUTCMonth() + 1);
    const endDate = start.toISOString().slice(0, 10);
    const unitId = req.query.unit_id ? Number(req.query.unit_id) : null;
    if (unitId !== null && (!Number.isSafeInteger(unitId) || unitId < 1)) return res.status(400).json({ message: 'Unit dashboard tidak valid.' });
    const bmiCategory = String(req.query.bmi_category || '').trim().slice(0, 80) || null;
    const [totals, analytics, unitAnalytics, priorities, categories] = await Promise.all([
      req.app.locals.pool.query(`
        SELECT COUNT(DISTINCT es.id)::int AS schedules,
          COUNT(DISTINCT (es.id,e.id)) FILTER (WHERE e.id IS NOT NULL)::int AS participants,
          COUNT(DISTINCT nc.id) FILTER (WHERE nc.status='final')::int AS finalized,
          COUNT(DISTINCT nc.id) FILTER (WHERE nc.status='draft')::int AS drafts
        FROM exam_schedules es
        LEFT JOIN employees e ON e.unit_id=es.unit_id AND e.status='active' AND e.deleted_at IS NULL
        LEFT JOIN nutrition_checks nc ON nc.schedule_id=es.id AND nc.employee_id=e.id
        WHERE es.period >= $1::date AND es.period < $2::date AND es.deleted_at IS NULL AND es.status <> 'cancelled'
          AND ($3::bigint IS NULL OR es.unit_id=$3)`, [startDate, endDate, unitId]),
      req.app.locals.pool.query(`
        WITH metrics AS (
          SELECT nc.id,nc.employee_id,e.unit_id,
            MAX(cr.value) FILTER (WHERE cr.metric_code='bmi') AS bmi,
            MAX(cr.category) FILTER (WHERE cr.metric_code='bmi') AS bmi_category,
            MAX(cr.value) FILTER (WHERE cr.metric_code='risk_score') AS risk_score,
            MAX(cr.category) FILTER (WHERE cr.metric_code='risk_score') AS risk_category,
            MAX(cr.breakdown_json->>'priority') FILTER (WHERE cr.metric_code='risk_score') AS risk_priority,
            BOOL_OR(cr.metric_code='anomaly' AND (cr.calculation_status='flagged' OR COALESCE(cr.value,0)>0
              OR lower(COALESCE(cr.category,'')) ~ '(anomal|flag|true)')) AS anomaly_flag
          FROM nutrition_checks nc JOIN employees e ON e.id=nc.employee_id
          LEFT JOIN calculation_results cr ON cr.check_id=nc.id
          WHERE nc.status='final' AND nc.checked_at >= $1::date AND nc.checked_at < $2::date
            AND ($3::bigint IS NULL OR e.unit_id=$3)
            AND ($4::text IS NULL OR EXISTS (SELECT 1 FROM calculation_results bc WHERE bc.check_id=nc.id
              AND bc.metric_code='bmi' AND bc.category=$4))
          GROUP BY nc.id,e.unit_id
        )
        SELECT COUNT(*)::int AS final_checks,COUNT(DISTINCT employee_id)::int AS screened,
          ROUND(AVG(bmi),2) AS average_bmi,
          ROUND((percentile_cont(0.5) WITHIN GROUP (ORDER BY bmi))::numeric,2) AS median_bmi,
          ROUND(AVG(risk_score),2) AS average_risk_score,
          ROUND((percentile_cont(0.5) WITHIN GROUP (ORDER BY risk_score))::numeric,2) AS median_risk_score,
          COUNT(*) FILTER (WHERE risk_priority IN ('high','urgent') OR (risk_priority IS NULL AND lower(COALESCE(risk_category,'')) ~ '(high|tinggi|urgent)'))::int AS high_risk,
          COUNT(*) FILTER (WHERE anomaly_flag)::int AS anomalies,
          COALESCE((SELECT jsonb_object_agg(d.category,d.total) FROM (
            SELECT COALESCE(NULLIF(bmi_category,''),'Belum dihitung') AS category,COUNT(*)::int AS total
            FROM metrics GROUP BY 1
          ) d),'{}'::jsonb) AS bmi_distribution,
          COALESCE((SELECT jsonb_object_agg(d.category,d.total) FROM (
            SELECT COALESCE(NULLIF(risk_category,''),'Belum dihitung') AS category,COUNT(*)::int AS total
            FROM metrics WHERE risk_score IS NOT NULL GROUP BY 1
          ) d),'{}'::jsonb) AS risk_distribution
        FROM metrics`, [startDate, endDate, unitId, bmiCategory]),
      req.app.locals.pool.query(`
        WITH metrics AS (
          SELECT nc.id,nc.employee_id,e.unit_id,
            MAX(cr.value) FILTER (WHERE cr.metric_code='bmi') AS bmi,
            MAX(cr.category) FILTER (WHERE cr.metric_code='bmi') AS bmi_category,
            MAX(cr.value) FILTER (WHERE cr.metric_code='risk_score') AS risk_score,
            MAX(cr.category) FILTER (WHERE cr.metric_code='risk_score') AS risk_category,
            MAX(cr.breakdown_json->>'priority') FILTER (WHERE cr.metric_code='risk_score') AS risk_priority,
            BOOL_OR(cr.metric_code='anomaly' AND (cr.calculation_status='flagged' OR COALESCE(cr.value,0)>0
              OR lower(COALESCE(cr.category,'')) ~ '(anomal|flag|true)')) AS anomaly_flag
          FROM nutrition_checks nc JOIN employees e ON e.id=nc.employee_id
          LEFT JOIN calculation_results cr ON cr.check_id=nc.id
          WHERE nc.status='final' AND nc.checked_at >= $1::date AND nc.checked_at < $2::date
            AND ($3::bigint IS NULL OR e.unit_id=$3)
            AND ($4::text IS NULL OR EXISTS (SELECT 1 FROM calculation_results bc WHERE bc.check_id=nc.id
              AND bc.metric_code='bmi' AND bc.category=$4))
          GROUP BY nc.id,e.unit_id
        )
        SELECT u.id AS unit_id,u.code AS unit_code,u.name AS unit_name,COUNT(m.id)::int AS final_checks,
          COUNT(DISTINCT m.employee_id)::int AS screened,ROUND(AVG(m.bmi),2) AS average_bmi,
          ROUND((percentile_cont(0.5) WITHIN GROUP (ORDER BY m.bmi))::numeric,2) AS median_bmi,
          ROUND(AVG(m.risk_score),2) AS average_risk_score,
          ROUND((percentile_cont(0.5) WITHIN GROUP (ORDER BY m.risk_score))::numeric,2) AS median_risk_score,
          COUNT(m.id) FILTER (WHERE m.risk_priority IN ('high','urgent') OR (m.risk_priority IS NULL AND lower(COALESCE(m.risk_category,'')) ~ '(high|tinggi|urgent)'))::int AS high_risk,
          COUNT(m.id) FILTER (WHERE m.anomaly_flag)::int AS anomalies,
          COALESCE((SELECT jsonb_object_agg(d.category,d.total) FROM (
            SELECT COALESCE(NULLIF(m2.bmi_category,''),'Belum dihitung') AS category,COUNT(*)::int AS total
            FROM metrics m2 WHERE m2.unit_id=u.id GROUP BY 1
          ) d),'{}'::jsonb) AS bmi_distribution
          ,COALESCE((SELECT jsonb_object_agg(d.category,d.total) FROM (
            SELECT COALESCE(NULLIF(m2.risk_category,''),'Belum dihitung') AS category,COUNT(*)::int AS total
            FROM metrics m2 WHERE m2.unit_id=u.id AND m2.risk_score IS NOT NULL GROUP BY 1
          ) d),'{}'::jsonb) AS risk_distribution
        FROM metrics m JOIN units u ON u.id=m.unit_id
        GROUP BY u.id,u.code,u.name ORDER BY u.name`, [startDate, endDate, unitId, bmiCategory]),
      req.app.locals.pool.query(`
        SELECT fu.id, e.employee_no, e.name, u.name AS unit_name, fu.priority, fu.due_date,
          fu.status, fu.action_note, COALESCE(cr.value,0)::numeric AS risk_score
        FROM follow_ups fu JOIN employees e ON e.id=fu.employee_id
        JOIN units u ON u.id=e.unit_id
        LEFT JOIN calculation_results cr ON cr.check_id=fu.check_id AND cr.metric_code='risk_score'
        WHERE fu.assignee_id=$1 AND fu.status IN ('open','assigned','in_progress')
        ORDER BY COALESCE(cr.value,0) DESC,
          GREATEST(CURRENT_DATE-fu.due_date,0) DESC,fu.created_at ASC LIMIT 6`, [req.user.id]),
      req.app.locals.pool.query(`SELECT DISTINCT cr.category FROM calculation_results cr
        JOIN nutrition_checks nc ON nc.id=cr.check_id JOIN employees e ON e.id=nc.employee_id
        WHERE nc.status='final' AND nc.checked_at >= $1::date AND nc.checked_at < $2::date
          AND ($3::bigint IS NULL OR e.unit_id=$3) AND cr.metric_code='bmi' AND NULLIF(cr.category,'') IS NOT NULL
        ORDER BY cr.category`, [startDate, endDate, unitId]),
    ]);
    const row = totals.rows[0];
    res.json({
      period, granularity, unit_id: unitId, bmi_category: bmiCategory,
      summary: { ...row, ...analytics.rows[0], progress: row.participants ? Math.round(row.finalized * 100 / row.participants) : 0 },
      units: unitAnalytics.rows, priorities: priorities.rows, bmi_categories: categories.rows.map((row) => row.category),
    });
  } catch (error) { next(error); }
}));

router.get('/units', asyncHandler(async (req, res, next) => {
  try {
    const result = await req.app.locals.pool.query("SELECT id,code,name,parent_id,status FROM units WHERE status='active' AND deleted_at IS NULL ORDER BY name");
    res.json({ items: result.rows });
  } catch (error) { next(error); }
}));

router.get('/schedules', asyncHandler(async (req, res, next) => {
  try {
    const period = monthDate(req.query.period);
    const { unit_id: unitId, status } = req.query;
    const result = await req.app.locals.pool.query(`
      SELECT es.id, es.period::text AS period, es.unit_id, u.code AS unit_code, u.name AS unit_name,
        es.due_date::text AS due_date, es.status, es.created_at,
        COUNT(DISTINCT e.id) FILTER (WHERE e.status='active')::int AS participants,
        COUNT(DISTINCT nc.id) FILTER (WHERE nc.status='final')::int AS finalized,
        COUNT(DISTINCT n.id) FILTER (WHERE n.status IN ('queued','sent'))::int AS reminders
      FROM exam_schedules es JOIN units u ON u.id=es.unit_id
      LEFT JOIN employees e ON e.unit_id=u.id AND e.deleted_at IS NULL
      LEFT JOIN nutrition_checks nc ON nc.schedule_id=es.id AND nc.employee_id=e.id
      LEFT JOIN users emp_user ON emp_user.employee_id=e.id
      LEFT JOIN notifications n ON n.user_id=emp_user.id AND n.idempotency_key LIKE 'schedule:' || es.id || ':%'
      WHERE es.deleted_at IS NULL AND ($1::date IS NULL OR es.period=$1)
        AND ($2::bigint IS NULL OR es.unit_id=$2) AND ($3::text IS NULL OR es.status=$3)
      GROUP BY es.id,u.code,u.name ORDER BY es.period DESC,u.name`, [period, unitId || null, status || null]);
    res.json({ items: result.rows });
  } catch (error) { next(error); }
}));

router.get('/examination-queue', asyncHandler(async (req, res, next) => {
  const periodValue = String(req.query.period || '').trim();
  const period = periodValue ? monthDate(periodValue) : null;
  if (periodValue && !period) return res.status(400).json({ message: 'Periode pemeriksaan tidak valid.' });
  try {
    const [schedules, participants] = await Promise.all([
      req.app.locals.pool.query(`SELECT es.id,es.period::text AS period,es.unit_id,u.code AS unit_code,u.name AS unit_name,
        es.due_date::text AS due_date,es.status,COUNT(DISTINCT e.id)::int AS participants,
        COUNT(DISTINCT nc.id) FILTER(WHERE nc.status='final')::int AS finalized
        FROM exam_schedules es JOIN units u ON u.id=es.unit_id
        LEFT JOIN employees e ON e.unit_id=es.unit_id AND e.status='active' AND e.deleted_at IS NULL
        LEFT JOIN nutrition_checks nc ON nc.schedule_id=es.id AND nc.employee_id=e.id
        WHERE es.deleted_at IS NULL AND es.status IN ('scheduled','open') AND ($1::date IS NULL OR es.period=$1)
        GROUP BY es.id,u.code,u.name ORDER BY es.period,u.name`, [period]),
      req.app.locals.pool.query(`SELECT es.id AS schedule_id,es.period::text AS period,es.unit_id,es.due_date::text AS due_date,es.status AS schedule_status,
        u.name AS unit_name,e.id AS employee_id,e.employee_no,e.name AS employee_name,
        nc.id AS check_id,nc.status AS check_status,nc.checked_at,nc.examiner_id,
        examiner.display_name AS examiner_name
        FROM exam_schedules es JOIN units u ON u.id=es.unit_id
        JOIN employees e ON e.unit_id=es.unit_id AND e.status='active' AND e.deleted_at IS NULL
        LEFT JOIN nutrition_checks nc ON nc.schedule_id=es.id AND nc.employee_id=e.id
        LEFT JOIN users examiner ON examiner.id=nc.examiner_id
        WHERE es.deleted_at IS NULL AND es.status IN ('scheduled','open') AND ($1::date IS NULL OR es.period=$1)
        ORDER BY es.period,u.name,e.name`, [period]),
    ]);
    res.json({ schedules: schedules.rows, items: participants.rows.map((row) => ({
      ...row,
      participant_status: row.check_status === 'final' ? 'final' : row.check_status === 'draft' ? 'draft' : 'pending',
      can_start: row.check_id == null,
      can_resume: row.check_status === 'draft' && String(row.examiner_id) === String(req.user.id),
    })) });
  } catch (error) { next(error); }
}));

router.post('/schedules', asyncHandler(async (req, res, next) => {
  const period = monthDate(req.body.period);
  const unitId = Number(req.body.unit_id);
  const dueDate = String(req.body.due_date || '');
  if (!period || !Number.isSafeInteger(unitId) || unitId < 1 || !dateOnly(dueDate)
      || dueDate.slice(0, 7) !== String(req.body.period || '').trim())
    return res.status(400).json({ message: 'Periode, unit kerja, dan tenggat yang valid dalam bulan periode wajib diisi.' });
  const client = await req.app.locals.pool.connect();
  try {
    await client.query('BEGIN');
    const unit = await client.query("SELECT id FROM units WHERE id=$1 AND status='active' AND deleted_at IS NULL FOR UPDATE", [unitId]);
    if (!unit.rowCount) { await client.query('ROLLBACK'); return res.status(400).json({ message: 'Unit kerja tidak aktif atau tidak ditemukan.' }); }
    const existing = await client.query(
      'SELECT id,status,deleted_at FROM exam_schedules WHERE unit_id=$1 AND period=$2 AND deleted_at IS NULL FOR UPDATE',
      [unitId, period],
    );
    if (existing.rowCount && existing.rows[0].status !== 'cancelled') {
      await client.query('ROLLBACK'); return res.status(409).json({ message: 'Jadwal untuk unit dan periode tersebut sudah ada.' });
    }
    if (existing.rowCount) {
      await client.query('UPDATE exam_schedules SET deleted_at=now(),updated_at=now() WHERE id=$1', [existing.rows[0].id]);
      await client.query("UPDATE notifications SET status='cancelled' WHERE idempotency_key LIKE 'schedule:' || $1::text || ':%' AND status='queued'", [existing.rows[0].id]);
    }
    const created = await client.query(
      'INSERT INTO exam_schedules(period,unit_id,due_date,created_by) VALUES($1,$2,$3,$4) RETURNING id,period,unit_id,due_date,status',
      [period, unitId, dueDate, req.user.id],
    );
    const schedule = created.rows[0];
    await client.query(`INSERT INTO notifications(user_id,channel,template,scheduled_at,idempotency_key)
      SELECT u.id,'in_app','schedule_reminder',v.scheduled_at,
        'schedule:' || $1::text || ':' || v.offset_code || ':' || u.id::text
      FROM employees e JOIN users u ON u.employee_id=e.id AND u.status='active'
      CROSS JOIN (VALUES ('h7', $2::date - 7),('h1', $2::date - 1),('hplus1', $2::date + 1)) v(offset_code,scheduled_at)
      WHERE e.unit_id=$3 AND e.status='active' AND e.deleted_at IS NULL
      ON CONFLICT(idempotency_key) DO UPDATE SET scheduled_at=EXCLUDED.scheduled_at
      WHERE notifications.status='queued'`, [schedule.id, dueDate, unitId]);
    if (existing.rowCount) {
      await writeAudit(client, req, 'archive', 'exam_schedule', existing.rows[0].id,
        existing.rows[0], { status: 'cancelled', deleted_at: 'set', replaced_by: schedule.id });
    }
    await writeAudit(client, req, 'create', 'exam_schedule', schedule.id, null, schedule);
    await client.query('COMMIT');
    res.status(201).json({ item: schedule });
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') return res.status(409).json({ message: 'Jadwal tersebut sudah dibuat.' });
    next(error);
  } finally { client.release(); }
}));

router.patch('/schedules/:id', asyncHandler(async (req, res, next) => {
  const id = Number(req.params.id);
  const status = String(req.body.status || '');
  if (!Number.isSafeInteger(id) || id < 1 || !allowedScheduleStatuses.has(status))
    return res.status(400).json({ message: 'Status jadwal tidak valid.' });
  const client = await req.app.locals.pool.connect();
  try {
    await client.query('BEGIN');
    const before = await client.query('SELECT id,status FROM exam_schedules WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!before.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ message: 'Jadwal tidak ditemukan.' }); }
    const updated = await client.query(`UPDATE exam_schedules SET status=$2,updated_at=now()
      WHERE id=$1 AND deleted_at IS NULL RETURNING id,period,unit_id,due_date,status`, [id, status]);
    if (status === 'cancelled') {
      await client.query('UPDATE exam_schedules SET deleted_at=now() WHERE id=$1', [id]);
      await client.query(
        "UPDATE notifications SET status='cancelled' WHERE idempotency_key LIKE 'schedule:' || $1::text || ':%' AND status='queued'",
        [id],
      );
    }
    await writeAudit(client, req, 'update', 'exam_schedule', id, before.rows[0], updated.rows[0]);
    await client.query('COMMIT');
    res.json({ item: updated.rows[0] });
  } catch (error) { await client.query('ROLLBACK'); next(error); }
  finally { client.release(); }
}));

router.delete('/schedules/:id', asyncHandler(async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: 'ID jadwal tidak valid.' });
  const client = await req.app.locals.pool.connect();
  try {
    await client.query('BEGIN');
    const before = await client.query('SELECT id,status FROM exam_schedules WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!before.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ message: 'Jadwal tidak ditemukan.' }); }
    const checks = await client.query(
      `SELECT count(*)::int AS total,
         count(*) FILTER (WHERE status='draft')::int AS drafts,
         count(*) FILTER (WHERE status='final')::int AS finals
       FROM nutrition_checks WHERE schedule_id=$1`,
      [id],
    );
    const { total, drafts, finals } = checks.rows[0];
    if (total > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        message: 'Jadwal tidak dapat dihapus permanen karena memiliki '
          + total + ' pemeriksaan (' + drafts + ' draft, ' + finals
          + ' final). Ubah status menjadi Dibatalkan untuk mengarsipkannya dan mempertahankan histori.',
      });
    }
    const notifications = await client.query(
      "DELETE FROM notifications WHERE idempotency_key LIKE 'schedule:' || $1::text || ':%' AND status='queued'",
      [id],
    );
    const result = await client.query('DELETE FROM exam_schedules WHERE id=$1 RETURNING id,status', [id]);
    await writeAudit(client, req, 'delete', 'exam_schedule', id,
      { ...before.rows[0], queued_reminders_removed: notifications.rowCount }, null);
    await client.query('COMMIT');
    res.json({ ok: true, id: result.rows[0].id });
  } catch (error) { await client.query('ROLLBACK'); next(error); }
  finally { client.release(); }
}));

router.get('/employees', asyncHandler(async (req, res, next) => {
  try {
    const q = `%${String(req.query.q || '').trim().slice(0, 100)}%`;
    const unitId = req.query.unit_id ? Number(req.query.unit_id) : null;
    if (unitId !== null && (!Number.isSafeInteger(unitId) || unitId < 1)) return res.status(400).json({ message: 'Unit tidak valid.' });
    const result = await req.app.locals.pool.query(`SELECT e.id,e.employee_no,e.name,e.sex,e.birth_date::text AS birth_date,e.unit_id,
      u.name AS unit_name,j.name AS job_title_name,e.status,
      (SELECT max(nc.checked_at) FROM nutrition_checks nc WHERE nc.employee_id=e.id AND nc.status='final') AS last_checked
      FROM employees e JOIN units u ON u.id=e.unit_id LEFT JOIN job_titles j ON j.id=e.job_title_id
      WHERE e.deleted_at IS NULL AND (e.name ILIKE $1 OR e.employee_no ILIKE $1 OR u.name ILIKE $1)
        AND ($2::bigint IS NULL OR e.unit_id=$2)
      ORDER BY e.name LIMIT 100`, [q, unitId]);
    res.json({ items: result.rows });
  } catch (error) { next(error); }
}));

router.get('/employees/:id/history', asyncHandler(async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: 'ID karyawan tidak valid.' });
  try {
    const employee = await req.app.locals.pool.query(`SELECT e.id,e.employee_no,e.name,e.sex,e.birth_date::text AS birth_date,e.status,
      u.name AS unit_name,j.name AS job_title_name FROM employees e JOIN units u ON u.id=e.unit_id
      LEFT JOIN job_titles j ON j.id=e.job_title_id WHERE e.id=$1 AND e.deleted_at IS NULL`, [id]);
    if (!employee.rowCount) return res.status(404).json({ message: 'Karyawan tidak ditemukan.' });
    const history = await req.app.locals.pool.query(`SELECT nc.id,nc.checked_at,nc.status,nc.notes,rv.code AS rule_code,rv.version,
      COALESCE(jsonb_object_agg(m.metric_code,jsonb_build_object('value',m.value,'unit',m.unit))
        FILTER(WHERE m.id IS NOT NULL),'{}'::jsonb) AS measurements,
      COALESCE(jsonb_object_agg(cr.metric_code,jsonb_build_object('value',cr.value,'category',cr.category,'status',cr.calculation_status,'breakdown',cr.breakdown_json))
        FILTER(WHERE cr.id IS NOT NULL),'{}'::jsonb) AS calculations
      FROM nutrition_checks nc LEFT JOIN rule_versions rv ON rv.id=nc.rule_version_id
      LEFT JOIN measurements m ON m.check_id=nc.id LEFT JOIN calculation_results cr ON cr.check_id=nc.id
      WHERE nc.employee_id=$1 GROUP BY nc.id,rv.code,rv.version ORDER BY nc.checked_at DESC LIMIT 24`, [id]);
    res.json({ employee: employee.rows[0], history: history.rows });
  } catch (error) { next(error); }
}));

router.get('/checks', asyncHandler(async (req, res, next) => {
  try {
    const result = await req.app.locals.pool.query(`SELECT nc.id,nc.employee_id,e.employee_no,e.name AS employee_name,
      u.name AS unit_name,nc.schedule_id,nc.checked_at,nc.status,nc.notes,nc.created_at
      FROM nutrition_checks nc JOIN employees e ON e.id=nc.employee_id JOIN units u ON u.id=e.unit_id
      WHERE nc.examiner_id=$1 ORDER BY nc.checked_at DESC LIMIT 100`, [req.user.id]);
    res.json({ items: result.rows });
  } catch (error) { next(error); }
}));

router.get('/checks/:id', asyncHandler(async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: 'ID pemeriksaan tidak valid.' });
  try {
    const check = await req.app.locals.pool.query(`SELECT nc.id,nc.employee_id,e.employee_no,e.name AS employee_name,
      e.unit_id,u.name AS unit_name,nc.schedule_id,nc.checked_at::date AS checked_at,nc.status,nc.notes
      FROM nutrition_checks nc JOIN employees e ON e.id=nc.employee_id JOIN units u ON u.id=e.unit_id
      WHERE nc.id=$1 AND nc.examiner_id=$2`, [id, req.user.id]);
    if (!check.rowCount) return res.status(404).json({ message: 'Pemeriksaan tidak ditemukan.' });
    const [measurements, attachments] = await Promise.all([
      req.app.locals.pool.query('SELECT metric_code,value FROM measurements WHERE check_id=$1', [id]),
      req.app.locals.pool.query('SELECT id,mime_type,size_bytes,created_at FROM attachments WHERE nutrition_check_id=$1 ORDER BY created_at', [id]),
    ]);
    res.json({ item: { ...check.rows[0], measurements: Object.fromEntries(measurements.rows.map((x) => [x.metric_code, x.value])), attachments: attachments.rows } });
  } catch (error) { next(error); }
}));

router.get('/checks/:id/attachments', asyncHandler(async (req, res, next) => {
  const checkId = Number(req.params.id);
  if (!Number.isSafeInteger(checkId) || checkId < 1) return res.status(400).json({ message: 'ID pemeriksaan tidak valid.' });
  try {
    const access = await req.app.locals.pool.query('SELECT id FROM nutrition_checks WHERE id=$1 AND examiner_id=$2', [checkId, req.user.id]);
    if (!access.rowCount) return res.status(404).json({ message: 'Pemeriksaan tidak ditemukan.' });
    const result = await req.app.locals.pool.query('SELECT id,mime_type,size_bytes,created_at FROM attachments WHERE nutrition_check_id=$1 ORDER BY created_at', [checkId]);
    res.json({ items: result.rows });
  } catch (error) { next(error); }
}));

router.post('/checks/:id/attachments', express.raw({ type: ['image/jpeg','image/png','application/pdf'], limit: '5mb' }), asyncHandler(async (req, res, next) => {
  const checkId = Number(req.params.id);
  const mimeType = req.headers['content-type'];
  const extension = attachmentTypes.get(mimeType);
  const data = req.body;
  if (!Number.isSafeInteger(checkId) || checkId < 1) return res.status(400).json({ message: 'ID pemeriksaan tidak valid.' });
  if (!extension || !Buffer.isBuffer(data) || data.length === 0 || data.length > 5 * 1024 * 1024)
    return res.status(400).json({ message: 'Lampiran harus berupa JPG, PNG, atau PDF dengan ukuran maksimal 5 MB.' });
  const validSignature = mimeType === 'application/pdf' ? data.subarray(0,5).toString() === '%PDF-'
    : mimeType === 'image/png' ? data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
      : data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (!validSignature) return res.status(400).json({ message: 'Isi file tidak sesuai dengan tipe lampiran.' });
  let filePath;
  const client = await req.app.locals.pool.connect();
  try {
    await client.query('BEGIN');
    const check = await client.query("SELECT id FROM nutrition_checks WHERE id=$1 AND examiner_id=$2 AND status='draft' FOR UPDATE", [checkId, req.user.id]);
    if (!check.rowCount) { await client.query('ROLLBACK'); return res.status(409).json({ message: 'Lampiran hanya dapat ditambahkan ke draft pemeriksaan milik Anda.' }); }
    await mkdir(attachmentDir, { recursive: true });
    const storageKey = `${randomUUID()}${extension}`;
    filePath = path.join(attachmentDir, storageKey);
    await writeFile(filePath, data, { flag: 'wx' });
    const result = await client.query(`INSERT INTO attachments(nutrition_check_id,storage_key,mime_type,size_bytes,uploaded_by)
      VALUES($1,$2,$3,$4,$5) RETURNING id,mime_type,size_bytes,created_at`, [checkId, storageKey, mimeType, data.length, req.user.id]);
    await writeAudit(client, req, 'create', 'attachment', result.rows[0].id, null, { nutrition_check_id: checkId, mime_type: mimeType, size_bytes: data.length });
    await client.query('COMMIT');
    res.status(201).json({ item: result.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    if (filePath) {
      const removed = await removeStoredFile(path.basename(filePath));
      if (!removed) {
        try { await enqueueStorageDeletion(req.app.locals.pool, path.basename(filePath)); }
        catch (cleanupError) { console.error('Gagal mencatat file upload untuk cleanup:', cleanupError.code || 'unknown'); }
      }
    }
    next(error);
  } finally { client.release(); }
}));

router.get('/attachments/:id', asyncHandler(async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: 'ID lampiran tidak valid.' });
  try {
    const result = await req.app.locals.pool.query(`SELECT a.storage_key,a.mime_type FROM attachments a
      JOIN nutrition_checks nc ON nc.id=a.nutrition_check_id WHERE a.id=$1 AND nc.examiner_id=$2`, [id, req.user.id]);
    if (!result.rowCount) return res.status(404).json({ message: 'Lampiran tidak ditemukan.' });
    const filePath = path.join(attachmentDir, path.basename(result.rows[0].storage_key));
    const data = await readFile(filePath);
    res.setHeader('Content-Type', result.rows[0].mime_type);
    res.setHeader('Content-Disposition', `inline; filename="lampiran-${id}${attachmentTypes.get(result.rows[0].mime_type)}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(data);
  } catch (error) { if (error.code === 'ENOENT') return res.status(404).json({ message: 'Berkas lampiran tidak tersedia.' }); next(error); }
}));

router.delete('/attachments/:id', asyncHandler(async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: 'ID lampiran tidak valid.' });
  const client = await req.app.locals.pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(`SELECT a.storage_key,a.mime_type,a.size_bytes FROM attachments a
      JOIN nutrition_checks nc ON nc.id=a.nutrition_check_id
      WHERE a.id=$1 AND nc.examiner_id=$2 AND nc.status='draft' FOR UPDATE OF a,nc`, [id, req.user.id]);
    if (!result.rowCount) { await client.query('ROLLBACK'); return res.status(409).json({ message: 'Lampiran tidak ditemukan atau pemeriksaan sudah final.' }); }
    await enqueueStorageDeletion(client, result.rows[0].storage_key);
    await client.query('DELETE FROM attachments WHERE id=$1', [id]);
    await writeAudit(client, req, 'delete', 'attachment', id,
      { mime_type: result.rows[0].mime_type, size_bytes: result.rows[0].size_bytes }, null);
    await client.query('COMMIT');
    let pending = 1;
    try { await processPendingStorageDeletions(req.app.locals.pool, attachmentDir); }
    catch (error) { console.error('Pemrosesan antrean penghapusan lampiran gagal:', error.code || 'unknown'); }
    try { pending = await countPendingStorageDeletions(req.app.locals.pool, [result.rows[0].storage_key]); }
    catch (error) { console.error('Status antrean penghapusan lampiran tidak dapat dibaca:', error.code || 'unknown'); }
    res.json({ ok: true, file_deleted: pending === 0, cleanup_pending: pending > 0, pending_files: pending,
      warning: pending ? 'Metadata terhapus; penghapusan berkas dijadwalkan untuk dicoba kembali.' : null });
  } catch (error) { await client.query('ROLLBACK'); next(error); }
  finally { client.release(); }
}));

async function saveMeasurements(client, checkId, values) {
  const fields = [['height_cm','height_cm','cm'],['weight_kg','weight_kg','kg'],['waist_cm','waist_cm','cm'],['activity_factor','activity_factor','factor']];
  await client.query('DELETE FROM measurements WHERE check_id=$1', [checkId]);
  for (const [key, code, unit] of fields) {
    if (values[key] === '' || values[key] === null || values[key] === undefined) continue;
    const value = Number(values[key]);
    if (!Number.isFinite(value) || value < 0) throw Object.assign(new Error(`Nilai ${key} tidak boleh negatif.`), { status: 400 });
    if (key === 'activity_factor' && !allowedActivityFactors.has(value))
      throw Object.assign(new Error('Faktor aktivitas harus salah satu nilai yang ditetapkan SRS.'), { status: 400 });
    await client.query('INSERT INTO measurements(check_id,metric_code,value,unit) VALUES($1,$2,$3,$4)', [checkId, code, value, unit]);
  }
}

router.post('/checks', asyncHandler(async (req, res, next) => {
  const employeeId = Number(req.body.employee_id);
  const scheduleId = Number(req.body.schedule_id);
  if (req.body.checked_at && !dateOnly(req.body.checked_at))
    return res.status(400).json({ message: 'Tanggal pemeriksaan tidak valid.' });
  if (!Number.isSafeInteger(employeeId) || employeeId < 1 || !Number.isSafeInteger(scheduleId) || scheduleId < 1)
    return res.status(400).json({ message: 'Pilih karyawan dan jadwal pemeriksaan yang valid.' });
  const client = await req.app.locals.pool.connect();
  try {
    await client.query('BEGIN');
    const participant = await client.query(`SELECT e.id FROM employees e JOIN exam_schedules es ON es.unit_id=e.unit_id
      WHERE e.id=$1 AND es.id=$2 AND e.status='active' AND e.deleted_at IS NULL
        AND es.deleted_at IS NULL AND es.status IN ('scheduled','open') FOR UPDATE OF es`, [employeeId, scheduleId]);
    if (!participant.rowCount) { await client.query('ROLLBACK'); return res.status(400).json({ message: 'Karyawan tidak aktif, tidak sesuai unit, atau jadwal tidak terbuka.' }); }
    const result = await client.query(`INSERT INTO nutrition_checks(employee_id,schedule_id,examiner_id,checked_at,notes)
      VALUES($1,$2,$3,COALESCE($4::date,CURRENT_DATE),$5) RETURNING id,employee_id,schedule_id,checked_at,status,notes`,
      [employeeId, scheduleId, req.user.id, dateOnly(req.body.checked_at) ? req.body.checked_at : null, String(req.body.notes || '').slice(0, 4000) || null]);
    await saveMeasurements(client, result.rows[0].id, req.body.measurements || {});
    await writeAudit(client, req, 'create', 'nutrition_check', result.rows[0].id, null, {
      status: 'draft', checked_at: result.rows[0].checked_at,
      measurement_fields: Object.entries(req.body.measurements || {}).filter(([, value]) => value !== '' && value != null).map(([key]) => key),
      notes_present: Boolean(result.rows[0].notes),
    });
    await client.query('COMMIT');
    res.status(201).json({ item: result.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.status) return res.status(error.status).json({ message: error.message });
    if (error.code === '23505') return res.status(409).json({ message: 'Karyawan sudah memiliki pemeriksaan pada jadwal ini. Buka draft yang sudah ada untuk memperbaruinya.' });
    next(error);
  } finally { client.release(); }
}));

router.patch('/checks/:id', asyncHandler(async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: 'ID pemeriksaan tidak valid.' });
  if (req.body.checked_at && !dateOnly(req.body.checked_at)) return res.status(400).json({ message: 'Tanggal pemeriksaan tidak valid.' });
  const client = await req.app.locals.pool.connect();
  try {
    await client.query('BEGIN');
    const before = await client.query("SELECT id,employee_id,schedule_id,status,notes FROM nutrition_checks WHERE id=$1 AND examiner_id=$2 FOR UPDATE", [id, req.user.id]);
    if (!before.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ message: 'Draft pemeriksaan tidak ditemukan.' }); }
    if (before.rows[0].status !== 'draft') { await client.query('ROLLBACK'); return res.status(409).json({ message: 'Pemeriksaan final tidak dapat diubah.' }); }
    const previousMeasurements = await client.query('SELECT metric_code FROM measurements WHERE check_id=$1', [id]);
    const notes = String(req.body.notes ?? before.rows[0].notes ?? '').slice(0, 4000) || null;
    const checkedAt = req.body.checked_at && dateOnly(req.body.checked_at) ? req.body.checked_at : null;
    const updated = await client.query(`UPDATE nutrition_checks SET notes=$2,checked_at=COALESCE($3::date,checked_at),updated_at=now()
      WHERE id=$1 RETURNING id,employee_id,schedule_id,checked_at,status,notes`, [id, notes, checkedAt]);
    if (req.body.measurements) await saveMeasurements(client, id, req.body.measurements);
    await writeAudit(client, req, 'update', 'nutrition_check', id,
      { status: before.rows[0].status, measurement_fields: previousMeasurements.rows.map((row) => row.metric_code), notes_present: Boolean(before.rows[0].notes) },
      { status: updated.rows[0].status, measurement_fields: Object.entries(req.body.measurements || {}).filter(([, value]) => value !== '' && value != null).map(([key]) => key), notes_present: Boolean(updated.rows[0].notes) });
    await client.query('COMMIT');
    res.json({ item: updated.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.status) return res.status(error.status).json({ message: error.message });
    next(error);
  } finally { client.release(); }
}));

router.post('/checks/:id/finalize', asyncHandler(async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: 'ID pemeriksaan tidak valid.' });
  const client = await req.app.locals.pool.connect();
  try {
    await client.query('BEGIN');
    const check = await client.query(`SELECT id,employee_id,schedule_id,status,checked_at,notes FROM nutrition_checks
      WHERE id=$1 AND examiner_id=$2 FOR UPDATE`, [id, req.user.id]);
    if (!check.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ message: 'Pemeriksaan tidak ditemukan.' }); }
    if (check.rows[0].status !== 'draft') { await client.query('ROLLBACK'); return res.status(409).json({ message: 'Pemeriksaan sudah difinalisasi.' }); }
    const measurements = await client.query('SELECT metric_code,value,unit FROM measurements WHERE check_id=$1', [id]);
    const values = Object.fromEntries(measurements.rows.map((row) => [row.metric_code, Number(row.value)]));
    if (values.height_cm === undefined || values.height_cm <= 0) { await client.query('ROLLBACK'); return res.status(400).json({ message: 'Tinggi badan harus lebih besar dari 0 cm sebelum finalisasi.' }); }
    if (values.weight_kg === undefined || values.weight_kg <= 0) { await client.query('ROLLBACK'); return res.status(400).json({ message: 'Berat badan harus lebih besar dari 0 kg sebelum finalisasi.' }); }

    const rule = await client.query(`SELECT id,code,version,config_json FROM rule_versions
      WHERE effective_from <= $1::date AND (effective_to IS NULL OR effective_to >= $1::date)
      ORDER BY effective_from DESC,version DESC LIMIT 1 FOR SHARE`, [check.rows[0].checked_at]);
    if (!rule.rowCount) { await client.query('ROLLBACK'); return res.status(409).json({ message: 'Belum ada versi aturan kalkulasi aktif pada tanggal pemeriksaan. Admin perlu menerbitkan aturan yang telah disetujui.' }); }
    const employee = await client.query('SELECT id,sex,birth_date::text AS birth_date FROM employees WHERE id=$1', [check.rows[0].employee_id]);
    const history = await client.query(`SELECT nc.checked_at,m.value weight_kg
      FROM nutrition_checks nc JOIN measurements m ON m.check_id=nc.id AND m.metric_code='weight_kg'
      WHERE nc.employee_id=$1 AND nc.status='final' AND nc.checked_at<$2
        AND nc.checked_at>=date_trunc('month',$2::date)-interval '5 months'
      ORDER BY nc.checked_at DESC LIMIT 6`, [check.rows[0].employee_id, check.rows[0].checked_at]);

    let calculation;
    try {
      calculation = calculateNutritionResults({ measurements: values, employee: employee.rows[0],
        checkedAt: check.rows[0].checked_at, history: history.rows, rule: rule.rows[0] });
    } catch (error) {
      await client.query('ROLLBACK');
      return res.status(error.message.includes('Konfigurasi') || error.message.includes('aturan') ? 409 : 400)
        .json({ message: error.message });
    }
    const riskResult = calculation.results.find((result) => result.metric_code === 'risk_score');
    if (riskResult?.calculation_status !== 'computed') {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'Risk score belum dapat dihitung dengan indikator yang tersedia; pemeriksaan tetap tersimpan sebagai draft.' });
    }

    for (const result of calculation.results) {
      await client.query(`INSERT INTO calculation_results(check_id,metric_code,value,category,calculation_status,formula_version,breakdown_json)
        VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`, [id, result.metric_code, result.value, result.category,
        result.calculation_status, result.formula_version, JSON.stringify(result.breakdown_json)]);
    }
    const finalized = await client.query(`UPDATE nutrition_checks SET status='final',rule_version_id=$2,finalized_at=now(),updated_at=now()
      WHERE id=$1 RETURNING id,employee_id,schedule_id,checked_at,status,rule_version_id,finalized_at`, [id, rule.rows[0].id]);
    let followUp = null;
    if (calculation.follow_up.required) {
      const created = await client.query(`INSERT INTO follow_ups(employee_id,check_id,assignee_id,priority,due_date)
        VALUES($1,$2,$3,$4,CURRENT_DATE+$5::int) RETURNING id,priority,due_date,status`,
      [check.rows[0].employee_id, id, req.user.id, calculation.follow_up.priority, calculation.follow_up.sla_days]);
      followUp = created.rows[0];
    }
    await writeAudit(client, req, 'finalize', 'nutrition_check', id,
      { status: 'draft', measurement_fields: measurements.rows.map((row) => row.metric_code) },
      { status: 'final', rule_version_id: rule.rows[0].id, result_metrics: calculation.results.map((row) => row.metric_code), follow_up_id: followUp?.id || null });
    await client.query('COMMIT');
    res.json({ item: finalized.rows[0], results: calculation.results, follow_up: followUp,
      summary: calculation.summary });
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') return res.status(409).json({ message: 'Pemeriksaan ini sudah memiliki snapshot kalkulasi.' });
    next(error);
  } finally { client.release(); }
}));

router.delete('/checks/:id', asyncHandler(async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: 'ID pemeriksaan tidak valid.' });
  const client = await req.app.locals.pool.connect();
  try {
    await client.query('BEGIN');
    const owned = await client.query("SELECT id,status FROM nutrition_checks WHERE id=$1 AND examiner_id=$2 FOR UPDATE", [id, req.user.id]);
    if (!owned.rowCount || owned.rows[0].status !== 'draft') {
      await client.query('ROLLBACK'); return res.status(409).json({ message: 'Draft tidak ditemukan atau sudah final sehingga tidak dapat dihapus.' });
    }
    const attachments = await client.query('SELECT id,storage_key,mime_type,size_bytes FROM attachments WHERE nutrition_check_id=$1', [id]);
    for (const attachment of attachments.rows) {
      await enqueueStorageDeletion(client, attachment.storage_key);
      await writeAudit(client, req, 'delete', 'attachment', attachment.id,
        { mime_type: attachment.mime_type, size_bytes: attachment.size_bytes }, { deleted_with_check: id });
    }
    await client.query('DELETE FROM attachments WHERE nutrition_check_id=$1', [id]);
    await client.query('DELETE FROM measurements WHERE check_id=$1', [id]);
    await client.query('DELETE FROM nutrition_checks WHERE id=$1', [id]);
    await writeAudit(client, req, 'delete', 'nutrition_check', id, { status: owned.rows[0].status }, { status: 'deleted' });
    await client.query('COMMIT');
    let pending = attachments.rowCount;
    try { await processPendingStorageDeletions(req.app.locals.pool, attachmentDir); }
    catch (error) { console.error('Pemrosesan antrean penghapusan lampiran gagal:', error.code || 'unknown'); }
    try { pending = await countPendingStorageDeletions(req.app.locals.pool, attachments.rows.map((row) => row.storage_key)); }
    catch (error) { console.error('Status antrean penghapusan lampiran tidak dapat dibaca:', error.code || 'unknown'); }
    res.json({ ok: true, file_deleted: pending === 0, cleanup_pending: pending > 0, pending_files: pending,
      warning: pending ? `${pending} berkas masuk antrean penghapusan ulang.` : null });
  } catch (error) { await client.query('ROLLBACK'); next(error); }
  finally { client.release(); }
}));

router.get('/follow-ups', asyncHandler(async (req, res, next) => {
  try {
    const statusFilter = req.query.status === 'resolved' ? 'completed' : req.query.status || null;
    const result = await req.app.locals.pool.query(`SELECT fu.id,fu.employee_id,e.employee_no,e.name AS employee_name,
      u.name AS unit_name,fu.check_id,fu.priority,fu.due_date,fu.status,fu.action_note,fu.created_at,
      GREATEST(CURRENT_DATE-fu.due_date,0)::int AS overdue_days,
      COALESCE(cr.value,0)::numeric AS risk_score,COALESCE(cr.breakdown_json,'{}'::jsonb) AS risk_breakdown,
      ar.calculation_status AS anomaly_status,ar.value AS anomaly_value,ar.category AS anomaly_category
      FROM follow_ups fu JOIN employees e ON e.id=fu.employee_id JOIN units u ON u.id=e.unit_id
      LEFT JOIN calculation_results cr ON cr.check_id=fu.check_id AND cr.metric_code='risk_score'
      LEFT JOIN calculation_results ar ON ar.check_id=fu.check_id AND ar.metric_code='anomaly'
      WHERE fu.assignee_id=$1 AND ($2::text IS NULL OR fu.status=$2) AND ($3::bigint IS NULL OR e.unit_id=$3)
      ORDER BY COALESCE(cr.value,0) DESC,
        GREATEST(CURRENT_DATE-fu.due_date,0) DESC,fu.created_at ASC LIMIT 500`, [req.user.id, statusFilter, req.query.unit_id || null]);
    res.json({ items: result.rows });
  } catch (error) { next(error); }
}));

router.patch('/follow-ups/:id', asyncHandler(async (req, res, next) => {
  const id = Number(req.params.id);
  const requestedStatus = String(req.body.status || '');
  const status = requestedStatus === 'resolved' ? 'completed' : requestedStatus;
  const note = String(req.body.action_note || '').trim().slice(0, 4000);
  if (!Number.isSafeInteger(id) || id < 1 || !allowedFollowupStatuses.has(status))
    return res.status(400).json({ message: 'Status tindak lanjut tidak valid.' });
  if (status === 'completed' && !note) return res.status(400).json({ message: 'Catatan tindakan wajib diisi sebelum kasus ditandai selesai.' });
  const client = await req.app.locals.pool.connect();
  try {
    await client.query('BEGIN');
    const before = await client.query('SELECT id,status,action_note FROM follow_ups WHERE id=$1 AND assignee_id=$2 FOR UPDATE', [id, req.user.id]);
    if (!before.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ message: 'Kasus tidak ditemukan pada antrean petugas ini.' }); }
    const updated = await client.query(`UPDATE follow_ups SET status=$2,action_note=$3,updated_at=now()
      WHERE id=$1 RETURNING id,status,action_note,due_date,priority`, [id, status, note || before.rows[0].action_note]);
    await client.query(`INSERT INTO follow_up_events(follow_up_id,actor_id,old_status,new_status,note)
      VALUES($1,$2,$3,$4,$5)`, [id, req.user.id, before.rows[0].status, status, note || null]);
    await writeAudit(client, req, 'update', 'follow_up', id,
      { status: before.rows[0].status, note_present: Boolean(before.rows[0].action_note) },
      { status: updated.rows[0].status, note_present: Boolean(updated.rows[0].action_note) });
    await client.query('COMMIT');
    res.json({ item: updated.rows[0] });
  } catch (error) { await client.query('ROLLBACK'); next(error); }
  finally { client.release(); }
}));

router.get('/follow-ups/:id/events', asyncHandler(async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: 'ID kasus tidak valid.' });
  try {
    const owned = await req.app.locals.pool.query('SELECT id FROM follow_ups WHERE id=$1 AND assignee_id=$2', [id, req.user.id]);
    if (!owned.rowCount) return res.status(404).json({ message: 'Kasus tidak ditemukan.' });
    const result = await req.app.locals.pool.query(`SELECT fe.id,fe.old_status,fe.new_status,fe.note,fe.occurred_at,
      COALESCE(e.name,u.display_name) AS actor_name FROM follow_up_events fe JOIN users u ON u.id=fe.actor_id
      LEFT JOIN employees e ON e.id=u.employee_id WHERE fe.follow_up_id=$1 ORDER BY fe.occurred_at DESC`, [id]);
    res.json({ items: result.rows });
  } catch (error) { next(error); }
}));

export default router;

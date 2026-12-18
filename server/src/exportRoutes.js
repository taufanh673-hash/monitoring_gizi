import { Router } from 'express';
import asyncHandler from './asyncHandler.js';
import { protectAggregate } from './privacy.js';
import { sendReport, makeCsv } from './reportExports.js';

const router = Router();
const maxRows = 5000;
const isDate = (value) => {
  const text = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const parsed = new Date(`${text}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text;
};
const dayAfter = (value) => new Date(Date.parse(`${value}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
const periodRange = (period) => {
  const text = String(period || '');
  const match = /^(\d{4})(?:-(\d{2}))?$/.exec(text);
  if (!match || (match[2] && (+match[2] < 1 || +match[2] > 12))) return null;
  const start = match[2] ? `${match[1]}-${match[2]}-01` : `${match[1]}-01-01`;
  const end = new Date(`${start}T00:00:00Z`);
  if (match[2]) end.setUTCMonth(end.getUTCMonth() + 1); else end.setUTCFullYear(end.getUTCFullYear() + 1);
  return [start, end.toISOString().slice(0, 10)];
};
const role = (req, name) => req.user.roles.includes(name);
const forbidden = (res) => res.status(403).json({ message: 'Laporan ini tidak tersedia untuk role Anda.' });
const bounded = (rows) => rows.slice(0, maxRows);
async function record(req, report, format, filters, rowCount) {
  await req.app.locals.audit(req, 'export', 'report', report, null, {
    format, filters, row_count: rowCount, exported_at: new Date().toISOString(),
  });
}
async function queryTrend(db, { employeeId, examinerId, from, to, grain, riskCategory = null }) {
  const bucket = grain === 'year' ? "date_trunc('year',pc.checked_at)::date" : "date_trunc('month',pc.checked_at)::date";
  const result = await db.query(`WITH per_check AS (
    SELECT nc.id,nc.checked_at,MAX(m.value) FILTER(WHERE m.metric_code='weight_kg') weight_kg,
      MAX(m.value) FILTER(WHERE m.metric_code='waist_cm') waist_cm,
      MAX(cr.value) FILTER(WHERE cr.metric_code='bmi') bmi,
      MAX(cr.value) FILTER(WHERE cr.metric_code='waist_height_ratio') waist_height_ratio,
      MAX(cr.value) FILTER(WHERE cr.metric_code='risk_score') risk_score,
      MAX(cr.value) FILTER(WHERE cr.metric_code='tdee') tdee,
      MAX(NULLIF(cr.breakdown_json->>'moving_average_3_month','')::numeric) FILTER(WHERE cr.metric_code='trend') moving_average_3_month,
      MAX(NULLIF(cr.breakdown_json->>'slope_kg_per_month','')::numeric) FILTER(WHERE cr.metric_code='trend') slope_kg_per_month,
      MAX(cr.value) FILTER(WHERE cr.metric_code='anomaly') anomaly_flag
    FROM nutrition_checks nc LEFT JOIN measurements m ON m.check_id=nc.id LEFT JOIN calculation_results cr ON cr.check_id=nc.id
    WHERE nc.employee_id=$1 AND nc.status='final' AND nc.checked_at >= $2::date AND nc.checked_at < $3::date
      AND ($4::bigint IS NULL OR nc.examiner_id=$4)
      AND ($5::text IS NULL OR EXISTS(SELECT 1 FROM calculation_results rc WHERE rc.check_id=nc.id AND rc.metric_code='risk_score' AND rc.category=$5))
    GROUP BY nc.id
  ), grouped AS (
    SELECT ${bucket} period,COUNT(*)::int checks,AVG(weight_kg)::numeric(12,2) weight_kg,
      AVG(bmi)::numeric(12,2) bmi,AVG(waist_cm)::numeric(12,2) waist_cm,
      AVG(waist_height_ratio)::numeric(12,4) waist_height_ratio,AVG(risk_score)::numeric(12,2) risk_score,
      AVG(tdee)::numeric(12,2) tdee,AVG(moving_average_3_month)::numeric(12,2) moving_average_3_month,
      AVG(slope_kg_per_month)::numeric(12,4) slope_kg_per_month,COUNT(*) FILTER(WHERE anomaly_flag>0)::int anomaly_flags
    FROM per_check pc GROUP BY 1
  ), with_range AS (
    SELECT *,FIRST_VALUE(weight_kg) OVER(ORDER BY period) first_weight_kg,
      LAST_VALUE(weight_kg) OVER(ORDER BY period ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) last_weight_kg
    FROM grouped
  ) SELECT *, (last_weight_kg-first_weight_kg)::numeric(12,2) weight_change,
      CASE WHEN first_weight_kg IS NULL OR first_weight_kg=0 OR last_weight_kg IS NULL THEN NULL
        ELSE ROUND(((last_weight_kg-first_weight_kg)/first_weight_kg*100)::numeric,2) END weight_change_percent
    FROM with_range ORDER BY period LIMIT 1000`, [employeeId, from, to, examinerId, riskCategory]);
  return result.rows;
}
router.post('/export', asyncHandler(async (req, res) => {
  const report = String(req.body.report || ''), format = String(req.body.format || 'csv').toLowerCase();
  const f = req.body.filters && typeof req.body.filters === 'object' && !Array.isArray(req.body.filters) ? req.body.filters : {};
  if (!['csv', 'pdf', 'zip'].includes(format)) return res.status(400).json({ message: 'Format harus CSV, PDF, atau ZIP.' });
  const db = req.app.locals.pool;
  let result, title, headers, rows, filename, subtitle = 'Data diambil dari PostgreSQL dan difilter sesuai hak akses akun.', chart, charts, files, pdfHeaders, pdfRows, employeeProfile, employeeHistory;
  let reportBio = { name: req.user.name, username: req.user.username,
    role: req.user.roles.map(role => ({ admin: 'Admin', petugas_gizi: 'Petugas Gizi', karyawan: 'Karyawan' })[role] || role).join(', ') };

  if (report === 'master_employees' || report === 'master_units') {
    if (!role(req, 'admin')) return forbidden(res);
    const query = String(f.query || '').trim().slice(0, 100), status = ['active', 'inactive'].includes(f.status) ? f.status : null;
    if (report === 'master_employees') {
      result = await db.query(`SELECT e.employee_no,e.name,e.sex,e.birth_date,u.name unit_name,j.name job_title,e.join_date,e.status
        FROM employees e JOIN units u ON u.id=e.unit_id LEFT JOIN job_titles j ON j.id=e.job_title_id
        WHERE e.deleted_at IS NULL AND ($1::text='' OR e.name ILIKE '%'||$1||'%' OR e.employee_no ILIKE '%'||$1||'%')
          AND ($2::text IS NULL OR e.status=$2) ORDER BY e.name LIMIT $3`, [query, status, maxRows]);
      title = 'Daftar Karyawan'; headers = ['Nomor Karyawan','Nama','Jenis Kelamin','Tanggal Lahir','Unit Kerja','Jabatan','Tanggal Bergabung','Status']; filename = 'daftar-karyawan';
    } else {
      result = await db.query(`SELECT u.code kode,u.name nama,p.name unit_induk,u.status FROM units u LEFT JOIN units p ON p.id=u.parent_id
        WHERE u.deleted_at IS NULL AND ($1::text='' OR u.name ILIKE '%'||$1||'%' OR u.code ILIKE '%'||$1||'%') AND ($2::text IS NULL OR u.status=$2)
        ORDER BY u.name LIMIT $3`, [query, status, maxRows]);
      title = 'Daftar Unit Kerja'; headers = ['Kode','Unit Kerja','Unit Induk','Status']; filename = 'daftar-unit-kerja';
    }
    rows = result.rows.map((row) => Object.values(row));
  } else if (report === 'audit_log') {
    if (!role(req, 'admin')) return forbidden(res);
    const query = String(f.query || '').trim().slice(0, 100), action = String(f.action || '').trim().slice(0, 80);
    result = await db.query(`SELECT al.created_at waktu,COALESCE(u.username,'sistem') aktor,al.action aksi,al.entity_type entitas,al.entity_id id_entitas,al.ip alamat_ip
      FROM audit_logs al LEFT JOIN users u ON u.id=al.actor_id
      WHERE ($1::text='' OR al.action ILIKE '%'||$1||'%' OR al.entity_type ILIKE '%'||$1||'%' OR al.entity_id ILIKE '%'||$1||'%')
      AND ($2::text='' OR al.action=$2) ORDER BY al.created_at DESC LIMIT $3`, [query, action, maxRows]);
    title = 'Log Audit Sistem'; headers = ['Waktu','Aktor','Aksi','Jenis Entitas','ID Entitas','Alamat IP']; rows = result.rows.map((row) => Object.values(row)); filename = 'log-audit';
    subtitle = 'Metadata aktivitas saja; payload sebelum/sesudah dan data kesehatan tidak disertakan.';
  } else if (report === 'dashboard_aggregate' || report === 'nutrition_aggregate') {
    const isAdmin = report === 'dashboard_aggregate' && role(req, 'admin');
    if (!isAdmin && !(report === 'nutrition_aggregate' && role(req, 'petugas_gizi'))) return forbidden(res);
    const range = periodRange(f.period || new Date().toISOString().slice(0, 7));
    if (!range) return res.status(400).json({ message: 'Periode harus berupa tahun atau YYYY-MM.' });
    const unitId = f.unit_id ? Number(f.unit_id) : null;
    if (unitId != null && (!Number.isSafeInteger(unitId) || unitId < 1)) return res.status(400).json({ message: 'Unit kerja tidak valid.' });
    const bmiCategory = typeof f.bmi_category === 'string' && f.bmi_category.trim() ? f.bmi_category.trim().slice(0, 60) : null;
    result = await db.query(`WITH per_check AS (
      SELECT nc.id,nc.employee_id,e.unit_id,MAX(cr.value) FILTER(WHERE cr.metric_code='bmi') bmi,
        MAX(cr.category) FILTER(WHERE cr.metric_code='bmi') bmi_category,
        MAX(cr.value) FILTER(WHERE cr.metric_code='risk_score') risk_score,
        MAX(cr.category) FILTER(WHERE cr.metric_code='risk_score') risk_category
      FROM nutrition_checks nc JOIN employees e ON e.id=nc.employee_id LEFT JOIN calculation_results cr ON cr.check_id=nc.id
      WHERE nc.status='final' AND nc.checked_at >= $1::date AND nc.checked_at < $2::date AND ($3::bigint IS NULL OR e.unit_id=$3)
        AND ($4::text IS NULL OR EXISTS(SELECT 1 FROM calculation_results bc WHERE bc.check_id=nc.id AND bc.metric_code='bmi' AND bc.category=$4))
      GROUP BY nc.id,e.unit_id
    ) SELECT u.name unit,COUNT(DISTINCT p.employee_id)::int screened,ROUND(AVG(p.bmi),2) average_bmi,
      ROUND(AVG(p.risk_score),2) average_risk_score,COUNT(*) FILTER(WHERE lower(COALESCE(p.risk_category,''))~'(high|tinggi|urgent)')::int high_risk,
      COUNT(*)::int final_checks
      FROM units u LEFT JOIN per_check p ON p.unit_id=u.id WHERE u.status='active' AND ($3::bigint IS NULL OR u.id=$3)
      GROUP BY u.id,u.name ORDER BY u.name LIMIT $5`, [range[0], range[1], unitId, bmiCategory, maxRows]);
    rows = result.rows.flatMap((row) => {
      const safe = protectAggregate(row, row.screened);
      return [[row.unit, safe.suppressed ? '<5 (disamarkan)' : safe.screened,
        safe.suppressed ? 'Disamarkan' : safe.average_bmi ?? '', safe.suppressed ? 'Disamarkan' : safe.average_risk_score ?? '',
        safe.suppressed || safe.high_risk == null ? 'Disamarkan' : safe.high_risk, safe.suppressed ? 'Disamarkan' : safe.final_checks]];
    });
    title = isAdmin ? 'Dashboard Agregat Gizi' : 'Ringkasan Agregat Pemantauan Gizi'; headers = ['Unit Kerja','Karyawan Diperiksa','Rata-rata BMI','Rata-rata Risiko','Risiko Tinggi','Jumlah Pemeriksaan'];
    filename = `agregat-gizi-${f.period || range[0]}`; subtitle = `Periode ${range[0]} sampai sebelum ${range[1]}. Kelompok di bawah 5 orang disamarkan.`;
  } else if (report === 'follow_up_queue') {
    if (!role(req, 'petugas_gizi')) return forbidden(res);
    const status = ['open','assigned','in_progress','completed','cancelled'].includes(f.status) ? f.status : null;
    const unitId = f.unit_id ? Number(f.unit_id) : null;
    if (unitId != null && (!Number.isSafeInteger(unitId) || unitId < 1)) return res.status(400).json({ message: 'Unit kerja tidak valid.' });
    const priority = ['low','medium','high','urgent'].includes(f.priority) ? f.priority : null;
    result = await db.query(`SELECT fu.id,e.employee_no,e.name karyawan,u.name unit_kerja,fu.priority prioritas,fu.due_date tenggat,fu.status,fu.action_note catatan,
      GREATEST(CURRENT_DATE-fu.due_date,0)::int hari_terlambat
      FROM follow_ups fu JOIN employees e ON e.id=fu.employee_id JOIN units u ON u.id=e.unit_id
      WHERE fu.assignee_id=$1 AND ($2::text IS NULL OR fu.status=$2) AND ($3::bigint IS NULL OR e.unit_id=$3)
        AND ($4::text IS NULL OR fu.priority=$4) ORDER BY fu.due_date LIMIT $5`, [req.user.id, status, unitId, priority, maxRows]);
    rows = result.rows.map((row) => Object.values(row)); title = 'Antrean Tindak Lanjut'; headers = ['ID','Nomor Karyawan','Nama','Unit Kerja','Prioritas','Tenggat','Status','Catatan Tindakan','Hari Terlambat']; filename = 'antrean-tindak-lanjut';
    subtitle = 'Hanya tindak lanjut yang ditugaskan kepada Petugas Gizi yang sedang masuk.';
  } else if (report === 'employee_trend_monthly' || report === 'employee_trend_yearly') {
    const petugas = role(req, 'petugas_gizi'), employee = role(req, 'karyawan');
    if (!petugas && !employee) return forbidden(res);
    const employeeId = employee ? Number(req.user.employee_id) : Number(f.employee_id);
    if (!Number.isSafeInteger(employeeId) || employeeId < 1) return res.status(400).json({ message: 'Pilih karyawan yang valid.' });
    const owned = petugas ? await db.query('SELECT 1 FROM nutrition_checks WHERE employee_id=$1 AND examiner_id=$2 LIMIT 1', [employeeId, req.user.id]) : { rowCount: 1 };
    if (!owned.rowCount) return res.status(404).json({ message: 'Riwayat ini tidak ditemukan pada pemeriksaan milik Anda.' });
    const grain = report === 'employee_trend_yearly' ? 'year' : 'month';
    let from, to;
    if (grain === 'month') {
      const year = String(f.year || new Date().getUTCFullYear());
      if (!/^\d{4}$/.test(year) || Number(year) < 1900 || Number(year) > 2100) return res.status(400).json({ message: 'Tahun laporan tidak valid.' });
      from = `${year}-01-01`; to = `${Number(year) + 1}-01-01`;
    } else {
      const fromYear = Number(f.from_year || (new Date().getUTCFullYear() - 4)), toYear = Number(f.to_year || new Date().getUTCFullYear());
      if (!Number.isInteger(fromYear) || !Number.isInteger(toYear) || fromYear < 1900 || toYear > 2100 || fromYear > toYear || toYear - fromYear > 30)
        return res.status(400).json({ message: 'Rentang tahun harus valid dan maksimal 31 tahun.' });
      from = `${fromYear}-01-01`; to = `${toYear + 1}-01-01`;
    }
    const data = await queryTrend(db, { employeeId, examinerId: petugas ? req.user.id : null, from, to, grain });
    const profileResult = await db.query(`SELECT e.employee_no,e.name,e.sex,e.birth_date,e.status,j.name job_title,u.name unit_name
      FROM employees e JOIN units u ON u.id=e.unit_id LEFT JOIN job_titles j ON j.id=e.job_title_id WHERE e.id=$1`, [employeeId]);
    const profile = profileResult.rows[0] || {};
    if (profile.employee_no) reportBio = profile;
    headers = ['Periode','Jumlah Pemeriksaan','Berat Rata-rata (kg)','BMI Rata-rata','Lingkar Pinggang Rata-rata (cm)','Rasio Pinggang/Tinggi Rata-rata','Skor Risiko Rata-rata','TDEE Rata-rata (kkal)','Moving Average Berat 3 Bulan','Slope Tren (kg/bulan)','Jumlah Anomali','Berat Awal Periode','Berat Akhir Periode','Perubahan Berat','Perubahan Berat (%)'];
    rows = data.map((row) => Object.values(row)); title = grain === 'month' ? 'Tren Gizi Bulanan' : 'Tren Gizi Tahunan';
    filename = `NutriCare_Tren_${grain === 'month' ? 'Bulanan' : 'Tahunan'}_${profile.employee_no || employeeId}`;
    subtitle = `${profile.name || ''} | ${profile.employee_no || ''} | ${profile.unit_name || ''}. Nilai merupakan rata-rata hasil tersimpan; nilai kosong tidak diubah menjadi nol.`;
    charts = ['weight_kg','bmi','waist_cm','waist_height_ratio','risk_score','tdee'].map((metric) => ({
      label: ({ weight_kg: 'Berat badan (kg)', bmi: 'BMI', waist_cm: 'Lingkar pinggang (cm)', waist_height_ratio: 'Rasio pinggang/tinggi', risk_score: 'Risk score', tdee: 'Kebutuhan energi TDEE (kkal)' })[metric],
      points: data.map((row) => ({ label: String(row.period).slice(0, 7), value: row[metric] == null ? NaN : Number(row[metric]) })),
    }));
  } else if (report === 'employee_history' || report === 'employee_full') {
    const petugas = role(req, 'petugas_gizi'), karyawan = role(req, 'karyawan');
    if (!petugas && !karyawan) return forbidden(res);
    const employeeId = karyawan ? Number(req.user.employee_id) : Number(f.employee_id);
    if (!Number.isSafeInteger(employeeId) || employeeId < 1) return res.status(400).json({ message: 'Pilih karyawan yang valid.' });
    const examinerId = petugas ? req.user.id : null;
    const from = f.from ? (isDate(f.from) ? f.from : null) : null, to = f.to ? (isDate(f.to) ? f.to : null) : null;
    const checkStatus = f.status ? String(f.status) : null, riskCategory = f.risk_category ? String(f.risk_category).trim().slice(0, 60) : null;
    if ((f.from && !from) || (f.to && !to) || (from && to && from > to)) return res.status(400).json({ message: 'Rentang tanggal tidak valid.' });
    if (checkStatus && !['draft','final'].includes(checkStatus)) return res.status(400).json({ message: 'Status pemeriksaan tidak valid.' });
    result = await db.query(`SELECT e.id,e.employee_no,e.name,e.sex,e.birth_date,e.status,e.join_date,u.name unit_name,j.name job_title
      FROM employees e JOIN units u ON u.id=e.unit_id LEFT JOIN job_titles j ON j.id=e.job_title_id
      WHERE e.id=$1 AND e.deleted_at IS NULL AND ($2::bigint IS NULL OR EXISTS(SELECT 1 FROM nutrition_checks own WHERE own.employee_id=e.id AND own.examiner_id=$2))`, [employeeId, examinerId]);
    if (!result.rowCount) return res.status(404).json({ message: 'Riwayat ini tidak ditemukan pada pemeriksaan milik Anda.' });
    const employee = result.rows[0];
    employeeProfile = employee;
    const history = await db.query(`SELECT nc.id,nc.checked_at,nc.status,nc.notes,es.period,
      EXTRACT(YEAR FROM age(nc.checked_at::date,e.birth_date))::int age_at_exam,COALESCE(eu.name,examiner.display_name) examiner_name,
      rv.code rule_code,rv.version,follow_up.priority follow_up_priority,follow_up.due_date follow_up_due_date,
      follow_up.status follow_up_status,follow_up.action_note follow_up_note,
      COALESCE(jsonb_object_agg(m.metric_code,jsonb_build_object('value',m.value,'unit',m.unit)) FILTER(WHERE m.id IS NOT NULL),'{}'::jsonb) measurements,
      COALESCE(jsonb_object_agg(cr.metric_code,jsonb_build_object('value',cr.value,'category',cr.category,'status',cr.calculation_status,'formula_version',cr.formula_version,'breakdown',cr.breakdown_json)) FILTER(WHERE cr.id IS NOT NULL),'{}'::jsonb) calculations
      FROM nutrition_checks nc JOIN employees e ON e.id=nc.employee_id JOIN exam_schedules es ON es.id=nc.schedule_id
      LEFT JOIN users examiner ON examiner.id=nc.examiner_id LEFT JOIN employees eu ON eu.id=examiner.employee_id
      LEFT JOIN rule_versions rv ON rv.id=nc.rule_version_id LEFT JOIN measurements m ON m.check_id=nc.id
      LEFT JOIN calculation_results cr ON cr.check_id=nc.id
      LEFT JOIN LATERAL (SELECT fu.priority,fu.due_date,fu.status,fu.action_note FROM follow_ups fu
        WHERE fu.check_id=nc.id AND ($7::bigint IS NULL OR fu.assignee_id=$7) LIMIT 1) follow_up ON true
      WHERE nc.employee_id=$1 AND ($2::bigint IS NULL OR nc.examiner_id=$2)
        AND ($2::bigint IS NOT NULL OR nc.status='final') AND ($3::date IS NULL OR nc.checked_at::date >= $3)
        AND ($4::date IS NULL OR nc.checked_at::date <= $4) AND ($5::text IS NULL OR nc.status=$5)
        AND ($6::text IS NULL OR EXISTS(SELECT 1 FROM calculation_results rc WHERE rc.check_id=nc.id AND rc.metric_code='risk_score' AND rc.category=$6))
      GROUP BY nc.id,rv.code,rv.version,es.period,e.birth_date,eu.name,examiner.display_name,follow_up.priority,follow_up.due_date,follow_up.status,follow_up.action_note
      ORDER BY nc.checked_at DESC LIMIT 200`, [employeeId, examinerId, from, to, checkStatus, riskCategory, petugas ? req.user.id : null]);
    employeeHistory = history.rows;
    const historyRows = history.rows.map((row) => [employee.employee_no,employee.name,employee.sex,employee.birth_date,row.age_at_exam,employee.unit_name,employee.job_title,employee.status,employee.join_date,
      row.checked_at,row.period,row.examiner_name,row.status,
      row.measurements?.height_cm?.value ?? '',row.measurements?.weight_kg?.value ?? '',row.measurements?.waist_cm?.value ?? '',
      row.measurements?.activity_factor?.value ?? '',row.calculations?.bmi?.value ?? '',row.calculations?.bmi?.category ?? '',row.calculations?.bmr?.value ?? '',row.calculations?.tdee?.value ?? '',
      row.calculations?.waist_height_ratio?.value ?? '',row.calculations?.weight_change?.value ?? '',row.calculations?.risk_score?.value ?? '',row.calculations?.risk_score?.category ?? '',
      row.calculations?.trend?.breakdown?.slope_kg_per_month ?? '',row.calculations?.trend?.breakdown?.moving_average_3_month ?? '',row.calculations?.anomaly?.category ?? '',
      row.follow_up_priority ?? '',row.follow_up_due_date ?? '',row.follow_up_status ?? '',row.follow_up_note ?? '',
      `${row.rule_code || ''}${row.version ? ` v${row.version}` : ''}`,row.notes]);
    title = `Riwayat Pemeriksaan ${employee.name}`; headers = ['Nomor Induk','Nama','Jenis Kelamin','Tanggal Lahir','Usia saat Pemeriksaan','Unit Kerja','Jabatan','Status Karyawan','Tanggal Bergabung','Tanggal Pemeriksaan','Periode','Petugas Pemeriksa','Status Pemeriksaan','Tinggi (cm)','Berat (kg)','Lingkar Pinggang (cm)','Tingkat Aktivitas','BMI','Klasifikasi BMI','BMR','TDEE','Rasio Pinggang/Tinggi','Perubahan Berat','Risk Score','Kategori Risiko','Slope Tren (kg/bulan)','Moving Average Berat 3 Bulan','Flag Anomali','Prioritas Tindak Lanjut','Tenggat Tindak Lanjut','Status Tindak Lanjut','Catatan Tindak Lanjut','Versi Aturan','Catatan Pemeriksaan']; rows = historyRows;
    pdfHeaders = ['Tanggal','Periode','Tinggi','Berat','BMI','Kategori BMI','Risk Score','Kategori Risiko','TDEE','Status','Tindak Lanjut','Catatan'];
    pdfRows = history.rows.map((row) => [row.checked_at,row.period,row.measurements?.height_cm?.value ?? '',row.measurements?.weight_kg?.value ?? '',row.calculations?.bmi?.value ?? '',row.calculations?.bmi?.category ?? '',row.calculations?.risk_score?.value ?? '',row.calculations?.risk_score?.category ?? '',row.calculations?.tdee?.value ?? '',row.status,row.follow_up_status ?? '',row.notes]);
    filename = `${report === 'employee_full' ? 'NutriCare_Laporan_Lengkap' : 'riwayat'}_${employee.employee_no}`;
    subtitle = `${employee.name} | ${employee.employee_no} | ${employee.unit_name}. ${petugas ? 'Riwayat dibatasi pada pemeriksaan oleh akun ini.' : 'Riwayat final milik akun karyawan yang masuk.'}`;
    const chronological = [...history.rows].reverse();
    charts = ['weight_kg','bmi','waist_cm','waist_height_ratio','risk_score','tdee'].map((metric) => ({
      label: ({ weight_kg: 'Berat badan (kg)', bmi: 'BMI', waist_cm: 'Lingkar pinggang (cm)', waist_height_ratio: 'Rasio pinggang/tinggi', risk_score: 'Risk score', tdee: 'Kebutuhan energi TDEE (kkal)' })[metric],
      points: chronological.map((item) => ({ label: String(item.checked_at).slice(0, 10), value: (item.calculations?.[metric]?.value ?? item.measurements?.[metric]?.value) == null ? NaN : Number(item.calculations?.[metric]?.value ?? item.measurements?.[metric]?.value) })),
    }));
    if (format === 'zip') {
      const checks = await db.query(`SELECT nc.id,nc.checked_at,nc.status,es.period,COALESCE(eu.name,examiner.display_name) examiner_name,
        EXTRACT(YEAR FROM age(nc.checked_at::date,e.birth_date))::int age_at_exam,rv.code rule_code,rv.version,nc.notes
        FROM nutrition_checks nc JOIN employees e ON e.id=nc.employee_id JOIN exam_schedules es ON es.id=nc.schedule_id
        LEFT JOIN users examiner ON examiner.id=nc.examiner_id LEFT JOIN employees eu ON eu.id=examiner.employee_id
        LEFT JOIN rule_versions rv ON rv.id=nc.rule_version_id WHERE nc.employee_id=$1 AND ($2::bigint IS NULL OR nc.examiner_id=$2)
          AND ($2::bigint IS NOT NULL OR nc.status='final') AND ($3::date IS NULL OR nc.checked_at::date >= $3) AND ($4::date IS NULL OR nc.checked_at::date <= $4)
          AND ($5::text IS NULL OR nc.status=$5) AND ($6::text IS NULL OR EXISTS(SELECT 1 FROM calculation_results rc WHERE rc.check_id=nc.id AND rc.metric_code='risk_score' AND rc.category=$6))
        ORDER BY nc.checked_at DESC LIMIT $7`, [employeeId, examinerId, from, to, checkStatus, riskCategory, maxRows]);
      const measurements = await db.query(`SELECT nc.checked_at,m.metric_code,m.value,m.unit FROM nutrition_checks nc JOIN measurements m ON m.check_id=nc.id
        WHERE nc.employee_id=$1 AND ($2::bigint IS NULL OR nc.examiner_id=$2) AND ($2::bigint IS NOT NULL OR nc.status='final')
          AND ($3::date IS NULL OR nc.checked_at::date >= $3) AND ($4::date IS NULL OR nc.checked_at::date <= $4) AND ($5::text IS NULL OR nc.status=$5)
          AND ($6::text IS NULL OR EXISTS(SELECT 1 FROM calculation_results rc WHERE rc.check_id=nc.id AND rc.metric_code='risk_score' AND rc.category=$6))
        ORDER BY nc.checked_at DESC LIMIT $7`, [employeeId, examinerId, from, to, checkStatus, riskCategory, maxRows]);
      const calculations = await db.query(`SELECT nc.checked_at,cr.metric_code,cr.value,cr.category,cr.calculation_status,cr.formula_version,cr.breakdown_json
        FROM nutrition_checks nc JOIN calculation_results cr ON cr.check_id=nc.id WHERE nc.employee_id=$1 AND ($2::bigint IS NULL OR nc.examiner_id=$2)
          AND ($2::bigint IS NOT NULL OR nc.status='final') AND ($3::date IS NULL OR nc.checked_at::date >= $3) AND ($4::date IS NULL OR nc.checked_at::date <= $4)
          AND ($5::text IS NULL OR nc.status=$5) AND ($6::text IS NULL OR EXISTS(SELECT 1 FROM calculation_results rc WHERE rc.check_id=nc.id AND rc.metric_code='risk_score' AND rc.category=$6))
        ORDER BY nc.checked_at DESC LIMIT $7`, [employeeId, examinerId, from, to, checkStatus, riskCategory, maxRows]);
      const trendFrom = from || '1900-01-01', trendTo = to ? dayAfter(to) : '2101-01-01';
      const allMonths = await queryTrend(db, { employeeId, examinerId, from: trendFrom, to: trendTo, grain: 'month', riskCategory });
      const allYears = await queryTrend(db, { employeeId, examinerId, from: trendFrom, to: trendTo, grain: 'year', riskCategory });
      let followUps = { rows: [] };
      if (petugas) followUps = await db.query(`SELECT fu.created_at,fu.priority,fu.due_date,fu.status,fu.action_note FROM follow_ups fu
        JOIN nutrition_checks nc ON nc.id=fu.check_id WHERE fu.employee_id=$1 AND fu.assignee_id=$2 AND nc.examiner_id=$2 ORDER BY fu.created_at DESC LIMIT $3`, [employeeId,req.user.id,maxRows]);
      files = {
        'identitas_karyawan.csv': makeCsv(['Nomor Induk','Nama Lengkap','Jenis Kelamin','Tanggal Lahir','Unit Kerja','Jabatan','Status','Tanggal Bergabung'], [[employee.employee_no,employee.name,employee.sex,employee.birth_date,employee.unit_name,employee.job_title,employee.status,employee.join_date]]),
        'pemeriksaan_karyawan.csv': makeCsv(['ID','Tanggal Pemeriksaan','Periode','Usia saat Pemeriksaan','Petugas Pemeriksa','Status','Kode Aturan','Versi Aturan','Catatan'], checks.rows.map((r) => Object.values(r))),
        'pengukuran.csv': makeCsv(['Tanggal','Jenis','Nilai','Satuan'], measurements.rows.map((r) => Object.values(r))),
        'hasil_kalkulasi.csv': makeCsv(['Tanggal','Jenis Hasil','Nilai','Kategori','Status','Versi Rumus'], calculations.rows.map((r) => Object.values(r))),
        'tren_bulanan.csv': makeCsv(['Periode','Jumlah Pemeriksaan','Berat Rata-rata (kg)','BMI Rata-rata','Lingkar Pinggang Rata-rata (cm)','Rasio Pinggang/Tinggi Rata-rata','Skor Risiko Rata-rata','TDEE Rata-rata (kkal)','Moving Average Berat 3 Bulan','Slope Tren (kg/bulan)','Jumlah Anomali','Berat Awal Periode','Berat Akhir Periode','Perubahan Berat','Perubahan Berat (%)'], allMonths.map((r) => Object.values(r))),
        'tren_tahunan.csv': makeCsv(['Tahun','Jumlah Pemeriksaan','Berat Rata-rata (kg)','BMI Rata-rata','Lingkar Pinggang Rata-rata (cm)','Rasio Pinggang/Tinggi Rata-rata','Skor Risiko Rata-rata','TDEE Rata-rata (kkal)','Moving Average Berat 3 Bulan','Slope Tren (kg/bulan)','Jumlah Anomali','Berat Awal Periode','Berat Akhir Periode','Perubahan Berat','Perubahan Berat (%)'], allYears.map((r) => Object.values(r))),
        ...(petugas ? { 'tindak_lanjut.csv': makeCsv(['Dibuat','Prioritas','Tenggat','Status','Catatan Tindakan'], followUps.rows.map((r) => Object.values(r))) } : {}),
      };
      if (Array.isArray(f.sections)) {
        const allowedFiles = new Set(f.sections.flatMap((section) => ({
          identity: ['identitas_karyawan.csv'], history: ['pemeriksaan_karyawan.csv'], measurements: ['pengukuran.csv'],
          calculations: ['hasil_kalkulasi.csv'], analysis: ['hasil_kalkulasi.csv'], monthly_trend: ['tren_bulanan.csv'],
          yearly_trend: ['tren_tahunan.csv'], followups: ['tindak_lanjut.csv'], recommendations: ['tindak_lanjut.csv'],
        })[section] || []));
        files = Object.fromEntries(Object.entries(files).filter(([name]) => allowedFiles.has(name)));
        if (!Object.keys(files).length) return res.status(400).json({ message: 'Pilih setidaknya satu bagian laporan yang valid.' });
      }
    }
  } else if (report === 'nutrition_checks') {
    if (!role(req, 'petugas_gizi')) return forbidden(res);
    const unitId = f.unit_id ? Number(f.unit_id) : null;
    const employeeId = f.employee_id ? Number(f.employee_id) : null;
    if ((unitId != null && (!Number.isSafeInteger(unitId) || unitId < 1)) || (employeeId != null && (!Number.isSafeInteger(employeeId) || employeeId < 1))) return res.status(400).json({ message: 'Filter karyawan atau unit tidak valid.' });
    const from = f.from && isDate(f.from) ? f.from : null, to = f.to && isDate(f.to) ? f.to : null;
    if ((f.from && !from) || (f.to && !to) || (from && to && from > to)) return res.status(400).json({ message: 'Rentang tanggal tidak valid.' });
    const status = ['draft','final'].includes(f.status) ? f.status : 'final';
    const riskCategory = f.risk_category ? String(f.risk_category).trim().slice(0, 60) : null;
    result = await db.query(`SELECT nc.checked_at,es.period,e.employee_no,e.name employee_name,e.sex,e.birth_date,
      EXTRACT(YEAR FROM age(nc.checked_at::date,e.birth_date))::int age_at_exam,u.name unit_name,j.name job_title,
      COALESCE(eu.name,examiner.display_name) examiner_name,
      MAX(m.value) FILTER(WHERE m.metric_code='height_cm') height_cm,MAX(m.value) FILTER(WHERE m.metric_code='weight_kg') weight_kg,
      MAX(m.value) FILTER(WHERE m.metric_code='waist_cm') waist_cm,MAX(m.value) FILTER(WHERE m.metric_code='activity_factor') activity_factor,
      MAX(cr.value) FILTER(WHERE cr.metric_code='bmi') bmi,MAX(cr.category) FILTER(WHERE cr.metric_code='bmi') bmi_category,
      MAX(cr.value) FILTER(WHERE cr.metric_code='bmr') bmr,MAX(cr.value) FILTER(WHERE cr.metric_code='tdee') tdee,
      MAX(cr.value) FILTER(WHERE cr.metric_code='waist_height_ratio') waist_height_ratio,
      MAX(cr.value) FILTER(WHERE cr.metric_code='weight_change') weight_change,
      MAX(cr.value) FILTER(WHERE cr.metric_code='risk_score') risk_score,MAX(cr.category) FILTER(WHERE cr.metric_code='risk_score') risk_category,
      nc.status,nc.notes,fu.priority follow_up_priority,fu.due_date follow_up_due_date,fu.status follow_up_status
      FROM nutrition_checks nc JOIN employees e ON e.id=nc.employee_id JOIN exam_schedules es ON es.id=nc.schedule_id
      JOIN units u ON u.id=e.unit_id LEFT JOIN job_titles j ON j.id=e.job_title_id
      LEFT JOIN users examiner ON examiner.id=nc.examiner_id LEFT JOIN employees eu ON eu.id=examiner.employee_id
      LEFT JOIN measurements m ON m.check_id=nc.id LEFT JOIN calculation_results cr ON cr.check_id=nc.id LEFT JOIN follow_ups fu ON fu.check_id=nc.id
      WHERE nc.examiner_id=$1 AND nc.status=$6 AND ($2::bigint IS NULL OR e.unit_id=$2) AND ($3::bigint IS NULL OR e.id=$3)
        AND ($4::date IS NULL OR nc.checked_at::date >= $4) AND ($5::date IS NULL OR nc.checked_at::date <= $5)
        AND ($7::text IS NULL OR EXISTS(SELECT 1 FROM calculation_results rc WHERE rc.check_id=nc.id AND rc.metric_code='risk_score' AND rc.category=$7))
      GROUP BY nc.id,es.period,e.employee_no,e.name,e.sex,e.birth_date,u.name,j.name,eu.name,examiner.display_name,fu.priority,fu.due_date,fu.status
      ORDER BY nc.checked_at DESC LIMIT $8`, [req.user.id,unitId,employeeId,from,to,status,riskCategory,maxRows]);
    headers = ['Tanggal Pemeriksaan','Periode','Nomor Induk','Nama Lengkap','Jenis Kelamin','Tanggal Lahir','Usia saat Pemeriksaan','Unit Kerja','Jabatan','Petugas Pemeriksa','Tinggi (cm)','Berat (kg)','Lingkar Pinggang (cm)','Faktor Aktivitas','BMI','Klasifikasi BMI','BMR','TDEE','Rasio Pinggang/Tinggi','Perubahan Berat','Risk Score','Kategori Risiko','Status Pemeriksaan','Catatan','Prioritas Tindak Lanjut','Tenggat Tindak Lanjut','Status Tindak Lanjut'];
    rows = result.rows.map((row) => Object.values(row)); title = 'Data Pemeriksaan Gizi Karyawan'; filename = 'hasil-pemeriksaan-terfilter';
    if (employeeId && result.rows.length) {
      const row = result.rows[0];
      reportBio = { employee_no: row.employee_no, name: row.employee_name, sex: row.sex,
        birth_date: row.birth_date, unit_name: row.unit_name, job_title: row.job_title };
    }
    // Keep all examination metrics in the PDF; wide tables are split into column groups.
    pdfHeaders = ['Tanggal','Periode','Nomor','Nama','Jenis Kelamin','Tanggal Lahir','Usia','Unit','Jabatan','Petugas','Tinggi','Berat','Lingkar Pinggang','Faktor Aktivitas','BMI','Kategori BMI','BMR','TDEE','Rasio','Perubahan Berat','Skor Risiko','Kategori Risiko','Status','Catatan','Prioritas','Tenggat','Status Tindak Lanjut'];
    pdfRows = result.rows.map((row) => [row.checked_at,row.period,row.employee_no,row.employee_name,row.sex,row.birth_date,row.age_at_exam,row.unit_name,row.job_title,row.examiner_name,row.height_cm,row.weight_kg,row.waist_cm,row.activity_factor,row.bmi,row.bmi_category,row.bmr,row.tdee,row.waist_height_ratio,row.weight_change,row.risk_score,row.risk_category,row.status,row.notes,row.follow_up_priority,row.follow_up_due_date,row.follow_up_status]);
    subtitle = 'Hanya hasil final dari pemeriksaan yang dibuat oleh Petugas Gizi yang sedang masuk.';
  } else if (report === 'my_nutrition_history') {
    if (!role(req, 'karyawan') || !req.user.employee_id) return forbidden(res);
    const identity = await db.query(`SELECT e.employee_no,e.name,e.sex,e.birth_date,e.status,j.name job_title,u.name unit_name
      FROM employees e JOIN units u ON u.id=e.unit_id LEFT JOIN job_titles j ON j.id=e.job_title_id WHERE e.id=$1`, [req.user.employee_id]);
    if (identity.rowCount) reportBio = identity.rows[0];
    result = await db.query(`SELECT nc.checked_at,nc.status,nc.notes,m.metric_code measurement,m.value measurement_value,m.unit measurement_unit,
      cr.metric_code,cr.value,cr.category,cr.calculation_status,cr.formula_version,rv.code rule_code,rv.version
      FROM nutrition_checks nc LEFT JOIN measurements m ON m.check_id=nc.id LEFT JOIN calculation_results cr ON cr.check_id=nc.id
      LEFT JOIN rule_versions rv ON rv.id=nc.rule_version_id WHERE nc.employee_id=$1 AND nc.status='final'
      ORDER BY nc.checked_at DESC LIMIT 200`, [req.user.employee_id]);
    rows = result.rows.map((row) => Object.values(row)); title = 'Riwayat Pemeriksaan Saya'; headers = ['Tanggal','Status','Catatan','Pengukuran','Nilai Ukur','Satuan','Hasil Kalkulasi','Nilai','Kategori','Status Kalkulasi','Versi Rumus','Kode Aturan','Versi Aturan']; filename = 'riwayat-pemeriksaan-saya';
    subtitle = 'Riwayat final milik akun karyawan yang sedang masuk.';
  } else return res.status(400).json({ message: 'Jenis laporan tidak dikenal.' });

  rows = bounded(rows || result.rows.map((row) => Object.values(row)));
  const meta = { format, report, filters: f, filename, title, subtitle, headers, rows, pdfHeaders, pdfRows, chart, charts, files, employeeProfile, employeeHistory, reportBio };
  if (format === 'zip' && !files && report !== 'employee_history') meta.files = { [`${filename}.csv`]: makeCsv(headers, rows) };
  record(req, report, format, f, rows.length).then(() => sendReport(res, meta)).catch((error) => {
    console.error('Ekspor gagal:', error.message); if (!res.headersSent) res.status(500).json({ message: 'Berkas laporan gagal dibuat.' }); else res.destroy(error);
  });
}));

export default router;

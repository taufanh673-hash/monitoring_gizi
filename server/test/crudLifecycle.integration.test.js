import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, readdir, rm, mkdir, rename, writeFile, stat, utimes } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import { processPendingStorageDeletions, inspectAttachmentStorage, cleanupStaleOrphanFiles } from '../src/storageLifecycle.js';

const { Client } = pg;
const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.CRUD_TEST_DATABASE_URL || '';
let testDb = null;
try {
  const parsed = new URL(databaseUrl);
  if (parsed.hostname === '127.0.0.1' && parsed.port === '55432' && parsed.pathname === '/monitor_gizi_crud_test') testDb = databaseUrl;
} catch {}

test('CRUD lifecycle pada PostgreSQL lokal terisolasi', { skip: !testDb && 'Atur CRUD_TEST_DATABASE_URL ke DB lokal monitor_gizi_crud_test:55432.' }, async (t) => {
  assert.ok(testDb, 'Target test harus monitor_gizi_crud_test di 127.0.0.1:55432.');
  const db = new Client({ connectionString: testDb });
  const testPool = new pg.Pool({ connectionString: testDb, max: 2 });
  await db.connect();
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const unitCode = `T${suffix}`.slice(0, 30);
  const failCode = `F${suffix}`.slice(0, 30);
  const employeeNo = `T${suffix}`.slice(0, 40);
  const examinerLogin = `examiner_${suffix}@test.invalid`;
  const ordinaryLogin = `employee_${suffix}@test.invalid`;
  const adminLogin = `admin_${suffix}@test.invalid`;
  const password = 'LocalTestOnly-Password-2026!';
  const passwordHash = await bcrypt.hash(password, 4);
  const uploadDir = await mkdtemp(path.join(os.tmpdir(), 'nutricare-crud-test-'));
  let api = null;
  let examinerCookie = '';
  let ordinaryCookie = '';
  let adminCookie = '';
  let unitId;
  let otherUnitId;
  let emptyUnitId;
  let employeeId;
  let inactiveEmployeeId;
  let otherUnitEmployeeId;
  let selfEmployeeId;
  const state = {};
  try {
    const unit = await db.query('INSERT INTO units(code,name) VALUES($1,$2) RETURNING id', [unitCode, `Test ${suffix}`]);
    unitId = unit.rows[0].id;
    const employee = await db.query("INSERT INTO employees(employee_no,name,sex,unit_id) VALUES($1,$2,'female',$3) RETURNING id", [employeeNo, `Test User ${suffix}`, unitId]);
    employeeId = employee.rows[0].id;
    const inactiveEmployee = await db.query("INSERT INTO employees(employee_no,name,sex,unit_id,status) VALUES($1,$2,'female',$3,'inactive') RETURNING id", [`I${suffix}`.slice(0,40), `Inactive ${suffix}`, unitId]);
    inactiveEmployeeId = inactiveEmployee.rows[0].id;
    const otherUnit = await db.query('INSERT INTO units(code,name) VALUES($1,$2) RETURNING id', [`O${suffix}`.slice(0,30), `Other ${suffix}`]);
    otherUnitId = otherUnit.rows[0].id;
    const emptyUnit = await db.query('INSERT INTO units(code,name) VALUES($1,$2) RETURNING id', [`E${suffix}`.slice(0,30), `Empty ${suffix}`]);
    emptyUnitId = emptyUnit.rows[0].id;
    const otherEmployee = await db.query("INSERT INTO employees(employee_no,name,sex,unit_id) VALUES($1,$2,'male',$3) RETURNING id", [`U${suffix}`.slice(0,40), `Other Unit ${suffix}`, otherUnitId]);
    otherUnitEmployeeId = otherEmployee.rows[0].id;
    const examiner = await db.query('INSERT INTO users(employee_id,username,email,password_hash,display_name) VALUES($1,$2,$2,$3,$2) RETURNING id', [employeeId, examinerLogin, passwordHash]);
    const examinerId = examiner.rows[0].id;
    const ordinary = await db.query('INSERT INTO users(username,email,password_hash,display_name) VALUES($1,$1,$2,$1) RETURNING id', [ordinaryLogin, passwordHash]);
    const admin = await db.query('INSERT INTO users(username,email,password_hash,display_name) VALUES($1,$1,$2,$1) RETURNING id', [adminLogin, passwordHash]);
    await db.query("INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code='EXAMINER'", [examiner.rows[0].id]);
    await db.query("INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code='EMPLOYEE'", [ordinary.rows[0].id]);
    await db.query("INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code='ADMIN'", [admin.rows[0].id]);

    const probe = createServer();
    await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const port = probe.address().port;
    await new Promise((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
    api = spawn(process.execPath, ['src/index.js'], {
      cwd: path.join(root, 'server'),
      env: { ...process.env, DATABASE_URL: testDb, JWT_SECRET: 'local-test-only-secret-with-32-or-more-bytes', PORT: String(port), COOKIE_SECURE: 'false', CORS_ORIGIN: `http://127.0.0.1:${port}`, ATTACHMENT_DIR: uploadDir },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let apiStderr = '';
    api.stderr.on('data', (chunk) => { apiStderr += chunk.toString(); });
    const base = `http://127.0.0.1:${port}`;
    let healthy = false;
    for (let i = 0; i < 80; i += 1) {
      if (api.exitCode !== null) throw new Error(`API test process berhenti: ${apiStderr}`);
      try { if ((await fetch(`${base}/api/health`)).ok) { healthy = true; break; } } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(healthy, `API test tidak siap: ${apiStderr}`);
    async function login(identifier) {
      const response = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier, password }) });
      assert.equal(response.status, 200);
      return response.headers.get('set-cookie').split(';')[0];
    }
    examinerCookie = await login(examinerLogin);
    ordinaryCookie = await login(ordinaryLogin);
    adminCookie = await login(adminLogin);
    async function request(route, { method = 'GET', cookie = examinerCookie, body, headers = {} } = {}) {
      const response = await fetch(`${base}${route}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body instanceof Buffer ? {} : body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body instanceof Buffer ? body : body === undefined ? undefined : JSON.stringify(body) });
      const raw = await response.text();
      let json = null; try { json = raw ? JSON.parse(raw) : null; } catch {}
      return { status: response.status, body: json, raw };
    }
    async function createSchedule(period) {
      return request('/api/petugas/schedules', { method: 'POST', body: { period, unit_id: Number(unitId), due_date: `${period}-28` } });
    }
    async function createCheck(scheduleId, employee = employeeId) {
      return request('/api/petugas/checks', { method: 'POST', body: { employee_id: Number(employee), schedule_id: Number(scheduleId), measurements: { height_cm: 160, weight_kg: 60 } } });
    }
    async function notificationCount(scheduleId) {
      const result = await db.query("SELECT count(*)::int AS n FROM notifications WHERE idempotency_key LIKE 'schedule:'||$1::text||':%' AND status='queued'", [scheduleId]);
      return result.rows[0].n;
    }

    await t.test('00 login, session, dashboard, dan pembatasan akses tiga role', async () => {
      const adminMe = await request('/api/auth/me', { cookie: adminCookie });
      const examinerMe = await request('/api/auth/me', { cookie: examinerCookie });
      const employeeMe = await request('/api/auth/me', { cookie: ordinaryCookie });
      assert.deepEqual(adminMe.body.user.roles, ['admin']);
      assert.deepEqual(examinerMe.body.user.roles, ['petugas_gizi']);
      assert.deepEqual(employeeMe.body.user.roles, ['karyawan']);
      assert.equal(adminMe.status, 200); assert.equal(examinerMe.status, 200); assert.equal(employeeMe.status, 200);
      assert.equal((await request('/api/admin/dashboard', { cookie: adminCookie })).status, 200);
      assert.equal((await request('/api/admin/dashboard', { cookie: examinerCookie })).status, 403);
      assert.equal((await request('/api/admin/dashboard', { cookie: ordinaryCookie })).status, 403);
      assert.equal((await request('/api/petugas/dashboard')).status, 200);
      assert.equal((await request('/api/petugas/dashboard', { cookie: adminCookie })).status, 403);
      assert.equal((await request('/api/petugas/dashboard', { cookie: ordinaryCookie })).status, 403);
      assert.equal((await request('/api/employee/me/history', { cookie: ordinaryCookie })).status, 409);
      assert.equal((await request('/api/notifications', { cookie: ordinaryCookie })).status, 200);
      assert.equal((await request('/api/petugas/schedules', { cookie: '' })).status, 401);
      const invalid = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: examinerLogin, password: 'wrong local test password' }) });
      assert.equal(invalid.status, 401);
      for (const cookie of [adminCookie, examinerCookie, ordinaryCookie]) {
        assert.equal((await request('/api/auth/logout', { method: 'POST', cookie })).status, 200);
      }
    });

    await t.test('01 create jadwal menyimpan row dan audit atomik', async () => {
      const result = await createSchedule('2099-01');
      assert.equal(result.status, 201); assert.ok(result.body.item.id);
      const saved = await db.query('SELECT count(*)::int n FROM exam_schedules WHERE id=$1', [result.body.item.id]);
      const audit = await db.query("SELECT count(*)::int n FROM audit_logs WHERE entity_type='exam_schedule' AND entity_id=$1 AND action='create'", [String(result.body.item.id)]);
      assert.equal(saved.rows[0].n, 1); assert.equal(audit.rows[0].n, 1);
      state.scheduleId = result.body.item.id;
    });
    await t.test('01a antrean langsung menampilkan peserta aktif dari jadwal scheduled', async () => {
      const all = await request('/api/petugas/examination-queue');
      assert.equal(all.status,200);
      assert.ok(all.body.schedules.some((row) => Number(row.id) === Number(state.scheduleId) && row.status === 'scheduled'));
      const participant = all.body.items.find((row) => Number(row.schedule_id) === Number(state.scheduleId) && Number(row.employee_id) === Number(employeeId));
      assert.ok(participant); assert.equal(participant.participant_status,'pending'); assert.equal(participant.can_start,true);
      assert.equal(all.body.items.some((row) => Number(row.schedule_id) === Number(state.scheduleId) && Number(row.employee_id) === Number(inactiveEmployeeId)),false);
      assert.equal(all.body.items.some((row) => Number(row.schedule_id) === Number(state.scheduleId) && Number(row.employee_id) === Number(otherUnitEmployeeId)),false);
      assert.equal((await request('/api/petugas/examination-queue?period=2099-02')).body.items.some((row) => Number(row.schedule_id) === Number(state.scheduleId)),false);
      assert.equal((await request('/api/petugas/examination-queue?period=2099-99')).status,400);
      const opened = await request(`/api/petugas/schedules/${state.scheduleId}`, { method: 'PATCH', body: { status: 'open' } }); assert.equal(opened.status,200);
      const afterEdit = await request('/api/petugas/examination-queue?period=2099-01'); assert.ok(afterEdit.body.schedules.some((row) => Number(row.id) === Number(state.scheduleId) && row.status === 'open'));
    });
    await t.test('02 jadwal memicu tiga reminder baru', async () => assert.equal(await notificationCount(state.scheduleId), 3));
    await t.test('03 role karyawan tidak dapat menghapus jadwal', async () => {
      const result = await request(`/api/petugas/schedules/${state.scheduleId}`, { method: 'DELETE', cookie: ordinaryCookie });
      assert.equal(result.status, 403);
      const exists = await db.query('SELECT count(*)::int n FROM exam_schedules WHERE id=$1', [state.scheduleId]); assert.equal(exists.rows[0].n, 1);
    });
    await t.test('04 hapus jadwal kosong membersihkan reminder antrean', async () => {
      const result = await request(`/api/petugas/schedules/${state.scheduleId}`, { method: 'DELETE' });
      assert.equal(result.status, 200); assert.equal((await notificationCount(state.scheduleId)), 0);
      const row = await db.query('SELECT count(*)::int n FROM exam_schedules WHERE id=$1', [state.scheduleId]); assert.equal(row.rows[0].n, 0);
      assert.equal((await request(`/api/petugas/schedules/${state.scheduleId}`, { method: 'DELETE' })).status, 404);
      const queue = await request('/api/petugas/examination-queue'); assert.equal(queue.body.schedules.some((item) => Number(item.id) === Number(state.scheduleId)),false);
    });
    await t.test('05 create ulang pasangan yang sama memperoleh ID baru', async () => {
      const result = await createSchedule('2099-01'); assert.equal(result.status, 201); assert.notEqual(result.body.item.id, state.scheduleId); state.replacementId = result.body.item.id;
      const queue = await request('/api/petugas/examination-queue?period=2099-01'); assert.ok(queue.body.schedules.some((item) => Number(item.id) === Number(state.replacementId)));
    });
    await t.test('06 reminder dibuat ulang untuk ID jadwal baru', async () => assert.equal(await notificationCount(state.replacementId), 3));
    await t.test('07 pemeriksaan draft terhubung ke jadwal asal', async () => {
      const result = await createCheck(state.replacementId); assert.equal(result.status, 201); state.checkId = result.body.item.id;
      const row = await db.query('SELECT status,schedule_id FROM nutrition_checks WHERE id=$1', [state.checkId]); assert.equal(row.rows[0].status, 'draft'); assert.equal(row.rows[0].schedule_id, state.replacementId);
    });
    await t.test('07a antrean memperbarui peserta menjadi draft dan mencegah duplikasi', async () => {
      const queue = await request('/api/petugas/examination-queue?period=2099-01');
      const participant = queue.body.items.find((row) => Number(row.schedule_id) === Number(state.replacementId) && Number(row.employee_id) === Number(employeeId));
      assert.equal(participant?.participant_status,'draft'); assert.equal(participant?.can_start,false); assert.equal(participant?.can_resume,true);
      assert.equal((await createCheck(state.replacementId)).status,409);
    });
    await t.test('08 jadwal dengan pemeriksaan ditolak untuk hard-delete', async () => {
      const result = await request(`/api/petugas/schedules/${state.replacementId}`, { method: 'DELETE' }); assert.equal(result.status, 409); assert.match(result.body.message, /1 pemeriksaan/); assert.match(result.body.message, /histori/);
    });
    await t.test('09 pembatalan mengarsipkan jadwal dan mempertahankan pemeriksaan', async () => {
      const result = await request(`/api/petugas/schedules/${state.replacementId}`, { method: 'PATCH', body: { status: 'cancelled' } }); assert.equal(result.status, 200);
      const row = await db.query('SELECT deleted_at FROM exam_schedules WHERE id=$1', [state.replacementId]); const check = await db.query('SELECT schedule_id FROM nutrition_checks WHERE id=$1', [state.checkId]); assert.ok(row.rows[0].deleted_at); assert.equal(check.rows[0].schedule_id, state.replacementId);
      const queue = await request('/api/petugas/examination-queue?period=2099-01'); assert.equal(queue.body.schedules.some((item) => Number(item.id) === Number(state.replacementId)),false);
    });
    await t.test('10 recreate selepas archive menghasilkan ID baru dan tidak memindahkan histori', async () => {
      const result = await createSchedule('2099-01'); assert.equal(result.status, 201); assert.notEqual(result.body.item.id, state.replacementId); state.thirdScheduleId = result.body.item.id;
      const check = await db.query('SELECT schedule_id FROM nutrition_checks WHERE id=$1', [state.checkId]); assert.equal(check.rows[0].schedule_id, state.replacementId);
    });
    await t.test('11 unique partial index dan validasi tanggal menjaga pasangan/periode', async () => {
      assert.equal((await createSchedule('2099-01')).status, 409);
      const wrongMonth = await request('/api/petugas/schedules', { method: 'POST', body: { period: '2099-03', unit_id: Number(unitId), due_date: '2099-04-02' } }); assert.equal(wrongMonth.status,400);
      const index = await db.query("SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND indexname='ux_exam_schedules_unit_period'"); assert.equal(index.rowCount,1); assert.match(index.rows[0].indexdef,/UNIQUE.*unit_id, period.*deleted_at IS NULL/i);
    });
    await t.test('12 concurrent create untuk pasangan sama menghasilkan satu pemenang', async () => {
      const results = await Promise.all([createSchedule('2099-02'), createSchedule('2099-02')]);
      assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
      const count = await db.query("SELECT count(*)::int n FROM exam_schedules WHERE unit_id=$1 AND period='2099-02-01' AND deleted_at IS NULL", [unitId]); assert.equal(count.rows[0].n, 1);
    });
    await t.test('12a periode mendatang dan jadwal tanpa peserta tetap dapat ditemukan', async () => {
      const empty = await request('/api/petugas/schedules', { method: 'POST', body: { period: '2099-03', unit_id: Number(emptyUnitId), due_date: '2099-03-28' } });
      assert.equal(empty.status,201);
      const future = await request('/api/petugas/examination-queue?period=2099-03');
      assert.ok(future.body.schedules.some((row) => Number(row.id) === Number(empty.body.item.id) && row.participants === 0));
      assert.equal(future.body.items.some((row) => Number(row.schedule_id) === Number(empty.body.item.id)),false);
    });
    await t.test('13 kegagalan audit membatalkan insert unit', async () => {
      // Trigger function uses a test-only synthetic unit code.
      const fnName = `reject_test_unit_audit_${suffix}`;
      await db.query(`DROP FUNCTION IF EXISTS ${fnName}() CASCADE`);
      await db.query(`CREATE FUNCTION ${fnName}() RETURNS trigger LANGUAGE plpgsql AS $body$ BEGIN IF NEW.entity_type='unit' AND NEW.after_json->>'code'='${failCode}' THEN RAISE EXCEPTION 'injected audit failure'; END IF; RETURN NEW; END $body$`);
      await db.query(`CREATE TRIGGER ${fnName} BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION ${fnName}()`);
      const result = await request('/api/master/units', { method: 'POST', cookie: adminCookie, body: { code: failCode, name: 'Should roll back' } });
      await db.query(`DROP TRIGGER ${fnName} ON audit_logs`); await db.query(`DROP FUNCTION ${fnName}()`);
      assert.ok(result.status >= 400); const unit = await db.query('SELECT count(*)::int n FROM units WHERE code=$1', [failCode]); assert.equal(unit.rows[0].n, 0);
    });
    await t.test('14 attachment delete memakai outbox dan berhasil retry setelah kegagalan unlink', async () => {
      const second = await db.query("INSERT INTO employees(employee_no,name,sex,unit_id) VALUES($1,$2,'male',$3) RETURNING id", [`X${suffix}`.slice(0,40), `Second ${suffix}`, unitId]);
      const checkResult = await createCheck(state.thirdScheduleId, second.rows[0].id); assert.equal(checkResult.status, 201);
      const pdf = Buffer.from('%PDF-1.4\n% test fixture\n');
      const upload = await request(`/api/petugas/checks/${checkResult.body.item.id}/attachments`, { method: 'POST', body: pdf, headers: { 'content-type': 'application/pdf' } }); assert.equal(upload.status, 201);
      const files = await readdir(uploadDir); const fileName = files.find((name) => name.endsWith('.pdf')); assert.ok(fileName);
      await rename(path.join(uploadDir,fileName), path.join(uploadDir,`${fileName}.held`)); await mkdir(path.join(uploadDir,fileName));
      const removed = await request(`/api/petugas/attachments/${upload.body.item.id}`, { method: 'DELETE' }); assert.equal(removed.status, 200); assert.equal(removed.body.cleanup_pending, true);
      await rm(path.join(uploadDir,fileName), { recursive: true, force: true }); await rename(path.join(uploadDir,`${fileName}.held`),path.join(uploadDir,fileName));
      await db.query("UPDATE storage_cleanup_jobs SET next_attempt_at=now() WHERE storage_key=$1 AND completed_at IS NULL", [fileName]);
      const retry = await processPendingStorageDeletions(testPool, uploadDir); assert.equal(retry.completed, 1);
      await assert.rejects(stat(path.join(uploadDir,fileName)), (error) => error.code === 'ENOENT');
    });
    await t.test('15 draft delete membersihkan child measurements tanpa menghapus audit', async () => {
      const created = await createCheck(state.thirdScheduleId, employeeId); assert.equal(created.status, 201);
      const deleted = await request(`/api/petugas/checks/${created.body.item.id}`, { method: 'DELETE' }); assert.equal(deleted.status, 200);
      const counts = await db.query('SELECT (SELECT count(*) FROM nutrition_checks WHERE id=$1)::int checks,(SELECT count(*) FROM measurements WHERE check_id=$1)::int measurements,(SELECT count(*) FROM audit_logs WHERE entity_type=\'nutrition_check\' AND entity_id=$2)::int audit', [created.body.item.id,String(created.body.item.id)]);
      assert.equal(counts.rows[0].checks,0); assert.equal(counts.rows[0].measurements,0); assert.ok(counts.rows[0].audit>=2);
    });
    await t.test('16 API refresh mengembalikan daftar sesuai state committed', async () => {
      api.kill('SIGTERM'); await new Promise((resolve) => api.once('exit', resolve));
      api = spawn(process.execPath, ['src/index.js'], {
        cwd: path.join(root, 'server'),
        env: { ...process.env, DATABASE_URL: testDb, JWT_SECRET: 'local-test-only-secret-with-32-or-more-bytes', PORT: new URL(base).port, COOKIE_SECURE: 'false', CORS_ORIGIN: base, ATTACHMENT_DIR: uploadDir },
        stdio: ['ignore', 'ignore', 'ignore'],
      });
      let healthy = false;
      for (let i = 0; i < 80; i += 1) {
        try { if ((await fetch(`${base}/api/health`)).ok) { healthy = true; break; } } catch {}
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.ok(healthy, 'API tidak pulih setelah restart.');
      const result = await request('/api/petugas/schedules?period=2099-01'); assert.equal(result.status,200); assert.ok(result.body.items.some((item) => Number(item.id) === Number(state.thirdScheduleId)));
      const removed = await db.query('SELECT count(*)::int n FROM exam_schedules WHERE id=$1',[state.scheduleId]); assert.equal(removed.rows[0].n,0);
    });
    await t.test('17 file tanpa metadata dan metadata tanpa file terdeteksi', async () => {
      const orphan = `${randomUUID()}.pdf`; await writeFile(path.join(uploadDir,orphan), '%PDF-test');
      const oldTime = new Date(Date.now() - 5000); await utimes(path.join(uploadDir,orphan),oldTime,oldTime);
      const missingKey = `${randomUUID()}.pdf`;
      await db.query("INSERT INTO attachments(nutrition_check_id,storage_key,mime_type,size_bytes,uploaded_by) VALUES($1,$2,'application/pdf',8,$3)",[state.checkId,missingKey,examinerId]);
      const result = await inspectAttachmentStorage(db,uploadDir); assert.ok(result.orphanFiles>=1); assert.ok(result.missingRecords>=1);
      const cleaned = await cleanupStaleOrphanFiles(testPool,uploadDir,1000); assert.equal(cleaned.removed,1);
      await db.query('DELETE FROM attachments WHERE storage_key=$1',[missingKey]);
    });
    await t.test('18 audit log append-only dan FK tetap aktif', async () => {
      await assert.rejects(db.query("UPDATE audit_logs SET action='changed' WHERE entity_type='exam_schedule' AND entity_id=$1", [String(state.thirdScheduleId)]));
      await assert.rejects(db.query('DELETE FROM units WHERE id=$1',[unitId]));
    });
    await t.test('19 export langsung menghasilkan CSV, PDF, ZIP dan membatasi akses role', async () => {
      const filters = { employee_id: Number(employeeId) };
      const csvResponse = await fetch(`${base}/api/reports/export`, { method: 'POST', headers: { cookie: examinerCookie, 'content-type': 'application/json' }, body: JSON.stringify({ report: 'employee_history', format: 'csv', filters }) });
      const csv = Buffer.from(await csvResponse.arrayBuffer());
      assert.equal(csvResponse.status, 200); assert.equal(csv.subarray(0,3).toString('hex'), 'efbbbf'); assert.match(csv.toString('utf8'), new RegExp(employeeNo));
      const pdf = await request('/api/reports/export', { method: 'POST', cookie: examinerCookie, body: { report: 'employee_full', format: 'pdf', filters } });
      assert.equal(pdf.status, 200); assert.match(pdf.raw, /^%PDF-1\.4/);
      const zipResponse = await fetch(`${base}/api/reports/export`, { method: 'POST', headers: { cookie: examinerCookie, 'content-type': 'application/json' }, body: JSON.stringify({ report: 'employee_full', format: 'zip', filters }) });
      const zip = Buffer.from(await zipResponse.arrayBuffer());
      assert.equal(zipResponse.status, 200); assert.equal(zip.readUInt32LE(0), 0x04034b50);
      const monthly = await request('/api/reports/export', { method: 'POST', cookie: examinerCookie, body: { report: 'employee_trend_monthly', format: 'csv', filters: { employee_id: Number(employeeId), year: '2099' } } });
      assert.equal(monthly.status, 200); assert.match(monthly.raw, /Moving Average Berat 3 Bulan/);
      const yearly = await request('/api/reports/export', { method: 'POST', cookie: examinerCookie, body: { report: 'employee_trend_yearly', format: 'pdf', filters: { employee_id: Number(employeeId), from_year: '2099', to_year: '2099' } } });
      assert.equal(yearly.status, 200); assert.match(yearly.raw, /^%PDF-1\.4/);
      const checks = await request('/api/reports/export', { method: 'POST', cookie: examinerCookie, body: { report: 'nutrition_checks', format: 'csv', filters: { unit_id: Number(unitId), from: '2099-01-01', to: '2099-12-31' } } });
      assert.equal(checks.status, 200); assert.match(checks.raw, /Usia saat Pemeriksaan/);
      assert.equal((await request('/api/reports/export', { method: 'POST', cookie: examinerCookie, body: { report: 'follow_up_queue', format: 'csv', filters: {} } })).status, 200);
      assert.equal((await request('/api/reports/export', { method: 'POST', cookie: adminCookie, body: { report: 'dashboard_aggregate', format: 'csv', filters: { period: '2099' } } })).status, 200);
      assert.equal((await request('/api/reports/export', { method: 'POST', cookie: adminCookie, body: { report: 'audit_log', format: 'csv', filters: {} } })).status, 200);
      const selfEmployee = await db.query("INSERT INTO employees(employee_no,name,sex,unit_id) VALUES($1,'Self Test','female',$2) RETURNING id", [`S${suffix}`.slice(0,40), unitId]);
      selfEmployeeId = selfEmployee.rows[0].id;
      await db.query('UPDATE users SET employee_id=$1 WHERE username=$2', [selfEmployeeId, ordinaryLogin]);
      const selfReportResponse = await fetch(`${base}/api/reports/export`, { method: 'POST', headers: { cookie: ordinaryCookie, 'content-type': 'application/json' }, body: JSON.stringify({ report: 'employee_full', format: 'zip', filters: { employee_id: 999999999 } }) });
      const selfReport = Buffer.from(await selfReportResponse.arrayBuffer());
      assert.equal(selfReportResponse.status, 200); assert.equal(selfReport.readUInt32LE(0), 0x04034b50);
      const selfHistory = await request('/api/reports/export', { method: 'POST', cookie: ordinaryCookie, body: { report: 'employee_history', format: 'csv', filters: { employee_id: 999999999 } } });
      assert.equal(selfHistory.status, 200); assert.match(selfHistory.raw, /Tanggal Pemeriksaan/);
      assert.equal((await request('/api/reports/export', { method: 'POST', cookie: adminCookie, body: { report: 'employee_full', format: 'pdf', filters } })).status, 403);
      assert.equal((await request('/api/reports/export', { method: 'POST', cookie: examinerCookie, body: { report: 'employee_history', format: 'csv', filters: { employee_id: 999999999 } } })).status, 404);
      assert.equal((await request('/api/reports/export', { method: 'POST', cookie: '', body: { report: 'master_employees', format: 'csv' } })).status, 401);
    });
  } finally {
    if (api && api.exitCode === null) { api.kill('SIGTERM'); await new Promise((resolve) => api.once('exit',resolve)); }
    if (selfEmployeeId) await db.query('UPDATE users SET employee_id=NULL WHERE username=$1 AND employee_id=$2', [ordinaryLogin,selfEmployeeId]);
    await testPool.end();
    await db.end();
    await rm(uploadDir,{recursive:true,force:true});
  }
});

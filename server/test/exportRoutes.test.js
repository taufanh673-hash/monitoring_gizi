import test from 'node:test';
import assert from 'node:assert/strict';
import exportRouter from '../src/exportRoutes.js';

async function callExport(user, body, queryHandler) {
  const app = { locals: { pool: { query: queryHandler } } };
  const audits = [];
  app.locals.audit = async (_req, ...args) => audits.push(args);
  const req = { app, body, user, ip: '127.0.0.1' };
  let resolveResult, rejectResult;
  const result = new Promise((resolve, reject) => { resolveResult = resolve; rejectResult = reject; });
  const res = {
    statusCode: 200, headers: {}, headersSent: false,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; this.headersSent = true; resolveResult(this); return this; },
    set(name, value) { this.headers[name.toLowerCase()] = value; return this; },
    type(value) { this.headers['content-type'] = value; return this; },
    attachment(value) { this.headers['content-disposition'] = `attachment; filename="${value}"`; return this; },
    send(value) { this.body = value; this.headersSent = true; resolveResult(this); return this; },
    destroy(error) { rejectResult(error); },
  };
  const handler = exportRouter.stack.find((layer) => layer.route?.path === '/export').route.stack[0].handle;
  handler(req, res, rejectResult);
  const response = await result;
  return { response, audits };
}

test('admin can download master CSV, but no password or health fields are queried', async () => {
  let sqlText = '';
  const { response, audits } = await callExport({ id: 1, roles: ['admin'] }, { report: 'master_employees', format: 'csv', filters: {} }, async (sql) => {
    sqlText = sql;
    return { rows: [{ employee_no: 'E-1', name: 'Contoh', sex: 'female', birth_date: null, unit_name: 'Unit A', job_title: 'Petugas', join_date: null, status: 'active' }] };
  });
  assert.match(sqlText, /employee_no/);
  assert.doesNotMatch(sqlText, /password_hash|nutrition_checks|calculation_results/);
  assert.equal(response.statusCode, 200);
  assert.match(response.headers['content-disposition'], /NutriCare_daftar-karyawan_\d{4}-\d{2}-\d{2}\.csv/);
  assert.match(response.body, /E-1/);
  assert.equal(audits.length, 1);
  assert.deepEqual(audits[0][4].row_count, 1);
});

test('admin cannot export individual nutrition checks', async () => {
  const { response, audits } = await callExport({ id: 1, roles: ['admin'] }, { report: 'nutrition_checks', format: 'csv', filters: {} }, async () => { throw new Error('database must not be queried'); });
  assert.equal(response.statusCode, 403);
  assert.equal(audits.length, 0);
});

test('Petugas export query is scoped to the signed-in examiner and audit stores metadata only', async () => {
  let sqlText = '', sqlParams = [];
  const { response, audits } = await callExport({ id: 42, employee_id: 7, roles: ['petugas_gizi'] }, { report: 'nutrition_checks', format: 'csv', filters: { unit_id: 2 } }, async (sql, params) => {
    sqlText = sql; sqlParams = params;
    return { rows: [{ checked_at: '2026-12-01', employee_no: 'E-2', employee_name: 'Contoh', unit_name: 'Unit A', metric: 'bmi', value: '22', category: 'Normal', calculation_status: 'computed', formula_version: 'v1' }] };
  });
  assert.match(sqlText, /nc\.examiner_id=\$1/);
  assert.match(sqlText, /nc\.status=\$6/);
  assert.equal(sqlParams[0], 42);
  assert.equal(response.statusCode, 200);
  assert.match(response.body, /E-2/);
  assert.equal(audits.length, 1);
  assert.deepEqual(Object.keys(audits[0][4]).sort(), ['exported_at', 'filters', 'format', 'row_count']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';
import bcrypt from 'bcryptjs';
import { createRoleGuard, hasAnyRole, verifyPassword } from '../src/authSecurity.js';

const scrypt = promisify(scryptCallback);

test('verifies bcrypt hashes and rejects a wrong password', async () => {
  const hash = await bcrypt.hash('TestOnly!123', 4);
  assert.equal(await verifyPassword('TestOnly!123', hash), true);
  assert.equal(await verifyPassword('wrong', hash), false);
});

test('verifies legacy scrypt hashes with constant-time comparison', async () => {
  const salt = randomBytes(16);
  const digest = await scrypt('TestOnly!123', salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const hash = `scrypt$${salt.toString('base64')}$${digest.toString('base64')}`;
  assert.equal(await verifyPassword('TestOnly!123', hash), true);
  assert.equal(await verifyPassword('wrong', hash), false);
});

test('rejects malformed or unsupported password hashes', async () => {
  assert.equal(await verifyPassword('any', null), false);
  assert.equal(await verifyPassword('any', 'unsupported$hash'), false);
  assert.equal(await verifyPassword('any', 'scrypt$$not-base64'), false);
});

test('role check accepts only a matching assigned role', () => {
  assert.equal(hasAnyRole(['petugas_gizi', 'karyawan'], ['petugas_gizi']), true);
  assert.equal(hasAnyRole(['karyawan'], ['admin', 'petugas_gizi']), false);
  assert.equal(hasAnyRole(undefined, ['admin']), false);
});

test('role guard proceeds for authorized requests and audits then denies others', async () => {
  const denied = [];
  let response;
  const guard = createRoleGuard(async (req, roles) => denied.push({ path: req.originalUrl, roles }));
  const ok = guard('admin');
  let continued = false;
  ok({ user: { roles: ['admin'] } }, {}, () => { continued = true; });
  assert.equal(continued, true);

  const req = { user: { roles: ['karyawan'] }, originalUrl: '/api/admin/dashboard', method: 'GET' };
  const res = { status(code) { this.code = code; return this; }, json(body) { response = body; return body; } };
  guard('admin')(req, res, () => assert.fail('unauthorized request must not call next'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(res.code, 403);
  assert.match(response.message, /tidak memiliki akses/i);
  assert.deepEqual(denied, [{ path: '/api/admin/dashboard', roles: ['admin'] }]);
});

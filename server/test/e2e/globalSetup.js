import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import pg from 'pg';

const { Client } = pg;
const targetDb = process.env.E2E_TEST_DATABASE_URL || '';

export default async function globalSetup() {
  const parsed = new URL(targetDb);
  if (parsed.hostname !== '127.0.0.1' || parsed.port !== '55432' || parsed.pathname !== '/monitor_gizi_crud_test') {
    throw new Error('E2E dibatalkan: database harus 127.0.0.1:55432/monitor_gizi_crud_test.');
  }
  if (!process.env.E2E_TEST_JWT_SECRET || process.env.E2E_TEST_JWT_SECRET.length < 32) {
    throw new Error('E2E_TEST_JWT_SECRET lokal harus memiliki panjang minimal 32 karakter.');
  }

  const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
  const password = `Local-E2E-Only-${suffix}-Password!`;
  const passwordHash = await bcrypt.hash(password, 4);
  const client = new Client({ connectionString: targetDb });
  await client.connect();
  try {
    await client.query('BEGIN');
    const unit = await client.query('INSERT INTO units(code,name) VALUES($1,$2) RETURNING id', [`PW${suffix}`, `E2E Dummy ${suffix}`]);
    const employee = await client.query(`INSERT INTO employees(employee_no,name,sex,unit_id)
      VALUES($1,$2,'female',$3) RETURNING id`, [`PW-${suffix}-01`, `E2E Examiner ${suffix}`, unit.rows[0].id]);
    const employeeSelf = await client.query(`INSERT INTO employees(employee_no,name,sex,unit_id)
      VALUES($1,$2,'male',$3) RETURNING id`, [`PW-${suffix}-02`, `E2E Employee ${suffix}`, unit.rows[0].id]);

    const users = {};
    for (const [role, email, employeeId] of [
      ['ADMIN', `e2e-admin-${suffix}@test.invalid`, null],
      ['EXAMINER', `e2e-examiner-${suffix}@test.invalid`, employee.rows[0].id],
      ['EMPLOYEE', `e2e-employee-${suffix}@test.invalid`, employeeSelf.rows[0].id],
    ]) {
      const created = await client.query(`INSERT INTO users(employee_id,username,email,password_hash,display_name)
        VALUES($1,$2,$2,$3,$4) RETURNING id`, [employeeId, email, passwordHash, `${role} E2E ${suffix}`]);
      await client.query('INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2', [created.rows[0].id, role]);
      users[role] = { email, displayName: `${role} E2E ${suffix}` };
    }
    await client.query('COMMIT');
    process.env.E2E_ACCOUNTS = JSON.stringify({ users, password });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

import 'dotenv/config';
import pg from 'pg';
import bcrypt from 'bcryptjs';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const email = String(process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
const password = String(process.env.BOOTSTRAP_ADMIN_PASSWORD || '');
const displayName = String(process.env.BOOTSTRAP_ADMIN_NAME || 'Administrator').trim();
let client;

try {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL wajib diatur pada server/.env.');
  if (Boolean(email) !== Boolean(password)) throw new Error('Isi BOOTSTRAP_ADMIN_EMAIL dan BOOTSTRAP_ADMIN_PASSWORD bersama-sama.');
  if (!email) {
    console.log('Tidak ada akun bootstrap yang dikonfigurasi; data dasar sudah ditangani migrasi.');
  } else {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('BOOTSTRAP_ADMIN_EMAIL tidak valid.');
    if (password.length < 12) throw new Error('BOOTSTRAP_ADMIN_PASSWORD minimal 12 karakter.');
    if (!displayName) throw new Error('BOOTSTRAP_ADMIN_NAME tidak boleh kosong.');

    client = await pool.connect();
    await client.query('BEGIN');
    const hash = await bcrypt.hash(password, 12);
    const inserted = await client.query(`
      INSERT INTO users(username,email,password_hash,display_name)
      VALUES($1,$1,$2,$3)
      ON CONFLICT(username) DO NOTHING
      RETURNING id`, [email, hash, displayName]);
    if (inserted.rowCount) {
      const assigned = await client.query(`
        INSERT INTO user_roles(user_id,role_id)
        SELECT $1,id FROM roles WHERE code='ADMIN'
        ON CONFLICT(user_id,role_id) DO NOTHING`, [inserted.rows[0].id]);
      if (!assigned.rowCount) {
        const role = await client.query("SELECT 1 FROM roles WHERE code='ADMIN'");
        if (!role.rowCount) throw new Error('Role Admin belum tersedia; jalankan migrasi terlebih dahulu.');
      }
      await client.query('COMMIT');
      console.log('Akun administrator awal berhasil dibuat.');
    } else {
      await client.query('ROLLBACK');
      console.log('Akun dengan nama pengguna tersebut sudah ada; kata sandi dan role tidak diubah.');
    }
  }
} catch (error) {
  await client?.query('ROLLBACK').catch(() => {});
  console.error('Penyiapan akun gagal:', error.message);
  process.exitCode = 1;
} finally {
  client?.release();
  await pool.end();
}

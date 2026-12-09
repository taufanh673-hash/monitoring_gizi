CREATE TABLE IF NOT EXISTS schema_migrations(version varchar(80) PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now());
INSERT INTO roles(code,name,description) VALUES
 ('ADMIN','Admin','Administrator sistem sesuai matriks akses.'),
 ('EXAMINER','Petugas Gizi','Petugas pemeriksa gizi.'),
 ('EMPLOYEE','Karyawan','Peserta pemeriksaan.')
ON CONFLICT(code) DO NOTHING;
INSERT INTO permissions(code,name,description) VALUES
 ('AUTH.LOGIN','Masuk dan mengelola sesi','Autentikasi akun.'),
 ('MASTER.READ','Melihat master organisasi','Baca unit, jabatan, dan karyawan.'),
 ('MASTER.WRITE','Mengelola master organisasi','Kelola unit, jabatan, dan karyawan.'),
 ('USERS.MANAGE','Mengelola akun dan peran','Kelola akun serta role.'),
 ('AUDIT.READ','Melihat log audit','Akses baca audit log.'),
 ('EMPLOYEE.SELF.READ','Melihat profil pribadi','Akses profil milik sendiri.')
ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE
 (r.code='ADMIN' AND p.code IN('AUTH.LOGIN','MASTER.READ','MASTER.WRITE','USERS.MANAGE','AUDIT.READ')) OR
 (r.code='EXAMINER' AND p.code IN('AUTH.LOGIN','MASTER.READ')) OR
 (r.code='EMPLOYEE' AND p.code IN('AUTH.LOGIN','EMPLOYEE.SELF.READ'))
ON CONFLICT(role_id,permission_id) DO NOTHING;
INSERT INTO units(code,name) VALUES('HQ','Kantor Pusat'),('DIV-PRD','Divisi Produksi') ON CONFLICT(code) DO NOTHING;
INSERT INTO job_titles(code,name,description) VALUES
 ('EMPLOYEE','Karyawan','Pegawai perusahaan.'),
 ('NUTRITION_OFFICER','Petugas Gizi','Petugas pemeriksa gizi.')
ON CONFLICT(code) DO NOTHING;

# Pantauan Gizi Karyawan

Fondasi aplikasi Sistem Monitoring Gizi Karyawan Bulanan dan Tahunan. Tahap ini mencakup setup, migrasi/seed PostgreSQL, login, RBAC tiga peran, serta master unit, jabatan, karyawan, dan akun. Fitur pemeriksaan, kalkulasi, jadwal, tindak lanjut, dashboard analitik, serta laporan belum termasuk dalam aktivitas ini.

## Stack
- React + Vite, UI responsif berbahasa Indonesia
- Node.js + Express API
- PostgreSQL 16
- Cookie sesi HttpOnly berumur 8 jam, bcrypt, pembatasan percobaan login

## Prasyarat
Node.js 22+, npm, serta Docker Desktop (atau PostgreSQL 16 lokal).

## Menjalankan aplikasi
1. `npm install`
2. `npm --prefix server install`
3. Salin `server/.env.example` sebagai `server/.env`. Atur `JWT_SECRET` dengan string acak minimal 32 karakter.
4. Mulai PostgreSQL: `docker compose up -d db`
5. Jalankan skema: `npm run db:migrate`
6. Buat akun demo: `npm run db:seed`
7. Terminal pertama: `npm run server:dev`
8. Terminal kedua: `npm run dev`, lalu buka URL Vite yang ditampilkan.

## Akun demo lokal
| Peran | Email | Kata sandi |
|---|---|---|
| Admin | fitra@gizi.local | AdminDemo!2026 |
| Petugas Gizi | petugas@gizi.local | GiziDemo!2026 |
| Karyawan | karyawan@gizi.local | KaryawanDemo!2026 |

Akun demo hanya untuk pengembangan lokal. Jangan gunakan kata sandi seed di lingkungan bersama/produksi.

## Kesesuaian PRD/SRS
- FR-001: login/logout, hash bcrypt, pesan kredensial generik, pembatasan login, timeout sesi 8 jam.
- FR-002: pemeriksaan role pada endpoint API; akses terlarang menghasilkan 403.
- FR-003: master unit hierarkis, jabatan, karyawan dan akun; kode unit/no karyawan unik; karyawan memiliki soft-delete marker.
- FR-011 (cakupan fondasi): login dan perubahan master dicatat dalam `audit_logs`; trigger mencegah UPDATE/DELETE log.
- Matriks data scope: Admin mengelola master; Petugas Gizi dapat membaca direktori organisasi; Karyawan hanya masuk ke ruang berperannya sendiri.
- Tidak ada diagnosis medis atau kalkulasi gizi yang dibuat dalam aktivitas fondasi ini.

Sesi memakai cookie HttpOnly. Pada HTTPS set `COOKIE_SECURE=true`. Sebelum deployment, gunakan secret acak kuat, TLS, database terkelola, dan nonaktifkan seed akun demo.

## Database
Migrasi awal berada di `server/migrations/001_foundation.sql`, dengan versi tersimpan di `schema_migrations`. Compose membuat database pengembangan `monitor_gizi`. Entitas foundation mempertahankan model PRD/SRS: `roles`, `permissions`, `role_permissions`, `units`, `job_titles`, `employees`, `users`, `user_roles`, dan `audit_logs`.

Berkas `Dokumen/monitoring_gizi.sql` merupakan backup PostgreSQL custom-format terpisah. Migrasi foundation tidak menimpa atau merestore backup tersebut.

## Repository dan branching
Repository Git diinisialisasi dengan branch `main`; branch kerja aktivitas ini bernama `feature/foundation-auth-rbac`. Setelah review, commit perubahan pada branch kerja lalu ajukan pull request ke `main`. Jangan commit berkas `.env` atau kata sandi nyata.

## CI
Workflow `.github/workflows/ci.yml` berjalan pada push dan pull request, membangun frontend dan memeriksa sintaks server.

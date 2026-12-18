# NutriCare — Sistem Pemantauan Gizi Karyawan

## Deskripsi Aplikasi

NutriCare adalah aplikasi web untuk mengelola jadwal pemeriksaan gizi karyawan, mencatat hasil pengukuran, menyimpan hasil kalkulasi sesuai versi aturan yang berlaku, dan menyediakan pemantauan sesuai peran pengguna. Aplikasi dikembangkan sebagai bagian dari **Magang Industri PT Mifa Bersaudara**.

> **Status dan batas bukti:** README ini menjelaskan source code pada repository. Keberadaan kode tidak selalu berarti seluruh alur telah diuji atau sudah berjalan di production. Status pengujian dan hal yang belum diverifikasi dibedakan di bagian [Status implementasi dan verifikasi](#18-status-implementasi-dan-verifikasi) dan [Keterbatasan](#20-keterbatasan-dan-risiko-yang-belum-diverifikasi).

## 1. Latar Belakang dan Tujuan

Pemantauan kesehatan karyawan memerlukan pencatatan pemeriksaan yang terhubung dengan jadwal, unit kerja, histori, dan aturan kalkulasi yang dapat ditelusuri. NutriCare menyediakan alur digital untuk membantu petugas mengelola proses tersebut dan memberi karyawan akses ke informasi miliknya sendiri.

Tujuan pengembangan:

- Mengelola data organisasi dan akun sesuai kewenangan.
- Menghubungkan jadwal pemeriksaan dengan unit serta peserta yang memenuhi syarat.
- Mencatat pemeriksaan sebagai draft sebelum finalisasi.
- Menyimpan hasil kalkulasi bersama versi aturan yang digunakan.
- Menyediakan dashboard, histori, tindak lanjut, audit, dan ekspor laporan sesuai role.
- Membatasi paparan data kesehatan individu dan menyajikan agregat dengan perlindungan kelompok kecil.

## 2. Fitur Utama

### Admin

- Dashboard agregat.
- Pengelolaan unit, jabatan, data karyawan, akun, dan role.
- Penerbitan versi aturan kalkulasi yang tidak dapat diedit setelah diterbitkan.
- Akses ke log audit.
- Ekspor data master, dashboard agregat, dan metadata audit. Ekspor individu berisi data kesehatan tidak diberikan kepada Admin melalui route laporan.

### Petugas Gizi

- Dashboard operasional.
- Pengelolaan jadwal pemeriksaan dan peserta aktif per unit.
- Pencatatan pemeriksaan sebagai draft, pengukuran, lampiran, dan finalisasi jika syarat kalkulasi terpenuhi.
- Direktori dan histori karyawan dalam cakupan pemeriksaan yang menjadi kewenangannya.
- Antrean tindak lanjut dan ekspor laporan sesuai cakupan akun.

### Karyawan

- Beranda dan histori gizi pribadi.
- Ringkasan jadwal mendatang yang terkait dengan unitnya.
- Unduhan laporan yang dibatasi pada identitas dan histori milik akun tersebut.

## 3. Role dan Hak Akses

| Role                          | Hak akses utama                                                              | Pembatasan penting                                                                                                                  |
| ----------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Admin (`admin`)               | Data master, akun/role, aturan, audit, dashboard agregat                     | Tidak dapat mengekspor laporan kesehatan individu melalui endpoint ekspor.                                                          |
| Petugas Gizi (`petugas_gizi`) | Jadwal, pemeriksaan, direktori/histori, dashboard operasional, tindak lanjut | API menerapkan pemeriksaan role; histori dan tindak lanjut dibatasi pada cakupan Petugas. Draft hanya dapat dibuka oleh pembuatnya. |
| Karyawan (`karyawan`)         | Profil, histori, dan laporan pribadi                                         | `employee_id` berasal dari sesi login; parameter ID kiriman klien tidak dipakai untuk memilih data karyawan lain.                   |

Role diperiksa oleh backend Express pada endpoint, bukan hanya dengan menyembunyikan menu frontend. Matriks ini merangkum perilaku source yang diaudit; tidak berarti setiap kombinasi endpoint dan object-level authorization telah diuji menyeluruh.

## 4. Technology Stack dan Versi

Versi library berikut adalah versi resolusi lockfile pada repository yang diaudit. Rentang di `package.json` dapat berbeda dari versi persis hasil resolusi.

| Komponen                         | Versi / konfigurasi yang ditemukan                                                                                                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Node.js                          | CI dan Docker memakai Node 22; mesin audit lokal Node `v24.16.0`. Gunakan Node 22 untuk menyamakan dengan CI.                                                                        |
| npm                              | Mesin audit lokal `11.13.0`; dependency dipasang dari lockfile dengan `npm ci`.                                                                                                      |
| React / React DOM                | `19.3.1`                                                                                                                                                                             |
| Vite                             | `8.4.1`; plugin React `6.3.1`                                                                                                                                                        |
| Express                          | `4.22.3` terkunci; `package.json` menyatakan rentang `^4.21.2`.                                                                                                                      |
| PostgreSQL driver                | `pg 8.23.1` terkunci; `package.json` menyatakan rentang `^8.13.1`.                                                                                                                   |
| Autentikasi dan keamanan backend | `bcryptjs 2.4.3`, `jsonwebtoken 9.0.3`, `helmet 8.3.0`, `express-rate-limit` sesuai lockfile server.                                                                                 |
| Database                         | Compose menyediakan `postgres:16-alpine`; laporan tes lokal mencatat PostgreSQL `17.12`. Versi database Supabase production tidak dinyatakan sebagai fakta runtime dalam README ini. |
| Browser test                     | Playwright `1.65.2` dan Chromium melalui konfigurasi Playwright.                                                                                                                     |

## 5. Arsitektur Sistem

```mermaid
flowchart LR
    Browser[Browser pengguna]
    Vite[Vite React SPA<br/>lokal]
    Vercel[Vercel<br/>frontend dan rewrite /api]
    Express[Express API<br/>Railway]
    PgLocal[(PostgreSQL lokal<br/>atau Docker Compose)]
    Supabase[(Supabase PostgreSQL<br/>target database terkonfigurasi)]
    Files[(Filesystem lampiran<br/>ATTACHMENT_DIR)]

    Browser --> Vite
    Vite -->|/api melalui proxy lokal| Express
    Browser --> Vercel
    Vercel -->|/api/* sesuai vercel.json| Express
    Express -->|DATABASE_URL| PgLocal
    Express -->|DATABASE_URL pada hosting| Supabase
    Express --> Files
```

Pada lingkungan lokal, Vite mem-proxy permintaan `/api` ke Express pada port 4000. Pada konfigurasi Vercel yang tersimpan di repository, path `/api/*` ditulis ulang ke host Railway yang dikonfigurasi dan route lain diarahkan ke SPA. Express menggunakan `pg` dan `DATABASE_URL`; source tidak menunjukkan integrasi Supabase Auth, Supabase REST API, atau Supabase Storage secara langsung.

Diagram menggambarkan konfigurasi source, bukan bukti bahwa semua layanan cloud aktif, tersambung, atau memiliki konfigurasi production yang telah diverifikasi.

## 6. Struktur Folder Project

```text
.
├── src/                         # Frontend React
│   ├── auth/                    # Akses halaman dan role frontend
│   ├── components/              # Komponen UI bersama
│   ├── pages/admin/             # Halaman Admin
│   ├── pages/petugas/           # Dashboard, jadwal, pemeriksaan, tindak lanjut
│   ├── pages/karyawan/          # Beranda dan histori pribadi
│   └── utils/                   # Utilitas frontend
├── server/
│   ├── src/                     # Express API, autentikasi, kalkulasi, ekspor
│   ├── migrations/              # Migration SQL 000–007
│   └── test/                    # Unit, integration, dan browser E2E
├── docs/                        # Panduan, API, deployment, audit, test plan
├── .github/workflows/ci.yml     # GitHub Actions CI
├── deploy/                      # Konfigurasi Nginx untuk Docker frontend
├── scripts/                     # Skrip operasional pendukung
├── Dockerfile                   # Build frontend dan Nginx
├── server/Dockerfile            # Image API
├── compose.yaml                 # PostgreSQL, API, dan frontend lokal
├── vercel.json                  # Rewrite API dan fallback SPA
├── package.json                 # Script dan dependency frontend/root
└── server/package.json          # Script dan dependency backend
```

## 7. Prasyarat Instalasi

- Git.
- Node.js 22 (sesuai versi CI dan Docker) dan npm.
- PostgreSQL 16 atau lebih baru untuk setup lokal yang mengikuti Compose.
- Hak membuat database dan role lokal PostgreSQL saat menyiapkan database bersih.
- Browser modern. Playwright E2E memerlukan browser Chromium.
- Alternatif: Docker Engine dan Docker Compose plugin untuk menjalankan stack container.

## 8. Clone Repository

```powershell
git clone https://github.com/taufanh673-hash/monitoring_gizi.git
Set-Location monitoring_gizi
```

Repository memerlukan akses GitHub yang sesuai jika visibilitas akses berubah.

## 9. Instalasi Dependency

Dari root repository, pasang dependency frontend dan backend terpisah sesuai dua lockfile:

```powershell
npm ci
npm ci --prefix server
```

Jangan menghapus atau membuat ulang lockfile hanya untuk instalasi biasa. Dockerfile frontend dan backend juga memakai `npm ci`.

## 10. Konfigurasi Environment

Salin template backend sebelum menjalankan API:

```powershell
Copy-Item server/.env.example server/.env
```

Edit `server/.env` agar `DATABASE_URL` menunjuk ke **database lokal** yang memang akan digunakan. Jangan menjalankan migrasi jika URL masih mengarah ke Supabase, Railway, atau database remote lain.

| Variabel                   | Lokasi              |                  Wajib | Fungsi / nilai yang diharapkan                                                                                                                           |
| -------------------------- | ------------------- | ---------------------: | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`             | `server/.env`       |                     Ya | URL PostgreSQL yang digunakan API, migration runner, dan seeder. Untuk setup lokal, host harus lokal. Jangan masukkan URL production ke README atau Git. |
| `JWT_SECRET`               | `server/.env`       |                     Ya | Secret penandatanganan sesi, minimal 32 karakter; buat nilai lokal sendiri dan gunakan secret manager untuk hosting.                                     |
| `PORT`                     | `server/.env`       |                  Tidak | Port API; default source 4000.                                                                                                                           |
| `CORS_ORIGIN`              | `server/.env`       |                  Tidak | Origin frontend yang diizinkan; lokal biasanya `http://localhost:5173`. Hosting harus memakai origin frontend yang tepat.                                |
| `COOKIE_SECURE`            | `server/.env`       |                  Tidak | `false` untuk HTTP lokal; `true` untuk HTTPS production. Cookie juga memakai `HttpOnly`, `SameSite=Lax`, dan masa berlaku delapan jam.                   |
| `ATTACHMENT_DIR`           | `server/.env`       |                  Tidak | Direktori lampiran; default `server/uploads` dari source, `/app/uploads` pada Docker API. Storage persisten di Railway belum diverifikasi.               |
| `BOOTSTRAP_ADMIN_EMAIL`    | `server/.env`       |               Opsional | Diisi hanya saat membuat Admin pertama pada database bersih.                                                                                             |
| `BOOTSTRAP_ADMIN_PASSWORD` | `server/.env`       |               Opsional | Diisi bersama email bootstrap; minimal 12 karakter. Hapus nilainya setelah Admin dibuat.                                                                 |
| `BOOTSTRAP_ADMIN_NAME`     | `server/.env`       |               Opsional | Nama tampilan bootstrap; default `Administrator`.                                                                                                        |
| `VITE_BASE_PATH`           | Root environment    |               Opsional | Prefix path frontend; default `/`, dibaca oleh `vite.config.js`.                                                                                         |
| `VITE_API_URL`             | `.env.example` root | Tidak/ belum digunakan | Ada di template, tetapi source frontend saat audit memakai path `/api` secara langsung dan Vite proxy; variabel ini tidak mengubah target API saat ini.  |
| `CRUD_TEST_DATABASE_URL`   | Tes saja            |               Opsional | Mengaktifkan integration test PostgreSQL. Test memiliki guard target lokal `127.0.0.1:55432/monitor_gizi_crud_test`; jangan arahkan ke production.       |
| `E2E_TEST_DATABASE_URL`    | Tes saja            |              Untuk E2E | Database khusus Playwright; global setup memasukkan akun dan data dummy. Gunakan database lokal terisolasi yang ditetapkan konfigurasi tes.              |
| `E2E_TEST_JWT_SECRET`      | Tes saja            |              Untuk E2E | Secret test lokal minimal 32 karakter; jangan gunakan secret production.                                                                                 |

### Role lokal untuk migration 007

Migration `007_storage_cleanup_jobs_security.sql` memeriksa privilege role PostgreSQL Supabase `anon` dan `authenticated`. Pada PostgreSQL lokal biasa, buat role kompatibilitas non-login berikut di **database/server lokal** sebelum migration jika role tersebut belum ada. Migration tidak membuat role ini sendiri.

```sql
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN;
  END IF;
END
$$;
```

Jalankan SQL ini hanya pada instalasi lokal yang Anda kelola. Role tersebut bukan akun login aplikasi.

## 11. Database Migration

Migration dijalankan berurutan oleh `server/src/migrate.js` dan dicatat dalam `schema_migrations`. Versi yang sudah tercatat dilewati. Migration runner membaca `DATABASE_URL`; pastikan target lokal sebelum menjalankan `npm run db:migrate`.

| Versi | File                                      | Fungsi                                                                                                                                                         |
| ----- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 000   | `000_core_schema.sql`                     | Skema inti, tabel organisasi, akun/role, audit, jadwal, pemeriksaan, pengukuran, hasil, tindak lanjut, lampiran, indeks, dan trigger audit/aturan.             |
| 001   | `001_foundation.sql`                      | Data dasar role, permission, pemetaan role-permission, unit contoh, dan jabatan. Tidak membuat Admin atau karyawan contoh.                                     |
| 002   | `002_allow_zero_draft_measurements.sql`   | Mengizinkan nilai nol tersimpan di draft; validasi tinggi/berat positif tetap berlaku saat finalisasi.                                                         |
| 003   | `003_calculation_completeness_metric.sql` | Menambahkan kode hasil kalkulasi `data_completeness` ke CHECK constraint.                                                                                      |
| 004   | `004_immutable_rule_versions.sql`         | Menegakkan ketidakberubahan versi aturan setelah diterbitkan melalui trigger.                                                                                  |
| 005   | `005_core_query_indexes.sql`              | Menambahkan indeks pendukung query jadwal, akun, dan versi aturan.                                                                                             |
| 006   | `006_storage_cleanup_jobs.sql`            | Menambahkan outbox `storage_cleanup_jobs` dan indeks untuk retry penghapusan file lampiran.                                                                    |
| 007   | `007_storage_cleanup_jobs_security.sql`   | Mengaktifkan RLS pada outbox cleanup dan mencabut akses tabel/sequencenya dari role API Supabase. Migration ini bukan konfigurasi RLS seluruh tabel kesehatan. |

### Prasyarat database lokal

1. Buat database lokal, misalnya `monitor_gizi`, melalui pgAdmin atau PostgreSQL.
2. Isi `server/.env` dengan koneksi database tersebut.
3. Pastikan role lokal yang diperlukan migration 007 sudah ada (lihat bagian sebelumnya).
4. Jalankan migration secara eksplisit setelah memeriksa target database.

```powershell
npm run db:migrate
npm run db:seed
```

Perintah di atas dijalankan dari root repository dan memakai `DATABASE_URL` dari `server/.env`.

## 12. Seeder dan Bootstrap Admin

`npm run db:seed` tidak membuat akun default. Tanpa variabel bootstrap, seeder melaporkan bahwa tidak ada akun bootstrap yang dikonfigurasi. Migration 001 menyiapkan role serta data dasar, bukan kredensial.

Untuk membuat Admin pertama pada database lokal yang bersih:

1. Isi `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD`, dan opsional `BOOTSTRAP_ADMIN_NAME` di `server/.env`.
2. Pastikan password minimal 12 karakter dan email valid.
3. Jalankan `npm run db:seed` setelah migration.
4. Hapus nilai bootstrap dari `.env` setelah akun dibuat.

Password disimpan sebagai hash bcrypt. Jika username sudah ada, seeder tidak mengganti password atau role akun tersebut.

## 13. Menjalankan Aplikasi Secara Lokal

Setelah dependency, PostgreSQL, role lokal, migration, dan akun Admin lokal disiapkan, jalankan API dan frontend pada dua terminal terpisah dari root project.

Terminal 1 — API:

```powershell
npm run server:dev
```

Terminal 2 — frontend:

```powershell
npm run dev
```

Buka `http://localhost:5173`. Vite mengirim `/api` ke `http://localhost:4000`. Endpoint health API adalah `http://localhost:4000/api/health`.

### Alternatif Docker Compose

Compose menjalankan PostgreSQL, API, dan Nginx frontend. Nilai `POSTGRES_PASSWORD` bawaan file Compose hanya untuk pengembangan lokal; ganti jika memakai Compose di jaringan bersama.

```powershell
docker compose up --build -d
docker compose exec api node src/migrate.js
docker compose exec api node src/seed.js
```

Frontend tersedia pada `http://localhost:8080`. Compose memakai volume bernama untuk database dan upload. Migration/seed tetap harus dijalankan secara eksplisit.

## 14. Pengujian

Script berikut tercantum di `package.json` root/server. Test tidak boleh diarahkan ke Supabase atau database production.

### Build frontend

```powershell
npm run build
```

### Unit dan integration server

```powershell
npm run test:server
```

Script menjalankan `node --test` untuk `authSecurity`, `calculationService`, `privacy`, ekspor, dan `crudLifecycle.integration`. Integration PostgreSQL hanya berjalan jika `CRUD_TEST_DATABASE_URL` memenuhi guard database lokal. Tanpa variabel tersebut, integration suite dilewati; unit test tetap dapat berjalan.

Integration lifecycle menulis fixture ke database uji dan meninggalkan beberapa audit record karena audit bersifat append-only. Gunakan database khusus test, bukan database pengembangan yang berisi data penting.

### Browser E2E

```powershell
npm run test:e2e
```

E2E memakai Playwright Chromium, menjalankan server/frontend lokal, dan **menulis data dummy** ke database yang ditentukan `E2E_TEST_DATABASE_URL`. Siapkan database test terisolasi, `E2E_TEST_JWT_SECRET`, dan browser Chromium terlebih dahulu. Jangan memakai database aplikasi aktif. Global setup tidak dimaksudkan untuk database production.

Konfigurasi Playwright saat ini memeriksa target tepat `127.0.0.1:55432/monitor_gizi_crud_test`; fixture E2E dan audit login dapat tertinggal di database tersebut. Siapkan database test terpisah sesuai guard di `server/test/e2e/globalSetup.js`.

Tidak ada script bernama `test:unit` atau `test:integration` yang terpisah; pembagian test berada pada file yang dipanggil oleh `test:server`.

### Bukti tes yang tersedia

Laporan audit terbaru di repository mencatat 47 tes server lulus, 5 tes Playwright lulus, dan build berhasil pada database PostgreSQL lokal khusus pengujian. Browser E2E mencakup login/portal role serta satu alur pembuatan jadwal sampai draft. Angka tersebut adalah bukti lokal yang tercatat dalam [laporan pengujian sinkronisasi jadwal](docs/audit/21_schedule_examination_sync_test_report.md), bukan status CI GitHub atau bukti production. Finalisasi dengan aturan klinis representatif belum diverifikasi pada rangkaian tersebut.

## 15. Continuous Integration — GitHub Actions

Workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml) berjalan pada `push` dan `pull_request`. Job frontend melakukan checkout, menyiapkan Node 22, `npm ci`, `npm audit --audit-level=high`, dan `npm run build`. Job backend memasang dependency server, menjalankan `npm audit`, memeriksa sintaks beberapa file server dengan `node --check`, dan menjalankan `npm run test:server`.

Workflow saat ini tidak menjalankan `npm run test:e2e` dan tidak menyediakan service PostgreSQL untuk integration test. Karena itu workflow tersebut tidak membuktikan browser E2E atau integration test database dijalankan di CI. Hasil run GitHub Actions terbaru tidak diverifikasi saat README ini diaudit.

## 16. Deployment: Vercel, Railway, dan Supabase

Konfigurasi repository menunjukkan target arsitektur berikut; bagian ini **bukan konfirmasi bahwa deployment production saat ini berhasil atau siap digunakan**.

### Frontend — Vercel

- Root project frontend adalah repository root.
- Build command: `npm run build`; output: `dist`.
- `vercel.json` mengarahkan `/api/*` ke host Railway yang telah ditulis dalam konfigurasi dan mengarahkan route SPA lain ke `index.html`.
- Periksa ulang domain API, TLS, domain frontend, dan cookie `Secure` di dashboard Vercel sebelum rilis. Jangan simpan credential di variable frontend yang akan masuk ke bundle.

### Backend — Railway

- Backend berada di folder `server/` dan menyediakan `server/Dockerfile`; Docker image menjalankan `node src/index.js` pada port 4000.
- Environment backend setidaknya memerlukan `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGIN`, dan `COOKIE_SECURE=true` pada HTTPS. Atur `ATTACHMENT_DIR` pada storage persisten jika lampiran digunakan.
- Migration dijalankan sebagai langkah release terkontrol melalui `node src/migrate.js`, setelah backup, pemeriksaan migration ledger, dan persetujuan yang diperlukan. Jangan otomatis menjalankan migration ke target production hanya dengan mengikuti README.
- Persistent volume Railway untuk lampiran tidak terkonfirmasi dari source repository.

### Database — Supabase PostgreSQL

- Aplikasi backend menggunakan driver PostgreSQL `pg` dengan `DATABASE_URL`; tidak ditemukan SDK Supabase langsung di jalur aplikasi.
- Simpan `DATABASE_URL` hanya sebagai secret environment backend, jangan di frontend, dokumentasi, issue, atau Git.
- Cek migration ledger, backup/restore, versi skema, grants/RLS, dan koneksi role runtime sebelum deployment. Migration 006–007 di repository tidak dinyatakan telah diterapkan ke production.

Status deployed SHA Railway, build/alias Vercel, grants production, migration ledger production, dan storage persisten harus diverifikasi terpisah. Lihat [panduan deployment dan pemulihan](docs/deployment.md) serta [checklist keamanan pra-deployment](docs/audit/16_security_deployment_checklist.md). Audit kesiapan saat ini menilai production **NOT READY**; lihat [laporan kesiapan production](docs/audit/09_production_readiness_report.md).

## 17. Keamanan, Autentikasi, RBAC, dan Privasi

- Login memakai username/email dan password. Hash bcrypt digunakan untuk akun baru; verifier juga mengenali format scrypt lama.
- Sesi menggunakan JWT dalam cookie `HttpOnly`, `SameSite=Lax`, masa berlaku delapan jam, dan atribut `Secure` dikendalikan oleh `COOKIE_SECURE`.
- Backend menerapkan autentikasi dan middleware role. Frontend navigation bukan pengganti otorisasi server.
- Karyawan hanya membaca data pribadi berdasarkan keterkaitan akun. Agregat yang mengandung data kesehatan memakai minimum cohort lima; kelompok kategori kecil dapat disembunyikan.
- CSV menetralkan formula injection; ekspor file memakai attachment response dan header perlindungan. Petugas dan Karyawan memiliki cakupan ekspor yang berbeda.
- Migration 007 mengaktifkan RLS hanya untuk tabel internal `storage_cleanup_jobs`. Jangan menganggap seluruh tabel kesehatan telah memiliki policy RLS. Jalur aplikasi saat ini mengakses data melalui Express.
- Laporan audit mencatat bahwa grants production, role runtime, TLS, `Secure` cookie/CORS, backup, dan persistent storage masih memerlukan verifikasi. Lihat [audit keamanan](docs/audit/05_security_audit.md) dan [checklist pra-deployment](docs/audit/16_security_deployment_checklist.md).
- Data dan laporan aplikasi adalah pemantauan, bukan diagnosis medis. Akses harus diberikan sesuai kewenangan dan kebijakan perusahaan.

## 18. Status Implementasi dan Verifikasi

| Area                           | Status source                                              | Bukti verifikasi yang tersedia                                                                                   | Belum dapat disimpulkan                                                                                                    |
| ------------------------------ | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Autentikasi dan role           | Diimplementasikan                                          | Tes server dan Playwright untuk login/portal role tercatat lulus.                                                | Seluruh matriks endpoint/object-level access belum diuji menyeluruh.                                                       |
| Jadwal dan antrean pemeriksaan | Diimplementasikan                                          | Integration dan Playwright lokal menguji jadwal masa depan, peserta aktif, filter, draft, dan fallback dropdown. | Finalisasi dan monitoring lengkap pasca-finalisasi belum dibuktikan oleh laporan terakhir.                                 |
| Mesin kalkulasi                | Diimplementasikan pada service                             | Unit test kalkulasi tercatat.                                                                                    | Threshold klinis/risk/anomali memerlukan persetujuan; finalisasi end-to-end dengan rule representatif belum terverifikasi. |
| Ekspor CSV/PDF/ZIP             | Diimplementasikan                                          | Generator/file route, security test dan unduhan role-based diuji lokal.                                          | Kesesuaian angka dengan data production dan beban dataset besar belum diverifikasi.                                        |
| Lampiran                       | Upload dan penghapusan memakai filesystem backend          | Tes lokal terhadap file sintetik, integritas metadata dan retry tercatat.                                        | Persistensi Railway, backup berkas, dan seluruh skenario upload production belum diverifikasi.                             |
| CI                             | Workflow dikonfigurasi                                     | Definisi pipeline dapat diperiksa dalam `.github/workflows/ci.yml`.                                              | Status run CI terbaru tidak diperiksa.                                                                                     |
| Deployment                     | Target Vercel/Railway/Supabase tergambar dalam konfigurasi | Konfigurasi lokal seperti `vercel.json` dan Dockerfile tersedia.                                                 | Deployed commit SHA, migration/grants production, storage volume, backup, dan readiness belum dibuktikan.                  |

## 19. Dokumentasi Pendukung

Tautan relatif berikut mengarah ke file yang tersedia di repository:

- [Panduan pengguna Petugas dan Karyawan](docs/user-guide.md)
- [Panduan Admin](docs/admin-guide.md)
- [Ringkasan API](docs/api.md)
- [Konfigurasi aturan kalkulasi](docs/rule-config.md)
- [Panduan deployment, backup, dan restore](docs/deployment.md)
- [Rencana pengujian](docs/test-plan.md)
- [Ringkasan audit NutriCare](docs/audit/00_audit_summary.md)
- [Audit dan traceability sistem](docs/audit/01_system_audit_report.md)
- [Audit keamanan](docs/audit/05_security_audit.md)
- [Laporan kesiapan production](docs/audit/09_production_readiness_report.md)
- [Audit security/deployment](docs/audit/16_security_deployment_checklist.md)
- [Audit ekspor](docs/audit/16_export_feature_audit.md)
- [Laporan implementasi ekspor](docs/audit/17_export_implementation_report.md)
- [Laporan tes ekspor](docs/audit/18_export_test_report.md)
- [Audit sinkronisasi jadwal](docs/audit/20_schedule_examination_sync_audit.md)
- [Laporan tes sinkronisasi jadwal](docs/audit/21_schedule_examination_sync_test_report.md)

## 20. Keterbatasan dan Risiko yang Belum Diverifikasi

- Keputusan pemilik aturan untuk threshold klinis, skor risiko, SLA tindak lanjut, dan metode anomali tetap diperlukan sebelum aturan valid diterbitkan.
- Finalisasi pemeriksaan bergantung pada rule version yang efektif dan data pengukuran yang valid. Alur ini belum diverifikasi end-to-end dengan fixture final representatif dalam laporan pengujian terbaru.
- Sebagian pengujian berjalan lokal. Keberhasilan tes tidak membuktikan seluruh route, peran, dan skenario data sudah teruji.
- Storage lampiran menggunakan filesystem backend; volume persisten serta backup pada Railway belum dibuktikan. Tidak ada migrasi ke Supabase Storage pada source yang diaudit.
- Production grants/RLS, migration ledger, backup/restore, deployed SHA, monitoring, kapasitas, dan UAT masih memerlukan konfirmasi. Laporan kesiapan menandai production **NOT READY**.
- Aplikasi mendukung metric yang tersedia pada skema; metric seperti protein, karbohidrat, lemak, asupan cairan, atau rekomendasi terstruktur tidak boleh diasumsikan tersedia tanpa perubahan dan persetujuan requirement.
- Token JWT yang telah diterbitkan tidak memiliki mekanisme pencabutan server-side; token berakhir sesuai masa berlaku cookie/token. Evaluasi kebutuhan revocation/session versioning sebelum production.
- Tidak ada nama personal pengembang, pembimbing, atau kontak resmi yang terverifikasi di source. Lengkapi data identitas tersebut sesuai ketentuan kampus/perusahaan sebelum menyerahkan README final.

## Informasi Pengembang

- **Nama aplikasi:** NutriCare — Sistem Pemantauan Gizi Karyawan
- **Konteks proyek:** Magang Industri PT Mifa Bersaudara
- **Pengembang/peserta magang:** perlu dilengkapi dengan nama resmi pemilik deliverable.
- **Pembimbing/kontak:** perlu dikonfirmasi sebelum publikasi.
- **Repository:** [monitoring_gizi](https://github.com/taufanh673-hash/monitoring_gizi)

## Operasional Tambahan

Skrip perubahan password akun tersedia di [`scripts/change-account-password.ps1`](scripts/change-account-password.ps1). Lampiran default tersimpan di `server/uploads`; folder ini dan file `.env` diabaikan Git. Jangan commit file environment, dump/backup database, data karyawan, atau lampiran.

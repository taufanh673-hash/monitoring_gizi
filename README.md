# Pantauan Gizi Karyawan

Sistem React/Vite, Express, dan PostgreSQL untuk tiga role: Admin, Petugas Gizi, dan Karyawan. Bagian Petugas Gizi mendukung jadwal, draft pemeriksaan, pengukuran, lampiran, histori, dashboard, dan tindak lanjut.

## Prasyarat

- Node.js 22 atau lebih baru
- PostgreSQL 16+ lokal dan Node.js yang tersedia di terminal

## Menyiapkan database dan akun lokal

Pastikan PostgreSQL lokal aktif. Jika database `monitor_gizi` belum ada, buat melalui pgAdmin. Lalu jalankan dari folder proyek:

```powershell
if (-not (Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
npm install
npm --prefix server install
npm run db:migrate
npm run db:seed
```

Migrasi membuat tabel yang dibutuhkan API dan aman dijalankan ulang: migrasi yang telah tercatat dilewati. Seed tidak membuat akun atau data karyawan contoh secara otomatis.

Jika database kosong dan belum memiliki Admin, isi `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` (minimal 12 karakter), dan `BOOTSTRAP_ADMIN_NAME` di `server/.env`, lalu jalankan `npm run db:seed`. Kredensial tidak dicetak dan akun yang sudah ada tidak diubah. Hapus nilai bootstrap dari `.env` setelah akun berhasil dibuat.

## Menjalankan aplikasi

Jalankan API dan frontend di dua terminal, dari folder proyek.

Terminal 1 — API:

```powershell
npm run server:dev
```

Terminal 2 — frontend:

```powershell
npm run dev
```

Buka `http://localhost:5173`. Proxy Vite meneruskan `/api` ke API lokal pada port 4000. API memakai `DATABASE_URL` dari `server/.env`, sehingga UI, API, dan pgAdmin mengakses PostgreSQL lokal yang sama.

## Mengubah kata sandi akun

Gunakan endpoint Admin agar kata sandi di-hash dengan bcrypt dan perubahan tercatat di audit:

```powershell
.\scripts\change-account-password.ps1 -AccountId 6
```

Masukkan kredensial Admin saat diminta, lalu kata sandi baru minimal 12 karakter. Ganti `6` dengan ID akun dari database.

## Pengaturan

- Konfigurasi API dan database berada di `server/.env`; jangan masukkan file itu ke Git.
- `.env.example` berisi nilai khusus pengembangan lokal. Ganti `JWT_SECRET` dengan nilai acak minimal 32 karakter sebelum menjalankan lingkungan selain lokal.
- Lampiran pemeriksaan disimpan di `server/uploads` secara default; folder ini diabaikan Git.
- `npm run db:migrate`, `npm run db:seed`, `npm run build`, `npm run server:dev`, dan `npm run server:start` tersedia dari root.
- `npm run test:server` menjalankan unit test keamanan autentikasi/RBAC, kalkulasi, dan perlindungan cohort.

## Dokumentasi tahapan

- [Panduan Petugas dan Karyawan](docs/user-guide.md)
- [Panduan Admin](docs/admin-guide.md)
- [Ringkasan API](docs/api.md)
- [Deployment, backup, dan restore](docs/deployment.md)
- [Konfigurasi aturan kalkulasi](docs/rule-config.md)
- [Rencana pengujian dan status bukti](docs/test-plan.md)

## Docker Compose

Workflow lokal utama tidak menggunakan Docker. Gunakan koneksi PostgreSQL lokal yang sama dengan pgAdmin melalui `server/.env`. File Docker yang tersisa hanya untuk deployment alternatif.

## Batas fungsi pemeriksaan saat ini

Layanan kalkulasi memakai konfigurasi rule berversi dan finalisasi menolak bila aturan resmi belum diterbitkan. Keputusan threshold klinis/risk/SLA (D02) dan anomali (D04) tetap perlu persetujuan pemilik aturan. Dashboard, tindak lanjut, direktori, data master, dan log audit menyediakan CSV, Excel XML `.xls`, serta dialog cetak untuk simpan PDF. Fondasi PostgreSQL dan health check telah diverifikasi lokal; pengujian CRUD dengan akun serta data pemeriksaan uji, dan siklus finalisasi end-to-end masih perlu dilakukan.

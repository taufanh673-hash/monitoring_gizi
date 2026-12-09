# Ringkasan API

Base URL lokal: `http://localhost:4000/api`. Autentikasi memakai cookie `pg_session` HttpOnly (8 jam); browser mengirim cookie dengan kredensial. Respons validasi memakai HTTP 4xx dan objek `{ "message": "..." }`.

| Role | Endpoint | Fungsi |
|---|---|---|
| Publik | `GET /health` | Status API dan koneksi database |
| Publik | `POST /auth/login` | Login dengan `identifier` atau `email` dan `password` |
| Semua role | `GET /auth/me`, `POST /auth/logout`, `GET /notifications` | Sesi dan notifikasi |
| Karyawan | `GET /employee/me/history` | Riwayat milik sendiri |
| Admin | `GET /admin/dashboard?period=YYYY-MM` atau `YYYY` | Agregat organisasi dengan minimum cohort |
| Admin | `GET/POST /admin/rule-versions` | Membaca/menerbitkan versi konfigurasi aturan immutable |
| Admin | `/master/units`, `/master/job-titles`, `/master/employees`, `/master/users`, `/master/audit` | Baca dan CRUD sesuai role/metode yang diizinkan |
| Petugas Gizi | `GET /petugas/dashboard`, `/units`, `/schedules`, `/employees`, `/checks`, `/follow-ups` | Operasional pemeriksaan |
| Petugas Gizi | `POST/PATCH/DELETE /petugas/schedules`, `/checks`, `/follow-ups` | Transaksi, draft, finalisasi, tindak lanjut |
| Petugas Gizi | `/petugas/checks/:id/attachments` dan `/petugas/attachments/:id` | Unggah/lihat/hapus lampiran |

Perubahan operasional yang mengubah data ditulis bersama audit event bila endpoint mendukung transaksi. Endpoint ekspor mencatat format/filter/jumlah baris, sementara file disusun di UI dari data yang sudah dimuat. UI menyediakan CSV, Excel XML `.xls` (dapat dibuka dengan Excel), dan dialog cetak browser untuk menyimpan PDF; server belum menghasilkan XLSX atau PDF secara langsung.

# Rencana Uji dan Bukti

Verifikasi lokal terakhir: 8 Desember 2026. Bukti ini berlaku untuk workspace dan Docker lokal, bukan deployment publik.

## Status implementasi dan traceability

### Status tahapan pemrograman 6–13

| Minggu                             | Cakupan deliverable                                                          | Status berbasis bukti                                                                                                                                                                                                                                                                                                        |
| ---------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 6 — Fondasi aplikasi               | Repo/build/CI, env example, migrasi/seed, login, session, RBAC, master dasar | Arsip PostgreSQL pengguna berhasil dipulihkan ke Docker; enam migrasi berjalan, seed tidak membuat akun/data contoh otomatis. DB memiliki 3 role, 9 izin role, 2 unit, 6 akun total (2 dari arsip dan 4 akun uji), serta 1 profil karyawan uji yang ditautkan ke role Karyawan. Login/session seluruh role lulus smoke test. |
| 7 — Pencatatan pemeriksaan         | Profil/jadwal/form, validasi, histori, lampiran, transaksi/audit             | API dan UI tersedia; DB aktif dan endpoint bisa diakses role yang sesuai. Pemeriksaan masih kosong, sehingga CRUD pemeriksaan end-to-end dan finalisasi belum diuji; finalisasi juga mensyaratkan aturan resmi.                                                                                                              |
| 8 — Mesin perhitungan              | BMI/BMR/TDEE, perubahan berat, WHtR, MA3, slope, anomali, risk score         | Service konfigurabel dan unit test lulus. Belum diuji terhadap DT-01–DT-10 atau parameter klinis yang disetujui.                                                                                                                                                                                                             |
| 9 — Monitoring & algoritma         | Bulanan/tahunan, agregat, drill-down, tren/anomali/risiko, privasi           | Endpoint dan UI tersedia; uji data nyata, performa, dan kontrol akses database belum dilakukan. Cohort kecil disamarkan dan punya unit tests.                                                                                                                                                                                |
| 10 — Tindak lanjut & laporan       | Queue, reminder, catatan aksi, ekspor, audit                                 | Alur queue/in-app reminder/CSV/Excel XML/print-to-PDF tersedia. Kanal reminder (D03) belum diputuskan; ekspor file dibuat di klien, XLSX/PDF server belum ada.                                                                                                                                                               |
| 11 — Quality & security            | Unit/integration/E2E, vulnerability, performance, backup/restore             | 17 unit test lulus; API health 200, sesi anonim dan login salah ditolak 401; image Docker menemukan 0 vulnerability saat npm ci. CI online, integration CRUD terautentikasi, benchmark, dan backup/restore drill belum dilakukan.                                                                                            |
| 12 — UAT & dokumentasi             | UAT, manual, API/deployment docs, release candidate                          | Panduan pengguna/admin/API/deployment tersedia; UAT dan sign-off belum dilakukan.                                                                                                                                                                                                                                            |
| 13 — Deployment & presentasi akhir | Deploy, smoke test, monitoring, backup, presentasi/handover                  | Stack lokal Docker aktif (DB, API, web sehat); halaman web localhost:8080 memberi HTTP 200 dan API health memberi HTTP 200. Ini verifikasi lokal, bukan deployment publik; backup drill, monitoring, dan handover belum selesai.                                                                                             |

### Traceability requirement SRS

| Requirement/SRS                         | Jenis verifikasi                      | Bukti yang tersedia                                                                                                                                                     | Status saat ini                                                                                                   |
| --------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Login, session, role                    | Integration + security negative tests | API cookie HttpOnly, hash bcrypt/scrypt, limiter login; `server/test/authSecurity.test.js`; live login smoke untuk admin/petugas/karyawan dan akses route masing-masing | Login ketiga role dan fitur utama mengembalikan 200; sesi anonim dan login salah ditolak 401                      |
| Migrasi terhadap dump pengguna          | Schema comparison + integration       | Arsip PostgreSQL dipulihkan; enam migrasi 000–005 berjalan; tabel migrasi dan data inti diperiksa                                                                       | Lulus untuk restore dan migrasi lokal; verifikasi siklus backup/restore belum dilakukan                           |
| Master/jadwal/draft/pengukuran/lampiran | Integration + E2E                     | Endpoint dan migrasi/API source; API hidup dengan DB aktif                                                                                                              | CRUD terautentikasi dan alur end-to-end belum dijalankan; DB tidak berisi karyawan/pemeriksaan untuk skenario uji |
| Rumus BMI/BMR/TDEE/WHtR/tren            | Unit                                  | `server/test/calculationService.test.js`                                                                                                                                | Dijalankan lokal; gunakan dataset resmi untuk validasi klinis                                                     |
| Finalisasi dan audit                    | Integration                           | Transaksi finalisasi, versi aturan, constraint/audit trigger                                                                                                            | Belum diuji pada PostgreSQL                                                                                       |
| Minimum cohort Admin                    | Unit + security                       | `server/test/privacy.test.js`                                                                                                                                           | Unit test; sub-five cells, secondary counts, distribution and complementary total suppression                     |
| Dependency vulnerability scan           | Dependency audit                      | Image API/frontend menjalankan `npm ci` dan melaporkan 0 vulnerabilities; GitHub CI menjalankan `npm audit --audit-level=high`                                          | Build Docker lokal tanpa temuan; CI workflow belum dijalankan remote                                              |
| Follow-up/reminder/ekspor               | Integration + E2E                     | Workflow API, pengingat in-app, CSV/Excel XML/print-to-PDF UI                                                                                                           | Belum E2E; D03 transport reminder terbuka; PDF bergantung pada browser pengguna dan XLSX native belum tersedia    |
| Kinerja dan indeks                      | Benchmark                             | Indeks query dan prosedur `EXPLAIN (ANALYZE, BUFFERS)` disiapkan saat dataset tersedia                                                                                  | Belum dijalankan; target perlu disepakati                                                                         |
| Backup/restore dan health               | Operasional                           | `/api/health` 200; ketiga health check Compose sehat; prosedur restore di `deployment.md`                                                                               | Health lulus. Dump pengguna dipulihkan, tetapi drill backup lalu restore terpisah belum dilakukan                 |
| UAT                                     | Acceptance                            | Belum ada berita acara                                                                                                                                                  | Menunggu calon pengguna dan sign-off                                                                              |

## Uji lokal yang dapat dijalankan

```powershell
npm run test:server
npm run build
node --check server/src/index.js
node --check server/src/petugas.js
node --check server/src/migrate.js
node --check server/src/seed.js
```

Untuk setiap requirement Must, tambahkan ID ke tabel ini, tautkan kasus uji unit/integration/E2E/security, dan simpan hasil aktual, tanggal, versi commit, fixture, serta bukti. Jangan menandai lolos hanya dari build.

## Risiko/kriteria yang belum bisa ditutup

- D02/D04 membutuhkan nilai dan persetujuan ahli; uji batas DT-01–DT-10 belum dapat difinalisasi tanpa dataset referensi berotoritas.
- D03 perlu keputusan kanal reminder.
- Data uji karyawan/pemeriksaan, kredensial uji, serta transaksi CRUD terautentikasi dibutuhkan untuk menutup E2E; backup/restore drill dan benchmark masih perlu dilakukan.
- CI GitHub dan deployment belum dapat dianggap berhasil tanpa run remote, kredensial, host target, TLS, monitoring, dan UAT.

# Panduan Admin

## Setup lokal

Lihat [README](../README.md). Salin `server/.env.example` menjadi `server/.env`, pastikan PostgreSQL hidup, lalu jalankan migrasi dan seed. Seed tidak membuat akun bawaan; gunakan akun dari basis data atau bootstrap Admin dengan kredensial yang ditetapkan pengelola.

## Pengelolaan akun dan data

- Buat akun dengan kata sandi minimal 12 karakter; tautkan akun ke karyawan bila diperlukan.
- Tetapkan hanya role yang dibutuhkan. Uji pembatasan akses dengan sesi role yang berbeda.
- Nonaktifkan akun yang tidak lagi digunakan; jangan menghapus histori pemeriksaan.
- Perubahan master dan role dicatat di audit log. Audit log append-only pada skema baru.

## Versi aturan perhitungan

Gunakan halaman **Aturan Perhitungan** setelah pemilik aturan menyetujui parameter resmi. Isi JSON sesuai contoh pada [rule-config.md](rule-config.md), lampirkan persetujuan di catatan proyek, lalu terbitkan tanggal efektif baru. API menolak konfigurasi tidak lengkap dan tidak mengizinkan edit versi yang telah diterbitkan.

Keputusan klinis yang belum ditetapkan: batas BMI, faktor/band skor risiko, SLA tindak lanjut, serta threshold anomali perubahan berat. Jangan menerbitkan placeholder.

## Operasional

Sebelum perubahan versi/deploy, buat backup PostgreSQL. Simpan backup di lokasi terenkripsi dan terpisah dari host aplikasi. Jalankan restore drill pada database uji, bukan database aktif. Catat versi migrasi dan hasil `/api/health`.

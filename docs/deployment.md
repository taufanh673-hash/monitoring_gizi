# Deployment dan Pemulihan

## Menjalankan container lokal

Docker Compose menjalankan PostgreSQL, API, dan frontend Nginx. Siapkan `server/.env` seperti README (JWT secret minimal 32 karakter), lalu:

```powershell
docker compose up --build -d
docker compose exec api node src/migrate.js
docker compose exec api node src/seed.js
```

Buka `http://localhost:8080`; health check API ada di `/api/health`. Volume `pgdata` menyimpan PostgreSQL dan `uploads` menyimpan lampiran. Migrasi dan seed dijalankan eksplisit agar proses start tidak memutasi data diam-diam.

## Konfigurasi sebelum host publik

Gunakan TLS di reverse proxy/hosting, `COOKIE_SECURE=true`, `CORS_ORIGIN` berupa origin frontend yang tepat, kata sandi PostgreSQL/JWT acak dari secret manager, backup terenkripsi di luar host, retensi log yang ditetapkan, dan storage lampiran persisten. Batasi port PostgreSQL ke jaringan privat. Jangan gunakan kredensial pengembangan.

Deployment publik belum dikonfigurasi dari repository ini. API dan PostgreSQL memerlukan host yang sesuai; Docker Compose yang tersedia ditujukan untuk self-hosting sederhana dan belum menjadi high-availability production deployment.

## Backup dan restore uji

Contoh untuk database uji; sesuaikan nama volume/credential untuk lingkungan target. Hindari menimpa database produksi saat latihan.

```powershell
docker compose exec -T db pg_dump -U postgres -Fc monitor_gizi > backup-test.dump
docker compose exec -T db createdb -U postgres monitor_gizi_restore_test
docker compose exec -T db pg_restore -U postgres -d monitor_gizi_restore_test --clean --if-exists < backup-test.dump
```

Periksa tabel, akun, pemeriksaan, relasi lampiran, lalu hapus database uji hanya setelah bukti restore dicatat. File backup berisi data sensitif dan perlu perlindungan akses.

## Gerbang rilis

Lint/build/unit/CI lulus, integrasi terhadap PostgreSQL target, migrasi dan seed terverifikasi, akses RBAC negatif diuji, backup/restore sukses, UAT ditandatangani, D02/D04 disetujui dan aturan valid diterbitkan, secrets/HTTPS/monitoring disiapkan, lalu smoke test dilakukan. Deployment publik belum dijalankan dari workspace ini.

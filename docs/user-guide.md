# Panduan Pengguna

## Masuk dan akses

Gunakan akun yang dibuat Admin. Hak akses ditentukan dari role akun oleh API. Jangan berbagi akun. Keluar melalui menu profil saat selesai.

## Petugas Gizi

1. Buka **Jadwal** untuk melihat atau mengelola periode pemeriksaan unit.
2. Buka **Data Karyawan** untuk mencari karyawan dan meninjau histori yang berwenang.
3. Pilih **Catat Pemeriksaan**, pilih karyawan dan tanggal pemeriksaan, lalu simpan sebagai draft.
4. Isi pengukuran yang tersedia. Nilai kosong berbeda dari angka nol. Lampiran yang didukung adalah JPG, PNG, dan PDF hingga 5 MB.
5. Finalisasi hanya tersedia jika data wajib valid dan terdapat versi aturan yang berlaku. Jika konfigurasi aturan belum disetujui dan diterbitkan, API menolak finalisasi.
6. Tinjau dashboard dan **Tindak Lanjut**. Penyelesaian tindak lanjut memerlukan catatan tindakan.

## Karyawan

Karyawan hanya dapat melihat profil/riwayatnya sendiri. Bila akun belum ditautkan ke data karyawan, hubungi Admin.

## Admin

Admin mengelola unit, karyawan, akun, role, audit, serta konfigurasi versi aturan. Perubahan aturan baru bersifat immutable dan berlaku dari tanggal yang ditentukan; angka ambang wajib berasal dari keputusan Petugas Gizi/pembimbing yang disetujui.

## Catatan

Nilai gizi dalam aplikasi ini merupakan pemantauan, bukan diagnosis medis. Data agregat Admin menggunakan minimum cohort lima; distribusi kategori disembunyikan bila ada kelompok kategori di bawah lima.

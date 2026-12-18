# Panduan Penggunaan NutriCare

Panduan ini menjelaskan penggunaan aplikasi Pantauan Gizi Karyawan (NutriCare) berdasarkan menu dan alur yang tersedia. Aplikasi digunakan untuk mencatat pemeriksaan dan memantau hasil gizi karyawan. Informasi aplikasi merupakan hasil screening, bukan diagnosis atau pengganti konsultasi tenaga kesehatan.

## 1. Masuk dan navigasi

1. Buka alamat aplikasi yang diberikan pengelola.
2. Masukkan username atau email beserta kata sandi yang dibuat Admin.
3. Pilih **Masuk**. Menu yang tampil menyesuaikan peran akun.
4. Untuk mengakhiri sesi, buka menu profil lalu pilih **Keluar**.

Jangan membagikan akun. Gunakan kata sandi pribadi dan hubungi Admin jika akun belum aktif, lupa kata sandi, atau profil karyawan belum ditautkan.

## 2. Panduan Admin

Menu Admin terdiri atas **Dashboard Agregat**, **Data Unit & Karyawan**, **Manajemen Pengguna**, **Versi Aturan Rumus**, **Log Audit Sistem**, dan **Profil Saya**.

### Dashboard Agregat

Pilih periode yang ingin dilihat. Dashboard menampilkan ringkasan organisasi. Data kesehatan individu tidak ditampilkan. Kelompok kecil disamarkan untuk membantu melindungi privasi.

### Mengelola unit dan karyawan

1. Buka **Data Unit & Karyawan**.
2. Pilih tab unit kerja atau karyawan.
3. Gunakan pencarian dan filter status untuk menemukan data.
4. Pilih **Tambah Unit** atau **Tambah Karyawan**, isi formulir, lalu simpan.
5. Untuk memperbarui data, pilih tindakan edit pada baris terkait. Periksa kembali unit, tanggal lahir, jenis kelamin, jabatan, dan status sebelum menyimpan.
6. Template CSV dapat diunduh dari formulir untuk membantu penyiapan data. Tinjau isi berkas sebelum mengimpor atau menggunakannya.

Nonaktifkan data yang tidak lagi digunakan bila masih memiliki hubungan dengan histori. Penghapusan dan pemulihan bergantung pada relasi serta kebijakan data aplikasi.

### Manajemen Pengguna

Admin dapat membuat akun, menautkan akun ke data karyawan, menetapkan salah satu peran, dan mengubah status akun. Pilih peran yang sesuai dengan tugas pemilik akun. Akun Karyawan perlu ditautkan ke data karyawannya agar dapat melihat riwayat sendiri.

### Versi Aturan Rumus

1. Buka **Versi Aturan Rumus** dan tinjau versi yang tersedia.
2. Terbitkan versi baru hanya setelah kategori BMI, ambang anomali, bobot risiko, rentang risiko, SLA, dan kebijakan data yang tidak tersedia disetujui pemilik aturan.
3. Isi konfigurasi JSON yang valid dan tanggal mulai berlaku.
4. Periksa kembali lalu terbitkan. Versi yang sudah diterbitkan tidak dapat diedit. Koreksi dilakukan dengan menerbitkan versi baru.

Jangan menggunakan angka contoh atau placeholder sebagai aturan operasional. Jika tidak ada aturan yang berlaku untuk tanggal pemeriksaan, finalisasi akan ditolak.

### Log Audit Sistem

Gunakan menu ini untuk meninjau aktivitas yang tercatat, misalnya perubahan akun dan data operasional. Log audit bukan tempat untuk mengubah transaksi atau hasil pemeriksaan.

## 3. Panduan Petugas Gizi

Menu Petugas Gizi terdiri atas **Dashboard Operasional**, **Jadwal Pemeriksaan**, **Pemeriksaan Gizi**, **Antrean Tindak Lanjut**, **Direktori & Riwayat**, dan **Profil Saya**.

### Membuat jadwal pemeriksaan

1. Buka **Jadwal Pemeriksaan**, lalu pilih tambah jadwal.
2. Pilih unit, periode, dan tanggal tenggat.
3. Simpan jadwal. Jadwal yang dapat dipakai untuk pencatatan harus berada dalam status yang diterima antrean pemeriksaan, seperti terjadwal atau berjalan.
4. Periksa kembali jadwal dan unitnya sebelum petugas mulai mencatat.

### Mencatat pemeriksaan

1. Buka **Pemeriksaan Gizi**.
2. Pilih jadwal. Daftar karyawan mengikuti unit pada jadwal dan hanya mencakup karyawan aktif.
3. Pilih nama karyawan. Usia saat pemeriksaan ditampilkan otomatis dari tanggal lahir dan tanggal pemeriksaan. Jika browser mendukung suara, aplikasi dapat membacakan nama dan usia. Matikan pilihan **Bacakan nama dan usia saat dipilih** untuk menonaktifkan suara.
4. Masukkan tanggal pemeriksaan dan pengukuran yang tersedia.
   - Tinggi dalam sentimeter.
   - Berat dalam kilogram.
   - Lingkar pinggang dalam sentimeter, jika diukur.
   - Faktor aktivitas, jika tersedia.
5. Isi catatan pemeriksaan bila diperlukan. Gunakan catatan yang relevan dan non-diagnostik.
6. Pilih **Simpan Draft** untuk menyimpan pekerjaan sementara. Draft dapat dibuka kembali dan diperbarui.
7. Periksa identitas dan pengukuran, kemudian pilih **Finalisasi Pemeriksaan**.

Tinggi dan berat harus valid serta lebih besar dari nol untuk finalisasi. Nilai kosong berbeda dari nol. Finalisasi memerlukan versi aturan kalkulasi yang berlaku dan risk score yang dapat dihitung. Pemeriksaan final terkunci untuk menjaga histori hasil.

### Menambahkan lampiran

Simpan draft terlebih dahulu, lalu tambahkan lampiran pada panel **Lampiran Pemeriksaan**. Format yang diterima JPG, PNG, atau PDF dengan ukuran maksimal 5 MB per file. Tinjau bahwa lampiran benar terkait pemeriksaan yang dipilih. Hapus lampiran melalui kontrol hapus pada daftar lampiran jika perlu.

### Melihat hasil dan riwayat

1. Buka **Direktori & Riwayat**.
2. Cari karyawan berdasarkan nama, nomor karyawan, atau unit.
3. Pilih karyawan untuk membuka profil, ringkasan hasil terakhir, grafik tren, dan riwayat pemeriksaan yang dapat diakses.
4. Nilai yang belum tersedia dapat ditampilkan sebagai tanda kosong. Tren memerlukan data historis yang cukup.

Hasil yang tersimpan mengikuti versi aturan yang digunakan pada pemeriksaan. Kategori dan penilaian risiko hanya bermakna sesuai aturan yang telah disetujui.

### Menangani tindak lanjut

1. Buka **Antrean Tindak Lanjut**.
2. Gunakan filter unit, prioritas, atau status untuk mencari kasus.
3. Pilih **Tinjau** untuk melihat prioritas, tenggat, rincian risk score, dan riwayat perubahan.
4. Catat tindakan yang dilakukan pada kolom catatan. Gunakan deskripsi faktual, relevan, dan non-diagnostik.
5. Pilih status tindak lanjut, lalu simpan catatan.

Perubahan status dan catatan membentuk riwayat tindak lanjut serta dicatat dalam audit.

### Dashboard dan ekspor Petugas

Dashboard Operasional dapat difilter menurut periode bulanan atau tahunan, unit, dan kategori BMI. Tabel per unit memiliki tindakan **Lihat karyawan** untuk membuka direktori yang difilter menurut unit. Dashboard menampilkan agregat, progres pemeriksaan, risiko, anomali, dan antrean prioritas.

Gunakan tombol **Ekspor** pada halaman yang menyediakan ekspor. Pilih format serta filter yang diperlukan, lalu unduh berkas. Sebelum membagikan hasil, pastikan penerima berwenang menerima data tersebut. Ekspor dapat memuat informasi kesehatan sesuai jenis laporan dan role.

## 4. Panduan Karyawan

Menu Karyawan mencakup **Beranda & Riwayat Saya** dan **Profil Saya**.

1. Masuk dengan akun yang sudah ditautkan oleh Admin ke data karyawan Anda.
2. Buka **Beranda & Riwayat Saya** untuk melihat ringkasan pemeriksaan final, hasil yang tersedia, tren, dan jadwal berikutnya bila ada.
3. Pilih laporan yang tersedia jika ingin mengekspor informasi pribadi.
4. Buka **Profil Saya** untuk meninjau informasi akun.

Karyawan hanya dapat mengakses riwayat milik akun sendiri. Draft tidak ditampilkan sebagai hasil final. Jika riwayat tidak muncul atau akun belum tertaut, hubungi Admin.

## 5. Pengingat dan notifikasi

Pengingat jadwal yang sudah waktunya diproses muncul sebagai notifikasi dalam aplikasi. Buka menu notifikasi untuk melihat pengingat. Sistem saat ini menggunakan notifikasi dalam aplikasi. Pengiriman melalui email atau WhatsApp tidak dijanjikan oleh panduan ini.

## 6. Jika terjadi masalah

| Masalah | Yang dapat dilakukan |
|---|---|
| Tidak bisa masuk | Pastikan username/email benar dan akun aktif. Hubungi Admin untuk bantuan akun. |
| Menu tidak terlihat | Periksa bahwa akun memiliki peran yang sesuai. |
| Jadwal tidak ada pada form | Periksa filter periode, status jadwal, dan unit yang dipilih. |
| Nama karyawan tidak ditemukan | Pastikan karyawan aktif dan unitnya sama dengan unit jadwal. |
| Usia tidak tampil | Periksa tanggal lahir pada data karyawan dan tanggal pemeriksaan. |
| Usia/nama tidak dibacakan | Pastikan browser mendukung pembacaan suara dan pilihan suara aktif. Gunakan **Bacakan ulang**. |
| Finalisasi ditolak | Baca pesan pada layar. Periksa tinggi, berat, tanggal, kelengkapan indikator risiko, dan versi aturan yang berlaku. Jangan mencoba mengubah data untuk melewati validasi. |
| Lampiran gagal | Pastikan draft sudah disimpan, format JPG/PNG/PDF, ukuran tidak lebih dari 5 MB, dan koneksi tersedia. |
| Data atau halaman gagal dimuat | Simpan pesan error tanpa menyertakan password atau data kesehatan sensitif, lalu sampaikan kepada Admin. |

## 7. Privasi dan penggunaan yang bertanggung jawab

- Data pemeriksaan adalah informasi kesehatan karyawan. Akses dan ekspor hanya untuk kebutuhan kerja yang sah.
- Jangan membagikan tangkapan layar, berkas ekspor, atau lampiran kepada pihak yang tidak berwenang.
- Jangan mencantumkan password, token, atau kredensial dalam catatan pemeriksaan.
- Hasil screening bukan diagnosis medis. Untuk keputusan kesehatan, rujuk kepada tenaga kesehatan yang berwenang.
- Keluar dari aplikasi setelah selesai menggunakan perangkat bersama.

## 8. Batas panduan

Nama menu dan cakupan fitur mengikuti versi source NutriCare yang ditinjau. Ketersediaan halaman dapat bergantung pada role, konfigurasi, data, dan versi aturan yang sedang aktif. Deployment production, akun demo, serta keberhasilan semua alur perlu diverifikasi pada lingkungan yang digunakan.

Dokumen teknis untuk pengelola tersedia pada [Panduan Admin](admin-guide.md), [Ringkasan API](api.md), [Konfigurasi aturan](rule-config.md), dan [Deployment dan pemulihan](deployment.md).

# Panduan Keamanan & Perlindungan Data

Dokumen ini merangkum perlindungan keamanan aplikasi serta langkah wajib sebelum mendorong (push) atau memublikasikan repository ke GitHub.

## Perlindungan yang Sudah Aktif

1. **Perlindungan Database (Supabase & Firestore)**
   - Seluruh tabel Supabase mengaktifkan **Row Level Security (RLS)** dengan kebijakan tolak akses langsung dari browser publik.
   - Seluruh aksi Admin dijalankan lewat fungsi RPC (`SECURITY DEFINER`) yang wajib memvalidasi token sesi aktif di server.
   - Masa berlaku token sesi Admin dibatasi 12 jam di sisi database (`public/schema.sql`), dan sesi browser dibatasi batas diam 30 menit.
   - Pencarian publik kartu anggota tidak menampilkan identitas Admin internal.

2. **Keamanan Sesi & Akses Menu**
   - Token pada mode Supabase disimpan per tab dan selalu diverifikasi ulang ke server saat halaman di-refresh sebelum antarmuka Admin ditampilkan.
   - Mode Firebase memakai sesi per tab sehingga otomatis keluar saat tab atau browser ditutup.
   - Peran Operator/Panitia dibatasi hanya pada pemindaian, antrean, dan pencetakan sertifikat.

3. **Kebersihan Repository (`.gitignore`)**
   - File `.env`, `public/config.json`, kunci privat (`*.pem`, `*.key`, `*credentials*.json`), cadangan lokal, dan hasil ekspor anggota (`*.xlsx`, `*.xls`, `*.csv` kecuali `public/contoh-anggota.csv`) otomatis diabaikan.
   - Seluruh data contoh di `public/schema.sql` dan `public/contoh-anggota.csv` menggunakan data fiktif (tidak memuat identitas pribadi asli).
   - Folder `public/assets/aistudio/` hanya mengizinkan logo aplikasi dan template sertifikat default agar screenshot atau foto pribadi tidak ikut ter-push.

4. **Header Keamanan HTTP (`vercel.json`)**
   - Mengaktifkan `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Strict-Transport-Security`, serta `Permissions-Policy` (kamera hanya diizinkan pada domain sendiri untuk pemindaian QR).

## Daftar Cek Sebelum Push ke GitHub

- Pastikan repository GitHub disetel **Private** bila dipakai khusus internal organisasi.
- Pastikan Anda **tidak pernah** memasukkan `service_role` / `sb_secret_*` ke dalam `config.json` atau kode frontend.
- Segera **ganti password default Admin** setelah instalasi database pertama melalui menu **Pengaturan Sistem → Akun Admin & Password**.
- Bila foto lama, spreadsheet, atau `public/config.json` sempat masuk ke riwayat commit GitHub sebelumnya, hapus file tersebut dari repository GitHub saat melakukan sinkronisasi berikutnya.

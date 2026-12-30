# SHINDOKA — Generator Ijazah & Verifikasi QR Code

Aplikasi web resmi **SHINDOKA** dengan dua tampilan laman (**Laman Umum** dan **Laman Admin**) yang siap di-deploy ke **Vercel** melalui **GitHub**. Seluruh proses rendering ijazah dilakukan di sisi klien menggunakan **HTML5 Canvas** tanpa memanggil API AI saat generate.

## Fitur Utama
- **Laman Umum & Verifikasi Publik (`?no=KODE`)**: Pencarian keaslian ijazah melalui Nomor Ijazah, pemindaian QR Code kamera HP, maupun Nama Lengkap; menampilkan pas foto, data resmi, dan tombol **Lihat / Unduh PDF Ijazah** dari Google Drive.
- **Impor Multi-Sheet Excel & Multi-CSV**: Membaca seluruh sheet file `.xlsx`/`.xls` dan menggabungkan banyak file `.csv` sekaligus, otomatis menormalisasi `qr_key`, `tingkat_sabuk`, dan link Google Drive.
- **Editor Posisi Visual**: Drag & drop, ubah ukuran, dan geser halus tombol panah keyboard (`0.1%`) untuk semua 9 elemen preset SHINDOKA lengkap dengan `autoShrink` dan penyimpanan `localStorage` + IndexedDB.
- **Ekspor Satuan, ZIP Massal & Google Drive**: Unduh PNG/PDF satuan, arsip ZIP PDF (`{Nama}.pdf` / `{Nama} - {No}.pdf`), unggah otomatis ke Google Drive (`drive.file` + izin publik `anyone: reader`), sinkronisasi tabel `public.ijazah` Supabase, dan ekspor `Daftar_Link_Sertifikat_SHINDOKA_YYYY-MM-DD.xlsx`.

## Setup Database Supabase
1. Buat project di [Supabase](https://supabase.com) lalu buka **SQL Editor → New query**.
2. Jalankan seluruh skrip SQL dari file `public/schema_shindoka_ijazah.sql`.
3. Buka **Authentication → Users → Add user → Create new user** untuk membuat akun Email & Password Admin.

## Setup Environment Variables (`.env` / Vercel)
```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-or-publishable-key
VITE_GOOGLE_CLIENT_ID=your-google-oauth-client-id.apps.googleusercontent.com
```

## Deploy ke Vercel dari GitHub
1. Hubungkan repository GitHub ke Vercel (**Framework Preset: Vite** — sudah dilengkapi `vercel.json`).
2. Tambahkan tiga variabel environment di atas pada **Project Settings → Environment Variables**.
3. Pada Google Cloud Console (OAuth Client ID bertipe *Web application*), tambahkan URL Vercel Anda ke **Authorized JavaScript origins**, lalu deploy.

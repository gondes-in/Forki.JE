# FORKI JEPARA — KTA & Sertifikat Digital

Sistem manajemen Kartu Tanda Anggota (KTA), sertifikat lomba/UKT digital, pemindaian QR/barcode, dan antrean cetak meja panitia untuk Pengkab FORKI Kabupaten Jepara.

## Struktur Repository

```text
├── public/
│   ├── assets/
│   │   ├── admin-avatar.svg
│   │   ├── forki-card-template-clean.jpg
│   │   └── aistudio/
│   │       ├── 1000000352_bf104512.png      # Logo resmi aplikasi & favicon
│   │       └── Sertifikat_d541b38d.jpg      # Template sertifikat default
│   ├── config.example.json                  # Contoh konfigurasi Supabase (aman di GitHub)
│   ├── contoh-anggota.csv                   # Template CSV contoh (data fiktif)
│   ├── schema.sql                           # Skema database anggota & autentikasi Supabase
│   ├── schema_certificates.sql              # Skema database sertifikat & antrean cetak
│   └── PANDUAN_INSTALASI.pdf                # Panduan instalasi lengkap
├── src/
│   ├── App.tsx                              # Alur utama, routing peran, & penjaga sesi login
│   ├── types.ts                             # Tipe data TypeScript bersama
│   ├── components/                          # Komponen antarmuka modular
│   │   ├── AuthLanding.tsx                  # Halaman utama & form login Admin
│   │   ├── ParticipantPortal.tsx            # Portal publik verifikasi & unduh sertifikat
│   │   ├── ForkiMembersPanel.tsx            # Data anggota, kelompok perguruan, & perpanjangan KTA
│   │   ├── ForkiCardEditor.tsx              # Editor & impor KTA atlet
│   │   ├── ParticipantTable.tsx             # Data sertifikat, folder event, impor & hapus massal
│   │   ├── PrintQueuePanel.tsx              # Antrean cetak real-time meja panitia
│   │   ├── ScanPrintDesk.tsx                # Meja scan & cetak sertifikat
│   │   ├── TemplateEditor.tsx               # Editor posisi & desain template KTA/sertifikat
│   │   ├── AdminAccountsPanel.tsx           # Manajemen akun Admin
│   │   └── AuditLogPanel.tsx                # Riwayat aktivitas Admin/Panitia
│   └── lib/                                 # Logika inti, layanan data, & unit test (*.test.ts)
│       ├── accessControl.ts                 # Pembatasan hak akses Admin vs Operator/Panitia
│       ├── sessionGuard.ts                  # Aturan batas idle 30 menit & peringatan sesi
│       ├── supabaseClient.ts                # Klien RPC Supabase & verifikasi sesi tab ke server
│       ├── firebase.ts                      # Koneksi Firebase Auth (session-only) & Firestore
│       ├── forkiMemberService.ts            # CRUD, impor, ganti perguruan & perpanjang KTA massal
│       ├── forkiMemberUtils.ts              # Validasi, pengelompokan, & format tanggal Indonesia
│       ├── firestoreService.ts              # Layanan sertifikat, folder event, & antrean cetak
│       ├── queueBroadcast.ts                # Sinkronisasi antrean cetak real-time antar tab/perangkat
│       ├── virtualList.ts                   # Perhitungan virtual scrolling untuk 10.000+ baris
│       ├── spreadsheetParser.ts             # Parser CSV/XLSX murni di sisi klien
│       ├── xlsxExporter.ts                  # Generator file Excel (.xlsx) rapi
│       └── selectionUtils.ts                # Logika pilihan banyak & konfirmasi hapus ketat
├── .gitignore                               # Memblokir secret, config lokal, backup, & lampiran
├── vercel.json                              # Header keamanan HTTP & routing SPA
├── SECURITY.md                              # Daftar cek keamanan data & GitHub
└── package.json
```

## Arsitektur & Algoritma Utama

- **Autentikasi & Penjaga Sesi:** Sesi Admin terikat pada tab aktif (`sessionStorage` terverifikasi ulang ke server pada mode Supabase dan `browserSessionPersistence` pada mode Firebase). Halaman Admin tidak pernah ditampilkan sebelum server mengonfirmasi token valid dan akun masih aktif. Batas tidak aktif otomatis 30 menit dengan peringatan 2 menit sebelumnya.
- **Kontrol Akses (RBAC):** Peran `admin` memiliki akses penuh, sedangkan `panitia` / operator hanya dapat mengakses menu pemindaian, antrean cetak, dan daftar cetak sertifikat.
- **Skalabilitas Data Besar:** Tabel anggota dan sertifikat memakai *virtual scrolling* (`virtualList.ts`) sehingga ribuan hingga puluhan ribu data tetap ringan saat dicari maupun digulir.
- **Pemrosesan Spreadsheet & Dokumen:** Impor/ekspor `.xlsx` dan `.csv` berjalan langsung di browser tanpa mengirim file mentah ke server pihak ketiga.
- **Sinkronisasi Real-Time Antrean:** Menggabungkan listener cloud, `BroadcastChannel` antar tab, serta polling adaptif dengan notifikasi kedatangan antrean baru.

## Menjalankan Secara Lokal

```bash
npm install
# Salin public/config.example.json menjadi public/config.json bila memakai backend Supabase
npm run dev
```

## Deploy ke Vercel dari GitHub (Mode Supabase)

Karena `public/config.json` dikecualikan di `.gitignore`, atur dua **Environment Variables** berikut di **Vercel → Project Settings → Environment Variables** sebelum deploy:

- `VITE_SUPABASE_URL` = Project URL Supabase Anda (`https://...supabase.co`)
- `VITE_SUPABASE_ANON_KEY` = Publishable Key (`sb_publishable_...`) atau Anon Public Key Supabase Anda

Pastikan juga `public/schema.sql` dan `public/schema_certificates.sql` sudah pernah dijalankan di **Supabase → SQL Editor** agar tabel serta akun `admin` tersedia.

## Perintah Pemeriksaan

```bash
npm test       # Menjalankan seluruh unit test di src/lib/*.test.ts
npm run lint   # Memeriksa tipe TypeScript (tsc --noEmit)
npm run build  # Build produksi ke folder dist/
```

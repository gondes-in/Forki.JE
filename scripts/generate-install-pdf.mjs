import fs from 'node:fs';
import path from 'node:path';
import { jsPDF } from 'jspdf';

const doc = new jsPDF({
  orientation: 'portrait',
  unit: 'mm',
  format: 'a4',
});

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN_X = 16;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
let y = 16;

function ensureSpace(neededMm) {
  if (y + neededMm > PAGE_H - 18) {
    doc.addPage();
    y = 18;
  }
}

function drawHeading(text) {
  ensureSpace(14);
  y += 3;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(30, 58, 95); // #1E3A5F
  doc.text(text, MARGIN_X, y);
  y += 2.2;
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.45);
  doc.line(MARGIN_X, y, PAGE_W - MARGIN_X, y);
  y += 6;
}

function drawSubHeading(text) {
  ensureSpace(9);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(text, MARGIN_X, y);
  y += 5;
}

function drawBullet(text, indent = 4) {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  const lines = doc.splitTextToSize(text, CONTENT_W - indent - 4);
  ensureSpace(lines.length * 4.5 + 1.5);
  doc.setFillColor(125, 6, 6);
  doc.circle(MARGIN_X + indent, y - 1.2, 0.85, 'F');
  doc.text(lines, MARGIN_X + indent + 3.5, y);
  y += lines.length * 4.6 + 1.2;
}

function drawNumbered(num, text) {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  const lines = doc.splitTextToSize(text, CONTENT_W - 7);
  ensureSpace(lines.length * 4.6 + 1.8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(30, 58, 95);
  doc.text(`${num}.`, MARGIN_X + 1, y);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(51, 65, 85);
  doc.text(lines, MARGIN_X + 6.5, y);
  y += lines.length * 4.6 + 1.4;
}

function drawCodeBlock(lines) {
  const blockH = lines.length * 4.8 + 8;
  ensureSpace(blockH + 4);
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(MARGIN_X, y - 2, CONTENT_W, blockH, 2.5, 2.5, 'F');
  doc.setFont('courier', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(226, 232, 240);
  let cy = y + 4;
  for (const line of lines) {
    doc.text(line, MARGIN_X + 5, cy);
    cy += 4.8;
  }
  y += blockH + 4;
}

function drawCallout(title, body, tone = 'warn') {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const lines = doc.splitTextToSize(body, CONTENT_W - 10);
  const h = lines.length * 4.4 + 10;
  ensureSpace(h + 4);

  if (tone === 'warn') {
    doc.setFillColor(255, 251, 235);
    doc.setDrawColor(217, 119, 6);
  } else {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(30, 58, 95);
  }
  doc.roundedRect(MARGIN_X, y, CONTENT_W, h, 2, 2, 'F');
  doc.setLineWidth(1.1);
  doc.line(MARGIN_X, y, MARGIN_X, y + h);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(title, MARGIN_X + 5, y + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(tone === 'warn' ? 120 : 51, tone === 'warn' ? 53 : 65, tone === 'warn' ? 15 : 85);
  doc.text(lines, MARGIN_X + 5, y + 10);
  y += h + 5;
}

// =============================================================================
// PAGE 1 — HERO BANNER & BAGIAN 1 + 2
// =============================================================================
doc.setFillColor(30, 58, 95);
doc.roundedRect(MARGIN_X, y, CONTENT_W, 27, 3.5, 3.5, 'F');
doc.setFillColor(125, 6, 6);
doc.roundedRect(MARGIN_X, y + 24.5, CONTENT_W, 2.5, 1, 1, 'F');

doc.setFont('helvetica', 'bold');
doc.setFontSize(17.5);
doc.setTextColor(255, 255, 255);
doc.text('Panduan Instalasi Aplikasi FORKI JEPARA', MARGIN_X + 8, y + 12);

doc.setFont('helvetica', 'normal');
doc.setFontSize(9.8);
doc.setTextColor(226, 232, 240);
doc.text(
  'Instalasi Lengkap Paket Siap Pakai menggunakan Supabase (SQL) & Cloudflare Pages',
  MARGIN_X + 8,
  y + 19.5
);
y += 35;

drawHeading('Bagian 1: Menyiapkan Database di Supabase (Gratis)');

drawSubHeading('1. Buat Akun & Project Supabase');
drawBullet('Buka https://supabase.com lalu login atau daftar menggunakan akun Anda (paket Free).');
drawBullet('Klik New project, pilih organisasi, lalu isi:');
drawBullet('Name: misalnya forki-jepara atau forki-namakota.', 9);
drawBullet('Database Password: buat password yang kuat dan simpan baik-baik.', 9);
drawBullet('Region: pilih Southeast Asia (Singapore) agar akses cepat dari Indonesia.', 9);
drawBullet('Klik Create new project dan tunggu kurang lebih 1-2 menit hingga aktif.');

drawSubHeading('2. Jalankan Skrip Database (schema.sql + skema sertifikat)');
drawBullet('Buka menu SQL Editor di sidebar kiri Supabase -> klik New query.');
drawBullet('Salin seluruh isi schema.sql (atau PANDUAN_SCHEMA_SUPABASE.txt), tempel ke SQL Editor, lalu klik Run hingga muncul status Success.');
drawBullet('Lanjutkan jalankan schema_certificates.sql (atau PANDUAN_SCHEMA_SERTIFIKAT_SUPABASE.txt) untuk mengaktifkan fitur Sertifikat Lomba, Ijazah UKT, dan Antrian Cetak Panitia.');
drawBullet('Skrip ini otomatis membuat semua tabel, fungsi keamanan RLS/RPC, akun Admin default (admin / admin123), serta data contoh awal.');

drawSubHeading('3. Ambil URL dan API Key Supabase');
drawBullet('Buka Project Settings -> Data API: salin Project URL (contoh: https://xxxxxxxxxxxx.supabase.co).');
drawBullet('Buka Project Settings -> API Keys: salin Publishable key (sb_publishable_...) atau anon public key.');

drawCallout(
  'Penting:',
  'Jangan pernah memasukkan service_role / secret key ke aplikasi web. Gunakan hanya Publishable / Anon Public Key.',
  'warn'
);

drawHeading('Bagian 2: Konfigurasi File Aplikasi (config.json)');
drawNumbered(1, 'Buka folder aplikasi siap pakai (dist/).');
drawNumbered(2, 'Buka file config.json menggunakan Notepad atau teks editor, lalu isi dengan URL dan key dari Supabase:');

drawCodeBlock([
  '{',
  '  "supabaseUrl": "https://xxxxxxxxxxxx.supabase.co",',
  '  "supabaseAnonKey": "sb_publishable_xxxxxxxxxxxxxxxxxxxxxxxx"',
  '}',
]);

drawNumbered(3, 'Simpan file config.json. Tidak perlu proses build ulang; aplikasi langsung membaca file tersebut saat dibuka.');

// =============================================================================
// PAGE 2 — BAGIAN 3 & 4 + CATATAN OPERASIONAL
// =============================================================================
doc.addPage();
y = 18;

drawHeading('Bagian 3: Upload ke Cloudflare Pages (Gratis & Unlimited Bandwidth)');
drawNumbered(1, 'Login ke https://dash.cloudflare.com menggunakan akun masing-masing.');
drawNumbered(2, 'Pilih menu Workers & Pages -> Create -> Pages -> Upload assets.');
drawNumbered(3, 'Isi nama project (misalnya forki-jepara) lalu klik Create project.');
drawNumbered(4, 'Tarik (drag & drop) seluruh isi folder dist/ (index.html, config.json, schema.sql, contoh-anggota.csv, PANDUAN_INSTALASI.pdf, dan folder assets/) ke area upload, lalu klik Deploy site.');
drawNumbered(5, 'Web langsung aktif di alamat https://forki-jepara.pages.dev. Di HP, tampilan halaman awal, Kartu Anggota, dan Sertifikat Lomba otomatis konsisten dalam tata letak HP baik pada mode normal maupun mode Situs desktop.');

drawHeading('Bagian 4: Pengaturan Awal Setelah Online');
drawBullet('Portal Peserta (KTA & Sertifikat): Buka alamat utama web atau scan QR. Di tab Kartu Anggota, masukkan No. Registrasi (contoh: A.2026120001) untuk melihat KTA sekaligus memeriksa Sertifikat/Ijazah terkait otomatis. Di tab Sertifikat Lomba, peserta dapat mencari lewat Nama Lengkap atau Kode/No. Sertifikat.');
drawBullet('Login Admin: Klik tombol Login Admin di pojok kanan atas, lalu masuk menggunakan akun default: username admin / password admin123.');
drawBullet('Navigasi Dashboard Admin (Auto-Hide): Panel menu samping admin bersifat auto-hide agar tabel tampil lega tanpa scroll ke samping. Arahkan kursor ke tepi kiri layar atau klik tombol Menu di kiri atas untuk membuka, atau klik ikon Pin untuk menyematkan panel tetap terbuka.');
drawBullet('Segera Ganti Password Admin: Buka Menu -> Pengaturan Sistem -> Akun Admin & Password untuk mengganti password default dengan password baru yang aman serta menambah akun pengurus lain.');
drawBullet('Impor Data Anggota & Sertifikat: Buka Data Anggota untuk impor/ekspor CSV atau Excel, Input & Kartu untuk tambah/edit atlet beserta foto, serta Data Sertifikat untuk impor data sertifikat/ijazah lomba.');
drawBullet('Atur QR & Template: Buka Menu -> Template untuk mengatur desain Kartu Anggota dan Sertifikat, serta Pengaturan Sistem -> QR & Acara untuk mengubah teks label dan kode QR halaman utama.');

drawHeading('Isi Paket Instalasi (Folder dist/)');
drawBullet('index.html & assets/ — File utama aplikasi web FORKI JEPARA siap pakai.');
drawBullet('config.json — Konfigurasi koneksi Supabase (cukup edit file ini).');
drawBullet('schema.sql & schema_certificates.sql — Skrip lengkap tabel, keamanan RLS/RPC, akun Admin default, dan fitur sertifikat.');
drawBullet('contoh-anggota.csv — Contoh format file CSV 6 kolom untuk impor data anggota.');
drawBullet('PANDUAN_INSTALASI.pdf — Dokumen panduan instalasi lengkap ini.');

drawCallout(
  'Catatan Operasional & Keamanan:',
  'Data password Admin disimpan dalam bentuk hash terenkripsi (bcrypt via pgcrypto) dan seluruh akses langsung dari publik ke tabel anggota dikunci dengan Row Level Security (RLS). Peserta hanya dapat mencari data KTA miliknya berdasarkan No. Registrasi serta sertifikat berdasarkan nama/kode. Lakukan ekspor Backup Database (.JSON / .XLSX) secara berkala dari Menu -> Pengaturan Sistem -> Database & Backup, lalu gunakan Refresh Data di pojok kanan atas kapan pun ingin menyinkronkan data terbaru.',
  'info'
);

// Footer on all pages
const pageCount = doc.getNumberOfPages();
for (let i = 1; i <= pageCount; i += 1) {
  doc.setPage(i);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(MARGIN_X, PAGE_H - 13, PAGE_W - MARGIN_X, PAGE_H - 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Aplikasi FORKI JEPARA  •  Paket Instalasi Mandiri (Supabase + Cloudflare Pages)', PAGE_W / 2, PAGE_H - 8.5, {
    align: 'center',
  });
  doc.text(`Hal ${i}/${pageCount}`, PAGE_W - MARGIN_X, PAGE_H - 8.5, { align: 'right' });
}

const outPath = path.resolve(process.cwd(), 'public', 'PANDUAN_INSTALASI.pdf');
const buffer = Buffer.from(doc.output('arraybuffer'));
fs.writeFileSync(outPath, buffer);
console.log(`Generated ${outPath} (${buffer.length} bytes)`);

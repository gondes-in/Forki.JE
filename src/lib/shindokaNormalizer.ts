import type { ShindokaParticipant } from '../types/shindoka';

/**
 * Merapikan teks sel/header: menghapus whitespace awal/akhir serta mengganti spasi ganda/baris baru menjadi satu spasi.
 */
export function normalizeCellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[\r\n\t\u00A0]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Normalisasi kunci header untuk pencocokan kolom yang toleran terhadap huruf besar/kecil, spasi, dan garis bawah.
 */
export function normalizeHeaderKey(header: string): string {
  return normalizeCellText(header)
    .toLowerCase()
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Aturan Normalisasi qr_key:
 * Menghapus spasi di sekitar tanda "/" lalu mengganti sisa spasi dengan "-".
 * Contoh: "68 /071126-JPR/SHINDOKA-JTG/XII/26" -> "68/071126-JPR/SHINDOKA-JTG/XII/26"
 */
export function normalizeQrKey(rawNomor: string): string {
  const cleaned = normalizeCellText(rawNomor);
  if (!cleaned) return '';
  return cleaned.replace(/\s*\/\s*/g, '/').replace(/\s+/g, '-');
}

/**
 * Aturan Normalisasi tingkat_sabuk:
 * - Jika kolom Sabuk sudah mengandung kata "KYU" (case-insensitive), tampilkan huruf kapital apa adanya.
 * - Jika belum, gabungkan menjadi "{SABUK} (KYU {Kyu})" (jika Kyu tersedia).
 */
export function formatTingkatSabuk(sabuk: string, kyu: string): string {
  const cleanSabuk = normalizeCellText(sabuk).toUpperCase();
  const cleanKyu = normalizeCellText(kyu).toUpperCase();
  if (!cleanSabuk && !cleanKyu) return '';
  if (!cleanSabuk) {
    return cleanKyu.includes('KYU') ? cleanKyu : `KYU ${cleanKyu}`;
  }
  if (/\bKYU\b/i.test(cleanSabuk)) {
    return cleanSabuk;
  }
  if (!cleanKyu) {
    return cleanSabuk;
  }
  const numericOrLabelKyu = cleanKyu.replace(/^KYU\s*/i, '').trim();
  return numericOrLabelKyu ? `${cleanSabuk} (KYU ${numericOrLabelKyu})` : cleanSabuk;
}

/**
 * Mengekstrak ID file atau folder Google Drive dari berbagai format URL (/file/d/{ID}, /folders/{ID}, ?id={ID}) maupun ID mentah.
 */
export function extractGoogleDriveFileId(urlOrId: string): string | null {
  const raw = normalizeCellText(urlOrId);
  if (!raw) return null;

  const patterns = [
    /\/file\/d\/([a-zA-Z0-9_-]{10,})/i,
    /\/folders\/([a-zA-Z0-9_-]{10,})/i,
    /\/d\/([a-zA-Z0-9_-]{10,})/i,
    /[?&]id=([a-zA-Z0-9_-]{10,})/i,
  ];
  for (const regex of patterns) {
    const match = raw.match(regex);
    if (match?.[1]) {
      return match[1];
    }
  }

  // Raw Drive file/folder ID fallback
  if (!raw.includes('/') && !raw.includes(' ') && /^[a-zA-Z0-9_-]{15,}$/.test(raw)) {
    return raw;
  }
  return null;
}

/**
 * Mengonversi link/ID pas foto Google Drive ke thumbnail resolusi w800 untuk Canvas & Kartu Verifikasi.
 */
export function getGoogleDrivePhotoThumbnailUrl(urlOrId: string, widthPx = 800): string {
  const raw = normalizeCellText(urlOrId);
  if (!raw) return '';
  const id = extractGoogleDriveFileId(raw);
  if (id) {
    return `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${widthPx}`;
  }
  if (/^https?:\/\//i.test(raw) || raw.startsWith('data:') || raw.startsWith('/')) {
    return raw;
  }
  return '';
}

/**
 * Mengembalikan URL Google Drive untuk dibuka user pada tombol "Lihat / Unduh PDF Ijazah".
 */
export function getGoogleDrivePdfOpenUrl(urlOrId: string): string {
  const raw = normalizeCellText(urlOrId);
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  const id = extractGoogleDriveFileId(raw);
  if (id) {
    return `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`;
  }
  return '';
}

/**
 * Membangun URL verifikasi QR Code lengkap dari Base URL dan qr_key.
 */
export function buildVerificationUrl(baseUrl: string, qrKey: string): string {
  const cleanBase = normalizeCellText(baseUrl).replace(/[?&]+$/, '');
  const cleanKey = normalizeQrKey(qrKey);
  if (!cleanBase) return `?no=${encodeURIComponent(cleanKey)}`;
  const separator = cleanBase.includes('?') ? '&' : '?';
  return `${cleanBase}${separator}no=${encodeURIComponent(cleanKey)}`;
}

/**
 * Membersihkan karakter ilegal pada nama file PDF saat ekspor ZIP atau upload Google Drive.
 */
export function sanitizePdfFilenameBase(name: string): string {
  const stripped = normalizeCellText(name)
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped || 'Peserta_SHINDOKA';
}

/**
 * Menentukan nama file PDF unik untuk setiap peserta:
 * Default: "{Nama}.pdf", dan jika ada nama ganda memakai "{Nama} - {No}.pdf".
 */
export function assignUniquePdfFilenames(
  participants: Pick<ShindokaParticipant, 'id' | 'nama' | 'no'>[]
): Map<string, string> {
  const baseCounts = new Map<string, number>();
  for (const p of participants) {
    const base = sanitizePdfFilenameBase(p.nama).toLowerCase();
    baseCounts.set(base, (baseCounts.get(base) || 0) + 1);
  }

  const usedFilenames = new Set<string>();
  const result = new Map<string, string>();

  participants.forEach((p, idx) => {
    const cleanBase = sanitizePdfFilenameBase(p.nama);
    const hasDuplicateName = (baseCounts.get(cleanBase.toLowerCase()) || 0) > 1;
    const cleanNo = sanitizePdfFilenameBase(p.no || String(idx + 1));

    let candidateBase = hasDuplicateName ? `${cleanBase} - ${cleanNo}` : cleanBase;
    let filename = `${candidateBase}.pdf`;
    let suffix = 2;

    while (usedFilenames.has(filename.toLowerCase())) {
      candidateBase = `${cleanBase} - ${cleanNo} (${suffix})`;
      filename = `${candidateBase}.pdf`;
      suffix += 1;
    }

    usedFilenames.add(filename.toLowerCase());
    result.set(p.id, filename);
  });

  return result;
}

/**
 * Mengganti placeholder {Nama Kolom} pada template elemen teks masked (ujian_info & tanggal_terbit).
 */
export function formatTemplateText(template: string, row: ShindokaParticipant): string {
  const replacements: Record<string, string> = {
    'no': row.no,
    'nomor ijazah': row.nomorIjazah,
    'nama': row.nama,
    'tempat tanggal lahir': row.ttl,
    'ttl': row.ttl,
    'alamat': row.alamat,
    'tanggal ujian': row.tanggalUjian,
    'pengcab': row.pengcab,
    'sabuk': row.sabuk,
    'kyu': row.kyu,
    'tingkat sabuk': row.tingkatSabuk,
    'dikeluarkan': row.dikeluarkan,
    'pada tanggal': row.padaTanggal,
  };

  return template
    .replace(/\{([^}]+)\}/g, (_full, token: string) => {
      const normalized = normalizeHeaderKey(token);
      if (normalized in replacements) {
        return replacements[normalized] || '';
      }
      const extraMatch = Object.entries(row.extraColumns || {}).find(
        ([k]) => normalizeHeaderKey(k) === normalized
      );
      return extraMatch ? extraMatch[1] : '';
    })
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+,/g, ',')
    .replace(/^di\s+/i, '')
    .trim();
}

import type { CsvParticipantInput, Participant } from '../types';

/**
 * Strict 8-column header list for Data Sertifikat Excel/CSV export & import template.
 */
export const CERTIFICATE_EXPORT_HEADERS = [
  'Kode / Barcode',
  'Nama Peserta',
  'Asal Instansi',
  'Kategori Lomba',
  'Predikat / Juara',
  'Nomor Sertifikat',
  'Nama Event',
  'Penyelenggara',
] as const;

function normalizeCertHeaderKey(key: string): string {
  const firstLine = key.split(/[\r\n]+/)[0] || key;
  return firstLine
    .replace(/\(.*?\)/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function cleanCell(raw: unknown, maxLen = 240): string {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Resolve the effective barcode/QR value for a certificate record.
 * Prioritizes Certificate Number as requested ("Kode barcode sertifikat diambilkan dari Nomor sertifikat").
 */
export function resolveCertificateBarcodeValue(p: {
  certificateNumber?: string;
  barcode?: string;
  barcodeKey?: string;
}): string {
  return (
    cleanCell(p.certificateNumber, 160) ||
    cleanCell(p.barcode, 120) ||
    cleanCell(p.barcodeKey, 120)
  );
}

/**
 * Flexible mapper for CSV/Excel certificate import rows.
 * Supports Indonesian headers, snake_case, and English column names.
 */
export function mapCertificateSpreadsheetRow(
  rawRow: Record<string, unknown>
): CsvParticipantInput | null {
  const normalized: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawRow)) {
    const cleanKey = normalizeCertHeaderKey(k);
    if (cleanKey && !(cleanKey in normalized)) {
      normalized[cleanKey] = cleanCell(v, 240);
    }
  }

  const pick = (keys: string[]): string => {
    for (const k of keys) {
      if (normalized[k]) return normalized[k];
    }
    for (const [nk, val] of Object.entries(normalized)) {
      if (val && keys.some((prefix) => nk.startsWith(prefix))) {
        return val;
      }
    }
    return '';
  };

  const name = pick(['namapeserta', 'namalengkap', 'nama', 'name', 'fullname', 'participant']);
  const certificateNumber = pick([
    'nomorsertifikat',
    'nosertifikat',
    'certificatenumber',
    'certnumber',
    'sertifikat',
  ]);
  const rawBarcode = pick([
    'kodebarcode',
    'barcode',
    'kode',
    'code',
    'idpeserta',
    'barcodekey',
  ]);

  const barcode = rawBarcode || certificateNumber;
  if (!name || !barcode) return null;

  return {
    barcode: cleanCell(barcode, 80),
    name: cleanCell(name, 160),
    institution: cleanCell(
      pick(['asalinstansi', 'instansi', 'perguruan', 'dojo', 'kontingen', 'sekolah', 'institution']),
      160
    ),
    category: cleanCell(
      pick(['kategorilomba', 'kategori', 'kelas', 'cabang', 'category']),
      160
    ),
    award: cleanCell(
      pick(['predikatjuara', 'predikat', 'juara', 'peringkat', 'prestasi', 'award']),
      160
    ),
    certificateNumber: cleanCell(certificateNumber || rawBarcode, 120),
    eventName: cleanCell(pick(['namaevent', 'event', 'kejuaraan', 'acara', 'eventname']), 200),
    organizer: cleanCell(pick(['penyelenggara', 'panitia', 'organizer']), 180),
  };
}

function escapeCsvField(value: unknown): string {
  const s = String(value ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Generates strict 8-column RFC-4180 CSV containing only the list of all certificates.
 */
export function buildCertificatesCsvText(participants: Participant[]): string {
  const lines = [CERTIFICATE_EXPORT_HEADERS.map(escapeCsvField).join(',')];
  for (const p of participants) {
    lines.push(
      [
        resolveCertificateBarcodeValue(p),
        p.name || '',
        p.institution || '',
        p.category || '',
        p.award || '',
        p.certificateNumber || '',
        p.eventName || '',
        p.organizer || '',
      ]
        .map(escapeCsvField)
        .join(',')
    );
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

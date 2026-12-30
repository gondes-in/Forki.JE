import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import type { ShindokaParticipant } from '../types/shindoka';
import {
  assignUniquePdfFilenames,
  buildVerificationUrl,
  formatTingkatSabuk,
  normalizeCellText,
  normalizeHeaderKey,
  normalizeQrKey,
} from './shindokaNormalizer';

export interface ParsedSpreadsheetResult {
  participants: ShindokaParticipant[];
  sheetNames: string[];
  skippedRows: number;
}

const KNOWN_HEADER_SET = new Set([
  'no',
  'nomor',
  'nomor ijazah',
  'no ijazah',
  'nama',
  'nama lengkap',
  'tempat tanggal lahir',
  'tempat, tanggal lahir',
  'ttl',
  'alamat',
  'tanggal ujian',
  'tgl ujian',
  'pengcab',
  'sabuk',
  'kyu',
  'tingkat sabuk',
  'dikeluarkan',
  'pada tanggal',
  'link foto',
  'foto drive url',
  'foto url',
  'link sertifikat',
  'link pdf',
  'pdf drive url',
  'pdf url',
]);

function readFieldByAliases(
  normalizedRow: Map<string, string>,
  aliases: string[]
): string {
  for (const alias of aliases) {
    const val = normalizedRow.get(alias);
    if (val !== undefined && val !== '') {
      return val;
    }
  }
  return '';
}

function buildStableParticipantId(qrKey: string, nomorIjazah: string, nama: string, index: number): string {
  if (qrKey) return `shindoka_${qrKey}`;
  if (nomorIjazah) return `shindoka_${normalizeQrKey(nomorIjazah)}`;
  return `shindoka_row_${index + 1}_${nama.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
}

export function mapRawRowsToParticipants(
  rawRows: Array<{ record: Record<string, unknown>; sheetName?: string }>
): { participants: ShindokaParticipant[]; skippedRows: number } {
  const participants: ShindokaParticipant[] = [];
  const seenKeyCounts = new Map<string, number>();
  let skippedRows = 0;

  rawRows.forEach(({ record, sheetName }, idx) => {
    const normalizedMap = new Map<string, string>();
    const extraColumns: Record<string, string> = {};

    for (const [rawHeader, rawVal] of Object.entries(record)) {
      const cleanHeader = normalizeCellText(rawHeader);
      if (!cleanHeader || cleanHeader.startsWith('__EMPTY')) continue;
      const cleanVal = normalizeCellText(rawVal);
      const normKey = normalizeHeaderKey(cleanHeader);
      normalizedMap.set(normKey, cleanVal);
      if (!KNOWN_HEADER_SET.has(normKey)) {
        extraColumns[cleanHeader] = cleanVal;
      }
    }

    const nama = readFieldByAliases(normalizedMap, ['nama', 'nama lengkap']);
    const nomorIjazah = readFieldByAliases(normalizedMap, ['nomor ijazah', 'no ijazah']);
    const no = readFieldByAliases(normalizedMap, ['no', 'nomor']) || String(participants.length + 1);

    if (!nama && !nomorIjazah) {
      skippedRows += 1;
      return;
    }

    const rawQrKey = normalizeQrKey(nomorIjazah || `${no}-${nama}`);
    const prevCount = seenKeyCounts.get(rawQrKey) || 0;
    seenKeyCounts.set(rawQrKey, prevCount + 1);
    const uniqueQrKey = prevCount > 0 ? `${rawQrKey}-${prevCount + 1}` : rawQrKey;

    const sabuk = readFieldByAliases(normalizedMap, ['sabuk']);
    const kyu = readFieldByAliases(normalizedMap, ['kyu']);
    const explicitTingkat = readFieldByAliases(normalizedMap, ['tingkat sabuk']);
    const tingkatSabuk = explicitTingkat
      ? formatTingkatSabuk(explicitTingkat, kyu)
      : formatTingkatSabuk(sabuk, kyu);

    const ttl = readFieldByAliases(normalizedMap, [
      'tempat tanggal lahir',
      'tempat, tanggal lahir',
      'ttl',
    ]);
    const alamat = readFieldByAliases(normalizedMap, ['alamat']);
    const tanggalUjian = readFieldByAliases(normalizedMap, ['tanggal ujian', 'tgl ujian']);
    const pengcab = readFieldByAliases(normalizedMap, ['pengcab']);
    const dikeluarkan = readFieldByAliases(normalizedMap, ['dikeluarkan']);
    const padaTanggal = readFieldByAliases(normalizedMap, ['pada tanggal']);

    const fotoDriveUrl = readFieldByAliases(normalizedMap, [
      'link foto',
      'foto drive url',
      'foto url',
    ]);
    const pdfDriveUrl = readFieldByAliases(normalizedMap, [
      'link sertifikat',
      'link pdf',
      'pdf drive url',
      'pdf url',
    ]);

    participants.push({
      id: buildStableParticipantId(uniqueQrKey, nomorIjazah, nama, idx),
      no,
      nomorIjazah,
      qrKey: uniqueQrKey,
      nama,
      ttl,
      alamat,
      tanggalUjian,
      pengcab,
      sabuk,
      kyu,
      tingkatSabuk,
      dikeluarkan,
      padaTanggal,
      fotoDriveUrl,
      pdfDriveUrl,
      extraColumns,
      sourceSheet: sheetName,
      selected: false,
    });
  });

  return { participants, skippedRows };
}

/**
 * Membaca SEMUA sheet dalam satu file Excel (.xlsx / .xls) dan menggabungkannya ke satu tabel peserta.
 */
export async function parseExcelWorkbookAllSheets(
  file: File
): Promise<ParsedSpreadsheetResult> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', raw: false });

  const allRawRows: Array<{ record: Record<string, unknown>; sheetName: string }> = [];
  const loadedSheets: string[] = [];

  for (const sheetName of workbook.SheetNames) {
    const worksheet = workbook.Sheets[sheetName];
    if (!worksheet) continue;
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
      defval: '',
      raw: false,
    });
    if (rows.length > 0) {
      loadedSheets.push(sheetName);
      for (const record of rows) {
        allRawRows.push({ record, sheetName });
      }
    }
  }

  const { participants, skippedRows } = mapRawRowsToParticipants(allRawRows);
  return {
    participants,
    sheetNames: loadedSheets,
    skippedRows,
  };
}

/**
 * Membaca satu atau banyak file .csv sekaligus dan menggabungkannya menjadi satu tabel peserta.
 */
export async function parseMultipleCsvFiles(files: File[]): Promise<ParsedSpreadsheetResult> {
  const allRawRows: Array<{ record: Record<string, unknown>; sheetName: string }> = [];
  const fileNames: string[] = [];

  for (const file of files) {
    const text = await file.text();
    const parsed = Papa.parse<Record<string, unknown>>(text, {
      header: true,
      skipEmptyLines: 'greedy',
      transformHeader: (h) => normalizeCellText(h),
    });

    fileNames.push(file.name);
    for (const record of parsed.data || []) {
      allRawRows.push({ record, sheetName: file.name });
    }
  }

  const { participants, skippedRows } = mapRawRowsToParticipants(allRawRows);
  return {
    participants,
    sheetNames: fileNames,
    skippedRows,
  };
}

/**
 * Membaca gabungan file .xlsx / .xls / .csv yang diunggah pengguna.
 */
export async function parseUploadedSpreadsheetFiles(
  fileList: File[]
): Promise<ParsedSpreadsheetResult> {
  const excelFiles = fileList.filter((f) => /\.(xlsx|xls|xlsm)$/i.test(f.name));
  const csvFiles = fileList.filter((f) => /\.csv$/i.test(f.name));

  const combinedParticipants: ShindokaParticipant[] = [];
  const sheetNames: string[] = [];
  let skippedRows = 0;

  for (const excelFile of excelFiles) {
    const res = await parseExcelWorkbookAllSheets(excelFile);
    combinedParticipants.push(...res.participants);
    sheetNames.push(...res.sheetNames.map((s) => `${excelFile.name}:${s}`));
    skippedRows += res.skippedRows;
  }

  if (csvFiles.length > 0) {
    const csvRes = await parseMultipleCsvFiles(csvFiles);
    combinedParticipants.push(...csvRes.participants);
    sheetNames.push(...csvRes.sheetNames);
    skippedRows += csvRes.skippedRows;
  }

  return {
    participants: combinedParticipants,
    sheetNames,
    skippedRows,
  };
}

/**
 * Mengekspor Excel Daftar Link Sertifikat SHINDOKA berisi seluruh kolom asli + Link Foto, Link Sertifikat, Nama File PDF, dan URL Verifikasi QR.
 */
export function exportDaftarLinkXlsx(
  participants: ShindokaParticipant[],
  verifyBaseUrl: string
): string {
  const filenameMap = assignUniquePdfFilenames(participants);

  const exportRows = participants.map((p) => {
    const row: Record<string, string> = {
      No: p.no,
      'Nomor Ijazah': p.nomorIjazah,
      Nama: p.nama,
      'Tempat Tanggal Lahir': p.ttl,
      Alamat: p.alamat,
      'Tanggal Ujian': p.tanggalUjian,
      Pengcab: p.pengcab,
      Sabuk: p.sabuk,
      Kyu: p.kyu,
      Dikeluarkan: p.dikeluarkan,
      'Pada Tanggal': p.padaTanggal,
      'Tingkat Sabuk': p.tingkatSabuk,
      'Nama File PDF': filenameMap.get(p.id) || `${p.nama}.pdf`,
      'Link Foto': p.fotoDriveUrl,
      'Link Sertifikat': p.pdfDriveUrl,
      'URL Verifikasi QR': buildVerificationUrl(verifyBaseUrl, p.qrKey),
    };

    for (const [extraKey, extraVal] of Object.entries(p.extraColumns || {})) {
      if (!(extraKey in row)) {
        row[extraKey] = extraVal;
      }
    }
    return row;
  });

  const worksheet = XLSX.utils.json_to_sheet(exportRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Daftar Link SHINDOKA');

  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  const filename = `Daftar_Link_Sertifikat_SHINDOKA_${yyyy}-${mm}-${dd}.xlsx`;

  XLSX.writeFile(workbook, filename);
  return filename;
}

/**
 * Mengunduh file contoh Excel SHINDOKA untuk membantu pengguna menyiapkan format kolom.
 */
export function downloadSampleShindokaExcel(): void {
  const sampleRows = [
    {
      No: '1',
      'Nomor Ijazah': '68 /071126-JPR/SHINDOKA-JTG/XII/26',
      Nama: 'MUHAMMAD RIZKY PRATAMA',
      'Tempat Tanggal Lahir': 'Jepara, 14 Mei 2010',
      Alamat: 'Jl. Kartini No. 18, Jepara',
      'Tanggal Ujian': '20 Desember 2026',
      Pengcab: 'Kabupaten Jepara',
      Sabuk: 'BIRU',
      Kyu: '4',
      Dikeluarkan: 'Jepara',
      'Pada Tanggal': '28 Desember 2026',
      'Link Foto': '',
      'Link Sertifikat': '',
    },
    {
      No: '2',
      'Nomor Ijazah': '69 /071126-JPR/SHINDOKA-JTG/XII/26',
      Nama: 'AISYAH PUTRI RAMADHANI',
      'Tempat Tanggal Lahir': 'Kudus, 02 September 2011',
      Alamat: 'Tahunan RT 03 RW 02, Jepara',
      'Tanggal Ujian': '20 Desember 2026',
      Pengcab: 'Kabupaten Jepara',
      Sabuk: 'HIJAU (KYU 5)',
      Kyu: '5',
      Dikeluarkan: 'Jepara',
      'Pada Tanggal': '28 Desember 2026',
      'Link Foto': '',
      'Link Sertifikat': '',
    },
  ];
  const worksheet = XLSX.utils.json_to_sheet(sampleRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Peserta SHINDOKA');
  XLSX.writeFile(workbook, 'Template_Data_Ijazah_SHINDOKA.xlsx');
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getEffectiveForkiStatus,
  getForkiStatusInfo,
  isForkiMemberExpired,
  parseForkiValidUntilDate,
} from './forkiMemberUtils';
import {
  buildCertificatesCsvText,
  CERTIFICATE_EXPORT_HEADERS,
  mapCertificateSpreadsheetRow,
  resolveCertificateBarcodeValue,
} from './certificateUtils';
import { buildCertificatesXlsxBytes } from './xlsxExporter';
import { buildForkiRecapSummary } from './forkiReportSummary';
import { computeQrLogoLayout, generateQrWithLogoDataUrl } from './qrWithLogo';
import { buildBatchCertificatesPdfFilename } from './certificateRenderer';
import type { ForkiMember, Participant } from '../types';

test('parseForkiValidUntilDate parses Indonesian, numeric, and Month-Year formats', () => {
  const idDate = parseForkiValidUntilDate('30 DESEMBER 2028');
  assert.ok(idDate);
  assert.equal(idDate.getFullYear(), 2028);
  assert.equal(idDate.getMonth(), 11);
  assert.equal(idDate.getDate(), 30);

  const isoDate = parseForkiValidUntilDate('2025-01-15');
  assert.ok(isoDate);
  assert.equal(isoDate.getFullYear(), 2025);
  assert.equal(isoDate.getMonth(), 0);
  assert.equal(isoDate.getDate(), 15);

  const dmyDate = parseForkiValidUntilDate('05/08/2026');
  assert.ok(dmyDate);
  assert.equal(dmyDate.getFullYear(), 2026);
  assert.equal(dmyDate.getMonth(), 7);
  assert.equal(dmyDate.getDate(), 5);

  const myDate = parseForkiValidUntilDate('FEBRUARI 2024');
  assert.ok(myDate);
  assert.equal(myDate.getFullYear(), 2024);
  assert.equal(myDate.getMonth(), 1);
  assert.equal(myDate.getDate(), 29); // 2024 leap year
});

test('isForkiMemberExpired & getEffectiveForkiStatus respect exact calendar day boundary', () => {
  const sameDay = new Date(2026, 11, 30, 14, 0, 0);
  const nextDay = new Date(2026, 11, 31, 0, 1, 0);

  assert.equal(isForkiMemberExpired('30 DESEMBER 2026', sameDay), false);
  assert.equal(isForkiMemberExpired('30 DESEMBER 2026', nextDay), true);

  // Stored status 'aktif' automatically flips to 'nonaktif' when expired
  assert.equal(
    getEffectiveForkiStatus({ status: 'aktif', validUntil: '30 DESEMBER 2026' }, nextDay),
    'nonaktif'
  );
  const info = getForkiStatusInfo({ status: 'aktif', validUntil: '30 DESEMBER 2026' }, nextDay);
  assert.equal(info.isExpired, true);
  assert.equal(info.shortLabel, 'Tidak Aktif');
  assert.equal(info.detailLabel, 'Tidak Aktif (Masa berlaku habis)');

  // Future validUntil stays aktif unless manually disabled
  assert.equal(
    getEffectiveForkiStatus({ status: 'aktif', validUntil: '30 DESEMBER 2028' }, nextDay),
    'aktif'
  );
  assert.equal(
    getEffectiveForkiStatus({ status: 'nonaktif', validUntil: '30 DESEMBER 2028' }, nextDay),
    'nonaktif'
  );
});

test('resolveCertificateBarcodeValue prioritizes certificateNumber over barcode', () => {
  assert.equal(
    resolveCertificateBarcodeValue({
      certificateNumber: '001/FORKI-JPR/XII/2026',
      barcode: 'PST001',
      barcodeKey: 'PST001',
    }),
    '001/FORKI-JPR/XII/2026'
  );
  assert.equal(
    resolveCertificateBarcodeValue({
      certificateNumber: '',
      barcode: 'PST002',
      barcodeKey: 'PST002',
    }),
    'PST002'
  );
});

test('mapCertificateSpreadsheetRow maps Indonesian columns and falls back barcode to certificateNumber', () => {
  const mapped = mapCertificateSpreadsheetRow({
    'Nama Peserta': '  Siti Rahmawati  ',
    'Asal Instansi': 'INKAI Jepara',
    'Kategori Lomba': 'Kata Perorangan Putri',
    'Predikat / Juara': 'Juara 1',
    'Nomor Sertifikat': 'CERT/2026/009',
    'Nama Event': 'Kejurkab Jepara 2026',
    Penyelenggara: 'FORKI JEPARA',
  });

  assert.ok(mapped);
  assert.equal(mapped.barcode, 'CERT/2026/009');
  assert.equal(mapped.certificateNumber, 'CERT/2026/009');
  assert.equal(mapped.name, 'Siti Rahmawati');
  assert.equal(mapped.institution, 'INKAI Jepara');
});

test('mapCertificateSpreadsheetRow maps UKT KOTA TEGAL Ijazah Excel columns accurately', () => {
  const row = mapCertificateSpreadsheetRow({
    No: '1',
    'Nomor Ijazah': '292/151126-KTGL/SHINDOKA-JT',
    Nama: 'JIHAN ZULFIA',
    'Tempat Tanggal Lahir': 'Tegal, 15 Mei 2014',
    Alamat: 'SHINDOKA KOTA TEGAL',
    'Tanggal Ujian': '15 NOVEMBER 2026',
    Pengcab: 'SHINDOKA',
    Sabuk: 'COKLAT KYU 1',
    Kyu: '1',
    Dikeluarkan: 'Jepara',
    'Pada Tanggal': '8 Desember 2026',
  });

  assert.ok(row);
  assert.equal(row.barcode, '292/151126-KTGL/SHINDOKA-JT');
  assert.equal(row.certificateNumber, '292/151126-KTGL/SHINDOKA-JT');
  assert.equal(row.name, 'JIHAN ZULFIA');
  assert.equal(row.institution, 'SHINDOKA KOTA TEGAL');
  assert.equal(row.category, 'COKLAT KYU 1');
  assert.equal(row.award, 'Kyu 1');
  assert.equal(row.eventName, 'UKT 15 NOVEMBER 2026');
  assert.equal(row.organizer, 'Jepara, 8 Desember 2026');
});

test('mapCertificateSpreadsheetRow handles pipe-separated Pengcab, home street Alamat, and Excel date serials', () => {
  const piped = mapCertificateSpreadsheetRow({
    'Nomor Ijazah': '300/151126-KTGL/SHINDOKA-JT',
    Nama: 'JIBRIL AL KAUTZAR BARRAQIE',
    Alamat: 'Jl. Merpati No. 12 Tegal',
    'Tanggal Ujian': '46341', // 2026-11-15
    Pengcab: 'SHINDOKA | BIRU',
    Sabuk: '4',
    Kyu: 'Kyu 4',
    Dikeluarkan: 'Jepara',
    'Pada Tanggal': '46364', // 2026-12-08
  });

  assert.ok(piped);
  assert.equal(piped.institution, 'SHINDOKA');
  assert.equal(piped.category, 'BIRU');
  assert.equal(piped.award, 'Kyu 4');
  assert.equal(piped.eventName, 'UKT 15 November 2026');
  assert.equal(piped.organizer, 'Jepara, 8 Desember 2026');
});

test('mapCertificateSpreadsheetRow returns null when name or barcode/certificate/ijazah number is missing', () => {
  assert.equal(mapCertificateSpreadsheetRow({ No: '1', Nama: 'Tanpa Nomor' }), null);
  assert.equal(mapCertificateSpreadsheetRow({ No: '2', 'Nomor Ijazah': '123/ABC' }), null);
});

test('buildCertificatesCsvText and buildCertificatesXlsxBytes output strictly certificate list', () => {
  const sample: Participant[] = [
    {
      barcodeKey: 'PST001',
      eventId: 'acara-utama',
      barcode: 'PST001',
      name: 'Budi Santoso',
      nameLower: 'budi santoso',
      institution: 'INKAI',
      category: 'Kumite -55kg',
      award: 'Juara 1',
      certificateNumber: '012/FORKI/2026',
      eventName: 'Piala Bupati Jepara',
      organizer: 'FORKI Jepara',
      isPrinted: true,
      printCount: 2,
      printedAt: '10/12/2026',
      printedAtDate: null,
      printedByUid: 'u1',
      printedByOfficerId: 'ADMIN',
      printedByName: 'Admin',
      printedBy: 'Admin',
      isDownloaded: true,
      downloadCount: 3,
      downloadedAt: '10/12/2026',
      downloadedAtDate: null,
      isInPrintQueue: false,
      printQueueStatus: 'printed',
      printQueuedAt: '',
      printQueuedAtDate: null,
    },
  ];

  const csv = buildCertificatesCsvText(sample).replace(/^\uFEFF/, '');
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 2);
  assert.equal(lines[0], CERTIFICATE_EXPORT_HEADERS.join(','));
  assert.ok(lines[1].startsWith('012/FORKI/2026,Budi Santoso,INKAI'));

  const xlsxBytes = buildCertificatesXlsxBytes(sample);
  // PK\x03\x04 ZIP header signature
  assert.equal(xlsxBytes[0], 0x50);
  assert.equal(xlsxBytes[1], 0x4b);
  assert.equal(xlsxBytes[2], 0x03);
  assert.equal(xlsxBytes[3], 0x04);
  const decodedText = new TextDecoder().decode(xlsxBytes);
  assert.ok(decodedText.includes('012/FORKI/2026'));
  assert.ok(decodedText.includes('Budi Santoso'));
});

test('buildForkiRecapSummary counts expired validUntil athletes as inactive even if stored status is aktif', () => {
  const base: Omit<ForkiMember, 'memberId' | 'memberKey' | 'name' | 'nameLower' | 'status' | 'validUntil'> = {
    noUrut: 1,
    ttl: 'JEPARA, 01 JANUARI 2005',
    address: 'Kecamatan Tahunan, Jepara',
    perguruan: 'INKAI',
    hasPhoto: false,
    photoUrl: '',
    photoDataUrl: null,
    createdBy: 'admin',
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const members: ForkiMember[] = [
    {
      ...base,
      memberId: 'A.2026120001',
      memberKey: 'A_2026120001',
      name: 'Aktif Atlet',
      nameLower: 'aktif atlet',
      status: 'aktif',
      validUntil: '31 DESEMBER 2099',
    },
    {
      ...base,
      memberId: 'A.2026120002',
      memberKey: 'A_2026120002',
      name: 'Kadaluarsa Atlet',
      nameLower: 'kadaluarsa atlet',
      status: 'aktif',
      validUntil: '01 JANUARI 2020',
    },
    {
      ...base,
      memberId: 'A.2026120003',
      memberKey: 'A_2026120003',
      name: 'Nonaktif Manual',
      nameLower: 'nonaktif manual',
      status: 'nonaktif',
      validUntil: '31 DESEMBER 2099',
    },
  ];

  const summary = buildForkiRecapSummary(members);
  assert.equal(summary.total, 3);
  assert.equal(summary.active, 1);
  assert.equal(summary.inactive, 2);
  assert.equal(summary.perguruanRows[0].active, 1);
  assert.equal(summary.perguruanRows[0].inactive, 2);
});

test('computeQrLogoLayout centers badge within safe ECC-H area and generateQrWithLogoDataUrl returns PNG data URL', async () => {
  const layout = computeQrLogoLayout(640);
  assert.equal(layout.badgeX, Math.round((640 - layout.badgeSize) / 2));
  assert.equal(layout.badgeY, Math.round((640 - layout.badgeSize) / 2));
  const areaRatio = (layout.badgeSize * layout.badgeSize) / (640 * 640);
  assert.ok(areaRatio > 0.03 && areaRatio < 0.08);
  assert.ok(layout.logoMaxWidth > 0 && layout.logoMaxHeight > 0);

  const dataUrl = await generateQrWithLogoDataUrl('https://example.com/?event=forki-jepara&portal=1');
  assert.ok(dataUrl.startsWith('data:image/png;base64,'));
});

test('buildBatchCertificatesPdfFilename sanitizes event slug and embeds participant count and A4 label', () => {
  assert.equal(
    buildBatchCertificatesPdfFilename('kejurkab jepara/2026!', 128),
    'Semua_Sertifikat_kejurkab_jepara_2026_128_Peserta_A4.pdf'
  );
  assert.equal(
    buildBatchCertificatesPdfFilename('', 0),
    'Semua_Sertifikat_FORKI_JEPARA_0_Peserta_A4.pdf'
  );
});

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
  buildMemberTtlMap,
  CERTIFICATE_EXPORT_HEADERS,
  enrichParticipantWithMemberTtl,
  enrichParticipantsWithMemberTtl,
  mapCertificateSpreadsheetRow,
  normalizePersonNameCanonical,
  normalizePersonNameKey,
  resolveCertificateBarcodeValue,
} from './certificateUtils';
import {
  buildCertificateSummary,
  EMPTY_EVENT_FOLDER_LABEL,
  extractCertificateKabupaten,
  mergeCustomEventFolders,
} from './certificateSummary';
import { buildCertificatesXlsxBytes } from './xlsxExporter';
import { buildForkiRecapSummary } from './forkiReportSummary';
import { computeQrLogoLayout, generateQrWithLogoDataUrl } from './qrWithLogo';
import { buildBatchCertificatesPdfFilename } from './certificateRenderer';
import { matrixToSpreadsheetRows, parseDelimitedText } from './spreadsheetParser';
import { readLocalCertTtlMap, saveLocalCertTtlEntries } from './firestoreService';
import {
  clearSavedNavState,
  readSavedNavState,
  resolveTabForRole,
  writeSavedNavState,
} from './navState';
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

test('mapCertificateSpreadsheetRow combines split Tempat Lahir + Tanggal Lahir and round-trips 9 aligned headers', () => {
  const splitRow = mapCertificateSpreadsheetRow({
    'Nomor Ijazah': '77 /071126-JPR/SHINDOKA-JTG/XII/26',
    Nama: 'AIRIN RAMADHANI WIJAYANTO PUTRI',
    'Tempat Lahir': 'PATI',
    'Tanggal Lahir': '42908', // 2017-06-22
    Pengcab: 'SHINDOKA JEPARA',
    Sabuk: 'HIJAU',
    Kyu: '6',
    'Tanggal Ujian': '8 November 2026',
    Dikeluarkan: 'JEPARA',
    'Pada Tanggal': '8 Desember 2026',
  });
  assert.ok(splitRow);
  assert.equal(splitRow.ttl, 'PATI, 22 Juni 2017');
  assert.equal(splitRow.institution, 'SHINDOKA JEPARA');

  const roundTrip = mapCertificateSpreadsheetRow({
    'Nomor Sertifikat / Ijazah': '68 /071126-JPR/SHINDOKA-JTG/XII/26',
    'Nama Peserta': 'PUTRI MUSYFIATUL UMAMI',
    'Tempat / Tanggal Lahir': 'JEPARA, 14 JUNI 2011',
    'Pengcab / Instansi': 'SHINDOKA JEPARA',
    'Sabuk / Kategori': 'COKLAT',
    'Kyu / Predikat': 'Kyu 2',
    'Tanggal Ujian / Event': 'UKT 8 November 2026',
    'Dikeluarkan / Penyelenggara': 'Jepara, 8 Desember 2026',
    'Kode / Barcode': '68 /071126-JPR/SHINDOKA-JTG/XII/26',
  });
  assert.ok(roundTrip);
  assert.equal(roundTrip.ttl, 'JEPARA, 14 JUNI 2011');
  assert.equal(roundTrip.institution, 'SHINDOKA JEPARA');
  assert.equal(roundTrip.category, 'COKLAT');
  assert.equal(roundTrip.award, 'Kyu 2');
  assert.equal(roundTrip.eventName, 'UKT 8 November 2026');
  assert.equal(roundTrip.organizer, 'Jepara, 8 Desember 2026');
});

test('buildMemberTtlMap and enrichParticipantsWithMemberTtl auto-fill empty certificate ttl by normalized athlete name', () => {
  const ttlMap = buildMemberTtlMap([
    { name: '  AIRIN   RAMADHANI WIJAYANTO PUTRI ', ttl: 'PATI, 22 JUNI 2017' },
    { name: 'Tanpa TTL', ttl: '' },
  ]);
  assert.equal(
    ttlMap.get(normalizePersonNameKey('airin ramadhani wijayanto putri')),
    'PATI, 22 JUNI 2017'
  );

  const missingTtl: Partial<Participant> = {
    barcodeKey: '77_JPR',
    name: 'Airin Ramadhani Wijayanto Putri',
    nameLower: 'airin ramadhani wijayanto putri',
    ttl: '',
  };
  const alreadyFilled: Partial<Participant> = {
    barcodeKey: '68_JPR',
    name: 'Airin Ramadhani Wijayanto Putri',
    ttl: 'CUSTOM TTL',
  };

  assert.equal(enrichParticipantWithMemberTtl(missingTtl, ttlMap).ttl, 'PATI, 22 JUNI 2017');
  assert.equal(enrichParticipantWithMemberTtl(alreadyFilled, ttlMap).ttl, 'CUSTOM TTL');

  const batch = enrichParticipantsWithMemberTtl([missingTtl, alreadyFilled], ttlMap);
  assert.equal(batch[0].ttl, 'PATI, 22 JUNI 2017');
  assert.equal(batch[1].ttl, 'CUSTOM TTL');
});

test('buildCertificatesCsvText and buildCertificatesXlsxBytes output strictly 9-column certificate list including TTL', () => {
  const sample: Participant[] = [
    {
      barcodeKey: 'PST001',
      eventId: 'acara-utama',
      barcode: 'PST001',
      name: 'Budi Santoso',
      nameLower: 'budi santoso',
      ttl: 'JEPARA, 10 MEI 2010',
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

  assert.equal(CERTIFICATE_EXPORT_HEADERS.length, 9);
  const csv = buildCertificatesCsvText(sample).replace(/^\uFEFF/, '');
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 2);
  assert.equal(lines[0], CERTIFICATE_EXPORT_HEADERS.map((h) => h).join(','));
  assert.equal(
    lines[1],
    '012/FORKI/2026,Budi Santoso,"JEPARA, 10 MEI 2010",INKAI,Kumite -55kg,Juara 1,Piala Bupati Jepara,FORKI Jepara,012/FORKI/2026'
  );

  const xlsxBytes = buildCertificatesXlsxBytes(sample);
  // PK\x03\x04 ZIP header signature
  assert.equal(xlsxBytes[0], 0x50);
  assert.equal(xlsxBytes[1], 0x4b);
  assert.equal(xlsxBytes[2], 0x03);
  assert.equal(xlsxBytes[3], 0x04);
  const decodedText = new TextDecoder().decode(xlsxBytes);
  assert.ok(decodedText.includes('012/FORKI/2026'));
  assert.ok(decodedText.includes('Budi Santoso'));
  assert.ok(decodedText.includes('JEPARA, 10 MEI 2010'));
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

test('normalizePersonNameCanonical and enrichParticipantWithMemberTtl handle punctuation mismatches', () => {
  assert.equal(normalizePersonNameCanonical("M. Rizki Al-Farizi's"), 'm rizki al farizi s');
  const map = buildMemberTtlMap([
    { name: 'M. RIZKI AL-FARIZI', ttl: 'JEPARA, 03 MARET 2012' },
  ]);
  const enriched = enrichParticipantWithMemberTtl(
    { name: 'M RIZKI AL FARIZI', ttl: '' },
    map
  );
  assert.equal(enriched.ttl, 'JEPARA, 03 MARET 2012');
});

test('extractCertificateKabupaten & buildCertificateSummary aggregate Perguruan, Kecamatan/Kabupaten, and cross-matched TTL', () => {
  assert.equal(
    extractCertificateKabupaten('DS.GELANG, RT 01 RW 02. KEC.KELING, KAB.JEPARA.JAWA TENGAH'),
    'KAB. JEPARA'
  );
  assert.equal(extractCertificateKabupaten('', 'SHINDOKA KOTA TEGAL'), 'KOTA TEGAL');
  assert.equal(extractCertificateKabupaten('', 'SHINDOKA SUKOHARJO'), 'KAB. SUKOHARJO');

  const baseMember: Omit<ForkiMember, 'memberId' | 'memberKey' | 'name' | 'nameLower' | 'ttl' | 'address' | 'perguruan'> = {
    noUrut: 1,
    validUntil: '31 DESEMBER 2028',
    status: 'aktif',
    hasPhoto: false,
    photoUrl: '',
    photoDataUrl: null,
    createdBy: 'admin',
    createdAt: null,
    updatedAt: null,
  };

  const members: ForkiMember[] = [
    {
      ...baseMember,
      memberId: 'A.2026120017',
      memberKey: 'A_2026120017',
      name: 'AIRIN RAMADHANI WIJAYANTO PUTRI',
      nameLower: 'airin ramadhani wijayanto putri',
      ttl: 'PATI, 22 JUNI 2017',
      address: 'DS.GELANG, RT 01 RW 02. KEC.KELING, KAB.JEPARA.JAWA TENGAH',
      perguruan: 'SHINDOKA',
    },
  ];

  const baseCert: Omit<Participant, 'barcodeKey' | 'barcode' | 'name' | 'nameLower' | 'ttl' | 'institution' | 'certificateNumber' | 'organizer'> = {
    eventId: 'acara-utama',
    category: 'HIJAU',
    award: 'Kyu 6',
    eventName: 'UKT 8 November 2026',
    isPrinted: false,
    printCount: 0,
    printedAt: '',
    printedAtDate: null,
    printedByUid: '',
    printedByOfficerId: '',
    printedByName: '',
    printedBy: '',
    isDownloaded: false,
    downloadCount: 0,
    downloadedAt: '',
    downloadedAtDate: null,
    isInPrintQueue: false,
    printQueueStatus: 'none',
    printQueuedAt: '',
    printQueuedAtDate: null,
  };

  const certs: Participant[] = [
    {
      ...baseCert,
      barcodeKey: '77_JPR',
      barcode: '77 /071126-JPR/SHINDOKA-JTG/XII/26',
      certificateNumber: '77 /071126-JPR/SHINDOKA-JTG/XII/26',
      name: 'AIRIN RAMADHANI WIJAYANTO PUTRI',
      nameLower: 'airin ramadhani wijayanto putri',
      ttl: '', // empty on cert row, should resolve from members!
      institution: 'SHINDOKA JEPARA',
      organizer: 'JEPARA, 8 Desember 2026',
      isPrinted: true,
    },
    {
      ...baseCert,
      barcodeKey: '292_TGL',
      barcode: '292/151126-KTGL/SHINDOKA-JT',
      certificateNumber: '292/151126-KTGL/SHINDOKA-JT',
      name: 'JIHAN ZULFIA',
      nameLower: 'jihan zulfia',
      ttl: 'TEGAL, 15 MEI 2014',
      institution: 'SHINDOKA KOTA TEGAL',
      organizer: 'Jepara, 8 Desember 2026',
    },
  ];

  const summary = buildCertificateSummary(certs, members);
  assert.equal(summary.total, 2);
  assert.equal(summary.printed, 1);
  assert.equal(summary.pending, 1);
  assert.equal(summary.withTtl, 2);
  assert.equal(summary.perguruanDetails.length, 2);
  assert.equal(summary.contextByKey.get('77_JPR')?.ttl, 'PATI, 22 JUNI 2017');
  assert.equal(summary.contextByKey.get('77_JPR')?.regionLabel, 'KEC. KELING, KAB. JEPARA');
  assert.equal(summary.contextByKey.get('292_TGL')?.regionLabel, 'KOTA TEGAL');
});

test('mapCertificateSpreadsheetRow reads multi-line, abbreviated, and split Indonesian/English TTL headers', () => {
  const multiline = mapCertificateSpreadsheetRow({
    'Nomor Ijazah': '101/JPR/2026',
    Nama: 'ATLET MULTILINE',
    'Tempat /\nTanggal Lahir': 'JEPARA, 14 JUNI 2011',
  });
  assert.equal(multiline?.ttl, 'JEPARA, 14 JUNI 2011');

  const multilineExample = mapCertificateSpreadsheetRow({
    'Nomor Ijazah': '102/JPR/2026',
    Nama: 'ATLET CONTOH',
    'Tempat, Tgl.\nLahir\nContoh: Jepara, 1 Mei 2010': 'KUDUS, 20 MEI 2012',
  });
  assert.equal(multilineExample?.ttl, 'KUDUS, 20 MEI 2012');

  const combinedAbbrev = mapCertificateSpreadsheetRow({
    'Nomor Ijazah': '103/JPR/2026',
    Nama: 'ATLET SINGKAT',
    'TMPT / TGL LAHIR': 'TEGAL, 41774', // 2014-05-15
  });
  assert.equal(combinedAbbrev?.ttl, 'TEGAL, 15 Mei 2014');

  const tempatDanTgl = mapCertificateSpreadsheetRow({
    'Nomor Ijazah': '104/JPR/2026',
    Nama: 'ATLET DAN',
    'TEMPAT DAN TANGGAL LAHIR': 'PATI, 2017-06-22',
  });
  assert.equal(tempatDanTgl?.ttl, 'PATI, 22 Juni 2017');

  const splitAbbrev = mapCertificateSpreadsheetRow({
    'Nomor Ijazah': '105/JPR/2026',
    Nama: 'ATLET PISAH',
    'Kota Lahir': 'SEMARANG',
    'Tgl. Lhr': '2015-08-17',
  });
  assert.equal(splitAbbrev?.ttl, 'SEMARANG, 17 Agustus 2015');

  const splitGenericTempat = mapCertificateSpreadsheetRow({
    'Nomor Ijazah': '106/JPR/2026',
    Nama: 'ATLET TEMPAT',
    Tempat: 'DEMAK',
    DOB: '42908', // 2017-06-22
  });
  assert.equal(splitGenericTempat?.ttl, 'DEMAK, 22 Juni 2017');

  const splitPlaceDate = mapCertificateSpreadsheetRow({
    'Nomor Ijazah': '107/JPR/2026',
    Nama: 'ATLET ENG',
    'Place of Birth': 'JEPARA',
    'Date of Birth': '10 Januari 2013',
  });
  assert.equal(splitPlaceDate?.ttl, 'JEPARA, 10 Januari 2013');

  const keepNormalYear = mapCertificateSpreadsheetRow({
    'Nomor Ijazah': '108/JPR/2026',
    Nama: 'ATLET TAHUN',
    'T.T.L.': 'JEPARA, 2014',
  });
  assert.equal(keepNormalYear?.ttl, 'JEPARA, 2014');

  const zeroWidthEnriched = enrichParticipantWithMemberTtl(
    { name: 'AIRIN\u200B  RAMADHANI', ttl: '' },
    buildMemberTtlMap([{ name: 'AIRIN RAMADHANI', ttl: 'PATI, 22 JUNI 2017' }])
  );
  assert.equal(zeroWidthEnriched.ttl, 'PATI, 22 JUNI 2017');

  const tempatLahirSlashTgl = mapCertificateSpreadsheetRow({
    'Nomor Ijazah': '109/JPR/2026',
    Nama: 'ATLET SLASH',
    'Tempat Lahir / Tanggal Lahir': 'KUDUS, 11 APRIL 2012',
  });
  assert.equal(tempatLahirSlashTgl?.ttl, 'KUDUS, 11 APRIL 2012');

  const kotaSerialInTanggalLahir = mapCertificateSpreadsheetRow({
    'Nomor Ijazah': '110/JPR/2026',
    Nama: 'ATLET KOTA SERIAL',
    'Tanggal Lahir': 'TEGAL, 41774',
  });
  assert.equal(kotaSerialInTanggalLahir?.ttl, 'TEGAL, 15 Mei 2014');
});

test('matrixToSpreadsheetRows skips multi-cell title banner rows and detects real certificate header row with TTL', () => {
  const matrix: string[][] = [
    ['DAFTAR PESERTA UJIAN KENAIKAN TINGKAT SHINDOKA', '', '', '', '8 NOVEMBER 2026'],
    ['PANITIA PENGKAB FORKI JEPARA', '', 'PERIODE XII'],
    [
      'No',
      'Nomor Ijazah',
      'Nama',
      'Tempat Tanggal Lahir',
      'Alamat',
      'Pengcab',
      'Sabuk',
      'Kyu',
    ],
    [
      '1',
      '77 /071126-JPR/SHINDOKA-JTG/XII/26',
      'AIRIN RAMADHANI WIJAYANTO PUTRI',
      'PATI, 22 JUNI 2017',
      'DS. GELANG, KEC. KELING, KAB. JEPARA',
      'SHINDOKA',
      'HIJAU',
      '6',
    ],
  ];

  const rows = matrixToSpreadsheetRows(matrix);
  assert.equal(rows.length, 1);
  const mapped = mapCertificateSpreadsheetRow(rows[0]);
  assert.ok(mapped);
  assert.equal(mapped.name, 'AIRIN RAMADHANI WIJAYANTO PUTRI');
  assert.equal(mapped.ttl, 'PATI, 22 JUNI 2017');
  assert.equal(mapped.certificateNumber, '77 /071126-JPR/SHINDOKA-JTG/XII/26');
});

test('saveLocalCertTtlEntries and readLocalCertTtlMap persist temporary TTL entries cleanly', () => {
  const backing = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => backing.get(k) ?? null,
    setItem: (k: string, v: string) => {
      backing.set(k, v);
    },
  };

  saveLocalCertTtlEntries(
    [
      { barcodeKey: '77_JPR', ttl: 'PATI, 22 JUNI 2017' },
      { barcodeKey: '88_TGL', ttl: '  ' },
    ],
    mockStorage
  );

  const map = readLocalCertTtlMap(mockStorage);
  assert.equal(map['77_JPR'], 'PATI, 22 JUNI 2017');
  assert.equal('88_TGL' in map, false);
});

test('parseDelimitedText skips top title banner rows in CSV and semicolon-delimited files', () => {
  const csvWithBanner = [
    'DATA PESERTA UJIAN FORKI 2026,REKAPITULASI',
    'No,No Ijazah,Nama,Tempat Tanggal Lahir,Sabuk,Kyu,Pengcab',
    '1,002/FJ/2026,JIHAN ZULFIA,"TEGAL, 15 MEI 2014",HIJAU,5,TEGAL',
  ].join('\n');

  const csvRows = parseDelimitedText(csvWithBanner);
  assert.equal(csvRows.length, 1);
  const mappedCsv = mapCertificateSpreadsheetRow(csvRows[0]);
  assert.equal(mappedCsv?.name, 'JIHAN ZULFIA');
  assert.equal(mappedCsv?.ttl, 'TEGAL, 15 MEI 2014');

  const semiWithBanner = [
    'DAFTAR PESERTA',
    'No;Nomor Ijazah;Nama;Tempat / Tanggal Lahir;Pengcab',
    '1;003/FJ/2026;BUDI SANTOSO;JEPARA, 10 MARET 2015;JEPARA',
  ].join('\n');

  const semiRows = parseDelimitedText(semiWithBanner);
  assert.equal(semiRows.length, 1);
  const mappedSemi = mapCertificateSpreadsheetRow(semiRows[0]);
  assert.equal(mappedSemi?.name, 'BUDI SANTOSO');
  assert.equal(mappedSemi?.ttl, 'JEPARA, 10 MARET 2015');
});

test('navState persists active tab/sub-tab across refresh and respects role boundaries', () => {
  const storeMap = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => storeMap.get(k) ?? null,
    setItem: (k: string, v: string) => {
      storeMap.set(k, v);
    },
    removeItem: (k: string) => {
      storeMap.delete(k);
    },
  };

  assert.equal(readSavedNavState(mockStorage), null);
  assert.equal(resolveTabForRole(null, 'admin'), 'members');
  assert.equal(resolveTabForRole(null, 'panitia'), 'queue');

  writeSavedNavState(
    { activeTab: 'template', templateSubTab: 'certificate', settingsSubTab: 'admin' },
    mockStorage
  );
  const restored = readSavedNavState(mockStorage);
  assert.deepEqual(restored, {
    activeTab: 'template',
    templateSubTab: 'certificate',
    settingsSubTab: 'admin',
  });
  assert.equal(resolveTabForRole(restored, 'admin'), 'template');
  assert.equal(resolveTabForRole(restored, 'panitia'), 'queue');

  clearSavedNavState(mockStorage);
  assert.equal(readSavedNavState(mockStorage), null);
});

test('matrixToSpreadsheetRows handles SHINDOKA Kota Tegal single-cell merged banner + UKT headers', () => {
  const matrix: string[][] = [
    ['SHINDOKA KOTA TEGAL'],
    ['No', 'Nomor Ijazah', 'Nama', 'Tempat Tanggal Lahir', 'Alamat', 'Tanggal Ujian', 'Pengcab'],
    [
      '1',
      '292 /151126-KTGL/SHINDOKA-JTG/XII/26',
      'JIHAN ZULFIA',
      'Tegal, 15 Mei 2014',
      'SHINDOKA KOTA TEGAL',
      '15 NOVEMBER 2026',
      'SHINDOKA',
    ],
  ];

  const rows = matrixToSpreadsheetRows(matrix);
  assert.equal(rows.length, 1);
  const mapped = mapCertificateSpreadsheetRow(rows[0]);
  assert.ok(mapped);
  assert.equal(mapped.name, 'JIHAN ZULFIA');
  assert.equal(mapped.ttl, 'Tegal, 15 Mei 2014');
  assert.equal(mapped.certificateNumber, '292 /151126-KTGL/SHINDOKA-JTG/XII/26');
  assert.equal(mapped.eventName, 'UKT 15 NOVEMBER 2026');
});

test('buildCertificateSummary groups certificates cleanly into normalized event folders', () => {
  const certs: Participant[] = [
    {
      barcodeKey: 'A1',
      eventId: 'acara-utama',
      barcode: '292/KTGL',
      name: 'JIHAN ZULFIA',
      nameLower: 'jihan zulfia',
      ttl: 'Tegal, 15 Mei 2014',
      institution: 'SHINDOKA KOTA TEGAL',
      category: 'KUNING',
      award: 'Kyu 8',
      certificateNumber: '292/KTGL',
      eventName: 'UKT 15 NOVEMBER 2026',
      isPrinted: true,
      printCount: 1,
      printedAt: '',
      printedAtDate: null,
      printedByUid: '',
      printedByOfficerId: '',
      printedByName: '',
      printedBy: '',
      isDownloaded: false,
      downloadCount: 0,
      downloadedAt: '',
      downloadedAtDate: null,
      isInPrintQueue: false,
      printQueueStatus: 'none',
      printQueuedAt: '',
      printQueuedAtDate: null,
    },
    {
      barcodeKey: 'A2',
      eventId: 'acara-utama',
      barcode: '001/SKH',
      name: 'ABDULLAH FAWAZ',
      nameLower: 'abdullah fawaz',
      ttl: '',
      institution: 'SHINDOKA SUKOHARJO',
      category: 'Kuning',
      award: 'Kyu 8',
      certificateNumber: '001/SKH',
      eventName: 'UKT 25 Oktober 2026',
      isPrinted: false,
      printCount: 0,
      printedAt: '',
      printedAtDate: null,
      printedByUid: '',
      printedByOfficerId: '',
      printedByName: '',
      printedBy: '',
      isDownloaded: false,
      downloadCount: 0,
      downloadedAt: '',
      downloadedAtDate: null,
      isInPrintQueue: false,
      printQueueStatus: 'none',
      printQueuedAt: '',
      printQueuedAtDate: null,
    },
    {
      barcodeKey: 'A3',
      eventId: 'acara-utama',
      barcode: '293/KTGL',
      name: 'NURAINI ESTININGTYAS',
      nameLower: 'nuraini estiningtyas',
      ttl: 'Tegal, 01 November 2010',
      institution: 'SHINDOKA KOTA TEGAL',
      category: 'KUNING',
      award: 'Kyu 8',
      certificateNumber: '293/KTGL',
      eventName: 'ukt 15 november 2026',
      isPrinted: false,
      printCount: 0,
      printedAt: '',
      printedAtDate: null,
      printedByUid: '',
      printedByOfficerId: '',
      printedByName: '',
      printedBy: '',
      isDownloaded: false,
      downloadCount: 0,
      downloadedAt: '',
      downloadedAtDate: null,
      isInPrintQueue: false,
      printQueueStatus: 'none',
      printQueuedAt: '',
      printQueuedAtDate: null,
    },
  ];

  const summary = buildCertificateSummary(certs, []);
  assert.equal(summary.eventDetails.length, 2);
  assert.equal(summary.eventDetails[0].label, 'UKT 15 NOVEMBER 2026');
  assert.equal(summary.eventDetails[0].count, 2);
  assert.equal(summary.eventDetails[0].withTtl, 2);
  assert.equal(summary.eventDetails[1].label, 'UKT 25 OKTOBER 2026');
  assert.equal(summary.eventDetails[1].count, 1);
});

test('mergeCustomEventFolders retains empty user folders and deduplicates existing populated ones', () => {
  const populated = buildCertificateSummary(
    [
      {
        barcodeKey: 'E1',
        eventId: 'acara-utama',
        barcode: 'E1',
        certificateNumber: 'E1',
        name: 'SITI AMINAH',
        nameLower: 'siti aminah',
        institution: 'SHINDOKA',
        category: 'Biru',
        award: 'Kyu 6',
        eventName: 'Kejuaraan Bupati Jepara 2026',
        isPrinted: false,
        printCount: 0,
        printedAt: '',
        printedAtDate: null,
        printedByUid: '',
        printedByOfficerId: '',
        printedByName: '',
        printedBy: '',
        isDownloaded: false,
        downloadCount: 0,
        downloadedAt: '',
        downloadedAtDate: null,
        isInPrintQueue: false,
        printQueueStatus: 'none',
        printQueuedAt: '',
        printQueuedAtDate: null,
      },
      {
        barcodeKey: 'E2',
        eventId: 'acara-utama',
        barcode: 'E2',
        certificateNumber: 'E2',
        name: 'BUDI',
        nameLower: 'budi',
        institution: 'SHINDOKA',
        category: 'Kuning',
        award: 'Kyu 8',
        eventName: '',
        isPrinted: false,
        printCount: 0,
        printedAt: '',
        printedAtDate: null,
        printedByUid: '',
        printedByOfficerId: '',
        printedByName: '',
        printedBy: '',
        isDownloaded: false,
        downloadCount: 0,
        downloadedAt: '',
        downloadedAtDate: null,
        isInPrintQueue: false,
        printQueueStatus: 'none',
        printQueuedAt: '',
        printQueuedAtDate: null,
      },
    ],
    []
  ).eventDetails;

  const merged = mergeCustomEventFolders(populated, [
    '  kejuaraan bupati jepara 2026 ',
    'Folder UKT Desember 2026',
    '',
    EMPTY_EVENT_FOLDER_LABEL,
  ]);

  assert.equal(merged.length, 3);
  assert.equal(merged[0].label, 'FOLDER UKT DESEMBER 2026');
  assert.equal(merged[0].count, 0);
  assert.equal(merged[1].label, 'KEJUARAAN BUPATI JEPARA 2026');
  assert.equal(merged[1].count, 1);
  assert.equal(merged[2].label, EMPTY_EVENT_FOLDER_LABEL);
});

test('mapCertificateSpreadsheetRow reads Kegiatan and Turnamen columns as eventName', () => {
  const mapped = mapCertificateSpreadsheetRow({
    'No. Sertifikat': '09/KGT/2026',
    Nama: 'BAGUS PRATAMA',
    'Tempat Tanggal Lahir': 'Jepara, 12 Maret 2012',
    'Nama Kegiatan': 'Piala FORKI Jepara 2026',
  });
  assert.ok(mapped);
  assert.equal(mapped.eventName, 'Piala FORKI Jepara 2026');
  assert.equal(mapped.ttl, 'Jepara, 12 Maret 2012');
});





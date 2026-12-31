import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildIjazahFieldData,
  CERT_HEIGHT,
  CERT_PORTRAIT_HEIGHT,
  CERT_PORTRAIT_WIDTH,
  CERT_WIDTH,
  computeCertificateQrPlacement,
  DEFAULT_IJAZAH_QR_SIZE,
  DEFAULT_IJAZAH_QR_X,
  DEFAULT_IJAZAH_QR_Y,
  extractIjazahExamCity,
  extractIjazahExamDate,
  formatIjazahRank,
  getCertificateDimensions,
  getCertificateOrientationFromBg,
} from './certificateLayout';

test('getCertificateOrientationFromBg detects A4 portrait for ijazah and 1131x1600 image', () => {
  assert.equal(getCertificateOrientationFromBg('ijazah'), 'portrait');
  assert.equal(getCertificateOrientationFromBg('custom', 1131, 1600), 'portrait');
  assert.equal(getCertificateOrientationFromBg('custom', 2480, 1754), 'landscape');
  assert.equal(getCertificateOrientationFromBg('klasik'), 'landscape');
});

test('getCertificateDimensions returns exact A4 dimensions per orientation', () => {
  assert.deepEqual(getCertificateDimensions('portrait'), {
    width: CERT_PORTRAIT_WIDTH,
    height: CERT_PORTRAIT_HEIGHT,
  });
  assert.deepEqual(getCertificateDimensions('landscape'), {
    width: CERT_WIDTH,
    height: CERT_HEIGHT,
  });
});

test('computeCertificateQrPlacement places barcode squarely between left and right signatures without extra label offset', () => {
  const { width, height } = getCertificateDimensions('portrait');
  const p = computeCertificateQrPlacement(width, height, {
    qrX: DEFAULT_IJAZAH_QR_X,
    qrY: DEFAULT_IJAZAH_QR_Y,
    qrSize: DEFAULT_IJAZAH_QR_SIZE,
  });

  // Horizontally centered on calibrated DEFAULT_IJAZAH_QR_X (between ~42% left TTD and ~58% right TTD)
  assert.equal(Math.round(p.boxX + p.boxSize / 2), Math.round((width * DEFAULT_IJAZAH_QR_X) / 100));
  assert.ok(p.boxX / width > 0.43 && (p.boxX + p.boxSize) / width < 0.6);

  // Vertically inside signature row (~80%-90%) and safely above bottom ornate frame (~91%)
  assert.ok(p.boxY / height >= 0.8);
  assert.ok((p.boxY + p.boxSize) / height <= 0.9);
});

test('Ijazah helpers map participant biodata cleanly from Supabase & Excel certificate rows', () => {
  assert.equal(extractIjazahExamDate('UKT 8 November 2026', 'JEPARA, 8 Desember 2026', ''), '8 November 2026');
  assert.equal(extractIjazahExamCity('SHINDOKA KOTA TEGAL', 'Jepara, 8 Desember 2026', ''), 'KOTA TEGAL');
  assert.equal(extractIjazahExamCity('SHINDOKA JEPARA', 'JEPARA, 8 Desember 2026', ''), 'JEPARA');
  assert.equal(formatIjazahRank('HIJAU', 'Kyu 6'), 'HIJAU Kyu / 6');
  assert.equal(formatIjazahRank('COKLAT KYU 1', 'Kyu 1'), 'COKLAT Kyu / 1');

  const fields = buildIjazahFieldData(
    {
      barcode: '77 /071126-JPR/SHINDOKA-JTG/XII/26',
      certificateNumber: '77 /071126-JPR/SHINDOKA-JTG/XII/26',
      name: 'airin ramadhani wijayanto putri',
      ttl: 'Jepara, 12 Mei 2013',
      institution: 'SHINDOKA JEPARA',
      category: 'HIJAU',
      award: 'Kyu 6',
      eventName: 'UKT 8 November 2026',
      organizer: 'JEPARA, 8 Desember 2026',
    },
    {
      eventName: 'Default Event',
      cityAndDate: 'Jepara, 8 Desember 2026',
    }
  );

  assert.equal(fields.certificateNumber, '77 /071126-JPR/SHINDOKA-JTG/XII/26');
  assert.equal(fields.name, 'AIRIN RAMADHANI WIJAYANTO PUTRI');
  assert.equal(fields.ttl, 'JEPARA, 12 MEI 2013');
  assert.equal(fields.pengcab, 'SHINDOKA JEPARA');
  assert.equal(fields.examDate, '8 November 2026');
  assert.equal(fields.examCity, 'JEPARA');
  assert.equal(fields.rank, 'HIJAU Kyu / 6');
  assert.equal(fields.issuedAt, 'JEPARA, 8 Desember 2026');

  const overriddenFields = buildIjazahFieldData(
    {
      barcode: '77 /071126-JPR/SHINDOKA-JTG/XII/26',
      certificateNumber: '77 /071126-JPR/SHINDOKA-JTG/XII/26',
      name: 'airin ramadhani',
      ttl: 'Jepara, 12 Mei 2013',
      institution: 'SHINDOKA JEPARA',
      category: 'HIJAU',
      award: 'Kyu 6',
    },
    {
      eventName: 'Default Event',
      cityAndDate: 'Jepara, 8 Desember 2026',
    },
    { examCity: 'SEMARANG' }
  );
  assert.equal(overriddenFields.examCity, 'SEMARANG');
});

test('mergeWithDefaultLayout preserves visible toggles and fontFamily defaults', async () => {
  const { mergeWithDefaultLayout, SHINDOKA_DEFAULT_FONT_FAMILY } = await import('./shindokaPreset');
  const merged = mergeWithDefaultLayout({
    pas_foto: {
      visible: false,
      centerX: 50,
      centerY: 42,
      width: 14,
      height: 13,
      fit: 'cover',
    },
    nama: {
      x: 40,
      y: 58,
      maxWidth: 48,
      align: 'center',
      fontSizePct: 2.2,
      fontWeight: '700',
      fontFamily: '"Noto Serif", Georgia, serif',
      color: '#111111',
      autoShrink: true,
    },
  });

  assert.equal(merged.pas_foto.visible, false);
  assert.equal(merged.nama.visible, true);
  assert.equal(merged.nama.fontFamily, '"Noto Serif", Georgia, serif');
  assert.equal(merged.ttl.fontFamily, SHINDOKA_DEFAULT_FONT_FAMILY);
  assert.equal(merged.qr_code.visible, true);
});


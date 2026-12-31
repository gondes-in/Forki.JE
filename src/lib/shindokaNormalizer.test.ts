import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignUniquePdfFilenames,
  buildVerificationUrl,
  extractGoogleDriveFileId,
  formatTemplateText,
  formatTingkatSabuk,
  getGoogleDrivePhotoThumbnailUrl,
  normalizeCellText,
  normalizeQrKey,
} from './shindokaNormalizer.ts';
import { DEFAULT_SHINDOKA_LAYOUT } from './shindokaPreset.ts';
import { mapRawRowsToParticipants } from './shindokaSpreadsheet.ts';

test('normalizeCellText trims and collapses double spaces', () => {
  assert.equal(normalizeCellText('  MUHAMMAD   RIZKY\t\nPRATAMA  '), 'MUHAMMAD RIZKY PRATAMA');
  assert.equal(normalizeCellText(null), '');
});

test('normalizeQrKey removes spaces around slashes and replaces other spaces with hyphens', () => {
  assert.equal(
    normalizeQrKey('  68 /071126-JPR/SHINDOKA-JTG/XII/26  '),
    '68/071126-JPR/SHINDOKA-JTG/XII/26'
  );
  assert.equal(
    normalizeQrKey('68 / 071126 JPR / SHINDOKA'),
    '68/071126-JPR/SHINDOKA'
  );
});

test('formatTingkatSabuk formats KYU properly and preserves existing KYU strings', () => {
  assert.equal(formatTingkatSabuk('biru', '4'), 'BIRU (KYU 4)');
  assert.equal(formatTingkatSabuk('hijau (kyu 5)', '5'), 'HIJAU (KYU 5)');
  assert.equal(formatTingkatSabuk('Coklat Kyu 2', ''), 'COKLAT KYU 2');
});

test('Google Drive URL helper extracts ID and builds w800 thumbnail URL', () => {
  const id1 = extractGoogleDriveFileId('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrSt/view?usp=sharing');
  const id2 = extractGoogleDriveFileId('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrSt');
  const id3 = extractGoogleDriveFileId('https://drive.google.com/drive/folders/1FolderXYZ987654321?usp=drive_link');

  assert.equal(id1, '1AbCdEfGhIjKlMnOpQrSt');
  assert.equal(id2, '1AbCdEfGhIjKlMnOpQrSt');
  assert.equal(id3, '1FolderXYZ987654321');
  assert.equal(
    getGoogleDrivePhotoThumbnailUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrSt/view'),
    'https://drive.google.com/thumbnail?id=1AbCdEfGhIjKlMnOpQrSt&sz=w800'
  );
});

test('assignUniquePdfFilenames disambiguates duplicate participant names using No', () => {
  const map = assignUniquePdfFilenames([
    { id: '1', nama: 'Budi: Santoso?', no: '01' },
    { id: '2', nama: 'Budi: Santoso?', no: '02' },
    { id: '3', nama: 'Siti Aminah', no: '03' },
  ]);
  assert.equal(map.get('1'), 'Budi Santoso - 01.pdf');
  assert.equal(map.get('2'), 'Budi Santoso - 02.pdf');
  assert.equal(map.get('3'), 'Siti Aminah.pdf');
});

test('mapRawRowsToParticipants handles optional Drive links and preserves extra columns', () => {
  const { participants, skippedRows } = mapRawRowsToParticipants([
    {
      sheetName: 'Sheet1',
      record: {
        ' No ': ' 12 ',
        'Nomor Ijazah': ' 68 /071126-JPR/SHINDOKA-JTG/XII/26 ',
        'Nama': '  Ahmad   Fauzi ',
        'Tempat Tanggal Lahir': 'Jepara, 10 Mei 2012',
        'Alamat': 'Mlati',
        'Tanggal Ujian': '20 Des 2026',
        'Pengcab': 'Jepara',
        'Sabuk': 'Kuning',
        'Kyu': '7',
        'Dikeluarkan': 'Jepara',
        'Pada Tanggal': '28 Des 2026',
        'Foto_Drive_URL': 'https://drive.google.com/file/d/1PhotoId1234567890/view',
        'link pdf': 'https://drive.google.com/file/d/1PdfId1234567890/view',
        'Dojo Asal': 'Dojo Kartini',
      },
    },
  ]);

  assert.equal(skippedRows, 0);
  assert.equal(participants.length, 1);
  const p = participants[0];
  assert.equal(p.qrKey, '68/071126-JPR/SHINDOKA-JTG/XII/26');
  assert.equal(p.nama, 'Ahmad Fauzi');
  assert.equal(p.tingkatSabuk, 'KUNING (KYU 7)');
  assert.equal(p.fotoDriveUrl, 'https://drive.google.com/file/d/1PhotoId1234567890/view');
  assert.equal(p.pdfDriveUrl, 'https://drive.google.com/file/d/1PdfId1234567890/view');
  assert.equal(p.extraColumns['Dojo Asal'], 'Dojo Kartini');
  assert.equal(
    buildVerificationUrl('https://shindoka.vercel.app', p.qrKey),
    'https://shindoka.vercel.app?no=68%2F071126-JPR%2FSHINDOKA-JTG%2FXII%2F26'
  );
  assert.equal(
    formatTemplateText(DEFAULT_SHINDOKA_LAYOUT.ujian_info.template, p),
    '20 Des 2026 di Jepara'
  );
  assert.equal(
    formatTemplateText(DEFAULT_SHINDOKA_LAYOUT.tanggal_terbit.template, p),
    'Dikeluarkan di Jepara, 28 Des 2026'
  );
});

test('DEFAULT_SHINDOKA_LAYOUT matches calibrated SHINDOKA template coordinates', () => {
  assert.deepEqual(DEFAULT_SHINDOKA_LAYOUT.pas_foto, {
    visible: true,
    centerX: 50.3,
    centerY: 42.6,
    width: 13.7,
    height: 13.3,
    fit: 'cover',
  });
  assert.equal(DEFAULT_SHINDOKA_LAYOUT.nomor_ijazah.y, 35.0);
  assert.equal(DEFAULT_SHINDOKA_LAYOUT.nama.y, 58.1);
  assert.equal(DEFAULT_SHINDOKA_LAYOUT.qr_code.centerX, 52.4);
  assert.equal(DEFAULT_SHINDOKA_LAYOUT.qr_code.centerY, 85.0);
  assert.equal(DEFAULT_SHINDOKA_LAYOUT.qr_code.width, 11.5);
});

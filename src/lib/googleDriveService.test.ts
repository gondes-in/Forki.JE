import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDriveSearchQuery,
  ensureExportFilename,
  formatDriveFileSize,
  getDriveFileBadge,
} from './googleDriveService';

test('buildDriveSearchQuery filters by spreadsheet or image mime types and escapes search text', () => {
  const sheetQuery = buildDriveSearchQuery('spreadsheet', "data '2026'");
  assert.ok(sheetQuery.includes('trashed = false'));
  assert.ok(sheetQuery.includes('application/vnd.google-apps.spreadsheet'));
  assert.ok(sheetQuery.includes('text/csv'));
  assert.ok(sheetQuery.includes("name contains 'data \\'2026\\''"));

  const imgQuery = buildDriveSearchQuery('image');
  assert.ok(imgQuery.includes('trashed = false'));
  assert.ok(imgQuery.includes("mimeType contains 'image/'"));
});

test('formatDriveFileSize formats bytes, KB, and MB cleanly', () => {
  assert.equal(formatDriveFileSize(undefined), '');
  assert.equal(formatDriveFileSize('0'), '');
  assert.equal(formatDriveFileSize('512'), '512 B');
  assert.equal(formatDriveFileSize('2048'), '2 KB');
  assert.equal(formatDriveFileSize('2621440'), '2.5 MB');
});

test('getDriveFileBadge and ensureExportFilename identify Drive file types accurately', () => {
  assert.equal(
    getDriveFileBadge('application/vnd.google-apps.spreadsheet', 'Data Atlet'),
    'Google Sheets'
  );
  assert.equal(
    getDriveFileBadge('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'data.xlsx'),
    'Excel (.xlsx)'
  );
  assert.equal(getDriveFileBadge('image/png', 'template.png'), 'PNG');
  assert.equal(getDriveFileBadge('image/jpeg', 'bg.jpg'), 'JPG');
  assert.equal(
    ensureExportFilename('Data Atlet UKT', 'application/vnd.google-apps.spreadsheet'),
    'Data Atlet UKT.xlsx'
  );
  assert.equal(
    ensureExportFilename('template-batik.png', 'image/png'),
    'template-batik.png'
  );
});

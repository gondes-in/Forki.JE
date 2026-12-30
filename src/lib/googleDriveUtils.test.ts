import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDriveFileQuery,
  buildMultipartRelatedPayload,
  escapeDriveQueryString,
  getDatabaseFileExtensionBadge,
  resolveDownloadedDriveFilename,
} from './googleDriveUtils.ts';

test('escapeDriveQueryString escapes backslashes and single quotes', () => {
  assert.equal(escapeDriveQueryString("forki'jepara\\test"), "forki\\'jepara\\\\test");
});

test('buildDriveFileQuery scopes images vs database files properly', () => {
  const imgQuery = buildDriveFileQuery({ folderId: "folder'1", search: 'sertif', category: 'images' });
  assert.match(imgQuery, /trashed = false/);
  assert.match(imgQuery, /mimeType contains 'image\/'/);
  assert.match(imgQuery, /'folder\\'1' in parents/);
  assert.match(imgQuery, /name contains 'sertif'/);

  const dbQuery = buildDriveFileQuery({ category: 'database', search: 'anggota' });
  assert.match(dbQuery, /application\/json/);
  assert.match(dbQuery, /application\/vnd\.google-apps\.spreadsheet/);
  assert.match(dbQuery, /name contains '\.xlsx'/);
  assert.match(dbQuery, /name contains 'anggota'/);
});

test('resolveDownloadedDriveFilename appends .xlsx for native Google Spreadsheets', () => {
  assert.equal(
    resolveDownloadedDriveFilename('Data Atlet Forki', 'application/vnd.google-apps.spreadsheet'),
    'Data Atlet Forki.xlsx'
  );
  assert.equal(
    resolveDownloadedDriveFilename('backup.json', 'application/json'),
    'backup.json'
  );
});

test('getDatabaseFileExtensionBadge formats database and spreadsheet badges', () => {
  assert.equal(
    getDatabaseFileExtensionBadge('Rekap Atlet', 'application/vnd.google-apps.spreadsheet'),
    'SHEET'
  );
  assert.equal(getDatabaseFileExtensionBadge('ForkiJE_Backup.json'), 'JSON');
  assert.equal(getDatabaseFileExtensionBadge('data.xlsx'), 'XLSX');
  assert.equal(getDatabaseFileExtensionBadge('dump.sql'), 'SQL');
});

test('buildMultipartRelatedPayload constructs valid multipart/related body', async () => {
  const blob = new Blob(['{"ok":true}'], { type: 'application/json' });
  const { body, contentType } = buildMultipartRelatedPayload({
    metadata: { name: 'test.json', parents: ['folder123'] },
    blob,
    mimeType: 'application/json',
    boundary: 'test_boundary_123',
  });

  assert.equal(contentType, 'multipart/related; boundary=test_boundary_123');
  const text = await body.text();
  assert.match(text, /--test_boundary_123/);
  assert.match(text, /"name":"test\.json"/);
  assert.match(text, /"parents":\["folder123"\]/);
  assert.match(text, /\{"ok":true\}/);
  assert.match(text, /--test_boundary_123--$/);
});

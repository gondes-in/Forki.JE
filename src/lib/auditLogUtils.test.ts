import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendAuditLog,
  buildAuditLogsCsv,
  createAuditLogEntry,
  filterAuditLogs,
  summarizeAuditLogs,
} from './auditLogUtils';

test('createAuditLogEntry & appendAuditLog prepend newest and enforce cap', () => {
  const e1 = createAuditLogEntry({
    eventId: 'ukt-2026',
    action: 'print',
    actorOfficerId: 'pan01',
    actorName: 'Budi',
    actorRole: 'panitia',
    targetLabel: 'Aidan',
    targetId: '340/XII/26',
    summary: 'Cetak sertifikat Aidan',
    now: new Date('2026-12-30T10:15:30Z'),
  });
  assert.equal(e1.actorOfficerId, 'PAN01');
  assert.equal(e1.actorRole, 'panitia');

  let list = appendAuditLog([], e1, 10);
  for (let i = 0; i < 15; i++) {
    list = appendAuditLog(
      list,
      createAuditLogEntry({
        eventId: 'ukt-2026',
        action: 'participant_update',
        actorOfficerId: 'ADMIN01',
        actorName: 'Admin',
        actorRole: 'admin',
        summary: `Edit ${i}`,
      }),
      10
    );
  }
  assert.equal(list.length, 10);
  assert.equal(list[0].summary, 'Edit 14');
});

test('filterAuditLogs filters by category, role, and multi-token search', () => {
  const logs = [
    createAuditLogEntry({
      eventId: 'ukt-2026',
      action: 'print',
      actorOfficerId: 'PAN01',
      actorName: 'Budi Santoso',
      actorRole: 'panitia',
      targetLabel: 'Aidan Akbar',
      targetId: 'CERT-01',
      summary: 'Mencetak sertifikat Aidan Akbar',
    }),
    createAuditLogEntry({
      eventId: 'ukt-2026',
      action: 'import_batch',
      actorOfficerId: 'ADMIN01',
      actorName: 'Siti Admin',
      actorRole: 'admin',
      targetLabel: 'Impor Excel',
      targetId: '250 data',
      summary: 'Mengimpor 250 sertifikat',
    }),
    createAuditLogEntry({
      eventId: 'ukt-2026',
      action: 'participant_delete',
      actorOfficerId: 'ADMIN01',
      actorName: 'Siti Admin',
      actorRole: 'admin',
      targetLabel: 'Peserta Duplikat',
      targetId: 'CERT-99',
      summary: 'Menghapus sertifikat duplikat',
    }),
  ];

  assert.equal(filterAuditLogs(logs, { category: 'print' }).length, 1);
  assert.equal(filterAuditLogs(logs, { actorRole: 'admin' }).length, 2);
  assert.equal(filterAuditLogs(logs, { query: 'budi aidan' }).length, 1);
  assert.equal(filterAuditLogs(logs, { category: 'delete', query: 'cert-99' }).length, 1);

  const summary = summarizeAuditLogs(logs);
  assert.deepEqual(summary, {
    total: 3,
    prints: 1,
    importsAndEdits: 1,
    deletesAndResets: 1,
  });

  const csv = buildAuditLogsCsv(logs);
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.equal(csv.includes('Cetak Sertifikat'), true);
  assert.equal(csv.includes('Impor Sertifikat'), true);
});

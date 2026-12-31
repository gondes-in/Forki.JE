import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDefaultTabForRole,
  getRoleCapabilities,
  isNavGroupAllowedForRole,
  isTabAllowedForRole,
} from './accessControl';

test('admin has full capabilities and access to every tab and nav group', () => {
  const caps = getRoleCapabilities('admin');
  assert.equal(caps.canManageMembers, true);
  assert.equal(caps.canManageTemplates, true);
  assert.equal(caps.canManageSettings, true);
  assert.equal(caps.canImportData, true);
  assert.equal(caps.canExportBulk, true);
  assert.equal(caps.canDeleteData, true);
  assert.equal(caps.canViewAuditLogs, true);
  assert.equal(caps.canPrintAndScan, true);

  assert.equal(isTabAllowedForRole('members', 'admin'), true);
  assert.equal(isTabAllowedForRole('template', 'admin'), true);
  assert.equal(isTabAllowedForRole('settings', 'admin'), true);
  assert.equal(isNavGroupAllowedForRole('Template', 'admin'), true);
  assert.equal(isNavGroupAllowedForRole('Pengaturan Sistem', 'admin'), true);
  assert.equal(getDefaultTabForRole('admin'), 'members');
});

test('operator/panitia is strictly restricted to scanning, queue, and print-only certificates', () => {
  const caps = getRoleCapabilities('panitia');
  assert.equal(caps.canPrintAndScan, true);
  assert.equal(caps.canManageMembers, false);
  assert.equal(caps.canManageTemplates, false);
  assert.equal(caps.canManageSettings, false);
  assert.equal(caps.canManageOfficers, false);
  assert.equal(caps.canViewAuditLogs, false);
  assert.equal(caps.canMutateCertificates, false);
  assert.equal(caps.canImportData, false);
  assert.equal(caps.canExportBulk, false);
  assert.equal(caps.canDeleteData, false);
  assert.equal(caps.canResetPrintStatus, false);
  assert.equal(caps.canManageQueue, false);
  assert.equal(caps.canManageFolders, false);

  assert.equal(isTabAllowedForRole('queue', 'panitia'), true);
  assert.equal(isTabAllowedForRole('scan', 'panitia'), true);
  assert.equal(isTabAllowedForRole('participants', 'panitia'), true);

  assert.equal(isTabAllowedForRole('members', 'panitia'), false);
  assert.equal(isTabAllowedForRole('member-input', 'panitia'), false);
  assert.equal(isTabAllowedForRole('template', 'panitia'), false);
  assert.equal(isTabAllowedForRole('officers', 'panitia'), false);
  assert.equal(isTabAllowedForRole('settings', 'panitia'), false);

  assert.equal(isNavGroupAllowedForRole('Sertifikat Lomba', 'panitia'), true);
  assert.equal(isNavGroupAllowedForRole('FORKI JEPARA', 'panitia'), false);
  assert.equal(isNavGroupAllowedForRole('Template', 'panitia'), false);
  assert.equal(isNavGroupAllowedForRole('Pengaturan Sistem', 'panitia'), false);
  assert.equal(getDefaultTabForRole('panitia'), 'queue');
});

test('unauthenticated role has no access', () => {
  const caps = getRoleCapabilities(null);
  assert.equal(caps.canPrintAndScan, false);
  assert.equal(isTabAllowedForRole('queue', null), false);
});

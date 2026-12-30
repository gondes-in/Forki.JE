import test from 'node:test';
import assert from 'node:assert/strict';
import type { CertificateConfig, MemberCardTemplates } from '../types';
import {
  applyAssetValueToDraft,
  areCertSettingsEqual,
  buildAssetChanges,
  buildConfigForTemplateBgSave,
  computeTemplateDraftDiff,
  formatSavedTimeLabel,
  revertSingleAssetDraft,
} from './templateDraftState';
import {
  DEFAULT_IJAZAH_QR_SIZE,
  DEFAULT_IJAZAH_QR_X,
  DEFAULT_IJAZAH_QR_Y,
} from './certificateLayout';

const BASE_CERT: CertificateConfig = {
  theme: 'custom',
  eventName: 'UKT 2026',
  organizer: 'FORKI Jepara',
  heading: 'IJAZAH SHINDOKA',
  subtitle: 'Keputusan MSH',
  bodyPrefix: 'Telah lulus',
  cityAndDate: 'Jepara, 8 Desember 2026',
  signatory1Name: 'Ketua',
  signatory1Title: 'Ketua Umum',
  signatory2Name: 'Sekretaris',
  signatory2Title: 'Ketua MSH',
  showQrCode: true,
  showCertificateNumber: true,
  showInstitution: true,
  showAward: true,
  showBuiltinTextOnCustom: false,
  customBgDataUrl: 'data:image/jpeg;base64,OLD_FRONT',
  customBgBackDataUrl: null,
  logoDataUrl: null,
  signature1DataUrl: null,
  signature2DataUrl: null,
  hasCustomBg: true,
  nameY: 57,
  nameFontSize: 56,
  nameColor: '#0F172A',
  certificateNumberY: 16,
  certificateNumberFontSize: 28,
  institutionY: 64,
  detailY: 71,
  qrSize: 180,
  qrX: 50,
  qrY: 85,
};

const BASE_MEMBER: MemberCardTemplates = {
  frontDataUrl: 'data:image/jpeg;base64,KTA_FRONT_OLD',
  backDataUrl: null,
};

test('areCertSettingsEqual ignores transient dataUrls and normalizes hex case', () => {
  const next: CertificateConfig = {
    ...BASE_CERT,
    nameColor: '#0f172a',
    customBgDataUrl: 'data:image/jpeg;base64,DIFFERENT',
    customBgBackDataUrl: 'data:image/jpeg;base64,BACK',
  };
  assert.equal(areCertSettingsEqual(BASE_CERT, next), true);
  assert.equal(areCertSettingsEqual(BASE_CERT, { ...BASE_CERT, nameY: 60 }), false);
  assert.equal(
    areCertSettingsEqual(BASE_CERT, { ...BASE_CERT, certificateNumberY: 20 }),
    false
  );
});

test('computeTemplateDraftDiff detects front and back KTA changes separately from certificate', () => {
  const draftMember: MemberCardTemplates = {
    frontDataUrl: 'data:image/jpeg;base64,KTA_FRONT_NEW',
    backDataUrl: 'data:image/jpeg;base64,KTA_BACK_NEW',
  };
  const diff = computeTemplateDraftDiff(BASE_CERT, BASE_CERT, BASE_MEMBER, draftMember);
  assert.equal(diff.hasUnsavedMemberTemplates, true);
  assert.equal(diff.hasUnsavedCertificateTemplates, false);
  assert.equal(diff.memberPendingCount, 2);
  assert.equal(diff.certificatePendingCount, 0);
  assert.equal(diff.dirtyAssets.memberCardFront, 'upsert');
  assert.equal(diff.dirtyAssets.memberCardBack, 'upsert');
  assert.deepEqual(
    buildAssetChanges(
      ['memberCardFront', 'memberCardBack'],
      BASE_CERT,
      BASE_CERT,
      BASE_MEMBER,
      draftMember
    ),
    [
      {
        assetId: 'memberCardFront',
        action: 'upsert',
        dataUrl: 'data:image/jpeg;base64,KTA_FRONT_NEW',
      },
      {
        assetId: 'memberCardBack',
        action: 'upsert',
        dataUrl: 'data:image/jpeg;base64,KTA_BACK_NEW',
      },
    ]
  );
});

test('applyAssetValueToDraft stages removal and revert restores saved templateBg theme and QR', () => {
  const removed = applyAssetValueToDraft('templateBg', null, BASE_CERT, BASE_MEMBER, 'ijazah');
  assert.equal(removed.certConfig.customBgDataUrl, null);
  assert.equal(removed.certConfig.hasCustomBg, false);
  assert.equal(removed.certConfig.theme, 'ijazah');
  assert.equal(removed.certConfig.qrX, DEFAULT_IJAZAH_QR_X);
  assert.equal(removed.certConfig.qrY, DEFAULT_IJAZAH_QR_Y);
  assert.equal(removed.certConfig.qrSize, DEFAULT_IJAZAH_QR_SIZE);

  const diff = computeTemplateDraftDiff(
    BASE_CERT,
    removed.certConfig,
    BASE_MEMBER,
    removed.memberCardTemplates
  );
  assert.equal(diff.dirtyAssets.templateBg, 'delete');
  assert.equal(diff.hasUnsavedCertSettings, true);
  assert.equal(diff.certificatePendingCount, 1);

  const reverted = revertSingleAssetDraft(
    'templateBg',
    BASE_CERT,
    removed.certConfig,
    BASE_MEMBER,
    removed.memberCardTemplates
  );
  assert.equal(reverted.certConfig.customBgDataUrl, BASE_CERT.customBgDataUrl);
  assert.equal(reverted.certConfig.hasCustomBg, true);
  assert.equal(reverted.certConfig.theme, 'custom');
  assert.equal(reverted.certConfig.qrY, BASE_CERT.qrY);
});

test('buildConfigForTemplateBgSave preserves unrelated saved settings while toggling theme and hasCustomBg', () => {
  const afterRemove = buildConfigForTemplateBgSave(BASE_CERT, null, 'ijazah');
  assert.equal(afterRemove.theme, 'ijazah');
  assert.equal(afterRemove.hasCustomBg, false);
  assert.equal(afterRemove.customBgDataUrl, null);
  assert.equal(afterRemove.nameY, BASE_CERT.nameY);
  assert.equal(afterRemove.qrX, DEFAULT_IJAZAH_QR_X);

  const afterUpload = buildConfigForTemplateBgSave(
    afterRemove,
    'data:image/jpeg;base64,NEW_BG',
    'ijazah'
  );
  assert.equal(afterUpload.theme, 'custom');
  assert.equal(afterUpload.hasCustomBg, true);
  assert.equal(afterUpload.customBgDataUrl, 'data:image/jpeg;base64,NEW_BG');
});

test('certificate back + settings changes count accurately and format saved time', () => {
  const draftCert: CertificateConfig = {
    ...BASE_CERT,
    customBgBackDataUrl: 'data:image/jpeg;base64,BACK_IMG',
    nameFontSize: 64,
  };
  const diff = computeTemplateDraftDiff(BASE_CERT, draftCert, BASE_MEMBER, BASE_MEMBER);
  assert.equal(diff.dirtyAssets.templateBgBack, 'upsert');
  assert.equal(diff.hasUnsavedCertSettings, true);
  assert.equal(diff.certificatePendingCount, 2);

  const time = new Date(2026, 11, 30, 9, 5, 0);
  assert.equal(formatSavedTimeLabel(time), '09.05');
});

test('revertSingleAssetDraft on memberCardBack keeps unsaved memberCardFront intact', () => {
  const saved: MemberCardTemplates = {
    frontDataUrl: 'data:image/jpeg;base64,FRONT_SAVED',
    backDataUrl: 'data:image/jpeg;base64,BACK_SAVED',
  };
  const draft: MemberCardTemplates = {
    frontDataUrl: 'data:image/jpeg;base64,FRONT_DRAFT',
    backDataUrl: null,
  };
  const reverted = revertSingleAssetDraft('memberCardBack', BASE_CERT, BASE_CERT, saved, draft);
  assert.equal(reverted.memberCardTemplates.frontDataUrl, 'data:image/jpeg;base64,FRONT_DRAFT');
  assert.equal(reverted.memberCardTemplates.backDataUrl, 'data:image/jpeg;base64,BACK_SAVED');
});

test('fieldPositions changes trigger dirty state and clear when resetting to default template', () => {
  assert.equal(
    areCertSettingsEqual(BASE_CERT, { ...BASE_CERT, fieldPositions: {} }),
    true
  );
  const moved: CertificateConfig = {
    ...BASE_CERT,
    fieldPositions: { ttl: { x: 25, y: 62.5 } },
  };
  assert.equal(areCertSettingsEqual(BASE_CERT, moved), false);

  const removed = applyAssetValueToDraft('templateBg', null, moved, BASE_MEMBER, 'ijazah');
  assert.deepEqual(removed.certConfig.fieldPositions, {});
});

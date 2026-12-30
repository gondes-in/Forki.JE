import type {
  CertificateConfig,
  CertificateFieldPositions,
  CertificateThemeId,
  MemberCardTemplates,
  TemplateAssetId,
} from '../types';
import {
  DEFAULT_IJAZAH_QR_SIZE,
  DEFAULT_IJAZAH_QR_X,
  DEFAULT_IJAZAH_QR_Y,
  areFieldPositionsEqual,
  sanitizeFieldPositions,
} from './certificateLayout';

export const MEMBER_CARD_ASSET_IDS: readonly TemplateAssetId[] = [
  'memberCardFront',
  'memberCardBack',
];

export const CERTIFICATE_ASSET_IDS: readonly TemplateAssetId[] = [
  'templateBg',
  'templateBgBack',
  'logo',
  'signature1',
  'signature2',
];

export const ALL_TEMPLATE_ASSET_IDS: readonly TemplateAssetId[] = [
  ...CERTIFICATE_ASSET_IDS,
  ...MEMBER_CARD_ASSET_IDS,
];

export type AssetDiffAction = 'upsert' | 'delete';

export interface AssetChange {
  assetId: TemplateAssetId;
  action: AssetDiffAction;
  dataUrl: string | null;
}

export interface PersistedCertSettingsSnapshot {
  theme: CertificateThemeId;
  eventName: string;
  organizer: string;
  heading: string;
  subtitle: string;
  bodyPrefix: string;
  cityAndDate: string;
  signatory1Name: string;
  signatory1Title: string;
  signatory2Name: string;
  signatory2Title: string;
  showQrCode: boolean;
  showCertificateNumber: boolean;
  showInstitution: boolean;
  showAward: boolean;
  showBuiltinTextOnCustom: boolean;
  nameY: number;
  nameFontSize: number;
  nameColor: string;
  certificateNumberY: number;
  certificateNumberFontSize: number;
  institutionY: number;
  detailY: number;
  qrSize: number;
  qrX: number;
  qrY: number;
  fieldPositions: CertificateFieldPositions;
  hasCustomBg: boolean;
}

export interface TemplateDraftDiff {
  hasUnsavedCertSettings: boolean;
  dirtyAssets: Record<TemplateAssetId, AssetDiffAction | null>;
  dirtyMemberAssetIds: TemplateAssetId[];
  dirtyCertificateAssetIds: TemplateAssetId[];
  hasUnsavedMemberTemplates: boolean;
  hasUnsavedCertificateTemplates: boolean;
  memberPendingCount: number;
  certificatePendingCount: number;
}

function normalizeDataUrl(value: string | null | undefined): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function toFiniteNumber(value: unknown, fallback: number): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

export function extractCertSettingsSnapshot(
  config: CertificateConfig
): PersistedCertSettingsSnapshot {
  return {
    theme: config.theme,
    eventName: String(config.eventName || '').slice(0, 160),
    organizer: String(config.organizer || '').slice(0, 160),
    heading: String(config.heading || '').slice(0, 120),
    subtitle: String(config.subtitle || '').slice(0, 160),
    bodyPrefix: String(config.bodyPrefix || '').slice(0, 240),
    cityAndDate: String(config.cityAndDate || '').slice(0, 120),
    signatory1Name: String(config.signatory1Name || '').slice(0, 120),
    signatory1Title: String(config.signatory1Title || '').slice(0, 120),
    signatory2Name: String(config.signatory2Name || '').slice(0, 120),
    signatory2Title: String(config.signatory2Title || '').slice(0, 120),
    showQrCode: Boolean(config.showQrCode),
    showCertificateNumber: Boolean(config.showCertificateNumber),
    showInstitution: Boolean(config.showInstitution),
    showAward: Boolean(config.showAward),
    showBuiltinTextOnCustom: Boolean(config.showBuiltinTextOnCustom),
    nameY: Math.max(0, Math.min(100, toFiniteNumber(config.nameY, 57))),
    nameFontSize: Math.max(20, Math.min(200, toFiniteNumber(config.nameFontSize, 56))),
    nameColor: String(config.nameColor || '#0F172A').slice(0, 16).toLowerCase(),
    certificateNumberY: Math.max(0, Math.min(100, toFiniteNumber(config.certificateNumberY, 16))),
    certificateNumberFontSize: Math.max(
      16,
      Math.min(80, toFiniteNumber(config.certificateNumberFontSize, 28))
    ),
    institutionY: Math.max(0, Math.min(100, toFiniteNumber(config.institutionY, 64))),
    detailY: Math.max(0, Math.min(100, toFiniteNumber(config.detailY, 71))),
    qrSize: Math.max(60, Math.min(400, toFiniteNumber(config.qrSize, 180))),
    qrX: Math.max(0, Math.min(100, toFiniteNumber(config.qrX, 50))),
    qrY: Math.max(0, Math.min(100, toFiniteNumber(config.qrY, 84.5))),
    fieldPositions: sanitizeFieldPositions(config.fieldPositions),
    hasCustomBg: Boolean(config.hasCustomBg || config.customBgDataUrl),
  };
}

export function areCertSettingsEqual(
  a: CertificateConfig,
  b: CertificateConfig
): boolean {
  const snapA = extractCertSettingsSnapshot(a);
  const snapB = extractCertSettingsSnapshot(b);
  return (Object.keys(snapA) as Array<keyof PersistedCertSettingsSnapshot>).every((key) =>
    key === 'fieldPositions'
      ? areFieldPositionsEqual(snapA.fieldPositions, snapB.fieldPositions)
      : snapA[key] === snapB[key]
  );
}

export function getTemplateAssetValue(
  assetId: TemplateAssetId,
  certConfig: CertificateConfig,
  memberCardTemplates: MemberCardTemplates
): string | null {
  switch (assetId) {
    case 'templateBg':
      return normalizeDataUrl(certConfig.customBgDataUrl);
    case 'templateBgBack':
      return normalizeDataUrl(certConfig.customBgBackDataUrl);
    case 'logo':
      return normalizeDataUrl(certConfig.logoDataUrl);
    case 'signature1':
      return normalizeDataUrl(certConfig.signature1DataUrl);
    case 'signature2':
      return normalizeDataUrl(certConfig.signature2DataUrl);
    case 'memberCardFront':
      return normalizeDataUrl(memberCardTemplates.frontDataUrl);
    case 'memberCardBack':
      return normalizeDataUrl(memberCardTemplates.backDataUrl);
  }
}

export function computeTemplateDraftDiff(
  savedCert: CertificateConfig,
  draftCert: CertificateConfig,
  savedMember: MemberCardTemplates,
  draftMember: MemberCardTemplates
): TemplateDraftDiff {
  const hasUnsavedCertSettings = !areCertSettingsEqual(savedCert, draftCert);
  const dirtyAssets: Record<TemplateAssetId, AssetDiffAction | null> = {
    templateBg: null,
    templateBgBack: null,
    logo: null,
    signature1: null,
    signature2: null,
    memberCardFront: null,
    memberCardBack: null,
  };

  for (const assetId of ALL_TEMPLATE_ASSET_IDS) {
    const savedVal = getTemplateAssetValue(assetId, savedCert, savedMember);
    const draftVal = getTemplateAssetValue(assetId, draftCert, draftMember);
    if (savedVal !== draftVal) {
      dirtyAssets[assetId] = draftVal ? 'upsert' : 'delete';
    }
  }

  const dirtyMemberAssetIds = MEMBER_CARD_ASSET_IDS.filter((id) => dirtyAssets[id] !== null);
  const dirtyCertificateAssetIds = CERTIFICATE_ASSET_IDS.filter((id) => dirtyAssets[id] !== null);
  const hasUnsavedMemberTemplates = dirtyMemberAssetIds.length > 0;
  const hasUnsavedCertificateTemplates =
    hasUnsavedCertSettings || dirtyCertificateAssetIds.length > 0;

  // Count distinct settings change once if no templateBg change already represents the settings sync
  const hasSettingsOnlyChange = hasUnsavedCertSettings && dirtyAssets.templateBg === null;
  const certificatePendingCount =
    dirtyCertificateAssetIds.length + (hasSettingsOnlyChange ? 1 : 0);

  return {
    hasUnsavedCertSettings,
    dirtyAssets,
    dirtyMemberAssetIds,
    dirtyCertificateAssetIds,
    hasUnsavedMemberTemplates,
    hasUnsavedCertificateTemplates,
    memberPendingCount: dirtyMemberAssetIds.length,
    certificatePendingCount,
  };
}

export function buildAssetChanges(
  assetIds: readonly TemplateAssetId[],
  savedCert: CertificateConfig,
  draftCert: CertificateConfig,
  savedMember: MemberCardTemplates,
  draftMember: MemberCardTemplates
): AssetChange[] {
  const changes: AssetChange[] = [];
  for (const assetId of assetIds) {
    const savedVal = getTemplateAssetValue(assetId, savedCert, savedMember);
    const draftVal = getTemplateAssetValue(assetId, draftCert, draftMember);
    if (savedVal !== draftVal) {
      changes.push({
        assetId,
        action: draftVal ? 'upsert' : 'delete',
        dataUrl: draftVal,
      });
    }
  }
  return changes;
}

export function applyAssetValueToDraft(
  assetId: TemplateAssetId,
  dataUrl: string | null,
  draftCert: CertificateConfig,
  draftMember: MemberCardTemplates,
  defaultTheme: CertificateThemeId = 'ijazah'
): { certConfig: CertificateConfig; memberCardTemplates: MemberCardTemplates } {
  const normalized = normalizeDataUrl(dataUrl);
  switch (assetId) {
    case 'templateBg':
      if (normalized) {
        return {
          certConfig: {
            ...draftCert,
            theme: 'custom',
            customBgDataUrl: normalized,
            hasCustomBg: true,
          },
          memberCardTemplates: draftMember,
        };
      }
      return {
        certConfig: {
          ...draftCert,
          theme: defaultTheme,
          customBgDataUrl: null,
          hasCustomBg: false,
          qrX: DEFAULT_IJAZAH_QR_X,
          qrY: DEFAULT_IJAZAH_QR_Y,
          qrSize: DEFAULT_IJAZAH_QR_SIZE,
          fieldPositions: {},
        },
        memberCardTemplates: draftMember,
      };
    case 'templateBgBack':
      return {
        certConfig: { ...draftCert, customBgBackDataUrl: normalized },
        memberCardTemplates: draftMember,
      };
    case 'logo':
      return {
        certConfig: { ...draftCert, logoDataUrl: normalized },
        memberCardTemplates: draftMember,
      };
    case 'signature1':
      return {
        certConfig: { ...draftCert, signature1DataUrl: normalized },
        memberCardTemplates: draftMember,
      };
    case 'signature2':
      return {
        certConfig: { ...draftCert, signature2DataUrl: normalized },
        memberCardTemplates: draftMember,
      };
    case 'memberCardFront':
      return {
        certConfig: draftCert,
        memberCardTemplates: { ...draftMember, frontDataUrl: normalized },
      };
    case 'memberCardBack':
      return {
        certConfig: draftCert,
        memberCardTemplates: { ...draftMember, backDataUrl: normalized },
      };
  }
}

export function revertSingleAssetDraft(
  assetId: TemplateAssetId,
  savedCert: CertificateConfig,
  draftCert: CertificateConfig,
  savedMember: MemberCardTemplates,
  draftMember: MemberCardTemplates
): { certConfig: CertificateConfig; memberCardTemplates: MemberCardTemplates } {
  const savedVal = getTemplateAssetValue(assetId, savedCert, savedMember);
  switch (assetId) {
    case 'templateBg':
      return {
        certConfig: {
          ...draftCert,
          customBgDataUrl: savedVal,
          hasCustomBg: Boolean(savedCert.hasCustomBg || savedVal),
          theme: savedCert.theme,
          qrX: savedVal ? draftCert.qrX : savedCert.qrX,
          qrY: savedVal ? draftCert.qrY : savedCert.qrY,
          qrSize: savedVal ? draftCert.qrSize : savedCert.qrSize,
        },
        memberCardTemplates: draftMember,
      };
    case 'templateBgBack':
      return {
        certConfig: { ...draftCert, customBgBackDataUrl: savedVal },
        memberCardTemplates: draftMember,
      };
    case 'logo':
      return {
        certConfig: { ...draftCert, logoDataUrl: savedVal },
        memberCardTemplates: draftMember,
      };
    case 'signature1':
      return {
        certConfig: { ...draftCert, signature1DataUrl: savedVal },
        memberCardTemplates: draftMember,
      };
    case 'signature2':
      return {
        certConfig: { ...draftCert, signature2DataUrl: savedVal },
        memberCardTemplates: draftMember,
      };
    case 'memberCardFront':
      return {
        certConfig: draftCert,
        memberCardTemplates: { ...draftMember, frontDataUrl: savedVal },
      };
    case 'memberCardBack':
      return {
        certConfig: draftCert,
        memberCardTemplates: { ...draftMember, backDataUrl: savedVal },
      };
  }
}

/**
 * Builds the exact CertificateConfig payload to persist when saving only the
 * certificate front background card (templateBg), so unrelated unsaved sliders
 * remain local drafts while theme/hasCustomBg stay consistent with cloud state.
 */
export function buildConfigForTemplateBgSave(
  savedCert: CertificateConfig,
  nextBgDataUrl: string | null,
  defaultTheme: CertificateThemeId = 'ijazah'
): CertificateConfig {
  const normalized = normalizeDataUrl(nextBgDataUrl);
  if (normalized) {
    return {
      ...savedCert,
      theme: 'custom',
      customBgDataUrl: normalized,
      hasCustomBg: true,
    };
  }
  return {
    ...savedCert,
    theme: defaultTheme,
    customBgDataUrl: null,
    hasCustomBg: false,
    qrX: DEFAULT_IJAZAH_QR_X,
    qrY: DEFAULT_IJAZAH_QR_Y,
    qrSize: DEFAULT_IJAZAH_QR_SIZE,
    fieldPositions: {},
  };
}

/**
 * Applies saved asset changes onto the latest persisted state so unrelated
 * cloud fields stay intact and React never relies on stale closures.
 */
export function mergeSavedAssetIntoState(
  assetId: TemplateAssetId,
  dataUrl: string | null,
  certConfig: CertificateConfig,
  memberCardTemplates: MemberCardTemplates
): { certConfig: CertificateConfig; memberCardTemplates: MemberCardTemplates } {
  const normalized = normalizeDataUrl(dataUrl);
  switch (assetId) {
    case 'templateBg':
      return {
        certConfig: {
          ...certConfig,
          customBgDataUrl: normalized,
          hasCustomBg: Boolean(normalized),
        },
        memberCardTemplates,
      };
    case 'templateBgBack':
      return {
        certConfig: { ...certConfig, customBgBackDataUrl: normalized },
        memberCardTemplates,
      };
    case 'logo':
      return {
        certConfig: { ...certConfig, logoDataUrl: normalized },
        memberCardTemplates,
      };
    case 'signature1':
      return {
        certConfig: { ...certConfig, signature1DataUrl: normalized },
        memberCardTemplates,
      };
    case 'signature2':
      return {
        certConfig: { ...certConfig, signature2DataUrl: normalized },
        memberCardTemplates,
      };
    case 'memberCardFront':
      return {
        certConfig,
        memberCardTemplates: { ...memberCardTemplates, frontDataUrl: normalized },
      };
    case 'memberCardBack':
      return {
        certConfig,
        memberCardTemplates: { ...memberCardTemplates, backDataUrl: normalized },
      };
  }
}

export function formatSavedTimeLabel(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}.${mm}`;
}

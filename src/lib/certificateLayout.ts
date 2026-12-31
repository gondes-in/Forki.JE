import type {
  CertificateConfig,
  CertificateFieldKey,
  CertificateFieldStyle,
  CertificateThemeId,
  Participant,
} from '../types';

export type CertificateOrientation = 'portrait' | 'landscape';

export const CERT_WIDTH = 2480;
export const CERT_HEIGHT = 1754;

export const CERT_PORTRAIT_WIDTH = 1754;
export const CERT_PORTRAIT_HEIGHT = 2480;

export const DEFAULT_CERTIFICATE_TEMPLATE_URL =
  '/assets/aistudio/Ijazah_Karate_Shindoka_Jawa_Tengah_ed2b23cc.png';

export const DEFAULT_IJAZAH_QR_X = 52.4;
export const DEFAULT_IJAZAH_QR_Y = 85;
export const DEFAULT_IJAZAH_QR_SIZE = 180;

export const DEFAULT_LANDSCAPE_QR_X = 10;
export const DEFAULT_LANDSCAPE_QR_Y = 82;
export const DEFAULT_LANDSCAPE_QR_SIZE = 170;

export interface CertFontOption {
  id: string;
  label: string;
  family: string;
  category: string;
}

export const CERT_FONT_OPTIONS: CertFontOption[] = [
  {
    id: 'rockwell-extrabold',
    label: 'Rockwell Extra Bold (Utama)',
    family: '"Rockwell Extra Bold", "Alfa Slab One", "Rokkitt", "ChunkFive", Rockwell, Georgia, serif',
    category: 'Serif Tebal',
  },
  {
    id: 'alfa-slab-one',
    label: 'Alfa Slab One (Alternative)',
    family: '"Alfa Slab One", "Rokkitt", "Rockwell Extra Bold", serif',
    category: 'Serif Tebal',
  },
  {
    id: 'chunkfive',
    label: 'ChunkFive / Rokkitt (Slab Tebal)',
    family: '"ChunkFive", "Rokkitt", "Rockwell Extra Bold", serif',
    category: 'Serif Tebal',
  },
  {
    id: 'roboto-slab',
    label: 'Roboto Slab (Ijazah Resmi)',
    family: '"Roboto Slab", "Noto Serif", Georgia, serif',
    category: 'Serif Resmi',
  },
  {
    id: 'noto-serif',
    label: 'Noto Serif (Klasik Formal)',
    family: '"Noto Serif", Georgia, serif',
    category: 'Serif Resmi',
  },
  {
    id: 'playfair',
    label: 'Playfair Display (Elegan)',
    family: '"Playfair Display", Georgia, serif',
    category: 'Serif Elegan',
  },
  {
    id: 'calibri-bold',
    label: 'Calibri / Carlito (Tanggal Ujian/Terbit)',
    family: 'Calibri, "Carlito", "IBM Plex Sans", Arial, sans-serif',
    category: 'Sans Tebal',
  },
  {
    id: 'arial',
    label: 'Arial / Arimo (Sabuk/Kyu)',
    family: 'Arial, "Arimo", Helvetica, sans-serif',
    category: 'Sans Standar',
  },
  {
    id: 'jakarta-sans',
    label: 'Plus Jakarta Sans (Modern)',
    family: '"Plus Jakarta Sans", "IBM Plex Sans", sans-serif',
    category: 'Sans Modern',
  },
  {
    id: 'great-vibes',
    label: 'Great Vibes (Kaligrafi)',
    family: '"Great Vibes", "Playfair Display", cursive',
    category: 'Kaligrafi',
  },
  {
    id: 'jetbrains-mono',
    label: 'JetBrains Mono (Nomor / Kode)',
    family: '"JetBrains Mono", "IBM Plex Mono", monospace',
    category: 'Monospace',
  },
];

export const CERTIFICATE_FIELD_ORDER: CertificateFieldKey[] = [
  'certificateNumber',
  'name',
  'ttl',
  'pengcab',
  'examDate',
  'examCity',
  'rank',
  'issuedAt',
];

export const CERTIFICATE_FIELD_META: Record<
  CertificateFieldKey,
  { label: string; shortLabel: string }
> = {
  certificateNumber: { label: 'Nomor Ijazah / Sertifikat', shortLabel: 'Nomor' },
  name: { label: 'Nama Peserta', shortLabel: 'Nama' },
  ttl: { label: 'Tempat / Tanggal Lahir', shortLabel: 'TTL' },
  pengcab: { label: 'Pengcab / Perguruan', shortLabel: 'Pengcab' },
  examDate: { label: 'Tanggal Ujian', shortLabel: 'Tgl Ujian' },
  examCity: { label: 'Kota / Lokasi Ujian', shortLabel: 'Kota Ujian' },
  rank: { label: 'Sabuk & Kyu / Predikat', shortLabel: 'Sabuk / Kyu' },
  issuedAt: { label: 'Dikeluarkan di / Tanggal Terbit', shortLabel: 'Dikeluarkan' },
};

export const DEFAULT_IJAZAH_FIELD_STYLES: Record<CertificateFieldKey, CertificateFieldStyle> = {
  certificateNumber: {
    x: 50,
    y: 35,
    fontSize: 24,
    fontFamily: '"Roboto Slab", "Noto Serif", Georgia, serif',
    fontWeight: 700,
    color: '#111827',
    align: 'center',
    maxWidthPct: 65,
    visible: true,
  },
  name: {
    x: 39.2,
    y: 58.1,
    fontSize: 34,
    fontFamily: '"Roboto Slab", "Noto Serif", Georgia, serif',
    fontWeight: 800,
    color: '#111827',
    align: 'left',
    maxWidthPct: 48,
    visible: true,
  },
  ttl: {
    x: 39.2,
    y: 61.2,
    fontSize: 32,
    fontFamily: '"Roboto Slab", "Noto Serif", Georgia, serif',
    fontWeight: 800,
    color: '#111827',
    align: 'left',
    maxWidthPct: 46,
    visible: true,
  },
  pengcab: {
    x: 39.2,
    y: 64.4,
    fontSize: 32,
    fontFamily: '"Roboto Slab", "Noto Serif", Georgia, serif',
    fontWeight: 800,
    color: '#111827',
    align: 'left',
    maxWidthPct: 46,
    visible: true,
  },
  examDate: {
    x: 54.5,
    y: 69.2,
    fontSize: 25,
    fontFamily: '"Noto Serif", Georgia, serif',
    fontWeight: 600,
    color: '#111827',
    align: 'center',
    maxWidthPct: 16,
    visible: true,
  },
  examCity: {
    x: 75.7,
    y: 69.2,
    fontSize: 25,
    fontFamily: '"Noto Serif", Georgia, serif',
    fontWeight: 700,
    color: '#111827',
    align: 'center',
    maxWidthPct: 19,
    visible: true,
  },
  rank: {
    x: 46.5,
    y: 71.5,
    fontSize: 27,
    fontFamily: '"Noto Serif", Georgia, serif',
    fontWeight: 700,
    color: '#111827',
    align: 'left',
    maxWidthPct: 38,
    visible: true,
  },
  issuedAt: {
    x: 59.4,
    y: 74.9,
    fontSize: 26,
    fontFamily: '"Noto Serif", Georgia, serif',
    fontWeight: 600,
    color: '#111827',
    align: 'left',
    maxWidthPct: 25.8,
    visible: true,
  },
};

export function getDefaultCertificateFieldStyle(
  config: Pick<
    CertificateConfig,
    | 'theme'
    | 'customBgDataUrl'
    | 'showCertificateNumber'
    | 'showInstitution'
    | 'showAward'
    | 'nameY'
    | 'nameFontSize'
    | 'nameColor'
    | 'certificateNumberY'
    | 'certificateNumberFontSize'
    | 'institutionY'
    | 'detailY'
    | 'defaultFontFamily'
  >,
  fieldKey: CertificateFieldKey
): CertificateFieldStyle {
  const isBuiltinIjazahSheet = config.theme === 'ijazah' && !config.customBgDataUrl;
  const fallbackFamily = config.defaultFontFamily?.trim() || '';

  if (isBuiltinIjazahSheet) {
    const base = DEFAULT_IJAZAH_FIELD_STYLES[fieldKey];
    let visible = base.visible !== false;
    if (fieldKey === 'certificateNumber') visible = config.showCertificateNumber;
    if (fieldKey === 'pengcab') visible = config.showInstitution;
    return {
      ...base,
      fontFamily: fallbackFamily || base.fontFamily,
      visible,
    };
  }

  const textColor = config.nameColor || '#0F172A';
  const nameY = Number.isFinite(Number(config.nameY)) ? Number(config.nameY) : 57;
  const instY = Number.isFinite(Number(config.institutionY)) ? Number(config.institutionY) : 64;
  const detailY = Number.isFinite(Number(config.detailY)) ? Number(config.detailY) : 71;
  const certY = Number.isFinite(Number(config.certificateNumberY))
    ? Number(config.certificateNumberY)
    : Math.max(8, nameY - 12);

  switch (fieldKey) {
    case 'certificateNumber':
      return {
        x: 50,
        y: certY,
        fontSize: config.certificateNumberFontSize ?? 32,
        fontFamily: fallbackFamily || '"JetBrains Mono", "IBM Plex Mono", monospace',
        fontWeight: 600,
        color: textColor,
        align: 'center',
        maxWidthPct: 72,
        visible: config.showCertificateNumber,
      };
    case 'name':
      return {
        x: 50,
        y: nameY,
        fontSize: config.nameFontSize || 56,
        fontFamily: fallbackFamily || '"Playfair Display", Georgia, serif',
        fontWeight: 700,
        color: textColor,
        align: 'center',
        maxWidthPct: 82,
        visible: true,
      };
    case 'ttl':
      return {
        x: 50,
        y: Math.min(86, nameY + 6),
        fontSize: 32,
        fontFamily: fallbackFamily || '"Plus Jakarta Sans", "IBM Plex Sans", sans-serif',
        fontWeight: 500,
        color: textColor,
        align: 'center',
        maxWidthPct: 72,
        visible: false,
      };
    case 'pengcab':
      return {
        x: 50,
        y: instY,
        fontSize: 36,
        fontFamily: fallbackFamily || '"Plus Jakarta Sans", "IBM Plex Sans", sans-serif',
        fontWeight: 600,
        color: textColor,
        align: 'center',
        maxWidthPct: 76,
        visible: config.showInstitution,
      };
    case 'rank':
      return {
        x: 50,
        y: detailY,
        fontSize: 44,
        fontFamily: fallbackFamily || '"Plus Jakarta Sans", "IBM Plex Sans", sans-serif',
        fontWeight: 700,
        color: textColor,
        align: 'center',
        maxWidthPct: 78,
        visible: config.showAward,
      };
    case 'examDate':
      return {
        x: 50,
        y: 78,
        fontSize: 28,
        fontFamily: fallbackFamily || '"Plus Jakarta Sans", "IBM Plex Sans", sans-serif',
        fontWeight: 500,
        color: textColor,
        align: 'center',
        maxWidthPct: 50,
        visible: false,
      };
    case 'examCity':
      return {
        x: 68,
        y: 78,
        fontSize: 28,
        fontFamily: fallbackFamily || '"Plus Jakarta Sans", "IBM Plex Sans", sans-serif',
        fontWeight: 600,
        color: textColor,
        align: 'center',
        maxWidthPct: 30,
        visible: false,
      };
    case 'issuedAt':
      return {
        x: 50,
        y: 83,
        fontSize: 28,
        fontFamily: fallbackFamily || '"Plus Jakarta Sans", "IBM Plex Sans", sans-serif',
        fontWeight: 500,
        color: textColor,
        align: 'center',
        maxWidthPct: 56,
        visible: false,
      };
  }
}

export function resolveCertificateFieldStyle(
  config: Pick<
    CertificateConfig,
    | 'theme'
    | 'customBgDataUrl'
    | 'showCertificateNumber'
    | 'showInstitution'
    | 'showAward'
    | 'nameY'
    | 'nameFontSize'
    | 'nameColor'
    | 'certificateNumberY'
    | 'certificateNumberFontSize'
    | 'institutionY'
    | 'detailY'
    | 'defaultFontFamily'
    | 'fieldStyles'
  >,
  fieldKey: CertificateFieldKey
): CertificateFieldStyle {
  const base = getDefaultCertificateFieldStyle(config, fieldKey);
  const override = config.fieldStyles?.[fieldKey];
  if (!override) return base;

  const clampPct = (v: unknown, fallback: number, min = 0, max = 100) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };
  const clampPx = (v: unknown, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(12, Math.min(200, Math.round(n))) : fallback;
  };

  let visible = override.visible ?? base.visible ?? true;
  if (fieldKey === 'certificateNumber') {
    visible = config.showCertificateNumber && override.visible !== false;
  } else if (fieldKey === 'pengcab') {
    visible = config.showInstitution && override.visible !== false;
  } else if (fieldKey === 'rank' && !(config.theme === 'ijazah' && !config.customBgDataUrl)) {
    visible = config.showAward && override.visible !== false;
  }

  return {
    x: clampPct(override.x, base.x),
    y: clampPct(override.y, base.y),
    fontSize: clampPx(override.fontSize, base.fontSize),
    fontFamily:
      typeof override.fontFamily === 'string' && override.fontFamily.trim()
        ? override.fontFamily.trim()
        : base.fontFamily,
    fontWeight:
      Number.isFinite(Number(override.fontWeight)) && Number(override.fontWeight) >= 300
        ? Number(override.fontWeight)
        : base.fontWeight ?? 700,
    color:
      typeof override.color === 'string' && override.color.trim()
        ? override.color.trim()
        : base.color,
    align:
      override.align === 'left' || override.align === 'center' || override.align === 'right'
        ? override.align
        : base.align ?? 'left',
    maxWidthPct: clampPct(override.maxWidthPct, base.maxWidthPct ?? 60, 10, 96),
    visible,
  };
}

export function resolveAllCertificateFieldStyles(
  config: CertificateConfig
): Record<CertificateFieldKey, CertificateFieldStyle> {
  return {
    certificateNumber: resolveCertificateFieldStyle(config, 'certificateNumber'),
    name: resolveCertificateFieldStyle(config, 'name'),
    ttl: resolveCertificateFieldStyle(config, 'ttl'),
    pengcab: resolveCertificateFieldStyle(config, 'pengcab'),
    examDate: resolveCertificateFieldStyle(config, 'examDate'),
    examCity: resolveCertificateFieldStyle(config, 'examCity'),
    rank: resolveCertificateFieldStyle(config, 'rank'),
    issuedAt: resolveCertificateFieldStyle(config, 'issuedAt'),
  };
}

export function getCertificateDimensions(orientation: CertificateOrientation): {
  width: number;
  height: number;
} {
  return orientation === 'portrait'
    ? { width: CERT_PORTRAIT_WIDTH, height: CERT_PORTRAIT_HEIGHT }
    : { width: CERT_WIDTH, height: CERT_HEIGHT };
}

export function getCertificateOrientationFromBg(
  theme: CertificateThemeId,
  bgWidth?: number,
  bgHeight?: number
): CertificateOrientation {
  if (bgWidth && bgHeight && bgWidth > 0 && bgHeight > 0) {
    return bgHeight > bgWidth ? 'portrait' : 'landscape';
  }
  return theme === 'ijazah' ? 'portrait' : 'landscape';
}

export interface CertificateQrPlacement {
  qSize: number;
  qX: number;
  qY: number;
  boxX: number;
  boxY: number;
  boxSize: number;
}

export function computeCertificateQrPlacement(
  canvasWidth: number,
  canvasHeight: number,
  config: Pick<CertificateConfig, 'qrSize' | 'qrX' | 'qrY'>
): CertificateQrPlacement {
  const pad = 10;
  const qSize = Math.max(72, Math.min(340, Math.round(config.qrSize || DEFAULT_IJAZAH_QR_SIZE)));
  const rawX = Number.isFinite(Number(config.qrX)) ? Number(config.qrX) : DEFAULT_IJAZAH_QR_X;
  const rawY = Number.isFinite(Number(config.qrY)) ? Number(config.qrY) : DEFAULT_IJAZAH_QR_Y;
  const qCenterX = (canvasWidth * Math.max(0, Math.min(100, rawX))) / 100;
  const qCenterY = (canvasHeight * Math.max(0, Math.min(100, rawY))) / 100;
  const qX = Math.max(24, Math.min(canvasWidth - qSize - 24, qCenterX - qSize / 2));
  const qY = Math.max(24, Math.min(canvasHeight - qSize - 24, qCenterY - qSize / 2));

  return {
    qSize,
    qX,
    qY,
    boxX: qX - pad,
    boxY: qY - pad,
    boxSize: qSize + pad * 2,
  };
}

export function extractIjazahExamDate(
  eventName?: string,
  organizer?: string,
  fallbackCityAndDate?: string
): string {
  const rawEvent = (eventName || '').trim();
  if (rawEvent) {
    const cleaned = rawEvent
      .replace(/^(?:ukt|ujian(?:\s+kenaikan\s+tingkat)?)\s*[:-]?\s*/i, '')
      .trim();
    if (cleaned) return cleaned;
  }

  for (const source of [organizer, fallbackCityAndDate]) {
    const raw = (source || '').trim();
    if (!raw) continue;
    const commaIdx = raw.indexOf(',');
    if (commaIdx !== -1) {
      const afterComma = raw.slice(commaIdx + 1).trim();
      if (afterComma) return afterComma;
    }
    return raw;
  }
  return '';
}

export function extractIjazahExamCity(
  institution?: string,
  organizer?: string,
  fallbackCityAndDate?: string
): string {
  const inst = (institution || '').trim();
  const shindokaMatch = inst.match(/^(?:shindoka|pengcab(?:\s+shindoka)?)\s+(.+)$/i);
  if (shindokaMatch && shindokaMatch[1]?.trim()) {
    return shindokaMatch[1].trim().toUpperCase();
  }

  for (const source of [organizer, fallbackCityAndDate]) {
    const raw = (source || '').trim();
    if (!raw) continue;
    const commaIdx = raw.indexOf(',');
    const cityPart = (commaIdx !== -1 ? raw.slice(0, commaIdx) : raw).trim();
    if (cityPart) return cityPart.toUpperCase();
  }
  return inst.toUpperCase();
}

export function formatIjazahRank(category?: string, award?: string): string {
  const rawCat = (category || '').trim();
  const rawAward = (award || '').trim();

  const normalizeKyuSuffix = (value: string) =>
    value.replace(/\bkyu\s*\/?\s*(\d+)\b/gi, 'Kyu / $1').trim();

  const normalizedAward = rawAward ? normalizeKyuSuffix(rawAward) : '';
  const cleanedCat = rawCat ? rawCat.replace(/\bkyu\s*\/?\s*(\d+)\b/gi, 'Kyu / $1').trim() : '';
  const upperPrefixCat = cleanedCat
    ? cleanedCat.replace(/\bKyu\s*\/\s*(\d+)\b/g, '__KYU__$1').toUpperCase().replace(/__KYU__(\d+)/g, 'Kyu / $1')
    : '';

  if (upperPrefixCat && normalizedAward) {
    if (upperPrefixCat.toLowerCase().includes(normalizedAward.toLowerCase())) {
      return upperPrefixCat;
    }
    if (normalizedAward.toLowerCase().includes(upperPrefixCat.toLowerCase())) {
      return normalizedAward;
    }
    return `${upperPrefixCat} ${normalizedAward}`;
  }
  return upperPrefixCat || normalizedAward;
}

export interface IjazahFieldData {
  certificateNumber: string;
  name: string;
  ttl: string;
  pengcab: string;
  examDate: string;
  examCity: string;
  rank: string;
  issuedAt: string;
}

export function buildIjazahFieldData(
  participant: Pick<
    Participant,
    'barcode' | 'name' | 'ttl' | 'institution' | 'category' | 'award' | 'certificateNumber'
  > &
    Partial<Pick<Participant, 'eventName' | 'organizer'>>,
  config: Pick<CertificateConfig, 'eventName' | 'cityAndDate'>,
  overrides?: { examCity?: string }
): IjazahFieldData {
  const certificateNumber = (participant.certificateNumber || participant.barcode || '').trim();
  const name = (participant.name || '').trim().toUpperCase();
  const ttl = (participant.ttl || '').trim().toUpperCase();
  const pengcab = (participant.institution || '').trim().toUpperCase();
  const examDate = extractIjazahExamDate(
    participant.eventName || config.eventName,
    participant.organizer,
    config.cityAndDate
  );
  const manualExamCity = (overrides?.examCity || '').trim();
  const examCity = manualExamCity
    ? manualExamCity.toUpperCase()
    : extractIjazahExamCity(
        participant.institution,
        participant.organizer,
        config.cityAndDate
      );
  const rank = formatIjazahRank(participant.category, participant.award);
  const issuedAt = (participant.organizer || config.cityAndDate || '').trim();

  return {
    certificateNumber,
    name,
    ttl,
    pengcab,
    examDate,
    examCity,
    rank,
    issuedAt,
  };
}

export function extractPersistableCertificateSettings(
  config: CertificateConfig
): Omit<
  CertificateConfig,
  'customBgDataUrl' | 'customBgBackDataUrl' | 'logoDataUrl' | 'signature1DataUrl' | 'signature2DataUrl'
> {
  const orderedFieldStyles: Partial<Record<CertificateFieldKey, CertificateFieldStyle>> = {};
  let hasFieldStyles = false;

  if (config.fieldStyles) {
    for (const key of CERTIFICATE_FIELD_ORDER) {
      const style = config.fieldStyles[key];
      if (!style) continue;
      orderedFieldStyles[key] = {
        x: Math.round(Number(style.x) * 10) / 10,
        y: Math.round(Number(style.y) * 10) / 10,
        fontSize: Math.round(Number(style.fontSize)),
        fontFamily: String(style.fontFamily || ''),
        fontWeight: style.fontWeight ?? 700,
        color: String(style.color || '#111827'),
        align: style.align ?? 'left',
        maxWidthPct: style.maxWidthPct,
        visible: style.visible !== false,
      };
      hasFieldStyles = true;
    }
  }

  return {
    theme: config.theme,
    eventName: String(config.eventName ?? ''),
    organizer: String(config.organizer ?? ''),
    heading: String(config.heading ?? ''),
    subtitle: String(config.subtitle ?? ''),
    bodyPrefix: String(config.bodyPrefix ?? ''),
    cityAndDate: String(config.cityAndDate ?? ''),
    signatory1Name: String(config.signatory1Name ?? ''),
    signatory1Title: String(config.signatory1Title ?? ''),
    signatory2Name: String(config.signatory2Name ?? ''),
    signatory2Title: String(config.signatory2Title ?? ''),
    showQrCode: Boolean(config.showQrCode),
    showCertificateNumber: Boolean(config.showCertificateNumber),
    showInstitution: Boolean(config.showInstitution),
    showAward: Boolean(config.showAward),
    showBuiltinTextOnCustom: Boolean(config.showBuiltinTextOnCustom),
    nameY: Math.round(Number(config.nameY) * 10) / 10,
    nameFontSize: Math.round(Number(config.nameFontSize)),
    nameColor: String(config.nameColor ?? '#0F172A'),
    certificateNumberY: Math.round(Number(config.certificateNumberY ?? 16) * 10) / 10,
    certificateNumberFontSize: Math.round(Number(config.certificateNumberFontSize ?? 28)),
    institutionY: Math.round(Number(config.institutionY) * 10) / 10,
    detailY: Math.round(Number(config.detailY) * 10) / 10,
    qrSize: Math.round(Number(config.qrSize)),
    qrX: Math.round(Number(config.qrX) * 10) / 10,
    qrY: Math.round(Number(config.qrY) * 10) / 10,
    defaultFontFamily: config.defaultFontFamily?.trim() || undefined,
    fieldStyles: hasFieldStyles ? orderedFieldStyles : undefined,
    hasCustomBg: Boolean(config.hasCustomBg || config.customBgDataUrl),
  };
}

export function serializeCertificateSettings(config: CertificateConfig): string {
  return JSON.stringify(extractPersistableCertificateSettings(config));
}

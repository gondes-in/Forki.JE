import type {
  CertificateConfig,
  CertificateFieldKey,
  CertificateFieldPos,
  CertificateFieldPositions,
  CertificateThemeId,
  Participant,
} from '../types';

export type CertificateOrientation = 'portrait' | 'landscape';

export const CERT_WIDTH = 2480;
export const CERT_HEIGHT = 1754;

export const CERT_PORTRAIT_WIDTH = 1754;
export const CERT_PORTRAIT_HEIGHT = 2480;

export const DEFAULT_CERTIFICATE_TEMPLATE_URL = '/assets/aistudio/Sertifikat_d541b38d.jpg';

export const DEFAULT_IJAZAH_QR_X = 50;
export const DEFAULT_IJAZAH_QR_Y = 85;
export const DEFAULT_IJAZAH_QR_SIZE = 180;

export const DEFAULT_LANDSCAPE_QR_X = 10;
export const DEFAULT_LANDSCAPE_QR_Y = 82;
export const DEFAULT_LANDSCAPE_QR_SIZE = 170;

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

/**
 * Determines whether the canvas renderer should fill the structured 7-slot SHINDOKA Ijazah biodata
 * (including Nama, Tempat/Tgl Lahir, Pengcab, Exam Date/City, Rank, Issued Place/Date, Centered Cert No).
 * Supports both the default Ijazah asset and uploaded clean blank A4 portrait Ijazah templates
 * saved under `theme: 'custom'` while preserving custom landscape certificate flexibility.
 */
export function shouldRenderIjazahLayout(
  config: Pick<
    CertificateConfig,
    'theme' | 'showBuiltinTextOnCustom' | 'heading' | 'nameY' | 'institutionY'
  >,
  orientation: CertificateOrientation,
  isImageBg: boolean
): boolean {
  if (!isImageBg) return false;
  if (config.theme === 'ijazah') return true;
  if (
    config.theme === 'custom' &&
    orientation === 'portrait' &&
    !config.showBuiltinTextOnCustom &&
    (/ijazah/i.test(config.heading || '') ||
      (Number(config.nameY) === 57 && Number(config.institutionY) === 64))
  ) {
    return true;
  }
  return false;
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
  config: Pick<CertificateConfig, 'eventName' | 'cityAndDate'>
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
  const examCity = extractIjazahExamCity(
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

export const CERTIFICATE_FIELD_KEYS: readonly CertificateFieldKey[] = [
  'certificateNumber',
  'name',
  'ttl',
  'institution',
  'examDate',
  'examCity',
  'award',
  'issuedAt',
];

export interface IjazahFieldAnchor extends CertificateFieldPos {
  align: 'left' | 'center';
  boxWidthPct: number;
  boxHeightPct: number;
}

export const DEFAULT_IJAZAH_FIELD_ANCHORS: Record<CertificateFieldKey, IjazahFieldAnchor> = {
  certificateNumber: { x: 50, y: 16.8, align: 'center', boxWidthPct: 48, boxHeightPct: 3.2 },
  name: { x: 39.3, y: 57.4, align: 'left', boxWidthPct: 46.5, boxHeightPct: 3.2 },
  ttl: { x: 39.3, y: 60.9, align: 'left', boxWidthPct: 46.5, boxHeightPct: 3.2 },
  institution: { x: 39.3, y: 64.0, align: 'left', boxWidthPct: 46.5, boxHeightPct: 3.2 },
  examDate: { x: 54.9, y: 69.1, align: 'center', boxWidthPct: 17.5, boxHeightPct: 2.8 },
  examCity: { x: 75.8, y: 69.1, align: 'center', boxWidthPct: 19.0, boxHeightPct: 2.8 },
  award: { x: 49.1, y: 71.4, align: 'left', boxWidthPct: 33.5, boxHeightPct: 2.8 },
  issuedAt: { x: 59.8, y: 74.9, align: 'left', boxWidthPct: 26.5, boxHeightPct: 2.8 },
};

function roundCoord(value: number): number {
  return Math.round(value * 2) / 2;
}

export function sanitizeFieldPositions(raw: unknown): CertificateFieldPositions {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const record = raw as Record<string, unknown>;
  const result: CertificateFieldPositions = {};
  for (const key of CERTIFICATE_FIELD_KEYS) {
    const entry = record[key];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const x = Number((entry as Record<string, unknown>).x);
    const y = Number((entry as Record<string, unknown>).y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    result[key] = {
      x: roundCoord(Math.max(2, Math.min(98, x))),
      y: roundCoord(Math.max(3, Math.min(97, y))),
    };
  }
  return result;
}

export function areFieldPositionsEqual(
  a?: CertificateFieldPositions | null,
  b?: CertificateFieldPositions | null
): boolean {
  const normA = sanitizeFieldPositions(a);
  const normB = sanitizeFieldPositions(b);
  for (const key of CERTIFICATE_FIELD_KEYS) {
    const pa = normA[key];
    const pb = normB[key];
    if (!pa && !pb) continue;
    if (!pa || !pb) return false;
    if (pa.x !== pb.x || pa.y !== pb.y) return false;
  }
  return true;
}

export function resolveIjazahFieldPos(
  key: CertificateFieldKey,
  fieldPositions?: CertificateFieldPositions | null
): CertificateFieldPos {
  const custom = fieldPositions?.[key];
  if (custom && Number.isFinite(Number(custom.x)) && Number.isFinite(Number(custom.y))) {
    return {
      x: Math.max(2, Math.min(98, Number(custom.x))),
      y: Math.max(3, Math.min(97, Number(custom.y))),
    };
  }
  const def = DEFAULT_IJAZAH_FIELD_ANCHORS[key];
  return { x: def.x, y: def.y };
}

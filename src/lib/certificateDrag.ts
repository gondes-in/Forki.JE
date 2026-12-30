import type {
  CertificateConfig,
  CertificateFieldKey,
  CertificateFieldPos,
} from '../types';
import {
  DEFAULT_IJAZAH_FIELD_ANCHORS,
  computeCertificateQrPlacement,
  resolveIjazahFieldPos,
} from './certificateLayout';

export type DraggableCertElement = 'qr' | CertificateFieldKey;

export const DRAGGABLE_ELEMENT_LABELS: Record<DraggableCertElement, string> = {
  qr: 'QR Code',
  certificateNumber: 'Nomor Sertifikat',
  name: 'Nama Peserta',
  ttl: 'Tempat / Tgl Lahir',
  institution: 'Pengcab / Instansi',
  examDate: 'Tanggal Ujian',
  examCity: 'Kota Ujian',
  award: 'Sabuk / Predikat',
  issuedAt: 'Dikeluarkan di',
};

export interface DraggableFieldBox {
  id: DraggableCertElement;
  label: string;
  anchorX: number; // % of canvas width
  anchorY: number; // % of canvas height
  align: 'left' | 'center';
  // Visual/hit bounding box in % coordinates (0..100)
  left: number;
  top: number;
  width: number;
  height: number;
}

export type DraggableConfigSlice = Pick<
  CertificateConfig,
  | 'showQrCode'
  | 'qrX'
  | 'qrY'
  | 'qrSize'
  | 'showCertificateNumber'
  | 'certificateNumberY'
  | 'nameY'
  | 'nameFontSize'
  | 'showInstitution'
  | 'institutionY'
  | 'showAward'
  | 'detailY'
  | 'fieldPositions'
  | 'logoDataUrl'
>;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function roundHalf(value: number): number {
  return Math.round(value * 2) / 2;
}

export function resolveDynamicFieldPositions(
  config: Pick<
    CertificateConfig,
    | 'certificateNumberY'
    | 'nameY'
    | 'nameFontSize'
    | 'institutionY'
    | 'detailY'
    | 'fieldPositions'
    | 'logoDataUrl'
  >,
  canvasHeight: number,
  drawFullText: boolean
): Record<'certificateNumber' | 'name' | 'ttl' | 'institution' | 'award', CertificateFieldPos> {
  const fp = config.fieldPositions || {};
  const headerTop = config.logoDataUrl ? 344 : 262;
  const defaultCertY =
    config.certificateNumberY != null
      ? config.certificateNumberY
      : drawFullText
        ? ((headerTop + 174) / Math.max(1, canvasHeight)) * 100
        : Math.max(8, config.nameY - 12);

  const nameAnchor: CertificateFieldPos = fp.name
    ? { x: clamp(fp.name.x, 2, 98), y: clamp(fp.name.y, 3, 97) }
    : { x: 50, y: clamp(config.nameY, 3, 97) };

  const baseInstYPos = (canvasHeight * config.institutionY) / 100;
  const nameYPos = (canvasHeight * nameAnchor.y) / 100;
  const defaultTtlYPos =
    nameYPos +
    Math.max(
      (config.nameFontSize || 56) * 0.92,
      Math.min(82, (baseInstYPos - nameYPos) * 0.46)
    );
  const defaultTtlYPct = clamp((defaultTtlYPos / Math.max(1, canvasHeight)) * 100, 3, 97);

  const ttlAnchor: CertificateFieldPos = fp.ttl
    ? { x: clamp(fp.ttl.x, 2, 98), y: clamp(fp.ttl.y, 3, 97) }
    : { x: 50, y: roundHalf(defaultTtlYPct) };

  const defaultInstYPct = clamp(
    (Math.max(baseInstYPos, defaultTtlYPos + 52) / Math.max(1, canvasHeight)) * 100,
    3,
    97
  );
  const institutionAnchor: CertificateFieldPos = fp.institution
    ? { x: clamp(fp.institution.x, 2, 98), y: clamp(fp.institution.y, 3, 97) }
    : { x: 50, y: roundHalf(defaultInstYPct) };

  const certificateNumberAnchor: CertificateFieldPos = fp.certificateNumber
    ? { x: clamp(fp.certificateNumber.x, 2, 98), y: clamp(fp.certificateNumber.y, 3, 97) }
    : { x: 50, y: roundHalf(clamp(defaultCertY, 3, 97)) };

  const awardAnchor: CertificateFieldPos = fp.award
    ? { x: clamp(fp.award.x, 2, 98), y: clamp(fp.award.y, 3, 97) }
    : { x: 50, y: clamp(config.detailY, 3, 97) };

  return {
    certificateNumber: certificateNumberAnchor,
    name: nameAnchor,
    ttl: ttlAnchor,
    institution: institutionAnchor,
    award: awardAnchor,
  };
}

/**
 * Computes normalized (0..100%) hit & visual guide boxes for every visible draggable
 * certificate element — works identically on both Ijazah portrait sheets and custom/vector layouts.
 */
export function getDraggableFieldBoxes(
  config: DraggableConfigSlice,
  canvasWidth: number,
  canvasHeight: number,
  isIjazahSheet: boolean,
  drawFullText = false
): DraggableFieldBox[] {
  if (canvasWidth <= 0 || canvasHeight <= 0) return [];
  const boxes: DraggableFieldBox[] = [];

  if (config.showQrCode) {
    const placement = computeCertificateQrPlacement(canvasWidth, canvasHeight, config);
    const left = (placement.boxX / canvasWidth) * 100;
    const top = (placement.boxY / canvasHeight) * 100;
    const width = (placement.boxSize / canvasWidth) * 100;
    const height = (placement.boxSize / canvasHeight) * 100;
    boxes.push({
      id: 'qr',
      label: DRAGGABLE_ELEMENT_LABELS.qr,
      anchorX: Number.isFinite(Number(config.qrX)) ? Number(config.qrX) : 50,
      anchorY: Number.isFinite(Number(config.qrY)) ? Number(config.qrY) : 85,
      align: 'center',
      left,
      top,
      width,
      height,
    });
  }

  if (isIjazahSheet) {
    const keys: CertificateFieldKey[] = [
      ...(config.showCertificateNumber ? (['certificateNumber'] as const) : []),
      'name',
      'ttl',
      ...(config.showInstitution ? (['institution'] as const) : []),
      'examDate',
      'examCity',
      'award',
      'issuedAt',
    ];
    for (const key of keys) {
      const def = DEFAULT_IJAZAH_FIELD_ANCHORS[key];
      const pos = resolveIjazahFieldPos(key, config.fieldPositions);
      const width = def.boxWidthPct;
      const height = def.boxHeightPct;
      const left = def.align === 'left' ? pos.x - 0.8 : pos.x - width / 2;
      boxes.push({
        id: key,
        label: DRAGGABLE_ELEMENT_LABELS[key],
        anchorX: pos.x,
        anchorY: pos.y,
        align: def.align,
        left: clamp(left, 0, 100),
        top: clamp(pos.y - height / 2, 0, 100),
        width,
        height,
      });
    }
    return boxes;
  }

  const dyn = resolveDynamicFieldPositions(config, canvasHeight, drawFullText);
  const addCenteredBox = (
    id: CertificateFieldKey,
    pos: CertificateFieldPos,
    width: number,
    height: number
  ) => {
    boxes.push({
      id,
      label: DRAGGABLE_ELEMENT_LABELS[id],
      anchorX: pos.x,
      anchorY: pos.y,
      align: 'center',
      left: clamp(pos.x - width / 2, 0, 100),
      top: clamp(pos.y - height / 2, 0, 100),
      width,
      height,
    });
  };

  if (config.showCertificateNumber) {
    addCenteredBox('certificateNumber', dyn.certificateNumber, 44, 4.0);
  }
  addCenteredBox('name', dyn.name, 56, 5.2);
  addCenteredBox('ttl', dyn.ttl, 48, 3.4);
  if (config.showInstitution) {
    addCenteredBox('institution', dyn.institution, 44, 3.8);
  }
  if (config.showAward) {
    addCenteredBox('award', dyn.award, 42, 4.4);
  }

  return boxes;
}

/**
 * Hit-tests a normalized canvas pointer coordinate (0..100%) against draggable
 * certificate elements. Prioritizes the QR code box because it is compact and
 * can overlap text bands, then picks the tightest matching field box.
 */
export function detectDraggableElement(
  xPct: number,
  yPct: number,
  config: DraggableConfigSlice,
  canvasWidth: number,
  canvasHeight: number,
  isIjazahSheet: boolean,
  drawFullText = false
): DraggableCertElement | null {
  const boxes = getDraggableFieldBoxes(config, canvasWidth, canvasHeight, isIjazahSheet, drawFullText);
  if (boxes.length === 0) return null;

  const qrBox = boxes.find((b) => b.id === 'qr');
  if (qrBox) {
    const padX = 1.4;
    const padY = 1.4;
    if (
      xPct >= qrBox.left - padX &&
      xPct <= qrBox.left + qrBox.width + padX &&
      yPct >= qrBox.top - padY &&
      yPct <= qrBox.top + qrBox.height + padY
    ) {
      return 'qr';
    }
  }

  let best: { id: DraggableCertElement; distY: number } | null = null;
  for (const box of boxes) {
    if (box.id === 'qr') continue;
    const padX = 1.5;
    const padY = 0.9;
    const insideX = xPct >= box.left - padX && xPct <= box.left + box.width + padX;
    const insideY = yPct >= box.top - padY && yPct <= box.top + box.height + padY;
    if (!insideX || !insideY) continue;
    const centerY = box.top + box.height / 2;
    const distY = Math.abs(yPct - centerY);
    if (!best || distY < best.distY) {
      best = { id: box.id, distY };
    }
  }

  return best ? best.id : null;
}

/**
 * Applies a dragged anchor coordinate (0..100%) to the matching CertificateConfig
 * fields — updating `fieldPositions` for full X/Y freedom across every field on
 * both Ijazah and custom layouts, while keeping the Y sliders synchronized live.
 */
export function applyDragPosition(
  element: DraggableCertElement,
  xPct: number,
  yPct: number,
  prevConfig?: Pick<CertificateConfig, 'fieldPositions'>
): Partial<CertificateConfig> {
  if (element === 'qr') {
    return {
      qrX: roundHalf(clamp(xPct, 4, 96)),
      qrY: roundHalf(clamp(yPct, 6, 92)),
    };
  }

  const nextX = roundHalf(clamp(xPct, 2, 98));
  const nextY = roundHalf(clamp(yPct, 3, 97));
  const nextFieldPositions = {
    ...(prevConfig?.fieldPositions || {}),
    [element]: { x: nextX, y: nextY },
  };

  switch (element) {
    case 'certificateNumber':
      return {
        fieldPositions: nextFieldPositions,
        certificateNumberY: Math.round(clamp(yPct, 5, 85)),
      };
    case 'name':
      return {
        fieldPositions: nextFieldPositions,
        nameY: Math.round(clamp(yPct, 15, 80)),
      };
    case 'institution':
      return {
        fieldPositions: nextFieldPositions,
        institutionY: Math.round(clamp(yPct, 22, 88)),
      };
    case 'award':
      return {
        fieldPositions: nextFieldPositions,
        detailY: Math.round(clamp(yPct, 28, 92)),
      };
    case 'ttl':
    case 'examDate':
    case 'examCity':
    case 'issuedAt':
      return {
        fieldPositions: nextFieldPositions,
      };
  }
}

/**
 * Keeps `fieldPositions[key].y` synchronized whenever the user adjusts a Y slider
 * directly, so moving a slider visibly moves a field even after canvas dragging.
 */
export function applySliderYToField(
  prevConfig: Pick<CertificateConfig, 'fieldPositions'>,
  key: 'certificateNumber' | 'name' | 'institution' | 'award',
  nextY: number
): Partial<CertificateConfig> {
  const existing = prevConfig.fieldPositions?.[key];
  const sliderField: Record<typeof key, 'certificateNumberY' | 'nameY' | 'institutionY' | 'detailY'> = {
    certificateNumber: 'certificateNumberY',
    name: 'nameY',
    institution: 'institutionY',
    award: 'detailY',
  };
  if (!existing) {
    return { [sliderField[key]]: nextY };
  }
  return {
    [sliderField[key]]: nextY,
    fieldPositions: {
      ...(prevConfig.fieldPositions || {}),
      [key]: { x: existing.x, y: nextY },
    },
  };
}

/**
 * Extracts a dropped or selected File from a DataTransfer, validating image MIME type.
 */
export function extractFirstFileFromDrop(dataTransfer: {
  files?: ArrayLike<File> | null;
}): File | null {
  if (!dataTransfer?.files || dataTransfer.files.length === 0) return null;
  return dataTransfer.files[0] ?? null;
}

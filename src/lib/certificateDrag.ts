import type { CertificateConfig } from '../types';
import { computeCertificateQrPlacement } from './certificateLayout';

export type DraggableCertElement = 'qr' | 'certificateNumber' | 'name' | 'institution' | 'detail';

export const DRAGGABLE_ELEMENT_LABELS: Record<DraggableCertElement, string> = {
  qr: 'QR Code',
  certificateNumber: 'Nomor Sertifikat',
  name: 'Nama Peserta',
  institution: 'Asal Instansi',
  detail: 'Predikat / Juara',
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function roundHalf(value: number): number {
  return Math.round(value * 2) / 2;
}

/**
 * Hit-tests a normalized canvas pointer coordinate (0..100%) against draggable
 * certificate elements. Prioritizes the QR code box because it is compact and
 * can overlap text bands. When `isIjazahSheet` is true, only the QR code uses
 * free X/Y positioning; text rows remain anchored to the printed Ijazah lines.
 */
export function detectDraggableElement(
  xPct: number,
  yPct: number,
  config: Pick<
    CertificateConfig,
    | 'showQrCode'
    | 'qrX'
    | 'qrY'
    | 'qrSize'
    | 'showCertificateNumber'
    | 'certificateNumberY'
    | 'nameY'
    | 'showInstitution'
    | 'institutionY'
    | 'showAward'
    | 'detailY'
  >,
  canvasWidth: number,
  canvasHeight: number,
  isIjazahSheet: boolean
): DraggableCertElement | null {
  if (canvasWidth <= 0 || canvasHeight <= 0) return null;

  if (config.showQrCode) {
    const placement = computeCertificateQrPlacement(canvasWidth, canvasHeight, config);
    const padX = Math.max(24, canvasWidth * 0.015);
    const padY = Math.max(24, canvasHeight * 0.015);
    const px = (xPct / 100) * canvasWidth;
    const py = (yPct / 100) * canvasHeight;
    if (
      px >= placement.boxX - padX &&
      px <= placement.boxX + placement.boxSize + padX &&
      py >= placement.boxY - padY &&
      py <= placement.boxY + placement.boxSize + padY
    ) {
      return 'qr';
    }
  }

  if (isIjazahSheet) return null;

  const bands: Array<{ id: DraggableCertElement; y: number; tol: number }> = [];
  if (config.showCertificateNumber) {
    bands.push({
      id: 'certificateNumber',
      y: config.certificateNumberY ?? Math.max(8, config.nameY - 12),
      tol: 3.5,
    });
  }
  bands.push({ id: 'name', y: config.nameY, tol: 4.5 });
  if (config.showInstitution) {
    bands.push({ id: 'institution', y: config.institutionY, tol: 3.5 });
  }
  if (config.showAward) {
    bands.push({ id: 'detail', y: config.detailY, tol: 3.5 });
  }

  let best: { id: DraggableCertElement; dist: number } | null = null;
  for (const band of bands) {
    const dist = Math.abs(yPct - band.y);
    if (dist <= band.tol && (!best || dist < best.dist)) {
      best = { id: band.id, dist };
    }
  }

  return best ? best.id : null;
}

/**
 * Applies a dragged pointer coordinate (0..100%) to the matching CertificateConfig
 * slider fields using the exact min/max bounds enforced by the editor sliders.
 */
export function applyDragPosition(
  element: DraggableCertElement,
  xPct: number,
  yPct: number
): Partial<CertificateConfig> {
  switch (element) {
    case 'qr':
      return {
        qrX: roundHalf(clamp(xPct, 4, 96)),
        qrY: roundHalf(clamp(yPct, 6, 92)),
      };
    case 'certificateNumber':
      return {
        certificateNumberY: Math.round(clamp(yPct, 5, 85)),
      };
    case 'name':
      return {
        nameY: Math.round(clamp(yPct, 15, 80)),
      };
    case 'institution':
      return {
        institutionY: Math.round(clamp(yPct, 22, 88)),
      };
    case 'detail':
      return {
        detailY: Math.round(clamp(yPct, 28, 92)),
      };
  }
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

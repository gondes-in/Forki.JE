import { jsPDF } from 'jspdf';
import type { CertificateConfig, Participant } from '../types';
import { resolveCertificateBarcodeValue } from './certificateUtils';
import { generateQrWithLogoDataUrl } from './qrWithLogo';
import { buildVerificationUrl } from './shindokaNormalizer';
import { loadVerifyBaseUrl } from './shindokaPreset';
import {
  buildIjazahFieldData,
  CERT_HEIGHT,
  CERT_PORTRAIT_HEIGHT,
  CERT_PORTRAIT_WIDTH,
  CERT_WIDTH,
  type CertificateOrientation,
  computeCertificateQrPlacement,
  DEFAULT_CERTIFICATE_TEMPLATE_URL,
  DEFAULT_IJAZAH_QR_SIZE,
  DEFAULT_IJAZAH_QR_X,
  DEFAULT_IJAZAH_QR_Y,
  getCertificateDimensions,
  getCertificateOrientationFromBg,
  resolveAllCertificateFieldStyles,
} from './certificateLayout';

export {
  CERT_HEIGHT,
  CERT_PORTRAIT_HEIGHT,
  CERT_PORTRAIT_WIDTH,
  CERT_WIDTH,
  type CertificateOrientation,
  DEFAULT_CERTIFICATE_TEMPLATE_URL,
  getCertificateDimensions,
};

export const DEFAULT_CERT_CONFIG: CertificateConfig = {
  theme: 'ijazah',
  eventName: 'Ujian Kenaikan Tingkat SHINDOKA FORKI JEPARA',
  organizer: 'Pengprov Shindoka Jawa Tengah · FORKI JEPARA',
  heading: 'IJAZAH SHINDOKA',
  subtitle: 'Berdasarkan keputusan Majelis Sabuk Hitam Provinsi Jawa Tengah',
  bodyPrefix: 'Telah lulus ujian pada kegiatan',
  cityAndDate: 'Jepara, 8 Desember 2026',
  signatory1Name: 'Handoyono Triatmoko S.H.',
  signatory1Title: 'Ketua Umum',
  signatory2Name: 'Rosium',
  signatory2Title: 'Ketua Majelis Sabuk Hitam',
  showQrCode: true,
  showCertificateNumber: true,
  showInstitution: true,
  showAward: true,
  showBuiltinTextOnCustom: false,
  customBgDataUrl: null,
  customBgBackDataUrl: null,
  logoDataUrl: null,
  signature1DataUrl: null,
  signature2DataUrl: null,
  hasCustomBg: false,
  nameY: 57,
  nameFontSize: 56,
  nameColor: '#0F172A',
  certificateNumberY: 16,
  certificateNumberFontSize: 28,
  institutionY: 64,
  detailY: 71,
  qrSize: DEFAULT_IJAZAH_QR_SIZE,
  qrX: DEFAULT_IJAZAH_QR_X,
  qrY: DEFAULT_IJAZAH_QR_Y,
};

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat gambar'));
    img.src = src;
  });
}

export async function resolveCertificateOrientation(
  config: Pick<CertificateConfig, 'theme' | 'customBgDataUrl'>
): Promise<CertificateOrientation> {
  if (config.theme === 'ijazah') {
    if (config.customBgDataUrl) {
      try {
        const img = await loadImage(config.customBgDataUrl);
        return getCertificateOrientationFromBg(config.theme, img.width, img.height);
      } catch {
        return 'portrait';
      }
    }
    return 'portrait';
  }
  if (config.theme === 'custom' && config.customBgDataUrl) {
    try {
      const img = await loadImage(config.customBgDataUrl);
      return getCertificateOrientationFromBg(config.theme, img.width, img.height);
    } catch {
      return 'landscape';
    }
  }
  return 'landscape';
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number
): number {
  const words = text.split(/\s+/).filter(Boolean);
  let line = '';
  const lines: string[] = [];

  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);

  lines.forEach((l, i) => {
    ctx.fillText(l, x, y + i * lineHeight);
  });

  return lines.length;
}

function drawCornerOrnament(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  sx: number,
  sy: number,
  primary: string,
  accent: string
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sx, sy);

  ctx.strokeStyle = primary;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 96);
  ctx.lineTo(0, 0);
  ctx.lineTo(96, 0);
  ctx.stroke();

  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(16, 68);
  ctx.lineTo(16, 16);
  ctx.lineTo(68, 16);
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(16, 36);
  ctx.lineTo(36, 16);
  ctx.lineTo(16, 16);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.arc(46, 46, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawSeal(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  accent: string,
  primary: string
) {
  ctx.save();
  ctx.translate(cx, cy);

  const spikes = 28;
  ctx.fillStyle = accent;
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? radius : radius * 0.91;
    const angle = (Math.PI * i) / spikes;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = primary;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.78, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#FCFBF7';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.68, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.fillStyle = primary;
  ctx.beginPath();
  ctx.moveTo(cx - radius * 0.38, cy + radius * 0.72);
  ctx.lineTo(cx - radius * 0.56, cy + radius * 1.48);
  ctx.lineTo(cx - radius * 0.25, cy + radius * 1.28);
  ctx.lineTo(cx - radius * 0.04, cy + radius * 1.5);
  ctx.lineTo(cx - radius * 0.04, cy + radius * 0.76);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(cx + radius * 0.38, cy + radius * 0.72);
  ctx.lineTo(cx + radius * 0.56, cy + radius * 1.48);
  ctx.lineTo(cx + radius * 0.25, cy + radius * 1.28);
  ctx.lineTo(cx + radius * 0.04, cy + radius * 1.5);
  ctx.lineTo(cx + radius * 0.04, cy + radius * 0.76);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#F7F1E1';
  ctx.font = '600 42px "Playfair Display", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★', cx, cy + 2);
  ctx.restore();
}

function getThemePalette(theme: CertificateConfig['theme']) {
  if (theme === 'modern') {
    return {
      bg: '#FFFFFF',
      primary: '#0F172A',
      accent: '#A88438',
      muted: '#475569',
      rule: '#CBD5E1',
      nameDefault: '#0F172A',
    };
  }
  if (theme === 'akademik') {
    return {
      bg: '#F8FAF7',
      primary: '#1B4332',
      accent: '#9E7B3B',
      muted: '#3F5046',
      rule: '#C5D1C8',
      nameDefault: '#102A1E',
    };
  }
  if (theme === 'ijazah') {
    return {
      bg: '#FFFFFF',
      primary: '#111827',
      accent: '#8B0000',
      muted: '#374151',
      rule: '#D1D5DB',
      nameDefault: '#0F172A',
    };
  }
  return {
    bg: '#FCFBF7',
    primary: '#1E3A5F',
    accent: '#9A742B',
    muted: '#475569',
    rule: '#D4C7A5',
    nameDefault: '#0F172A',
  };
}

export async function renderCertificateToCanvas(
  canvas: HTMLCanvasElement,
  config: CertificateConfig,
  participant: Pick<
    Participant,
    'barcode' | 'name' | 'ttl' | 'institution' | 'category' | 'award' | 'certificateNumber'
  > &
    Partial<Pick<Participant, 'eventName' | 'organizer'>>
): Promise<CertificateOrientation> {
  if (document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // proceed
    }
  }

  const isBuiltinIjazah = config.theme === 'ijazah';
  const effectiveBgUrl = isBuiltinIjazah
    ? config.customBgDataUrl || DEFAULT_CERTIFICATE_TEMPLATE_URL
    : config.theme === 'custom'
      ? config.customBgDataUrl
      : null;

  let loadedBgImg: HTMLImageElement | null = null;
  if (effectiveBgUrl) {
    try {
      loadedBgImg = await loadImage(effectiveBgUrl);
    } catch {
      loadedBgImg = null;
    }
  }

  const orientation = getCertificateOrientationFromBg(
    config.theme,
    loadedBgImg?.width,
    loadedBgImg?.height
  );
  const { width: canvasWidth, height: canvasHeight } = getCertificateDimensions(orientation);

  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return orientation;

  const palette = getThemePalette(config.theme);
  const cx = canvasWidth / 2;

  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  const isImageBg = Boolean(loadedBgImg);
  if (loadedBgImg) {
    const scale = Math.max(canvasWidth / loadedBgImg.width, canvasHeight / loadedBgImg.height);
    const w = loadedBgImg.width * scale;
    const h = loadedBgImg.height * scale;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(loadedBgImg, (canvasWidth - w) / 2, (canvasHeight - h) / 2, w, h);
  } else if (config.theme === 'klasik') {
    const grad = ctx.createRadialGradient(cx, canvasHeight / 2, 200, cx, canvasHeight / 2, 1600);
    grad.addColorStop(0, 'rgba(255,255,255,0.6)');
    grad.addColorStop(1, 'rgba(212,199,165,0.16)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    ctx.strokeStyle = palette.primary;
    ctx.lineWidth = 10;
    ctx.strokeRect(72, 72, canvasWidth - 144, canvasHeight - 144);

    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 3;
    ctx.strokeRect(96, 96, canvasWidth - 192, canvasHeight - 192);

    ctx.strokeStyle = palette.rule;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(116, 116, canvasWidth - 232, canvasHeight - 232);

    drawCornerOrnament(ctx, 134, 134, 1, 1, palette.primary, palette.accent);
    drawCornerOrnament(ctx, canvasWidth - 134, 134, -1, 1, palette.primary, palette.accent);
    drawCornerOrnament(ctx, 134, canvasHeight - 134, 1, -1, palette.primary, palette.accent);
    drawCornerOrnament(
      ctx,
      canvasWidth - 134,
      canvasHeight - 134,
      -1,
      -1,
      palette.primary,
      palette.accent
    );
  } else if (config.theme === 'modern') {
    ctx.fillStyle = palette.primary;
    ctx.fillRect(0, 0, 56, canvasHeight);
    ctx.fillStyle = palette.accent;
    ctx.fillRect(56, 0, 10, canvasHeight);

    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.strokeRect(116, 84, canvasWidth - 200, canvasHeight - 168);

    ctx.fillStyle = palette.accent;
    ctx.fillRect(canvasWidth - 340, 84, 256, 6);
  } else if (config.theme === 'akademik') {
    ctx.strokeStyle = palette.primary;
    ctx.lineWidth = 18;
    ctx.strokeRect(64, 64, canvasWidth - 128, canvasHeight - 128);

    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 3;
    ctx.strokeRect(98, 98, canvasWidth - 196, canvasHeight - 196);

    ctx.fillStyle = palette.accent;
    const drawDiamond = (dx: number, dy: number, s: number) => {
      ctx.beginPath();
      ctx.moveTo(dx, dy - s);
      ctx.lineTo(dx + s, dy);
      ctx.lineTo(dx, dy + s);
      ctx.lineTo(dx - s, dy);
      ctx.closePath();
      ctx.fill();
    };
    drawDiamond(cx, 98, 12);
    drawDiamond(cx, canvasHeight - 98, 12);
    drawCornerOrnament(ctx, 124, 124, 0.9, 0.9, palette.primary, palette.accent);
    drawCornerOrnament(ctx, canvasWidth - 124, 124, -0.9, 0.9, palette.primary, palette.accent);
    drawCornerOrnament(ctx, 124, canvasHeight - 124, 0.9, -0.9, palette.primary, palette.accent);
    drawCornerOrnament(
      ctx,
      canvasWidth - 124,
      canvasHeight - 124,
      -0.9,
      -0.9,
      palette.primary,
      palette.accent
    );
  }

  // When using the built-in SHINDOKA Ijazah template (without a custom replacement background),
  // clear the sample placeholder values and fill the active participant's own biodata accurately
  // into each slot on the Ijazah layout.
  const isDefaultIjazahSheet = isBuiltinIjazah && !config.customBgDataUrl && isImageBg;
  const drawDynamicParticipantText =
    (!isBuiltinIjazah || config.showBuiltinTextOnCustom) && !isDefaultIjazahSheet;
  const drawFullText = (!isImageBg || config.showBuiltinTextOnCustom) && !isDefaultIjazahSheet;
  const fieldStyles = resolveAllCertificateFieldStyles(config);

  const drawStyledField = (
    text: string,
    style: {
      x: number;
      y: number;
      fontSize: number;
      fontFamily: string;
      fontWeight?: number;
      color: string;
      align?: 'left' | 'center' | 'right';
      maxWidthPct?: number;
    },
    fallbackMaxWidthPct = 60
  ) => {
    if (!text) return;
    const xPos = (canvasWidth * style.x) / 100;
    const yPos = (canvasHeight * style.y) / 100;
    const maxWidth = (canvasWidth * (style.maxWidthPct ?? fallbackMaxWidthPct)) / 100;
    const minPx = Math.max(12, Math.round(style.fontSize * 0.55));
    const weight = style.fontWeight ?? 700;
    let px = style.fontSize;
    ctx.font = `${weight} ${px}px ${style.fontFamily}`;
    while (ctx.measureText(text).width > maxWidth && px > minPx) {
      px -= 1;
      ctx.font = `${weight} ${px}px ${style.fontFamily}`;
    }
    ctx.fillStyle = style.color;
    ctx.textAlign = style.align ?? 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, xPos, yPos, maxWidth);
  };

  if (isDefaultIjazahSheet) {
    const examCityOverride = (participant as Participant & { examCityOverride?: string })
      .examCityOverride;
    const fields = buildIjazahFieldData(participant, config, { examCity: examCityOverride });

    const erasePrintedInkPreserveWatermark = (
      xPct: number,
      yPct: number,
      wPct: number,
      hPct: number
    ) => {
      const boxX = Math.max(0, Math.floor((canvasWidth * xPct) / 100));
      const boxY = Math.max(0, Math.floor((canvasHeight * yPct) / 100));
      const boxW = Math.min(canvasWidth - boxX, Math.ceil((canvasWidth * wPct) / 100));
      const boxH = Math.min(canvasHeight - boxY, Math.ceil((canvasHeight * hPct) / 100));
      if (boxW <= 0 || boxH <= 0) return;

      const pad = 10;
      const sx = Math.max(0, boxX - pad);
      const sy = Math.max(0, boxY - pad);
      const ex = Math.min(canvasWidth, boxX + boxW + pad);
      const ey = Math.min(canvasHeight, boxY + boxH + pad);
      const sw = ex - sx;
      const sh = ey - sy;

      const imgData = ctx.getImageData(sx, sy, sw, sh);
      const src = new Uint8ClampedArray(imgData.data);
      const out = imgData.data;

      const lumAt = (lx: number, ly: number) => {
        const idx = (ly * sw + lx) * 4;
        return (src[idx] + src[idx + 1] + src[idx + 2]) / 3;
      };

      const innerX0 = boxX - sx;
      const innerY0 = boxY - sy;
      const innerX1 = innerX0 + boxW;
      const innerY1 = innerY0 + boxH;

      const isInk = new Uint8Array(sw * sh);
      for (let ly = innerY0; ly < innerY1; ly += 1) {
        for (let lx = innerX0; lx < innerX1; lx += 1) {
          const lum = lumAt(lx, ly);
          if (lum < 218) {
            isInk[ly * sw + lx] = 1;
            continue;
          }
          if (lum < 236) {
            let nearDark = false;
            for (let dy = -1; dy <= 1 && !nearDark; dy += 1) {
              for (let dx = -1; dx <= 1; dx += 1) {
                const nx = lx + dx;
                const ny = ly + dy;
                if (nx >= 0 && nx < sw && ny >= 0 && ny < sh && lumAt(nx, ny) < 195) {
                  nearDark = true;
                  break;
                }
              }
            }
            if (nearDark) {
              isInk[ly * sw + lx] = 1;
            }
          }
        }
      }

      for (let ly = innerY0; ly < innerY1; ly += 1) {
        for (let lx = innerX0; lx < innerX1; lx += 1) {
          if (!isInk[ly * sw + lx]) continue;

          let sumR = 0;
          let sumG = 0;
          let sumB = 0;
          let count = 0;

          for (let r = 1; r <= 14 && count === 0; r += 1) {
            const minX = Math.max(0, lx - r);
            const maxX = Math.min(sw - 1, lx + r);
            const minY = Math.max(0, ly - r);
            const maxY = Math.min(sh - 1, ly + r);

            for (let ny = minY; ny <= maxY; ny += 1) {
              for (let nx = minX; nx <= maxX; nx += 1) {
                if (Math.abs(nx - lx) !== r && Math.abs(ny - ly) !== r) continue;
                const nPos = ny * sw + nx;
                if (isInk[nPos]) continue;
                if (lumAt(nx, ny) >= 220) {
                  const p = nPos * 4;
                  sumR += src[p];
                  sumG += src[p + 1];
                  sumB += src[p + 2];
                  count += 1;
                }
              }
            }
          }

          const outIdx = (ly * sw + lx) * 4;
          if (count > 0) {
            out[outIdx] = Math.round(sumR / count);
            out[outIdx + 1] = Math.round(sumG / count);
            out[outIdx + 2] = Math.round(sumB / count);
            out[outIdx + 3] = 255;
          } else {
            out[outIdx] = 255;
            out[outIdx + 1] = 255;
            out[outIdx + 2] = 255;
            out[outIdx + 3] = 255;
          }
        }
      }

      ctx.putImageData(imgData, sx, sy);
    };

    // 1. Top Certificate Number
    if (fieldStyles.certificateNumber.visible !== false && fields.certificateNumber) {
      drawStyledField(fields.certificateNumber, fieldStyles.certificateNumber, 65);
    }

    // 2. Biodata Row 1: Nama
    if (fieldStyles.name.visible !== false) {
      drawStyledField(fields.name || 'NAMA PESERTA', fieldStyles.name, 48);
    }

    // 3. Biodata Row 2: Tempat / tgl lahir
    if (fieldStyles.ttl.visible !== false && fields.ttl) {
      drawStyledField(fields.ttl, fieldStyles.ttl, 46);
    }

    // 4. Biodata Row 3: Pengcab
    if (fieldStyles.pengcab.visible !== false && fields.pengcab) {
      drawStyledField(fields.pengcab, fieldStyles.pengcab, 46);
    }

    // 5. Exam Date & Location ("Telah lulus ujian pada tanggal ... di ...")
    // Erase only the baked-in sample ink while preserving the repeating watermark, 'di', and underlines
    erasePrintedInkPreserveWatermark(46.2, 68.55, 16.6, 1.43);
    if (fieldStyles.examDate.visible !== false && fields.examDate) {
      drawStyledField(fields.examDate, fieldStyles.examDate, 16);
    }
    erasePrintedInkPreserveWatermark(65.9, 68.55, 19.6, 1.43);
    if (fieldStyles.examCity.visible !== false && fields.examCity) {
      drawStyledField(fields.examCity, fieldStyles.examCity, 19);
    }

    // 6. Belt & Kyu Rank
    if (fieldStyles.rank.visible !== false && fields.rank) {
      drawStyledField(fields.rank, fieldStyles.rank, 38);
    }

    // 7. Issued Place & Date
    erasePrintedInkPreserveWatermark(59.05, 74.05, 26.2, 1.7);
    if (fieldStyles.issuedAt.visible !== false && fields.issuedAt) {
      drawStyledField(fields.issuedAt, fieldStyles.issuedAt, 25.8);
    }
  }

  if (config.logoDataUrl && drawFullText) {
    try {
      const logoImg = await loadImage(config.logoDataUrl);
      const ratio = Math.min(280 / logoImg.width, 128 / logoImg.height);
      ctx.drawImage(
        logoImg,
        cx - (logoImg.width * ratio) / 2,
        168,
        logoImg.width * ratio,
        logoImg.height * ratio
      );
    } catch {
      // ignore
    }
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (drawDynamicParticipantText) {
    const examCityOverride = (participant as Participant & { examCityOverride?: string })
      .examCityOverride;
    const ijazahFields = buildIjazahFieldData(participant, config, { examCity: examCityOverride });
    const certNumStyle = fieldStyles.certificateNumber;
    const nameStyle = fieldStyles.name;
    const ttlStyle = fieldStyles.ttl;
    const pengcabStyle = fieldStyles.pengcab;
    const rankStyle = fieldStyles.rank;

    if (drawFullText) {
      const headerTop = config.logoDataUrl ? 344 : 262;
      const effectiveOrganizer = participant.organizer?.trim() || config.organizer.trim();
      if (effectiveOrganizer) {
        ctx.fillStyle = palette.muted;
        ctx.font = `600 30px ${config.defaultFontFamily || '"Plus Jakarta Sans", sans-serif'}`;
        ctx.fillText(effectiveOrganizer.toUpperCase(), cx, headerTop);
      }

      ctx.fillStyle = palette.primary;
      ctx.font = `700 84px ${config.defaultFontFamily || '"Playfair Display", Georgia, serif'}`;
      ctx.fillText(config.heading.trim() || 'SERTIFIKAT PENGHARGAAN', cx, headerTop + 98);

      if (
        certNumStyle.visible !== false &&
        (participant.certificateNumber || participant.barcode)
      ) {
        const labelText = participant.certificateNumber
          ? `Nomor: ${participant.certificateNumber}`
          : `Kode Peserta: ${participant.barcode}`;
        drawStyledField(
          labelText,
          {
            ...certNumStyle,
            color: config.fieldStyles?.certificateNumber?.color || palette.muted,
          },
          72
        );
      }

      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx - 180, headerTop + 222);
      ctx.lineTo(cx + 180, headerTop + 222);
      ctx.stroke();

      ctx.fillStyle = palette.muted;
      ctx.font = `500 34px ${config.defaultFontFamily || '"Plus Jakarta Sans", sans-serif'}`;
      ctx.fillText(
        config.subtitle.trim() || 'Diberikan kepada',
        cx,
        (canvasHeight * Math.max(25, nameStyle.y - 8)) / 100
      );
    } else if (
      certNumStyle.visible !== false &&
      (participant.certificateNumber || participant.barcode)
    ) {
      const labelText = participant.certificateNumber
        ? `Nomor: ${participant.certificateNumber}`
        : `Kode Peserta: ${participant.barcode}`;
      drawStyledField(labelText, certNumStyle, 72);
    }

    // Participant Name
    if (nameStyle.visible !== false) {
      const resolvedNameStyle = {
        ...nameStyle,
        color: isImageBg || config.fieldStyles?.name?.color ? nameStyle.color : palette.nameDefault,
      };
      drawStyledField(participant.name || 'Nama Peserta', resolvedNameStyle, 82);

      if (!isImageBg) {
        const nameXPos = (canvasWidth * resolvedNameStyle.x) / 100;
        const nameYPos = (canvasHeight * resolvedNameStyle.y) / 100;
        ctx.font = `${resolvedNameStyle.fontWeight ?? 700} ${resolvedNameStyle.fontSize}px ${resolvedNameStyle.fontFamily}`;
        const measuredName = Math.min(
          canvasWidth - 360,
          ctx.measureText(participant.name || 'Nama Peserta').width + 120
        );
        ctx.strokeStyle = palette.rule;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(
          nameXPos - Math.max(360, measuredName / 2),
          nameYPos + resolvedNameStyle.fontSize * 0.62
        );
        ctx.lineTo(
          nameXPos + Math.max(360, measuredName / 2),
          nameYPos + resolvedNameStyle.fontSize * 0.62
        );
        ctx.stroke();
      }
    }

    // Optional TTL on custom/builtin themes
    if (ttlStyle.visible && participant.ttl) {
      drawStyledField(participant.ttl, ttlStyle, 72);
    }

    // Institution / Pengcab
    if (pengcabStyle.visible !== false && participant.institution) {
      drawStyledField(
        participant.institution,
        {
          ...pengcabStyle,
          color:
            isImageBg || config.fieldStyles?.pengcab?.color
              ? pengcabStyle.color
              : palette.muted,
        },
        76
      );
    }

    // Award & Category (Rank / Sabuk)
    const detailYPos = (canvasHeight * rankStyle.y) / 100;
    const rankXPos = (canvasWidth * rankStyle.x) / 100;
    if (rankStyle.visible !== false && participant.award) {
      drawStyledField(
        participant.award,
        {
          ...rankStyle,
          color:
            isImageBg || config.fieldStyles?.rank?.color ? rankStyle.color : palette.primary,
        },
        78
      );
    }

    // Optional extra Ijazah-style fields when enabled on custom templates
    if (fieldStyles.examDate.visible && ijazahFields.examDate) {
      drawStyledField(ijazahFields.examDate, fieldStyles.examDate, 50);
    }
    if (fieldStyles.examCity.visible && ijazahFields.examCity) {
      drawStyledField(ijazahFields.examCity, fieldStyles.examCity, 36);
    }
    if (fieldStyles.issuedAt.visible && ijazahFields.issuedAt) {
      drawStyledField(ijazahFields.issuedAt, fieldStyles.issuedAt, 56);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (drawFullText) {
      const descStart = rankStyle.visible !== false && participant.award ? detailYPos + 64 : detailYPos;
      const effectiveEventName = participant.eventName?.trim() || config.eventName.trim();
      const categoryText = participant.category ? ` pada cabang ${participant.category}` : '';
      const fullBody = `${config.bodyPrefix.trim()} ${effectiveEventName}${categoryText}`.trim();
      ctx.fillStyle = palette.muted;
      ctx.font = `400 32px ${config.defaultFontFamily || '"Plus Jakarta Sans", sans-serif'}`;
      drawWrappedText(ctx, fullBody, cx, descStart, Math.min(1720, canvasWidth - 320), 48);
    } else if (participant.category && rankStyle.visible !== false) {
      const catY = participant.award ? detailYPos + 54 : detailYPos;
      ctx.fillStyle = rankStyle.color || palette.muted;
      ctx.textAlign = rankStyle.align ?? 'center';
      ctx.font = `500 ${Math.max(18, Math.round(rankStyle.fontSize * 0.72))}px ${rankStyle.fontFamily}`;
      ctx.fillText(participant.category, rankXPos, catY);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Signatories
    if (drawFullText) {
      const sigBaseY = canvasHeight - 280;
      const leftSigX = Math.round(canvasWidth * 0.24);
      const rightSigX = canvasWidth - leftSigX;

      if (config.cityAndDate.trim()) {
        ctx.fillStyle = palette.muted;
        ctx.font = '500 30px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(config.cityAndDate.trim(), cx, sigBaseY - 120);
      }

      if (config.theme !== 'modern' && config.theme !== 'ijazah') {
        drawSeal(ctx, cx, sigBaseY + 18, 66, palette.accent, palette.primary);
      }

      const drawSignatureBlock = async (
        sx: number,
        name: string,
        title: string,
        sigImgData: string | null
      ) => {
        if (!name.trim() && !title.trim()) return;
        if (sigImgData) {
          try {
            const img = await loadImage(sigImgData);
            const ratio = Math.min(300 / img.width, 120 / img.height);
            ctx.drawImage(
              img,
              sx - (img.width * ratio) / 2,
              sigBaseY - 105,
              img.width * ratio,
              img.height * ratio
            );
          } catch {
            // ignore
          }
        }
        ctx.strokeStyle = palette.primary;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(sx - 210, sigBaseY + 26);
        ctx.lineTo(sx + 210, sigBaseY + 26);
        ctx.stroke();

        ctx.fillStyle = palette.primary;
        ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(name.trim(), sx, sigBaseY + 66);

        ctx.fillStyle = palette.muted;
        ctx.font = '500 26px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(title.trim(), sx, sigBaseY + 104);
      };

      const hasBoth =
        Boolean(config.signatory1Name.trim() || config.signatory1Title.trim()) &&
        Boolean(config.signatory2Name.trim() || config.signatory2Title.trim());

      if (hasBoth) {
        await drawSignatureBlock(
          leftSigX,
          config.signatory1Name,
          config.signatory1Title,
          config.signature1DataUrl
        );
        await drawSignatureBlock(
          rightSigX,
          config.signatory2Name,
          config.signatory2Title,
          config.signature2DataUrl
        );
      } else if (config.signatory1Name.trim() || config.signatory1Title.trim()) {
        await drawSignatureBlock(
          rightSigX,
          config.signatory1Name,
          config.signatory1Title,
          config.signature1DataUrl
        );
      } else if (config.signatory2Name.trim() || config.signatory2Title.trim()) {
        await drawSignatureBlock(
          rightSigX,
          config.signatory2Name,
          config.signatory2Title,
          config.signature2DataUrl
        );
      }
    }
  }

  // QR Verification Code (encodes full ?no= verification URL so scanning opens the certificate page directly)
  if (config.showQrCode && (participant.barcode || participant.certificateNumber)) {
    try {
      const rawCode = resolveCertificateBarcodeValue(participant);
      const verifyBase = loadVerifyBaseUrl();
      const payload = verifyBase ? buildVerificationUrl(verifyBase, rawCode) : rawCode;
      const qrDataUrl = await generateQrWithLogoDataUrl(payload, {
        width: 420,
        margin: 1,
        darkColor: '#0F1114',
        lightColor: '#FFFFFF',
        logoUrl: config.logoDataUrl || undefined,
      });
      const qrImg = await loadImage(qrDataUrl);
      const placement = computeCertificateQrPlacement(canvasWidth, canvasHeight, config);

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(placement.boxX, placement.boxY, placement.boxSize, placement.boxSize);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 2;
      ctx.strokeRect(placement.boxX, placement.boxY, placement.boxSize, placement.boxSize);
      ctx.drawImage(qrImg, placement.qX, placement.qY, placement.qSize, placement.qSize);
    } catch {
      // ignore QR failure
    }
  }

  return orientation;
}

export async function renderCertificateBackToCanvas(
  canvas: HTMLCanvasElement,
  backBgDataUrl: string | null | undefined,
  orientation: CertificateOrientation = 'landscape'
): Promise<boolean> {
  const { width, height } = getCertificateDimensions(orientation);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  if (!backBgDataUrl) return false;

  try {
    const img = await loadImage(backBgDataUrl);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const scale = Math.max(width / img.width, height / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    ctx.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);
    return true;
  } catch {
    return false;
  }
}

export async function generateCertificateDataUrl(
  config: CertificateConfig,
  participant: Pick<
    Participant,
    'barcode' | 'name' | 'ttl' | 'institution' | 'category' | 'award' | 'certificateNumber'
  > &
    Partial<Pick<Participant, 'eventName' | 'organizer'>>
): Promise<string> {
  const canvas = document.createElement('canvas');
  await renderCertificateToCanvas(canvas, config, participant);
  return canvas.toDataURL('image/png', 1.0);
}

export async function downloadCertificatePdf(
  config: CertificateConfig,
  participant: Pick<
    Participant,
    'barcode' | 'name' | 'ttl' | 'institution' | 'category' | 'award' | 'certificateNumber'
  > &
    Partial<Pick<Participant, 'eventName' | 'organizer'>>
): Promise<string> {
  const canvas = document.createElement('canvas');
  const orientation = await renderCertificateToCanvas(canvas, config, participant);
  const dataUrl = canvas.toDataURL('image/png', 1.0);
  const pdfW = orientation === 'portrait' ? 210 : 297;
  const pdfH = orientation === 'portrait' ? 297 : 210;

  const pdf = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });
  pdf.addImage(dataUrl, 'PNG', 0, 0, pdfW, pdfH, undefined, 'FAST');

  if (config.customBgBackDataUrl) {
    const backCanvas = document.createElement('canvas');
    const renderedBack = await renderCertificateBackToCanvas(
      backCanvas,
      config.customBgBackDataUrl,
      orientation
    );
    if (renderedBack) {
      pdf.addPage('a4', orientation);
      pdf.addImage(backCanvas.toDataURL('image/png', 1.0), 'PNG', 0, 0, pdfW, pdfH, undefined, 'FAST');
    }
  }

  const safeName = (participant.name || 'peserta')
    .replace(/[^a-zA-Z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '_');
  const safeCode = (participant.barcode || '').replace(/[^a-zA-Z0-9-]/g, '');
  const filename = safeCode ? `Sertifikat_${safeCode}_${safeName}.pdf` : `Sertifikat_${safeName}.pdf`;
  pdf.save(filename);
  return dataUrl;
}

export function buildBatchCertificatesPdfFilename(eventId: string, count: number): string {
  const safeEvent = (eventId || 'FORKI_JEPARA')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  const safeCount = Math.max(0, Math.floor(Number(count) || 0));
  return `Semua_Sertifikat_${safeEvent || 'FORKI_JEPARA'}_${safeCount}_Peserta_A4.pdf`;
}

export interface BatchCertificatesPdfOptions {
  eventId?: string;
  includeBack?: boolean;
  onProgress?: (done: number, total: number) => void;
}

/**
 * Generates and downloads a single multi-page A4 PDF (portrait or landscape matching the template)
 * containing every certificate in the provided array.
 * Uses high-quality JPEG frames and caches the back canvas once so large batches remain fast.
 */
export async function downloadAllCertificatesPdf(
  config: CertificateConfig,
  participants: Array<
    Pick<
      Participant,
      'barcode' | 'name' | 'ttl' | 'institution' | 'category' | 'award' | 'certificateNumber'
    > &
      Partial<Pick<Participant, 'eventName' | 'organizer'>>
  >,
  options: BatchCertificatesPdfOptions = {}
): Promise<string> {
  if (!participants.length) {
    throw new Error('Belum ada data sertifikat untuk diunduh sebagai PDF.');
  }

  const total = participants.length;
  const orientation = await resolveCertificateOrientation(config);
  const pdfW = orientation === 'portrait' ? 210 : 297;
  const pdfH = orientation === 'portrait' ? 297 : 210;

  const pdf = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const canvas = document.createElement('canvas');
  let backDataUrl: string | null = null;
  if ((options.includeBack ?? true) && config.customBgBackDataUrl) {
    const backCanvas = document.createElement('canvas');
    const renderedBack = await renderCertificateBackToCanvas(
      backCanvas,
      config.customBgBackDataUrl,
      orientation
    );
    if (renderedBack) {
      backDataUrl = backCanvas.toDataURL('image/jpeg', 0.9);
    }
  }

  for (let i = 0; i < total; i++) {
    const participant = participants[i];
    if (i > 0) {
      pdf.addPage('a4', orientation);
    }

    await renderCertificateToCanvas(canvas, config, participant);
    const frontDataUrl = canvas.toDataURL('image/jpeg', 0.9);
    pdf.addImage(frontDataUrl, 'JPEG', 0, 0, pdfW, pdfH, undefined, 'FAST');

    if (backDataUrl) {
      pdf.addPage('a4', orientation);
      pdf.addImage(backDataUrl, 'JPEG', 0, 0, pdfW, pdfH, undefined, 'FAST');
    }

    options.onProgress?.(i + 1, total);

    // Yield to event loop so progress UI paints smoothly on large batches
    if (i < total - 1) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  const filename = buildBatchCertificatesPdfFilename(options.eventId || 'FORKI_JEPARA', total);
  pdf.save(filename);
  return filename;
}

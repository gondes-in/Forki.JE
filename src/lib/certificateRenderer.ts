import { jsPDF } from 'jspdf';
import type { CertificateConfig, Participant } from '../types';
import { resolveCertificateBarcodeValue } from './certificateUtils';
import { generateQrWithLogoDataUrl } from './qrWithLogo';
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
  resolveIjazahFieldPos,
  shouldRenderIjazahLayout,
} from './certificateLayout';
import { resolveDynamicFieldPositions } from './certificateDrag';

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
  fieldPositions: {},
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

  // When using the SHINDOKA Ijazah portrait sheet (either built-in default or uploaded clean blank portrait template),
  // fill the active participant's own biodata accurately into each slot including Tempat / Tgl Lahir.
  const isIjazahSheet = shouldRenderIjazahLayout(config, orientation, isImageBg);
  const maskSamplePlaceholders = !config.customBgDataUrl;
  const drawDynamicParticipantText =
    !isIjazahSheet && (!isBuiltinIjazah || config.showBuiltinTextOnCustom);
  const drawFullText = (!isImageBg || config.showBuiltinTextOnCustom) && !isIjazahSheet;

  if (isIjazahSheet) {
    const fields = buildIjazahFieldData(participant, config);
    const drawFittedLeftText = (
      text: string,
      x: number,
      y: number,
      maxWidth: number,
      startPx: number,
      minPx: number,
      weight: number | string,
      family: string,
      color: string
    ) => {
      if (!text) return;
      let px = startPx;
      ctx.font = `${weight} ${px}px ${family}`;
      while (ctx.measureText(text).width > maxWidth && px > minPx) {
        px -= 1;
        ctx.font = `${weight} ${px}px ${family}`;
      }
      ctx.fillStyle = color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y, maxWidth);
    };

    const drawFittedCenterText = (
      text: string,
      centerX: number,
      y: number,
      maxWidth: number,
      startPx: number,
      minPx: number,
      weight: number | string,
      family: string,
      color: string
    ) => {
      if (!text) return;
      let px = startPx;
      ctx.font = `${weight} ${px}px ${family}`;
      while (ctx.measureText(text).width > maxWidth && px > minPx) {
        px -= 1;
        ctx.font = `${weight} ${px}px ${family}`;
      }
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, centerX, y, maxWidth);
    };

    const maskRect = (xPct: number, yPct: number, wPct: number, hPct: number) => {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(
        (canvasWidth * xPct) / 100,
        (canvasHeight * yPct) / 100,
        (canvasWidth * wPct) / 100,
        (canvasHeight * hPct) / 100
      );
    };

    const drawLine = (x1Pct: number, x2Pct: number, yPct: number) => {
      ctx.strokeStyle = '#9CA3AF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo((canvasWidth * x1Pct) / 100, (canvasHeight * yPct) / 100);
      ctx.lineTo((canvasWidth * x2Pct) / 100, (canvasHeight * yPct) / 100);
      ctx.stroke();
    };

    const certNoPos = resolveIjazahFieldPos('certificateNumber', config.fieldPositions);
    const namePos = resolveIjazahFieldPos('name', config.fieldPositions);
    const ttlPos = resolveIjazahFieldPos('ttl', config.fieldPositions);
    const instPos = resolveIjazahFieldPos('institution', config.fieldPositions);
    const examDatePos = resolveIjazahFieldPos('examDate', config.fieldPositions);
    const examCityPos = resolveIjazahFieldPos('examCity', config.fieldPositions);
    const awardPos = resolveIjazahFieldPos('award', config.fieldPositions);
    const issuedAtPos = resolveIjazahFieldPos('issuedAt', config.fieldPositions);
    const examLineCustomized = Boolean(
      config.fieldPositions?.examDate || config.fieldPositions?.examCity
    );

    // 1. Top Certificate Number — mask sample number only on built-in sample asset, draw centered below emblem
    if (maskSamplePlaceholders) {
      maskRect(14.5, 14.7, 38.5, 2.0);
    }
    if (config.showCertificateNumber && fields.certificateNumber) {
      drawFittedCenterText(
        fields.certificateNumber,
        (canvasWidth * certNoPos.x) / 100,
        (canvasHeight * certNoPos.y) / 100,
        canvasWidth * 0.7,
        28,
        20,
        800,
        '"Roboto Slab", "Noto Serif", Georgia, serif',
        '#111827'
      );
    }

    // 2. Biodata Row 1: Nama (colon at 37.06..37.46, value/line at y=56.65..58.63, x=39.05..86.26)
    if (maskSamplePlaceholders) {
      maskRect(38.4, 56.3, 48.8, 2.7);
      drawLine(38.8, 86.3, 58.5);
    }
    drawFittedLeftText(
      fields.name || 'NAMA PESERTA',
      (canvasWidth * namePos.x) / 100,
      (canvasHeight * namePos.y) / 100,
      canvasWidth * 0.465,
      34,
      22,
      800,
      '"Roboto Slab", "Noto Serif", Georgia, serif',
      '#111827'
    );

    // 3. Biodata Row 2: Tempat / tgl lahir (colon at 37.06..37.51, value/line at y=60.08..62.10, x=38.83..85.69)
    if (maskSamplePlaceholders) {
      maskRect(38.4, 59.8, 48.8, 2.7);
      drawLine(38.8, 86.3, 62.0);
    }
    if (fields.ttl) {
      drawFittedLeftText(
        fields.ttl,
        (canvasWidth * ttlPos.x) / 100,
        (canvasHeight * ttlPos.y) / 100,
        canvasWidth * 0.465,
        32,
        22,
        800,
        '"Roboto Slab", "Noto Serif", Georgia, serif',
        '#111827'
      );
    }

    // 4. Biodata Row 3: Pengcab (colon at ~37.0..37.5, value/line at y=63.31..65.24, x=38.8..85.18)
    if (maskSamplePlaceholders) {
      maskRect(38.4, 63.0, 48.8, 2.7);
      drawLine(38.8, 86.3, 65.1);
    }
    if (config.showInstitution && fields.pengcab) {
      drawFittedLeftText(
        fields.pengcab,
        (canvasWidth * instPos.x) / 100,
        (canvasHeight * instPos.y) / 100,
        canvasWidth * 0.465,
        32,
        22,
        800,
        '"Roboto Slab", "Noto Serif", Georgia, serif',
        '#111827'
      );
    }

    // 5. Exam Date & Location ("Telah lulus ujian pada tanggal <examDate> di <examCity>" at y=68.55..70.00)
    if (maskSamplePlaceholders) {
      maskRect(46.0, 68.2, 40.4, 2.2);
      drawLine(46.3, 63.5, 69.9);
    }
    drawFittedCenterText(
      fields.examDate,
      (canvasWidth * examDatePos.x) / 100,
      (canvasHeight * examDatePos.y) / 100,
      canvasWidth * 0.168,
      25,
      18,
      600,
      '"Noto Serif", Georgia, serif',
      '#111827'
    );
    if (!examLineCustomized) {
      ctx.fillStyle = '#1F2937';
      ctx.font = '500 27px "Noto Serif", Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('di', canvasWidth * 0.649, canvasHeight * 0.691);
    }
    if (maskSamplePlaceholders) {
      drawLine(66.3, 85.4, 69.9);
    }
    drawFittedCenterText(
      fields.examCity,
      (canvasWidth * examCityPos.x) / 100,
      (canvasHeight * examCityPos.y) / 100,
      canvasWidth * 0.186,
      25,
      18,
      700,
      '"Noto Serif", Georgia, serif',
      '#111827'
    );

    // 6. Belt & Kyu Rank ("dan berhak menyandang <rank>" — label ends at 47.61, value at 48.92.., y=70.97..72.46)
    if (maskSamplePlaceholders) {
      maskRect(48.3, 70.7, 37.5, 2.2);
      drawLine(48.6, 82.8, 72.3);
    }
    if ((config.showAward || fields.rank) && fields.rank) {
      drawFittedLeftText(
        fields.rank,
        (canvasWidth * awardPos.x) / 100,
        (canvasHeight * awardPos.y) / 100,
        canvasWidth * 0.332,
        27,
        19,
        700,
        '"Noto Serif", Georgia, serif',
        '#111827'
      );
    }

    // 7. Issued Place & Date ("Di keluarkan di <issuedAt>" — "Di keluarkan di" ends at ~59.2, value at 59.69..84.49, y=74.19..75.56)
    if (maskSamplePlaceholders) {
      maskRect(59.4, 73.9, 26.8, 2.1);
    }
    if (fields.issuedAt) {
      drawFittedLeftText(
        fields.issuedAt,
        (canvasWidth * issuedAtPos.x) / 100,
        (canvasHeight * issuedAtPos.y) / 100,
        canvasWidth * 0.258,
        26,
        19,
        500,
        '"Noto Serif", Georgia, serif',
        '#111827'
      );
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
    const dynPos = resolveDynamicFieldPositions(config, canvasHeight, drawFullText);
    const certNumXPos = (canvasWidth * dynPos.certificateNumber.x) / 100;
    const certNumYPos = (canvasHeight * dynPos.certificateNumber.y) / 100;
    const nameXPos = (canvasWidth * dynPos.name.x) / 100;
    const nameYPos = (canvasHeight * dynPos.name.y) / 100;
    const ttlXPos = (canvasWidth * dynPos.ttl.x) / 100;
    const ttlYPos = (canvasHeight * dynPos.ttl.y) / 100;
    const instXPos = (canvasWidth * dynPos.institution.x) / 100;
    const instYPos = (canvasHeight * dynPos.institution.y) / 100;
    const detailXPos = (canvasWidth * dynPos.award.x) / 100;
    const detailYPos = (canvasHeight * dynPos.award.y) / 100;

    if (drawFullText) {
      const headerTop = config.logoDataUrl ? 344 : 262;
      const effectiveOrganizer = participant.organizer?.trim() || config.organizer.trim();
      if (effectiveOrganizer) {
        ctx.fillStyle = palette.muted;
        ctx.font = '600 30px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(effectiveOrganizer.toUpperCase(), cx, headerTop);
      }

      ctx.fillStyle = palette.primary;
      ctx.font = '700 84px "Playfair Display", Georgia, serif';
      ctx.fillText(config.heading.trim() || 'SERTIFIKAT PENGHARGAAN', cx, headerTop + 98);

      const certNumFontSize = config.certificateNumberFontSize ?? 28;
      if (config.showCertificateNumber && (participant.certificateNumber || participant.barcode)) {
        ctx.fillStyle = palette.muted;
        ctx.font = `500 ${certNumFontSize}px "JetBrains Mono", monospace`;
        ctx.fillText(
          participant.certificateNumber
            ? `Nomor: ${participant.certificateNumber}`
            : `Kode Peserta: ${participant.barcode}`,
          certNumXPos,
          certNumYPos
        );
      }

      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx - 180, headerTop + 222);
      ctx.lineTo(cx + 180, headerTop + 222);
      ctx.stroke();

      ctx.fillStyle = palette.muted;
      ctx.font = '500 34px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        config.subtitle.trim() || 'Diberikan kepada',
        cx,
        (canvasHeight * Math.max(25, config.nameY - 8)) / 100
      );
    } else if (
      config.showCertificateNumber &&
      (participant.certificateNumber || participant.barcode)
    ) {
      const certNumFontSize = config.certificateNumberFontSize ?? 32;
      ctx.fillStyle = config.nameColor || '#0F172A';
      ctx.font = `600 ${certNumFontSize}px "JetBrains Mono", monospace`;
      ctx.fillText(
        participant.certificateNumber
          ? `Nomor: ${participant.certificateNumber}`
          : `Kode Peserta: ${participant.barcode}`,
        certNumXPos,
        certNumYPos
      );
    }

    // Participant Name
    let effectiveFontSize = config.nameFontSize;
    const maxNameWidth = canvasWidth - 360;
    ctx.font = `700 ${effectiveFontSize}px "Playfair Display", Georgia, serif`;
    while (
      ctx.measureText(participant.name || 'Nama Peserta').width > maxNameWidth &&
      effectiveFontSize > 44
    ) {
      effectiveFontSize -= 4;
      ctx.font = `700 ${effectiveFontSize}px "Playfair Display", Georgia, serif`;
    }
    ctx.fillStyle = isImageBg ? config.nameColor : palette.nameDefault;
    ctx.fillText(participant.name || 'Nama Peserta', nameXPos, nameYPos);

    if (!isImageBg) {
      const measuredName = Math.min(
        maxNameWidth,
        ctx.measureText(participant.name || 'Nama Peserta').width + 120
      );
      ctx.strokeStyle = palette.rule;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(nameXPos - Math.max(360, measuredName / 2), nameYPos + effectiveFontSize * 0.62);
      ctx.lineTo(nameXPos + Math.max(360, measuredName / 2), nameYPos + effectiveFontSize * 0.62);
      ctx.stroke();
    }

    // Tempat / Tanggal Lahir (dynamic themes & landscape custom templates)
    const ttlText = (participant.ttl || '').trim();
    if (ttlText) {
      ctx.fillStyle = isImageBg ? config.nameColor : palette.muted;
      ctx.font = '500 28px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(`Tempat / Tgl Lahir: ${ttlText}`, ttlXPos, ttlYPos);
    }

    // Institution
    if (config.showInstitution && participant.institution) {
      ctx.fillStyle = isImageBg ? config.nameColor : palette.muted;
      ctx.font = '600 36px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(participant.institution, instXPos, instYPos);
    }

    // Award & Category
    if (config.showAward && participant.award) {
      ctx.fillStyle = isImageBg ? config.nameColor : palette.primary;
      ctx.font = '700 44px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(participant.award, detailXPos, detailYPos);
    }

    if (drawFullText) {
      const descStart = config.showAward && participant.award ? detailYPos + 64 : detailYPos;
      const effectiveEventName = participant.eventName?.trim() || config.eventName.trim();
      const categoryText = participant.category ? ` pada cabang ${participant.category}` : '';
      const fullBody = `${config.bodyPrefix.trim()} ${effectiveEventName}${categoryText}`.trim();
      ctx.fillStyle = palette.muted;
      ctx.font = '400 32px "Plus Jakarta Sans", sans-serif';
      drawWrappedText(ctx, fullBody, detailXPos, descStart, Math.min(1720, canvasWidth - 320), 48);
    } else if (participant.category) {
      const catY = config.showAward && participant.award ? detailYPos + 54 : detailYPos;
      ctx.fillStyle = config.nameColor || palette.muted;
      ctx.font = '500 32px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(participant.category, detailXPos, catY);
    }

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

  // QR Verification Code ONLY (clean QR box centered between Left TTD & Right TTD — no certificate number text below)
  if (config.showQrCode && (participant.barcode || participant.certificateNumber)) {
    try {
      const rawCode = resolveCertificateBarcodeValue(participant);
      const payload =
        typeof window !== 'undefined' && window.location?.origin
          ? `${window.location.origin}/?portal=1&code=${encodeURIComponent(rawCode)}`
          : rawCode;
      const qrDataUrl = await generateQrWithLogoDataUrl(payload, {
        width: 420,
        margin: 1,
        darkColor: '#0F1114',
        lightColor: '#FFFFFF',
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
    const scale = Math.min(width / img.width, height / img.height);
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

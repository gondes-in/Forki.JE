import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import type { ShindokaLayoutConfig, ShindokaParticipant } from '../types/shindoka';
import {
  assignUniquePdfFilenames,
  buildVerificationUrl,
  formatTemplateText,
  getGoogleDrivePhotoThumbnailUrl,
  normalizeCellText,
  normalizeQrKey,
  sanitizePdfFilenameBase,
} from './shindokaNormalizer';
import {
  DEFAULT_SHINDOKA_TEMPLATE_URL,
  SHINDOKA_DEFAULT_FONT_FAMILY,
} from './shindokaPreset';

async function waitForWebFontsReady(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => window.setTimeout(resolve, 750)),
    ]);
  } catch {
    // ignore web font loading wait failure
  }
}

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();

function loadImageSafe(src: string, useCors: boolean): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  const cacheKey = `${useCors ? 'cors' : 'nocors'}::${src}`;
  const existing = imageCache.get(cacheKey);
  if (existing) return existing;

  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    if (useCors && !src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    const timer = window.setTimeout(() => {
      resolve(null);
    }, 10000);

    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      imageCache.delete(cacheKey);
      resolve(null);
    };
    img.src = src;
  });

  imageCache.set(cacheKey, promise);
  return promise;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawImageCoverOrContain(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  fit: 'cover' | 'contain'
): void {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;

  const imgRatio = iw / ih;
  const boxRatio = dw / dh;

  ctx.save();
  ctx.beginPath();
  ctx.rect(dx, dy, dw, dh);
  ctx.clip();

  if (fit === 'contain') {
    let rw = dw;
    let rh = dh;
    if (imgRatio > boxRatio) {
      rh = dw / imgRatio;
    } else {
      rw = dh * imgRatio;
    }
    const rx = dx + (dw - rw) / 2;
    const ry = dy + (dh - rh) / 2;
    ctx.drawImage(img, rx, ry, rw, rh);
  } else {
    let sx = 0;
    let sy = 0;
    let sw = iw;
    let sh = ih;
    if (imgRatio > boxRatio) {
      sw = ih * boxRatio;
      sx = (iw - sw) / 2;
    } else {
      sh = iw / boxRatio;
      sy = (ih - sh) / 2;
    }
    ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
  }

  ctx.restore();
}

function drawPhotoFallbackPlaceholder(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  nama: string
): void {
  ctx.save();
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = Math.max(1.5, w * 0.012);
  ctx.strokeRect(x, y, w, h);

  // Subtle silhouette icon
  const cx = x + w / 2;
  const cy = y + h * 0.38;
  const headR = Math.min(w, h) * 0.14;
  ctx.fillStyle = '#CBD5E1';
  ctx.beginPath();
  ctx.arc(cx, cy, headR, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, y + h * 0.78, Math.min(w, h) * 0.26, Math.PI, 0);
  ctx.fill();

  ctx.fillStyle = '#475569';
  ctx.font = `600 ${Math.max(10, Math.round(w * 0.1))}px "IBM Plex Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  const label = nama ? 'PAS FOTO' : 'FOTO';
  ctx.fillText(label, cx, y + h - Math.max(6, h * 0.05));
  ctx.restore();
}

function drawFittedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  options: {
    x: number;
    y: number;
    maxWidthPx: number;
    align: 'left' | 'center' | 'right';
    fontSizePx: number;
    fontWeight: string;
    fontFamily?: string;
    color: string;
    autoShrink: boolean;
    baseline?: CanvasTextBaseline;
  }
): void {
  const cleanText = normalizeCellText(text);
  if (!cleanText) return;

  ctx.save();
  let currentSize = Math.max(8, options.fontSizePx);
  const minSize = Math.max(8, currentSize * 0.48);
  const fontFamily = options.fontFamily?.trim() || SHINDOKA_DEFAULT_FONT_FAMILY;

  ctx.font = `${options.fontWeight} ${currentSize}px ${fontFamily}`;
  if (options.autoShrink && options.maxWidthPx > 0) {
    while (ctx.measureText(cleanText).width > options.maxWidthPx && currentSize > minSize) {
      currentSize -= 0.75;
      ctx.font = `${options.fontWeight} ${currentSize}px ${fontFamily}`;
    }
  }

  ctx.fillStyle = options.color || '#111111';
  ctx.textAlign = options.align;
  ctx.textBaseline = options.baseline || 'middle';
  ctx.fillText(cleanText, options.x, options.y);
  ctx.restore();
}

export interface RenderIjazahOptions {
  participant: ShindokaParticipant;
  layout: ShindokaLayoutConfig;
  templateSrc?: string | null;
  verifyBaseUrl: string;
  scale?: number;
}

/**
 * Merender 1 sertifikat SHINDOKA ke HTML5 Canvas di sisi klien tanpa memanggil API AI apa pun.
 */
export async function renderShindokaIjazahCanvas(
  options: RenderIjazahOptions
): Promise<HTMLCanvasElement> {
  const { participant, layout, verifyBaseUrl, scale = 1 } = options;
  const tplUrl = options.templateSrc || DEFAULT_SHINDOKA_TEMPLATE_URL;

  const tplImg = await loadImageSafe(tplUrl, !tplUrl.startsWith('/'));
  await waitForWebFontsReady();
  const baseW = tplImg?.naturalWidth || 1414;
  const baseH = tplImg?.naturalHeight || 2000;

  const W = Math.round(baseW * scale);
  const H = Math.round(baseH * scale);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung HTML5 Canvas 2D.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  if (tplImg) {
    ctx.drawImage(tplImg, 0, 0, W, H);
  }

  // 1. PAS FOTO (centerX, centerY, width % W, height % H, cover/contain)
  const pf = layout.pas_foto;
  if (pf.visible !== false) {
    const pfW = (pf.width / 100) * W;
    const pfH = (pf.height / 100) * H;
    const pfX = (pf.centerX / 100) * W - pfW / 2;
    const pfY = (pf.centerY / 100) * H - pfH / 2;

    const thumbUrl = getGoogleDrivePhotoThumbnailUrl(participant.fotoDriveUrl, 800);
    if (thumbUrl) {
      const photoImg = await loadImageSafe(thumbUrl, true);
      if (photoImg) {
        drawImageCoverOrContain(ctx, photoImg, pfX, pfY, pfW, pfH, pf.fit);
      } else {
        drawPhotoFallbackPlaceholder(ctx, pfX, pfY, pfW, pfH, participant.nama);
      }
    } else {
      drawPhotoFallbackPlaceholder(ctx, pfX, pfY, pfW, pfH, participant.nama);
    }
  }

  // 2. NOMOR IJAZAH
  const noCfg = layout.nomor_ijazah;
  if (noCfg.visible && participant.nomorIjazah) {
    const maxWPx = (noCfg.maxWidth / 100) * W;
    let drawX = (noCfg.centerX / 100) * W;
    if (noCfg.align === 'left') {
      drawX -= maxWPx / 2;
    } else if (noCfg.align === 'right') {
      drawX += maxWPx / 2;
    }
    drawFittedText(ctx, participant.nomorIjazah, {
      x: drawX,
      y: (noCfg.y / 100) * H,
      maxWidthPx: maxWPx,
      align: noCfg.align,
      fontSizePx: (noCfg.fontSizePct / 100) * H,
      fontWeight: noCfg.fontWeight,
      fontFamily: noCfg.fontFamily,
      color: noCfg.color,
      autoShrink: true,
    });
  }

  // 3. NAMA
  if (layout.nama.visible !== false) {
    drawFittedText(ctx, participant.nama, {
      x: (layout.nama.x / 100) * W,
      y: (layout.nama.y / 100) * H,
      maxWidthPx: (layout.nama.maxWidth / 100) * W,
      align: layout.nama.align,
      fontSizePx: (layout.nama.fontSizePct / 100) * H,
      fontWeight: layout.nama.fontWeight,
      fontFamily: layout.nama.fontFamily,
      color: layout.nama.color,
      autoShrink: layout.nama.autoShrink,
    });
  }

  // 4. TEMPAT TANGGAL LAHIR
  if (layout.ttl.visible !== false) {
    drawFittedText(ctx, participant.ttl, {
      x: (layout.ttl.x / 100) * W,
      y: (layout.ttl.y / 100) * H,
      maxWidthPx: (layout.ttl.maxWidth / 100) * W,
      align: layout.ttl.align,
      fontSizePx: (layout.ttl.fontSizePct / 100) * H,
      fontWeight: layout.ttl.fontWeight,
      fontFamily: layout.ttl.fontFamily,
      color: layout.ttl.color,
      autoShrink: layout.ttl.autoShrink,
    });
  }

  // 5. PENGCAB
  if (layout.pengcab.visible !== false) {
    drawFittedText(ctx, participant.pengcab, {
      x: (layout.pengcab.x / 100) * W,
      y: (layout.pengcab.y / 100) * H,
      maxWidthPx: (layout.pengcab.maxWidth / 100) * W,
      align: layout.pengcab.align,
      fontSizePx: (layout.pengcab.fontSizePct / 100) * H,
      fontWeight: layout.pengcab.fontWeight,
      fontFamily: layout.pengcab.fontFamily,
      color: layout.pengcab.color,
      autoShrink: layout.pengcab.autoShrink,
    });
  }

  // 6. UJIAN INFO (dengan mask box putih/custom)
  const ujian = layout.ujian_info;
  if (ujian.visible !== false) {
    const ujianBoxX = (ujian.x / 100) * W;
    const ujianBoxY = (ujian.y / 100) * H;
    const ujianBoxW = (ujian.width / 100) * W;
    const ujianBoxH = (ujian.height / 100) * H;
    const ujianText = formatTemplateText(ujian.template, participant);

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, ujian.maskOpacity));
    ctx.fillStyle = ujian.maskBg || '#FFFFFF';
    ctx.fillRect(ujianBoxX, ujianBoxY - ujianBoxH / 2, ujianBoxW, ujianBoxH);
    ctx.restore();

    const ujianAnchorX =
      ujian.align === 'center'
        ? ujianBoxX + ujianBoxW / 2
        : ujian.align === 'right'
          ? ujianBoxX + ujianBoxW
          : ujianBoxX + Math.max(2, W * 0.002);

    drawFittedText(ctx, ujianText, {
      x: ujianAnchorX,
      y: ujianBoxY,
      maxWidthPx: Math.max(20, ujianBoxW - W * 0.004),
      align: ujian.align,
      fontSizePx: (ujian.fontSizePct / 100) * H,
      fontWeight: ujian.fontWeight,
      fontFamily: ujian.fontFamily,
      color: ujian.color,
      autoShrink: true,
    });
  }

  // 7. TINGKAT SABUK
  if (layout.tingkat_sabuk.visible !== false) {
    drawFittedText(ctx, participant.tingkatSabuk, {
      x: (layout.tingkat_sabuk.x / 100) * W,
      y: (layout.tingkat_sabuk.y / 100) * H,
      maxWidthPx: (layout.tingkat_sabuk.maxWidth / 100) * W,
      align: layout.tingkat_sabuk.align,
      fontSizePx: (layout.tingkat_sabuk.fontSizePct / 100) * H,
      fontWeight: layout.tingkat_sabuk.fontWeight,
      fontFamily: layout.tingkat_sabuk.fontFamily,
      color: layout.tingkat_sabuk.color,
      autoShrink: layout.tingkat_sabuk.autoShrink,
    });
  }

  // 8. TANGGAL TERBIT (dengan mask box)
  const terbit = layout.tanggal_terbit;
  if (terbit.visible !== false) {
    const terbitBoxX = (terbit.x / 100) * W;
    const terbitBoxY = (terbit.y / 100) * H;
    const terbitBoxW = (terbit.width / 100) * W;
    const terbitBoxH = (terbit.height / 100) * H;
    const terbitText = formatTemplateText(terbit.template, participant);

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, terbit.maskOpacity));
    ctx.fillStyle = terbit.maskBg || '#FFFFFF';
    ctx.fillRect(terbitBoxX, terbitBoxY - terbitBoxH / 2, terbitBoxW, terbitBoxH);
    ctx.restore();

    const terbitAnchorX =
      terbit.align === 'center'
        ? terbitBoxX + terbitBoxW / 2
        : terbit.align === 'right'
          ? terbitBoxX + terbitBoxW
          : terbitBoxX + Math.max(2, W * 0.002);

    drawFittedText(ctx, terbitText, {
      x: terbitAnchorX,
      y: terbitBoxY,
      maxWidthPx: Math.max(20, terbitBoxW - W * 0.004),
      align: terbit.align,
      fontSizePx: (terbit.fontSizePct / 100) * H,
      fontWeight: terbit.fontWeight,
      fontFamily: terbit.fontFamily,
      color: terbit.color,
      autoShrink: true,
    });
  }

  // 9. QR CODE VERIFIKASI
  const qrCfg = layout.qr_code;
  if (qrCfg.visible !== false) {
    const qrKey = normalizeQrKey(participant.qrKey || participant.nomorIjazah || participant.id);
    const qrUrl = buildVerificationUrl(verifyBaseUrl, qrKey);
    const qrOuterSize = (qrCfg.width / 100) * W;
    const qrX = (qrCfg.centerX / 100) * W - qrOuterSize / 2;
    const qrY = (qrCfg.centerY / 100) * H - qrOuterSize / 2;
    const pad = Math.max(0, qrCfg.paddingPx * scale);
    const innerSize = Math.max(24, Math.round(qrOuterSize - pad * 2));

    const qrCanvas = document.createElement('canvas');
    await QRCode.toCanvas(qrCanvas, qrUrl, {
      width: innerSize,
      margin: 0,
      errorCorrectionLevel: qrCfg.errorCorrectionLevel || 'M',
      color: {
        dark: '#111111',
        light: qrCfg.bg || '#FFFFFF',
      },
    });

    ctx.save();
    drawRoundedRectPath(ctx, qrX, qrY, qrOuterSize, qrOuterSize, qrCfg.borderRadiusPx * scale);
    ctx.fillStyle = qrCfg.bg || '#FFFFFF';
    ctx.fill();
    ctx.clip();
    ctx.drawImage(qrCanvas, qrX + pad, qrY + pad, innerSize, innerSize);
    ctx.restore();
  }

  return canvas;
}

export async function renderIjazahPngBlob(options: RenderIjazahOptions): Promise<Blob> {
  const canvas = await renderShindokaIjazahCanvas(options);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Gagal mengekspor canvas menjadi PNG.'));
    }, 'image/png');
  });
}

export async function renderIjazahPdfBlob(options: RenderIjazahOptions): Promise<Blob> {
  const canvas = await renderShindokaIjazahCanvas(options);
  const widthMm = canvas.width >= canvas.height ? 297 : 210;
  const heightMm = Math.round((canvas.height / canvas.width) * widthMm * 100) / 100;
  const orientation = widthMm >= heightMm ? 'landscape' : 'portrait';

  const pdf = new jsPDF({
    orientation,
    unit: 'mm',
    format: [widthMm, heightMm],
    compress: true,
  });

  const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.94);
  pdf.addImage(jpegDataUrl, 'JPEG', 0, 0, widthMm, heightMm, undefined, 'FAST');
  return pdf.output('blob');
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function downloadSingleIjazahPng(options: RenderIjazahOptions): Promise<void> {
  const blob = await renderIjazahPngBlob(options);
  const baseName = sanitizePdfFilenameBase(options.participant.nama);
  triggerBrowserDownload(blob, `${baseName}.png`);
}

export async function downloadSingleIjazahPdf(options: RenderIjazahOptions): Promise<void> {
  const blob = await renderIjazahPdfBlob(options);
  const baseName = sanitizePdfFilenameBase(options.participant.nama);
  triggerBrowserDownload(blob, `${baseName}.pdf`);
}

export async function downloadBulkIjazahZipPdf(params: {
  participants: ShindokaParticipant[];
  layout: ShindokaLayoutConfig;
  templateSrc?: string | null;
  verifyBaseUrl: string;
  onProgress?: (done: number, total: number, currentName: string) => void;
}): Promise<number> {
  const { participants, layout, templateSrc, verifyBaseUrl, onProgress } = params;
  if (participants.length === 0) return 0;

  const zip = new JSZip();
  const filenameMap = assignUniquePdfFilenames(participants);

  for (let i = 0; i < participants.length; i++) {
    const p = participants[i];
    onProgress?.(i, participants.length, p.nama);
    const pdfBlob = await renderIjazahPdfBlob({
      participant: p,
      layout,
      templateSrc,
      verifyBaseUrl,
      scale: 1,
    });
    const filename = filenameMap.get(p.id) || `${sanitizePdfFilenameBase(p.nama)}.pdf`;
    zip.file(filename, pdfBlob);
  }

  onProgress?.(participants.length, participants.length, 'Mengemas arsip ZIP...');
  const zipBlob = await zip.generateAsync({ type: 'blob' });

  const today = new Date().toISOString().slice(0, 10);
  triggerBrowserDownload(zipBlob, `Ijazah_SHINDOKA_${today}.zip`);
  return participants.length;
}

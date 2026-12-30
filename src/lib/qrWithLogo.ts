import QRCode from 'qrcode';

export const SHINDOKA_QR_LOGO_DATA_URL = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg width="200" height="200" viewBox="0 0 200 200" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="100" cy="100" r="95" fill="#FFFFFF" stroke="#D90B0B" stroke-width="8"/>
    <circle cx="100" cy="100" r="61" fill="#FFFFFF" stroke="#D90B0B" stroke-width="11"/>
    <rect x="75" y="42" width="12" height="116" fill="#D90B0B"/>
    <rect x="113" y="42" width="12" height="116" fill="#D90B0B"/>
    <rect x="42" y="94" width="36" height="12" fill="#D90B0B"/>
    <rect x="122" y="94" width="36" height="12" fill="#D90B0B"/>
  </svg>`
)}`;

export const DEFAULT_QR_LOGO_URL = SHINDOKA_QR_LOGO_DATA_URL;

export interface QrLogoLayout {
  badgeX: number;
  badgeY: number;
  badgeSize: number;
  badgeRadius: number;
  logoMaxWidth: number;
  logoMaxHeight: number;
}

/**
 * Compute centered white badge + logo box within safe ~5-6% area budget
 * (requires errorCorrectionLevel: 'H' so all phones scan reliably).
 */
export function computeQrLogoLayout(qrSize: number): QrLogoLayout {
  const safeSize = Math.max(160, Math.round(qrSize));
  const badgeSize = Math.round(safeSize * 0.23);
  const badgeX = Math.round((safeSize - badgeSize) / 2);
  const badgeY = Math.round((safeSize - badgeSize) / 2);
  const badgeRadius = Math.round(badgeSize * 0.18);
  const pad = Math.round(badgeSize * 0.1);
  return {
    badgeX,
    badgeY,
    badgeSize,
    badgeRadius,
    logoMaxWidth: badgeSize - pad * 2,
    logoMaxHeight: badgeSize - pad * 2,
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat gambar QR/logo'));
    img.src = src;
  });
}

export interface GenerateQrWithLogoOptions {
  width?: number;
  margin?: number;
  darkColor?: string;
  lightColor?: string;
  logoUrl?: string;
}

/**
 * Render a scannable QR code with the SHINDOKA seal logo centered cleanly inside.
 * Falls back to plain high-ECC QR data URL if logo loading or canvas is unavailable.
 */
export async function generateQrWithLogoDataUrl(
  payload: string,
  options: GenerateQrWithLogoOptions = {}
): Promise<string> {
  const width = options.width ?? 640;
  const margin = options.margin ?? 2;
  const darkColor = options.darkColor ?? '#1E3A5F';
  const lightColor = options.lightColor ?? '#FFFFFF';
  const logoUrl = options.logoUrl ?? DEFAULT_QR_LOGO_URL;

  const baseQrUrl = await QRCode.toDataURL(payload, {
    width,
    margin,
    errorCorrectionLevel: 'H',
    color: { dark: darkColor, light: lightColor },
  });

  if (typeof document === 'undefined') {
    return baseQrUrl;
  }

  try {
    const [qrImg, logoImg] = await Promise.all([loadImage(baseQrUrl), loadImage(logoUrl)]);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = width;
    const ctx = canvas.getContext('2d');
    if (!ctx) return baseQrUrl;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(qrImg, 0, 0, width, width);

    const layout = computeQrLogoLayout(width);

    // Clean white quiet-zone badge in center
    ctx.save();
    ctx.fillStyle = lightColor;
    ctx.beginPath();
    ctx.roundRect(layout.badgeX, layout.badgeY, layout.badgeSize, layout.badgeSize, layout.badgeRadius);
    ctx.fill();

    ctx.strokeStyle =
      darkColor.toUpperCase() === '#0F1114'
        ? 'rgba(15, 17, 20, 0.14)'
        : 'rgba(30, 58, 95, 0.16)';
    ctx.lineWidth = Math.max(2, Math.round(width * 0.004));
    ctx.stroke();

    // Draw logo scaled proportionally inside badge
    const ratio = Math.min(
      layout.logoMaxWidth / logoImg.width,
      layout.logoMaxHeight / logoImg.height
    );
    const drawW = logoImg.width * ratio;
    const drawH = logoImg.height * ratio;
    const drawX = (width - drawW) / 2;
    const drawY = (width - drawH) / 2;
    ctx.drawImage(logoImg, drawX, drawY, drawW, drawH);
    ctx.restore();

    return canvas.toDataURL('image/png');
  } catch {
    return baseQrUrl;
  }
}

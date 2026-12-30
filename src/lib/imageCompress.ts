/** Exact inner photo frame ratio on the official Forki.JE card (416 × 520 px = 4:5). */
export const FORKI_PHOTO_ASPECT = 416 / 520;
/** Vertical crop bias (0 = top, 0.5 = center) so faces/heads stay nicely framed. */
export const FORKI_PHOTO_FOCUS_Y = 0.22;

export interface AutoCropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Pure helper computing a distortion-free "cover" crop rectangle from a source image
 * into a target aspect ratio, using horizontal centering and configurable vertical focus.
 */
export function computeAutoCropRect(
  srcW: number,
  srcH: number,
  targetAspect: number,
  focusY = FORKI_PHOTO_FOCUS_Y
): AutoCropRect {
  const safeW = Math.max(1, srcW);
  const safeH = Math.max(1, srcH);
  const safeAspect = targetAspect > 0 ? targetAspect : safeW / safeH;
  const clampedFocusY = Math.max(0, Math.min(1, focusY));
  const srcAspect = safeW / safeH;

  if (Math.abs(srcAspect - safeAspect) < 0.001) {
    return { sx: 0, sy: 0, sw: safeW, sh: safeH };
  }

  if (srcAspect > safeAspect) {
    // Landscape or wider image: crop left/right symmetrically around center
    const sw = Math.round(safeH * safeAspect);
    const sx = Math.max(0, Math.round((safeW - sw) / 2));
    return { sx, sy: 0, sw: Math.min(sw, safeW), sh: safeH };
  }

  // Tall portrait image: crop top/bottom with upper bias so athlete's head isn't clipped
  const sh = Math.round(safeW / safeAspect);
  const maxSy = Math.max(0, safeH - sh);
  const sy = Math.max(0, Math.min(maxSy, Math.round(maxSy * clampedFocusY)));
  return { sx: 0, sy, sw: safeW, sh: Math.min(sh, safeH) };
}

/**
 * Compress uploaded images so they fit safely inside Firestore/Supabase limits.
 * When `targetAspect` is specified (e.g. FORKI_PHOTO_ASPECT for member cards),
 * images are automatically straightened (EXIF orientation when supported) and
 * cropped/fitted seamlessly into the card frame without distortion.
 */
export async function compressImageToDataUrl(
  file: File,
  options: {
    maxWidth?: number;
    maxChars?: number;
    preferPng?: boolean;
    targetAspect?: number;
    focusY?: number;
  } = {}
): Promise<string> {
  const maxWidth = options.maxWidth ?? 2000;
  const maxChars = options.maxChars ?? 680_000;
  const targetAspect = options.targetAspect;
  const focusY = options.focusY ?? FORKI_PHOTO_FOCUS_Y;

  if (!file.type.startsWith('image/')) {
    throw new Error('Format file harus berupa gambar (JPG, PNG, atau WebP).');
  }

  // For small transparent logos/signatures without auto-crop, keep PNG if already under limit
  if (options.preferPng && !targetAspect && file.type === 'image/png') {
    const rawDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      reader.readAsDataURL(file);
    });
    if (rawDataUrl.length <= maxChars) {
      return rawDataUrl;
    }
  }

  let bitmap: ImageBitmap | null = null;
  let fallbackImg: HTMLImageElement | null = null;
  let srcW = 0;
  let srcH = 0;

  if (typeof createImageBitmap === 'function') {
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      srcW = bitmap.width;
      srcH = bitmap.height;
    } catch {
      bitmap = null;
    }
  }

  if (!bitmap) {
    const rawDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      reader.readAsDataURL(file);
    });
    fallbackImg = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gambar tidak dapat diproses.'));
      el.src = rawDataUrl;
    });
    srcW = fallbackImg.width;
    srcH = fallbackImg.height;
  }

  const drawable = (bitmap ?? fallbackImg) as CanvasImageSource;
  const crop: AutoCropRect = targetAspect
    ? computeAutoCropRect(srcW, srcH, targetAspect, focusY)
    : { sx: 0, sy: 0, sw: srcW, sh: srcH };

  const outAspect = targetAspect || crop.sw / Math.max(1, crop.sh);
  const canvas = document.createElement('canvas');
  let width = Math.min(crop.sw, maxWidth);
  if (targetAspect && maxWidth > 0 && crop.sw < maxWidth) {
    // Allow modest upscale only for crisp small portrait uploads? Keep native width to avoid blur.
    width = Math.max(240, Math.min(maxWidth, crop.sw));
  }
  let height = Math.max(1, Math.round(width / outAspect));

  const tryEncode = (mime: string, quality: number, w: number, h: number): string => {
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (mime === 'image/jpeg') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.clearRect(0, 0, w, h);
    }
    ctx.drawImage(drawable, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, w, h);
    return canvas.toDataURL(mime, quality);
  };

  try {
    if (options.preferPng) {
      let out = tryEncode('image/png', 0.92, width, height);
      if (out.length <= maxChars) return out;
      width = Math.min(width, 900);
      height = Math.max(1, Math.round(width / outAspect));
      out = tryEncode('image/webp', 0.85, width, height);
      if (out.length <= maxChars) return out;
    }

    const minWidth = targetAspect ? 240 : 600;
    for (const scale of [1, 0.85, 0.72, 0.6, 0.48, 0.38]) {
      const w = Math.max(minWidth, Math.round(width * scale));
      const h = Math.max(1, Math.round(w / outAspect));
      for (const q of [0.88, 0.78, 0.68, 0.55]) {
        const out = tryEncode('image/jpeg', q, w, h);
        if (out.length <= maxChars) return out;
      }
    }

    for (const scale of [0.6, 0.48, 0.38]) {
      const w = Math.max(minWidth, Math.round(width * scale));
      const h = Math.max(1, Math.round(w / outAspect));
      for (const q of [0.8, 0.65, 0.5]) {
        const out = tryEncode('image/webp', q, w, h);
        if (out.startsWith('data:image/webp') && out.length <= maxChars) return out;
      }
    }
  } finally {
    bitmap?.close();
  }

  throw new Error('Ukuran gambar terlalu besar setelah dikompres. Coba gunakan JPG dengan ukuran lebih kecil.');
}

export type QuarterTurn = 0 | 90 | 180 | 270;

export const FORKI_CROP_MIN_ZOOM = 0.25;
export const FORKI_CROP_MAX_ZOOM = 5;

export interface CropBackgroundOption {
  label: string;
  hex: string;
}

export const FORKI_CROP_BG_OPTIONS: CropBackgroundOption[] = [
  { label: 'Putih', hex: '#FFFFFF' },
  { label: 'Merah', hex: '#C8102E' },
  { label: 'Biru', hex: '#1D4ED8' },
  { label: 'Gelap', hex: '#0F172A' },
];

export interface InteractiveCropState {
  zoom: number; // FORKI_CROP_MIN_ZOOM .. FORKI_CROP_MAX_ZOOM (1.0 = pas bingkai 4:5)
  offsetX: number; // -1 .. 1 (fraction of max pan)
  offsetY: number; // -1 .. 1 (fraction of max pan; +1 shows top edge / pushes down)
  rotation: QuarterTurn;
  backgroundColor?: string;
}

export interface InteractiveCropGeometry {
  rotatedW: number;
  rotatedH: number;
  scale: number;
  drawW: number;
  drawH: number;
  shiftX: number;
  shiftY: number;
  maxShiftX: number;
  maxShiftY: number;
  clampedOffsetX: number;
  clampedOffsetY: number;
}

/** Default crop state using upper-center portrait bias so faces sit naturally in the 4:5 card frame. */
export function getDefaultInteractiveCropState(focusY = FORKI_PHOTO_FOCUS_Y): InteractiveCropState {
  const clampedFocusY = Math.max(0, Math.min(1, focusY));
  return {
    zoom: 1,
    offsetX: 0,
    offsetY: Math.max(-1, Math.min(1, 1 - 2 * clampedFocusY)),
    rotation: 0,
  };
}

/**
 * Zoom value (relative to cover = 1.0) that shrinks the entire rotated photo
 * so it fits completely inside the target frame without any side clipped.
 */
export function computeContainZoom(
  srcW: number,
  srcH: number,
  frameW: number,
  frameH: number,
  rotation: QuarterTurn = 0
): number {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);
  const safeFrameW = Math.max(1, frameW);
  const safeFrameH = Math.max(1, frameH);
  const isTurned = rotation === 90 || rotation === 270;
  const rotatedW = isTurned ? safeSrcH : safeSrcW;
  const rotatedH = isTurned ? safeSrcW : safeSrcH;

  const coverScale = Math.max(safeFrameW / rotatedW, safeFrameH / rotatedH);
  const containScale = Math.min(safeFrameW / rotatedW, safeFrameH / rotatedH);
  return Math.max(FORKI_CROP_MIN_ZOOM, Math.min(1, containScale / coverScale));
}

/**
 * Pure resolution-independent transform math shared between the live crop modal preview
 * and final offscreen canvas export so both match pixel-for-pixel.
 * Supports free zoom from 25% (shrunk inside frame) up to 500% (deep close-up).
 */
export function computeInteractiveCropGeometry(
  srcW: number,
  srcH: number,
  frameW: number,
  frameH: number,
  state: InteractiveCropState
): InteractiveCropGeometry {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);
  const safeFrameW = Math.max(1, frameW);
  const safeFrameH = Math.max(1, frameH);
  const isTurned = state.rotation === 90 || state.rotation === 270;
  const rotatedW = isTurned ? safeSrcH : safeSrcW;
  const rotatedH = isTurned ? safeSrcW : safeSrcH;

  const safeZoom = Number.isFinite(state.zoom)
    ? Math.max(FORKI_CROP_MIN_ZOOM, Math.min(FORKI_CROP_MAX_ZOOM, state.zoom))
    : 1;
  const baseScale = Math.max(safeFrameW / rotatedW, safeFrameH / rotatedH);
  const scale = baseScale * safeZoom;
  const drawW = rotatedW * scale;
  const drawH = rotatedH * scale;
  // Allow panning both when the photo overflows the frame AND when shrunk inside it
  const maxShiftX = Math.abs(drawW - safeFrameW) / 2;
  const maxShiftY = Math.abs(drawH - safeFrameH) / 2;
  const clampedOffsetX = Number.isFinite(state.offsetX)
    ? Math.max(-1, Math.min(1, state.offsetX))
    : 0;
  const clampedOffsetY = Number.isFinite(state.offsetY)
    ? Math.max(-1, Math.min(1, state.offsetY))
    : 0;

  return {
    rotatedW,
    rotatedH,
    scale,
    drawW,
    drawH,
    shiftX: clampedOffsetX * maxShiftX || 0,
    shiftY: clampedOffsetY * maxShiftY || 0,
    maxShiftX,
    maxShiftY,
    clampedOffsetX,
    clampedOffsetY,
  };
}

/**
 * Load an uploaded image file straightened according to EXIF orientation and capped at `maxSide` px
 * so interactive drag/zoom/rotate stays fast and crisp on mobile and desktop.
 */
export async function loadOrientedPhotoDataUrl(file: File, maxSide = 1400): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Format file harus berupa gambar (JPG, PNG, atau WebP).');
  }

  let bitmap: ImageBitmap | null = null;
  let fallbackImg: HTMLImageElement | null = null;
  let srcW = 0;
  let srcH = 0;

  if (typeof createImageBitmap === 'function') {
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      srcW = bitmap.width;
      srcH = bitmap.height;
    } catch {
      bitmap = null;
    }
  }

  if (!bitmap) {
    const rawDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      reader.readAsDataURL(file);
    });
    fallbackImg = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gambar tidak dapat diproses.'));
      el.src = rawDataUrl;
    });
    srcW = fallbackImg.width;
    srcH = fallbackImg.height;
  }

  const drawable = (bitmap ?? fallbackImg) as CanvasImageSource;
  const longest = Math.max(srcW, srcH, 1);
  const ratio = Math.min(1, maxSide / longest);
  const outW = Math.max(1, Math.round(srcW * ratio));
  const outH = Math.max(1, Math.round(srcH * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap?.close();
    throw new Error('Canvas tidak didukung browser.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(drawable, 0, 0, outW, outH);
  bitmap?.close();

  return canvas.toDataURL('image/jpeg', 0.92);
}

/**
 * Export the exact user-adjusted crop region into a crisp 4:5 JPEG Data URL
 * guaranteed to fit inside `maxChars`.
 */
export async function exportCroppedPhotoDataUrl(
  sourceDataUrl: string,
  state: InteractiveCropState,
  options: { targetWidth?: number; targetAspect?: number; maxChars?: number } = {}
): Promise<string> {
  const targetAspect = options.targetAspect ?? FORKI_PHOTO_ASPECT;
  const targetWidth = options.targetWidth ?? 520;
  const maxChars = options.maxChars ?? 280_000;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Gagal memuat gambar untuk dipotong.'));
    el.src = sourceDataUrl;
  });

  const canvas = document.createElement('canvas');
  const rad = (state.rotation * Math.PI) / 180;

  for (const sizeScale of [1, 0.85, 0.72]) {
    const outW = Math.max(320, Math.round(targetWidth * sizeScale));
    const outH = Math.max(1, Math.round(outW / targetAspect));
    const geom = computeInteractiveCropGeometry(img.width, img.height, outW, outH, state);

    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    ctx.fillStyle = state.backgroundColor || '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.save();
    ctx.translate(outW / 2 + geom.shiftX, outH / 2 + geom.shiftY);
    ctx.rotate(rad);
    ctx.scale(geom.scale, geom.scale);
    ctx.drawImage(img, -img.width / 2, -img.height / 2, img.width, img.height);
    ctx.restore();

    for (const q of [0.9, 0.82, 0.74, 0.65, 0.56]) {
      const encoded = canvas.toDataURL('image/jpeg', q);
      if (encoded.length <= maxChars) return encoded;
    }
  }

  throw new Error('Ukuran foto masih terlalu besar. Coba pilih foto dengan resolusi lebih ringan.');
}

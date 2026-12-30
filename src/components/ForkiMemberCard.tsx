import React, { useEffect, useState } from 'react';
import { Download, Loader2, UserRound } from 'lucide-react';
import type { ForkiMember } from '../types';
import { getForkiStatusInfo, normalizeForkiPhotoUrl } from '../lib/forkiMemberUtils';
import { computeAutoCropRect, FORKI_PHOTO_FOCUS_Y } from '../lib/imageCompress';

export const FORKI_CARD_TEMPLATE_URL = '/assets/forki-card-template-clean.jpg';
export const FORKI_CARD_WIDTH = 1600;
export const FORKI_CARD_HEIGHT = 1011;

let cachedCleanCardTemplatePromise: Promise<string> | null = null;

/**
 * Menghasilkan gambar template depan KTA kosong (1600x1011) tanpa contoh data atlet bawaan,
 * sehingga slot Foto, NAMA, ID, T.T.L, ALAMAT, PERGURUAN, dan MASA BERLAKU tampil bersih.
 */
export async function renderCleanMemberCardTemplateToPng(
  frontTemplateUrl?: string | null
): Promise<string> {
  if (frontTemplateUrl) return frontTemplateUrl;
  if (cachedCleanCardTemplatePromise) return cachedCleanCardTemplatePromise;

  cachedCleanCardTemplatePromise = (async () => {
    const width = FORKI_CARD_WIDTH;
    const height = FORKI_CARD_HEIGHT;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return FORKI_CARD_TEMPLATE_URL;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);

    try {
      const templateImg = await loadImage(FORKI_CARD_TEMPLATE_URL);
      ctx.drawImage(templateImg, 0, 0, width, height);
    } catch {
      ctx.fillStyle = '#5C0404';
      ctx.fillRect(0, 0, width, 240);
      ctx.fillRect(0, 934, width, 77);
    }

    // Panel data merah marun polos (menutup contoh nama/ID/TTL/alamat/perguruan)
    const panelX = 472;
    const panelY = 402;
    const panelW = 1055;
    const panelH = 439;
    const panelR = 44;
    const panelGrad = ctx.createLinearGradient(panelX, 0, panelX + panelW, 0);
    panelGrad.addColorStop(0, '#600100');
    panelGrad.addColorStop(0.36, '#780001');
    panelGrad.addColorStop(0.75, '#8E0000');
    panelGrad.addColorStop(1, '#990100');

    ctx.fillStyle = panelGrad;
    ctx.beginPath();
    ctx.moveTo(panelX, panelY);
    ctx.lineTo(panelX + panelW - panelR, panelY);
    ctx.quadraticCurveTo(panelX + panelW, panelY, panelX + panelW, panelY + panelR);
    ctx.lineTo(panelX + panelW, panelY + panelH - panelR);
    ctx.quadraticCurveTo(
      panelX + panelW,
      panelY + panelH,
      panelX + panelW - panelR,
      panelY + panelH
    );
    ctx.lineTo(panelX, panelY + panelH);
    ctx.closePath();
    ctx.fill();

    // Bingkai foto kosong
    const outerX = 38;
    const outerY = 328;
    const outerW = 444;
    const outerH = 548;
    const outerR = 56;
    const border = 14;
    ctx.fillStyle = '#7E0100';
    ctx.beginPath();
    ctx.roundRect(outerX, outerY, outerW, outerH, outerR);
    ctx.fill();

    const innerX = outerX + border;
    const innerY = outerY + border;
    const innerW = outerW - border * 2;
    const innerH = outerH - border * 2;
    const innerR = outerR - border;
    ctx.fillStyle = '#F1F5F9';
    ctx.beginPath();
    ctx.roundRect(innerX, innerY, innerW, innerH, innerR);
    ctx.fill();

    const iconSize = 144;
    const gap = 10;
    const textH = 26;
    const totalH = iconSize + gap + textH;
    const topY = innerY + (innerH - totalH) / 2;
    const scale = iconSize / 24;
    const iconLeft = innerX + (innerW - iconSize) / 2;

    ctx.save();
    ctx.translate(iconLeft, topY);
    ctx.scale(scale, scale);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.arc(12, 8, 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(12, 21, 8, Math.PI, 0, false);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#64748B';
    ctx.font = '700 25px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('FOTO ANGGOTA', innerX + innerW / 2, topY + iconSize + gap);

    // Label kolom kosong tanpa contoh data
    const labels = ['NAMA', 'ID', 'T.T.L', 'ALAMAT', 'PERGURUAN'];
    const rowCentersY = [456, 533, 610, 687, 761];
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 35px "Plus Jakarta Sans", Arial, sans-serif';
    labels.forEach((label, idx) => {
      const cy = rowCentersY[idx];
      ctx.fillText(label, 502, cy);
      ctx.fillText(':', 768, cy);
    });

    // Strip footer MASA BERLAKU kosong
    const footGrad = ctx.createLinearGradient(8, 0, 740, 0);
    footGrad.addColorStop(0, '#4A0001');
    footGrad.addColorStop(0.26, '#570000');
    footGrad.addColorStop(0.6, '#5F0001');
    footGrad.addColorStop(1, '#630100');
    ctx.fillStyle = footGrad;
    ctx.fillRect(8, 944, 730, 56);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 32px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText('MASA BERLAKU  :', 20, 971);

    return canvas.toDataURL('image/png');
  })();

  return cachedCleanCardTemplatePromise;
}

export function useCleanMemberCardTemplateUrl(frontTemplateUrl?: string | null): string {
  const [resolved, setResolved] = useState<string>(frontTemplateUrl || '');

  useEffect(() => {
    if (frontTemplateUrl) {
      setResolved(frontTemplateUrl);
      return;
    }
    let cancelled = false;
    void renderCleanMemberCardTemplateToPng(null).then((url) => {
      if (!cancelled) setResolved(url);
    });
    return () => {
      cancelled = true;
    };
  }, [frontTemplateUrl]);

  return resolved || frontTemplateUrl || FORKI_CARD_TEMPLATE_URL;
}

interface ForkiMemberCardProps {
  member: ForkiMember;
  frontTemplateUrl?: string | null;
  backTemplateUrl?: string | null;
  showDownloadButton?: boolean;
  showStatusCaption?: boolean;
  /** Constrain card width so the entire KTA + actions fit inside the viewport height too. */
  fitViewport?: boolean;
  /** Lock card action bar to mobile layout (e.g., when phone browser uses Desktop site mode). */
  forceMobile?: boolean;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gambar gagal dimuat'));
    img.src = src;
  });
}

function ellipsizeToWidth(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const suffix = '…';
  let trimmed = text.trimEnd();
  while (trimmed.length > 1 && ctx.measureText(trimmed + suffix).width > maxWidth) {
    trimmed = trimmed.slice(0, -1).trimEnd();
  }
  return trimmed + suffix;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['-'];

  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
      if (lines.length === maxLines - 1) {
        const rest = words.slice(i).join(' ');
        lines.push(ellipsizeToWidth(ctx, rest, maxWidth));
        return lines;
      }
      current = word;
    } else {
      if (lines.length === maxLines - 1) {
        const rest = words.slice(i).join(' ');
        lines.push(ellipsizeToWidth(ctx, rest, maxWidth));
        return lines;
      }
      lines.push(ellipsizeToWidth(ctx, word, maxWidth));
      current = '';
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(ellipsizeToWidth(ctx, current, maxWidth));
  }

  return lines.slice(0, maxLines);
}

/**
 * Render the FORKI Kabupaten Jepara digital KARTU ANGGOTA directly over the official
 * template photo (/assets/aistudio/IMG-20261227-WA0002_c24ecc35.jpg, 1600x1011).
 * The real crest, header, angled charcoal bands, curved edge lines, KARTU ANGGOTA title,
 * and footer accents come directly from the official template image.
 */
async function renderForkiCardToPng(
  member: ForkiMember,
  frontTemplateUrl?: string | null
): Promise<string> {
  const width = FORKI_CARD_WIDTH;
  const height = FORKI_CARD_HEIGHT;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak didukung browser.');

  // 1. Base white + official or custom front template photo
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  try {
    const templateImg = await loadImage(frontTemplateUrl || FORKI_CARD_TEMPLATE_URL);
    ctx.drawImage(templateImg, 0, 0, width, height);
  } catch {
    // Fallback maroon header/footer if image fails to load
    ctx.fillStyle = '#5C0404';
    ctx.fillRect(0, 0, width, 240);
    ctx.fillRect(0, 934, width, 77);
  }

  // 2. Seamless gradient-matched maroon data panel covering template sample text
  const panelX = 472;
  const panelY = 402;
  const panelW = 1055; // right edge ~1527
  const panelH = 439; // bottom edge ~841
  const panelR = 44;
  const panelGrad = ctx.createLinearGradient(panelX, 0, panelX + panelW, 0);
  panelGrad.addColorStop(0, '#600100');
  panelGrad.addColorStop(0.36, '#780001');
  panelGrad.addColorStop(0.75, '#8E0000');
  panelGrad.addColorStop(1, '#990100');

  ctx.fillStyle = panelGrad;
  ctx.beginPath();
  ctx.moveTo(panelX, panelY);
  ctx.lineTo(panelX + panelW - panelR, panelY);
  ctx.quadraticCurveTo(panelX + panelW, panelY, panelX + panelW, panelY + panelR);
  ctx.lineTo(panelX + panelW, panelY + panelH - panelR);
  ctx.quadraticCurveTo(
    panelX + panelW,
    panelY + panelH,
    panelX + panelW - panelR,
    panelY + panelH
  );
  ctx.lineTo(panelX, panelY + panelH);
  ctx.closePath();
  ctx.fill();

  // 3. Rounded photo frame covering template sample photo
  const outerX = 38;
  const outerY = 328;
  const outerW = 444;
  const outerH = 548;
  const outerR = 56;
  const border = 14;

  ctx.fillStyle = '#7E0100';
  ctx.beginPath();
  ctx.roundRect(outerX, outerY, outerW, outerH, outerR);
  ctx.fill();

  const innerX = outerX + border;
  const innerY = outerY + border;
  const innerW = outerW - border * 2;
  const innerH = outerH - border * 2;
  const innerR = outerR - border;

  ctx.save();
  ctx.fillStyle = '#F1F5F9';
  ctx.beginPath();
  ctx.roundRect(innerX, innerY, innerW, innerH, innerR);
  ctx.fill();
  ctx.clip();

  const photoSrc =
    member.photoDataUrl || (member.photoUrl ? normalizeForkiPhotoUrl(member.photoUrl) : '') || null;

  const drawEmptyPhotoPlaceholder = () => {
    const iconSize = 144;
    const gap = 10;
    const textH = 26;
    const totalH = iconSize + gap + textH;
    const topY = innerY + (innerH - totalH) / 2;
    const scale = iconSize / 24;
    const iconLeft = innerX + (innerW - iconSize) / 2;

    ctx.save();
    ctx.translate(iconLeft, topY);
    ctx.scale(scale, scale);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.arc(12, 8, 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(12, 21, 8, Math.PI, 0, false);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#64748B';
    ctx.font = '700 25px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('FOTO ANGGOTA', innerX + innerW / 2, topY + iconSize + gap);
  };

  if (photoSrc) {
    try {
      const photoImg = await loadImage(photoSrc);
      const crop = computeAutoCropRect(
        photoImg.width,
        photoImg.height,
        innerW / innerH,
        FORKI_PHOTO_FOCUS_Y
      );
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        photoImg,
        crop.sx,
        crop.sy,
        crop.sw,
        crop.sh,
        innerX,
        innerY,
        innerW,
        innerH
      );
    } catch {
      drawEmptyPhotoPlaceholder();
    }
  } else {
    drawEmptyPhotoPlaceholder();
  }
  ctx.restore();

  // 4. Member fields inside maroon panel (pixel-aligned with original card)
  const rows: Array<[string, string]> = [
    ['NAMA', (member.name || '-').toUpperCase()],
    ['ID', member.memberId || '-'],
    ['T.T.L', (member.ttl || '-').toUpperCase()],
    ['ALAMAT', (member.address || '-').toUpperCase()],
    ['PERGURUAN', (member.perguruan || '-').toUpperCase()],
  ];

  const rowCentersY = [456, 533, 610, 687, 761];
  const labelX = 502;
  const colonX = 768;
  const valueX = 796;
  const maxValueW = 1510 - valueX;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';

  rows.forEach(([label, value], idx) => {
    const cy = rowCentersY[idx];
    ctx.font = '700 35px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(label, labelX, cy);
    ctx.fillText(':', colonX, cy);

    if (label === 'NAMA' || label === 'ALAMAT') {
      // Keep NAMA and ALAMAT font size fixed (35px, matching all other fields); wrap long text to 2 lines
      ctx.font = '700 35px "Plus Jakarta Sans", Arial, sans-serif';
      if (ctx.measureText(value).width <= maxValueW) {
        ctx.fillText(value, valueX, cy);
      } else {
        const lines = wrapCanvasText(ctx, value, maxValueW, 2);
        const lineStep = 37;
        const startY = cy - ((lines.length - 1) * lineStep) / 2;
        lines.forEach((line, lineIdx) => {
          ctx.fillText(line, valueX, startY + lineIdx * lineStep);
        });
      }
      return;
    }

    // Prefer single line shrinking down to 28px; wrap to 2 lines if still long
    let fontSize = 35;
    ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", Arial, sans-serif`;
    while (fontSize > 27 && ctx.measureText(value).width > maxValueW) {
      fontSize -= 1;
      ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", Arial, sans-serif`;
    }

    if (ctx.measureText(value).width <= maxValueW) {
      ctx.fillText(value, valueX, cy);
    } else {
      ctx.font = '700 24px "Plus Jakarta Sans", Arial, sans-serif';
      const lines = wrapCanvasText(ctx, value, maxValueW, 2);
      const lineStep = 26;
      const startY = cy - ((lines.length - 1) * lineStep) / 2;
      lines.forEach((line, lineIdx) => {
        ctx.fillText(line, valueX, startY + lineIdx * lineStep);
      });
    }
  });

  // 5. Bottom footer strip covering template's baked-in MASA BERLAKU text
  const footGrad = ctx.createLinearGradient(8, 0, 740, 0);
  footGrad.addColorStop(0, '#4A0001');
  footGrad.addColorStop(0.26, '#570000');
  footGrad.addColorStop(0.6, '#5F0001');
  footGrad.addColorStop(1, '#630100');
  ctx.fillStyle = footGrad;
  ctx.fillRect(8, 944, 730, 56);

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '700 32px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(`MASA BERLAKU  :  ${(member.validUntil || '-').toUpperCase()}`, 20, 971);

  return canvas.toDataURL('image/png');
}

export const ForkiMemberCard: React.FC<ForkiMemberCardProps> = ({
  member,
  frontTemplateUrl,
  backTemplateUrl,
  showDownloadButton = true,
  showStatusCaption = true,
  fitViewport = false,
  forceMobile = false,
}) => {
  const [downloading, setDownloading] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [cardSide, setCardSide] = useState<'front' | 'back'>('front');

  const resolvedFrontUrl = frontTemplateUrl || FORKI_CARD_TEMPLATE_URL;
  const statusInfo = getForkiStatusInfo(member);
  const effectivePhotoSrc =
    member.photoDataUrl || (member.photoUrl ? normalizeForkiPhotoUrl(member.photoUrl) : '') || null;

  useEffect(() => {
    setImgFailed(false);
  }, [effectivePhotoSrc]);

  useEffect(() => {
    if (!backTemplateUrl && cardSide === 'back') {
      setCardSide('front');
    }
  }, [backTemplateUrl, cardSide]);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const dataUrl = await renderForkiCardToPng(member, resolvedFrontUrl);
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `Kartu_FORKI_${member.memberKey}_Depan.png`;
      a.click();
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadBack = async () => {
    if (!backTemplateUrl) return;
    setDownloading(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = FORKI_CARD_WIDTH;
      canvas.height = FORKI_CARD_HEIGHT;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const img = await loadImage(backTemplateUrl);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, FORKI_CARD_WIDTH, FORKI_CARD_HEIGHT);
      ctx.drawImage(img, 0, 0, FORKI_CARD_WIDTH, FORKI_CARD_HEIGHT);
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = `Kartu_FORKI_${member.memberKey}_Belakang.png`;
      a.click();
    } finally {
      setDownloading(false);
    }
  };

  const infoRows: Array<{ label: string; value: string; mono?: boolean; topPct: string }> = [
    { label: 'NAMA', value: (member.name || '-').toUpperCase(), topPct: '12.3%' },
    { label: 'ID', value: member.memberId || '-', mono: true, topPct: '29.8%' },
    { label: 'T.T.L', value: (member.ttl || '-').toUpperCase(), topPct: '47.4%' },
    { label: 'ALAMAT', value: (member.address || '-').toUpperCase(), topPct: '64.9%' },
    { label: 'PERGURUAN', value: (member.perguruan || '-').toUpperCase(), topPct: '81.8%' },
  ];

  const cardFrameStyle = fitViewport
    ? {
        aspectRatio: `${FORKI_CARD_WIDTH} / ${FORKI_CARD_HEIGHT}`,
        maxWidth: 'min(100%, calc((100dvh - 175px) * 1.5826))',
      }
    : {
        aspectRatio: `${FORKI_CARD_WIDTH} / ${FORKI_CARD_HEIGHT}`,
      };

  return (
    <div className={`w-full min-w-0 max-w-full ${forceMobile ? 'space-y-2.5' : 'space-y-2.5 sm:space-y-3'}`}>
      {backTemplateUrl && (
        <div className={`flex items-center justify-center ${forceMobile ? '' : 'sm:justify-end'}`}>
          <div
            className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5"
            role="tablist"
            aria-label="Sisi kartu anggota"
          >
            <button
              type="button"
              role="tab"
              aria-selected={cardSide === 'front'}
              onClick={() => setCardSide('front')}
              className={`rounded-md px-3 py-1 text-[11px] font-semibold transition-colors ${
                cardSide === 'front'
                  ? 'bg-[#7D0606] text-white shadow-sm'
                  : 'text-slate-600 hover:bg-[#7D0606]/10 hover:text-[#7D0606] active:bg-[#7D0606] active:text-white'
              }`}
            >
              Tampak Depan
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={cardSide === 'back'}
              onClick={() => setCardSide('back')}
              className={`rounded-md px-3 py-1 text-[11px] font-semibold transition-colors ${
                cardSide === 'back'
                  ? 'bg-[#7D0606] text-white shadow-sm'
                  : 'text-slate-600 hover:bg-[#7D0606]/10 hover:text-[#7D0606] active:bg-[#7D0606] active:text-white'
              }`}
            >
              Tampak Belakang
            </button>
          </div>
        </div>
      )}

      {cardSide === 'back' && backTemplateUrl ? (
        <div
          className={`relative mx-auto w-full min-w-0 max-w-full overflow-hidden rounded-lg border border-slate-300 bg-white shadow-md select-none ${
            forceMobile ? '' : 'sm:rounded-xl'
          }`}
          style={cardFrameStyle}
          aria-label={`Tampak Belakang Kartu Anggota ${member.name}`}
        >
          <img
            src={backTemplateUrl}
            alt="Desain Tampak Belakang Kartu Anggota FORKI Kabupaten Jepara"
            className="block h-full w-full object-cover"
            draggable={false}
          />
        </div>
      ) : (
      /* Container-scaled official card matching 1600x1011 ratio */
      <div
        className={`relative mx-auto w-full min-w-0 max-w-full overflow-hidden rounded-lg border border-slate-300 bg-white shadow-md select-none [container-type:inline-size] ${
          forceMobile ? '' : 'sm:rounded-xl'
        }`}
        style={cardFrameStyle}
        aria-label={`Kartu Anggota ${member.name}`}
      >
        {/* Template Photo Layer (custom front upload or built-in official design) */}
        <img
          src={resolvedFrontUrl}
          alt="Template Kartu Anggota FORKI Kabupaten Jepara"
          className="block h-full w-full object-cover"
          draggable={false}
        />

        {/* Dynamic Maroon Data Panel Overlay (x: 472..1527, y: 402..841 on 1600x1011) */}
        <div
          className="absolute"
          style={{
            left: '29.5%',
            top: '39.76%',
            width: '65.94%',
            height: '43.42%',
            borderTopRightRadius: '2.75cqw',
            borderBottomRightRadius: '2.75cqw',
            background: 'linear-gradient(90deg, #600100 0%, #780001 36%, #8E0000 75%, #990100 100%)',
          }}
        >
          {infoRows.map((row) => (
            <div
              key={row.label}
              className="absolute left-[2.8%] right-[2.8%] grid -translate-y-1/2 items-center text-white"
              style={{
                top: row.topPct,
                gridTemplateColumns: '25.5% 2.8% minmax(0, 1fr)',
                fontSize: '2.1cqw',
                lineHeight: 1.12,
              }}
            >
              <span className="font-bold tracking-wide">{row.label}</span>
              <span aria-hidden="true" className="font-bold">
                :
              </span>
              <span
                className={`font-bold ${row.mono ? 'font-mono tracking-wider' : ''}`}
                style={
                  row.label === 'NAMA' || row.label === 'ALAMAT'
                    ? {
                        fontSize: '2.1cqw',
                        lineHeight: 1.06,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }
                    : {
                        fontSize:
                          row.value.length > 42
                            ? '1.45cqw'
                            : row.value.length > 30
                              ? '1.72cqw'
                              : '2.1cqw',
                      }
                }
              >
                {row.value}
              </span>
            </div>
          ))}
        </div>

        {/* Dynamic Rounded Photo Frame Overlay (outer x: 38..482, y: 328..876 on 1600x1011) */}
        <div
          className="absolute overflow-hidden bg-[#7E0100]"
          style={{
            left: '2.375%',
            top: '32.44%',
            width: '27.75%',
            height: '54.2%',
            borderRadius: '3.5cqw',
            padding: '0.88cqw',
          }}
        >
          <div
            className="flex h-full w-full items-center justify-center overflow-hidden bg-slate-100"
            style={{ borderRadius: '2.65cqw' }}
          >
            {effectivePhotoSrc && !imgFailed ? (
              <img
                src={effectivePhotoSrc}
                alt={`Foto ${member.name}`}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover object-[50%_22%]"
              />
            ) : (
              <div className="flex flex-col items-center justify-center gap-[0.6cqw] text-slate-400">
                <UserRound style={{ width: '9cqw', height: '9cqw' }} aria-hidden="true" />
                <span
                  className="font-bold tracking-wider text-slate-500"
                  style={{ fontSize: '1.55cqw' }}
                >
                  FOTO ANGGOTA
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Dynamic Footer Validity Overlay (x: 8..738, y: 944..1000 on 1600x1011) */}
        <div
          className="absolute flex items-center overflow-hidden"
          style={{
            left: '0.5%',
            top: '93.37%',
            width: '45.6%',
            height: '5.54%',
            background: 'linear-gradient(90deg, #4A0001 0%, #570000 26%, #5F0001 60%, #630100 100%)',
            paddingLeft: '0.75cqw',
            paddingRight: '0.5cqw',
          }}
        >
          <span
            className="truncate whitespace-nowrap font-bold tracking-wide text-white"
            style={{ fontSize: '1.95cqw', lineHeight: 1 }}
          >
            MASA BERLAKU <span className="mx-[0.4cqw]">:</span>{' '}
            {(member.validUntil || '-').toUpperCase()}
          </span>
        </div>
      </div>

      )}

      {(showStatusCaption || showDownloadButton) && (
        <div
          className={`flex flex-col items-stretch justify-between gap-2.5 ${
            forceMobile ? '' : 'sm:flex-row sm:flex-wrap sm:items-center sm:gap-3'
          }`}
        >
          {showStatusCaption ? (
            <p className={`text-center text-xs text-slate-600 ${forceMobile ? '' : 'sm:text-left'}`}>
              Status Keanggotaan:{' '}
              <span
                className={`font-semibold ${
                  statusInfo.effectiveStatus === 'aktif'
                    ? 'text-emerald-700'
                    : statusInfo.isExpired
                      ? 'text-red-700'
                      : 'text-amber-700'
                }`}
              >
                {statusInfo.effectiveStatus === 'aktif' ? 'Anggota Aktif' : statusInfo.detailLabel}
              </span>
            </p>
          ) : (
            <span className={forceMobile ? 'hidden' : 'hidden sm:inline'} />
          )}

          {showDownloadButton && (
            <div
              className={`flex flex-col gap-2 ${
                forceMobile ? '' : 'sm:flex-row sm:flex-wrap sm:items-center'
              }`}
            >
              <button
                type="button"
                onClick={() => void handleDownload()}
                disabled={downloading}
                className={`inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#7D0606] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#5C0404] active:bg-[#420202] disabled:opacity-60 ${
                  forceMobile ? '' : 'sm:w-auto'
                }`}
              >
                {downloading ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="h-4 w-4" aria-hidden="true" />
                )}
                {backTemplateUrl ? 'Unduh Depan (PNG)' : 'Unduh Kartu Anggota (PNG)'}
              </button>
              {backTemplateUrl && (
                <button
                  type="button"
                  onClick={() => void handleDownloadBack()}
                  disabled={downloading}
                  className={`inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#7D0606] hover:bg-[#7D0606]/10 hover:text-[#7D0606] active:bg-[#7D0606] active:text-white active:border-[#7D0606] disabled:opacity-60 ${
                    forceMobile ? '' : 'sm:w-auto'
                  }`}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Unduh Belakang (PNG)
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

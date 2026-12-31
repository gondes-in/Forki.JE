import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Eye,
  ImagePlus,
  Loader2,
  Move,
  RotateCcw,
  Save,
  Sliders,
  Upload,
} from 'lucide-react';
import type {
  FontWeightMode,
  ShindokaElementKey,
  ShindokaLayoutConfig,
  ShindokaParticipant,
  TextAlignMode,
} from '../../types/shindoka';
import {
  DEFAULT_SHINDOKA_TEMPLATE_URL,
  SHINDOKA_DEFAULT_FONT_FAMILY,
  SHINDOKA_LAYOUT_FONT_OPTIONS,
  cloneDefaultShindokaLayout,
  getDefaultVerifyBaseUrl,
} from '../../lib/shindokaPreset';
import { formatTemplateText } from '../../lib/shindokaNormalizer';
import { renderShindokaIjazahCanvas } from '../../lib/shindokaCanvasRenderer';

interface VisualLayoutEditorProps {
  layout: ShindokaLayoutConfig;
  onChangeLayout: (next: ShindokaLayoutConfig) => void;
  templateSrc: string | null;
  onUploadTemplateFile: (file: File) => Promise<void>;
  onResetTemplateToDefault: () => Promise<void>;
  verifyBaseUrl: string;
  onChangeVerifyBaseUrl: (url: string) => void;
  previewParticipant: ShindokaParticipant;
  onSaveLayoutCloud?: () => Promise<void>;
  cloudSyncNotice?: {
    type: 'idle' | 'saving' | 'saved' | 'local' | 'error';
    text?: string;
  };
}

const ELEMENT_LABELS: Record<ShindokaElementKey, string> = {
  pas_foto: 'Pas Foto Peserta',
  nomor_ijazah: 'Nomor Ijazah',
  nama: 'Nama Lengkap',
  ttl: 'Tempat Tanggal Lahir',
  pengcab: 'Pengcab',
  ujian_info: 'Info Ujian (Mask)',
  tingkat_sabuk: 'Tingkat Sabuk',
  tanggal_terbit: 'Tanggal Terbit (Mask)',
  qr_code: 'QR Code Verifikasi',
};

const ELEMENT_ORDER: ShindokaElementKey[] = [
  'nomor_ijazah',
  'pas_foto',
  'nama',
  'ttl',
  'pengcab',
  'ujian_info',
  'tingkat_sabuk',
  'tanggal_terbit',
  'qr_code',
];

type DragMode = 'move' | 'resize';

interface DragSession {
  key: ShindokaElementKey;
  mode: DragMode;
  startX: number;
  startY: number;
  stageWidth: number;
  stageHeight: number;
  initialLayout: ShindokaLayoutConfig;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function clampPct(val: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, round1(val)));
}

export const VisualLayoutEditor: React.FC<VisualLayoutEditorProps> = ({
  layout,
  onChangeLayout,
  templateSrc,
  onUploadTemplateFile,
  onResetTemplateToDefault,
  verifyBaseUrl,
  onChangeVerifyBaseUrl,
  previewParticipant,
  onSaveLayoutCloud,
  cloudSyncNotice,
}) => {
  const [selectedKey, setSelectedKey] = useState<ShindokaElementKey>('qr_code');
  const [viewMode, setViewMode] = useState<'editor' | 'live_canvas'>('editor');
  const [livePreviewUrl, setLivePreviewUrl] = useState<string>('');
  const [renderingLive, setRenderingLive] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<number>(0.707);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateActionMsg, setTemplateActionMsg] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragSessionRef = useRef<DragSession | null>(null);

  const effectiveTemplateUrl = templateSrc || DEFAULT_SHINDOKA_TEMPLATE_URL;

  // Render live HTML5 Canvas preview whenever live_canvas tab is active
  useEffect(() => {
    if (viewMode !== 'live_canvas') return;
    let cancelled = false;
    setRenderingLive(true);
    renderShindokaIjazahCanvas({
      participant: previewParticipant,
      layout,
      templateSrc: effectiveTemplateUrl,
      verifyBaseUrl,
      scale: 0.65,
    })
      .then((canvas) => {
        if (cancelled) return;
        setLivePreviewUrl(canvas.toDataURL('image/jpeg', 0.92));
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setRenderingLive(false);
      });

    return () => {
      cancelled = true;
    };
  }, [viewMode, previewParticipant, layout, effectiveTemplateUrl, verifyBaseUrl]);

  // Pointer drag & resize listener
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const sess = dragSessionRef.current;
      if (!sess || sess.stageWidth <= 0 || sess.stageHeight <= 0) return;

      const dxPct = ((e.clientX - sess.startX) / sess.stageWidth) * 100;
      const dyPct = ((e.clientY - sess.startY) / sess.stageHeight) * 100;
      const init = sess.initialLayout;
      const next = JSON.parse(JSON.stringify(layout)) as ShindokaLayoutConfig;

      if (sess.mode === 'move') {
        switch (sess.key) {
          case 'pas_foto':
            next.pas_foto.centerX = clampPct(init.pas_foto.centerX + dxPct, 5, 95);
            next.pas_foto.centerY = clampPct(init.pas_foto.centerY + dyPct, 5, 95);
            break;
          case 'qr_code':
            next.qr_code.centerX = clampPct(init.qr_code.centerX + dxPct, 5, 95);
            next.qr_code.centerY = clampPct(init.qr_code.centerY + dyPct, 5, 95);
            break;
          case 'nomor_ijazah':
            next.nomor_ijazah.centerX = clampPct(init.nomor_ijazah.centerX + dxPct, 5, 95);
            next.nomor_ijazah.y = clampPct(init.nomor_ijazah.y + dyPct, 2, 98);
            break;
          case 'nama':
          case 'ttl':
          case 'pengcab':
          case 'tingkat_sabuk':
            next[sess.key].x = clampPct(init[sess.key].x + dxPct, 2, 95);
            next[sess.key].y = clampPct(init[sess.key].y + dyPct, 2, 98);
            break;
          case 'ujian_info':
          case 'tanggal_terbit':
            next[sess.key].x = clampPct(init[sess.key].x + dxPct, 2, 95);
            next[sess.key].y = clampPct(init[sess.key].y + dyPct, 2, 98);
            break;
        }
      } else {
        // Resize mode
        switch (sess.key) {
          case 'pas_foto':
            next.pas_foto.width = clampPct(init.pas_foto.width + dxPct * 1.5, 4, 40);
            next.pas_foto.height = clampPct(init.pas_foto.height + dyPct * 1.5, 4, 40);
            break;
          case 'qr_code':
            next.qr_code.width = clampPct(init.qr_code.width + dxPct * 1.5, 4, 30);
            break;
          case 'nomor_ijazah':
            next.nomor_ijazah.maxWidth = clampPct(init.nomor_ijazah.maxWidth + dxPct, 10, 90);
            break;
          case 'nama':
          case 'ttl':
          case 'pengcab':
          case 'tingkat_sabuk':
            next[sess.key].maxWidth = clampPct(init[sess.key].maxWidth + dxPct, 10, 90);
            break;
          case 'ujian_info':
          case 'tanggal_terbit':
            next[sess.key].width = clampPct(init[sess.key].width + dxPct, 10, 90);
            next[sess.key].height = clampPct(init[sess.key].height + dyPct, 1.5, 15);
            break;
        }
      }

      onChangeLayout(next);
    };

    const handlePointerUp = () => {
      dragSessionRef.current = null;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [layout, onChangeLayout]);

  // Keyboard arrow key nudging: exact 0.1% per keypress when canvas stage or editor element focused
  const handleStageKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.5 : 0.1;
    let dx = 0;
    let dy = 0;

    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;

    e.preventDefault();
    const next = JSON.parse(JSON.stringify(layout)) as ShindokaLayoutConfig;

    switch (selectedKey) {
      case 'pas_foto':
        next.pas_foto.centerX = clampPct(next.pas_foto.centerX + dx, 0, 100);
        next.pas_foto.centerY = clampPct(next.pas_foto.centerY + dy, 0, 100);
        break;
      case 'qr_code':
        next.qr_code.centerX = clampPct(next.qr_code.centerX + dx, 0, 100);
        next.qr_code.centerY = clampPct(next.qr_code.centerY + dy, 0, 100);
        break;
      case 'nomor_ijazah':
        next.nomor_ijazah.centerX = clampPct(next.nomor_ijazah.centerX + dx, 0, 100);
        next.nomor_ijazah.y = clampPct(next.nomor_ijazah.y + dy, 0, 100);
        break;
      case 'nama':
      case 'ttl':
      case 'pengcab':
      case 'tingkat_sabuk':
      case 'ujian_info':
      case 'tanggal_terbit':
        next[selectedKey].x = clampPct(next[selectedKey].x + dx, 0, 100);
        next[selectedKey].y = clampPct(next[selectedKey].y + dy, 0, 100);
        break;
    }

    onChangeLayout(next);
  };

  const startDrag = (
    e: React.PointerEvent,
    key: ShindokaElementKey,
    mode: DragMode
  ) => {
    e.stopPropagation();
    e.preventDefault();
    setSelectedKey(key);
    stageRef.current?.focus();

    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;

    dragSessionRef.current = {
      key,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      stageWidth: rect.width,
      stageHeight: rect.height,
      initialLayout: JSON.parse(JSON.stringify(layout)) as ShindokaLayoutConfig,
    };
  };

  const handleResetAllPreset = () => {
    onChangeLayout(cloneDefaultShindokaLayout());
    setConfirmResetOpen(false);
  };

  const selectedSampleValue = useMemo(() => {
    switch (selectedKey) {
      case 'nomor_ijazah':
        return previewParticipant.nomorIjazah;
      case 'nama':
        return previewParticipant.nama;
      case 'ttl':
        return previewParticipant.ttl;
      case 'pengcab':
        return previewParticipant.pengcab;
      case 'tingkat_sabuk':
        return previewParticipant.tingkatSabuk;
      case 'ujian_info':
        return formatTemplateText(layout.ujian_info.template, previewParticipant);
      case 'tanggal_terbit':
        return formatTemplateText(layout.tanggal_terbit.template, previewParticipant);
      default:
        return '';
    }
  }, [selectedKey, previewParticipant, layout.ujian_info.template, layout.tanggal_terbit.template]);

  const updateSelected = (updater: (draft: ShindokaLayoutConfig) => void) => {
    const draft = JSON.parse(JSON.stringify(layout)) as ShindokaLayoutConfig;
    updater(draft);
    onChangeLayout(draft);
  };

  const renderOverlayBox = (key: ShindokaElementKey) => {
    const isSelected = selectedKey === key;
    const ringClass = isSelected
      ? 'border-2 border-red-800 bg-red-600/10 ring-2 ring-red-700/25 z-20'
      : 'border border-dashed border-neutral-700/75 bg-white/35 hover:border-red-700 z-10';

    if (key === 'pas_foto') {
      const cfg = layout.pas_foto;
      if (cfg.visible === false && !isSelected) return null;
      return (
        <div
          key={key}
          onPointerDown={(e) => startDrag(e, key, 'move')}
          style={{
            left: `${cfg.centerX}%`,
            top: `${cfg.centerY}%`,
            width: `${cfg.width}%`,
            height: `${cfg.height}%`,
            transform: 'translate(-50%, -50%)',
            opacity: cfg.visible === false ? 0.35 : 1,
          }}
          className={`absolute cursor-move select-none rounded-[2px] ${ringClass}`}
        >
          <div className="flex h-full w-full flex-col items-center justify-center text-center text-[10px] font-bold text-slate-900">
            <span>FOTO</span>
            <span className="font-mono text-[8px] font-medium text-slate-700">
              {cfg.fit.toUpperCase()}
            </span>
          </div>
          {isSelected && (
            <button
              type="button"
              onPointerDown={(e) => startDrag(e, key, 'resize')}
              aria-label="Ubah ukuran Pas Foto"
              className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border border-white bg-red-700 shadow"
            />
          )}
        </div>
      );
    }

    if (key === 'qr_code') {
      const cfg = layout.qr_code;
      if (cfg.visible === false && !isSelected) return null;
      return (
        <div
          key={key}
          onPointerDown={(e) => startDrag(e, key, 'move')}
          style={{
            left: `${cfg.centerX}%`,
            top: `${cfg.centerY}%`,
            width: `${cfg.width}%`,
            aspectRatio: '1 / 1',
            transform: 'translate(-50%, -50%)',
            backgroundColor: isSelected ? 'rgba(220,38,38,0.12)' : cfg.bg,
            opacity: cfg.visible === false ? 0.35 : 1,
          }}
          className={`absolute cursor-move select-none rounded ${ringClass}`}
        >
          <div className="flex h-full w-full items-center justify-center text-center font-mono text-[9px] font-bold text-slate-900">
            QR
          </div>
          {isSelected && (
            <button
              type="button"
              onPointerDown={(e) => startDrag(e, key, 'resize')}
              aria-label="Ubah ukuran QR Code"
              className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border border-white bg-red-700 shadow"
            />
          )}
        </div>
      );
    }

    if (key === 'nomor_ijazah') {
      const cfg = layout.nomor_ijazah;
      if (!cfg.visible && !isSelected) return null;
      return (
        <div
          key={key}
          onPointerDown={(e) => startDrag(e, key, 'move')}
          style={{
            left: `${cfg.centerX}%`,
            top: `${cfg.y}%`,
            width: `${cfg.maxWidth}%`,
            transform: 'translate(-50%, -50%)',
            textAlign: cfg.align,
            color: cfg.color,
            fontWeight: Number(cfg.fontWeight),
            fontFamily: cfg.fontFamily || SHINDOKA_DEFAULT_FONT_FAMILY,
            opacity: cfg.visible ? 1 : 0.35,
          }}
          className={`absolute cursor-move select-none truncate px-1 py-0.5 text-[10px] leading-tight ${ringClass}`}
        >
          {previewParticipant.nomorIjazah || 'Nomor Ijazah'}
          {isSelected && (
            <button
              type="button"
              onPointerDown={(e) => startDrag(e, key, 'resize')}
              aria-label="Ubah lebar Nomor Ijazah"
              className="absolute -right-1.5 top-1/2 h-3.5 w-2.5 -translate-y-1/2 cursor-ew-resize rounded-sm border border-white bg-red-700 shadow"
            />
          )}
        </div>
      );
    }

    if (key === 'ujian_info' || key === 'tanggal_terbit') {
      const cfg = layout[key];
      if (cfg.visible === false && !isSelected) return null;
      const text = formatTemplateText(cfg.template, previewParticipant);
      return (
        <div
          key={key}
          onPointerDown={(e) => startDrag(e, key, 'move')}
          style={{
            left: `${cfg.x}%`,
            top: `${cfg.y}%`,
            width: `${cfg.width}%`,
            height: `${cfg.height}%`,
            transform: 'translateY(-50%)',
            backgroundColor: cfg.maskBg,
            opacity: cfg.visible === false ? 0.35 : cfg.maskOpacity,
            textAlign: cfg.align,
            color: cfg.color,
            fontWeight: Number(cfg.fontWeight),
            fontFamily: cfg.fontFamily || SHINDOKA_DEFAULT_FONT_FAMILY,
          }}
          className={`absolute flex cursor-move select-none items-center overflow-hidden px-1 text-[10px] leading-none ${ringClass}`}
        >
          <span className="w-full truncate">{text || ELEMENT_LABELS[key]}</span>
          {isSelected && (
            <button
              type="button"
              onPointerDown={(e) => startDrag(e, key, 'resize')}
              aria-label={`Ubah ukuran ${ELEMENT_LABELS[key]}`}
              className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border border-white bg-red-700 shadow"
            />
          )}
        </div>
      );
    }

    const cfg = layout[key];
    if (cfg.visible === false && !isSelected) return null;
    const displayValue =
      key === 'nama'
        ? previewParticipant.nama
        : key === 'ttl'
          ? previewParticipant.ttl
          : key === 'pengcab'
            ? previewParticipant.pengcab
            : previewParticipant.tingkatSabuk;

    return (
      <div
        key={key}
        onPointerDown={(e) => startDrag(e, key, 'move')}
        style={{
          left: `${cfg.x}%`,
          top: `${cfg.y}%`,
          width: `${cfg.maxWidth}%`,
          transform: 'translateY(-50%)',
          textAlign: cfg.align,
          color: cfg.color,
          fontWeight: Number(cfg.fontWeight),
          fontFamily: cfg.fontFamily || SHINDOKA_DEFAULT_FONT_FAMILY,
          opacity: cfg.visible === false ? 0.35 : 1,
        }}
        className={`absolute cursor-move select-none truncate px-1 py-0.5 text-[10px] leading-tight ${ringClass}`}
      >
        {displayValue || ELEMENT_LABELS[key]}
        {isSelected && (
          <button
            type="button"
            onPointerDown={(e) => startDrag(e, key, 'resize')}
            aria-label={`Ubah lebar ${ELEMENT_LABELS[key]}`}
            className="absolute -right-1.5 top-1/2 h-3.5 w-2.5 -translate-y-1/2 cursor-ew-resize rounded-sm border border-white bg-red-700 shadow"
          />
        )}
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Kiri: Kanvas Interaktif */}
      <div className="lg:col-span-7 xl:col-span-8">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Kanvas Editor Posisi Visual SHINDOKA
              </h3>
              <p className="mt-0.5 text-xs text-slate-600">
                Seret kotak elemen, tarik sudut untuk ubah ukuran, atau tekan tombol panah keyboard (geser halus 0.1%).
              </p>
            </div>
            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => setViewMode('editor')}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'editor'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                <Move className="h-3.5 w-3.5" />
                Mode Drag &amp; Drop
              </button>
              <button
                type="button"
                onClick={() => setViewMode('live_canvas')}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'live_canvas'
                    ? 'bg-red-800 text-white'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                Hasil Canvas Asli
              </button>
            </div>
          </div>

          <div className="flex justify-center rounded-xl border border-slate-200 bg-slate-100/80 p-4 sm:p-6">
            {viewMode === 'editor' ? (
              <div
                ref={stageRef}
                tabIndex={0}
                onKeyDown={handleStageKeyDown}
                style={{ aspectRatio: String(aspectRatio) }}
                className="relative w-full max-w-[540px] select-none overflow-hidden rounded-lg border border-neutral-300 bg-white shadow-sm focus:outline-none focus:ring-2 focus:ring-red-800"
              >
                <img
                  src={effectiveTemplateUrl}
                  alt="Template Ijazah SHINDOKA"
                  draggable={false}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                      setAspectRatio(img.naturalWidth / img.naturalHeight);
                    }
                  }}
                  className="pointer-events-none block h-full w-full object-contain"
                />
                {ELEMENT_ORDER.map((key) => renderOverlayBox(key))}
              </div>
            ) : (
              <div className="relative w-full max-w-[540px]">
                {renderingLive ? (
                  <div className="flex aspect-[707/1000] w-full items-center justify-center rounded-lg border border-neutral-300 bg-white text-xs font-semibold text-neutral-600">
                    Merender preview HTML5 Canvas...
                  </div>
                ) : livePreviewUrl ? (
                  <img
                    src={livePreviewUrl}
                    alt="Preview Hasil Render Canvas SHINDOKA"
                    className="block w-full rounded-lg border border-neutral-300 bg-white shadow-sm"
                  />
                ) : null}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Kanan: Panel Pengaturan Elemen & Template */}
      <div className="space-y-4 lg:col-span-5 xl:col-span-4">
        {/* Upload Template & Base URL */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h4 className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-900">
            <ImagePlus className="h-4 w-4 text-red-800" />
            Template &amp; URL Verifikasi QR
          </h4>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) {
                setSavingTemplate(true);
                setTemplateActionMsg(null);
                try {
                  await onUploadTemplateFile(file);
                  setTemplateActionMsg('Template berhasil diterapkan & disinkronkan.');
                } catch (err) {
                  setTemplateActionMsg(
                    err instanceof Error ? err.message : 'Gagal mengunggah template.'
                  );
                } finally {
                  setSavingTemplate(false);
                }
              }
              e.target.value = '';
            }}
          />

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={savingTemplate}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
            >
              {savingTemplate ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              Unggah Template (PNG/JPG)
            </button>
            {templateSrc && (
              <button
                type="button"
                disabled={savingTemplate}
                onClick={async () => {
                  setSavingTemplate(true);
                  setTemplateActionMsg(null);
                  try {
                    await onResetTemplateToDefault();
                    setTemplateActionMsg('Template dikembalikan ke desain default SHINDOKA.');
                  } finally {
                    setSavingTemplate(false);
                  }
                }}
                className="h-10 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
              >
                Pakai Default
              </button>
            )}
          </div>

          {templateActionMsg && (
            <p className="mt-2 text-[11px] font-medium text-emerald-700">{templateActionMsg}</p>
          )}

          <div className="mt-4">
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700">
                Base URL Verifikasi QR
              </label>
              <button
                type="button"
                onClick={() => onChangeVerifyBaseUrl(getDefaultVerifyBaseUrl())}
                className="text-[11px] font-semibold text-red-800 hover:underline"
              >
                Gunakan URL Saat Ini
              </button>
            </div>
            <input
              type="url"
              value={verifyBaseUrl}
              onChange={(e) => onChangeVerifyBaseUrl(e.target.value)}
              placeholder="https://ijazah.shindoka.id/"
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-950 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
            />
            <p className="mt-1.5 text-[11px] text-slate-500">
              QR mengarah ke <code className="font-mono">?no=KODE_QR_KEY</code>
            </p>
          </div>

          {onSaveLayoutCloud && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <span
                className={`text-[11px] font-medium ${
                  cloudSyncNotice?.type === 'error'
                    ? 'text-red-700'
                    : cloudSyncNotice?.type === 'saved'
                      ? 'text-emerald-700'
                      : cloudSyncNotice?.type === 'local'
                        ? 'text-amber-700'
                        : 'text-slate-500'
                }`}
              >
                {cloudSyncNotice?.text || 'Perubahan posisi disimpan otomatis ke perangkat & cloud.'}
              </span>
              <button
                type="button"
                onClick={() => void onSaveLayoutCloud()}
                disabled={cloudSyncNotice?.type === 'saving'}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
              >
                {cloudSyncNotice?.type === 'saving' ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Save className="h-3 w-3" />
                )}
                Simpan ke Cloud
              </button>
            </div>
          )}
        </div>

        {/* Pemilih Elemen & Pengaturan Koordinat */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h4 className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <Sliders className="h-4 w-4 text-red-800" />
              Properti Elemen ({ELEMENT_LABELS[selectedKey]})
            </h4>
          </div>

          <div className="mb-3.5 grid grid-cols-3 gap-1.5">
            {ELEMENT_ORDER.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setSelectedKey(key)}
                className={`h-9 truncate rounded-lg border px-2 text-left text-[11px] font-semibold transition-colors ${
                  selectedKey === key
                    ? 'border-red-800 bg-red-50 text-red-900'
                    : 'border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50'
                }`}
                title={ELEMENT_LABELS[key]}
              >
                {ELEMENT_LABELS[key]}
              </button>
            ))}
          </div>

          {selectedSampleValue && (
            <div className="mb-3.5 rounded-lg border border-neutral-200 bg-[#F8F8F6] px-3 py-2 text-[11px] text-neutral-700">
              <span className="font-semibold text-neutral-500">Teks preview: </span>
              <span className="font-semibold text-neutral-950">{selectedSampleValue}</span>
            </div>
          )}

          {/* Editor Properti Dinamis */}
          {selectedKey === 'pas_foto' && (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="col-span-2 flex items-center gap-2 font-semibold text-neutral-700">
                <input
                  type="checkbox"
                  checked={layout.pas_foto.visible !== false}
                  onChange={(e) =>
                    updateSelected((d) => {
                      d.pas_foto.visible = e.target.checked;
                    })
                  }
                />
                Tampilkan Pas Foto pada Ijazah
              </label>
              <NumberField
                label="Center X (%)"
                value={layout.pas_foto.centerX}
                onChange={(v) => updateSelected((d) => { d.pas_foto.centerX = v; })}
              />
              <NumberField
                label="Center Y (%)"
                value={layout.pas_foto.centerY}
                onChange={(v) => updateSelected((d) => { d.pas_foto.centerY = v; })}
              />
              <NumberField
                label="Lebar (%)"
                value={layout.pas_foto.width}
                onChange={(v) => updateSelected((d) => { d.pas_foto.width = v; })}
              />
              <NumberField
                label="Tinggi (%)"
                value={layout.pas_foto.height}
                onChange={(v) => updateSelected((d) => { d.pas_foto.height = v; })}
              />
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-neutral-600">
                  Mode Potong Foto
                </label>
                <select
                  value={layout.pas_foto.fit}
                  onChange={(e) =>
                    updateSelected((d) => {
                      d.pas_foto.fit = e.target.value as 'cover' | 'contain';
                    })
                  }
                  className="h-9 w-full rounded-lg border border-neutral-300 bg-white px-2.5 text-xs text-neutral-950 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                >
                  <option value="cover">Cover (penuh proporsional)</option>
                  <option value="contain">Contain (utuh tanpa potong)</option>
                </select>
              </div>
            </div>
          )}

          {selectedKey === 'qr_code' && (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="col-span-2 flex items-center gap-2 font-semibold text-neutral-700">
                <input
                  type="checkbox"
                  checked={layout.qr_code.visible !== false}
                  onChange={(e) =>
                    updateSelected((d) => {
                      d.qr_code.visible = e.target.checked;
                    })
                  }
                />
                Tampilkan QR Code Verifikasi
              </label>
              <NumberField
                label="Center X (%)"
                value={layout.qr_code.centerX}
                onChange={(v) => updateSelected((d) => { d.qr_code.centerX = v; })}
              />
              <NumberField
                label="Center Y (%)"
                value={layout.qr_code.centerY}
                onChange={(v) => updateSelected((d) => { d.qr_code.centerY = v; })}
              />
              <NumberField
                label="Ukuran QR (% W)"
                value={layout.qr_code.width}
                onChange={(v) => updateSelected((d) => { d.qr_code.width = v; })}
              />
              <NumberField
                label="Padding (px)"
                step={1}
                value={layout.qr_code.paddingPx}
                onChange={(v) => updateSelected((d) => { d.qr_code.paddingPx = Math.max(0, v); })}
              />
              <NumberField
                label="Radius Sudut (px)"
                step={1}
                value={layout.qr_code.borderRadiusPx}
                onChange={(v) => updateSelected((d) => { d.qr_code.borderRadiusPx = Math.max(0, v); })}
              />
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-neutral-600">
                  Koreksi Error QR
                </label>
                <select
                  value={layout.qr_code.errorCorrectionLevel}
                  onChange={(e) =>
                    updateSelected((d) => {
                      d.qr_code.errorCorrectionLevel = e.target.value as 'L' | 'M' | 'Q' | 'H';
                    })
                  }
                  className="h-9 w-full rounded-lg border border-neutral-300 bg-white px-2 text-xs text-neutral-950 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                >
                  <option value="L">L (7%)</option>
                  <option value="M">M (15%)</option>
                  <option value="Q">Q (25%)</option>
                  <option value="H">H (30%)</option>
                </select>
              </div>
            </div>
          )}

          {selectedKey === 'nomor_ijazah' && (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="col-span-2 flex items-center gap-2 font-semibold text-neutral-700">
                <input
                  type="checkbox"
                  checked={layout.nomor_ijazah.visible}
                  onChange={(e) =>
                    updateSelected((d) => {
                      d.nomor_ijazah.visible = e.target.checked;
                    })
                  }
                />
                Tampilkan Nomor Ijazah pada Template
              </label>
              <NumberField
                label="Center X (%)"
                value={layout.nomor_ijazah.centerX}
                onChange={(v) => updateSelected((d) => { d.nomor_ijazah.centerX = v; })}
              />
              <NumberField
                label="Posisi Y (%)"
                value={layout.nomor_ijazah.y}
                onChange={(v) => updateSelected((d) => { d.nomor_ijazah.y = v; })}
              />
              <NumberField
                label="Lebar Maks (%)"
                value={layout.nomor_ijazah.maxWidth}
                onChange={(v) => updateSelected((d) => { d.nomor_ijazah.maxWidth = v; })}
              />
              <NumberField
                label="Ukuran Font (%)"
                step={0.05}
                value={layout.nomor_ijazah.fontSizePct}
                onChange={(v) => updateSelected((d) => { d.nomor_ijazah.fontSizePct = v; })}
              />
              <AlignWeightColorFields
                align={layout.nomor_ijazah.align}
                fontWeight={layout.nomor_ijazah.fontWeight}
                fontFamily={layout.nomor_ijazah.fontFamily}
                color={layout.nomor_ijazah.color}
                onChange={(patch) =>
                  updateSelected((d) => {
                    Object.assign(d.nomor_ijazah, patch);
                  })
                }
              />
            </div>
          )}

          {(selectedKey === 'nama' ||
            selectedKey === 'ttl' ||
            selectedKey === 'pengcab' ||
            selectedKey === 'tingkat_sabuk') && (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="col-span-2 flex items-center gap-2 font-semibold text-neutral-700">
                <input
                  type="checkbox"
                  checked={layout[selectedKey].visible !== false}
                  onChange={(e) =>
                    updateSelected((d) => {
                      d[selectedKey].visible = e.target.checked;
                    })
                  }
                />
                Tampilkan {ELEMENT_LABELS[selectedKey]} pada Ijazah
              </label>
              <NumberField
                label="Posisi X (%)"
                value={layout[selectedKey].x}
                onChange={(v) => updateSelected((d) => { d[selectedKey].x = v; })}
              />
              <NumberField
                label="Posisi Y (%)"
                value={layout[selectedKey].y}
                onChange={(v) => updateSelected((d) => { d[selectedKey].y = v; })}
              />
              <NumberField
                label="Lebar Maks (%)"
                value={layout[selectedKey].maxWidth}
                onChange={(v) => updateSelected((d) => { d[selectedKey].maxWidth = v; })}
              />
              <NumberField
                label="Ukuran Font (%)"
                step={0.05}
                value={layout[selectedKey].fontSizePct}
                onChange={(v) => updateSelected((d) => { d[selectedKey].fontSizePct = v; })}
              />
              <AlignWeightColorFields
                align={layout[selectedKey].align}
                fontWeight={layout[selectedKey].fontWeight}
                fontFamily={layout[selectedKey].fontFamily}
                color={layout[selectedKey].color}
                onChange={(patch) =>
                  updateSelected((d) => {
                    Object.assign(d[selectedKey], patch);
                  })
                }
              />
              <label className="col-span-2 flex items-center gap-2 font-semibold text-neutral-700">
                <input
                  type="checkbox"
                  checked={layout[selectedKey].autoShrink}
                  onChange={(e) =>
                    updateSelected((d) => {
                      d[selectedKey].autoShrink = e.target.checked;
                    })
                  }
                />
                Aktifkan autoShrink (teks panjang mengecil otomatis agar tidak keluar garis)
              </label>
            </div>
          )}

          {(selectedKey === 'ujian_info' || selectedKey === 'tanggal_terbit') && (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="col-span-2 flex items-center gap-2 font-semibold text-neutral-700">
                <input
                  type="checkbox"
                  checked={layout[selectedKey].visible !== false}
                  onChange={(e) =>
                    updateSelected((d) => {
                      d[selectedKey].visible = e.target.checked;
                    })
                  }
                />
                Tampilkan {ELEMENT_LABELS[selectedKey]} pada Ijazah
              </label>
              <NumberField
                label="Posisi X (%)"
                value={layout[selectedKey].x}
                onChange={(v) => updateSelected((d) => { d[selectedKey].x = v; })}
              />
              <NumberField
                label="Posisi Y (%)"
                value={layout[selectedKey].y}
                onChange={(v) => updateSelected((d) => { d[selectedKey].y = v; })}
              />
              <NumberField
                label="Lebar Mask (%)"
                value={layout[selectedKey].width}
                onChange={(v) => updateSelected((d) => { d[selectedKey].width = v; })}
              />
              <NumberField
                label="Tinggi Mask (%)"
                value={layout[selectedKey].height}
                onChange={(v) => updateSelected((d) => { d[selectedKey].height = v; })}
              />
              <NumberField
                label="Ukuran Font (%)"
                step={0.05}
                value={layout[selectedKey].fontSizePct}
                onChange={(v) => updateSelected((d) => { d[selectedKey].fontSizePct = v; })}
              />
              <NumberField
                label="Opasitas Mask"
                step={0.02}
                value={layout[selectedKey].maskOpacity}
                onChange={(v) =>
                  updateSelected((d) => {
                    d[selectedKey].maskOpacity = Math.max(0, Math.min(1, v));
                  })
                }
              />
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-neutral-600">
                  Format Template Teks
                </label>
                <input
                  type="text"
                  value={layout[selectedKey].template}
                  onChange={(e) =>
                    updateSelected((d) => {
                      d[selectedKey].template = e.target.value;
                    })
                  }
                  className="h-9 w-full rounded-lg border border-neutral-300 bg-white px-3 font-mono text-xs text-neutral-950 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                />
              </div>
              <AlignWeightColorFields
                align={layout[selectedKey].align}
                fontWeight={layout[selectedKey].fontWeight}
                fontFamily={layout[selectedKey].fontFamily}
                color={layout[selectedKey].color}
                onChange={(patch) =>
                  updateSelected((d) => {
                    Object.assign(d[selectedKey], patch);
                  })
                }
              />
            </div>
          )}

          <div className="mt-4 border-t border-neutral-200 pt-3.5">
            {!confirmResetOpen ? (
              <button
                type="button"
                onClick={() => setConfirmResetOpen(true)}
                className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-900 hover:bg-red-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Semua ke Preset SHINDOKA
              </button>
            ) : (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs">
                <p className="font-semibold text-red-950">
                  Kembalikan seluruh koordinat ke Preset SHINDOKA default?
                </p>
                <div className="mt-2.5 flex gap-2">
                  <button
                    type="button"
                    onClick={handleResetAllPreset}
                    className="h-8 rounded-lg bg-red-800 px-3 font-semibold text-white hover:bg-red-900"
                  >
                    Ya, Reset Preset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetOpen(false)}
                    className="h-8 rounded-lg border border-neutral-300 bg-white px-3 font-semibold text-neutral-700 hover:bg-neutral-50"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

interface NumberFieldProps {
  label: string;
  value: number;
  step?: number;
  onChange: (value: number) => void;
}

const NumberField: React.FC<NumberFieldProps> = ({
  label,
  value,
  step = 0.1,
  onChange,
}) => (
  <div>
    <label className="mb-1 block text-[11px] font-semibold text-neutral-600">{label}</label>
    <input
      type="number"
      step={step}
      value={Number.isFinite(value) ? value : 0}
      onChange={(e) => {
        const parsed = parseFloat(e.target.value);
        if (!Number.isNaN(parsed)) {
          onChange(Math.round(parsed * 100) / 100);
        }
      }}
      className="h-9 w-full rounded-lg border border-neutral-300 bg-white px-2.5 font-mono text-xs tabular-nums text-neutral-950 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
    />
  </div>
);

interface AlignWeightColorFieldsProps {
  align: TextAlignMode;
  fontWeight: FontWeightMode;
  fontFamily?: string;
  color: string;
  onChange: (patch: {
    align?: TextAlignMode;
    fontWeight?: FontWeightMode;
    fontFamily?: string;
    color?: string;
  }) => void;
}

const AlignWeightColorFields: React.FC<AlignWeightColorFieldsProps> = ({
  align,
  fontWeight,
  fontFamily,
  color,
  onChange,
}) => (
  <>
    <div className="col-span-2">
      <label className="mb-1 block text-[11px] font-semibold text-neutral-600">Jenis Font</label>
      <select
        value={fontFamily || SHINDOKA_DEFAULT_FONT_FAMILY}
        onChange={(e) => onChange({ fontFamily: e.target.value })}
        style={{ fontFamily: fontFamily || SHINDOKA_DEFAULT_FONT_FAMILY }}
        className="h-9 w-full rounded-lg border border-neutral-300 bg-white px-2 text-xs text-neutral-950 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
      >
        {SHINDOKA_LAYOUT_FONT_OPTIONS.map((opt) => (
          <option key={opt.id} value={opt.family} style={{ fontFamily: opt.family }}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
    <div>
      <label className="mb-1 block text-[11px] font-semibold text-neutral-600">Perataan</label>
      <select
        value={align}
        onChange={(e) => onChange({ align: e.target.value as TextAlignMode })}
        className="h-9 w-full rounded-lg border border-neutral-300 bg-white px-2 text-xs text-neutral-950 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
      >
        <option value="left">Kiri</option>
        <option value="center">Tengah</option>
        <option value="right">Kanan</option>
      </select>
    </div>
    <div>
      <label className="mb-1 block text-[11px] font-semibold text-neutral-600">Ketebalan</label>
      <select
        value={fontWeight}
        onChange={(e) => onChange({ fontWeight: e.target.value as FontWeightMode })}
        className="h-9 w-full rounded-lg border border-neutral-300 bg-white px-2 text-xs text-neutral-950 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
      >
        <option value="400">400 (Normal)</option>
        <option value="500">500 (Medium)</option>
        <option value="600">600 (SemiBold)</option>
        <option value="700">700 (Bold)</option>
        <option value="800">800 (ExtraBold)</option>
      </select>
    </div>
    <div className="col-span-2 flex items-center gap-2.5 pt-0.5">
      <label className="text-[11px] font-semibold text-neutral-600">Warna Teks</label>
      <input
        type="color"
        value={color || '#111111'}
        onChange={(e) => onChange({ color: e.target.value })}
        className="h-8 w-10 cursor-pointer rounded-md border border-neutral-300 bg-white p-0.5"
      />
      <span className="font-mono text-xs text-neutral-700">{color}</span>
    </div>
  </>
);

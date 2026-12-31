import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Download,
  FileBadge2,
  FolderOpen,
  GripVertical,
  IdCard,
  ImagePlus,
  Loader2,
  Lock,
  Move,
  RotateCcw,
  Save,
  Trash2,
  Type,
  Unlock,
} from 'lucide-react';
import type {
  CertificateConfig,
  CertificateFieldAlign,
  CertificateFieldKey,
  CertificateFieldStyle,
  CertificateThemeId,
  MemberCardTemplates,
  Participant,
  TemplateAssetId,
} from '../types';
import {
  CERT_HEIGHT,
  CERT_WIDTH,
  type CertificateOrientation,
  DEFAULT_CERT_CONFIG,
  DEFAULT_CERTIFICATE_TEMPLATE_URL,
  getCertificateDimensions,
  renderCertificateBackToCanvas,
  renderCertificateToCanvas,
  resolveCertificateOrientation,
} from '../lib/certificateRenderer';
import {
  CERT_FONT_OPTIONS,
  CERTIFICATE_FIELD_META,
  CERTIFICATE_FIELD_ORDER,
  computeCertificateQrPlacement,
  DEFAULT_IJAZAH_QR_SIZE,
  DEFAULT_IJAZAH_QR_X,
  DEFAULT_IJAZAH_QR_Y,
  DEFAULT_LANDSCAPE_QR_SIZE,
  DEFAULT_LANDSCAPE_QR_X,
  DEFAULT_LANDSCAPE_QR_Y,
  getDefaultCertificateFieldStyle,
  resolveAllCertificateFieldStyles,
  resolveCertificateFieldStyle,
} from '../lib/certificateLayout';
import { DEFAULT_FORKI_VALID_UNTIL } from '../lib/forkiMemberUtils';
import { compressImageToDataUrl } from '../lib/imageCompress';
import {
  FORKI_CARD_TEMPLATE_URL,
  renderCleanMemberCardTemplateToPng,
  useCleanMemberCardTemplateUrl,
} from './ForkiMemberCard';
import { GoogleDriveTemplatePickerModal } from './GoogleDriveTemplatePickerModal';
import {
  GoogleDriveUploadConfirmModal,
  type DriveUploadOption,
} from './GoogleDriveUploadConfirmModal';

interface TemplateEditorProps {
  config: CertificateConfig;
  memberCardTemplates: MemberCardTemplates;
  previewParticipant: Participant | null;
  isAdmin: boolean;
  onChange: (next: CertificateConfig) => void;
  onMemberCardTemplatesChange: (next: MemberCardTemplates) => void;
  onRequestSaveSettings: () => Promise<void> | void;
  hasUnsavedChanges?: boolean;
  onSaveTemplateUpdates?: (
    pendingAssets: Partial<Record<TemplateAssetId, string | null>>,
    options: { includeSettings: boolean; label: 'sertifikat' | 'kartu anggota' }
  ) => Promise<void>;
  onUploadCloudAsset: (assetId: TemplateAssetId, dataUrl: string) => Promise<void>;
  onDeleteCloudAsset: (assetId: TemplateAssetId) => Promise<void>;
  onOpenCardEditor?: () => void;
  activeView?: 'member' | 'certificate';
}

const BUILTIN_THEMES: Array<{ id: CertificateThemeId; label: string; desc: string }> = [
  { id: 'ijazah', label: 'Ijazah Resmi', desc: 'A4 Potret bawaan' },
  { id: 'custom', label: 'Gambar Anda', desc: 'Unggah JPG/PNG A4' },
  { id: 'klasik', label: 'Klasik Resmi', desc: 'Navy & emas antik' },
  { id: 'modern', label: 'Modern Minimalis', desc: 'Slate & garis bersih' },
  { id: 'akademik', label: 'Akademik Elegan', desc: 'Hijau zamrud' },
];

const PLACEHOLDER_PREVIEW: Pick<
  Participant,
  'barcode' | 'name' | 'ttl' | 'institution' | 'category' | 'award' | 'certificateNumber' | 'eventName' | 'organizer'
> = {
  barcode: '77 /071126-JPR/SHINDOKA-JTG/XII/26',
  name: 'Nama Lengkap Peserta',
  ttl: 'Jepara, 14 Juni 2011',
  institution: 'SHINDOKA JEPARA',
  category: 'COKLAT',
  award: 'Kyu 2',
  certificateNumber: '001/SERT/2026',
  eventName: '8 Desember 2026',
  organizer: 'Jepara, 8 Desember 2026',
};

const FIELD_MAPPING_ROWS: Array<[string, string]> = [
  ['NAMA', 'NAMA ANGGOTA (huruf kapital)'],
  ['ID', 'No. Registrasi (contoh: A.2026120001)'],
  ['T.T.L', 'TEMPAT, TANGGAL LAHIR'],
  ['ALAMAT', 'ALAMAT lengkap anggota'],
  ['PERGURUAN', 'Nama perguruan / pengcab (SHINDOKA, dll.)'],
  ['MASA BERLAKU', `Default ${DEFAULT_FORKI_VALID_UNTIL}`],
  ['FOTO', 'Foto anggota dari menu Input & Kartu / Data Anggota'],
];

export const TemplateEditor: React.FC<TemplateEditorProps> = ({
  config,
  memberCardTemplates,
  previewParticipant,
  isAdmin,
  onChange,
  onMemberCardTemplatesChange,
  onRequestSaveSettings,
  hasUnsavedChanges = false,
  onSaveTemplateUpdates,
  onUploadCloudAsset,
  onDeleteCloudAsset,
  onOpenCardEditor,
  activeView,
}) => {
  const [internalTab, setInternalTab] = useState<'member' | 'certificate'>('member');
  const templateTab = activeView ?? internalTab;
  const setTemplateTab = setInternalTab;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const backCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const certStageRef = useRef<HTMLDivElement | null>(null);
  const configRef = useRef(config);
  configRef.current = config;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const cleanMemberFrontUrl = useCleanMemberCardTemplateUrl(memberCardTemplates.frontDataUrl);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadingKey, setUploadingKey] = useState<TemplateAssetId | null>(null);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const savedNoticeTimerRef = useRef<number | null>(null);
  const [pendingAssets, setPendingAssets] = useState<
    Partial<Record<TemplateAssetId, string | null>>
  >({});
  const backupAssetsRef = useRef<
    Partial<
      Record<
        TemplateAssetId,
        {
          value: string | null;
          prevTheme?: CertificateThemeId;
          prevHasCustomBg?: boolean;
          prevQrX?: number;
          prevQrY?: number;
          prevQrSize?: number;
        }
      >
    >
  >({});
  const [hoverDropTarget, setHoverDropTarget] = useState<TemplateAssetId | null>(null);
  type DragTargetId = CertificateFieldKey | 'qr' | 'qrResize';
  type SelectableTargetId = CertificateFieldKey | 'qr';

  const [dragModeEnabled, setDragModeEnabled] = useState(true);
  const [isCanvasFocused, setIsCanvasFocused] = useState(false);
  const [scrollLocked, setScrollLocked] = useState(false);
  const [selectedTarget, setSelectedTarget] = useState<SelectableTargetId>('name');
  const [activeDragId, setActiveDragId] = useState<DragTargetId | null>(null);
  const certDragRef = useRef<{
    target: DragTargetId;
    startX: number;
    startY: number;
    stageW: number;
    stageH: number;
    initConfig: CertificateConfig;
    initFieldStyle?: CertificateFieldStyle;
  } | null>(null);
  const [drivePickerTarget, setDrivePickerTarget] = useState<{
    assetId: TemplateAssetId;
    label: string;
  } | null>(null);
  const [driveUploadOpen, setDriveUploadOpen] = useState(false);
  const [previewName, setPreviewName] = useState('');
  const [previewCertNumber, setPreviewCertNumber] = useState('');
  const [previewTtl, setPreviewTtl] = useState('');
  const [previewPengcab, setPreviewPengcab] = useState('');
  const [previewRank, setPreviewRank] = useState('');
  const [previewTanggalUjian, setPreviewTanggalUjian] = useState('');
  const [previewKotaUjian, setPreviewKotaUjian] = useState('');
  const [previewDikeluarkan, setPreviewDikeluarkan] = useState('');
  const [previewOrientation, setPreviewOrientation] = useState<CertificateOrientation>(() =>
    config.theme === 'ijazah' ? 'portrait' : 'landscape'
  );

  const previewDims = useMemo(
    () => getCertificateDimensions(previewOrientation),
    [previewOrientation]
  );

  const resolvedFieldStyles = useMemo(() => resolveAllCertificateFieldStyles(config), [config]);

  const applyFieldStylePatch = (
    targetConfig: CertificateConfig,
    fieldKey: CertificateFieldKey,
    patch: Partial<CertificateFieldStyle>
  ): CertificateConfig => {
    const baseStyle = resolveCertificateFieldStyle(targetConfig, fieldKey);
    const nextStyle: CertificateFieldStyle = {
      ...baseStyle,
      ...patch,
    };
    const nextConfig: CertificateConfig = {
      ...targetConfig,
      fieldStyles: {
        ...(targetConfig.fieldStyles || {}),
        [fieldKey]: nextStyle,
      },
    };
    if (fieldKey === 'name') {
      nextConfig.nameY = Math.round(nextStyle.y * 10) / 10;
      nextConfig.nameFontSize = nextStyle.fontSize;
      nextConfig.nameColor = nextStyle.color;
    } else if (fieldKey === 'certificateNumber') {
      nextConfig.certificateNumberY = Math.round(nextStyle.y * 10) / 10;
      nextConfig.certificateNumberFontSize = nextStyle.fontSize;
      if (patch.visible !== undefined) nextConfig.showCertificateNumber = patch.visible;
    } else if (fieldKey === 'pengcab') {
      nextConfig.institutionY = Math.round(nextStyle.y * 10) / 10;
      if (patch.visible !== undefined) nextConfig.showInstitution = patch.visible;
    } else if (fieldKey === 'rank') {
      nextConfig.detailY = Math.round(nextStyle.y * 10) / 10;
      if (patch.visible !== undefined && !(targetConfig.theme === 'ijazah' && !targetConfig.customBgDataUrl)) {
        nextConfig.showAward = patch.visible;
      }
    }
    return nextConfig;
  };

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const sess = certDragRef.current;
      if (!sess || sess.stageW <= 0 || sess.stageH <= 0) return;

      const dxPct = ((e.clientX - sess.startX) / sess.stageW) * 100;
      const dyPct = ((e.clientY - sess.startY) / sess.stageH) * 100;
      const init = sess.initConfig;
      const current = configRef.current;
      const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));

      if (sess.target === 'qr') {
        onChangeRef.current({
          ...current,
          qrX: Math.round(clamp(init.qrX + dxPct, 2, 98) * 10) / 10,
          qrY: Math.round(clamp(init.qrY + dyPct, 2, 98) * 10) / 10,
        });
      } else if (sess.target === 'qrResize') {
        const deltaPx = ((dxPct + dyPct) / 2) * 12;
        onChangeRef.current({
          ...current,
          qrSize: Math.round(clamp(init.qrSize + deltaPx, 80, 320)),
        });
      } else if (sess.initFieldStyle) {
        const nextX = Math.round(clamp(sess.initFieldStyle.x + dxPct, 2, 96) * 10) / 10;
        const nextY = Math.round(clamp(sess.initFieldStyle.y + dyPct, 2, 96) * 10) / 10;
        onChangeRef.current(
          applyFieldStylePatch(current, sess.target, {
            x: nextX,
            y: nextY,
          })
        );
      }
    };

    const onPointerUp = () => {
      if (certDragRef.current) {
        certDragRef.current = null;
        setActiveDragId(null);
      }
      if (document.body?.dataset) {
        delete document.body.dataset.certDragging;
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      if (document.body?.dataset) {
        delete document.body.dataset.certDragging;
      }
    };
  }, []);

  // Lock page scrolling during active drag, explicit scroll lock, or touch/wheel inside focused certificate canvas
  useEffect(() => {
    const isActivelyDragging = activeDragId !== null;
    if (document.body?.dataset) {
      if (isActivelyDragging) document.body.dataset.certDragging = 'true';
      else delete document.body.dataset.certDragging;

      if (scrollLocked || (dragModeEnabled && isCanvasFocused)) {
        document.body.dataset.certScrollLock = 'true';
      } else {
        delete document.body.dataset.certScrollLock;
      }
    }

    const blockWindowScroll = (e: Event) => {
      e.preventDefault();
    };

    if (isActivelyDragging || scrollLocked || (dragModeEnabled && isCanvasFocused)) {
      window.addEventListener('wheel', blockWindowScroll, { passive: false });
      window.addEventListener('touchmove', blockWindowScroll, { passive: false });
    }

    return () => {
      window.removeEventListener('wheel', blockWindowScroll);
      window.removeEventListener('touchmove', blockWindowScroll);
    };
  }, [activeDragId, scrollLocked, dragModeEnabled, isCanvasFocused]);

  // Clear canvas focus only when user taps/clicks outside the certificate stage (unless explicit Lock is ON)
  useEffect(() => {
    if (!isCanvasFocused) return;
    const onDocPointerDown = (e: PointerEvent) => {
      const stage = certStageRef.current;
      if (stage && e.target instanceof Node && !stage.contains(e.target)) {
        setIsCanvasFocused(false);
      }
    };
    document.addEventListener('pointerdown', onDocPointerDown);
    return () => document.removeEventListener('pointerdown', onDocPointerDown);
  }, [isCanvasFocused]);

  // Cleanup body scroll attributes on unmount or tab switch
  useEffect(() => {
    if (templateTab !== 'certificate') {
      setIsCanvasFocused(false);
      setScrollLocked(false);
      if (document.body?.dataset) {
        delete document.body.dataset.certDragging;
        delete document.body.dataset.certScrollLock;
      }
    }
    return () => {
      if (document.body?.dataset) {
        delete document.body.dataset.certDragging;
        delete document.body.dataset.certScrollLock;
      }
    };
  }, [templateTab]);

  // Prevent native touchmove/wheel scrolling directly over the certificate stage when Mode Geser is enabled
  useEffect(() => {
    const stage = certStageRef.current;
    if (!stage || templateTab !== 'certificate' || !dragModeEnabled) return;

    const stopTouchScroll = (e: TouchEvent) => {
      e.preventDefault();
    };
    const stopWheelWhenFocused = (e: WheelEvent) => {
      if (isCanvasFocused || scrollLocked || certDragRef.current) {
        e.preventDefault();
      }
    };

    stage.addEventListener('touchmove', stopTouchScroll, { passive: false });
    stage.addEventListener('wheel', stopWheelWhenFocused, { passive: false });
    return () => {
      stage.removeEventListener('touchmove', stopTouchScroll);
      stage.removeEventListener('wheel', stopWheelWhenFocused);
    };
  }, [templateTab, dragModeEnabled, isCanvasFocused, scrollLocked]);

  const handleCertStageKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!dragModeEnabled) return;
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Escape'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();

    if (e.key === 'Escape') {
      setIsCanvasFocused(false);
      setScrollLocked(false);
      e.currentTarget.blur();
      return;
    }

    const step = e.shiftKey ? 1 : 0.5;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    const clamp = (val: number, min: number, max: number) =>
      Math.round(Math.max(min, Math.min(max, val)) * 10) / 10;

    if (selectedTarget === 'qr') {
      onChange({
        ...config,
        qrX: clamp(config.qrX + dx, 2, 98),
        qrY: clamp(config.qrY + dy, 2, 98),
      });
    } else {
      const cur = resolveCertificateFieldStyle(config, selectedTarget);
      onChange(
        applyFieldStylePatch(config, selectedTarget, {
          x: clamp(cur.x + dx, 2, 96),
          y: clamp(cur.y + dy, 2, 96),
        })
      );
    }
  };

  const startCertElementDrag = (e: React.PointerEvent, target: DragTargetId) => {
    const selectable: SelectableTargetId = target === 'qrResize' ? 'qr' : target;
    setSelectedTarget(selectable);
    setIsCanvasFocused(true);
    certStageRef.current?.focus({ preventScroll: true });
    if (!dragModeEnabled) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = certStageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    if (document.body?.dataset) {
      document.body.dataset.certDragging = 'true';
    }
    try {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {
      // ignore on synthetic events
    }

    setActiveDragId(target);
    certDragRef.current = {
      target,
      startX: e.clientX,
      startY: e.clientY,
      stageW: rect.width,
      stageH: rect.height,
      initConfig: { ...configRef.current },
      initFieldStyle:
        target !== 'qr' && target !== 'qrResize'
          ? resolveCertificateFieldStyle(configRef.current, target)
          : undefined,
    };
  };

  const triggerDataDownload = (href: string, filename: string) => {
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    a.click();
  };

  const buildBlankTemplatePng = (
    width: number,
    height: number,
    title: string,
    subtitle: string,
    accentColor: string
  ): string => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);

    const pad = Math.round(width * 0.03);
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = Math.max(4, Math.round(width * 0.004));
    ctx.strokeRect(pad, pad, width - pad * 2, height - pad * 2);

    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 10]);
    ctx.strokeRect(pad * 1.6, pad * 1.6, width - pad * 3.2, height - pad * 3.2);
    ctx.setLineDash([]);

    ctx.fillStyle = accentColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(width * 0.026)}px "Plus Jakarta Sans", Arial, sans-serif`;
    ctx.fillText(title, width / 2, height * 0.44);

    ctx.fillStyle = '#64748B';
    ctx.font = `500 ${Math.round(width * 0.015)}px "Plus Jakarta Sans", Arial, sans-serif`;
    ctx.fillText(subtitle, width / 2, height * 0.52);

    return canvas.toDataURL('image/png');
  };

  const handleDownloadMemberFront = () => {
    void renderCleanMemberCardTemplateToPng(memberCardTemplates.frontDataUrl).then((src) => {
      triggerDataDownload(src, 'Template_Kartu_Anggota_Depan_SHINDOKA.png');
    });
  };

  const handleDownloadMemberBack = () => {
    const src =
      memberCardTemplates.backDataUrl ||
      buildBlankTemplatePng(
        1600,
        1011,
        'TEMPLATE KARTU ANGGOTA — TAMPAK BELAKANG',
        'SHINDOKA INDONESIA  •  Ukuran 1600 x 1011 px (Tata Tertib / Stempel / Tanda Tangan)',
        '#7D0606'
      );
    if (src) triggerDataDownload(src, 'Template_Kartu_Anggota_Belakang_SHINDOKA.png');
  };

  const handleDownloadCertFront = () => {
    if (config.theme === 'custom' && config.customBgDataUrl) {
      triggerDataDownload(config.customBgDataUrl, 'Template_Sertifikat_Depan_SHINDOKA.png');
      return;
    }
    const canvas = canvasRef.current;
    if (canvas) {
      triggerDataDownload(
        canvas.toDataURL('image/png'),
        'Template_Sertifikat_Depan_SHINDOKA.png'
      );
      return;
    }
    if (config.theme === 'ijazah') {
      triggerDataDownload(
        DEFAULT_CERTIFICATE_TEMPLATE_URL,
        'Template_Ijazah_SHINDOKA.png'
      );
    }
  };

  const handleDownloadCertBack = () => {
    const label =
      previewOrientation === 'portrait'
        ? 'SHINDOKA INDONESIA  •  Ukuran A4 Potret 1754 x 2480 px (Daftar Nilai / Materi)'
        : 'SHINDOKA INDONESIA  •  Ukuran A4 Lanskap 2480 x 1754 px (Daftar Nilai / Materi)';
    const src =
      config.customBgBackDataUrl ||
      buildBlankTemplatePng(
        previewDims.width,
        previewDims.height,
        'TEMPLATE SERTIFIKAT — TAMPAK BELAKANG',
        label,
        '#1E3A5F'
      );
    if (src) triggerDataDownload(src, 'Template_Sertifikat_Belakang_SHINDOKA.png');
  };

  const baseSample = previewParticipant || PLACEHOLDER_PREVIEW;
  const sample = useMemo(
    () => ({
      ...baseSample,
      name: previewName.trim() || baseSample.name || PLACEHOLDER_PREVIEW.name,
      ttl: previewTtl.trim() || baseSample.ttl || PLACEHOLDER_PREVIEW.ttl,
      institution: previewPengcab.trim() || baseSample.institution || PLACEHOLDER_PREVIEW.institution,
      award: previewRank.trim() || baseSample.award || PLACEHOLDER_PREVIEW.award,
      tingkatSabuk: previewRank.trim() || (baseSample as any).tingkatSabuk || baseSample.award || PLACEHOLDER_PREVIEW.award,
      certificateNumber:
        previewCertNumber.trim() ||
        baseSample.certificateNumber ||
        PLACEHOLDER_PREVIEW.certificateNumber,
      eventName: previewTanggalUjian.trim() || baseSample.eventName || (baseSample as any).tanggalUjian || PLACEHOLDER_PREVIEW.eventName,
      tanggalUjian: previewTanggalUjian.trim() || (baseSample as any).tanggalUjian || baseSample.eventName || PLACEHOLDER_PREVIEW.eventName,
      organizer: previewDikeluarkan.trim() || baseSample.organizer || (baseSample as any).dikeluarkan || PLACEHOLDER_PREVIEW.organizer,
      dikeluarkan: previewDikeluarkan.trim() || (baseSample as any).dikeluarkan || baseSample.organizer || PLACEHOLDER_PREVIEW.organizer,
      examCityOverride: previewKotaUjian.trim() || undefined,
    }),
    [baseSample, previewName, previewCertNumber, previewTtl, previewPengcab, previewRank, previewTanggalUjian, previewKotaUjian, previewDikeluarkan]
  );

  useEffect(() => {
    if (templateTab !== 'certificate') return;
    let active = true;
    void resolveCertificateOrientation(config).then((o) => {
      if (active) setPreviewOrientation(o);
    });
    const canvas = canvasRef.current;
    if (canvas) {
      void renderCertificateToCanvas(canvas, config, sample).then((renderedOrientation) => {
        if (active) setPreviewOrientation(renderedOrientation);
      });
    }
    return () => {
      active = false;
    };
  }, [config, sample, templateTab]);

  useEffect(() => {
    if (templateTab !== 'certificate') return;
    const backCanvas = backCanvasRef.current;
    if (!backCanvas) return;
    void renderCertificateBackToCanvas(backCanvas, config.customBgBackDataUrl, previewOrientation);
  }, [config.customBgBackDataUrl, previewOrientation, templateTab]);

  const getCurrentAssetValue = (assetId: TemplateAssetId): string | null => {
    if (assetId === 'templateBg') return config.customBgDataUrl ?? null;
    if (assetId === 'templateBgBack') return config.customBgBackDataUrl ?? null;
    if (assetId === 'memberCardFront') return memberCardTemplates.frontDataUrl ?? null;
    if (assetId === 'memberCardBack') return memberCardTemplates.backDataUrl ?? null;
    if (assetId === 'logo') return config.logoDataUrl ?? null;
    if (assetId === 'signature1') return config.signature1DataUrl ?? null;
    return config.signature2DataUrl ?? null;
  };

  const rememberBackupAsset = (assetId: TemplateAssetId) => {
    if (Object.prototype.hasOwnProperty.call(backupAssetsRef.current, assetId)) return;
    backupAssetsRef.current[assetId] = {
      value: getCurrentAssetValue(assetId),
      prevTheme: config.theme,
      prevHasCustomBg: config.hasCustomBg,
      prevQrX: config.qrX,
      prevQrY: config.qrY,
      prevQrSize: config.qrSize,
    };
  };

  const processTemplateImageFile = async (file: File, assetId: TemplateAssetId) => {
    setUploadError(null);
    setSaveError(null);
    setSavedNotice(null);
    setUploadingKey(assetId);

    try {
      const isFullPage =
        assetId === 'templateBg' ||
        assetId === 'templateBgBack' ||
        assetId === 'memberCardFront' ||
        assetId === 'memberCardBack';

      const dataUrl = await compressImageToDataUrl(
        file,
        isFullPage
          ? {
              maxWidth: assetId.startsWith('memberCard') ? 1600 : 2000,
              maxChars: 680_000,
              preferPng: false,
            }
          : { maxWidth: 800, maxChars: 280_000, preferPng: true }
      );

      if (onSaveTemplateUpdates) {
        rememberBackupAsset(assetId);
        setPendingAssets((prev) => ({ ...prev, [assetId]: dataUrl }));
      } else if (isAdmin) {
        await onUploadCloudAsset(assetId, dataUrl);
      }

      if (assetId === 'templateBg') {
        onChange({ ...config, theme: 'custom', customBgDataUrl: dataUrl, hasCustomBg: true });
      } else if (assetId === 'templateBgBack') {
        onChange({ ...config, customBgBackDataUrl: dataUrl });
      } else if (assetId === 'memberCardFront') {
        onMemberCardTemplatesChange({ ...memberCardTemplates, frontDataUrl: dataUrl });
      } else if (assetId === 'memberCardBack') {
        onMemberCardTemplatesChange({ ...memberCardTemplates, backDataUrl: dataUrl });
      } else if (assetId === 'logo') {
        onChange({ ...config, logoDataUrl: dataUrl });
      } else if (assetId === 'signature1') {
        onChange({ ...config, signature1DataUrl: dataUrl });
      } else {
        onChange({ ...config, signature2DataUrl: dataUrl });
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Gagal mengunggah gambar.');
    } finally {
      setUploadingKey(null);
    }
  };

  const handleUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    assetId: TemplateAssetId
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processTemplateImageFile(file, assetId);
  };

  const handleDropImageFile = async (e: React.DragEvent, assetId: TemplateAssetId) => {
    e.preventDefault();
    e.stopPropagation();
    setHoverDropTarget(null);
    if (!isAdmin || uploadingKey !== null) return;
    const file = Array.from(e.dataTransfer.files || []).find((f) =>
      /^image\/(png|jpe?g|webp)$/i.test(f.type)
    );
    if (file) {
      await processTemplateImageFile(file, assetId);
    }
  };

  const buildTemplateDriveUploadOptions = (): DriveUploadOption[] => {
    const urlToBlob = async (src: string) => {
      const resp = await fetch(src);
      return await resp.blob();
    };

    if (templateTab === 'member') {
      const backSrc =
        memberCardTemplates.backDataUrl ||
        buildBlankTemplatePng(
          1600,
          1011,
          'TEMPLATE KARTU ANGGOTA — TAMPAK BELAKANG',
          'SHINDOKA INDONESIA  •  Ukuran 1600 x 1011 px (Tata Tertib / Stempel / Tanda Tangan)',
          '#7D0606'
        );
      return [
        {
          id: 'member-front',
          label: 'Kartu Depan (.PNG)',
          filename: 'Template_Kartu_Anggota_Depan_SHINDOKA.png',
          mimeType: 'image/png',
          buildBlob: async () => {
            const frontSrc = await renderCleanMemberCardTemplateToPng(
              memberCardTemplates.frontDataUrl
            );
            return urlToBlob(frontSrc);
          },
        },
        {
          id: 'member-back',
          label: 'Kartu Belakang (.PNG)',
          filename: 'Template_Kartu_Anggota_Belakang_SHINDOKA.png',
          mimeType: 'image/png',
          buildBlob: () => urlToBlob(backSrc),
        },
      ];
    }

    const frontDataUrl =
      config.theme === 'custom' && config.customBgDataUrl
        ? config.customBgDataUrl
        : canvasRef.current?.toDataURL('image/png') || DEFAULT_CERTIFICATE_TEMPLATE_URL;

    const backDataUrl =
      config.customBgBackDataUrl ||
      buildBlankTemplatePng(
        previewDims.width,
        previewDims.height,
        'TEMPLATE SERTIFIKAT — TAMPAK BELAKANG',
        previewOrientation === 'portrait'
          ? 'SHINDOKA INDONESIA  •  Ukuran A4 Potret 1754 x 2480 px (Daftar Nilai / Materi)'
          : 'SHINDOKA INDONESIA  •  Ukuran A4 Lanskap 2480 x 1754 px (Daftar Nilai / Materi)',
        '#1E3A5F'
      );

    return [
      {
        id: 'cert-front',
        label: 'Sertifikat Depan (.PNG)',
        filename: 'Template_Sertifikat_Depan_SHINDOKA.png',
        mimeType: 'image/png',
        buildBlob: () => urlToBlob(frontDataUrl),
      },
      {
        id: 'cert-back',
        label: 'Sertifikat Belakang (.PNG)',
        filename: 'Template_Sertifikat_Belakang_SHINDOKA.png',
        mimeType: 'image/png',
        buildBlob: () => urlToBlob(backDataUrl),
      },
    ];
  };

  const handleRemoveAsset = async (assetId: TemplateAssetId) => {
    setUploadError(null);
    setSaveError(null);
    setSavedNotice(null);
    setUploadingKey(assetId);
    try {
      if (onSaveTemplateUpdates) {
        rememberBackupAsset(assetId);
        setPendingAssets((prev) => ({ ...prev, [assetId]: null }));
      } else if (isAdmin) {
        await onDeleteCloudAsset(assetId);
      }
      if (assetId === 'templateBg') {
        onChange({
          ...config,
          theme: DEFAULT_CERT_CONFIG.theme,
          customBgDataUrl: null,
          hasCustomBg: false,
          qrX: DEFAULT_IJAZAH_QR_X,
          qrY: DEFAULT_IJAZAH_QR_Y,
          qrSize: DEFAULT_IJAZAH_QR_SIZE,
        });
      } else if (assetId === 'templateBgBack') {
        onChange({ ...config, customBgBackDataUrl: null });
      } else if (assetId === 'memberCardFront') {
        onMemberCardTemplatesChange({ ...memberCardTemplates, frontDataUrl: null });
      } else if (assetId === 'memberCardBack') {
        onMemberCardTemplatesChange({ ...memberCardTemplates, backDataUrl: null });
      } else if (assetId === 'logo') {
        onChange({ ...config, logoDataUrl: null });
      } else if (assetId === 'signature1') {
        onChange({ ...config, signature1DataUrl: null });
      } else {
        onChange({ ...config, signature2DataUrl: null });
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Gagal menghapus gambar.');
    } finally {
      setUploadingKey(null);
    }
  };

  const tabAssetIds: TemplateAssetId[] =
    templateTab === 'member'
      ? ['memberCardFront', 'memberCardBack']
      : ['templateBg', 'templateBgBack', 'logo', 'signature1', 'signature2'];

  const activeTabPendingAssets = useMemo(() => {
    const out: Partial<Record<TemplateAssetId, string | null>> = {};
    for (const id of tabAssetIds) {
      if (Object.prototype.hasOwnProperty.call(pendingAssets, id)) {
        out[id] = pendingAssets[id] ?? null;
      }
    }
    return out;
  }, [pendingAssets, templateTab]); // eslint-disable-line react-hooks/exhaustive-deps

  const hasPendingAssetUpdates = Object.keys(activeTabPendingAssets).length > 0;
  const hasAnyUnsavedUpdate =
    templateTab === 'member'
      ? hasPendingAssetUpdates
      : hasUnsavedChanges || hasPendingAssetUpdates;

  const isAssetPending = (assetId: TemplateAssetId) =>
    Object.prototype.hasOwnProperty.call(pendingAssets, assetId);

  const handleRevertPendingAssets = () => {
    let nextConfig = { ...config };
    let nextMember = { ...memberCardTemplates };
    let configChanged = false;
    let memberChanged = false;

    for (const id of tabAssetIds) {
      const backup = backupAssetsRef.current[id];
      if (!backup) continue;
      if (id === 'templateBg') {
        nextConfig = {
          ...nextConfig,
          customBgDataUrl: backup.value,
          theme: backup.prevTheme ?? nextConfig.theme,
          hasCustomBg: backup.prevHasCustomBg ?? Boolean(backup.value),
          qrX: backup.prevQrX ?? nextConfig.qrX,
          qrY: backup.prevQrY ?? nextConfig.qrY,
          qrSize: backup.prevQrSize ?? nextConfig.qrSize,
        };
        configChanged = true;
      } else if (id === 'templateBgBack') {
        nextConfig = { ...nextConfig, customBgBackDataUrl: backup.value };
        configChanged = true;
      } else if (id === 'logo') {
        nextConfig = { ...nextConfig, logoDataUrl: backup.value };
        configChanged = true;
      } else if (id === 'signature1') {
        nextConfig = { ...nextConfig, signature1DataUrl: backup.value };
        configChanged = true;
      } else if (id === 'signature2') {
        nextConfig = { ...nextConfig, signature2DataUrl: backup.value };
        configChanged = true;
      } else if (id === 'memberCardFront') {
        nextMember = { ...nextMember, frontDataUrl: backup.value };
        memberChanged = true;
      } else if (id === 'memberCardBack') {
        nextMember = { ...nextMember, backDataUrl: backup.value };
        memberChanged = true;
      }
      delete backupAssetsRef.current[id];
    }

    if (configChanged) onChange(nextConfig);
    if (memberChanged) onMemberCardTemplatesChange(nextMember);

    setPendingAssets((prev) => {
      const copy = { ...prev };
      for (const id of tabAssetIds) delete copy[id];
      return copy;
    });
    setSaveError(null);
    setUploadError(null);
  };

  useEffect(() => {
    if (hasAnyUnsavedUpdate) {
      setSavedNotice(null);
    }
  }, [hasAnyUnsavedUpdate]);

  useEffect(() => {
    return () => {
      if (savedNoticeTimerRef.current !== null) {
        window.clearTimeout(savedNoticeTimerRef.current);
      }
    };
  }, []);

  const handleSaveSettings = async () => {
    if (isSavingSettings) return;
    setSaveError(null);
    setSavedNotice(null);
    setIsSavingSettings(true);
    try {
      if (onSaveTemplateUpdates) {
        await onSaveTemplateUpdates(activeTabPendingAssets, {
          includeSettings: templateTab === 'certificate',
          label: templateTab === 'member' ? 'kartu anggota' : 'sertifikat',
        });
        for (const id of tabAssetIds) {
          delete backupAssetsRef.current[id];
        }
        setPendingAssets((prev) => {
          const copy = { ...prev };
          for (const id of tabAssetIds) delete copy[id];
          return copy;
        });
      } else {
        await onRequestSaveSettings();
      }
      const nowLabel = new Date().toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setSavedNotice(`Pembaruan tersimpan (${nowLabel})`);
      if (savedNoticeTimerRef.current !== null) {
        window.clearTimeout(savedNoticeTimerRef.current);
      }
      savedNoticeTimerRef.current = window.setTimeout(() => {
        setSavedNotice(null);
      }, 6000);
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : templateTab === 'member'
            ? 'Gagal menyimpan pembaruan template KTA.'
            : 'Gagal menyimpan pembaruan template sertifikat.'
      );
    } finally {
      setIsSavingSettings(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {templateTab === 'member' ? 'Template Kartu Anggota' : 'Template Sertifikat'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {templateTab === 'member'
              ? 'Foto resmi di bawah ini digunakan otomatis sebagai template data yang muncul setelah scan barcode dan memasukkan No. Registrasi.'
              : 'Unggah gambar template sertifikat tampak depan & belakang, atur posisi nama & QR, lalu simpan ke cloud agar semua laptop panitia memakai desain yang sama persis.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {templateTab === 'member' ? (
            <>
              <button
                type="button"
                onClick={handleDownloadMemberFront}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#7D0606] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#5C0404] whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Unduh Template Depan
              </button>
              <button
                type="button"
                onClick={handleDownloadMemberBack}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4 text-[#1E3A5F]" aria-hidden="true" />
                Unduh Template Belakang
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setDriveUploadOpen(true)}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#1E3A5F]/30 bg-[#1E3A5F]/8 px-3.5 text-sm font-semibold text-[#1E3A5F] transition-colors hover:bg-[#1E3A5F]/15 whitespace-nowrap shrink-0"
                >
                  <FolderOpen className="h-4 w-4" aria-hidden="true" />
                  Simpan ke Drive
                </button>
              )}
              {isAdmin && hasPendingAssetUpdates && (
                <button
                  type="button"
                  onClick={handleRevertPendingAssets}
                  disabled={isSavingSettings}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Batalkan
                </button>
              )}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => void handleSaveSettings()}
                  disabled={isSavingSettings}
                  className={`inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-70 ${
                    hasPendingAssetUpdates
                      ? 'bg-[#7D0606] hover:bg-[#5C0404] ring-2 ring-[#7D0606]/25'
                      : savedNotice
                        ? 'bg-emerald-700 hover:bg-emerald-800'
                        : 'bg-[#1E3A5F] hover:bg-[#162C49] active:bg-[#0E1F36]'
                  }`}
                >
                  {isSavingSettings ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : savedNotice && !hasPendingAssetUpdates ? (
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Save className="h-4 w-4" aria-hidden="true" />
                  )}
                  {isSavingSettings
                    ? 'Menyimpan...'
                    : hasPendingAssetUpdates
                      ? 'Simpan Pembaruan*'
                      : savedNotice
                        ? 'Tersimpan'
                        : 'Simpan Pembaruan'}
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleDownloadCertFront}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 transition-colors hover:border-[#7D0606] hover:bg-[#7D0606]/10 hover:text-[#7D0606] active:bg-[#7D0606] active:text-white active:border-[#7D0606] whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Unduh Template Depan
              </button>
              <button
                type="button"
                onClick={handleDownloadCertBack}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 transition-colors hover:border-[#1E3A5F] hover:bg-[#1E3A5F]/10 hover:text-[#1E3A5F] active:bg-[#1E3A5F] active:text-white active:border-[#1E3A5F] whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Unduh Template Belakang
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setDriveUploadOpen(true)}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#1E3A5F]/30 bg-[#1E3A5F]/8 px-3.5 text-sm font-semibold text-[#1E3A5F] transition-colors hover:bg-[#1E3A5F]/15 whitespace-nowrap shrink-0"
                >
                  <FolderOpen className="h-4 w-4" aria-hidden="true" />
                  Simpan ke Drive
                </button>
              )}
              {isAdmin && hasPendingAssetUpdates && (
                <button
                  type="button"
                  onClick={handleRevertPendingAssets}
                  disabled={isSavingSettings}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Batalkan Desain
                </button>
              )}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => void handleSaveSettings()}
                  disabled={isSavingSettings}
                  className={`inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-70 ${
                    hasAnyUnsavedUpdate
                      ? 'bg-[#7D0606] hover:bg-[#5C0404] ring-2 ring-[#7D0606]/25'
                      : savedNotice
                        ? 'bg-emerald-700 hover:bg-emerald-800'
                        : 'bg-[#1E3A5F] hover:bg-[#162C49] active:bg-[#0E1F36]'
                  }`}
                >
                  {isSavingSettings ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : savedNotice && !hasAnyUnsavedUpdate ? (
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Save className="h-4 w-4" aria-hidden="true" />
                  )}
                  {isSavingSettings
                    ? 'Menyimpan...'
                    : hasAnyUnsavedUpdate
                      ? 'Simpan Pembaruan*'
                      : savedNotice
                        ? 'Tersimpan'
                        : 'Simpan Pembaruan'}
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...DEFAULT_CERT_CONFIG,
                    customBgDataUrl: config.customBgDataUrl,
                    customBgBackDataUrl: config.customBgBackDataUrl,
                    hasCustomBg: config.hasCustomBg,
                    defaultFontFamily: undefined,
                    fieldStyles: undefined,
                  })
                }
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:border-[#7D0606] hover:bg-red-50 hover:text-[#7D0606] active:bg-[#7D0606] active:text-white active:border-[#7D0606] whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Reset Posisi
              </button>
            </>
          )}
        </div>
      </div>

      {/* Mode Switcher shown only when used uncontrolled */}
      {!activeView && (
        <div
          className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1"
          role="tablist"
          aria-label="Pilih jenis template"
        >
          <button
            type="button"
            role="tab"
            aria-selected={templateTab === 'member'}
            onClick={() => setTemplateTab('member')}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-xs font-semibold transition-colors ${
              templateTab === 'member'
                ? 'bg-[#7D0606] text-white shadow-sm'
                : 'text-slate-600 hover:bg-[#7D0606]/10 hover:text-[#7D0606] active:bg-[#7D0606] active:text-white'
            }`}
          >
            <IdCard className="h-3.5 w-3.5" aria-hidden="true" />
            Template Kartu Anggota
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={templateTab === 'certificate'}
            onClick={() => setTemplateTab('certificate')}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-xs font-semibold transition-colors ${
              templateTab === 'certificate'
                ? 'bg-[#1E3A5F] text-white shadow-sm'
                : 'text-slate-600 hover:bg-[#1E3A5F]/10 hover:text-[#1E3A5F] active:bg-[#1E3A5F] active:text-white'
            }`}
          >
            <FileBadge2 className="h-3.5 w-3.5" aria-hidden="true" />
            Template Sertifikat
          </button>
        </div>
      )}

      {templateTab === 'member' ? (
        <div className="space-y-6">
          {uploadError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
              <span>{uploadError}</span>
            </div>
          )}

          {saveError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
              <span>{saveError}</span>
            </div>
          )}

          {hasPendingAssetUpdates && !saveError && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
              <span>
                Desain Template KTA baru sedang dipratinjau. Klik <strong>Simpan Pembaruan</strong> agar desain baru diterapkan dan tersimpan.
              </span>
              {isAdmin && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleRevertPendingAssets}
                    disabled={isSavingSettings}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    Batalkan
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveSettings()}
                    disabled={isSavingSettings}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#7D0606] px-3 text-xs font-semibold text-white hover:bg-[#5C0404] disabled:opacity-70"
                  >
                    {isSavingSettings ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {isSavingSettings ? 'Menyimpan...' : 'Simpan Pembaruan'}
                  </button>
                </div>
              )}
            </div>
          )}

          {savedNotice && !hasPendingAssetUpdates && !saveError && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
              <span>{savedNotice} — Desain terbaru Template KTA sudah disimpan.</span>
            </div>
          )}

          {/* Front & Back Member Card Template Uploaders */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Member Card FRONT */}
            <section className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
              <div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Desain Kartu — Tampak Depan
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Disarankan ukuran 1600 × 1011 px (JPG/PNG/WebP).
                    </p>
                  </div>
                  <span
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                      isAssetPending('memberCardFront')
                        ? 'bg-amber-100 text-amber-800'
                        : memberCardTemplates.frontDataUrl
                          ? 'bg-sky-50 text-sky-700'
                          : 'bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    {isAssetPending('memberCardFront')
                      ? 'Belum disimpan'
                      : memberCardTemplates.frontDataUrl
                        ? 'Kustom'
                        : 'Bawaan'}
                  </span>
                </div>
                <div
                  onDragOver={(e) => {
                    if (!isAdmin) return;
                    e.preventDefault();
                    setHoverDropTarget('memberCardFront');
                  }}
                  onDragLeave={() => setHoverDropTarget(null)}
                  onDrop={(e) => void handleDropImageFile(e, 'memberCardFront')}
                  className={`relative overflow-hidden rounded-xl border bg-slate-100 shadow-sm transition-all ${
                    hoverDropTarget === 'memberCardFront'
                      ? 'border-2 border-dashed border-[#7D0606] ring-4 ring-[#7D0606]/15'
                      : 'border-slate-300'
                  }`}
                  style={{ aspectRatio: '1600 / 1011' }}
                >
                  <img
                    src={cleanMemberFrontUrl || FORKI_CARD_TEMPLATE_URL}
                    alt="Desain Tampak Depan Kartu Anggota SHINDOKA"
                    className="block h-full w-full object-cover"
                  />
                  {hoverDropTarget === 'memberCardFront' && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#7D0606]/15 backdrop-blur-[1px]">
                      <span className="rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-[#7D0606] shadow">
                        Lepaskan gambar untuk template depan
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {isAdmin && (
                  <>
                    <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#7D0606] px-3.5 text-xs font-semibold text-white hover:bg-[#5C0404] whitespace-nowrap">
                      {uploadingKey === 'memberCardFront' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {memberCardTemplates.frontDataUrl
                        ? 'Ganti Tampak Depan'
                        : 'Upload Tampak Depan'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => void handleUpload(e, 'memberCardFront')}
                        disabled={uploadingKey !== null}
                        className="sr-only"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={uploadingKey !== null}
                      onClick={() =>
                        setDrivePickerTarget({
                          assetId: 'memberCardFront',
                          label: 'Kartu Anggota — Tampak Depan',
                        })
                      }
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#1E3A5F]/30 bg-[#1E3A5F]/8 px-3 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F]/15 disabled:opacity-60 whitespace-nowrap"
                    >
                      <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      Dari Google Drive
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={handleDownloadMemberFront}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Unduh
                </button>
                {memberCardTemplates.frontDataUrl && isAdmin && (
                  <button
                    type="button"
                    onClick={() => void handleRemoveAsset('memberCardFront')}
                    disabled={uploadingKey !== null}
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Pakai Bawaan
                  </button>
                )}
              </div>
            </section>

            {/* Member Card BACK */}
            <section className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
              <div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Desain Kartu — Tampak Belakang
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Opsional · Ukuran 1600 × 1011 px (tata tertib, stempel, tanda tangan).
                    </p>
                  </div>
                  <span
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                      isAssetPending('memberCardBack')
                        ? 'bg-amber-100 text-amber-800'
                        : memberCardTemplates.backDataUrl
                          ? 'bg-sky-50 text-sky-700'
                          : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {isAssetPending('memberCardBack')
                      ? 'Belum disimpan'
                      : memberCardTemplates.backDataUrl
                        ? 'Aktif'
                        : 'Belum diunggah'}
                  </span>
                </div>
                <div
                  onDragOver={(e) => {
                    if (!isAdmin) return;
                    e.preventDefault();
                    setHoverDropTarget('memberCardBack');
                  }}
                  onDragLeave={() => setHoverDropTarget(null)}
                  onDrop={(e) => void handleDropImageFile(e, 'memberCardBack')}
                  className={`relative flex items-center justify-center overflow-hidden rounded-xl border border-dashed bg-slate-50 transition-all ${
                    hoverDropTarget === 'memberCardBack'
                      ? 'border-2 border-[#1E3A5F] bg-[#1E3A5F]/5 ring-4 ring-[#1E3A5F]/15'
                      : 'border-slate-300'
                  }`}
                  style={{ aspectRatio: '1600 / 1011' }}
                >
                  {memberCardTemplates.backDataUrl ? (
                    <img
                      src={memberCardTemplates.backDataUrl}
                      alt="Desain Tampak Belakang Kartu Anggota SHINDOKA"
                      className="block h-full w-full object-cover"
                    />
                  ) : (
                    <div className="px-6 text-center text-slate-500">
                      <IdCard className="mx-auto h-9 w-9 text-slate-300" aria-hidden="true" />
                      <p className="mt-2 text-xs font-semibold text-slate-600">
                        Belum ada desain tampak belakang
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Unggah atau tarik &amp; lepas (drag &amp; drop) gambar tampak belakang ke kotak ini.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {isAdmin && (
                  <>
                    <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#1E3A5F] px-3.5 text-xs font-semibold text-white hover:bg-[#162C49] whitespace-nowrap">
                      {uploadingKey === 'memberCardBack' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {memberCardTemplates.backDataUrl
                        ? 'Ganti Tampak Belakang'
                        : 'Upload Tampak Belakang'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => void handleUpload(e, 'memberCardBack')}
                        disabled={uploadingKey !== null}
                        className="sr-only"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={uploadingKey !== null}
                      onClick={() =>
                        setDrivePickerTarget({
                          assetId: 'memberCardBack',
                          label: 'Kartu Anggota — Tampak Belakang',
                        })
                      }
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#1E3A5F]/30 bg-[#1E3A5F]/8 px-3 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F]/15 disabled:opacity-60 whitespace-nowrap"
                    >
                      <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      Dari Google Drive
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={handleDownloadMemberBack}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Unduh
                </button>
                {memberCardTemplates.backDataUrl && isAdmin && (
                  <button
                    type="button"
                    onClick={() => void handleRemoveAsset('memberCardBack')}
                    disabled={uploadingKey !== null}
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Hapus
                  </button>
                )}
              </div>
            </section>
          </div>

          <section className="grid grid-cols-1 gap-5 rounded-xl border border-slate-200 bg-white p-5 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-8">
              <h2 className="text-sm font-semibold text-slate-900">
                Pemetaan Kolom Otomatis (Tampak Depan)
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Setiap anggota di database otomatis mengisi kolom pada desain tampak depan ini.
              </p>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-1.5 pr-3 font-semibold">Kolom</th>
                      <th className="py-1.5 font-semibold">Sumber Data</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {FIELD_MAPPING_ROWS.map(([label, source]) => (
                      <tr key={label}>
                        <td className="py-1.5 pr-3 font-mono font-semibold text-[#7D0606]">
                          {label}
                        </td>
                        <td className="py-1.5 text-slate-700">{source}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {onOpenCardEditor && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 lg:col-span-4">
                <p className="text-xs text-slate-600">
                  Ingin input manual data anggota, unggah foto, atau pratinjau kartu depan &amp; belakang?
                </p>
                <button
                  type="button"
                  onClick={onOpenCardEditor}
                  className="mt-3 inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#7D0606] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#5C0404]"
                >
                  Buka Menu Input &amp; Kartu
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </section>
        </div>
      ) : (
        <>
          {uploadError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
              <span>{uploadError}</span>
            </div>
          )}

          {saveError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
              <span>{saveError}</span>
            </div>
          )}

          {savedNotice && !hasAnyUnsavedUpdate && !saveError && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
              <span>{savedNotice} — Pembaruan desain, posisi, dan font sertifikat sudah disimpan.</span>
            </div>
          )}

          {hasPendingAssetUpdates && !saveError && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
              <span>
                Desain Template Sertifikat baru sedang dipratinjau. Sesuaikan posisi &amp; font bila perlu, lalu klik <strong>Simpan Pembaruan</strong>.
              </span>
              {isAdmin && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleRevertPendingAssets}
                    disabled={isSavingSettings}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    Batalkan Desain
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveSettings()}
                    disabled={isSavingSettings}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#7D0606] px-3 text-xs font-semibold text-white hover:bg-[#5C0404] disabled:opacity-70"
                  >
                    {isSavingSettings ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {isSavingSettings ? 'Menyimpan...' : 'Simpan Pembaruan'}
                  </button>
                </div>
              )}
            </div>
          )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="space-y-5 xl:col-span-5">
          {/* Theme & custom image upload */}
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">Desain Sertifikat</h2>
            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {BUILTIN_THEMES.map((t) => {
                const active = config.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      if (t.id === 'ijazah') {
                        onChange({
                          ...config,
                          theme: 'ijazah',
                          qrX: DEFAULT_IJAZAH_QR_X,
                          qrY: DEFAULT_IJAZAH_QR_Y,
                          qrSize: DEFAULT_IJAZAH_QR_SIZE,
                          fieldStyles: config.theme === 'ijazah' ? config.fieldStyles : undefined,
                        });
                      } else if (t.id === 'klasik' || t.id === 'modern' || t.id === 'akademik') {
                        const wasIjazah = config.theme === 'ijazah';
                        onChange({
                          ...config,
                          theme: t.id,
                          qrX: wasIjazah ? DEFAULT_LANDSCAPE_QR_X : config.qrX,
                          qrY: wasIjazah ? DEFAULT_LANDSCAPE_QR_Y : config.qrY,
                          qrSize: wasIjazah ? DEFAULT_LANDSCAPE_QR_SIZE : config.qrSize,
                          fieldStyles: wasIjazah ? undefined : config.fieldStyles,
                        });
                      } else {
                        onChange({ ...config, theme: t.id });
                      }
                    }}
                    className={`rounded-lg border p-3 text-left transition-colors ${
                      active
                        ? 'border-[#1E3A5F] bg-[#1E3A5F]/5 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <p className="text-xs font-semibold">{t.label}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">{t.desc}</p>
                  </button>
                );
              })}
            </div>

            {config.theme === 'ijazah' && (
              <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
                <p className="text-[11px] leading-relaxed text-slate-600">
                  Template resmi <strong>A4 Potret</strong>: nomor ijazah, nama, pengcab,
                  tanggal ujian, sabuk/kyu, dan TTL otomatis terisi sesuai data peserta dengan
                  barcode verifikasi bersih di tengah antara tanda tangan kiri dan kanan.
                </p>
              </div>
            )}

            {config.theme === 'custom' && (
              <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#1E3A5F] px-4 text-xs font-semibold text-white hover:bg-[#162C49] whitespace-nowrap">
                    {uploadingKey === 'templateBg' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {config.customBgDataUrl ? 'Ganti Gambar Template' : 'Unggah Template JPG/PNG'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handleUpload(e, 'templateBg')}
                      disabled={uploadingKey !== null}
                      className="sr-only"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={uploadingKey !== null}
                    onClick={() =>
                      setDrivePickerTarget({
                        assetId: 'templateBg',
                        label: 'Sertifikat — Tampak Depan',
                      })
                    }
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#1E3A5F]/30 bg-[#1E3A5F]/8 px-3.5 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F]/15 disabled:opacity-60 whitespace-nowrap"
                  >
                    <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    Dari Google Drive
                  </button>
                  {config.customBgDataUrl && isAdmin && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveAsset('templateBg')}
                      disabled={uploadingKey !== null}
                      className="inline-flex h-10 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Hapus
                    </button>
                  )}
                </div>
                <p className="text-[11px] leading-relaxed text-slate-500">
                  Mendukung ukuran A4 Potret maupun A4 Lanskap secara otomatis dan langsung
                  tersinkron ke semua laptop panitia.
                </p>

                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={config.showBuiltinTextOnCustom}
                    onChange={(e) =>
                      onChange({ ...config, showBuiltinTextOnCustom: e.target.checked })
                    }
                    className="h-3.5 w-3.5 accent-[#1E3A5F]"
                  />
                  Tambahkan judul acara &amp; tanda tangan bawaan di atas gambar
                </label>
              </div>
            )}
          </section>

          {/* Dynamic participant biodata preview inputs */}
          <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Data Contoh Pratinjau
                </h2>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                  Otomatis terisi dari menu <span className="font-semibold text-slate-700">Data Sertifikat</span> saat dicetak/diunduh. Isi di bawah untuk menguji tampilan di pratinjau.
                </p>
              </div>
              {(previewName || previewCertNumber || previewTtl || previewPengcab || previewRank || previewTanggalUjian || previewKotaUjian || previewDikeluarkan) && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewName('');
                    setPreviewCertNumber('');
                    setPreviewTtl('');
                    setPreviewPengcab('');
                    setPreviewRank('');
                    setPreviewTanggalUjian('');
                    setPreviewKotaUjian('');
                    setPreviewDikeluarkan('');
                  }}
                  className="shrink-0 text-[11px] font-semibold text-[#1E3A5F] hover:underline"
                >
                  Reset
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Nama Peserta
                </label>
                <input
                  type="text"
                  value={previewName}
                  onChange={(e) => setPreviewName(e.target.value)}
                  placeholder={baseSample.name || PLACEHOLDER_PREVIEW.name}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Nomor Sertifikat / Ijazah
                </label>
                <input
                  type="text"
                  value={previewCertNumber}
                  onChange={(e) => setPreviewCertNumber(e.target.value)}
                  placeholder={baseSample.certificateNumber || PLACEHOLDER_PREVIEW.certificateNumber}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Tempat / Tanggal Lahir
                </label>
                <input
                  type="text"
                  value={previewTtl}
                  onChange={(e) => setPreviewTtl(e.target.value)}
                  placeholder={baseSample.ttl || PLACEHOLDER_PREVIEW.ttl}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Pengcab / Perguruan
                </label>
                <input
                  type="text"
                  value={previewPengcab}
                  onChange={(e) => setPreviewPengcab(e.target.value)}
                  placeholder={baseSample.institution || PLACEHOLDER_PREVIEW.institution}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Berhak Menyangang (Sabuk &amp; Kyu)
                </label>
                <input
                  type="text"
                  value={previewRank}
                  onChange={(e) => setPreviewRank(e.target.value)}
                  placeholder={baseSample.award || PLACEHOLDER_PREVIEW.award}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Tanggal Ujian / Event
                </label>
                <input
                  type="text"
                  value={previewTanggalUjian}
                  onChange={(e) => setPreviewTanggalUjian(e.target.value)}
                  placeholder={baseSample.eventName || (baseSample as any).tanggalUjian || PLACEHOLDER_PREVIEW.eventName}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Kota Ujian (opsional)
                </label>
                <input
                  type="text"
                  value={previewKotaUjian}
                  onChange={(e) => setPreviewKotaUjian(e.target.value)}
                  placeholder="Otomatis dari Pengcab / Kota"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Dikeluarkan di (Kota &amp; Tanggal Terbit)
                </label>
                <input
                  type="text"
                  value={previewDikeluarkan}
                  onChange={(e) => setPreviewDikeluarkan(e.target.value)}
                  placeholder={baseSample.organizer || (baseSample as any).dikeluarkan || PLACEHOLDER_PREVIEW.organizer}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* Interactive Field Inspector + Font Picker */}
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Atur Posisi Bebas &amp; Pilihan Font
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Klik atau seret langsung kotak field di pratinjau kanan untuk memindahkan posisi dan mengubah font.
                </p>
              </div>
            </div>

            {/* Global font selector */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Type className="h-3.5 w-3.5 text-[#1E3A5F]" aria-hidden="true" />
                Font Utama (Semua Data)
              </label>
              <div className="mt-1.5 flex flex-col gap-2 sm:flex-row sm:items-center">
                <select
                  value={config.defaultFontFamily || ''}
                  onChange={(e) => {
                    const nextFont = e.target.value;
                    const updatedStyles: Partial<Record<CertificateFieldKey, CertificateFieldStyle>> = {
                      ...(config.fieldStyles || {}),
                    };
                    if (nextFont) {
                      for (const key of CERTIFICATE_FIELD_ORDER) {
                        const prev = resolveCertificateFieldStyle(config, key);
                        updatedStyles[key] = { ...prev, fontFamily: nextFont };
                      }
                    } else {
                      for (const key of CERTIFICATE_FIELD_ORDER) {
                        if (updatedStyles[key]) {
                          const def = getDefaultCertificateFieldStyle(
                            { ...config, defaultFontFamily: undefined },
                            key
                          );
                          updatedStyles[key] = {
                            ...updatedStyles[key]!,
                            fontFamily: def.fontFamily,
                          };
                        }
                      }
                    }
                    onChange({
                      ...config,
                      defaultFontFamily: nextFont || undefined,
                      fieldStyles: updatedStyles,
                    });
                  }}
                  style={
                    config.defaultFontFamily
                      ? { fontFamily: config.defaultFontFamily }
                      : undefined
                  }
                  className="h-9 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-[#1E3A5F] focus:outline-none"
                >
                  <option value="">Bawaan Template Resmi</option>
                  {CERT_FONT_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.family} style={{ fontFamily: opt.family }}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Field selector chips */}
            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Pilih Data yang Diedit
              </span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {CERTIFICATE_FIELD_ORDER.map((key) => {
                  const st = resolvedFieldStyles[key];
                  const active = selectedTarget === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSelectedTarget(key)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        active
                          ? 'border-[#7D0606] bg-[#7D0606] text-white shadow-sm'
                          : st.visible !== false
                            ? 'border-slate-300 bg-white text-slate-700 hover:border-[#7D0606]/50 hover:text-[#7D0606]'
                            : 'border-dashed border-slate-300 bg-slate-50 text-slate-400 hover:text-slate-700'
                      }`}
                    >
                      {CERTIFICATE_FIELD_META[key].shortLabel}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setSelectedTarget('qr')}
                  className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    selectedTarget === 'qr'
                      ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white shadow-sm'
                      : 'border-slate-300 bg-white text-slate-700 hover:border-[#1E3A5F]/50 hover:text-[#1E3A5F]'
                  }`}
                >
                  QR Code
                </button>
              </div>
            </div>

            {/* Active selected field inspector */}
            {selectedTarget === 'qr' ? (
              <div className="space-y-3 rounded-lg border border-[#1E3A5F]/20 bg-[#1E3A5F]/[0.03] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#1E3A5F]">
                    Pengaturan QR Code Verifikasi
                  </span>
                  <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={config.showQrCode}
                      onChange={(e) => onChange({ ...config, showQrCode: e.target.checked })}
                      className="h-3.5 w-3.5 accent-[#1E3A5F]"
                    />
                    Tampilkan
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="flex justify-between text-[11px] font-medium text-slate-600">
                      <span>Posisi QR (X)</span>
                      <span className="font-mono tabular-nums">{config.qrX}%</span>
                    </label>
                    <input
                      type="range"
                      min={2}
                      max={98}
                      step={0.5}
                      value={config.qrX}
                      onChange={(e) => onChange({ ...config, qrX: Number(e.target.value) })}
                      className="mt-1 w-full accent-[#1E3A5F]"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-[11px] font-medium text-slate-600">
                      <span>Posisi QR (Y)</span>
                      <span className="font-mono tabular-nums">{config.qrY}%</span>
                    </label>
                    <input
                      type="range"
                      min={2}
                      max={98}
                      step={0.5}
                      value={config.qrY}
                      onChange={(e) => onChange({ ...config, qrY: Number(e.target.value) })}
                      className="mt-1 w-full accent-[#1E3A5F]"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="flex justify-between text-[11px] font-medium text-slate-600">
                      <span>Ukuran QR</span>
                      <span className="font-mono tabular-nums">{config.qrSize}px</span>
                    </label>
                    <input
                      type="range"
                      min={80}
                      max={320}
                      value={config.qrSize}
                      onChange={(e) => onChange({ ...config, qrSize: Number(e.target.value) })}
                      className="mt-1 w-full accent-[#1E3A5F]"
                    />
                  </div>
                </div>
              </div>
            ) : (
              (() => {
                const activeKey = selectedTarget;
                const activeStyle = resolvedFieldStyles[activeKey];
                const nudge = (dx: number, dy: number) => {
                  const clamp = (v: number) => Math.round(Math.max(2, Math.min(96, v)) * 10) / 10;
                  onChange(
                    applyFieldStylePatch(config, activeKey, {
                      x: clamp(activeStyle.x + dx),
                      y: clamp(activeStyle.y + dy),
                    })
                  );
                };

                return (
                  <div className="space-y-3 rounded-lg border border-[#7D0606]/20 bg-[#7D0606]/[0.02] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#7D0606]">
                        {CERTIFICATE_FIELD_META[activeKey].label}
                      </span>
                      <div className="flex items-center gap-3">
                        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-700">
                          <input
                            type="checkbox"
                            checked={activeStyle.visible !== false}
                            onChange={(e) =>
                              onChange(
                                applyFieldStylePatch(config, activeKey, {
                                  visible: e.target.checked,
                                })
                              )
                            }
                            className="h-3.5 w-3.5 accent-[#7D0606]"
                          />
                          Tampil
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const nextStyles = { ...(config.fieldStyles || {}) };
                            delete nextStyles[activeKey];
                            onChange({
                              ...config,
                              fieldStyles:
                                Object.keys(nextStyles).length > 0 ? nextStyles : undefined,
                            });
                          }}
                          className="text-[11px] font-semibold text-slate-500 hover:text-[#7D0606] hover:underline"
                        >
                          Reset Field
                        </button>
                      </div>
                    </div>

                    {/* Font selector for selected field */}
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700">
                        Pilihan Font ({CERTIFICATE_FIELD_META[activeKey].shortLabel})
                      </label>
                      <select
                        value={activeStyle.fontFamily}
                        onChange={(e) =>
                          onChange(
                            applyFieldStylePatch(config, activeKey, {
                              fontFamily: e.target.value,
                            })
                          )
                        }
                        style={{ fontFamily: activeStyle.fontFamily }}
                        className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-[#7D0606] focus:outline-none"
                      >
                        {CERT_FONT_OPTIONS.map((opt) => (
                          <option
                            key={opt.id}
                            value={opt.family}
                            style={{ fontFamily: opt.family }}
                          >
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <p
                        className="mt-1.5 truncate rounded border border-slate-200 bg-white px-2.5 py-1 text-sm text-slate-800"
                        style={{
                          fontFamily: activeStyle.fontFamily,
                          fontWeight: activeStyle.fontWeight ?? 700,
                          color: activeStyle.color,
                        }}
                      >
                        Contoh Teks: {sample.name}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="flex justify-between text-[11px] font-medium text-slate-600">
                          <span>Posisi Kiri-Kanan (X)</span>
                          <span className="font-mono tabular-nums">{activeStyle.x}%</span>
                        </label>
                        <input
                          type="range"
                          min={2}
                          max={96}
                          step={0.5}
                          value={activeStyle.x}
                          onChange={(e) =>
                            onChange(
                              applyFieldStylePatch(config, activeKey, {
                                x: Number(e.target.value),
                              })
                            )
                          }
                          className="mt-1 w-full accent-[#7D0606]"
                        />
                      </div>
                      <div>
                        <label className="flex justify-between text-[11px] font-medium text-slate-600">
                          <span>Posisi Atas-Bawah (Y)</span>
                          <span className="font-mono tabular-nums">{activeStyle.y}%</span>
                        </label>
                        <input
                          type="range"
                          min={2}
                          max={96}
                          step={0.5}
                          value={activeStyle.y}
                          onChange={(e) =>
                            onChange(
                              applyFieldStylePatch(config, activeKey, {
                                y: Number(e.target.value),
                              })
                            )
                          }
                          className="mt-1 w-full accent-[#7D0606]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Ukuran Font (px)
                        </label>
                        <input
                          type="number"
                          min={8}
                          max={200}
                          value={activeStyle.fontSize}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            onChange(
                              applyFieldStylePatch(config, activeKey, {
                                fontSize: Number.isNaN(val) ? 14 : Math.max(8, Math.min(200, val)),
                              })
                            );
                          }}
                          className="h-8 w-full rounded-md border border-slate-300 px-2.5 text-xs text-slate-800 focus:border-[#7D0606] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600">
                          Warna Teks
                        </label>
                        <div className="mt-1 flex items-center gap-2">
                          <input
                            type="color"
                            value={activeStyle.color}
                            onChange={(e) =>
                              onChange(
                                applyFieldStylePatch(config, activeKey, {
                                  color: e.target.value,
                                })
                              )
                            }
                            className="h-8 w-10 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                          />
                          <span className="font-mono text-xs text-slate-600">
                            {activeStyle.color}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5">
                      <div className="flex items-center gap-1">
                        {(['left', 'center', 'right'] as CertificateFieldAlign[]).map((align) => (
                          <button
                            key={align}
                            type="button"
                            onClick={() =>
                              onChange(applyFieldStylePatch(config, activeKey, { align }))
                            }
                            title={`Rata ${align === 'left' ? 'Kiri' : align === 'center' ? 'Tengah' : 'Kanan'}`}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded border transition-colors ${
                              (activeStyle.align ?? 'left') === align
                                ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                                : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {align === 'left' ? (
                              <AlignLeft className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : align === 'center' ? (
                              <AlignCenter className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <AlignRight className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        ))}
                        <select
                          value={activeStyle.fontWeight ?? 700}
                          onChange={(e) =>
                            onChange(
                              applyFieldStylePatch(config, activeKey, {
                                fontWeight: Number(e.target.value),
                              })
                            )
                          }
                          aria-label="Ketebalan huruf"
                          className="ml-1 h-7 rounded border border-slate-300 bg-white px-1.5 text-[11px] font-medium text-slate-700"
                        >
                          <option value={400}>Normal</option>
                          <option value={600}>Semi-Bold</option>
                          <option value={700}>Bold</option>
                          <option value={800}>Extra Bold</option>
                        </select>
                      </div>

                      <div className="flex items-center gap-1" title="Geser halus 0.5%">
                        <button
                          type="button"
                          onClick={() => nudge(-0.5, 0)}
                          aria-label="Geser kiri"
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                        >
                          <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => nudge(0, -0.5)}
                          aria-label="Geser atas"
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                        >
                          <ArrowUp className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => nudge(0, 0.5)}
                          aria-label="Geser bawah"
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                        >
                          <ArrowDown className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => nudge(0.5, 0)}
                          aria-label="Geser kanan"
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                        >
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()
            )}

            <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs text-slate-700">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={config.showQrCode}
                  onChange={(e) => onChange({ ...config, showQrCode: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[#1E3A5F]"
                />
                Tampilkan QR
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={config.showCertificateNumber}
                  onChange={(e) =>
                    onChange({ ...config, showCertificateNumber: e.target.checked })
                  }
                  className="h-3.5 w-3.5 accent-[#1E3A5F]"
                />
                Nomor sertifikat
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={config.showInstitution}
                  onChange={(e) => onChange({ ...config, showInstitution: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[#1E3A5F]"
                />
                Asal instansi / Pengcab
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={config.showAward}
                  onChange={(e) => onChange({ ...config, showAward: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[#1E3A5F]"
                />
                Sabuk &amp; Kyu / Juara
              </label>
            </div>

            {isAdmin && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
                <span
                  className={`text-[11px] font-medium ${
                    saveError
                      ? 'text-red-700'
                      : hasAnyUnsavedUpdate
                        ? 'text-amber-700'
                        : savedNotice
                          ? 'text-emerald-700'
                          : 'text-slate-500'
                  }`}
                >
                  {saveError
                    ? 'Gagal menyimpan pembaruan.'
                    : hasAnyUnsavedUpdate
                      ? 'Ada pembaruan yang belum disimpan.'
                      : savedNotice || 'Semua pembaruan tersimpan.'}
                </span>
                <button
                  type="button"
                  onClick={() => void handleSaveSettings()}
                  disabled={isSavingSettings}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white transition-colors whitespace-nowrap disabled:opacity-70 ${
                    hasAnyUnsavedUpdate
                      ? 'bg-[#7D0606] hover:bg-[#5C0404]'
                      : savedNotice
                        ? 'bg-emerald-700 hover:bg-emerald-800'
                        : 'bg-[#1E3A5F] hover:bg-[#162C49]'
                  }`}
                >
                  {isSavingSettings ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : savedNotice && !hasAnyUnsavedUpdate ? (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {isSavingSettings
                    ? 'Menyimpan...'
                    : savedNotice && !hasAnyUnsavedUpdate
                      ? 'Tersimpan'
                      : 'Simpan Pembaruan'}
                </button>
              </div>
            )}
          </section>

          {/* Optional text fields when using built-in themes */}
          {(config.theme !== 'custom' || config.showBuiltinTextOnCustom) && (
            <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">Teks &amp; Tanda Tangan</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">Nama Acara</label>
                  <input
                    type="text"
                    value={config.eventName}
                    onChange={(e) => onChange({ ...config, eventName: e.target.value })}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Penyelenggara</label>
                  <input
                    type="text"
                    value={config.organizer}
                    onChange={(e) => onChange({ ...config, organizer: e.target.value })}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Judul</label>
                  <input
                    type="text"
                    value={config.heading}
                    onChange={(e) => onChange({ ...config, heading: e.target.value })}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Subjudul</label>
                  <input
                    type="text"
                    value={config.subtitle}
                    onChange={(e) => onChange({ ...config, subtitle: e.target.value })}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Kota &amp; Tanggal</label>
                  <input
                    type="text"
                    value={config.cityAndDate}
                    onChange={(e) => onChange({ ...config, cityAndDate: e.target.value })}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Penandatangan 1</label>
                  <input
                    type="text"
                    value={config.signatory1Name}
                    onChange={(e) => onChange({ ...config, signatory1Name: e.target.value })}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Jabatan 1</label>
                  <input
                    type="text"
                    value={config.signatory1Title}
                    onChange={(e) => onChange({ ...config, signatory1Title: e.target.value })}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  Logo
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleUpload(e, 'logo')}
                    className="sr-only"
                  />
                </label>
                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  TTD 1
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleUpload(e, 'signature1')}
                    className="sr-only"
                  />
                </label>
                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  TTD 2
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleUpload(e, 'signature2')}
                    className="sr-only"
                  />
                </label>
              </div>
            </section>
          )}
        </div>

        <div className="space-y-6 xl:col-span-7">
          {/* Certificate FRONT preview card */}
          <section className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Desain Sertifikat — Tampak Depan
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Pratinjau: {sample.name}
                    {config.showCertificateNumber
                      ? ` · No: ${sample.certificateNumber || sample.barcode}`
                      : ''}
                    {dragModeEnabled
                      ? isCanvasFocused || scrollLocked
                        ? ' · Fokus gambar aktif (gulir halaman dikunci; klik luar gambar untuk gulir)'
                        : ' · Klik field untuk fokus & seret bebas'
                      : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDragModeEnabled((v) => !v)}
                    className={`inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-[11px] font-semibold transition-colors ${
                      dragModeEnabled
                        ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Move className="h-3 w-3" aria-hidden="true" />
                    {dragModeEnabled ? 'Mode Geser Aktif' : 'Aktifkan Geser'}
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => {
                      if (scrollLocked) {
                        setScrollLocked(false);
                        setIsCanvasFocused(false);
                      } else if (dragModeEnabled && isCanvasFocused) {
                        setIsCanvasFocused(false);
                      } else {
                        setScrollLocked(true);
                      }
                    }}
                    title={
                      scrollLocked || (dragModeEnabled && isCanvasFocused)
                        ? 'Klik untuk membuka kunci gulir halaman'
                        : 'Kunci layar agar halaman tidak bergeser saat drag & drop'
                    }
                    className={`inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-[11px] font-semibold transition-colors ${
                      scrollLocked || (dragModeEnabled && isCanvasFocused)
                        ? 'border-[#7D0606] bg-[#7D0606] text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {scrollLocked || (dragModeEnabled && isCanvasFocused) ? (
                      <Lock className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Unlock className="h-3 w-3" aria-hidden="true" />
                    )}
                    {scrollLocked
                      ? 'Gulir Terkunci'
                      : dragModeEnabled && isCanvasFocused
                        ? 'Fokus Terkunci'
                        : 'Kunci Gulir'}
                  </button>
                  <span
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                      isAssetPending('templateBg')
                        ? 'bg-amber-100 text-amber-800'
                        : config.theme === 'custom' && config.customBgDataUrl
                          ? 'bg-sky-50 text-sky-700'
                          : 'bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    {isAssetPending('templateBg')
                      ? 'Belum disimpan'
                      : config.theme === 'custom' && config.customBgDataUrl
                        ? 'Kustom'
                        : 'Bawaan'}
                  </span>
                </div>
              </div>

              <div
                ref={certStageRef}
                tabIndex={dragModeEnabled ? 0 : -1}
                data-lenis-prevent={dragModeEnabled ? 'true' : undefined}
                onFocus={() => {
                  if (dragModeEnabled) setIsCanvasFocused(true);
                }}
                onPointerDown={() => {
                  if (dragModeEnabled) setIsCanvasFocused(true);
                }}
                onKeyDown={handleCertStageKeyDown}
                onDragOver={(e) => {
                  if (!isAdmin) return;
                  e.preventDefault();
                  setHoverDropTarget('templateBg');
                }}
                onDragLeave={() => setHoverDropTarget(null)}
                onDrop={(e) => void handleDropImageFile(e, 'templateBg')}
                className={`relative overflow-hidden rounded-lg border bg-slate-100 shadow-sm select-none outline-none ${
                  dragModeEnabled ? 'touch-none overscroll-contain' : ''
                } ${
                  hoverDropTarget === 'templateBg'
                    ? 'border-2 border-dashed border-[#7D0606] ring-4 ring-[#7D0606]/15'
                    : isCanvasFocused && dragModeEnabled
                      ? 'border-2 border-[#1E3A5F] ring-2 ring-[#1E3A5F]/20'
                      : 'border-slate-200'
                } ${previewOrientation === 'portrait' ? 'mx-auto max-w-[520px]' : ''}`}
              >
                <canvas
                  ref={canvasRef}
                  width={previewDims.width}
                  height={previewDims.height}
                  className="block h-auto w-full"
                  aria-label="Pratinjau template sertifikat tampak depan"
                />

                {/* Interactive Click & Free Drag Overlay for ALL Fillable Fields */}
                {dragModeEnabled && (
                  <div className="absolute inset-0 touch-none overscroll-contain">
                    {CERTIFICATE_FIELD_ORDER.map((fieldKey) => {
                      const st = resolvedFieldStyles[fieldKey];
                      const isSelected = selectedTarget === fieldKey;
                      const isDragging = activeDragId === fieldKey;
                      if (st.visible === false && !isSelected) return null;

                      const boxWidthPct = Math.min(82, Math.max(18, st.maxWidthPct ?? 44));
                      const transform =
                        st.align === 'center'
                          ? 'translate(-50%, -50%)'
                          : st.align === 'right'
                            ? 'translate(-100%, -50%)'
                            : 'translate(0, -50%)';

                      return (
                        <div
                          key={fieldKey}
                          onPointerDown={(e) => startCertElementDrag(e, fieldKey)}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedTarget(fieldKey);
                            setIsCanvasFocused(true);
                          }}
                          style={{
                            left: `${st.x}%`,
                            top: `${st.y}%`,
                            width: `${boxWidthPct}%`,
                            transform,
                          }}
                          title={`Klik untuk atur font atau seret bebas posisi ${CERTIFICATE_FIELD_META[fieldKey].label}`}
                          className={`group absolute flex h-[2.7%] min-h-[16px] touch-none cursor-move items-center rounded border transition-colors ${
                            isDragging || isSelected
                              ? 'z-30 border-2 border-[#7D0606] bg-[#7D0606]/12 shadow-sm ring-2 ring-[#7D0606]/25'
                              : 'z-10 border-dashed border-sky-600/45 bg-sky-500/[0.04] hover:z-20 hover:border-[#7D0606] hover:bg-[#7D0606]/10'
                          }`}
                        >
                          <span
                            className={`pointer-events-none absolute -top-4 left-0 inline-flex items-center gap-0.5 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-semibold leading-none shadow-sm transition-opacity ${
                              isDragging || isSelected
                                ? 'bg-[#7D0606] text-white opacity-100'
                                : 'bg-slate-900/80 text-white opacity-0 group-hover:opacity-100'
                            }`}
                          >
                            <GripVertical className="h-2.5 w-2.5" aria-hidden="true" />
                            {CERTIFICATE_FIELD_META[fieldKey].shortLabel} · {st.x}%, {st.y}%
                          </span>
                        </div>
                      );
                    })}

                    {config.showQrCode &&
                      (() => {
                        const qrBox = computeCertificateQrPlacement(
                          previewDims.width,
                          previewDims.height,
                          config
                        );
                        const isQrSelected = selectedTarget === 'qr';
                        return (
                          <div
                            onPointerDown={(e) => startCertElementDrag(e, 'qr')}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedTarget('qr');
                              setIsCanvasFocused(true);
                            }}
                            style={{
                              left: `${(qrBox.boxX / previewDims.width) * 100}%`,
                              top: `${(qrBox.boxY / previewDims.height) * 100}%`,
                              width: `${(qrBox.boxSize / previewDims.width) * 100}%`,
                              height: `${(qrBox.boxSize / previewDims.height) * 100}%`,
                            }}
                            title="Klik atau seret bebas untuk memindah posisi QR Code"
                            className={`absolute touch-none cursor-move rounded border-2 border-dashed transition-colors ${
                              activeDragId === 'qr' || activeDragId === 'qrResize' || isQrSelected
                                ? 'z-20 border-[#1E3A5F] bg-[#1E3A5F]/15 ring-2 ring-[#1E3A5F]/30'
                                : 'z-10 border-[#7D0606]/75 bg-[#7D0606]/5 hover:border-[#1E3A5F] hover:bg-[#1E3A5F]/12'
                            }`}
                          >
                            <span
                              className={`pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-semibold text-white shadow ${
                                isQrSelected ? 'bg-[#1E3A5F]' : 'bg-[#7D0606]'
                              }`}
                            >
                              QR · {config.qrX}%,{config.qrY}% ({config.qrSize}px)
                            </span>
                            <button
                              type="button"
                              onPointerDown={(e) => startCertElementDrag(e, 'qrResize')}
                              aria-label="Ubah ukuran QR Code"
                              title="Tarik sudut untuk ubah ukuran QR"
                              className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border border-white bg-[#1E3A5F] shadow"
                            />
                          </div>
                        );
                      })()}
                  </div>
                )}

                {hoverDropTarget === 'templateBg' && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#7D0606]/15 backdrop-blur-[1px]">
                    <span className="rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-[#7D0606] shadow">
                      Lepaskan gambar untuk template sertifikat depan
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {isAdmin && (
                <>
                  <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#7D0606] px-3.5 text-xs font-semibold text-white hover:bg-[#5C0404] whitespace-nowrap">
                    {uploadingKey === 'templateBg' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {config.customBgDataUrl ? 'Ganti Tampak Depan' : 'Upload Tampak Depan'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handleUpload(e, 'templateBg')}
                      disabled={uploadingKey !== null}
                      className="sr-only"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={uploadingKey !== null}
                    onClick={() =>
                      setDrivePickerTarget({
                        assetId: 'templateBg',
                        label: 'Sertifikat — Tampak Depan',
                      })
                    }
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#1E3A5F]/30 bg-[#1E3A5F]/8 px-3 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F]/15 disabled:opacity-60 whitespace-nowrap"
                  >
                    <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    Dari Google Drive
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleDownloadCertFront}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Unduh
              </button>
              {config.customBgDataUrl && isAdmin && (
                <button
                  type="button"
                  onClick={() => void handleRemoveAsset('templateBg')}
                  disabled={uploadingKey !== null}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Pakai Bawaan
                </button>
              )}
              {isAdmin && hasAnyUnsavedUpdate && (
                <button
                  type="button"
                  onClick={() => void handleSaveSettings()}
                  disabled={isSavingSettings}
                  className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#7D0606] px-3.5 text-xs font-semibold text-white shadow-sm hover:bg-[#5C0404] disabled:opacity-70 whitespace-nowrap"
                >
                  {isSavingSettings ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {isSavingSettings ? 'Menyimpan...' : 'Simpan Pembaruan'}
                </button>
              )}
            </div>
          </section>

          {/* Certificate BACK preview & uploader card (identical workflow to Member Card Back) */}
          <section className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Desain Sertifikat — Tampak Belakang
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Opsional · Jika diunggah, file PDF otomatis berisi 2 halaman (
                    {previewOrientation === 'portrait' ? 'A4 potret' : 'A4 lanskap'}).
                  </p>
                </div>
                <span
                  className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                    isAssetPending('templateBgBack')
                      ? 'bg-amber-100 text-amber-800'
                      : config.customBgBackDataUrl
                        ? 'bg-sky-50 text-sky-700'
                        : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {isAssetPending('templateBgBack')
                    ? 'Belum disimpan'
                    : config.customBgBackDataUrl
                      ? 'Aktif'
                      : 'Belum diunggah'}
                </span>
              </div>

              {config.customBgBackDataUrl ? (
                <div
                  onDragOver={(e) => {
                    if (!isAdmin) return;
                    e.preventDefault();
                    setHoverDropTarget('templateBgBack');
                  }}
                  onDragLeave={() => setHoverDropTarget(null)}
                  onDrop={(e) => void handleDropImageFile(e, 'templateBgBack')}
                  className={`relative overflow-hidden rounded-lg border bg-slate-100 shadow-sm ${
                    hoverDropTarget === 'templateBgBack'
                      ? 'border-2 border-dashed border-[#1E3A5F] ring-4 ring-[#1E3A5F]/15'
                      : 'border-slate-200'
                  } ${previewOrientation === 'portrait' ? 'mx-auto max-w-[520px]' : ''}`}
                >
                  <canvas
                    ref={backCanvasRef}
                    width={previewDims.width}
                    height={previewDims.height}
                    className="block h-auto w-full"
                    aria-label="Pratinjau template sertifikat tampak belakang"
                  />
                </div>
              ) : (
                <div
                  onDragOver={(e) => {
                    if (!isAdmin) return;
                    e.preventDefault();
                    setHoverDropTarget('templateBgBack');
                  }}
                  onDragLeave={() => setHoverDropTarget(null)}
                  onDrop={(e) => void handleDropImageFile(e, 'templateBgBack')}
                  className={`flex flex-col items-center justify-center rounded-lg border border-dashed px-6 text-center transition-all ${
                    hoverDropTarget === 'templateBgBack'
                      ? 'border-2 border-[#1E3A5F] bg-[#1E3A5F]/5 ring-4 ring-[#1E3A5F]/15'
                      : 'border-slate-300 bg-slate-50'
                  } ${previewOrientation === 'portrait' ? 'mx-auto max-w-[520px]' : ''}`}
                  style={{ aspectRatio: `${previewDims.width} / ${previewDims.height}` }}
                >
                  <FileBadge2 className="h-10 w-10 text-slate-300" aria-hidden="true" />
                  <p className="mt-2 text-xs font-semibold text-slate-600">
                    Belum ada desain tampak belakang sertifikat
                  </p>
                  <p className="mt-1 max-w-sm text-[11px] text-slate-500">
                    Unggah atau tarik &amp; lepas (drag &amp; drop) gambar tampak belakang ke kotak ini agar PDF otomatis 2 halaman.
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {isAdmin && (
                <>
                  <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#1E3A5F] px-3.5 text-xs font-semibold text-white hover:bg-[#162C49] whitespace-nowrap">
                    {uploadingKey === 'templateBgBack' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {config.customBgBackDataUrl
                      ? 'Ganti Tampak Belakang'
                      : 'Upload Tampak Belakang'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handleUpload(e, 'templateBgBack')}
                      disabled={uploadingKey !== null}
                      className="sr-only"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={uploadingKey !== null}
                    onClick={() =>
                      setDrivePickerTarget({
                        assetId: 'templateBgBack',
                        label: 'Sertifikat — Tampak Belakang',
                      })
                    }
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#1E3A5F]/30 bg-[#1E3A5F]/8 px-3 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F]/15 disabled:opacity-60 whitespace-nowrap"
                  >
                    <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    Dari Google Drive
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleDownloadCertBack}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Unduh
              </button>
              {config.customBgBackDataUrl && isAdmin && (
                <button
                  type="button"
                  onClick={() => void handleRemoveAsset('templateBgBack')}
                  disabled={uploadingKey !== null}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Hapus
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
        </>
      )}

      {drivePickerTarget && (
        <GoogleDriveTemplatePickerModal
          targetLabel={drivePickerTarget.label}
          initialFolderQuery=""
          fileCategory="images"
          onSelectFile={(file) => processTemplateImageFile(file, drivePickerTarget.assetId)}
          onClose={() => setDrivePickerTarget(null)}
        />
      )}

      {driveUploadOpen && (
        <GoogleDriveUploadConfirmModal
          title="Simpan Template ke Google Drive?"
          description="Gambar template aktif akan diunggah ke akun Google Drive Anda."
          options={buildTemplateDriveUploadOptions()}
          onSuccess={() => {
            setUploadError(null);
          }}
          onClose={() => setDriveUploadOpen(false)}
        />
      )}
    </div>
  );
};

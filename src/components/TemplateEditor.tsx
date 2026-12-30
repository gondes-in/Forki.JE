import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  CloudUpload,
  Download,
  FileBadge2,
  FolderOpen,
  IdCard,
  ImagePlus,
  Loader2,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type {
  CertificateConfig,
  CertificateThemeId,
  MemberCardTemplates,
  Participant,
  TemplateAssetId,
} from '../types';
import {
  type CertificateOrientation,
  DEFAULT_CERT_CONFIG,
  DEFAULT_CERTIFICATE_TEMPLATE_URL,
  getCertificateDimensions,
  renderCertificateBackToCanvas,
  renderCertificateToCanvas,
  resolveCertificateOrientation,
} from '../lib/certificateRenderer';
import {
  DEFAULT_IJAZAH_QR_SIZE,
  DEFAULT_IJAZAH_QR_X,
  DEFAULT_IJAZAH_QR_Y,
  DEFAULT_LANDSCAPE_QR_SIZE,
  DEFAULT_LANDSCAPE_QR_X,
  DEFAULT_LANDSCAPE_QR_Y,
  shouldRenderIjazahLayout,
} from '../lib/certificateLayout';
import {
  DRAGGABLE_ELEMENT_LABELS,
  type DraggableCertElement,
  applyDragPosition,
  applySliderYToField,
  detectDraggableElement,
  extractFirstFileFromDrop,
  getDraggableFieldBoxes,
} from '../lib/certificateDrag';
import { DEFAULT_FORKI_VALID_UNTIL } from '../lib/forkiMemberUtils';
import { compressImageToDataUrl } from '../lib/imageCompress';
import {
  type AssetChange,
  CERTIFICATE_ASSET_IDS,
  MEMBER_CARD_ASSET_IDS,
  applyAssetValueToDraft,
  areCertSettingsEqual,
  buildAssetChanges,
  buildConfigForTemplateBgSave,
  computeTemplateDraftDiff,
  extractCertSettingsSnapshot,
  formatSavedTimeLabel,
  getTemplateAssetValue,
  revertSingleAssetDraft,
} from '../lib/templateDraftState';
import { FORKI_CARD_TEMPLATE_URL } from './ForkiMemberCard';
import { GoogleDrivePickerModal } from './GoogleDrivePickerModal';

interface SaveTemplateUpdatesPayload {
  assetChanges: AssetChange[];
  nextSettings?: CertificateConfig;
  successMessage: string;
}

interface TemplateEditorProps {
  config: CertificateConfig;
  memberCardTemplates: MemberCardTemplates;
  previewParticipant: Participant | null;
  isAdmin: boolean;
  isLoadingTemplates?: boolean;
  onSaveTemplateUpdates: (payload: SaveTemplateUpdatesPayload) => Promise<void>;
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
  eventName: 'UKT 8 Desember 2026',
  organizer: 'Jepara, 8 Desember 2026',
};

const FIELD_MAPPING_ROWS: Array<[string, string]> = [
  ['NAMA', 'NAMA ATLET (huruf kapital)'],
  ['ID', 'No. Registrasi (contoh: A.2026120001)'],
  ['T.T.L', 'TEMPAT, TANGGAL LAHIR'],
  ['ALAMAT', 'ALAMAT lengkap atlet'],
  ['PERGURUAN', 'Nama perguruan (INKAI, INKANAS, dll.)'],
  ['MASA BERLAKU', `Default ${DEFAULT_FORKI_VALID_UNTIL}`],
  ['FOTO', 'Foto anggota dari menu Input & Kartu / Anggota'],
];

const ASSET_LABELS: Record<TemplateAssetId, string> = {
  templateBg: 'desain depan sertifikat',
  templateBgBack: 'desain belakang sertifikat',
  logo: 'logo sertifikat',
  signature1: 'tanda tangan 1',
  signature2: 'tanda tangan 2',
  memberCardFront: 'desain depan kartu anggota',
  memberCardBack: 'desain belakang kartu anggota',
};

export const TemplateEditor: React.FC<TemplateEditorProps> = ({
  config,
  memberCardTemplates,
  previewParticipant,
  isAdmin,
  isLoadingTemplates = false,
  onSaveTemplateUpdates,
  onOpenCardEditor,
  activeView,
}) => {
  const [internalTab, setInternalTab] = useState<'member' | 'certificate'>('member');
  const templateTab = activeView ?? internalTab;
  const setTemplateTab = setInternalTab;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const backCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Local draft mirrors persisted cloud props until Admin clicks Save.
  const [draftConfig, setDraftConfig] = useState<CertificateConfig>(config);
  const [draftMemberTemplates, setDraftMemberTemplates] =
    useState<MemberCardTemplates>(memberCardTemplates);
  const prevSavedConfigRef = useRef<CertificateConfig>(config);
  const prevSavedMemberRef = useRef<MemberCardTemplates>(memberCardTemplates);

  const [uploadError, setUploadError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<{
    member: string | null;
    certificate: string | null;
  }>({ member: null, certificate: null });
  const [processingKey, setProcessingKey] = useState<TemplateAssetId | null>(null);
  const [savingTarget, setSavingTarget] = useState<
    TemplateAssetId | 'member-all' | 'certificate-all' | null
  >(null);
  const [dragOverAsset, setDragOverAsset] = useState<TemplateAssetId | null>(null);
  const dragDepthRef = useRef<Partial<Record<TemplateAssetId, number>>>({});
  const [activeDragElement, setActiveDragElement] = useState<DraggableCertElement | null>(null);
  const [hoveredDragElement, setHoveredDragElement] = useState<DraggableCertElement | null>(null);
  const [isCanvasHovered, setIsCanvasHovered] = useState(false);
  const activeDragPointerIdRef = useRef<number | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const [driveTargetAsset, setDriveTargetAsset] = useState<TemplateAssetId | null>(null);

  const [previewName, setPreviewName] = useState('');
  const [previewCertNumber, setPreviewCertNumber] = useState('');
  const [previewTtl, setPreviewTtl] = useState('');
  const [previewOrientation, setPreviewOrientation] = useState<CertificateOrientation>(() =>
    config.theme === 'ijazah' ? 'portrait' : 'landscape'
  );

  // Sync incoming cloud updates into non-dirty draft fields (e.g. initial load / Refresh Data / post-save).
  useEffect(() => {
    const prevCert = prevSavedConfigRef.current;
    const prevMember = prevSavedMemberRef.current;
    prevSavedConfigRef.current = config;
    prevSavedMemberRef.current = memberCardTemplates;

    if (prevCert === config && prevMember === memberCardTemplates) return;

    setDraftConfig((currentDraft) => {
      let next = currentDraft;
      if (areCertSettingsEqual(prevCert, currentDraft)) {
        const savedSnap = extractCertSettingsSnapshot(config);
        next = { ...next, ...savedSnap };
      }
      for (const assetId of CERTIFICATE_ASSET_IDS) {
        const prevVal = getTemplateAssetValue(assetId, prevCert, prevMember);
        const curVal = getTemplateAssetValue(assetId, currentDraft, draftMemberTemplates);
        const nextVal = getTemplateAssetValue(assetId, config, memberCardTemplates);
        if (prevVal === curVal && prevVal !== nextVal) {
          if (assetId === 'templateBg') {
            next = { ...next, customBgDataUrl: nextVal, hasCustomBg: Boolean(nextVal) };
          } else if (assetId === 'templateBgBack') {
            next = { ...next, customBgBackDataUrl: nextVal };
          } else if (assetId === 'logo') {
            next = { ...next, logoDataUrl: nextVal };
          } else if (assetId === 'signature1') {
            next = { ...next, signature1DataUrl: nextVal };
          } else if (assetId === 'signature2') {
            next = { ...next, signature2DataUrl: nextVal };
          }
        }
      }
      return next;
    });

    setDraftMemberTemplates((currentDraft) => {
      let next = currentDraft;
      for (const assetId of MEMBER_CARD_ASSET_IDS) {
        const prevVal = getTemplateAssetValue(assetId, prevCert, prevMember);
        const curVal = getTemplateAssetValue(assetId, draftConfig, currentDraft);
        const nextVal = getTemplateAssetValue(assetId, config, memberCardTemplates);
        if (prevVal === curVal && prevVal !== nextVal) {
          if (assetId === 'memberCardFront') {
            next = { ...next, frontDataUrl: nextVal };
          } else if (assetId === 'memberCardBack') {
            next = { ...next, backDataUrl: nextVal };
          }
        }
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, memberCardTemplates]);

  const draftDiff = useMemo(
    () =>
      computeTemplateDraftDiff(config, draftConfig, memberCardTemplates, draftMemberTemplates),
    [config, draftConfig, memberCardTemplates, draftMemberTemplates]
  );

  // Warn before closing/reloading browser tab if unsaved template changes exist.
  useEffect(() => {
    const hasAnyUnsaved =
      draftDiff.hasUnsavedMemberTemplates || draftDiff.hasUnsavedCertificateTemplates;
    if (!hasAnyUnsaved) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [draftDiff.hasUnsavedMemberTemplates, draftDiff.hasUnsavedCertificateTemplates]);

  const isBusy = processingKey !== null || savingTarget !== null;

  const previewDims = useMemo(
    () => getCertificateDimensions(previewOrientation),
    [previewOrientation]
  );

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
    triggerDataDownload(
      draftMemberTemplates.frontDataUrl || FORKI_CARD_TEMPLATE_URL,
      'Template_Kartu_Anggota_Depan_FORKI_Jepara.png'
    );
  };

  const handleDownloadMemberBack = () => {
    const src =
      draftMemberTemplates.backDataUrl ||
      buildBlankTemplatePng(
        1600,
        1011,
        'TEMPLATE KARTU ANGGOTA — TAMPAK BELAKANG',
        'FORKI KABUPATEN JEPARA  •  Ukuran 1600 x 1011 px (Tata Tertib / Stempel / Tanda Tangan)',
        '#7D0606'
      );
    if (src) triggerDataDownload(src, 'Template_Kartu_Anggota_Belakang_FORKI_Jepara.png');
  };

  const handleDownloadCertFront = () => {
    if (draftConfig.theme === 'custom' && draftConfig.customBgDataUrl) {
      triggerDataDownload(
        draftConfig.customBgDataUrl,
        'Template_Sertifikat_Depan_FORKI_Jepara.png'
      );
      return;
    }
    const canvas = canvasRef.current;
    if (canvas) {
      triggerDataDownload(
        canvas.toDataURL('image/png'),
        'Template_Sertifikat_Depan_FORKI_Jepara.png'
      );
      return;
    }
    if (draftConfig.theme === 'ijazah') {
      triggerDataDownload(
        DEFAULT_CERTIFICATE_TEMPLATE_URL,
        'Template_Ijazah_SHINDOKA_FORKI_Jepara.jpg'
      );
    }
  };

  const handleDownloadCertBack = () => {
    const label =
      previewOrientation === 'portrait'
        ? 'FORKI KABUPATEN JEPARA  •  Ukuran A4 Potret 1754 x 2480 px (Daftar Nilai / Materi)'
        : 'FORKI KABUPATEN JEPARA  •  Ukuran A4 Lanskap 2480 x 1754 px (Daftar Nilai / Materi)';
    const src =
      draftConfig.customBgBackDataUrl ||
      buildBlankTemplatePng(
        previewDims.width,
        previewDims.height,
        'TEMPLATE SERTIFIKAT — TAMPAK BELAKANG',
        label,
        '#1E3A5F'
      );
    if (src) triggerDataDownload(src, 'Template_Sertifikat_Belakang_FORKI_Jepara.png');
  };

  const baseSample = previewParticipant || PLACEHOLDER_PREVIEW;
  const sample = useMemo(
    () => ({
      ...baseSample,
      name: previewName.trim() || baseSample.name || PLACEHOLDER_PREVIEW.name,
      ttl:
        previewTtl.trim() ||
        (previewParticipant ? baseSample.ttl || '' : PLACEHOLDER_PREVIEW.ttl),
      certificateNumber:
        previewCertNumber.trim() ||
        baseSample.certificateNumber ||
        PLACEHOLDER_PREVIEW.certificateNumber,
    }),
    [previewParticipant, baseSample, previewName, previewCertNumber, previewTtl]
  );

  useEffect(() => {
    if (templateTab !== 'certificate') return;
    let active = true;
    void resolveCertificateOrientation(draftConfig).then((o) => {
      if (active) setPreviewOrientation(o);
    });
    const canvas = canvasRef.current;
    if (canvas) {
      void renderCertificateToCanvas(canvas, draftConfig, sample).then((renderedOrientation) => {
        if (active) setPreviewOrientation(renderedOrientation);
      });
    }
    return () => {
      active = false;
    };
  }, [draftConfig, sample, templateTab]);

  useEffect(() => {
    if (templateTab !== 'certificate') return;
    const backCanvas = backCanvasRef.current;
    if (!backCanvas) return;
    void renderCertificateBackToCanvas(
      backCanvas,
      draftConfig.customBgBackDataUrl,
      previewOrientation
    );
  }, [draftConfig.customBgBackDataUrl, previewOrientation, templateTab]);

  const stageAssetValue = (assetId: TemplateAssetId, dataUrl: string | null) => {
    const next = applyAssetValueToDraft(
      assetId,
      dataUrl,
      draftConfig,
      draftMemberTemplates,
      DEFAULT_CERT_CONFIG.theme
    );
    setDraftConfig(next.certConfig);
    setDraftMemberTemplates(next.memberCardTemplates);
  };

  const processAndUploadFile = async (file: File, assetId: TemplateAssetId) => {
    setUploadError(null);
    setProcessingKey(assetId);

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

      stageAssetValue(assetId, dataUrl);

      if (isAdmin) {
        const scope: 'member' | 'certificate' =
          assetId === 'memberCardFront' || assetId === 'memberCardBack' ? 'member' : 'certificate';
        const label = ASSET_LABELS[assetId];
        const nextSettings =
          assetId === 'templateBg'
            ? buildConfigForTemplateBgSave(config, dataUrl, DEFAULT_CERT_CONFIG.theme)
            : undefined;
        setProcessingKey(null);
        setSavingTarget(assetId);
        await onSaveTemplateUpdates({
          assetChanges: [{ assetId, action: 'upsert', dataUrl }],
          nextSettings,
          successMessage: `Template baru (${label}) berhasil disimpan & menggantikan desain sebelumnya.`,
        });
        const savedTime = formatSavedTimeLabel(new Date());
        setLastSavedAt((prev) => ({ ...prev, [scope]: savedTime }));
      }
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : 'Gagal memproses atau menyimpan gambar. Klik tombol Simpan Pembaharuan untuk mencoba ulang.'
      );
    } finally {
      setProcessingKey(null);
      setSavingTarget(null);
    }
  };

  const handleStageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    assetId: TemplateAssetId
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await processAndUploadFile(file, assetId);
    } finally {
      e.target.value = '';
    }
  };

  const getDropZoneHandlers = (assetId: TemplateAssetId) => ({
    onDragEnter: (e: React.DragEvent<HTMLDivElement>) => {
      if (!isAdmin || isBusy) return;
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      e.stopPropagation();
      dragDepthRef.current[assetId] = (dragDepthRef.current[assetId] ?? 0) + 1;
      setDragOverAsset(assetId);
    },
    onDragOver: (e: React.DragEvent<HTMLDivElement>) => {
      if (!isAdmin || isBusy) return;
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'copy';
      if (dragOverAsset !== assetId) setDragOverAsset(assetId);
    },
    onDragLeave: (e: React.DragEvent<HTMLDivElement>) => {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      e.stopPropagation();
      const nextDepth = Math.max(0, (dragDepthRef.current[assetId] ?? 1) - 1);
      dragDepthRef.current[assetId] = nextDepth;
      if (nextDepth === 0 && dragOverAsset === assetId) {
        setDragOverAsset(null);
      }
    },
    onDrop: (e: React.DragEvent<HTMLDivElement>) => {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      e.stopPropagation();
      dragDepthRef.current[assetId] = 0;
      setDragOverAsset(null);
      if (!isAdmin || isBusy) return;
      const file = extractFirstFileFromDrop(e.dataTransfer);
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        setUploadError('Format file harus berupa gambar (JPG, PNG, atau WebP).');
        return;
      }
      void processAndUploadFile(file, assetId);
    },
  });

  const isImageBgForPreview = draftConfig.theme === 'ijazah' || Boolean(draftConfig.customBgDataUrl);
  const isCurrentIjazahSheet = shouldRenderIjazahLayout(
    draftConfig,
    previewOrientation,
    isImageBgForPreview
  );
  const isDrawFullText =
    (!isImageBgForPreview || draftConfig.showBuiltinTextOnCustom) && !isCurrentIjazahSheet;

  const draggableBoxes = useMemo(
    () =>
      getDraggableFieldBoxes(
        draftConfig,
        previewDims.width,
        previewDims.height,
        isCurrentIjazahSheet,
        isDrawFullText
      ),
    [draftConfig, previewDims.width, previewDims.height, isCurrentIjazahSheet, isDrawFullText]
  );

  const getCanvasPointerPct = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
    const yPct = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;
    return { xPct, yPct };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isAdmin || isBusy || e.button !== 0) return;
    const { xPct, yPct } = getCanvasPointerPct(e);
    const hit = detectDraggableElement(
      xPct,
      yPct,
      draftConfig,
      previewDims.width,
      previewDims.height,
      isCurrentIjazahSheet,
      isDrawFullText
    );
    if (!hit) return;
    e.preventDefault();
    const box = draggableBoxes.find((b) => b.id === hit);
    dragOffsetRef.current = box
      ? { dx: xPct - box.anchorX, dy: yPct - box.anchorY }
      : { dx: 0, dy: 0 };
    activeDragPointerIdRef.current = e.pointerId;
    setActiveDragElement(hit);
    setHoveredDragElement(hit);
    e.currentTarget.setPointerCapture(e.pointerId);
    const targetX = xPct - dragOffsetRef.current.dx;
    const targetY = yPct - dragOffsetRef.current.dy;
    setDraftConfig((prev) => ({
      ...prev,
      ...applyDragPosition(hit, targetX, targetY, prev),
    }));
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isAdmin || isBusy) return;
    const { xPct, yPct } = getCanvasPointerPct(e);
    if (activeDragElement && activeDragPointerIdRef.current === e.pointerId) {
      e.preventDefault();
      const targetX = xPct - dragOffsetRef.current.dx;
      const targetY = yPct - dragOffsetRef.current.dy;
      setDraftConfig((prev) => ({
        ...prev,
        ...applyDragPosition(activeDragElement, targetX, targetY, prev),
      }));
      return;
    }
    const hit = detectDraggableElement(
      xPct,
      yPct,
      draftConfig,
      previewDims.width,
      previewDims.height,
      isCurrentIjazahSheet,
      isDrawFullText
    );
    setHoveredDragElement(hit);
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeDragPointerIdRef.current === e.pointerId) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      activeDragPointerIdRef.current = null;
      dragOffsetRef.current = { dx: 0, dy: 0 };
      setActiveDragElement(null);
    }
  };

  const renderDragDropOverlay = (assetId: TemplateAssetId) =>
    dragOverAsset === assetId ? (
      <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[#1E3A5F]/80 px-4 text-center text-white backdrop-blur-[1px]">
        <CloudUpload className="h-8 w-8" aria-hidden="true" />
        <p className="text-xs font-semibold">Lepaskan gambar untuk mengganti {ASSET_LABELS[assetId]}</p>
      </div>
    ) : null;

  const handleStageRemoveAsset = (assetId: TemplateAssetId) => {
    setUploadError(null);
    stageAssetValue(assetId, null);
  };

  const handleRevertAsset = (assetId: TemplateAssetId) => {
    setUploadError(null);
    const reverted = revertSingleAssetDraft(
      assetId,
      config,
      draftConfig,
      memberCardTemplates,
      draftMemberTemplates
    );
    setDraftConfig(reverted.certConfig);
    setDraftMemberTemplates(reverted.memberCardTemplates);
  };

  const handleRevertScope = (scope: 'member' | 'certificate') => {
    setUploadError(null);
    if (scope === 'member') {
      setDraftMemberTemplates(memberCardTemplates);
    } else {
      setDraftConfig(config);
    }
  };

  const handleSaveSingleAsset = async (assetId: TemplateAssetId) => {
    if (!isAdmin) return;
    let changes = buildAssetChanges(
      [assetId],
      config,
      draftConfig,
      memberCardTemplates,
      draftMemberTemplates
    );
    const isTemplateBg = assetId === 'templateBg';
    const nextSettings = isTemplateBg
      ? buildConfigForTemplateBgSave(
          config,
          draftConfig.customBgDataUrl,
          DEFAULT_CERT_CONFIG.theme
        )
      : undefined;

    if (changes.length === 0) {
      const currentVal = getTemplateAssetValue(assetId, draftConfig, draftMemberTemplates);
      if (currentVal) {
        changes = [{ assetId, action: 'upsert', dataUrl: currentVal }];
      }
    }

    const scope: 'member' | 'certificate' =
      assetId === 'memberCardFront' || assetId === 'memberCardBack' ? 'member' : 'certificate';
    const label = ASSET_LABELS[assetId];
    const isDelete = changes[0]?.action === 'delete';
    const successMessage = isDelete
      ? `Pembaruan ${label} (kembali ke bawaan/dihapus) berhasil disimpan ke cloud.`
      : `Pembaharuan ${label} berhasil disimpan & disinkronkan ke cloud.`;

    setUploadError(null);
    setSavingTarget(assetId);
    try {
      await onSaveTemplateUpdates({
        assetChanges: changes,
        nextSettings,
        successMessage,
      });
      const savedTime = formatSavedTimeLabel(new Date());
      setLastSavedAt((prev) => ({ ...prev, [scope]: savedTime }));
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : `Gagal menyimpan pembaruan ${label}.`
      );
    } finally {
      setSavingTarget(null);
    }
  };

  const handleSaveMemberAll = async () => {
    if (!isAdmin) return;
    let changes = buildAssetChanges(
      MEMBER_CARD_ASSET_IDS,
      config,
      draftConfig,
      memberCardTemplates,
      draftMemberTemplates
    );
    if (changes.length === 0) {
      for (const assetId of MEMBER_CARD_ASSET_IDS) {
        const val = getTemplateAssetValue(assetId, draftConfig, draftMemberTemplates);
        if (val) changes.push({ assetId, action: 'upsert', dataUrl: val });
      }
    }

    const successMessage =
      changes.length === 2
        ? 'Pembaharuan desain depan & belakang kartu anggota berhasil disimpan ke cloud.'
        : changes.length === 1
          ? `Pembaharuan ${ASSET_LABELS[changes[0].assetId]} berhasil disimpan ke cloud.`
          : 'Desain kartu anggota sudah tersimpan & sinkron di cloud.';

    setUploadError(null);
    setSavingTarget('member-all');
    try {
      if (changes.length > 0) {
        await onSaveTemplateUpdates({
          assetChanges: changes,
          successMessage,
        });
      }
      const savedTime = formatSavedTimeLabel(new Date());
      setLastSavedAt((prev) => ({ ...prev, member: savedTime }));
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Gagal menyimpan pembaruan desain kartu anggota.'
      );
    } finally {
      setSavingTarget(null);
    }
  };

  const handleSaveCertificateAll = async () => {
    if (!isAdmin) return;
    const changes = buildAssetChanges(
      CERTIFICATE_ASSET_IDS,
      config,
      draftConfig,
      memberCardTemplates,
      draftMemberTemplates
    );
    const shouldSaveSettings = draftDiff.hasUnsavedCertSettings || changes.length === 0;
    const successMessage =
      changes.length > 0 && draftDiff.hasUnsavedCertSettings
        ? 'Pembaharuan desain & pengaturan sertifikat berhasil disimpan ke cloud.'
        : changes.length > 0
          ? 'Pembaharuan gambar template sertifikat berhasil disimpan ke cloud.'
          : 'Pengaturan & template sertifikat berhasil disimpan & disinkronkan ke cloud.';

    setUploadError(null);
    setSavingTarget('certificate-all');
    try {
      await onSaveTemplateUpdates({
        assetChanges: changes,
        nextSettings: shouldSaveSettings ? draftConfig : undefined,
        successMessage,
      });
      const savedTime = formatSavedTimeLabel(new Date());
      setLastSavedAt((prev) => ({ ...prev, certificate: savedTime }));
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Gagal menyimpan pembaruan template sertifikat.'
      );
    } finally {
      setSavingTarget(null);
    }
  };

  const memberDirtyFront = draftDiff.dirtyAssets.memberCardFront;
  const memberDirtyBack = draftDiff.dirtyAssets.memberCardBack;
  const certDirtyFront = draftDiff.dirtyAssets.templateBg;
  const certDirtyBack = draftDiff.dirtyAssets.templateBgBack;
  const certDirtyLogo = draftDiff.dirtyAssets.logo;
  const certDirtySig1 = draftDiff.dirtyAssets.signature1;
  const certDirtySig2 = draftDiff.dirtyAssets.signature2;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {templateTab === 'member' ? 'Template Kartu Anggota' : 'Template Sertifikat'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {templateTab === 'member'
              ? 'Unggah gambar baru tampak depan atau belakang untuk mengganti desain kartu anggota. Gunakan tombol Simpan Pembaharuan kapan saja untuk menyimpan ulang ke cloud.'
              : 'Unggah gambar baru tampak depan atau belakang untuk mengganti desain sertifikat. Gunakan tombol Simpan Pembaharuan untuk menyimpan/menyinkronkan desain & posisi teks ke cloud.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {templateTab === 'member' ? (
            <>
              {isAdmin && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleSaveMemberAll()}
                    disabled={isBusy}
                    className={`inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      draftDiff.hasUnsavedMemberTemplates
                        ? 'bg-[#7D0606] text-white hover:bg-[#5C0404]'
                        : 'border border-[#7D0606]/40 bg-white text-[#7D0606] hover:bg-[#7D0606]/5'
                    } ${isBusy ? 'cursor-not-allowed opacity-60' : ''}`}
                  >
                    {savingTarget === 'member-all' ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <CloudUpload className="h-4 w-4" aria-hidden="true" />
                    )}
                    {savingTarget === 'member-all'
                      ? 'Menyimpan...'
                      : draftDiff.hasUnsavedMemberTemplates
                        ? `Simpan Pembaharuan (${draftDiff.memberPendingCount})`
                        : 'Simpan Pembaharuan'}
                  </button>
                  {draftDiff.hasUnsavedMemberTemplates && (
                    <button
                      type="button"
                      onClick={() => handleRevertScope('member')}
                      disabled={isBusy}
                      className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <Undo2 className="h-4 w-4" aria-hidden="true" />
                      Batal
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={handleDownloadMemberFront}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4 text-[#7D0606]" aria-hidden="true" />
                Unduh Depan
              </button>
              <button
                type="button"
                onClick={handleDownloadMemberBack}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4 text-[#1E3A5F]" aria-hidden="true" />
                Unduh Belakang
              </button>
            </>
          ) : (
            <>
              {isAdmin && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleSaveCertificateAll()}
                    disabled={isBusy}
                    className={`inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      draftDiff.hasUnsavedCertificateTemplates
                        ? 'bg-[#1E3A5F] text-white hover:bg-[#162C49] active:bg-[#0E1F36]'
                        : 'border border-[#1E3A5F]/40 bg-white text-[#1E3A5F] hover:bg-[#1E3A5F]/5'
                    } ${isBusy ? 'cursor-not-allowed opacity-60' : ''}`}
                  >
                    {savingTarget === 'certificate-all' ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <CloudUpload className="h-4 w-4" aria-hidden="true" />
                    )}
                    {savingTarget === 'certificate-all'
                      ? 'Menyimpan...'
                      : draftDiff.hasUnsavedCertificateTemplates
                        ? `Simpan Pembaharuan (${draftDiff.certificatePendingCount})`
                        : 'Simpan Pembaharuan'}
                  </button>
                  {draftDiff.hasUnsavedCertificateTemplates && (
                    <button
                      type="button"
                      onClick={() => handleRevertScope('certificate')}
                      disabled={isBusy}
                      className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <Undo2 className="h-4 w-4" aria-hidden="true" />
                      Batal
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={handleDownloadCertFront}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 transition-colors hover:border-[#7D0606] hover:bg-[#7D0606]/10 hover:text-[#7D0606] whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Unduh Depan
              </button>
              <button
                type="button"
                onClick={handleDownloadCertBack}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 transition-colors hover:border-[#1E3A5F] hover:bg-[#1E3A5F]/10 hover:text-[#1E3A5F] whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Unduh Belakang
              </button>
              <button
                type="button"
                onClick={() =>
                  setDraftConfig((prev) => ({
                    ...DEFAULT_CERT_CONFIG,
                    customBgDataUrl: prev.customBgDataUrl,
                    customBgBackDataUrl: prev.customBgBackDataUrl,
                    logoDataUrl: prev.logoDataUrl,
                    signature1DataUrl: prev.signature1DataUrl,
                    signature2DataUrl: prev.signature2DataUrl,
                    hasCustomBg: prev.hasCustomBg,
                  }))
                }
                disabled={isBusy}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:border-[#7D0606] hover:bg-red-50 hover:text-[#7D0606] whitespace-nowrap shrink-0"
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
        <div className="space-y-5">
          {isLoadingTemplates && (
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-medium text-slate-600">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#7D0606]" aria-hidden="true" />
              <span>Memuat template tersimpan dari cloud…</span>
            </div>
          )}

          {uploadError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
              <span>{uploadError}</span>
            </div>
          )}

          {draftDiff.hasUnsavedMemberTemplates ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900"
            >
              <span>
                Ada {draftDiff.memberPendingCount} pembaruan desain kartu anggota yang belum disimpan ke cloud. Periksa pratinjau lalu klik{' '}
                <strong>Simpan Pembaharuan</strong>.
              </span>
            </div>
          ) : lastSavedAt.member ? (
            <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Tersimpan ke cloud pukul <span className="font-mono tabular-nums">{lastSavedAt.member}</span>.
              </span>
            </p>
          ) : null}

          {/* Front & Back Member Card Template Uploaders */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Member Card FRONT */}
            <section
              className={`flex flex-col justify-between gap-4 rounded-xl border bg-white p-5 transition-colors ${
                memberDirtyFront ? 'border-amber-300' : 'border-slate-200'
              }`}
            >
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
                  <div className="flex flex-wrap items-center gap-1.5">
                    {memberDirtyFront && (
                      <span className="rounded-md bg-amber-100 px-2 py-1 text-[11px] font-semibold text-amber-900">
                        {memberDirtyFront === 'delete' ? 'Reset belum disimpan' : 'Belum disimpan'}
                      </span>
                    )}
                    <span
                      className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                        draftMemberTemplates.frontDataUrl
                          ? 'bg-sky-50 text-sky-700'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {draftMemberTemplates.frontDataUrl ? 'Kustom' : 'Bawaan'}
                    </span>
                  </div>
                </div>
                <div
                  {...getDropZoneHandlers('memberCardFront')}
                  className={`relative overflow-hidden rounded-xl border bg-slate-100 shadow-sm transition-colors ${
                    dragOverAsset === 'memberCardFront'
                      ? 'border-2 border-dashed border-[#7D0606] ring-2 ring-[#7D0606]/20'
                      : 'border-slate-300'
                  }`}
                  style={{ aspectRatio: '1600 / 1011' }}
                >
                  {renderDragDropOverlay('memberCardFront')}
                  <img
                    src={draftMemberTemplates.frontDataUrl || FORKI_CARD_TEMPLATE_URL}
                    alt="Desain Tampak Depan Kartu Anggota FORKI"
                    draggable={false}
                    className="block h-full w-full bg-white object-contain"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {isAdmin && (
                  <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#7D0606] px-3.5 text-xs font-semibold text-white hover:bg-[#5C0404] whitespace-nowrap">
                    {processingKey === 'memberCardFront' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {draftMemberTemplates.frontDataUrl
                      ? 'Ganti Tampak Depan'
                      : 'Upload Tampak Depan'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handleStageUpload(e, 'memberCardFront')}
                      disabled={isBusy}
                      className="sr-only"
                    />
                  </label>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setDriveTargetAsset('memberCardFront')}
                    disabled={isBusy}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-[#1E3A5F] hover:bg-[#1E3A5F]/10 hover:text-[#1E3A5F] disabled:opacity-60 whitespace-nowrap"
                  >
                    <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    Ambil dari Drive
                  </button>
                )}
                {isAdmin && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleSaveSingleAsset('memberCardFront')}
                      disabled={isBusy}
                      className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        memberDirtyFront
                          ? 'bg-[#1E3A5F] text-white hover:bg-[#162C49]'
                          : 'border border-[#1E3A5F]/40 bg-white text-[#1E3A5F] hover:bg-[#1E3A5F]/5'
                      } ${isBusy ? 'cursor-not-allowed opacity-60' : ''}`}
                    >
                      {savingTarget === 'memberCardFront' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {savingTarget === 'memberCardFront' ? 'Menyimpan...' : 'Simpan Pembaharuan'}
                    </button>
                    {memberDirtyFront && (
                      <button
                        type="button"
                        onClick={() => handleRevertAsset('memberCardFront')}
                        disabled={isBusy}
                        className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Batal
                      </button>
                    )}
                  </>
                )}
                <a
                  href={draftMemberTemplates.frontDataUrl || FORKI_CARD_TEMPLATE_URL}
                  download="Template_Kartu_Anggota_Depan_FORKI.jpg"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Unduh
                </a>
                {draftMemberTemplates.frontDataUrl && isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleStageRemoveAsset('memberCardFront')}
                    disabled={isBusy}
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Pakai Bawaan
                  </button>
                )}
              </div>
            </section>

            {/* Member Card BACK */}
            <section
              className={`flex flex-col justify-between gap-4 rounded-xl border bg-white p-5 transition-colors ${
                memberDirtyBack ? 'border-amber-300' : 'border-slate-200'
              }`}
            >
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
                  <div className="flex flex-wrap items-center gap-1.5">
                    {memberDirtyBack && (
                      <span className="rounded-md bg-amber-100 px-2 py-1 text-[11px] font-semibold text-amber-900">
                        {memberDirtyBack === 'delete' ? 'Hapus belum disimpan' : 'Belum disimpan'}
                      </span>
                    )}
                    <span
                      className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                        draftMemberTemplates.backDataUrl
                          ? 'bg-sky-50 text-sky-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {draftMemberTemplates.backDataUrl ? 'Aktif' : 'Belum diunggah'}
                    </span>
                  </div>
                </div>
                <div
                  {...getDropZoneHandlers('memberCardBack')}
                  className={`relative flex items-center justify-center overflow-hidden rounded-xl border border-dashed bg-slate-50 transition-colors ${
                    dragOverAsset === 'memberCardBack'
                      ? 'border-2 border-[#1E3A5F] ring-2 ring-[#1E3A5F]/20'
                      : 'border-slate-300'
                  }`}
                  style={{ aspectRatio: '1600 / 1011' }}
                >
                  {renderDragDropOverlay('memberCardBack')}
                  {draftMemberTemplates.backDataUrl ? (
                    <img
                      src={draftMemberTemplates.backDataUrl}
                      alt="Desain Tampak Belakang Kartu Anggota FORKI"
                      draggable={false}
                      className="block h-full w-full bg-white object-contain"
                    />
                  ) : (
                    <div className="px-6 text-center text-slate-500">
                      <IdCard className="mx-auto h-9 w-9 text-slate-300" aria-hidden="true" />
                      <p className="mt-2 text-xs font-semibold text-slate-600">
                        Belum ada desain tampak belakang
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Unggah gambar tampak belakang agar peserta bisa melihat &amp; mengunduh kedua sisi kartu.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {isAdmin && (
                  <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#1E3A5F] px-3.5 text-xs font-semibold text-white hover:bg-[#162C49] whitespace-nowrap">
                    {processingKey === 'memberCardBack' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {draftMemberTemplates.backDataUrl
                      ? 'Ganti Tampak Belakang'
                      : 'Upload Tampak Belakang'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handleStageUpload(e, 'memberCardBack')}
                      disabled={isBusy}
                      className="sr-only"
                    />
                  </label>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setDriveTargetAsset('memberCardBack')}
                    disabled={isBusy}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-[#1E3A5F] hover:bg-[#1E3A5F]/10 hover:text-[#1E3A5F] disabled:opacity-60 whitespace-nowrap"
                  >
                    <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    Ambil dari Drive
                  </button>
                )}
                {isAdmin && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleSaveSingleAsset('memberCardBack')}
                      disabled={isBusy}
                      className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        memberDirtyBack
                          ? 'bg-[#7D0606] text-white hover:bg-[#5C0404]'
                          : 'border border-[#7D0606]/40 bg-white text-[#7D0606] hover:bg-[#7D0606]/5'
                      } ${isBusy ? 'cursor-not-allowed opacity-60' : ''}`}
                    >
                      {savingTarget === 'memberCardBack' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {savingTarget === 'memberCardBack' ? 'Menyimpan...' : 'Simpan Pembaharuan'}
                    </button>
                    {memberDirtyBack && (
                      <button
                        type="button"
                        onClick={() => handleRevertAsset('memberCardBack')}
                        disabled={isBusy}
                        className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Batal
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  onClick={handleDownloadMemberBack}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Unduh
                </button>
                {draftMemberTemplates.backDataUrl && isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleStageRemoveAsset('memberCardBack')}
                    disabled={isBusy}
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap"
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
                  Ingin input manual data atlet, unggah foto, atau pratinjau kartu depan &amp; belakang?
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
          {isLoadingTemplates && (
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-medium text-slate-600">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1E3A5F]" aria-hidden="true" />
              <span>Memuat template tersimpan dari cloud…</span>
            </div>
          )}

          {uploadError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
              <span>{uploadError}</span>
            </div>
          )}

          {draftDiff.hasUnsavedCertificateTemplates ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900"
            >
              <span>
                Ada {draftDiff.certificatePendingCount} pembaruan template sertifikat yang belum disimpan ke cloud. Periksa pratinjau lalu klik{' '}
                <strong>Simpan Pembaharuan</strong>.
              </span>
            </div>
          ) : lastSavedAt.certificate ? (
            <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Tersimpan ke cloud pukul <span className="font-mono tabular-nums">{lastSavedAt.certificate}</span>.
              </span>
            </p>
          ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="space-y-5 xl:col-span-5">
          {/* Theme & custom image upload */}
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">Desain Sertifikat</h2>
            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {BUILTIN_THEMES.map((t) => {
                const active = draftConfig.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      if (t.id === 'ijazah') {
                        setDraftConfig((prev) => ({
                          ...prev,
                          theme: 'ijazah',
                          qrX: DEFAULT_IJAZAH_QR_X,
                          qrY: DEFAULT_IJAZAH_QR_Y,
                          qrSize: DEFAULT_IJAZAH_QR_SIZE,
                        }));
                      } else if (t.id === 'klasik' || t.id === 'modern' || t.id === 'akademik') {
                        setDraftConfig((prev) => {
                          const wasIjazah = prev.theme === 'ijazah';
                          return {
                            ...prev,
                            theme: t.id,
                            qrX: wasIjazah ? DEFAULT_LANDSCAPE_QR_X : prev.qrX,
                            qrY: wasIjazah ? DEFAULT_LANDSCAPE_QR_Y : prev.qrY,
                            qrSize: wasIjazah ? DEFAULT_LANDSCAPE_QR_SIZE : prev.qrSize,
                          };
                        });
                      } else {
                        setDraftConfig((prev) => ({ ...prev, theme: t.id }));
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

            {draftConfig.theme === 'ijazah' && (
              <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
                <p className="text-[11px] leading-relaxed text-slate-600">
                  Template resmi <strong>A4 Potret</strong>: nomor ijazah, nama, pengcab,
                  tanggal ujian, sabuk/kyu, dan TTL otomatis terisi sesuai data peserta dengan
                  barcode verifikasi bersih di tengah antara tanda tangan kiri dan kanan.
                </p>
              </div>
            )}

            {draftConfig.theme === 'custom' && (
              <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#1E3A5F] px-4 text-xs font-semibold text-white hover:bg-[#162C49] whitespace-nowrap">
                    {processingKey === 'templateBg' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {draftConfig.customBgDataUrl
                      ? 'Ganti Gambar Template'
                      : 'Unggah Template JPG/PNG'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handleStageUpload(e, 'templateBg')}
                      disabled={isBusy}
                      className="sr-only"
                    />
                  </label>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setDriveTargetAsset('templateBg')}
                      disabled={isBusy}
                      className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:border-[#1E3A5F] hover:bg-[#1E3A5F]/10 hover:text-[#1E3A5F] disabled:opacity-60 whitespace-nowrap"
                    >
                      <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      Ambil dari Drive
                    </button>
                  )}
                  {draftConfig.customBgDataUrl && isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleStageRemoveAsset('templateBg')}
                      disabled={isBusy}
                      className="inline-flex h-10 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Hapus
                    </button>
                  )}
                </div>
                <p className="text-[11px] leading-relaxed text-slate-500">
                  Mendukung ukuran A4 Potret maupun A4 Lanskap secara otomatis. Gambar baru yang
                  diunggah langsung menggantikan desain lama dan tersimpan ke cloud untuk semua
                  perangkat.
                </p>

                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={draftConfig.showBuiltinTextOnCustom}
                    onChange={(e) =>
                      setDraftConfig((prev) => ({
                        ...prev,
                        showBuiltinTextOnCustom: e.target.checked,
                      }))
                    }
                    className="h-3.5 w-3.5 accent-[#1E3A5F]"
                  />
                  Tambahkan judul acara &amp; tanda tangan bawaan di atas gambar
                </label>
              </div>
            )}
          </section>

          {/* Dynamic participant name & certificate number preview inputs */}
          <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Nama Peserta &amp; Nomor Sertifikat
                </h2>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                  Otomatis terisi dari menu <span className="font-semibold text-slate-700">Data Sertifikat</span> saat dicetak/diunduh. Isi di bawah untuk menguji tampilan di pratinjau.
                </p>
              </div>
              {(previewName || previewCertNumber || previewTtl) && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewName('');
                    setPreviewCertNumber('');
                    setPreviewTtl('');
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
                  Contoh Nama Peserta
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
                  Contoh Nomor Sertifikat
                </label>
                <input
                  type="text"
                  value={previewCertNumber}
                  onChange={(e) => setPreviewCertNumber(e.target.value)}
                  placeholder={baseSample.certificateNumber || PLACEHOLDER_PREVIEW.certificateNumber}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">
                  Contoh Tempat / Tanggal Lahir
                </label>
                <input
                  type="text"
                  value={previewTtl}
                  onChange={(e) => setPreviewTtl(e.target.value)}
                  placeholder={
                    previewParticipant
                      ? baseSample.ttl || 'Kosong (isi untuk menguji tampilan TTL)'
                      : PLACEHOLDER_PREVIEW.ttl
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* Calibration sliders */}
          <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">Atur Posisi Teks &amp; QR</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="flex justify-between text-[11px] font-medium text-slate-600">
                  <span>Posisi Nomor (Y)</span>
                  <span className="font-mono tabular-nums">
                    {draftConfig.certificateNumberY ?? DEFAULT_CERT_CONFIG.certificateNumberY ?? 25}%
                  </span>
                </label>
                <input
                  type="range"
                  min={5}
                  max={85}
                  value={
                    draftConfig.certificateNumberY ?? DEFAULT_CERT_CONFIG.certificateNumberY ?? 25
                  }
                  onChange={(e) =>
                    setDraftConfig((prev) => ({
                      ...prev,
                      ...applySliderYToField(prev, 'certificateNumber', Number(e.target.value)),
                    }))
                  }
                  className="mt-1 w-full accent-[#1E3A5F]"
                />
              </div>
              <div>
                <label className="flex justify-between text-[11px] font-medium text-slate-600">
                  <span>Ukuran Nomor</span>
                  <span className="font-mono tabular-nums">
                    {draftConfig.certificateNumberFontSize ??
                      DEFAULT_CERT_CONFIG.certificateNumberFontSize ??
                      32}
                    px
                  </span>
                </label>
                <input
                  type="range"
                  min={18}
                  max={64}
                  value={
                    draftConfig.certificateNumberFontSize ??
                    DEFAULT_CERT_CONFIG.certificateNumberFontSize ??
                    32
                  }
                  onChange={(e) =>
                    setDraftConfig((prev) => ({
                      ...prev,
                      certificateNumberFontSize: Number(e.target.value),
                    }))
                  }
                  className="mt-1 w-full accent-[#1E3A5F]"
                />
              </div>
              <div>
                <label className="flex justify-between text-[11px] font-medium text-slate-600">
                  <span>Posisi Nama (Y)</span>
                  <span className="font-mono tabular-nums">{draftConfig.nameY}%</span>
                </label>
                <input
                  type="range"
                  min={15}
                  max={80}
                  value={draftConfig.nameY}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({
                      ...prev,
                      ...applySliderYToField(prev, 'name', Number(e.target.value)),
                    }))
                  }
                  className="mt-1 w-full accent-[#1E3A5F]"
                />
              </div>
              <div>
                <label className="flex justify-between text-[11px] font-medium text-slate-600">
                  <span>Ukuran Nama</span>
                  <span className="font-mono tabular-nums">{draftConfig.nameFontSize}px</span>
                </label>
                <input
                  type="range"
                  min={48}
                  max={160}
                  value={draftConfig.nameFontSize}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({ ...prev, nameFontSize: Number(e.target.value) }))
                  }
                  className="mt-1 w-full accent-[#1E3A5F]"
                />
              </div>
              <div>
                <label className="flex justify-between text-[11px] font-medium text-slate-600">
                  <span>Posisi Instansi</span>
                  <span className="font-mono tabular-nums">{draftConfig.institutionY}%</span>
                </label>
                <input
                  type="range"
                  min={22}
                  max={88}
                  value={draftConfig.institutionY}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({
                      ...prev,
                      ...applySliderYToField(prev, 'institution', Number(e.target.value)),
                    }))
                  }
                  className="mt-1 w-full accent-[#1E3A5F]"
                />
              </div>
              <div>
                <label className="flex justify-between text-[11px] font-medium text-slate-600">
                  <span>Posisi Predikat</span>
                  <span className="font-mono tabular-nums">{draftConfig.detailY}%</span>
                </label>
                <input
                  type="range"
                  min={28}
                  max={92}
                  value={draftConfig.detailY}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({
                      ...prev,
                      ...applySliderYToField(prev, 'award', Number(e.target.value)),
                    }))
                  }
                  className="mt-1 w-full accent-[#1E3A5F]"
                />
              </div>
              <div>
                <label className="flex justify-between text-[11px] font-medium text-slate-600">
                  <span>Posisi QR (X)</span>
                  <span className="font-mono tabular-nums">{draftConfig.qrX}%</span>
                </label>
                <input
                  type="range"
                  min={4}
                  max={96}
                  value={draftConfig.qrX}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({ ...prev, qrX: Number(e.target.value) }))
                  }
                  className="mt-1 w-full accent-[#1E3A5F]"
                />
              </div>
              <div>
                <label className="flex justify-between text-[11px] font-medium text-slate-600">
                  <span>Posisi QR (Y)</span>
                  <span className="font-mono tabular-nums">{draftConfig.qrY}%</span>
                </label>
                <input
                  type="range"
                  min={6}
                  max={92}
                  value={draftConfig.qrY}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({ ...prev, qrY: Number(e.target.value) }))
                  }
                  className="mt-1 w-full accent-[#1E3A5F]"
                />
              </div>
              <div>
                <label className="flex justify-between text-[11px] font-medium text-slate-600">
                  <span>Ukuran QR</span>
                  <span className="font-mono tabular-nums">{draftConfig.qrSize}px</span>
                </label>
                <input
                  type="range"
                  min={80}
                  max={300}
                  value={draftConfig.qrSize}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({ ...prev, qrSize: Number(e.target.value) }))
                  }
                  className="mt-1 w-full accent-[#1E3A5F]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600">
                  Warna Teks Nama
                </label>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="color"
                    value={draftConfig.nameColor}
                    onChange={(e) =>
                      setDraftConfig((prev) => ({ ...prev, nameColor: e.target.value }))
                    }
                    className="h-8 w-10 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                  />
                  <span className="font-mono text-xs text-slate-600">{draftConfig.nameColor}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs text-slate-700">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={draftConfig.showQrCode}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({ ...prev, showQrCode: e.target.checked }))
                  }
                  className="h-3.5 w-3.5 accent-[#1E3A5F]"
                />
                Tampilkan QR
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={draftConfig.showCertificateNumber}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({
                      ...prev,
                      showCertificateNumber: e.target.checked,
                    }))
                  }
                  className="h-3.5 w-3.5 accent-[#1E3A5F]"
                />
                Nomor sertifikat
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={draftConfig.showInstitution}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({ ...prev, showInstitution: e.target.checked }))
                  }
                  className="h-3.5 w-3.5 accent-[#1E3A5F]"
                />
                Asal instansi
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={draftConfig.showAward}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({ ...prev, showAward: e.target.checked }))
                  }
                  className="h-3.5 w-3.5 accent-[#1E3A5F]"
                />
                Predikat / juara
              </label>
            </div>
          </section>

          {/* Optional text fields when using built-in themes */}
          {(draftConfig.theme !== 'custom' || draftConfig.showBuiltinTextOnCustom) && (
            <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">Teks &amp; Tanda Tangan</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">Nama Acara</label>
                  <input
                    type="text"
                    value={draftConfig.eventName}
                    onChange={(e) =>
                      setDraftConfig((prev) => ({ ...prev, eventName: e.target.value }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Penyelenggara</label>
                  <input
                    type="text"
                    value={draftConfig.organizer}
                    onChange={(e) =>
                      setDraftConfig((prev) => ({ ...prev, organizer: e.target.value }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Judul</label>
                  <input
                    type="text"
                    value={draftConfig.heading}
                    onChange={(e) =>
                      setDraftConfig((prev) => ({ ...prev, heading: e.target.value }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Subjudul</label>
                  <input
                    type="text"
                    value={draftConfig.subtitle}
                    onChange={(e) =>
                      setDraftConfig((prev) => ({ ...prev, subtitle: e.target.value }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Kota &amp; Tanggal</label>
                  <input
                    type="text"
                    value={draftConfig.cityAndDate}
                    onChange={(e) =>
                      setDraftConfig((prev) => ({ ...prev, cityAndDate: e.target.value }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Penandatangan 1</label>
                  <input
                    type="text"
                    value={draftConfig.signatory1Name}
                    onChange={(e) =>
                      setDraftConfig((prev) => ({ ...prev, signatory1Name: e.target.value }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Jabatan 1</label>
                  <input
                    type="text"
                    value={draftConfig.signatory1Title}
                    onChange={(e) =>
                      setDraftConfig((prev) => ({ ...prev, signatory1Title: e.target.value }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                {(
                  [
                    { id: 'logo' as const, label: 'Logo', value: draftConfig.logoDataUrl, dirty: certDirtyLogo },
                    { id: 'signature1' as const, label: 'TTD 1', value: draftConfig.signature1DataUrl, dirty: certDirtySig1 },
                    { id: 'signature2' as const, label: 'TTD 2', value: draftConfig.signature2DataUrl, dirty: certDirtySig2 },
                  ]
                ).map((item) => (
                  <div key={item.id} className="inline-flex items-center gap-1">
                    <label
                      className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap ${
                        item.dirty
                          ? 'border-amber-300 bg-amber-50 text-amber-900'
                          : item.value
                            ? 'border-sky-200 bg-sky-50 text-sky-800'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {processingKey === item.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {item.label}
                      {item.dirty ? ' *' : ''}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => void handleStageUpload(e, item.id)}
                        disabled={isBusy}
                        className="sr-only"
                      />
                    </label>
                    {item.value && isAdmin && (
                      <button
                        type="button"
                        onClick={() => handleStageRemoveAsset(item.id)}
                        disabled={isBusy}
                        aria-label={`Hapus ${item.label}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-red-50 hover:text-red-700"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="space-y-6 xl:col-span-7">
          {/* Certificate FRONT preview card */}
          <section
            className={`flex flex-col justify-between gap-4 rounded-xl border bg-white p-5 transition-colors ${
              certDirtyFront ? 'border-amber-300' : 'border-slate-200'
            }`}
          >
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Desain Sertifikat — Tampak Depan
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Pratinjau: {sample.name}
                    {draftConfig.showCertificateNumber
                      ? ` · No: ${sample.certificateNumber || sample.barcode}`
                      : ''}
                    {sample.ttl
                      ? ` · TTL: ${sample.ttl}`
                      : previewParticipant
                        ? ' · TTL belum terisi'
                        : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {certDirtyFront && (
                    <span className="rounded-md bg-amber-100 px-2 py-1 text-[11px] font-semibold text-amber-900">
                      {certDirtyFront === 'delete' ? 'Reset belum disimpan' : 'Belum disimpan'}
                    </span>
                  )}
                  <span
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                      draftConfig.theme === 'custom' && draftConfig.customBgDataUrl
                        ? 'bg-sky-50 text-sky-700'
                        : 'bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    {draftConfig.theme === 'custom' && draftConfig.customBgDataUrl
                      ? 'Kustom'
                      : 'Bawaan'}
                  </span>
                </div>
              </div>

              <div
                {...getDropZoneHandlers('templateBg')}
                className={`relative overflow-hidden rounded-lg border bg-slate-100 shadow-sm transition-colors ${
                  dragOverAsset === 'templateBg'
                    ? 'border-2 border-dashed border-[#7D0606] ring-2 ring-[#7D0606]/20'
                    : 'border-slate-200'
                } ${previewOrientation === 'portrait' ? 'mx-auto max-w-[520px]' : ''}`}
              >
                {renderDragDropOverlay('templateBg')}
                {isAdmin && (isCanvasHovered || activeDragElement) && (
                  <div className="pointer-events-none absolute inset-0 z-[5]">
                    {draggableBoxes.map((box) => {
                      const isActive = activeDragElement === box.id;
                      const isHovered = !activeDragElement && hoveredDragElement === box.id;
                      return (
                        <div
                          key={box.id}
                          style={{
                            left: `${box.left}%`,
                            top: `${box.top}%`,
                            width: `${box.width}%`,
                            height: `${box.height}%`,
                          }}
                          className={`absolute rounded-sm transition-colors ${
                            isActive
                              ? 'border-2 border-[#1E3A5F] bg-[#1E3A5F]/15 shadow-sm'
                              : isHovered
                                ? 'border-2 border-dashed border-[#1E3A5F] bg-[#1E3A5F]/10'
                                : 'border border-dashed border-[#1E3A5F]/35 bg-white/5'
                          }`}
                        >
                          {(isHovered || isActive) && (
                            <span className="absolute -top-5 left-0 whitespace-nowrap rounded bg-[#1E3A5F] px-1.5 py-0.5 text-[10px] font-semibold text-white shadow-sm">
                              {box.label}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                {activeDragElement && (
                  <div className="pointer-events-none absolute top-2 left-1/2 z-10 -translate-x-1/2 rounded-md bg-slate-900/90 px-2.5 py-1 font-mono text-[11px] font-semibold text-white shadow">
                    {(() => {
                      const activeBox = draggableBoxes.find((b) => b.id === activeDragElement);
                      if (activeDragElement === 'qr') {
                        return `${DRAGGABLE_ELEMENT_LABELS.qr} · X ${draftConfig.qrX}% · Y ${draftConfig.qrY}%`;
                      }
                      return `${DRAGGABLE_ELEMENT_LABELS[activeDragElement]} · X ${activeBox?.anchorX ?? 50}% · Y ${activeBox?.anchorY ?? 50}%`;
                    })()}
                  </div>
                )}
                <canvas
                  ref={canvasRef}
                  width={previewDims.width}
                  height={previewDims.height}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerCancel={handleCanvasPointerUp}
                  onPointerEnter={() => {
                    if (isAdmin) setIsCanvasHovered(true);
                  }}
                  onPointerLeave={() => {
                    setIsCanvasHovered(false);
                    if (!activeDragElement) setHoveredDragElement(null);
                  }}
                  className={`block h-auto w-full select-none ${
                    activeDragElement
                      ? 'cursor-grabbing touch-none'
                      : hoveredDragElement && isAdmin
                        ? 'cursor-grab'
                        : ''
                  }`}
                  aria-label="Pratinjau template sertifikat tampak depan"
                />
              </div>
              {isAdmin && (
                <p
                  className={`mt-2 text-[11px] text-slate-500 ${
                    previewOrientation === 'portrait' ? 'text-center' : ''
                  }`}
                >
                  Arahkan kursor lalu seret langsung <strong>semua isian data sertifikat</strong>{' '}
                  (Nomor, Nama, TTL, Pengcab/Instansi, Tanggal/Kota Ujian, Sabuk/Predikat,
                  Dikeluarkan di) maupun <strong>QR Code</strong> ke posisi mana saja. Seret &amp;
                  lepas file gambar ke area pratinjau untuk mengganti template.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {isAdmin && (
                <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#7D0606] px-3.5 text-xs font-semibold text-white hover:bg-[#5C0404] whitespace-nowrap">
                  {processingKey === 'templateBg' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {draftConfig.customBgDataUrl ? 'Ganti Tampak Depan' : 'Upload Tampak Depan'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleStageUpload(e, 'templateBg')}
                    disabled={isBusy}
                    className="sr-only"
                  />
                </label>
              )}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setDriveTargetAsset('templateBg')}
                  disabled={isBusy}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-[#1E3A5F] hover:bg-[#1E3A5F]/10 hover:text-[#1E3A5F] disabled:opacity-60 whitespace-nowrap"
                >
                  <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  Ambil dari Drive
                </button>
              )}
              {isAdmin && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleSaveSingleAsset('templateBg')}
                    disabled={isBusy}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      certDirtyFront
                        ? 'bg-[#1E3A5F] text-white hover:bg-[#162C49]'
                        : 'border border-[#1E3A5F]/40 bg-white text-[#1E3A5F] hover:bg-[#1E3A5F]/5'
                    } ${isBusy ? 'cursor-not-allowed opacity-60' : ''}`}
                  >
                    {savingTarget === 'templateBg' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {savingTarget === 'templateBg' ? 'Menyimpan...' : 'Simpan Pembaharuan'}
                  </button>
                  {certDirtyFront && (
                    <button
                      type="button"
                      onClick={() => handleRevertAsset('templateBg')}
                      disabled={isBusy}
                      className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Batal
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={handleDownloadCertFront}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Unduh
              </button>
              {draftConfig.customBgDataUrl && isAdmin && (
                <button
                  type="button"
                  onClick={() => handleStageRemoveAsset('templateBg')}
                  disabled={isBusy}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Pakai Bawaan
                </button>
              )}
            </div>
          </section>

          {/* Certificate BACK preview & uploader card (identical workflow to Member Card Back) */}
          <section
            className={`flex flex-col justify-between gap-4 rounded-xl border bg-white p-5 transition-colors ${
              certDirtyBack ? 'border-amber-300' : 'border-slate-200'
            }`}
          >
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
                <div className="flex flex-wrap items-center gap-1.5">
                  {certDirtyBack && (
                    <span className="rounded-md bg-amber-100 px-2 py-1 text-[11px] font-semibold text-amber-900">
                      {certDirtyBack === 'delete' ? 'Hapus belum disimpan' : 'Belum disimpan'}
                    </span>
                  )}
                  <span
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                      draftConfig.customBgBackDataUrl
                        ? 'bg-sky-50 text-sky-700'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {draftConfig.customBgBackDataUrl ? 'Aktif' : 'Belum diunggah'}
                  </span>
                </div>
              </div>

              {draftConfig.customBgBackDataUrl ? (
                <div
                  {...getDropZoneHandlers('templateBgBack')}
                  className={`relative overflow-hidden rounded-lg border bg-slate-100 shadow-sm transition-colors ${
                    dragOverAsset === 'templateBgBack'
                      ? 'border-2 border-dashed border-[#1E3A5F] ring-2 ring-[#1E3A5F]/20'
                      : 'border-slate-200'
                  } ${previewOrientation === 'portrait' ? 'mx-auto max-w-[520px]' : ''}`}
                >
                  {renderDragDropOverlay('templateBgBack')}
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
                  {...getDropZoneHandlers('templateBgBack')}
                  className={`relative flex flex-col items-center justify-center overflow-hidden rounded-lg border border-dashed bg-slate-50 px-6 text-center transition-colors ${
                    dragOverAsset === 'templateBgBack'
                      ? 'border-2 border-[#1E3A5F] ring-2 ring-[#1E3A5F]/20'
                      : 'border-slate-300'
                  } ${previewOrientation === 'portrait' ? 'mx-auto max-w-[520px]' : ''}`}
                  style={{ aspectRatio: `${previewDims.width} / ${previewDims.height}` }}
                >
                  {renderDragDropOverlay('templateBgBack')}
                  <FileBadge2 className="h-10 w-10 text-slate-300" aria-hidden="true" />
                  <p className="mt-2 text-xs font-semibold text-slate-600">
                    Belum ada desain tampak belakang sertifikat
                  </p>
                  <p className="mt-1 max-w-sm text-[11px] text-slate-500">
                    Seret &amp; lepas gambar tampak belakang ke kotak ini atau klik tombol Upload agar sertifikat PDF otomatis mencetak 2 halaman.
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {isAdmin && (
                <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#1E3A5F] px-3.5 text-xs font-semibold text-white hover:bg-[#162C49] whitespace-nowrap">
                  {processingKey === 'templateBgBack' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {draftConfig.customBgBackDataUrl
                    ? 'Ganti Tampak Belakang'
                    : 'Upload Tampak Belakang'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleStageUpload(e, 'templateBgBack')}
                    disabled={isBusy}
                    className="sr-only"
                  />
                </label>
              )}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setDriveTargetAsset('templateBgBack')}
                  disabled={isBusy}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-[#1E3A5F] hover:bg-[#1E3A5F]/10 hover:text-[#1E3A5F] disabled:opacity-60 whitespace-nowrap"
                >
                  <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  Ambil dari Drive
                </button>
              )}
              {isAdmin && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleSaveSingleAsset('templateBgBack')}
                    disabled={isBusy}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      certDirtyBack
                        ? 'bg-[#7D0606] text-white hover:bg-[#5C0404]'
                        : 'border border-[#7D0606]/40 bg-white text-[#7D0606] hover:bg-[#7D0606]/5'
                    } ${isBusy ? 'cursor-not-allowed opacity-60' : ''}`}
                  >
                    {savingTarget === 'templateBgBack' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {savingTarget === 'templateBgBack' ? 'Menyimpan...' : 'Simpan Pembaharuan'}
                  </button>
                  {certDirtyBack && (
                    <button
                      type="button"
                      onClick={() => handleRevertAsset('templateBgBack')}
                      disabled={isBusy}
                      className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Batal
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={handleDownloadCertBack}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Unduh
              </button>
              {draftConfig.customBgBackDataUrl && isAdmin && (
                <button
                  type="button"
                  onClick={() => handleStageRemoveAsset('templateBgBack')}
                  disabled={isBusy}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap"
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

      <GoogleDrivePickerModal
        isOpen={driveTargetAsset !== null}
        mode="image"
        title={
          driveTargetAsset
            ? `Ambil ${ASSET_LABELS[driveTargetAsset]} dari Google Drive`
            : 'Ambil Gambar Template dari Google Drive'
        }
        description="Pilih file gambar JPG, PNG, atau WebP. Gambar yang dipilih langsung menggantikan desain saat ini dan disimpan ke cloud."
        onClose={() => setDriveTargetAsset(null)}
        onPickFile={async (file) => {
          if (!driveTargetAsset) return;
          if (!file.type.startsWith('image/')) {
            setUploadError('Format file dari Google Drive harus berupa gambar (JPG, PNG, atau WebP).');
            return;
          }
          await processAndUploadFile(file, driveTargetAsset);
        }}
      />
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CloudUpload,
  Download,
  FileBadge2,
  IdCard,
  ImagePlus,
  Loader2,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  CertificateConfig,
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
  DEFAULT_IJAZAH_QR_SIZE,
  DEFAULT_IJAZAH_QR_X,
  DEFAULT_IJAZAH_QR_Y,
  DEFAULT_LANDSCAPE_QR_SIZE,
  DEFAULT_LANDSCAPE_QR_X,
  DEFAULT_LANDSCAPE_QR_Y,
} from '../lib/certificateLayout';
import { DEFAULT_FORKI_VALID_UNTIL } from '../lib/forkiMemberUtils';
import { compressImageToDataUrl } from '../lib/imageCompress';
import { FORKI_CARD_TEMPLATE_URL } from './ForkiMemberCard';

interface TemplateEditorProps {
  config: CertificateConfig;
  memberCardTemplates: MemberCardTemplates;
  previewParticipant: Participant | null;
  isAdmin: boolean;
  onChange: (next: CertificateConfig) => void;
  onMemberCardTemplatesChange: (next: MemberCardTemplates) => void;
  onRequestSaveSettings: () => void;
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

export const TemplateEditor: React.FC<TemplateEditorProps> = ({
  config,
  memberCardTemplates,
  previewParticipant,
  isAdmin,
  onChange,
  onMemberCardTemplatesChange,
  onRequestSaveSettings,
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
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadingKey, setUploadingKey] = useState<TemplateAssetId | null>(null);
  const [previewName, setPreviewName] = useState('');
  const [previewCertNumber, setPreviewCertNumber] = useState('');
  const [previewTtl, setPreviewTtl] = useState('');
  const [previewOrientation, setPreviewOrientation] = useState<CertificateOrientation>(() =>
    config.theme === 'ijazah' ? 'portrait' : 'landscape'
  );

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
      memberCardTemplates.frontDataUrl || FORKI_CARD_TEMPLATE_URL,
      'Template_Kartu_Anggota_Depan_FORKI_Jepara.png'
    );
  };

  const handleDownloadMemberBack = () => {
    const src =
      memberCardTemplates.backDataUrl ||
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
    if (config.theme === 'custom' && config.customBgDataUrl) {
      triggerDataDownload(config.customBgDataUrl, 'Template_Sertifikat_Depan_FORKI_Jepara.png');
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
    if (config.theme === 'ijazah') {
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
      config.customBgBackDataUrl ||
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
      ttl: previewTtl.trim() || baseSample.ttl || PLACEHOLDER_PREVIEW.ttl,
      certificateNumber:
        previewCertNumber.trim() ||
        baseSample.certificateNumber ||
        PLACEHOLDER_PREVIEW.certificateNumber,
    }),
    [baseSample, previewName, previewCertNumber, previewTtl]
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

  const handleUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    assetId: TemplateAssetId
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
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

      if (isAdmin) {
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
      e.target.value = '';
    }
  };

  const handleRemoveAsset = async (assetId: TemplateAssetId) => {
    setUploadError(null);
    setUploadingKey(assetId);
    try {
      if (isAdmin) await onDeleteCloudAsset(assetId);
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
                  onClick={onRequestSaveSettings}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A5F] px-4 text-sm font-semibold text-white hover:bg-[#162C49] active:bg-[#0E1F36] whitespace-nowrap shrink-0"
                >
                  <CloudUpload className="h-4 w-4" aria-hidden="true" />
                  Simpan &amp; Sinkronkan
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
                      memberCardTemplates.frontDataUrl
                        ? 'bg-sky-50 text-sky-700'
                        : 'bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    {memberCardTemplates.frontDataUrl ? 'Kustom' : 'Bawaan'}
                  </span>
                </div>
                <div
                  className="overflow-hidden rounded-xl border border-slate-300 bg-slate-100 shadow-sm"
                  style={{ aspectRatio: '1600 / 1011' }}
                >
                  <img
                    src={memberCardTemplates.frontDataUrl || FORKI_CARD_TEMPLATE_URL}
                    alt="Desain Tampak Depan Kartu Anggota FORKI"
                    className="block h-full w-full object-cover"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {isAdmin && (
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
                )}
                <a
                  href={memberCardTemplates.frontDataUrl || FORKI_CARD_TEMPLATE_URL}
                  download="Template_Kartu_Anggota_Depan_FORKI.jpg"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Unduh
                </a>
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
                      memberCardTemplates.backDataUrl
                        ? 'bg-sky-50 text-sky-700'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {memberCardTemplates.backDataUrl ? 'Aktif' : 'Belum diunggah'}
                  </span>
                </div>
                <div
                  className="flex items-center justify-center overflow-hidden rounded-xl border border-dashed border-slate-300 bg-slate-50"
                  style={{ aspectRatio: '1600 / 1011' }}
                >
                  {memberCardTemplates.backDataUrl ? (
                    <img
                      src={memberCardTemplates.backDataUrl}
                      alt="Desain Tampak Belakang Kartu Anggota FORKI"
                      className="block h-full w-full object-cover"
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
          {uploadError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
              <span>{uploadError}</span>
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
                        });
                      } else if (t.id === 'klasik' || t.id === 'modern' || t.id === 'akademik') {
                        const wasIjazah = config.theme === 'ijazah';
                        onChange({
                          ...config,
                          theme: t.id,
                          qrX: wasIjazah ? DEFAULT_LANDSCAPE_QR_X : config.qrX,
                          qrY: wasIjazah ? DEFAULT_LANDSCAPE_QR_Y : config.qrY,
                          qrSize: wasIjazah ? DEFAULT_LANDSCAPE_QR_SIZE : config.qrSize,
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
                  placeholder={baseSample.ttl || PLACEHOLDER_PREVIEW.ttl}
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
                    {config.certificateNumberY ?? DEFAULT_CERT_CONFIG.certificateNumberY ?? 25}%
                  </span>
                </label>
                <input
                  type="range"
                  min={5}
                  max={85}
                  value={config.certificateNumberY ?? DEFAULT_CERT_CONFIG.certificateNumberY ?? 25}
                  onChange={(e) =>
                    onChange({ ...config, certificateNumberY: Number(e.target.value) })
                  }
                  className="mt-1 w-full accent-[#1E3A5F]"
                />
              </div>
              <div>
                <label className="flex justify-between text-[11px] font-medium text-slate-600">
                  <span>Ukuran Nomor</span>
                  <span className="font-mono tabular-nums">
                    {config.certificateNumberFontSize ??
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
                    config.certificateNumberFontSize ??
                    DEFAULT_CERT_CONFIG.certificateNumberFontSize ??
                    32
                  }
                  onChange={(e) =>
                    onChange({ ...config, certificateNumberFontSize: Number(e.target.value) })
                  }
                  className="mt-1 w-full accent-[#1E3A5F]"
                />
              </div>
              <div>
                <label className="flex justify-between text-[11px] font-medium text-slate-600">
                  <span>Posisi Nama (Y)</span>
                  <span className="font-mono tabular-nums">{config.nameY}%</span>
                </label>
                <input
                  type="range"
                  min={15}
                  max={80}
                  value={config.nameY}
                  onChange={(e) => onChange({ ...config, nameY: Number(e.target.value) })}
                  className="mt-1 w-full accent-[#1E3A5F]"
                />
              </div>
              <div>
                <label className="flex justify-between text-[11px] font-medium text-slate-600">
                  <span>Ukuran Nama</span>
                  <span className="font-mono tabular-nums">{config.nameFontSize}px</span>
                </label>
                <input
                  type="range"
                  min={48}
                  max={160}
                  value={config.nameFontSize}
                  onChange={(e) => onChange({ ...config, nameFontSize: Number(e.target.value) })}
                  className="mt-1 w-full accent-[#1E3A5F]"
                />
              </div>
              <div>
                <label className="flex justify-between text-[11px] font-medium text-slate-600">
                  <span>Posisi Instansi</span>
                  <span className="font-mono tabular-nums">{config.institutionY}%</span>
                </label>
                <input
                  type="range"
                  min={22}
                  max={88}
                  value={config.institutionY}
                  onChange={(e) => onChange({ ...config, institutionY: Number(e.target.value) })}
                  className="mt-1 w-full accent-[#1E3A5F]"
                />
              </div>
              <div>
                <label className="flex justify-between text-[11px] font-medium text-slate-600">
                  <span>Posisi Predikat</span>
                  <span className="font-mono tabular-nums">{config.detailY}%</span>
                </label>
                <input
                  type="range"
                  min={28}
                  max={92}
                  value={config.detailY}
                  onChange={(e) => onChange({ ...config, detailY: Number(e.target.value) })}
                  className="mt-1 w-full accent-[#1E3A5F]"
                />
              </div>
              <div>
                <label className="flex justify-between text-[11px] font-medium text-slate-600">
                  <span>Posisi QR (X)</span>
                  <span className="font-mono tabular-nums">{config.qrX}%</span>
                </label>
                <input
                  type="range"
                  min={4}
                  max={96}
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
                  min={6}
                  max={92}
                  value={config.qrY}
                  onChange={(e) => onChange({ ...config, qrY: Number(e.target.value) })}
                  className="mt-1 w-full accent-[#1E3A5F]"
                />
              </div>
              <div>
                <label className="flex justify-between text-[11px] font-medium text-slate-600">
                  <span>Ukuran QR</span>
                  <span className="font-mono tabular-nums">{config.qrSize}px</span>
                </label>
                <input
                  type="range"
                  min={80}
                  max={300}
                  value={config.qrSize}
                  onChange={(e) => onChange({ ...config, qrSize: Number(e.target.value) })}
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
                    value={config.nameColor}
                    onChange={(e) => onChange({ ...config, nameColor: e.target.value })}
                    className="h-8 w-10 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                  />
                  <span className="font-mono text-xs text-slate-600">{config.nameColor}</span>
                </div>
              </div>
            </div>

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
                Asal instansi
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={config.showAward}
                  onChange={(e) => onChange({ ...config, showAward: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[#1E3A5F]"
                />
                Predikat / juara
              </label>
            </div>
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
                  </p>
                </div>
                <span
                  className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                    config.theme === 'custom' && config.customBgDataUrl
                      ? 'bg-sky-50 text-sky-700'
                      : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {config.theme === 'custom' && config.customBgDataUrl ? 'Kustom' : 'Bawaan'}
                </span>
              </div>

              <div
                className={`overflow-hidden rounded-lg border border-slate-200 bg-slate-100 shadow-sm ${
                  previewOrientation === 'portrait' ? 'mx-auto max-w-[520px]' : ''
                }`}
              >
                <canvas
                  ref={canvasRef}
                  width={previewDims.width}
                  height={previewDims.height}
                  className="block h-auto w-full"
                  aria-label="Pratinjau template sertifikat tampak depan"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {isAdmin && (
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
                    config.customBgBackDataUrl
                      ? 'bg-sky-50 text-sky-700'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {config.customBgBackDataUrl ? 'Aktif' : 'Belum diunggah'}
                </span>
              </div>

              {config.customBgBackDataUrl ? (
                <div
                  className={`overflow-hidden rounded-lg border border-slate-200 bg-slate-100 shadow-sm ${
                    previewOrientation === 'portrait' ? 'mx-auto max-w-[520px]' : ''
                  }`}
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
                  className={`flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-6 text-center ${
                    previewOrientation === 'portrait' ? 'mx-auto max-w-[520px]' : ''
                  }`}
                  style={{ aspectRatio: `${previewDims.width} / ${previewDims.height}` }}
                >
                  <FileBadge2 className="h-10 w-10 text-slate-300" aria-hidden="true" />
                  <p className="mt-2 text-xs font-semibold text-slate-600">
                    Belum ada desain tampak belakang sertifikat
                  </p>
                  <p className="mt-1 max-w-sm text-[11px] text-slate-500">
                    Unggah gambar tampak belakang (misalnya daftar nilai atau jadwal materi) agar sertifikat PDF otomatis mencetak 2 halaman.
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {isAdmin && (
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
    </div>
  );
};

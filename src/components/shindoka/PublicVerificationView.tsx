import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  FileX2,
  Home,
  Loader2,
  RefreshCw,
  SearchX,
} from 'lucide-react';
import type { CertificateConfig, Participant, TemplateAssetId } from '../../types';
import type { ShindokaParticipant } from '../../types/shindoka';
import {
  type CertificateOrientation,
  DEFAULT_CERT_CONFIG,
  downloadCertificatePdf,
  generateCertificateDataUrl,
  resolveCertificateOrientation,
} from '../../lib/certificateRenderer';
import {
  loadCertificateSettings,
  loadTemplateAsset,
  recordParticipantDownload,
} from '../../lib/firestoreService';
import { fetchIjazahByQrKey } from '../../lib/shindokaSupabase';
import { getGoogleDrivePdfOpenUrl, normalizeQrKey } from '../../lib/shindokaNormalizer';
import { usePhoneViewportMetrics } from '../../lib/phoneLayout';
import { ShindokaLogo } from './ShindokaLogo';

interface PublicVerificationViewProps {
  rawQueryNo: string;
  onBackToGenerator?: () => void;
  onRetrySearch?: () => void;
  backLabel?: string;
}

const DEFAULT_PUBLIC_EVENT_ID = 'acara-utama';

function readLocalCertSettings(eventId: string): Partial<CertificateConfig> | null {
  try {
    const raw = window.localStorage.getItem(`shindoka_cert_settings_v1:${eventId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CertificateConfig>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function readLocalTemplateAsset(eventId: string, assetId: TemplateAssetId): string | null {
  try {
    const val = window.localStorage.getItem(`shindoka_template_asset_v1:${eventId}:${assetId}`);
    return val && val.startsWith('data:image/') ? val : null;
  } catch {
    return null;
  }
}

function shindokaToCertificateParticipant(record: ShindokaParticipant): Participant {
  const code = record.nomorIjazah || record.qrKey || '';
  const organizerText =
    record.dikeluarkan && record.padaTanggal
      ? `${record.dikeluarkan}, ${record.padaTanggal}`
      : record.dikeluarkan || record.padaTanggal || '';

  return {
    barcodeKey: record.qrKey || code,
    eventId: DEFAULT_PUBLIC_EVENT_ID,
    barcode: code,
    name: record.nama || '',
    nameLower: (record.nama || '').toLowerCase(),
    ttl: record.ttl || '',
    institution: record.pengcab || '',
    category: record.sabuk || record.tingkatSabuk || '',
    award: record.kyu || '',
    certificateNumber: record.nomorIjazah || code,
    eventName: record.tanggalUjian || '',
    organizer: organizerText,
    isPrinted: false,
    printCount: 0,
    printedAt: '',
    printedAtDate: null,
    printedByUid: '',
    printedByOfficerId: '',
    printedByName: '',
    printedBy: '',
    isDownloaded: false,
    downloadCount: 0,
    downloadedAt: '',
    downloadedAtDate: null,
    isInPrintQueue: false,
    printQueueStatus: 'none',
    printQueuedAt: '',
    printQueuedAtDate: null,
  };
}

export const PublicVerificationView: React.FC<PublicVerificationViewProps> = ({
  rawQueryNo,
  onBackToGenerator,
  onRetrySearch,
  backLabel = 'Laman Umum',
}) => {
  const normalizedKey = normalizeQrKey(rawQueryNo);
  const [loading, setLoading] = useState(true);
  const [record, setRecord] = useState<ShindokaParticipant | null>(null);
  const [certConfig, setCertConfig] = useState<CertificateConfig>(DEFAULT_CERT_CONFIG);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [previewOrientation, setPreviewOrientation] =
    useState<CertificateOrientation>('portrait');
  const [isRendering, setIsRendering] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const { forceMobile, zoom, minHeightPx } = usePhoneViewportMetrics();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    setPreviewDataUrl(null);

    Promise.all([
      fetchIjazahByQrKey(rawQueryNo),
      Promise.all([
        loadCertificateSettings(DEFAULT_PUBLIC_EVENT_ID).catch(() => null),
        loadTemplateAsset(DEFAULT_PUBLIC_EVENT_ID, 'templateBg').catch(() => null),
        loadTemplateAsset(DEFAULT_PUBLIC_EVENT_ID, 'templateBgBack').catch(() => null),
        loadTemplateAsset(DEFAULT_PUBLIC_EVENT_ID, 'logo').catch(() => null),
        loadTemplateAsset(DEFAULT_PUBLIC_EVENT_ID, 'signature1').catch(() => null),
        loadTemplateAsset(DEFAULT_PUBLIC_EVENT_ID, 'signature2').catch(() => null),
      ]),
    ])
      .then(([data, [settings, bg, bgBack, logo, sig1, sig2]]) => {
        if (cancelled) return;
        setRecord(data);
        const localSettings = readLocalCertSettings(DEFAULT_PUBLIC_EVENT_ID);
        const resolvedBg = bg ?? readLocalTemplateAsset(DEFAULT_PUBLIC_EVENT_ID, 'templateBg');
        const resolvedBgBack =
          bgBack ?? readLocalTemplateAsset(DEFAULT_PUBLIC_EVENT_ID, 'templateBgBack');
        const resolvedLogo = logo ?? readLocalTemplateAsset(DEFAULT_PUBLIC_EVENT_ID, 'logo');
        const resolvedSig1 =
          sig1 ?? readLocalTemplateAsset(DEFAULT_PUBLIC_EVENT_ID, 'signature1');
        const resolvedSig2 =
          sig2 ?? readLocalTemplateAsset(DEFAULT_PUBLIC_EVENT_ID, 'signature2');

        setCertConfig({
          ...DEFAULT_CERT_CONFIG,
          ...(settings || localSettings || {}),
          customBgDataUrl: resolvedBg,
          customBgBackDataUrl: resolvedBgBack,
          logoDataUrl: resolvedLogo,
          signature1DataUrl: resolvedSig1,
          signature2DataUrl: resolvedSig2,
          hasCustomBg: Boolean(resolvedBg || settings?.hasCustomBg || localSettings?.hasCustomBg),
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data verifikasi.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [rawQueryNo, reloadNonce]);

  const certParticipant = useMemo(
    () => (record ? shindokaToCertificateParticipant(record) : null),
    [record]
  );

  useEffect(() => {
    if (!certParticipant) {
      setPreviewDataUrl(null);
      return;
    }
    let cancelled = false;
    setIsRendering(true);
    void (async () => {
      try {
        const [orientation, url] = await Promise.all([
          resolveCertificateOrientation(certConfig),
          generateCertificateDataUrl(certConfig, certParticipant),
        ]);
        if (!cancelled) {
          setPreviewOrientation(orientation);
          setPreviewDataUrl(url);
        }
      } catch {
        if (!cancelled) {
          setErrorMsg('Gagal menyiapkan pratinjau sertifikat.');
        }
      } finally {
        if (!cancelled) setIsRendering(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [certParticipant, certConfig]);

  const handleDownloadPdf = async () => {
    if (!certParticipant) return;
    setIsDownloading(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await downloadCertificatePdf(certConfig, certParticipant);
      await recordParticipantDownload(DEFAULT_PUBLIC_EVENT_ID, certParticipant).catch(() => null);
      setNoticeMsg('Sertifikat PDF berhasil diunduh ke perangkat Anda.');
    } catch {
      setErrorMsg('Gagal mengunduh PDF. Pastikan koneksi internet stabil dan coba lagi.');
    } finally {
      setIsDownloading(false);
    }
  };

  const pdfOpenUrl = record ? getGoogleDrivePdfOpenUrl(record.pdfDriveUrl) : '';

  return (
    <div className="min-h-dvh w-full overflow-x-hidden bg-[#F8F8F6] text-[#0F1114]">
      <div
        className={`flex flex-col bg-[#F8F8F6] ${minHeightPx ? '' : 'min-h-dvh'}`}
        style={
          zoom > 1
            ? { zoom, minHeight: minHeightPx ? `${minHeightPx}px` : undefined }
            : undefined
        }
      >
      {/* Top Bar Bersih */}
      <header className="border-b border-neutral-200 bg-white">
        <div
          className={`mx-auto flex h-16 items-center justify-between gap-4 px-4 ${
            forceMobile ? '' : 'max-w-3xl sm:px-6'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <ShindokaLogo size={32} className="shrink-0" />
            <span className="truncate font-[family-name:var(--font-brand)] text-base font-extrabold tracking-[0.04em] text-[#0F1114]">
              SHINDOKA
            </span>
          </div>
          {onBackToGenerator && (
            <button
              type="button"
              onClick={onBackToGenerator}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3.5 text-xs font-semibold text-neutral-800 hover:border-neutral-400 hover:bg-neutral-50 whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {backLabel}
            </button>
          )}
        </div>
      </header>

      {/* Kartu Verifikasi Resmi: Foto Sertifikat & Unduh PDF */}
      <main
        className={`mx-auto w-full flex-1 px-4 py-6 ${
          forceMobile ? '' : 'max-w-3xl sm:px-6 sm:py-9'
        }`}
      >
        <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-xs">
          {loading ? (
            <div className="px-6 py-12 text-center">
              <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-neutral-200 border-t-red-800" />
              <p className="mt-4 text-sm font-semibold text-neutral-900">
                Memeriksa data ijazah resmi...
              </p>
              <p className="mt-1 font-mono text-xs tabular-nums text-neutral-500">
                {normalizedKey || rawQueryNo}
              </p>
            </div>
          ) : errorMsg && !record ? (
            <div>
              <div className="flex items-center justify-between gap-2 border-b border-amber-200/80 bg-gradient-to-r from-amber-50 via-amber-50/70 to-white px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                  <span className="text-xs font-bold tracking-wide text-amber-900">
                    KONEKSI VERIFIKASI BERMASALAH
                  </span>
                </div>
              </div>
              <div className={`px-5 py-9 text-center ${forceMobile ? '' : 'sm:px-8 sm:py-11'}`}>
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 text-amber-700 shadow-xs">
                  <AlertTriangle className="h-7 w-7" aria-hidden="true" />
                </div>
                <h1 className="mt-4 font-[family-name:var(--font-display)] text-xl font-bold tracking-[-0.015em] text-neutral-950">
                  Gagal Memuat Data Sertifikat
                </h1>
                <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-neutral-600">
                  {errorMsg}
                </p>
                <div
                  className={`mt-7 flex flex-col gap-2.5 ${
                    forceMobile ? '' : 'sm:flex-row sm:justify-center'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setReloadNonce((n) => n + 1)}
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-neutral-950 px-5 text-sm font-semibold text-white transition-colors hover:bg-neutral-800 whitespace-nowrap"
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    Coba Lagi
                  </button>
                  {(onRetrySearch || onBackToGenerator) && (
                    <button
                      type="button"
                      onClick={onRetrySearch || onBackToGenerator}
                      className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-neutral-300 bg-white px-5 text-sm font-semibold text-neutral-800 transition-colors hover:border-neutral-400 hover:bg-neutral-50 whitespace-nowrap"
                    >
                      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                      Kembali
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : !record ? (
            <div>
              <div className="flex items-center justify-between gap-2 border-b border-red-200/80 bg-gradient-to-r from-red-50 via-red-50/70 to-white px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <FileX2 className="h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                  <span className="text-xs font-bold tracking-wide text-red-900">
                    SERTIFIKAT TIDAK DITEMUKAN
                  </span>
                </div>
                <span className="font-mono text-[11px] font-medium text-red-800/80">
                  Belum Terdaftar
                </span>
              </div>

              <div className={`px-5 py-9 text-center ${forceMobile ? '' : 'sm:px-8 sm:py-11'}`}>
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-red-200/90 bg-red-50 text-red-700 shadow-xs">
                  <SearchX className="h-7 w-7" aria-hidden="true" />
                </div>

                <h1 className="mt-4 font-[family-name:var(--font-display)] text-xl font-bold tracking-[-0.015em] text-neutral-950">
                  Ijazah / Sertifikat Tidak Tersedia
                </h1>

                <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-neutral-600">
                  Data sertifikat dengan kode atau nomor berikut belum ditemukan pada basis data resmi SHINDOKA:
                </p>

                <div className="mx-auto mt-3 inline-flex max-w-full items-center rounded-lg border border-neutral-200 bg-neutral-50 px-3.5 py-2">
                  <span className="truncate font-mono text-xs font-semibold text-neutral-900">
                    {normalizedKey || rawQueryNo || '-'}
                  </span>
                </div>

                <div className="mx-auto mt-6 max-w-md rounded-xl border border-neutral-200/90 bg-neutral-50/70 p-4 text-left">
                  <p className="text-xs font-semibold text-neutral-900">
                    Hal yang dapat diperiksa:
                  </p>
                  <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-neutral-600">
                    <li className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-red-700/70" />
                      <span>Pastikan penulisan nomor ijazah atau hasil pindai QR Code sudah benar.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-red-700/70" />
                      <span>Coba kembali dan cari menggunakan <strong>Nama Lengkap</strong> peserta.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-red-700/70" />
                      <span>Hubungi pengurus Pengcab atau panitia jika sertifikat baru saja diterbitkan.</span>
                    </li>
                  </ul>
                </div>

                <div
                  className={`mt-7 flex flex-col gap-2.5 ${
                    forceMobile ? '' : 'sm:flex-row sm:justify-center'
                  }`}
                >
                  {(onRetrySearch || onBackToGenerator) && (
                    <button
                      type="button"
                      onClick={onRetrySearch || onBackToGenerator}
                      className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-neutral-950 px-6 text-sm font-semibold text-white transition-colors hover:bg-neutral-800 whitespace-nowrap"
                    >
                      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                      Kembali &amp; Cek Ulang
                    </button>
                  )}
                  {onBackToGenerator && onRetrySearch && (
                    <button
                      type="button"
                      onClick={onBackToGenerator}
                      className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-neutral-300 bg-white px-5 text-sm font-semibold text-neutral-800 transition-colors hover:border-neutral-400 hover:bg-neutral-50 whitespace-nowrap"
                    >
                      <Home className="h-4 w-4" aria-hidden="true" />
                      {backLabel}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div>
              {/* Status Strip Eksplisit */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50/75 px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                  <span className="text-xs font-bold tracking-wide text-emerald-900">
                    IJAZAH TERVERIFIKASI
                  </span>
                </div>
                <span className="font-mono text-[11px] font-medium tabular-nums text-emerald-900">
                  {record.nomorIjazah || record.qrKey}
                </span>
              </div>

              <div className={`space-y-4 p-4 ${forceMobile ? '' : 'sm:p-6'}`}>
                {noticeMsg && (
                  <div
                    role="status"
                    className={`flex items-start gap-2.5 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-950 ${
                      forceMobile ? '' : 'sm:text-sm'
                    }`}
                  >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                    <span>{noticeMsg}</span>
                  </div>
                )}

                {errorMsg && (
                  <div
                    role="alert"
                    className={`flex items-start gap-2.5 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 ${
                      forceMobile ? '' : 'sm:text-sm'
                    }`}
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {/* Foto Sertifikatnya Saja (seperti FORKI) */}
                <div
                  className={`overflow-hidden rounded-xl border border-neutral-200 bg-neutral-100 p-2 ${
                    forceMobile ? '' : 'sm:p-3'
                  }`}
                >
                  <div
                    className={`relative w-full overflow-hidden rounded-lg bg-white shadow-xs ${
                      previewOrientation === 'portrait'
                        ? 'mx-auto aspect-[210/297] max-w-[520px]'
                        : 'aspect-[297/210]'
                    }`}
                  >
                    {isRendering || !previewDataUrl ? (
                      <div className="flex h-full items-center justify-center gap-2 text-xs text-neutral-500">
                        <Loader2 className="h-4 w-4 animate-spin text-[#0F1114]" aria-hidden="true" />
                        Menyiapkan pratinjau sertifikat…
                      </div>
                    ) : (
                      <img
                        src={previewDataUrl}
                        alt={`Sertifikat Ijazah ${record.nama}`}
                        className="h-full w-full object-contain"
                      />
                    )}
                  </div>
                </div>

                {/* Tombol Unduh PDF ke Perangkat (seperti FORKI) */}
                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleDownloadPdf()}
                    disabled={isDownloading || isRendering || !previewDataUrl}
                    className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#0F1114] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#23272D] disabled:opacity-55"
                  >
                    {isDownloading ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="h-4 w-4 text-[#EAB308]" aria-hidden="true" />
                    )}
                    Unduh PDF ke Perangkat
                  </button>

                  {pdfOpenUrl && (
                    <a
                      href={pdfOpenUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-neutral-300 bg-white px-4 text-xs font-semibold text-neutral-800 hover:border-neutral-400 hover:bg-neutral-50"
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      Buka Arsip PDF Google Drive
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        <p className="mt-4 text-center text-xs text-neutral-500">
          Dokumen elektronik diverifikasi melalui basis data resmi SHINDOKA Indonesia.
        </p>
      </main>
      </div>
    </div>
  );
};

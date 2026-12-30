import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  FileText,
  UserCheck,
} from 'lucide-react';
import type { ShindokaParticipant } from '../../types/shindoka';
import { fetchIjazahByQrKey } from '../../lib/shindokaSupabase';
import {
  getGoogleDrivePdfOpenUrl,
  getGoogleDrivePhotoThumbnailUrl,
  normalizeQrKey,
} from '../../lib/shindokaNormalizer';
import { ShindokaLogo } from './ShindokaLogo';

interface PublicVerificationViewProps {
  rawQueryNo: string;
  onBackToGenerator?: () => void;
  backLabel?: string;
}

export const PublicVerificationView: React.FC<PublicVerificationViewProps> = ({
  rawQueryNo,
  onBackToGenerator,
  backLabel = 'Laman Umum',
}) => {
  const normalizedKey = normalizeQrKey(rawQueryNo);
  const [loading, setLoading] = useState(true);
  const [record, setRecord] = useState<ShindokaParticipant | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [photoFailed, setPhotoFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    setPhotoFailed(false);

    fetchIjazahByQrKey(rawQueryNo)
      .then((data) => {
        if (!cancelled) {
          setRecord(data);
        }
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
  }, [rawQueryNo]);

  const photoThumbUrl = record ? getGoogleDrivePhotoThumbnailUrl(record.fotoDriveUrl, 800) : '';
  const pdfOpenUrl = record ? getGoogleDrivePdfOpenUrl(record.pdfDriveUrl) : '';

  return (
    <div className="min-h-dvh bg-[#F8F8F6] text-[#0F1114]">
      {/* Top Bar Bersih */}
      <header className="border-b border-neutral-200 bg-white">
        <div className="mx-auto flex h-16 max-w-xl items-center justify-between gap-4 px-4 sm:px-6">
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

      {/* Kartu Verifikasi Resmi */}
      <main className="mx-auto max-w-xl px-4 py-6 sm:px-6 sm:py-10">
        <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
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
          ) : errorMsg ? (
            <div className="px-6 py-10 text-center">
              <AlertTriangle className="mx-auto h-9 w-9 text-amber-600" />
              <h1 className="mt-3 font-[family-name:var(--font-display)] text-lg font-bold text-neutral-950">
                Koneksi Verifikasi Bermasalah
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-neutral-600">{errorMsg}</p>
            </div>
          ) : !record ? (
            <div>
              <div className="flex items-center gap-2.5 border-b border-red-200 bg-red-50/80 px-5 py-3.5">
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" />
                <span className="text-xs font-bold tracking-wide text-red-900">
                  DATA TIDAK DITEMUKAN
                </span>
              </div>
              <div className="px-6 py-9 text-center">
                <h1 className="font-[family-name:var(--font-display)] text-xl font-bold text-neutral-950">
                  Nomor Ijazah Tidak Terdaftar
                </h1>
                <p className="mt-2 text-sm leading-relaxed text-neutral-600">
                  Kode verifikasi{' '}
                  <span className="font-mono font-semibold text-neutral-950">
                    {normalizedKey || '-'}
                  </span>{' '}
                  belum tersedia pada catatan <code className="font-mono">public.ijazah</code>.
                </p>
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

              <div className="p-5 sm:p-7">
                {/* Pas Foto + Identitas Utama */}
                <div className="flex flex-col items-center gap-5 border-b border-neutral-200 pb-6 sm:flex-row sm:items-start">
                  <div className="aspect-[3/4] w-28 shrink-0 overflow-hidden rounded-xl border border-neutral-200 bg-neutral-100">
                    {photoThumbUrl && !photoFailed ? (
                      <img
                        src={photoThumbUrl}
                        alt={`Pas foto ${record.nama}`}
                        referrerPolicy="no-referrer"
                        onError={() => setPhotoFailed(true)}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center p-2 text-center text-neutral-400">
                        <UserCheck className="h-7 w-7" />
                        <span className="mt-1.5 text-[10px] font-semibold tracking-wide">
                          PAS FOTO
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 text-center sm:text-left">
                    <p className="text-xs font-medium text-neutral-500">
                      Pemegang Ijazah Resmi
                    </p>
                    <h1 className="mt-1 font-[family-name:var(--font-display)] text-xl font-bold leading-snug text-neutral-950">
                      {record.nama || '-'}
                    </h1>
                    <p className="mt-1.5 text-sm font-bold text-red-800">
                      {record.tingkatSabuk || record.sabuk || '-'}
                    </p>
                    <p className="mt-2 font-mono text-xs tabular-nums text-neutral-500">
                      QR Key: {record.qrKey}
                    </p>
                  </div>
                </div>

                {/* Tabel Spesifikasi Data Resmi */}
                <dl className="mt-2 divide-y divide-neutral-100 text-xs sm:text-[13px]">
                  <DetailRow label="Nomor Ijazah" value={record.nomorIjazah} mono />
                  <DetailRow label="Tempat, Tanggal Lahir" value={record.ttl} />
                  <DetailRow label="Alamat" value={record.alamat} />
                  <DetailRow label="Pengcab" value={record.pengcab} />
                  <DetailRow label="Tingkat Sabuk" value={record.tingkatSabuk || record.sabuk} />
                  <DetailRow label="Tanggal Ujian" value={record.tanggalUjian} />
                  <DetailRow
                    label="Dikeluarkan & Tanggal"
                    value={
                      record.dikeluarkan || record.padaTanggal
                        ? `${record.dikeluarkan || '-'}${record.padaTanggal ? `, ${record.padaTanggal}` : ''}`
                        : '-'
                    }
                  />
                </dl>

                {/* Tombol Dokumen PDF */}
                <div className="mt-6 border-t border-neutral-100 pt-5">
                  {pdfOpenUrl ? (
                    <a
                      href={pdfOpenUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-red-800 px-5 text-sm font-semibold text-white hover:bg-red-900"
                    >
                      <FileText className="h-4 w-4" />
                      Lihat / Unduh PDF Ijazah
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  ) : (
                    <p className="rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3 text-center text-xs text-neutral-600">
                      Tautan PDF ijazah Google Drive belum ditautkan pada data ini.
                    </p>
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
  );
};

interface DetailRowProps {
  label: string;
  value: string;
  mono?: boolean;
}

const DetailRow: React.FC<DetailRowProps> = ({ label, value, mono }) => (
  <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
    <dt className="shrink-0 font-medium text-neutral-500">{label}</dt>
    <dd
      className={`text-left font-semibold text-neutral-950 sm:text-right ${
        mono ? 'font-mono text-xs tabular-nums' : ''
      }`}
    >
      {value || '-'}
    </dd>
  </div>
);

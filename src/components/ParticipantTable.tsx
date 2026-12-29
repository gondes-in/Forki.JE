import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  FileDown,
  FileSpreadsheet,
  Loader2,
  Plus,
  Printer,
  QrCode,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { CsvParticipantInput, EventDoc, Participant } from '../types';
import {
  mapCertificateSpreadsheetRow,
  resolveCertificateBarcodeValue,
} from '../lib/certificateUtils';
import { paginateArray } from '../lib/listPagination';
import { parseSpreadsheetFile } from '../lib/spreadsheetParser';
import { buildCertificatesXlsxBytes, triggerXlsxDownload } from '../lib/xlsxExporter';
import { PaginationBar } from './PaginationBar';

export type ParticipantFilter = 'all' | 'queue' | 'pending' | 'printed' | 'downloaded';

interface ParticipantTableProps {
  event: EventDoc;
  queueCount: number;
  downloadedCount: number;
  items: Participant[];
  filter: ParticipantFilter;
  pageNumber: number;
  pageSize: number;
  totalItemsCount: number | null;
  hasMore: boolean;
  supportsDirectPageJump: boolean;
  isLoading: boolean;
  isAdmin: boolean;
  onChangeFilter: (next: ParticipantFilter) => void;
  onGoToPage: (page: number) => void;
  onChangePageSize: (nextSize: number) => void;
  onSearchServer: (text: string) => Promise<void>;
  onClearSearch: () => void;
  isSearchActive: boolean;
  activeSearchQuery?: string;
  onSelectForPrint: (participant: Participant) => void;
  onOpenBarcodeCard: (participants: Participant[]) => void;
  onRequestResetStatus: (participant: Participant) => void;
  onRequestDelete: (participant: Participant) => void;
  onImportParticipants?: (
    rows: CsvParticipantInput[],
    onProgress: (done: number, total: number) => void
  ) => Promise<void>;
  onSeedDemoParticipants?: () => Promise<void>;
  onExportCsv?: () => Promise<void>;
  onExportXlsx?: () => Promise<void>;
  onDownloadAllPdf?: () => Promise<void>;
  onStatusMessage?: (msg: string) => void;
  isExporting?: boolean;
  isDownloadingPdf?: boolean;
  pdfProgress?: { done: number; total: number } | null;
}

export const ParticipantTable: React.FC<ParticipantTableProps> = ({
  event,
  queueCount,
  downloadedCount,
  items,
  filter,
  pageNumber,
  pageSize,
  totalItemsCount,
  hasMore,
  supportsDirectPageJump,
  isLoading,
  isAdmin,
  onChangeFilter,
  onGoToPage,
  onChangePageSize,
  onSearchServer,
  onClearSearch,
  isSearchActive,
  activeSearchQuery = '',
  onSelectForPrint,
  onOpenBarcodeCard,
  onRequestResetStatus,
  onRequestDelete,
  onImportParticipants,
  onSeedDemoParticipants,
  onExportCsv,
  onExportXlsx,
  onDownloadAllPdf,
  onStatusMessage,
  isExporting = false,
  isDownloadingPdf = false,
  pdfProgress = null,
}) => {
  const [queryText, setQueryText] = useState('');
  const [searchPage, setSearchPage] = useState(1);
  const [seedingDemo, setSeedingDemo] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const tableSectionRef = useRef<HTMLDivElement | null>(null);

  const total = Math.max(0, event.totalParticipants);
  const printed = Math.max(0, event.printedCount);
  const pending = Math.max(0, total - printed);
  const downloaded = Math.max(downloadedCount, event.downloadedCount);

  useEffect(() => {
    setSearchPage(1);
  }, [activeSearchQuery, filter, pageSize, isSearchActive]);

  const filteredSearchItems = useMemo(() => {
    if (!isSearchActive) return [];
    if (filter === 'all') return items;
    return items.filter((p) => {
      if (filter === 'printed') return p.isPrinted;
      if (filter === 'pending') return !p.isPrinted;
      if (filter === 'downloaded') return p.isDownloaded;
      if (filter === 'queue') return p.printQueueStatus === 'waiting';
      return true;
    });
  }, [isSearchActive, items, filter]);

  const searchPaginated = useMemo(
    () => paginateArray(filteredSearchItems, searchPage, pageSize),
    [filteredSearchItems, searchPage, pageSize]
  );

  const displayedItems = isSearchActive ? searchPaginated.items : items;

  const fallbackBrowseTotal = useMemo(() => {
    if (filter === 'printed') return printed;
    if (filter === 'pending') return pending;
    if (filter === 'downloaded') return downloaded;
    if (filter === 'queue') return queueCount;
    return total;
  }, [filter, printed, pending, downloaded, queueCount, total]);

  const effectiveBrowseTotal =
    typeof totalItemsCount === 'number'
      ? totalItemsCount
      : Math.max(fallbackBrowseTotal, (pageNumber - 1) * pageSize + items.length);

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = queryText.trim();
    if (!cleaned) {
      onClearSearch();
      return;
    }
    setSearchPage(1);
    await onSearchServer(cleaned);
  };

  const handleClearSearchClick = () => {
    setQueryText('');
    setSearchPage(1);
    onClearSearch();
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportParticipants) return;
    setImportError(null);
    setImporting(true);
    setImportProgress(null);
    try {
      const rawRows = await parseSpreadsheetFile(file);
      const mapped = rawRows
        .map((r) => mapCertificateSpreadsheetRow(r))
        .filter((x): x is CsvParticipantInput => Boolean(x));
      if (!mapped.length) {
        throw new Error(
          'Tidak ada baris sertifikat valid. Mendukung Format Sertifikat (Kode / Barcode, Nama Peserta, Asal Instansi, Kategori Lomba, Predikat / Juara, Nomor Sertifikat, Nama Event, Penyelenggara) maupun Format Ijazah / UKT (Nomor Ijazah, Nama, Alamat, Tanggal Ujian, Pengcab, Sabuk, Kyu, Dikeluarkan, Pada Tanggal).'
        );
      }
      setImportProgress({ done: 0, total: mapped.length });
      await onImportParticipants(mapped, (done, totalRows) => {
        setImportProgress({ done, total: totalRows });
      });
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Gagal mengimpor file CSV / Excel.');
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  const handleDownloadTemplateXlsx = () => {
    const bytes = buildCertificatesXlsxBytes([], { isTemplate: true });
    triggerXlsxDownload(bytes, 'Template_Import_Sertifikat.xlsx');
    onStatusMessage?.('Template Excel (.xlsx) Data Sertifikat 8 kolom berhasil diunduh.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Data Sertifikat</h1>
          <p className="mt-1 text-sm text-slate-600">
            Menampilkan {pageSize} sertifikat per halaman (ekspor &amp; impor berisi daftar lengkap seluruh sertifikat).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.txt,.xlsx,.xls,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
          {displayedItems.length > 0 && (
            <button
              type="button"
              onClick={() => onOpenBarcodeCard(displayedItems)}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:border-[#1E3A5F] hover:bg-[#1E3A5F]/10 hover:text-[#1E3A5F] active:bg-[#1E3A5F] active:text-white active:border-[#1E3A5F] whitespace-nowrap shrink-0"
            >
              <QrCode className="h-4 w-4" aria-hidden="true" />
              Kartu Barcode ({displayedItems.length})
            </button>
          )}
          {isAdmin && onImportParticipants && (
            <>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={importing}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:border-[#1E3A5F] hover:bg-[#1E3A5F]/10 hover:text-[#1E3A5F] active:bg-[#1E3A5F] active:text-white active:border-[#1E3A5F] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {importing ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Upload className="h-4 w-4" aria-hidden="true" />
                )}
                {importProgress
                  ? `${importProgress.done}/${importProgress.total}`
                  : 'Impor CSV / Excel'}
              </button>
              <button
                type="button"
                onClick={handleDownloadTemplateXlsx}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:border-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 active:bg-emerald-700 active:text-white active:border-emerald-700 whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                Template Excel
              </button>
            </>
          )}
          {onDownloadAllPdf && (
            <button
              type="button"
              onClick={() => void onDownloadAllPdf()}
              disabled={isDownloadingPdf || isExporting || total === 0}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 text-xs font-semibold text-white hover:bg-[#162C49] active:bg-[#0E1F36] disabled:opacity-55 whitespace-nowrap shrink-0"
              title="Unduh seluruh sertifikat dalam satu file PDF ukuran A4 landscape"
            >
              {isDownloadingPdf ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <FileDown className="h-4 w-4" aria-hidden="true" />
              )}
              {isDownloadingPdf && pdfProgress
                ? `PDF ${pdfProgress.done}/${pdfProgress.total}`
                : isDownloadingPdf
                  ? 'Menyiapkan PDF…'
                  : 'Unduh Semua PDF (A4)'}
            </button>
          )}
          {onExportXlsx && (
            <button
              type="button"
              onClick={() => void onExportXlsx()}
              disabled={isExporting || isDownloadingPdf || total === 0}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-emerald-700/30 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-900 hover:border-emerald-700 hover:bg-emerald-600 hover:text-white active:bg-emerald-700 active:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isExporting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              )}
              Ekspor Excel (.xlsx)
            </button>
          )}
          {onExportCsv && (
            <button
              type="button"
              onClick={() => void onExportCsv()}
              disabled={isExporting || isDownloadingPdf || total === 0}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:border-[#1E3A5F] hover:bg-[#1E3A5F]/10 hover:text-[#1E3A5F] active:bg-[#1E3A5F] active:text-white active:border-[#1E3A5F] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isExporting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
              Ekspor CSV
            </button>
          )}
        </div>
      </div>

      {importError && (
        <div
          role="alert"
          className="flex flex-wrap items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-2">
            <p>{importError}</p>
            {importError.includes('PANDUAN_SCHEMA_SERTIFIKAT_SUPABASE.txt') && (
              <a
                href="/PANDUAN_SCHEMA_SERTIFIKAT_SUPABASE.txt"
                download="PANDUAN_SCHEMA_SERTIFIKAT_SUPABASE.txt"
                className="inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-100"
              >
                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                Unduh PANDUAN_SCHEMA_SERTIFIKAT_SUPABASE.txt
              </a>
            )}
          </div>
        </div>
      )}

      {/* Real-time 4-metric KPI summary strip */}
      <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Antrian Cetak</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#1E3A5F] tabular-nums">
            {queueCount.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Sudah Dicetak</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
            {printed.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Belum Dicetak</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-amber-700 tabular-nums">
            {pending.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Sudah Unduh PDF</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#9A742B] tabular-nums">
            {downloaded.toLocaleString('id-ID')}
          </p>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div
        ref={tableSectionRef}
        className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
      >
        <form onSubmit={(e) => void handleSearchSubmit(e)} className="flex w-full gap-2 lg:max-w-lg">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              value={queryText}
              onChange={(e) => {
                const val = e.target.value;
                setQueryText(val);
                if (!val.trim() && isSearchActive) {
                  onClearSearch();
                }
              }}
              placeholder="Cari Kode, No. Sertifikat, Nama, Instansi, Kategori, Juara…"
              className={`h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 sm:text-sm ${
                queryText ? 'pr-9' : 'pr-3'
              }`}
              aria-label="Cari sertifikat peserta"
            />
            {queryText && (
              <button
                type="button"
                onClick={handleClearSearchClick}
                aria-label="Hapus pencarian sertifikat"
                title="Hapus pencarian"
                className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="inline-flex h-10 items-center justify-center rounded-lg bg-[#1E3A5F] px-4 text-xs font-semibold text-white hover:bg-[#162C49] whitespace-nowrap shrink-0"
          >
            Cari
          </button>
          {isSearchActive && (
            <button
              type="button"
              onClick={handleClearSearchClick}
              className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Reset
            </button>
          )}
        </form>

        <div className="inline-flex flex-wrap items-center gap-1 self-start rounded-lg bg-slate-100 p-1">
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: 'queue', label: 'Antrian Cetak' },
              { id: 'pending', label: 'Belum Cetak' },
              { id: 'printed', label: 'Sudah Cetak' },
              { id: 'downloaded', label: 'Unduh PDF' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeFilter(item.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                filter === item.id
                  ? 'bg-[#1E3A5F] text-white shadow-sm'
                  : 'text-slate-600 hover:bg-[#1E3A5F]/10 hover:text-[#1E3A5F] active:bg-[#1E3A5F] active:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {!isLoading && isSearchActive && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1E3A5F]/20 bg-[#1E3A5F]/5 px-3.5 py-2 text-xs text-slate-700">
          <p>
            Hasil pencarian{' '}
            {activeSearchQuery ? (
              <>
                untuk <strong className="text-[#1E3A5F]">"{activeSearchQuery}"</strong>
              </>
            ) : null}
            :{' '}
            <strong className="font-mono text-slate-900 tabular-nums">
              {filteredSearchItems.length.toLocaleString('id-ID')}
            </strong>{' '}
            sertifikat ditemukan
            {filter !== 'all' ? ' (pada filter aktif)' : ''}.
          </p>
          <button
            type="button"
            onClick={handleClearSearchClick}
            className="font-semibold text-[#1E3A5F] hover:underline"
          >
            Tampilkan semua halaman
          </button>
        </div>
      )}

      {/* Data Grid */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {isLoading ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-10 animate-pulse rounded-md bg-slate-100" />
            ))}
          </div>
        ) : displayedItems.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-700">
              {total === 0
                ? 'Belum ada data sertifikat di acara ini.'
                : 'Tidak ada data sertifikat yang cocok dengan pencarian atau filter.'}
            </p>
            {total === 0 && isAdmin && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                {onImportParticipants && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={importing}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A5F] px-5 text-sm font-semibold text-white hover:bg-[#162C49] disabled:opacity-60"
                  >
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    Impor CSV / Excel Sertifikat
                  </button>
                )}
                {onSeedDemoParticipants && (
                  <button
                    type="button"
                    disabled={seedingDemo}
                    onClick={() => {
                      setSeedingDemo(true);
                      void onSeedDemoParticipants().finally(() => setSeedingDemo(false));
                    }}
                    className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#1E3A5F]/30 bg-white px-4 text-sm font-semibold text-[#1E3A5F] hover:bg-slate-50 disabled:opacity-60"
                  >
                    {seedingDemo ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    )}
                    Buat 2 Contoh Sertifikat
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Mobile & Tablet (< lg): distinct bordered card per participant, zero horizontal scroll */}
            <div className="space-y-3 bg-slate-100/90 p-2.5 sm:p-3.5 lg:hidden">
              {displayedItems.map((p) => (
                <article
                  key={p.barcodeKey}
                  className="space-y-3 rounded-xl border border-slate-300 bg-white p-3.5 shadow-xs transition-shadow hover:border-slate-400 hover:shadow-sm sm:p-4"
                >
                  <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-[11px] font-semibold text-[#9A742B] tabular-nums break-all">
                        {resolveCertificateBarcodeValue(p)}
                      </p>
                      <h3 className="mt-0.5 text-sm font-bold leading-snug text-slate-900 break-words">
                        {p.name}
                      </h3>
                      {(p.award || p.certificateNumber) && (
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums break-words">
                          {[p.award, p.certificateNumber].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0">
                      {p.printQueueStatus === 'waiting' ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-[#1E3A5F]/20 bg-[#1E3A5F]/10 px-2 py-1 text-[10px] font-semibold text-[#1E3A5F]">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          Antrian
                        </span>
                      ) : p.isPrinted ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Dicetak ({p.printCount}x)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-700">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          Belum
                        </span>
                      )}
                    </div>
                  </div>

                  <dl className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg border border-slate-200/80 bg-slate-50/75 p-2.5 text-xs">
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Instansi &amp; Kategori
                      </dt>
                      <dd className="mt-0.5 text-slate-700 break-words">
                        {[p.institution, p.category].filter(Boolean).join(' · ') || '—'}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Unduh PDF
                      </dt>
                      <dd className={`mt-0.5 ${p.isDownloaded ? 'font-semibold text-[#9A742B]' : 'text-slate-500'}`}>
                        {p.isDownloaded ? `Sudah (${p.downloadCount}x)` : 'Belum'}
                      </dd>
                    </div>
                    {(p.eventName || p.organizer) && (
                      <div className="col-span-2 min-w-0 border-t border-slate-200/70 pt-2">
                        <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                          Event &amp; Penyelenggara
                        </dt>
                        <dd className="mt-0.5 text-slate-700 break-words">
                          {[p.eventName, p.organizer].filter(Boolean).join(' · ')}
                        </dd>
                      </div>
                    )}
                  </dl>

                  <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-200 pt-2.5">
                    <button
                      type="button"
                      onClick={() => onSelectForPrint(p)}
                      className="inline-flex h-8 items-center gap-1 rounded-md bg-[#1E3A5F] px-3 text-xs font-semibold text-white hover:bg-[#162C49]"
                    >
                      <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                      Cetak
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenBarcodeCard([p])}
                      className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      aria-label={`Kartu barcode ${p.name}`}
                    >
                      <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                      QR
                    </button>
                    {isAdmin && p.isPrinted && (
                      <button
                        type="button"
                        onClick={() => onRequestResetStatus(p)}
                        className="inline-flex h-8 items-center rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Reset
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => onRequestDelete(p)}
                        className="inline-flex h-8 items-center justify-center rounded-md border border-red-200 bg-red-50/70 px-2.5 text-red-700 hover:bg-red-600 hover:text-white"
                        aria-label={`Hapus ${p.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>

            {/* Desktop (>= lg): full-width table */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b-2 border-slate-300 bg-slate-100 text-xs font-bold text-slate-700">
                <tr>
                  <th className="px-4 py-3 whitespace-nowrap">Kode Barcode</th>
                  <th className="px-4 py-3 whitespace-nowrap">Nama Peserta</th>
                  <th className="px-4 py-3 whitespace-nowrap">Instansi &amp; Kategori</th>
                  <th className="px-4 py-3 whitespace-nowrap">Event &amp; Penyelenggara</th>
                  <th className="px-4 py-3 whitespace-nowrap">Status Cetak</th>
                  <th className="px-4 py-3 whitespace-nowrap">Unduh PDF</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {displayedItems.map((p) => (
                  <tr key={p.barcodeKey} className="odd:bg-white even:bg-slate-50/60 transition-colors hover:bg-slate-100/80">
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {resolveCertificateBarcodeValue(p)}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{p.name}</p>
                      <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {[p.award, p.certificateNumber].filter(Boolean).join(' · ') || '—'}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {[p.institution, p.category].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="px-4 py-3">
                      {p.eventName || p.organizer ? (
                        <>
                          <p className="text-xs font-medium text-slate-900">
                            {p.eventName || '—'}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {p.organizer || '—'}
                          </p>
                        </>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {p.printQueueStatus === 'waiting' ? (
                        <div className="flex flex-col">
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E3A5F]">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            Antrian Cetak
                          </span>
                          {p.printQueuedAt && (
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              {p.printQueuedAt}
                            </span>
                          )}
                        </div>
                      ) : p.isPrinted ? (
                        <div className="flex flex-col">
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Dicetak ({p.printCount}x)
                          </span>
                          {(p.printedAt || p.printedBy) && (
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              {p.printedAt}
                              {p.printedAt && p.printedBy ? ' · ' : ''}
                              {p.printedBy}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          Belum Dicetak
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {p.isDownloaded ? (
                        <div className="flex flex-col">
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#9A742B]">
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            Sudah ({p.downloadCount}x)
                          </span>
                          {p.downloadedAt && (
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              {p.downloadedAt}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">Belum</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectForPrint(p)}
                          className="inline-flex h-8 items-center gap-1 rounded-md bg-[#1E3A5F] px-2.5 text-xs font-semibold text-white hover:bg-[#162C49]"
                          title="Pratinjau & cetak sertifikat"
                        >
                          <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                          Cetak
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenBarcodeCard([p])}
                          className="inline-flex h-8 items-center justify-center rounded-md border border-slate-300 bg-white px-2 text-slate-700 hover:bg-slate-50"
                          title="Lihat kartu barcode & QR"
                          aria-label={`Kartu barcode ${p.name}`}
                        >
                          <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        {isAdmin && p.isPrinted && (
                          <button
                            type="button"
                            onClick={() => onRequestResetStatus(p)}
                            className="inline-flex h-8 items-center rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Reset
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => onRequestDelete(p)}
                            className="inline-flex h-8 items-center justify-center rounded-md border border-slate-300 bg-white px-2 text-red-700 hover:bg-red-50"
                            title="Hapus peserta"
                            aria-label={`Hapus ${p.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}

        {/* Pagination footer */}
        {isSearchActive ? (
          <PaginationBar
            currentPage={searchPaginated.meta.currentPage}
            pageSize={pageSize}
            totalItems={filteredSearchItems.length}
            itemLabel="hasil sertifikat"
            accent="navy"
            isLoading={isLoading}
            supportsDirectPageJump={true}
            onPageChange={(next) => {
              setSearchPage(next);
              tableSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }}
            onPageSizeChange={(nextSize) => {
              setSearchPage(1);
              onChangePageSize(nextSize);
            }}
          />
        ) : (
          <PaginationBar
            currentPage={pageNumber}
            pageSize={pageSize}
            totalItems={effectiveBrowseTotal}
            itemLabel="sertifikat"
            accent="navy"
            isLoading={isLoading}
            supportsDirectPageJump={supportsDirectPageJump}
            hasMoreOverride={hasMore}
            onPageChange={(next) => {
              onGoToPage(next);
              tableSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }}
            onPageSizeChange={onChangePageSize}
          />
        )}
      </div>
    </div>
  );
};

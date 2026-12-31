import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CheckSquare,
  Clock,
  Download,
  Eye,
  FileDown,
  FileSpreadsheet,
  Folder,
  FolderOpen,
  FolderPlus,
  Loader2,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Search,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { CertificateConfig, CsvParticipantInput, EventDoc, Participant } from '../types';
import {
  type CertificateOrientation,
  DEFAULT_CERT_CONFIG,
  downloadCertificatePdf,
  renderCertificateToCanvas,
} from '../lib/certificateRenderer';
import {
  mapCertificateSpreadsheetRow,
  resolveCertificateBarcodeValue,
} from '../lib/certificateUtils';
import { paginateArray } from '../lib/listPagination';
import { parseSpreadsheetFile } from '../lib/spreadsheetParser';
import { buildCertificatesXlsxBytes, triggerXlsxDownload } from '../lib/xlsxExporter';
import { GoogleDriveTemplatePickerModal } from './GoogleDriveTemplatePickerModal';
import { PaginationBar } from './PaginationBar';

export type ParticipantFilter = 'all' | 'queue' | 'pending' | 'printed' | 'downloaded';

interface ParticipantTableProps {
  event: EventDoc;
  certConfig?: CertificateConfig;
  queueCount: number;
  downloadedCount: number;
  items: Participant[];
  allItems?: Participant[];
  isLoadingAllItems?: boolean;
  customEventFolders?: string[];
  onCreateEventFolder?: (name: string) => { ok: boolean; error?: string };
  onRenameEventFolder?: (
    oldName: string,
    newName: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteEventFolder?: (
    folderName: string,
    mode: 'unassign' | 'delete-participants'
  ) => Promise<void>;
  onDeleteParticipantsBulk?: (participants: Participant[]) => void | Promise<void>;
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
  onSaveParticipant?: (input: CsvParticipantInput, existingBarcodeKey?: string) => Promise<Participant>;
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

const EMPTY_CERT_FORM: CsvParticipantInput = {
  barcode: '',
  certificateNumber: '',
  name: '',
  ttl: '',
  institution: '',
  category: '',
  award: '',
  eventName: '',
  organizer: '',
};

export const ParticipantTable: React.FC<ParticipantTableProps> = ({
  event,
  certConfig = DEFAULT_CERT_CONFIG,
  queueCount,
  downloadedCount,
  items,
  allItems = [],
  isLoadingAllItems = false,
  customEventFolders = [],
  onCreateEventFolder,
  onRenameEventFolder,
  onDeleteEventFolder,
  onDeleteParticipantsBulk,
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
  onSaveParticipant,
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
  const ALL_FOLDER = '__all__';
  const UNGROUPED_FOLDER = '__ungrouped__';

  const [queryText, setQueryText] = useState('');
  const [searchPage, setSearchPage] = useState(1);
  const [folderPage, setFolderPage] = useState(1);
  const [activeFolder, setActiveFolder] = useState<string>(ALL_FOLDER);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [folderModal, setFolderModal] = useState<{
    mode: 'create' | 'rename';
    oldName?: string;
    name: string;
    error: string | null;
    submitting: boolean;
  } | null>(null);
  const [deleteFolderModal, setDeleteFolderModal] = useState<{
    folderName: string;
    count: number;
    submitting: boolean;
  } | null>(null);

  const [seedingDemo, setSeedingDemo] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [previewParticipant, setPreviewParticipant] = useState<Participant | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [previewOrientation, setPreviewOrientation] = useState<CertificateOrientation>('portrait');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [downloadingSinglePdf, setDownloadingSinglePdf] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingParticipant, setEditingParticipant] = useState<Participant | null>(null);
  const [editForm, setEditForm] = useState<CsvParticipantInput>(EMPTY_CERT_FORM);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [driveImportOpen, setDriveImportOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const tableSectionRef = useRef<HTMLDivElement | null>(null);

  const total = Math.max(0, event.totalParticipants);
  const printed = Math.max(0, event.printedCount);
  const pending = Math.max(0, total - printed);
  const downloaded = Math.max(downloadedCount, event.downloadedCount);

  const folderSourceItems = allItems.length > 0 ? allItems : items;

  const { eventFoldersList, ungroupedCount, allFolderNames } = useMemo(() => {
    const map = new Map<string, { name: string; count: number; printedCount: number }>();
    const addFolder = (raw: string) => {
      const clean = raw.replace(/\s+/g, ' ').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!map.has(key)) {
        map.set(key, { name: clean, count: 0, printedCount: 0 });
      }
    };
    customEventFolders.forEach(addFolder);
    let ungrouped = 0;
    for (const row of folderSourceItems) {
      const clean = (row.eventName || '').replace(/\s+/g, ' ').trim();
      if (!clean) {
        ungrouped += 1;
        continue;
      }
      const key = clean.toLowerCase();
      if (!map.has(key)) {
        map.set(key, { name: clean, count: 0, printedCount: 0 });
      }
      const entry = map.get(key)!;
      entry.count += 1;
      if (row.isPrinted) entry.printedCount += 1;
    }
    const list = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'id'));
    return {
      eventFoldersList: list,
      ungroupedCount: ungrouped,
      allFolderNames: list.map((f) => f.name),
    };
  }, [folderSourceItems, customEventFolders]);

  useEffect(() => {
    setSearchPage(1);
    setFolderPage(1);
  }, [activeSearchQuery, filter, pageSize, isSearchActive, activeFolder]);

  useEffect(() => {
    setSelectedKeys((prev) => {
      if (prev.size === 0) return prev;
      const valid = new Set(folderSourceItems.map((r) => r.barcodeKey));
      const next = new Set<string>();
      prev.forEach((k) => {
        if (valid.has(k)) next.add(k);
      });
      return next.size === prev.size ? prev : next;
    });
  }, [folderSourceItems]);

  useEffect(() => {
    if (!previewParticipant) {
      setPreviewDataUrl(null);
      return;
    }
    let cancelled = false;
    setLoadingPreview(true);
    const canvas = document.createElement('canvas');
    void renderCertificateToCanvas(canvas, certConfig, previewParticipant)
      .then((orientation) => {
        if (cancelled) return;
        setPreviewOrientation(orientation);
        setPreviewDataUrl(canvas.toDataURL('image/png', 1.0));
      })
      .finally(() => {
        if (!cancelled) setLoadingPreview(false);
      });
    return () => {
      cancelled = true;
    };
  }, [previewParticipant, certConfig]);

  const openCreateModal = () => {
    setEditingParticipant(null);
    const defaultEventName =
      activeFolder !== ALL_FOLDER && activeFolder !== UNGROUPED_FOLDER
        ? activeFolder
        : certConfig.eventName || '';
    setEditForm({
      ...EMPTY_CERT_FORM,
      eventName: defaultEventName,
      organizer: certConfig.cityAndDate || '',
    });
    setEditError(null);
    setEditModalOpen(true);
  };

  const openEditModal = (p: Participant) => {
    setEditingParticipant(p);
    setEditForm({
      barcode: p.barcode || p.certificateNumber || '',
      certificateNumber: p.certificateNumber || p.barcode || '',
      name: p.name || '',
      ttl: p.ttl || '',
      institution: p.institution || '',
      category: p.category || '',
      award: p.award || '',
      eventName: p.eventName || '',
      organizer: p.organizer || '',
    });
    setEditError(null);
    setEditModalOpen(true);
  };

  const handleSaveEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveParticipant) return;
    const cleanName = editForm.name.trim();
    const cleanCode = (editForm.certificateNumber || editForm.barcode).trim();
    if (!cleanName || !cleanCode) {
      setEditError('Nama Lengkap dan Nomor Sertifikat / Kode wajib diisi.');
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    try {
      const saved = await onSaveParticipant(
        {
          ...editForm,
          name: cleanName,
          certificateNumber: editForm.certificateNumber.trim() || cleanCode,
          barcode: editForm.barcode.trim() || cleanCode,
        },
        editingParticipant?.barcodeKey
      );
      if (previewParticipant?.barcodeKey === saved.barcodeKey) {
        setPreviewParticipant(saved);
      }
      setEditModalOpen(false);
      setEditingParticipant(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Gagal menyimpan data sertifikat.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handlePreviewDownloadPdf = async () => {
    if (!previewParticipant) return;
    setDownloadingSinglePdf(true);
    try {
      await downloadCertificatePdf(certConfig, previewParticipant);
      onStatusMessage?.(`PDF sertifikat "${previewParticipant.name}" berhasil diunduh.`);
    } finally {
      setDownloadingSinglePdf(false);
    }
  };

  const isFolderMode = activeFolder !== ALL_FOLDER;

  const folderFilteredItems = useMemo(() => {
    if (!isFolderMode) return [];
    const base = isSearchActive ? items : folderSourceItems;
    const byFolder = base.filter((p) => {
      const evName = (p.eventName || '').replace(/\s+/g, ' ').trim();
      if (activeFolder === UNGROUPED_FOLDER) return !evName;
      return evName.toLowerCase() === activeFolder.toLowerCase();
    });
    if (filter === 'all') return byFolder;
    return byFolder.filter((p) => {
      if (filter === 'printed') return p.isPrinted;
      if (filter === 'pending') return !p.isPrinted;
      if (filter === 'downloaded') return p.isDownloaded;
      if (filter === 'queue') return p.printQueueStatus === 'waiting';
      return true;
    });
  }, [isFolderMode, isSearchActive, items, folderSourceItems, activeFolder, filter]);

  const folderPaginated = useMemo(
    () => paginateArray(folderFilteredItems, folderPage, pageSize),
    [folderFilteredItems, folderPage, pageSize]
  );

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

  const displayedItems = isFolderMode
    ? folderPaginated.items
    : isSearchActive
      ? searchPaginated.items
      : items;

  const selectedParticipants = useMemo(
    () => folderSourceItems.filter((p) => selectedKeys.has(p.barcodeKey)),
    [folderSourceItems, selectedKeys]
  );

  const allDisplayedSelected =
    displayedItems.length > 0 && displayedItems.every((p) => selectedKeys.has(p.barcodeKey));

  const toggleSelectKey = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSelectDisplayed = () => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allDisplayedSelected) {
        displayedItems.forEach((p) => next.delete(p.barcodeKey));
      } else {
        displayedItems.forEach((p) => next.add(p.barcodeKey));
      }
      return next;
    });
  };

  const handleSubmitFolderModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderModal) return;
    const clean = folderModal.name.replace(/\s+/g, ' ').trim();
    if (!clean) {
      setFolderModal((prev) => (prev ? { ...prev, error: 'Nama folder event wajib diisi.' } : prev));
      return;
    }
    if (folderModal.mode === 'create') {
      const res = onCreateEventFolder?.(clean);
      if (res && !res.ok) {
        setFolderModal((prev) => (prev ? { ...prev, error: res.error || 'Gagal membuat folder.' } : prev));
        return;
      }
      setActiveFolder(clean);
      setFolderModal(null);
      return;
    }
    if (!folderModal.oldName || !onRenameEventFolder) {
      setFolderModal(null);
      return;
    }
    setFolderModal((prev) => (prev ? { ...prev, submitting: true, error: null } : prev));
    try {
      const res = await onRenameEventFolder(folderModal.oldName, clean);
      if (!res.ok) {
        setFolderModal((prev) =>
          prev ? { ...prev, submitting: false, error: res.error || 'Gagal mengubah nama folder.' } : prev
        );
        return;
      }
      if (activeFolder.toLowerCase() === folderModal.oldName.toLowerCase()) {
        setActiveFolder(clean);
      }
      setFolderModal(null);
    } catch (err) {
      setFolderModal((prev) =>
        prev
          ? {
              ...prev,
              submitting: false,
              error: err instanceof Error ? err.message : 'Gagal mengubah nama folder.',
            }
          : prev
      );
    }
  };

  const handleConfirmDeleteFolder = async (mode: 'unassign' | 'delete-participants') => {
    if (!deleteFolderModal || !onDeleteEventFolder) return;
    setDeleteFolderModal((prev) => (prev ? { ...prev, submitting: true } : prev));
    try {
      await onDeleteEventFolder(deleteFolderModal.folderName, mode);
      if (activeFolder.toLowerCase() === deleteFolderModal.folderName.toLowerCase()) {
        setActiveFolder(mode === 'unassign' && deleteFolderModal.count > 0 ? UNGROUPED_FOLDER : ALL_FOLDER);
      }
      setDeleteFolderModal(null);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Gagal menghapus folder event.');
      setDeleteFolderModal(null);
    }
  };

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

  const processImportFile = async (file: File) => {
    if (!onImportParticipants) return;
    setImportError(null);
    setImporting(true);
    setImportProgress(null);
    try {
      const rawRows = await parseSpreadsheetFile(file);
      const activeTargetEvent =
        activeFolder !== ALL_FOLDER && activeFolder !== UNGROUPED_FOLDER ? activeFolder : '';
      const rawMapped = rawRows
        .map((r) => mapCertificateSpreadsheetRow(r))
        .filter((x): x is CsvParticipantInput => Boolean(x));
      const mapped = activeTargetEvent
        ? rawMapped.map((r) => ({ ...r, eventName: activeTargetEvent }))
        : rawMapped;
      if (!mapped.length) {
        throw new Error(
          'Tidak ada baris sertifikat valid. Mendukung Format 9 Kolom Sertifikat (Nomor Sertifikat / Ijazah, Nama Peserta, Tempat / Tanggal Lahir, Pengcab / Instansi, Sabuk / Kategori, Kyu / Predikat, Tanggal Ujian / Event, Dikeluarkan / Penyelenggara, Kode / Barcode) maupun Format Ijazah / UKT.'
        );
      }
      setImportProgress({ done: 0, total: mapped.length });
      await onImportParticipants(mapped, (done, totalRows) => {
        setImportProgress({ done, total: totalRows });
      });
      onStatusMessage?.(
        activeTargetEvent
          ? `${mapped.length.toLocaleString('id-ID')} data sertifikat berhasil diimpor ke folder "${activeTargetEvent}".`
          : `${mapped.length.toLocaleString('id-ID')} data sertifikat berhasil diimpor.`
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Gagal mengimpor file CSV / Excel.');
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processImportFile(file);
  };

  const handleDownloadTemplateXlsx = () => {
    const bytes = buildCertificatesXlsxBytes([], { isTemplate: true });
    triggerXlsxDownload(bytes, 'Template_Import_Sertifikat.xlsx');
    onStatusMessage?.('Template Excel (.xlsx) Data Sertifikat 9 kolom berhasil diunduh.');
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
          {isAdmin && onSaveParticipant && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#1E3A5F]/30 bg-white px-3.5 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Tambah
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
                onClick={() => setDriveImportOpen(true)}
                disabled={importing}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#1E3A5F]/30 bg-[#1E3A5F]/8 px-3.5 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F]/15 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <FolderOpen className="h-4 w-4" aria-hidden="true" />
                Ambil dari Drive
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

      {/* Folder Event Otomatis dari Database */}
      {(onCreateEventFolder || eventFoldersList.length > 0 || ungroupedCount > 0) && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-950">
                <Folder className="h-4 w-4 text-[#1E3A5F]" aria-hidden="true" />
                Folder Event Sertifikat
                {isLoadingAllItems && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" aria-hidden="true" />
                )}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Otomatis dikelompokkan dari kolom Event di database. Klik folder untuk melihat, mengubah nama, menambah data, atau menghapus.
              </p>
            </div>
            {isAdmin && onCreateEventFolder && (
              <button
                type="button"
                onClick={() =>
                  setFolderModal({ mode: 'create', name: '', error: null, submitting: false })
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:border-[#1E3A5F] hover:bg-slate-50 whitespace-nowrap"
              >
                <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Folder Baru
              </button>
            )}
          </div>

          <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            <button
              type="button"
              onClick={() => setActiveFolder(ALL_FOLDER)}
              className={`flex items-center gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors ${
                activeFolder === ALL_FOLDER
                  ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                  : 'border-slate-200 bg-slate-50/70 text-slate-800 hover:border-slate-300 hover:bg-white'
              }`}
            >
              <FolderOpen
                className={`h-4 w-4 shrink-0 ${
                  activeFolder === ALL_FOLDER ? 'text-white' : 'text-slate-500'
                }`}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold">Semua Event</p>
                <p
                  className={`text-[11px] tabular-nums ${
                    activeFolder === ALL_FOLDER ? 'text-slate-200' : 'text-slate-500'
                  }`}
                >
                  {folderSourceItems.length.toLocaleString('id-ID')} sertifikat
                </p>
              </div>
            </button>

            {eventFoldersList.map((folder) => {
              const isActive = activeFolder.toLowerCase() === folder.name.toLowerCase();
              return (
                <div
                  key={folder.name}
                  className={`flex items-center gap-2 rounded-lg border px-3.5 py-2.5 transition-colors ${
                    isActive
                      ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                      : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveFolder(folder.name)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <Folder
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? 'text-amber-300' : 'text-amber-600'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold">{folder.name}</p>
                      <p
                        className={`truncate text-[11px] tabular-nums ${
                          isActive ? 'text-slate-200' : 'text-slate-500'
                        }`}
                      >
                        {folder.count.toLocaleString('id-ID')} sertifikat
                        {folder.printedCount > 0 ? ` · ${folder.printedCount} cetak` : ''}
                      </p>
                    </div>
                  </button>
                  {isAdmin && (onRenameEventFolder || onDeleteEventFolder) && (
                    <div className="flex shrink-0 items-center gap-1">
                      {onRenameEventFolder && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFolderModal({
                              mode: 'rename',
                              oldName: folder.name,
                              name: folder.name,
                              error: null,
                              submitting: false,
                            });
                          }}
                          title={`Ubah nama folder ${folder.name}`}
                          aria-label={`Ubah nama folder ${folder.name}`}
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
                            isActive
                              ? 'text-slate-200 hover:bg-white/15 hover:text-white'
                              : 'text-slate-400 hover:bg-slate-200/70 hover:text-slate-900'
                          }`}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {onDeleteEventFolder && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteFolderModal({
                              folderName: folder.name,
                              count: folder.count,
                              submitting: false,
                            });
                          }}
                          title={`Hapus folder ${folder.name}`}
                          aria-label={`Hapus folder ${folder.name}`}
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
                            isActive
                              ? 'text-red-200 hover:bg-red-500/30 hover:text-white'
                              : 'text-slate-400 hover:bg-red-50 hover:text-red-700'
                          }`}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {ungroupedCount > 0 && (
              <button
                type="button"
                onClick={() => setActiveFolder(UNGROUPED_FOLDER)}
                className={`flex items-center gap-3 rounded-lg border border-dashed px-3.5 py-3 text-left transition-colors ${
                  activeFolder === UNGROUPED_FOLDER
                    ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                    : 'border-slate-300 bg-slate-50/50 text-slate-700 hover:border-slate-400 hover:bg-white'
                }`}
              >
                <Folder
                  className={`h-4 w-4 shrink-0 ${
                    activeFolder === UNGROUPED_FOLDER ? 'text-slate-200' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold">Tanpa Event</p>
                  <p
                    className={`text-[11px] tabular-nums ${
                      activeFolder === UNGROUPED_FOLDER ? 'text-slate-200' : 'text-slate-500'
                    }`}
                  >
                    {ungroupedCount.toLocaleString('id-ID')} sertifikat
                  </p>
                </div>
              </button>
            )}
          </div>
        </div>
      )}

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
        {isFolderMode && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 bg-slate-50 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2 text-xs">
              <FolderOpen className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              <span className="truncate font-bold text-slate-900">
                {activeFolder === UNGROUPED_FOLDER ? 'Tanpa Event' : activeFolder}
              </span>
              <span className="text-slate-500 tabular-nums">
                ({folderFilteredItems.length.toLocaleString('id-ID')} sertifikat)
              </span>
            </div>
            {isAdmin && (
              <div className="flex flex-wrap items-center gap-1.5">
                {onSaveParticipant && (
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="inline-flex h-8 items-center gap-1 rounded-md bg-[#1E3A5F] px-2.5 text-[11px] font-semibold text-white hover:bg-[#162C49] whitespace-nowrap"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    Tambah Sertifikat
                  </button>
                )}
                {onImportParticipants && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={importing}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap"
                  >
                    <Upload className="h-3 w-3" aria-hidden="true" />
                    Impor ke Folder
                  </button>
                )}
                {activeFolder !== UNGROUPED_FOLDER && onRenameEventFolder && (
                  <button
                    type="button"
                    onClick={() =>
                      setFolderModal({
                        mode: 'rename',
                        oldName: activeFolder,
                        name: activeFolder,
                        error: null,
                        submitting: false,
                      })
                    }
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap"
                  >
                    <Pencil className="h-3 w-3" aria-hidden="true" />
                    Ubah Nama
                  </button>
                )}
                {activeFolder !== UNGROUPED_FOLDER && onDeleteEventFolder && (
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteFolderModal({
                        folderName: activeFolder,
                        count: folderFilteredItems.length,
                        submitting: false,
                      })
                    }
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 text-[11px] font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    Hapus Folder
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {isAdmin && onDeleteParticipantsBulk && displayedItems.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2 text-xs text-slate-600">
            <button
              type="button"
              onClick={toggleSelectDisplayed}
              className="inline-flex items-center gap-1.5 font-semibold text-slate-700 hover:text-slate-950"
            >
              {allDisplayedSelected ? (
                <CheckSquare className="h-4 w-4 text-[#1E3A5F]" aria-hidden="true" />
              ) : (
                <Square className="h-4 w-4 text-slate-400" aria-hidden="true" />
              )}
              {allDisplayedSelected
                ? 'Batal Pilih Halaman Ini'
                : `Pilih Semua di Halaman (${displayedItems.length})`}
            </button>
            <div className="flex flex-wrap items-center gap-2">
              {selectedParticipants.length > 0 && (
                <>
                  <span className="tabular-nums text-slate-700">
                    Dipilih:{' '}
                    <strong className="font-semibold text-slate-950">
                      {selectedParticipants.length}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedKeys(new Set())}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-800"
                  >
                    Bersihkan
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteParticipantsBulk(selectedParticipants)}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 text-[11px] font-semibold text-red-700 hover:bg-red-600 hover:text-white whitespace-nowrap"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    Hapus Terpilih ({selectedParticipants.length})
                  </button>
                </>
              )}
            </div>
          </div>
        )}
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
                  <>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={importing}
                      className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1E3A5F] px-5 text-sm font-semibold text-white hover:bg-[#162C49] disabled:opacity-60 whitespace-nowrap"
                    >
                      <Upload className="h-4 w-4" aria-hidden="true" />
                      Impor CSV / Excel Sertifikat
                    </button>
                    <button
                      type="button"
                      onClick={() => setDriveImportOpen(true)}
                      disabled={importing}
                      className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#1E3A5F]/30 bg-[#1E3A5F]/8 px-4 text-sm font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F]/15 disabled:opacity-60 whitespace-nowrap"
                    >
                      <FolderOpen className="h-4 w-4" aria-hidden="true" />
                      Ambil dari Drive
                    </button>
                  </>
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
                    {isAdmin && onDeleteParticipantsBulk && (
                      <button
                        type="button"
                        onClick={() => toggleSelectKey(p.barcodeKey)}
                        aria-label={`Pilih ${p.name}`}
                        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white"
                      >
                        {selectedKeys.has(p.barcodeKey) ? (
                          <CheckSquare className="h-4 w-4 text-[#1E3A5F]" aria-hidden="true" />
                        ) : (
                          <Square className="h-4 w-4 text-slate-400" aria-hidden="true" />
                        )}
                      </button>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-[11px] font-semibold text-[#9A742B] tabular-nums break-all">
                        {p.certificateNumber || resolveCertificateBarcodeValue(p)}
                      </p>
                      <h3 className="mt-0.5 text-sm font-bold leading-snug text-slate-900 break-words">
                        {p.name}
                      </h3>
                      {p.barcode &&
                        p.certificateNumber &&
                        p.barcode !== p.certificateNumber && (
                          <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums break-all">
                            Kode: {p.barcode}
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
                    <div className="col-span-2 min-w-0 border-b border-slate-200/70 pb-2">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Tempat / Tanggal Lahir
                      </dt>
                      <dd className={`mt-0.5 break-words ${p.ttl ? 'font-medium text-slate-800' : 'italic text-slate-400'}`}>
                        {p.ttl || 'Belum diisi'}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Pengcab / Instansi
                      </dt>
                      <dd className="mt-0.5 text-slate-700 break-words">
                        {p.institution || '—'}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Sabuk / Kategori
                      </dt>
                      <dd className="mt-0.5 text-slate-700 break-words">
                        {p.category || '—'}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Kyu / Predikat
                      </dt>
                      <dd className="mt-0.5 font-medium text-slate-800 break-words">
                        {p.award || '—'}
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
                    <div className="min-w-0 border-t border-slate-200/70 pt-2">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Tanggal Ujian / Event
                      </dt>
                      <dd className="mt-0.5 text-slate-700 break-words">
                        {p.eventName || '—'}
                      </dd>
                    </div>
                    <div className="min-w-0 border-t border-slate-200/70 pt-2">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Dikeluarkan / Penyelenggara
                      </dt>
                      <dd className="mt-0.5 text-slate-700 break-words">
                        {p.organizer || '—'}
                      </dd>
                    </div>
                  </dl>

                  <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-200 pt-2.5">
                    <button
                      type="button"
                      onClick={() => setPreviewParticipant(p)}
                      className="inline-flex h-8 items-center gap-1 rounded-md bg-[#7D0606] px-2.5 text-xs font-semibold text-white hover:bg-[#5C0404]"
                      aria-label={`Pratinjau sertifikat ${p.name}`}
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      Preview
                    </button>
                    {isAdmin && onSaveParticipant && (
                      <button
                        type="button"
                        onClick={() => openEditModal(p)}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-[#1E3A5F] hover:bg-slate-50 hover:text-[#1E3A5F]"
                        aria-label={`Edit ${p.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit
                      </button>
                    )}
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

            {/* Tablet & Desktop (>= lg): 6-column table-fixed aligned with database & Excel columns, zero horizontal scroll */}
            <div className="hidden lg:block">
              <table className="w-full table-fixed border-collapse text-left text-xs">
              <thead className="border-b-2 border-slate-300 bg-slate-100 text-[11px] font-bold uppercase tracking-wide text-slate-700">
                <tr>
                  {isAdmin && onDeleteParticipantsBulk && (
                    <th className="w-10 px-2 py-3 text-center">
                      <button
                        type="button"
                        onClick={toggleSelectDisplayed}
                        aria-label="Pilih semua baris di halaman"
                      >
                        {allDisplayedSelected ? (
                          <CheckSquare className="h-4 w-4 text-[#1E3A5F]" aria-hidden="true" />
                        ) : (
                          <Square className="h-4 w-4 text-slate-400" aria-hidden="true" />
                        )}
                      </button>
                    </th>
                  )}
                  <th className="w-[17%] px-3 py-3">No. Sertifikat / Kode</th>
                  <th className="w-[20%] px-3 py-3">Nama &amp; Tgl Lahir</th>
                  <th className="w-[17%] px-3 py-3">Pengcab &amp; Sabuk / Kyu</th>
                  <th className="w-[16%] px-3 py-3">Ujian &amp; Dikeluarkan</th>
                  <th className="w-[12%] px-3 py-3">Status</th>
                  <th className="w-[15%] px-3 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {displayedItems.map((p) => (
                  <tr key={p.barcodeKey} className="align-top odd:bg-white even:bg-slate-50/60 transition-colors hover:bg-slate-100/80">
                    {isAdmin && onDeleteParticipantsBulk && (
                      <td className="px-2 py-3 text-center">
                        <button
                          type="button"
                          onClick={() => toggleSelectKey(p.barcodeKey)}
                          aria-label={`Pilih ${p.name}`}
                        >
                          {selectedKeys.has(p.barcodeKey) ? (
                            <CheckSquare className="h-4 w-4 text-[#1E3A5F]" aria-hidden="true" />
                          ) : (
                            <Square className="h-4 w-4 text-slate-400" aria-hidden="true" />
                          )}
                        </button>
                      </td>
                    )}
                    <td className="px-3 py-3 break-words">
                      <p className="font-mono text-[11px] font-semibold text-[#1E3A5F] tabular-nums break-all">
                        {p.certificateNumber || resolveCertificateBarcodeValue(p)}
                      </p>
                      {p.barcode &&
                        p.certificateNumber &&
                        p.barcode !== p.certificateNumber && (
                          <p className="mt-0.5 font-mono text-[10px] text-slate-500 tabular-nums break-all">
                            Kode: {p.barcode}
                          </p>
                        )}
                    </td>
                    <td className="px-3 py-3 break-words">
                      <p className="font-semibold text-slate-900 leading-snug">{p.name}</p>
                      <p className={`mt-0.5 text-[11px] leading-snug ${p.ttl ? 'text-slate-600' : 'italic text-slate-400'}`}>
                        {p.ttl || 'TTL belum diisi'}
                      </p>
                    </td>
                    <td className="px-3 py-3 break-words">
                      <p className="text-xs font-medium text-slate-800 leading-snug">
                        {p.institution || '—'}
                      </p>
                      {(p.category || p.award) && (
                        <p className="mt-0.5 text-[11px] text-slate-600 leading-snug">
                          {[p.category, p.award].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3 break-words">
                      <p className="text-xs font-medium text-slate-800 leading-snug">
                        {p.eventName || '—'}
                      </p>
                      {p.organizer && (
                        <p className="mt-0.5 text-[11px] text-slate-500 leading-snug">
                          {p.organizer}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3 break-words">
                      <div className="space-y-1">
                        {p.printQueueStatus === 'waiting' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E3A5F]">
                            <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                            Antrian Cetak
                          </span>
                        ) : p.isPrinted ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                            Dicetak ({p.printCount}x)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                            <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                            Belum Cetak
                          </span>
                        )}
                        <p className={`text-[11px] tabular-nums ${p.isDownloaded ? 'font-semibold text-[#9A742B]' : 'text-slate-400'}`}>
                          {p.isDownloaded ? `Unduh: ${p.downloadCount}x` : 'Belum unduh'}
                        </p>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setPreviewParticipant(p)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:border-[#7D0606] hover:bg-red-50 hover:text-[#7D0606]"
                          title="Pratinjau sertifikat"
                          aria-label={`Pratinjau sertifikat ${p.name}`}
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        {isAdmin && onSaveParticipant && (
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:border-[#1E3A5F] hover:bg-slate-100 hover:text-[#1E3A5F]"
                            title="Edit data sertifikat"
                            aria-label={`Edit ${p.name}`}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onSelectForPrint(p)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-[#1E3A5F] text-white hover:bg-[#162C49]"
                          title="Cetak sertifikat"
                          aria-label={`Cetak ${p.name}`}
                        >
                          <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenBarcodeCard([p])}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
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
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 bg-white text-red-700 hover:bg-red-50"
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
        {isFolderMode ? (
          <PaginationBar
            currentPage={folderPaginated.meta.currentPage}
            pageSize={pageSize}
            totalItems={folderFilteredItems.length}
            itemLabel="sertifikat di folder"
            accent="navy"
            isLoading={isLoadingAllItems}
            supportsDirectPageJump={true}
            onPageChange={(next) => {
              setFolderPage(next);
              tableSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }}
            onPageSizeChange={(nextSize) => {
              setFolderPage(1);
              onChangePageSize(nextSize);
            }}
          />
        ) : isSearchActive ? (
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

      {/* Certificate Preview Modal (matching Data Anggota KTA Preview) */}
      {previewParticipant && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau Sertifikat Peserta"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2.5 sm:p-4"
        >
          <div className="max-h-[96dvh] w-full max-w-2xl min-w-0 overflow-y-auto overflow-x-hidden rounded-2xl bg-slate-50 p-3 shadow-2xl sm:p-5">
            <div className="mb-2.5 flex items-center justify-between gap-2 sm:mb-4">
              <div className="min-w-0">
                <h3 className="truncate text-xs font-bold text-slate-900 sm:text-sm">
                  Pratinjau Sertifikat — {previewParticipant.name}
                </h3>
                <p className="truncate font-mono text-[11px] text-slate-500">
                  {resolveCertificateBarcodeValue(previewParticipant)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewParticipant(null)}
                aria-label="Tutup pratinjau sertifikat"
                className="shrink-0 rounded-md p-1 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {loadingPreview ? (
              <div className="flex items-center justify-center gap-2 py-16 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-[#1E3A5F]" />
                Menyiapkan pratinjau sertifikat…
              </div>
            ) : previewDataUrl ? (
              <div className="flex justify-center rounded-xl border border-slate-200 bg-white p-2 sm:p-3">
                <img
                  src={previewDataUrl}
                  alt={`Pratinjau sertifikat ${previewParticipant.name}`}
                  className={
                    previewOrientation === 'portrait'
                      ? 'max-h-[72dvh] w-auto max-w-full rounded border border-slate-100 shadow-xs'
                      : 'w-full max-h-[72dvh] object-contain rounded border border-slate-100 shadow-xs'
                  }
                />
              </div>
            ) : null}

            <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3">
              {isAdmin && onSaveParticipant && (
                <button
                  type="button"
                  onClick={() => {
                    const target = previewParticipant;
                    setPreviewParticipant(null);
                    openEditModal(target);
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-[#1E3A5F] hover:text-[#1E3A5F]"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit Data
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const target = previewParticipant;
                  setPreviewParticipant(null);
                  onSelectForPrint(target);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Printer className="h-3.5 w-3.5" />
                Meja Cetak
              </button>
              <button
                type="button"
                disabled={loadingPreview || downloadingSinglePdf}
                onClick={() => void handlePreviewDownloadPdf()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-60"
              >
                {downloadingSinglePdf ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                Unduh PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Certificate Modal */}
      {editModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingParticipant ? 'Edit Data Sertifikat' : 'Tambah Data Sertifikat'}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4"
        >
          <div className="max-h-[94dvh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-6">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 sm:text-base">
                  {editingParticipant ? 'Edit Data Sertifikat' : 'Tambah Data Sertifikat'}
                </h3>
                {editingParticipant && (
                  <p className="truncate font-mono text-[11px] text-slate-500">
                    {editingParticipant.certificateNumber || editingParticipant.barcode}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditModalOpen(false);
                  setEditingParticipant(null);
                }}
                aria-label="Tutup form sertifikat"
                className="shrink-0 rounded-md p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveEditSubmit(e)} className="mt-4 space-y-3.5">
              {editError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {editError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Nama Lengkap Peserta <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={editForm.name}
                    onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Contoh: PUTRI MUSYFIATUL UMAMI"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Nomor Sertifikat / Ijazah <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={editForm.certificateNumber}
                    onChange={(e) =>
                      setEditForm((f) => ({
                        ...f,
                        certificateNumber: e.target.value,
                        barcode: f.barcode || e.target.value,
                      }))
                    }
                    placeholder="Contoh: 77 /071126-JPR/SHINDOKA-JTG/XII/26"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Kode / Barcode Scan
                  </label>
                  <input
                    type="text"
                    value={editForm.barcode}
                    onChange={(e) => setEditForm((f) => ({ ...f, barcode: e.target.value }))}
                    placeholder="Otomatis sama dengan No. Sertifikat"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Tempat / Tanggal Lahir
                  </label>
                  <input
                    type="text"
                    value={editForm.ttl || ''}
                    onChange={(e) => setEditForm((f) => ({ ...f, ttl: e.target.value }))}
                    placeholder="Contoh: JEPARA, 14 JUNI 2011"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Pengcab / Asal Instansi
                  </label>
                  <input
                    type="text"
                    value={editForm.institution}
                    onChange={(e) => setEditForm((f) => ({ ...f, institution: e.target.value }))}
                    placeholder="Contoh: SHINDOKA JEPARA"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Sabuk / Kategori
                  </label>
                  <input
                    type="text"
                    value={editForm.category}
                    onChange={(e) => setEditForm((f) => ({ ...f, category: e.target.value }))}
                    placeholder="Contoh: COKLAT / HIJAU"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Kyu / Predikat
                  </label>
                  <input
                    type="text"
                    value={editForm.award}
                    onChange={(e) => setEditForm((f) => ({ ...f, award: e.target.value }))}
                    placeholder="Contoh: Kyu 2 / Juara 1"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Tanggal Ujian / Event (Folder)
                  </label>
                  <input
                    type="text"
                    list="cert-event-folders-datalist"
                    value={editForm.eventName || ''}
                    onChange={(e) => setEditForm((f) => ({ ...f, eventName: e.target.value }))}
                    placeholder="Contoh: UKT 8 November 2026"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                  <datalist id="cert-event-folders-datalist">
                    {allFolderNames.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Dikeluarkan di / Penyelenggara
                  </label>
                  <input
                    type="text"
                    value={editForm.organizer || ''}
                    onChange={(e) => setEditForm((f) => ({ ...f, organizer: e.target.value }))}
                    placeholder="Contoh: Jepara, 8 Desember 2026"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setEditModalOpen(false);
                    setEditingParticipant(null);
                  }}
                  className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-60"
                >
                  {savingEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {savingEdit ? 'Menyimpan…' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {folderModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                {folderModal.mode === 'create'
                  ? 'Buat Folder Event Baru'
                  : 'Ubah Nama Folder Event'}
              </h3>
              <button
                type="button"
                disabled={folderModal.submitting}
                onClick={() => setFolderModal(null)}
                aria-label="Tutup modal folder"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSubmitFolderModal(e)} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nama Event / Ujian
                </label>
                <input
                  type="text"
                  autoFocus
                  required
                  value={folderModal.name}
                  onChange={(e) =>
                    setFolderModal((prev) =>
                      prev ? { ...prev, name: e.target.value, error: null } : prev
                    )
                  }
                  placeholder="Contoh: Kejurkab Karate Jepara 2026"
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-950 focus:border-[#1E3A5F] focus:outline-none"
                />
                {folderModal.mode === 'rename' && (
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    Seluruh sertifikat di dalam folder &ldquo;{folderModal.oldName}&rdquo; akan ikut diperbarui di database.
                  </p>
                )}
              </div>
              {folderModal.error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-900">
                  {folderModal.error}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={folderModal.submitting}
                  onClick={() => setFolderModal(null)}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={folderModal.submitting}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-50"
                >
                  {folderModal.submitting && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  )}
                  {folderModal.submitting
                    ? 'Menyimpan…'
                    : folderModal.mode === 'create'
                      ? 'Buat Folder'
                      : 'Simpan Nama'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteFolderModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900">Hapus Folder Event</h3>
              <button
                type="button"
                disabled={deleteFolderModal.submitting}
                onClick={() => setDeleteFolderModal(null)}
                aria-label="Tutup modal hapus folder"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs leading-relaxed text-slate-600">
              <p>
                Anda akan menghapus folder{' '}
                <strong className="font-semibold text-slate-950">
                  &ldquo;{deleteFolderModal.folderName}&rdquo;
                </strong>
                .
              </p>
              {deleteFolderModal.count > 0 ? (
                <p>
                  Folder ini berisi{' '}
                  <strong className="font-semibold text-slate-950">
                    {deleteFolderModal.count.toLocaleString('id-ID')} sertifikat
                  </strong>
                  . Pilih tindakan yang diinginkan:
                </p>
              ) : (
                <p>Folder ini sedang kosong dan tidak berisi data sertifikat.</p>
              )}
            </div>
            <div className="mt-5 flex flex-col gap-2">
              {deleteFolderModal.count > 0 ? (
                <>
                  <button
                    type="button"
                    disabled={deleteFolderModal.submitting}
                    onClick={() => void handleConfirmDeleteFolder('unassign')}
                    className="h-10 w-full rounded-lg bg-[#1E3A5F] px-4 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-50"
                  >
                    Hapus Folder Saja (Sertifikat Aman di Tanpa Event)
                  </button>
                  <button
                    type="button"
                    disabled={deleteFolderModal.submitting}
                    onClick={() => void handleConfirmDeleteFolder('delete-participants')}
                    className="h-10 w-full rounded-lg border border-red-300 bg-red-50 px-4 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-50"
                  >
                    Hapus Folder &amp; Seluruh Sertifikat ({deleteFolderModal.count.toLocaleString('id-ID')})
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={deleteFolderModal.submitting}
                  onClick={() => void handleConfirmDeleteFolder('unassign')}
                  className="h-10 w-full rounded-lg bg-red-700 px-4 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                >
                  {deleteFolderModal.submitting ? 'Menghapus…' : 'Hapus Folder'}
                </button>
              )}
              <button
                type="button"
                disabled={deleteFolderModal.submitting}
                onClick={() => setDeleteFolderModal(null)}
                className="h-9 w-full rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
            </div>
          </div>
        </div>
      )}

      {driveImportOpen && onImportParticipants && (
        <GoogleDriveTemplatePickerModal
          title="Ambil Spreadsheet / CSV Sertifikat dari Google Drive"
          targetLabel="Impor Data Sertifikat"
          fileCategory="database"
          onSelectFile={processImportFile}
          onClose={() => setDriveImportOpen(false)}
        />
      )}
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Award,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  FileDown,
  FileSpreadsheet,
  Folder,
  FolderOpen,
  FolderPlus,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  CertificateConfig,
  CsvParticipantInput,
  EventDoc,
  ForkiMember,
  Participant,
} from '../types';
import {
  type CertificateOrientation,
  DEFAULT_CERT_CONFIG,
  downloadCertificatePdf,
  renderCertificateToCanvas,
} from '../lib/certificateRenderer';
import {
  buildCertificateSummary,
  buildMemberLookupByName,
  EMPTY_EVENT_FOLDER_LABEL,
  mergeCustomEventFolders,
  normalizeCertificateEventLabel,
  resolveCertificateMemberContext,
  type CertificateMemberContext,
} from '../lib/certificateSummary';
import {
  mapCertificateSpreadsheetRow,
  resolveCertificateBarcodeValue,
} from '../lib/certificateUtils';
import { isSupabaseMode } from '../lib/firebase';
import { isSupabaseCertSchemaMissingTtl } from '../lib/firestoreService';
import { matchesParticipantSearch, paginateArray } from '../lib/listPagination';
import {
  areAllKeysSelected,
  areSomeKeysSelected,
  pruneSelectionKeys,
  toggleAllVisibleKeys,
  toggleKeySelection,
} from '../lib/selectionUtils';
import { useVirtualList } from '../lib/useVirtualList';
import { parseSpreadsheetFile } from '../lib/spreadsheetParser';
import { buildCertificatesXlsxBytes, triggerXlsxDownload } from '../lib/xlsxExporter';
import { PaginationBar } from './PaginationBar';
import { GoogleDrivePickerModal } from './GoogleDrivePickerModal';

export type ParticipantFilter = 'all' | 'queue' | 'pending' | 'printed' | 'downloaded';

interface ParticipantTableProps {
  event: EventDoc;
  certConfig?: CertificateConfig;
  queueCount: number;
  downloadedCount: number;
  items: Participant[];
  allCertificates?: Participant[];
  members?: ForkiMember[];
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
  onRequestDeleteBatch?: (
    participants: Participant[],
    options: {
      title: string;
      description: string;
      confirmLabel: string;
      contextLabel: string;
      requireText?: string;
      onAfterDelete?: () => void;
    }
  ) => void;
  onSaveParticipant?: (input: CsvParticipantInput, existingBarcodeKey?: string) => Promise<Participant>;
  onRenameFolder?: (
    oldFolderLabel: string,
    newFolderName: string,
    participants: Participant[]
  ) => Promise<{ updated: number; failed: number }>;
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
  allCertificates = [],
  members = [],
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
  onRequestDeleteBatch,
  onSaveParticipant,
  onRenameFolder,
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
  const [viewMode, setViewMode] = useState<'all' | 'event' | 'perguruan' | 'region'>('all');
  const [selectedEvent, setSelectedEvent] = useState<string>('ALL');
  const [selectedPerguruan, setSelectedPerguruan] = useState<string>('ALL');
  const [selectedRegion, setSelectedRegion] = useState<string>('ALL');
  const [crossPage, setCrossPage] = useState(1);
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
  const [driveOpen, setDriveOpen] = useState(false);
  const [copiedSchemaSql, setCopiedSchemaSql] = useState(false);
  const [createFolderModalOpen, setCreateFolderModalOpen] = useState(false);
  const [newFolderNameInput, setNewFolderNameInput] = useState('');
  const [createFolderError, setCreateFolderError] = useState<string | null>(null);
  const [renameFolderTarget, setRenameFolderTarget] = useState<{
    label: string;
    count: number;
  } | null>(null);
  const [renameFolderInput, setRenameFolderInput] = useState('');
  const [renameFolderError, setRenameFolderError] = useState<string | null>(null);
  const [renamingFolder, setRenamingFolder] = useState(false);
  const [importPreviewOpen, setImportPreviewOpen] = useState(false);
  const [pendingImportRows, setPendingImportRows] = useState<CsvParticipantInput[]>([]);
  const [pendingImportFileName, setPendingImportFileName] = useState<string>('');
  const [pendingImportFolder, setPendingImportFolder] = useState<string | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const selectAllHeaderRef = useRef<HTMLInputElement | null>(null);
  const targetImportFolderRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const tableSectionRef = useRef<HTMLDivElement | null>(null);

  const customFoldersStorageKey = `forki_cert_custom_event_folders_v1:${event.eventId || 'default'}`;

  const readStoredCustomFolders = (storageKey: string): string[] => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return [
        ...new Set(
          parsed
            .map((item) => normalizeCertificateEventLabel(typeof item === 'string' ? item : ''))
            .filter((lbl) => lbl && lbl !== EMPTY_EVENT_FOLDER_LABEL)
        ),
      ];
    } catch {
      return [];
    }
  };

  const [customFolders, setCustomFolders] = useState<string[]>(() =>
    readStoredCustomFolders(customFoldersStorageKey)
  );

  useEffect(() => {
    setCustomFolders(readStoredCustomFolders(customFoldersStorageKey));
  }, [customFoldersStorageKey]);

  const persistCustomFolders = (nextFolders: string[]) => {
    const cleaned = [
      ...new Set(
        nextFolders
          .map((item) => normalizeCertificateEventLabel(item))
          .filter((lbl) => lbl && lbl !== EMPTY_EVENT_FOLDER_LABEL)
      ),
    ];
    setCustomFolders(cleaned);
    try {
      window.localStorage.setItem(customFoldersStorageKey, JSON.stringify(cleaned));
    } catch {
      // Ignore storage quota errors
    }
  };

  const recapSource = useMemo(
    () => (allCertificates.length > 0 ? allCertificates : items),
    [allCertificates, items]
  );

  const summary = useMemo(
    () => buildCertificateSummary(recapSource, members),
    [recapSource, members]
  );

  const memberLookupIndex = useMemo(
    () => buildMemberLookupByName(members),
    [members]
  );

  const liveEditGroupPreview = useMemo(() => {
    if (!editModalOpen) return null;
    return resolveCertificateMemberContext(
      {
        name: editForm.name,
        nameLower: editForm.name.toLowerCase(),
        ttl: editForm.ttl || '',
        institution: editForm.institution,
        organizer: editForm.organizer || '',
        eventName: editForm.eventName || '',
      },
      memberLookupIndex
    );
  }, [editModalOpen, editForm, memberLookupIndex]);

  const folderDetails = useMemo(
    () => mergeCustomEventFolders(summary.eventDetails, customFolders),
    [summary.eventDetails, customFolders]
  );

  const activeFolder = useMemo(
    () =>
      selectedEvent !== 'ALL'
        ? folderDetails.find((ev) => ev.label === selectedEvent) || null
        : null,
    [folderDetails, selectedEvent]
  );

  const namedRegionDetails = useMemo(
    () => summary.regionDetails.filter((r) => r.label !== 'BELUM DIISI' && r.label !== 'LAINNYA'),
    [summary.regionDetails]
  );

  const displayRegionCount =
    namedRegionDetails.length > 0 ? namedRegionDetails.length : summary.regionDetails.length;
  const topRegion = namedRegionDetails[0] || summary.regionDetails[0] || null;

  const total = Math.max(0, event.totalParticipants, summary.total);
  const printed = Math.max(0, event.printedCount, summary.printed);
  const pending = Math.max(0, total - printed);
  const downloaded = Math.max(downloadedCount, event.downloadedCount, summary.downloaded);
  const ttlPct = summary.total > 0 ? Math.round((summary.withTtl / summary.total) * 100) : 0;

  const hasCrossFilter =
    selectedEvent !== 'ALL' || selectedPerguruan !== 'ALL' || selectedRegion !== 'ALL';
  const hasAnyActiveFilter =
    hasCrossFilter || filter !== 'all' || isSearchActive || queryText.trim().length > 0;

  const resolveDisplayParticipant = (p: Participant): {
    participant: Participant;
    ctx: CertificateMemberContext | undefined;
  } => {
    const ctx = summary.contextByKey.get(p.barcodeKey);
    const resolvedTtl = (p.ttl || ctx?.ttl || '').trim();
    const participant =
      resolvedTtl && resolvedTtl !== p.ttl ? { ...p, ttl: resolvedTtl } : p;
    return { participant, ctx };
  };

  useEffect(() => {
    setSearchPage(1);
    setCrossPage(1);
  }, [activeSearchQuery, filter, pageSize, isSearchActive, selectedEvent, selectedPerguruan, selectedRegion]);

  useEffect(() => {
    if (selectedEvent !== 'ALL' && !folderDetails.some((ev) => ev.label === selectedEvent)) {
      setSelectedEvent('ALL');
    }
    if (selectedPerguruan !== 'ALL' && !summary.perguruanDetails.some((p) => p.label === selectedPerguruan)) {
      setSelectedPerguruan('ALL');
    }
    if (selectedRegion !== 'ALL' && !summary.regionDetails.some((r) => r.label === selectedRegion)) {
      setSelectedRegion('ALL');
    }
  }, [folderDetails, summary.perguruanDetails, summary.regionDetails, selectedEvent, selectedPerguruan, selectedRegion]);

  const resolvedPreviewParticipant = useMemo(() => {
    if (!previewParticipant) return null;
    const ctx = summary.contextByKey.get(previewParticipant.barcodeKey);
    const resolvedTtl = (previewParticipant.ttl || ctx?.ttl || '').trim();
    return resolvedTtl && resolvedTtl !== previewParticipant.ttl
      ? { ...previewParticipant, ttl: resolvedTtl }
      : previewParticipant;
  }, [previewParticipant, summary.contextByKey]);

  useEffect(() => {
    if (!resolvedPreviewParticipant) {
      setPreviewDataUrl(null);
      return;
    }
    let cancelled = false;
    setLoadingPreview(true);
    const canvas = document.createElement('canvas');
    void renderCertificateToCanvas(canvas, certConfig, resolvedPreviewParticipant)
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
  }, [resolvedPreviewParticipant, certConfig]);

  const openCreateFolderModal = () => {
    setNewFolderNameInput('');
    setCreateFolderError(null);
    setCreateFolderModalOpen(true);
  };

  const handleCreateFolderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeCertificateEventLabel(newFolderNameInput);
    if (!newFolderNameInput.trim() || normalized === EMPTY_EVENT_FOLDER_LABEL) {
      setCreateFolderError('Nama folder / event wajib diisi.');
      return;
    }
    if (!customFolders.includes(normalized)) {
      persistCustomFolders([...customFolders, normalized]);
    }
    setSelectedEvent(normalized);
    setCrossPage(1);
    setCreateFolderModalOpen(false);
    setNewFolderNameInput('');
    setCreateFolderError(null);
    onStatusMessage?.(`Folder event "${normalized}" dibuat dan siap menerima data sertifikat.`);
  };

  const handleRemoveCustomFolder = (label: string) => {
    persistCustomFolders(customFolders.filter((item) => item !== label));
    if (selectedEvent === label) {
      setSelectedEvent('ALL');
    }
    onStatusMessage?.(`Folder kosong "${label}" dihapus.`);
  };

  const openRenameFolderModal = (label: string, count: number) => {
    if (label === EMPTY_EVENT_FOLDER_LABEL) return;
    setRenameFolderTarget({ label, count });
    setRenameFolderInput(label);
    setRenameFolderError(null);
  };

  const handleRenameFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameFolderTarget) return;
    const rawNewName = renameFolderInput.trim().replace(/\s+/g, ' ');
    const normalizedNew = normalizeCertificateEventLabel(rawNewName);
    if (!rawNewName || normalizedNew === EMPTY_EVENT_FOLDER_LABEL) {
      setRenameFolderError('Nama folder baru wajib diisi.');
      return;
    }
    if (normalizedNew === renameFolderTarget.label) {
      setRenameFolderTarget(null);
      return;
    }
    const oldLabel = renameFolderTarget.label;
    const targets = getParticipantsInFolder(oldLabel);
    setRenamingFolder(true);
    setRenameFolderError(null);
    try {
      if (targets.length > 0) {
        if (!onRenameFolder) {
          throw new Error('Fungsi ubah nama folder tidak tersedia.');
        }
        const res = await onRenameFolder(oldLabel, rawNewName, targets);
        if (res.failed > 0 && res.updated === 0) {
          throw new Error('Gagal memperbarui nama folder pada data sertifikat.');
        }
      }
      if (customFolders.includes(oldLabel)) {
        const replaced = customFolders.map((item) => (item === oldLabel ? normalizedNew : item));
        persistCustomFolders(replaced);
      } else if (targets.length === 0) {
        persistCustomFolders([...customFolders, normalizedNew]);
      }
      if (selectedEvent === oldLabel) {
        setSelectedEvent(normalizedNew);
        setCrossPage(1);
      }
      if (targets.length === 0) {
        onStatusMessage?.(`Nama folder "${oldLabel}" diubah menjadi "${normalizedNew}".`);
      }
      setRenameFolderTarget(null);
    } catch (err) {
      setRenameFolderError(err instanceof Error ? err.message : 'Gagal mengubah nama folder.');
    } finally {
      setRenamingFolder(false);
    }
  };

  const getParticipantsInFolder = (folderLabel: string): Participant[] =>
    recapSource.filter((p) => {
      const ctx = summary.contextByKey.get(p.barcodeKey);
      return (ctx?.eventLabel || EMPTY_EVENT_FOLDER_LABEL) === folderLabel;
    });

  const handleDeleteFolder = (folderLabel: string, count: number) => {
    if (count === 0) {
      if (folderLabel !== EMPTY_EVENT_FOLDER_LABEL) {
        handleRemoveCustomFolder(folderLabel);
      }
      return;
    }
    if (!onRequestDeleteBatch) return;
    const targets = getParticipantsInFolder(folderLabel);
    if (targets.length === 0) return;
    onRequestDeleteBatch(targets, {
      title: `Hapus Folder "${folderLabel}"?`,
      description: `Tindakan ini akan menghapus seluruh ${targets.length.toLocaleString('id-ID')} sertifikat di dalam folder "${folderLabel}" secara permanen beserta folder kustomnya.`,
      confirmLabel: `Hapus Folder (${targets.length})`,
      contextLabel: `folder "${folderLabel}"`,
      requireText: 'HAPUS',
      onAfterDelete: () => {
        if (customFolders.includes(folderLabel)) {
          persistCustomFolders(customFolders.filter((item) => item !== folderLabel));
        }
        if (selectedEvent === folderLabel) {
          setSelectedEvent('ALL');
        }
        setSelectedKeys((prev) => {
          const next = new Set(prev);
          for (const t of targets) next.delete(t.barcodeKey);
          return next;
        });
      },
    });
  };

  const handleDeleteSelected = () => {
    if (!onRequestDeleteBatch || selectedKeys.size === 0) return;
    const byKey = new Map<string, Participant>();
    for (const p of recapSource) byKey.set(p.barcodeKey, p);
    for (const p of displayedItems) byKey.set(p.barcodeKey, p);
    const targets = [...selectedKeys]
      .map((k) => byKey.get(k))
      .filter((p): p is Participant => Boolean(p));
    if (targets.length === 0) return;
    onRequestDeleteBatch(targets, {
      title: `Hapus ${targets.length.toLocaleString('id-ID')} Sertifikat Terpilih?`,
      description: `Sebanyak ${targets.length.toLocaleString('id-ID')} data sertifikat yang Anda pilih akan dihapus permanen.`,
      confirmLabel: `Hapus Terpilih (${targets.length})`,
      contextLabel: `${targets.length} sertifikat terpilih`,
      requireText: targets.length > 5 ? 'HAPUS' : undefined,
      onAfterDelete: () => setSelectedKeys(new Set()),
    });
  };

  const handleDeleteAllCertificates = () => {
    if (!onRequestDeleteBatch) return;
    if (selectedEvent !== 'ALL') {
      const folderCount = activeFolder?.count ?? getParticipantsInFolder(selectedEvent).length;
      handleDeleteFolder(selectedEvent, folderCount);
      return;
    }
    if (recapSource.length === 0) return;
    onRequestDeleteBatch(recapSource, {
      title: 'Hapus Semua Sertifikat?',
      description: `Seluruh ${recapSource.length.toLocaleString('id-ID')} data sertifikat pada event "${event.title}" akan dihapus secara permanen dan tidak dapat dibatalkan.`,
      confirmLabel: `Hapus Semua (${recapSource.length})`,
      contextLabel: `semua sertifikat (${event.title})`,
      requireText: 'HAPUS',
      onAfterDelete: () => setSelectedKeys(new Set()),
    });
  };

  const openCreateModal = (presetEventName?: string) => {
    setEditingParticipant(null);
    const normalizedPreset =
      typeof presetEventName === 'string' &&
      presetEventName.trim() &&
      presetEventName !== EMPTY_EVENT_FOLDER_LABEL
        ? presetEventName.trim()
        : '';
    const defaultFolderEvent =
      normalizedPreset ||
      (selectedEvent !== 'ALL' && selectedEvent !== EMPTY_EVENT_FOLDER_LABEL
        ? selectedEvent
        : certConfig.eventName || '');
    setEditForm({
      ...EMPTY_CERT_FORM,
      eventName: defaultFolderEvent,
      organizer: certConfig.cityAndDate || '',
    });
    setEditError(null);
    setEditModalOpen(true);
  };

  const openEditModal = (p: Participant) => {
    const { participant: resolved } = resolveDisplayParticipant(p);
    setEditingParticipant(resolved);
    setEditForm({
      barcode: resolved.barcode || resolved.certificateNumber || '',
      certificateNumber: resolved.certificateNumber || resolved.barcode || '',
      name: resolved.name || '',
      ttl: resolved.ttl || '',
      institution: resolved.institution || '',
      category: resolved.category || '',
      award: resolved.award || '',
      eventName: resolved.eventName || '',
      organizer: resolved.organizer || '',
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
    if (!resolvedPreviewParticipant) return;
    setDownloadingSinglePdf(true);
    try {
      await downloadCertificatePdf(certConfig, resolvedPreviewParticipant);
      onStatusMessage?.(`PDF sertifikat "${resolvedPreviewParticipant.name}" berhasil diunduh.`);
    } finally {
      setDownloadingSinglePdf(false);
    }
  };

  const crossFilteredItems = useMemo(() => {
    if (!hasCrossFilter) return [];
    const activeQuery = (isSearchActive ? activeSearchQuery : queryText).trim();
    return recapSource.filter((p) => {
      if (filter === 'printed' && !p.isPrinted) return false;
      if (filter === 'pending' && p.isPrinted) return false;
      if (filter === 'downloaded' && !p.isDownloaded) return false;
      if (filter === 'queue' && p.printQueueStatus !== 'waiting') return false;

      const ctx = summary.contextByKey.get(p.barcodeKey);
      if (selectedEvent !== 'ALL' && ctx?.eventLabel !== selectedEvent) return false;
      if (selectedPerguruan !== 'ALL' && ctx?.perguruan !== selectedPerguruan) return false;
      if (selectedRegion !== 'ALL' && ctx?.regionLabel !== selectedRegion) return false;

      if (activeQuery) {
        const candidate = ctx?.ttl && !p.ttl ? { ...p, ttl: ctx.ttl } : p;
        return matchesParticipantSearch(candidate, activeQuery);
      }
      return true;
    });
  }, [
    hasCrossFilter,
    recapSource,
    filter,
    selectedEvent,
    selectedPerguruan,
    selectedRegion,
    summary.contextByKey,
    isSearchActive,
    activeSearchQuery,
    queryText,
  ]);

  const crossPaginated = useMemo(
    () => paginateArray(crossFilteredItems, crossPage, pageSize),
    [crossFilteredItems, crossPage, pageSize]
  );

  useEffect(() => {
    if (hasCrossFilter && crossPaginated.meta.currentPage !== crossPage) {
      setCrossPage(crossPaginated.meta.currentPage);
    }
  }, [hasCrossFilter, crossPaginated.meta.currentPage, crossPage]);

  const filteredSearchItems = useMemo(() => {
    if (!isSearchActive || hasCrossFilter) return [];
    if (filter === 'all') return items;
    return items.filter((p) => {
      if (filter === 'printed') return p.isPrinted;
      if (filter === 'pending') return !p.isPrinted;
      if (filter === 'downloaded') return p.isDownloaded;
      if (filter === 'queue') return p.printQueueStatus === 'waiting';
      return true;
    });
  }, [isSearchActive, hasCrossFilter, items, filter]);

  const searchPaginated = useMemo(
    () => paginateArray(filteredSearchItems, searchPage, pageSize),
    [filteredSearchItems, searchPage, pageSize]
  );

  const rawDisplayedItems = hasCrossFilter
    ? crossPaginated.items
    : isSearchActive
      ? searchPaginated.items
      : items;

  const displayedRows = useMemo(
    () =>
      rawDisplayedItems.map((p) => {
        const ctx = summary.contextByKey.get(p.barcodeKey);
        const resolvedTtl = (p.ttl || ctx?.ttl || '').trim();
        const participant =
          resolvedTtl && resolvedTtl !== p.ttl ? { ...p, ttl: resolvedTtl } : p;
        return { participant, ctx };
      }),
    [rawDisplayedItems, summary.contextByKey]
  );

  const displayedItems = useMemo(
    () => displayedRows.map((row) => row.participant),
    [displayedRows]
  );

  const visibleKeys = useMemo(
    () => displayedItems.map((p) => p.barcodeKey),
    [displayedItems]
  );

  const allVisibleSelected = useMemo(
    () => areAllKeysSelected(selectedKeys, visibleKeys),
    [selectedKeys, visibleKeys]
  );

  const someVisibleSelected = useMemo(
    () => areSomeKeysSelected(selectedKeys, visibleKeys),
    [selectedKeys, visibleKeys]
  );

  useEffect(() => {
    if (selectAllHeaderRef.current) {
      selectAllHeaderRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  useEffect(() => {
    if (selectedKeys.size === 0) return;
    const valid = new Set<string>();
    for (const p of recapSource) valid.add(p.barcodeKey);
    for (const p of displayedItems) valid.add(p.barcodeKey);
    setSelectedKeys((prev) => {
      const pruned = pruneSelectionKeys(prev, valid);
      return pruned.size === prev.size ? prev : pruned;
    });
  }, [recapSource, displayedItems, selectedKeys.size]);

  // Virtual scrolling activates automatically when viewing > 20 rows (scales smoothly to 10,000+ rows)
  const desktopVirtual = useVirtualList({
    totalCount: displayedRows.length,
    itemHeight: 82,
    overscan: 6,
    threshold: 20,
    defaultViewportHeight: 620,
  });

  const mobileVirtual = useVirtualList({
    totalCount: displayedRows.length,
    itemHeight: 248,
    overscan: 4,
    threshold: 16,
    defaultViewportHeight: 580,
  });

  const visibleDesktopRows = useMemo(
    () => displayedRows.slice(desktopVirtual.window.startIndex, desktopVirtual.window.endIndex),
    [displayedRows, desktopVirtual.window.startIndex, desktopVirtual.window.endIndex]
  );

  const visibleMobileRows = useMemo(
    () => displayedRows.slice(mobileVirtual.window.startIndex, mobileVirtual.window.endIndex),
    [displayedRows, mobileVirtual.window.startIndex, mobileVirtual.window.endIndex]
  );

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
    setCrossPage(1);
    if (!hasCrossFilter) {
      await onSearchServer(cleaned);
    }
  };

  const handleClearSearchClick = () => {
    setQueryText('');
    setSearchPage(1);
    setCrossPage(1);
    if (isSearchActive) {
      onClearSearch();
    }
  };

  const handleResetAllFilters = () => {
    setQueryText('');
    setSelectedEvent('ALL');
    setSelectedPerguruan('ALL');
    setSelectedRegion('ALL');
    setSearchPage(1);
    setCrossPage(1);
    if (filter !== 'all') {
      onChangeFilter('all');
    }
    if (isSearchActive) {
      onClearSearch();
    }
  };

  const triggerFolderImport = (folderLabel: string) => {
    targetImportFolderRef.current =
      folderLabel && folderLabel !== EMPTY_EVENT_FOLDER_LABEL ? folderLabel : null;
    fileInputRef.current?.click();
  };

  const importSpreadsheetFile = async (file: File) => {
    if (!onImportParticipants) return;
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
          'Tidak ada baris sertifikat valid. Mendukung Format 9 Kolom Sertifikat (Nomor Sertifikat / Ijazah, Nama Peserta, Tempat / Tanggal Lahir, Pengcab / Instansi, Sabuk / Kategori, Kyu / Predikat, Tanggal Ujian / Event, Dikeluarkan / Penyelenggara, Kode / Barcode) maupun Format Ijazah / UKT.'
        );
      }
      const explicitFolder = targetImportFolderRef.current;
      targetImportFolderRef.current = null;
      const targetActiveFolder =
        explicitFolder ||
        (selectedEvent !== 'ALL' && selectedEvent !== EMPTY_EVENT_FOLDER_LABEL
          ? selectedEvent
          : '');
      const preparedRows = targetActiveFolder
        ? mapped.map((row) => ({
            ...row,
            eventName: targetActiveFolder,
          }))
        : mapped;

      setPendingImportFolder(targetActiveFolder || null);
      setPendingImportRows(preparedRows);
      setPendingImportFileName(file.name);
      setImportPreviewOpen(true);
    } catch (err) {
      targetImportFolderRef.current = null;
      setImportError(err instanceof Error ? err.message : 'Gagal mengimpor file CSV / Excel.');
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  const confirmAndExecuteImport = async () => {
    if (!onImportParticipants || !pendingImportRows.length) return;
    const importedFolder = pendingImportFolder;
    setImportPreviewOpen(false);
    setImporting(true);
    try {
      setImportProgress({ done: 0, total: pendingImportRows.length });
      await onImportParticipants(pendingImportRows, (done, totalRows) => {
        setImportProgress({ done, total: totalRows });
      });
      if (importedFolder) {
        setSelectedEvent(importedFolder);
        setCrossPage(1);
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Gagal mengimpor data peserta.');
    } finally {
      setImporting(false);
      setImportProgress(null);
      setPendingImportRows([]);
      setPendingImportFileName('');
      setPendingImportFolder(null);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) {
      targetImportFolderRef.current = null;
      return;
    }
    await importSpreadsheetFile(file);
  };

  const handleDownloadTemplateXlsx = () => {
    const bytes = buildCertificatesXlsxBytes([], { isTemplate: true });
    triggerXlsxDownload(bytes, 'Template_Import_Sertifikat.xlsx');
    onStatusMessage?.('Template Excel (.xlsx) Data Sertifikat 9 kolom berhasil diunduh.');
  };

  return (
    <div className="space-y-5">
      {/* Header & Action Bar */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Data Sertifikat</h1>
          <p className="mt-1 text-sm text-slate-600">
            Menampilkan {pageSize} sertifikat per halaman dengan rincian Perguruan, Kecamatan / Kabupaten, dan kelengkapan biodata.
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
              onClick={() => openCreateModal()}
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
                onClick={() => setDriveOpen(true)}
                disabled={importing}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:border-[#1E3A5F] hover:bg-[#1E3A5F]/10 hover:text-[#1E3A5F] active:bg-[#1E3A5F] active:text-white active:border-[#1E3A5F] disabled:opacity-60 whitespace-nowrap shrink-0"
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
          {isAdmin && onDownloadAllPdf && (
            <button
              type="button"
              onClick={() => void onDownloadAllPdf()}
              disabled={isDownloadingPdf || isExporting || total === 0}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 text-xs font-semibold text-white hover:bg-[#162C49] active:bg-[#0E1F36] disabled:opacity-55 whitespace-nowrap shrink-0"
              title="Unduh seluruh sertifikat dalam satu file PDF ukuran A4"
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
          {isAdmin && onExportXlsx && (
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
          {isAdmin && onExportCsv && (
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
          {isAdmin && onRequestDeleteBatch && recapSource.length > 0 && (
            <button
              type="button"
              onClick={handleDeleteAllCertificates}
              disabled={importing || isExporting || isDownloadingPdf}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 text-xs font-semibold text-red-700 hover:border-red-700 hover:bg-red-700 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
              title="Hapus seluruh sertifikat"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {selectedEvent !== 'ALL' ? 'Hapus Isi Folder' : 'Hapus Semua'}
            </button>
          )}
        </div>
      </div>

      {!isAdmin && (
        <div
          role="note"
          className="flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-900"
        >
          <Printer className="h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" />
          <span>
            <strong>Mode Operator Meja Cetak:</strong> Anda dapat mencari, melihat pratinjau,
            mencetak sertifikat, dan menampilkan QR barcode. Tambah, edit, hapus, impor, dan
            ekspor massal dibatasi khusus Admin.
          </span>
        </div>
      )}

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

      {isAdmin && isSupabaseMode() && isSupabaseCertSchemaMissingTtl() && (
        <div
          role="alert"
          data-testid="supabase-missing-ttl-alert"
          className="flex flex-wrap items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3.5 text-xs text-amber-950"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="font-semibold">
              Kolom Tempat / Tanggal Lahir (TTL) belum aktif di database Supabase Anda.
            </p>
            <p className="leading-relaxed text-amber-900">
              Data TTL yang baru diimpor/diedit hanya tersimpan sementara di browser ini dan belum tersimpan di server atau Portal Peserta. Jalankan isi file SQL skema sertifikat di Supabase SQL Editor lalu impor ulang file Excel Anda.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  void fetch('/schema_certificates.sql')
                    .then((res) => res.text())
                    .then((sql) => navigator.clipboard.writeText(sql))
                    .then(() => {
                      setCopiedSchemaSql(true);
                      window.setTimeout(() => setCopiedSchemaSql(false), 3000);
                    })
                    .catch(() => {
                      onStatusMessage?.('Gagal menyalin SQL otomatis. Gunakan tombol Unduh schema_certificates.sql.');
                    });
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-amber-700 px-3 text-[11px] font-semibold text-white hover:bg-amber-800"
              >
                {copiedSchemaSql ? (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copiedSchemaSql ? 'SQL Skema Tersalin!' : 'Salin SQL Skema Sertifikat'}
              </button>
              <a
                href="/schema_certificates.sql"
                download="schema_certificates.sql"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-amber-400 bg-white px-3 text-[11px] font-semibold text-amber-950 hover:bg-amber-100"
              >
                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                Unduh schema_certificates.sql
              </a>
              <a
                href="/PANDUAN_SCHEMA_SERTIFIKAT_SUPABASE.txt"
                download="PANDUAN_SCHEMA_SERTIFIKAT_SUPABASE.txt"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-amber-300 bg-white px-3 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
              >
                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                Panduan (.txt)
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Member-style 4-card Certificate Recap KPI Row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Award className="h-3.5 w-3.5 text-[#1E3A5F]" aria-hidden="true" />
            Total Sertifikat
          </div>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {total.toLocaleString('id-ID')}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {printed.toLocaleString('id-ID')} cetak · {pending.toLocaleString('id-ID')} belum ·{' '}
            {downloaded.toLocaleString('id-ID')} unduh
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Building2 className="h-3.5 w-3.5 text-[#7D0606]" aria-hidden="true" />
            Jumlah Perguruan
          </div>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#7D0606] tabular-nums">
            {summary.perguruanDetails.length.toLocaleString('id-ID')}
          </p>
          <p className="mt-1 truncate text-[11px] text-slate-500">
            {summary.perguruanDetails.length > 0
              ? summary.perguruanDetails
                  .slice(0, 3)
                  .map((p) => p.label)
                  .join(', ')
              : 'Belum ada data'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <MapPin className="h-3.5 w-3.5 text-[#1E3A5F]" aria-hidden="true" />
            Kecamatan / Kabupaten
          </div>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#1E3A5F] tabular-nums">
            {displayRegionCount.toLocaleString('id-ID')}
          </p>
          <p className="mt-1 truncate text-[11px] text-slate-500">
            {topRegion
              ? `Terbanyak: ${topRegion.label} (${topRegion.count.toLocaleString('id-ID')})`
              : 'Belum ada data'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Clock className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            Kelengkapan TTL &amp; Antrian
          </div>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {summary.withTtl.toLocaleString('id-ID')}
            <span className="text-sm font-semibold text-slate-400">
              /{summary.total.toLocaleString('id-ID')}
            </span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {ttlPct}% TTL lengkap · {queueCount.toLocaleString('id-ID')} antrian cetak
          </p>
        </div>
      </div>

      {/* Detailed Perguruan List & Certificate Counts (click card to filter) */}
      {summary.perguruanDetails.length > 0 && viewMode === 'all' && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Rincian Perguruan &amp; Jumlah Sertifikat
              </h2>
              <p className="text-xs text-slate-500">
                Klik perguruan / pengcab untuk memfilter daftar sertifikat di bawah.
              </p>
            </div>
            {selectedPerguruan !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSelectedPerguruan('ALL')}
                className="text-xs font-semibold text-[#7D0606] hover:underline"
              >
                Tampilkan semua
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {summary.perguruanDetails.map((p) => {
              const pct = summary.total > 0 ? Math.round((p.count / summary.total) * 100) : 0;
              const active = selectedPerguruan === p.label;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() =>
                    setSelectedPerguruan((prev) => (prev === p.label ? 'ALL' : p.label))
                  }
                  className={`rounded-lg border p-3 text-left transition-colors ${
                    active
                      ? 'border-[#7D0606] bg-red-50/70 ring-1 ring-[#7D0606]/25'
                      : 'border-slate-200 bg-slate-50/50 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-bold text-slate-900">{p.label}</span>
                    <span className="shrink-0 font-mono text-xs font-bold text-[#7D0606] tabular-nums">
                      {p.count.toLocaleString('id-ID')} sertifikat ({pct}%)
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-[#7D0606]"
                      style={{ width: `${Math.max(4, pct)}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                    {p.printed} cetak · {p.pending} belum · {p.withTtl} TTL
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Folder Event / Kegiatan (klik folder untuk membuka isi sertifikat per-event, atau buat folder baru) */}
      {(folderDetails.length > 0 || isAdmin) && viewMode === 'all' && (
        <section
          className="rounded-xl border border-slate-200 bg-white p-5"
          aria-label="Folder Event Sertifikat"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FolderOpen className="h-4 w-4 text-[#1E3A5F]" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Folder Event / Kegiatan ({folderDetails.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Klik folder event untuk membuka isinya, buat folder baru, atau impor data baru agar nama event terbaca otomatis.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {selectedEvent !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setSelectedEvent('ALL')}
                  className="text-xs font-semibold text-[#1E3A5F] hover:underline"
                >
                  Semua Event ({summary.total.toLocaleString('id-ID')})
                </button>
              )}
              {isAdmin && (
                <button
                  type="button"
                  onClick={openCreateFolderModal}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#1E3A5F]/30 bg-white px-3 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white whitespace-nowrap"
                >
                  <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  Tambah Folder
                </button>
              )}
            </div>
          </div>
          {folderDetails.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-4 py-5 text-center text-xs text-slate-500">
              Belum ada folder event. Klik <span className="font-semibold text-[#1E3A5F]">Tambah Folder</span> atau impor Excel/CSV yang memiliki kolom Event / Tanggal Ujian untuk membentuk folder otomatis.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {folderDetails.map((ev) => {
                const pct = summary.total > 0 ? Math.round((ev.count / summary.total) * 100) : 0;
                const active = selectedEvent === ev.label;
                const FolderIcon = active ? FolderOpen : Folder;
                const canAddToFolder =
                  isAdmin && Boolean(onSaveParticipant) && ev.label !== EMPTY_EVENT_FOLDER_LABEL;
                const canDeleteFolder =
                  isAdmin &&
                  (ev.count === 0
                    ? ev.label !== EMPTY_EVENT_FOLDER_LABEL
                    : Boolean(onRequestDeleteBatch));
                return (
                  <div
                    key={ev.label}
                    className={`flex flex-col justify-between rounded-lg border p-3 transition-colors ${
                      active
                        ? 'border-[#1E3A5F] bg-[#1E3A5F]/5 ring-1 ring-[#1E3A5F]/30'
                        : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedEvent((prev) => (prev === ev.label ? 'ALL' : ev.label))
                      }
                      className="w-full text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2">
                          <FolderIcon
                            className={`h-4 w-4 shrink-0 ${
                              active ? 'text-[#1E3A5F]' : 'text-amber-600'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="truncate text-xs font-bold text-slate-900">
                            {ev.label}
                          </span>
                        </span>
                        <span className="shrink-0 font-mono text-xs font-bold text-[#1E3A5F] tabular-nums">
                          {ev.count === 0 ? 'Kosong (0)' : `${ev.count.toLocaleString('id-ID')} (${pct}%)`}
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full rounded-full bg-[#1E3A5F]"
                          style={{ width: ev.count === 0 ? '0%' : `${Math.max(4, pct)}%` }}
                        />
                      </div>
                      <p className="mt-1.5 truncate text-[11px] text-slate-500 tabular-nums">
                        {ev.count === 0
                          ? 'Folder siap diisi — klik Tambah atau Impor'
                          : `${ev.printed} cetak · ${ev.pending} belum · ${ev.withTtl} TTL`}
                      </p>
                    </button>
                    {(canAddToFolder || canDeleteFolder || (isAdmin && ev.label !== EMPTY_EVENT_FOLDER_LABEL && (ev.count === 0 || Boolean(onRenameFolder))) || (isAdmin && Boolean(onImportParticipants) && ev.label !== EMPTY_EVENT_FOLDER_LABEL)) && (
                      <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-200/80 pt-2">
                        {canAddToFolder && (
                          <button
                            type="button"
                            onClick={() => openCreateModal(ev.label)}
                            className="inline-flex h-7 items-center gap-1 rounded-md bg-[#1E3A5F] px-2.5 text-[11px] font-semibold text-white hover:bg-[#162C49]"
                            aria-label={`Tambah sertifikat ke folder ${ev.label}`}
                          >
                            <Plus className="h-3 w-3" aria-hidden="true" />
                            Tambah
                          </button>
                        )}
                        {isAdmin && Boolean(onImportParticipants) && ev.label !== EMPTY_EVENT_FOLDER_LABEL && (
                          <button
                            type="button"
                            onClick={() => triggerFolderImport(ev.label)}
                            disabled={importing}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#1E3A5F]/30 bg-white px-2.5 text-[11px] font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F]/10 disabled:opacity-50"
                            aria-label={`Impor Excel atau CSV ke folder ${ev.label}`}
                          >
                            <Upload className="h-3 w-3" aria-hidden="true" />
                            Impor
                          </button>
                        )}
                        {isAdmin && ev.label !== EMPTY_EVENT_FOLDER_LABEL && (ev.count === 0 || Boolean(onRenameFolder)) && (
                          <button
                            type="button"
                            onClick={() => openRenameFolderModal(ev.label, ev.count)}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:border-[#1E3A5F] hover:text-[#1E3A5F]"
                            aria-label={`Ubah nama folder ${ev.label}`}
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            Edit
                          </button>
                        )}
                        {canDeleteFolder && (
                          <button
                            type="button"
                            onClick={() => handleDeleteFolder(ev.label, ev.count)}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 text-[11px] font-semibold text-red-700 hover:bg-red-700 hover:text-white"
                            aria-label={`Hapus folder ${ev.label}`}
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            Hapus
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Breakdown Switcher: Semua Sertifikat / Folder Event / Per Perguruan / Per Kecamatan & Kabupaten */}
      <div
        className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 p-1.5"
        role="tablist"
        aria-label="Pengelompokan Sertifikat"
      >
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'all'}
          onClick={() => setViewMode('all')}
          className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            viewMode === 'all'
              ? 'bg-[#14171A] text-white'
              : 'text-slate-600 hover:bg-slate-200/70 hover:text-[#14171A]'
          }`}
        >
          <Award className="h-3.5 w-3.5" aria-hidden="true" />
          Semua Sertifikat
          <span
            className={`font-mono text-[11px] tabular-nums ${
              viewMode === 'all' ? 'text-white/80' : 'text-slate-500'
            }`}
          >
            ({summary.total})
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'event'}
          onClick={() => setViewMode('event')}
          className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            viewMode === 'event'
              ? 'bg-[#14171A] text-white'
              : 'text-slate-600 hover:bg-slate-200/70 hover:text-[#14171A]'
          }`}
        >
          <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
          Folder Event
          <span
            className={`font-mono text-[11px] tabular-nums ${
              viewMode === 'event' ? 'text-white/80' : 'text-slate-500'
            }`}
          >
            ({folderDetails.length})
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'perguruan'}
          onClick={() => setViewMode('perguruan')}
          className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            viewMode === 'perguruan'
              ? 'bg-[#14171A] text-white'
              : 'text-slate-600 hover:bg-slate-200/70 hover:text-[#14171A]'
          }`}
        >
          <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
          Per Perguruan
          <span
            className={`font-mono text-[11px] tabular-nums ${
              viewMode === 'perguruan' ? 'text-white/80' : 'text-slate-500'
            }`}
          >
            ({summary.perguruanDetails.length})
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'region'}
          onClick={() => setViewMode('region')}
          className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            viewMode === 'region'
              ? 'bg-[#14171A] text-white'
              : 'text-slate-600 hover:bg-slate-200/70 hover:text-[#14171A]'
          }`}
        >
          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
          Per Kecamatan / Kabupaten
          <span
            className={`font-mono text-[11px] tabular-nums ${
              viewMode === 'region' ? 'text-white/85' : 'text-slate-500'
            }`}
          >
            ({summary.regionDetails.length})
          </span>
        </button>
      </div>

      {/* Interactive Event Folder Cards */}
      {viewMode === 'event' && (
        <div className="space-y-3">
          {isAdmin && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
              <p className="text-xs text-slate-600">
                Kelola folder kegiatan sertifikat atau buat folder baru sebelum mengimpor data.
              </p>
              <button
                type="button"
                onClick={openCreateFolderModal}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3 text-xs font-semibold text-white hover:bg-[#162C49] whitespace-nowrap"
              >
                <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Tambah Folder
              </button>
            </div>
          )}
          {folderDetails.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-8 text-center text-xs text-slate-500">
              Belum ada folder event. Klik <span className="font-semibold text-[#1E3A5F]">Tambah Folder</span> atau impor file Excel/CSV dengan kolom Event untuk membentuk folder otomatis.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {folderDetails.map((group) => {
                const active = selectedEvent === group.label;
                const pct = summary.total ? Math.round((group.count / summary.total) * 100) : 0;
                const FolderIcon = active ? FolderOpen : Folder;
                const perguruanText = group.perguruanBreakdown
                  .slice(0, 3)
                  .map((p) => `${p.label} (${p.count})`)
                  .join(', ');
                const canAddToFolder =
                  isAdmin && Boolean(onSaveParticipant) && group.label !== EMPTY_EVENT_FOLDER_LABEL;
                const canDeleteFolder =
                  isAdmin &&
                  (group.count === 0
                    ? group.label !== EMPTY_EVENT_FOLDER_LABEL
                    : Boolean(onRequestDeleteBatch));
                return (
                  <div
                    key={group.label}
                    className={`flex flex-col justify-between rounded-xl border p-4 transition-all ${
                      active
                        ? 'border-[#1E3A5F] bg-[#1E3A5F]/5 ring-1 ring-[#1E3A5F]/30'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedEvent((prev) => (prev === group.label ? 'ALL' : group.label))
                      }
                      className="w-full text-left"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <FolderIcon
                            className={`h-4 w-4 shrink-0 ${
                              active ? 'text-[#1E3A5F]' : 'text-amber-600'
                            }`}
                            aria-hidden="true"
                          />
                          <p className="truncate text-xs font-bold tracking-wide text-slate-900">
                            {group.label}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono text-sm font-bold text-[#1E3A5F] tabular-nums">
                          {group.count}
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-[#1E3A5F]"
                          style={{ width: group.count === 0 ? '0%' : `${Math.max(6, pct)}%` }}
                        />
                      </div>
                      <p className="mt-1.5 truncate text-[11px] text-slate-500" title={perguruanText}>
                        {group.count === 0
                          ? 'Folder kosong · siap diisi'
                          : `${group.withTtl} TTL · ${perguruanText || `${pct}% dari total`}`}
                      </p>
                    </button>
                    {(canAddToFolder || canDeleteFolder || (isAdmin && group.label !== EMPTY_EVENT_FOLDER_LABEL && (group.count === 0 || Boolean(onRenameFolder))) || (isAdmin && Boolean(onImportParticipants) && group.label !== EMPTY_EVENT_FOLDER_LABEL)) && (
                      <div className="mt-3 flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-200/80 pt-2.5">
                        {canAddToFolder && (
                          <button
                            type="button"
                            onClick={() => openCreateModal(group.label)}
                            className="inline-flex h-7 items-center gap-1 rounded-md bg-[#1E3A5F] px-2.5 text-[11px] font-semibold text-white hover:bg-[#162C49]"
                            aria-label={`Tambah sertifikat ke folder ${group.label}`}
                          >
                            <Plus className="h-3 w-3" aria-hidden="true" />
                            Tambah
                          </button>
                        )}
                        {isAdmin && Boolean(onImportParticipants) && group.label !== EMPTY_EVENT_FOLDER_LABEL && (
                          <button
                            type="button"
                            onClick={() => triggerFolderImport(group.label)}
                            disabled={importing}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#1E3A5F]/30 bg-white px-2.5 text-[11px] font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F]/10 disabled:opacity-50"
                            aria-label={`Impor Excel atau CSV ke folder ${group.label}`}
                          >
                            <Upload className="h-3 w-3" aria-hidden="true" />
                            Impor
                          </button>
                        )}
                        {isAdmin && group.label !== EMPTY_EVENT_FOLDER_LABEL && (group.count === 0 || Boolean(onRenameFolder)) && (
                          <button
                            type="button"
                            onClick={() => openRenameFolderModal(group.label, group.count)}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:border-[#1E3A5F] hover:text-[#1E3A5F]"
                            aria-label={`Ubah nama folder ${group.label}`}
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            Edit
                          </button>
                        )}
                        {canDeleteFolder && (
                          <button
                            type="button"
                            onClick={() => handleDeleteFolder(group.label, group.count)}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 text-[11px] font-semibold text-red-700 hover:bg-red-700 hover:text-white"
                            aria-label={`Hapus folder ${group.label}`}
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            Hapus
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Interactive Perguruan Breakdown Cards */}
      {viewMode === 'perguruan' && summary.perguruanDetails.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {summary.perguruanDetails.map((group) => {
            const active = selectedPerguruan === group.label;
            const pct = summary.total ? Math.round((group.count / summary.total) * 100) : 0;
            return (
              <button
                key={group.label}
                type="button"
                onClick={() =>
                  setSelectedPerguruan((prev) => (prev === group.label ? 'ALL' : group.label))
                }
                className={`rounded-xl border p-4 text-left transition-all ${
                  active
                    ? 'border-[#7D0606] bg-red-50/60 ring-1 ring-[#7D0606]/30'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <p className="truncate text-xs font-bold tracking-wide text-slate-900">
                  {group.label}
                </p>
                <p className="mt-1.5 font-mono text-2xl font-bold text-[#7D0606] tabular-nums">
                  {group.count}
                </p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-[#7D0606]"
                    style={{ width: `${Math.max(6, pct)}%` }}
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  {pct}% · {group.withTtl} TTL
                </p>
              </button>
            );
          })}
        </div>
      )}

      {/* Interactive Kecamatan / Kabupaten Breakdown Cards */}
      {viewMode === 'region' && summary.regionDetails.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {summary.regionDetails.map((group) => {
            const active = selectedRegion === group.label;
            const pct = summary.total ? Math.round((group.count / summary.total) * 100) : 0;
            const perguruanText = group.perguruanBreakdown
              .map((p) => `${p.label} (${p.count})`)
              .join(', ');
            return (
              <button
                key={group.label}
                type="button"
                onClick={() =>
                  setSelectedRegion((prev) => (prev === group.label ? 'ALL' : group.label))
                }
                className={`rounded-xl border p-4 text-left transition-all ${
                  active
                    ? 'border-[#1E3A5F] bg-slate-100/90 ring-1 ring-[#1E3A5F]/30'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="truncate text-xs font-bold tracking-wide text-slate-900">
                    {group.label}
                  </p>
                  <span className="shrink-0 font-mono text-sm font-bold text-[#1E3A5F] tabular-nums">
                    {group.count}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-[#1E3A5F]"
                    style={{ width: `${Math.max(6, pct)}%` }}
                  />
                </div>
                <p className="mt-1.5 truncate text-[11px] text-slate-500" title={perguruanText}>
                  {perguruanText || `${pct}% dari total`}
                </p>
              </button>
            );
          })}
        </div>
      )}

      {/* Active Folder Action Bar */}
      {selectedEvent !== 'ALL' && (
        <div
          data-testid="active-event-folder-bar"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1E3A5F]/25 bg-[#1E3A5F]/5 px-4 py-3"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <FolderOpen className="h-5 w-5 shrink-0 text-[#1E3A5F]" aria-hidden="true" />
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-slate-900 sm:text-sm">
                Folder Aktif: {selectedEvent}{' '}
                <span className="font-mono font-semibold text-[#1E3A5F] tabular-nums">
                  ({(activeFolder?.count ?? 0).toLocaleString('id-ID')} sertifikat)
                </span>
              </p>
              <p className="text-[11px] text-slate-600">
                {selectedEvent === EMPTY_EVENT_FOLDER_LABEL
                  ? 'Menampilkan sertifikat yang belum memiliki nama event.'
                  : 'Tambah manual atau impor Excel/Drive saat folder ini aktif akan otomatis dimasukkan ke folder ini.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {isAdmin && onSaveParticipant && selectedEvent !== EMPTY_EVENT_FOLDER_LABEL && (
              <button
                type="button"
                onClick={() => openCreateModal(selectedEvent)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3 text-xs font-semibold text-white hover:bg-[#162C49]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Tambah ke Folder
              </button>
            )}
            {isAdmin && onImportParticipants && selectedEvent !== EMPTY_EVENT_FOLDER_LABEL && (
              <>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={importing}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#1E3A5F]/30 bg-white px-3 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F]/10 disabled:opacity-60"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Impor ke Folder
                </button>
                <button
                  type="button"
                  onClick={() => setDriveOpen(true)}
                  disabled={importing}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  Drive ke Folder
                </button>
              </>
            )}
            {isAdmin &&
              activeFolder &&
              selectedEvent !== EMPTY_EVENT_FOLDER_LABEL &&
              (activeFolder.count === 0 || Boolean(onRenameFolder)) && (
                <button
                  type="button"
                  onClick={() => openRenameFolderModal(selectedEvent, activeFolder.count)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-[#1E3A5F] hover:text-[#1E3A5F]"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  Ubah Nama
                </button>
              )}
            {isAdmin &&
              activeFolder &&
              (activeFolder.count === 0
                ? selectedEvent !== EMPTY_EVENT_FOLDER_LABEL
                : Boolean(onRequestDeleteBatch)) && (
                <button
                  type="button"
                  onClick={() => handleDeleteFolder(selectedEvent, activeFolder.count)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:bg-red-700 hover:text-white"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {activeFolder.count === 0 ? 'Hapus Folder' : 'Hapus Folder & Isinya'}
                </button>
              )}
            <button
              type="button"
              onClick={() => setSelectedEvent('ALL')}
              className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Tutup Folder
            </button>
          </div>
        </div>
      )}

      {/* Search & Cross-Filter Toolbar */}
      <div
        ref={tableSectionRef}
        className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
      >
        <form onSubmit={(e) => void handleSearchSubmit(e)} className="flex w-full gap-2 lg:max-w-md">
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
              placeholder="Cari Nama, No. Sertifikat, TTL, Perguruan, Sabuk…"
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
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedEvent}
            onChange={(e) => setSelectedEvent(e.target.value)}
            aria-label="Filter folder event sertifikat"
            className="h-10 max-w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 focus:border-[#1E3A5F] focus:outline-none"
          >
            <option value="ALL">Semua Event</option>
            {folderDetails.map((g) => (
              <option key={g.label} value={g.label}>
                {g.label} ({g.count})
              </option>
            ))}
          </select>

          <select
            value={selectedPerguruan}
            onChange={(e) => setSelectedPerguruan(e.target.value)}
            aria-label="Filter asal perguruan sertifikat"
            className="h-10 max-w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 focus:border-[#1E3A5F] focus:outline-none"
          >
            <option value="ALL">Semua Perguruan</option>
            {summary.perguruanDetails.map((g) => (
              <option key={g.label} value={g.label}>
                {g.label} ({g.count})
              </option>
            ))}
          </select>

          <select
            value={selectedRegion}
            onChange={(e) => setSelectedRegion(e.target.value)}
            aria-label="Filter kecamatan / kabupaten sertifikat"
            className="h-10 max-w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 focus:border-[#1E3A5F] focus:outline-none"
          >
            <option value="ALL">Semua Kecamatan / Kab.</option>
            {summary.regionDetails.map((g) => (
              <option key={g.label} value={g.label}>
                {g.label} ({g.count})
              </option>
            ))}
          </select>

          <select
            value={filter}
            onChange={(e) => onChangeFilter(e.target.value as ParticipantFilter)}
            aria-label="Filter status sertifikat"
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 focus:border-[#1E3A5F] focus:outline-none"
          >
            <option value="all">Semua Status</option>
            <option value="queue">Antrian Cetak</option>
            <option value="pending">Belum Cetak</option>
            <option value="printed">Sudah Cetak</option>
            <option value="downloaded">Unduh PDF</option>
          </select>

          {hasAnyActiveFilter && (
            <button
              type="button"
              onClick={handleResetAllFilters}
              className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {!isLoading && (hasCrossFilter || isSearchActive) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1E3A5F]/20 bg-[#1E3A5F]/5 px-3.5 py-2 text-xs text-slate-700">
          <p className="flex flex-wrap items-center gap-1.5">
            {selectedEvent !== 'ALL' && (
              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#1E3A5F]" aria-hidden="true" />
            )}
            <span>
              Menampilkan{' '}
              <strong className="font-mono text-slate-900 tabular-nums">
                {(hasCrossFilter ? crossFilteredItems.length : filteredSearchItems.length).toLocaleString(
                  'id-ID'
                )}
              </strong>{' '}
              dari{' '}
              <strong className="font-mono text-slate-900 tabular-nums">
                {total.toLocaleString('id-ID')}
              </strong>{' '}
              sertifikat
              {selectedEvent !== 'ALL' ? ` · Folder Event: ${selectedEvent}` : ''}
              {selectedPerguruan !== 'ALL' ? ` · Perguruan: ${selectedPerguruan}` : ''}
              {selectedRegion !== 'ALL' ? ` · Daerah: ${selectedRegion}` : ''}
              {activeSearchQuery ? ` · Kata kunci: "${activeSearchQuery}"` : ''}
            </span>
          </p>
          <button
            type="button"
            onClick={handleResetAllFilters}
            className="font-semibold text-[#1E3A5F] hover:underline"
          >
            Tampilkan semua
          </button>
        </div>
      )}

      {/* Data Grid */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {isLoading && displayedRows.length === 0 ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-10 animate-pulse rounded-md bg-slate-100" />
            ))}
          </div>
        ) : displayedRows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-700">
              {selectedEvent !== 'ALL'
                ? `Folder event "${selectedEvent}" belum memiliki data sertifikat.`
                : total === 0
                  ? 'Belum ada data sertifikat di acara ini.'
                  : 'Tidak ada data sertifikat yang cocok dengan pencarian atau filter.'}
            </p>
            {selectedEvent !== 'ALL' && selectedEvent !== EMPTY_EVENT_FOLDER_LABEL && isAdmin && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                {onSaveParticipant && (
                  <button
                    type="button"
                    onClick={() => openCreateModal(selectedEvent)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 text-xs font-semibold text-white hover:bg-[#162C49]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Tambah ke Folder
                  </button>
                )}
                {onImportParticipants && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={importing}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#1E3A5F]/30 bg-white px-4 text-xs font-semibold text-[#1E3A5F] hover:bg-slate-50 disabled:opacity-60"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    Impor Excel ke Folder
                  </button>
                )}
              </div>
            )}
            {hasAnyActiveFilter && total > 0 && (
              <button
                type="button"
                onClick={handleResetAllFilters}
                className="mt-4 inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Reset Semua Filter
              </button>
            )}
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
            {isAdmin && onRequestDeleteBatch && selectedKeys.size > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-red-200 bg-red-50 px-4 py-2.5 text-xs">
                <p className="font-semibold text-red-900">
                  {selectedKeys.size.toLocaleString('id-ID')} sertifikat dipilih
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedKeys(new Set())}
                    className="inline-flex h-8 items-center rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Batal Pilih
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteSelected}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-red-700 px-3 text-xs font-semibold text-white hover:bg-red-800"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Hapus Terpilih ({selectedKeys.size})
                  </button>
                </div>
              </div>
            )}

            {/* Mobile & Tablet (< lg): distinct bordered card per participant, virtualized for long lists */}
            <div
              ref={mobileVirtual.containerRef}
              onScroll={mobileVirtual.onScroll}
              className={`bg-slate-100/90 p-2.5 sm:p-3.5 lg:hidden ${
                mobileVirtual.isVirtualized ? 'max-h-[70vh] overflow-y-auto overscroll-contain' : ''
              }`}
            >
              <div
                style={
                  mobileVirtual.isVirtualized
                    ? {
                        paddingTop: mobileVirtual.window.offsetTop,
                        paddingBottom: mobileVirtual.window.offsetBottom,
                      }
                    : undefined
                }
                className="space-y-3"
              >
              {visibleMobileRows.map(({ participant: p, ctx }) => (
                <article
                  key={p.barcodeKey}
                  className={`space-y-3 rounded-xl border bg-white p-3.5 shadow-xs transition-shadow hover:shadow-sm sm:p-4 ${
                    selectedKeys.has(p.barcodeKey)
                      ? 'border-red-400 ring-1 ring-red-200'
                      : 'border-slate-300 hover:border-slate-400'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-2.5">
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      {isAdmin && onRequestDeleteBatch && (
                        <input
                          type="checkbox"
                          checked={selectedKeys.has(p.barcodeKey)}
                          onChange={() =>
                            setSelectedKeys((prev) => toggleKeySelection(prev, p.barcodeKey))
                          }
                          aria-label={`Pilih sertifikat ${p.name}`}
                          className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 accent-red-700"
                        />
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
                        Pengcab / Perguruan
                      </dt>
                      <dd className="mt-0.5 text-slate-700 break-words">
                        {p.institution || ctx?.perguruan || '—'}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Kecamatan / Kabupaten
                      </dt>
                      <dd className="mt-0.5 font-medium text-[#1E3A5F] break-words">
                        {ctx?.regionLabel && ctx.regionLabel !== 'BELUM DIISI'
                          ? ctx.regionLabel
                          : '—'}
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
                        Dikeluarkan · PDF
                      </dt>
                      <dd className="mt-0.5 text-slate-700 break-words">
                        {p.organizer || '—'} ·{' '}
                        <span className={p.isDownloaded ? 'font-semibold text-[#9A742B]' : 'text-slate-500'}>
                          {p.isDownloaded ? `Unduh ${p.downloadCount}x` : 'Belum unduh'}
                        </span>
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
            </div>

            {/* Tablet & Desktop (>= lg): 6-column virtualized table-fixed, zero horizontal scroll */}
            <div
              ref={desktopVirtual.containerRef}
              onScroll={desktopVirtual.onScroll}
              className={`hidden lg:block ${
                desktopVirtual.isVirtualized
                  ? 'max-h-[620px] overflow-y-auto overscroll-contain'
                  : ''
              }`}
            >
              <table className="w-full table-fixed border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 border-b-2 border-slate-300 bg-slate-100 text-[11px] font-bold uppercase tracking-wide text-slate-700">
                <tr>
                  {isAdmin && onRequestDeleteBatch && (
                    <th className="w-10 px-2.5 py-3 text-center">
                      <input
                        ref={selectAllHeaderRef}
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={() =>
                          setSelectedKeys((prev) => toggleAllVisibleKeys(prev, visibleKeys))
                        }
                        aria-label="Pilih semua sertifikat pada halaman ini"
                        className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-red-700"
                      />
                    </th>
                  )}
                  <th className="w-[17%] px-3 py-3">No. Sertifikat / Kode</th>
                  <th className="w-[20%] px-3 py-3">Nama &amp; Tgl Lahir</th>
                  <th className="w-[18%] px-3 py-3">Perguruan &amp; Daerah</th>
                  <th className="w-[15%] px-3 py-3">Ujian &amp; Dikeluarkan</th>
                  <th className="w-[12%] px-3 py-3">Status</th>
                  <th className="w-[15%] px-3 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {desktopVirtual.isVirtualized && desktopVirtual.window.offsetTop > 0 && (
                  <tr aria-hidden="true">
                    <td
                      colSpan={isAdmin && onRequestDeleteBatch ? 7 : 6}
                      style={{ height: desktopVirtual.window.offsetTop, padding: 0, border: 0 }}
                    />
                  </tr>
                )}
                {visibleDesktopRows.map(({ participant: p, ctx }) => (
                  <tr
                    key={p.barcodeKey}
                    className={`align-top transition-colors ${
                      selectedKeys.has(p.barcodeKey)
                        ? 'bg-red-50/70 hover:bg-red-50'
                        : 'odd:bg-white even:bg-slate-50/60 hover:bg-slate-100/80'
                    }`}
                  >
                    {isAdmin && onRequestDeleteBatch && (
                      <td className="px-2.5 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={selectedKeys.has(p.barcodeKey)}
                          onChange={() =>
                            setSelectedKeys((prev) => toggleKeySelection(prev, p.barcodeKey))
                          }
                          aria-label={`Pilih sertifikat ${p.name}`}
                          className="mt-0.5 h-4 w-4 cursor-pointer rounded border-slate-300 accent-red-700"
                        />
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
                        {p.institution || ctx?.perguruan || '—'}
                      </p>
                      {(p.category || p.award) && (
                        <p className="mt-0.5 text-[11px] text-slate-600 leading-snug">
                          {[p.category, p.award].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      {ctx?.regionLabel && ctx.regionLabel !== 'BELUM DIISI' && (
                        <p className="mt-0.5 text-[11px] font-medium text-[#1E3A5F] leading-snug">
                          {ctx.regionLabel}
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
                {desktopVirtual.isVirtualized && desktopVirtual.window.offsetBottom > 0 && (
                  <tr aria-hidden="true">
                    <td
                      colSpan={isAdmin && onRequestDeleteBatch ? 7 : 6}
                      style={{ height: desktopVirtual.window.offsetBottom, padding: 0, border: 0 }}
                    />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          </>
        )}

        {/* Pagination footer */}
        {hasCrossFilter ? (
          <PaginationBar
            currentPage={crossPaginated.meta.currentPage}
            pageSize={pageSize}
            totalItems={crossFilteredItems.length}
            itemLabel="sertifikat terfilter"
            accent="navy"
            isLoading={isLoading}
            supportsDirectPageJump={true}
            onPageChange={(next) => {
              setCrossPage(next);
              tableSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }}
            onPageSizeChange={(nextSize) => {
              setCrossPage(1);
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
      {resolvedPreviewParticipant && (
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
                  Pratinjau Sertifikat — {resolvedPreviewParticipant.name}
                </h3>
                <p className="truncate font-mono text-[11px] text-slate-500">
                  {resolveCertificateBarcodeValue(resolvedPreviewParticipant)}
                  {resolvedPreviewParticipant.ttl ? ` · TTL: ${resolvedPreviewParticipant.ttl}` : ' · TTL belum diisi'}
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
                  alt={`Pratinjau sertifikat ${resolvedPreviewParticipant.name}`}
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
                    const target = resolvedPreviewParticipant;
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
                  const target = resolvedPreviewParticipant;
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
                    Tanggal Ujian / Event
                  </label>
                  <input
                    type="text"
                    list="forki-cert-event-folders"
                    value={editForm.eventName || ''}
                    onChange={(e) => setEditForm((f) => ({ ...f, eventName: e.target.value }))}
                    placeholder="Contoh: UKT 8 November 2026"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                  <datalist id="forki-cert-event-folders">
                    {folderDetails
                      .filter((ev) => ev.label !== EMPTY_EVENT_FOLDER_LABEL)
                      .map((ev) => (
                        <option key={ev.label} value={ev.label} />
                      ))}
                  </datalist>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Pilih folder event yang ada atau ketik nama event baru untuk membentuk folder otomatis.
                  </p>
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

              {liveEditGroupPreview && (
                <div className="rounded-lg border border-[#1E3A5F]/20 bg-[#1E3A5F]/5 px-3 py-2.5 text-[11px] text-slate-700">
                  <p className="font-semibold text-[#1E3A5F]">
                    Pelacakan Kelompok Otomatis:
                  </p>
                  <p className="mt-1 leading-relaxed">
                    Folder Event: <strong>{liveEditGroupPreview.eventLabel}</strong> · Perguruan:{' '}
                    <strong>{liveEditGroupPreview.perguruan}</strong> · Daerah:{' '}
                    <strong>{liveEditGroupPreview.regionLabel}</strong>
                    {liveEditGroupPreview.matchedMember && (
                      <>
                        {' '}
                        · <span className="font-semibold text-emerald-700">Cocok Anggota FORKI</span>
                      </>
                    )}
                  </p>
                </div>
              )}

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

      {/* Create Event Folder Modal */}
      {createFolderModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Buat Folder Event Baru"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-4 shadow-2xl sm:p-6">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <FolderPlus className="h-4 w-4 text-[#1E3A5F]" aria-hidden="true" />
                <h3 className="text-sm font-bold text-slate-900 sm:text-base">
                  Buat Folder Event Baru
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCreateFolderModalOpen(false)}
                aria-label="Tutup form folder event"
                className="shrink-0 rounded-md p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateFolderSubmit} className="mt-4 space-y-3.5">
              {createFolderError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {createFolderError}
                </div>
              )}

              <div>
                <label
                  htmlFor="new-event-folder-name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Nama Folder / Event / Kegiatan <span className="text-red-600">*</span>
                </label>
                <input
                  id="new-event-folder-name"
                  type="text"
                  autoFocus
                  required
                  value={newFolderNameInput}
                  onChange={(e) => {
                    setNewFolderNameInput(e.target.value);
                    if (createFolderError) setCreateFolderError(null);
                  }}
                  placeholder="Contoh: KEJUARAAN BUPATI JEPARA 2026"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                  Setelah dibuat, folder langsung terbuka sehingga data baru atau impor Excel/Drive masuk ke folder ini.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  onClick={() => setCreateFolderModalOpen(false)}
                  className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 text-xs font-semibold text-white hover:bg-[#162C49]"
                >
                  <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  Buat Folder
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Rename Event Folder Modal */}
      {renameFolderTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Ubah Nama Folder Event"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-4 shadow-2xl sm:p-6">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Pencil className="h-4 w-4 text-[#1E3A5F]" aria-hidden="true" />
                <h3 className="text-sm font-bold text-slate-900 sm:text-base">
                  Ubah Nama Folder Event
                </h3>
              </div>
              <button
                type="button"
                disabled={renamingFolder}
                onClick={() => setRenameFolderTarget(null)}
                aria-label="Tutup form ubah nama folder"
                className="shrink-0 rounded-md p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleRenameFolderSubmit(e)} className="mt-4 space-y-3.5">
              {renameFolderError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {renameFolderError}
                </div>
              )}

              <div>
                <label
                  htmlFor="rename-event-folder-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Nama Folder Baru <span className="text-red-600">*</span>
                </label>
                <input
                  id="rename-event-folder-input"
                  type="text"
                  autoFocus
                  required
                  disabled={renamingFolder}
                  value={renameFolderInput}
                  onChange={(e) => {
                    setRenameFolderInput(e.target.value);
                    if (renameFolderError) setRenameFolderError(null);
                  }}
                  placeholder="Masukkan nama folder event baru"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-[#1E3A5F] focus:outline-none disabled:opacity-60"
                />
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                  {renameFolderTarget.count === 0
                    ? `Folder kosong "${renameFolderTarget.label}" akan langsung berganti nama.`
                    : `Seluruh ${renameFolderTarget.count.toLocaleString('id-ID')} sertifikat di dalam "${renameFolderTarget.label}" akan ikut diperbarui nama event-nya.`}
                </p>
                {(() => {
                  const candidate = normalizeCertificateEventLabel(renameFolderInput);
                  const exists =
                    candidate !== renameFolderTarget.label &&
                    candidate !== EMPTY_EVENT_FOLDER_LABEL &&
                    folderDetails.some((f) => f.label === candidate);
                  if (!exists) return null;
                  return (
                    <p className="mt-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                      Folder <strong>{candidate}</strong> sudah ada — isi folder ini akan digabung ke sana.
                    </p>
                  );
                })()}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  disabled={renamingFolder}
                  onClick={() => setRenameFolderTarget(null)}
                  className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={renamingFolder}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-60"
                >
                  {renamingFolder ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {renamingFolder ? 'Menyimpan…' : 'Simpan Nama'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Spreadsheet Import Preview Modal */}
      {importPreviewOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau Impor Data Sertifikat"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4"
        >
          <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 sm:text-base">
                  Pratinjau Impor Berkas ({pendingImportFileName})
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Ditemukan <strong className="font-mono text-slate-900">{pendingImportRows.length}</strong> baris sertifikat valid
                  {pendingImportFolder ? (
                    <>
                      {' '}
                      untuk masuk ke folder <strong className="text-[#1E3A5F]">{pendingImportFolder}</strong>
                    </>
                  ) : (
                    ' (folder event mengikuti isi kolom Event di berkas)'
                  )}
                  . Periksa sampel data di bawah sebelum menyimpan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setImportPreviewOpen(false);
                  setPendingImportFolder(null);
                }}
                aria-label="Tutup pratinjau impor"
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 font-bold uppercase tracking-wide text-slate-700">
                  <tr>
                    <th className="px-3 py-2.5">No. Sertifikat</th>
                    <th className="px-3 py-2.5">Nama Peserta</th>
                    <th className="px-3 py-2.5">TTL</th>
                    <th className="px-3 py-2.5">Pengcab / Instansi</th>
                    <th className="px-3 py-2.5">Event</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {pendingImportRows.slice(0, 8).map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-mono text-xs text-[#1E3A5F]">{row.certificateNumber || row.barcode}</td>
                      <td className="px-3 py-2 font-semibold text-slate-900">{row.name}</td>
                      <td className="px-3 py-2 text-slate-600">{row.ttl || '—'}</td>
                      <td className="px-3 py-2 text-slate-700">{row.institution || '—'}</td>
                      <td className="px-3 py-2 text-slate-700">{row.eventName || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {pendingImportRows.length > 8 && (
                <div className="bg-slate-50 px-3 py-2 text-center text-[11px] text-slate-500">
                  Dan {pendingImportRows.length - 8} baris lainnya…
                </div>
              )}
            </div>

            <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={() => setImportPreviewOpen(false)}
                className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void confirmAndExecuteImport()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 text-xs font-semibold text-white hover:bg-[#162C49]"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Lanjutkan Impor ({pendingImportRows.length} Sertifikat)
              </button>
            </div>
          </div>
        </div>
      )}

      <GoogleDrivePickerModal
        isOpen={driveOpen}
        mode="spreadsheet"
        title="Ambil Data Sertifikat dari Google Drive"
        description="Pilih file Google Sheets, Excel (.xlsx/.xls), atau CSV berisi data sertifikat."
        onClose={() => setDriveOpen(false)}
        onPickFile={importSpreadsheetFile}
      />
    </div>
  );
};

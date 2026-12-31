import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Download,
  Eye,
  FileSpreadsheet,
  IdCard,
  ListOrdered,
  Loader2,
  MapPin,
  Pencil,
  Printer,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  UserPlus,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import type { ForkiMember, ForkiMemberInput, ForkiMemberStatus } from '../types';
import {
  deleteForkiMember,
  deleteForkiMembersBatch,
  exportForkiMembersCsv,
  exportForkiMembersXlsx,
  fetchAllForkiMembers,
  fetchForkiMembersCount,
  loadForkiMemberPhoto,
  lookupForkiMemberById,
  renumberForkiMembersSequential,
  upsertForkiMember,
} from '../lib/forkiMemberService';
import {
  DEFAULT_FORKI_VALID_UNTIL,
  extractKecamatan,
  FORKI_MAX_ADDRESS_LEN,
  FORKI_MAX_ID_LEN,
  FORKI_MAX_NAME_LEN,
  FORKI_MAX_PERGURUAN_LEN,
  FORKI_MAX_PHOTO_CHARS,
  FORKI_MAX_PHOTO_URL_LEN,
  FORKI_MAX_TTL_LEN,
  FORKI_MAX_VALID_UNTIL_LEN,
  getEffectiveForkiStatus,
  getForkiStatusInfo,
  groupItemsByLabel,
  isLikelyTenMultipliedSequence,
  memberHasAnyPhoto,
  normalizeForkiPhotoUrl,
} from '../lib/forkiMemberUtils';
import { loadOrientedPhotoDataUrl } from '../lib/imageCompress';
import { matchesForkiMemberSearch, paginateArray } from '../lib/listPagination';
import {
  areAllKeysSelected,
  areSomeKeysSelected,
  pruneSelectionKeys,
  toggleAllVisibleKeys,
  toggleKeySelection,
} from '../lib/selectionUtils';
import { useVirtualList } from '../lib/useVirtualList';
import { triggerXlsxDownload } from '../lib/xlsxExporter';
import {
  clearForkiMemberPhotoCache,
  ForkiMemberAvatar,
  setForkiMemberPhotoCache,
} from './ForkiMemberAvatar';
import { ForkiMemberCard } from './ForkiMemberCard';
import { ForkiPhotoCropModal } from './ForkiPhotoCropModal';
import { ForkiRecapPrintModal } from './ForkiRecapPrintModal';
import { PaginationBar } from './PaginationBar';

interface ForkiMembersPanelProps {
  frontTemplateUrl?: string | null;
  backTemplateUrl?: string | null;
  refreshKey?: number;
  onStatusMessage: (msg: string) => void;
  onConfirmDelete: (member: ForkiMember, onConfirmed: () => Promise<void>) => void;
  onConfirmDeleteBatch?: (options: {
    title: string;
    description: string;
    confirmLabel: string;
    requireText?: string;
    onConfirmed: () => Promise<void>;
  }) => void;
  onOpenInputCard?: () => void;
  onAuditEvent?: (evt: {
    action: 'member_create' | 'member_update' | 'member_delete';
    targetLabel: string;
    targetId: string;
    summary: string;
  }) => void;
}

const EMPTY_FORM: ForkiMemberInput = {
  noUrut: 1,
  memberId: '',
  name: '',
  ttl: '',
  address: '',
  perguruan: '',
  validUntil: DEFAULT_FORKI_VALID_UNTIL,
  status: 'aktif',
  photoUrl: '',
  photoDataUrl: null,
  removePhoto: false,
};

export const ForkiMembersPanel: React.FC<ForkiMembersPanelProps> = ({
  frontTemplateUrl,
  backTemplateUrl,
  refreshKey = 0,
  onStatusMessage,
  onConfirmDelete,
  onConfirmDeleteBatch,
  onOpenInputCard,
  onAuditEvent,
}) => {
  const [allMembers, setAllMembers] = useState<ForkiMember[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<'all' | 'perguruan' | 'kecamatan'>('all');
  const [selectedPerguruan, setSelectedPerguruan] = useState<string>('ALL');
  const [selectedKecamatan, setSelectedKecamatan] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'all' | 'aktif' | 'nonaktif'>('all');
  const [searchText, setSearchText] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(25);

  // Edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<ForkiMember | null>(null);
  const [form, setForm] = useState<ForkiMemberInput>(EMPTY_FORM);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [rawUploadedPhotoUrl, setRawUploadedPhotoUrl] = useState<string | null>(null);
  const [cropSourceUrl, setCropSourceUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Card preview modal
  const [previewMember, setPreviewMember] = useState<ForkiMember | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  // Recap print / PDF modal
  const [recapOpen, setRecapOpen] = useState(false);

  // Export / renumber / bulk-delete states
  const [exporting, setExporting] = useState(false);
  const [renumbering, setRenumbering] = useState(false);
  const [deletingBatch, setDeletingBatch] = useState(false);
  const [deleteProgress, setDeleteProgress] = useState<{ done: number; total: number } | null>(null);
  const [selectedMemberKeys, setSelectedMemberKeys] = useState<Set<string>>(() => new Set());
  const selectAllHeaderRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const listSectionRef = useRef<HTMLDivElement | null>(null);

  const reloadMembers = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      clearForkiMemberPhotoCache();
      const [rows, count] = await Promise.all([
        fetchAllForkiMembers(10000),
        fetchForkiMembersCount(),
      ]);
      setAllMembers(rows);
      setTotalCount(count || rows.length);
    } catch {
      setErrorMsg('Gagal memuat daftar anggota FORKI JEPARA.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void reloadMembers();
  }, [reloadMembers, refreshKey]);

  // Pre-compute Perguruan & Kecamatan groups from all loaded athletes
  const perguruanGroups = useMemo(
    () => groupItemsByLabel(allMembers, (m) => m.perguruan || 'BELUM DIISI'),
    [allMembers]
  );

  const kecamatanGroups = useMemo(
    () => groupItemsByLabel(allMembers, (m) => extractKecamatan(m.address)),
    [allMembers]
  );

  const memberStats = useMemo(() => {
    let activeCount = 0;
    let withPhotoCount = 0;
    const perguruanDetailMap = new Map<
      string,
      { label: string; total: number; active: number; inactive: number; withPhoto: number }
    >();

    for (const m of allMembers) {
      const hasAnyPhoto = memberHasAnyPhoto(m);
      const isActive = getEffectiveForkiStatus(m) === 'aktif';
      if (isActive) activeCount += 1;
      if (hasAnyPhoto) withPhotoCount += 1;
      const key = (m.perguruan || 'BELUM DIISI').trim().toUpperCase() || 'BELUM DIISI';
      const entry = perguruanDetailMap.get(key) || {
        label: key,
        total: 0,
        active: 0,
        inactive: 0,
        withPhoto: 0,
      };
      entry.total += 1;
      if (isActive) entry.active += 1;
      else entry.inactive += 1;
      if (hasAnyPhoto) entry.withPhoto += 1;
      perguruanDetailMap.set(key, entry);
    }

    const perguruanDetails = [...perguruanDetailMap.values()].sort(
      (a, b) => b.total - a.total || a.label.localeCompare(b.label)
    );
    const total = allMembers.length;
    return {
      total,
      activeCount,
      inactiveCount: Math.max(0, total - activeCount),
      withPhotoCount,
      withoutPhotoCount: Math.max(0, total - withPhotoCount),
      photoPct: total > 0 ? Math.round((withPhotoCount / total) * 100) : 0,
      perguruanDetails,
    };
  }, [allMembers]);

  const filteredMembers = useMemo(() => {
    return allMembers.filter((m) => {
      if (statusFilter !== 'all' && getEffectiveForkiStatus(m) !== statusFilter) return false;
      if (
        selectedPerguruan !== 'ALL' &&
        (m.perguruan || 'BELUM DIISI').toUpperCase() !== selectedPerguruan
      ) {
        return false;
      }
      if (selectedKecamatan !== 'ALL' && extractKecamatan(m.address) !== selectedKecamatan) {
        return false;
      }
      return matchesForkiMemberSearch(m, searchText);
    });
  }, [allMembers, statusFilter, selectedPerguruan, selectedKecamatan, searchText]);

  // Reset to page 1 whenever search text, filters, or page size change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchText, selectedPerguruan, selectedKecamatan, statusFilter, pageSize]);

  const { items: pagedMembers, meta: paginationMeta } = useMemo(
    () => paginateArray(filteredMembers, currentPage, pageSize),
    [filteredMembers, currentPage, pageSize]
  );

  // Virtual scrolling activates automatically on larger pages (e.g. 50/100/250/500/1000+ rows)
  const desktopVirtual = useVirtualList({
    totalCount: pagedMembers.length,
    itemHeight: 86,
    overscan: 6,
    threshold: 20,
    defaultViewportHeight: 620,
  });

  const mobileVirtual = useVirtualList({
    totalCount: pagedMembers.length,
    itemHeight: 224,
    overscan: 4,
    threshold: 16,
    defaultViewportHeight: 580,
  });

  const visibleDesktopMembers = useMemo(
    () => pagedMembers.slice(desktopVirtual.window.startIndex, desktopVirtual.window.endIndex),
    [pagedMembers, desktopVirtual.window.startIndex, desktopVirtual.window.endIndex]
  );

  const visibleMobileMembers = useMemo(
    () => pagedMembers.slice(mobileVirtual.window.startIndex, mobileVirtual.window.endIndex),
    [pagedMembers, mobileVirtual.window.startIndex, mobileVirtual.window.endIndex]
  );

  const visibleMemberKeys = useMemo(
    () => pagedMembers.map((m) => m.memberKey),
    [pagedMembers]
  );

  const allVisibleSelected = useMemo(
    () => areAllKeysSelected(selectedMemberKeys, visibleMemberKeys),
    [selectedMemberKeys, visibleMemberKeys]
  );

  const someVisibleSelected = useMemo(
    () => areSomeKeysSelected(selectedMemberKeys, visibleMemberKeys),
    [selectedMemberKeys, visibleMemberKeys]
  );

  useEffect(() => {
    if (selectAllHeaderRef.current) {
      selectAllHeaderRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  useEffect(() => {
    if (selectedMemberKeys.size === 0) return;
    const valid = new Set(allMembers.map((m) => m.memberKey));
    setSelectedMemberKeys((prev) => {
      const pruned = pruneSelectionKeys(prev, valid);
      return pruned.size === prev.size ? prev : pruned;
    });
  }, [allMembers, selectedMemberKeys.size]);

  // Keep state synchronized if deletions shrink totalPages below currentPage
  useEffect(() => {
    if (paginationMeta.currentPage !== currentPage) {
      setCurrentPage(paginationMeta.currentPage);
    }
  }, [paginationMeta.currentPage, currentPage]);

  const handlePageChange = (nextPage: number) => {
    setCurrentPage(nextPage);
    desktopVirtual.resetScroll();
    mobileVirtual.resetScroll();
    listSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const hasActiveFilter =
    selectedPerguruan !== 'ALL' ||
    selectedKecamatan !== 'ALL' ||
    statusFilter !== 'all' ||
    searchText.trim().length > 0;

  const hasTenMultipliedSequence = useMemo(
    () => isLikelyTenMultipliedSequence(allMembers),
    [allMembers]
  );

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setCurrentPage(1);
  };

  const resetFilters = () => {
    setSearchText('');
    setSelectedPerguruan('ALL');
    setSelectedKecamatan('ALL');
    setStatusFilter('all');
    setCurrentPage(1);
  };

  const openEditModal = async (member: ForkiMember) => {
    setEditingMember(member);
    setForm({
      noUrut: member.noUrut || 0,
      memberId: member.memberId,
      name: member.name,
      ttl: member.ttl,
      address: member.address,
      perguruan: member.perguruan,
      validUntil: member.validUntil || DEFAULT_FORKI_VALID_UNTIL,
      status: member.status,
      photoUrl: member.photoUrl || '',
      photoDataUrl: null,
      removePhoto: false,
    });
    setPhotoPreview(null);
    setRawUploadedPhotoUrl(null);
    setCropSourceUrl(null);
    setFormError(null);
    setFormOpen(true);

    if (member.hasPhoto) {
      const existingPhoto = await loadForkiMemberPhoto(member.memberKey).catch(() => null);
      if (existingPhoto) setPhotoPreview(existingPhoto);
    }
  };

  const handlePickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError(null);
    try {
      const oriented = await loadOrientedPhotoDataUrl(file);
      setCropSourceUrl(oriented);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal memproses foto.');
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const saved = await upsertForkiMember(form);
      setForkiMemberPhotoCache(
        saved.memberKey,
        form.photoDataUrl ? form.photoDataUrl : form.removePhoto ? null : undefined
      );
      setFormOpen(false);
      onAuditEvent?.({
        action: editingMember ? 'member_update' : 'member_create',
        targetLabel: saved.name,
        targetId: saved.memberId,
        summary: `${editingMember ? 'Memperbarui' : 'Menambahkan'} data atlet ${saved.name} (${saved.memberId})`,
      });
      onStatusMessage(
        `Data atlet ${saved.memberId} (${saved.name}) berhasil disimpan ke database FORKI JEPARA.`
      );
      void reloadMembers();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan data atlet.');
    } finally {
      setSaving(false);
    }
  };

  const handlePreviewCard = async (member: ForkiMember) => {
    setLoadingPreview(true);
    setPreviewMember({ ...member, photoDataUrl: null });
    try {
      const full = await lookupForkiMemberById(member.memberId);
      setPreviewMember(full || member);
    } finally {
      setLoadingPreview(false);
    }
  };



  const buildExportFilenameSuffix = () => {
    const suffixParts = [];
    if (selectedPerguruan !== 'ALL') suffixParts.push(selectedPerguruan);
    if (selectedKecamatan !== 'ALL') suffixParts.push(selectedKecamatan);
    return suffixParts.length ? `_${suffixParts.join('_')}` : '';
  };

  const handleExportXlsx = async () => {
    setExporting(true);
    try {
      const subset = hasActiveFilter ? filteredMembers : undefined;
      const bytes = await exportForkiMembersXlsx(subset);
      triggerXlsxDownload(bytes, `Anggota_Forki_JE${buildExportFilenameSuffix()}.xlsx`);
      onStatusMessage(
        hasActiveFilter
          ? `${filteredMembers.length} data terfilter berhasil diekspor ke Excel (.xlsx) rapi.`
          : 'Data anggota FORKI JEPARA berhasil diekspor ke Excel (.xlsx) rapi.'
      );
    } catch {
      setErrorMsg('Gagal mengekspor file Excel (.xlsx).');
    } finally {
      setExporting(false);
    }
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const subset = hasActiveFilter ? filteredMembers : undefined;
      const csv = await exportForkiMembersCsv(subset);
      const blob = new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Anggota_Forki_JE${buildExportFilenameSuffix()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      onStatusMessage(
        hasActiveFilter
          ? `${filteredMembers.length} data terfilter berhasil diekspor (7 kolom termasuk Link Foto).`
          : 'Data anggota FORKI JEPARA berhasil diekspor (7 kolom termasuk Link Foto).'
      );
    } catch {
      setErrorMsg('Gagal mengekspor data anggota.');
    } finally {
      setExporting(false);
    }
  };

  const handleRenumberSequential = async () => {
    if (allMembers.length === 0) return;
    setRenumbering(true);
    setErrorMsg(null);
    try {
      const res = await renumberForkiMembersSequential(allMembers);
      if (res.updated === 0) {
        onStatusMessage(`Nomor urut sudah rapi (1–${res.total}). Tidak ada perubahan yang diperlukan.`);
      } else {
        onStatusMessage(
          `Nomor urut berhasil dirapikan menjadi 1–${res.total} (${res.updated} data diperbarui, foto & data lain tetap aman).`
        );
      }
      void reloadMembers();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal merapikan nomor urut.');
    } finally {
      setRenumbering(false);
    }
  };

  const executeBulkDeleteMembers = async (keys: string[], label: string) => {
    if (keys.length === 0) return;
    setDeletingBatch(true);
    setDeleteProgress({ done: 0, total: keys.length });
    setErrorMsg(null);
    try {
      const res = await deleteForkiMembersBatch(keys, (done, total) => {
        setDeleteProgress({ done, total });
      });
      onAuditEvent?.({
        action: 'member_delete',
        targetLabel: label,
        targetId: `${res.deleted}_anggota`,
        summary: `Menghapus massal ${res.deleted} data anggota (${label})${res.failed > 0 ? `, gagal ${res.failed}` : ''}`,
      });
      setSelectedMemberKeys(new Set());
      onStatusMessage(
        res.failed > 0
          ? `${res.deleted} anggota berhasil dihapus (${res.failed} gagal).`
          : `${res.deleted.toLocaleString('id-ID')} data anggota berhasil dihapus dari database FORKI JEPARA.`
      );
      await reloadMembers();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus data anggota.');
    } finally {
      setDeletingBatch(false);
      setDeleteProgress(null);
    }
  };

  const handleDeleteSelectedMembers = () => {
    if (!onConfirmDeleteBatch || selectedMemberKeys.size === 0) return;
    const keys = [...selectedMemberKeys];
    onConfirmDeleteBatch({
      title: `Hapus ${keys.length.toLocaleString('id-ID')} Anggota Terpilih?`,
      description: `Sebanyak ${keys.length.toLocaleString('id-ID')} data kartu anggota yang dipilih akan dihapus permanen beserta fotonya.`,
      confirmLabel: `Hapus Terpilih (${keys.length})`,
      requireText: keys.length > 5 ? 'HAPUS' : undefined,
      onConfirmed: () => executeBulkDeleteMembers(keys, `${keys.length} anggota terpilih`),
    });
  };

  const handleDeleteAllMembers = () => {
    if (!onConfirmDeleteBatch || allMembers.length === 0) return;
    const keys = allMembers.map((m) => m.memberKey);
    onConfirmDeleteBatch({
      title: 'Hapus Semua Data Anggota?',
      description: `Seluruh ${keys.length.toLocaleString('id-ID')} data anggota FORKI JEPARA beserta fotonya akan dihapus secara permanen dan tidak dapat dibatalkan.`,
      confirmLabel: `Hapus Semua (${keys.length})`,
      requireText: 'HAPUS',
      onConfirmed: () => executeBulkDeleteMembers(keys, 'semua anggota'),
    });
  };

  return (
    <div className="space-y-5">
      {/* Member Detail KPI Summary Row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Users className="h-3.5 w-3.5 text-[#7D0606]" aria-hidden="true" />
            Total Anggota
          </div>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {(totalCount || memberStats.total).toLocaleString('id-ID')}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {memberStats.activeCount} aktif · {memberStats.inactiveCount} nonaktif
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Building2 className="h-3.5 w-3.5 text-[#7D0606]" aria-hidden="true" />
            Jumlah Perguruan
          </div>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#7D0606] tabular-nums">
            {memberStats.perguruanDetails.length}
          </p>
          <p className="mt-1 truncate text-[11px] text-slate-500">
            {memberStats.perguruanDetails.length > 0
              ? memberStats.perguruanDetails
                  .slice(0, 4)
                  .map((p) => p.label)
                  .join(', ')
              : 'Belum ada data'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <MapPin className="h-3.5 w-3.5 text-[#1E3A5F]" aria-hidden="true" />
            Asal Kecamatan
          </div>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#1E3A5F] tabular-nums">
            {kecamatanGroups.length}
          </p>
          <p className="mt-1 truncate text-[11px] text-slate-500">
            {kecamatanGroups.length > 0
              ? `Terbanyak: ${kecamatanGroups[0].label} (${kecamatanGroups[0].count})`
              : 'Belum ada data'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <UserRound className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            Kelengkapan Foto
          </div>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {memberStats.withPhotoCount}
            <span className="text-sm font-semibold text-slate-400">/{memberStats.total}</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {memberStats.photoPct}% sudah berfoto · {memberStats.withoutPhotoCount} belum
          </p>
        </div>
      </div>

      {/* Header Summary & Actions */}
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2">
          <IdCard className="h-5 w-5 text-[#7D0606]" aria-hidden="true" />
          <h2 className="text-lg font-bold text-slate-900">Database Anggota FORKI JEPARA</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={() => void handleExportXlsx()}
            disabled={exporting || totalCount === 0}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-700/30 bg-emerald-50 px-3 text-xs font-semibold text-emerald-900 hover:border-emerald-700 hover:bg-emerald-600 hover:text-white active:bg-emerald-700 active:text-white disabled:opacity-60 whitespace-nowrap"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Ekspor Excel (.xlsx)
          </button>

          <button
            type="button"
            onClick={() => void handleExportCsv()}
            disabled={exporting || totalCount === 0}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-[#1E3A5F] hover:bg-[#1E3A5F]/10 hover:text-[#1E3A5F] active:bg-[#1E3A5F] active:text-white active:border-[#1E3A5F] disabled:opacity-60 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Ekspor CSV
          </button>

          <button
            type="button"
            onClick={() => void handleRenumberSequential()}
            disabled={renumbering || allMembers.length === 0}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-[#1E3A5F] hover:bg-[#1E3A5F]/10 hover:text-[#1E3A5F] active:bg-[#1E3A5F] active:text-white active:border-[#1E3A5F] disabled:opacity-60 whitespace-nowrap"
          >
            {renumbering ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <ListOrdered className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Rapikan No. Urut
          </button>

          <button
            type="button"
            onClick={() => setRecapOpen(true)}
            disabled={allMembers.length === 0}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 text-xs font-semibold text-white hover:bg-[#162C49] active:bg-[#0E1F36] disabled:opacity-60 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Cetak Laporan
          </button>

          {onConfirmDeleteBatch && allMembers.length > 0 && (
            <button
              type="button"
              onClick={handleDeleteAllMembers}
              disabled={deletingBatch || renumbering || exporting}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:border-red-700 hover:bg-red-700 hover:text-white disabled:opacity-60 whitespace-nowrap"
            >
              {deletingBatch ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {deleteProgress
                ? `Hapus ${deleteProgress.done}/${deleteProgress.total}`
                : 'Hapus Semua'}
            </button>
          )}
        </div>
      </div>

      {/* Detailed Perguruan List & Counts (click row to filter) */}
      {memberStats.perguruanDetails.length > 0 && viewMode === 'all' && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Rincian Perguruan &amp; Jumlah Anggota
              </h3>
              <p className="text-xs text-slate-500">
                Klik nama perguruan untuk memfilter daftar atlet di bawah.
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
            {memberStats.perguruanDetails.map((p) => {
              const pct =
                memberStats.total > 0 ? Math.round((p.total / memberStats.total) * 100) : 0;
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
                    <span className="font-mono text-xs font-bold text-[#7D0606] tabular-nums">
                      {p.total} atlet ({pct}%)
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-[#7D0606]"
                      style={{ width: `${Math.max(4, pct)}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                    {p.active} aktif
                    {p.inactive > 0 ? ` · ${p.inactive} nonaktif` : ''} · {p.withPhoto} foto
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Breakdown Switcher: Semua / Per Perguruan / Per Daerah & Kecamatan */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 p-1.5" role="tablist" aria-label="Pengelompokan Anggota">
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'all'}
          onClick={() => setViewMode('all')}
          className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
            viewMode === 'all'
              ? 'bg-[#14171A] text-white'
              : 'text-slate-600 hover:bg-slate-200/70 hover:text-[#14171A]'
          }`}
        >
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          Semua Atlet
          <span
            className={`font-mono text-[11px] tabular-nums ${
              viewMode === 'all' ? 'text-white/80' : 'text-slate-500'
            }`}
          >
            ({allMembers.length})
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'perguruan'}
          onClick={() => setViewMode('perguruan')}
          className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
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
            ({perguruanGroups.length})
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'kecamatan'}
          onClick={() => setViewMode('kecamatan')}
          className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
            viewMode === 'kecamatan'
              ? 'bg-[#14171A] text-white'
              : 'text-slate-600 hover:bg-slate-200/70 hover:text-[#14171A]'
          }`}
        >
          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
          Per Daerah / Kecamatan
          <span
            className={`font-mono text-[11px] tabular-nums ${
              viewMode === 'kecamatan' ? 'text-white/85' : 'text-slate-500'
            }`}
          >
            ({kecamatanGroups.length})
          </span>
        </button>
      </div>

      {/* Interactive Breakdown Cards */}
      {viewMode === 'perguruan' && perguruanGroups.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {perguruanGroups.map((group) => {
            const active = selectedPerguruan === group.label;
            const pct = allMembers.length ? Math.round((group.count / allMembers.length) * 100) : 0;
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
                <p className="mt-1 text-[11px] text-slate-500 tabular-nums">{pct}% dari total</p>
              </button>
            );
          })}
        </div>
      )}

      {viewMode === 'kecamatan' && kecamatanGroups.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {kecamatanGroups.map((group) => {
            const active = selectedKecamatan === group.label;
            const pct = allMembers.length ? Math.round((group.count / allMembers.length) * 100) : 0;
            const perguruanList = groupItemsByLabel(group.items, (m) => m.perguruan || 'LAINNYA')
              .map((p) => `${p.label} (${p.count})`)
              .join(', ');
            return (
              <button
                key={group.label}
                type="button"
                onClick={() =>
                  setSelectedKecamatan((prev) => (prev === group.label ? 'ALL' : group.label))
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
                  <span className="font-mono text-sm font-bold text-[#1E3A5F] tabular-nums">
                    {group.count}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-[#1E3A5F]"
                    style={{ width: `${Math.max(6, pct)}%` }}
                  />
                </div>
                <p className="mt-1.5 truncate text-[11px] text-slate-500" title={perguruanList}>
                  {perguruanList}
                </p>
              </button>
            );
          })}
        </div>
      )}

      {/* Search & Cross-Filter Toolbar */}
      <div ref={listSectionRef} className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <form onSubmit={handleSearch} className="flex flex-1 gap-2 lg:max-w-md">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Cari Nama, No. Registrasi, #No. Urut, Perguruan, Alamat…"
              aria-label="Cari anggota"
              className={`h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 text-xs text-slate-900 focus:border-[#7D0606] focus:outline-none focus:ring-2 focus:ring-[#7D0606]/15 ${
                searchText ? 'pr-9' : 'pr-3'
              }`}
            />
            {searchText && (
              <button
                type="button"
                onClick={() => setSearchText('')}
                aria-label="Hapus kata kunci pencarian"
                title="Hapus pencarian"
                className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg bg-[#7D0606] px-3.5 text-xs font-semibold text-white hover:bg-[#5C0404] active:bg-[#420202]"
          >
            Cari
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedPerguruan}
            onChange={(e) => setSelectedPerguruan(e.target.value)}
            aria-label="Filter perguruan"
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 focus:border-[#1E3A5F] focus:outline-none"
          >
            <option value="ALL">Semua Perguruan</option>
            {perguruanGroups.map((g) => (
              <option key={g.label} value={g.label}>
                {g.label} ({g.count})
              </option>
            ))}
          </select>

          <select
            value={selectedKecamatan}
            onChange={(e) => setSelectedKecamatan(e.target.value)}
            aria-label="Filter kecamatan / daerah"
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 focus:border-[#1E3A5F] focus:outline-none"
          >
            <option value="ALL">Semua Kecamatan</option>
            {kecamatanGroups.map((g) => (
              <option key={g.label} value={g.label}>
                {g.label} ({g.count})
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'aktif' | 'nonaktif')}
            aria-label="Filter status anggota"
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 focus:border-[#1E3A5F] focus:outline-none"
          >
            <option value="all">Semua Status</option>
            <option value="aktif">Aktif</option>
            <option value="nonaktif">Nonaktif</option>
          </select>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {!isLoading && filteredMembers.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <p>
            {hasActiveFilter ? (
              <>
                Ditemukan{' '}
                <strong className="font-mono text-slate-900 tabular-nums">
                  {filteredMembers.length.toLocaleString('id-ID')}
                </strong>{' '}
                dari{' '}
                <strong className="font-mono text-slate-900 tabular-nums">
                  {allMembers.length.toLocaleString('id-ID')}
                </strong>{' '}
                atlet
                {selectedPerguruan !== 'ALL' ? ` · Perguruan: ${selectedPerguruan}` : ''}
                {selectedKecamatan !== 'ALL' ? ` · Kecamatan: ${selectedKecamatan}` : ''}
                {searchText.trim() ? ` · Kata kunci: "${searchText.trim()}"` : ''}
              </>
            ) : (
              <>
                Menampilkan halaman{' '}
                <strong className="font-mono text-slate-900 tabular-nums">
                  {paginationMeta.currentPage}
                </strong>{' '}
                dari{' '}
                <strong className="font-mono text-slate-900 tabular-nums">
                  {paginationMeta.totalPages}
                </strong>{' '}
                ({paginationMeta.displayStart.toLocaleString('id-ID')}–
                {paginationMeta.displayEnd.toLocaleString('id-ID')} dari{' '}
                {filteredMembers.length.toLocaleString('id-ID')} atlet)
              </>
            )}
          </p>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {hasTenMultipliedSequence && !isLoading && (
        <div
          role="status"
          className="flex flex-col justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <span>
              Terdeteksi <strong>No. Urut tersimpan kelipatan 10 (10, 20, 30…)</strong> dari impor
              Excel sebelumnya (format desimal seperti <code>1.0</code>, <code>2.0</code>). Klik
              tombol di samping untuk merapikan langsung menjadi <strong>1, 2, 3…</strong> sesuai
              urutan atlet saat ini.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleRenumberSequential()}
            disabled={renumbering}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-amber-700 px-3.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-60 whitespace-nowrap"
          >
            {renumbering ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <ListOrdered className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Rapikan ke 1, 2, 3…
          </button>
        </div>
      )}

      {/* Exact 6-column Table + Actions */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-14 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-[#1E3A5F]" aria-hidden="true" />
            Memuat data atlet…
          </div>
        ) : filteredMembers.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <IdCard className="h-10 w-10 text-slate-300" aria-hidden="true" />
            <p className="mt-3 text-sm font-semibold text-slate-800">
              {hasActiveFilter
                ? 'Tidak ada atlet sesuai filter'
                : 'Belum ada data atlet di database FORKI JEPARA'}
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              {hasActiveFilter
                ? 'Coba ubah filter perguruan, kecamatan, atau kata kunci pencarian.'
                : 'Buka menu Input & Kartu untuk menambah data atlet baru atau mengimpor data CSV / Excel.'}
            </p>
            {!hasActiveFilter ? (
              onOpenInputCard ? (
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={onOpenInputCard}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#7D0606] px-4 text-xs font-semibold text-white hover:bg-[#5C0404]"
                  >
                    <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    Buka Menu Input &amp; Kartu
                  </button>
                </div>
              ) : null
            ) : (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-4 inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Tampilkan Semua Atlet
              </button>
            )}
          </div>
        ) : (
          <>
            {onConfirmDeleteBatch && selectedMemberKeys.size > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-red-200 bg-red-50 px-4 py-2.5 text-xs">
                <p className="font-semibold text-red-900">
                  {selectedMemberKeys.size.toLocaleString('id-ID')} anggota dipilih
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedMemberKeys(new Set())}
                    disabled={deletingBatch}
                    className="inline-flex h-8 items-center rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Batal Pilih
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteSelectedMembers}
                    disabled={deletingBatch}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-red-700 px-3 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                  >
                    {deletingBatch ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Hapus Terpilih ({selectedMemberKeys.size})
                  </button>
                </div>
              </div>
            )}

            {/* Mobile & Tablet (< lg): distinct bordered card per member, virtualized for long lists */}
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
              {visibleMobileMembers.map((m, relIdx) => {
                const idx = mobileVirtual.window.startIndex + relIdx;
                const statusInfo = getForkiStatusInfo(m);
                const fallbackSeq = paginationMeta.startIndex + idx + 1;
                return (
                <article
                  key={m.memberKey}
                  className={`space-y-3 rounded-xl border bg-white p-3.5 shadow-xs transition-shadow hover:shadow-sm sm:p-4 ${
                    selectedMemberKeys.has(m.memberKey)
                      ? 'border-red-400 ring-1 ring-red-200'
                      : 'border-slate-300 hover:border-slate-400'
                  }`}
                >
                  <div className="flex items-start gap-3 border-b border-slate-200 pb-3">
                    {onConfirmDeleteBatch && (
                      <input
                        type="checkbox"
                        checked={selectedMemberKeys.has(m.memberKey)}
                        onChange={() =>
                          setSelectedMemberKeys((prev) => toggleKeySelection(prev, m.memberKey))
                        }
                        aria-label={`Pilih anggota ${m.name}`}
                        className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 accent-red-700"
                      />
                    )}
                    <ForkiMemberAvatar
                      member={m}
                      size="md"
                      onClick={() => void handlePreviewCard(m)}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
                          <span className="font-semibold text-slate-500">
                            #{m.noUrut > 0 ? m.noUrut : fallbackSeq}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span className="font-bold text-[#14171A]">{m.memberId}</span>
                        </div>
                        <span
                          className={`shrink-0 text-[11px] font-semibold ${
                            statusInfo.effectiveStatus === 'aktif'
                              ? 'text-emerald-700'
                              : statusInfo.isExpired
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {statusInfo.detailLabel}
                        </span>
                      </div>
                      <h3 className="mt-1.5 text-sm font-bold leading-snug text-slate-900 break-words sm:text-[15px]">
                        {m.name}
                      </h3>
                    </div>
                  </div>

                  <dl className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg border border-slate-200/80 bg-slate-50/75 p-2.5 text-xs">
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Perguruan
                      </dt>
                      <dd className="mt-0.5 font-semibold text-slate-800 break-words">
                        {m.perguruan || '-'}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Kecamatan
                      </dt>
                      <dd className="mt-0.5 font-semibold text-[#1E3A5F] break-words">
                        {extractKecamatan(m.address)}
                      </dd>
                    </div>
                    <div className="col-span-2 min-w-0 sm:col-span-1">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Tempat, Tanggal Lahir
                      </dt>
                      <dd className="mt-0.5 text-slate-700 break-words">{m.ttl || '-'}</dd>
                    </div>
                    <div className="col-span-2 min-w-0 sm:col-span-1">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Masa Berlaku
                      </dt>
                      <dd
                        className={`mt-0.5 ${
                          statusInfo.isExpired ? 'font-semibold text-red-700' : 'text-slate-700'
                        }`}
                      >
                        {m.validUntil || '-'}
                      </dd>
                    </div>
                    <div className="col-span-2 min-w-0 border-t border-slate-200/70 pt-2">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Alamat
                      </dt>
                      <dd className="mt-0.5 text-slate-700 break-words">{m.address || '-'}</dd>
                    </div>
                  </dl>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-2.5">
                    <button
                      type="button"
                      onClick={() => void handlePreviewCard(m)}
                      title={`Lihat kartu ${m.name}`}
                      aria-label={`Lihat kartu ${m.name}`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#7D0606] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#5C0404] active:bg-[#420202]"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      Lihat Kartu
                    </button>
                    <button
                      type="button"
                      onClick={() => void openEditModal(m)}
                      title={`Edit ${m.name}`}
                      aria-label={`Edit ${m.name}`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-[#1E3A5F] hover:bg-slate-50 hover:text-[#1E3A5F]"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onConfirmDelete(m, async () => {
                          await deleteForkiMember(m.memberKey);
                          onAuditEvent?.({
                            action: 'member_delete',
                            targetLabel: m.name,
                            targetId: m.memberId,
                            summary: `Menghapus data atlet ${m.name} (${m.memberId})`,
                          });
                          onStatusMessage(`Data atlet ${m.memberId} dihapus.`);
                          void reloadMembers();
                        })
                      }
                      title={`Hapus ${m.name}`}
                      aria-label={`Hapus ${m.name}`}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 bg-red-50/70 px-2.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-600 hover:text-white"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Hapus
                    </button>
                  </div>
                </article>
                );
              })}
              </div>
            </div>

            {/* Desktop (>= lg): compact 100%-width virtualized table, zero horizontal scroll */}
            <div
              ref={desktopVirtual.containerRef}
              onScroll={desktopVirtual.onScroll}
              className={`hidden lg:block ${
                desktopVirtual.isVirtualized
                  ? 'max-h-[620px] overflow-y-auto overscroll-contain'
                  : ''
              }`}
            >
              <table className="w-full table-fixed text-left text-xs">
                <thead className="sticky top-0 z-10 border-b-2 border-slate-300 bg-slate-100 text-[11px] font-bold uppercase tracking-wide text-slate-700">
                  <tr>
                    {onConfirmDeleteBatch && (
                      <th className="w-10 px-2.5 py-3 text-center">
                        <input
                          ref={selectAllHeaderRef}
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={() =>
                            setSelectedMemberKeys((prev) =>
                              toggleAllVisibleKeys(prev, visibleMemberKeys)
                            )
                          }
                          aria-label="Pilih semua anggota pada halaman ini"
                          className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-red-700"
                        />
                      </th>
                    )}
                    <th className="w-12 px-2.5 py-3 text-center">No.</th>
                    <th className="w-[29%] px-3 py-3">Foto &amp; Atlet</th>
                    <th className="w-[26%] px-3 py-3">Alamat &amp; Kecamatan</th>
                    <th className="w-[13%] px-3 py-3">Perguruan</th>
                    <th className="w-[16%] px-3 py-3">Status &amp; Berlaku</th>
                    <th className="w-[128px] px-3 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {desktopVirtual.isVirtualized && desktopVirtual.window.offsetTop > 0 && (
                    <tr aria-hidden="true">
                      <td
                        colSpan={onConfirmDeleteBatch ? 7 : 6}
                        style={{ height: desktopVirtual.window.offsetTop, padding: 0, border: 0 }}
                      />
                    </tr>
                  )}
                  {visibleDesktopMembers.map((m, relIdx) => {
                    const idx = desktopVirtual.window.startIndex + relIdx;
                    const statusInfo = getForkiStatusInfo(m);
                    const fallbackSeq = paginationMeta.startIndex + idx + 1;
                    return (
                    <tr
                      key={m.memberKey}
                      className={`align-top transition-colors ${
                        selectedMemberKeys.has(m.memberKey)
                          ? 'bg-red-50/70 hover:bg-red-50'
                          : 'odd:bg-white even:bg-slate-50/60 hover:bg-slate-100/80'
                      }`}
                    >
                      {onConfirmDeleteBatch && (
                        <td className="px-2.5 py-3.5 text-center">
                          <input
                            type="checkbox"
                            checked={selectedMemberKeys.has(m.memberKey)}
                            onChange={() =>
                              setSelectedMemberKeys((prev) => toggleKeySelection(prev, m.memberKey))
                            }
                            aria-label={`Pilih anggota ${m.name}`}
                            className="mt-0.5 h-4 w-4 cursor-pointer rounded border-slate-300 accent-red-700"
                          />
                        </td>
                      )}
                      <td className="px-2.5 py-3.5 text-center font-mono font-semibold text-slate-600 tabular-nums">
                        {m.noUrut > 0 ? m.noUrut : fallbackSeq}
                      </td>
                      <td className="px-3 py-3.5 break-words">
                        <div className="flex items-start gap-3">
                          <ForkiMemberAvatar
                            member={m}
                            size="sm"
                            onClick={() => void handlePreviewCard(m)}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-slate-900 leading-snug">{m.name}</div>
                            <div className="mt-0.5 font-mono text-[11px] font-semibold text-[#7D0606]">
                              {m.memberId}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500">{m.ttl || '-'}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3.5 break-words">
                        <div className="text-slate-700 leading-snug">{m.address || '-'}</div>
                        <div className="mt-0.5 text-[11px] font-semibold text-[#1E3A5F]">
                          Kec. {extractKecamatan(m.address)}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 font-semibold text-slate-800 break-words">
                        {m.perguruan || '-'}
                      </td>
                      <td className="px-3 py-3.5 break-words">
                        <span
                          className={`inline-flex rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                            statusInfo.effectiveStatus === 'aktif'
                              ? 'bg-emerald-50 text-emerald-700'
                              : statusInfo.isExpired
                                ? 'bg-red-50 text-red-700'
                                : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {statusInfo.detailLabel}
                        </span>
                        <div
                          className={`mt-1 text-[10px] ${
                            statusInfo.isExpired ? 'font-medium text-red-700' : 'text-slate-500'
                          }`}
                        >
                          s.d. {m.validUntil || '-'}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handlePreviewCard(m)}
                            title={`Lihat kartu ${m.name}`}
                            aria-label={`Lihat kartu ${m.name}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:border-[#7D0606] hover:bg-red-50 hover:text-[#7D0606]"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void openEditModal(m)}
                            title={`Edit ${m.name}`}
                            aria-label={`Edit ${m.name}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:border-[#1E3A5F] hover:bg-slate-100 hover:text-[#1E3A5F]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onConfirmDelete(m, async () => {
                                await deleteForkiMember(m.memberKey);
                                onAuditEvent?.({
                                  action: 'member_delete',
                                  targetLabel: m.name,
                                  targetId: m.memberId,
                                  summary: `Menghapus data atlet ${m.name} (${m.memberId})`,
                                });
                                onStatusMessage(`Data atlet ${m.memberId} dihapus.`);
                                void reloadMembers();
                              })
                            }
                            title={`Hapus ${m.name}`}
                            aria-label={`Hapus ${m.name}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-red-200 bg-white text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                  {desktopVirtual.isVirtualized && desktopVirtual.window.offsetBottom > 0 && (
                    <tr aria-hidden="true">
                      <td
                        colSpan={onConfirmDeleteBatch ? 7 : 6}
                        style={{ height: desktopVirtual.window.offsetBottom, padding: 0, border: 0 }}
                      />
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <PaginationBar
              currentPage={paginationMeta.currentPage}
              pageSize={pageSize}
              totalItems={filteredMembers.length}
              itemLabel="atlet"
              accent="crimson"
              isLoading={isLoading}
              onPageChange={handlePageChange}
              onPageSizeChange={(nextSize) => {
                setPageSize(nextSize);
                setCurrentPage(1);
              }}
            />
          </>
        )}
      </div>

      {/* Add / Edit Athlete Modal */}
      {formOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingMember ? 'Edit Atlet FORKI JEPARA' : 'Tambah Atlet FORKI JEPARA'}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                {editingMember ? `Edit Atlet (${editingMember.memberId})` : 'Tambah Atlet Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Tutup form"
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitForm(e)} className="mt-4 space-y-3.5">
              {/* Photo upload + optional photo link */}
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="flex items-center gap-4">
                  <div className="flex h-20 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-[#7D0606]/40 bg-white">
                    {photoPreview || normalizeForkiPhotoUrl(form.photoUrl) ? (
                      <img
                        src={photoPreview || normalizeForkiPhotoUrl(form.photoUrl)}
                        alt="Foto atlet"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover object-[50%_22%]"
                      />
                    ) : (
                      <UserRound className="h-7 w-7 text-slate-400" aria-hidden="true" />
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handlePickPhoto(e)}
                      className="hidden"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Unggah Foto
                      </button>
                      {photoPreview && (
                        <button
                          type="button"
                          onClick={() => setCropSourceUrl(rawUploadedPhotoUrl || photoPreview)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5 text-[#7D0606]" aria-hidden="true" />
                          Atur Foto
                        </button>
                      )}
                      {(photoPreview || form.photoUrl) && (
                        <button
                          type="button"
                          onClick={() => {
                            setPhotoPreview(null);
                            setRawUploadedPhotoUrl(null);
                            setForm((prev) => ({
                              ...prev,
                              photoUrl: '',
                              photoDataUrl: null,
                              removePhoto: true,
                            }));
                          }}
                          className="inline-flex h-8 items-center rounded-lg px-2 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          Hapus Foto
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Unggah foto untuk mengatur posisi, zoom &amp; rotasi pas di bingkai kartu (4:5), atau tempel Link Foto.
                    </p>
                  </div>
                </div>

                <div>
                  <label htmlFor="forki-photo-url" className="block text-[11px] font-semibold text-slate-700">
                    Link Foto (URL / Google Drive, opsional)
                  </label>
                  <input
                    id="forki-photo-url"
                    type="url"
                    maxLength={FORKI_MAX_PHOTO_URL_LEN}
                    value={form.photoUrl || ''}
                    onChange={(e) => setForm((p) => ({ ...p, photoUrl: e.target.value }))}
                    placeholder="https://drive.google.com/file/d/... atau https://.../foto.jpg"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs placeholder:text-slate-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="forki-no-urut" className="block text-xs font-semibold text-slate-700">
                    No. Urut
                  </label>
                  <input
                    id="forki-no-urut"
                    type="number"
                    min={0}
                    max={999999}
                    value={form.noUrut ?? 0}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, noUrut: Number.parseInt(e.target.value, 10) || 0 }))
                    }
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="forki-id" className="block text-xs font-semibold text-slate-700">
                    No. Registrasi *
                  </label>
                  <input
                    id="forki-id"
                    type="text"
                    required
                    disabled={Boolean(editingMember)}
                    maxLength={FORKI_MAX_ID_LEN}
                    value={form.memberId}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, memberId: e.target.value.toUpperCase() }))
                    }
                    placeholder="Contoh: A.2026120001"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs uppercase disabled:bg-slate-100"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="forki-name" className="block text-xs font-semibold text-slate-700">
                  Nama Atlet (huruf kapital) *
                </label>
                <input
                  id="forki-name"
                  type="text"
                  required
                  maxLength={FORKI_MAX_NAME_LEN}
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value.toUpperCase() }))}
                  placeholder="Contoh: RAFAEL AGHAYEV"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-xs uppercase"
                />
              </div>

              <div>
                <label htmlFor="forki-ttl" className="block text-xs font-semibold text-slate-700">
                  Tempat, Tanggal Lahir
                </label>
                <input
                  id="forki-ttl"
                  type="text"
                  maxLength={FORKI_MAX_TTL_LEN}
                  value={form.ttl}
                  onChange={(e) => setForm((p) => ({ ...p, ttl: e.target.value }))}
                  placeholder="Contoh: JEPARA, 3 NOVEMBER 2000"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-xs"
                />
              </div>

              <div>
                <label htmlFor="forki-address" className="block text-xs font-semibold text-slate-700">
                  Alamat
                </label>
                <input
                  id="forki-address"
                  type="text"
                  maxLength={FORKI_MAX_ADDRESS_LEN}
                  value={form.address}
                  onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
                  placeholder="Contoh: SENDANG KALINYAMATAN JEPARA"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-xs"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="forki-perguruan" className="block text-xs font-semibold text-slate-700">
                    Perguruan
                  </label>
                  <input
                    id="forki-perguruan"
                    type="text"
                    maxLength={FORKI_MAX_PERGURUAN_LEN}
                    value={form.perguruan}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, perguruan: e.target.value.toUpperCase() }))
                    }
                    placeholder="INKAI / INKANAS"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-xs uppercase"
                  />
                </div>
                <div>
                  <label htmlFor="forki-valid" className="block text-xs font-semibold text-slate-700">
                    Masa Berlaku
                  </label>
                  <input
                    id="forki-valid"
                    type="text"
                    maxLength={FORKI_MAX_VALID_UNTIL_LEN}
                    value={form.validUntil || ''}
                    onChange={(e) => setForm((p) => ({ ...p, validUntil: e.target.value }))}
                    placeholder="30 DESEMBER 2028"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="forki-status" className="block text-xs font-semibold text-slate-700">
                    Status
                  </label>
                  <select
                    id="forki-status"
                    value={form.status || 'aktif'}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, status: e.target.value as ForkiMemberStatus }))
                    }
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
                  >
                    <option value="aktif">Aktif</option>
                    <option value="nonaktif">Nonaktif</option>
                  </select>
                </div>
              </div>

              {getForkiStatusInfo({ status: form.status, validUntil: form.validUntil }).isExpired && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] font-medium text-red-800">
                  Catatan: Tanggal masa berlaku sudah terlewati. Status keanggotaan otomatis tampil sebagai{' '}
                  <strong>Tidak Aktif (Masa berlaku habis)</strong>.
                </p>
              )}

              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-700" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#7D0606] px-5 text-xs font-semibold text-white hover:bg-[#5C0404] disabled:opacity-60"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Simpan Atlet
                </button>
              </div>
            </form>
          </div>
        </div>
      )}



      {/* Digital Member Card Preview Modal */}
      {previewMember && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau Kartu Anggota FORKI JEPARA"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2.5 sm:p-4"
        >
          <div className="max-h-[96dvh] w-full max-w-2xl min-w-0 overflow-y-auto overflow-x-hidden rounded-2xl bg-slate-50 p-3 shadow-2xl sm:p-5">
            <div className="mb-2.5 flex items-center justify-between gap-2 sm:mb-4">
              <h3 className="min-w-0 truncate text-xs font-bold text-slate-900 sm:text-sm">
                Pratinjau KTA — {previewMember.memberId}
              </h3>
              <button
                type="button"
                onClick={() => setPreviewMember(null)}
                aria-label="Tutup pratinjau kartu"
                className="shrink-0 rounded-md p-1 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {loadingPreview ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-[#7D0606]" />
                Memuat foto kartu…
              </div>
            ) : (
              <ForkiMemberCard
                member={previewMember}
                frontTemplateUrl={frontTemplateUrl}
                backTemplateUrl={backTemplateUrl}
                fitViewport
              />
            )}
          </div>
        </div>
      )}

      {/* Recapitulation Archive Report Print / PDF Modal */}
      {recapOpen && (
        <ForkiRecapPrintModal
          allMembers={allMembers}
          filteredMembers={filteredMembers}
          hasActiveFilter={hasActiveFilter}
          filterDescription={[
            selectedPerguruan !== 'ALL' ? `Perguruan: ${selectedPerguruan}` : '',
            selectedKecamatan !== 'ALL' ? `Kecamatan: ${selectedKecamatan}` : '',
            statusFilter !== 'all' ? `Status: ${statusFilter}` : '',
            searchText.trim() ? `Pencarian: "${searchText.trim()}"` : '',
          ]
            .filter(Boolean)
            .join(' · ') || 'Semua Anggota'}
          onClose={() => setRecapOpen(false)}
          onStatusMessage={onStatusMessage}
        />
      )}

      {/* Interactive Photo Crop & Frame Modal */}
      {cropSourceUrl && (
        <ForkiPhotoCropModal
          sourceDataUrl={cropSourceUrl}
          maxChars={FORKI_MAX_PHOTO_CHARS - 20_000}
          targetWidth={520}
          onCancel={() => setCropSourceUrl(null)}
          onConfirm={(cropped) => {
            setRawUploadedPhotoUrl(cropSourceUrl);
            setPhotoPreview(cropped);
            setForm((prev) => ({ ...prev, photoDataUrl: cropped, removePhoto: false }));
            setCropSourceUrl(null);
          }}
        />
      )}
    </div>
  );
};

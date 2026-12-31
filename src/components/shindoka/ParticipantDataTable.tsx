import React, { useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  CloudDownload,
  CloudUpload,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Pencil,
  Plus,
  Search,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ShindokaParticipant } from '../../types/shindoka';
import { formatTingkatSabuk, normalizeQrKey } from '../../lib/shindokaNormalizer';
import {
  ALL_EVENT_FOLDERS_ID,
  UNGROUPED_EVENT_FOLDER_ID,
  deriveEventFolderSummaries,
  getParticipantEventFolder,
  matchesEventFolderFilter,
  mergeEventFolderNames,
  normalizeEventFolderName,
  withParticipantEventFolder,
} from '../../lib/shindokaEventFolders';
import {
  downloadSampleShindokaExcel,
  parseUploadedSpreadsheetFiles,
} from '../../lib/shindokaSpreadsheet';
import { GoogleDriveTemplatePickerModal } from '../GoogleDriveTemplatePickerModal';

interface ParticipantDataTableProps {
  participants: ShindokaParticipant[];
  onReplaceParticipants: (
    rows: ShindokaParticipant[],
    sourceInfo: string,
    options?: { targetFolder?: string; append?: boolean }
  ) => void;
  onAddParticipant?: (participant: ShindokaParticipant) => void | Promise<void>;
  onUpdateParticipant: (id: string, patch: Partial<ShindokaParticipant>) => void | Promise<void>;
  onDeleteParticipant?: (participant: ShindokaParticipant) => void;
  onDeleteParticipantsBulk?: (participants: ShindokaParticipant[]) => void | Promise<void>;
  onToggleSelect: (id: string) => void;
  onToggleSelectFiltered: (filteredIds: string[], selectAll: boolean) => void;
  onSyncToSupabase: (rowsToSync: ShindokaParticipant[]) => Promise<void>;
  onLoadFromSupabase: () => Promise<void>;
  onPreviewParticipant: (participant: ShindokaParticipant) => void;
  isAdminLoggedIn: boolean;
  onOpenAdminLogin: () => void;
  syncingSupabase: boolean;
  compactMode?: boolean;
  eventFolders?: string[];
  activeEventFolder?: string;
  onChangeActiveEventFolder?: (folder: string) => void;
  onCreateEventFolder?: (name: string) => { ok: boolean; error?: string };
  onRenameEventFolder?: (
    oldName: string,
    newName: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteEventFolder?: (
    folderName: string,
    mode: 'unassign' | 'delete-participants'
  ) => Promise<void>;
  onMoveParticipantsToFolder?: (ids: string[], folderName: string) => Promise<void>;
}

interface ParticipantDraftForm {
  id: string | null;
  no: string;
  nomorIjazah: string;
  nama: string;
  ttl: string;
  alamat: string;
  tanggalUjian: string;
  pengcab: string;
  sabuk: string;
  kyu: string;
  dikeluarkan: string;
  padaTanggal: string;
  eventFolder: string;
  fotoDriveUrl: string;
  pdfDriveUrl: string;
}

const EMPTY_DRAFT: ParticipantDraftForm = {
  id: null,
  no: '',
  nomorIjazah: '',
  nama: '',
  ttl: '',
  alamat: '',
  tanggalUjian: '',
  pengcab: '',
  sabuk: '',
  kyu: '',
  dikeluarkan: '',
  padaTanggal: '',
  eventFolder: '',
  fotoDriveUrl: '',
  pdfDriveUrl: '',
};

const PAGE_SIZE = 25;

export const ParticipantDataTable: React.FC<ParticipantDataTableProps> = ({
  participants,
  onReplaceParticipants,
  onAddParticipant,
  onUpdateParticipant,
  onDeleteParticipant,
  onDeleteParticipantsBulk,
  onToggleSelect,
  onToggleSelectFiltered,
  onSyncToSupabase,
  onLoadFromSupabase,
  onPreviewParticipant,
  isAdminLoggedIn,
  onOpenAdminLogin,
  syncingSupabase,
  compactMode = false,
  eventFolders = [],
  activeEventFolder = ALL_EVENT_FOLDERS_ID,
  onChangeActiveEventFolder,
  onCreateEventFolder,
  onRenameEventFolder,
  onDeleteEventFolder,
  onMoveParticipantsToFolder,
}) => {
  const [internalActiveFolder, setInternalActiveFolder] = useState<string>(ALL_EVENT_FOLDERS_ID);
  const currentActiveFolder = onChangeActiveEventFolder ? activeEventFolder : internalActiveFolder;
  const setCurrentActiveFolder = (next: string) => {
    if (onChangeActiveEventFolder) {
      onChangeActiveEventFolder(next);
    } else {
      setInternalActiveFolder(next);
    }
    setPage(1);
  };

  const [search, setSearch] = useState('');
  const [pengcabFilter, setPengcabFilter] = useState('');
  const [sabukFilter, setSabukFilter] = useState('');
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ParticipantDraftForm>(EMPTY_DRAFT);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [driveImportOpen, setDriveImportOpen] = useState(false);

  const [importTargetFolder, setImportTargetFolder] = useState<string>('__active__');
  const [appendOnImport, setAppendOnImport] = useState<boolean>(true);
  const [moveTargetFolder, setMoveTargetFolder] = useState<string>('');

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

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const folderSummary = useMemo(
    () => deriveEventFolderSummaries(participants, eventFolders),
    [participants, eventFolders]
  );

  const allFolderNames = useMemo(
    () => mergeEventFolderNames(eventFolders, participants),
    [eventFolders, participants]
  );

  const folderScopedParticipants = useMemo(
    () => participants.filter((p) => matchesEventFolderFilter(p, currentActiveFolder)),
    [participants, currentActiveFolder]
  );

  const pengcabOptions = useMemo(() => {
    const set = new Set<string>();
    folderScopedParticipants.forEach((p) => {
      if (p.pengcab) set.add(p.pengcab);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [folderScopedParticipants]);

  const sabukOptions = useMemo(() => {
    const set = new Set<string>();
    folderScopedParticipants.forEach((p) => {
      if (p.tingkatSabuk) set.add(p.tingkatSabuk);
      else if (p.sabuk) set.add(p.sabuk);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [folderScopedParticipants]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return folderScopedParticipants.filter((p) => {
      if (pengcabFilter && p.pengcab !== pengcabFilter) return false;
      const sabukLabel = p.tingkatSabuk || p.sabuk;
      if (sabukFilter && sabukLabel !== sabukFilter) return false;
      if (!q) return true;
      return (
        p.nama.toLowerCase().includes(q) ||
        p.nomorIjazah.toLowerCase().includes(q) ||
        p.qrKey.toLowerCase().includes(q) ||
        getParticipantEventFolder(p).toLowerCase().includes(q)
      );
    });
  }, [folderScopedParticipants, search, pengcabFilter, sabukFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  const selectedParticipants = useMemo(
    () => folderScopedParticipants.filter((p) => p.selected),
    [folderScopedParticipants]
  );

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((p) => Boolean(p.selected));

  const processPickedFiles = async (pickedFiles: File[]) => {
    if (pickedFiles.length === 0) return;
    setUploadError(null);
    setUploadStatus('Membaca seluruh sheet Excel / file CSV...');
    try {
      const result = await parseUploadedSpreadsheetFiles(pickedFiles);
      if (result.participants.length === 0) {
        setUploadError('Tidak ada baris peserta valid yang ditemukan pada file tersebut.');
        setUploadStatus(null);
        return;
      }

      let resolvedTargetFolder: string | undefined;
      if (importTargetFolder === '__active__') {
        if (
          currentActiveFolder !== ALL_EVENT_FOLDERS_ID &&
          currentActiveFolder !== UNGROUPED_EVENT_FOLDER_ID
        ) {
          resolvedTargetFolder = currentActiveFolder;
        }
      } else if (importTargetFolder === UNGROUPED_EVENT_FOLDER_ID) {
        resolvedTargetFolder = '';
      } else if (importTargetFolder) {
        resolvedTargetFolder = importTargetFolder;
      }

      const summary = `${result.participants.length} peserta dimuat dari ${result.sheetNames.length} sheet/file (${result.sheetNames.join(', ')})`;
      onReplaceParticipants(result.participants, summary, {
        targetFolder: resolvedTargetFolder,
        append: participants.length > 0 ? appendOnImport : false,
      });
      setUploadStatus(
        resolvedTargetFolder
          ? `${summary} ke folder "${resolvedTargetFolder}".`
          : summary
      );
      setPage(1);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Gagal membaca file Excel/CSV.');
      setUploadStatus(null);
    }
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    await processPickedFiles(Array.from(files));
  };

  const openCreateModal = () => {
    setFormError(null);
    const defaultFolder =
      currentActiveFolder !== ALL_EVENT_FOLDERS_ID &&
      currentActiveFolder !== UNGROUPED_EVENT_FOLDER_ID
        ? currentActiveFolder
        : '';
    setDraft({
      ...EMPTY_DRAFT,
      no: String(folderScopedParticipants.length + 1),
      eventFolder: defaultFolder,
    });
    setFormOpen(true);
  };

  const openEditModal = (row: ShindokaParticipant) => {
    setFormError(null);
    setDraft({
      id: row.id,
      no: row.no,
      nomorIjazah: row.nomorIjazah,
      nama: row.nama,
      ttl: row.ttl,
      alamat: row.alamat,
      tanggalUjian: row.tanggalUjian,
      pengcab: row.pengcab,
      sabuk: row.sabuk,
      kyu: row.kyu,
      dikeluarkan: row.dikeluarkan,
      padaTanggal: row.padaTanggal,
      eventFolder: getParticipantEventFolder(row),
      fotoDriveUrl: row.fotoDriveUrl,
      pdfDriveUrl: row.pdfDriveUrl,
    });
    setFormOpen(true);
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNama = draft.nama.trim();
    const cleanNomor = draft.nomorIjazah.trim();
    if (!cleanNama) {
      setFormError('Nama Lengkap peserta wajib diisi.');
      return;
    }
    if (!cleanNomor) {
      setFormError('Nomor Ijazah wajib diisi agar QR Code dan verifikasi berjalan.');
      return;
    }

    const cleanSabuk = draft.sabuk.trim();
    const cleanKyu = draft.kyu.trim();
    const cleanFolder = normalizeEventFolderName(draft.eventFolder);
    const tingkatSabuk = formatTingkatSabuk(cleanSabuk, cleanKyu);
    const nextQrKey = normalizeQrKey(cleanNomor);

    if (draft.id) {
      void onUpdateParticipant(draft.id, {
        no: draft.no.trim(),
        nomorIjazah: cleanNomor,
        qrKey: nextQrKey,
        nama: cleanNama,
        ttl: draft.ttl.trim(),
        alamat: draft.alamat.trim(),
        tanggalUjian: draft.tanggalUjian.trim(),
        pengcab: draft.pengcab.trim(),
        sabuk: cleanSabuk,
        kyu: cleanKyu,
        tingkatSabuk,
        dikeluarkan: draft.dikeluarkan.trim(),
        padaTanggal: draft.padaTanggal.trim(),
        eventFolder: cleanFolder || undefined,
        fotoDriveUrl: draft.fotoDriveUrl.trim(),
        pdfDriveUrl: draft.pdfDriveUrl.trim(),
      });
      setFormOpen(false);
      return;
    }

    const baseCreated: ShindokaParticipant = {
      id: `shindoka_${nextQrKey}_${Date.now().toString(36)}`,
      no: draft.no.trim() || String(participants.length + 1),
      nomorIjazah: cleanNomor,
      qrKey: nextQrKey,
      nama: cleanNama,
      ttl: draft.ttl.trim(),
      alamat: draft.alamat.trim(),
      tanggalUjian: draft.tanggalUjian.trim(),
      pengcab: draft.pengcab.trim(),
      sabuk: cleanSabuk,
      kyu: cleanKyu,
      tingkatSabuk,
      dikeluarkan: draft.dikeluarkan.trim(),
      padaTanggal: draft.padaTanggal.trim(),
      fotoDriveUrl: draft.fotoDriveUrl.trim(),
      pdfDriveUrl: draft.pdfDriveUrl.trim(),
      extraColumns: {},
      selected: false,
    };
    const created = withParticipantEventFolder(baseCreated, cleanFolder);
    void onAddParticipant?.(created);
    setFormOpen(false);
    setPage(1);
  };

  const handleSubmitFolderModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderModal) return;
    const clean = normalizeEventFolderName(folderModal.name);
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
      setFolderModal(null);
      return;
    }

    if (!folderModal.oldName || !onRenameEventFolder) {
      setFolderModal(null);
      return;
    }
    setFolderModal((prev) => (prev ? { ...prev, submitting: true, error: null } : prev));
    const res = await onRenameEventFolder(folderModal.oldName, clean);
    if (!res.ok) {
      setFolderModal((prev) =>
        prev ? { ...prev, submitting: false, error: res.error || 'Gagal mengubah nama folder.' } : prev
      );
      return;
    }
    setFolderModal(null);
  };

  const handleConfirmDeleteFolder = async (mode: 'unassign' | 'delete-participants') => {
    if (!deleteFolderModal || !onDeleteEventFolder) return;
    setDeleteFolderModal((prev) => (prev ? { ...prev, submitting: true } : prev));
    await onDeleteEventFolder(deleteFolderModal.folderName, mode);
    setDeleteFolderModal(null);
  };

  return (
    <div className="space-y-5">
      {/* Panel Impor Excel & Multi-CSV */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-950">
              <FileSpreadsheet className="h-4 w-4 text-slate-700" />
              Impor Data Peserta Excel (.xlsx / .xls) &amp; Multi-CSV
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Seluruh sheet di dalam berkas Excel otomatis digabungkan menjadi satu tabel peserta, atau pilih beberapa berkas <code className="font-mono">.csv</code> sekaligus.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".xlsx,.xls,.xlsm,.csv"
              className="hidden"
              onChange={(e) => {
                void handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap sm:h-10 sm:min-h-0"
            >
              <Upload className="h-4 w-4" />
              Unggah Excel / CSV
            </button>
            <button
              type="button"
              onClick={() => setDriveImportOpen(true)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-4 text-xs font-semibold text-slate-800 hover:border-slate-400 hover:bg-slate-100 whitespace-nowrap sm:h-10 sm:min-h-0"
            >
              <FolderOpen className="h-4 w-4" />
              Ambil dari Drive
            </button>
            <button
              type="button"
              onClick={downloadSampleShindokaExcel}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 whitespace-nowrap sm:h-10 sm:min-h-0"
            >
              <Download className="h-3.5 w-3.5" />
              Contoh Format Excel
            </button>
          </div>
        </div>

        {uploadStatus && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50/80 px-4 py-2.5 text-xs font-medium text-emerald-950">
            {uploadStatus}
          </div>
        )}
        {uploadError && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-900">
            {uploadError}
          </div>
        )}

        {/* Opsi Tujuan Folder saat Impor */}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-3.5 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="import-target-folder" className="font-medium text-slate-700">
              Folder tujuan impor:
            </label>
            <select
              id="import-target-folder"
              value={importTargetFolder}
              onChange={(e) => setImportTargetFolder(e.target.value)}
              className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-900"
            >
              <option value="__active__">
                {currentActiveFolder === ALL_EVENT_FOLDERS_ID ||
                currentActiveFolder === UNGROUPED_EVENT_FOLDER_ID
                  ? 'Ikuti Tanpa Folder'
                  : `Folder Aktif (${currentActiveFolder})`}
              </option>
              <option value={UNGROUPED_EVENT_FOLDER_ID}>Tanpa Folder</option>
              {allFolderNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          {participants.length > 0 && (
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={appendOnImport}
                onChange={(e) => setAppendOnImport(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-900"
              />
              Gabungkan dengan data event lain (tidak menghapus daftar lama)
            </label>
          )}
        </div>
      </div>

      {/* Pengelompokan Folder Event */}
      {(onCreateEventFolder || folderSummary.folders.length > 0 || folderSummary.ungroupedCount > 0) && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-950">
                <Folder className="h-4 w-4 text-slate-700" />
                Folder Event / Angkatan
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Pilih folder untuk melihat data per event, ubah nama folder, atau hapus folder beserta opsinya.
              </p>
            </div>
            {onCreateEventFolder && (
              <button
                type="button"
                onClick={() =>
                  setFolderModal({
                    mode: 'create',
                    name: '',
                    error: null,
                    submitting: false,
                  })
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:border-slate-400 hover:bg-slate-50 whitespace-nowrap"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                Folder Baru
              </button>
            )}
          </div>

          <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {/* Semua Event */}
            <button
              type="button"
              onClick={() => setCurrentActiveFolder(ALL_EVENT_FOLDERS_ID)}
              className={`flex items-center gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors ${
                currentActiveFolder === ALL_EVENT_FOLDERS_ID
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-slate-50/70 text-slate-800 hover:border-slate-300 hover:bg-white'
              }`}
            >
              <FolderOpen
                className={`h-4 w-4 shrink-0 ${
                  currentActiveFolder === ALL_EVENT_FOLDERS_ID ? 'text-white' : 'text-slate-500'
                }`}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold">Semua Event</p>
                <p
                  className={`text-[11px] tabular-nums ${
                    currentActiveFolder === ALL_EVENT_FOLDERS_ID
                      ? 'text-slate-300'
                      : 'text-slate-500'
                  }`}
                >
                  {participants.length} peserta
                </p>
              </div>
            </button>

            {/* Folder Per Event */}
            {folderSummary.folders.map((folder) => {
              const isActive =
                currentActiveFolder.toLowerCase() === folder.name.toLowerCase();
              return (
                <div
                  key={folder.name}
                  className={`flex items-center gap-2 rounded-lg border px-3.5 py-2.5 transition-colors ${
                    isActive
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setCurrentActiveFolder(folder.name)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <Folder
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? 'text-amber-300' : 'text-amber-600'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold">{folder.name}</p>
                      <p
                        className={`truncate text-[11px] tabular-nums ${
                          isActive ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {folder.count} peserta
                        {folder.withPdfCount > 0 ? ` · ${folder.withPdfCount} PDF` : ''}
                      </p>
                    </div>
                  </button>

                  {(onRenameEventFolder || onDeleteEventFolder) && (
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
                              ? 'text-slate-300 hover:bg-white/15 hover:text-white'
                              : 'text-slate-400 hover:bg-slate-200/70 hover:text-slate-900'
                          }`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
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
                              ? 'text-red-300 hover:bg-red-500/25 hover:text-white'
                              : 'text-slate-400 hover:bg-red-50 hover:text-red-700'
                          }`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Tanpa Folder */}
            {folderSummary.ungroupedCount > 0 && (
              <button
                type="button"
                onClick={() => setCurrentActiveFolder(UNGROUPED_EVENT_FOLDER_ID)}
                className={`flex items-center gap-3 rounded-lg border border-dashed px-3.5 py-3 text-left transition-colors ${
                  currentActiveFolder === UNGROUPED_EVENT_FOLDER_ID
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-300 bg-slate-50/50 text-slate-700 hover:border-slate-400 hover:bg-white'
                }`}
              >
                <Folder
                  className={`h-4 w-4 shrink-0 ${
                    currentActiveFolder === UNGROUPED_EVENT_FOLDER_ID
                      ? 'text-slate-300'
                      : 'text-slate-400'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold">Tanpa Folder</p>
                  <p
                    className={`text-[11px] tabular-nums ${
                      currentActiveFolder === UNGROUPED_EVENT_FOLDER_ID
                        ? 'text-slate-300'
                        : 'text-slate-500'
                    }`}
                  >
                    {folderSummary.ungroupedCount} peserta
                  </p>
                </div>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Filter, Sinkronisasi Supabase & Tabel */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {currentActiveFolder !== ALL_EVENT_FOLDERS_ID && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 bg-slate-50 px-4 py-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-2 text-xs">
              <FolderOpen className="h-4 w-4 shrink-0 text-amber-600" />
              <span className="truncate font-bold text-slate-950">
                {currentActiveFolder === UNGROUPED_EVENT_FOLDER_ID
                  ? 'Tanpa Folder'
                  : currentActiveFolder}
              </span>
              <span className="text-slate-500 tabular-nums">
                ({folderScopedParticipants.length} peserta)
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {onAddParticipant && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex h-8 items-center gap-1 rounded-md bg-slate-900 px-2.5 text-[11px] font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                >
                  <Plus className="h-3 w-3" />
                  Tambah Manual
                </button>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap"
              >
                <Upload className="h-3 w-3" />
                Impor ke Folder
              </button>
              {currentActiveFolder !== UNGROUPED_EVENT_FOLDER_ID && onRenameEventFolder && (
                <button
                  type="button"
                  onClick={() =>
                    setFolderModal({
                      mode: 'rename',
                      oldName: currentActiveFolder,
                      name: currentActiveFolder,
                      error: null,
                      submitting: false,
                    })
                  }
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap"
                >
                  <Pencil className="h-3 w-3" />
                  Ubah Nama
                </button>
              )}
              {currentActiveFolder !== UNGROUPED_EVENT_FOLDER_ID && onDeleteEventFolder && (
                <button
                  type="button"
                  onClick={() =>
                    setDeleteFolderModal({
                      folderName: currentActiveFolder,
                      count: folderScopedParticipants.length,
                      submitting: false,
                    })
                  }
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 text-[11px] font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap"
                >
                  <Trash2 className="h-3 w-3" />
                  Hapus Folder
                </button>
              )}
            </div>
          </div>
        )}
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Cari Nama, Nomor Ijazah, atau qr_key..."
                className="h-10 w-full rounded-lg border border-neutral-300 bg-white pl-9 pr-3 text-xs text-neutral-950 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
              />
            </div>

            <select
              value={pengcabFilter}
              onChange={(e) => {
                setPengcabFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-medium text-neutral-800"
            >
              <option value="">Semua Pengcab</option>
              {pengcabOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>

            <select
              value={sabukFilter}
              onChange={(e) => {
                setSabukFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-medium text-neutral-800"
            >
              <option value="">Semua Sabuk</option>
              {sabukOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
            {onAddParticipant && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-900 bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap sm:h-10 sm:min-h-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Peserta
              </button>
            )}
            <button
              type="button"
              onClick={() => void onLoadFromSupabase()}
              disabled={syncingSupabase}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3.5 text-xs font-semibold text-neutral-800 hover:border-neutral-400 hover:bg-neutral-50 disabled:opacity-50 whitespace-nowrap sm:h-10 sm:min-h-0"
            >
              <CloudDownload className="h-3.5 w-3.5" />
              Muat Supabase
            </button>

            {isAdminLoggedIn ? (
              <button
                type="button"
                disabled={syncingSupabase || participants.length === 0}
                onClick={() =>
                  void onSyncToSupabase(
                    selectedParticipants.length > 0 ? selectedParticipants : filtered
                  )
                }
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-red-800 px-4 text-xs font-semibold text-white hover:bg-red-900 disabled:opacity-50 whitespace-nowrap sm:h-10 sm:min-h-0"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                {syncingSupabase
                  ? 'Menyinkronkan...'
                  : selectedParticipants.length > 0
                    ? `Sinkronkan (${selectedParticipants.length})`
                    : `Sinkronkan (${filtered.length})`}
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAdminLogin}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-red-800 px-4 text-xs font-semibold text-white hover:bg-red-900 whitespace-nowrap sm:h-10 sm:min-h-0"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                Login Supabase untuk Sinkron
              </button>
            )}
          </div>
        </div>

        {/* Ringkasan Hitungan & Aksi Pindah Folder */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 bg-neutral-50/70 px-5 py-2.5 text-xs text-neutral-600">
          <div className="flex flex-wrap items-center gap-2.5 tabular-nums">
            <span>
              Total: <strong className="font-semibold text-neutral-950">{folderScopedParticipants.length}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Ditampilkan: <strong className="font-semibold text-neutral-950">{filtered.length}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Dicentang: <strong className="font-semibold text-red-800">{selectedParticipants.length}</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {onMoveParticipantsToFolder && selectedParticipants.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <FolderInput className="h-3.5 w-3.5 text-slate-500" />
                <select
                  value={moveTargetFolder}
                  onChange={(e) => setMoveTargetFolder(e.target.value)}
                  aria-label="Pilih folder tujuan pemindahan"
                  className="h-7 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-medium text-slate-800"
                >
                  <option value="">Keluarkan (Tanpa Folder)</option>
                  {allFolderNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    void onMoveParticipantsToFolder(
                      selectedParticipants.map((p) => p.id),
                      moveTargetFolder
                    )
                  }
                  className="inline-flex h-7 items-center rounded-md bg-slate-900 px-2.5 text-[11px] font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                >
                  Pindahkan ({selectedParticipants.length})
                </button>
              </div>
            )}

            {onDeleteParticipantsBulk && selectedParticipants.length > 0 && (
              <button
                type="button"
                disabled={syncingSupabase}
                onClick={() => void onDeleteParticipantsBulk(selectedParticipants)}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 text-[11px] font-semibold text-red-700 hover:bg-red-600 hover:text-white disabled:opacity-50 whitespace-nowrap"
              >
                <Trash2 className="h-3 w-3" />
                Hapus Terpilih ({selectedParticipants.length})
              </button>
            )}

            {filtered.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onToggleSelectFiltered(
                    filtered.map((r) => r.id),
                    !allFilteredSelected
                  )
                }
                className="text-xs font-semibold text-neutral-700 hover:text-neutral-950 whitespace-nowrap"
              >
                {allFilteredSelected ? 'Batal Centang Semua' : `Centang Semua (${filtered.length})`}
              </button>
            )}
          </div>
        </div>

        {/* Tampilan Kartu Ringkas khusus HP */}
        <div className={compactMode ? 'divide-y divide-slate-100' : 'divide-y divide-slate-100 md:hidden'}>
          {pageRows.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-slate-500">
              Belum ada data peserta. Unggah file Excel (.xlsx/.xls) atau CSV untuk memulai.
            </div>
          ) : (
            pageRows.map((row) => (
              <div key={row.id} className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <button
                      type="button"
                      onClick={() => onToggleSelect(row.id)}
                      aria-label={`Centang ${row.nama}`}
                      className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white"
                    >
                      {row.selected ? (
                        <CheckSquare className="h-4 w-4 text-red-800" />
                      ) : (
                        <Square className="h-4 w-4 text-slate-400" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900">
                        {row.nama}
                      </p>
                      <p className="mt-0.5 truncate font-mono text-[11px] font-semibold text-slate-700">
                        {row.nomorIjazah || row.qrKey}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {[
                          row.tingkatSabuk || row.sabuk,
                          row.pengcab,
                          getParticipantEventFolder(row),
                        ]
                          .filter(Boolean)
                          .join(' · ') || '-'}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                    #{row.no}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                  <span className={row.fotoDriveUrl ? 'font-medium text-emerald-800' : 'text-slate-400'}>
                    Foto: {row.fotoDriveUrl ? 'Terpasang' : 'Kosong'}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className={row.pdfDriveUrl ? 'font-medium text-emerald-800' : 'text-slate-400'}>
                    PDF:{' '}
                    {row.pdfDriveUrl ? (
                      <a
                        href={row.pdfDriveUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline hover:text-emerald-950"
                      >
                        Terpasang
                      </a>
                    ) : (
                      'Belum ada'
                    )}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openEditModal(row)}
                    className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => onPreviewParticipant(row)}
                    className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Preview
                  </button>
                  {onDeleteParticipant && (
                    <button
                      type="button"
                      onClick={() => onDeleteParticipant(row)}
                      aria-label={`Hapus ${row.nama}`}
                      className="inline-flex min-h-[42px] w-11 shrink-0 items-center justify-center rounded-lg border border-red-200 bg-white text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Tabel Responsif untuk Tablet, Laptop & Komputer */}
        <div className={compactMode ? 'hidden' : 'hidden overflow-x-auto md:block'}>
          <table className="w-full min-w-[960px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-500">
                <th className="w-10 px-3 py-3 text-center">
                  <button
                    type="button"
                    onClick={() =>
                      onToggleSelectFiltered(
                        filtered.map((r) => r.id),
                        !allFilteredSelected
                      )
                    }
                    aria-label="Pilih semua baris terfilter"
                  >
                    {allFilteredSelected ? (
                      <CheckSquare className="h-4 w-4 text-red-800" />
                    ) : (
                      <Square className="h-4 w-4 text-slate-400" />
                    )}
                  </button>
                </th>
                <th className="px-3 py-3">No</th>
                <th className="px-3 py-3">Nomor Ijazah &amp; QR Key</th>
                <th className="px-3 py-3">Nama Peserta</th>
                <th className="px-3 py-3">Pengcab</th>
                <th className="px-3 py-3">Tingkat Sabuk</th>
                <th className="px-3 py-3">Tautan Google Drive</th>
                <th className="px-3 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-sm text-slate-500">
                    Belum ada data peserta. Unggah file Excel (.xlsx/.xls) atau CSV untuk memulai.
                  </td>
                </tr>
              ) : (
                pageRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/80">
                    <td className="px-3 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => onToggleSelect(row.id)}
                        aria-label={`Centang ${row.nama}`}
                      >
                        {row.selected ? (
                          <CheckSquare className="h-4 w-4 text-red-800" />
                        ) : (
                          <Square className="h-4 w-4 text-slate-400" />
                        )}
                      </button>
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-slate-600">
                      {row.no}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-mono text-[11px] font-semibold text-slate-950">
                        {row.nomorIjazah || '-'}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500">
                        {row.qrKey}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-slate-900">{row.nama}</div>
                      <div className="text-[11px] text-slate-500">
                        {row.ttl || '-'}
                        {getParticipantEventFolder(row) && (
                          <span className="ml-1.5 font-medium text-amber-800">
                            · {getParticipantEventFolder(row)}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">{row.pengcab || '-'}</td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900">
                      {row.tingkatSabuk || row.sabuk || '-'}
                    </td>
                    <td className="px-3 py-2.5 text-[11px]">
                      <div className="flex flex-col gap-0.5">
                        <span
                          className={
                            row.fotoDriveUrl
                              ? 'font-medium text-emerald-800'
                              : 'text-slate-400'
                          }
                        >
                          Foto: {row.fotoDriveUrl ? 'Terpasang' : 'Kosong'}
                        </span>
                        <span
                          className={
                            row.pdfDriveUrl
                              ? 'font-medium text-emerald-800'
                              : 'text-slate-400'
                          }
                        >
                          PDF:{' '}
                          {row.pdfDriveUrl ? (
                            <a
                              href={row.pdfDriveUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="underline hover:text-emerald-950"
                            >
                              Terpasang
                            </a>
                          ) : (
                            'Belum ada'
                          )}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(row)}
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                        >
                          <Edit3 className="h-3 w-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onPreviewParticipant(row)}
                          className="inline-flex h-8 items-center gap-1 rounded-md bg-slate-900 px-3 text-[11px] font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                        >
                          <Eye className="h-3 w-3" />
                          Preview
                        </button>
                        {onDeleteParticipant && (
                          <button
                            type="button"
                            onClick={() => onDeleteParticipant(row)}
                            aria-label={`Hapus ${row.nama}`}
                            title="Hapus peserta"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-red-200 bg-white text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Paginasi */}
        {totalPages > 1 && (
          <div className="flex flex-col gap-2 border-t border-slate-200 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <span className="tabular-nums text-slate-600">
              Halaman {safePage} dari {totalPages}
            </span>
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 sm:h-8 sm:min-h-0 whitespace-nowrap"
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 sm:h-8 sm:min-h-0 whitespace-nowrap"
              >
                Berikutnya
              </button>
            </div>
          </div>
        )}
      </div>
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl sm:p-6">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-3.5">
              <div>
                <h3 className="text-base font-bold text-slate-950">
                  {draft.id ? 'Edit Data Peserta Ijazah' : 'Tambah Peserta Ijazah Manual'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Perbarui biodata peserta dan tautan Google Drive foto/PDF untuk ijazah &amp; verifikasi QR.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Tutup form peserta"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    No. Urut
                  </label>
                  <input
                    type="text"
                    value={draft.no}
                    onChange={(e) => setDraft((d) => ({ ...d, no: e.target.value }))}
                    placeholder="1"
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-950"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Nomor Ijazah <span className="text-red-700">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={draft.nomorIjazah}
                    onChange={(e) => setDraft((d) => ({ ...d, nomorIjazah: e.target.value }))}
                    placeholder="68 /071126-JPR/SHINDOKA-JTG/XII/26"
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-950"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Nama Lengkap <span className="text-red-700">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={draft.nama}
                    onChange={(e) => setDraft((d) => ({ ...d, nama: e.target.value }))}
                    placeholder="MUHAMMAD RIZKY PRATAMA"
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Tempat &amp; Tanggal Lahir
                  </label>
                  <input
                    type="text"
                    value={draft.ttl}
                    onChange={(e) => setDraft((d) => ({ ...d, ttl: e.target.value }))}
                    placeholder="Jepara, 14 Mei 2010"
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-950"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Pengcab / Perguruan
                  </label>
                  <input
                    type="text"
                    value={draft.pengcab}
                    onChange={(e) => setDraft((d) => ({ ...d, pengcab: e.target.value }))}
                    placeholder="Kabupaten Jepara"
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Alamat / Wilayah
                  </label>
                  <input
                    type="text"
                    value={draft.alamat}
                    onChange={(e) => setDraft((d) => ({ ...d, alamat: e.target.value }))}
                    placeholder="Jl. Kartini No. 18, Jepara"
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-950"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Sabuk
                  </label>
                  <input
                    type="text"
                    value={draft.sabuk}
                    onChange={(e) => setDraft((d) => ({ ...d, sabuk: e.target.value }))}
                    placeholder="BIRU"
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    KYU / DAN
                  </label>
                  <input
                    type="text"
                    value={draft.kyu}
                    onChange={(e) => setDraft((d) => ({ ...d, kyu: e.target.value }))}
                    placeholder="4"
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Tanggal Ujian
                  </label>
                  <input
                    type="text"
                    value={draft.tanggalUjian}
                    onChange={(e) => setDraft((d) => ({ ...d, tanggalUjian: e.target.value }))}
                    placeholder="20 Desember 2026"
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-950"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Dikeluarkan di
                  </label>
                  <input
                    type="text"
                    value={draft.dikeluarkan}
                    onChange={(e) => setDraft((d) => ({ ...d, dikeluarkan: e.target.value }))}
                    placeholder="Jepara"
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Pada Tanggal
                  </label>
                  <input
                    type="text"
                    value={draft.padaTanggal}
                    onChange={(e) => setDraft((d) => ({ ...d, padaTanggal: e.target.value }))}
                    placeholder="28 Desember 2026"
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-950"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  Folder Event / Angkatan (opsional)
                </label>
                <input
                  type="text"
                  list="shindoka-event-folders-datalist"
                  value={draft.eventFolder}
                  onChange={(e) => setDraft((d) => ({ ...d, eventFolder: e.target.value }))}
                  placeholder="Contoh: UKT Jepara Desember 2026"
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-950"
                />
                <datalist id="shindoka-event-folders-datalist">
                  {allFolderNames.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Link Foto Google Drive (opsional)
                  </label>
                  <input
                    type="url"
                    value={draft.fotoDriveUrl}
                    onChange={(e) => setDraft((d) => ({ ...d, fotoDriveUrl: e.target.value }))}
                    placeholder="https://drive.google.com/file/d/.../view"
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Link PDF Google Drive (opsional)
                  </label>
                  <input
                    type="url"
                    value={draft.pdfDriveUrl}
                    onChange={(e) => setDraft((d) => ({ ...d, pdfDriveUrl: e.target.value }))}
                    placeholder="https://drive.google.com/file/d/.../view"
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-950"
                  />
                </div>
              </div>

              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-900">
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3.5">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="h-9 rounded-lg bg-red-800 px-4 text-xs font-semibold text-white hover:bg-red-900"
                >
                  {draft.id ? 'Simpan Perubahan' : 'Tambahkan Peserta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {folderModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-950">
                {folderModal.mode === 'create' ? 'Buat Folder Event Baru' : 'Ubah Nama Folder Event'}
              </h3>
              <button
                type="button"
                onClick={() => setFolderModal(null)}
                aria-label="Tutup modal folder"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSubmitFolderModal(e)} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nama Event / Angkatan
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
                  placeholder="Contoh: UKT Jepara Desember 2026"
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-950 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                />
                {folderModal.mode === 'rename' && (
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    Seluruh peserta di dalam folder &ldquo;{folderModal.oldName}&rdquo; akan ikut berpindah ke nama folder baru.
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
                  className="h-9 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {folderModal.submitting
                    ? 'Menyimpan...'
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-950">Hapus Folder Event</h3>
              <button
                type="button"
                disabled={deleteFolderModal.submitting}
                onClick={() => setDeleteFolderModal(null)}
                aria-label="Tutup modal hapus folder"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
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
                    {deleteFolderModal.count} peserta
                  </strong>
                  . Pilih tindakan yang diinginkan:
                </p>
              ) : (
                <p>Folder ini sedang kosong dan tidak berisi data peserta.</p>
              )}
            </div>
            <div className="mt-5 flex flex-col gap-2">
              {deleteFolderModal.count > 0 ? (
                <>
                  <button
                    type="button"
                    disabled={deleteFolderModal.submitting}
                    onClick={() => void handleConfirmDeleteFolder('unassign')}
                    className="h-10 w-full rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    Hapus Folder Saja (Peserta Aman di Tanpa Folder)
                  </button>
                  <button
                    type="button"
                    disabled={deleteFolderModal.submitting}
                    onClick={() => void handleConfirmDeleteFolder('delete-participants')}
                    className="h-10 w-full rounded-lg border border-red-300 bg-red-50 px-4 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-50"
                  >
                    Hapus Folder &amp; Seluruh Peserta ({deleteFolderModal.count})
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={deleteFolderModal.submitting}
                  onClick={() => void handleConfirmDeleteFolder('unassign')}
                  className="h-10 w-full rounded-lg bg-red-800 px-4 text-xs font-semibold text-white hover:bg-red-900 disabled:opacity-50"
                >
                  {deleteFolderModal.submitting ? 'Menghapus...' : 'Hapus Folder'}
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

      {driveImportOpen && (
        <GoogleDriveTemplatePickerModal
          title="Ambil Spreadsheet / CSV Ijazah dari Google Drive"
          targetLabel="Impor Data Peserta Ijazah SHINDOKA"
          fileCategory="database"
          onSelectFile={async (file) => processPickedFiles([file])}
          onClose={() => setDriveImportOpen(false)}
        />
      )}
    </div>
  );
};

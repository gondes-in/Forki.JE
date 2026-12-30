import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  FileSpreadsheet,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  downloadDriveFileAsFile,
  DriveAuthExpiredError,
  listDriveFiles,
  searchDriveFolders,
  switchGoogleDriveAccount,
  type DriveFileItem,
  type DriveFolderItem,
} from '../lib/googleDriveService';
import {
  getDatabaseFileExtensionBadge,
  type DriveFileCategory,
} from '../lib/googleDriveUtils';
import { useGoogleDriveSession } from '../lib/useGoogleDriveSession';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GoogleDriveTemplatePickerModalProps {
  targetLabel: string;
  initialFolderQuery?: string;
  fileCategory?: DriveFileCategory;
  title?: string;
  onSelectFile: (file: File) => Promise<void>;
  onClose: () => void;
}

function formatFileSize(raw?: string): string {
  const bytes = Number(raw);
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDriveModifiedDate(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export const GoogleDriveTemplatePickerModal: React.FC<GoogleDriveTemplatePickerModalProps> = ({
  targetLabel,
  initialFolderQuery,
  fileCategory = 'images',
  title,
  onSelectFile,
  onClose,
}) => {
  const isDatabaseMode = fileCategory === 'database';
  const effectiveFolderQuery =
    initialFolderQuery !== undefined ? initialFolderQuery : isDatabaseMode ? '' : 'forki jepara';

  const session = useGoogleDriveSession();
  const accessToken = session?.accessToken || null;
  const driveEmail = session?.email || null;
  const [signingIn, setSigningIn] = useState(false);

  const [folders, setFolders] = useState<DriveFolderItem[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [searchText, setSearchText] = useState('');
  const [loading, setLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadFiles = useCallback(
    async (token: string, folderId: string, search: string) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const list = await listDriveFiles(token, {
          folderId: folderId || null,
          search,
          category: fileCategory,
        });
        setFiles(list);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat file dari Google Drive.');
      } finally {
        setLoading(false);
      }
    },
    [fileCategory]
  );

  const initializeDriveBrowse = useCallback(
    async (token: string) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const matchedFolders = await searchDriveFolders(token, effectiveFolderQuery);
        setFolders(matchedFolders);
        // For images with a target folder query (like "forki jepara"), default into that folder if found;
        // for database files, show all folders first so backups & spreadsheets appear right away.
        const defaultFolderId =
          !isDatabaseMode && effectiveFolderQuery ? matchedFolders[0]?.id || '' : '';
        setSelectedFolderId(defaultFolderId);
        await loadFiles(token, defaultFolderId, '');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal mencari folder di Google Drive.');
        setLoading(false);
      }
    },
    [effectiveFolderQuery, isDatabaseMode, loadFiles]
  );

  useEffect(() => {
    if (accessToken) {
      void initializeDriveBrowse(accessToken);
    } else {
      setFolders([]);
      setFiles([]);
      setSelectedFolderId('');
    }
  }, [accessToken, initializeDriveBrowse]);

  const handleConnect = async () => {
    setSigningIn(true);
    setErrorMsg(null);
    try {
      await connectGoogleDrive();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Login Google dibatalkan atau pop-up diblokir browser.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleSwitchAccount = async () => {
    setSigningIn(true);
    setErrorMsg(null);
    try {
      await switchGoogleDriveAccount();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Pergantian akun Google dibatalkan atau pop-up diblokir browser.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleDisconnect = async () => {
    await disconnectGoogleDrive();
    setFolders([]);
    setFiles([]);
    setSelectedFolderId('');
  };

  const handlePickFile = async (item: DriveFileItem) => {
    if (!accessToken) return;
    setDownloadingId(item.id);
    setErrorMsg(null);
    try {
      const file = await downloadDriveFileAsFile(
        accessToken,
        item,
        isDatabaseMode ? 'application/octet-stream' : 'image/jpeg'
      );
      await onSelectFile(file);
      onClose();
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Gagal mengunduh file dari Google Drive.'
        );
      }
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Pilih File dari Google Drive'}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2.5 sm:p-4"
    >
      <div className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-6">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 sm:text-base">
              {title || (isDatabaseMode ? 'Ambil Data dari Google Drive' : 'Pilih dari Google Drive')}
            </h2>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              Untuk: <span className="font-semibold text-[#1E3A5F]">{targetLabel}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela Google Drive"
            className="shrink-0 rounded-md p-1 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {!accessToken ? (
            <div className="mx-auto flex max-w-md flex-col items-center justify-center py-8 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#1E3A5F]/10 text-[#1E3A5F]">
                <FolderOpen className="h-7 w-7" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-base font-bold text-slate-900">
                Hubungkan Akun Gmail / Google Drive
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                {isDatabaseMode
                  ? 'Masuk dengan akun Google Anda untuk memilih file backup (.JSON, .SQL), Excel (.xlsx), CSV, atau Google Sheets langsung dari Google Drive dengan izin.'
                  : `Masuk dengan akun Google Anda untuk mencari dan mengambil gambar template langsung dari folder ${effectiveFolderQuery || 'Google Drive'} dengan izin.`}
              </p>

              {errorMsg && (
                <div
                  role="alert"
                  className="mt-4 flex w-full items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-left text-xs text-red-800"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <GoogleSignInButton
                onClick={() => void handleConnect()}
                disabled={signingIn}
                label={signingIn ? 'Menghubungkan…' : 'Sign in with Google'}
                className="mt-5"
              />
            </div>
          ) : (
            <div className="space-y-4">
              {/* Connected bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                <span className="truncate text-slate-600">
                  Terhubung:{' '}
                  <strong className="font-semibold text-slate-900">
                    {driveEmail || 'Akun Google'}
                  </strong>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={() => void handleSwitchAccount()}
                    className="inline-flex items-center gap-1 rounded bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1E3A5F] border border-slate-300 hover:bg-slate-100 disabled:opacity-60"
                  >
                    <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Ganti Akun
                  </button>
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={() => void handleDisconnect()}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    Putuskan
                  </button>
                </div>
              </div>

              {/* Filter bar */}
              <div className="flex flex-col gap-2 sm:flex-row">
                <select
                  value={selectedFolderId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedFolderId(nextId);
                    void loadFiles(accessToken, nextId, searchText);
                  }}
                  aria-label="Pilih folder Google Drive"
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 sm:w-56"
                >
                  <option value="">Semua Folder Drive</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      Folder: {f.name}
                    </option>
                  ))}
                </select>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void loadFiles(accessToken, selectedFolderId, searchText);
                  }}
                  className="flex min-w-0 flex-1 gap-2"
                >
                  <div className="relative min-w-0 flex-1">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      placeholder={
                        isDatabaseMode
                          ? 'Cari file JSON / Excel / CSV / SQL…'
                          : 'Cari nama file gambar…'
                      }
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg bg-[#1E3A5F] px-3.5 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-60"
                  >
                    Cari
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void loadFiles(accessToken, selectedFolderId, searchText)}
                    aria-label="Muat ulang daftar file Google Drive"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
                  >
                    <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                  </button>
                </form>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {loading ? (
                <div className={isDatabaseMode ? 'space-y-2.5' : 'grid grid-cols-2 gap-3 sm:grid-cols-3'}>
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <div
                      key={n}
                      className={
                        isDatabaseMode
                          ? 'h-14 animate-pulse rounded-xl border border-slate-200 bg-slate-100'
                          : 'aspect-[16/10] animate-pulse rounded-xl border border-slate-200 bg-slate-100'
                      }
                    />
                  ))}
                </div>
              ) : files.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-6 py-10 text-center">
                  {isDatabaseMode ? (
                    <FileSpreadsheet className="h-9 w-9 text-slate-300" aria-hidden="true" />
                  ) : (
                    <ImageIcon className="h-9 w-9 text-slate-300" aria-hidden="true" />
                  )}
                  <p className="mt-2 text-sm font-semibold text-slate-800">
                    {isDatabaseMode
                      ? 'Tidak ada file backup atau spreadsheet ditemukan'
                      : 'Tidak ada file gambar ditemukan'}
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-slate-500">
                    {isDatabaseMode
                      ? 'Pastikan file berformat .json, .sql, .xlsx, .xls, .csv, atau Google Sheets ada di akun Google Drive yang terhubung.'
                      : folders.length === 0
                        ? `Folder "${effectiveFolderQuery}" tidak ditemukan. Coba pilih "Semua Folder Drive" atau klik Ganti Akun.`
                        : 'Pastikan file template di folder ini berformat gambar (JPG / PNG / WebP), atau pilih "Semua Folder Drive".'}
                  </p>
                </div>
              ) : isDatabaseMode ? (
                <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
                  {files.map((item) => {
                    const isBusy = downloadingId === item.id;
                    const badge = getDatabaseFileExtensionBadge(item.name, item.mimeType);
                    const modified = formatDriveModifiedDate(item.modifiedTime);
                    const size = formatFileSize(item.size);
                    return (
                      <div
                        key={item.id}
                        className="flex flex-col justify-between gap-2.5 p-3 sm:flex-row sm:items-center"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="inline-flex h-9 w-12 shrink-0 items-center justify-center rounded-lg bg-[#1E3A5F]/10 font-mono text-[11px] font-bold text-[#1E3A5F]">
                            {badge}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-slate-900" title={item.name}>
                              {item.name}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              {[size, modified].filter(Boolean).join(' · ') || 'Google Drive File'}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={downloadingId !== null}
                          onClick={() => void handlePickFile(item)}
                          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#7D0606] px-3.5 text-xs font-semibold text-white hover:bg-[#5C0404] disabled:opacity-60"
                        >
                          {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          {isBusy ? 'Mengambil…' : 'Pakai File'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {files.map((item) => {
                    const isBusy = downloadingId === item.id;
                    return (
                      <div
                        key={item.id}
                        className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition hover:border-[#1E3A5F]"
                      >
                        <div className="flex aspect-[16/10] items-center justify-center overflow-hidden bg-slate-100">
                          {item.thumbnailLink ? (
                            <img
                              src={item.thumbnailLink}
                              alt={item.name}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <ImageIcon className="h-8 w-8 text-slate-300" aria-hidden="true" />
                          )}
                        </div>
                        <div className="flex flex-1 flex-col justify-between gap-2 p-2.5">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-slate-900" title={item.name}>
                              {item.name}
                            </p>
                            {item.size && (
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                {formatFileSize(item.size)}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={downloadingId !== null}
                            onClick={() => void handlePickFile(item)}
                            className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[#7D0606] px-2.5 text-[11px] font-semibold text-white hover:bg-[#5C0404] disabled:opacity-60"
                          >
                            {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                            {isBusy ? 'Memuat…' : 'Pakai Gambar'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

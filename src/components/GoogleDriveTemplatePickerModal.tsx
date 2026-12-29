import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  downloadDriveImageAsFile,
  DriveAuthExpiredError,
  getCachedDriveSession,
  listDriveImageFiles,
  searchDriveFolders,
  type DriveFolderItem,
  type DriveImageFileItem,
} from '../lib/googleDriveService';

interface GoogleDriveTemplatePickerModalProps {
  targetLabel: string;
  initialFolderQuery?: string;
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

export const GoogleDriveTemplatePickerModal: React.FC<GoogleDriveTemplatePickerModalProps> = ({
  targetLabel,
  initialFolderQuery = 'forki jepara',
  onSelectFile,
  onClose,
}) => {
  const existing = getCachedDriveSession();
  const [accessToken, setAccessToken] = useState<string | null>(existing?.accessToken || null);
  const [driveEmail, setDriveEmail] = useState<string | null>(existing?.email || null);
  const [signingIn, setSigningIn] = useState(false);

  const [folders, setFolders] = useState<DriveFolderItem[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [files, setFiles] = useState<DriveImageFileItem[]>([]);
  const [searchText, setSearchText] = useState('');
  const [loading, setLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadFiles = useCallback(
    async (token: string, folderId: string, search: string) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const list = await listDriveImageFiles(token, {
          folderId: folderId || null,
          search,
        });
        setFiles(list);
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          setAccessToken(null);
          setDriveEmail(null);
        }
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat file dari Google Drive.');
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const initializeDriveBrowse = useCallback(
    async (token: string) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const matchedFolders = await searchDriveFolders(token, initialFolderQuery);
        setFolders(matchedFolders);
        const firstId = matchedFolders[0]?.id || '';
        setSelectedFolderId(firstId);
        await loadFiles(token, firstId, '');
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          setAccessToken(null);
          setDriveEmail(null);
        }
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal mencari folder di Google Drive.'
        );
        setLoading(false);
      }
    },
    [initialFolderQuery, loadFiles]
  );

  useEffect(() => {
    if (accessToken) {
      void initializeDriveBrowse(accessToken);
    }
  }, [accessToken, initializeDriveBrowse]);

  const handleConnect = async () => {
    setSigningIn(true);
    setErrorMsg(null);
    try {
      const session = await connectGoogleDrive();
      setAccessToken(session.accessToken);
      setDriveEmail(session.email);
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

  const handleDisconnect = async () => {
    await disconnectGoogleDrive();
    setAccessToken(null);
    setDriveEmail(null);
    setFolders([]);
    setFiles([]);
    setSelectedFolderId('');
  };

  const handlePickFile = async (item: DriveImageFileItem) => {
    if (!accessToken) return;
    setDownloadingId(item.id);
    setErrorMsg(null);
    try {
      const file = await downloadDriveImageAsFile(accessToken, item);
      await onSelectFile(file);
      onClose();
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        setAccessToken(null);
        setDriveEmail(null);
      }
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mengunduh gambar dari Google Drive.'
      );
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pilih Template dari Google Drive"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2.5 sm:p-4"
    >
      <div className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-6">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 sm:text-base">
              Pilih dari Google Drive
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
                Hubungkan Google Drive
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                Masuk dengan akun Google Anda untuk mencari dan mengambil gambar template langsung
                dari folder <strong>{initialFolderQuery}</strong> di Google Drive (hanya izin baca,
                tanpa mengubah file Anda).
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

              <button
                type="button"
                disabled={signingIn}
                onClick={() => void handleConnect()}
                className="gsi-material-button mt-5"
              >
                <div className="gsi-material-button-state" />
                <div className="gsi-material-button-content-wrapper">
                  <div className="gsi-material-button-icon">
                    <svg
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      style={{ display: 'block' }}
                      aria-hidden="true"
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                      <path fill="none" d="M0 0h48v48H0z" />
                    </svg>
                  </div>
                  <span className="gsi-material-button-contents">
                    {signingIn ? 'Menghubungkan…' : 'Sign in with Google'}
                  </span>
                </div>
              </button>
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
                <button
                  type="button"
                  onClick={() => void handleDisconnect()}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Ganti Akun
                </button>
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
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      Folder: {f.name}
                    </option>
                  ))}
                  <option value="">Semua Folder Drive</option>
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
                      placeholder="Cari nama file gambar…"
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
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <div
                      key={n}
                      className="aspect-[16/10] animate-pulse rounded-xl border border-slate-200 bg-slate-100"
                    />
                  ))}
                </div>
              ) : files.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-6 py-10 text-center">
                  <ImageIcon className="h-9 w-9 text-slate-300" aria-hidden="true" />
                  <p className="mt-2 text-sm font-semibold text-slate-800">
                    Tidak ada file gambar ditemukan
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-slate-500">
                    {folders.length === 0
                      ? `Folder "${initialFolderQuery}" tidak ditemukan. Coba pilih "Semua Folder Drive" atau cari nama file langsung.`
                      : 'Pastikan file contoh sertifikat di folder ini berformat gambar (JPG / PNG / WebP), atau pilih "Semua Folder Drive".'}
                  </p>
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

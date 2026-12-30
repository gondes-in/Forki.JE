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
  X,
} from 'lucide-react';
import {
  GoogleDriveAuthError,
  type DriveFileMode,
  type GoogleDriveAccount,
  type GoogleDriveFileItem,
  connectGoogleDrive,
  disconnectGoogleDrive,
  downloadGoogleDriveFileAsFile,
  formatDriveFileSize,
  getCachedDriveSession,
  getDriveFileBadge,
  listGoogleDriveFiles,
} from '../lib/googleDriveService';

interface GoogleDrivePickerModalProps {
  isOpen: boolean;
  mode: DriveFileMode;
  title: string;
  description?: string;
  onClose: () => void;
  onPickFile: (file: File) => Promise<void> | void;
}

function formatShortDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export const GoogleDrivePickerModal: React.FC<GoogleDrivePickerModalProps> = ({
  isOpen,
  mode,
  title,
  description,
  onClose,
  onPickFile,
}) => {
  const [token, setToken] = useState<string | null>(null);
  const [account, setAccount] = useState<GoogleDriveAccount | null>(null);
  const [connecting, setConnecting] = useState(false);

  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [files, setFiles] = useState<GoogleDriveFileItem[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchFiles = useCallback(
    async (
      accessToken: string,
      query: string,
      options?: { pageToken?: string; append?: boolean }
    ) => {
      if (options?.append) {
        setLoadingMore(true);
      } else {
        setLoadingFiles(true);
      }
      setErrorMsg(null);

      try {
        const res = await listGoogleDriveFiles({
          token: accessToken,
          mode,
          searchQuery: query,
          pageToken: options?.pageToken,
        });
        setFiles((prev) => (options?.append ? [...prev, ...res.files] : res.files));
        setNextPageToken(res.nextPageToken);
      } catch (err) {
        if (err instanceof GoogleDriveAuthError) {
          setToken(null);
          setAccount(null);
          setFiles([]);
          setNextPageToken(null);
        }
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Gagal mengambil daftar file dari Google Drive.'
        );
      } finally {
        setLoadingFiles(false);
        setLoadingMore(false);
      }
    },
    [mode]
  );

  // Sync in-memory session when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setSearchInput('');
    setActiveQuery('');
    const cached = getCachedDriveSession();
    setToken(cached.token);
    setAccount(cached.account);
    if (cached.token) {
      void fetchFiles(cached.token, '');
    } else {
      setFiles([]);
      setNextPageToken(null);
    }
  }, [isOpen, mode, fetchFiles]);

  // Escape key closes modal when not downloading
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !downloadingId) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, downloadingId, onClose]);

  if (!isOpen) return null;

  const handleConnect = async () => {
    setConnecting(true);
    setErrorMsg(null);
    try {
      const session = await connectGoogleDrive();
      setToken(session.token);
      setAccount(session.account);
      await fetchFiles(session.token, activeQuery);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal menghubungkan akun Google.';
      setErrorMsg(
        /popup-closed|cancelled/i.test(msg)
          ? 'Login Google dibatalkan. Klik tombol di bawah untuk mencoba lagi.'
          : /popup-blocked/i.test(msg)
            ? 'Popup browser diblokir. Izinkan popup untuk situs ini lalu coba lagi.'
            : msg
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    await disconnectGoogleDrive();
    setToken(null);
    setAccount(null);
    setFiles([]);
    setNextPageToken(null);
    setErrorMsg(null);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    const nextQ = searchInput.trim();
    setActiveQuery(nextQ);
    void fetchFiles(token, nextQ);
  };

  const handleSelectFile = async (item: GoogleDriveFileItem) => {
    if (!token || downloadingId) return;
    setDownloadingId(item.id);
    setErrorMsg(null);
    try {
      const file = await downloadGoogleDriveFileAsFile(item, token);
      await onPickFile(file);
      onClose();
    } catch (err) {
      if (err instanceof GoogleDriveAuthError) {
        setToken(null);
        setAccount(null);
        setFiles([]);
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : `Gagal mengimpor "${item.name}" dari Google Drive.`
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const defaultDesc =
    mode === 'image'
      ? 'Pilih gambar template (JPG, PNG, atau WebP) langsung dari Google Drive Anda.'
      : 'Pilih file data (Google Sheets, Excel .xlsx/.xls, atau CSV) langsung dari Google Drive Anda.';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gdrive-picker-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !downloadingId) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-[#1E3A5F]">
              <FolderOpen className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="gdrive-picker-title" className="text-base font-bold text-slate-900">
                {title}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">{description || defaultDesc}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(downloadingId)}
            aria-label="Tutup jendela Google Drive"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {errorMsg && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <div className="flex-1">
                <p>{errorMsg}</p>
                {token && (
                  <button
                    type="button"
                    onClick={() => void fetchFiles(token, activeQuery)}
                    className="mt-1.5 font-semibold text-red-700 underline hover:text-red-900"
                  >
                    Coba lagi
                  </button>
                )}
              </div>
            </div>
          )}

          {!token ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-6 py-10 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
                <FolderOpen className="h-6 w-6 text-[#1E3A5F]" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-sm font-semibold text-slate-900">
                Hubungkan Google Drive
              </h3>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-600">
                Masuk dengan akun Google untuk melihat dan memilih{' '}
                {mode === 'image'
                  ? 'gambar template (JPG, PNG, WebP)'
                  : 'file data (Google Sheets, Excel, CSV)'}{' '}
                langsung dari Google Drive Anda. Akses bersifat baca saja.
              </p>

              <button
                type="button"
                onClick={() => void handleConnect()}
                disabled={connecting}
                className="mt-5 inline-flex h-11 items-center gap-3 rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 shadow-sm transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {connecting ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#1E3A5F]" aria-hidden="true" />
                ) : (
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    className="h-5 w-5 shrink-0"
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
                )}
                <span>{connecting ? 'Menghubungkan...' : 'Sign in with Google'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Connected account & search toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs">
                <div className="min-w-0 truncate text-slate-700">
                  Terhubung sebagai{' '}
                  <span className="font-semibold text-slate-900">
                    {account?.email || account?.displayName}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDisconnect()}
                  disabled={Boolean(downloadingId)}
                  className="inline-flex shrink-0 items-center gap-1 font-semibold text-slate-600 hover:text-red-700 disabled:opacity-50"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Putuskan
                </button>
              </div>

              <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder={
                      mode === 'image'
                        ? 'Cari nama gambar template...'
                        : 'Cari nama file Excel, CSV, atau Google Sheets...'
                    }
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-9 text-xs text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loadingFiles}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-60"
                >
                  Cari
                </button>
                <button
                  type="button"
                  onClick={() => void fetchFiles(token, activeQuery)}
                  disabled={loadingFiles}
                  aria-label="Segarkan daftar file Google Drive"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${loadingFiles ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                </button>
              </form>

              {/* File list */}
              {loadingFiles ? (
                <div className="space-y-2">
                  {[0, 1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="flex animate-pulse items-center gap-3 rounded-lg border border-slate-200 p-3"
                    >
                      <div className="h-10 w-10 rounded-lg bg-slate-200" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3 w-2/3 rounded bg-slate-200" />
                        <div className="h-2.5 w-1/3 rounded bg-slate-100" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : files.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-6 py-10 text-center text-xs text-slate-500">
                  {activeQuery
                    ? `Tidak ada file yang cocok dengan "${activeQuery}".`
                    : mode === 'image'
                      ? 'Belum ada file gambar di Google Drive akun ini.'
                      : 'Belum ada file Google Sheets, Excel, atau CSV di Google Drive akun ini.'}
                </div>
              ) : (
                <div className="space-y-2">
                  {files.map((item) => {
                    const isDownloading = downloadingId === item.id;
                    const badge = getDriveFileBadge(item.mimeType, item.name);
                    const sizeLabel = formatDriveFileSize(item.size);
                    const dateLabel = formatShortDate(item.modifiedTime);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => void handleSelectFile(item)}
                        disabled={Boolean(downloadingId)}
                        className="flex w-full items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 text-left transition-colors hover:border-[#1E3A5F] hover:bg-[#1E3A5F]/[0.03] disabled:opacity-60"
                      >
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-[#1E3A5F]">
                          {mode === 'image' && item.thumbnailLink ? (
                            <img
                              src={item.thumbnailLink}
                              alt=""
                              className="h-full w-full object-cover"
                              referrerPolicy="no-referrer"
                            />
                          ) : mode === 'image' ? (
                            <ImageIcon className="h-5 w-5" aria-hidden="true" />
                          ) : (
                            <FileSpreadsheet className="h-5 w-5 text-emerald-700" aria-hidden="true" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-slate-900">
                            {item.name}
                          </p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                            <span className="font-medium text-slate-700">{badge}</span>
                            {dateLabel && <span>{dateLabel}</span>}
                            {sizeLabel && <span>{sizeLabel}</span>}
                          </p>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-700">
                          {isDownloading ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1E3A5F]" aria-hidden="true" />
                              Mengambil...
                            </>
                          ) : (
                            'Pilih'
                          )}
                        </span>
                      </button>
                    );
                  })}

                  {nextPageToken && (
                    <div className="pt-2 text-center">
                      <button
                        type="button"
                        onClick={() => void fetchFiles(token, activeQuery, { pageToken: nextPageToken, append: true })}
                        disabled={loadingMore}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                      >
                        {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                        Muat Lebih Banyak
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(downloadingId)}
            className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};

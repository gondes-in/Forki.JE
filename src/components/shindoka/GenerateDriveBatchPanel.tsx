import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  CloudUpload,
  Download,
  ExternalLink,
  FileDown,
  FileSpreadsheet,
  FolderOpen,
  Image as ImageIcon,
  Link2,
  RotateCcw,
  Unlink,
} from 'lucide-react';
import type {
  DriveBatchItemResult,
  DriveBatchProgress,
  ShindokaLayoutConfig,
  ShindokaParticipant,
} from '../../types/shindoka';
import {
  assignUniquePdfFilenames,
  buildVerificationUrl,
} from '../../lib/shindokaNormalizer';
import {
  ALL_EVENT_FOLDERS_ID,
  UNGROUPED_EVENT_FOLDER_ID,
  deriveEventFolderSummaries,
  matchesEventFolderFilter,
} from '../../lib/shindokaEventFolders';
import {
  downloadBulkIjazahZipPdf,
  downloadSingleIjazahPdf,
  downloadSingleIjazahPng,
  renderIjazahPdfBlob,
  renderShindokaIjazahCanvas,
} from '../../lib/shindokaCanvasRenderer';
import {
  connectShindokaGoogleDrive,
  disconnectShindokaGoogleDrive,
  getActiveDriveSession,
  isDriveAuthExpiredError,
  isGisConfigured,
  resolveFolderIdFromInput,
  subscribeShindokaDriveSession,
  uploadPdfToDriveAndSharePublic,
  type ShindokaDriveSession,
} from '../../lib/shindokaDriveAuth';
import { exportDaftarLinkXlsx } from '../../lib/shindokaSpreadsheet';
import { updateSingleParticipantSupabase } from '../../lib/shindokaSupabase';
import { loadDriveFolderInput, saveDriveFolderInput } from '../../lib/shindokaPreset';

interface GenerateDriveBatchPanelProps {
  participants: ShindokaParticipant[];
  eventFolders?: string[];
  selectedPreviewParticipant: ShindokaParticipant;
  onSelectPreviewParticipant: (id: string) => void;
  layout: ShindokaLayoutConfig;
  templateSrc: string | null;
  verifyBaseUrl: string;
  onParticipantPdfUploaded: (id: string, webViewLink: string) => void;
  onOpenVerifyRoutePreview: (qrKey: string) => void;
  isAdminLoggedIn: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export const GenerateDriveBatchPanel: React.FC<GenerateDriveBatchPanelProps> = ({
  participants,
  eventFolders = [],
  selectedPreviewParticipant,
  onSelectPreviewParticipant,
  layout,
  templateSrc,
  verifyBaseUrl,
  onParticipantPdfUploaded,
  onOpenVerifyRoutePreview,
  isAdminLoggedIn,
}) => {
  const [selectedEventFolder, setSelectedEventFolder] = useState<string>(ALL_EVENT_FOLDERS_ID);
  const [previewDataUrl, setPreviewDataUrl] = useState<string>('');
  const [renderingPreview, setRenderingPreview] = useState(false);
  const [singleLoading, setSingleLoading] = useState<'png' | 'pdf' | null>(null);

  const [zipProgress, setZipProgress] = useState<{
    running: boolean;
    done: number;
    total: number;
    label: string;
  }>({ running: false, done: 0, total: 0, label: '' });

  const [driveSession, setDriveSession] = useState<ShindokaDriveSession | null>(() =>
    getActiveDriveSession()
  );
  const [driveConnecting, setDriveConnecting] = useState(false);
  const [driveAuthError, setDriveAuthError] = useState<string | null>(null);

  const [folderInput, setFolderInput] = useState<string>(() => loadDriveFolderInput());
  const [skipExistingPdfLink, setSkipExistingPdfLink] = useState(true);
  const [confirmUploadModalOpen, setConfirmUploadModalOpen] = useState(false);

  const [batchProgress, setBatchProgress] = useState<DriveBatchProgress>({
    total: 0,
    completed: 0,
    uploadedCount: 0,
    skippedCount: 0,
    errorCount: 0,
    currentName: '',
    running: false,
  });
  const [batchResults, setBatchResults] = useState<DriveBatchItemResult[]>([]);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeShindokaDriveSession((sess) => {
      setDriveSession(sess);
    });
    return unsub;
  }, []);

  useEffect(() => {
    saveDriveFolderInput(folderInput);
  }, [folderInput]);

  useEffect(() => {
    let cancelled = false;
    setRenderingPreview(true);
    renderShindokaIjazahCanvas({
      participant: selectedPreviewParticipant,
      layout,
      templateSrc,
      verifyBaseUrl,
      scale: 0.65,
    })
      .then((canvas) => {
        if (!cancelled) {
          setPreviewDataUrl(canvas.toDataURL('image/jpeg', 0.92));
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setRenderingPreview(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedPreviewParticipant, layout, templateSrc, verifyBaseUrl]);

  const folderSummary = useMemo(
    () => deriveEventFolderSummaries(participants, eventFolders),
    [participants, eventFolders]
  );

  const folderScopedParticipants = useMemo(
    () => participants.filter((p) => matchesEventFolderFilter(p, selectedEventFolder)),
    [participants, selectedEventFolder]
  );

  const targetParticipants = useMemo(() => {
    const checked = folderScopedParticipants.filter((p) => p.selected);
    return checked.length > 0 ? checked : folderScopedParticipants;
  }, [folderScopedParticipants]);

  const resolvedFolderId = useMemo(
    () => resolveFolderIdFromInput(folderInput),
    [folderInput]
  );

  const verifyUrlForSelected = useMemo(
    () => buildVerificationUrl(verifyBaseUrl, selectedPreviewParticipant.qrKey),
    [verifyBaseUrl, selectedPreviewParticipant.qrKey]
  );

  const handleSingleDownload = async (mode: 'png' | 'pdf') => {
    setSingleLoading(mode);
    setActionMessage(null);
    try {
      const opts = {
        participant: selectedPreviewParticipant,
        layout,
        templateSrc,
        verifyBaseUrl,
        scale: 1,
      };
      if (mode === 'png') {
        await downloadSingleIjazahPng(opts);
      } else {
        await downloadSingleIjazahPdf(opts);
      }
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : 'Gagal mengunduh ijazah.');
    } finally {
      setSingleLoading(null);
    }
  };

  const handleBulkZip = async () => {
    if (targetParticipants.length === 0) return;
    setActionMessage(null);
    setZipProgress({
      running: true,
      done: 0,
      total: targetParticipants.length,
      label: 'Menyiapkan PDF...',
    });
    try {
      const count = await downloadBulkIjazahZipPdf({
        participants: targetParticipants,
        layout,
        templateSrc,
        verifyBaseUrl,
        onProgress: (done, total, currentName) => {
          setZipProgress({ running: true, done, total, label: currentName });
        },
      });
      setActionMessage(`Berhasil mengunduh arsip ZIP berisi ${count} file PDF ijazah.`);
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : 'Gagal membuat arsip ZIP.');
    } finally {
      setZipProgress((prev) => ({ ...prev, running: false }));
    }
  };

  const handleConnectDrive = async () => {
    setDriveConnecting(true);
    setDriveAuthError(null);
    try {
      const sess = await connectShindokaGoogleDrive();
      setDriveSession(sess);
    } catch (err) {
      setDriveAuthError(
        err instanceof Error ? err.message : 'Gagal menghubungkan akun Google Drive.'
      );
    } finally {
      setDriveConnecting(false);
    }
  };

  const failedParticipants = useMemo(() => {
    const failedKeys = new Set(
      batchResults.filter((item) => item.status === 'error').map((item) => item.qrKey)
    );
    if (failedKeys.size === 0) return [];
    return participants.filter((p) => failedKeys.has(p.qrKey));
  }, [batchResults, participants]);

  const executeDriveBatchUpload = async (rowsOverride?: ShindokaParticipant[]) => {
    setConfirmUploadModalOpen(false);
    const runRows = rowsOverride && rowsOverride.length > 0 ? rowsOverride : targetParticipants;
    const isRetryRun = Boolean(rowsOverride && rowsOverride.length > 0);
    if (!driveSession?.accessToken || runRows.length === 0) return;

    const latestParticipants = [...participants];
    const filenameMap = assignUniquePdfFilenames(latestParticipants);
    const baseResultsMap = new Map<string, DriveBatchItemResult>(
      isRetryRun ? batchResults.map((r) => [r.qrKey, r]) : []
    );

    const buildResultsList = () => Array.from(baseResultsMap.values());

    let uploadedCount = isRetryRun
      ? batchResults.filter((r) => r.status === 'uploaded').length
      : 0;
    let skippedCount = isRetryRun
      ? batchResults.filter((r) => r.status === 'skipped').length
      : 0;
    let errorCount = 0;
    let authStoppedMessage: string | null = null;

    if (!isRetryRun) {
      setBatchResults([]);
    }
    setActionMessage(null);
    setDriveAuthError(null);
    setBatchProgress({
      total: runRows.length,
      completed: 0,
      uploadedCount,
      skippedCount,
      errorCount: 0,
      currentName: runRows[0]?.nama || '',
      running: true,
    });

    for (let i = 0; i < runRows.length; i++) {
      const row = runRows[i];
      const pdfFilename = filenameMap.get(row.id) || `${row.nama}.pdf`;

      setBatchProgress({
        total: runRows.length,
        completed: i,
        uploadedCount,
        skippedCount,
        errorCount,
        currentName: row.nama,
        running: true,
      });

      if (!isRetryRun && skipExistingPdfLink && row.pdfDriveUrl) {
        skippedCount += 1;
        baseResultsMap.set(row.qrKey, {
          qrKey: row.qrKey,
          nama: row.nama,
          pdfFilename,
          status: 'skipped',
          webViewLink: row.pdfDriveUrl,
        });
        setBatchResults(buildResultsList());
        continue;
      }

      try {
        const pdfBlob = await renderIjazahPdfBlob({
          participant: row,
          layout,
          templateSrc,
          verifyBaseUrl,
          scale: 1,
        });

        const uploaded = await uploadPdfToDriveAndSharePublic({
          accessToken: driveSession.accessToken,
          filename: pdfFilename,
          pdfBlob,
          folderId: resolvedFolderId,
        });

        onParticipantPdfUploaded(row.id, uploaded.webViewLink);
        const idxInLatest = latestParticipants.findIndex((x) => x.id === row.id);
        if (idxInLatest >= 0) {
          latestParticipants[idxInLatest] = {
            ...latestParticipants[idxInLatest],
            pdfDriveUrl: uploaded.webViewLink,
          };
        }

        if (isAdminLoggedIn) {
          await updateSingleParticipantSupabase({
            ...row,
            pdfDriveUrl: uploaded.webViewLink,
          }).catch(() => undefined);
        }

        uploadedCount += 1;
        baseResultsMap.set(row.qrKey, {
          qrKey: row.qrKey,
          nama: row.nama,
          pdfFilename,
          status: 'uploaded',
          webViewLink: uploaded.webViewLink,
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Gagal unggah ke Drive.';
        if (isDriveAuthExpiredError(err)) {
          authStoppedMessage =
            'Sesi Google Drive kedaluwarsa di tengah proses. Hubungkan ulang Google Drive lalu klik "Ulangi Yang Gagal".';
          setDriveAuthError(authStoppedMessage);
          for (let j = i; j < runRows.length; j++) {
            const pendingRow = runRows[j];
            const pendingFile = filenameMap.get(pendingRow.id) || `${pendingRow.nama}.pdf`;
            errorCount += 1;
            baseResultsMap.set(pendingRow.qrKey, {
              qrKey: pendingRow.qrKey,
              nama: pendingRow.nama,
              pdfFilename: pendingFile,
              status: 'error',
              errorMessage: 'Token Drive kedaluwarsa — perlu hubungkan ulang & ulangi.',
            });
          }
          setBatchResults(buildResultsList());
          break;
        }

        errorCount += 1;
        baseResultsMap.set(row.qrKey, {
          qrKey: row.qrKey,
          nama: row.nama,
          pdfFilename,
          status: 'error',
          errorMessage: errMsg,
        });
      }

      setBatchResults(buildResultsList());
      if (i < runRows.length - 1) {
        await sleep(250);
      }
    }

    const finalList = buildResultsList();
    const totalErrorFinal = finalList.filter((r) => r.status === 'error').length;

    setBatchProgress({
      total: runRows.length,
      completed: runRows.length,
      uploadedCount,
      skippedCount,
      errorCount: totalErrorFinal,
      currentName: 'Selesai',
      running: false,
    });

    if (authStoppedMessage) {
      setActionMessage(authStoppedMessage);
      return;
    }

    const exportedFile = exportDaftarLinkXlsx(latestParticipants, verifyBaseUrl);
    setActionMessage(
      `Proses selesai (${uploadedCount} terunggah, ${skippedCount} dilewati, ${totalErrorFinal} gagal). File ${exportedFile} otomatis diunduh.`
    );
  };

  const handleExportExcelLinks = () => {
    if (participants.length === 0) return;
    const filename = exportDaftarLinkXlsx(participants, verifyBaseUrl);
    setActionMessage(`Berhasil mengunduh ${filename}.`);
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Kiri: Preview Langsung & Unduhan Satuan */}
      <div className="space-y-4 lg:col-span-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Preview Langsung Ijazah
            </h3>
            <select
              value={selectedPreviewParticipant.id}
              onChange={(e) => onSelectPreviewParticipant(e.target.value)}
              className="h-9 max-w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 sm:max-w-[260px]"
            >
              {participants.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.no ? `${p.no}. ` : ''}
                  {p.nama}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-center rounded-xl border border-slate-200 bg-slate-100/80 p-4 sm:p-5">
            {renderingPreview ? (
              <div className="flex aspect-[707/1000] w-full max-w-[440px] items-center justify-center rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600">
                Merender Canvas...
              </div>
            ) : previewDataUrl ? (
              <img
                src={previewDataUrl}
                alt={`Preview ijazah ${selectedPreviewParticipant.nama}`}
                className="w-full max-w-[440px] rounded-lg border border-slate-300 bg-white shadow-sm"
              />
            ) : null}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={singleLoading !== null}
                onClick={() => void handleSingleDownload('png')}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                {singleLoading === 'png' ? 'Memproses...' : 'Unduh PNG'}
              </button>
              <button
                type="button"
                disabled={singleLoading !== null}
                onClick={() => void handleSingleDownload('pdf')}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <FileDown className="h-3.5 w-3.5" />
                {singleLoading === 'pdf' ? 'Memproses...' : 'Unduh PDF'}
              </button>
            </div>

            <button
              type="button"
              onClick={() => onOpenVerifyRoutePreview(selectedPreviewParticipant.qrKey)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-red-800 hover:underline"
            >
              Uji Halaman ?no=
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>

          <p className="mt-2.5 truncate font-mono text-[10px] text-neutral-500">
            QR URL: {verifyUrlForSelected}
          </p>
        </div>
      </div>

      {/* Kanan: ZIP Massal, Upload Google Drive & Excel Daftar Link */}
      <div className="space-y-4 lg:col-span-6">
        {/* Unduh ZIP Massal */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Archive className="h-4 w-4 text-red-800" />
            Unduh Arsip ZIP Massal (<span className="tabular-nums">{targetParticipants.length}</span> Peserta)
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            Semua file dirender langsung menjadi PDF melalui HTML5 Canvas di browser dengan nama <code className="font-mono">{'{Nama}'}.pdf</code> (otomatis memakai <code className="font-mono">{'{Nama} - {No}'}.pdf</code> bila ada nama ganda).
          </p>

          {(folderSummary.folders.length > 0 || folderSummary.ungroupedCount > 0) && (
            <div className="mt-3.5 flex flex-wrap items-center gap-2">
              <label
                htmlFor="batch-event-folder-filter"
                className="text-[11px] font-semibold text-slate-700"
              >
                Filter Folder Event:
              </label>
              <select
                id="batch-event-folder-filter"
                value={selectedEventFolder}
                onChange={(e) => setSelectedEventFolder(e.target.value)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              >
                <option value={ALL_EVENT_FOLDERS_ID}>
                  Semua Event ({participants.length})
                </option>
                {folderSummary.folders.map((folder) => (
                  <option key={folder.name} value={folder.name}>
                    {folder.name} ({folder.count})
                  </option>
                ))}
                {folderSummary.ungroupedCount > 0 && (
                  <option value={UNGROUPED_EVENT_FOLDER_ID}>
                    Tanpa Folder ({folderSummary.ungroupedCount})
                  </option>
                )}
              </select>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={zipProgress.running || targetParticipants.length === 0}
              onClick={() => void handleBulkZip()}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              {zipProgress.running
                ? `Merender ${zipProgress.done}/${zipProgress.total}...`
                : `Unduh ZIP PDF (${targetParticipants.length} File)`}
            </button>

            <button
              type="button"
              disabled={participants.length === 0}
              onClick={handleExportExcelLinks}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
              Download Excel Daftar Link
            </button>
          </div>

          {zipProgress.running && (
            <div className="mt-4">
              <div className="mb-1.5 flex justify-between text-[11px] font-medium text-slate-600 tabular-nums">
                <span className="truncate">{zipProgress.label}</span>
                <span>
                  {zipProgress.done}/{zipProgress.total}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full bg-red-800 transition-all"
                  style={{
                    width: `${Math.round((zipProgress.done / Math.max(1, zipProgress.total)) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Upload Google Drive & Ekspor Daftar Link */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <CloudUpload className="h-4 w-4 text-red-800" />
                Generate, Upload ke Google Drive &amp; Ekspor Excel Link
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Unggah PDF ber-QR ke folder Google Drive Anda, aktifkan izin baca publik, simpan tautan ke Supabase, dan ekspor Excel Daftar Link.
              </p>
            </div>
          </div>

          {/* Koneksi Google Drive */}
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            {driveSession ? (
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="text-xs">
                  <p className="font-bold text-emerald-800">Google Drive Terhubung</p>
                  <p className="mt-0.5 font-mono text-[11px] text-neutral-700">
                    {driveSession.email || 'Akun Google Terotorisasi'} ({driveSession.provider === 'gis' ? 'GIS OAuth' : 'OAuth Browser'})
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleConnectDrive()}
                    className="h-8 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
                  >
                    Ganti Akun
                  </button>
                  <button
                    type="button"
                    onClick={disconnectShindokaGoogleDrive}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-800 hover:bg-red-50"
                  >
                    <Unlink className="h-3 w-3" />
                    Putus
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs text-neutral-600">
                  Belum terhubung ke Google Drive.
                  {!isGisConfigured() && (
                    <span className="mt-0.5 block text-[11px] text-neutral-500">
                      Menggunakan OAuth browser cadangan (set <code className="font-mono">VITE_GOOGLE_CLIENT_ID</code> untuk GIS produksi).
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={driveConnecting}
                  onClick={() => void handleConnectDrive()}
                  className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  {driveConnecting ? 'Menghubungkan...' : 'Hubungkan Google Drive'}
                </button>
              </div>
            )}

            {driveAuthError && (
              <p className="mt-2.5 text-xs font-medium text-red-800">{driveAuthError}</p>
            )}
          </div>

          {/* Input Folder Drive & Opsi */}
          <div className="mt-4 space-y-3">
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-neutral-700">
                <FolderOpen className="h-3.5 w-3.5 text-neutral-500" />
                URL atau ID Folder Google Drive Tujuan (Opsional)
              </label>
              <input
                type="text"
                value={folderInput}
                onChange={(e) => setFolderInput(e.target.value)}
                placeholder="https://drive.google.com/drive/folders/1AbC... atau ID Folder"
                className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 font-mono text-xs text-neutral-950 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
              />
              {folderInput.trim() && (
                <p className="mt-1 font-mono text-[11px] text-neutral-500">
                  {resolvedFolderId
                    ? `ID Folder terdeteksi: ${resolvedFolderId}`
                    : 'Format URL/ID folder tidak dikenali — file akan diunggah ke My Drive.'}
                </p>
              )}
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-neutral-700">
              <input
                type="checkbox"
                checked={skipExistingPdfLink}
                onChange={(e) => setSkipExistingPdfLink(e.target.checked)}
              />
              Lewati peserta yang sudah memiliki Link Sertifikat
            </label>

            <button
              type="button"
              disabled={!driveSession || batchProgress.running || targetParticipants.length === 0}
              onClick={() => setConfirmUploadModalOpen(true)}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-red-800 px-4 text-xs font-bold text-white hover:bg-red-900 disabled:opacity-50"
            >
              <CloudUpload className="h-4 w-4" />
              {batchProgress.running
                ? `Mengunggah ${batchProgress.completed}/${batchProgress.total}...`
                : `Generate, Upload Drive & Ekspor Link (${targetParticipants.length} Peserta)`}
            </button>
          </div>

          {/* Progress Bar Batch */}
          {(batchProgress.running || batchProgress.total > 0) && (
            <div className="mt-4 rounded-xl border border-neutral-200 bg-[#F8F8F6] p-3.5">
              <div className="mb-1.5 flex items-center justify-between text-xs font-semibold tabular-nums">
                <span className="truncate text-neutral-900">
                  {batchProgress.running
                    ? `Memproses: ${batchProgress.currentName}`
                    : 'Ringkasan Unggahan'}
                </span>
                <span className="text-neutral-600">
                  {batchProgress.completed}/{batchProgress.total}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-200">
                <div
                  className="h-full bg-red-800 transition-all"
                  style={{
                    width: `${Math.round(
                      (batchProgress.completed / Math.max(1, batchProgress.total)) * 100
                    )}%`,
                  }}
                />
              </div>
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold tabular-nums">
                <div className="flex flex-wrap gap-3">
                  <span className="text-emerald-800">
                    Terunggah: {batchProgress.uploadedCount}
                  </span>
                  <span className="text-neutral-600">
                    Dilewati: {batchProgress.skippedCount}
                  </span>
                  <span className={batchProgress.errorCount > 0 ? 'text-red-800' : 'text-neutral-500'}>
                    Gagal: {batchProgress.errorCount}
                  </span>
                </div>
                {!batchProgress.running && failedParticipants.length > 0 && (
                  <button
                    type="button"
                    disabled={!driveSession}
                    onClick={() => void executeDriveBatchUpload(failedParticipants)}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-red-300 bg-white px-2.5 text-[11px] font-semibold text-red-800 hover:bg-red-50 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Ulangi Yang Gagal ({failedParticipants.length})
                  </button>
                )}
              </div>
            </div>
          )}

          {actionMessage && (
            <div className="mt-3.5 rounded-lg border border-emerald-200 bg-emerald-50/80 px-4 py-2.5 text-xs font-medium text-emerald-950">
              {actionMessage}
            </div>
          )}

          {/* Log Hasil Per Baris */}
          {batchResults.length > 0 && (
            <div className="mt-3.5 max-h-48 overflow-y-auto rounded-xl border border-neutral-200">
              <table className="w-full border-collapse text-left text-[11px]">
                <thead className="sticky top-0 bg-neutral-100 text-neutral-600">
                  <tr>
                    <th className="px-3 py-2">Peserta</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Tautan / Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {batchResults.map((item) => (
                    <tr key={`${item.qrKey}-${item.pdfFilename}`}>
                      <td className="px-3 py-2 font-medium text-neutral-950">
                        {item.nama}
                      </td>
                      <td className="px-3 py-2">
                        {item.status === 'uploaded' && (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" />
                            Sukses
                          </span>
                        )}
                        {item.status === 'skipped' && (
                          <span className="font-semibold text-neutral-500">Dilewati</span>
                        )}
                        {item.status === 'error' && (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-800">
                            <AlertTriangle className="h-3 w-3" />
                            Gagal
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {item.webViewLink ? (
                          <a
                            href={item.webViewLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono text-red-800 underline hover:text-red-950"
                          >
                            Buka PDF
                          </a>
                        ) : (
                          <span className="text-red-800">{item.errorMessage || '-'}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Modal Konfirmasi Eksplisit Sebelum Mutasi Google Drive */}
      {confirmUploadModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-[#0F1114]">
              Konfirmasi Unggah ke Google Drive
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-neutral-600">
              Aplikasi akan merender dan mengunggah hingga{' '}
              <strong>{targetParticipants.length} file PDF</strong> ke Google Drive{' '}
              {resolvedFolderId ? `(Folder ID: ${resolvedFolderId})` : '(My Drive)'}, lalu mengubah izin berbagi setiap file menjadi{' '}
              <strong>Publik (siapa saja dengan tautan dapat membaca)</strong> agar tombol PDF pada halaman verifikasi QR dapat dibuka umum.
            </p>
            {!isAdminLoggedIn && (
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-950">
                Catatan: Anda belum login Admin Supabase. Link tetap dicatat ke Excel Daftar Link, dan dapat disinkronkan ke Supabase setelah login.
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmUploadModalOpen(false)}
                className="h-9 rounded-lg border border-neutral-300 bg-white px-4 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void executeDriveBatchUpload()}
                className="h-9 rounded-lg bg-red-800 px-4 text-xs font-bold text-white hover:bg-red-900"
              >
                Lanjutkan Unggah &amp; Publikasikan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { AlertCircle, CloudUpload, FolderOpen, Loader2, RefreshCw, X } from 'lucide-react';
import {
  connectGoogleDrive,
  DriveAuthExpiredError,
  switchGoogleDriveAccount,
  uploadFileToGoogleDrive,
  type UploadedDriveFile,
} from '../lib/googleDriveService';
import { FORKI_DRIVE_APP_FOLDER_NAME } from '../lib/googleDriveUtils';
import { useGoogleDriveSession } from '../lib/useGoogleDriveSession';
import { GoogleSignInButton } from './GoogleSignInButton';

export interface DriveUploadOption {
  id: string;
  label: string;
  filename: string;
  mimeType: string;
  buildBlob: () => Promise<Blob>;
}

interface GoogleDriveUploadConfirmModalProps {
  title: string;
  description: string;
  options: DriveUploadOption[];
  initialOptionId?: string;
  onSuccess: (uploaded: UploadedDriveFile) => void;
  onClose: () => void;
}

export const GoogleDriveUploadConfirmModal: React.FC<GoogleDriveUploadConfirmModalProps> = ({
  title,
  description,
  options,
  initialOptionId,
  onSuccess,
  onClose,
}) => {
  const driveSession = useGoogleDriveSession();
  const [selectedId, setSelectedId] = useState<string>(
    initialOptionId || options[0]?.id || ''
  );
  const [signingIn, setSigningIn] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedOption = options.find((o) => o.id === selectedId) || options[0];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !uploading && !signingIn) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [uploading, signingIn, onClose]);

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

  const handleConfirmUpload = async () => {
    if (!driveSession?.accessToken || !selectedOption) return;
    setUploading(true);
    setErrorMsg(null);
    try {
      const blob = await selectedOption.buildBlob();
      const uploaded = await uploadFileToGoogleDrive(driveSession.accessToken, {
        name: selectedOption.filename,
        blob,
        mimeType: selectedOption.mimeType,
        folderName: FORKI_DRIVE_APP_FOLDER_NAME,
      });
      onSuccess(uploaded);
      onClose();
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal mengunggah file ke Google Drive.'
        );
      }
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#1E3A5F]/10 text-[#1E3A5F]">
              <CloudUpload className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">{title}</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={uploading || signingIn}
            aria-label="Tutup dialog unggah Google Drive"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {options.length > 1 && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-slate-700">Pilih Format File</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {options.map((opt) => {
                  const active = opt.id === selectedOption?.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={uploading}
                      onClick={() => setSelectedId(opt.id)}
                      className={`rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                        active
                          ? 'border-[#1E3A5F] bg-[#1E3A5F]/8 text-[#1E3A5F]'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {selectedOption && (
            <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-500">Nama File</span>
                <span className="font-mono font-semibold text-slate-900">
                  {selectedOption.filename}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-500">Folder Tujuan</span>
                <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                  <FolderOpen className="h-3.5 w-3.5 text-[#1E3A5F]" aria-hidden="true" />
                  {FORKI_DRIVE_APP_FOLDER_NAME}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2">
                <span className="text-slate-500">Akun Google Drive</span>
                {driveSession ? (
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">
                      {driveSession.email || 'Akun Google Terhubung'}
                    </span>
                    <button
                      type="button"
                      disabled={uploading || signingIn}
                      onClick={() => void handleSwitchAccount()}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#1E3A5F] hover:bg-slate-100 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${signingIn ? 'animate-spin' : ''}`} />
                      Ganti Akun
                    </button>
                  </div>
                ) : (
                  <span className="font-medium text-amber-800">Belum masuk akun Google</span>
                )}
              </div>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {!driveSession ? (
            <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-5 text-center">
              <p className="text-xs text-slate-600">
                Masuk dengan akun Gmail / Google Drive tujuan terlebih dahulu sebelum mengunggah file ini.
              </p>
              <GoogleSignInButton
                onClick={() => void handleConnect()}
                disabled={signingIn}
                label={signingIn ? 'Menghubungkan…' : 'Sign in with Google'}
                className="mt-3"
              />
            </div>
          ) : null}
        </div>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={uploading || signingIn}
            className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void handleConfirmUpload()}
            disabled={!driveSession || uploading || signingIn || !selectedOption}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-4 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-55"
          >
            {uploading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <CloudUpload className="h-4 w-4" aria-hidden="true" />
            )}
            {uploading ? 'Mengunggah…' : 'Konfirmasi & Unggah ke Drive'}
          </button>
        </div>
      </div>
    </div>
  );
};

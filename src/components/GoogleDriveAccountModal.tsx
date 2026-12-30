import React, { useState } from 'react';
import { AlertCircle, FolderOpen, LogOut, RefreshCw, X } from 'lucide-react';
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  switchGoogleDriveAccount,
} from '../lib/googleDriveService';
import { useGoogleDriveSession } from '../lib/useGoogleDriveSession';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GoogleDriveAccountModalProps {
  onClose: () => void;
  onStatusMessage?: (msg: string) => void;
}

export const GoogleDriveAccountModal: React.FC<GoogleDriveAccountModalProps> = ({
  onClose,
  onStatusMessage,
}) => {
  const driveSession = useGoogleDriveSession();
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleConnect = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const next = await connectGoogleDrive();
      onStatusMessage?.(
        `Akun Google Drive terhubung${next.email ? ` (${next.email})` : ''}.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Login Google dibatalkan atau pop-up diblokir browser.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchAccount = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const next = await switchGoogleDriveAccount();
      onStatusMessage?.(
        `Akun Google Drive diganti ke ${next.email || 'akun Google terpilih'}.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Pergantian akun Google dibatalkan atau pop-up diblokir browser.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await disconnectGoogleDrive();
      onStatusMessage?.('Koneksi akun Google Drive diputuskan.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Akun Google Drive"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Akun Gmail / Google Drive
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Hubungkan atau ganti akun Google untuk mengambil data dan menyimpan hasil backup/template.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Tutup pengaturan akun Google Drive"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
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
            <div className="flex flex-col items-center py-4 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#1E3A5F]/10 text-[#1E3A5F]">
                <FolderOpen className="h-6 w-6" aria-hidden="true" />
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-900">
                Belum terhubung ke Google Drive
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Masuk dengan akun Gmail / Google Drive pilihan Anda agar mudah mengambil file data,
                contoh template, serta mengunggah file backup langsung ke folder{' '}
                <strong className="font-semibold text-slate-800">Forki.JE</strong> di akun tersebut.
              </p>
              <GoogleSignInButton
                onClick={() => void handleConnect()}
                disabled={busy}
                label={busy ? 'Menghubungkan…' : 'Sign in with Google'}
                className="mt-5"
              />
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                <p className="text-slate-500">Akun Google Drive aktif</p>
                <p className="mt-1 break-all text-sm font-semibold text-slate-900">
                  {driveSession.email || 'Akun Google Terhubung'}
                </p>
                <p className="mt-2 leading-relaxed text-slate-600">
                  Semua unggahan backup atau template akan disimpan ke folder{' '}
                  <strong className="font-semibold text-slate-800">Forki.JE</strong> pada akun
                  Google Drive ini setelah Anda menyetujui konfirmasi unggahan.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSwitchAccount()}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-4 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Ganti Akun Google
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDisconnect()}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60 whitespace-nowrap"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Putuskan
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

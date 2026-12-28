import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Maximize2,
  QrCode,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { isSupabaseMode } from '../lib/firebase';

interface AuthLandingProps {
  defaultEventId: string;
  defaultEventTitle?: string;
  portalQrCode?: string;
  portalQrLabel?: string;
  showPortalButton?: boolean;
  showDownloadBarcode?: boolean;
  onSignInAdmin: () => Promise<void>;
  onLoginAdminPassword: (username: string, password: string) => Promise<void>;
  onOpenPortal: (options?: { eventId?: string; code?: string; autoCamera?: boolean }) => void;
  isSigningIn: boolean;
  notice: string | null;
}

export const AuthLanding: React.FC<AuthLandingProps> = ({
  defaultEventId,
  defaultEventTitle,
  portalQrCode,
  portalQrLabel,
  showPortalButton = true,
  showDownloadBarcode = true,
  onSignInAdmin,
  onLoginAdminPassword,
  onOpenPortal,
  isSigningIn,
  notice,
}) => {
  const [roleTab, setRoleTab] = useState<'peserta' | 'admin'>('peserta');

  // Admin ID & Password state (zero Gmail required!)
  const [adminUser, setAdminUser] = useState('');
  const [adminPass, setAdminPass] = useState('');
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [adminBusy, setAdminBusy] = useState(false);

  const [localError, setLocalError] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrFullscreen, setQrFullscreen] = useState(false);
  const [fsCloseVisible, setFsCloseVisible] = useState(true);
  const fsHideTimerRef = React.useRef<number | null>(null);

  const revealFsClose = React.useCallback(() => {
    setFsCloseVisible(true);
    if (fsHideTimerRef.current !== null) {
      window.clearTimeout(fsHideTimerRef.current);
    }
    fsHideTimerRef.current = window.setTimeout(() => {
      setFsCloseVisible(false);
    }, 2500);
  }, []);

  useEffect(() => {
    if (!qrFullscreen) {
      if (fsHideTimerRef.current !== null) {
        window.clearTimeout(fsHideTimerRef.current);
        fsHideTimerRef.current = null;
      }
      setFsCloseVisible(true);
      return;
    }
    revealFsClose();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setQrFullscreen(false);
        return;
      }
      revealFsClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (fsHideTimerRef.current !== null) {
        window.clearTimeout(fsHideTimerRef.current);
        fsHideTimerRef.current = null;
      }
    };
  }, [qrFullscreen, revealFsClose]);

  const cleanEventId = defaultEventId.trim().toLowerCase();
  const cleanQrCode = (portalQrCode || '').trim();
  const rawDisplayLabel =
    (portalQrLabel || '').trim() || (defaultEventTitle || '').trim() || 'Scan QR Anggota';
  const displayLabel =
    rawDisplayLabel === 'Acara Sertifikat Utama' ? 'Scan Barcode Anggota' : rawDisplayLabel;

  const portalUrl = useMemo(() => {
    const base = `${window.location.origin}${window.location.pathname}`;
    const params = new URLSearchParams();
    if (cleanEventId) params.set('event', cleanEventId);
    if (cleanQrCode) params.set('qr', cleanQrCode);
    params.set('portal', '1');
    return `${base}?${params.toString()}`;
  }, [cleanEventId, cleanQrCode]);

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(portalUrl, {
      width: 640,
      margin: 2,
      color: { dark: '#1E3A5F', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [portalUrl]);

  const handleAdminPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!adminUser.trim() || !adminPass) {
      setLocalError('Masukkan ID Admin dan Password.');
      return;
    }
    setAdminBusy(true);
    try {
      await onLoginAdminPassword(adminUser.trim(), adminPass);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'ID Admin atau Password salah.');
    } finally {
      setAdminBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[#F8FAFC] px-4 py-14 text-slate-900">
      {/* Subtle top-right Admin toggle button */}
      <button
        type="button"
        onClick={() => {
          setRoleTab((prev) => (prev === 'peserta' ? 'admin' : 'peserta'));
          setLocalError(null);
        }}
        className="absolute right-4 top-4 inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white/90 px-3 text-xs font-medium text-slate-600 shadow-2xs backdrop-blur-sm transition-colors hover:border-slate-300 hover:text-[#1E3A5F] sm:right-6 sm:top-5"
      >
        {roleTab === 'peserta' ? (
          <>
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Admin
          </>
        ) : (
          <>
            <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
            Kembali
          </>
        )}
      </button>

      <div className="w-full max-w-md">
        <motion.div
          initial={{ opacity: 0, y: -14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="mb-7 flex flex-col items-center text-center"
        >
          <motion.img
            src="/assets/aistudio/GKV106_Federasi_Olahraga_Karate-Do_Indonesia__FORKI_-logobase.net_84a96578.png"
            alt="Logo FORKI - Federasi Olahraga Karate-Do Indonesia"
            initial={{ scale: 0.88, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
            whileHover={{ scale: 1.05, y: -2 }}
            className="mb-3 h-24 w-auto object-contain drop-shadow-sm"
          />
          <h1 className="font-[family-name:var(--font-brand)] text-3xl font-extrabold tracking-[0.06em] text-[#1E3A5F] sm:text-4xl">
            FORKI <span className="text-[#9A742B]">JEPARA</span>
          </h1>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.48, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
          className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-shadow duration-300 hover:shadow-md"
        >
          <div className="p-6 sm:p-8">
            <AnimatePresence mode="wait" initial={false}>
            {roleTab === 'peserta' ? (
              <motion.div
                key="peserta"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                className="flex flex-col items-center text-center"
              >
                <motion.div
                  whileHover={{ y: -3, scale: 1.015 }}
                  transition={{ type: 'spring', stiffness: 360, damping: 24 }}
                  className="flex h-64 w-64 items-center justify-center overflow-hidden rounded-2xl border-2 border-slate-200 bg-white p-3 shadow-sm transition-shadow hover:shadow-md"
                >
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={displayLabel}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <Loader2 className="h-7 w-7 animate-spin text-[#1E3A5F]" aria-hidden="true" />
                  )}
                </motion.div>

                <p className="mt-5 text-base font-bold text-[#1E3A5F]">{displayLabel}</p>

                {cleanQrCode && (
                  <p className="mt-1 font-mono text-xs font-semibold tracking-wider text-slate-500">
                    {cleanQrCode}
                  </p>
                )}

                <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setQrFullscreen(true)}
                    disabled={!qrDataUrl}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Maximize2 className="h-4 w-4 text-[#1E3A5F]" aria-hidden="true" />
                    Layar Penuh
                  </button>
                  {showDownloadBarcode && qrDataUrl && (
                    <a
                      href={qrDataUrl}
                      download={`Barcode_ForkiJE_${(cleanQrCode || cleanEventId || 'utama').replace(/[^a-zA-Z0-9_-]/g, '_')}.png`}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-4 text-xs font-semibold text-white hover:bg-[#162C49]"
                    >
                      <Download className="h-4 w-4" aria-hidden="true" />
                      Unduh Barcode
                    </a>
                  )}
                </div>

                {showPortalButton && (
                  <button
                    type="button"
                    onClick={() => onOpenPortal({ eventId: cleanEventId })}
                    className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#1E3A5F]/20 bg-[#1E3A5F]/5 px-4 text-xs font-semibold text-[#1E3A5F] transition-colors hover:bg-[#1E3A5F]/10"
                  >
                    <Search className="h-4 w-4" aria-hidden="true" />
                    Cek Kartu / Sertifikat
                  </button>
                )}
              </motion.div>
            ) : (
              <motion.div
                key="admin"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-4"
              >
                <form onSubmit={(e) => void handleAdminPasswordSubmit(e)} className="space-y-3.5">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">Login Admin</h2>
                    <p className="mt-1 text-xs text-slate-600">
                      Masuk memakai <strong>ID Admin &amp; Password</strong> Anda.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="admin-id-input"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      ID Admin
                    </label>
                    <input
                      id="admin-id-input"
                      type="text"
                      value={adminUser}
                      onChange={(e) => setAdminUser(e.target.value)}
                      placeholder="Contoh: admin atau develop"
                      autoComplete="username"
                      required
                      className="mt-1 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-sm focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="admin-password-input"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Password
                    </label>
                    <div className="relative mt-1">
                      <input
                        id="admin-password-input"
                        type={showAdminPass ? 'text' : 'password'}
                        value={adminPass}
                        onChange={(e) => setAdminPass(e.target.value)}
                        placeholder="Masukkan password admin"
                        autoComplete="current-password"
                        required
                        className="h-11 w-full rounded-lg border border-slate-300 bg-white pl-3.5 pr-11 font-mono text-sm focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAdminPass((v) => !v)}
                        aria-label={showAdminPass ? 'Sembunyikan password' : 'Lihat password'}
                        title={showAdminPass ? 'Sembunyikan password' : 'Lihat password'}
                        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-500 transition-colors hover:text-[#1E3A5F]"
                      >
                        {showAdminPass ? (
                          <EyeOff className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={adminBusy || !adminUser.trim() || !adminPass}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#162C49] disabled:opacity-55"
                  >
                    {adminBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    )}
                    Masuk sebagai Admin
                  </button>
                </form>

                {!isSupabaseMode() && (
                <div className="border-t border-slate-100 pt-3 text-center">
                  <button
                    type="button"
                    onClick={() => void onSignInAdmin()}
                    disabled={isSigningIn}
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 hover:text-[#1E3A5F] hover:underline disabled:opacity-50"
                  >
                    {isSigningIn && <Loader2 className="h-3 w-3 animate-spin" />}
                    Atau masuk dengan Google (cadangan)
                  </button>
                </div>
                )}
              </motion.div>
            )}
            </AnimatePresence>

            {(localError || notice) && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                role="alert"
                className="mt-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                <span>{localError || notice}</span>
              </motion.div>
            )}
          </div>
        </motion.div>
      </div>

      {/* Fullscreen QR Kiosk Overlay for Laptop / Tablet */}
      <AnimatePresence>
      {qrFullscreen && qrDataUrl && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onMouseMove={revealFsClose}
          onTouchStart={revealFsClose}
          onClick={revealFsClose}
          role="dialog"
          aria-modal="true"
          aria-label="QR Code Layar Penuh"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-white p-6 text-center"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setQrFullscreen(false);
            }}
            className={`absolute right-4 top-4 inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white/90 px-3 text-xs font-medium text-slate-600 shadow-2xs backdrop-blur-sm transition-all duration-300 hover:border-slate-300 hover:text-[#1E3A5F] sm:right-6 sm:top-5 ${
              fsCloseVisible
                ? 'translate-y-0 opacity-100'
                : 'pointer-events-none -translate-y-1 opacity-0'
            }`}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Tutup
          </button>

          <img
            src="/assets/aistudio/GKV106_Federasi_Olahraga_Karate-Do_Indonesia__FORKI_-logobase.net_84a96578.png"
            alt="Logo FORKI"
            className="mb-3 h-16 w-auto object-contain drop-shadow-sm"
          />
          <h2 className="font-[family-name:var(--font-brand)] text-3xl font-extrabold tracking-[0.06em] text-[#1E3A5F] sm:text-4xl">
            FORKI <span className="text-[#9A742B]">JEPARA</span>
          </h2>

          <div className="mt-6 flex items-center justify-center rounded-2xl border-2 border-[#1E3A5F]/15 bg-white p-4 shadow-sm">
            <img
              src={qrDataUrl}
              alt={displayLabel}
              className="h-[min(64vw,440px)] w-[min(64vw,440px)] object-contain"
            />
          </div>

          <p className="mt-6 text-xl font-bold text-[#1E3A5F] sm:text-2xl">{displayLabel}</p>
          {cleanQrCode && (
            <p className="mt-1.5 font-mono text-sm font-semibold tracking-wider text-slate-500">
              {cleanQrCode}
            </p>
          )}
          {showDownloadBarcode && (
            <a
              href={qrDataUrl}
              download={`Barcode_ForkiJE_${(cleanQrCode || cleanEventId || 'utama').replace(/[^a-zA-Z0-9_-]/g, '_')}.png`}
              className="mt-5 inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-5 text-xs font-semibold text-white hover:bg-[#162C49]"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Unduh Barcode (PNG)
            </a>
          )}
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
};

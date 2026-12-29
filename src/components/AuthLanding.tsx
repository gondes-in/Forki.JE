import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { generateQrWithLogoDataUrl } from '../lib/qrWithLogo';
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
    rawDisplayLabel === 'Acara Sertifikat Utama'
      ? 'Scan Barcode Anggota'
      : /^forki\.?je(?:\s*[-–—]\s*kabupaten jepara)?$/i.test(rawDisplayLabel)
        ? 'Kabupaten Jepara'
        : rawDisplayLabel.replace(/^forki\.?je\s*[-–—]\s*/i, '').trim();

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
    void generateQrWithLogoDataUrl(portalUrl, {
      width: 640,
      margin: 2,
      darkColor: '#0F1114',
      lightColor: '#FFFFFF',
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
    <div className="min-h-screen bg-[#0F1114] text-[#0F1114] lg:grid lg:grid-cols-12">
      {/* Left Institutional Brand Panel (Obsidian & Gold matching official crest) */}
      <section className="flex flex-col justify-between bg-[#0F1114] px-6 py-8 text-white sm:px-10 sm:py-10 lg:col-span-7 lg:px-14 lg:py-12">
        <div className="flex items-center justify-between gap-4 border-b border-white/15 pb-6">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/1000000352_bf104512.png"
              alt="Logo FORKI JEPARA"
              className="h-11 w-auto shrink-0 object-contain"
            />
            <span className="forki-wordmark-on-dark font-[family-name:var(--font-brand)] text-lg font-extrabold tracking-[0.06em] whitespace-nowrap">
              FORKI JEPARA
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              setRoleTab((prev) => (prev === 'peserta' ? 'admin' : 'peserta'));
              setLocalError(null);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded border border-white/25 px-3.5 text-xs font-medium text-white transition-colors hover:border-[#EAB308] hover:text-[#FFEA85] whitespace-nowrap shrink-0"
          >
            {roleTab === 'peserta' ? (
              <>
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Login Admin
              </>
            ) : (
              <>
                <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                Kembali ke QR
              </>
            )}
          </button>
        </div>

        <div className="py-10 lg:py-14">
          <p className="text-xs font-medium tracking-[0.14em] text-[#EAB308]">
            FEDERASI OLAHRAGA KARATE-DO INDONESIA
          </p>
          <h1 className="mt-4 max-w-xl font-[family-name:var(--font-display)] text-3xl font-extrabold leading-[1.08] tracking-tight text-white sm:text-5xl">
            Kartu Anggota &amp; Sertifikat Resmi Kabupaten Jepara.
          </h1>
          <p className="mt-5 max-w-lg text-sm leading-relaxed text-neutral-300 sm:text-base">
            Pindai kode QR resmi untuk mengecek kartu anggota digital, mengunduh sertifikat lomba
            atau ijazah UKT, dan masuk antrian cetak panitia.
          </p>

          {showPortalButton && (
            <div className="mt-8 flex flex-wrap items-center gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => onOpenPortal({ eventId: cleanEventId })}
                className="inline-flex h-11 items-center justify-center gap-2 rounded bg-[#EAB308] px-4 text-sm font-bold text-[#0F1114] transition-colors hover:bg-[#F5C518] sm:px-6 whitespace-nowrap"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
                Cek Kartu / Sertifikat
              </button>
              <button
                type="button"
                onClick={() => {
                  setRoleTab('admin');
                  setLocalError(null);
                }}
                className="inline-flex h-11 items-center justify-center gap-2 rounded border border-white/25 px-4 text-sm font-medium text-white transition-colors hover:bg-white/10 sm:px-5 whitespace-nowrap"
              >
                Akses Panitia
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-5 text-xs text-neutral-400">
          <span>Pengkab FORKI Kabupaten Jepara · Jawa Tengah</span>
          <span className="font-mono text-neutral-500">{cleanQrCode || 'FORKI-JEPARA'}</span>
        </div>
      </section>

      {/* Right Operational Surface: Crisp QR Scan Station or Admin Sign-In */}
      <section className="flex flex-col justify-center bg-[#FFFFFF] px-6 py-10 sm:px-10 lg:col-span-5 lg:border-l lg:border-neutral-800 lg:px-12 lg:py-12">
        <div className="mx-auto w-full max-w-sm">
          <AnimatePresence mode="wait" initial={false}>
            {roleTab === 'peserta' ? (
              <motion.div
                key="peserta"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.14 }}
                className="flex flex-col items-start"
              >
                <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                  Pindai Kode QR
                </p>
                <h2 className="mt-1 font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight text-[#0F1114]">
                  {displayLabel}
                </h2>
                {cleanQrCode && (
                  <p className="mt-0.5 font-mono text-xs font-medium text-neutral-500">
                    {cleanQrCode}
                  </p>
                )}

                <div className="mt-6 flex aspect-square w-full max-w-[300px] items-center justify-center border border-neutral-300 bg-white p-3">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={displayLabel}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <Loader2 className="h-7 w-7 animate-spin text-[#0F1114]" aria-hidden="true" />
                  )}
                </div>

                <div className="mt-5 flex w-full max-w-[300px] items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setQrFullscreen(true)}
                    disabled={!qrDataUrl}
                    className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded border border-neutral-300 bg-white px-3 text-xs font-semibold text-[#0F1114] hover:border-[#0F1114] hover:bg-neutral-50 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Layar Penuh
                  </button>
                  {showDownloadBarcode && qrDataUrl && (
                    <a
                      href={qrDataUrl}
                      download={`Barcode_ForkiJE_${(cleanQrCode || cleanEventId || 'utama').replace(/[^a-zA-Z0-9_-]/g, '_')}.png`}
                      className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded bg-[#0F1114] px-3 text-xs font-semibold text-white hover:bg-[#23272D] whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Unduh PNG
                    </a>
                  )}
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="admin"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.14 }}
                className="space-y-5"
              >
                <form onSubmit={(e) => void handleAdminPasswordSubmit(e)} className="space-y-4">
                  <div className="border-b border-neutral-200 pb-4">
                    <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                      Portal Pengurus
                    </p>
                    <h2 className="mt-1 font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight text-[#0F1114]">
                      Masuk Admin
                    </h2>
                  </div>

                  <div>
                    <label
                      htmlFor="admin-id-input"
                      className="block text-xs font-semibold text-neutral-800"
                    >
                      ID Admin
                    </label>
                    <input
                      id="admin-id-input"
                      type="text"
                      value={adminUser}
                      onChange={(e) => setAdminUser(e.target.value)}
                      placeholder="Contoh: admin"
                      autoComplete="username"
                      required
                      className="mt-1.5 h-11 w-full rounded border border-neutral-300 bg-white px-3.5 font-mono text-sm text-[#0F1114] focus:border-[#0F1114] focus:outline-none focus:ring-1 focus:ring-[#0F1114]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="admin-password-input"
                      className="block text-xs font-semibold text-neutral-800"
                    >
                      Password
                    </label>
                    <div className="relative mt-1.5">
                      <input
                        id="admin-password-input"
                        type={showAdminPass ? 'text' : 'password'}
                        value={adminPass}
                        onChange={(e) => setAdminPass(e.target.value)}
                        placeholder="Masukkan password"
                        autoComplete="current-password"
                        required
                        className="h-11 w-full rounded border border-neutral-300 bg-white pl-3.5 pr-11 font-mono text-sm text-[#0F1114] focus:border-[#0F1114] focus:outline-none focus:ring-1 focus:ring-[#0F1114]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAdminPass((v) => !v)}
                        aria-label={showAdminPass ? 'Sembunyikan password' : 'Lihat password'}
                        title={showAdminPass ? 'Sembunyikan password' : 'Lihat password'}
                        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-neutral-500 transition-colors hover:text-[#0F1114]"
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
                    disabled={adminBusy}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded bg-[#0F1114] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#23272D] disabled:opacity-60"
                  >
                    {adminBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <ShieldCheck className="h-4 w-4 text-[#EAB308]" aria-hidden="true" />
                    )}
                    Masuk Dashboard
                  </button>
                </form>

                {!isSupabaseMode() && (
                  <div className="border-t border-neutral-200 pt-3">
                    <button
                      type="button"
                      onClick={() => void onSignInAdmin()}
                      disabled={isSigningIn}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 hover:text-[#0F1114] hover:underline disabled:opacity-50"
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
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
              <span>{localError || notice}</span>
            </div>
          )}
        </div>
      </section>

      {/* Fullscreen QR Kiosk Overlay for Laptop / Tablet */}
      <AnimatePresence>
        {qrFullscreen && qrDataUrl && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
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
              className={`absolute right-4 top-4 inline-flex h-9 items-center gap-1.5 rounded border border-neutral-300 bg-white px-3 text-xs font-semibold text-neutral-700 transition-opacity duration-200 hover:border-[#0F1114] hover:text-[#0F1114] sm:right-6 sm:top-5 ${
                fsCloseVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
              }`}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Tutup
            </button>

            <img
              src="/assets/aistudio/1000000352_bf104512.png"
              alt="Logo FORKI JEPARA"
              className="mb-3 h-16 w-auto object-contain"
            />
            <h2 className="forki-wordmark font-[family-name:var(--font-brand)] text-3xl font-extrabold tracking-[0.06em] sm:text-4xl">
              FORKI JEPARA
            </h2>

            <div className="mt-6 flex items-center justify-center border border-neutral-300 bg-white p-4">
              <img
                src={qrDataUrl}
                alt={displayLabel}
                className="h-[min(64vw,440px)] w-[min(64vw,440px)] object-contain"
              />
            </div>

            <p className="mt-6 font-[family-name:var(--font-display)] text-xl font-bold text-[#0F1114] sm:text-2xl">
              {displayLabel}
            </p>
            {cleanQrCode && (
              <p className="mt-1 font-mono text-sm font-medium tracking-wider text-neutral-500">
                {cleanQrCode}
              </p>
            )}
            {showDownloadBarcode && (
              <a
                href={qrDataUrl}
                download={`Barcode_ForkiJE_${(cleanQrCode || cleanEventId || 'utama').replace(/[^a-zA-Z0-9_-]/g, '_')}.png`}
                className="mt-5 inline-flex h-10 items-center justify-center gap-2 rounded bg-[#0F1114] px-5 text-xs font-semibold text-white hover:bg-[#23272D]"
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

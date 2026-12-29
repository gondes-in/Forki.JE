import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { generateQrWithLogoDataUrl } from '../lib/qrWithLogo';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Maximize2,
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

function getPhoneLandingMetrics(): { forceMobile: boolean; zoom: number; minHeightPx: number | null } {
  if (typeof window === 'undefined') {
    return { forceMobile: false, zoom: 1, minHeightPx: null };
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const shortestScreen = Math.min(window.screen.width || vw, window.screen.height || vh);
  const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const anyCoarse = window.matchMedia?.('(any-pointer: coarse)').matches ?? false;
  const hasTouch = (navigator.maxTouchPoints ?? 0) > 0;

  // Real phone hardware (even when browser "Desktop site" spoofs viewport to ~980px)
  const isPhoneScreen = shortestScreen > 0 && shortestScreen <= 540 && (coarsePointer || anyCoarse || hasTouch);
  // Fallback for Android browsers that spoof screen.width to ~980px in portrait "Desktop site" mode
  // (tablets/iPads are <= 1.44 aspect ratio; phones are ~1.73–2.22)
  const isSpoofedPhoneDesktop =
    (coarsePointer || (anyCoarse && hasTouch)) &&
    vw >= 860 &&
    vw <= 1040 &&
    vh >= vw * 1.48;

  const forceMobile = vw <= 540 || isPhoneScreen || isSpoofedPhoneDesktop;
  const isDesktopModeOnPhone = forceMobile && vw > 540 && vh >= vw;
  const zoom = isDesktopModeOnPhone ? Math.min(vw / 420, 2.5) : 1;
  const minHeightPx = isDesktopModeOnPhone ? Math.ceil(vh / zoom) : null;

  return { forceMobile, zoom, minHeightPx };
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

  const [adminUser, setAdminUser] = useState('');
  const [adminPass, setAdminPass] = useState('');
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [adminBusy, setAdminBusy] = useState(false);

  const [localError, setLocalError] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrFullscreen, setQrFullscreen] = useState(false);
  const [fsCloseVisible, setFsCloseVisible] = useState(true);
  const fsHideTimerRef = React.useRef<number | null>(null);
  const [phoneMetrics, setPhoneMetrics] = useState(() => getPhoneLandingMetrics());

  useEffect(() => {
    const sync = () => setPhoneMetrics(getPhoneLandingMetrics());
    sync();
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
    };
  }, []);

  const { forceMobile, zoom, minHeightPx } = phoneMetrics;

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

  const qrFileSlug = (cleanQrCode || cleanEventId || 'utama').replace(/[^a-zA-Z0-9_-]/g, '_');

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
    <div className="min-h-dvh w-full overflow-x-hidden bg-white text-neutral-950">
      <div
        className={`flex flex-col bg-white ${minHeightPx ? '' : 'min-h-dvh'}`}
        style={
          zoom > 1
            ? { zoom, minHeight: minHeightPx ? `${minHeightPx}px` : undefined }
            : undefined
        }
      >
        {/* Calm White Top Bar */}
        <header className="w-full border-b border-neutral-200/80 bg-white">
          <div
            className={`mx-auto flex h-[68px] w-full items-center justify-between gap-6 ${
              forceMobile ? 'px-5' : 'max-w-5xl px-5 sm:px-8'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <img
                src="/assets/aistudio/1000000352_bf104512.png"
                alt="Logo FORKI JEPARA"
                className="h-9 w-auto shrink-0 object-contain"
              />
              <span className="forki-wordmark font-[family-name:var(--font-brand)] text-[17px] font-extrabold tracking-[0.05em] whitespace-nowrap shrink-0">
                FORKI JEPARA
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                setRoleTab((prev) => (prev === 'peserta' ? 'admin' : 'peserta'));
                setLocalError(null);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3.5 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-400 hover:text-neutral-950 whitespace-nowrap shrink-0"
            >
              {roleTab === 'peserta' ? (
                'Login Admin'
              ) : (
                <>
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Kembali
                </>
              )}
            </button>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex flex-1 items-center">
          {roleTab === 'admin' ? (
            <div
              className={`mx-auto flex w-full justify-center py-12 ${
                forceMobile ? 'px-5' : 'max-w-5xl px-5 sm:px-8'
              }`}
            >
            <motion.section
              key="admin-only"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.14 }}
              className="w-full max-w-[360px]"
            >
              <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-[-0.02em] text-neutral-950">
                Masuk Admin
              </h1>
              <p className="mt-1.5 text-sm text-neutral-500">
                Khusus pengurus FORKI Kabupaten Jepara.
              </p>

              <form onSubmit={(e) => void handleAdminPasswordSubmit(e)} className="mt-7 space-y-4">
                <div>
                  <label
                    htmlFor="admin-id-input"
                    className="block text-xs font-medium text-neutral-700"
                  >
                    ID Admin
                  </label>
                  <input
                    id="admin-id-input"
                    type="text"
                    value={adminUser}
                    onChange={(e) => setAdminUser(e.target.value)}
                    placeholder="admin"
                    autoComplete="username"
                    required
                    className="mt-1.5 h-11 w-full rounded-md border border-neutral-300 bg-white px-3.5 font-mono text-sm text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                  />
                </div>

                <div>
                  <label
                    htmlFor="admin-password-input"
                    className="block text-xs font-medium text-neutral-700"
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
                      className="h-11 w-full rounded-md border border-neutral-300 bg-white pl-3.5 pr-11 font-mono text-sm text-neutral-950 placeholder:font-sans placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPass((v) => !v)}
                      aria-label={showAdminPass ? 'Sembunyikan password' : 'Lihat password'}
                      title={showAdminPass ? 'Sembunyikan password' : 'Lihat password'}
                      className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-neutral-400 transition-colors hover:text-neutral-900"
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
                  className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-neutral-950 px-5 text-sm font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-60"
                >
                  {adminBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  Masuk Dashboard
                </button>
              </form>

              {!isSupabaseMode() && (
                <div className="mt-6 border-t border-neutral-200 pt-4">
                  <button
                    type="button"
                    onClick={() => void onSignInAdmin()}
                    disabled={isSigningIn}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-neutral-950 hover:underline disabled:opacity-50"
                  >
                    {isSigningIn && <Loader2 className="h-3 w-3 animate-spin" />}
                    Masuk dengan Google
                  </button>
                </div>
              )}

              {(localError || notice) && (
                <div
                  role="alert"
                  className="mt-5 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                  <span>{localError || notice}</span>
                </div>
              )}
            </motion.section>
          </div>
          ) : (
            <div
              className={`mx-auto grid w-full grid-cols-1 items-center ${
                forceMobile
                  ? 'gap-7 px-5 py-7'
                  : 'max-w-5xl gap-10 px-5 py-10 sm:px-8 md:grid-cols-12 md:gap-10 md:py-14 lg:gap-16 lg:py-16'
              }`}
            >
              {/* Left: Quiet, confident typography — zero redundant lists or repeated labels */}
              <section className={forceMobile ? 'min-w-0' : 'min-w-0 md:col-span-6'}>
                <p className="text-sm font-medium text-neutral-500">
                  Pengkab FORKI Kabupaten Jepara
                </p>

                <h1
                  className={`mt-3 font-[family-name:var(--font-display)] font-bold leading-[1.12] tracking-[-0.025em] text-neutral-950 [text-wrap:balance] ${
                    forceMobile ? 'text-[1.95rem]' : 'text-[clamp(1.9rem,3.6vw,3rem)]'
                  }`}
                >
                  Kartu Anggota &amp; Sertifikat Digital
                </h1>

                <p className="mt-4 max-w-md text-[15px] leading-relaxed text-neutral-600">
                  Verifikasi Kartu Tanda Anggota, unduh sertifikat lomba atau ijazah UKT, dan ajukan
                  cetak di meja panitia.
                </p>

                {showPortalButton && (
                  <div className="mt-8">
                    <button
                      type="button"
                      onClick={() => onOpenPortal({ eventId: cleanEventId })}
                      className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-neutral-950 px-6 text-sm font-medium text-white transition-colors hover:bg-neutral-800 whitespace-nowrap"
                    >
                      Buka Portal Peserta
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                )}

                {(localError || notice) && (
                  <div
                    role="alert"
                    className="mt-6 flex max-w-md items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                    <span>{localError || notice}</span>
                  </div>
                )}
              </section>

              {/* Right: Soft borderless QR surface — pure, balanced, scannable */}
              <section className={forceMobile ? 'min-w-0' : 'min-w-0 md:col-span-6'}>
                <div
                  className={`mx-auto w-full rounded-xl bg-neutral-50 p-5 ${
                    forceMobile ? '' : 'sm:max-w-[340px] sm:p-6 md:ml-auto md:mr-0 lg:p-7'
                  }`}
                >
                <div className="flex aspect-square w-full items-center justify-center rounded-lg bg-white p-3 shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`Kode QR ${displayLabel}`}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <Loader2
                      className="h-7 w-7 animate-spin text-neutral-400"
                      aria-hidden="true"
                    />
                  )}
                </div>

                <p className="mt-4 text-center text-xs text-neutral-500">
                  Pindai dengan kamera ponsel untuk membuka portal
                </p>

                <div
                  className={`mt-4 grid gap-2.5 ${
                    showDownloadBarcode && qrDataUrl ? 'grid-cols-2' : 'grid-cols-1'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setQrFullscreen(true)}
                    disabled={!qrDataUrl}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-400 hover:text-neutral-950 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Layar Penuh
                  </button>
                  {showDownloadBarcode && qrDataUrl && (
                    <a
                      href={qrDataUrl}
                      download={`Barcode_ForkiJE_${qrFileSlug}.png`}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-400 hover:text-neutral-950 whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Unduh PNG
                    </a>
                  )}
                </div>
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Whisper-quiet Footer */}
      <footer className="w-full border-t border-neutral-100 bg-white">
        <div
          className={`mx-auto flex items-center justify-between gap-4 py-4 text-xs text-neutral-400 ${
            forceMobile ? 'px-5' : 'max-w-5xl px-5 sm:px-8'
          }`}
        >
          <span>FORKI Kabupaten Jepara · Jawa Tengah</span>
          <span>Layanan Resmi</span>
        </div>
      </footer>
      </div>

      {/* Fullscreen QR Kiosk Overlay */}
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
              className={`absolute right-4 top-4 inline-flex h-9 items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3.5 text-xs font-medium text-neutral-700 transition-opacity duration-200 hover:border-neutral-400 hover:text-neutral-950 sm:right-6 sm:top-6 ${
                fsCloseVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
              }`}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Tutup
            </button>

            <img
              src="/assets/aistudio/1000000352_bf104512.png"
              alt="Logo FORKI JEPARA"
              className="mb-3 h-14 w-auto object-contain"
            />
            <h2 className="forki-wordmark font-[family-name:var(--font-brand)] text-2xl font-extrabold tracking-[0.05em] sm:text-3xl">
              FORKI JEPARA
            </h2>

            <div className="mt-6 flex items-center justify-center rounded-xl bg-neutral-50 p-5">
              <img
                src={qrDataUrl}
                alt={displayLabel}
                className="h-[min(64vw,420px)] w-[min(64vw,420px)] rounded-lg bg-white p-2 object-contain"
              />
            </div>

            <p className="mt-5 font-[family-name:var(--font-display)] text-lg font-semibold text-neutral-900">
              {displayLabel}
            </p>
            {showDownloadBarcode && (
              <a
                href={qrDataUrl}
                download={`Barcode_ForkiJE_${qrFileSlug}.png`}
                className="mt-5 inline-flex h-10 items-center justify-center gap-2 rounded-md bg-neutral-950 px-5 text-xs font-medium text-white transition-colors hover:bg-neutral-800"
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

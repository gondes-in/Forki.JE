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
    <div className="flex min-h-screen flex-col bg-[#F4F5F6] text-[#0F1114]">
      {/* Unified Full-Width Obsidian Top Bar (aligned with Portal Peserta shell) */}
      <header className="w-full border-b border-white/10 bg-[#0F1114] text-white">
        <div className="mx-auto flex h-[72px] w-full max-w-6xl items-center justify-between gap-6 px-5 sm:px-8 lg:px-10">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src="/assets/aistudio/1000000352_bf104512.png"
              alt="Logo FORKI JEPARA"
              className="h-10 w-auto shrink-0 object-contain"
            />
            <span className="forki-wordmark-on-dark font-[family-name:var(--font-brand)] text-lg font-extrabold tracking-[0.06em] whitespace-nowrap shrink-0">
              FORKI JEPARA
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              setRoleTab((prev) => (prev === 'peserta' ? 'admin' : 'peserta'));
              setLocalError(null);
            }}
            className="inline-flex h-10 items-center gap-2 rounded border border-white/25 bg-transparent px-4 text-xs font-semibold text-white transition-colors hover:border-[#EAB308] hover:text-[#FFEA85] whitespace-nowrap shrink-0"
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
      </header>

      {/* Main Balanced Institutional Stage — shared max-w-6xl grid with header & footer */}
      <main className="flex flex-1 items-center">
        <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-8 px-5 py-8 sm:px-8 lg:grid-cols-12 lg:grid-rows-[auto_auto] lg:items-center lg:gap-x-14 lg:gap-y-0 lg:px-10 lg:py-12">
          {/* Left Top: Clear Institutional Hierarchy & Primary CTA */}
          <section className="order-1 flex flex-col justify-end lg:order-none lg:col-span-7 lg:col-start-1 lg:row-start-1 lg:self-end lg:pb-10">
            <p className="text-xs font-semibold text-[#8F6000]">
              Federasi Olahraga Karate-Do Indonesia · Kabupaten Jepara
            </p>

            <h1 className="mt-3 max-w-2xl font-[family-name:var(--font-display)] text-[clamp(2.1rem,3.6vw,3.35rem)] font-bold leading-[1.1] tracking-[-0.02em] text-[#0F1114] [text-wrap:balance]">
              Kartu Anggota &amp; Sertifikat Resmi
            </h1>

            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-neutral-600 sm:text-base">
              Layanan mandiri bagi atlet, dojo, dan panitia untuk memverifikasi Kartu Tanda
              Anggota, mengunduh sertifikat kejuaraan atau ijazah UKT, dan mengajukan cetak fisik.
            </p>

            {showPortalButton && (
              <div className="mt-7 lg:mt-8">
                <button
                  type="button"
                  onClick={() => onOpenPortal({ eventId: cleanEventId })}
                  className="inline-flex h-12 items-center justify-center gap-2.5 rounded bg-[#0F1114] px-7 text-sm font-semibold text-white transition-colors hover:bg-[#23272D] whitespace-nowrap"
                >
                  <Search className="h-4 w-4 text-[#EAB308]" aria-hidden="true" />
                  Cek Kartu / Sertifikat
                </button>
              </div>
            )}
          </section>

          {/* Left Bottom (Desktop) / Below QR (Mobile): Clean Typographic Service Index */}
          <section className="order-3 lg:order-none lg:col-span-7 lg:col-start-1 lg:row-start-2 lg:self-start">
            <div className="grid grid-cols-1 gap-6 border-t border-neutral-300 pt-6 sm:grid-cols-3 sm:gap-7">
              <div>
                <p className="font-mono text-xs font-semibold tabular-nums text-[#8F6000]">01</p>
                <h2 className="mt-1.5 font-[family-name:var(--font-display)] text-sm font-bold text-[#0F1114]">
                  Kartu Anggota
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-neutral-600">
                  Cek status aktif dan unduh KTA digital melalui nomor registrasi.
                </p>
              </div>
              <div>
                <p className="font-mono text-xs font-semibold tabular-nums text-[#8F6000]">02</p>
                <h2 className="mt-1.5 font-[family-name:var(--font-display)] text-sm font-bold text-[#0F1114]">
                  Sertifikat &amp; Ijazah
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-neutral-600">
                  Cari berdasarkan nama lengkap atau kode untuk unduh PDF resmi.
                </p>
              </div>
              <div>
                <p className="font-mono text-xs font-semibold tabular-nums text-[#8F6000]">03</p>
                <h2 className="mt-1.5 font-[family-name:var(--font-display)] text-sm font-bold text-[#0F1114]">
                  Antrian Cetak
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-neutral-600">
                  Ajukan cetak langsung ke printer meja panitia saat kegiatan.
                </p>
              </div>
            </div>
          </section>

          {/* Right Column: Symmetrical Edge-Locked QR Station / Admin Sign-In Card */}
          <section
            className={`w-full lg:col-span-5 lg:col-start-8 lg:row-span-2 lg:row-start-1 lg:self-center ${
              roleTab === 'admin' ? 'order-first lg:order-none' : 'order-2 lg:order-none'
            }`}
          >
            <div className="mx-auto w-full max-w-[400px] border border-neutral-300 bg-white p-6 sm:p-7 lg:ml-auto lg:mr-0">
              <AnimatePresence mode="wait" initial={false}>
                {roleTab === 'peserta' ? (
                  <motion.div
                    key="peserta"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.14 }}
                  >
                    <div className="flex items-baseline justify-between gap-3 border-b border-neutral-200 pb-4">
                      <h2 className="truncate font-[family-name:var(--font-display)] text-base font-bold text-[#0F1114]">
                        {displayLabel}
                      </h2>
                      <span className="font-mono text-[11px] font-medium text-neutral-500 whitespace-nowrap shrink-0">
                        {cleanQrCode || 'FORKI-JEPARA'}
                      </span>
                    </div>

                    <div className="mt-5 flex aspect-square w-full items-center justify-center border border-neutral-200 bg-white p-2">
                      {qrDataUrl ? (
                        <img
                          src={qrDataUrl}
                          alt={`Kode QR ${displayLabel}`}
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <Loader2
                          className="h-7 w-7 animate-spin text-[#0F1114]"
                          aria-hidden="true"
                        />
                      )}
                    </div>

                    <p className="mt-4 text-center text-xs text-neutral-500">
                      Pindai dengan kamera ponsel untuk membuka portal peserta
                    </p>

                    <div
                      className={`mt-5 grid w-full gap-3 ${
                        showDownloadBarcode && qrDataUrl ? 'grid-cols-2' : 'grid-cols-1'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setQrFullscreen(true)}
                        disabled={!qrDataUrl}
                        className="inline-flex h-10 items-center justify-center gap-2 rounded border border-neutral-300 bg-white px-3 text-xs font-semibold text-[#0F1114] transition-colors hover:border-[#0F1114] hover:bg-neutral-50 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Layar Penuh
                      </button>
                      {showDownloadBarcode && qrDataUrl && (
                        <a
                          href={qrDataUrl}
                          download={`Barcode_ForkiJE_${qrFileSlug}.png`}
                          className="inline-flex h-10 items-center justify-center gap-2 rounded bg-[#0F1114] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#23272D] whitespace-nowrap"
                        >
                          <Download className="h-3.5 w-3.5 text-[#EAB308]" aria-hidden="true" />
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
                    <div className="flex items-baseline justify-between gap-3 border-b border-neutral-200 pb-4">
                      <h2 className="font-[family-name:var(--font-display)] text-lg font-bold text-[#0F1114]">
                        Masuk Admin
                      </h2>
                      <span className="text-xs font-medium text-neutral-500 whitespace-nowrap shrink-0">
                        Pengurus
                      </span>
                    </div>

                    <form onSubmit={(e) => void handleAdminPasswordSubmit(e)} className="space-y-4">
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
        </div>
      </main>

      {/* Unified Quiet Footer — exact same left/right grid edges as header & main */}
      <footer className="w-full border-t border-neutral-300 bg-[#F4F5F6]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-5 py-4 text-xs text-neutral-500 sm:px-8 lg:px-10">
          <span>Pengkab FORKI Kabupaten Jepara · Jawa Tengah</span>
          <span>Portal Layanan Resmi</span>
        </div>
      </footer>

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
              className={`absolute right-4 top-4 inline-flex h-10 items-center gap-1.5 rounded border border-neutral-300 bg-white px-3.5 text-xs font-semibold text-neutral-700 transition-opacity duration-200 hover:border-[#0F1114] hover:text-[#0F1114] sm:right-6 sm:top-6 ${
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
            <h2 className="forki-wordmark font-[family-name:var(--font-brand)] text-2xl font-extrabold tracking-[0.06em] sm:text-3xl">
              FORKI JEPARA
            </h2>

            <div className="mt-6 flex items-center justify-center border border-neutral-300 bg-white p-5">
              <img
                src={qrDataUrl}
                alt={displayLabel}
                className="h-[min(64vw,420px)] w-[min(64vw,420px)] object-contain"
              />
            </div>

            <p className="mt-5 font-[family-name:var(--font-display)] text-lg font-bold text-[#0F1114] sm:text-xl">
              {displayLabel}
            </p>
            {cleanQrCode && (
              <p className="mt-1 font-mono text-xs font-medium tracking-wider text-neutral-500">
                {cleanQrCode}
              </p>
            )}
            {showDownloadBarcode && (
              <a
                href={qrDataUrl}
                download={`Barcode_ForkiJE_${qrFileSlug}.png`}
                className="mt-5 inline-flex h-10 items-center justify-center gap-2 rounded bg-[#0F1114] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#23272D]"
              >
                <Download className="h-4 w-4 text-[#EAB308]" aria-hidden="true" />
                Unduh Barcode (PNG)
              </a>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

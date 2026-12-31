import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CameraOff,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileX2,
  Loader2,
  Maximize2,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { ShindokaParticipant } from '../../types/shindoka';
import { buildVerificationUrl, normalizeQrKey } from '../../lib/shindokaNormalizer';
import { searchIjazahByName, signInUnifiedAdmin } from '../../lib/shindokaSupabase';
import { getDefaultVerifyBaseUrl } from '../../lib/shindokaPreset';
import { generateQrWithLogoDataUrl } from '../../lib/qrWithLogo';
import { usePhoneViewportMetrics } from '../../lib/phoneLayout';
import { ShindokaLogo } from './ShindokaLogo';

interface PublicPortalLandingProps {
  initialView?: 'umum' | 'portal' | 'admin_login';
  supabaseConfigured: boolean;
  isAdminLoggedIn: boolean;
  adminLabel?: string | null;
  sessionNotice?: string | null;
  onDismissSessionNotice?: () => void;
  onOpenVerifyByNo: (rawNo: string) => void;
  onEnterAdminDashboard: () => void;
}

const SUPPORTED_QR_FORMATS = [
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.ITF,
];

const SHINDOKA_QR_SEAL_DATA_URL = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg width="200" height="200" viewBox="0 0 200 200" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="100" cy="100" r="95" fill="#FFFFFF" stroke="#D90B0B" stroke-width="7"/>
    <circle cx="100" cy="100" r="61" fill="#FFFFFF" stroke="#D90B0B" stroke-width="11"/>
    <rect x="75" y="42" width="12" height="116" fill="#D90B0B"/>
    <rect x="113" y="42" width="12" height="116" fill="#D90B0B"/>
    <rect x="42" y="94" width="36" height="12" fill="#D90B0B"/>
    <rect x="122" y="94" width="36" height="12" fill="#D90B0B"/>
  </svg>`
)}`;

export const PublicPortalLanding: React.FC<PublicPortalLandingProps> = ({
  initialView = 'umum',
  supabaseConfigured,
  isAdminLoggedIn,
  adminLabel,
  sessionNotice,
  onDismissSessionNotice,
  onOpenVerifyByNo,
  onEnterAdminDashboard,
}) => {
  const [pageView, setPageView] = useState<'umum' | 'portal' | 'admin_login'>(initialView);
  const [searchMode, setSearchMode] = useState<'nomor' | 'nama'>('nomor');

  const [nomorInput, setNomorInput] = useState('');
  const [namaInput, setNamaInput] = useState('');
  const [pengcabInput, setPengcabInput] = useState('');
  const [wilayahInput, setWilayahInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [notFoundInfo, setNotFoundInfo] = useState<{ name: string; filter: string } | null>(null);
  const [nameMatches, setNameMatches] = useState<ShindokaParticipant[]>([]);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const qrScannerRef = useRef<Html5Qrcode | null>(null);
  const cameraSessionRef = useRef(0);
  const scanLockRef = useRef(false);

  const [portalQrUrl, setPortalQrUrl] = useState('');
  const [qrFullscreen, setQrFullscreen] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const { forceMobile, zoom, minHeightPx } = usePhoneViewportMetrics();

  const portalRootUrl = useMemo(() => getDefaultVerifyBaseUrl(), []);

  useEffect(() => {
    let active = true;
    void generateQrWithLogoDataUrl(portalRootUrl, {
      width: 640,
      margin: 2,
      darkColor: '#0F1114',
      lightColor: '#FFFFFF',
      logoUrl: SHINDOKA_QR_SEAL_DATA_URL,
    })
      .then((url) => {
        if (active) setPortalQrUrl(url);
      })
      .catch(() => {
        if (active) setPortalQrUrl('');
      });

    return () => {
      active = false;
    };
  }, [portalRootUrl]);

  const stopCamera = useCallback(async () => {
    cameraSessionRef.current += 1;
    scanLockRef.current = false;
    setCameraReady(false);
    setCameraOpen(false);
    const inst = qrScannerRef.current;
    qrScannerRef.current = null;
    if (!inst) return;
    try {
      if (inst.isScanning) await inst.stop();
      inst.clear();
    } catch {
      // ignore stop errors
    }
  }, []);

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, [stopCamera]);

  const handleDecodedQr = useCallback(
    (decodedText: string) => {
      if (scanLockRef.current) return;
      const raw = decodedText.trim();
      if (!raw) return;
      scanLockRef.current = true;

      try {
        if (/^https?:\/\//i.test(raw)) {
          const parsed = new URL(raw);
          const noParam = parsed.searchParams.get('no');
          if (noParam) {
            void stopCamera();
            onOpenVerifyByNo(noParam);
            return;
          }
        }
      } catch {
        // fallback ke raw string
      }

      void stopCamera();
      onOpenVerifyByNo(raw);
    },
    [onOpenVerifyByNo, stopCamera]
  );

  const startCamera = useCallback(async () => {
    await stopCamera();
    const sessionId = ++cameraSessionRef.current;
    scanLockRef.current = false;
    setCameraError(null);
    setCameraReady(false);
    setCameraOpen(true);

    window.setTimeout(async () => {
      if (cameraSessionRef.current !== sessionId) return;
      try {
        const cameras = await Html5Qrcode.getCameras();
        if (cameraSessionRef.current !== sessionId) return;
        if (!cameras.length) {
          setCameraError('Kamera tidak terdeteksi di perangkat ini.');
          setCameraOpen(false);
          return;
        }
        const rear = cameras.find((c) => /back|rear|belakang|environment/i.test(c.label));
        const cameraId = rear?.id || cameras[0].id;
        const scanner = new Html5Qrcode('shindoka-public-qr-region', {
          formatsToSupport: SUPPORTED_QR_FORMATS,
          verbose: false,
        });
        qrScannerRef.current = scanner;
        await scanner.start(
          cameraId,
          {
            fps: 10,
            aspectRatio: 4 / 3,
            qrbox: (vw, vh) => {
              const side = Math.max(140, Math.round(Math.min(vw, vh) * 0.72));
              return { width: side, height: side };
            },
          },
          (decoded) => handleDecodedQr(decoded),
          () => undefined
        );
        if (cameraSessionRef.current !== sessionId) {
          try {
            if (scanner.isScanning) await scanner.stop();
            scanner.clear();
          } catch {
            // ignore race cleanup
          }
          if (qrScannerRef.current === scanner) qrScannerRef.current = null;
          return;
        }
        setCameraReady(true);
      } catch {
        if (cameraSessionRef.current !== sessionId) return;
        setCameraError(
          'Izin kamera ditolak atau tidak tersedia. Masukkan Nomor Ijazah secara manual.'
        );
        setCameraReady(false);
        setCameraOpen(false);
      }
    }, 80);
  }, [handleDecodedQr, stopCamera]);

  const handlePublicSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSearchError(null);
    setNotFoundInfo(null);
    setNameMatches([]);

    if (searchMode === 'nomor') {
      const cleaned = normalizeQrKey(nomorInput);
      if (!cleaned) {
        setSearchError('Masukkan Nomor Ijazah terlebih dahulu.');
        return;
      }
      await stopCamera();
      onOpenVerifyByNo(cleaned);
      return;
    }

    const cleanName = namaInput.trim();
    if (cleanName.length < 3) {
      setSearchError('Masukkan minimal 3 huruf nama lengkap.');
      return;
    }

    setSearching(true);
    try {
      const rows = await searchIjazahByName(cleanName, {
        pengcab: pengcabInput,
        wilayah: wilayahInput,
      });
      if (rows.length === 0) {
        const filterSummary = [pengcabInput.trim(), wilayahInput.trim()]
          .filter(Boolean)
          .join(', ');
        setNotFoundInfo({ name: cleanName, filter: filterSummary });
        return;
      }
      if (rows.length === 1) {
        onOpenVerifyByNo(rows[0].nomorIjazah || rows[0].qrKey);
        return;
      }
      setNameMatches(rows);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Gagal mencari data ijazah.');
    } finally {
      setSearching(false);
    }
  };

  const handleAdminLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    onDismissSessionNotice?.();
    setLoginBusy(true);
    try {
      await signInUnifiedAdmin(email, password);
      setPassword('');
      try {
        window.localStorage.removeItem('shindoka_admin_active_tab_v1');
      } catch {
        // ignore storage errors
      }
      onEnterAdminDashboard();
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Username/Email atau password Admin salah.');
    } finally {
      setLoginBusy(false);
    }
  };

  const isPortalNotFoundView = pageView === 'portal' && Boolean(notFoundInfo);
  const isPortalMatchesView = pageView === 'portal' && nameMatches.length > 0;
  const isPortalResultView = isPortalNotFoundView || isPortalMatchesView;

  return (
    <div
      className={`min-h-dvh w-full overflow-x-hidden text-neutral-950 ${
        isPortalResultView ? 'bg-[#F8F8F6]' : 'bg-white'
      }`}
    >
      <div
        className={`flex flex-col ${isPortalResultView ? 'bg-[#F8F8F6]' : 'bg-white'} ${
          minHeightPx ? '' : 'min-h-dvh'
        }`}
        style={
          zoom > 1
            ? { zoom, minHeight: minHeightPx ? `${minHeightPx}px` : undefined }
            : undefined
        }
      >
      {/* Calm White Top Bar — identical structure to FORKI landing */}
      <header className="w-full border-b border-neutral-200/80 bg-white">
        <div
          className={`mx-auto flex h-[68px] w-full items-center justify-between gap-6 ${
            forceMobile ? 'px-5' : 'max-w-5xl px-5 sm:px-8'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              void stopCamera();
              setPageView('umum');
              setLoginError(null);
              setSearchError(null);
              setNotFoundInfo(null);
              setNameMatches([]);
            }}
            className="flex min-w-0 items-center gap-2.5 text-left"
          >
            <ShindokaLogo size={36} className="shrink-0" />
            <span className="font-[family-name:var(--font-brand)] text-[17px] font-extrabold tracking-[0.05em] text-neutral-950 whitespace-nowrap shrink-0">
              SHINDOKA
            </span>
          </button>

          {pageView === 'umum' ? (
            isAdminLoggedIn ? (
              <button
                type="button"
                onClick={onEnterAdminDashboard}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-neutral-950 px-3.5 text-xs font-medium text-white transition-colors hover:bg-neutral-800 whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Dashboard Admin
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  void stopCamera();
                  setPageView('admin_login');
                  setLoginError(null);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3.5 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-400 hover:text-neutral-950 whitespace-nowrap shrink-0"
              >
                Login Admin
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={() => {
                void stopCamera();
                setPageView('umum');
                setLoginError(null);
                setSearchError(null);
                setNotFoundInfo(null);
                setNameMatches([]);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3.5 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-400 hover:text-neutral-950 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              {isPortalResultView ? 'Laman Umum' : 'Kembali'}
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`flex flex-1 ${
          pageView === 'portal' ? 'items-start' : 'items-center'
        }`}
      >
        {pageView === 'admin_login' ? (
          <div
            className={`mx-auto flex w-full justify-center ${
              forceMobile ? 'px-5 py-10' : 'max-w-5xl px-5 py-12 sm:px-8 sm:py-16'
            }`}
          >
            <section
              className={`w-full max-w-[400px] rounded-2xl border border-neutral-200 bg-white p-7 shadow-sm ${
                forceMobile ? '' : 'sm:p-8'
              }`}
            >
              <div className="flex flex-col items-center text-center">
                <ShindokaLogo size={52} className="mb-3" />
                <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-[-0.02em] text-neutral-950">
                  Masuk Admin
                </h1>
                <p className="mt-1.5 text-sm text-neutral-500">
                  Khusus pengurus SHINDOKA Jawa Tengah.
                </p>
              </div>

              {isAdminLoggedIn ? (
                <div className="mt-6 space-y-4 border-t border-neutral-100 pt-5 text-center">
                  <p className="text-xs font-semibold text-emerald-700">
                    Sesi aktif: {adminLabel || 'Admin SHINDOKA'}
                  </p>
                  <button
                    type="button"
                    onClick={onEnterAdminDashboard}
                    className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-neutral-950 px-5 text-sm font-medium text-white transition-colors hover:bg-neutral-800"
                  >
                    Masuk Dashboard Admin
                  </button>
                </div>
              ) : (
                <form onSubmit={(e) => void handleAdminLoginSubmit(e)} className="mt-7 space-y-4">
                  {sessionNotice && (
                    <div
                      role="status"
                      className="flex items-start justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-950"
                    >
                      <span>{sessionNotice}</span>
                      {onDismissSessionNotice && (
                        <button
                          type="button"
                          onClick={onDismissSessionNotice}
                          aria-label="Tutup pemberitahuan"
                          className="shrink-0 font-bold opacity-70 hover:opacity-100"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  )}

                  {!supabaseConfigured && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">
                      Koneksi database belum dikonfigurasi.
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="shindoka-admin-email"
                      className="block text-xs font-semibold text-neutral-700"
                    >
                      Username / Email Admin
                    </label>
                    <input
                      id="shindoka-admin-email"
                      type="text"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Masukkan username atau email"
                      autoComplete="username"
                      className="mt-1.5 h-11 w-full rounded-lg border border-neutral-300 bg-white px-3.5 text-sm text-neutral-950 placeholder:text-neutral-400 transition-colors focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="shindoka-admin-password"
                      className="block text-xs font-semibold text-neutral-700"
                    >
                      Password
                    </label>
                    <div className="relative mt-1.5">
                      <input
                        id="shindoka-admin-password"
                        type={showPass ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Masukkan password"
                        autoComplete="current-password"
                        className="h-11 w-full rounded-lg border border-neutral-300 bg-white pl-3.5 pr-11 text-sm text-neutral-950 placeholder:text-neutral-400 transition-colors focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass((v) => !v)}
                        aria-label={showPass ? 'Sembunyikan password' : 'Lihat password'}
                        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-neutral-400 hover:text-neutral-900"
                      >
                        {showPass ? (
                          <EyeOff className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  {loginError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                      <span>{loginError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loginBusy || !supabaseConfigured}
                    className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-neutral-950 px-5 text-sm font-semibold text-white transition-colors hover:bg-neutral-800 disabled:opacity-60"
                  >
                    {loginBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    Masuk Dashboard
                  </button>
                </form>
              )}
            </section>
          </div>
        ) : isPortalNotFoundView && notFoundInfo ? (
          <div
            className={`mx-auto w-full px-4 py-6 ${
              forceMobile ? '' : 'max-w-3xl sm:px-6 sm:py-9'
            }`}
          >
            <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-red-200 bg-red-50/75 px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <FileX2 className="h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                  <span className="text-xs font-bold tracking-wide text-red-900">
                    NAMA TIDAK TERDAFTAR
                  </span>
                </div>
                <span className="max-w-[200px] truncate font-mono text-[11px] font-medium text-red-900">
                  {notFoundInfo.name}
                </span>
              </div>

              <div className={`space-y-4 p-4 ${forceMobile ? '' : 'sm:p-6'}`}>
                <div
                  className={`overflow-hidden rounded-xl border border-neutral-200 bg-neutral-100 p-2 ${
                    forceMobile ? '' : 'sm:p-3'
                  }`}
                >
                  <div
                    className={`flex flex-col items-center justify-center rounded-lg bg-white px-5 py-12 text-center shadow-xs ${
                      forceMobile ? '' : 'sm:px-8 sm:py-16'
                    }`}
                  >
                    <div className="flex h-12 w-12 items-center justify-center rounded-full border border-red-200 bg-red-50 text-red-700">
                      <FileX2 className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <h1 className="mt-4 font-[family-name:var(--font-display)] text-lg font-bold tracking-[-0.02em] text-neutral-950">
                      Sertifikat Tidak Ditemukan
                    </h1>
                    <p className="mx-auto mt-2 max-w-sm text-xs leading-relaxed text-neutral-600">
                      Nama{' '}
                      <span className="font-semibold text-neutral-900">
                        &ldquo;{notFoundInfo.name}&rdquo;
                      </span>
                      {notFoundInfo.filter ? ` (${notFoundInfo.filter})` : ''} belum terdaftar pada
                      basis data resmi SHINDOKA.
                    </p>
                    <p className="mx-auto mt-1.5 max-w-sm text-[11px] leading-relaxed text-neutral-500">
                      Periksa kembali ejaan nama lengkap atau cari menggunakan Nomor Ijazah.
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setNotFoundInfo(null);
                      setSearchError(null);
                    }}
                    className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#0F1114] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#23272D]"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    Kembali &amp; Cek Sertifikat Lain
                  </button>
                </div>
              </div>
            </div>

            <p className="mt-4 text-center text-xs text-neutral-500">
              Dokumen elektronik diverifikasi melalui basis data resmi SHINDOKA Indonesia.
            </p>
          </div>
        ) : isPortalMatchesView ? (
          <div
            className={`mx-auto w-full px-4 py-6 ${
              forceMobile ? '' : 'max-w-3xl sm:px-6 sm:py-9'
            }`}
          >
            <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50/75 px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                  <span className="text-xs font-bold tracking-wide text-emerald-900">
                    DITEMUKAN {nameMatches.length} DATA IJAZAH
                  </span>
                </div>
                <span className="max-w-[200px] truncate font-mono text-[11px] font-medium text-emerald-900">
                  {namaInput.trim()}
                </span>
              </div>

              <div className={`space-y-4 p-4 ${forceMobile ? '' : 'sm:p-6'}`}>
                <p className="text-xs leading-relaxed text-neutral-600">
                  Pilih peserta di bawah ini untuk membuka sertifikat ijazah lengkap beserta tombol unduh PDF.
                </p>

                <div
                  className={`overflow-hidden rounded-xl border border-neutral-200 bg-neutral-100 p-2 ${
                    forceMobile ? '' : 'sm:p-3'
                  }`}
                >
                  <div className="max-h-[420px] divide-y divide-neutral-100 overflow-y-auto rounded-lg bg-white shadow-xs">
                    {nameMatches.map((item) => (
                      <button
                        key={item.id || item.qrKey}
                        type="button"
                        onClick={() => onOpenVerifyByNo(item.nomorIjazah || item.qrKey)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-neutral-50"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-neutral-950">
                            {item.nama}
                          </p>
                          <p className="mt-0.5 truncate font-mono text-[11px] font-semibold text-neutral-700">
                            {item.nomorIjazah || item.qrKey}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-neutral-500">
                            {[item.tingkatSabuk, item.pengcab, item.dikeluarkan || item.alamat]
                              .filter(Boolean)
                              .join(' · ') || '-'}
                          </p>
                        </div>
                        <span className="inline-flex h-8 shrink-0 items-center rounded-md bg-neutral-950 px-3 font-mono text-[11px] font-semibold text-white">
                          Buka →
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setNameMatches([]);
                      setSearchError(null);
                    }}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-neutral-200 bg-neutral-50/70 px-4 text-xs font-semibold text-neutral-700 transition-colors hover:border-neutral-300 hover:bg-neutral-100 hover:text-neutral-950"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Kembali &amp; Cek Sertifikat Lain
                  </button>
                </div>
              </div>
            </div>

            <p className="mt-4 text-center text-xs text-neutral-500">
              Dokumen elektronik diverifikasi melalui basis data resmi SHINDOKA Indonesia.
            </p>
          </div>
        ) : pageView === 'portal' ? (
          <div
            className={`mx-auto w-full ${
              forceMobile ? 'px-5 py-8' : 'max-w-2xl px-5 py-10 sm:px-8'
            }`}
          >
            <div
              className={`rounded-xl border border-neutral-200 bg-white p-6 ${
                forceMobile ? '' : 'sm:p-7'
              }`}
            >
              <p className="text-xs font-medium text-neutral-500">
                Portal Verifikasi Ijazah SHINDOKA
              </p>
              <h1 className="mt-1 font-[family-name:var(--font-display)] text-2xl font-bold tracking-[-0.02em] text-neutral-950">
                Cek Keaslian Ijazah Resmi
              </h1>
              <p className="mt-1.5 text-sm text-neutral-600">
                Masukkan Nomor Ijazah, pindai QR Code dengan kamera, atau cari berdasarkan nama lengkap.
              </p>

              <div
                className={`mt-5 inline-flex w-full rounded-md border border-neutral-200 bg-neutral-50 p-1 ${
                  forceMobile ? '' : 'sm:w-auto'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSearchMode('nomor');
                    setSearchError(null);
                    setNotFoundInfo(null);
                    setNameMatches([]);
                  }}
                  className={`flex-1 rounded px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    forceMobile ? '' : 'sm:flex-initial'
                  } ${
                    searchMode === 'nomor'
                      ? 'bg-white text-neutral-950 shadow-xs'
                      : 'text-neutral-600 hover:text-neutral-950'
                  }`}
                >
                  Nomor Ijazah / Scan QR
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSearchMode('nama');
                    setSearchError(null);
                    setNotFoundInfo(null);
                    setNameMatches([]);
                    void stopCamera();
                  }}
                  className={`flex-1 rounded px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    forceMobile ? '' : 'sm:flex-initial'
                  } ${
                    searchMode === 'nama'
                      ? 'bg-white text-neutral-950 shadow-xs'
                      : 'text-neutral-600 hover:text-neutral-950'
                  }`}
                >
                  Cari Nama Lengkap
                </button>
              </div>

              <form onSubmit={(e) => void handlePublicSubmit(e)} className="mt-5 space-y-4">
                {searchMode === 'nomor' ? (
                  <div>
                    <label
                      htmlFor="public-nomor-ijazah"
                      className="block text-xs font-medium text-neutral-700"
                    >
                      Nomor Registrasi Ijazah
                    </label>
                    <div className="mt-1.5 flex gap-2">
                      <input
                        id="public-nomor-ijazah"
                        type="text"
                        value={nomorInput}
                        onChange={(e) => setNomorInput(e.target.value)}
                        placeholder="68/071126-JPR/SHINDOKA-JTG/XII/26"
                        className="h-11 min-w-0 flex-1 rounded-md border border-neutral-300 bg-white px-3.5 font-mono text-xs text-neutral-950 placeholder:font-sans placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                      />
                      <button
                        type="button"
                        onClick={() => (cameraOpen ? void stopCamera() : void startCamera())}
                        className="inline-flex h-11 shrink-0 items-center gap-2 rounded-md border border-neutral-300 bg-white px-4 text-xs font-medium text-neutral-800 hover:border-neutral-400 hover:bg-neutral-50 whitespace-nowrap"
                      >
                        {cameraOpen ? (
                          <>
                            <CameraOff className="h-4 w-4 text-red-700" />
                            Tutup
                          </>
                        ) : (
                          <>
                            <Camera className="h-4 w-4" />
                            Scan QR
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor="public-nama-peserta"
                        className="block text-xs font-medium text-neutral-700"
                      >
                        Nama Lengkap Pemegang Ijazah
                      </label>
                      <input
                        id="public-nama-peserta"
                        type="text"
                        value={namaInput}
                        onChange={(e) => setNamaInput(e.target.value)}
                        placeholder="Ketik minimal 3 huruf nama lengkap..."
                        className="mt-1.5 h-11 w-full rounded-md border border-neutral-300 bg-white px-3.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                      />
                    </div>

                    <div
                      className={`grid grid-cols-1 gap-3 ${
                        forceMobile ? '' : 'sm:grid-cols-2'
                      }`}
                    >
                      <div>
                        <label
                          htmlFor="public-pengcab-peserta"
                          className="block text-xs font-medium text-neutral-700"
                        >
                          Perguruan / Pengcab{' '}
                          <span className="font-normal text-neutral-400">(opsional)</span>
                        </label>
                        <input
                          id="public-pengcab-peserta"
                          type="text"
                          value={pengcabInput}
                          onChange={(e) => setPengcabInput(e.target.value)}
                          placeholder="Contoh: SHINDOKA Kota Tegal"
                          className="mt-1.5 h-11 w-full rounded-md border border-neutral-300 bg-white px-3.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="public-wilayah-peserta"
                          className="block text-xs font-medium text-neutral-700"
                        >
                          Kecamatan / Kabupaten{' '}
                          <span className="font-normal text-neutral-400">(opsional)</span>
                        </label>
                        <input
                          id="public-wilayah-peserta"
                          type="text"
                          value={wilayahInput}
                          onChange={(e) => setWilayahInput(e.target.value)}
                          placeholder="Contoh: Jepara / Tegal"
                          className="mt-1.5 h-11 w-full rounded-md border border-neutral-300 bg-white px-3.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {cameraOpen && searchMode === 'nomor' && (
                  <div className="overflow-hidden rounded-lg border border-neutral-200 bg-neutral-50 p-3">
                    <div className="relative mx-auto aspect-[4/3] w-full max-w-[300px] overflow-hidden rounded-lg bg-neutral-900">
                      <div id="shindoka-public-qr-region" className="h-full w-full" />
                      {!cameraReady && (
                        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-neutral-900/90 text-xs text-white">
                          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                          <span>Menyalakan kamera…</span>
                        </div>
                      )}
                    </div>
                    <p className="mt-2 text-center text-xs text-neutral-600">
                      Arahkan kamera ke kode QR atau barcode pada lembar ijazah.
                    </p>
                  </div>
                )}

                {cameraError && (
                  <p className="text-xs font-medium text-red-700">{cameraError}</p>
                )}

                {searchError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                    <span>{searchError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={searching}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-neutral-950 px-5 text-sm font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-50"
                >
                  {searching ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                  Periksa Ijazah
                </button>
              </form>
            </div>
          </div>
        ) : (
          <div
            className={`mx-auto grid w-full grid-cols-1 items-center ${
              forceMobile
                ? 'gap-10 px-5 py-10'
                : 'max-w-5xl gap-10 px-5 py-10 sm:px-8 md:grid-cols-12 md:gap-10 md:py-14 lg:gap-16 lg:py-16'
            }`}
          >
            {/* Left: Quiet, confident typography matching FORKI front page */}
            <section className={forceMobile ? 'min-w-0' : 'min-w-0 md:col-span-6'}>
              <p className="text-sm font-medium text-neutral-500">
                Pengprov SHINDOKA Jawa Tengah
              </p>

              <h1
                className={`mt-3 font-[family-name:var(--font-display)] font-bold leading-[1.12] tracking-[-0.025em] text-neutral-950 [text-wrap:balance] ${
                  forceMobile ? 'text-[1.9rem]' : 'text-[clamp(1.9rem,3.6vw,3rem)]'
                }`}
              >
                Kartu Anggota &amp; Ijazah Digital
              </h1>

              <p className="mt-4 max-w-md text-[15px] leading-relaxed text-neutral-600">
                Verifikasi keaslian ijazah UKT, unduh sertifikat PDF atau kartu anggota, dan pindai QR Code resmi SHINDOKA.
              </p>

              <div className="mt-8">
                <button
                  type="button"
                  onClick={() => {
                    setPageView('portal');
                    setSearchError(null);
                  }}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-neutral-950 px-6 text-sm font-medium text-white transition-colors hover:bg-neutral-800 whitespace-nowrap"
                >
                  Buka Portal Peserta
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </section>

            {/* Right: Soft borderless QR surface — pure, balanced, scannable */}
            <section className={forceMobile ? 'min-w-0' : 'min-w-0 md:col-span-6'}>
              <div
                className={`mx-auto w-full rounded-xl bg-neutral-50 p-5 ${
                  forceMobile ? '' : 'sm:max-w-[340px] sm:p-6 md:ml-auto md:mr-0 lg:p-7'
                }`}
              >
                <div className="flex aspect-square w-full items-center justify-center rounded-lg bg-white p-3 shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
                  {portalQrUrl ? (
                    <img
                      src={portalQrUrl}
                      alt="Scan Barcode Portal SHINDOKA"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <Loader2
                      className="h-7 w-7 animate-spin text-neutral-400"
                      aria-hidden="true"
                    />
                  )}
                </div>

                <div className="mt-4 text-center">
                  <p className="text-sm font-semibold text-neutral-900">
                    Scan Barcode Portal SHINDOKA
                  </p>
                  <p className="mt-1.5 text-xs text-neutral-500">
                    Pindai dengan kamera ponsel untuk membuka portal
                  </p>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setQrFullscreen(true)}
                    disabled={!portalQrUrl}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-400 hover:text-neutral-950 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Layar Penuh
                  </button>
                  {portalQrUrl && (
                    <a
                      href={portalQrUrl}
                      download="QR_Portal_Verifikasi_SHINDOKA.png"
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

      {/* Quiet Footer */}
      <footer className="w-full border-t border-neutral-100 bg-white">
        <div
          className={`mx-auto flex items-center justify-between gap-4 py-4 text-xs text-neutral-400 ${
            forceMobile ? 'px-5' : 'max-w-5xl px-5 sm:px-8'
          }`}
        >
          <span>SHINDOKA · Jawa Tengah</span>
          <span>Layanan Resmi</span>
        </div>
      </footer>
      </div>

      {/* Modal QR Layar Penuh */}
      {qrFullscreen && portalQrUrl && (
        <div
          role="dialog"
          aria-modal="true"
          style={zoom > 1 ? { zoom } : undefined}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-white p-6 text-center"
        >
          <button
            type="button"
            onClick={() => setQrFullscreen(false)}
            className="absolute right-5 top-5 inline-flex h-9 items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3.5 text-xs font-medium text-neutral-700 hover:border-neutral-400 hover:text-neutral-950"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Tutup
          </button>
          <ShindokaLogo size={54} className="mb-3" />
          <h2
            className={`font-[family-name:var(--font-brand)] text-2xl font-extrabold tracking-[0.05em] text-neutral-950 ${
              forceMobile ? '' : 'sm:text-3xl'
            }`}
          >
            SHINDOKA
          </h2>
          <div className="mt-6 flex items-center justify-center rounded-xl bg-neutral-50 p-5">
            <img
              src={portalQrUrl}
              alt="QR Portal Verifikasi SHINDOKA"
              className={`rounded-lg bg-white p-2 object-contain ${
                forceMobile ? 'h-[250px] w-[250px]' : 'h-[min(64vw,400px)] w-[min(64vw,400px)]'
              }`}
            />
          </div>
          <p className="mt-5 font-[family-name:var(--font-display)] text-lg font-semibold text-neutral-900">
            Scan Barcode Portal SHINDOKA
          </p>
          <p className="mt-1 font-mono text-xs text-neutral-500">
            {buildVerificationUrl(portalRootUrl, '').replace(/\?no=$/, '')}
          </p>
          <a
            href={portalQrUrl}
            download="QR_Portal_Verifikasi_SHINDOKA.png"
            className="mt-5 inline-flex h-10 items-center justify-center gap-2 rounded-md bg-neutral-950 px-5 text-xs font-medium text-white transition-colors hover:bg-neutral-800"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Unduh Barcode (PNG)
          </a>
        </div>
      )}
    </div>
  );
};

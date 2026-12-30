import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CameraOff,
  Check,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Maximize2,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { ShindokaParticipant } from '../../types/shindoka';
import { buildVerificationUrl, normalizeQrKey } from '../../lib/shindokaNormalizer';
import { searchIjazahByName, signInSupabaseAdmin } from '../../lib/shindokaSupabase';
import {
  claimAndSignInTempAdmin,
  getClaimedTempAdminUsername,
  hasClaimedTempAdminAccount,
  resetTempAdminAccount,
  signInTempAdmin,
} from '../../lib/shindokaTempAuth';
import { getDefaultVerifyBaseUrl } from '../../lib/shindokaPreset';
import { generateQrWithLogoDataUrl } from '../../lib/qrWithLogo';
import { ShindokaLogo } from './ShindokaLogo';

interface PublicPortalLandingProps {
  supabaseConfigured: boolean;
  isAdminLoggedIn: boolean;
  adminLabel?: string | null;
  onOpenVerifyByNo: (rawNo: string) => void;
  onEnterAdminDashboard: () => void;
}

const SUPPORTED_QR_FORMATS = [Html5QrcodeSupportedFormats.QR_CODE];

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

const SQL_SNIPPET = `CREATE TABLE IF NOT EXISTS public.ijazah (
  qr_key TEXT PRIMARY KEY,
  no TEXT NOT NULL DEFAULT '',
  nomor_ijazah TEXT NOT NULL DEFAULT '',
  nama TEXT NOT NULL DEFAULT '',
  ttl TEXT NOT NULL DEFAULT '',
  alamat TEXT NOT NULL DEFAULT '',
  tanggal_ujian TEXT NOT NULL DEFAULT '',
  pengcab TEXT NOT NULL DEFAULT '',
  sabuk TEXT NOT NULL DEFAULT '',
  kyu TEXT NOT NULL DEFAULT '',
  tingkat_sabuk TEXT NOT NULL DEFAULT '',
  dikeluarkan TEXT NOT NULL DEFAULT '',
  pada_tanggal TEXT NOT NULL DEFAULT '',
  foto_drive_url TEXT NOT NULL DEFAULT '',
  pdf_drive_url TEXT NOT NULL DEFAULT '',
  extra_columns JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`;

export const PublicPortalLanding: React.FC<PublicPortalLandingProps> = ({
  supabaseConfigured,
  isAdminLoggedIn,
  adminLabel,
  onOpenVerifyByNo,
  onEnterAdminDashboard,
}) => {
  const [pageView, setPageView] = useState<'umum' | 'portal' | 'admin_login'>('umum');
  const [loginMethod, setLoginMethod] = useState<'supabase' | 'sementara'>('sementara');
  const [searchMode, setSearchMode] = useState<'nomor' | 'nama'>('nomor');

  const [nomorInput, setNomorInput] = useState('');
  const [namaInput, setNamaInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [nameMatches, setNameMatches] = useState<ShindokaParticipant[]>([]);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const qrScannerRef = useRef<Html5Qrcode | null>(null);

  const [portalQrUrl, setPortalQrUrl] = useState('');
  const [qrFullscreen, setQrFullscreen] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [showSqlHelp, setShowSqlHelp] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const [tempClaimed, setTempClaimed] = useState<boolean>(() => hasClaimedTempAdminAccount());
  const [tempUsername, setTempUsername] = useState<string>(
    () => getClaimedTempAdminUsername() || ''
  );
  const [tempPassword, setTempPassword] = useState('');
  const [showTempPass, setShowTempPass] = useState(false);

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
    const inst = qrScannerRef.current;
    if (!inst) {
      setCameraOpen(false);
      return;
    }
    try {
      if (inst.isScanning) await inst.stop();
      inst.clear();
    } catch {
      // ignore stop errors
    }
    qrScannerRef.current = null;
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, [stopCamera]);

  const handleDecodedQr = useCallback(
    (decodedText: string) => {
      const raw = decodedText.trim();
      if (!raw) return;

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
    setCameraError(null);
    setCameraOpen(true);
    window.setTimeout(async () => {
      try {
        const cameras = await Html5Qrcode.getCameras();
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
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decoded) => handleDecodedQr(decoded),
          () => undefined
        );
      } catch {
        setCameraError(
          'Izin kamera ditolak atau tidak tersedia. Masukkan Nomor Ijazah secara manual.'
        );
        setCameraOpen(false);
      }
    }, 120);
  }, [handleDecodedQr]);

  const handlePublicSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSearchError(null);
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
      const rows = await searchIjazahByName(cleanName);
      if (rows.length === 0) {
        setSearchError(`Ijazah atas nama "${cleanName}" tidak ditemukan di database SHINDOKA.`);
        return;
      }
      if (rows.length === 1) {
        onOpenVerifyByNo(rows[0].qrKey);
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
    setLoginBusy(true);
    try {
      await signInSupabaseAdmin(email, password);
      setPassword('');
      onEnterAdminDashboard();
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Email atau password Admin salah.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleTempLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginBusy(true);
    try {
      if (!tempClaimed) {
        await claimAndSignInTempAdmin(tempUsername, tempPassword);
        setTempClaimed(true);
      } else {
        await signInTempAdmin(tempUsername, tempPassword);
      }
      setTempPassword('');
      onEnterAdminDashboard();
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Gagal masuk akun sementara.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleResetTempAccount = () => {
    resetTempAdminAccount();
    setTempClaimed(false);
    setTempUsername('');
    setTempPassword('');
    setLoginError(null);
  };

  const handleCopySql = async () => {
    try {
      const res = await fetch('/schema_shindoka_ijazah.sql');
      const fullSql = res.ok ? await res.text() : SQL_SNIPPET;
      await navigator.clipboard.writeText(fullSql);
    } catch {
      await navigator.clipboard.writeText(SQL_SNIPPET).catch(() => undefined);
    }
    setCopiedSql(true);
    window.setTimeout(() => setCopiedSql(false), 2000);
  };

  return (
    <div className="flex min-h-dvh w-full flex-col overflow-x-hidden bg-white text-neutral-950">
      {/* Calm White Top Bar — identical structure to FORKI landing */}
      <header className="w-full border-b border-neutral-200/80 bg-white">
        <div className="mx-auto flex h-[68px] w-full max-w-5xl items-center justify-between gap-6 px-5 sm:px-8">
          <button
            type="button"
            onClick={() => {
              void stopCamera();
              setPageView('umum');
              setLoginError(null);
              setSearchError(null);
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
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3.5 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-400 hover:text-neutral-950 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Kembali
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex flex-1 items-center">
        {pageView === 'admin_login' ? (
          <div className="mx-auto flex w-full max-w-5xl justify-center px-5 py-12 sm:px-8">
            <section className="w-full max-w-[380px]">
              <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-[-0.02em] text-neutral-950">
                Masuk Admin
              </h1>
              <p className="mt-1.5 text-sm text-neutral-500">
                Khusus pengurus SHINDOKA Jawa Tengah.
              </p>

              {isAdminLoggedIn ? (
                <div className="mt-6 space-y-4 border-t border-neutral-200 pt-5">
                  <p className="text-xs font-semibold text-emerald-700">
                    Sesi aktif: {adminLabel || 'Admin SHINDOKA'}
                  </p>
                  <button
                    type="button"
                    onClick={onEnterAdminDashboard}
                    className="inline-flex h-11 w-full items-center justify-center rounded-md bg-neutral-950 px-5 text-sm font-medium text-white transition-colors hover:bg-neutral-800"
                  >
                    Masuk Dashboard Admin
                  </button>
                </div>
              ) : (
                <>
                  <div className="mt-6 grid grid-cols-2 rounded-md border border-neutral-200 bg-neutral-50 p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setLoginMethod('sementara');
                        setLoginError(null);
                      }}
                      className={`h-8 rounded px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        loginMethod === 'sementara'
                          ? 'bg-white text-neutral-950 shadow-xs'
                          : 'text-neutral-600 hover:text-neutral-950'
                      }`}
                    >
                      Login Sementara
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLoginMethod('supabase');
                        setLoginError(null);
                      }}
                      className={`h-8 rounded px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        loginMethod === 'supabase'
                          ? 'bg-white text-neutral-950 shadow-xs'
                          : 'text-neutral-600 hover:text-neutral-950'
                      }`}
                    >
                      Supabase Auth
                    </button>
                  </div>

                  {loginMethod === 'sementara' ? (
                    <form onSubmit={(e) => void handleTempLoginSubmit(e)} className="mt-6 space-y-4">
                      <p className="text-xs leading-relaxed text-neutral-500">
                        {tempClaimed ? (
                          'Masukkan username dan password sementara yang tersimpan di browser ini.'
                        ) : (
                          <>
                            Buat akun sementara untuk masuk dashboard (contoh:{' '}
                            <code className="font-mono font-semibold text-neutral-900">admin</code> /{' '}
                            <code className="font-mono font-semibold text-neutral-900">admin</code>).
                          </>
                        )}
                      </p>

                      <div>
                        <label
                          htmlFor="shindoka-temp-username"
                          className="block text-xs font-medium text-neutral-700"
                        >
                          ID Admin / Username
                        </label>
                        <input
                          id="shindoka-temp-username"
                          type="text"
                          required
                          value={tempUsername}
                          onChange={(e) => setTempUsername(e.target.value)}
                          placeholder="admin"
                          autoComplete="username"
                          className="mt-1.5 h-11 w-full rounded-md border border-neutral-300 bg-white px-3.5 font-mono text-sm text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="shindoka-temp-password"
                          className="block text-xs font-medium text-neutral-700"
                        >
                          Password
                        </label>
                        <div className="relative mt-1.5">
                          <input
                            id="shindoka-temp-password"
                            type={showTempPass ? 'text' : 'password'}
                            required
                            value={tempPassword}
                            onChange={(e) => setTempPassword(e.target.value)}
                            placeholder="Minimal 4 karakter"
                            autoComplete={tempClaimed ? 'current-password' : 'new-password'}
                            className="h-11 w-full rounded-md border border-neutral-300 bg-white pl-3.5 pr-11 font-mono text-sm text-neutral-950 placeholder:font-sans placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                          />
                          <button
                            type="button"
                            onClick={() => setShowTempPass((v) => !v)}
                            aria-label={showTempPass ? 'Sembunyikan password' : 'Lihat password'}
                            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-neutral-400 hover:text-neutral-900"
                          >
                            {showTempPass ? (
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
                          className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
                        >
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                          <span>{loginError}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={loginBusy}
                        className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-neutral-950 px-5 text-sm font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-60"
                      >
                        {loginBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                        {tempClaimed ? 'Masuk Dashboard' : 'Simpan & Masuk Dashboard'}
                      </button>

                      {tempClaimed && (
                        <div className="text-center">
                          <button
                            type="button"
                            onClick={handleResetTempAccount}
                            className="text-xs font-medium text-neutral-500 hover:text-neutral-950 hover:underline"
                          >
                            Atur ulang akun sementara
                          </button>
                        </div>
                      )}
                    </form>
                  ) : (
                    <form onSubmit={(e) => void handleAdminLoginSubmit(e)} className="mt-6 space-y-4">
                      {!supabaseConfigured && (
                        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">
                          Variabel <code className="font-mono font-semibold">VITE_SUPABASE_URL</code> dan{' '}
                          <code className="font-mono font-semibold">VITE_SUPABASE_ANON_KEY</code> belum aktif.
                        </div>
                      )}

                      <div>
                        <label
                          htmlFor="shindoka-admin-email"
                          className="block text-xs font-medium text-neutral-700"
                        >
                          Email Admin
                        </label>
                        <input
                          id="shindoka-admin-email"
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="admin@shindoka.or.id"
                          autoComplete="email"
                          className="mt-1.5 h-11 w-full rounded-md border border-neutral-300 bg-white px-3.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="shindoka-admin-password"
                          className="block text-xs font-medium text-neutral-700"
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
                            className="h-11 w-full rounded-md border border-neutral-300 bg-white pl-3.5 pr-11 text-sm text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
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
                          className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
                        >
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                          <span>{loginError}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={loginBusy || !supabaseConfigured}
                        className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-neutral-950 px-5 text-sm font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-60"
                      >
                        {loginBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                        Masuk Dashboard
                      </button>
                    </form>
                  )}

                  <div className="mt-6 border-t border-neutral-200 pt-4">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setShowSqlHelp((v) => !v)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 hover:text-neutral-950"
                      >
                        <Database className="h-3.5 w-3.5" aria-hidden="true" />
                        {showSqlHelp ? 'Tutup Skema SQL' : 'Skema public.ijazah'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopySql()}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-700 hover:text-neutral-950"
                      >
                        {copiedSql ? (
                          <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {copiedSql ? 'Tersalin' : 'Salin SQL'}
                      </button>
                    </div>
                    {showSqlHelp && (
                      <pre className="mt-3 max-h-44 overflow-auto rounded-md bg-neutral-950 p-3 font-mono text-[10px] leading-relaxed text-neutral-100">
                        {SQL_SNIPPET}
                      </pre>
                    )}
                  </div>
                </>
              )}
            </section>
          </div>
        ) : pageView === 'portal' ? (
          <div className="mx-auto w-full max-w-2xl px-5 py-10 sm:px-8">
            <div className="rounded-xl border border-neutral-200 bg-white p-6 sm:p-7">
              <p className="text-xs font-medium text-neutral-500">
                Portal Verifikasi Ijazah SHINDOKA
              </p>
              <h1 className="mt-1 font-[family-name:var(--font-display)] text-2xl font-bold tracking-[-0.02em] text-neutral-950">
                Cek Keaslian Ijazah Resmi
              </h1>
              <p className="mt-1.5 text-sm text-neutral-600">
                Masukkan Nomor Ijazah, pindai QR Code dengan kamera, atau cari berdasarkan nama lengkap.
              </p>

              <div className="mt-5 inline-flex w-full rounded-md border border-neutral-200 bg-neutral-50 p-1 sm:w-auto">
                <button
                  type="button"
                  onClick={() => {
                    setSearchMode('nomor');
                    setSearchError(null);
                    setNameMatches([]);
                  }}
                  className={`flex-1 rounded px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap sm:flex-initial ${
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
                    setNameMatches([]);
                    void stopCamera();
                  }}
                  className={`flex-1 rounded px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap sm:flex-initial ${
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
                )}

                {cameraOpen && searchMode === 'nomor' && (
                  <div className="overflow-hidden rounded-lg border border-neutral-200 bg-neutral-50 p-3">
                    <div
                      id="shindoka-public-qr-region"
                      className="mx-auto w-full max-w-[300px]"
                    />
                    <p className="mt-2 text-center text-xs text-neutral-600">
                      Arahkan kamera ke kode QR pada lembar ijazah.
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

              {nameMatches.length > 0 && (
                <div className="mt-5 border-t border-neutral-200 pt-4">
                  <p className="mb-2.5 text-xs font-semibold text-neutral-800 tabular-nums">
                    Ditemukan {nameMatches.length} catatan ijazah
                  </p>
                  <div className="max-h-60 divide-y divide-neutral-100 overflow-y-auto rounded-md border border-neutral-200">
                    {nameMatches.map((item) => (
                      <button
                        key={item.qrKey}
                        type="button"
                        onClick={() => onOpenVerifyByNo(item.qrKey)}
                        className="flex w-full items-center justify-between gap-3 bg-white px-3.5 py-3 text-left hover:bg-neutral-50"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-neutral-950">
                            {item.nama}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-neutral-500">
                            {[item.tingkatSabuk, item.pengcab].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono text-xs font-semibold text-neutral-900">
                          Buka →
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="mx-auto grid w-full max-w-5xl grid-cols-1 items-center gap-10 px-5 py-10 sm:px-8 md:grid-cols-12 md:gap-10 md:py-14 lg:gap-16 lg:py-16">
            {/* Left: Quiet, confident typography matching FORKI front page */}
            <section className="min-w-0 md:col-span-6">
              <p className="text-sm font-medium text-neutral-500">
                Pengprov SHINDOKA Jawa Tengah
              </p>

              <h1 className="mt-3 font-[family-name:var(--font-display)] text-[clamp(1.9rem,3.6vw,3rem)] font-bold leading-[1.12] tracking-[-0.025em] text-neutral-950 [text-wrap:balance]">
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
            <section className="min-w-0 md:col-span-6">
              <div className="mx-auto w-full rounded-xl bg-neutral-50 p-5 sm:max-w-[340px] sm:p-6 md:ml-auto md:mr-0 lg:p-7">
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
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-4 text-xs text-neutral-400 sm:px-8">
          <span>SHINDOKA · Jawa Tengah</span>
          <span>Layanan Resmi</span>
        </div>
      </footer>

      {/* Modal QR Layar Penuh */}
      {qrFullscreen && portalQrUrl && (
        <div
          role="dialog"
          aria-modal="true"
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
          <h2 className="font-[family-name:var(--font-brand)] text-2xl font-extrabold tracking-[0.05em] text-neutral-950 sm:text-3xl">
            SHINDOKA
          </h2>
          <div className="mt-6 flex items-center justify-center rounded-xl bg-neutral-50 p-5">
            <img
              src={portalQrUrl}
              alt="QR Portal Verifikasi SHINDOKA"
              className="h-[min(64vw,400px)] w-[min(64vw,400px)] rounded-lg bg-white p-2 object-contain"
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

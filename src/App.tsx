import React, { useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import type { ShindokaLayoutConfig, ShindokaParticipant } from './types/shindoka';
import {
  loadShindokaLayout,
  loadTemplateDataUrl,
  loadVerifyBaseUrl,
  saveShindokaLayout,
  saveTemplateDataUrl,
  saveVerifyBaseUrl,
} from './lib/shindokaPreset';
import {
  fetchAllIjazahParticipants,
  resolveSupabaseEnvConfig,
  signOutSupabaseAdmin,
  subscribeSupabaseAuth,
  upsertIjazahParticipants,
} from './lib/shindokaSupabase';
import {
  subscribeSupabaseAdmin,
  supabaseAdminLogout,
  type SupabaseAdminSessionUser,
} from './lib/supabaseClient';
import { signOutTempAdmin } from './lib/shindokaTempAuth';
import { formatTingkatSabuk, normalizeQrKey } from './lib/shindokaNormalizer';
import { PublicPortalLanding } from './components/shindoka/PublicPortalLanding';
import { PublicVerificationView } from './components/shindoka/PublicVerificationView';
import { ShindokaAdminWorkspace } from './components/shindoka/ShindokaAdminWorkspace';
import { SupabaseAdminModal } from './components/shindoka/SupabaseAdminModal';

const SAMPLE_PREVIEW_PARTICIPANT: ShindokaParticipant = {
  id: 'sample_shindoka_1',
  no: '1',
  nomorIjazah: '68 /071126-JPR/SHINDOKA-JTG/XII/26',
  qrKey: normalizeQrKey('68 /071126-JPR/SHINDOKA-JTG/XII/26'),
  nama: 'MUHAMMAD RIZKY PRATAMA',
  ttl: 'Jepara, 14 Mei 2010',
  alamat: 'Jl. Kartini No. 18, Jepara',
  tanggalUjian: '20 Desember 2026',
  pengcab: 'Kabupaten Jepara',
  sabuk: 'BIRU',
  kyu: '4',
  tingkatSabuk: formatTingkatSabuk('BIRU', '4'),
  dikeluarkan: 'Jepara',
  padaTanggal: '28 Desember 2026',
  fotoDriveUrl: '',
  pdfDriveUrl: '',
  extraColumns: {},
  selected: false,
};

function readQueryNoParam(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('no');
  return raw !== null && raw.trim() !== '' ? raw : null;
}

export function App() {
  const [queryNo, setQueryNo] = useState<string | null>(() => readQueryNoParam());
  const [surfaceMode, setSurfaceMode] = useState<'umum' | 'admin'>('umum');
  const [landingInitialView, setLandingInitialView] = useState<'umum' | 'portal'>('umum');

  const [participants, setParticipants] = useState<ShindokaParticipant[]>([]);
  const [previewParticipantId, setPreviewParticipantId] = useState<string>('');
  const [layout, setLayout] = useState<ShindokaLayoutConfig>(() => loadShindokaLayout());
  const [templateSrc, setTemplateSrc] = useState<string | null>(null);
  const [verifyBaseUrl, setVerifyBaseUrl] = useState<string>(() => loadVerifyBaseUrl());

  const [supabaseConfigured, setSupabaseConfigured] = useState(false);
  const [adminUser, setAdminUser] = useState<User | null>(null);
  const [rpcAdmin, setRpcAdmin] = useState<SupabaseAdminSessionUser | null>(null);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [syncingSupabase, setSyncingSupabase] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    const onPopState = () => setQueryNo(readQueryNoParam());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    void loadTemplateDataUrl().then((saved) => {
      if (saved) setTemplateSrc(saved);
    });
  }, []);

  useEffect(() => {
    let unsubSupabase: (() => void) | null = null;
    void resolveSupabaseEnvConfig().then((cfg) => {
      setSupabaseConfigured(Boolean(cfg));
    });
    void subscribeSupabaseAuth((user) => {
      setAdminUser(user);
      if (user) {
        setSurfaceMode('admin');
      }
    }).then((fn) => {
      unsubSupabase = fn;
    });

    const unsubRpc = subscribeSupabaseAdmin((admin) => {
      setRpcAdmin(admin);
      if (admin) {
        setSurfaceMode('admin');
      }
    });

    return () => {
      unsubSupabase?.();
      unsubRpc();
    };
  }, []);

  const hasStudioAccess = Boolean(adminUser || rpcAdmin);
  const activeAdminLabel =
    rpcAdmin?.displayName || rpcAdmin?.email || adminUser?.email || null;

  const handleChangeLayout = (next: ShindokaLayoutConfig) => {
    setLayout(next);
    saveShindokaLayout(next);
  };

  const handleChangeVerifyBaseUrl = (url: string) => {
    setVerifyBaseUrl(url);
    saveVerifyBaseUrl(url);
  };

  const handleUploadTemplateFile = async (file: File) => {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Gagal membaca file gambar template.'));
      reader.readAsDataURL(file);
    });
    setTemplateSrc(dataUrl);
    await saveTemplateDataUrl(dataUrl);
  };

  const handleResetTemplateToDefault = async () => {
    setTemplateSrc(null);
    await saveTemplateDataUrl(null);
  };

  const handleReplaceParticipants = (rows: ShindokaParticipant[], sourceInfo: string) => {
    setParticipants(rows);
    if (rows.length > 0) {
      setPreviewParticipantId(rows[0].id);
    }
    setBannerMessage({ type: 'success', text: sourceInfo });
  };

  const handleUpdateParticipant = (id: string, patch: Partial<ShindokaParticipant>) => {
    setParticipants((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const handleToggleSelect = (id: string) => {
    setParticipants((prev) =>
      prev.map((p) => (p.id === id ? { ...p, selected: !p.selected } : p))
    );
  };

  const handleToggleSelectFiltered = (filteredIds: string[], selectAll: boolean) => {
    const idSet = new Set(filteredIds);
    setParticipants((prev) =>
      prev.map((p) => (idSet.has(p.id) ? { ...p, selected: selectAll } : p))
    );
  };

  const handleSyncToSupabase = async (rowsToSync: ShindokaParticipant[]) => {
    setSyncingSupabase(true);
    setBannerMessage(null);
    try {
      const { count } = await upsertIjazahParticipants(rowsToSync);
      setBannerMessage({
        type: 'success',
        text: `${count} data peserta berhasil disinkronkan ke tabel public.ijazah di Supabase.`,
      });
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal sinkronisasi ke Supabase.',
      });
    } finally {
      setSyncingSupabase(false);
    }
  };

  const handleLoadFromSupabase = async () => {
    setSyncingSupabase(true);
    setBannerMessage(null);
    try {
      const rows = await fetchAllIjazahParticipants();
      setParticipants(rows);
      if (rows.length > 0) {
        setPreviewParticipantId(rows[0].id);
      }
      setBannerMessage({
        type: 'success',
        text: `${rows.length} data ijazah dimuat dari Supabase public.ijazah.`,
      });
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat data dari Supabase.',
      });
    } finally {
      setSyncingSupabase(false);
    }
  };

  const activePreviewParticipant = useMemo(() => {
    if (participants.length === 0) return SAMPLE_PREVIEW_PARTICIPANT;
    return (
      participants.find((p) => p.id === previewParticipantId) ||
      participants.find((p) => p.selected) ||
      participants[0]
    );
  }, [participants, previewParticipantId]);

  const openVerifyRoute = (qrKey: string) => {
    const normalized = normalizeQrKey(qrKey);
    const nextUrl = `${window.location.pathname}?no=${encodeURIComponent(normalized)}`;
    window.history.pushState({}, '', nextUrl);
    setQueryNo(normalized);
  };

  const closeVerifyRoute = (targetView: 'umum' | 'portal' = 'umum') => {
    setLandingInitialView(targetView);
    window.history.pushState({}, '', window.location.pathname);
    setQueryNo(null);
  };

  const handleFullAdminLogout = () => {
    signOutTempAdmin();
    void Promise.allSettled([supabaseAdminLogout(), signOutSupabaseAdmin()]).finally(() => {
      setSurfaceMode('umum');
    });
  };

  // Mode 1A: Verifikasi Publik Langsung (?no=KODE)
  if (queryNo) {
    return (
      <PublicVerificationView
        rawQueryNo={queryNo}
        onBackToGenerator={() => closeVerifyRoute('umum')}
        onRetrySearch={
          hasStudioAccess && surfaceMode === 'admin'
            ? () => closeVerifyRoute('umum')
            : () => closeVerifyRoute('portal')
        }
        backLabel={hasStudioAccess && surfaceMode === 'admin' ? 'Dashboard Admin' : 'Laman Umum'}
      />
    );
  }

  // Mode 1B: Laman Umum SHINDOKA (default untuk pengunjung umum sebelum Login Admin)
  if (!hasStudioAccess || surfaceMode === 'umum') {
    return (
      <PublicPortalLanding
        initialView={landingInitialView}
        supabaseConfigured={supabaseConfigured}
        isAdminLoggedIn={hasStudioAccess}
        adminLabel={activeAdminLabel}
        onOpenVerifyByNo={openVerifyRoute}
        onEnterAdminDashboard={() => setSurfaceMode('admin')}
      />
    );
  }

  // Mode 2: Dashboard Admin Lengkap (seluruh menu FORKI + 3 menu baru Ijazah SHINDOKA)
  return (
    <>
      {bannerMessage && (
        <div
          className={`fixed bottom-4 right-4 z-50 flex max-w-md items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs font-medium shadow-lg no-print ${
            bannerMessage.type === 'success'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
              : 'border-red-300 bg-red-50 text-red-900'
          }`}
        >
          <span>{bannerMessage.text}</span>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="font-bold opacity-70 hover:opacity-100"
          >
            ×
          </button>
        </div>
      )}

      <ShindokaAdminWorkspace
        supabaseUser={adminUser}
        supabaseRpcAdmin={rpcAdmin}
        tempAdmin={null}
        onOpenSupabaseLoginModal={() => setAdminModalOpen(true)}
        onOpenVerifyRoute={openVerifyRoute}
        onLogout={handleFullAdminLogout}
        ijazahParticipants={participants}
        activePreviewIjazah={activePreviewParticipant}
        onReplaceIjazahParticipants={handleReplaceParticipants}
        onUpdateIjazahParticipant={handleUpdateParticipant}
        onToggleSelectIjazah={handleToggleSelect}
        onToggleSelectFilteredIjazah={handleToggleSelectFiltered}
        onSelectPreviewIjazahId={(id) => setPreviewParticipantId(id)}
        onSyncIjazahSupabase={handleSyncToSupabase}
        onLoadIjazahSupabase={handleLoadFromSupabase}
        syncingIjazahSupabase={syncingSupabase}
        ijazahLayout={layout}
        onChangeIjazahLayout={handleChangeLayout}
        ijazahTemplateSrc={templateSrc}
        onUploadIjazahTemplate={handleUploadTemplateFile}
        onResetIjazahTemplate={handleResetTemplateToDefault}
        verifyBaseUrl={verifyBaseUrl}
        onChangeVerifyBaseUrl={handleChangeVerifyBaseUrl}
      />

      <SupabaseAdminModal
        open={adminModalOpen}
        onClose={() => setAdminModalOpen(false)}
        user={adminUser}
        rpcAdmin={rpcAdmin}
        supabaseConfigured={supabaseConfigured}
      />
    </>
  );
}

export default App;

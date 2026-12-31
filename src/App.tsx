import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import type { ShindokaLayoutConfig, ShindokaParticipant } from './types/shindoka';
import {
  loadShindokaLayout,
  loadTemplateDataUrl,
  loadVerifyBaseUrl,
  mergeWithDefaultLayout,
  saveShindokaLayout,
  saveTemplateDataUrl,
  saveVerifyBaseUrl,
} from './lib/shindokaPreset';
import {
  deleteIjazahParticipantSupabase,
  fetchAllIjazahParticipants,
  loadIjazahLayoutFromCloud,
  loadIjazahTemplateFromCloud,
  resolveSupabaseEnvConfig,
  saveIjazahLayoutToCloud,
  saveIjazahTemplateToCloud,
  signOutSupabaseAdmin,
  subscribeSupabaseAuth,
  updateSingleParticipantSupabase,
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
  const [cloudLayoutNotice, setCloudLayoutNotice] = useState<{
    type: 'idle' | 'saving' | 'saved' | 'local' | 'error';
    text?: string;
  }>({ type: 'idle' });
  const [bannerMessage, setBannerMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const layoutDirtyRef = useRef(false);
  const templateDirtyRef = useRef(false);
  const hasAutoLoadedIjazahRef = useRef(false);

  useEffect(() => {
    const onPopState = () => setQueryNo(readQueryNoParam());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    let active = true;
    void loadTemplateDataUrl().then((saved) => {
      if (active && saved && !templateDirtyRef.current) {
        setTemplateSrc(saved);
      }
    });
    void loadIjazahTemplateFromCloud().then((cloudTpl) => {
      if (active && cloudTpl && !templateDirtyRef.current) {
        setTemplateSrc(cloudTpl);
        void saveTemplateDataUrl(cloudTpl);
      }
    });
    void loadIjazahLayoutFromCloud().then((cloudData) => {
      if (!active || !cloudData || layoutDirtyRef.current) return;
      if (cloudData.layout) {
        const merged = mergeWithDefaultLayout(cloudData.layout);
        setLayout(merged);
        saveShindokaLayout(merged);
      }
      if (cloudData.verifyBaseUrl) {
        setVerifyBaseUrl(cloudData.verifyBaseUrl);
        saveVerifyBaseUrl(cloudData.verifyBaseUrl);
      }
    });
    return () => {
      active = false;
    };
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

  useEffect(() => {
    if (!hasStudioAccess) {
      hasAutoLoadedIjazahRef.current = false;
      return;
    }
    if (!supabaseConfigured || hasAutoLoadedIjazahRef.current) return;
    hasAutoLoadedIjazahRef.current = true;
    setSyncingSupabase(true);
    void fetchAllIjazahParticipants()
      .then((rows) => {
        if (rows.length > 0) {
          setParticipants((prev) => (prev.length > 0 ? prev : rows));
          setPreviewParticipantId((prev) => prev || rows[0].id);
        }
      })
      .catch(() => {
        // Silent auto-load fallback; admin can trigger manual load if DB schema not ready yet
      })
      .finally(() => {
        setSyncingSupabase(false);
      });
  }, [hasStudioAccess, supabaseConfigured]);

  const handleSaveLayoutCloud = useCallback(
    async (nextLayout = layout, nextBaseUrl = verifyBaseUrl) => {
      if (!hasStudioAccess || !supabaseConfigured) {
        setCloudLayoutNotice({
          type: 'local',
          text: 'Tersimpan di browser ini. Login Admin Supabase untuk sinkronisasi ke perangkat lain.',
        });
        return;
      }
      setCloudLayoutNotice({ type: 'saving', text: 'Menyimpan tata letak ijazah ke cloud...' });
      try {
        const res = await saveIjazahLayoutToCloud(nextLayout, nextBaseUrl);
        if (res.saved) {
          setCloudLayoutNotice({
            type: 'saved',
            text: 'Tata letak ijazah & tautan verifikasi tersimpan ke cloud.',
          });
        } else if (res.needsSqlUpdate) {
          setCloudLayoutNotice({
            type: 'local',
            text: 'Tersimpan lokal. Jalankan SKRIP_DATABASE_SUPABASE_SHINDOKA.txt terbaru agar sinkron ke verifikasi publik.',
          });
        } else {
          setCloudLayoutNotice({
            type: 'local',
            text: 'Tersimpan di browser ini.',
          });
        }
      } catch (err) {
        setCloudLayoutNotice({
          type: 'error',
          text: err instanceof Error ? err.message : 'Gagal menyimpan tata letak ke cloud.',
        });
      }
    },
    [hasStudioAccess, layout, supabaseConfigured, verifyBaseUrl]
  );

  useEffect(() => {
    if (!layoutDirtyRef.current || !hasStudioAccess || !supabaseConfigured) return;
    const timer = window.setTimeout(() => {
      void handleSaveLayoutCloud(layout, verifyBaseUrl);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [layout, verifyBaseUrl, hasStudioAccess, supabaseConfigured, handleSaveLayoutCloud]);

  const handleChangeLayout = (next: ShindokaLayoutConfig) => {
    layoutDirtyRef.current = true;
    setLayout(next);
    saveShindokaLayout(next);
  };

  const handleChangeVerifyBaseUrl = (url: string) => {
    layoutDirtyRef.current = true;
    setVerifyBaseUrl(url);
    saveVerifyBaseUrl(url);
  };

  const handleUploadTemplateFile = async (file: File) => {
    templateDirtyRef.current = true;
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Gagal membaca file gambar template.'));
      reader.readAsDataURL(file);
    });
    setTemplateSrc(dataUrl);
    await saveTemplateDataUrl(dataUrl);

    if (hasStudioAccess && supabaseConfigured) {
      try {
        const savedCloud = await saveIjazahTemplateToCloud(dataUrl);
        setBannerMessage({
          type: 'success',
          text: savedCloud
            ? 'Template ijazah diperbarui & disinkronkan ke verifikasi publik.'
            : 'Template ijazah tersimpan di browser ini.',
        });
      } catch (err) {
        setBannerMessage({
          type: 'error',
          text:
            err instanceof Error
              ? `Template tersimpan lokal, namun gagal ke cloud: ${err.message}`
              : 'Template tersimpan lokal, gagal sinkron cloud.',
        });
      }
    }
  };

  const handleResetTemplateToDefault = async () => {
    templateDirtyRef.current = true;
    setTemplateSrc(null);
    await saveTemplateDataUrl(null);
    if (hasStudioAccess && supabaseConfigured) {
      await saveIjazahTemplateToCloud(null).catch(() => undefined);
    }
  };

  const handleReplaceParticipants = (rows: ShindokaParticipant[], sourceInfo: string) => {
    setParticipants(rows);
    if (rows.length > 0) {
      setPreviewParticipantId(rows[0].id);
    }
    setBannerMessage({ type: 'success', text: sourceInfo });
  };

  const handleAddParticipant = async (created: ShindokaParticipant) => {
    setParticipants((prev) => [created, ...prev.filter((p) => p.qrKey !== created.qrKey)]);
    setPreviewParticipantId(created.id);
    if (hasStudioAccess && supabaseConfigured) {
      try {
        await updateSingleParticipantSupabase(created);
        setBannerMessage({
          type: 'success',
          text: `Peserta "${created.nama}" ditambahkan dan disinkronkan ke Supabase.`,
        });
        return;
      } catch (err) {
        setBannerMessage({
          type: 'error',
          text:
            err instanceof Error
              ? `Peserta ditambahkan secara lokal, gagal sinkron ke Supabase: ${err.message}`
              : 'Peserta ditambahkan secara lokal.',
        });
        return;
      }
    }
    setBannerMessage({
      type: 'success',
      text: `Peserta "${created.nama}" ditambahkan ke daftar lokal.`,
    });
  };

  const handleUpdateParticipant = async (id: string, patch: Partial<ShindokaParticipant>) => {
    let updatedRow: ShindokaParticipant | null = null;
    setParticipants((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        updatedRow = { ...p, ...patch };
        return updatedRow;
      })
    );
    if (updatedRow && hasStudioAccess && supabaseConfigured) {
      await updateSingleParticipantSupabase(updatedRow).catch(() => undefined);
    }
  };

  const handleDeleteParticipant = async (target: ShindokaParticipant) => {
    if (hasStudioAccess && supabaseConfigured) {
      await deleteIjazahParticipantSupabase(target.qrKey).catch((err) => {
        setBannerMessage({
          type: 'error',
          text: err instanceof Error ? err.message : 'Gagal menghapus data dari Supabase.',
        });
        throw err;
      });
    }
    setParticipants((prev) => prev.filter((p) => p.id !== target.id));
    setBannerMessage({
      type: 'success',
      text: `Data peserta "${target.nama}" dihapus.`,
    });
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
        onAddIjazahParticipant={handleAddParticipant}
        onUpdateIjazahParticipant={handleUpdateParticipant}
        onDeleteIjazahParticipant={handleDeleteParticipant}
        onToggleSelectIjazah={handleToggleSelect}
        onToggleSelectFilteredIjazah={handleToggleSelectFiltered}
        onSelectPreviewIjazahId={(id) => setPreviewParticipantId(id)}
        onSyncIjazahSupabase={handleSyncToSupabase}
        onLoadIjazahSupabase={handleLoadFromSupabase}
        syncingIjazahSupabase={syncingSupabase}
        ijazahLayout={layout}
        onChangeIjazahLayout={handleChangeLayout}
        onSaveIjazahLayoutCloud={() => handleSaveLayoutCloud(layout, verifyBaseUrl)}
        ijazahLayoutCloudNotice={cloudLayoutNotice}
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

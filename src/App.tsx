import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import type { ShindokaLayoutConfig, ShindokaParticipant } from './types/shindoka';
import {
  loadEventFolders,
  loadShindokaLayout,
  loadTemplateDataUrl,
  loadVerifyBaseUrl,
  mergeWithDefaultLayout,
  saveEventFolders,
  saveShindokaLayout,
  saveTemplateDataUrl,
  saveVerifyBaseUrl,
} from './lib/shindokaPreset';
import {
  ALL_EVENT_FOLDERS_ID,
  UNGROUPED_EVENT_FOLDER_ID,
  getParticipantEventFolder,
  mergeEventFolderNames,
  normalizeEventFolderName,
  renameEventFolderInParticipants,
  withParticipantEventFolder,
} from './lib/shindokaEventFolders';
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
  ADMIN_IDLE_TIMEOUT_MS,
  isRpcSessionRestoring,
  subscribeRpcSessionRestoring,
  subscribeSupabaseAdmin,
  supabaseAdminLogout,
  touchSupabaseSessionActivity,
  verifySupabaseAdminSession,
  type SupabaseAdminSessionUser,
} from './lib/supabaseClient';
import { signOutTempAdmin } from './lib/shindokaTempAuth';
import { formatTingkatSabuk, normalizeQrKey } from './lib/shindokaNormalizer';
import { PublicPortalLanding } from './components/shindoka/PublicPortalLanding';
import { PublicVerificationView } from './components/shindoka/PublicVerificationView';
import {
  ShindokaAdminWorkspace,
  clearSavedAdminTab,
} from './components/shindoka/ShindokaAdminWorkspace';
import { SupabaseAdminModal } from './components/shindoka/SupabaseAdminModal';

const RPC_SESSION_VERIFY_INTERVAL_MS = 5 * 60 * 1000; // verifikasi sesi RPC tiap 5 menit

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
  const [landingInitialView, setLandingInitialView] = useState<'umum' | 'portal' | 'admin_login'>('umum');

  const [participants, setParticipants] = useState<ShindokaParticipant[]>([]);
  const [eventFolders, setEventFolders] = useState<string[]>(() => loadEventFolders());
  const [activeEventFolder, setActiveEventFolder] = useState<string>(ALL_EVENT_FOLDERS_ID);
  const [previewParticipantId, setPreviewParticipantId] = useState<string>('');
  const [layout, setLayout] = useState<ShindokaLayoutConfig>(() => loadShindokaLayout());
  const [templateSrc, setTemplateSrc] = useState<string | null>(null);
  const [verifyBaseUrl, setVerifyBaseUrl] = useState<string>(() => loadVerifyBaseUrl());

  const [supabaseConfigured, setSupabaseConfigured] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [rpcRestoring, setRpcRestoring] = useState<boolean>(() => isRpcSessionRestoring());
  const [adminUser, setAdminUser] = useState<User | null>(null);
  const [rpcAdmin, setRpcAdmin] = useState<SupabaseAdminSessionUser | null>(null);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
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
  const hadStudioAccessRef = useRef(false);
  const manualLogoutRef = useRef(false);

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
      setAuthReady(true);
      if (user) {
        manualLogoutRef.current = false;
        setSessionNotice(null);
        setSurfaceMode('admin');
      }
    })
      .then((fn) => {
        unsubSupabase = fn;
      })
      .catch(() => {
        setAuthReady(true);
      });

    const unsubRpc = subscribeSupabaseAdmin((admin) => {
      setRpcAdmin(admin);
      if (admin) {
        manualLogoutRef.current = false;
        setSessionNotice(null);
        setSurfaceMode('admin');
      }
    });

    const unsubRestoring = subscribeRpcSessionRestoring((restoring) => {
      setRpcRestoring(restoring);
    });

    return () => {
      unsubSupabase?.();
      unsubRpc();
      unsubRestoring();
    };
  }, []);

  const hasStudioAccess = Boolean(adminUser || rpcAdmin);
  const activeAdminLabel =
    rpcAdmin?.displayName || rpcAdmin?.email || adminUser?.email || null;

  useEffect(() => {
    if (rpcRestoring) return;
    if (hasStudioAccess) {
      hadStudioAccessRef.current = true;
      return;
    }
    setSurfaceMode('umum');
    setAdminModalOpen(false);
    if (hadStudioAccessRef.current) {
      hadStudioAccessRef.current = false;
      clearSavedAdminTab();
      if (!manualLogoutRef.current) {
        setSessionNotice('Sesi admin Anda telah berakhir. Silakan login kembali.');
        setLandingInitialView('admin_login');
      }
      manualLogoutRef.current = false;
    }
  }, [hasStudioAccess, rpcRestoring]);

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
          setEventFolders((prev) => {
            const next = mergeEventFolderNames(prev, rows);
            saveEventFolders(next);
            return next;
          });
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

  const persistEventFolders = useCallback((next: string[]) => {
    setEventFolders(next);
    saveEventFolders(next);
  }, []);

  const handleReplaceParticipants = (
    rows: ShindokaParticipant[],
    sourceInfo: string,
    options?: { targetFolder?: string; append?: boolean }
  ) => {
    const cleanTargetFolder = normalizeEventFolderName(options?.targetFolder);
    const taggedRows =
      options?.targetFolder !== undefined
        ? rows.map((row) => withParticipantEventFolder(row, cleanTargetFolder))
        : rows;

    let mergedRows = taggedRows;
    if (options?.append) {
      const byKey = new Map<string, ShindokaParticipant>();
      participants.forEach((p) => byKey.set(p.qrKey || p.id, p));
      taggedRows.forEach((p) => byKey.set(p.qrKey || p.id, p));
      mergedRows = Array.from(byKey.values());
    }

    setParticipants(mergedRows);
    const nextFolders = mergeEventFolderNames(eventFolders, mergedRows);
    persistEventFolders(nextFolders);

    if (taggedRows.length > 0) {
      setPreviewParticipantId(taggedRows[0].id);
    }
    setBannerMessage({
      type: 'success',
      text: cleanTargetFolder
        ? `${sourceInfo} → Folder "${cleanTargetFolder}".`
        : sourceInfo,
    });
  };

  const handleAddParticipant = async (created: ShindokaParticipant) => {
    const normalizedFolder = getParticipantEventFolder(created);
    const finalRow = withParticipantEventFolder(created, normalizedFolder);

    setParticipants((prev) => [finalRow, ...prev.filter((p) => p.qrKey !== finalRow.qrKey)]);
    if (normalizedFolder) {
      persistEventFolders(mergeEventFolderNames([...eventFolders, normalizedFolder], [finalRow]));
    }
    setPreviewParticipantId(finalRow.id);
    if (hasStudioAccess && supabaseConfigured) {
      try {
        await updateSingleParticipantSupabase(finalRow);
        setBannerMessage({
          type: 'success',
          text: `Peserta "${finalRow.nama}" ditambahkan dan disinkronkan ke Supabase.`,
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
      text: `Peserta "${finalRow.nama}" ditambahkan ke daftar lokal.`,
    });
  };

  const handleUpdateParticipant = async (id: string, patch: Partial<ShindokaParticipant>) => {
    let updatedRow: ShindokaParticipant | null = null;
    setParticipants((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        const merged = { ...p, ...patch };
        updatedRow =
          'eventFolder' in patch
            ? withParticipantEventFolder(merged, patch.eventFolder || '')
            : merged;
        return updatedRow;
      })
    );
    if (updatedRow) {
      const nextFolder = getParticipantEventFolder(updatedRow);
      if (nextFolder) {
        persistEventFolders(mergeEventFolderNames([...eventFolders, nextFolder], [updatedRow]));
      }
      if (hasStudioAccess && supabaseConfigured) {
        await updateSingleParticipantSupabase(updatedRow).catch(() => undefined);
      }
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

  const handleDeleteParticipantsBulk = async (targets: ShindokaParticipant[]) => {
    if (targets.length === 0) return;
    setSyncingSupabase(true);
    try {
      if (hasStudioAccess && supabaseConfigured) {
        const CONCURRENCY = 5;
        for (let i = 0; i < targets.length; i += CONCURRENCY) {
          const chunk = targets.slice(i, i + CONCURRENCY);
          await Promise.all(chunk.map((row) => deleteIjazahParticipantSupabase(row.qrKey)));
        }
      }
      const idSet = new Set(targets.map((t) => t.id));
      setParticipants((prev) => prev.filter((p) => !idSet.has(p.id)));
      setBannerMessage({
        type: 'success',
        text: `${targets.length} data peserta ijazah berhasil dihapus.`,
      });
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text:
          err instanceof Error
            ? `Gagal menghapus sebagian data dari Supabase: ${err.message}`
            : 'Gagal menghapus data terpilih dari Supabase.',
      });
      throw err;
    } finally {
      setSyncingSupabase(false);
    }
  };

  const handleCreateEventFolder = (rawName: string): { ok: boolean; error?: string } => {
    const clean = normalizeEventFolderName(rawName);
    if (!clean) return { ok: false, error: 'Nama folder event wajib diisi.' };
    const existing = mergeEventFolderNames(eventFolders, participants);
    if (existing.some((name) => name.toLowerCase() === clean.toLowerCase())) {
      return { ok: false, error: `Folder "${clean}" sudah ada.` };
    }
    persistEventFolders(mergeEventFolderNames([...existing, clean], []));
    setActiveEventFolder(clean);
    setBannerMessage({ type: 'success', text: `Folder event "${clean}" berhasil dibuat.` });
    return { ok: true };
  };

  const handleRenameEventFolder = async (
    oldName: string,
    rawNewName: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const cleanOld = normalizeEventFolderName(oldName);
    const cleanNew = normalizeEventFolderName(rawNewName);
    if (!cleanNew) return { ok: false, error: 'Nama folder baru wajib diisi.' };

    const existing = mergeEventFolderNames(eventFolders, participants);
    if (
      cleanOld.toLowerCase() !== cleanNew.toLowerCase() &&
      existing.some((name) => name.toLowerCase() === cleanNew.toLowerCase())
    ) {
      return { ok: false, error: `Folder "${cleanNew}" sudah digunakan.` };
    }

    const { nextParticipants, changedParticipants } = renameEventFolderInParticipants(
      participants,
      cleanOld,
      cleanNew
    );

    const nextFolderList = mergeEventFolderNames(
      existing.map((name) => (name.toLowerCase() === cleanOld.toLowerCase() ? cleanNew : name)),
      nextParticipants
    );

    setParticipants(nextParticipants);
    persistEventFolders(nextFolderList);
    if (activeEventFolder.toLowerCase() === cleanOld.toLowerCase()) {
      setActiveEventFolder(cleanNew);
    }

    if (changedParticipants.length > 0 && hasStudioAccess && supabaseConfigured) {
      setSyncingSupabase(true);
      try {
        await upsertIjazahParticipants(changedParticipants);
        setBannerMessage({
          type: 'success',
          text: `Folder "${cleanOld}" diubah menjadi "${cleanNew}" (${changedParticipants.length} peserta disinkronkan).`,
        });
      } catch (err) {
        setBannerMessage({
          type: 'error',
          text:
            err instanceof Error
              ? `Folder diubah lokal, namun gagal sinkron ke Supabase: ${err.message}`
              : 'Folder diubah lokal, gagal sinkron ke Supabase.',
        });
      } finally {
        setSyncingSupabase(false);
      }
      return { ok: true };
    }

    setBannerMessage({
      type: 'success',
      text: `Folder "${cleanOld}" diubah menjadi "${cleanNew}".`,
    });
    return { ok: true };
  };

  const handleDeleteEventFolder = async (
    folderName: string,
    mode: 'unassign' | 'delete-participants'
  ) => {
    const cleanTarget = normalizeEventFolderName(folderName);
    const targetLower = cleanTarget.toLowerCase();
    const affected = participants.filter(
      (p) => getParticipantEventFolder(p).toLowerCase() === targetLower
    );
    const nextFolderList = eventFolders.filter((name) => name.toLowerCase() !== targetLower);

    if (mode === 'delete-participants') {
      setSyncingSupabase(true);
      try {
        if (affected.length > 0 && hasStudioAccess && supabaseConfigured) {
          for (const row of affected) {
            await deleteIjazahParticipantSupabase(row.qrKey);
          }
        }
        setParticipants((prev) =>
          prev.filter((p) => getParticipantEventFolder(p).toLowerCase() !== targetLower)
        );
        persistEventFolders(nextFolderList);
        if (activeEventFolder.toLowerCase() === targetLower) {
          setActiveEventFolder(ALL_EVENT_FOLDERS_ID);
        }
        setBannerMessage({
          type: 'success',
          text: `Folder "${cleanTarget}" dan ${affected.length} peserta di dalamnya berhasil dihapus.`,
        });
      } catch (err) {
        setBannerMessage({
          type: 'error',
          text:
            err instanceof Error
              ? `Gagal menghapus isi folder dari Supabase: ${err.message}`
              : 'Gagal menghapus isi folder dari Supabase.',
        });
      } finally {
        setSyncingSupabase(false);
      }
      return;
    }

    const { nextParticipants, changedParticipants } = renameEventFolderInParticipants(
      participants,
      cleanTarget,
      ''
    );
    setParticipants(nextParticipants);
    persistEventFolders(nextFolderList);
    if (activeEventFolder.toLowerCase() === targetLower) {
      setActiveEventFolder(
        changedParticipants.length > 0 ? UNGROUPED_EVENT_FOLDER_ID : ALL_EVENT_FOLDERS_ID
      );
    }

    if (changedParticipants.length > 0 && hasStudioAccess && supabaseConfigured) {
      setSyncingSupabase(true);
      try {
        await upsertIjazahParticipants(changedParticipants);
        setBannerMessage({
          type: 'success',
          text: `Folder "${cleanTarget}" dihapus. ${changedParticipants.length} peserta dipindahkan ke Tanpa Folder.`,
        });
      } catch (err) {
        setBannerMessage({
          type: 'error',
          text:
            err instanceof Error
              ? `Folder dihapus lokal, gagal sinkron peserta ke Supabase: ${err.message}`
              : 'Folder dihapus lokal, gagal sinkron ke Supabase.',
        });
      } finally {
        setSyncingSupabase(false);
      }
      return;
    }

    setBannerMessage({
      type: 'success',
      text:
        changedParticipants.length > 0
          ? `Folder "${cleanTarget}" dihapus. ${changedParticipants.length} peserta dipindahkan ke Tanpa Folder.`
          : `Folder "${cleanTarget}" dihapus.`,
    });
  };

  const handleMoveParticipantsToFolder = async (ids: string[], rawFolderName: string) => {
    const idSet = new Set(ids);
    const cleanFolder = normalizeEventFolderName(rawFolderName);
    const changed: ShindokaParticipant[] = [];
    const nextParticipants = participants.map((p) => {
      if (!idSet.has(p.id)) return p;
      const updated = withParticipantEventFolder(p, cleanFolder);
      changed.push(updated);
      return updated;
    });
    if (changed.length === 0) return;

    setParticipants(nextParticipants);
    if (cleanFolder) {
      persistEventFolders(mergeEventFolderNames([...eventFolders, cleanFolder], nextParticipants));
    }

    if (hasStudioAccess && supabaseConfigured) {
      setSyncingSupabase(true);
      try {
        await upsertIjazahParticipants(changed);
      } catch (err) {
        setBannerMessage({
          type: 'error',
          text:
            err instanceof Error
              ? `Dipindahkan lokal, gagal sinkron ke Supabase: ${err.message}`
              : 'Dipindahkan lokal, gagal sinkron ke Supabase.',
        });
        setSyncingSupabase(false);
        return;
      } finally {
        setSyncingSupabase(false);
      }
    }

    setBannerMessage({
      type: 'success',
      text: cleanFolder
        ? `${changed.length} peserta dipindahkan ke folder "${cleanFolder}".`
        : `${changed.length} peserta dikeluarkan ke Tanpa Folder.`,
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
      persistEventFolders(mergeEventFolderNames(eventFolders, rows));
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

  const handleFullAdminLogout = useCallback(
    (reasonNotice?: string, targetView: 'umum' | 'admin_login' = 'umum') => {
      manualLogoutRef.current = true;
      clearSavedAdminTab();
      signOutTempAdmin();
      setSessionNotice(reasonNotice ?? null);
      setLandingInitialView(targetView);
      setAdminModalOpen(false);
      setSurfaceMode('umum');
      void Promise.allSettled([supabaseAdminLogout(), signOutSupabaseAdmin()]);
    },
    []
  );

  // Auto-logout saat tidak ada aktivitas selama 30 menit agar dashboard tidak dibiarkan terbuka.
  useEffect(() => {
    if (!hasStudioAccess) return;
    let timerId: number | null = null;

    const scheduleLogout = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      timerId = window.setTimeout(() => {
        handleFullAdminLogout(
          'Sesi admin ditutup otomatis karena tidak ada aktivitas selama 30 menit. Silakan masuk kembali.',
          'admin_login'
        );
      }, ADMIN_IDLE_TIMEOUT_MS);
    };

    const activityEvents: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'touchstart',
      'scroll',
    ];
    const onActivity = () => {
      touchSupabaseSessionActivity();
      scheduleLogout();
    };

    scheduleLogout();
    for (const evt of activityEvents) {
      window.addEventListener(evt, onActivity, { passive: true });
    }
    return () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      for (const evt of activityEvents) {
        window.removeEventListener(evt, onActivity);
      }
    };
  }, [hasStudioAccess, handleFullAdminLogout]);

  // Verifikasi ulang token sesi RPC ke server Supabase secara berkala & saat tab kembali aktif.
  useEffect(() => {
    if (!rpcAdmin) return;
    const runCheck = () => {
      void verifySupabaseAdminSession();
    };
    const intervalId = window.setInterval(runCheck, RPC_SESSION_VERIFY_INTERVAL_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        runCheck();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [rpcAdmin]);

  // Mode 1A: Verifikasi Publik Langsung (?no=KODE)
  if (queryNo) {
    return (
      <PublicVerificationView
        rawQueryNo={queryNo}
        onBackToGenerator={() => closeVerifyRoute('umum')}
        onRetrySearch={
          authReady && hasStudioAccess && surfaceMode === 'admin'
            ? () => closeVerifyRoute('umum')
            : () => closeVerifyRoute('portal')
        }
        backLabel={
          authReady && hasStudioAccess && surfaceMode === 'admin'
            ? 'Dashboard Admin'
            : 'Laman Umum'
        }
      />
    );
  }

  // Tunggu verifikasi token sesi dari server sebelum membuka admin atau menampilkan halaman login.
  if (rpcRestoring || (!authReady && !queryNo)) {
    return (
      <div className="flex min-h-dvh w-full items-center justify-center bg-white px-6 text-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-neutral-200 border-t-neutral-900" />
          <p className="text-xs font-medium text-neutral-500">Memverifikasi sesi...</p>
        </div>
      </div>
    );
  }

  // Mode 1B: Laman Umum SHINDOKA (default untuk pengunjung umum sebelum Login Admin terverifikasi)
  if (!authReady || !hasStudioAccess || surfaceMode === 'umum') {
    return (
      <PublicPortalLanding
        initialView={landingInitialView}
        supabaseConfigured={supabaseConfigured}
        isAdminLoggedIn={authReady && hasStudioAccess}
        adminLabel={activeAdminLabel}
        sessionNotice={sessionNotice}
        onDismissSessionNotice={() => setSessionNotice(null)}
        onOpenVerifyByNo={openVerifyRoute}
        onEnterAdminDashboard={() => {
          if (hasStudioAccess) {
            setSurfaceMode('admin');
          }
        }}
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
        onLogout={() => handleFullAdminLogout()}
        ijazahParticipants={participants}
        ijazahEventFolders={eventFolders}
        activeIjazahEventFolder={activeEventFolder}
        onChangeActiveIjazahEventFolder={setActiveEventFolder}
        onCreateIjazahEventFolder={handleCreateEventFolder}
        onRenameIjazahEventFolder={handleRenameEventFolder}
        onDeleteIjazahEventFolder={handleDeleteEventFolder}
        onMoveIjazahParticipantsToFolder={handleMoveParticipantsToFolder}
        activePreviewIjazah={activePreviewParticipant}
        onReplaceIjazahParticipants={handleReplaceParticipants}
        onAddIjazahParticipant={handleAddParticipant}
        onUpdateIjazahParticipant={handleUpdateParticipant}
        onDeleteIjazahParticipant={handleDeleteParticipant}
        onDeleteIjazahParticipantsBulk={handleDeleteParticipantsBulk}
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

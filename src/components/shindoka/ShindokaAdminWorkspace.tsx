import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import {
  Archive,
  Award,
  CheckCircle2,
  CloudUpload,
  CreditCard,
  FileSpreadsheet,
  Globe,
  IdCard,
  KeyRound,
  Layers,
  LogOut,
  Menu,
  Palette,
  Pin,
  PinOff,
  Printer,
  QrCode,
  RefreshCw,
  ScanLine,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  AppTab,
  CertificateConfig,
  ConfirmDialogState,
  CsvOfficerInput,
  CsvParticipantInput,
  EventDoc,
  MemberCardTemplates,
  MemberDoc,
  OfficerDoc,
  Participant,
  PrintPayload,
  PrintQueueItem,
  TemplateAssetId,
} from '../../types';
import type { ShindokaLayoutConfig, ShindokaParticipant } from '../../types/shindoka';
import type { TempAdminUser } from '../../lib/shindokaTempAuth';
import { auth, isSupabaseMode } from '../../lib/firebase';
import {
  checkSupabaseDatabaseReady,
  type SupabaseSchemaStatus,
} from '../../lib/shindokaSupabase';
import {
  deleteOfficerAccount,
  deleteParticipantDoc,
  deleteTemplateAsset,
  exportParticipantsCsv,
  fetchAllParticipants,
  fetchDownloadedCount,
  fetchParticipantsPage,
  getAppConfig,
  getEventDoc,
  importOfficersBatch,
  importParticipantsBatch,
  listOfficers,
  loadCertificateSettings,
  loadTemplateAsset,
  lookupParticipantByBarcode,
  markParticipantPrinted,
  recountEventTotals,
  removePrintQueueTicket,
  resetParticipantPrintStatus,
  saveAppConfig,
  saveCertificateSettings,
  saveTemplateAsset,
  searchParticipantsByName,
  searchParticipantsSmart,
  seedDemoParticipants,
  subscribeEvent,
  subscribePrintQueueWaiting,
  toggleOfficerActive,
  updateEventTitle,
  upsertOfficer,
  upsertParticipantDoc,
} from '../../lib/firestoreService';
import {
  DEFAULT_CERT_CONFIG,
  downloadAllCertificatesPdf,
  resolveCertificateOrientation,
} from '../../lib/certificateRenderer';
import {
  extractPersistableCertificateSettings,
  serializeCertificateSettings,
} from '../../lib/certificateLayout';
import { buildCertificatesXlsxBytes, triggerXlsxDownload } from '../../lib/xlsxExporter';
import { ForkiMembersPanel } from '../ForkiMembersPanel';
import { ForkiCardEditor } from '../ForkiCardEditor';
import { PrintQueuePanel } from '../PrintQueuePanel';
import { ScanPrintDesk } from '../ScanPrintDesk';
import { ParticipantTable, type ParticipantFilter } from '../ParticipantTable';
import { TemplateEditor } from '../TemplateEditor';
import { TeamAndImportPanel } from '../TeamAndImportPanel';
import { FirebaseDatabasePanel } from '../FirebaseDatabasePanel';
import { AdminAccountsPanel } from '../AdminAccountsPanel';
import { ConfirmModal } from '../ConfirmModal';
import { BarcodeCardModal, PrintableCardsSheet } from '../BarcodeCardModal';
import { ShindokaLogo } from './ShindokaLogo';
import { ParticipantDataTable } from './ParticipantDataTable';
import { VisualLayoutEditor } from './VisualLayoutEditor';
import { GenerateDriveBatchPanel } from './GenerateDriveBatchPanel';

export type ShindokaUnifiedTab =
  | AppTab
  | 'ijazah-data'
  | 'ijazah-editor'
  | 'ijazah-drive';

interface ShindokaAdminWorkspaceProps {
  supabaseUser: SupabaseUser | null;
  tempAdmin: TempAdminUser | null;
  onOpenPublicLanding: () => void;
  onOpenSupabaseLoginModal: () => void;
  onOpenVerifyRoute: (qrKey: string) => void;
  onLogout: () => void;
  // State untuk 3 menu baru Ijazah SHINDOKA
  ijazahParticipants: ShindokaParticipant[];
  activePreviewIjazah: ShindokaParticipant;
  onReplaceIjazahParticipants: (rows: ShindokaParticipant[], info: string) => void;
  onUpdateIjazahParticipant: (id: string, patch: Partial<ShindokaParticipant>) => void;
  onToggleSelectIjazah: (id: string) => void;
  onToggleSelectFilteredIjazah: (ids: string[], selectAll: boolean) => void;
  onSelectPreviewIjazahId: (id: string) => void;
  onSyncIjazahSupabase: (rows: ShindokaParticipant[]) => Promise<void>;
  onLoadIjazahSupabase: () => Promise<void>;
  syncingIjazahSupabase: boolean;
  ijazahLayout: ShindokaLayoutConfig;
  onChangeIjazahLayout: (next: ShindokaLayoutConfig) => void;
  ijazahTemplateSrc: string | null;
  onUploadIjazahTemplate: (file: File) => Promise<void>;
  onResetIjazahTemplate: () => Promise<void>;
  verifyBaseUrl: string;
  onChangeVerifyBaseUrl: (url: string) => void;
}

const DEFAULT_EVENT_SLUG = 'acara-utama';

export const ShindokaAdminWorkspace: React.FC<ShindokaAdminWorkspaceProps> = ({
  supabaseUser,
  tempAdmin,
  onOpenPublicLanding,
  onOpenSupabaseLoginModal,
  onOpenVerifyRoute,
  onLogout,
  ijazahParticipants,
  activePreviewIjazah,
  onReplaceIjazahParticipants,
  onUpdateIjazahParticipant,
  onToggleSelectIjazah,
  onToggleSelectFilteredIjazah,
  onSelectPreviewIjazahId,
  onSyncIjazahSupabase,
  onLoadIjazahSupabase,
  syncingIjazahSupabase,
  ijazahLayout,
  onChangeIjazahLayout,
  ijazahTemplateSrc,
  onUploadIjazahTemplate,
  onResetIjazahTemplate,
  verifyBaseUrl,
  onChangeVerifyBaseUrl,
}) => {
  const [activeTab, setActiveTab] = useState<ShindokaUnifiedTab>('ijazah-data');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarPinned, setSidebarPinned] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [schemaStatus, setSchemaStatus] = useState<SupabaseSchemaStatus | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // State layanan anggota & sertifikat FORKI -> SHINDOKA
  const [eventId] = useState(DEFAULT_EVENT_SLUG);
  const [defaultEventId, setDefaultEventId] = useState(DEFAULT_EVENT_SLUG);
  const [portalQrCode, setPortalQrCode] = useState('');
  const [portalQrLabel, setPortalQrLabel] = useState('Scan Barcode Anggota SHINDOKA');
  const [showPortalButton, setShowPortalButton] = useState(true);
  const [showDownloadBarcode, setShowDownloadBarcode] = useState(true);

  const [eventDoc, setEventDoc] = useState<EventDoc>({
    eventId: DEFAULT_EVENT_SLUG,
    title: 'SHINDOKA INDONESIA',
    ownerId: 'admin',
    totalParticipants: 0,
    printedCount: 0,
    downloadedCount: 0,
    printQueueCount: 0,
    createdAt: null,
    updatedAt: null,
  });

  const [certConfig, setCertConfig] = useState<CertificateConfig>(DEFAULT_CERT_CONFIG);
  const [savedCertSnapshot, setSavedCertSnapshot] = useState<string>(() =>
    serializeCertificateSettings(DEFAULT_CERT_CONFIG)
  );
  const hasUnsavedCertChanges = useMemo(
    () => serializeCertificateSettings(certConfig) !== savedCertSnapshot,
    [certConfig, savedCertSnapshot]
  );
  const [memberCardTemplates, setMemberCardTemplates] = useState<MemberCardTemplates>({
    frontDataUrl: null,
    backDataUrl: null,
  });

  const [queueItems, setQueueItems] = useState<PrintQueueItem[]>([]);
  const [downloadedCount, setDownloadedCount] = useState(0);

  // Participant table states
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [filter, setFilter] = useState<ParticipantFilter>('all');
  const [pageNumber, setPageNumber] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [hasMore, setHasMore] = useState(false);
  const [totalParticipantsCount, setTotalParticipantsCount] = useState<number | null>(null);
  const [isLoadingParticipants, setIsLoadingParticipants] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeScanParticipant, setActiveScanParticipant] = useState<Participant | null>(null);
  const [scanHistory, setScanHistory] = useState<
    Array<{ participant: Participant; time: string; action: string }>
  >([]);

  const [officers, setOfficers] = useState<OfficerDoc[]>([]);
  const [isLoadingOfficers, setIsLoadingOfficers] = useState(false);
  const [isExportingCerts, setIsExportingCerts] = useState(false);
  const [isDownloadingBatchPdf, setIsDownloadingBatchPdf] = useState(false);
  const [batchPdfProgress, setBatchPdfProgress] = useState<{ done: number; total: number } | null>(
    null
  );

  // Modals & Print Surface
  const [barcodeModalParticipants, setBarcodeModalParticipants] = useState<Participant[] | null>(
    null
  );
  const [printPayload, setPrintPayload] = useState<PrintPayload | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmDialogState>({
    isOpen: false,
    title: '',
    description: '',
    confirmLabel: 'Konfirmasi',
    onConfirm: () => undefined,
  });

  const hoverCloseTimerRef = useRef<number | null>(null);
  const isAdmin = true;

  const activeEmail =
    supabaseUser?.email ||
    auth?.currentUser?.email ||
    (tempAdmin ? `${tempAdmin.username}@shindoka.local` : 'admin@shindoka.id');

  const currentMemberDoc: MemberDoc = useMemo(
    () => ({
      uid: supabaseUser?.id || auth?.currentUser?.uid || tempAdmin?.username || 'admin',
      officerId: 'ADMIN01',
      displayName: supabaseUser?.email || tempAdmin?.username || 'Admin SHINDOKA',
      email: activeEmail,
      role: 'admin',
      active: true,
      createdAt: null,
      updatedAt: null,
    }),
    [supabaseUser, tempAdmin, activeEmail]
  );

  const fallbackFirebaseUser = useMemo(
    () =>
      (auth?.currentUser || {
        uid: currentMemberDoc.uid,
        email: activeEmail,
        displayName: currentMemberDoc.displayName,
        providerData: [],
      }) as unknown as FirebaseUser,
    [currentMemberDoc, activeEmail]
  );

  const readLocalAsset = useCallback(
    (assetId: TemplateAssetId): string | null => {
      try {
        const val = window.localStorage.getItem(`shindoka_template_asset_v1:${eventId}:${assetId}`);
        return val && val.startsWith('data:image/') ? val : null;
      } catch {
        return null;
      }
    },
    [eventId]
  );

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [schema, ev, cfg, settings, bg, bgBack, logo, sig1, sig2, cardFront, cardBack, dlCount] =
        await Promise.all([
          isSupabaseMode() ? checkSupabaseDatabaseReady().catch(() => null) : Promise.resolve(null),
          getEventDoc(eventId).catch(() => null),
          getAppConfig().catch(() => null),
          loadCertificateSettings(eventId).catch(() => null),
          loadTemplateAsset(eventId, 'templateBg').catch(() => null),
          loadTemplateAsset(eventId, 'templateBgBack').catch(() => null),
          loadTemplateAsset(eventId, 'logo').catch(() => null),
          loadTemplateAsset(eventId, 'signature1').catch(() => null),
          loadTemplateAsset(eventId, 'signature2').catch(() => null),
          loadTemplateAsset(eventId, 'memberCardFront').catch(() => null),
          loadTemplateAsset(eventId, 'memberCardBack').catch(() => null),
          fetchDownloadedCount(eventId).catch(() => 0),
        ]);

      if (schema) setSchemaStatus(schema);

      if (ev) setEventDoc(ev);
      if (cfg) {
        setDefaultEventId(cfg.defaultEventId || DEFAULT_EVENT_SLUG);
        setPortalQrCode(cfg.portalQrCode || '');
        setPortalQrLabel(cfg.portalQrLabel || 'Scan Barcode Anggota SHINDOKA');
        setShowPortalButton(cfg.showPortalButton ?? true);
        setShowDownloadBarcode(cfg.showDownloadBarcode ?? true);
      }
      let localSettings: Partial<CertificateConfig> | null = null;
      try {
        const raw = window.localStorage.getItem(`shindoka_cert_settings_v1:${eventId}`);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<CertificateConfig>;
          if (parsed && typeof parsed === 'object') {
            localSettings = parsed;
          }
        }
      } catch {
        localSettings = null;
      }

      const resolvedBg = bg ?? readLocalAsset('templateBg');
      const resolvedBgBack = bgBack ?? readLocalAsset('templateBgBack');
      const resolvedLogo = logo ?? readLocalAsset('logo');
      const resolvedSig1 = sig1 ?? readLocalAsset('signature1');
      const resolvedSig2 = sig2 ?? readLocalAsset('signature2');
      const resolvedCardFront = cardFront ?? readLocalAsset('memberCardFront');
      const resolvedCardBack = cardBack ?? readLocalAsset('memberCardBack');

      const mergedConfig: CertificateConfig = {
        ...DEFAULT_CERT_CONFIG,
        ...(settings || localSettings || {}),
        customBgDataUrl: resolvedBg,
        customBgBackDataUrl: resolvedBgBack,
        logoDataUrl: resolvedLogo,
        signature1DataUrl: resolvedSig1,
        signature2DataUrl: resolvedSig2,
        hasCustomBg: Boolean(resolvedBg || settings?.hasCustomBg || localSettings?.hasCustomBg),
      };
      setCertConfig(mergedConfig);
      setSavedCertSnapshot(serializeCertificateSettings(mergedConfig));
      setMemberCardTemplates({
        frontDataUrl: resolvedCardFront,
        backDataUrl: resolvedCardBack,
      });
      setDownloadedCount(dlCount);
    } catch {
      // ignore offline preview errors gracefully
    }
  }, [eventId, readLocalAsset]);

  const handleSaveCertificateSettings = useCallback(
    async (label: 'sertifikat' | 'kartu anggota') => {
      try {
        const plain = extractPersistableCertificateSettings(certConfig);
        window.localStorage.setItem(`shindoka_cert_settings_v1:${eventId}`, JSON.stringify(plain));
      } catch {
        // ignore storage quota errors
      }

      const hasCloudAuth =
        (isSupabaseMode() && Boolean(supabaseUser)) ||
        (!isSupabaseMode() && Boolean(auth?.currentUser));

      if (hasCloudAuth) {
        await saveCertificateSettings(eventId, certConfig);
        setSavedCertSnapshot(serializeCertificateSettings(certConfig));
        setStatusBanner(
          label === 'sertifikat'
            ? 'Pengaturan desain sertifikat berhasil disimpan ke cloud.'
            : 'Pengaturan template kartu anggota berhasil disimpan ke cloud.'
        );
        return;
      }

      setSavedCertSnapshot(serializeCertificateSettings(certConfig));
      setStatusBanner(
        label === 'sertifikat'
          ? 'Setingan template sertifikat disimpan di browser ini. Hubungkan Supabase Auth untuk sinkronisasi cloud.'
          : 'Setingan template kartu anggota disimpan di browser ini. Hubungkan Supabase Auth untuk sinkronisasi cloud.'
      );
    },
    [certConfig, eventId, supabaseUser]
  );

  const handleSaveTemplateUpdates = useCallback(
    async (
      pendingAssets: Partial<Record<TemplateAssetId, string | null>>,
      options: { includeSettings: boolean; label: 'sertifikat' | 'kartu anggota' }
    ) => {
      const assetEntries = Object.entries(pendingAssets) as Array<[TemplateAssetId, string | null]>;
      const hasCloudAuth =
        (isSupabaseMode() && Boolean(supabaseUser)) ||
        (!isSupabaseMode() && Boolean(auth?.currentUser));

      let localQuotaFailed = false;
      for (const [assetId, dataUrl] of assetEntries) {
        const key = `shindoka_template_asset_v1:${eventId}:${assetId}`;
        try {
          if (dataUrl) {
            window.localStorage.setItem(key, dataUrl);
          } else {
            window.localStorage.removeItem(key);
          }
        } catch {
          localQuotaFailed = true;
        }
      }

      if (options.includeSettings) {
        try {
          const plain = extractPersistableCertificateSettings(certConfig);
          window.localStorage.setItem(
            `shindoka_cert_settings_v1:${eventId}`,
            JSON.stringify(plain)
          );
        } catch {
          localQuotaFailed = true;
        }
      }

      if (hasCloudAuth) {
        for (const [assetId, dataUrl] of assetEntries) {
          if (dataUrl) {
            await saveTemplateAsset(eventId, assetId, dataUrl);
          } else {
            await deleteTemplateAsset(eventId, assetId);
          }
        }
        if (options.includeSettings) {
          await saveCertificateSettings(eventId, certConfig);
        }
        setSavedCertSnapshot(serializeCertificateSettings(certConfig));
        const hasImages = assetEntries.length > 0;
        setStatusBanner(
          options.label === 'kartu anggota'
            ? 'Pembaruan desain Template KTA berhasil disimpan ke cloud.'
            : hasImages
              ? 'Pembaruan desain dan setingan Template Sertifikat berhasil disimpan ke cloud.'
              : 'Pembaruan setingan Template Sertifikat berhasil disimpan ke cloud.'
        );
        return;
      }

      if (localQuotaFailed && assetEntries.length > 0) {
        throw new Error(
          'Ukuran gambar melebihi kapasitas penyimpanan browser. Hubungkan akun Supabase Auth agar desain baru tersimpan ke cloud.'
        );
      }

      setSavedCertSnapshot(serializeCertificateSettings(certConfig));
      setStatusBanner(
        options.label === 'kartu anggota'
          ? 'Pembaruan desain Template KTA disimpan di browser ini. Hubungkan Supabase Auth untuk sinkronisasi cloud.'
          : 'Pembaruan Template Sertifikat disimpan di browser ini. Hubungkan Supabase Auth untuk sinkronisasi cloud.'
      );
    },
    [certConfig, eventId, supabaseUser]
  );

  const loadParticipantsList = useCallback(
    async (targetPage = pageNumber, targetFilter = filter, targetSize = pageSize) => {
      setIsLoadingParticipants(true);
      try {
        const res = await fetchParticipantsPage(eventId, {
          filter: targetFilter,
          pageSize: targetSize,
          offset: Math.max(0, targetPage - 1) * targetSize,
        });
        setParticipants(res.items);
        setHasMore(res.hasMore);
        setTotalParticipantsCount(res.totalCount ?? null);
        setPageNumber(targetPage);
      } catch {
        setParticipants([]);
      } finally {
        setIsLoadingParticipants(false);
      }
    },
    [eventId, filter, pageNumber, pageSize]
  );

  const loadOfficersList = useCallback(async () => {
    setIsLoadingOfficers(true);
    try {
      const rows = await listOfficers(eventId);
      setOfficers(rows);
    } catch {
      setOfficers([]);
    } finally {
      setIsLoadingOfficers(false);
    }
  }, [eventId]);

  useEffect(() => {
    void loadWorkspaceData();
    void loadParticipantsList(1, 'all', pageSize);
    void loadOfficersList();

    const unsubEv = subscribeEvent(eventId, (ev) => {
      if (ev) setEventDoc(ev);
    });
    const unsubQueue = subscribePrintQueueWaiting(eventId, (items) => {
      setQueueItems(items);
    });

    return () => {
      unsubEv();
      unsubQueue();
    };
  }, [eventId, loadWorkspaceData, loadOfficersList]); // eslint-disable-line react-hooks/exhaustive-deps

  // Trigger browser print cleanly when printPayload changes
  useEffect(() => {
    if (!printPayload) return;
    const isPortraitCert =
      printPayload.type === 'certificate' && printPayload.orientation === 'portrait';
    document.body.classList.add('printing-active');
    if (printPayload.type === 'certificate') {
      document.body.classList.add('printing-certificate');
      if (isPortraitCert) {
        document.body.classList.add('printing-certificate-portrait');
      }
    } else {
      document.body.classList.add('printing-cards');
    }

    const timer = window.setTimeout(() => {
      window.print();
      document.body.classList.remove(
        'printing-active',
        'printing-certificate',
        'printing-certificate-portrait',
        'printing-cards'
      );
      setPrintPayload(null);
    }, 250);

    return () => {
      window.clearTimeout(timer);
      document.body.classList.remove(
        'printing-active',
        'printing-certificate',
        'printing-certificate-portrait',
        'printing-cards'
      );
    };
  }, [printPayload]);

  const handlePrintCertificate = async (dataUrl: string, participant: Participant) => {
    const orientation = await resolveCertificateOrientation(certConfig);
    setPrintPayload({
      type: 'certificate',
      dataUrl,
      participantName: participant.name,
      orientation,
    });
    await markParticipantPrinted(eventId, participant, currentMemberDoc).catch(() => undefined);
    setScanHistory((prev) => [
      {
        participant,
        time: new Date().toLocaleTimeString('id-ID'),
        action: 'Cetak',
      },
      ...prev.slice(0, 14),
    ]);
  };

  const handleSelectMenu = (tab: ShindokaUnifiedTab) => {
    setActiveTab(tab);
    if (!sidebarPinned) {
      setSidebarOpen(false);
    }
  };

  const openHoverSidebar = () => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
    setSidebarOpen(true);
  };

  const scheduleCloseSidebar = () => {
    if (sidebarPinned) return;
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
    }
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setSidebarOpen(false);
    }, 180);
  };

  const navGroups: Array<{
    title: string;
    items: Array<{
      id: ShindokaUnifiedTab;
      label: string;
      icon: React.ReactNode;
      badge?: number | string;
    }>;
  }> = [
    {
      title: 'Anggota & KTA',
      items: [
        { id: 'members', label: 'Data Anggota', icon: <Users className="h-4 w-4" /> },
        { id: 'member-input', label: 'Input & Kartu', icon: <IdCard className="h-4 w-4" /> },
        { id: 'template-member', label: 'Template Kartu Anggota', icon: <Palette className="h-4 w-4" /> },
      ],
    },
    {
      title: 'Sertifikat & Meja Panitia',
      items: [
        {
          id: 'queue',
          label: 'Antrian Cetak',
          icon: <Printer className="h-4 w-4" />,
          badge: queueItems.length > 0 ? queueItems.length : undefined,
        },
        { id: 'scan', label: 'Scan & Cetak', icon: <ScanLine className="h-4 w-4" /> },
        { id: 'participants', label: 'Data Sertifikat', icon: <Award className="h-4 w-4" /> },
        {
          id: 'template',
          label: 'Template Sertifikat',
          icon: <Palette className="h-4 w-4" />,
        },
      ],
    },
    {
      title: 'Generator Ijazah SHINDOKA',
      items: [
        {
          id: 'ijazah-data',
          label: 'Data & Impor Ijazah',
          icon: <FileSpreadsheet className="h-4 w-4" />,
          badge: ijazahParticipants.length > 0 ? ijazahParticipants.length : undefined,
        },
        { id: 'ijazah-editor', label: 'Editor Posisi Ijazah', icon: <Layers className="h-4 w-4" /> },
        { id: 'ijazah-drive', label: 'Generate, ZIP & Drive', icon: <CloudUpload className="h-4 w-4" /> },
      ],
    },
    {
      title: 'Pengaturan & Tim',
      items: [
        { id: 'officers', label: 'Tim & Data CSV', icon: <CreditCard className="h-4 w-4" /> },
        { id: 'settings', label: 'Pengaturan & Database', icon: <Settings className="h-4 w-4" /> },
      ],
    },
  ];

  const TAB_DESCRIPTIONS: Record<ShindokaUnifiedTab, string> = {
    members: 'Kelola daftar anggota SHINDOKA, filter perguruan, serta pencetakan KTA.',
    'member-input': 'Tambah atau ubah biodata anggota dan sesuaikan tampilan kartu KTA.',
    'template-member': 'Atur gambar latar Kartu KTA tampak depan & belakang serta pemetaan kolom otomatis.',
    'ijazah-data': 'Unggah file Excel/CSV multi-sheet, normalisasi nomor ijazah, dan sinkronkan ke Supabase.',
    'ijazah-editor': 'Atur posisi pas foto, teks biodata, masker tanggal, dan QR Code pada ijazah SHINDOKA.',
    'ijazah-drive': 'Render PDF beresolusi penuh, unduh arsip ZIP, dan unggah massal ke Google Drive.',
    queue: 'Pantau antrian permohonan cetak sertifikat dari peserta secara langsung.',
    scan: 'Pindai QR atau cari nama peserta untuk verifikasi dan cetak cepat.',
    participants: 'Kelola basis data peserta sertifikat beserta ekspor Excel/CSV dan PDF.',
    template: 'Pilih tema Ijazah/Sertifikat, atur posisi teks & QR Code, logo, tanda tangan, serta gambar depan & belakang.',
    officers: 'Atur akun panitia, QR portal, dan impor peserta dari berkas CSV/Excel.',
    settings: 'Konfigurasi koneksi database, akun admin, dan pengaturan utama portal.',
  };

  const activeNavTitle = useMemo(() => {
    for (const grp of navGroups) {
      const hit = grp.items.find((it) => it.id === activeTab);
      if (hit) return hit.label;
    }
    return 'Dashboard Admin';
  }, [activeTab, navGroups]);

  return (
    <div className="min-h-dvh bg-[#F8FAFC] text-slate-900">
      <div className="no-print flex min-h-dvh flex-col">
        {/* Top Bar Admin — selaras gaya FORKI */}
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
          <div className="flex h-16 items-center justify-between gap-4 px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setSidebarOpen((v) => !v)}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                aria-label="Buka atau tutup menu admin"
              >
                <Menu className="h-4 w-4" />
                <span className="hidden sm:inline">Menu</span>
              </button>

              <div className="flex min-w-0 items-center gap-2.5">
                <ShindokaLogo size={32} className="shrink-0" />
                <div className="flex min-w-0 items-center gap-2 whitespace-nowrap">
                  <span className="font-[family-name:var(--font-brand)] text-sm font-extrabold tracking-[0.04em] text-slate-900 sm:text-base">
                    SHINDOKA
                  </span>
                  <span className="hidden text-xs text-slate-300 md:inline" aria-hidden="true">
                    ·
                  </span>
                  <span className="hidden truncate text-xs font-semibold text-slate-600 md:inline">
                    {activeNavTitle}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setRefreshTick((t) => t + 1);
                  void loadWorkspaceData();
                  void loadParticipantsList(1, filter, pageSize);
                  setStatusBanner('Data dashboard berhasil disegarkan.');
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                title="Segarkan Data"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">Segarkan</span>
              </button>

              <button
                type="button"
                onClick={onOpenPublicLanding}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Globe className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Laman Umum</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenVerifyRoute(activePreviewIjazah.qrKey)}
                className="hidden h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap xl:inline-flex"
              >
                <QrCode className="h-3.5 w-3.5" />
                Cek QR
              </button>

              <button
                type="button"
                onClick={onOpenSupabaseLoginModal}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold whitespace-nowrap ${
                  supabaseUser
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                }`}
              >
                {supabaseUser ? (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                    <span className="max-w-[120px] truncate">{supabaseUser.email || 'Admin'}</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="h-3.5 w-3.5 text-[#1E3A5F]" />
                    <span className="max-w-[130px] truncate">
                      {tempAdmin ? `Lokal: ${tempAdmin.username}` : 'Login Supabase'}
                    </span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onLogout}
                title="Keluar Admin"
                aria-label="Keluar Admin"
                className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </header>

        {/* Sensor tepi kiri untuk buka sidebar otomatis (desktop) */}
        {!sidebarOpen && !sidebarPinned && (
          <div
            onMouseEnter={openHoverSidebar}
            className="fixed inset-y-16 left-0 z-20 hidden w-3 lg:block"
            aria-hidden="true"
          />
        )}

        <div className="relative flex flex-1">
          {/* Backdrop mobile bila sidebar dibuka */}
          {sidebarOpen && !sidebarPinned && (
            <div
              onClick={() => setSidebarOpen(false)}
              className="fixed inset-0 z-30 bg-black/25 lg:bg-transparent"
            />
          )}

          {/* Auto-Hide Sidebar gaya FORKI */}
          <aside
            onMouseEnter={openHoverSidebar}
            onMouseLeave={scheduleCloseSidebar}
            className={`${
              sidebarPinned
                ? 'sticky top-16 h-[calc(100dvh-4rem)] w-[264px] shrink-0 border-r border-slate-200 bg-white'
                : `fixed left-0 top-16 z-40 h-[calc(100dvh-4rem)] w-[264px] border-r border-slate-200 bg-white shadow-xl transition-transform duration-200 ${
                    sidebarOpen ? 'translate-x-0' : '-translate-x-full'
                  }`
            } overflow-y-auto px-3.5 py-4`}
          >
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <span className="text-xs font-semibold text-slate-500">
                Menu Admin
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const nextPin = !sidebarPinned;
                    setSidebarPinned(nextPin);
                    setSidebarOpen(nextPin);
                  }}
                  title={sidebarPinned ? 'Lepas sematan menu (auto-hide)' : 'Sematkan menu'}
                  className="hidden h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:inline-flex"
                >
                  {sidebarPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                </button>
                {!sidebarPinned && (
                  <button
                    type="button"
                    onClick={() => setSidebarOpen(false)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
                    aria-label="Tutup menu"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            <nav className="space-y-5">
              {navGroups.map((group) => (
                <div key={group.title}>
                  <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {group.title}
                  </p>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const active = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectMenu(item.id)}
                          className={`flex h-9 w-full items-center justify-between gap-2 rounded-lg px-2.5 text-left text-xs font-semibold transition-colors ${
                            active
                              ? 'bg-[#1E3A5F] text-white'
                              : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            {item.icon}
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.badge !== undefined && (
                            <span
                              className={`font-mono text-[11px] font-semibold tabular-nums ${
                                active ? 'text-amber-300' : 'text-[#1E3A5F]'
                              }`}
                            >
                              {item.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>
          </aside>

          {/* Konten Utama */}
          <main className="min-w-0 flex-1 px-4 py-6 sm:px-8">
            <div className="mx-auto max-w-[1360px] space-y-5">
              {/* Header Halaman Kontekstual (hanya untuk panel tanpa <h1> internal) */}
              {(activeTab === 'members' ||
                activeTab === 'member-input' ||
                activeTab === 'ijazah-data' ||
                activeTab === 'ijazah-editor' ||
                activeTab === 'ijazah-drive') && (
                <div className="flex flex-col gap-2 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h1 className="font-[family-name:var(--font-display)] text-xl font-bold tracking-[-0.02em] text-slate-900 sm:text-2xl">
                      {activeNavTitle}
                    </h1>
                    <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">
                      {TAB_DESCRIPTIONS[activeTab]}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-slate-500 tabular-nums">
                    <span>
                      Ijazah Dimuat: <strong className="font-semibold text-slate-900">{ijazahParticipants.length}</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Antrian: <strong className="font-semibold text-slate-900">{queueItems.length}</strong>
                    </span>
                  </div>
                </div>
              )}

              {schemaStatus && schemaStatus.configured && !schemaStatus.ready && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
                  <span>
                    Tabel database Supabase belum dibuat. Jalankan file{' '}
                    <strong className="font-semibold">SKRIP_DATABASE_SUPABASE_SHINDOKA.txt</strong>{' '}
                    di Supabase SQL Editor, lalu buat akun{' '}
                    <code className="font-mono font-semibold">leptop.b480@gmail.com</code> di Authentication → Users.
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href="/SKRIP_DATABASE_SUPABASE_SHINDOKA.txt"
                      download="SKRIP_DATABASE_SUPABASE_SHINDOKA.txt"
                      className="inline-flex h-8 items-center rounded-md border border-amber-400 bg-white px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
                    >
                      Unduh SQL (.TXT)
                    </a>
                    <button
                      type="button"
                      onClick={() => void loadWorkspaceData()}
                      className="inline-flex h-8 items-center rounded-md bg-amber-900 px-3 text-xs font-semibold text-white hover:bg-amber-950 whitespace-nowrap"
                    >
                      Cek Ulang
                    </button>
                  </div>
                </div>
              )}

              {tempAdmin && !supabaseUser && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-700">
                  <span>
                    Akses sesi lokal aktif (<strong className="font-semibold text-slate-900">{tempAdmin.username}</strong>). Hubungkan akun{' '}
                    <code className="font-mono font-semibold text-slate-900">leptop.b480@gmail.com</code>{' '}
                    untuk menyimpan data ijazah, template sertifikat, dan KTA ke Supabase.
                  </span>
                  <button
                    type="button"
                    onClick={onOpenSupabaseLoginModal}
                    className="font-semibold text-[#1E3A5F] hover:underline whitespace-nowrap"
                  >
                    Hubungkan leptop.b480@gmail.com
                  </button>
                </div>
              )}

              {statusBanner && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs font-medium text-emerald-950">
                  <span className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                    {statusBanner}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStatusBanner(null)}
                    aria-label="Tutup notifikasi"
                    className="inline-flex h-6 w-6 items-center justify-center rounded text-emerald-800 hover:bg-emerald-100"
                  >
                    ×
                  </button>
                </div>
              )}

              {/* 1. Data Anggota & KTA */}
              {activeTab === 'members' && (
                <ForkiMembersPanel
                  frontTemplateUrl={memberCardTemplates.frontDataUrl}
                  backTemplateUrl={memberCardTemplates.backDataUrl}
                  refreshKey={refreshTick}
                  onStatusMessage={(msg) => setStatusBanner(msg)}
                  onConfirmDelete={(member, onConfirmed) =>
                    setConfirmState({
                      isOpen: true,
                      title: 'Hapus Anggota',
                      description: `Yakin menghapus data anggota "${member.name}" (${member.memberId})?`,
                      confirmLabel: 'Hapus',
                      tone: 'danger',
                      onConfirm: onConfirmed,
                    })
                  }
                  onOpenInputCard={() => handleSelectMenu('member-input')}
                />
              )}

              {/* 2. Input & Kartu KTA */}
              {activeTab === 'member-input' && (
                <ForkiCardEditor
                  isAdmin={isAdmin}
                  frontTemplateUrl={memberCardTemplates.frontDataUrl}
                  backTemplateUrl={memberCardTemplates.backDataUrl}
                  onStatusMessage={(msg) => setStatusBanner(msg)}
                />
              )}

              {/* 3. Generator Ijazah SHINDOKA — Data & Impor */}
              {activeTab === 'ijazah-data' && (
                <ParticipantDataTable
                  participants={ijazahParticipants}
                  onReplaceParticipants={onReplaceIjazahParticipants}
                  onUpdateParticipant={onUpdateIjazahParticipant}
                  onToggleSelect={onToggleSelectIjazah}
                  onToggleSelectFiltered={onToggleSelectFilteredIjazah}
                  onSyncToSupabase={onSyncIjazahSupabase}
                  onLoadFromSupabase={onLoadIjazahSupabase}
                  onPreviewParticipant={(row) => {
                    onSelectPreviewIjazahId(row.id);
                    handleSelectMenu('ijazah-drive');
                  }}
                  isAdminLoggedIn={Boolean(supabaseUser)}
                  onOpenAdminLogin={onOpenSupabaseLoginModal}
                  syncingSupabase={syncingIjazahSupabase}
                />
              )}

              {/* 4. Generator Ijazah SHINDOKA — Editor Posisi Visual */}
              {activeTab === 'ijazah-editor' && (
                <VisualLayoutEditor
                  layout={ijazahLayout}
                  onChangeLayout={onChangeIjazahLayout}
                  templateSrc={ijazahTemplateSrc}
                  onUploadTemplateFile={onUploadIjazahTemplate}
                  onResetTemplateToDefault={onResetIjazahTemplate}
                  verifyBaseUrl={verifyBaseUrl}
                  onChangeVerifyBaseUrl={onChangeVerifyBaseUrl}
                  previewParticipant={activePreviewIjazah}
                />
              )}

              {/* 5. Generator Ijazah SHINDOKA — Generate, ZIP & Google Drive */}
              {activeTab === 'ijazah-drive' && (
                <GenerateDriveBatchPanel
                  participants={
                    ijazahParticipants.length > 0
                      ? ijazahParticipants
                      : [activePreviewIjazah]
                  }
                  selectedPreviewParticipant={activePreviewIjazah}
                  onSelectPreviewParticipant={onSelectPreviewIjazahId}
                  layout={ijazahLayout}
                  templateSrc={ijazahTemplateSrc}
                  verifyBaseUrl={verifyBaseUrl}
                  onParticipantPdfUploaded={(id, link) => {
                    onUpdateIjazahParticipant(id, { pdfDriveUrl: link });
                  }}
                  onOpenVerifyRoutePreview={onOpenVerifyRoute}
                  isAdminLoggedIn={Boolean(supabaseUser)}
                />
              )}

              {/* 6. Antrian Cetak */}
              {activeTab === 'queue' && (
                <PrintQueuePanel
                  event={eventDoc}
                  portalQrCode={portalQrCode}
                  portalQrLabel={portalQrLabel}
                  queueItems={queueItems}
                  downloadedCount={downloadedCount}
                  isAdmin={isAdmin}
                  certConfig={certConfig}
                  onLookupFullParticipant={(key) => lookupParticipantByBarcode(eventId, key)}
                  onPrintQueuedCertificate={handlePrintCertificate}
                  onRemoveFromQueue={(item) =>
                    setConfirmState({
                      isOpen: true,
                      title: 'Hapus dari Antrian',
                      description: `Keluarkan "${item.name}" dari antrian cetak?`,
                      confirmLabel: 'Keluarkan',
                      tone: 'danger',
                      onConfirm: () => removePrintQueueTicket(eventId, item.barcodeKey),
                    })
                  }
                />
              )}

              {/* 7. Scan & Cetak */}
              {activeTab === 'scan' && (
                <ScanPrintDesk
                  certConfig={certConfig}
                  activeParticipant={activeScanParticipant}
                  onLookupBarcode={(code) => lookupParticipantByBarcode(eventId, code)}
                  onSearchByName={(q) => searchParticipantsByName(eventId, q)}
                  onSetActiveParticipant={setActiveScanParticipant}
                  onPrintCertificate={handlePrintCertificate}
                  onRequestMarkPrinted={async (p) => {
                    await markParticipantPrinted(eventId, p, currentMemberDoc);
                    setStatusBanner(`Status cetak "${p.name}" diperbarui.`);
                  }}
                  onOpenBarcodeCard={(p) => setBarcodeModalParticipants([p])}
                  recentHistory={scanHistory}
                />
              )}

              {/* 8. Data Sertifikat */}
              {activeTab === 'participants' && (
                <ParticipantTable
                  event={eventDoc}
                  certConfig={certConfig}
                  queueCount={queueItems.length}
                  downloadedCount={downloadedCount}
                  items={participants}
                  filter={filter}
                  pageNumber={pageNumber}
                  pageSize={pageSize}
                  totalItemsCount={totalParticipantsCount}
                  hasMore={hasMore}
                  supportsDirectPageJump={isSupabaseMode()}
                  isLoading={isLoadingParticipants}
                  isAdmin={isAdmin}
                  onChangeFilter={(nextFilter) => {
                    setFilter(nextFilter);
                    void loadParticipantsList(1, nextFilter, pageSize);
                  }}
                  onGoToPage={(p) => void loadParticipantsList(p, filter, pageSize)}
                  onChangePageSize={(sz) => {
                    setPageSize(sz);
                    void loadParticipantsList(1, filter, sz);
                  }}
                  onSearchServer={async (text) => {
                    setSearchQuery(text);
                    setIsLoadingParticipants(true);
                    try {
                      const rows = await searchParticipantsSmart(eventId, text);
                      setParticipants(rows);
                      setTotalParticipantsCount(rows.length);
                      setHasMore(false);
                    } finally {
                      setIsLoadingParticipants(false);
                    }
                  }}
                  onClearSearch={() => {
                    setSearchQuery('');
                    void loadParticipantsList(1, filter, pageSize);
                  }}
                  isSearchActive={Boolean(searchQuery)}
                  activeSearchQuery={searchQuery}
                  onSelectForPrint={(p) => {
                    setActiveScanParticipant(p);
                    handleSelectMenu('scan');
                  }}
                  onOpenBarcodeCard={(list) => setBarcodeModalParticipants(list)}
                  onRequestResetStatus={(p) =>
                    setConfirmState({
                      isOpen: true,
                      title: 'Reset Status Cetak',
                      description: `Reset status cetak untuk "${p.name}"?`,
                      confirmLabel: 'Reset',
                      onConfirm: async () => {
                        await resetParticipantPrintStatus(eventId, p);
                        await loadParticipantsList(pageNumber, filter, pageSize);
                      },
                    })
                  }
                  onRequestDelete={(p) =>
                    setConfirmState({
                      isOpen: true,
                      title: 'Hapus Peserta Sertifikat',
                      description: `Hapus permanen "${p.name}" (${p.barcode})?`,
                      confirmLabel: 'Hapus',
                      tone: 'danger',
                      onConfirm: async () => {
                        await deleteParticipantDoc(eventId, p);
                        await loadParticipantsList(pageNumber, filter, pageSize);
                      },
                    })
                  }
                  onSaveParticipant={async (input, existingKey) => {
                    const saved = await upsertParticipantDoc(eventId, input, existingKey);
                    await loadParticipantsList(pageNumber, filter, pageSize);
                    return saved;
                  }}
                  onImportParticipants={async (rows, onProgress) => {
                    await importParticipantsBatch(eventId, rows, onProgress);
                    await loadParticipantsList(1, filter, pageSize);
                  }}
                  onSeedDemoParticipants={async () => {
                    await seedDemoParticipants(eventId);
                    await loadParticipantsList(1, filter, pageSize);
                    setStatusBanner('Data contoh sertifikat berhasil dimuat.');
                  }}
                  onExportCsv={async () => {
                    setIsExportingCerts(true);
                    try {
                      const csv = await exportParticipantsCsv(eventId);
                      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `Sertifikat_SHINDOKA_${eventId}.csv`;
                      a.click();
                      URL.revokeObjectURL(url);
                    } finally {
                      setIsExportingCerts(false);
                    }
                  }}
                  onExportXlsx={async () => {
                    setIsExportingCerts(true);
                    try {
                      const all = await fetchAllParticipants(eventId);
                      const bytes = buildCertificatesXlsxBytes(all);
                      triggerXlsxDownload(bytes, `Sertifikat_SHINDOKA_${eventId}.xlsx`);
                    } finally {
                      setIsExportingCerts(false);
                    }
                  }}
                  onDownloadAllPdf={async () => {
                    setIsDownloadingBatchPdf(true);
                    try {
                      const all = await fetchAllParticipants(eventId);
                      await downloadAllCertificatesPdf(certConfig, all, {
                        eventId,
                        onProgress: (done, total) => setBatchPdfProgress({ done, total }),
                      });
                    } finally {
                      setIsDownloadingBatchPdf(false);
                      setBatchPdfProgress(null);
                    }
                  }}
                  onStatusMessage={(msg) => setStatusBanner(msg)}
                  isExporting={isExportingCerts}
                  isDownloadingPdf={isDownloadingBatchPdf}
                  pdfProgress={batchPdfProgress}
                />
              )}

              {/* 2B. Template Kartu Anggota (KTA) */}
              {activeTab === 'template-member' && (
                <TemplateEditor
                  activeView="member"
                  config={certConfig}
                  memberCardTemplates={memberCardTemplates}
                  previewParticipant={activeScanParticipant || participants[0] || null}
                  isAdmin={isAdmin}
                  onChange={setCertConfig}
                  onMemberCardTemplatesChange={setMemberCardTemplates}
                  hasUnsavedChanges={false}
                  onRequestSaveSettings={() => handleSaveCertificateSettings('kartu anggota')}
                  onSaveTemplateUpdates={handleSaveTemplateUpdates}
                  onUploadCloudAsset={async (assetId: TemplateAssetId, dataUrl: string) => {
                    await saveTemplateAsset(eventId, assetId, dataUrl);
                    await loadWorkspaceData();
                    setStatusBanner('Template kartu anggota berhasil diunggah.');
                  }}
                  onDeleteCloudAsset={async (assetId: TemplateAssetId) => {
                    await deleteTemplateAsset(eventId, assetId);
                    await loadWorkspaceData();
                    setStatusBanner('Template kartu anggota berhasil dihapus.');
                  }}
                  onOpenCardEditor={() => handleSelectMenu('member-input')}
                />
              )}

              {/* 9. Template Sertifikat */}
              {activeTab === 'template' && (
                <TemplateEditor
                  activeView="certificate"
                  config={certConfig}
                  memberCardTemplates={memberCardTemplates}
                  previewParticipant={activeScanParticipant || participants[0] || null}
                  isAdmin={isAdmin}
                  onChange={setCertConfig}
                  onMemberCardTemplatesChange={setMemberCardTemplates}
                  hasUnsavedChanges={hasUnsavedCertChanges}
                  onRequestSaveSettings={() => handleSaveCertificateSettings('sertifikat')}
                  onSaveTemplateUpdates={handleSaveTemplateUpdates}
                  onUploadCloudAsset={async (assetId: TemplateAssetId, dataUrl: string) => {
                    await saveTemplateAsset(eventId, assetId, dataUrl);
                    await loadWorkspaceData();
                    setStatusBanner('Aset template sertifikat berhasil diunggah.');
                  }}
                  onDeleteCloudAsset={async (assetId: TemplateAssetId) => {
                    await deleteTemplateAsset(eventId, assetId);
                    await loadWorkspaceData();
                    setStatusBanner('Aset template sertifikat berhasil dihapus.');
                  }}
                />
              )}

              {/* 10. Panitia & Impor */}
              {activeTab === 'officers' && (
                <TeamAndImportPanel
                  view="officers"
                  event={eventDoc}
                  defaultEventId={defaultEventId}
                  portalQrCode={portalQrCode}
                  portalQrLabel={portalQrLabel}
                  showPortalButton={showPortalButton}
                  showDownloadBarcode={showDownloadBarcode}
                  currentMember={currentMemberDoc}
                  officers={officers}
                  isLoadingOfficers={isLoadingOfficers}
                  onSetDefaultEvent={async () => {
                    await saveAppConfig(eventId, eventDoc.title, {
                      portalQrCode,
                      portalQrLabel,
                      showPortalButton,
                      showDownloadBarcode,
                    });
                    setDefaultEventId(eventId);
                    setStatusBanner('Acara utama portal diperbarui.');
                  }}
                  onRenameEvent={async (title) => {
                    await updateEventTitle(eventId, title);
                    setStatusBanner('Nama acara diperbarui.');
                  }}
                  onSavePortalQr={async (qrCode, qrLabel, displayOptions) => {
                    await saveAppConfig(eventId, eventDoc.title, {
                      portalQrCode: qrCode,
                      portalQrLabel: qrLabel,
                      ...displayOptions,
                    });
                    setPortalQrCode(qrCode);
                    setPortalQrLabel(qrLabel);
                    setShowPortalButton(displayOptions.showPortalButton);
                    setShowDownloadBarcode(displayOptions.showDownloadBarcode);
                    setStatusBanner('Pengaturan QR Portal berhasil disimpan.');
                  }}
                  onRefreshOfficers={loadOfficersList}
                  onAddOfficer={async (input: CsvOfficerInput) => {
                    await upsertOfficer(eventId, input);
                    await loadOfficersList();
                  }}
                  onImportOfficersCsv={async (rows: CsvOfficerInput[]) => {
                    await importOfficersBatch(eventId, rows);
                    await loadOfficersList();
                  }}
                  onToggleOfficer={async (off, active) => {
                    await toggleOfficerActive(eventId, off, active);
                    await loadOfficersList();
                  }}
                  onDeleteOfficer={(off) =>
                    setConfirmState({
                      isOpen: true,
                      title: 'Hapus Akun Panitia',
                      description: `Hapus panitia "${off.displayName}" (${off.officerId})?`,
                      confirmLabel: 'Hapus',
                      tone: 'danger',
                      onConfirm: async () => {
                        await deleteOfficerAccount(eventId, off);
                        await loadOfficersList();
                      },
                    })
                  }
                  onImportCsvRows={async (rows: CsvParticipantInput[], onProg) => {
                    await importParticipantsBatch(eventId, rows, onProg);
                    await loadParticipantsList(1, filter, pageSize);
                  }}
                  onExportCsv={async () => {
                    const csv = await exportParticipantsCsv(eventId);
                    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `Sertifikat_SHINDOKA_${eventId}.csv`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  onRecountTotals={async () => {
                    await recountEventTotals(eventId);
                    setStatusBanner('Total data dihitung ulang.');
                  }}
                  isExporting={isExportingCerts}
                />
              )}

              {/* 11. Pengaturan Sistem, Database & Akun Admin */}
              {activeTab === 'settings' && (
                <div className="space-y-6">
                  <TeamAndImportPanel
                    view="settings"
                    event={eventDoc}
                    defaultEventId={defaultEventId}
                    portalQrCode={portalQrCode}
                    portalQrLabel={portalQrLabel}
                    showPortalButton={showPortalButton}
                    showDownloadBarcode={showDownloadBarcode}
                    currentMember={currentMemberDoc}
                    officers={officers}
                    isLoadingOfficers={isLoadingOfficers}
                    onSetDefaultEvent={async () => {
                      await saveAppConfig(eventId, eventDoc.title, {
                        portalQrCode,
                        portalQrLabel,
                        showPortalButton,
                        showDownloadBarcode,
                      });
                      setDefaultEventId(eventId);
                      setStatusBanner('Acara utama portal diperbarui.');
                    }}
                    onRenameEvent={async (title) => {
                      await updateEventTitle(eventId, title);
                      setStatusBanner('Nama acara diperbarui.');
                    }}
                    onSavePortalQr={async (qrCode, qrLabel, displayOptions) => {
                      await saveAppConfig(eventId, eventDoc.title, {
                        portalQrCode: qrCode,
                        portalQrLabel: qrLabel,
                        ...displayOptions,
                      });
                      setPortalQrCode(qrCode);
                      setPortalQrLabel(qrLabel);
                      setShowPortalButton(displayOptions.showPortalButton);
                      setShowDownloadBarcode(displayOptions.showDownloadBarcode);
                      setStatusBanner('Pengaturan QR Portal berhasil disimpan.');
                    }}
                    onRefreshOfficers={loadOfficersList}
                    onAddOfficer={async (input) => {
                      await upsertOfficer(eventId, input);
                      await loadOfficersList();
                    }}
                    onImportOfficersCsv={async (rows) => {
                      await importOfficersBatch(eventId, rows);
                      await loadOfficersList();
                    }}
                    onToggleOfficer={async (off, active) => {
                      await toggleOfficerActive(eventId, off, active);
                      await loadOfficersList();
                    }}
                    onDeleteOfficer={(off) =>
                      setConfirmState({
                        isOpen: true,
                        title: 'Hapus Akun Panitia',
                        description: `Hapus panitia "${off.displayName}"?`,
                        confirmLabel: 'Hapus',
                        tone: 'danger',
                        onConfirm: async () => {
                          await deleteOfficerAccount(eventId, off);
                          await loadOfficersList();
                        },
                      })
                    }
                    onImportCsvRows={async (rows, onProg) => {
                      await importParticipantsBatch(eventId, rows, onProg);
                    }}
                    onExportCsv={async () => {
                      const csv = await exportParticipantsCsv(eventId);
                      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `Sertifikat_SHINDOKA_${eventId}.csv`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    onRecountTotals={async () => {
                      await recountEventTotals(eventId);
                      setStatusBanner('Total data dihitung ulang.');
                    }}
                    isExporting={isExportingCerts}
                  />

                  <FirebaseDatabasePanel
                    onStatusMessage={(msg) => setStatusBanner(msg)}
                    onCreateNewWorkspace={() => {
                      setStatusBanner('Gunakan panel SQL/Config untuk menyiapkan workspace baru.');
                    }}
                  />

                  <AdminAccountsPanel
                    currentUser={fallbackFirebaseUser}
                    isRootAdmin={true}
                    refreshKey={refreshTick}
                    onStatusMessage={(msg) => setStatusBanner(msg)}
                    onConfirmDelete={(acc, onConfirmed) =>
                      setConfirmState({
                        isOpen: true,
                        title: 'Hapus Akun Admin',
                        description: `Hapus akun admin "${acc.email}"?`,
                        confirmLabel: 'Hapus',
                        tone: 'danger',
                        onConfirm: onConfirmed,
                      })
                    }
                  />
                </div>
              )}
            </div>
          </main>
        </div>
      </div>

      {/* Print Surface tersembunyi untuk cetak sertifikat / kartu barcode */}
      <div id="print-surface">
        {printPayload?.type === 'certificate' && (
          <img
            src={printPayload.dataUrl}
            alt={printPayload.participantName}
            className="cert-print-image"
          />
        )}
        {printPayload?.type === 'cards' && (
          <PrintableCardsSheet
            participants={printPayload.participants}
            eventName={printPayload.eventName}
            organizer={printPayload.organizer}
          />
        )}
      </div>

      <BarcodeCardModal
        participants={barcodeModalParticipants}
        eventName={eventDoc.title}
        organizer="SHINDOKA INDONESIA"
        onClose={() => setBarcodeModalParticipants(null)}
        onPrintCards={(list) => {
          setBarcodeModalParticipants(null);
          setPrintPayload({
            type: 'cards',
            participants: list,
            eventName: eventDoc.title,
            organizer: 'SHINDOKA INDONESIA',
          });
        }}
      />

      <ConfirmModal
        state={confirmState}
        onClose={() => setConfirmState((s) => ({ ...s, isOpen: false }))}
      />
    </div>
  );
};

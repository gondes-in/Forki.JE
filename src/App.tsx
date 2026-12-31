import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  ChevronDown,
  Database,
  FileBadge2,
  History,
  IdCard,
  ListOrdered,
  Loader2,
  LogOut,
  Menu,
  PanelLeft,
  Pin,
  PinOff,
  QrCode,
  RefreshCw,
  ShieldCheck,
  UserPlus,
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
  ForkiMember,
  MemberCardTemplates,
  MemberDoc,
  OfficerDoc,
  Participant,
  PrintPayload,
  PrintQueueItem,
} from './types';
import {
  auth,
  isSupabaseMode,
  signInWithAdminPassword,
  signInWithGoogle,
  signOutUser,
} from './lib/firebase';
import {
  callSupabaseRpc,
  getSupabaseSessionLastActivity,
  requireSupabaseAdminToken,
  subscribeSupabaseAdmin,
  touchSupabaseSessionActivity,
} from './lib/supabaseClient';
import {
  createEventWithOwner,
  deleteOfficerAccount,
  deleteParticipantDoc,
  deleteParticipantsBatch,
  deleteTemplateAsset,
  fetchAllParticipants,
  fetchDownloadedCount,
  fetchParticipantsPage,
  formatIndonesianTimestamp,
  getEventDoc,
  getMemberDoc,
  importOfficersBatch,
  importParticipantsBatch,
  isBootstrappedAdminEmail,
  isSupabaseCertSchemaMissingTtl,
  listOfficers,
  listOwnedEvents,
  loadCertificateSettings,
  loadTemplateAsset,
  lookupParticipantByBarcode,
  markParticipantPrinted,
  recountEventTotals,
  removePrintQueueTicket,
  renameEventFolderParticipants,
  requestJoinEvent,
  resetParticipantPrintStatus,
  sanitizeEventSlug,
  saveAppConfig,
  saveCertificateSettings,
  saveTemplateAsset,
  searchParticipantsByName,
  searchParticipantsSmart,
  seedDemoParticipants,
  subscribeAppConfig,
  subscribeEvent,
  subscribePrintQueueWaiting,
  toggleOfficerActive,
  updateEventTitle,
  upsertOfficer,
  upsertParticipantDoc,
} from './lib/firestoreService';
import { buildCertificatesXlsxBytes, triggerXlsxDownload } from './lib/xlsxExporter';
import {
  buildCertificatesCsvText,
  buildMemberTtlMap,
  enrichParticipantWithMemberTtl,
  enrichParticipantsWithMemberTtl,
  extractCleanCodeFromUrl,
} from './lib/certificateUtils';
import { fetchAllForkiMembers } from './lib/forkiMemberService';
import {
  DEFAULT_CERT_CONFIG,
  downloadAllCertificatesPdf,
  resolveCertificateOrientation,
} from './lib/certificateRenderer';
import {
  type AssetChange,
  extractCertSettingsSnapshot,
  mergeSavedAssetIntoState,
} from './lib/templateDraftState';
import { AuthLanding } from './components/AuthLanding';
import { ParticipantPortal } from './components/ParticipantPortal';
import { EventGate } from './components/EventGate';
import { PrintQueuePanel } from './components/PrintQueuePanel';
import { ScanPrintDesk } from './components/ScanPrintDesk';
import { ParticipantTable, type ParticipantFilter } from './components/ParticipantTable';
import { TemplateEditor } from './components/TemplateEditor';
import { TeamAndImportPanel } from './components/TeamAndImportPanel';
import { ConfirmModal } from './components/ConfirmModal';
import { BarcodeCardModal, PrintableCardsSheet } from './components/BarcodeCardModal';
import { ForkiMembersPanel } from './components/ForkiMembersPanel';
import { ForkiCardEditor } from './components/ForkiCardEditor';
import { FirebaseDatabasePanel } from './components/FirebaseDatabasePanel';
import { AdminAccountsPanel } from './components/AdminAccountsPanel';
import { AuditLogPanel } from './components/AuditLogPanel';
import { QueueNotificationStack } from './components/QueueNotificationStack';
import { SmoothScrollProvider } from './components/SmoothScrollProvider';
import { isActiveRegisteredAdmin } from './lib/adminAccountService';
import { isNavGroupAllowedForRole, isTabAllowedForRole } from './lib/accessControl';
import { recordAuditLog } from './lib/auditLogService';
import { detectNewQueueItems } from './lib/queueBroadcast';
import {
  dismissQueueToast,
  enqueueQueueToasts,
  formatQueueNotification,
  type QueueNotificationItem,
} from './lib/queueToastUtils';
import { playQueueArrivalSound } from './lib/soundFeedback';
import {
  DEFAULT_SUPABASE_EVENT_ID,
  normalizePortalQrCode,
  resolvePortalQrLabel,
} from './lib/portalQr';
import {
  clearSavedNavState,
  readSavedNavState,
  resolveTabForRole,
  writeSavedNavState,
  type SettingsSubTab,
  type TemplateSubTab,
} from './lib/navState';
import {
  formatRemainingCountdown,
  getRemainingSessionMs,
  hasSessionTimedOut,
  IDLE_CHECK_INTERVAL_MS,
  IDLE_TIMEOUT_MS,
  SESSION_IDLE_EXPIRED_MESSAGE,
  shouldShowIdleWarning,
} from './lib/sessionGuard';

const STORAGE_LAST_EVENT = 'sertifikat_lomba_last_event';
const STORAGE_SIDEBAR_PINNED = 'forki_admin_sidebar_pinned';

const CLOSED_CONFIRM: ConfirmDialogState = {
  isOpen: false,
  title: '',
  description: '',
  confirmLabel: 'Konfirmasi',
  onConfirm: () => {},
};

type NavGroup = 'FORKI JEPARA' | 'Sertifikat Lomba' | 'Template' | 'Pengaturan Sistem';

const NAV_ITEMS: Array<{
  id: AppTab;
  label: string;
  group: NavGroup;
  icon: typeof QrCode;
  adminOnly?: boolean;
}> = [
  { id: 'members', label: 'Data Anggota', group: 'FORKI JEPARA', icon: IdCard, adminOnly: true },
  { id: 'member-input', label: 'Input & Kartu', group: 'FORKI JEPARA', icon: UserPlus, adminOnly: true },
  { id: 'queue', label: 'Antrian Cetak', group: 'Sertifikat Lomba', icon: ListOrdered },
  { id: 'scan', label: 'Scan & Cetak', group: 'Sertifikat Lomba', icon: QrCode },
  { id: 'participants', label: 'Data Sertifikat', group: 'Sertifikat Lomba', icon: Users },
];

const TEMPLATE_SUB_ITEMS: Array<{
  id: TemplateSubTab;
  label: string;
  icon: typeof QrCode;
}> = [
  { id: 'member', label: 'Kartu Anggota', icon: IdCard },
  { id: 'certificate', label: 'Sertifikat', icon: FileBadge2 },
];

const SETTINGS_SUB_ITEMS: Array<{
  id: SettingsSubTab;
  label: string;
  icon: typeof QrCode;
}> = [
  { id: 'qr', label: 'QR & Acara', icon: QrCode },
  { id: 'admin', label: 'Akun Admin & Password', icon: ShieldCheck },
  { id: 'database', label: 'Database & Backup', icon: Database },
  { id: 'audit', label: 'Log Aktivitas', icon: History },
];

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6">
          <div className="max-w-md rounded-xl border border-red-200 bg-white p-6 text-center">
            <h1 className="text-lg font-bold text-slate-900">Terjadi Kendala Aplikasi</h1>
            <p className="mt-2 text-xs text-slate-600">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 inline-flex h-9 items-center rounded-lg bg-[#1E3A5F] px-4 text-xs font-semibold text-white"
            >
              Muat Ulang Halaman
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function getInitialEventFromUrl(): string {
  try {
    const fromQuery = new URLSearchParams(window.location.search).get('event');
    if (fromQuery) return sanitizeEventSlug(fromQuery);
    return localStorage.getItem(STORAGE_LAST_EVENT) || '';
  } catch {
    return '';
  }
}

function formatAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  if (code === 'auth/popup-blocked') {
    return 'Jendela login Google diblokir browser. Izinkan pop-up atau buka aplikasi di tab baru.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Jendela login ditutup sebelum selesai. Klik masuk kembali.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Domain aplikasi belum diizinkan pada Firebase Authentication (Authorized Domains).';
  }
  return err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.';
}

function getInitialPortalCode(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw =
      params.get('no') ||
      params.get('code') ||
      params.get('cert') ||
      params.get('barcode') ||
      '';
    return extractCleanCodeFromUrl(raw);
  } catch {
    return '';
  }
}

function isInitialPortalMode(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    return (
      params.get('portal') === '1' ||
      Boolean(
        params.get('no') ||
          params.get('code') ||
          params.get('cert') ||
          params.get('barcode')
      )
    );
  } catch {
    return false;
  }
}

function MainApp() {
  // Public participant portal toggle (no login required)
  const [portalMode, setPortalMode] = useState<boolean>(() => isInitialPortalMode());
  const [portalInitialCode, setPortalInitialCode] = useState<string>(() => getInitialPortalCode());
  const [portalAutoCamera, setPortalAutoCamera] = useState<boolean>(false);

  // Auth state
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Public global active event pointer & live customizable Peserta QR
  const [defaultEventId, setDefaultEventId] = useState<string>(() => {
    const initial = getInitialEventFromUrl();
    if (initial) return initial;
    return isSupabaseMode() ? DEFAULT_SUPABASE_EVENT_ID : '';
  });
  const [defaultEventTitle, setDefaultEventTitle] = useState<string>('');
  const [portalQrCode, setPortalQrCode] = useState<string>(() =>
    isSupabaseMode() ? 'FORKI-JEPARA' : ''
  );
  const [portalQrLabel, setPortalQrLabel] = useState<string>(() =>
    isSupabaseMode() ? 'FORKI JEPARA' : ''
  );
  const [showPortalButton, setShowPortalButton] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('forki_show_portal_button');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [showDownloadBarcode, setShowDownloadBarcode] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('forki_show_download_barcode');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  // Event & Membership gate
  const [ownedEvents, setOwnedEvents] = useState<EventDoc[]>([]);
  const [activeEvent, setActiveEvent] = useState<EventDoc | null>(null);
  const [currentMember, setCurrentMember] = useState<MemberDoc | null>(null);
  const [pendingMember, setPendingMember] = useState<MemberDoc | null>(null);
  const [pendingEventId, setPendingEventId] = useState<string>(() => getInitialEventFromUrl());
  const [pendingEventTitle, setPendingEventTitle] = useState<string | null>(null);
  const [gateBusy, setGateBusy] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);

  // Workspace state (restores current tab across browser refresh; defaults to Data Anggota on fresh login)
  const [activeTab, setActiveTab] = useState<AppTab>(
    () => readSavedNavState()?.activeTab || 'members'
  );
  const [templateSubTab, setTemplateSubTab] = useState<TemplateSubTab>(
    () => readSavedNavState()?.templateSubTab || 'member'
  );
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>(
    () => readSavedNavState()?.settingsSubTab || 'qr'
  );
  const [expandedGroups, setExpandedGroups] = useState<Record<NavGroup, boolean>>({
    'FORKI JEPARA': true,
    'Sertifikat Lomba': true,
    Template: true,
    'Pengaturan Sistem': true,
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarPinned, setSidebarPinned] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(STORAGE_SIDEBAR_PINNED) === 'true';
    } catch {
      return false;
    }
  });
  const [sidebarHoverOpen, setSidebarHoverOpen] = useState(false);
  const sidebarHoverTimerRef = useRef<number | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [isRefreshingHeader, setIsRefreshingHeader] = useState(false);
  const supabaseLoggedInRef = useRef(false);
  const supabaseTemplatesLoadedForRef = useRef<string | null>(null);
  const [isLoadingTemplates, setIsLoadingTemplates] = useState(false);

  const toggleSidebarPin = useCallback(() => {
    setSidebarPinned((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_SIDEBAR_PINNED, String(next));
      } catch {
        // ignore storage errors
      }
      if (next) {
        setSidebarHoverOpen(false);
        setMobileMenuOpen(false);
      }
      return next;
    });
  }, []);

  const clearSidebarHoverTimer = useCallback(() => {
    if (sidebarHoverTimerRef.current !== null) {
      window.clearTimeout(sidebarHoverTimerRef.current);
      sidebarHoverTimerRef.current = null;
    }
  }, []);

  const openSidebarHover = useCallback(() => {
    clearSidebarHoverTimer();
    setSidebarHoverOpen(true);
  }, [clearSidebarHoverTimer]);

  const scheduleSidebarHoverClose = useCallback(() => {
    clearSidebarHoverTimer();
    sidebarHoverTimerRef.current = window.setTimeout(() => {
      setSidebarHoverOpen(false);
    }, 240);
  }, [clearSidebarHoverTimer]);

  useEffect(() => {
    return () => clearSidebarHoverTimer();
  }, [clearSidebarHoverTimer]);

  useEffect(() => {
    if (!mobileMenuOpen && !sidebarHoverOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        setSidebarHoverOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen, sidebarHoverOpen]);

  // Live print queue & downloaded count
  const [queueItems, setQueueItems] = useState<PrintQueueItem[]>([]);
  const [downloadedCount, setDownloadedCount] = useState(0);
  const [lastQueueSyncedAt, setLastQueueSyncedAt] = useState<Date | null>(null);
  const [queueSoundEnabled, setQueueSoundEnabled] = useState<boolean>(true);
  const [queueToasts, setQueueToasts] = useState<QueueNotificationItem[]>([]);
  const seenQueueKeysRef = useRef<Set<string> | null>(null);
  const queueSoundEnabledRef = useRef(true);
  queueSoundEnabledRef.current = queueSoundEnabled;

  // Certificate config & synced template assets
  const [certConfig, setCertConfig] = useState<CertificateConfig>(DEFAULT_CERT_CONFIG);
  const [memberCardTemplates, setMemberCardTemplates] = useState<MemberCardTemplates>({
    frontDataUrl: null,
    backDataUrl: null,
  });

  // Scan desk state
  const [activeParticipant, setActiveParticipant] = useState<Participant | null>(null);
  const [recentHistory, setRecentHistory] = useState<
    Array<{ participant: Participant; time: string; action: string }>
  >([]);

  // Paginated participant table state (selectable 10/25/50/100 rows/page for 10,000+ scale)
  const [tableItems, setTableItems] = useState<Participant[]>([]);
  const [tableFilter, setTableFilter] = useState<ParticipantFilter>('all');
  const [tablePage, setTablePage] = useState(1);
  const [tablePageSize, setTablePageSize] = useState(25);
  const [tableTotalItems, setTableTotalItems] = useState<number | null>(null);
  const [cursorStack, setCursorStack] = useState<Array<QueryDocumentSnapshot | null>>([null]);
  const [lastCursor, setLastCursor] = useState<QueryDocumentSnapshot | null>(null);
  const [hasMorePages, setHasMorePages] = useState(false);
  const [isLoadingTable, setIsLoadingTable] = useState(false);
  const [isSearchActive, setIsSearchActive] = useState(false);
  const [activeSearchQuery, setActiveSearchQuery] = useState('');
  const isSearchActiveRef = useRef(false);
  isSearchActiveRef.current = isSearchActive;

  // Admin member TTL & region lookup cache so certificates automatically inherit Tempat / Tanggal Lahir & Kecamatan/Kabupaten from Data Anggota
  const [adminMembers, setAdminMembers] = useState<ForkiMember[]>([]);
  const [allCertificates, setAllCertificates] = useState<Participant[]>([]);
  const memberTtlMapRef = useRef<Map<string, string>>(new Map());
  const ttlFetchPromiseRef = useRef<Promise<Map<string, string>> | null>(null);
  const isAdminSessionRef = useRef(false);
  isAdminSessionRef.current = currentMember?.role === 'admin';
  const [ttlMapVersion, setTtlMapVersion] = useState(0);

  const ensureMemberTtlMap = useCallback(async (force = false): Promise<Map<string, string>> => {
    if (!isAdminSessionRef.current) return memberTtlMapRef.current;
    if (!force && memberTtlMapRef.current.size > 0) {
      return memberTtlMapRef.current;
    }
    if (!force && ttlFetchPromiseRef.current) {
      return ttlFetchPromiseRef.current;
    }
    const task = fetchAllForkiMembers(10000)
      .then((members) => {
        setAdminMembers(members);
        const nextMap = buildMemberTtlMap(members);
        memberTtlMapRef.current = nextMap;
        setTtlMapVersion((v) => v + 1);
        return nextMap;
      })
      .catch(() => memberTtlMapRef.current)
      .finally(() => {
        ttlFetchPromiseRef.current = null;
      });
    ttlFetchPromiseRef.current = task;
    return task;
  }, []);

  const refreshAllCertificatesSummary = useCallback(async (eventId: string) => {
    try {
      const all = await fetchAllParticipants(eventId);
      setAllCertificates(all);
    } catch {
      // non-fatal; paginated view still works
    }
  }, []);

  useEffect(() => {
    if (!activeEvent?.eventId || currentMember?.role !== 'admin') return;
    if (
      activeTab === 'participants' ||
      activeTab === 'scan' ||
      activeTab === 'template' ||
      activeTab === 'queue'
    ) {
      void ensureMemberTtlMap(true);
    } else {
      void ensureMemberTtlMap(false);
    }
  }, [activeEvent?.eventId, currentMember?.role, activeTab, ensureMemberTtlMap]);

  useEffect(() => {
    if (!activeEvent?.eventId || activeTab !== 'participants') return;
    void refreshAllCertificatesSummary(activeEvent.eventId);
  }, [activeEvent?.eventId, activeTab, refreshAllCertificatesSummary]);

  const enrichedAllCertificates = useMemo(
    () => enrichParticipantsWithMemberTtl(allCertificates, memberTtlMapRef.current),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allCertificates, ttlMapVersion]
  );

  const enrichedTableItems = useMemo(
    () => enrichParticipantsWithMemberTtl(tableItems, memberTtlMapRef.current),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tableItems, ttlMapVersion]
  );

  const enrichedActiveParticipant = useMemo(
    () =>
      activeParticipant
        ? enrichParticipantWithMemberTtl(activeParticipant, memberTtlMapRef.current)
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeParticipant, ttlMapVersion]
  );

  const enrichedRecentHistory = useMemo(
    () =>
      recentHistory.map((h) => ({
        ...h,
        participant: enrichParticipantWithMemberTtl(h.participant, memberTtlMapRef.current),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recentHistory, ttlMapVersion]
  );

  // Admin-managed officers (non-Gmail) & export
  const [officers, setOfficers] = useState<OfficerDoc[]>([]);
  const [isLoadingOfficers, setIsLoadingOfficers] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isDownloadingAllPdf, setIsDownloadingAllPdf] = useState(false);
  const [pdfExportProgress, setPdfExportProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [bootstrappingAdmin, setBootstrappingAdmin] = useState(false);

  // Modals & printing
  const [confirmState, setConfirmState] = useState<ConfirmDialogState>(CLOSED_CONFIRM);
  const [barcodeModalParticipants, setBarcodeModalParticipants] = useState<Participant[] | null>(
    null
  );
  const [printPayload, setPrintPayload] = useState<PrintPayload | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const [idleWarningMs, setIdleWarningMs] = useState<number | null>(null);

  // Auto-dismiss transient banner
  useEffect(() => {
    if (!statusBanner) return;
    const t = setTimeout(() => setStatusBanner(null), 4500);
    return () => clearTimeout(t);
  }, [statusBanner]);

  // Load event settings & template images once on event activation
  const loadEventTemplateAssets = useCallback(async (eventId: string) => {
    setIsLoadingTemplates(true);
    try {
      const [settings, bg, bgBack, logo, sig1, sig2, cardFront, cardBack] = await Promise.all([
        loadCertificateSettings(eventId).catch(() => null),
        loadTemplateAsset(eventId, 'templateBg').catch(() => null),
        loadTemplateAsset(eventId, 'templateBgBack').catch(() => null),
        loadTemplateAsset(eventId, 'logo').catch(() => null),
        loadTemplateAsset(eventId, 'signature1').catch(() => null),
        loadTemplateAsset(eventId, 'signature2').catch(() => null),
        loadTemplateAsset(eventId, 'memberCardFront').catch(() => null),
        loadTemplateAsset(eventId, 'memberCardBack').catch(() => null),
      ]);
      setCertConfig((prev) => ({
        ...prev,
        ...(settings || {}),
        customBgDataUrl: bg,
        customBgBackDataUrl: bgBack,
        logoDataUrl: logo,
        signature1DataUrl: sig1,
        signature2DataUrl: sig2,
        hasCustomBg: Boolean(bg || settings?.hasCustomBg),
      }));
      setMemberCardTemplates({
        frontDataUrl: cardFront,
        backDataUrl: cardBack,
      });
    } finally {
      setIsLoadingTemplates(false);
    }
  }, []);

  const handleSaveTemplateUpdates = useCallback(
    async ({
      assetChanges,
      nextSettings,
      successMessage,
    }: {
      assetChanges: AssetChange[];
      nextSettings?: CertificateConfig;
      successMessage: string;
    }) => {
      if (!activeEvent) {
        throw new Error('Tidak ada acara aktif untuk menyimpan template.');
      }
      const eventId = activeEvent.eventId;
      const completedChanges: AssetChange[] = [];
      let settingsSaved = false;

      const applyCompletedToState = () => {
        if (completedChanges.length === 0 && !settingsSaved) return;
        const hasCertChange =
          settingsSaved ||
          completedChanges.some(
            (c) => c.assetId !== 'memberCardFront' && c.assetId !== 'memberCardBack'
          );
        if (hasCertChange) {
          setCertConfig((prev) => {
            let mergedCert = prev;
            for (const change of completedChanges) {
              if (change.assetId !== 'memberCardFront' && change.assetId !== 'memberCardBack') {
                mergedCert = mergeSavedAssetIntoState(
                  change.assetId,
                  change.action === 'upsert' ? change.dataUrl : null,
                  mergedCert,
                  memberCardTemplates
                ).certConfig;
              }
            }
            if (settingsSaved && nextSettings) {
              const snap = extractCertSettingsSnapshot(nextSettings);
              mergedCert = {
                ...mergedCert,
                ...snap,
              };
            }
            return mergedCert;
          });
        }
        if (
          completedChanges.some(
            (c) => c.assetId === 'memberCardFront' || c.assetId === 'memberCardBack'
          )
        ) {
          setMemberCardTemplates((prev) => {
            let mergedMember = prev;
            for (const change of completedChanges) {
              if (change.assetId === 'memberCardFront' || change.assetId === 'memberCardBack') {
                mergedMember = mergeSavedAssetIntoState(
                  change.assetId,
                  change.action === 'upsert' ? change.dataUrl : null,
                  certConfig,
                  mergedMember
                ).memberCardTemplates;
              }
            }
            return mergedMember;
          });
        }
      };

      try {
        for (const change of assetChanges) {
          if (change.action === 'upsert' && change.dataUrl) {
            await saveTemplateAsset(eventId, change.assetId, change.dataUrl);
          } else {
            await deleteTemplateAsset(eventId, change.assetId);
          }
          completedChanges.push(change);
        }
        if (nextSettings) {
          await saveCertificateSettings(eventId, nextSettings);
          settingsSaved = true;
        }
        applyCompletedToState();
        setStatusBanner(successMessage);
      } catch (err) {
        // Keep local persisted state synchronized with any step that already succeeded before failure.
        applyCompletedToState();
        throw err;
      }
      if (currentMember) {
        recordAuditLog({
          eventId,
          action: 'template_update',
          actorUid: currentMember.uid,
          actorOfficerId: currentMember.officerId,
          actorName: currentMember.displayName,
          actorRole: currentMember.role,
          targetLabel: 'Template Desain',
          targetId: eventId,
          summary: successMessage,
        });
      }
    },
    [activeEvent, certConfig, memberCardTemplates, currentMember]
  );

  const openEventWorkspace = useCallback(
    async (eventId: string, signedInUser: User) => {
      setGateBusy(true);
      setGateError(null);
      try {
        const ev = await getEventDoc(eventId);
        if (!ev) {
          setGateError(`Acara "${eventId}" tidak ditemukan. Periksa kembali Kode Acara.`);
          return;
        }
        const member = await getMemberDoc(eventId, signedInUser.uid);
        const registeredAdmin =
          isBootstrappedAdminEmail(signedInUser.email) ||
          (await isActiveRegisteredAdmin(signedInUser.uid));
        const isSuperOrOwner = registeredAdmin || ev.ownerId === signedInUser.uid;

        if (member && member.active) {
          setCurrentMember(member);
          setActiveEvent(ev);
          setPendingMember(null);
          const savedNav = readSavedNavState();
          setActiveTab(resolveTabForRole(savedNav, member.role));
          if (savedNav) {
            setTemplateSubTab(savedNav.templateSubTab);
            setSettingsSubTab(savedNav.settingsSubTab);
          }
        } else if (isSuperOrOwner) {
          // Ensure owner/superadmin always has an active profile object in memory
          const adminMember: MemberDoc = member || {
            uid: signedInUser.uid,
            officerId: 'ADMIN01',
            displayName: signedInUser.displayName || signedInUser.email?.split('@')[0] || 'Admin',
            email: signedInUser.email || '',
            role: 'admin',
            active: true,
            createdAt: null,
            updatedAt: null,
          };
          setCurrentMember(adminMember);
          setActiveEvent(ev);
          setPendingMember(null);
          const savedNav = readSavedNavState();
          setActiveTab(resolveTabForRole(savedNav, adminMember.role));
          if (savedNav) {
            setTemplateSubTab(savedNav.templateSubTab);
            setSettingsSubTab(savedNav.settingsSubTab);
          }
        } else if (member && !member.active) {
          setPendingMember(member);
          setPendingEventId(eventId);
          setPendingEventTitle(ev.title);
          return;
        } else {
          setPendingEventId(eventId);
          setPendingEventTitle(ev.title);
          setGateError('Isi ID Panitia dan Nama Petugas lalu klik Masuk / Minta Akses Acara.');
          return;
        }

        if (isSuperOrOwner && ev.totalParticipants === 0) {
          const seedFlag = `sertifikat_in_seeded_demo_${eventId}`;
          let alreadySeeded = false;
          try {
            alreadySeeded = localStorage.getItem(seedFlag) === '1';
          } catch {
            alreadySeeded = true;
          }
          if (!alreadySeeded) {
            try {
              await seedDemoParticipants(eventId);
              localStorage.setItem(seedFlag, '1');
              const refreshedEv = await getEventDoc(eventId);
              if (refreshedEv) setActiveEvent(refreshedEv);
              setStatusBanner(
                '2 peserta contoh (PST001 Budi Santoso & PST002 Siti Rahmawati) otomatis ditambahkan untuk uji coba.'
              );
            } catch {
              // non-fatal; Admin can also add via button in Data & Laporan
            }
          }
        }

        try {
          localStorage.setItem(STORAGE_LAST_EVENT, eventId);
        } catch {
          // ignore
        }
        await loadEventTemplateAssets(eventId);
      } catch (err) {
        setGateError(err instanceof Error ? err.message : 'Gagal membuka acara.');
      } finally {
        setGateBusy(false);
      }
    },
    [loadEventTemplateAssets]
  );

  const syncSupabasePortalConfig = useCallback(async () => {
    if (!isSupabaseMode()) return;
    try {
      const cfg = await callSupabaseRpc<{
        portalQrCode?: string;
        portalQrLabel?: string;
        showPortalButton?: boolean;
        showDownloadBarcode?: boolean;
      }>('forki_get_portal_config');
      if (!cfg) return;
      const nextCode =
        typeof cfg.portalQrCode === 'string'
          ? normalizePortalQrCode(cfg.portalQrCode, true)
          : 'FORKI-JEPARA';
      const nextLabel = resolvePortalQrLabel(
        typeof cfg.portalQrLabel === 'string' ? cfg.portalQrLabel : 'FORKI JEPARA',
        'FORKI JEPARA',
        'FORKI JEPARA'
      );
      setPortalQrCode(nextCode);
      setPortalQrLabel(nextLabel);
      setDefaultEventTitle(nextLabel);
      if (typeof cfg.showPortalButton === 'boolean') {
        setShowPortalButton(cfg.showPortalButton);
        try {
          window.localStorage.setItem('forki_show_portal_button', String(cfg.showPortalButton));
        } catch {
          // ignore
        }
      }
      if (typeof cfg.showDownloadBarcode === 'boolean') {
        setShowDownloadBarcode(cfg.showDownloadBarcode);
        try {
          window.localStorage.setItem(
            'forki_show_download_barcode',
            String(cfg.showDownloadBarcode)
          );
        } catch {
          // ignore
        }
      }
    } catch {
      // non-fatal fallback to initial defaults
    }
  }, []);

  // Live real-time listener on global app config (/config/app or Supabase forki_settings)
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('event');
    const urlSlug = fromUrl ? sanitizeEventSlug(fromUrl) : '';
    if (urlSlug) {
      setDefaultEventId(urlSlug);
      setPendingEventId(urlSlug);
    } else if (isSupabaseMode()) {
      setDefaultEventId(DEFAULT_SUPABASE_EVENT_ID);
      setPendingEventId(DEFAULT_SUPABASE_EVENT_ID);
    }
    if (isSupabaseMode()) {
      void syncSupabasePortalConfig();
      return;
    }
    const unsub = subscribeAppConfig((cfg) => {
      if (!cfg) return;
      if (!urlSlug && cfg.defaultEventId) {
        setDefaultEventId(cfg.defaultEventId);
        setPendingEventId(cfg.defaultEventId);
      }
      const rawTitle = (cfg.defaultEventTitle || '').trim();
      setDefaultEventTitle(
        rawTitle === 'Acara Sertifikat Utama' ? 'Scan Barcode Anggota' : rawTitle
      );
      setPortalQrCode(cfg.portalQrCode || '');
      const rawQrLabel = (cfg.portalQrLabel || '').trim();
      setPortalQrLabel(
        rawQrLabel === 'Acara Sertifikat Utama' ? 'Scan Barcode Anggota' : rawQrLabel
      );
      if (typeof cfg.showPortalButton === 'boolean') {
        setShowPortalButton(cfg.showPortalButton);
      }
      if (typeof cfg.showDownloadBarcode === 'boolean') {
        setShowDownloadBarcode(cfg.showDownloadBarcode);
      }
    });
    return unsub;
  }, [syncSupabasePortalConfig]);

  // Auth listener: Supabase session in memory (self-hosted mode) or Firebase Auth
  useEffect(() => {
    if (isSupabaseMode()) {
      const unsub = subscribeSupabaseAdmin((admin) => {
        setAuthReady(true);
        if (admin) {
          const fakeUser = {
            uid: admin.uid,
            email: admin.email,
            displayName: admin.displayName,
            emailVerified: true,
            isAnonymous: false,
            providerData: [
              {
                providerId: 'password',
                uid: admin.uid,
                email: admin.email,
                displayName: admin.displayName,
                phoneNumber: null,
                photoURL: null,
              },
            ],
          } as unknown as User;
          const virtualEvent: EventDoc = {
            eventId: 'acara-utama',
            title: portalQrLabel || 'FORKI JEPARA',
            ownerId: admin.uid,
            totalParticipants: 0,
            printedCount: 0,
            downloadedCount: 0,
            printQueueCount: 0,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          const virtualMember: MemberDoc = {
            uid: admin.uid,
            officerId: 'ADMIN',
            displayName: admin.displayName,
            email: admin.email,
            role: 'admin',
            active: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          setUser(fakeUser);
          setActiveEvent(virtualEvent);
          setCurrentMember(virtualMember);
          setOwnedEvents([virtualEvent]);
          setPendingMember(null);
          setGateError(null);
          setBootstrappingAdmin(false);
          if (!supabaseLoggedInRef.current) {
            supabaseLoggedInRef.current = true;
            const savedNav = readSavedNavState();
            setActiveTab(resolveTabForRole(savedNav, 'admin'));
            if (savedNav) {
              setTemplateSubTab(savedNav.templateSubTab);
              setSettingsSubTab(savedNav.settingsSubTab);
            }
          }
        } else {
          supabaseLoggedInRef.current = false;
          supabaseTemplatesLoadedForRef.current = null;
          setUser(null);
          setActiveEvent(null);
          setCurrentMember(null);
          setPendingMember(null);
          setOwnedEvents([]);
          setCertConfig(DEFAULT_CERT_CONFIG);
          setMemberCardTemplates({ frontDataUrl: null, backDataUrl: null });
          setBootstrappingAdmin(false);
        }
      });
      return unsub;
    }

    const unsub = onAuthStateChanged(auth, (signedInUser) => {
      setUser(signedInUser);
      setAuthReady(true);
      if (signedInUser) {
        void (async () => {
          setBootstrappingAdmin(true);
          setGateError(null);
          try {
            const registeredAdmin =
              isBootstrappedAdminEmail(signedInUser.email) ||
              (await isActiveRegisteredAdmin(signedInUser.uid));
            const events = await listOwnedEvents(signedInUser, registeredAdmin);
            setOwnedEvents(events);
            const fromUrl = new URLSearchParams(window.location.search).get('event');
            const cachedSlug = localStorage.getItem(STORAGE_LAST_EVENT) || '';
            let initialSlug = fromUrl
              ? sanitizeEventSlug(fromUrl)
              : cachedSlug || (events[0]?.eventId || '');

            if (initialSlug && !fromUrl) {
              const checkEv = await getEventDoc(initialSlug);
              if (!checkEv) {
                initialSlug = events[0]?.eventId || '';
              }
            }

            // Auto-create starter event for bootstrapped/registered Admin on very first login so ALL Admin menus open immediately
            if (!initialSlug && registeredAdmin) {
              const starterSlug = 'acara-utama';
              const existingStarter = await getEventDoc(starterSlug);
              const ev = existingStarter
                ? existingStarter
                : await createEventWithOwner(starterSlug, 'Scan Barcode Anggota', signedInUser, 'ADMIN01');
              setOwnedEvents([ev]);
              initialSlug = ev.eventId;
              setDefaultEventId(ev.eventId);
              setDefaultEventTitle(ev.title);
            }

            if (initialSlug) {
              await openEventWorkspace(initialSlug, signedInUser);
            }
          } catch (err) {
            const rawMsg = err instanceof Error ? err.message : '';
            const isOfflineErr =
              /offline|unavailable|could not reach|failed to get document|network/i.test(rawMsg);
            setGateError(
              isOfflineErr
                ? 'Koneksi ke server Firestore sedang terganggu atau timeout (client offline). Periksa koneksi internet Anda lalu coba muat ulang halaman.'
                : err instanceof Error
                  ? 'Akun ini belum memiliki izin Admin pada database. Pastikan email akun terdaftar sebagai Admin.'
                  : 'Gagal memuat data acara.'
            );
          } finally {
            setBootstrappingAdmin(false);
          }
        })();
      } else {
        setActiveEvent(null);
        setCurrentMember(null);
        setPendingMember(null);
        setOwnedEvents([]);
      }
    });
    return unsub;
  }, [openEventWorkspace, loadEventTemplateAssets]);

  // Automatically load saved certificate & KTA templates on login/reload in Supabase mode
  useEffect(() => {
    if (!isSupabaseMode() || !activeEvent?.eventId || !currentMember) return;
    const key = `${currentMember.uid}:${activeEvent.eventId}`;
    if (supabaseTemplatesLoadedForRef.current === key) return;
    supabaseTemplatesLoadedForRef.current = key;
    void loadEventTemplateAssets(activeEvent.eventId);
  }, [activeEvent?.eventId, currentMember, loadEventTemplateAssets]);

  // Real-time lightweight listener on 1 single event doc (totalParticipants & printedCount)
  useEffect(() => {
    if (isSupabaseMode() || !activeEvent?.eventId) return;
    const unsub = subscribeEvent(activeEvent.eventId, (updated) => {
      if (updated) setActiveEvent(updated);
    });
    return unsub;
  }, [activeEvent?.eventId]);

  // Reset new-queue tracker when switching event/session
  useEffect(() => {
    seenQueueKeysRef.current = null;
    setQueueToasts([]);
  }, [activeEvent?.eventId]);

  // Real-time waiting Print Queue listener (Firebase snapshot + BroadcastChannel + adaptive Supabase polling)
  useEffect(() => {
    if (!activeEvent?.eventId || !currentMember) {
      setQueueItems([]);
      setLastQueueSyncedAt(null);
      setQueueToasts([]);
      return;
    }
    const isOperatorFocusTab = activeTab === 'queue' || activeTab === 'scan';
    const unsub = subscribePrintQueueWaiting(
      activeEvent.eventId,
      (list) => {
        const newlyArrived = detectNewQueueItems(seenQueueKeysRef.current, list);
        seenQueueKeysRef.current = new Set(list.map((i) => i.barcodeKey));
        setQueueItems(list);
        if (newlyArrived.length > 0) {
          if (queueSoundEnabledRef.current) {
            playQueueArrivalSound();
          }
          const incomingToasts = newlyArrived.map((item) => formatQueueNotification(item));
          setQueueToasts((prev) => enqueueQueueToasts(prev, incomingToasts));
        }
      },
      () => {},
      {
        fastPolling: isOperatorFocusTab,
        onSync: (syncedAt) => setLastQueueSyncedAt(syncedAt),
      }
    );
    return unsub;
  }, [activeEvent?.eventId, currentMember, refreshNonce, activeTab]);

  // Strict RBAC guard: redirect any admin-only tab immediately for operator/panitia accounts
  useEffect(() => {
    if (currentMember && !isTabAllowedForRole(activeTab, currentMember.role)) {
      setActiveTab('queue');
    }
  }, [currentMember, activeTab]);

  const refreshDownloadedStats = useCallback(async (eventId: string) => {
    if (isSupabaseMode()) {
      const stats = await recountEventTotals(eventId);
      setDownloadedCount(stats.downloadedCount);
      setActiveEvent((prev) =>
        prev
          ? {
              ...prev,
              totalParticipants: stats.totalParticipants,
              printedCount: stats.printedCount,
              downloadedCount: stats.downloadedCount,
              printQueueCount: stats.printQueueCount,
            }
          : prev
      );
    } else {
      const count = await fetchDownloadedCount(eventId);
      setDownloadedCount(count);
    }
  }, []);

  useEffect(() => {
    if (!activeEvent?.eventId || !currentMember) return;
    if (isSupabaseMode() || activeTab === 'queue' || activeTab === 'participants') {
      void refreshDownloadedStats(activeEvent.eventId);
    }
  }, [activeEvent?.eventId, currentMember, activeTab, refreshDownloadedStats]);

  // Load paginated participants when viewing Data Sertifikat tab
  const loadPage = useCallback(
    async (
      eventId: string,
      filter: ParticipantFilter,
      cursor: QueryDocumentSnapshot | null,
      pageNum: number,
      pageSize = tablePageSize
    ) => {
      setIsLoadingTable(true);
      setIsSearchActive(false);
      setActiveSearchQuery('');
      try {
        const offset = isSupabaseMode() ? Math.max(0, (pageNum - 1) * pageSize) : 0;
        const res = await fetchParticipantsPage(eventId, {
          filter,
          pageSize,
          cursor,
          offset,
        });
        setTableItems(res.items);
        setLastCursor(res.lastCursor);
        setHasMorePages(res.hasMore);
        setTableTotalItems(typeof res.totalCount === 'number' ? res.totalCount : null);
        setTablePage(pageNum);
      } catch (err) {
        setStatusBanner(err instanceof Error ? err.message : 'Gagal memuat daftar sertifikat.');
      } finally {
        setIsLoadingTable(false);
      }
    },
    [tablePageSize]
  );

  useEffect(() => {
    if (!activeEvent?.eventId) return;
    if (activeTab === 'participants') {
      if (isSearchActiveRef.current) return;
      setCursorStack([null]);
      void loadPage(activeEvent.eventId, tableFilter, null, 1, tablePageSize);
    } else if (
      activeTab === 'template' &&
      templateSubTab === 'certificate' &&
      tableItems.length === 0 &&
      allCertificates.length === 0 &&
      !isLoadingTable
    ) {
      void loadPage(activeEvent.eventId, 'all', null, 1, tablePageSize);
    }
  }, [
    activeEvent?.eventId,
    activeTab,
    templateSubTab,
    tableFilter,
    tablePageSize,
    tableItems.length,
    allCertificates.length,
    isLoadingTable,
    loadPage,
  ]);

  const refreshOfficers = useCallback(async () => {
    if (isSupabaseMode() || !activeEvent?.eventId || currentMember?.role !== 'admin') return;
    setIsLoadingOfficers(true);
    try {
      const list = await listOfficers(activeEvent.eventId);
      setOfficers(list);
    } finally {
      setIsLoadingOfficers(false);
    }
  }, [activeEvent?.eventId, currentMember?.role]);

  useEffect(() => {
    if (activeTab === 'officers' && currentMember?.role === 'admin' && activeEvent?.eventId) {
      void refreshOfficers();
    }
  }, [activeTab, currentMember?.role, activeEvent?.eventId, refreshOfficers]);

  const handleExportCsv = useCallback(async () => {
    if (!activeEvent?.eventId) return;
    setIsExporting(true);
    try {
      const [all, ttlMap] = await Promise.all([
        fetchAllParticipants(activeEvent.eventId),
        ensureMemberTtlMap(),
      ]);
      const csv = buildCertificatesCsvText(enrichParticipantsWithMemberTtl(all, ttlMap));
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Data_Sertifikat_${activeEvent.eventId}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusBanner('Daftar seluruh sertifikat (.csv) berhasil diunduh.');
    } finally {
      setIsExporting(false);
    }
  }, [activeEvent?.eventId, ensureMemberTtlMap]);

  const handleExportCertificatesXlsx = useCallback(async () => {
    if (!activeEvent?.eventId) return;
    setIsExporting(true);
    try {
      const [all, ttlMap] = await Promise.all([
        fetchAllParticipants(activeEvent.eventId),
        ensureMemberTtlMap(),
      ]);
      const enriched = enrichParticipantsWithMemberTtl(all, ttlMap);
      const bytes = buildCertificatesXlsxBytes(enriched);
      triggerXlsxDownload(bytes, `Data_Sertifikat_${activeEvent.eventId}.xlsx`);
      setStatusBanner(
        `Daftar seluruh sertifikat (${enriched.length.toLocaleString('id-ID')} baris) berhasil diekspor ke Excel (.xlsx).`
      );
    } catch {
      setStatusBanner('Gagal mengekspor Data Sertifikat ke Excel (.xlsx).');
    } finally {
      setIsExporting(false);
    }
  }, [activeEvent?.eventId, ensureMemberTtlMap]);

  const handleDownloadAllCertificatesPdf = useCallback(async () => {
    if (!activeEvent?.eventId || isDownloadingAllPdf) return;
    setIsDownloadingAllPdf(true);
    setPdfExportProgress(null);
    try {
      const [all, ttlMap] = await Promise.all([
        fetchAllParticipants(activeEvent.eventId),
        ensureMemberTtlMap(),
      ]);
      const enriched = enrichParticipantsWithMemberTtl(all, ttlMap);
      if (!enriched.length) {
        setStatusBanner('Belum ada data sertifikat untuk diunduh sebagai PDF.');
        return;
      }
      setPdfExportProgress({ done: 0, total: enriched.length });
      const filename = await downloadAllCertificatesPdf(certConfig, enriched, {
        eventId: activeEvent.eventId,
        onProgress: (done, total) => setPdfExportProgress({ done, total }),
      });
      setStatusBanner(
        `Berhasil mengunduh ${enriched.length.toLocaleString('id-ID')} sertifikat dalam 1 file PDF A4 (${filename}).`
      );
    } catch (err) {
      setStatusBanner(
        err instanceof Error
          ? err.message
          : 'Gagal membuat file PDF A4 seluruh sertifikat.'
      );
    } finally {
      setIsDownloadingAllPdf(false);
      setPdfExportProgress(null);
    }
  }, [activeEvent?.eventId, certConfig, ensureMemberTtlMap, isDownloadingAllPdf]);

  // Persist active tab & sub-tab in sessionStorage while signed into the workspace
  useEffect(() => {
    if (!user || !activeEvent || !currentMember) return;
    writeSavedNavState({ activeTab, templateSubTab, settingsSubTab });
  }, [user, activeEvent, currentMember, activeTab, templateSubTab, settingsSubTab]);

  // Auth actions
  const handleSignIn = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    clearSavedNavState();
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthNotice(formatAuthError(err));
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleLoginAdminPassword = async (username: string, password: string) => {
    setAuthNotice(null);
    clearSavedNavState();
    try {
      await signInWithAdminPassword(username, password);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/operation-not-allowed') {
        throw new Error(
          'Fitur login ID & Password belum diaktifkan di server autentikasi. Hubungi pengelola sistem.'
        );
      }
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/user-not-found' ||
        code === 'auth/wrong-password'
      ) {
        throw new Error('ID Admin atau Password salah. Silakan periksa kembali.');
      }
      if (code === 'auth/too-many-requests') {
        throw new Error('Terlalu banyak percobaan login. Tunggu sebentar lalu coba lagi.');
      }
      throw new Error(err instanceof Error ? err.message : 'Gagal masuk sebagai Admin.');
    }
  };

  const handleSignOut = useCallback(async (options?: { notice?: string }) => {
    if (isSupabaseMode() || auth?.currentUser) {
      await signOutUser().catch(() => undefined);
    }
    clearSavedNavState();
    supabaseLoggedInRef.current = false;
    supabaseTemplatesLoadedForRef.current = null;
    seenQueueKeysRef.current = null;
    memberTtlMapRef.current = new Map();
    setIdleWarningMs(null);
    setUser(null);
    setActiveTab('members');
    setTemplateSubTab('member');
    setSettingsSubTab('qr');
    setActiveEvent(null);
    setCurrentMember(null);
    setPendingMember(null);
    setOwnedEvents([]);
    setOfficers([]);
    setQueueItems([]);
    setQueueToasts([]);
    setLastQueueSyncedAt(null);
    setTableItems([]);
    setAllCertificates([]);
    setAdminMembers([]);
    setActiveParticipant(null);
    setRecentHistory([]);
    setCertConfig(DEFAULT_CERT_CONFIG);
    setMemberCardTemplates({ frontDataUrl: null, backDataUrl: null });
    if (options?.notice) {
      setAuthNotice(options.notice);
    }
    if (isSupabaseMode()) {
      void syncSupabasePortalConfig();
    }
  }, [syncSupabasePortalConfig]);

  // Automatic idle session timeout (30 min) with 2-minute warning & sleep/tab-return check
  useEffect(() => {
    if (!user) {
      setIdleWarningMs(null);
      return;
    }
    const restoredActivity = isSupabaseMode() ? getSupabaseSessionLastActivity() : null;
    lastActivityRef.current = restoredActivity ?? Date.now();
    let lastRecorded = lastActivityRef.current;

    const markActive = () => {
      const now = Date.now();
      if (now - lastRecorded < 5000) return;
      lastRecorded = now;
      lastActivityRef.current = now;
      if (isSupabaseMode()) {
        touchSupabaseSessionActivity(now);
      }
      setIdleWarningMs((prev) => (prev !== null ? null : prev));
    };

    const checkSession = () => {
      const now = Date.now();
      if (hasSessionTimedOut(lastActivityRef.current, now, IDLE_TIMEOUT_MS)) {
        void handleSignOut({ notice: SESSION_IDLE_EXPIRED_MESSAGE });
        return;
      }
      if (shouldShowIdleWarning(lastActivityRef.current, now, IDLE_TIMEOUT_MS)) {
        setIdleWarningMs(getRemainingSessionMs(lastActivityRef.current, now, IDLE_TIMEOUT_MS));
      } else {
        setIdleWarningMs((prev) => (prev !== null ? null : prev));
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkSession();
      }
    };

    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    for (const evt of events) {
      window.addEventListener(evt, markActive, { passive: true });
    }
    window.addEventListener('focus', checkSession);
    document.addEventListener('visibilitychange', handleVisibility);
    const timerId = window.setInterval(checkSession, IDLE_CHECK_INTERVAL_MS);

    return () => {
      for (const evt of events) {
        window.removeEventListener(evt, markActive);
      }
      window.removeEventListener('focus', checkSession);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(timerId);
    };
  }, [user, handleSignOut]);

  // Event gate actions
  const handleCreateEvent = async (slug: string, title: string, officerId: string) => {
    if (!user) return;
    setGateBusy(true);
    setGateError(null);
    try {
      const ev = await createEventWithOwner(slug, title, user, officerId);
      setOwnedEvents((prev) => [ev, ...prev]);
      await openEventWorkspace(ev.eventId, user);
      setActiveTab('settings');
      setStatusBanner(`Acara "${ev.title}" siap digunakan. Impor CSV peserta atau unggah template.`);
    } catch (err) {
      setGateError(err instanceof Error ? err.message : 'Gagal membuat acara.');
    } finally {
      setGateBusy(false);
    }
  };

  const handleRequestJoin = async (slug: string, officerId: string, displayName: string) => {
    if (!user) return;
    setGateBusy(true);
    setGateError(null);
    try {
      const ev = await getEventDoc(slug);
      if (!ev) {
        setGateError(`Acara "${slug}" tidak ditemukan.`);
        return;
      }
      const existing = await getMemberDoc(slug, user.uid);
      const registeredAdmin =
        isBootstrappedAdminEmail(user.email) || (await isActiveRegisteredAdmin(user.uid));
      if (existing?.active || registeredAdmin || ev.ownerId === user.uid) {
        await openEventWorkspace(slug, user);
        return;
      }
      if (existing && !existing.active) {
        setPendingMember(existing);
        setPendingEventId(slug);
        setPendingEventTitle(ev.title);
        return;
      }
      const created = await requestJoinEvent(slug, officerId, displayName, user);
      setPendingMember(created);
      setPendingEventId(slug);
      setPendingEventTitle(ev.title);
    } catch (err) {
      setGateError(err instanceof Error ? err.message : 'Gagal meminta akses acara.');
    } finally {
      setGateBusy(false);
    }
  };

  // Printing helper
  const triggerPrint = useCallback((payload: PrintPayload) => {
    setPrintPayload(payload);
    document.body.classList.add('printing-active');
    if (payload.type === 'certificate') {
      document.body.classList.add('printing-certificate');
      document.body.classList.toggle(
        'printing-certificate-portrait',
        payload.orientation === 'portrait'
      );
      document.body.classList.remove('printing-cards');
    } else {
      document.body.classList.add('printing-cards');
      document.body.classList.remove('printing-certificate', 'printing-certificate-portrait');
    }
    const cleanup = () => {
      document.body.classList.remove(
        'printing-active',
        'printing-certificate',
        'printing-certificate-portrait',
        'printing-cards'
      );
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    setTimeout(() => {
      window.print();
      setTimeout(cleanup, 1200);
    }, 320);
  }, []);

  const executeMarkPrinted = async (participant: Participant) => {
    if (!activeEvent || !currentMember) return;
    const updated = await markParticipantPrinted(activeEvent.eventId, participant, currentMember);
    setActiveParticipant(updated);
    setTableItems((prev) =>
      prev.map((item) => (item.barcodeKey === updated.barcodeKey ? updated : item))
    );
    setAllCertificates((prev) =>
      prev.map((item) => (item.barcodeKey === updated.barcodeKey ? updated : item))
    );
    setQueueItems((prev) => prev.filter((item) => item.barcodeKey !== updated.barcodeKey));
    if (isSupabaseMode()) {
      void refreshDownloadedStats(activeEvent.eventId);
    }
    setRecentHistory((prev) => [
      {
        participant: updated,
        time: formatIndonesianTimestamp(new Date()).split(' ')[1] || '',
        action: 'Dicetak',
      },
      ...prev.slice(0, 14),
    ]);
    recordAuditLog({
      eventId: activeEvent.eventId,
      action: 'print',
      actorUid: currentMember.uid,
      actorOfficerId: currentMember.officerId,
      actorName: currentMember.displayName,
      actorRole: currentMember.role,
      targetLabel: updated.name,
      targetId: updated.certificateNumber || updated.barcode,
      summary: `Mencetak sertifikat "${updated.name}" (${updated.certificateNumber || updated.barcode}) · cetakan ke-${updated.printCount}`,
    });
    setStatusBanner(`"${updated.name}" tercatat sudah dicetak oleh ${currentMember.officerId}.`);
  };

  const requestMarkPrinted = useCallback(
    (participant: Participant) => {
      if (!activeEvent || !currentMember) return;
      setConfirmState({
        isOpen: true,
        title: participant.isPrinted ? 'Catat Cetak Ulang?' : 'Catat Sudah Dicetak?',
        description: `Simpan catatan cetak sertifikat untuk peserta ini ke database cloud.`,
        details: [
          `Peserta: ${participant.name} (${participant.barcode})`,
          `Petugas: ${currentMember.officerId} (${currentMember.displayName})`,
          participant.isPrinted
            ? `Jumlah cetak akan bertambah menjadi ${participant.printCount + 1}x`
            : 'Status berubah menjadi Sudah Dicetak',
        ],
        confirmLabel: 'Simpan Catatan',
        tone: 'primary',
        onConfirm: () => executeMarkPrinted(participant),
      });
    },
    [activeEvent, currentMember] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const handlePrintCertificate = useCallback(
    (dataUrl: string, participant: Participant) => {
      void resolveCertificateOrientation(certConfig).then((orientation) => {
        triggerPrint({
          type: 'certificate',
          dataUrl,
          participantName: participant.name,
          orientation,
        });
        setTimeout(() => requestMarkPrinted(participant), 900);
      });
    },
    [certConfig, triggerPrint, requestMarkPrinted]
  );

  // Public Portal Peserta renders immediately without requiring login
  if (portalMode) {
    return (
      <ParticipantPortal
        initialEventId={pendingEventId || defaultEventId}
        initialCode={portalInitialCode}
        autoStartCamera={portalAutoCamera}
        portalQrLabel={portalQrLabel}
        onGoToCommitteeLogin={() => {
          setPortalInitialCode('');
          setPortalAutoCamera(false);
          setPortalMode(false);
        }}
      />
    );
  }

  // Loading & auth gates
  if (!authReady || (user && bootstrappingAdmin && !activeEvent)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] text-slate-600">
        <div className="flex items-center gap-2.5 text-sm font-medium">
          <Loader2 className="h-4 w-4 animate-spin text-[#1E3A5F]" aria-hidden="true" />
          {bootstrappingAdmin ? 'Menyiapkan menu Admin…' : 'Memeriksa sesi…'}
        </div>
      </div>
    );
  }

  // Not logged in as Admin → show Forki.JE landing & Admin login screen
  if (!user) {
    return (
      <AuthLanding
        defaultEventId={defaultEventId}
        defaultEventTitle={defaultEventTitle}
        portalQrCode={portalQrCode}
        portalQrLabel={portalQrLabel}
        showPortalButton={showPortalButton}
        showDownloadBarcode={showDownloadBarcode}
        onSignInAdmin={handleSignIn}
        onLoginAdminPassword={handleLoginAdminPassword}
        onOpenPortal={(opts) => {
          if (opts?.eventId) setPendingEventId(sanitizeEventSlug(opts.eventId));
          setPortalInitialCode(opts?.code || '');
          setPortalAutoCamera(Boolean(opts?.autoCamera));
          setPortalMode(true);
        }}
        isSigningIn={isSigningIn}
        notice={authNotice}
      />
    );
  }

  if (user && (!activeEvent || !currentMember)) {
    return (
      <EventGate
        user={user}
        ownedEvents={ownedEvents}
        initialEventId={pendingEventId || defaultEventId}
        pendingMember={pendingMember}
        pendingEventTitle={pendingEventTitle}
        isBusy={gateBusy}
        error={gateError}
        onSelectEvent={(slug) => openEventWorkspace(slug, user)}
        onCreateEvent={handleCreateEvent}
        onRequestJoin={handleRequestJoin}
        onCheckPendingStatus={() => openEventWorkspace(pendingEventId, user)}
        onSignOut={handleSignOut}
      />
    );
  }

  if (!activeEvent || !currentMember) return null;

  const isAdmin = currentMember.role === 'admin';
  const visibleNavItems = NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin);
  const activeTemplateSubLabel =
    TEMPLATE_SUB_ITEMS.find((sub) => sub.id === templateSubTab)?.label || '';
  const activeSettingsSubLabel =
    SETTINGS_SUB_ITEMS.find((sub) => sub.id === settingsSubTab)?.label || '';
  const activeNavLabel =
    activeTab === 'template'
      ? `Template · ${activeTemplateSubLabel}`
      : activeTab === 'settings'
        ? `Pengaturan · ${activeSettingsSubLabel}`
        : visibleNavItems.find((n) => n.id === activeTab)?.label || '';

  const toggleGroup = (group: NavGroup) => {
    setExpandedGroups((prev) => ({ ...prev, [group]: !prev[group] }));
  };

  const renderSidebarNav = (closeOnSelect: boolean) => (
    <nav className="flex-1 space-y-2 overflow-y-auto px-3 py-4" aria-label="Menu utama">
      {(['FORKI JEPARA', 'Sertifikat Lomba', 'Template', 'Pengaturan Sistem'] as NavGroup[]).map((group) => {
        if (!isNavGroupAllowedForRole(group, currentMember.role)) return null;

        const isTemplateGroup = group === 'Template';
        const isSettingsGroup = group === 'Pengaturan Sistem';
        const items = visibleNavItems.filter((item) => item.group === group);
        if (!isTemplateGroup && !isSettingsGroup && !items.length) return null;

        const isGroupExpanded = expandedGroups[group];
        const hasActiveChild = isTemplateGroup
          ? activeTab === 'template'
          : isSettingsGroup
            ? activeTab === 'settings'
            : items.some((item) => item.id === activeTab);

        return (
          <div key={group} className="space-y-1">
            <button
              type="button"
              onClick={() => toggleGroup(group)}
              aria-expanded={isGroupExpanded}
              className={`flex w-full items-center justify-between rounded px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider transition-colors ${
                hasActiveChild
                  ? 'text-[#EAB308] hover:bg-white/5'
                  : 'text-neutral-500 hover:bg-white/5 hover:text-neutral-200'
              }`}
            >
              <span>{group}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                  isGroupExpanded ? 'rotate-0' : '-rotate-90'
                }`}
                aria-hidden="true"
              />
            </button>

            <AnimatePresence initial={false}>
            {isGroupExpanded && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-0.5 overflow-hidden pt-0.5"
              >
                {isTemplateGroup
                  ? TEMPLATE_SUB_ITEMS.map((sub) => {
                      const SubIcon = sub.icon;
                      const active = activeTab === 'template' && templateSubTab === sub.id;
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => {
                            setActiveTab('template');
                            setTemplateSubTab(sub.id);
                            if (closeOnSelect) {
                              setMobileMenuOpen(false);
                              setSidebarHoverOpen(false);
                            }
                          }}
                          className={`flex w-full items-center gap-2.5 rounded px-3 py-2 text-sm font-medium transition-colors duration-150 whitespace-nowrap ${
                            active
                              ? 'bg-[#23272D] text-white'
                              : 'text-neutral-300 hover:bg-white/8 hover:text-white'
                          }`}
                        >
                          <SubIcon
                            className={`h-4 w-4 shrink-0 ${active ? 'text-[#EAB308]' : 'text-neutral-400'}`}
                            aria-hidden="true"
                          />
                          <span>{sub.label}</span>
                        </button>
                      );
                    })
                  : isSettingsGroup
                    ? SETTINGS_SUB_ITEMS.map((sub) => {
                        const SubIcon = sub.icon;
                        const active = activeTab === 'settings' && settingsSubTab === sub.id;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => {
                              setActiveTab('settings');
                              setSettingsSubTab(sub.id);
                              if (closeOnSelect) {
                                setMobileMenuOpen(false);
                                setSidebarHoverOpen(false);
                              }
                            }}
                            className={`flex w-full items-center gap-2.5 rounded px-3 py-2 text-sm font-medium transition-colors duration-150 whitespace-nowrap ${
                              active
                                ? 'bg-[#23272D] text-white'
                                : 'text-neutral-300 hover:bg-white/8 hover:text-white'
                            }`}
                          >
                            <SubIcon
                              className={`h-4 w-4 shrink-0 ${active ? 'text-[#EAB308]' : 'text-neutral-400'}`}
                              aria-hidden="true"
                            />
                            <span>{sub.label}</span>
                          </button>
                        );
                      })
                    : items.map((item) => {
                        const Icon = item.icon;
                        const active = activeTab === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setActiveTab(item.id);
                              if (closeOnSelect) {
                                setMobileMenuOpen(false);
                                setSidebarHoverOpen(false);
                              }
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded px-3 py-2 text-sm font-medium transition-colors duration-150 whitespace-nowrap ${
                              active
                                ? 'bg-[#23272D] text-white'
                                : 'text-neutral-300 hover:bg-white/8 hover:text-white'
                            }`}
                          >
                            <span className="flex items-center gap-2.5">
                              <Icon
                                className={`h-4 w-4 shrink-0 ${
                                  active ? 'text-[#EAB308]' : 'text-neutral-400'
                                }`}
                                aria-hidden="true"
                              />
                              <span>{item.label}</span>
                            </span>
                            {item.id === 'queue' && queueItems.length > 0 && (
                              <span
                                className={`font-mono text-xs font-semibold tabular-nums ${
                                  active ? 'text-[#EAB308]' : 'text-neutral-400'
                                }`}
                              >
                                {queueItems.length}
                              </span>
                            )}
                          </button>
                        );
                      })}
              </motion.div>
            )}
            </AnimatePresence>
          </div>
        );
      })}
    </nav>
  );

  return (
    <>
      <div className="no-print flex min-h-screen bg-[#ECEEF0] text-[#0F1114]">
        {/* Pinned Desktop Sidebar (only when user explicitly pins it) */}
        {sidebarPinned && (
          <aside className="hidden w-64 shrink-0 flex-col bg-[#0F1114] text-white lg:flex">
            <div className="flex h-16 items-center justify-between gap-2 border-b border-white/10 px-5">
              <div className="flex min-w-0 items-center gap-2.5">
                <img
                  src="/assets/aistudio/1000000352_bf104512.png"
                  alt="Logo FORKI JEPARA"
                  className="h-8 w-auto shrink-0 object-contain"
                />
                <span className="forki-wordmark-on-dark font-[family-name:var(--font-brand)] text-base font-extrabold tracking-[0.05em] whitespace-nowrap">
                  FORKI JEPARA
                </span>
              </div>
              <button
                type="button"
                onClick={toggleSidebarPin}
                title="Aktifkan auto-hide panel"
                aria-label="Aktifkan auto-hide panel"
                className="rounded-md p-1.5 text-neutral-400 transition-colors hover:bg-white/10 hover:text-[#EAB308]"
              >
                <PinOff className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {renderSidebarNav(false)}

            <div className="space-y-3 border-t border-white/10 p-4">
              <div className="text-xs">
                <p className="truncate font-semibold text-neutral-100">{activeEvent.title}</p>
                <p className="mt-0.5 font-mono text-[11px] text-neutral-400 tabular-nums">
                  {activeEvent.printedCount.toLocaleString('id-ID')} /{' '}
                  {activeEvent.totalParticipants.toLocaleString('id-ID')} dicetak
                </p>
                {user && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveEvent(null);
                      setCurrentMember(null);
                    }}
                    className="mt-1.5 text-[11px] font-medium text-[#EAB308] hover:underline"
                  >
                    Ganti acara
                  </button>
                )}
              </div>

              <div className="border-t border-white/10 pt-3">
                <div className="flex items-center gap-2.5">
                  <img
                    src="/assets/admin-avatar.svg"
                    alt="Foto profil admin"
                    className="h-9 w-9 shrink-0 rounded-full border border-white/20 bg-neutral-800 object-cover"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-white">
                      {currentMember.displayName}
                    </p>
                    <p className="truncate font-mono text-[11px] text-neutral-400">
                      {currentMember.officerId} · {isAdmin ? 'Admin' : 'Panitia'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </aside>
        )}

        {/* Invisible left-edge hover zone to reveal auto-hidden sidebar on laptop/desktop */}
        {!sidebarPinned && !mobileMenuOpen && (
          <div
            onMouseEnter={openSidebarHover}
            aria-hidden="true"
            className="fixed inset-y-0 left-0 z-30 hidden w-3 lg:block"
          />
        )}

        {/* Auto-hide Slide-Over Drawer (Desktop hover & click / Tablet / Mobile) */}
        <AnimatePresence>
          {((!sidebarPinned && sidebarHoverOpen) || mobileMenuOpen) && (
            <div className={`fixed inset-0 z-40 flex ${sidebarPinned ? 'lg:hidden' : ''}`}>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                className="fixed inset-0 bg-black/45"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setSidebarHoverOpen(false);
                }}
                aria-hidden="true"
              />
              <motion.aside
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                onMouseEnter={clearSidebarHoverTimer}
                onMouseLeave={() => {
                  if (!mobileMenuOpen && !sidebarPinned) scheduleSidebarHoverClose();
                }}
                className="relative z-50 flex w-72 max-w-[85vw] flex-col bg-[#0F1114] text-white shadow-2xl"
              >
                <div className="flex h-16 items-center justify-between gap-2 border-b border-white/10 px-5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <img
                      src="/assets/aistudio/1000000352_bf104512.png"
                      alt="Logo FORKI JEPARA"
                      className="h-8 w-auto shrink-0 object-contain"
                    />
                    <span className="forki-wordmark-on-dark font-[family-name:var(--font-brand)] text-base font-extrabold tracking-[0.05em] whitespace-nowrap">
                      FORKI JEPARA
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={toggleSidebarPin}
                      title="Sematkan panel tetap terbuka"
                      aria-label="Sematkan panel tetap terbuka"
                      className="hidden rounded-md p-1.5 text-neutral-400 transition-colors hover:bg-white/10 hover:text-[#EAB308] lg:inline-flex"
                    >
                      <Pin className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setSidebarHoverOpen(false);
                      }}
                      className="rounded-md p-1.5 text-neutral-400 transition-colors hover:bg-white/10 hover:text-white"
                      aria-label="Tutup menu"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                </div>
                {renderSidebarNav(true)}
                <div className="space-y-3 border-t border-white/10 p-4">
                  <div className="text-xs">
                    <p className="truncate font-semibold text-neutral-100">{activeEvent.title}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-neutral-400 tabular-nums">
                      {activeEvent.printedCount.toLocaleString('id-ID')} /{' '}
                      {activeEvent.totalParticipants.toLocaleString('id-ID')} dicetak
                    </p>
                  </div>
                  <div className="border-t border-white/10 pt-3">
                    <div className="flex items-center gap-2.5">
                      <img
                        src="/assets/admin-avatar.svg"
                        alt="Foto profil admin"
                        className="h-9 w-9 shrink-0 rounded-full border border-white/20 bg-neutral-800 object-cover"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-white">
                          {currentMember.displayName}
                        </p>
                        <p className="truncate font-mono text-[11px] text-neutral-400">
                          {currentMember.officerId} · {isAdmin ? 'Admin' : 'Panitia'}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </motion.aside>
            </div>
          )}
        </AnimatePresence>

        {/* Main area */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-neutral-300 bg-white px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => {
                  if (sidebarPinned) {
                    toggleSidebarPin();
                  } else {
                    setMobileMenuOpen(true);
                  }
                }}
                title={sidebarPinned ? 'Sembunyikan menu samping' : 'Buka menu navigasi'}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-400 hover:bg-slate-50 hover:text-slate-950 ${
                  sidebarPinned ? 'lg:hidden' : ''
                }`}
                aria-label="Buka menu navigasi"
              >
                {sidebarPinned ? (
                  <PanelLeft className="h-4 w-4" />
                ) : (
                  <>
                    <Menu className="h-4 w-4" />
                    <span className="hidden sm:inline">Menu</span>
                  </>
                )}
              </button>
              <div className="flex min-w-0 items-center gap-2 text-sm">
                <span className="truncate font-semibold text-slate-900">{activeNavLabel}</span>
                <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
                  /
                </span>
                <span className="hidden max-w-[240px] truncate text-xs text-slate-500 sm:inline">
                  {activeEvent.title}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={isRefreshingHeader}
                onClick={() => {
                  if (!activeEvent?.eventId || isRefreshingHeader) return;
                  setIsRefreshingHeader(true);
                  void (async () => {
                    try {
                      await Promise.all([
                        loadEventTemplateAssets(activeEvent.eventId),
                        refreshDownloadedStats(activeEvent.eventId),
                        syncSupabasePortalConfig(),
                        ensureMemberTtlMap(true),
                      ]);
                      setRefreshNonce((n) => n + 1);
                      if (activeTab === 'participants') {
                        await Promise.all([
                          loadPage(
                            activeEvent.eventId,
                            tableFilter,
                            cursorStack[cursorStack.length - 1] ?? null,
                            tablePage,
                            tablePageSize
                          ),
                          refreshAllCertificatesSummary(activeEvent.eventId),
                        ]);
                      } else if (activeTab === 'officers') {
                        await refreshOfficers();
                      }
                      setStatusBanner('Data halaman aktif & template berhasil diperbarui.');
                    } catch {
                      setStatusBanner('Sebagian data gagal diperbarui. Periksa koneksi Anda.');
                    } finally {
                      setIsRefreshingHeader(false);
                    }
                  })();
                }}
                title="Refresh data & sinkronkan template"
                aria-label="Refresh data dan sinkronkan template"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-[#1E3A5F] hover:bg-[#1E3A5F]/10 hover:text-[#1E3A5F] active:bg-[#1E3A5F] active:text-white active:border-[#1E3A5F] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isRefreshingHeader ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">
                  {isRefreshingHeader ? 'Menyegarkan…' : 'Refresh Data'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                title="Keluar dari akun"
                aria-label="Keluar dari akun"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50/80 px-3 text-xs font-semibold text-red-700 transition-colors hover:border-red-600 hover:bg-red-600 hover:text-white active:bg-red-700 active:text-white whitespace-nowrap shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Keluar</span>
              </button>
            </div>
          </header>

          <main className="mx-auto w-full max-w-[1600px] flex-1 p-4 sm:p-6">
            {idleWarningMs !== null && (
              <div
                role="alert"
                className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950"
              >
                <span>
                  Sesi login akan berakhir otomatis dalam{' '}
                  <strong>{formatRemainingCountdown(idleWarningMs)}</strong> karena tidak ada aktivitas.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const now = Date.now();
                    lastActivityRef.current = now;
                    if (isSupabaseMode()) {
                      touchSupabaseSessionActivity(now);
                    }
                    setIdleWarningMs(null);
                  }}
                  className="inline-flex h-7 items-center rounded-md bg-amber-700 px-3 text-[11px] font-semibold text-white hover:bg-amber-800"
                >
                  Tetap Masuk
                </button>
              </div>
            )}
            <AnimatePresence>
            {statusBanner && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                role="status"
                className="mb-5 flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900"
              >
                <span>{statusBanner}</span>
                <button
                  type="button"
                  onClick={() => setStatusBanner(null)}
                  className="text-emerald-700 hover:text-emerald-900"
                  aria-label="Tutup pemberitahuan"
                >
                  <X className="h-4 w-4" />
                </button>
              </motion.div>
            )}
            </AnimatePresence>
            <motion.div
              key={`${activeTab}-${activeTab === 'settings' ? settingsSubTab : activeTab === 'template' ? templateSubTab : ''}`}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            >

            {activeTab === 'queue' && (
              <PrintQueuePanel
                event={activeEvent}
                portalQrCode={portalQrCode}
                portalQrLabel={portalQrLabel}
                queueItems={queueItems}
                downloadedCount={downloadedCount}
                isAdmin={isAdmin}
                certConfig={certConfig}
                lastSyncedAt={lastQueueSyncedAt}
                soundEnabled={queueSoundEnabled}
                onToggleSound={() => setQueueSoundEnabled((prev) => !prev)}
                onRefreshQueue={() => setRefreshNonce((n) => n + 1)}
                onLookupFullParticipant={async (key) => {
                  const found = await lookupParticipantByBarcode(activeEvent.eventId, key);
                  if (!found) return null;
                  const ttlMap = await ensureMemberTtlMap();
                  return enrichParticipantWithMemberTtl(found, ttlMap);
                }}
                onPrintQueuedCertificate={handlePrintCertificate}
                onRemoveFromQueue={(item) =>
                  setConfirmState({
                    isOpen: true,
                    title: 'Hapus dari Antrian Cetak?',
                    description: `Keluarkan "${item.name}" (${item.barcode}) dari daftar antrian menunggu cetak?`,
                    confirmLabel: 'Hapus Antrian',
                    tone: 'danger',
                    onConfirm: async () => {
                      await removePrintQueueTicket(activeEvent.eventId, item.barcodeKey);
                      setQueueItems((prev) => prev.filter((q) => q.barcodeKey !== item.barcodeKey));
                      recordAuditLog({
                        eventId: activeEvent.eventId,
                        action: 'queue_remove',
                        actorUid: currentMember.uid,
                        actorOfficerId: currentMember.officerId,
                        actorName: currentMember.displayName,
                        actorRole: currentMember.role,
                        targetLabel: item.name,
                        targetId: item.certificateNumber || item.barcode,
                        summary: `Mengeluarkan "${item.name}" dari antrian cetak`,
                      });
                      if (isSupabaseMode()) {
                        void refreshDownloadedStats(activeEvent.eventId);
                      }
                      setStatusBanner(`"${item.name}" dihapus dari antrian cetak.`);
                    },
                  })
                }
              />
            )}

            {activeTab === 'scan' && (
              <ScanPrintDesk
                certConfig={certConfig}
                activeParticipant={enrichedActiveParticipant}
                onLookupBarcode={async (code) => {
                  const found = await lookupParticipantByBarcode(activeEvent.eventId, code);
                  if (!found) return null;
                  const ttlMap = await ensureMemberTtlMap();
                  return enrichParticipantWithMemberTtl(found, ttlMap);
                }}
                onSearchByName={async (q) => {
                  const rows = await searchParticipantsByName(activeEvent.eventId, q, 20);
                  const ttlMap = await ensureMemberTtlMap();
                  return enrichParticipantsWithMemberTtl(rows, ttlMap);
                }}
                onSetActiveParticipant={setActiveParticipant}
                onPrintCertificate={handlePrintCertificate}
                onRequestMarkPrinted={requestMarkPrinted}
                onOpenBarcodeCard={(p) => setBarcodeModalParticipants([p])}
                recentHistory={enrichedRecentHistory}
              />
            )}

            {activeTab === 'participants' && (
              <ParticipantTable
                event={activeEvent}
                certConfig={certConfig}
                queueCount={queueItems.length}
                downloadedCount={downloadedCount}
                items={enrichedTableItems}
                allCertificates={enrichedAllCertificates}
                members={adminMembers}
                filter={tableFilter}
                pageNumber={tablePage}
                pageSize={tablePageSize}
                totalItemsCount={tableTotalItems}
                hasMore={hasMorePages}
                supportsDirectPageJump={isSupabaseMode()}
                isLoading={isLoadingTable}
                isAdmin={isAdmin}
                isSearchActive={isSearchActive}
                activeSearchQuery={activeSearchQuery}
                onChangeFilter={(f) => setTableFilter(f)}
                onGoToPage={(nextPage) => {
                  if (nextPage < 1 || nextPage === tablePage) return;
                  if (isSupabaseMode()) {
                    void loadPage(activeEvent.eventId, tableFilter, null, nextPage, tablePageSize);
                    return;
                  }
                  if (nextPage === 1) {
                    setCursorStack([null]);
                    void loadPage(activeEvent.eventId, tableFilter, null, 1, tablePageSize);
                  } else if (nextPage === tablePage + 1 && hasMorePages && lastCursor) {
                    const nextStack = [...cursorStack, lastCursor];
                    setCursorStack(nextStack);
                    void loadPage(
                      activeEvent.eventId,
                      tableFilter,
                      lastCursor,
                      nextPage,
                      tablePageSize
                    );
                  } else if (nextPage < tablePage && nextPage - 1 < cursorStack.length) {
                    const nextStack = cursorStack.slice(0, nextPage);
                    const prevCursor = nextStack[nextStack.length - 1] ?? null;
                    setCursorStack(nextStack.length ? nextStack : [null]);
                    void loadPage(
                      activeEvent.eventId,
                      tableFilter,
                      prevCursor,
                      nextPage,
                      tablePageSize
                    );
                  }
                }}
                onChangePageSize={(nextSize) => {
                  setTablePageSize(nextSize);
                  if (!isSearchActive) {
                    setCursorStack([null]);
                  }
                }}
                onSearchServer={async (text) => {
                  const cleaned = text.trim();
                  if (!cleaned) return;
                  setIsLoadingTable(true);
                  setIsSearchActive(true);
                  setActiveSearchQuery(cleaned);
                  try {
                    const matches = await searchParticipantsSmart(activeEvent.eventId, cleaned);
                    setTableItems(matches);
                    setHasMorePages(false);
                    setTablePage(1);
                  } catch (err) {
                    setStatusBanner(
                      err instanceof Error ? err.message : 'Gagal mencari data sertifikat.'
                    );
                  } finally {
                    setIsLoadingTable(false);
                  }
                }}
                onClearSearch={() => {
                  setCursorStack([null]);
                  setIsSearchActive(false);
                  setActiveSearchQuery('');
                  void loadPage(activeEvent.eventId, tableFilter, null, 1, tablePageSize);
                }}
                onSelectForPrint={(p) => {
                  setActiveParticipant(p);
                  setActiveTab('scan');
                }}
                onOpenBarcodeCard={(list) => setBarcodeModalParticipants(list)}
                onRequestResetStatus={(p) =>
                  setConfirmState({
                    isOpen: true,
                    title: 'Reset Status Cetak?',
                    description: `Ubah status "${p.name}" menjadi Belum Dicetak?`,
                    confirmLabel: 'Reset Status',
                    tone: 'danger',
                    onConfirm: async () => {
                      await resetParticipantPrintStatus(activeEvent.eventId, p);
                      recordAuditLog({
                        eventId: activeEvent.eventId,
                        action: 'print_reset',
                        actorUid: currentMember.uid,
                        actorOfficerId: currentMember.officerId,
                        actorName: currentMember.displayName,
                        actorRole: currentMember.role,
                        targetLabel: p.name,
                        targetId: p.certificateNumber || p.barcode,
                        summary: `Mereset status cetak "${p.name}" menjadi Belum Dicetak`,
                      });
                      setStatusBanner(`Status "${p.name}" berhasil direset.`);
                      if (isSearchActive && activeSearchQuery) {
                        const refreshed = await searchParticipantsSmart(
                          activeEvent.eventId,
                          activeSearchQuery
                        );
                        setTableItems(refreshed);
                      } else {
                        void loadPage(
                          activeEvent.eventId,
                          tableFilter,
                          cursorStack[cursorStack.length - 1] ?? null,
                          tablePage,
                          tablePageSize
                        );
                      }
                      if (isSupabaseMode()) {
                        void refreshDownloadedStats(activeEvent.eventId);
                      }
                      void refreshAllCertificatesSummary(activeEvent.eventId);
                    },
                  })
                }
                onRequestDelete={(p) =>
                  setConfirmState({
                    isOpen: true,
                    title: 'Hapus Sertifikat?',
                    description: `Hapus "${p.name}" (${p.certificateNumber || p.barcode}) secara permanen?`,
                    confirmLabel: 'Hapus',
                    tone: 'danger',
                    onConfirm: async () => {
                      await deleteParticipantDoc(activeEvent.eventId, p);
                      recordAuditLog({
                        eventId: activeEvent.eventId,
                        action: 'participant_delete',
                        actorUid: currentMember.uid,
                        actorOfficerId: currentMember.officerId,
                        actorName: currentMember.displayName,
                        actorRole: currentMember.role,
                        targetLabel: p.name,
                        targetId: p.certificateNumber || p.barcode,
                        summary: `Menghapus data sertifikat "${p.name}" (${p.certificateNumber || p.barcode})`,
                      });
                      setStatusBanner(`Data sertifikat "${p.name}" dihapus.`);
                      setAllCertificates((prev) =>
                        prev.filter((item) => item.barcodeKey !== p.barcodeKey)
                      );
                      if (isSearchActive) {
                        setTableItems((prev) =>
                          prev.filter((item) => item.barcodeKey !== p.barcodeKey)
                        );
                      } else {
                        void loadPage(
                          activeEvent.eventId,
                          tableFilter,
                          cursorStack[cursorStack.length - 1] ?? null,
                          tablePage,
                          tablePageSize
                        );
                      }
                      if (isSupabaseMode()) {
                        void refreshDownloadedStats(activeEvent.eventId);
                      }
                    },
                  })
                }
                onRequestDeleteBatch={
                  isAdmin
                    ? (targets, options) =>
                        setConfirmState({
                          isOpen: true,
                          title: options.title,
                          description: options.description,
                          confirmLabel: options.confirmLabel,
                          tone: 'danger',
                          requireText: options.requireText,
                          requireTextLabel: options.requireText
                            ? `Ketik "${options.requireText}" untuk mengonfirmasi penghapusan massal:`
                            : undefined,
                          onConfirm: async () => {
                            const res = await deleteParticipantsBatch(
                              activeEvent.eventId,
                              targets
                            );
                            const deletedKeys = new Set(targets.map((t) => t.barcodeKey));
                            recordAuditLog({
                              eventId: activeEvent.eventId,
                              action: 'participant_delete',
                              actorUid: currentMember.uid,
                              actorOfficerId: currentMember.officerId,
                              actorName: currentMember.displayName,
                              actorRole: currentMember.role,
                              targetLabel: options.contextLabel,
                              targetId: `${res.deleted}_sertifikat`,
                              summary: `Menghapus massal ${res.deleted} sertifikat (${options.contextLabel})${res.failed > 0 ? `, gagal ${res.failed}` : ''}`,
                            });
                            setStatusBanner(
                              res.failed > 0
                                ? `${res.deleted} sertifikat dihapus (${res.failed} gagal).`
                                : `${res.deleted.toLocaleString('id-ID')} sertifikat berhasil dihapus (${options.contextLabel}).`
                            );
                            setAllCertificates((prev) =>
                              prev.filter((item) => !deletedKeys.has(item.barcodeKey))
                            );
                            if (isSearchActive) {
                              setTableItems((prev) =>
                                prev.filter((item) => !deletedKeys.has(item.barcodeKey))
                              );
                            } else {
                              setCursorStack([null]);
                              void loadPage(
                                activeEvent.eventId,
                                tableFilter,
                                null,
                                1,
                                tablePageSize
                              );
                            }
                            if (isSupabaseMode()) {
                              void refreshDownloadedStats(activeEvent.eventId);
                            }
                            void refreshAllCertificatesSummary(activeEvent.eventId);
                            options.onAfterDelete?.();
                          },
                        })
                    : undefined
                }
                onSaveParticipant={
                  isAdmin
                    ? async (input, existingBarcodeKey) => {
                        const ttlMap = await ensureMemberTtlMap();
                        const enrichedInput = enrichParticipantWithMemberTtl(input, ttlMap);
                        const rawSaved = enrichParticipantWithMemberTtl(
                          await upsertParticipantDoc(
                            activeEvent.eventId,
                            enrichedInput,
                            existingBarcodeKey
                          ),
                          ttlMap
                        );
                        const saved =
                          !rawSaved.ttl && enrichedInput.ttl
                            ? { ...rawSaved, ttl: enrichedInput.ttl }
                            : rawSaved;
                        recordAuditLog({
                          eventId: activeEvent.eventId,
                          action: existingBarcodeKey ? 'participant_update' : 'participant_create',
                          actorUid: currentMember.uid,
                          actorOfficerId: currentMember.officerId,
                          actorName: currentMember.displayName,
                          actorRole: currentMember.role,
                          targetLabel: saved.name,
                          targetId: saved.certificateNumber || saved.barcode,
                          summary: `${existingBarcodeKey ? 'Memperbarui' : 'Menambahkan'} data sertifikat "${saved.name}" (${saved.certificateNumber || saved.barcode})`,
                        });
                        if (existingBarcodeKey) {
                          setTableItems((prev) =>
                            prev.map((item) =>
                              item.barcodeKey === existingBarcodeKey ? saved : item
                            )
                          );
                          setAllCertificates((prev) =>
                            prev.map((item) =>
                              item.barcodeKey === existingBarcodeKey ? saved : item
                            )
                          );
                        } else if (isSearchActive && activeSearchQuery) {
                          const refreshed = await searchParticipantsSmart(
                            activeEvent.eventId,
                            activeSearchQuery
                          );
                          setTableItems(refreshed);
                          setAllCertificates((prev) => [
                            saved,
                            ...prev.filter((item) => item.barcodeKey !== saved.barcodeKey),
                          ]);
                          void refreshAllCertificatesSummary(activeEvent.eventId);
                        } else {
                          setAllCertificates((prev) => [
                            saved,
                            ...prev.filter((item) => item.barcodeKey !== saved.barcodeKey),
                          ]);
                          void loadPage(activeEvent.eventId, tableFilter, null, 1, tablePageSize);
                          void refreshAllCertificatesSummary(activeEvent.eventId);
                        }
                        if (activeParticipant?.barcodeKey === saved.barcodeKey) {
                          setActiveParticipant(saved);
                        }
                        if (isSupabaseMode()) {
                          void refreshDownloadedStats(activeEvent.eventId);
                        }
                        if (isSupabaseMode() && isSupabaseCertSchemaMissingTtl() && enrichedInput.ttl) {
                          setStatusBanner(
                            `Data sertifikat "${saved.name}" tersimpan, tetapi kolom TTL belum aktif di database Supabase Anda. Jalankan ulang file schema_certificates.sql di Supabase SQL Editor agar TTL tersimpan permanen dan tampil di portal peserta.`
                          );
                        } else {
                          setStatusBanner(`Data sertifikat "${saved.name}" berhasil disimpan.`);
                        }
                        return saved;
                      }
                    : undefined
                }
                onRenameFolder={
                  isAdmin
                    ? async (oldFolderLabel, newFolderName, targets) => {
                        const res = await renameEventFolderParticipants(
                          activeEvent.eventId,
                          targets,
                          newFolderName
                        );
                        const renamedKeys = new Set(targets.map((t) => t.barcodeKey));
                        const cleanNewName = newFolderName.trim().replace(/\s+/g, ' ');
                        recordAuditLog({
                          eventId: activeEvent.eventId,
                          action: 'participant_update',
                          actorUid: currentMember.uid,
                          actorOfficerId: currentMember.officerId,
                          actorName: currentMember.displayName,
                          actorRole: currentMember.role,
                          targetLabel: `${oldFolderLabel} → ${cleanNewName.toUpperCase()}`,
                          targetId: `${res.updated}_sertifikat`,
                          summary: `Mengubah nama folder "${oldFolderLabel}" menjadi "${cleanNewName.toUpperCase()}" (${res.updated} sertifikat diperbarui${res.failed > 0 ? `, gagal ${res.failed}` : ''})`,
                        });
                        setAllCertificates((prev) =>
                          prev.map((item) =>
                            renamedKeys.has(item.barcodeKey)
                              ? { ...item, eventName: cleanNewName }
                              : item
                          )
                        );
                        setTableItems((prev) =>
                          prev.map((item) =>
                            renamedKeys.has(item.barcodeKey)
                              ? { ...item, eventName: cleanNewName }
                              : item
                          )
                        );
                        setStatusBanner(
                          res.failed > 0
                            ? `Nama folder diubah menjadi "${cleanNewName.toUpperCase()}" (${res.updated} berhasil, ${res.failed} gagal).`
                            : `Nama folder "${oldFolderLabel}" berhasil diubah menjadi "${cleanNewName.toUpperCase()}" (${res.updated.toLocaleString('id-ID')} sertifikat diperbarui).`
                        );
                        void refreshAllCertificatesSummary(activeEvent.eventId);
                        return res;
                      }
                    : undefined
                }
                onImportParticipants={
                  isAdmin
                    ? async (rows: CsvParticipantInput[], onProgress) => {
                        const ttlMap = await ensureMemberTtlMap();
                        const enrichedRows = enrichParticipantsWithMemberTtl(rows, ttlMap);
                        const ttlCount = enrichedRows.filter((r) => Boolean(r.ttl?.trim())).length;
                        const res = await importParticipantsBatch(activeEvent.eventId, enrichedRows, onProgress);
                        recordAuditLog({
                          eventId: activeEvent.eventId,
                          action: 'import_batch',
                          actorUid: currentMember.uid,
                          actorOfficerId: currentMember.officerId,
                          actorName: currentMember.displayName,
                          actorRole: currentMember.role,
                          targetLabel: 'Impor Data Sertifikat',
                          targetId: `${res.imported} data`,
                          summary: `Mengimpor ${res.imported.toLocaleString('id-ID')} sertifikat (${res.skipped} dilewati, ${ttlCount.toLocaleString('id-ID')} dengan TTL)`,
                        });
                        setCursorStack([null]);
                        setIsSearchActive(false);
                        setActiveSearchQuery('');
                        await Promise.all([
                          loadPage(activeEvent.eventId, tableFilter, null, 1, tablePageSize),
                          refreshDownloadedStats(activeEvent.eventId),
                          refreshAllCertificatesSummary(activeEvent.eventId),
                        ]);
                        if (isSupabaseMode() && isSupabaseCertSchemaMissingTtl() && ttlCount > 0) {
                          setStatusBanner(
                            `Impor selesai: ${res.imported.toLocaleString('id-ID')} sertifikat (${ttlCount.toLocaleString('id-ID')} baris memiliki TTL), namun kolom TTL belum aktif di database Supabase. Jalankan ulang schema_certificates.sql di Supabase SQL Editor agar TTL terbaca permanen.`
                          );
                        } else {
                          setStatusBanner(
                            `Impor selesai: ${res.imported.toLocaleString('id-ID')} sertifikat disimpan (${res.skipped} dilewati, ${ttlCount.toLocaleString('id-ID')} dengan TTL).`
                          );
                        }
                      }
                    : undefined
                }
                onExportCsv={isAdmin ? handleExportCsv : undefined}
                onExportXlsx={isAdmin ? handleExportCertificatesXlsx : undefined}
                onDownloadAllPdf={isAdmin ? handleDownloadAllCertificatesPdf : undefined}
                onStatusMessage={(msg) => setStatusBanner(msg)}
                isExporting={isExporting}
                isDownloadingPdf={isDownloadingAllPdf}
                pdfProgress={pdfExportProgress}
                onSeedDemoParticipants={
                  isAdmin
                    ? async () => {
                        try {
                          await seedDemoParticipants(activeEvent.eventId);
                          setCursorStack([null]);
                          await Promise.all([
                            loadPage(activeEvent.eventId, tableFilter, null, 1),
                            refreshDownloadedStats(activeEvent.eventId),
                            refreshAllCertificatesSummary(activeEvent.eventId),
                          ]);
                          setStatusBanner('2 contoh sertifikat berhasil ditambahkan.');
                        } catch (err) {
                          setStatusBanner(
                            err instanceof Error ? err.message : 'Gagal membuat contoh sertifikat.'
                          );
                        }
                      }
                    : undefined
                }
              />
            )}

            {activeTab === 'template' && isAdmin && (
              <TemplateEditor
                activeView={templateSubTab}
                config={certConfig}
                memberCardTemplates={memberCardTemplates}
                previewParticipant={
                  enrichedActiveParticipant ||
                  enrichedTableItems[0] ||
                  enrichedAllCertificates[0] ||
                  null
                }
                isAdmin={isAdmin}
                isLoadingTemplates={isLoadingTemplates}
                onOpenCardEditor={() => setActiveTab('member-input')}
                onSaveTemplateUpdates={handleSaveTemplateUpdates}
              />
            )}

            {activeTab === 'members' && isAdmin && (
              <ForkiMembersPanel
                frontTemplateUrl={memberCardTemplates.frontDataUrl}
                backTemplateUrl={memberCardTemplates.backDataUrl}
                refreshKey={refreshNonce}
                onStatusMessage={(msg) => setStatusBanner(msg)}
                onOpenInputCard={() => setActiveTab('member-input')}
                onConfirmDelete={(member, onConfirmed) =>
                  setConfirmState({
                    isOpen: true,
                    title: `Hapus Anggota ${member.memberId}?`,
                    description: `Data kartu anggota atas nama ${member.name} akan dihapus permanen dari database FORKI JEPARA.`,
                    confirmLabel: 'Hapus',
                    tone: 'danger',
                    onConfirm: onConfirmed,
                  })
                }
                onConfirmDeleteBatch={(options) =>
                  setConfirmState({
                    isOpen: true,
                    title: options.title,
                    description: options.description,
                    confirmLabel: options.confirmLabel,
                    tone: 'danger',
                    requireText: options.requireText,
                    requireTextLabel: options.requireText
                      ? `Ketik "${options.requireText}" untuk mengonfirmasi penghapusan massal:`
                      : undefined,
                    onConfirm: options.onConfirmed,
                  })
                }
                onAuditEvent={(evt) =>
                  recordAuditLog({
                    eventId: activeEvent.eventId,
                    action: evt.action,
                    actorUid: currentMember.uid,
                    actorOfficerId: currentMember.officerId,
                    actorName: currentMember.displayName,
                    actorRole: currentMember.role,
                    targetLabel: evt.targetLabel,
                    targetId: evt.targetId,
                    summary: evt.summary,
                  })
                }
              />
            )}

            {activeTab === 'member-input' && isAdmin && (
              <div className="space-y-6">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                    Input &amp; Impor Data Anggota
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    Tambah atlet baru, impor data massal CSV/Excel, atau edit foto &amp; pratinjau kartu anggota resmi FORKI JEPARA.
                  </p>
                </div>
                <ForkiCardEditor
                  isAdmin={isAdmin}
                  frontTemplateUrl={memberCardTemplates.frontDataUrl}
                  backTemplateUrl={memberCardTemplates.backDataUrl}
                  onStatusMessage={(msg) => setStatusBanner(msg)}
                  onAuditEvent={(evt) =>
                    recordAuditLog({
                      eventId: activeEvent.eventId,
                      action: evt.action,
                      actorUid: currentMember.uid,
                      actorOfficerId: currentMember.officerId,
                      actorName: currentMember.displayName,
                      actorRole: currentMember.role,
                      targetLabel: evt.targetLabel,
                      targetId: evt.targetId,
                      summary: evt.summary,
                    })
                  }
                />
              </div>
            )}

            {(activeTab === 'officers' || activeTab === 'settings') && isAdmin && (
              <div className="space-y-5">
                {activeTab === 'settings' && settingsSubTab === 'qr' && (
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                      QR &amp; Acara
                    </h1>
                    <p className="mt-1 text-sm text-slate-600">
                      Kelola tautan QR menu peserta, acara aktif utama, serta akun panitia.
                    </p>
                  </div>
                )}

                {activeTab === 'settings' && settingsSubTab === 'admin' && (
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                      Akun Admin &amp; Password
                    </h1>
                    <p className="mt-1 text-sm text-slate-600">
                      Kelola daftar akun administrator dan ubah password login Anda secara aman.
                    </p>
                  </div>
                )}

                {activeTab === 'settings' && settingsSubTab === 'database' && (
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                      Database &amp; Backup
                    </h1>
                    <p className="mt-1 text-sm text-slate-600">
                      Pantau koneksi backend, unduh paket instalasi, serta lakukan backup dan impor
                      data.
                    </p>
                  </div>
                )}

                {activeTab === 'settings' && settingsSubTab === 'audit' && (
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                      Log Aktivitas &amp; Audit
                    </h1>
                    <p className="mt-1 text-sm text-slate-600">
                      Pantau riwayat cetak sertifikat, impor data, perubahan peserta, dan aksi
                      admin beserta waktu kejadiannya.
                    </p>
                  </div>
                )}

                {(activeTab === 'officers' || settingsSubTab === 'qr') && (
                  <TeamAndImportPanel
                    view={activeTab}
                event={activeEvent}
                defaultEventId={defaultEventId}
                portalQrCode={portalQrCode}
                portalQrLabel={portalQrLabel}
                showPortalButton={showPortalButton}
                showDownloadBarcode={showDownloadBarcode}
                currentMember={currentMember}
                officers={officers}
                isLoadingOfficers={isLoadingOfficers}
                onSetDefaultEvent={async () => {
                  await saveAppConfig(activeEvent.eventId, activeEvent.title, {
                    portalQrCode,
                    portalQrLabel,
                    showPortalButton,
                    showDownloadBarcode,
                  });
                  setDefaultEventId(activeEvent.eventId);
                  setDefaultEventTitle(activeEvent.title);
                  setStatusBanner(
                    `Acara "${activeEvent.title}" ditetapkan sebagai acara aktif utama. Siapa pun yang membuka FORKI JEPARA otomatis tersambung ke acara ini.`
                  );
                }}
                onRenameEvent={async (newTitle: string) => {
                  await updateEventTitle(activeEvent.eventId, newTitle);
                  if ((defaultEventId || activeEvent.eventId) === activeEvent.eventId) {
                    await saveAppConfig(activeEvent.eventId, newTitle, {
                      portalQrCode,
                      portalQrLabel,
                      showPortalButton,
                      showDownloadBarcode,
                    });
                    setDefaultEventTitle(newTitle);
                  }
                  setStatusBanner(`Nama acara berhasil diperbarui menjadi "${newTitle}".`);
                }}
                onSavePortalQr={async (
                  nextQrCode: string,
                  nextQrLabel: string,
                  displayOptions: { showPortalButton: boolean; showDownloadBarcode: boolean }
                ) => {
                  const supabaseMode = isSupabaseMode();
                  const cleanCode = normalizePortalQrCode(nextQrCode, supabaseMode);
                  const cleanLabel = nextQrLabel.trim();

                  setShowPortalButton(displayOptions.showPortalButton);
                  setShowDownloadBarcode(displayOptions.showDownloadBarcode);
                  try {
                    window.localStorage.setItem(
                      'forki_show_portal_button',
                      String(displayOptions.showPortalButton)
                    );
                    window.localStorage.setItem(
                      'forki_show_download_barcode',
                      String(displayOptions.showDownloadBarcode)
                    );
                  } catch {
                    // ignore storage errors
                  }

                  if (supabaseMode) {
                    const token = requireSupabaseAdminToken();
                    await callSupabaseRpc('forki_save_portal_config', {
                      p_token: token,
                      p_qr_code: cleanCode,
                      p_qr_label: cleanLabel,
                    });
                    await callSupabaseRpc('forki_save_portal_display_options', {
                      p_token: token,
                      p_show_portal_button: displayOptions.showPortalButton,
                      p_show_download_barcode: displayOptions.showDownloadBarcode,
                    }).catch(() => undefined);
                    setPortalQrCode(cleanCode);
                    setPortalQrLabel(cleanLabel);
                    setDefaultEventTitle(cleanLabel || 'FORKI JEPARA');
                    setStatusBanner(
                      'Pengaturan barcode & tampilan tombol halaman utama berhasil disimpan.'
                    );
                    return;
                  }
                  const targetEventId = defaultEventId || activeEvent.eventId;
                  const targetTitle = defaultEventTitle || activeEvent.title;
                  await saveAppConfig(targetEventId, targetTitle, {
                    portalQrCode: cleanCode,
                    portalQrLabel: cleanLabel,
                    showPortalButton: displayOptions.showPortalButton,
                    showDownloadBarcode: displayOptions.showDownloadBarcode,
                  });
                  setPortalQrCode(cleanCode);
                  setPortalQrLabel(cleanLabel);
                  setStatusBanner(
                    'Barcode / QR & tampilan tombol halaman utama berhasil diperbarui di semua perangkat.'
                  );
                }}
                onRefreshOfficers={refreshOfficers}
                onAddOfficer={async (input: CsvOfficerInput) => {
                  const created = await upsertOfficer(activeEvent.eventId, input);
                  await refreshOfficers();
                  setStatusBanner(`Akun panitia ${created.officerId} (${created.displayName}) siap digunakan.`);
                }}
                onImportOfficersCsv={async (rows: CsvOfficerInput[]) => {
                  const res = await importOfficersBatch(activeEvent.eventId, rows);
                  await refreshOfficers();
                  setStatusBanner(
                    `Berhasil mengimpor ${res.imported} akun panitia (${res.skipped} dilewati).`
                  );
                }}
                onToggleOfficer={(officer, active) =>
                  setConfirmState({
                    isOpen: true,
                    title: active
                      ? `Aktifkan Panitia ${officer.officerId}?`
                      : `Nonaktifkan Panitia ${officer.officerId}?`,
                    description: active
                      ? `${officer.displayName} dapat kembali login dengan ID & PIN.`
                      : `${officer.displayName} tidak dapat mencetak sertifikat selama dinonaktifkan.`,
                    confirmLabel: active ? 'Aktifkan' : 'Nonaktifkan',
                    tone: active ? 'primary' : 'danger',
                    onConfirm: async () => {
                      await toggleOfficerActive(activeEvent.eventId, officer, active);
                      await refreshOfficers();
                      setStatusBanner(`Status panitia ${officer.officerId} diperbarui.`);
                    },
                  })
                }
                onDeleteOfficer={(officer) =>
                  setConfirmState({
                    isOpen: true,
                    title: `Hapus Panitia ${officer.officerId}?`,
                    description: `Hapus akun panitia ${officer.displayName} secara permanen?`,
                    confirmLabel: 'Hapus',
                    tone: 'danger',
                    onConfirm: async () => {
                      await deleteOfficerAccount(activeEvent.eventId, officer);
                      await refreshOfficers();
                      setStatusBanner(`Akun panitia ${officer.officerId} dihapus.`);
                    },
                  })
                }
                onImportCsvRows={async (rows: CsvParticipantInput[], onProgress) => {
                  const ttlMap = await ensureMemberTtlMap();
                  const enrichedRows = enrichParticipantsWithMemberTtl(rows, ttlMap);
                  const res = await importParticipantsBatch(activeEvent.eventId, enrichedRows, onProgress);
                  recordAuditLog({
                    eventId: activeEvent.eventId,
                    action: 'import_batch',
                    actorUid: currentMember.uid,
                    actorOfficerId: currentMember.officerId,
                    actorName: currentMember.displayName,
                    actorRole: currentMember.role,
                    targetLabel: 'Impor CSV Peserta',
                    targetId: `${res.imported} data`,
                    summary: `Mengimpor ${res.imported.toLocaleString('id-ID')} peserta (${res.skipped} dilewati)`,
                  });
                  setStatusBanner(
                    `Berhasil mengimpor ${res.imported.toLocaleString('id-ID')} peserta (${res.skipped} dilewati). Total peserta sekarang: ${res.totalParticipants.toLocaleString('id-ID')}.`
                  );
                }}
                onExportCsv={handleExportCsv}
                onRecountTotals={async () => {
                  const res = await recountEventTotals(activeEvent.eventId);
                  setDownloadedCount(res.downloadedCount);
                  setStatusBanner(
                    `Statistik diperbarui: ${res.printedCount.toLocaleString('id-ID')} dicetak, ${res.downloadedCount.toLocaleString('id-ID')} unduh PDF, ${res.printQueueCount.toLocaleString('id-ID')} antrian (dari ${res.totalParticipants.toLocaleString('id-ID')} peserta).`
                  );
                }}
                isExporting={isExporting}
                  />
                )}

                {activeTab === 'settings' && settingsSubTab === 'admin' && user && (
                  <AdminAccountsPanel
                    currentUser={user}
                    isRootAdmin={isSupabaseMode() || isBootstrappedAdminEmail(user.email)}
                    refreshKey={refreshNonce}
                    onStatusMessage={(msg) => setStatusBanner(msg)}
                    onConfirmDelete={(account, onConfirmed) =>
                      setConfirmState({
                        isOpen: true,
                        title: `Hapus Akses Admin ${account.email}?`,
                        description: `Akun ${account.displayName} (${account.email}) tidak akan lagi memiliki akses Admin ke database FORKI JEPARA.`,
                        confirmLabel: 'Hapus Akses',
                        tone: 'danger',
                        onConfirm: onConfirmed,
                      })
                    }
                  />
                )}

                {activeTab === 'settings' && settingsSubTab === 'database' && (
                  <FirebaseDatabasePanel
                    onStatusMessage={(msg) => setStatusBanner(msg)}
                    onCreateNewWorkspace={() => {
                      setActiveEvent(null);
                      setCurrentMember(null);
                    }}
                  />
                )}

                {activeTab === 'settings' && settingsSubTab === 'audit' && (
                  <AuditLogPanel
                    eventId={activeEvent.eventId}
                    eventTitle={activeEvent.title}
                    onStatusMessage={(msg) => setStatusBanner(msg)}
                    onConfirmClear={(onConfirmed) =>
                      setConfirmState({
                        isOpen: true,
                        title: 'Bersihkan Seluruh Log Aktivitas?',
                        description:
                          'Seluruh riwayat aktivitas pada acara ini akan dihapus dari perangkat ini. Tindakan ini tidak memengaruhi data peserta maupun sertifikat.',
                        confirmLabel: 'Bersihkan Log',
                        tone: 'danger',
                        onConfirm: onConfirmed,
                      })
                    }
                  />
                )}
              </div>
            )}
            </motion.div>
          </main>
        </div>
      </div>

      <ConfirmModal state={confirmState} onClose={() => setConfirmState(CLOSED_CONFIRM)} />

      <QueueNotificationStack
        items={queueToasts}
        onDismiss={(toastId) => setQueueToasts((prev) => dismissQueueToast(prev, toastId))}
        onOpenQueue={(toast) => {
          setQueueToasts((prev) => dismissQueueToast(prev, toast.id));
          setActiveTab('queue');
        }}
        onPrintNow={(toast) => {
          setQueueToasts((prev) => dismissQueueToast(prev, toast.id));
          if (!activeEvent) {
            setActiveTab('queue');
            return;
          }
          void (async () => {
            const found = await lookupParticipantByBarcode(activeEvent.eventId, toast.barcodeKey);
            if (!found) {
              setActiveTab('queue');
              return;
            }
            const ttlMap = await ensureMemberTtlMap();
            setActiveParticipant(enrichParticipantWithMemberTtl(found, ttlMap));
            setActiveTab('scan');
          })();
        }}
      />

      <BarcodeCardModal
        participants={barcodeModalParticipants}
        eventName={certConfig.eventName}
        organizer={certConfig.organizer}
        onClose={() => setBarcodeModalParticipants(null)}
        onPrintCards={(list) => {
          triggerPrint({
            type: 'cards',
            participants: list,
            eventName: certConfig.eventName,
            organizer: certConfig.organizer,
          });
        }}
      />

      <div id="print-surface" aria-hidden="true">
        {printPayload?.type === 'certificate' && (
          <img
            src={printPayload.dataUrl}
            alt={`Sertifikat ${printPayload.participantName}`}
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
    </>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <MotionConfig reducedMotion="user">
        <SmoothScrollProvider>
          <MainApp />
        </SmoothScrollProvider>
      </MotionConfig>
    </AppErrorBoundary>
  );
}

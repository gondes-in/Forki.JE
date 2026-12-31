import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  isSupabaseMode,
  OperationType,
  PASSWORD_ADMIN_EMAILS,
} from './firebase';
import { callSupabaseRpc, getSupabaseSessionToken, requireSupabaseAdminToken } from './supabaseClient';
import type {
  AppConfigDoc,
  CertificateConfig,
  CsvOfficerInput,
  CsvParticipantInput,
  EventDoc,
  MemberDoc,
  OfficerDoc,
  Participant,
  PrintQueueItem,
  PrintQueueStatus,
  TemplateAssetId,
} from '../types';
import { sanitizeFieldPositions } from './certificateLayout';
import { DEFAULT_CERT_CONFIG } from './certificateRenderer';
import { buildCertificatesCsvText } from './certificateUtils';
import { matchesParticipantSearch } from './listPagination';
import { broadcastQueueChange, subscribeQueueBroadcast } from './queueBroadcast';

export function formatIndonesianTimestamp(date: Date | null | undefined): string {
  if (!date) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function sanitizeId(raw: string, maxLen = 80): string {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
  return cleaned;
}

export function sanitizeEventSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function sanitizeOfficerId(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '')
    .slice(0, 24);
}

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const lower = email.toLowerCase();
  return lower === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() || PASSWORD_ADMIN_EMAILS.includes(lower);
}

function toDate(val: unknown): Date | null {
  if (val instanceof Timestamp) return val.toDate();
  if (val instanceof Date) return val;
  if (typeof val === 'string' && val) {
    const parsed = new Date(val);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function mapAppConfigDoc(data: Record<string, unknown>): AppConfigDoc {
  return {
    defaultEventId: String(data.defaultEventId || ''),
    defaultEventTitle: String(data.defaultEventTitle || ''),
    portalQrCode: String(data.portalQrCode || ''),
    portalQrLabel: String(data.portalQrLabel || ''),
    showPortalButton: data.showPortalButton === undefined ? true : Boolean(data.showPortalButton),
    showDownloadBarcode:
      data.showDownloadBarcode === undefined ? true : Boolean(data.showDownloadBarcode),
    updatedBy: String(data.updatedBy || ''),
    updatedAt: toDate(data.updatedAt),
  };
}

function mapOfficerDoc(id: string, data: Record<string, unknown>): OfficerDoc {
  return {
    eventId: String(data.eventId || ''),
    officerId: String(data.officerId || id),
    displayName: String(data.displayName || id),
    role: 'panitia',
    active: Boolean(data.active),
    tokenHash: String(data.tokenHash || ''),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

function mapEventDoc(id: string, data: Record<string, unknown>): EventDoc {
  return {
    eventId: id,
    title: String(data.title || id),
    ownerId: String(data.ownerId || ''),
    totalParticipants: Number(data.totalParticipants || 0),
    printedCount: Number(data.printedCount || 0),
    downloadedCount: Number(data.downloadedCount || 0),
    printQueueCount: Number(data.printQueueCount || 0),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

function mapMemberDoc(id: string, data: Record<string, unknown>): MemberDoc {
  return {
    uid: String(data.uid || id),
    officerId: String(data.officerId || 'PAN01'),
    displayName: String(data.displayName || 'Panitia'),
    email: String(data.email || ''),
    role: data.role === 'admin' ? 'admin' : 'panitia',
    active: Boolean(data.active),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

let supabaseCertMissingTtlDetected = false;
const LOCAL_CERT_TTL_CACHE_KEY = 'forki_cert_ttl_local_cache_v1';

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getSafeLocalStorage(override?: StorageLike | null): StorageLike | null {
  if (override !== undefined) return override;
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readLocalCertTtlMap(storage?: StorageLike | null): Record<string, string> {
  const store = getSafeLocalStorage(storage);
  if (!store) return {};
  try {
    const raw = store.getItem(LOCAL_CERT_TTL_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) {
        out[k] = v.trim().slice(0, 160);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveLocalCertTtlEntries(
  entries: Array<{ barcodeKey: string; ttl?: string | null }>,
  storage?: StorageLike | null
): void {
  const store = getSafeLocalStorage(storage);
  if (!store || entries.length === 0) return;
  const current = readLocalCertTtlMap(store);
  let changed = false;
  for (const item of entries) {
    const key = String(item.barcodeKey || '').trim();
    const ttl = String(item.ttl || '').trim().slice(0, 160);
    if (!key) continue;
    if (ttl) {
      if (current[key] !== ttl) {
        current[key] = ttl;
        changed = true;
      }
    }
  }
  if (!changed) return;
  try {
    // Keep cache bounded cleanly to prevent exceeding localStorage quota
    const keys = Object.keys(current);
    const trimmed =
      keys.length > 5000
        ? Object.fromEntries(keys.slice(keys.length - 5000).map((k) => [k, current[k]]))
        : current;
    store.setItem(LOCAL_CERT_TTL_CACHE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore quota errors
  }
}

function removeLocalCertTtlKeys(keys: string[], storage?: StorageLike | null): void {
  const store = getSafeLocalStorage(storage);
  if (!store || keys.length === 0) return;
  const current = readLocalCertTtlMap(store);
  let changed = false;
  for (const k of keys) {
    if (k in current) {
      delete current[k];
      changed = true;
    }
  }
  if (!changed) return;
  try {
    store.setItem(LOCAL_CERT_TTL_CACHE_KEY, JSON.stringify(current));
  } catch {
    // ignore
  }
}

function recordSupabaseCertTtlPresence(row: Record<string, unknown> | null | undefined): void {
  if (!row || typeof row !== 'object') return;
  if (
    Object.prototype.hasOwnProperty.call(row, 'ttl') ||
    Object.prototype.hasOwnProperty.call(row, 'TTL') ||
    Object.prototype.hasOwnProperty.call(row, 'tempatTanggalLahir')
  ) {
    supabaseCertMissingTtlDetected = false;
  } else {
    supabaseCertMissingTtlDetected = true;
  }
}

export function isSupabaseCertSchemaMissingTtl(): boolean {
  return supabaseCertMissingTtlDetected;
}

function mapParticipantDoc(id: string, data: Record<string, unknown>): Participant {
  const printedAtDate = toDate(data.printedAt);
  const downloadedAtDate = toDate(data.downloadedAt);
  const printQueuedAtDate = toDate(data.printQueuedAt);
  const officerId = String(data.printedByOfficerId || '');
  const officerName = String(data.printedByName || '');
  const rawQueueStatus = String(data.printQueueStatus || 'none');
  const printQueueStatus: PrintQueueStatus =
    rawQueueStatus === 'waiting' || rawQueueStatus === 'printed' ? rawQueueStatus : 'none';
  const rawTtl = data.ttl ?? data.TTL ?? data.tempatTanggalLahir ?? '';
  const serverTtl = String(rawTtl || '').trim();
  const effectiveTtl = serverTtl || readLocalCertTtlMap()[id] || '';
  return {
    barcodeKey: id,
    eventId: String(data.eventId || ''),
    barcode: String(data.barcode || id),
    name: String(data.name || 'Tanpa Nama'),
    nameLower: String(data.nameLower || '').toLowerCase(),
    ttl: effectiveTtl,
    institution: String(data.institution || ''),
    category: String(data.category || ''),
    award: String(data.award || ''),
    certificateNumber: String(data.certificateNumber || ''),
    eventName: String(data.eventName || ''),
    organizer: String(data.organizer || ''),
    isPrinted: Boolean(data.isPrinted),
    printCount: Number(data.printCount || 0),
    printedAt: formatIndonesianTimestamp(printedAtDate),
    printedAtDate,
    printedByUid: String(data.printedByUid || ''),
    printedByOfficerId: officerId,
    printedByName: officerName,
    printedBy: officerId ? `${officerId}${officerName ? ` (${officerName})` : ''}` : officerName,
    isDownloaded: Boolean(data.isDownloaded),
    downloadCount: Number(data.downloadCount || 0),
    downloadedAt: formatIndonesianTimestamp(downloadedAtDate),
    downloadedAtDate,
    isInPrintQueue: Boolean(data.isInPrintQueue),
    printQueueStatus,
    printQueuedAt: formatIndonesianTimestamp(printQueuedAtDate),
    printQueuedAtDate,
  };
}

function mapPrintQueueDoc(id: string, data: Record<string, unknown>): PrintQueueItem {
  const requestedAtDate = toDate(data.requestedAt);
  const printedAtDate = toDate(data.printedAt);
  const officerId = String(data.printedByOfficerId || '');
  const officerName = String(data.printedByName || '');
  return {
    barcodeKey: id,
    eventId: String(data.eventId || ''),
    barcode: String(data.barcode || id),
    name: String(data.name || 'Tanpa Nama'),
    institution: String(data.institution || ''),
    category: String(data.category || ''),
    award: String(data.award || ''),
    certificateNumber: String(data.certificateNumber || ''),
    status: data.status === 'printed' ? 'printed' : 'waiting',
    requestedAt: formatIndonesianTimestamp(requestedAtDate),
    requestedAtDate,
    printedAt: formatIndonesianTimestamp(printedAtDate),
    printedByUid: String(data.printedByUid || ''),
    printedByOfficerId: officerId,
    printedByName: officerName,
    printedBy: officerId ? `${officerId}${officerName ? ` (${officerName})` : ''}` : officerName,
  };
}

function settingsPayloadFromConfig(config: CertificateConfig) {
  return {
    theme: config.theme,
    eventName: String(config.eventName || '').slice(0, 160),
    organizer: String(config.organizer || '').slice(0, 160),
    heading: String(config.heading || '').slice(0, 120),
    subtitle: String(config.subtitle || '').slice(0, 160),
    bodyPrefix: String(config.bodyPrefix || '').slice(0, 240),
    cityAndDate: String(config.cityAndDate || '').slice(0, 120),
    signatory1Name: String(config.signatory1Name || '').slice(0, 120),
    signatory1Title: String(config.signatory1Title || '').slice(0, 120),
    signatory2Name: String(config.signatory2Name || '').slice(0, 120),
    signatory2Title: String(config.signatory2Title || '').slice(0, 120),
    showQrCode: Boolean(config.showQrCode),
    showCertificateNumber: Boolean(config.showCertificateNumber),
    showInstitution: Boolean(config.showInstitution),
    showAward: Boolean(config.showAward),
    showBuiltinTextOnCustom: Boolean(config.showBuiltinTextOnCustom),
    nameY: Math.max(0, Math.min(100, Number.isFinite(Number(config.nameY)) ? Number(config.nameY) : 57)),
    nameFontSize: Math.max(20, Math.min(200, Number(config.nameFontSize) || 56)),
    nameColor: String(config.nameColor || '#0F172A').slice(0, 16),
    certificateNumberY: Math.max(0, Math.min(100, Number(config.certificateNumberY ?? 16))),
    certificateNumberFontSize: Math.max(16, Math.min(80, Number(config.certificateNumberFontSize ?? 28))),
    institutionY: Math.max(0, Math.min(100, Number.isFinite(Number(config.institutionY)) ? Number(config.institutionY) : 64)),
    detailY: Math.max(0, Math.min(100, Number.isFinite(Number(config.detailY)) ? Number(config.detailY) : 71)),
    qrSize: Math.max(60, Math.min(400, Number(config.qrSize) || 180)),
    qrX: Math.max(0, Math.min(100, Number.isFinite(Number(config.qrX)) ? Number(config.qrX) : 50)),
    qrY: Math.max(0, Math.min(100, Number.isFinite(Number(config.qrY)) ? Number(config.qrY) : 84.5)),
    fieldPositions: sanitizeFieldPositions(config.fieldPositions),
    hasCustomBg: Boolean(config.hasCustomBg || config.customBgDataUrl),
    updatedAt: serverTimestamp(),
  };
}

// ---------- Events ----------

export async function listOwnedEvents(
  user: User,
  isRegisteredAdmin = false
): Promise<EventDoc[]> {
  const path = 'events';
  try {
    const q =
      isBootstrappedAdminEmail(user.email) || isRegisteredAdmin
        ? query(collection(db, path), limit(25))
        : query(collection(db, path), where('ownerId', '==', user.uid), limit(25));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapEventDoc(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getEventDoc(eventId: string): Promise<EventDoc | null> {
  if (isSupabaseMode() || !db) return null;
  const path = `events/${eventId}`;
  try {
    const snap = await getDoc(doc(db, 'events', eventId));
    if (!snap.exists()) return null;
    return mapEventDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeEvent(
  eventId: string,
  onUpdate: (event: EventDoc | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (isSupabaseMode() || !db) return () => {};
  const path = `events/${eventId}`;
  return onSnapshot(
    doc(db, 'events', eventId),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
      } else {
        onUpdate(mapEventDoc(snap.id, snap.data() as Record<string, unknown>));
      }
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function createEventWithOwner(
  eventId: string,
  title: string,
  user: User,
  officerId = 'ADMIN01'
): Promise<EventDoc> {
  const slug = sanitizeEventSlug(eventId);
  if (!slug) throw new Error('Kode Acara tidak valid. Gunakan huruf, angka, dan tanda hubung.');

  const eventRef = doc(db, 'events', slug);
  const existing = await getDoc(eventRef);
  if (existing.exists()) {
    throw new Error(`Kode Acara "${slug}" sudah dipakai. Pilih kode lain.`);
  }

  const cleanOfficerId = sanitizeOfficerId(officerId) || 'ADMIN01';
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Admin').slice(0, 80);

  try {
    await setDoc(eventRef, {
      title: title.trim().slice(0, 120) || slug,
      ownerId: user.uid,
      totalParticipants: 0,
      printedCount: 0,
      downloadedCount: 0,
      printQueueCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `events/${slug}`);
  }

  try {
    await setDoc(doc(db, 'events', slug, 'members', user.uid), {
      uid: user.uid,
      officerId: cleanOfficerId,
      displayName,
      email: (user.email || '').slice(0, 160),
      role: 'admin',
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `events/${slug}/members/${user.uid}`);
  }

  try {
    const initialConfig: CertificateConfig = {
      ...DEFAULT_CERT_CONFIG,
      eventName: title.trim().slice(0, 160) || DEFAULT_CERT_CONFIG.eventName,
    };
    await setDoc(
      doc(db, 'events', slug, 'settings', 'certificate'),
      settingsPayloadFromConfig(initialConfig)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `events/${slug}/settings/certificate`);
  }

  // Auto-set default active competition on /config/app when bootstrapped admin creates the first event
  if (isBootstrappedAdminEmail(user.email)) {
    try {
      const cfg = await getAppConfig();
      if (!cfg?.defaultEventId) {
        await saveAppConfig(slug, title.trim().slice(0, 120) || slug);
      }
    } catch {
      // non-fatal
    }
  }

  return (await getEventDoc(slug))!;
}

export async function updateEventTitle(eventId: string, title: string): Promise<void> {
  const cleanTitle = title.trim().slice(0, 120);
  if (!cleanTitle) throw new Error('Nama acara tidak boleh kosong.');
  const path = `events/${eventId}`;
  try {
    await updateDoc(doc(db, 'events', eventId), {
      title: cleanTitle,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------- Global Auto-Connect App Config ----------

export async function getAppConfig(): Promise<AppConfigDoc | null> {
  if (isSupabaseMode() || !db) return null;
  try {
    const snap = await getDoc(doc(db, 'config', 'app'));
    if (!snap.exists()) return null;
    return mapAppConfigDoc(snap.data() as Record<string, unknown>);
  } catch {
    return null;
  }
}

export function subscribeAppConfig(
  onUpdate: (cfg: AppConfigDoc | null) => void
): Unsubscribe {
  if (isSupabaseMode() || !db) return () => {};
  return onSnapshot(
    doc(db, 'config', 'app'),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(mapAppConfigDoc(snap.data() as Record<string, unknown>));
    },
    () => {
      onUpdate(null);
    }
  );
}

export async function saveAppConfig(
  defaultEventId: string,
  defaultEventTitle: string,
  options?: {
    portalQrCode?: string;
    portalQrLabel?: string;
    showPortalButton?: boolean;
    showDownloadBarcode?: boolean;
  }
): Promise<void> {
  const uid = auth?.currentUser?.uid;
  if (!uid) throw new Error('Hanya Admin utama yang bisa mengubah pengaturan aplikasi.');
  const slug = sanitizeEventSlug(defaultEventId);
  const path = 'config/app';
  const payload: Record<string, unknown> = {
    defaultEventId: slug,
    defaultEventTitle: defaultEventTitle.trim().slice(0, 120) || slug,
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };
  if (options?.portalQrCode !== undefined) {
    payload.portalQrCode = options.portalQrCode.trim().slice(0, 80);
  }
  if (options?.portalQrLabel !== undefined) {
    payload.portalQrLabel = options.portalQrLabel.trim().slice(0, 120);
  }
  if (options?.showPortalButton !== undefined) {
    payload.showPortalButton = Boolean(options.showPortalButton);
  }
  if (options?.showDownloadBarcode !== undefined) {
    payload.showDownloadBarcode = Boolean(options.showDownloadBarcode);
  }
  try {
    await setDoc(doc(db, 'config', 'app'), payload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---------- Admin-Managed Officer Accounts (No Gmail Required!) ----------

export async function hashOfficerPin(
  eventId: string,
  officerId: string,
  pin: string
): Promise<string> {
  const cleanEvent = sanitizeEventSlug(eventId);
  const cleanOfficer = sanitizeOfficerId(officerId);
  const cleanPin = pin.trim();
  const payload = `${cleanEvent}:${cleanOfficer}:${cleanPin}`;
  const bytes = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function listOfficers(eventId: string): Promise<OfficerDoc[]> {
  if (isSupabaseMode() || !db) return [];
  const path = `events/${eventId}/officers`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    return snap.docs
      .map((d) => mapOfficerDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => Number(b.active) - Number(a.active) || a.officerId.localeCompare(b.officerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertOfficer(eventId: string, input: CsvOfficerInput): Promise<OfficerDoc> {
  const cleanId = sanitizeOfficerId(input.officerId);
  if (cleanId.length < 2) {
    throw new Error('ID Panitia minimal 2 karakter (huruf/angka, contoh: PAN01).');
  }
  const cleanName = input.displayName.trim().slice(0, 80);
  if (!cleanName) throw new Error('Nama Panitia wajib diisi.');
  const cleanPin = input.pin.trim();
  if (cleanPin.length < 3) {
    throw new Error('PIN minimal 3 karakter.');
  }

  const active = input.active !== false;
  const newTokenHash = await hashOfficerPin(eventId, cleanId, cleanPin);
  const officerRef = doc(db, 'events', eventId, 'officers', cleanId);
  const existingSnap = await getDoc(officerRef);
  const oldData = existingSnap.exists() ? (existingSnap.data() as Record<string, unknown>) : null;
  const oldTokenHash = typeof oldData?.tokenHash === 'string' ? oldData.tokenHash : '';

  const batch = writeBatch(db);
  if (existingSnap.exists()) {
    batch.update(officerRef, {
      displayName: cleanName,
      active,
      tokenHash: newTokenHash,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(officerRef, {
      eventId,
      officerId: cleanId,
      displayName: cleanName,
      role: 'panitia',
      active,
      tokenHash: newTokenHash,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  if (oldTokenHash && oldTokenHash !== newTokenHash) {
    batch.delete(doc(db, 'events', eventId, 'officerLogins', oldTokenHash));
  }

  batch.set(doc(db, 'events', eventId, 'officerLogins', newTokenHash), {
    eventId,
    officerId: cleanId,
    displayName: cleanName,
    role: 'panitia',
    active,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `events/${eventId}/officers/${cleanId}`);
  }

  const fresh = await getDoc(officerRef);
  return mapOfficerDoc(fresh.id, fresh.data() as Record<string, unknown>);
}

export async function importOfficersBatch(
  eventId: string,
  rows: CsvOfficerInput[]
): Promise<{ imported: number; skipped: number }> {
  let imported = 0;
  let skipped = 0;
  for (const row of rows) {
    const id = sanitizeOfficerId(row.officerId);
    const name = row.displayName.trim();
    const pin = row.pin.trim();
    if (id.length < 2 || !name || pin.length < 3) {
      skipped++;
      continue;
    }
    await upsertOfficer(eventId, { ...row, officerId: id, displayName: name, pin });
    imported++;
  }
  return { imported, skipped };
}

export async function toggleOfficerActive(
  eventId: string,
  officer: OfficerDoc,
  active: boolean
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'events', eventId, 'officers', officer.officerId), {
    active,
    updatedAt: serverTimestamp(),
  });
  if (officer.tokenHash) {
    batch.update(doc(db, 'events', eventId, 'officerLogins', officer.tokenHash), {
      active,
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `events/${eventId}/officers/${officer.officerId}`);
  }
}

export async function deleteOfficerAccount(eventId: string, officer: OfficerDoc): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'events', eventId, 'officers', officer.officerId));
  if (officer.tokenHash) {
    batch.delete(doc(db, 'events', eventId, 'officerLogins', officer.tokenHash));
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `events/${eventId}/officers/${officer.officerId}`);
  }
}

/**
 * Login committee officer using ID Panitia + PIN (ZERO Gmail required!).
 */
export async function loginOfficerWithPin(
  eventId: string,
  rawOfficerId: string,
  rawPin: string
): Promise<MemberDoc> {
  const slug = sanitizeEventSlug(eventId);
  const cleanId = sanitizeOfficerId(rawOfficerId);
  const cleanPin = rawPin.trim();
  if (!slug) throw new Error('Kode Acara belum tersedia. Hubungi Admin utama.');
  if (cleanId.length < 2 || !cleanPin) {
    throw new Error('Isi ID Panitia dan PIN terlebih dahulu.');
  }

  const tokenHash = await hashOfficerPin(slug, cleanId, cleanPin);
  const snap = await getDoc(doc(db, 'events', slug, 'officerLogins', tokenHash));
  if (!snap.exists()) {
    throw new Error('ID Panitia atau PIN salah.');
  }
  const data = snap.data() as Record<string, unknown>;
  if (!data.active) {
    throw new Error(`Akun panitia ${cleanId} sedang dinonaktifkan oleh Admin.`);
  }

  return {
    uid: `officer:${cleanId}`,
    officerId: cleanId,
    displayName: String(data.displayName || cleanId),
    email: '',
    role: 'panitia',
    active: true,
    createdAt: null,
    updatedAt: toDate(data.updatedAt),
  };
}

// ---------- Google Members (Admin/Owner) ----------

export async function getMemberDoc(eventId: string, uid: string): Promise<MemberDoc | null> {
  const path = `events/${eventId}/members/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'events', eventId, 'members', uid));
    if (!snap.exists()) return null;
    return mapMemberDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function requestJoinEvent(
  eventId: string,
  officerId: string,
  displayName: string,
  user: User
): Promise<MemberDoc> {
  const path = `events/${eventId}/members/${user.uid}`;
  const cleanId = sanitizeOfficerId(officerId);
  if (cleanId.length < 2) {
    throw new Error('ID Panitia minimal 2 karakter (huruf/angka, contoh: PAN01).');
  }
  const cleanName = displayName.trim().slice(0, 80);
  if (!cleanName) throw new Error('Nama Panitia wajib diisi.');

  try {
    await setDoc(doc(db, 'events', eventId, 'members', user.uid), {
      uid: user.uid,
      officerId: cleanId,
      displayName: cleanName,
      email: (user.email || '').slice(0, 160),
      role: 'panitia',
      active: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return (await getMemberDoc(eventId, user.uid))!;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listMembers(eventId: string): Promise<MemberDoc[]> {
  const path = `events/${eventId}/members`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    return snap.docs
      .map((d) => mapMemberDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => Number(b.active) - Number(a.active) || a.officerId.localeCompare(b.officerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateMemberDoc(
  eventId: string,
  memberUid: string,
  patch: Pick<MemberDoc, 'officerId' | 'displayName' | 'role' | 'active'>
): Promise<void> {
  const path = `events/${eventId}/members/${memberUid}`;
  try {
    await updateDoc(doc(db, 'events', eventId, 'members', memberUid), {
      officerId: sanitizeOfficerId(patch.officerId) || 'PAN01',
      displayName: patch.displayName.trim().slice(0, 80) || 'Panitia',
      role: patch.role,
      active: Boolean(patch.active),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMemberDoc(eventId: string, memberUid: string): Promise<void> {
  const path = `events/${eventId}/members/${memberUid}`;
  try {
    await deleteDoc(doc(db, 'events', eventId, 'members', memberUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- High-Scale Participants (10,000+ ready) ----------

/**
 * O(1) barcode lookup directly by Firestore document ID = 1 read unit & ~50ms latency.
 */
async function tryFetchFirebaseMemberTtl(nameLower: string): Promise<string> {
  if (!db || !nameLower) return '';
  try {
    const snap = await getDocs(
      query(
        collection(db, 'forkiMembers'),
        where('nameLower', '==', nameLower),
        limit(1)
      )
    );
    if (snap.empty) return '';
    const data = snap.docs[0].data() as Record<string, unknown>;
    return typeof data.ttl === 'string' ? data.ttl.trim() : '';
  } catch {
    return '';
  }
}

export async function lookupParticipantByBarcode(
  eventId: string,
  rawBarcode: string
): Promise<Participant | null> {
  const cleaned = rawBarcode.trim();
  const key = sanitizeId(cleaned, 80);
  if (!cleaned || !key) return null;

  if (isSupabaseMode()) {
    const row = await callSupabaseRpc<Record<string, unknown> | null>(
      'forki_lookup_certificate_by_code',
      { p_code: cleaned }
    );
    if (!row) return null;
    recordSupabaseCertTtlPresence(row);
    return mapParticipantDoc(String(row.barcodeKey || key), row);
  }

  const path = `events/${eventId}/participants/${key}`;
  try {
    const snap = await getDoc(doc(db, 'events', eventId, 'participants', key));
    if (snap.exists()) {
      const mapped = mapParticipantDoc(snap.id, snap.data() as Record<string, unknown>);
      if (!mapped.ttl && mapped.nameLower) {
        const memberTtl = await tryFetchFirebaseMemberTtl(mapped.nameLower);
        if (memberTtl) return { ...mapped, ttl: memberTtl };
      }
      return mapped;
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Public certificate lookup by full name with optional institution filter.
 * Supports both Supabase mode (RPC) and Firebase mode (prefix query + client filter).
 */
export async function lookupCertificatesByName(
  eventId: string,
  rawName: string,
  rawInstitution = '',
  maxResults = 25
): Promise<Participant[]> {
  const normalizedName = rawName.trim().replace(/\s+/g, ' ').toLowerCase();
  const normalizedInst = rawInstitution.trim().replace(/\s+/g, ' ').toLowerCase();
  if (normalizedName.length < 3) {
    throw new Error('Masukkan minimal 3 karakter Nama Lengkap.');
  }

  if (isSupabaseMode()) {
    const rows = await callSupabaseRpc<Array<Record<string, unknown>>>(
      'forki_lookup_certificates_by_name',
      {
        p_name: normalizedName,
        p_institution: normalizedInst,
      }
    );
    if (rows && rows.length > 0) recordSupabaseCertTtlPresence(rows[0]);
    return (rows || []).map((r) => mapParticipantDoc(String(r.barcodeKey || ''), r));
  }

  const matches = await searchParticipantsByName(eventId, normalizedName, 50);
  const filtered = matches
    .filter((p) => {
      const nameMatch = p.name.toLowerCase().includes(normalizedName);
      const instMatch =
        !normalizedInst || p.institution.toLowerCase().includes(normalizedInst);
      return nameMatch && instMatch;
    })
    .sort((a, b) => {
      const aExact = a.name.trim().toLowerCase() === normalizedName ? 0 : 1;
      const bExact = b.name.trim().toLowerCase() === normalizedName ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      return a.name.localeCompare(b.name);
    });
  const sliced = filtered.slice(0, maxResults);
  const missingTtlNames = Array.from(
    new Set(sliced.filter((p) => !p.ttl && p.nameLower).map((p) => p.nameLower))
  );
  if (missingTtlNames.length === 0) return sliced;

  const ttlEntries = await Promise.all(
    missingTtlNames.map(async (nl) => [nl, await tryFetchFirebaseMemberTtl(nl)] as const)
  );
  const ttlLookup = new Map(ttlEntries.filter(([, ttl]) => Boolean(ttl)));
  if (ttlLookup.size === 0) return sliced;
  return sliced.map((p) =>
    !p.ttl && p.nameLower && ttlLookup.has(p.nameLower)
      ? { ...p, ttl: ttlLookup.get(p.nameLower)! }
      : p
  );
}

export async function searchParticipantsByName(
  eventId: string,
  searchText: string,
  maxResults = 25
): Promise<Participant[]> {
  const lower = searchText.trim().toLowerCase();
  if (!lower) return [];
  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    const rows = await callSupabaseRpc<Array<Record<string, unknown>>>(
      'forki_certificates_search',
      { p_token: token, p_search: lower, p_limit: maxResults }
    );
    if (rows && rows.length > 0) recordSupabaseCertTtlPresence(rows[0]);
    return (rows || []).map((r) => mapParticipantDoc(String(r.barcodeKey || ''), r));
  }
  const path = `events/${eventId}/participants`;
  try {
    const q = query(
      collection(db, path),
      where('eventId', '==', eventId),
      where('nameLower', '>=', lower),
      where('nameLower', '<=', lower + '\uf8ff'),
      orderBy('nameLower'),
      orderBy(documentId()),
      limit(maxResults)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapParticipantDoc(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchParticipantsPage(
  eventId: string,
  options: {
    filter: 'all' | 'queue' | 'printed' | 'pending' | 'downloaded';
    pageSize?: number;
    cursor?: QueryDocumentSnapshot | null;
    offset?: number;
  }
): Promise<{
  items: Participant[];
  lastCursor: QueryDocumentSnapshot | null;
  hasMore: boolean;
  totalCount?: number;
}> {
  const pageSize = options.pageSize ?? 50;
  if (isSupabaseMode()) {
    const token = getSupabaseSessionToken();
    if (!token) return { items: [], lastCursor: null, hasMore: false, totalCount: 0 };
    const res = await callSupabaseRpc<{
      items?: Array<Record<string, unknown>>;
      hasMore?: boolean;
      total?: number;
    }>('forki_certificates_list', {
      p_token: token,
      p_filter: options.filter || 'all',
      p_limit: pageSize,
      p_offset: options.offset ?? 0,
    });
    const items = (res?.items || []).map((r) => mapParticipantDoc(String(r.barcodeKey || ''), r));
    if (res?.items && res.items.length > 0) {
      recordSupabaseCertTtlPresence(res.items[0]);
    }
    return {
      items,
      lastCursor: null,
      hasMore: Boolean(res?.hasMore),
      totalCount: typeof res?.total === 'number' ? res.total : undefined,
    };
  }
  if (!db) {
    return { items: [], lastCursor: null, hasMore: false, totalCount: 0 };
  }
  const path = `events/${eventId}/participants`;
  try {
    const constraints = [where('eventId', '==', eventId)];
    if (options.filter === 'printed') {
      constraints.push(where('isPrinted', '==', true));
    } else if (options.filter === 'pending') {
      constraints.push(where('isPrinted', '==', false));
    } else if (options.filter === 'downloaded') {
      constraints.push(where('isDownloaded', '==', true));
    } else if (options.filter === 'queue') {
      constraints.push(where('printQueueStatus', '==', 'waiting'));
    }
    const q = options.cursor
      ? query(
          collection(db, path),
          ...constraints,
          orderBy('nameLower'),
          orderBy(documentId()),
          startAfter(options.cursor),
          limit(pageSize + 1)
        )
      : query(
          collection(db, path),
          ...constraints,
          orderBy('nameLower'),
          orderBy(documentId()),
          limit(pageSize + 1)
        );
    const snap = await getDocs(q);
    const hasMore = snap.docs.length > pageSize;
    const slice = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    return {
      items: slice.map((d) => mapParticipantDoc(d.id, d.data() as Record<string, unknown>)),
      lastCursor: slice.length > 0 ? slice[slice.length - 1] : null,
      hasMore,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Multi-field certificate search for Admin:
 * checks exact barcode/code lookup + server substring/prefix search,
 * and falls back to multi-field scanning (category, award, eventName, multi-word queries) when needed.
 */
export async function searchParticipantsSmart(
  eventId: string,
  searchText: string,
  maxFallbackScan = 3000
): Promise<Participant[]> {
  const cleaned = searchText.trim();
  if (!cleaned) return [];

  const [exact, serverMatches] = await Promise.all([
    lookupParticipantByBarcode(eventId, cleaned).catch(() => null),
    searchParticipantsByName(eventId, cleaned, 200).catch(() => []),
  ]);

  const merged = new Map<string, Participant>();
  if (exact) merged.set(exact.barcodeKey, exact);
  for (const m of serverMatches) {
    if (!merged.has(m.barcodeKey)) {
      merged.set(m.barcodeKey, m);
    }
  }

  if (merged.size > 0) {
    return Array.from(merged.values());
  }

  // Fallback multi-field scan (handles category, award, eventName, or multi-token queries)
  const collected: Participant[] = [];
  let cursor: QueryDocumentSnapshot | null = null;
  let offset = 0;
  const BATCH = 500;

  while (collected.length < maxFallbackScan) {
    const page = await fetchParticipantsPage(eventId, {
      filter: 'all',
      pageSize: BATCH,
      cursor,
      offset,
    });
    for (const item of page.items) {
      if (matchesParticipantSearch(item, cleaned)) {
        collected.push(item);
      }
    }
    if (!page.hasMore || page.items.length === 0) break;
    if (isSupabaseMode()) {
      offset += BATCH;
      if (offset >= maxFallbackScan) break;
    } else if (page.lastCursor) {
      cursor = page.lastCursor;
    } else {
      break;
    }
  }

  return collected;
}

/**
 * Atomic print record: updates participant doc, clears waiting queue ticket if present,
 * and increments event printedCount ONLY on first print.
 */
export async function markParticipantPrinted(
  eventId: string,
  participant: Participant,
  officer: { uid: string; officerId: string; displayName: string }
): Promise<Participant> {
  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    const row = await callSupabaseRpc<Record<string, unknown>>(
      'forki_certificates_mark_printed',
      {
        p_token: token,
        p_barcode_key: participant.barcodeKey,
        p_officer_id: officer.officerId.slice(0, 24),
        p_officer_name: officer.displayName.slice(0, 80),
      }
    );
    const updated = mapParticipantDoc(String(row.barcodeKey || participant.barcodeKey), row);
    broadcastQueueChange(eventId, 'queue_printed', {
      barcodeKey: participant.barcodeKey,
      participantName: participant.name,
    });
    return updated;
  }

  const uid = auth?.currentUser?.uid || officer.uid;
  const batch = writeBatch(db);
  const pRef = doc(db, 'events', eventId, 'participants', participant.barcodeKey);
  const eRef = doc(db, 'events', eventId);
  const qRef = doc(db, 'events', eventId, 'printQueue', participant.barcodeKey);

  // Check if a print queue ticket exists before batching its status update
  let hasQueueDoc = false;
  try {
    const qSnap = await getDoc(qRef);
    hasQueueDoc = qSnap.exists();
  } catch {
    hasQueueDoc = false;
  }

  batch.update(pRef, {
    isPrinted: true,
    printCount: increment(1),
    printedAt: serverTimestamp(),
    printedByUid: uid,
    printedByOfficerId: officer.officerId.slice(0, 24),
    printedByName: officer.displayName.slice(0, 80),
    isInPrintQueue: false,
    printQueueStatus: hasQueueDoc ? 'printed' : 'none',
    updatedAt: serverTimestamp(),
  });

  if (hasQueueDoc) {
    batch.update(qRef, {
      status: 'printed',
      printedAt: serverTimestamp(),
      printedByUid: uid,
      printedByOfficerId: officer.officerId.slice(0, 24),
      printedByName: officer.displayName.slice(0, 80),
      updatedAt: serverTimestamp(),
    });
  }

  if (!participant.isPrinted) {
    batch.update(eRef, {
      printedCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `events/${eventId}/participants/${participant.barcodeKey}`);
  }

  broadcastQueueChange(eventId, 'queue_printed', {
    barcodeKey: participant.barcodeKey,
    participantName: participant.name,
  });
  return (await lookupParticipantByBarcode(eventId, participant.barcodeKey)) || participant;
}

/**
 * Public Participant Portal: strictly record PDF download (+1 only, immutable identity).
 */
export async function recordParticipantDownload(
  eventId: string,
  participant: Participant
): Promise<Participant> {
  if (isSupabaseMode()) {
    try {
      const row = await callSupabaseRpc<Record<string, unknown> | null>(
        'forki_record_certificate_download',
        { p_barcode_key: participant.barcodeKey }
      );
      if (row) return mapParticipantDoc(String(row.barcodeKey || participant.barcodeKey), row);
    } catch {
      // keep download smooth even if counter update fails
    }
    return {
      ...participant,
      isDownloaded: true,
      downloadCount: participant.downloadCount + 1,
      downloadedAt: formatIndonesianTimestamp(new Date()),
    };
  }

  const path = `events/${eventId}/participants/${participant.barcodeKey}`;
  try {
    await updateDoc(doc(db, 'events', eventId, 'participants', participant.barcodeKey), {
      isDownloaded: true,
      downloadCount: increment(1),
      downloadedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  return (await lookupParticipantByBarcode(eventId, participant.barcodeKey)) || {
    ...participant,
    isDownloaded: true,
    downloadCount: participant.downloadCount + 1,
    downloadedAt: formatIndonesianTimestamp(new Date()),
  };
}

/**
 * Public Participant Portal: enqueue participant's certificate into the live committee Print Queue.
 */
export async function requestParticipantPrintQueue(
  eventId: string,
  participant: Participant
): Promise<PrintQueueItem> {
  if (isSupabaseMode()) {
    try {
      const row = await callSupabaseRpc<Record<string, unknown>>(
        'forki_request_certificate_print',
        { p_barcode_key: participant.barcodeKey }
      );
      const item = mapPrintQueueDoc(String(row.barcodeKey || participant.barcodeKey), row);
      broadcastQueueChange(eventId, 'queue_added', {
        barcodeKey: participant.barcodeKey,
        participantName: participant.name,
      });
      return item;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/could not find the function|does not exist|pgrst202/i.test(msg)) {
        throw new Error(
          'Fungsi Antrian Cetak belum aktif di Supabase. Jalankan ulang SQL terbaru dari file PANDUAN_SCHEMA_SERTIFIKAT_SUPABASE.txt di Supabase SQL Editor.'
        );
      }
      throw err;
    }
  }

  const qRef = doc(db, 'events', eventId, 'printQueue', participant.barcodeKey);
  const pRef = doc(db, 'events', eventId, 'participants', participant.barcodeKey);

  let existingQueue: PrintQueueItem | null = null;
  try {
    const snap = await getDoc(qRef);
    if (snap.exists()) {
      existingQueue = mapPrintQueueDoc(snap.id, snap.data() as Record<string, unknown>);
    }
  } catch {
    existingQueue = null;
  }

  if (existingQueue && existingQueue.status === 'waiting') {
    return existingQueue;
  }

  const batch = writeBatch(db);
  if (!existingQueue) {
    batch.set(qRef, {
      eventId,
      barcodeKey: participant.barcodeKey,
      barcode: participant.barcode,
      name: participant.name,
      institution: participant.institution,
      category: participant.category,
      award: participant.award,
      certificateNumber: participant.certificateNumber,
      status: 'waiting',
      requestedAt: serverTimestamp(),
      printedAt: null,
      printedByUid: '',
      printedByOfficerId: '',
      printedByName: '',
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(qRef, {
      status: 'waiting',
      requestedAt: serverTimestamp(),
      printedAt: null,
      printedByUid: '',
      printedByOfficerId: '',
      printedByName: '',
      updatedAt: serverTimestamp(),
    });
  }

  batch.update(pRef, {
    isInPrintQueue: true,
    printQueueStatus: 'waiting',
    printQueuedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `events/${eventId}/printQueue/${participant.barcodeKey}`);
  }

  const fresh = await getDoc(qRef);
  const item = mapPrintQueueDoc(fresh.id, fresh.data() as Record<string, unknown>);
  broadcastQueueChange(eventId, 'queue_added', {
    barcodeKey: participant.barcodeKey,
    participantName: participant.name,
  });
  return item;
}

export function subscribeMyPrintTicket(
  eventId: string,
  barcodeKey: string,
  onUpdate: (ticket: PrintQueueItem | null) => void
): Unsubscribe {
  if (isSupabaseMode()) {
    let active = true;
    const poll = async () => {
      try {
        const row = await callSupabaseRpc<Record<string, unknown> | null>(
          'forki_get_certificate_print_ticket',
          { p_barcode_key: barcodeKey }
        );
        if (!active) return;
        onUpdate(row ? mapPrintQueueDoc(String(row.barcodeKey || barcodeKey), row) : null);
      } catch {
        // silent if function not migrated yet or transient network issue
      }
    };
    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, 4500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }
  if (!db) return () => {};
  return onSnapshot(
    doc(db, 'events', eventId, 'printQueue', barcodeKey),
    (snap) => {
      if (!snap.exists()) onUpdate(null);
      else onUpdate(mapPrintQueueDoc(snap.id, snap.data() as Record<string, unknown>));
    },
    () => {
      // silent if ticket not created yet
    }
  );
}

export function subscribePrintQueueWaiting(
  eventId: string,
  onUpdate: (items: PrintQueueItem[]) => void,
  onError?: (err: unknown) => void,
  options?: { fastPolling?: boolean; onSync?: (syncedAt: Date) => void }
): Unsubscribe {
  const fastPolling = options?.fastPolling ?? true;
  if (isSupabaseMode()) {
    let active = true;
    let inFlight = false;
    let timerId: number | null = null;

    const poll = async () => {
      if (!active || inFlight) return;
      const token = getSupabaseSessionToken();
      if (!token) {
        if (active) onUpdate([]);
        return;
      }
      inFlight = true;
      try {
        const rows = await callSupabaseRpc<Array<Record<string, unknown>>>(
          'forki_certificates_queue_list',
          { p_token: token }
        );
        if (!active) return;
        onUpdate((rows || []).map((r) => mapPrintQueueDoc(String(r.barcodeKey || ''), r)));
        options?.onSync?.(new Date());
      } catch (err) {
        if (active) onError?.(err);
      } finally {
        inFlight = false;
      }
    };

    const scheduleNext = () => {
      if (!active) return;
      if (timerId !== null) window.clearTimeout(timerId);
      const isHidden = typeof document !== 'undefined' && document.hidden;
      const delayMs = isHidden ? 8000 : fastPolling ? 2000 : 4000;
      timerId = window.setTimeout(() => {
        void poll().finally(scheduleNext);
      }, delayMs);
    };

    const triggerImmediateSync = () => {
      if (!active) return;
      void poll();
    };

    const onVisibility = () => {
      if (!document.hidden) triggerImmediateSync();
    };

    void poll().finally(scheduleNext);
    const unsubBroadcast = subscribeQueueBroadcast(eventId, () => {
      triggerImmediateSync();
    });
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', triggerImmediateSync);
      window.addEventListener('online', triggerImmediateSync);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    return () => {
      active = false;
      if (timerId !== null) window.clearTimeout(timerId);
      unsubBroadcast();
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', triggerImmediateSync);
        window.removeEventListener('online', triggerImmediateSync);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }
  if (!db) return () => {};
  const path = `events/${eventId}/printQueue`;
  const q = query(
    collection(db, path),
    where('eventId', '==', eventId),
    where('status', '==', 'waiting'),
    limit(200)
  );
  const unsubSnapshot = onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapPrintQueueDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (a.requestedAtDate?.getTime() || 0) - (b.requestedAtDate?.getTime() || 0));
      onUpdate(list);
      options?.onSync?.(new Date());
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
  // Instant optimistic signal when another tab on the same browser updates the queue
  const unsubBroadcast = subscribeQueueBroadcast(eventId, (msg) => {
    if (msg.kind === 'queue_removed' || msg.kind === 'queue_printed') {
      options?.onSync?.(new Date());
    }
  });
  return () => {
    unsubSnapshot();
    unsubBroadcast();
  };
}

export async function removePrintQueueTicket(
  eventId: string,
  barcodeKey: string
): Promise<void> {
  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    await callSupabaseRpc('forki_certificates_queue_remove', {
      p_token: token,
      p_barcode_key: barcodeKey,
    });
    broadcastQueueChange(eventId, 'queue_removed', { barcodeKey });
    return;
  }
  const batch = writeBatch(db);
  batch.delete(doc(db, 'events', eventId, 'printQueue', barcodeKey));
  batch.update(doc(db, 'events', eventId, 'participants', barcodeKey), {
    isInPrintQueue: false,
    printQueueStatus: 'none',
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
    broadcastQueueChange(eventId, 'queue_removed', { barcodeKey });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `events/${eventId}/printQueue/${barcodeKey}`);
  }
}

export async function resetParticipantPrintStatus(
  eventId: string,
  participant: Participant
): Promise<void> {
  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    await callSupabaseRpc('forki_certificates_reset_print', {
      p_token: token,
      p_barcode_key: participant.barcodeKey,
    });
    return;
  }
  const batch = writeBatch(db);
  const pRef = doc(db, 'events', eventId, 'participants', participant.barcodeKey);
  const eRef = doc(db, 'events', eventId);

  batch.update(pRef, {
    isPrinted: false,
    printedAt: null,
    printedByUid: '',
    printedByOfficerId: '',
    printedByName: '',
    isInPrintQueue: false,
    printQueueStatus: 'none',
    updatedAt: serverTimestamp(),
  });

  if (participant.isPrinted) {
    batch.update(eRef, {
      printedCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    broadcastQueueChange(eventId, 'queue_refresh', { barcodeKey: participant.barcodeKey });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `events/${eventId}/participants/${participant.barcodeKey}`);
  }
}

export async function upsertParticipantDoc(
  eventId: string,
  input: CsvParticipantInput,
  existingBarcodeKey?: string
): Promise<Participant> {
  const rawBarcode = (input.barcode || input.certificateNumber || '').trim().slice(0, 80);
  const rawCertNum = (input.certificateNumber || rawBarcode).trim().slice(0, 100);
  const cleanName = input.name.trim().replace(/\s+/g, ' ').slice(0, 160);
  const effectiveKey =
    (existingBarcodeKey || '').trim() ||
    sanitizeId(rawBarcode || rawCertNum, 80);

  if (!effectiveKey || !cleanName) {
    throw new Error('Kode / Nomor sertifikat dan Nama Lengkap wajib diisi.');
  }

  const normalizedPayload = {
    barcodeKey: effectiveKey,
    barcode: (rawBarcode || rawCertNum || effectiveKey).slice(0, 80),
    name: cleanName,
    ttl: (input.ttl || '').trim().slice(0, 160),
    institution: (input.institution || '').trim().slice(0, 160),
    category: (input.category || '').trim().slice(0, 120),
    award: (input.award || '').trim().slice(0, 120),
    certificateNumber: rawCertNum,
    eventName: (input.eventName || '').trim().slice(0, 160),
    organizer: (input.organizer || '').trim().slice(0, 160),
  };

  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    const row = await callSupabaseRpc<Record<string, unknown>>('forki_certificates_upsert', {
      p_token: token,
      p_payload: normalizedPayload,
    });
    if (row) recordSupabaseCertTtlPresence(row);
    if (normalizedPayload.ttl) {
      saveLocalCertTtlEntries([{ barcodeKey: effectiveKey, ttl: normalizedPayload.ttl }]);
    } else {
      removeLocalCertTtlKeys([effectiveKey]);
    }
    const mapped = mapParticipantDoc(String(row?.barcodeKey || effectiveKey), row || normalizedPayload);
    return !mapped.ttl && normalizedPayload.ttl ? { ...mapped, ttl: normalizedPayload.ttl } : mapped;
  }

  const ref = doc(db, 'events', eventId, 'participants', effectiveKey);
  try {
    const snap = await getDoc(ref);
    const exists = snap.exists();
    if (exists) {
      await setDoc(
        ref,
        {
          barcode: normalizedPayload.barcode,
          name: normalizedPayload.name,
          nameLower: normalizedPayload.name.toLowerCase(),
          ttl: normalizedPayload.ttl,
          institution: normalizedPayload.institution,
          category: normalizedPayload.category,
          award: normalizedPayload.award,
          certificateNumber: normalizedPayload.certificateNumber,
          eventName: normalizedPayload.eventName,
          organizer: normalizedPayload.organizer,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } else {
      const batch = writeBatch(db);
      batch.set(ref, {
        eventId,
        barcode: normalizedPayload.barcode,
        name: normalizedPayload.name,
        nameLower: normalizedPayload.name.toLowerCase(),
        ttl: normalizedPayload.ttl,
        institution: normalizedPayload.institution,
        category: normalizedPayload.category,
        award: normalizedPayload.award,
        certificateNumber: normalizedPayload.certificateNumber,
        eventName: normalizedPayload.eventName,
        organizer: normalizedPayload.organizer,
        isPrinted: false,
        printCount: 0,
        printedAt: null,
        printedByUid: '',
        printedByOfficerId: '',
        printedByName: '',
        isDownloaded: false,
        downloadCount: 0,
        downloadedAt: null,
        isInPrintQueue: false,
        printQueueStatus: 'none',
        printQueuedAt: null,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'events', eventId), {
        totalParticipants: increment(1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    }
    const updatedSnap = await getDoc(ref);
    if (updatedSnap.exists()) {
      return mapParticipantDoc(updatedSnap.id, updatedSnap.data() as Record<string, unknown>);
    }
    return mapParticipantDoc(effectiveKey, { ...normalizedPayload, eventId });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `events/${eventId}/participants/${effectiveKey}`);
  }
}

export async function deleteParticipantDoc(
  eventId: string,
  participant: Participant
): Promise<void> {
  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    await callSupabaseRpc('forki_certificates_delete', {
      p_token: token,
      p_barcode_key: participant.barcodeKey,
    });
    return;
  }
  const batch = writeBatch(db);
  batch.delete(doc(db, 'events', eventId, 'participants', participant.barcodeKey));
  const patch: Record<string, unknown> = {
    totalParticipants: increment(-1),
    updatedAt: serverTimestamp(),
  };
  if (participant.isPrinted) {
    patch.printedCount = increment(-1);
  }
  batch.update(doc(db, 'events', eventId), patch);

  try {
    await batch.commit();
    broadcastQueueChange(eventId, 'queue_refresh', { barcodeKey: participant.barcodeKey });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `events/${eventId}/participants/${participant.barcodeKey}`);
  }
}

export async function deleteParticipantsBatch(
  eventId: string,
  participants: Participant[],
  onProgress?: (done: number, total: number) => void
): Promise<{ deleted: number; failed: number }> {
  const uniqueMap = new Map<string, Participant>();
  for (const p of participants) {
    if (p?.barcodeKey && !uniqueMap.has(p.barcodeKey)) {
      uniqueMap.set(p.barcodeKey, p);
    }
  }
  const targets = [...uniqueMap.values()];
  if (targets.length === 0) return { deleted: 0, failed: 0 };

  let deleted = 0;
  let failed = 0;
  let processed = 0;

  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    const concurrency = 8;
    for (let i = 0; i < targets.length; i += concurrency) {
      const slice = targets.slice(i, i + concurrency);
      const results = await Promise.allSettled(
        slice.map((p) =>
          callSupabaseRpc('forki_certificates_delete', {
            p_token: token,
            p_barcode_key: p.barcodeKey,
          })
        )
      );
      for (const r of results) {
        if (r.status === 'fulfilled') deleted += 1;
        else failed += 1;
        processed += 1;
      }
      onProgress?.(processed, targets.length);
    }
    broadcastQueueChange(eventId, 'queue_refresh');
    return { deleted, failed };
  }

  const chunkSize = 350;
  for (let i = 0; i < targets.length; i += chunkSize) {
    const slice = targets.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const p of slice) {
      batch.delete(doc(db, 'events', eventId, 'participants', p.barcodeKey));
    }
    try {
      await batch.commit();
      deleted += slice.length;
    } catch {
      // Fallback per-item within failed chunk so partial progress still succeeds cleanly
      for (const p of slice) {
        try {
          const single = writeBatch(db);
          single.delete(doc(db, 'events', eventId, 'participants', p.barcodeKey));
          await single.commit();
          deleted += 1;
        } catch {
          failed += 1;
        }
      }
    }
    processed += slice.length;
    onProgress?.(Math.min(processed, targets.length), targets.length);
  }

  await recountEventTotals(eventId).catch(() => undefined);
  broadcastQueueChange(eventId, 'queue_refresh');
  return { deleted, failed };
}

export async function renameEventFolderParticipants(
  eventId: string,
  participants: Participant[],
  newFolderName: string,
  onProgress?: (done: number, total: number) => void
): Promise<{ updated: number; failed: number }> {
  const cleanName = newFolderName.trim().replace(/\s+/g, ' ').slice(0, 160);
  if (!cleanName) {
    throw new Error('Nama folder baru wajib diisi.');
  }
  const uniqueMap = new Map<string, Participant>();
  for (const p of participants) {
    if (p?.barcodeKey && !uniqueMap.has(p.barcodeKey)) {
      uniqueMap.set(p.barcodeKey, p);
    }
  }
  const targets = [...uniqueMap.values()];
  if (targets.length === 0) return { updated: 0, failed: 0 };

  let updated = 0;
  let failed = 0;
  let processed = 0;

  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    const concurrency = 8;
    for (let i = 0; i < targets.length; i += concurrency) {
      const slice = targets.slice(i, i + concurrency);
      const results = await Promise.allSettled(
        slice.map((p) =>
          callSupabaseRpc('forki_certificates_upsert', {
            p_token: token,
            p_payload: {
              barcodeKey: p.barcodeKey,
              barcode: (p.barcode || p.certificateNumber || p.barcodeKey).slice(0, 80),
              name: (p.name || '').trim().slice(0, 160),
              ttl: (p.ttl || '').trim().slice(0, 160),
              institution: (p.institution || '').trim().slice(0, 160),
              category: (p.category || '').trim().slice(0, 120),
              award: (p.award || '').trim().slice(0, 120),
              certificateNumber: (p.certificateNumber || p.barcode || p.barcodeKey).slice(0, 100),
              eventName: cleanName,
              organizer: (p.organizer || '').trim().slice(0, 160),
            },
          })
        )
      );
      for (const r of results) {
        if (r.status === 'fulfilled') updated += 1;
        else failed += 1;
        processed += 1;
      }
      onProgress?.(processed, targets.length);
    }
    return { updated, failed };
  }

  const chunkSize = 350;
  for (let i = 0; i < targets.length; i += chunkSize) {
    const slice = targets.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const p of slice) {
      batch.update(doc(db, 'events', eventId, 'participants', p.barcodeKey), {
        eventName: cleanName,
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      updated += slice.length;
    } catch {
      for (const p of slice) {
        try {
          await updateDoc(doc(db, 'events', eventId, 'participants', p.barcodeKey), {
            eventName: cleanName,
            updatedAt: serverTimestamp(),
          });
          updated += 1;
        } catch {
          failed += 1;
        }
      }
    }
    processed += slice.length;
    onProgress?.(Math.min(processed, targets.length), targets.length);
  }

  return { updated, failed };
}

export async function recountEventTotals(eventId: string): Promise<{
  totalParticipants: number;
  printedCount: number;
  downloadedCount: number;
  printQueueCount: number;
}> {
  if (isSupabaseMode()) {
    const token = getSupabaseSessionToken();
    if (!token) {
      return { totalParticipants: 0, printedCount: 0, downloadedCount: 0, printQueueCount: 0 };
    }
    try {
      const stats = await callSupabaseRpc<{
        totalParticipants?: number;
        printedCount?: number;
        downloadedCount?: number;
        printQueueCount?: number;
      }>('forki_certificates_stats', { p_token: token });
      return {
        totalParticipants: Number(stats?.totalParticipants || 0),
        printedCount: Number(stats?.printedCount || 0),
        downloadedCount: Number(stats?.downloadedCount || 0),
        printQueueCount: Number(stats?.printQueueCount || 0),
      };
    } catch {
      return { totalParticipants: 0, printedCount: 0, downloadedCount: 0, printQueueCount: 0 };
    }
  }
  const colRef = collection(db, 'events', eventId, 'participants');
  const qColRef = collection(db, 'events', eventId, 'printQueue');
  try {
    const [totalSnap, printedSnap, downloadedSnap, queueSnap] = await Promise.all([
      getCountFromServer(query(colRef, where('eventId', '==', eventId))),
      getCountFromServer(query(colRef, where('eventId', '==', eventId), where('isPrinted', '==', true))),
      getCountFromServer(query(colRef, where('eventId', '==', eventId), where('isDownloaded', '==', true))),
      getCountFromServer(query(qColRef, where('eventId', '==', eventId), where('status', '==', 'waiting'))),
    ]);
    const totalParticipants = totalSnap.data().count;
    const printedCount = printedSnap.data().count;
    const downloadedCount = downloadedSnap.data().count;
    const printQueueCount = queueSnap.data().count;
    await updateDoc(doc(db, 'events', eventId), {
      totalParticipants,
      printedCount,
      downloadedCount,
      printQueueCount,
      updatedAt: serverTimestamp(),
    });
    return { totalParticipants, printedCount, downloadedCount, printQueueCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `events/${eventId}`);
  }
}

export async function fetchDownloadedCount(eventId: string): Promise<number> {
  if (isSupabaseMode()) {
    const stats = await recountEventTotals(eventId);
    return stats.downloadedCount;
  }
  if (!db) return 0;
  try {
    const colRef = collection(db, 'events', eventId, 'participants');
    const snap = await getCountFromServer(
      query(colRef, where('eventId', '==', eventId), where('isDownloaded', '==', true))
    );
    return snap.data().count;
  } catch {
    return 0;
  }
}

/**
 * Bulk import up to 10,000+ rows in chunked batches (both Firebase & Supabase).
 */
export async function importParticipantsBatch(
  eventId: string,
  rows: CsvParticipantInput[],
  onProgress: (done: number, total: number) => void
): Promise<{ imported: number; skipped: number; totalParticipants: number; printedCount: number }> {
  let imported = 0;
  let skipped = 0;

  // Deduplicate by sanitized barcodeKey within the uploaded file
  const uniqueMap = new Map<string, CsvParticipantInput>();
  for (const row of rows) {
    const rawCode = (row.barcode || row.certificateNumber || '').trim();
    const key = sanitizeId(rawCode, 80);
    const name = row.name.trim().slice(0, 160);
    if (!key || !name) {
      skipped++;
      continue;
    }
    uniqueMap.set(key, {
      barcode: rawCode.slice(0, 80),
      name,
      ttl: (row.ttl || '').trim().slice(0, 160),
      institution: row.institution.trim().slice(0, 160),
      category: row.category.trim().slice(0, 120),
      award: row.award.trim().slice(0, 120),
      certificateNumber: (row.certificateNumber || rawCode).trim().slice(0, 100),
      eventName: (row.eventName || '').trim().slice(0, 160),
      organizer: (row.organizer || '').trim().slice(0, 160),
    });
  }

  const entries = Array.from(uniqueMap.entries());

  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    const SB_CHUNK = 200;
    let lastTotal = 0;
    let lastPrinted = 0;
    for (let i = 0; i < entries.length; i += SB_CHUNK) {
      const chunk = entries.slice(i, i + SB_CHUNK).map(([key, item]) => ({
        barcodeKey: key,
        barcode: item.barcode,
        name: item.name,
        ttl: item.ttl || '',
        institution: item.institution,
        category: item.category,
        award: item.award,
        certificateNumber: item.certificateNumber,
        eventName: item.eventName || '',
        organizer: item.organizer || '',
      }));
      let res: {
        imported?: number;
        skipped?: number;
        totalParticipants?: number;
        printedCount?: number;
      };
      try {
        res = await callSupabaseRpc<{
          imported?: number;
          skipped?: number;
          totalParticipants?: number;
          printedCount?: number;
        }>('forki_certificates_import_batch', {
          p_token: token,
          p_rows: chunk,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (/could not find the function|does not exist|pgrst202/i.test(msg)) {
          throw new Error(
            'Fungsi impor sertifikat belum aktif di database Supabase Anda. Salin dan jalankan seluruh isi file PANDUAN_SCHEMA_SERTIFIKAT_SUPABASE.txt di Supabase SQL Editor, lalu coba impor lagi.'
          );
        }
        throw err;
      }
      saveLocalCertTtlEntries(
        chunk.filter((item) => Boolean(item.ttl)).map((item) => ({
          barcodeKey: item.barcodeKey,
          ttl: item.ttl,
        }))
      );
      imported += Number(res?.imported || chunk.length);
      skipped += Number(res?.skipped || 0);
      lastTotal = Number(res?.totalParticipants || lastTotal);
      lastPrinted = Number(res?.printedCount || lastPrinted);
      onProgress(imported, entries.length);
    }
    return {
      imported,
      skipped,
      totalParticipants: lastTotal,
      printedCount: lastPrinted,
    };
  }

  const CHUNK_SIZE = 400;
  for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
    const chunk = entries.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const [key, item] of chunk) {
      const ref = doc(db, 'events', eventId, 'participants', key);
      batch.set(ref, {
        eventId,
        barcode: item.barcode,
        name: item.name,
        nameLower: item.name.toLowerCase(),
        ttl: item.ttl || '',
        institution: item.institution,
        category: item.category,
        award: item.award,
        certificateNumber: item.certificateNumber,
        eventName: item.eventName || '',
        organizer: item.organizer || '',
        isPrinted: false,
        printCount: 0,
        printedAt: null,
        printedByUid: '',
        printedByOfficerId: '',
        printedByName: '',
        isDownloaded: false,
        downloadCount: 0,
        downloadedAt: null,
        isInPrintQueue: false,
        printQueueStatus: 'none',
        printQueuedAt: null,
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      imported += chunk.length;
      onProgress(imported, entries.length);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `events/${eventId}/participants`);
    }
  }

  const counts = await recountEventTotals(eventId);
  return { imported, skipped, ...counts };
}

/**
 * Adds 2 realistic sample participants (PST001-PST002) for quick testing.
 */
export async function seedDemoParticipants(eventId: string) {
  const sampleRows: CsvParticipantInput[] = [
    {
      barcode: '001/SERT/2026',
      name: 'Budi Santoso',
      institution: 'INKAI Jepara',
      category: 'Kata Perorangan Putra',
      award: 'Juara 1',
      certificateNumber: '001/SERT/2026',
      eventName: 'Kejurkab Karate Jepara 2026',
      organizer: 'FORKI Kabupaten Jepara',
    },
    {
      barcode: '002/SERT/2026',
      name: 'Siti Rahmawati',
      institution: 'INKANAS Jepara',
      category: 'Kumite -50kg Putri',
      award: 'Juara 2',
      certificateNumber: '002/SERT/2026',
      eventName: 'Kejurkab Karate Jepara 2026',
      organizer: 'FORKI Kabupaten Jepara',
    },
  ];
  return importParticipantsBatch(eventId, sampleRows, () => {});
}

export async function fetchAllParticipants(
  eventId: string,
  onProgress?: (count: number) => void
): Promise<Participant[]> {
  const BATCH = 500;
  let cursor: QueryDocumentSnapshot | null = null;
  let offset = 0;
  const all: Participant[] = [];

  while (true) {
    const page = await fetchParticipantsPage(eventId, {
      filter: 'all',
      pageSize: BATCH,
      cursor,
      offset,
    });
    all.push(...page.items);
    onProgress?.(all.length);
    if (!page.hasMore || page.items.length === 0) break;
    if (isSupabaseMode()) {
      offset += page.items.length;
    } else if (page.lastCursor) {
      cursor = page.lastCursor;
    } else {
      break;
    }
  }
  return all;
}

export async function exportParticipantsCsv(
  eventId: string,
  onProgress?: (count: number) => void
): Promise<string> {
  const all = await fetchAllParticipants(eventId, onProgress);
  return buildCertificatesCsvText(all);
}

// ---------- Certificate Settings & Assets ----------

export async function loadCertificateSettings(
  eventId: string
): Promise<Partial<CertificateConfig> | null> {
  if (isSupabaseMode()) {
    try {
      const data = await callSupabaseRpc<Record<string, unknown> | null>(
        'forki_get_certificate_settings'
      );
      if (!data) return null;
      return {
        theme: (data.theme as CertificateConfig['theme']) || DEFAULT_CERT_CONFIG.theme,
        eventName: String(data.eventName ?? DEFAULT_CERT_CONFIG.eventName),
        organizer: String(data.organizer ?? DEFAULT_CERT_CONFIG.organizer),
        heading: String(data.heading ?? DEFAULT_CERT_CONFIG.heading),
        subtitle: String(data.subtitle ?? DEFAULT_CERT_CONFIG.subtitle),
        bodyPrefix: String(data.bodyPrefix ?? DEFAULT_CERT_CONFIG.bodyPrefix),
        cityAndDate: String(data.cityAndDate ?? DEFAULT_CERT_CONFIG.cityAndDate),
        signatory1Name: String(data.signatory1Name ?? DEFAULT_CERT_CONFIG.signatory1Name),
        signatory1Title: String(data.signatory1Title ?? DEFAULT_CERT_CONFIG.signatory1Title),
        signatory2Name: String(data.signatory2Name ?? DEFAULT_CERT_CONFIG.signatory2Name),
        signatory2Title: String(data.signatory2Title ?? DEFAULT_CERT_CONFIG.signatory2Title),
        showQrCode: Boolean(data.showQrCode),
        showCertificateNumber: Boolean(data.showCertificateNumber),
        showInstitution: Boolean(data.showInstitution),
        showAward: Boolean(data.showAward),
        showBuiltinTextOnCustom: Boolean(data.showBuiltinTextOnCustom),
        nameY: Number(data.nameY ?? DEFAULT_CERT_CONFIG.nameY),
        nameFontSize: Number(data.nameFontSize ?? DEFAULT_CERT_CONFIG.nameFontSize),
        nameColor: String(data.nameColor ?? DEFAULT_CERT_CONFIG.nameColor),
        certificateNumberY: Number(
          data.certificateNumberY ?? DEFAULT_CERT_CONFIG.certificateNumberY ?? 25
        ),
        certificateNumberFontSize: Number(
          data.certificateNumberFontSize ?? DEFAULT_CERT_CONFIG.certificateNumberFontSize ?? 32
        ),
        institutionY: Number(data.institutionY ?? DEFAULT_CERT_CONFIG.institutionY),
        detailY: Number(data.detailY ?? DEFAULT_CERT_CONFIG.detailY),
        qrSize: Number(data.qrSize ?? DEFAULT_CERT_CONFIG.qrSize),
        qrX: Number(data.qrX ?? DEFAULT_CERT_CONFIG.qrX),
        qrY: Number(data.qrY ?? DEFAULT_CERT_CONFIG.qrY),
        fieldPositions: sanitizeFieldPositions(data.fieldPositions),
        hasCustomBg: Boolean(data.hasCustomBg),
      };
    } catch {
      return null;
    }
  }
  if (!db) return null;
  const path = `events/${eventId}/settings/certificate`;
  try {
    const snap = await getDoc(doc(db, 'events', eventId, 'settings', 'certificate'));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      theme: (data.theme as CertificateConfig['theme']) || DEFAULT_CERT_CONFIG.theme,
      eventName: String(data.eventName ?? DEFAULT_CERT_CONFIG.eventName),
      organizer: String(data.organizer ?? DEFAULT_CERT_CONFIG.organizer),
      heading: String(data.heading ?? DEFAULT_CERT_CONFIG.heading),
      subtitle: String(data.subtitle ?? DEFAULT_CERT_CONFIG.subtitle),
      bodyPrefix: String(data.bodyPrefix ?? DEFAULT_CERT_CONFIG.bodyPrefix),
      cityAndDate: String(data.cityAndDate ?? DEFAULT_CERT_CONFIG.cityAndDate),
      signatory1Name: String(data.signatory1Name ?? DEFAULT_CERT_CONFIG.signatory1Name),
      signatory1Title: String(data.signatory1Title ?? DEFAULT_CERT_CONFIG.signatory1Title),
      signatory2Name: String(data.signatory2Name ?? DEFAULT_CERT_CONFIG.signatory2Name),
      signatory2Title: String(data.signatory2Title ?? DEFAULT_CERT_CONFIG.signatory2Title),
      showQrCode: Boolean(data.showQrCode),
      showCertificateNumber: Boolean(data.showCertificateNumber),
      showInstitution: Boolean(data.showInstitution),
      showAward: Boolean(data.showAward),
      showBuiltinTextOnCustom: Boolean(data.showBuiltinTextOnCustom),
      nameY: Number(data.nameY ?? DEFAULT_CERT_CONFIG.nameY),
      nameFontSize: Number(data.nameFontSize ?? DEFAULT_CERT_CONFIG.nameFontSize),
      nameColor: String(data.nameColor ?? DEFAULT_CERT_CONFIG.nameColor),
      certificateNumberY: Number(
        data.certificateNumberY ?? DEFAULT_CERT_CONFIG.certificateNumberY ?? 25
      ),
      certificateNumberFontSize: Number(
        data.certificateNumberFontSize ?? DEFAULT_CERT_CONFIG.certificateNumberFontSize ?? 32
      ),
      institutionY: Number(data.institutionY ?? DEFAULT_CERT_CONFIG.institutionY),
      detailY: Number(data.detailY ?? DEFAULT_CERT_CONFIG.detailY),
      qrSize: Number(data.qrSize ?? DEFAULT_CERT_CONFIG.qrSize),
      qrX: Number(data.qrX ?? DEFAULT_CERT_CONFIG.qrX),
      qrY: Number(data.qrY ?? DEFAULT_CERT_CONFIG.qrY),
      fieldPositions: sanitizeFieldPositions(data.fieldPositions),
      hasCustomBg: Boolean(data.hasCustomBg),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveCertificateSettings(
  eventId: string,
  config: CertificateConfig
): Promise<void> {
  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    const { updatedAt: _unused, ...plainPayload } = settingsPayloadFromConfig(config);
    void _unused;
    await callSupabaseRpc('forki_save_certificate_settings', {
      p_token: token,
      p_settings: plainPayload,
    });
    return;
  }
  const path = `events/${eventId}/settings/certificate`;
  try {
    await setDoc(doc(db, 'events', eventId, 'settings', 'certificate'), settingsPayloadFromConfig(config));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadTemplateAsset(
  eventId: string,
  assetId: TemplateAssetId
): Promise<string | null> {
  if (isSupabaseMode()) {
    try {
      const dataUrl = await callSupabaseRpc<string | null>('forki_get_template_asset', {
        p_asset_id: assetId,
      });
      return typeof dataUrl === 'string' && dataUrl ? dataUrl : null;
    } catch {
      return null;
    }
  }
  if (!db) return null;
  const path = `events/${eventId}/assets/${assetId}`;
  try {
    const snap = await getDoc(doc(db, 'events', eventId, 'assets', assetId));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return typeof data.dataUrl === 'string' ? data.dataUrl : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveTemplateAsset(
  eventId: string,
  assetId: TemplateAssetId,
  dataUrl: string
): Promise<void> {
  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    await callSupabaseRpc('forki_save_template_asset', {
      p_token: token,
      p_asset_id: assetId,
      p_data_url: dataUrl,
    });
    return;
  }
  const uid = auth?.currentUser?.uid;
  if (!uid) throw new Error('Anda belum masuk.');
  const path = `events/${eventId}/assets/${assetId}`;
  try {
    await setDoc(doc(db, 'events', eventId, 'assets', assetId), {
      dataUrl,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteTemplateAsset(
  eventId: string,
  assetId: TemplateAssetId
): Promise<void> {
  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    await callSupabaseRpc('forki_delete_template_asset', {
      p_token: token,
      p_asset_id: assetId,
    });
    return;
  }
  const path = `events/${eventId}/assets/${assetId}`;
  try {
    await deleteDoc(doc(db, 'events', eventId, 'assets', assetId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

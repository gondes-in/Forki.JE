import type { AuditLogEntry } from '../types';
import {
  appendAuditLog,
  createAuditLogEntry,
  type CreateAuditLogInput,
} from './auditLogUtils';

const STORAGE_KEY_PREFIX = 'forki_audit_logs_v1_';
const CHANNEL_NAME = 'forki_audit_logs_sync_v1';
const MAX_LOGS_PER_EVENT = 500;

type AuditListener = (entries: AuditLogEntry[]) => void;

const listenersByEvent = new Map<string, Set<AuditListener>>();
let channel: BroadcastChannel | null = null;

function getStorageKey(eventId: string): string {
  const clean = (eventId || 'default').trim().toLowerCase() || 'default';
  return `${STORAGE_KEY_PREFIX}${clean}`;
}

function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!channel) {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (ev: MessageEvent<{ eventId?: string }>) => {
      const targetEvent = ev.data?.eventId;
      if (targetEvent) notifyEvent(targetEvent);
    };
  }
  return channel;
}

function notifyEvent(eventId: string): void {
  const clean = (eventId || 'default').trim().toLowerCase() || 'default';
  const set = listenersByEvent.get(clean);
  if (!set || set.size === 0) return;
  const latest = loadAuditLogs(clean);
  for (const listener of set) {
    listener(latest);
  }
}

export function loadAuditLogs(eventId: string): AuditLogEntry[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(getStorageKey(eventId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is AuditLogEntry =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as AuditLogEntry).id === 'string' &&
        typeof (item as AuditLogEntry).action === 'string' &&
        typeof (item as AuditLogEntry).summary === 'string'
    );
  } catch {
    return [];
  }
}

function writeAuditLogs(eventId: string, entries: AuditLogEntry[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(getStorageKey(eventId), JSON.stringify(entries));
  } catch {
    // ignore storage quota errors gracefully
  }
}

export function recordAuditLog(input: CreateAuditLogInput): AuditLogEntry {
  const cleanEventId = (input.eventId || 'default').trim().toLowerCase() || 'default';
  const entry = createAuditLogEntry({ ...input, eventId: cleanEventId });
  const existing = loadAuditLogs(cleanEventId);
  const next = appendAuditLog(existing, entry, MAX_LOGS_PER_EVENT);
  writeAuditLogs(cleanEventId, next);
  notifyEvent(cleanEventId);
  try {
    getChannel()?.postMessage({ eventId: cleanEventId, id: entry.id });
  } catch {
    // ignore channel errors
  }
  return entry;
}

export function clearAuditLogs(eventId: string): void {
  const cleanEventId = (eventId || 'default').trim().toLowerCase() || 'default';
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(getStorageKey(cleanEventId));
    } catch {
      // ignore
    }
  }
  notifyEvent(cleanEventId);
  try {
    getChannel()?.postMessage({ eventId: cleanEventId, cleared: true });
  } catch {
    // ignore
  }
}

export function subscribeAuditLogs(eventId: string, listener: AuditListener): () => void {
  const clean = (eventId || 'default').trim().toLowerCase() || 'default';
  let set = listenersByEvent.get(clean);
  if (!set) {
    set = new Set();
    listenersByEvent.set(clean, set);
  }
  set.add(listener);
  getChannel();
  listener(loadAuditLogs(clean));

  const onStorage = (ev: StorageEvent) => {
    if (ev.key === getStorageKey(clean)) {
      listener(loadAuditLogs(clean));
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }

  return () => {
    set?.delete(listener);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

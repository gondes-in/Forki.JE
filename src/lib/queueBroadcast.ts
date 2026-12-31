import type { PrintQueueItem } from '../types';

export type QueueBroadcastKind = 'queue_added' | 'queue_printed' | 'queue_removed' | 'queue_refresh';

export interface QueueBroadcastMessage {
  eventId: string;
  kind: QueueBroadcastKind;
  barcodeKey?: string;
  participantName?: string;
  timestamp: number;
}

const CHANNEL_NAME = 'forki_print_queue_sync_v1';
const STORAGE_PING_KEY = 'forki_print_queue_ping_v1';

let broadcastChannel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!broadcastChannel) {
    broadcastChannel = new BroadcastChannel(CHANNEL_NAME);
  }
  return broadcastChannel;
}

/**
 * Pure helper to identify newly arrived print queue tickets between updates.
 * Ignores initial load when `prevKeys` is null so existing queued items don't spam alerts.
 */
export function detectNewQueueItems(
  prevKeys: ReadonlySet<string> | null,
  nextItems: readonly PrintQueueItem[]
): PrintQueueItem[] {
  if (prevKeys === null) return [];
  return nextItems.filter((item) => item.barcodeKey && !prevKeys.has(item.barcodeKey));
}

export function broadcastQueueChange(
  eventId: string,
  kind: QueueBroadcastKind,
  extra?: { barcodeKey?: string; participantName?: string }
): void {
  const message: QueueBroadcastMessage = {
    eventId: (eventId || '').trim().toLowerCase(),
    kind,
    barcodeKey: extra?.barcodeKey,
    participantName: extra?.participantName,
    timestamp: Date.now(),
  };

  try {
    getChannel()?.postMessage(message);
  } catch {
    // ignore BroadcastChannel failures
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_PING_KEY, JSON.stringify(message));
    }
  } catch {
    // ignore storage restrictions
  }
}

export function subscribeQueueBroadcast(
  eventId: string,
  onMessage: (msg: QueueBroadcastMessage) => void
): () => void {
  const targetEventId = (eventId || '').trim().toLowerCase();

  const handleIncoming = (raw: unknown) => {
    if (!raw || typeof raw !== 'object') return;
    const msg = raw as Partial<QueueBroadcastMessage>;
    if (!msg.kind || typeof msg.timestamp !== 'number') return;
    const msgEventId = (msg.eventId || '').trim().toLowerCase();
    if (targetEventId && msgEventId && msgEventId !== targetEventId) return;
    onMessage({
      eventId: msgEventId,
      kind: msg.kind,
      barcodeKey: msg.barcodeKey,
      participantName: msg.participantName,
      timestamp: msg.timestamp,
    });
  };

  const ch = getChannel();
  const onChannelMsg = (ev: MessageEvent) => handleIncoming(ev.data);
  if (ch) {
    ch.addEventListener('message', onChannelMsg);
  }

  const onStorage = (ev: StorageEvent) => {
    if (ev.key === STORAGE_PING_KEY && ev.newValue) {
      try {
        handleIncoming(JSON.parse(ev.newValue));
      } catch {
        // ignore invalid json
      }
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }

  return () => {
    if (ch) {
      ch.removeEventListener('message', onChannelMsg);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

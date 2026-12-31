import type { PrintQueueItem } from '../types';

export interface QueueNotificationItem {
  id: string;
  barcodeKey: string;
  name: string;
  certificateCode: string;
  institution: string;
  detailLine: string;
  arrivedAt: number;
  timeLabel: string;
}

export const MAX_QUEUE_TOASTS = 3;
export const QUEUE_TOAST_DURATION_MS = 10000;

export function formatQueueNotification(
  item: Pick<PrintQueueItem, 'barcodeKey' | 'barcode' | 'certificateNumber' | 'name' | 'institution' | 'category' | 'award'>,
  nowMs = Date.now()
): QueueNotificationItem {
  const date = new Date(nowMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  const code = (item.certificateNumber || item.barcode || item.barcodeKey || '').trim();
  const detailParts = [item.institution, item.award || item.category]
    .map((s) => (s || '').trim())
    .filter(Boolean);

  return {
    id: `${item.barcodeKey}_${nowMs}`,
    barcodeKey: item.barcodeKey,
    name: (item.name || 'Peserta').trim(),
    certificateCode: code,
    institution: (item.institution || '').trim(),
    detailLine: detailParts.join(' · '),
    arrivedAt: nowMs,
    timeLabel: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  };
}

/**
 * Prepends new queue notifications, deduplicates by barcodeKey, and caps visible stack.
 */
export function enqueueQueueToasts(
  existing: readonly QueueNotificationItem[],
  incoming: readonly QueueNotificationItem[],
  maxVisible = MAX_QUEUE_TOASTS
): QueueNotificationItem[] {
  if (incoming.length === 0) return [...existing];
  const limit = Math.max(1, Math.floor(maxVisible) || MAX_QUEUE_TOASTS);
  const seen = new Set<string>();
  const merged: QueueNotificationItem[] = [];

  for (const item of [...incoming].reverse()) {
    if (!item.barcodeKey || seen.has(item.barcodeKey)) continue;
    seen.add(item.barcodeKey);
    merged.push(item);
  }
  for (const item of existing) {
    if (!item.barcodeKey || seen.has(item.barcodeKey)) continue;
    seen.add(item.barcodeKey);
    merged.push(item);
  }
  return merged.slice(0, limit);
}

export function dismissQueueToast(
  existing: readonly QueueNotificationItem[],
  toastId: string
): QueueNotificationItem[] {
  return existing.filter((item) => item.id !== toastId);
}

import test from 'node:test';
import assert from 'node:assert/strict';
import type { PrintQueueItem } from '../types';
import { detectNewQueueItems } from './queueBroadcast';

function makeQueueItem(barcodeKey: string, name: string): PrintQueueItem {
  return {
    barcodeKey,
    eventId: 'ukt-2026',
    barcode: barcodeKey,
    name,
    institution: 'SHINDOKA',
    category: 'Kuning',
    award: 'Kyu 7',
    certificateNumber: barcodeKey,
    status: 'waiting',
    requestedAt: '10:00',
    requestedAtDate: null,
    printedAt: '',
    printedByUid: '',
    printedByOfficerId: '',
    printedByName: '',
    printedBy: '',
  };
}

test('detectNewQueueItems skips initial load when prevKeys is null', () => {
  const initial = [makeQueueItem('A1', 'Aidan'), makeQueueItem('A2', 'Budi')];
  assert.deepEqual(detectNewQueueItems(null, initial), []);
});

test('detectNewQueueItems returns only genuinely new arriving tickets', () => {
  const prev = new Set(['A1', 'A2']);
  const next = [makeQueueItem('A1', 'Aidan'), makeQueueItem('A3', 'Citra'), makeQueueItem('A4', 'Dina')];
  const arrived = detectNewQueueItems(prev, next);
  assert.deepEqual(
    arrived.map((x) => x.barcodeKey),
    ['A3', 'A4']
  );
});

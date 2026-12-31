import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dismissQueueToast,
  enqueueQueueToasts,
  formatQueueNotification,
} from './queueToastUtils';

test('formatQueueNotification builds concise Indonesian alert payload', () => {
  const n = formatQueueNotification(
    {
      barcodeKey: 'A1',
      barcode: 'BAR-01',
      certificateNumber: '340/XII/26',
      name: 'AIDAN AKBAR',
      institution: 'SHINDOKA KOTA TEGAL',
      category: 'Kuning Strip Hijau',
      award: 'Kyu 7',
    },
    new Date('2026-12-31T08:05:00').getTime()
  );

  assert.equal(n.name, 'AIDAN AKBAR');
  assert.equal(n.certificateCode, '340/XII/26');
  assert.equal(n.detailLine, 'SHINDOKA KOTA TEGAL · Kyu 7');
  assert.equal(n.timeLabel, '08:05');
});

test('enqueueQueueToasts deduplicates by barcodeKey and enforces max stack cap', () => {
  const base = Date.now();
  const make = (key: string, name: string) =>
    formatQueueNotification(
      {
        barcodeKey: key,
        barcode: key,
        certificateNumber: key,
        name,
        institution: '',
        category: '',
        award: '',
      },
      base
    );

  const initial = enqueueQueueToasts([], [make('K1', 'Satu'), make('K2', 'Dua')], 3);
  assert.deepEqual(
    initial.map((x) => x.barcodeKey),
    ['K2', 'K1']
  );

  const updated = enqueueQueueToasts(initial, [make('K1', 'Satu'), make('K3', 'Tiga'), make('K4', 'Empat')], 3);
  assert.equal(updated.length, 3);
  assert.deepEqual(
    updated.map((x) => x.barcodeKey),
    ['K4', 'K3', 'K1']
  );

  const dismissed = dismissQueueToast(updated, updated[0].id);
  assert.equal(dismissed.length, 2);
  assert.equal(dismissed.some((x) => x.barcodeKey === 'K4'), false);
});

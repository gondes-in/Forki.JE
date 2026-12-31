import assert from 'node:assert/strict';
import test from 'node:test';
import type { ShindokaParticipant } from '../types/shindoka';
import {
  ALL_EVENT_FOLDERS_ID,
  EVENT_FOLDER_EXTRA_KEY,
  UNGROUPED_EVENT_FOLDER_ID,
  deriveEventFolderSummaries,
  getParticipantEventFolder,
  matchesEventFolderFilter,
  mergeEventFolderNames,
  normalizeEventFolderName,
  renameEventFolderInParticipants,
  withParticipantEventFolder,
} from './shindokaEventFolders';

function makeParticipant(overrides: Partial<ShindokaParticipant> = {}): ShindokaParticipant {
  return {
    id: overrides.id || 'p1',
    no: overrides.no || '1',
    nomorIjazah: overrides.nomorIjazah || '01/SHD/2026',
    qrKey: overrides.qrKey || '01SHD2026',
    nama: overrides.nama || 'Ahmad',
    ttl: '',
    alamat: '',
    tanggalUjian: '',
    pengcab: 'Jepara',
    sabuk: 'BIRU',
    kyu: '4',
    tingkatSabuk: 'BIRU / KYU 4',
    dikeluarkan: 'Jepara',
    padaTanggal: '',
    fotoDriveUrl: '',
    pdfDriveUrl: '',
    extraColumns: {},
    selected: false,
    ...overrides,
  };
}

test('normalizeEventFolderName trims and collapses whitespace', () => {
  assert.equal(normalizeEventFolderName('  UKT   Jepara  2026  '), 'UKT Jepara 2026');
  assert.equal(normalizeEventFolderName(''), '');
  assert.equal(normalizeEventFolderName(null), '');
});

test('withParticipantEventFolder marks explicit unassign so auto-fallback does not re-group', () => {
  const base = makeParticipant({
    tanggalUjian: '20 Desember 2026',
    extraColumns: { Asal: 'SMA 1' },
  });
  assert.equal(getParticipantEventFolder(base), '20 Desember 2026');

  const assigned = withParticipantEventFolder(base, 'Kejurprov 2026');
  assert.equal(assigned.eventFolder, 'Kejurprov 2026');
  assert.equal(assigned.extraColumns[EVENT_FOLDER_EXTRA_KEY], 'Kejurprov 2026');
  assert.equal(assigned.extraColumns.Asal, 'SMA 1');

  const cleared = withParticipantEventFolder(assigned, '');
  assert.equal(cleared.eventFolder, undefined);
  assert.equal(cleared.extraColumns[EVENT_FOLDER_EXTRA_KEY], '');
  assert.equal(cleared.extraColumns.Asal, 'SMA 1');
  assert.equal(getParticipantEventFolder(cleared), '');
});

test('getParticipantEventFolder falls back to extraColumns key then tanggalUjian', () => {
  const fromExtra = makeParticipant({
    tanggalUjian: '10 Mei 2026',
    extraColumns: { [EVENT_FOLDER_EXTRA_KEY]: 'Gashuku 2026' },
  });
  assert.equal(getParticipantEventFolder(fromExtra), 'Gashuku 2026');

  const fromDate = makeParticipant({ tanggalUjian: 'UKT 8 November 2026' });
  assert.equal(getParticipantEventFolder(fromDate), 'UKT 8 November 2026');
});

test('mergeEventFolderNames deduplicates case-insensitively and sorts', () => {
  const merged = mergeEventFolderNames(['UKT Jepara 2026', 'Empty Folder'], [
    makeParticipant({ eventFolder: 'ukt jepara 2026' }),
    makeParticipant({ tanggalUjian: 'AKP Cup 2026' }),
  ]);
  assert.deepEqual(merged, ['AKP Cup 2026', 'Empty Folder', 'UKT Jepara 2026']);
});

test('deriveEventFolderSummaries counts participants, selected, photo, pdf, and ungrouped', () => {
  const list = [
    makeParticipant({
      id: '1',
      eventFolder: 'UKT 2026',
      selected: true,
      fotoDriveUrl: 'https://drive.google.com/f1',
    }),
    makeParticipant({
      id: '2',
      eventFolder: 'UKT 2026',
      pdfDriveUrl: 'https://drive.google.com/p2',
    }),
    makeParticipant({ id: '3', selected: true }),
  ];

  const { folders, ungroupedCount, ungroupedSelectedCount } = deriveEventFolderSummaries(list, [
    'UKT 2026',
    'Rencana Event',
  ]);
  assert.equal(folders.length, 2);
  assert.deepEqual(folders[0], {
    name: 'Rencana Event',
    count: 0,
    selectedCount: 0,
    withPhotoCount: 0,
    withPdfCount: 0,
  });
  assert.deepEqual(folders[1], {
    name: 'UKT 2026',
    count: 2,
    selectedCount: 1,
    withPhotoCount: 1,
    withPdfCount: 1,
  });
  assert.equal(ungroupedCount, 1);
  assert.equal(ungroupedSelectedCount, 1);
});

test('matchesEventFolderFilter handles all, ungrouped, and specific folder case-insensitively', () => {
  const grouped = makeParticipant({ eventFolder: 'UKT Semarang' });
  const ungrouped = makeParticipant();

  assert.equal(matchesEventFolderFilter(grouped, ALL_EVENT_FOLDERS_ID), true);
  assert.equal(matchesEventFolderFilter(ungrouped, ALL_EVENT_FOLDERS_ID), true);
  assert.equal(matchesEventFolderFilter(ungrouped, UNGROUPED_EVENT_FOLDER_ID), true);
  assert.equal(matchesEventFolderFilter(grouped, UNGROUPED_EVENT_FOLDER_ID), false);
  assert.equal(matchesEventFolderFilter(grouped, 'ukt semarang'), true);
  assert.equal(matchesEventFolderFilter(ungrouped, 'UKT Semarang'), false);
});

test('renameEventFolderInParticipants renames or unassigns matching participants only', () => {
  const list = [
    makeParticipant({ id: '1', eventFolder: 'Batch Lama' }),
    makeParticipant({ id: '2', eventFolder: 'Batch Lain' }),
  ];

  const renamed = renameEventFolderInParticipants(list, 'batch lama', 'Batch Baru');
  assert.equal(renamed.changedParticipants.length, 1);
  assert.equal(renamed.nextParticipants[0].eventFolder, 'Batch Baru');
  assert.equal(renamed.nextParticipants[1].eventFolder, 'Batch Lain');

  const cleared = renameEventFolderInParticipants(renamed.nextParticipants, 'Batch Baru', '');
  assert.equal(cleared.changedParticipants.length, 1);
  assert.equal(cleared.nextParticipants[0].eventFolder, undefined);
  assert.equal(getParticipantEventFolder(cleared.nextParticipants[0]), '');
  assert.equal(cleared.nextParticipants[1].eventFolder, 'Batch Lain');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPaginationWindow,
  computePaginationMeta,
  matchesForkiMemberSearch,
  matchesParticipantSearch,
  paginateArray,
} from './listPagination';

test('computePaginationMeta calculates ranges, clamps pages, and handles empty datasets', () => {
  const empty = computePaginationMeta(0, 3, 25);
  assert.deepEqual(empty, {
    currentPage: 1,
    pageSize: 25,
    totalItems: 0,
    totalPages: 1,
    startIndex: 0,
    endIndex: 0,
    displayStart: 0,
    displayEnd: 0,
    hasPrev: false,
    hasNext: false,
  });

  const mid = computePaginationMeta(123, 3, 25);
  assert.equal(mid.currentPage, 3);
  assert.equal(mid.totalPages, 5);
  assert.equal(mid.displayStart, 51);
  assert.equal(mid.displayEnd, 75);
  assert.equal(mid.hasPrev, true);
  assert.equal(mid.hasNext, true);

  const clampedHigh = computePaginationMeta(123, 99, 25);
  assert.equal(clampedHigh.currentPage, 5);
  assert.equal(clampedHigh.displayStart, 101);
  assert.equal(clampedHigh.displayEnd, 123);
  assert.equal(clampedHigh.hasNext, false);
});

test('paginateArray slices exact page window', () => {
  const rows = Array.from({ length: 55 }, (_, i) => `row-${i + 1}`);
  const page2 = paginateArray(rows, 2, 20);
  assert.equal(page2.items.length, 20);
  assert.equal(page2.items[0], 'row-21');
  assert.equal(page2.items[19], 'row-40');
  assert.equal(page2.meta.totalPages, 3);

  const page3 = paginateArray(rows, 3, 20);
  assert.equal(page3.items.length, 15);
  assert.equal(page3.items[0], 'row-41');
  assert.equal(page3.items[14], 'row-55');
});

test('buildPaginationWindow returns full range when compact and ellipses when large', () => {
  const small = buildPaginationWindow(2, 5);
  assert.deepEqual(
    small.map((i) => (i.type === 'page' ? i.page : '...')),
    [1, 2, 3, 4, 5]
  );

  const start = buildPaginationWindow(2, 20);
  assert.deepEqual(
    start.map((i) => (i.type === 'page' ? i.page : '...')),
    [1, 2, 3, 4, 5, '...', 20]
  );

  const middle = buildPaginationWindow(10, 20);
  assert.deepEqual(
    middle.map((i) => (i.type === 'page' ? i.page : '...')),
    [1, '...', 9, 10, 11, '...', 20]
  );

  const end = buildPaginationWindow(19, 20);
  assert.deepEqual(
    end.map((i) => (i.type === 'page' ? i.page : '...')),
    [1, '...', 16, 17, 18, 19, 20]
  );
});

test('matchesForkiMemberSearch matches multi-token queries, addresses, and exact #noUrut', () => {
  const sample = {
    noUrut: 15,
    memberId: 'A.2026120015',
    name: 'MUHAMMAD RIZKY PRATAMA',
    perguruan: 'INKAI',
    address: 'DESA TAHUANAN, KEC. TAHUNAN, JEPARA',
    ttl: 'JEPARA, 14 MEI 2008',
    validUntil: '30 DESEMBER 2028',
  };

  assert.equal(matchesForkiMemberSearch(sample, 'rizky inkai'), true);
  assert.equal(matchesForkiMemberSearch(sample, 'tahunan 2008'), true);
  assert.equal(matchesForkiMemberSearch(sample, '#15'), true);
  assert.equal(matchesForkiMemberSearch(sample, '#1'), false);
  assert.equal(matchesForkiMemberSearch(sample, 'A.2026120015'), true);
  assert.equal(matchesForkiMemberSearch(sample, 'inkanas'), false);
});

test('matchesParticipantSearch matches barcode, certificate number, name, institution, category, and award', () => {
  const cert = {
    barcode: '045/SERT/2026',
    barcodeKey: '045_SERT_2026',
    certificateNumber: '045/FORKI-JPR/XII/2026',
    name: 'Siti Rahmawati',
    institution: 'INKANAS Jepara',
    category: 'Kumite -50kg Putri',
    award: 'Juara 1',
    eventName: 'Kejurkab Karate Jepara 2026',
    organizer: 'FORKI Jepara',
  };

  assert.equal(matchesParticipantSearch(cert, 'siti kumite'), true);
  assert.equal(matchesParticipantSearch(cert, '045/FORKI-JPR'), true);
  assert.equal(matchesParticipantSearch(cert, 'juara 1 inkanas'), true);
  assert.equal(matchesParticipantSearch(cert, 'kata perorangan'), false);
});

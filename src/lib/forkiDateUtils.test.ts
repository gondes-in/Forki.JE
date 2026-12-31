import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addYearsToIsoDate,
  formatForkiValidUntilFromIso,
  toIsoDateFromForkiValidUntil,
} from './forkiMemberUtils';

test('formatForkiValidUntilFromIso converts YYYY-MM-DD to uppercase Indonesian date', () => {
  assert.equal(formatForkiValidUntilFromIso('2028-12-30'), '30 DESEMBER 2028');
  assert.equal(formatForkiValidUntilFromIso('2027-01-05'), '5 JANUARI 2027');
  assert.equal(formatForkiValidUntilFromIso('2026-02-30'), '');
  assert.equal(formatForkiValidUntilFromIso('invalid'), '');
});

test('toIsoDateFromForkiValidUntil parses Indonesian and slash dates cleanly', () => {
  assert.equal(toIsoDateFromForkiValidUntil('30 DESEMBER 2028'), '2028-12-30');
  assert.equal(toIsoDateFromForkiValidUntil('05/03/2029'), '2029-03-05');
  assert.equal(toIsoDateFromForkiValidUntil('2027-08-17'), '2027-08-17');
  assert.equal(toIsoDateFromForkiValidUntil(''), '');
});

test('addYearsToIsoDate handles leap year clamping cleanly', () => {
  assert.equal(addYearsToIsoDate('2026-12-31', 2), '2028-12-31');
  assert.equal(addYearsToIsoDate('2024-02-29', 1), '2025-02-28');
  assert.equal(addYearsToIsoDate('2024-02-29', 4), '2028-02-29');
});

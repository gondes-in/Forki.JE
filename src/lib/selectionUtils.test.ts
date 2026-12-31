import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areAllKeysSelected,
  areSomeKeysSelected,
  matchesConfirmationKeyword,
  pruneSelectionKeys,
  toggleAllVisibleKeys,
  toggleKeySelection,
} from './selectionUtils';

test('toggleKeySelection adds and removes keys immutably', () => {
  const initial = new Set<string>(['a']);
  const added = toggleKeySelection(initial, 'b');
  assert.deepEqual([...added].sort(), ['a', 'b']);
  assert.deepEqual([...initial], ['a']);

  const removed = toggleKeySelection(added, 'a');
  assert.deepEqual([...removed], ['b']);
});

test('areAllKeysSelected and areSomeKeysSelected handle empty and partial sets', () => {
  assert.equal(areAllKeysSelected(new Set(['a']), []), false);
  assert.equal(areSomeKeysSelected(new Set(['a']), []), false);
  assert.equal(areAllKeysSelected(new Set(['a', 'b']), ['a', 'b']), true);
  assert.equal(areSomeKeysSelected(new Set(['a', 'b']), ['a', 'b']), false);
  assert.equal(areAllKeysSelected(new Set(['a']), ['a', 'b']), false);
  assert.equal(areSomeKeysSelected(new Set(['a']), ['a', 'b']), true);
});

test('toggleAllVisibleKeys selects all visible or clears only visible keys', () => {
  const selected = new Set<string>(['x', 'a']);
  const allVisible = toggleAllVisibleKeys(selected, ['a', 'b']);
  assert.deepEqual([...allVisible].sort(), ['a', 'b', 'x']);

  const clearedVisible = toggleAllVisibleKeys(allVisible, ['a', 'b']);
  assert.deepEqual([...clearedVisible], ['x']);
});

test('pruneSelectionKeys removes stale keys after deletion', () => {
  const pruned = pruneSelectionKeys(new Set(['a', 'b', 'c']), ['b', 'd']);
  assert.deepEqual([...pruned], ['b']);
});

test('matchesConfirmationKeyword validates case-insensitively and handles optional keyword', () => {
  assert.equal(matchesConfirmationKeyword('', undefined), true);
  assert.equal(matchesConfirmationKeyword('', 'HAPUS'), false);
  assert.equal(matchesConfirmationKeyword('hapu', 'HAPUS'), false);
  assert.equal(matchesConfirmationKeyword(' hapus ', 'HAPUS'), true);
  assert.equal(matchesConfirmationKeyword('HAPUS', 'HAPUS'), true);
});

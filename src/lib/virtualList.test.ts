import test from 'node:test';
import assert from 'node:assert/strict';
import { computeVirtualWindow } from './virtualList';

test('computeVirtualWindow handles empty dataset safely', () => {
  const win = computeVirtualWindow({
    totalCount: 0,
    scrollTop: 500,
    viewportHeight: 600,
    itemHeight: 80,
  });
  assert.deepEqual(win, {
    startIndex: 0,
    endIndex: 0,
    offsetTop: 0,
    offsetBottom: 0,
    totalHeight: 0,
    visibleCount: 0,
  });
});

test('computeVirtualWindow keeps DOM slice bounded on 10,000+ records', () => {
  const top = computeVirtualWindow({
    totalCount: 15000,
    scrollTop: 0,
    viewportHeight: 640,
    itemHeight: 80,
    overscan: 5,
  });
  assert.equal(top.startIndex, 0);
  assert.equal(top.endIndex, 13);
  assert.equal(top.offsetTop, 0);
  assert.equal(top.totalHeight, 15000 * 80);
  assert.equal(top.offsetBottom, (15000 - 13) * 80);

  const mid = computeVirtualWindow({
    totalCount: 15000,
    scrollTop: 5000 * 80,
    viewportHeight: 640,
    itemHeight: 80,
    overscan: 5,
  });
  assert.equal(mid.startIndex, 4995);
  assert.equal(mid.endIndex, 5013);
  assert.equal(mid.visibleCount, 18);
  assert.equal(mid.offsetTop, 4995 * 80);
  assert.equal(mid.offsetBottom, (15000 - 5013) * 80);
  assert.equal(mid.offsetTop + mid.visibleCount * 80 + mid.offsetBottom, mid.totalHeight);
});

test('computeVirtualWindow clamps scroll past end cleanly', () => {
  const end = computeVirtualWindow({
    totalCount: 100,
    scrollTop: 999999,
    viewportHeight: 400,
    itemHeight: 50,
    overscan: 2,
  });
  assert.equal(end.endIndex, 100);
  assert.equal(end.offsetBottom, 0);
  assert.equal(end.startIndex, 90);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { computePhoneViewportMetrics } from './phoneLayout';

test('normal mobile portrait forces mobile at 1x zoom', () => {
  const res = computePhoneViewportMetrics({
    vw: 390,
    vh: 844,
    screenW: 390,
    screenH: 844,
    coarsePointer: true,
    anyCoarse: true,
    hasTouch: true,
  });
  assert.equal(res.forceMobile, true);
  assert.equal(res.zoom, 1);
  assert.equal(res.minHeightPx, null);
});

test('phone with Desktop site mode ON (unspoofed screen.width) locks to mobile layout & zooms cleanly', () => {
  const res = computePhoneViewportMetrics({
    vw: 980,
    vh: 1960,
    screenW: 390,
    screenH: 844,
    coarsePointer: true,
    anyCoarse: true,
    hasTouch: true,
  });
  assert.equal(res.forceMobile, true);
  assert.ok(res.zoom > 2.2 && res.zoom <= 2.5);
  assert.ok(res.minHeightPx && res.minHeightPx > 800);
});

test('phone with Desktop site mode ON (spoofed screen.width 980) locks to mobile layout & zooms', () => {
  const res = computePhoneViewportMetrics({
    vw: 980,
    vh: 1800,
    screenW: 980,
    screenH: 1800,
    coarsePointer: true,
    anyCoarse: true,
    hasTouch: true,
  });
  assert.equal(res.forceMobile, true);
  assert.ok(res.zoom > 2.2 && res.zoom <= 2.5);
  assert.ok(res.minHeightPx && res.minHeightPx > 700);
});

test('tablet portrait (768x1024) stays normal non-forced layout', () => {
  const res = computePhoneViewportMetrics({
    vw: 768,
    vh: 1024,
    screenW: 768,
    screenH: 1024,
    coarsePointer: true,
    anyCoarse: true,
    hasTouch: true,
  });
  assert.equal(res.forceMobile, false);
  assert.equal(res.zoom, 1);
  assert.equal(res.minHeightPx, null);
});

test('laptop / PC desktop (1440x900) stays normal desktop layout', () => {
  const res = computePhoneViewportMetrics({
    vw: 1440,
    vh: 900,
    screenW: 1440,
    screenH: 900,
    coarsePointer: false,
    anyCoarse: false,
    hasTouch: false,
  });
  assert.equal(res.forceMobile, false);
  assert.equal(res.zoom, 1);
  assert.equal(res.minHeightPx, null);
});

test('phone with Desktop site mode ON stays locked to mobile even if virtual keyboard shrinks vh', () => {
  const res = computePhoneViewportMetrics({
    vw: 980,
    vh: 1120,
    screenW: 980,
    screenH: 1960,
    coarsePointer: true,
    anyCoarse: true,
    hasTouch: true,
  });
  assert.equal(res.forceMobile, true);
  assert.ok(res.zoom > 2.2 && res.zoom <= 2.5);
});

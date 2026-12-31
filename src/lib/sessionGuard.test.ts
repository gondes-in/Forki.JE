import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatRemainingCountdown,
  getRemainingSessionMs,
  hasSessionTimedOut,
  IDLE_TIMEOUT_MS,
  IDLE_WARNING_WINDOW_MS,
  shouldShowIdleWarning,
} from './sessionGuard';

test('getRemainingSessionMs clamps elapsed time safely', () => {
  const start = 1_000_000;
  assert.equal(getRemainingSessionMs(start, start, IDLE_TIMEOUT_MS), IDLE_TIMEOUT_MS);
  assert.equal(
    getRemainingSessionMs(start, start + 5 * 60_000, IDLE_TIMEOUT_MS),
    25 * 60_000
  );
  assert.equal(getRemainingSessionMs(start, start - 10_000, IDLE_TIMEOUT_MS), IDLE_TIMEOUT_MS);
  assert.equal(getRemainingSessionMs(start, start + IDLE_TIMEOUT_MS + 5_000, IDLE_TIMEOUT_MS), 0);
});

test('hasSessionTimedOut returns true only once idle timeout elapses', () => {
  const start = 500_000;
  assert.equal(hasSessionTimedOut(start, start + IDLE_TIMEOUT_MS - 1, IDLE_TIMEOUT_MS), false);
  assert.equal(hasSessionTimedOut(start, start + IDLE_TIMEOUT_MS, IDLE_TIMEOUT_MS), true);
  assert.equal(hasSessionTimedOut(start, start + IDLE_TIMEOUT_MS + 10_000, IDLE_TIMEOUT_MS), true);
});

test('shouldShowIdleWarning triggers only within warning window before expiry', () => {
  const start = 200_000;
  assert.equal(
    shouldShowIdleWarning(start, start + IDLE_TIMEOUT_MS - IDLE_WARNING_WINDOW_MS - 1),
    false
  );
  assert.equal(
    shouldShowIdleWarning(start, start + IDLE_TIMEOUT_MS - IDLE_WARNING_WINDOW_MS),
    true
  );
  assert.equal(shouldShowIdleWarning(start, start + IDLE_TIMEOUT_MS - 500), true);
  assert.equal(shouldShowIdleWarning(start, start + IDLE_TIMEOUT_MS), false);
});

test('formatRemainingCountdown formats minutes and seconds in Indonesian', () => {
  assert.equal(formatRemainingCountdown(45_000), '45 detik');
  assert.equal(formatRemainingCountdown(120_000), '2 menit');
  assert.equal(formatRemainingCountdown(95_000), '1 menit 35 detik');
  assert.equal(formatRemainingCountdown(0), '0 detik');
});

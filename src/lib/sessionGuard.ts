export const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
export const IDLE_WARNING_WINDOW_MS = 2 * 60 * 1000; // Warn 2 minutes before expiry
export const IDLE_CHECK_INTERVAL_MS = 15 * 1000; // Poll every 15 seconds

export const SESSION_IDLE_EXPIRED_MESSAGE =
  'Sesi login berakhir otomatis karena tidak ada aktivitas selama 30 menit. Silakan masuk kembali.';

export function getRemainingSessionMs(
  lastActivityMs: number,
  nowMs: number,
  timeoutMs: number = IDLE_TIMEOUT_MS
): number {
  if (!Number.isFinite(lastActivityMs) || !Number.isFinite(nowMs) || timeoutMs <= 0) {
    return 0;
  }
  const elapsed = Math.max(0, nowMs - lastActivityMs);
  return Math.max(0, timeoutMs - elapsed);
}

export function hasSessionTimedOut(
  lastActivityMs: number,
  nowMs: number,
  timeoutMs: number = IDLE_TIMEOUT_MS
): boolean {
  return getRemainingSessionMs(lastActivityMs, nowMs, timeoutMs) <= 0;
}

export function shouldShowIdleWarning(
  lastActivityMs: number,
  nowMs: number,
  timeoutMs: number = IDLE_TIMEOUT_MS,
  warningWindowMs: number = IDLE_WARNING_WINDOW_MS
): boolean {
  const remaining = getRemainingSessionMs(lastActivityMs, nowMs, timeoutMs);
  return remaining > 0 && remaining <= warningWindowMs;
}

export function formatRemainingCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes <= 0) return `${seconds} detik`;
  if (seconds === 0) return `${minutes} menit`;
  return `${minutes} menit ${seconds} detik`;
}

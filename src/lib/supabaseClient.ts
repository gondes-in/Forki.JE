import { normalizeSupabaseBaseUrl, type RuntimeSupabaseConfig } from './runtimeConfig';

export interface SupabaseAdminSessionUser {
  uid: string;
  email: string;
  displayName: string;
  active: boolean;
  isRoot?: boolean;
}

type SessionListener = (user: SupabaseAdminSessionUser | null) => void;

let activeConfig: RuntimeSupabaseConfig | null = null;
// Session token is held strictly in JS memory (never persisted to localStorage/sessionStorage).
let sessionToken: string | null = null;
let currentAdmin: SupabaseAdminSessionUser | null = null;
let externalAuthTokenProvider: (() => Promise<string | null>) | null = null;
const listeners = new Set<SessionListener>();

export function setExternalAuthTokenProvider(provider: (() => Promise<string | null>) | null): void {
  externalAuthTokenProvider = provider;
}

function notifyListeners(): void {
  for (const listener of listeners) {
    listener(currentAdmin);
  }
}

export function isJwtApiKey(apiKey: string): boolean {
  const clean = apiKey.trim();
  return clean.startsWith('eyJ') && clean.split('.').length === 3;
}

/**
 * Builds headers compatible with both modern Supabase `sb_publishable_*` keys
 * (must be sent via `apikey` only, NOT `Authorization: Bearer`) and legacy JWT `anon` keys.
 */
export function buildSupabaseRpcHeaders(apiKey: string): Record<string, string> {
  const cleanKey = apiKey.trim().replace(/^['"]+|['"]+$/g, '').trim();
  if (cleanKey.startsWith('sb_secret_') || cleanKey.startsWith('service_role')) {
    throw new Error(
      'Jangan gunakan Secret Key di config.json browser. Gunakan Publishable Key (sb_publishable_...) atau anon public key dari Supabase.'
    );
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: cleanKey,
  };
  if (isJwtApiKey(cleanKey)) {
    headers.Authorization = `Bearer ${cleanKey}`;
  }
  return headers;
}

const SESSION_STORAGE_KEY = 'forki_supabase_admin_session_v1';
export const ADMIN_IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 menit tanpa aktivitas

interface PersistedSupabaseSession {
  url: string;
  token: string;
  admin: SupabaseAdminSessionUser;
  lastActivityAt: number;
}

type RestoringListener = (restoring: boolean) => void;
let rpcSessionRestoring = false;
const restoringListeners = new Set<RestoringListener>();
let lastTouchWriteAt = 0;

function setRestoring(next: boolean): void {
  if (rpcSessionRestoring === next) return;
  rpcSessionRestoring = next;
  for (const listener of restoringListeners) {
    listener(next);
  }
}

export function isRpcSessionRestoring(): boolean {
  return rpcSessionRestoring;
}

export function subscribeRpcSessionRestoring(listener: RestoringListener): () => void {
  restoringListeners.add(listener);
  listener(rpcSessionRestoring);
  return () => {
    restoringListeners.delete(listener);
  };
}

function readPersistedSession(expectedUrl: string): PersistedSupabaseSession | null {
  try {
    if (typeof window === 'undefined') return null;
    // Pastikan tidak pernah ada salinan token di localStorage.
    window.localStorage?.removeItem(SESSION_STORAGE_KEY);
    if (!window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedSupabaseSession>;
    if (
      !parsed ||
      parsed.url !== expectedUrl ||
      typeof parsed.token !== 'string' ||
      parsed.token.length < 16 ||
      !parsed.admin ||
      typeof parsed.admin.uid !== 'string' ||
      typeof parsed.admin.email !== 'string' ||
      parsed.admin.active === false
    ) {
      return null;
    }
    const lastActivityAt =
      typeof parsed.lastActivityAt === 'number' && Number.isFinite(parsed.lastActivityAt)
        ? parsed.lastActivityAt
        : 0;
    if (lastActivityAt <= 0 || Date.now() - lastActivityAt > ADMIN_IDLE_TIMEOUT_MS) {
      return null;
    }
    return {
      url: parsed.url,
      token: parsed.token,
      admin: parsed.admin,
      lastActivityAt,
    };
  } catch {
    return null;
  }
}

function writePersistedSession(
  url: string,
  token: string,
  admin: SupabaseAdminSessionUser,
  lastActivityAt = Date.now()
): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    window.localStorage?.removeItem(SESSION_STORAGE_KEY);
    const payload: PersistedSupabaseSession = { url, token, admin, lastActivityAt };
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota/restriction errors
  }
}

function clearPersistedSession(): void {
  try {
    if (typeof window === 'undefined') return;
    window.sessionStorage?.removeItem(SESSION_STORAGE_KEY);
    window.localStorage?.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // ignore storage restriction errors
  }
}

export function touchSupabaseSessionActivity(): void {
  if (!sessionToken || !currentAdmin || !activeConfig) return;
  const now = Date.now();
  if (now - lastTouchWriteAt < 15_000) return;
  lastTouchWriteAt = now;
  writePersistedSession(activeConfig.supabaseUrl, sessionToken, currentAdmin, now);
}

function clearLocalSession(): void {
  sessionToken = null;
  currentAdmin = null;
  lastTouchWriteAt = 0;
  clearPersistedSession();
  setRestoring(false);
  notifyListeners();
}

export function configureSupabaseClient(config: RuntimeSupabaseConfig): void {
  const baseUrl = normalizeSupabaseBaseUrl(config.supabaseUrl) || config.supabaseUrl.trim().replace(/\/+$/, '');
  activeConfig = {
    supabaseUrl: baseUrl,
    supabaseAnonKey: config.supabaseAnonKey.trim().replace(/^['"]+|['"]+$/g, '').trim(),
  };

  const candidate = readPersistedSession(baseUrl);
  if (!candidate) {
    clearPersistedSession();
    setRestoring(false);
    return;
  }

  // Jangan pernah membuka halaman admin sebelum token dikonfirmasi valid oleh server Supabase.
  sessionToken = null;
  currentAdmin = null;
  setRestoring(true);

  void callSupabaseRpc<number>('forki_members_count', { p_token: candidate.token })
    .then(() => {
      if (activeConfig?.supabaseUrl !== baseUrl) return;
      const now = Date.now();
      sessionToken = candidate.token;
      currentAdmin = candidate.admin;
      lastTouchWriteAt = now;
      writePersistedSession(baseUrl, candidate.token, candidate.admin, now);
      setRestoring(false);
      notifyListeners();
    })
    .catch(() => {
      // Fail-closed: bila token tidak valid, berakhir, atau gagal diverifikasi, hapus & wajibkan login ulang.
      clearLocalSession();
    });
}

export async function verifySupabaseAdminSession(): Promise<boolean> {
  const token = sessionToken;
  if (!token || !activeConfig) return false;
  try {
    await callSupabaseRpc<number>('forki_members_count', { p_token: token });
    return sessionToken === token;
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    if (
      msg.includes('sesi admin') ||
      msg.includes('tidak valid') ||
      msg.includes('berakhir') ||
      msg.includes('kadaluarsa') ||
      msg.includes('expired') ||
      msg.includes('unauthorized') ||
      msg.includes('silakan masuk sebagai admin')
    ) {
      if (sessionToken === token) {
        clearLocalSession();
      }
      return false;
    }
    return sessionToken === token;
  }
}

export function isSupabaseConfigured(): boolean {
  return Boolean(activeConfig?.supabaseUrl && activeConfig?.supabaseAnonKey);
}

export function getSupabaseConfig(): RuntimeSupabaseConfig | null {
  return activeConfig;
}

export function getSupabaseSessionToken(): string | null {
  return sessionToken;
}

export function getSupabaseCurrentAdmin(): SupabaseAdminSessionUser | null {
  return currentAdmin;
}

export function subscribeSupabaseAdmin(listener: SessionListener): () => void {
  listeners.add(listener);
  listener(currentAdmin);
  return () => {
    listeners.delete(listener);
  };
}

export async function callSupabaseRpc<T>(
  functionName: string,
  params: Record<string, unknown> = {}
): Promise<T> {
  if (!activeConfig) {
    throw new Error('Konfigurasi Supabase belum aktif.');
  }
  const baseUrl = normalizeSupabaseBaseUrl(activeConfig.supabaseUrl);
  if (!baseUrl) {
    throw new Error(
      'Nilai supabaseUrl di config.json tidak valid. Gunakan format https://<id-project>.supabase.co tanpa /rest/v1.'
    );
  }
  const url = `${baseUrl}/rest/v1/rpc/${encodeURIComponent(functionName)}`;
  const headers = buildSupabaseRpcHeaders(activeConfig.supabaseAnonKey);
  if (externalAuthTokenProvider) {
    try {
      const jwt = await externalAuthTokenProvider();
      if (jwt) {
        headers.Authorization = `Bearer ${jwt}`;
      }
    } catch {
      // ignore token lookup errors and continue with default headers
    }
  }
  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });

  if (!response.ok) {
    let message = `Permintaan Supabase gagal (${response.status}).`;
    let code = '';
    try {
      const payload = (await response.json()) as {
        message?: string;
        error?: string;
        hint?: string;
        code?: string;
      };
      message = payload.message || payload.error || message;
      code = String(payload.code || '');
    } catch {
      // ignore parse failure
    }
    const lower = message.toLowerCase();
    const isSessionExpired =
      code === '28000' ||
      lower.includes('sesi admin tidak valid') ||
      lower.includes('sesi admin berakhir') ||
      lower.includes('sesi tidak valid') ||
      lower.includes('sesi telah berakhir');
    if (isSessionExpired) {
      const requestToken = typeof params.p_token === 'string' ? params.p_token : null;
      if (!requestToken || requestToken === sessionToken) {
        clearLocalSession();
      }
    }
    if (
      code === 'PGRST125' ||
      lower.includes('invalid path specified') ||
      lower.includes('requested path is invalid')
    ) {
      throw new Error(
        'Alamat supabaseUrl di config.json salah path. Isi hanya Project URL (contoh: https://xxxxx.supabase.co) tanpa tambahan /rest/v1 atau path lain.'
      );
    }
    if (
      response.status === 401 ||
      lower.includes('invalid api key') ||
      lower.includes('invalid jwt') ||
      lower.includes('no api key')
    ) {
      throw new Error(
        'API Key Supabase di config.json tidak valid atau tidak cocok. Salin ulang Publishable Key (sb_publishable_...) atau anon key dari Supabase → Project Settings → API Keys.'
      );
    }
    throw new Error(message);
  }

  const text = await response.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

export async function supabaseAdminLogin(
  username: string,
  password: string
): Promise<SupabaseAdminSessionUser> {
  const result = await callSupabaseRpc<{
    token: string;
    admin: SupabaseAdminSessionUser;
  }>('forki_admin_login', {
    p_username: username.trim().toLowerCase(),
    p_password: password,
  });

  if (
    !result ||
    typeof result.token !== 'string' ||
    result.token.length < 16 ||
    !result.admin ||
    typeof result.admin.uid !== 'string' ||
    typeof result.admin.email !== 'string'
  ) {
    throw new Error('Respons login Supabase tidak valid.');
  }
  if (result.admin.active === false) {
    throw new Error('Akun Admin ini sedang dinonaktifkan.');
  }
  const now = Date.now();
  sessionToken = result.token;
  currentAdmin = result.admin;
  lastTouchWriteAt = now;
  setRestoring(false);
  if (activeConfig) {
    writePersistedSession(activeConfig.supabaseUrl, result.token, result.admin, now);
  }
  notifyListeners();
  return result.admin;
}

export async function supabaseAdminLogout(): Promise<void> {
  const token = sessionToken;
  clearLocalSession();
  if (token && activeConfig) {
    await callSupabaseRpc('forki_admin_logout', { p_token: token }).catch(() => undefined);
  }
}

export async function supabaseAdminChangePassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  if (!sessionToken) {
    throw new Error('Silakan masuk sebagai Admin terlebih dahulu.');
  }
  await callSupabaseRpc('forki_admin_change_password', {
    p_token: sessionToken,
    p_current_password: currentPassword,
    p_new_password: newPassword,
  });
}

export function requireSupabaseAdminToken(): string {
  if (!sessionToken) {
    throw new Error('Silakan masuk sebagai Admin terlebih dahulu.');
  }
  return sessionToken;
}

/**
 * Returns the legacy RPC admin session token when available, or an empty string
 * when a verified Supabase Auth JWT session is active (validated server-side via auth.jwt()).
 */
export async function resolveSupabaseAdminToken(): Promise<string> {
  if (sessionToken) return sessionToken;
  if (externalAuthTokenProvider) {
    const jwt = await externalAuthTokenProvider().catch(() => null);
    if (jwt) return '';
  }
  throw new Error('Silakan masuk sebagai Admin terlebih dahulu.');
}

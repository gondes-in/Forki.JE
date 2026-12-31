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

const LEGACY_SESSION_STORAGE_KEY = 'forki_supabase_admin_session_v1';

function clearLegacyPersistedSession(): void {
  try {
    if (typeof window === 'undefined') return;
    window.sessionStorage?.removeItem(LEGACY_SESSION_STORAGE_KEY);
    window.localStorage?.removeItem(LEGACY_SESSION_STORAGE_KEY);
  } catch {
    // ignore storage restriction errors
  }
}

function clearLocalSession(): void {
  sessionToken = null;
  currentAdmin = null;
  clearLegacyPersistedSession();
  notifyListeners();
}

export function configureSupabaseClient(config: RuntimeSupabaseConfig): void {
  const baseUrl = normalizeSupabaseBaseUrl(config.supabaseUrl) || config.supabaseUrl.trim().replace(/\/+$/, '');
  activeConfig = {
    supabaseUrl: baseUrl,
    supabaseAnonKey: config.supabaseAnonKey.trim().replace(/^['"]+|['"]+$/g, '').trim(),
  };
  // Always remove any legacy persisted RPC token from browser storage.
  clearLegacyPersistedSession();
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
    // Keep session on transient network errors so offline hiccups do not falsely log out.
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
  sessionToken = result.token;
  currentAdmin = result.admin;
  clearLegacyPersistedSession();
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

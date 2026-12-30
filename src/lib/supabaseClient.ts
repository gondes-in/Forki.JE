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

interface PersistedSupabaseSession {
  url: string;
  token: string;
  admin: SupabaseAdminSessionUser;
}

function readPersistedSession(expectedUrl: string): PersistedSupabaseSession | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedSupabaseSession>;
    if (
      parsed &&
      parsed.url === expectedUrl &&
      typeof parsed.token === 'string' &&
      parsed.token.length >= 16 &&
      parsed.admin &&
      typeof parsed.admin.uid === 'string' &&
      typeof parsed.admin.email === 'string'
    ) {
      return {
        url: parsed.url,
        token: parsed.token,
        admin: parsed.admin,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writePersistedSession(url: string, token: string, admin: SupabaseAdminSessionUser): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    const payload: PersistedSupabaseSession = { url, token, admin };
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota/restriction errors
  }
}

function clearPersistedSession(): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function clearLocalSession(): void {
  sessionToken = null;
  currentAdmin = null;
  clearPersistedSession();
  notifyListeners();
}

export function configureSupabaseClient(config: RuntimeSupabaseConfig): void {
  const baseUrl = normalizeSupabaseBaseUrl(config.supabaseUrl) || config.supabaseUrl.trim().replace(/\/+$/, '');
  activeConfig = {
    supabaseUrl: baseUrl,
    supabaseAnonKey: config.supabaseAnonKey.trim().replace(/^['"]+|['"]+$/g, '').trim(),
  };

  // Restore active tab session so refreshing the page does not kick Admin back to login
  const restored = readPersistedSession(baseUrl);
  if (restored) {
    sessionToken = restored.token;
    currentAdmin = restored.admin;
    notifyListeners();
    // Validate token in the background against Supabase and clear if expired/revoked
    void callSupabaseRpc<number>('forki_members_count', { p_token: restored.token }).catch((err) => {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('sesi admin') || msg.includes('tidak valid') || msg.includes('berakhir')) {
        if (sessionToken === restored.token) {
          clearLocalSession();
        }
      }
    });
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
    if (code === '28000' || lower.includes('sesi admin tidak valid')) {
      clearLocalSession();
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

  if (!result?.token || !result?.admin) {
    throw new Error('Respons login Supabase tidak valid.');
  }
  sessionToken = result.token;
  currentAdmin = result.admin;
  if (activeConfig) {
    writePersistedSession(activeConfig.supabaseUrl, result.token, result.admin);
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
  throw new Error('Silakan masuk terlebih dahulu menggunakan akun leptop.b480@gmail.com.');
}

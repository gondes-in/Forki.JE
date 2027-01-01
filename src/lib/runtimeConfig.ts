export interface RuntimeFirebaseConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
  rootAdminEmail?: string;
}

export interface RuntimeSupabaseConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
}

export type BackendMode = 'firebase' | 'supabase';

export interface RuntimeEnvFallback {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
}

export interface ResolvedRuntimeConfig {
  mode: BackendMode;
  firebaseConfig: RuntimeFirebaseConfig;
  supabaseConfig: RuntimeSupabaseConfig | null;
  source: 'supabase-external' | 'supabase-env' | 'firebase-external' | 'firebase-bundled';
  rootAdminEmail: string;
}

const PLACEHOLDER_PATTERNS = [
  /^isi_/i,
  /^nama-project/i,
  /^your[_-]/i,
  /xxxxxxxx/i,
  /^1234567890$/,
  /^emailanda@gmail\.com$/i,
  /^replace[_-]/i,
  /^ganti[_-]/i,
  /https:\/\/xxxxxxxx/i,
  /^sb_publishable_xxxx/i,
];

function isNonEmptyRealValue(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return !PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function normalizeSupabaseBaseUrl(value: unknown): string | null {
  if (!isNonEmptyRealValue(value)) return null;
  const cleaned = value.trim().replace(/^['"]+|['"]+$/g, '').trim();
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const strippedPath = parsed.pathname
      .replace(/\/+(rest|auth|storage|realtime|graphql|functions)\/v\d+.*$/i, '')
      .replace(/\/+$/, '');
    return `${parsed.origin}${strippedPath}`;
  } catch {
    return null;
  }
}

function sanitizeSupabaseKey(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/^['"]+|['"]+$/g, '').trim();
}

function isValidEmail(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed || PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(trimmed))) {
    return false;
  }
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

function isPublicSupabaseKeyValue(value: string): boolean {
  if (!isNonEmptyRealValue(value)) return false;
  return !/^(sb_secret_|service_role)/i.test(value.trim());
}

function resolveSupabaseFromEnv(
  envFallback: RuntimeEnvFallback | undefined,
  fallbackFirebaseConfig: RuntimeFirebaseConfig,
  fallbackRootAdminEmail: string
): ResolvedRuntimeConfig | null {
  if (!envFallback) return null;
  const normalizedUrl = normalizeSupabaseBaseUrl(envFallback.supabaseUrl);
  const cleanedKey = sanitizeSupabaseKey(envFallback.supabaseAnonKey);
  if (normalizedUrl && isPublicSupabaseKeyValue(cleanedKey)) {
    return {
      mode: 'supabase',
      firebaseConfig: fallbackFirebaseConfig,
      supabaseConfig: {
        supabaseUrl: normalizedUrl,
        supabaseAnonKey: cleanedKey,
      },
      source: 'supabase-env',
      rootAdminEmail: fallbackRootAdminEmail,
    };
  }
  return null;
}

/**
 * Resolves runtime backend configuration from optional `./config.json`,
 * falling back to Vite environment variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`),
 * and finally to the bundled Firebase configuration.
 */
export function resolveRuntimeConfig(
  externalJson: unknown,
  fallbackFirebaseConfig: RuntimeFirebaseConfig,
  fallbackRootAdminEmail: string,
  envFallback?: RuntimeEnvFallback
): ResolvedRuntimeConfig {
  const bundledFallback: ResolvedRuntimeConfig = {
    mode: 'firebase',
    firebaseConfig: fallbackFirebaseConfig,
    supabaseConfig: null,
    source: 'firebase-bundled',
    rootAdminEmail: fallbackRootAdminEmail,
  };

  if (!externalJson || typeof externalJson !== 'object' || Array.isArray(externalJson)) {
    return resolveSupabaseFromEnv(envFallback, fallbackFirebaseConfig, fallbackRootAdminEmail) || bundledFallback;
  }

  const candidate = externalJson as Record<string, unknown>;

  // 1. Supabase self-hosted mode from config.json
  const normalizedSupabaseUrl = normalizeSupabaseBaseUrl(candidate.supabaseUrl);
  const cleanedSupabaseKey = sanitizeSupabaseKey(candidate.supabaseAnonKey);
  if (normalizedSupabaseUrl && isNonEmptyRealValue(cleanedSupabaseKey)) {
    return {
      mode: 'supabase',
      firebaseConfig: fallbackFirebaseConfig,
      supabaseConfig: {
        supabaseUrl: normalizedSupabaseUrl,
        supabaseAnonKey: cleanedSupabaseKey,
      },
      source: 'supabase-external',
      rootAdminEmail: fallbackRootAdminEmail,
    };
  }

  // 2. External Firebase mode from config.json
  const apiKey = candidate.apiKey;
  const authDomain = candidate.authDomain;
  const projectId = candidate.projectId;
  const appId = candidate.appId;

  const hasRequiredFirebaseFields =
    isNonEmptyRealValue(apiKey) &&
    isNonEmptyRealValue(authDomain) &&
    isNonEmptyRealValue(projectId) &&
    isNonEmptyRealValue(appId);

  if (hasRequiredFirebaseFields) {
    const rawDbId =
      typeof candidate.firestoreDatabaseId === 'string'
        ? candidate.firestoreDatabaseId.trim()
        : '';
    const firestoreDatabaseId =
      rawDbId && !PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(rawDbId))
        ? rawDbId
        : '(default)';

    const rootAdminEmail = isValidEmail(candidate.rootAdminEmail)
      ? candidate.rootAdminEmail.trim().toLowerCase()
      : fallbackRootAdminEmail;

    return {
      mode: 'firebase',
      firebaseConfig: {
        apiKey: apiKey.trim(),
        authDomain: authDomain.trim(),
        projectId: projectId.trim(),
        appId: appId.trim(),
        firestoreDatabaseId,
        ...(isNonEmptyRealValue(candidate.storageBucket)
          ? { storageBucket: candidate.storageBucket.trim() }
          : {}),
        ...(isNonEmptyRealValue(candidate.messagingSenderId)
          ? { messagingSenderId: candidate.messagingSenderId.trim() }
          : {}),
        ...(typeof candidate.measurementId === 'string' && candidate.measurementId.trim()
          ? { measurementId: candidate.measurementId.trim() }
          : {}),
      },
      supabaseConfig: null,
      source: 'firebase-external',
      rootAdminEmail,
    };
  }

  // 3. Supabase via Vercel / Vite environment variables
  return resolveSupabaseFromEnv(envFallback, fallbackFirebaseConfig, fallbackRootAdminEmail) || bundledFallback;
}

/**
 * Generates the plug-and-play Supabase `config.json` template.
 */
export function buildSupabaseConfigJsonTemplate(): string {
  return JSON.stringify(
    {
      supabaseUrl: 'https://xxxxxxxxxxxx.supabase.co',
      supabaseAnonKey: 'sb_publishable_xxxxxxxxxxxxxxxxxxxxxxxx',
    },
    null,
    2
  );
}

/**
 * Generates a self-hostable Firebase `config.json` template string.
 */
export function buildConfigJsonTemplate(rootAdminEmail?: string): string {
  const cleanEmail =
    rootAdminEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rootAdminEmail.trim())
      ? rootAdminEmail.trim().toLowerCase()
      : 'emailanda@gmail.com';

  return JSON.stringify(
    {
      apiKey: 'ISI_DARI_FIREBASE_PROJECT_SETTINGS',
      authDomain: 'nama-project.firebaseapp.com',
      projectId: 'nama-project',
      storageBucket: 'nama-project.firebasestorage.app',
      messagingSenderId: '1234567890',
      appId: '1:1234567890:web:xxxxxxxxxxxxxxxx',
      firestoreDatabaseId: '(default)',
      rootAdminEmail: cleanEmail,
    },
    null,
    2
  );
}

/**
 * Customizes a copy of the project's `firestore.rules` for self-hosting by
 * replacing the default root admin email with the installer's email.
 */
export function buildSelfHostFirestoreRules(
  rawRules: string,
  defaultRootAdminEmail: string,
  targetRootAdminEmail?: string
): string {
  const cleanTarget =
    targetRootAdminEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetRootAdminEmail.trim())
      ? targetRootAdminEmail.trim().toLowerCase()
      : 'emailanda@gmail.com';

  const escapedDefault = defaultRootAdminEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return rawRules.replace(new RegExp(escapedDefault, 'g'), cleanTarget);
}

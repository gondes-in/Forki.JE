import { deleteApp, initializeApp } from 'firebase/app';
import {
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import bundledFirebaseConfig from '../../firebase-applet-config.json';
import {
  resolveRuntimeConfig,
  type BackendMode,
  type RuntimeFirebaseConfig,
  type RuntimeSupabaseConfig,
} from './runtimeConfig';
import {
  configureSupabaseClient,
  getSupabaseCurrentAdmin,
  restoreSupabaseSession,
  supabaseAdminChangePassword,
  supabaseAdminLogin,
  supabaseAdminLogout,
} from './supabaseClient';

export const DEFAULT_BOOTSTRAPPED_ADMIN_EMAIL = 'leptop.b480@gmail.com';
export let BOOTSTRAPPED_ADMIN_EMAIL = DEFAULT_BOOTSTRAPPED_ADMIN_EMAIL;
export const PASSWORD_ADMIN_EMAILS = [
  'pacegondes@sertifikat.in',
  'develop@sertifikat.in',
  'admin@sertifikat.in',
];

export let backendMode: BackendMode = 'firebase';
export let activeFirebaseConfig: RuntimeFirebaseConfig = bundledFirebaseConfig;
export let activeSupabaseConfig: RuntimeSupabaseConfig | null = null;
export let runtimeConfigSource:
  | 'supabase-external'
  | 'supabase-env'
  | 'firebase-external'
  | 'firebase-bundled' = 'firebase-bundled';
// Legacy alias kept for compatibility
export let firebaseConfigSource: 'external' | 'bundled' = 'bundled';
export let db: Firestore;
export let auth: Auth;

let initPromise: Promise<void> | null = null;

/**
 * Loads optional runtime `./config.json`.
 * - If `supabaseUrl` + `supabaseAnonKey` are set: runs in **Supabase** mode.
 * - Else if custom Firebase fields are set: runs in **External Firebase** mode.
 * - Else falls back seamlessly to the bundled AI Studio Firebase config.
 */
export function initFirebase(): Promise<void> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    let externalJson: unknown = null;
    try {
      const response = await fetch('./config.json', { cache: 'no-store' });
      if (response.ok) {
        const contentType = response.headers.get('content-type') || '';
        if (contentType.includes('json')) {
          externalJson = await response.json();
        } else {
          const text = await response.text();
          if (text.trim().startsWith('{')) {
            externalJson = JSON.parse(text);
          }
        }
      }
    } catch {
      externalJson = null;
    }

    const resolved = resolveRuntimeConfig(
      externalJson,
      bundledFirebaseConfig,
      DEFAULT_BOOTSTRAPPED_ADMIN_EMAIL,
      {
        supabaseUrl:
          import.meta.env.VITE_SUPABASE_URL ||
          (typeof __VERCEL_SUPABASE_URL__ === 'string' ? __VERCEL_SUPABASE_URL__ : ''),
        supabaseAnonKey:
          import.meta.env.VITE_SUPABASE_ANON_KEY ||
          import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
          (typeof __VERCEL_SUPABASE_ANON_KEY__ === 'string' ? __VERCEL_SUPABASE_ANON_KEY__ : ''),
      }
    );
    backendMode = resolved.mode;
    runtimeConfigSource = resolved.source;
    activeFirebaseConfig = resolved.firebaseConfig;
    activeSupabaseConfig = resolved.supabaseConfig;
    firebaseConfigSource = resolved.source === 'firebase-external' ? 'external' : 'bundled';
    BOOTSTRAPPED_ADMIN_EMAIL = resolved.rootAdminEmail;

    if (resolved.mode === 'supabase' && resolved.supabaseConfig) {
      configureSupabaseClient(resolved.supabaseConfig);
      await restoreSupabaseSession();
      return;
    }

    const app = initializeApp(activeFirebaseConfig);
    const dbId = activeFirebaseConfig.firestoreDatabaseId?.trim();
    const resolvedDbId = !dbId || dbId === '(default)' ? undefined : dbId;
    try {
      db = resolvedDbId
        ? initializeFirestore(app, { experimentalAutoDetectLongPolling: true }, resolvedDbId)
        : initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
    } catch {
      db = resolvedDbId ? getFirestore(app, resolvedDbId) : getFirestore(app);
    }
    auth = getAuth(app);
    // Keep Firebase Admin sessions scoped to the active browser tab so closing the tab logs out automatically.
    await setPersistence(auth, browserSessionPersistence).catch(() => undefined);

    void testConnection();
  })();

  return initPromise;
}

export function isSupabaseMode(): boolean {
  return backendMode === 'supabase';
}

// Standard Google Login backup (Firebase mode)
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function normalizeAdminLoginEmail(usernameOrEmail: string): string {
  const clean = usernameOrEmail.trim().toLowerCase();
  if (!clean) return '';
  return clean.includes('@') ? clean : `${clean}@sertifikat.in`;
}

export function isPasswordProviderUser(user: User | null | undefined): boolean {
  if (backendMode === 'supabase') {
    return Boolean(getSupabaseCurrentAdmin());
  }
  if (!user) return false;
  return user.providerData.some((p) => p.providerId === 'password');
}

function mapFirebaseAuthErrorIndonesian(err: unknown, fallback: string): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
  switch (code) {
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Password saat ini salah. Silakan periksa kembali.';
    case 'auth/weak-password':
      return 'Password terlalu lemah. Gunakan minimal 6 karakter.';
    case 'auth/email-already-in-use':
      return 'Email atau ID Admin tersebut sudah terdaftar di Firebase Auth.';
    case 'auth/invalid-email':
      return 'Format email atau ID Admin tidak valid.';
    case 'auth/requires-recent-login':
      return 'Sesi login terlalu lama. Silakan keluar lalu masuk kembali sebelum mengganti password.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan. Tunggu beberapa saat lalu coba lagi.';
    case 'auth/operation-not-allowed':
      return 'Login Email/Password belum diaktifkan di Firebase Console.';
    default:
      return err instanceof Error ? err.message : fallback;
  }
}

export async function signInWithGoogle(): Promise<User> {
  if (backendMode === 'supabase') {
    throw new Error('Pada mode Supabase, silakan masuk menggunakan Username & Password Admin.');
  }
  await setPersistence(auth, browserSessionPersistence).catch(() => undefined);
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signInWithAdminPassword(usernameOrEmail: string, password: string): Promise<User> {
  if (backendMode === 'supabase') {
    const admin = await supabaseAdminLogin(usernameOrEmail, password);
    return {
      uid: admin.uid,
      email: admin.email,
      displayName: admin.displayName,
      emailVerified: true,
      isAnonymous: false,
      providerData: [{ providerId: 'password', uid: admin.uid, email: admin.email, displayName: admin.displayName, phoneNumber: null, photoURL: null }],
    } as unknown as User;
  }
  await setPersistence(auth, browserSessionPersistence).catch(() => undefined);
  const email = normalizeAdminLoginEmail(usernameOrEmail);
  const result = await signInWithEmailAndPassword(auth, email, password);
  return result.user;
}

/**
 * Re-authenticates the currently signed-in email/password Admin and updates their password.
 */
export async function changeCurrentAdminPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  if (backendMode === 'supabase') {
    await supabaseAdminChangePassword(currentPassword, newPassword);
    return;
  }
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Tidak ada akun Admin yang sedang masuk.');
  }
  if (!isPasswordProviderUser(user)) {
    throw new Error('Akun Google mengelola password langsung dari Pengaturan Akun Google.');
  }
  if (!currentPassword) {
    throw new Error('Masukkan password saat ini terlebih dahulu.');
  }
  if (newPassword.length < 6) {
    throw new Error('Password baru minimal 6 karakter.');
  }

  try {
    const credential = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(user, credential);
    await updatePassword(user, newPassword);
  } catch (err) {
    throw new Error(mapFirebaseAuthErrorIndonesian(err, 'Gagal mengganti password.'));
  }
}

/**
 * Creates a brand-new Email/Password Firebase Auth account using an isolated secondary app
 * so the currently signed-in Admin session is never interrupted.
 */
export async function createAdminAuthAccount(
  usernameOrEmail: string,
  password: string
): Promise<{ uid: string; email: string }> {
  const email = normalizeAdminLoginEmail(usernameOrEmail);
  if (!email || !email.includes('@')) {
    throw new Error('Masukkan ID Admin atau email yang valid.');
  }
  if (password.length < 6) {
    throw new Error('Password awal minimal 6 karakter.');
  }

  const tempApp = initializeApp(activeFirebaseConfig, `admin-creator-${Date.now()}`);
  const tempAuth = getAuth(tempApp);
  try {
    const cred = await createUserWithEmailAndPassword(tempAuth, email, password);
    return { uid: cred.user.uid, email: cred.user.email || email };
  } catch (err) {
    throw new Error(mapFirebaseAuthErrorIndonesian(err, 'Gagal membuat akun Admin baru.'));
  } finally {
    await signOut(tempAuth).catch(() => undefined);
    await deleteApp(tempApp).catch(() => undefined);
  }
}

export async function signOutUser(): Promise<void> {
  if (backendMode === 'supabase') {
    await supabaseAdminLogout();
    return;
  }
  await signOut(auth);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  if (backendMode === 'supabase') return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

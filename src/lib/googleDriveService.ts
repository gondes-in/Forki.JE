import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import bundledFirebaseConfig from '../../firebase-applet-config.json';

export const GOOGLE_DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.readonly'] as const;

export interface DriveFolderItem {
  id: string;
  name: string;
}

export interface DriveImageFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  thumbnailLink?: string;
}

// Access token is strictly kept in JS memory (never stored in localStorage/sessionStorage).
let cachedAccessToken: string | null = null;
let cachedDriveEmail: string | null = null;
let driveAuthApp: FirebaseApp | null = null;
let unsubscribeWatcher: (() => void) | null = null;

function getDriveFirebaseApp(): FirebaseApp {
  if (driveAuthApp) return driveAuthApp;
  const existingDriveApp = getApps().find((a) => a.name === 'forki-gdrive-oauth');
  if (existingDriveApp) {
    driveAuthApp = existingDriveApp;
    return existingDriveApp;
  }
  const existingDefault = getApps().find((a) => a.name === '[DEFAULT]');
  // Reuse default app if present so we never duplicate apps; otherwise create isolated Drive auth app.
  driveAuthApp = existingDefault || initializeApp(bundledFirebaseConfig, 'forki-gdrive-oauth');
  return driveAuthApp;
}

function ensureAuthWatcher(): void {
  if (unsubscribeWatcher) return;
  try {
    const auth = getAuth(getDriveFirebaseApp());
    unsubscribeWatcher = onAuthStateChanged(auth, (user) => {
      if (!user) {
        cachedAccessToken = null;
        cachedDriveEmail = null;
      }
    });
  } catch {
    // ignore initialization edge cases
  }
}

export function getCachedDriveSession(): { accessToken: string; email: string | null } | null {
  if (!cachedAccessToken) return null;
  return { accessToken: cachedAccessToken, email: cachedDriveEmail };
}

export function clearCachedDriveToken(): void {
  cachedAccessToken = null;
  cachedDriveEmail = null;
}

/**
 * Opens Google Sign-In popup requesting read-only Google Drive permission and caches
 * the access token strictly in memory.
 */
export async function connectGoogleDrive(): Promise<{ accessToken: string; email: string | null }> {
  const app = getDriveFirebaseApp();
  const auth = getAuth(app);
  ensureAuthWatcher();

  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({ prompt: 'select_account' });

  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Tidak berhasil mendapatkan izin akses Google Drive. Silakan coba lagi.');
  }

  cachedAccessToken = credential.accessToken;
  cachedDriveEmail = result.user.email || null;
  return { accessToken: cachedAccessToken, email: cachedDriveEmail };
}

export async function disconnectGoogleDrive(): Promise<void> {
  clearCachedDriveToken();
  const isolated = getApps().find((a) => a.name === 'forki-gdrive-oauth');
  if (isolated) {
    await signOut(getAuth(isolated)).catch(() => undefined);
  }
}

function escapeDriveQueryString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function driveFetch(url: string, accessToken: string): Promise<Response> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 401) {
    clearCachedDriveToken();
    throw new DriveAuthExpiredError('Sesi Google Drive sudah berakhir. Silakan hubungkan kembali.');
  }
  if (!res.ok) {
    let msg = `Gagal mengakses Google Drive (${res.status}).`;
    try {
      const payload = (await res.json()) as { error?: { message?: string } };
      if (payload.error?.message) msg = payload.error.message;
    } catch {
      // ignore parse errors
    }
    throw new Error(msg);
  }
  return res;
}

export class DriveAuthExpiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

/**
 * Finds folders matching a query name (case-insensitive substring match via Drive API v3).
 */
export async function searchDriveFolders(
  accessToken: string,
  nameQuery = 'forki jepara'
): Promise<DriveFolderItem[]> {
  const safeQuery = escapeDriveQueryString(nameQuery.trim());
  const parts = [`mimeType = 'application/vnd.google-apps.folder'`, 'trashed = false'];
  if (safeQuery) {
    parts.push(`name contains '${safeQuery}'`);
  }
  const params = new URLSearchParams({
    q: parts.join(' and '),
    fields: 'files(id,name)',
    pageSize: '20',
    orderBy: 'modifiedTime desc',
    includeItemsFromAllDrives: 'true',
    supportsAllDrives: 'true',
  });
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken
  );
  const data = (await res.json()) as { files?: DriveFolderItem[] };
  return data.files || [];
}

/**
 * Lists image files from Google Drive (optionally scoped to a specific folder ID and/or filename search).
 */
export async function listDriveImageFiles(
  accessToken: string,
  options: { folderId?: string | null; search?: string } = {}
): Promise<DriveImageFileItem[]> {
  const parts = [`mimeType contains 'image/'`, 'trashed = false'];
  if (options.folderId) {
    parts.push(`'${escapeDriveQueryString(options.folderId)}' in parents`);
  }
  const search = options.search?.trim() || '';
  if (search) {
    parts.push(`name contains '${escapeDriveQueryString(search)}'`);
  }
  const params = new URLSearchParams({
    q: parts.join(' and '),
    fields: 'files(id,name,mimeType,size,modifiedTime,thumbnailLink)',
    pageSize: '50',
    orderBy: 'modifiedTime desc',
    includeItemsFromAllDrives: 'true',
    supportsAllDrives: 'true',
  });
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken
  );
  const data = (await res.json()) as { files?: DriveImageFileItem[] };
  return data.files || [];
}

/**
 * Downloads an image file from Google Drive directly into memory as a browser `File`.
 */
export async function downloadDriveImageAsFile(
  accessToken: string,
  item: DriveImageFileItem
): Promise<File> {
  const params = new URLSearchParams({
    alt: 'media',
    supportsAllDrives: 'true',
  });
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(item.id)}?${params.toString()}`,
    accessToken
  );
  const blob = await res.blob();
  const mime = blob.type || item.mimeType || 'image/jpeg';
  return new File([blob], item.name || 'template-drive.jpg', { type: mime });
}

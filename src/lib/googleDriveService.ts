import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import bundledFirebaseConfig from '../../firebase-applet-config.json';
import {
  buildDriveFileQuery,
  buildMultipartRelatedPayload,
  escapeDriveQueryString,
  FORKI_DRIVE_APP_FOLDER_NAME,
  FORKI_DRIVE_APP_PROP_KEY,
  FORKI_DRIVE_APP_PROP_VALUE,
  isGoogleSpreadsheetMime,
  resolveDownloadedDriveFilename,
  type DriveFileCategory,
} from './googleDriveUtils';

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.file',
] as const;

export interface DriveSessionInfo {
  accessToken: string;
  email: string | null;
}

export interface DriveFolderItem {
  id: string;
  name: string;
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  thumbnailLink?: string;
}

export type DriveImageFileItem = DriveFileItem;

export interface UploadedDriveFile {
  id: string;
  name: string;
  mimeType?: string;
  webViewLink?: string;
  folderName: string;
}

// Access token is strictly kept in JS memory (never stored in localStorage/sessionStorage).
let cachedAccessToken: string | null = null;
let cachedDriveEmail: string | null = null;
let driveAuthApp: FirebaseApp | null = null;
let unsubscribeWatcher: (() => void) | null = null;

const sessionListeners = new Set<(session: DriveSessionInfo | null) => void>();

function notifyDriveSessionListeners(): void {
  const snapshot = getCachedDriveSession();
  sessionListeners.forEach((listener) => {
    try {
      listener(snapshot);
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribeGoogleDriveSession(
  listener: (session: DriveSessionInfo | null) => void
): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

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
        notifyDriveSessionListeners();
      }
    });
  } catch {
    // ignore initialization edge cases
  }
}

export function getCachedDriveSession(): DriveSessionInfo | null {
  if (!cachedAccessToken) return null;
  return { accessToken: cachedAccessToken, email: cachedDriveEmail };
}

export function clearCachedDriveToken(): void {
  cachedAccessToken = null;
  cachedDriveEmail = null;
  notifyDriveSessionListeners();
}

/**
 * Opens Google Sign-In popup requesting Google Drive access (read + app-created file upload)
 * and caches the access token strictly in memory.
 */
export async function connectGoogleDrive(): Promise<DriveSessionInfo> {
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
  const session = { accessToken: cachedAccessToken, email: cachedDriveEmail };
  notifyDriveSessionListeners();
  return session;
}

export async function switchGoogleDriveAccount(): Promise<DriveSessionInfo> {
  clearCachedDriveToken();
  return connectGoogleDrive();
}

export async function disconnectGoogleDrive(): Promise<void> {
  clearCachedDriveToken();
  const isolated = getApps().find((a) => a.name === 'forki-gdrive-oauth');
  if (isolated) {
    await signOut(getAuth(isolated)).catch(() => undefined);
  }
}

export class DriveAuthExpiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

async function driveFetch(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);

  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    clearCachedDriveToken();
    throw new DriveAuthExpiredError('Sesi Google Drive sudah berakhir. Silakan login kembali.');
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

/**
 * Finds folders matching an optional query name (case-insensitive substring match via Drive API v3).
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
    pageSize: '25',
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
 * Lists files from Google Drive filtered by category ('images' | 'database' | 'all'),
 * optional folder ID, and optional filename search.
 */
export async function listDriveFiles(
  accessToken: string,
  options: { folderId?: string | null; search?: string; category?: DriveFileCategory } = {}
): Promise<DriveFileItem[]> {
  const query = buildDriveFileQuery(options);
  const params = new URLSearchParams({
    q: query,
    fields: 'files(id,name,mimeType,size,modifiedTime,thumbnailLink)',
    pageSize: '60',
    orderBy: 'modifiedTime desc',
    includeItemsFromAllDrives: 'true',
    supportsAllDrives: 'true',
  });
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken
  );
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return data.files || [];
}

/**
 * Lists image files from Google Drive (optionally scoped to a specific folder ID and/or filename search).
 */
export async function listDriveImageFiles(
  accessToken: string,
  options: { folderId?: string | null; search?: string } = {}
): Promise<DriveFileItem[]> {
  return listDriveFiles(accessToken, { ...options, category: 'images' });
}

/**
 * Downloads a file from Google Drive directly into memory as a browser `File`.
 * Automatically exports Google Spreadsheets to `.xlsx` so the app parser can read them.
 */
export async function downloadDriveFileAsFile(
  accessToken: string,
  item: DriveFileItem,
  fallbackMime = 'application/octet-stream'
): Promise<File> {
  const isSheet = isGoogleSpreadsheetMime(item.mimeType);
  const targetUrl = isSheet
    ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(item.id)}/export?${new URLSearchParams({
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }).toString()}`
    : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(item.id)}?${new URLSearchParams({
        alt: 'media',
        supportsAllDrives: 'true',
      }).toString()}`;

  const res = await driveFetch(targetUrl, accessToken);
  const blob = await res.blob();
  const mime = isSheet
    ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    : blob.type || item.mimeType || fallbackMime;
  const finalName = resolveDownloadedDriveFilename(item.name, item.mimeType);
  return new File([blob], finalName, { type: mime });
}

export async function downloadDriveImageAsFile(
  accessToken: string,
  item: DriveFileItem
): Promise<File> {
  return downloadDriveFileAsFile(accessToken, item, 'image/jpeg');
}

/**
 * Finds or creates the dedicated app-managed `Forki.JE` folder inside the signed-in user's Drive.
 * Uses `appProperties` so `drive.file` scope always retains write permission for uploads into it.
 */
export async function ensureForkiDriveFolder(
  accessToken: string,
  folderName = FORKI_DRIVE_APP_FOLDER_NAME
): Promise<DriveFolderItem> {
  const params = new URLSearchParams({
    q: [
      `mimeType = 'application/vnd.google-apps.folder'`,
      `trashed = false`,
      `appProperties has { key='${FORKI_DRIVE_APP_PROP_KEY}' and value='${FORKI_DRIVE_APP_PROP_VALUE}' }`,
    ].join(' and '),
    fields: 'files(id,name)',
    pageSize: '5',
    orderBy: 'modifiedTime desc',
  });

  const searchRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken
  );
  const found = (await searchRes.json()) as { files?: DriveFolderItem[] };
  if (found.files && found.files.length > 0) {
    return found.files[0];
  }

  const createRes = await driveFetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        appProperties: {
          [FORKI_DRIVE_APP_PROP_KEY]: FORKI_DRIVE_APP_PROP_VALUE,
        },
      }),
    }
  );
  return (await createRes.json()) as DriveFolderItem;
}

/**
 * Uploads a Blob to the signed-in user's Google Drive (`Forki.JE` folder by default).
 */
export async function uploadFileToGoogleDrive(
  accessToken: string,
  options: {
    name: string;
    blob: Blob;
    mimeType: string;
    folderName?: string;
    skipFolder?: boolean;
  }
): Promise<UploadedDriveFile> {
  const targetFolderName = options.folderName || FORKI_DRIVE_APP_FOLDER_NAME;
  let folder: DriveFolderItem | null = null;
  if (!options.skipFolder) {
    folder = await ensureForkiDriveFolder(accessToken, targetFolderName);
  }

  const metadata: Record<string, unknown> = {
    name: options.name,
    mimeType: options.mimeType,
    appProperties: {
      [FORKI_DRIVE_APP_PROP_KEY]: FORKI_DRIVE_APP_PROP_VALUE,
    },
  };
  if (folder?.id) {
    metadata.parents = [folder.id];
  }

  const { body, contentType } = buildMultipartRelatedPayload({
    metadata,
    blob: options.blob,
    mimeType: options.mimeType,
  });

  const res = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,webViewLink',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body,
    }
  );
  const uploaded = (await res.json()) as {
    id: string;
    name: string;
    mimeType?: string;
    webViewLink?: string;
  };
  return {
    id: uploaded.id,
    name: uploaded.name,
    mimeType: uploaded.mimeType,
    webViewLink: uploaded.webViewLink,
    folderName: folder?.name || 'My Drive',
  };
}

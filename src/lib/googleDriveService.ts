import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
} from 'firebase/auth';
import bundledFirebaseConfig from '../../firebase-applet-config.json';

export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.readonly'] as const;

export type DriveFileMode = 'spreadsheet' | 'image';

export interface GoogleDriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  thumbnailLink?: string;
  iconLink?: string;
}

export interface GoogleDriveAccount {
  email: string;
  displayName: string;
}

export class GoogleDriveAuthError extends Error {
  constructor(message = 'Sesi Google Drive telah berakhir. Silakan hubungkan kembali akun Google Anda.') {
    super(message);
    this.name = 'GoogleDriveAuthError';
  }
}

const DRIVE_AUTH_APP_NAME = 'forki-google-drive-auth';

// Access token is strictly cached in memory (never localStorage or sessionStorage).
let cachedAccessToken: string | null = null;
let cachedAccount: GoogleDriveAccount | null = null;
let driveAuthInstance: Auth | null = null;
let authListenerAttached = false;

function getDriveAuth(): Auth {
  if (driveAuthInstance) return driveAuthInstance;

  // Reuse an existing Firebase app if present (e.g., Firebase mode); otherwise initialize an isolated
  // auth app so Google Drive OAuth works cleanly alongside Supabase Admin auth.
  const existingApps = getApps();
  const namedExisting = existingApps.find((a) => a.name === DRIVE_AUTH_APP_NAME);
  const app: FirebaseApp = namedExisting
    ? namedExisting
    : existingApps.find((a) => a.name === '[DEFAULT]') ||
      initializeApp(bundledFirebaseConfig, DRIVE_AUTH_APP_NAME);

  driveAuthInstance = getAuth(app);
  if (!authListenerAttached) {
    authListenerAttached = true;
    onAuthStateChanged(driveAuthInstance, (user) => {
      if (!user) {
        cachedAccessToken = null;
        cachedAccount = null;
      }
    });
  }
  return driveAuthInstance;
}

function buildDriveProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

export function getCachedDriveSession(): {
  token: string | null;
  account: GoogleDriveAccount | null;
} {
  return { token: cachedAccessToken, account: cachedAccount };
}

export async function connectGoogleDrive(): Promise<{
  token: string;
  account: GoogleDriveAccount;
}> {
  const auth = getDriveAuth();
  const provider = buildDriveProvider();
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Gagal mendapatkan izin akses Google Drive. Silakan coba lagi.');
  }

  cachedAccessToken = credential.accessToken;
  cachedAccount = {
    email: result.user.email || '',
    displayName: result.user.displayName || result.user.email || 'Akun Google',
  };
  return { token: cachedAccessToken, account: cachedAccount };
}

export async function disconnectGoogleDrive(): Promise<void> {
  cachedAccessToken = null;
  cachedAccount = null;
  try {
    if (driveAuthInstance) {
      await signOut(driveAuthInstance);
    }
  } catch {
    // ignore sign-out error
  }
}

export function clearCachedDriveToken(): void {
  cachedAccessToken = null;
}

const SPREADSHEET_MIME_TYPES = [
  'application/vnd.google-apps.spreadsheet',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'text/csv',
  'text/tab-separated-values',
  'text/plain',
] as const;

export function buildDriveSearchQuery(mode: DriveFileMode, searchQuery?: string): string {
  const baseParts = ['trashed = false'];
  if (mode === 'image') {
    baseParts.push("mimeType contains 'image/'");
  } else {
    const mimeClause = SPREADSHEET_MIME_TYPES.map((m) => `mimeType = '${m}'`).join(' or ');
    baseParts.push(`(${mimeClause})`);
  }

  const trimmed = (searchQuery || '').trim();
  if (trimmed) {
    const escaped = trimmed.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    baseParts.push(`name contains '${escaped}'`);
  }
  return baseParts.join(' and ');
}

export function formatDriveFileSize(rawSize?: string): string {
  const bytes = Number(rawSize);
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getDriveFileBadge(mimeType: string, name: string): string {
  const lowerMime = (mimeType || '').toLowerCase();
  const lowerName = (name || '').toLowerCase();
  if (lowerMime === 'application/vnd.google-apps.spreadsheet') return 'Google Sheets';
  if (lowerMime.includes('spreadsheetml') || lowerName.endsWith('.xlsx')) return 'Excel (.xlsx)';
  if (lowerMime.includes('ms-excel') || lowerName.endsWith('.xls')) return 'Excel (.xls)';
  if (lowerMime.includes('csv') || lowerName.endsWith('.csv')) return 'CSV';
  if (lowerMime.includes('tab-separated') || lowerName.endsWith('.tsv')) return 'TSV';
  if (lowerMime === 'image/png' || lowerName.endsWith('.png')) return 'PNG';
  if (lowerMime === 'image/jpeg' || lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) {
    return 'JPG';
  }
  if (lowerMime === 'image/webp' || lowerName.endsWith('.webp')) return 'WebP';
  if (lowerMime.startsWith('image/')) return 'Gambar';
  return 'File';
}

export function ensureExportFilename(name: string, mimeType: string): string {
  const clean = (name || 'file').trim();
  if (mimeType === 'application/vnd.google-apps.spreadsheet') {
    return /\.(xlsx|xls|csv)$/i.test(clean) ? clean.replace(/\.(xls|csv)$/i, '.xlsx') : `${clean}.xlsx`;
  }
  return clean;
}

export async function listGoogleDriveFiles(params: {
  token: string;
  mode: DriveFileMode;
  searchQuery?: string;
  pageToken?: string;
  pageSize?: number;
}): Promise<{ files: GoogleDriveFileItem[]; nextPageToken: string | null }> {
  const query = buildDriveSearchQuery(params.mode, params.searchQuery);
  const url = new URL('https://www.googleapis.com/drive/v3/files');
  url.searchParams.set('q', query);
  url.searchParams.set('orderBy', 'modifiedTime desc');
  url.searchParams.set('pageSize', String(params.pageSize ?? 25));
  url.searchParams.set(
    'fields',
    'nextPageToken,files(id,name,mimeType,modifiedTime,size,thumbnailLink,iconLink)'
  );
  url.searchParams.set('includeItemsFromAllDrives', 'true');
  url.searchParams.set('supportsAllDrives', 'true');
  if (params.pageToken) {
    url.searchParams.set('pageToken', params.pageToken);
  }

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${params.token}` },
  });

  if (res.status === 401) {
    clearCachedDriveToken();
    throw new GoogleDriveAuthError();
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      errText.includes('accessNotConfigured')
        ? 'Google Drive API belum aktif pada proyek Google Cloud. Silakan aktifkan terlebih dahulu.'
        : 'Gagal membaca daftar file dari Google Drive. Silakan coba lagi.'
    );
  }

  const data = (await res.json()) as {
    files?: GoogleDriveFileItem[];
    nextPageToken?: string;
  };
  return {
    files: Array.isArray(data.files) ? data.files : [],
    nextPageToken: data.nextPageToken || null,
  };
}

export async function downloadGoogleDriveFileAsFile(
  item: Pick<GoogleDriveFileItem, 'id' | 'name' | 'mimeType'>,
  token: string
): Promise<File> {
  const isGoogleSheet = item.mimeType === 'application/vnd.google-apps.spreadsheet';
  const targetMime = isGoogleSheet
    ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    : item.mimeType || 'application/octet-stream';

  const endpoint = isGoogleSheet
    ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(item.id)}/export?mimeType=${encodeURIComponent(targetMime)}`
    : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(item.id)}?alt=media`;

  const res = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (res.status === 401) {
    clearCachedDriveToken();
    throw new GoogleDriveAuthError();
  }
  if (!res.ok) {
    throw new Error(`Gagal mengunduh "${item.name}" dari Google Drive.`);
  }

  const blob = await res.blob();
  const filename = ensureExportFilename(item.name, item.mimeType);
  return new File([blob], filename, { type: blob.type || targetMime });
}

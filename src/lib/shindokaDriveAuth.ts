import {
  clearCachedDriveToken,
  connectGoogleDrive as connectFirebaseGoogleDrive,
  getCachedDriveSession,
  subscribeGoogleDriveSession,
} from './googleDriveService';
import { buildMultipartRelatedPayload } from './googleDriveUtils';
import { extractGoogleDriveFileId } from './shindokaNormalizer';

export const SHINDOKA_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export interface ShindokaDriveSession {
  accessToken: string;
  email: string | null;
  provider: 'gis' | 'firebase';
}

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleOAuthTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: GoogleTokenResponse) => void;
            error_callback?: (err: { type?: string; message?: string }) => void;
          }) => GoogleOAuthTokenClient;
        };
      };
    };
  }
}

let gisScriptPromise: Promise<void> | null = null;
let memoryGisSession: ShindokaDriveSession | null = null;

function getGoogleClientId(): string {
  const raw = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  return typeof raw === 'string' ? raw.trim() : '';
}

export function isGisConfigured(): boolean {
  return Boolean(getGoogleClientId());
}

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Identity Services hanya tersedia di browser.'));
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (!gisScriptPromise) {
    gisScriptPromise = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(
        'script[src="https://accounts.google.com/gsi/client"]'
      );
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener(
          'error',
          () => reject(new Error('Gagal memuat skrip Google Identity Services.')),
          { once: true }
        );
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Gagal memuat Google Identity Services (gsi/client).'));
      document.head.appendChild(script);
    });
  }
  return gisScriptPromise;
}

export function getActiveDriveSession(): ShindokaDriveSession | null {
  if (memoryGisSession?.accessToken) {
    return memoryGisSession;
  }
  const fbSession = getCachedDriveSession();
  if (fbSession?.accessToken) {
    return {
      accessToken: fbSession.accessToken,
      email: fbSession.email,
      provider: 'firebase',
    };
  }
  return null;
}

export function subscribeShindokaDriveSession(
  listener: (session: ShindokaDriveSession | null) => void
): () => void {
  return subscribeGoogleDriveSession((fb) => {
    if (memoryGisSession?.accessToken) {
      listener(memoryGisSession);
      return;
    }
    listener(
      fb?.accessToken
        ? { accessToken: fb.accessToken, email: fb.email, provider: 'firebase' }
        : null
    );
  });
}

async function fetchGoogleUserEmail(accessToken: string): Promise<string | null> {
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { email?: string };
    return data.email || null;
  } catch {
    return null;
  }
}

/**
 * Menghubungkan akun Google Drive:
 * - Memakai Google Identity Services OAuth jika VITE_GOOGLE_CLIENT_ID terkonfigurasi.
 * - Fallback otomatis ke OAuth Google Drive terintegrasi jika VITE_GOOGLE_CLIENT_ID belum diisi.
 */
export async function connectShindokaGoogleDrive(): Promise<ShindokaDriveSession> {
  const clientId = getGoogleClientId();

  if (clientId) {
    await loadGoogleIdentityScript();
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) {
      throw new Error('Google Identity Services belum siap di browser.');
    }

    const accessToken = await new Promise<string>((resolve, reject) => {
      const tokenClient = oauth2.initTokenClient({
        client_id: clientId,
        scope: SHINDOKA_DRIVE_SCOPE,
        callback: (res) => {
          if (res.error || !res.access_token) {
            reject(
              new Error(res.error_description || res.error || 'Izin Google Drive dibatalkan.')
            );
            return;
          }
          resolve(res.access_token);
        },
        error_callback: (err) => {
          reject(new Error(err.message || 'Popup login Google Drive ditutup.'));
        },
      });
      tokenClient.requestAccessToken({ prompt: 'select_account' });
    });

    const email = await fetchGoogleUserEmail(accessToken);
    memoryGisSession = { accessToken, email, provider: 'gis' };
    return memoryGisSession;
  }

  // Fallback seamlessly to integrated Google OAuth provider
  const fb = await connectFirebaseGoogleDrive();
  return {
    accessToken: fb.accessToken,
    email: fb.email,
    provider: 'firebase',
  };
}

export function disconnectShindokaGoogleDrive(): void {
  memoryGisSession = null;
  clearCachedDriveToken();
}

export function resolveFolderIdFromInput(folderInput: string): string | null {
  return extractGoogleDriveFileId(folderInput);
}

export class DriveAuthExpiredError extends Error {
  readonly code = 'DRIVE_AUTH_EXPIRED';
  constructor(message = 'Token Google Drive kedaluwarsa. Silakan hubungkan ulang Google Drive.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

export function isDriveAuthExpiredError(err: unknown): boolean {
  return (
    err instanceof DriveAuthExpiredError ||
    (typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code?: unknown }).code === 'DRIVE_AUTH_EXPIRED')
  );
}

function isTransientDriveStatus(status: number, errText: string): boolean {
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  if (status === 403 && /rateLimitExceeded|userRateLimitExceeded|backendError/i.test(errText)) {
    return true;
  }
  return false;
}

async function fetchWithDriveRetry(
  url: string,
  initFactory: () => RequestInit,
  maxRetries = 2
): Promise<Response> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, initFactory());
      if (res.status === 401) {
        disconnectShindokaGoogleDrive();
        throw new DriveAuthExpiredError();
      }
      if (res.ok || attempt === maxRetries) {
        return res;
      }
      const peekText = await res.clone().text().catch(() => '');
      if (!isTransientDriveStatus(res.status, peekText)) {
        return res;
      }
    } catch (err) {
      if (isDriveAuthExpiredError(err) || attempt === maxRetries) {
        throw err;
      }
      lastError = err;
    }
    const backoffMs = 550 * Math.pow(2, attempt);
    await new Promise((resolve) => window.setTimeout(resolve, backoffMs));
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Gagal menghubungi Google Drive. Periksa koneksi internet Anda.');
}

/**
 * Mengunggah satu PDF ke Google Drive folder tujuan, lalu mengatur izin pembacaan publik ("anyone: reader").
 */
export async function uploadPdfToDriveAndSharePublic(params: {
  accessToken: string;
  filename: string;
  pdfBlob: Blob;
  folderId?: string | null;
}): Promise<{ fileId: string; name: string; webViewLink: string }> {
  const { accessToken, filename, pdfBlob, folderId } = params;

  const metadata: Record<string, unknown> = {
    name: filename,
    mimeType: 'application/pdf',
  };
  if (folderId) {
    metadata.parents = [folderId];
  }

  const uploadRes = await fetchWithDriveRetry(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true',
    () => {
      const { body, contentType } = buildMultipartRelatedPayload({
        metadata,
        blob: pdfBlob,
        mimeType: 'application/pdf',
      });
      return {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': contentType,
        },
        body,
      };
    }
  );

  if (!uploadRes.ok) {
    let errText = `Upload Drive gagal (${uploadRes.status}).`;
    try {
      const payload = (await uploadRes.json()) as { error?: { message?: string } };
      if (payload.error?.message) errText = payload.error.message;
    } catch {
      // ignore
    }
    throw new Error(errText);
  }

  const uploaded = (await uploadRes.json()) as {
    id: string;
    name: string;
    webViewLink?: string;
  };

  // Set izin publik: siapa saja yang memiliki tautan dapat melihat/mengunduh PDF ijazah
  const permRes = await fetchWithDriveRetry(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(uploaded.id)}/permissions?supportsAllDrives=true`,
    () => ({
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
      }),
    })
  );

  if (!permRes.ok) {
    let permMsg = `File terunggah, namun gagal mengatur izin publik (${permRes.status}).`;
    try {
      const pErr = (await permRes.json()) as { error?: { message?: string } };
      if (pErr.error?.message) permMsg = pErr.error.message;
    } catch {
      // ignore
    }
    throw new Error(permMsg);
  }

  const webViewLink =
    uploaded.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(uploaded.id)}/view`;

  return {
    fileId: uploaded.id,
    name: uploaded.name || filename,
    webViewLink,
  };
}

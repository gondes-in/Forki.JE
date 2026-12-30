const TEMP_ADMIN_RECORD_KEY = 'shindoka_temp_admin_record_v1';

export interface TempAdminUser {
  username: string;
  isTemporary: true;
}

interface StoredTempAdminRecord {
  usernameLower: string;
  displayUsername: string;
  saltHex: string;
  hashHex: string;
}

// Sesi login sementara hanya disimpan di memori JS (tidak pernah di localStorage/sessionStorage).
let activeTempAdmin: TempAdminUser | null = null;
const listeners = new Set<(user: TempAdminUser | null) => void>();

function notifyTempListeners(): void {
  for (const fn of listeners) {
    fn(activeTempAdmin);
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.trim();
  const len = Math.floor(clean.length / 2);
  const buffer = new ArrayBuffer(len);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < len; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function derivePasswordHashHex(
  password: string,
  saltBytes: Uint8Array<ArrayBuffer>
): Promise<string> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    throw new Error('Web Crypto API tidak tersedia di browser ini.');
  }
  const encoder = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(derivedBits));
}

function readStoredRecord(): StoredTempAdminRecord | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(TEMP_ADMIN_RECORD_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTempAdminRecord>;
    if (
      parsed &&
      typeof parsed.usernameLower === 'string' &&
      typeof parsed.displayUsername === 'string' &&
      typeof parsed.saltHex === 'string' &&
      typeof parsed.hashHex === 'string'
    ) {
      return {
        usernameLower: parsed.usernameLower,
        displayUsername: parsed.displayUsername,
        saltHex: parsed.saltHex,
        hashHex: parsed.hashHex,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function hasClaimedTempAdminAccount(): boolean {
  return readStoredRecord() !== null;
}

export function getClaimedTempAdminUsername(): string | null {
  return readStoredRecord()?.displayUsername || null;
}

export function getActiveTempAdmin(): TempAdminUser | null {
  return activeTempAdmin;
}

export function subscribeTempAdmin(
  listener: (user: TempAdminUser | null) => void
): () => void {
  listeners.add(listener);
  listener(activeTempAdmin);
  return () => {
    listeners.delete(listener);
  };
}

export async function claimAndSignInTempAdmin(
  rawUsername: string,
  password: string
): Promise<TempAdminUser> {
  const cleanUsername = rawUsername.trim();
  if (cleanUsername.length < 3) {
    throw new Error('Username sementara minimal 3 karakter.');
  }
  if (password.length < 4) {
    throw new Error('Password sementara minimal 4 karakter.');
  }
  if (typeof window === 'undefined' || !window.crypto?.getRandomValues) {
    throw new Error('Browser tidak mendukung pembuatan kredensial aman.');
  }

  const saltBuffer = new ArrayBuffer(16);
  const saltBytes = new Uint8Array(saltBuffer);
  window.crypto.getRandomValues(saltBytes);

  const hashHex = await derivePasswordHashHex(password, saltBytes);
  const record: StoredTempAdminRecord = {
    usernameLower: cleanUsername.toLowerCase(),
    displayUsername: cleanUsername,
    saltHex: bytesToHex(saltBytes),
    hashHex,
  };

  window.localStorage.setItem(TEMP_ADMIN_RECORD_KEY, JSON.stringify(record));
  activeTempAdmin = { username: cleanUsername, isTemporary: true };
  notifyTempListeners();
  return activeTempAdmin;
}

export async function signInTempAdmin(
  rawUsername: string,
  password: string
): Promise<TempAdminUser> {
  const record = readStoredRecord();
  if (!record) {
    throw new Error('Belum ada akun sementara yang dibuat. Silakan buat terlebih dahulu.');
  }
  const cleanLower = rawUsername.trim().toLowerCase();
  if (!cleanLower || !password) {
    throw new Error('Masukkan username dan password sementara.');
  }

  const saltBytes = hexToBytes(record.saltHex);
  const candidateHashHex = await derivePasswordHashHex(password, saltBytes);

  if (
    cleanLower !== record.usernameLower ||
    !constantTimeEqualHex(candidateHashHex, record.hashHex)
  ) {
    throw new Error('Username atau password akun sementara salah.');
  }

  activeTempAdmin = { username: record.displayUsername, isTemporary: true };
  notifyTempListeners();
  return activeTempAdmin;
}

export function signOutTempAdmin(): void {
  activeTempAdmin = null;
  notifyTempListeners();
}

export function resetTempAdminAccount(): void {
  activeTempAdmin = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(TEMP_ADMIN_RECORD_KEY);
    }
  } catch {
    // ignore
  }
  notifyTempListeners();
}

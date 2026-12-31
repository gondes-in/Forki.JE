import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';
import type {
  ShindokaLayoutConfig,
  ShindokaParticipant,
  ShindokaSupabaseRow,
} from '../types/shindoka';
import {
  formatTingkatSabuk,
  normalizeCellText,
  normalizeQrKey,
} from './shindokaNormalizer';
import {
  EVENT_FOLDER_EXTRA_KEY,
  getParticipantEventFolder,
  normalizeEventFolderName,
} from './shindokaEventFolders';
import {
  buildSupabaseRpcHeaders,
  callSupabaseRpc,
  getSupabaseSessionToken,
  isSupabaseConfigured,
  resolveSupabaseAdminToken,
  setExternalAuthTokenProvider,
  supabaseAdminLogin,
  type SupabaseAdminSessionUser,
} from './supabaseClient';

let cachedClient: SupabaseClient | null = null;
let cachedEnvConfig: { url: string; anonKey: string } | null = null;
let configPromise: Promise<{ url: string; anonKey: string } | null> | null = null;

function cleanEnvValue(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/^['"]+|['"]+$/g, '').trim();
}

export async function resolveSupabaseEnvConfig(): Promise<{ url: string; anonKey: string } | null> {
  if (cachedEnvConfig) return cachedEnvConfig;

  const viteUrl = cleanEnvValue(import.meta.env.VITE_SUPABASE_URL);
  const viteAnonKey = cleanEnvValue(import.meta.env.VITE_SUPABASE_ANON_KEY);

  if (viteUrl && viteAnonKey) {
    cachedEnvConfig = {
      url: viteUrl.replace(/\/+$/, ''),
      anonKey: viteAnonKey,
    };
    return cachedEnvConfig;
  }

  if (!configPromise) {
    configPromise = fetch('/config.json', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return null;
        const json = (await res.json()) as {
          supabaseUrl?: string;
          supabaseAnonKey?: string;
        };
        const url = cleanEnvValue(json.supabaseUrl).replace(/\/+$/, '');
        const anonKey = cleanEnvValue(json.supabaseAnonKey);
        if (url && anonKey) {
          cachedEnvConfig = { url, anonKey };
          return cachedEnvConfig;
        }
        return null;
      })
      .catch(() => null);
  }

  return configPromise;
}

export async function getShindokaSupabaseClient(): Promise<SupabaseClient | null> {
  if (cachedClient) return cachedClient;
  const cfg = await resolveSupabaseEnvConfig();
  if (!cfg) return null;
  cachedClient = createClient(cfg.url, cfg.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
  return cachedClient;
}

export function participantToSupabaseRow(p: ShindokaParticipant): ShindokaSupabaseRow {
  const qrKey = normalizeQrKey(p.qrKey || p.nomorIjazah || `${p.no}-${p.nama}`);
  const nextExtra: Record<string, string> = { ...(p.extraColumns || {}) };
  if (p.eventFolder !== undefined) {
    nextExtra[EVENT_FOLDER_EXTRA_KEY] = normalizeEventFolderName(p.eventFolder);
  } else if (Object.prototype.hasOwnProperty.call(nextExtra, EVENT_FOLDER_EXTRA_KEY)) {
    nextExtra[EVENT_FOLDER_EXTRA_KEY] = normalizeEventFolderName(
      nextExtra[EVENT_FOLDER_EXTRA_KEY]
    );
  } else {
    const autoFolder = getParticipantEventFolder(p);
    if (autoFolder) {
      nextExtra[EVENT_FOLDER_EXTRA_KEY] = autoFolder;
    }
  }
  return {
    qr_key: qrKey,
    no: normalizeCellText(p.no),
    nomor_ijazah: normalizeCellText(p.nomorIjazah),
    nama: normalizeCellText(p.nama),
    ttl: normalizeCellText(p.ttl),
    alamat: normalizeCellText(p.alamat),
    tanggal_ujian: normalizeCellText(p.tanggalUjian),
    pengcab: normalizeCellText(p.pengcab),
    sabuk: normalizeCellText(p.sabuk),
    kyu: normalizeCellText(p.kyu),
    tingkat_sabuk: normalizeCellText(p.tingkatSabuk) || formatTingkatSabuk(p.sabuk, p.kyu),
    dikeluarkan: normalizeCellText(p.dikeluarkan),
    pada_tanggal: normalizeCellText(p.padaTanggal),
    foto_drive_url: normalizeCellText(p.fotoDriveUrl),
    pdf_drive_url: normalizeCellText(p.pdfDriveUrl),
    extra_columns: nextExtra,
  };
}

export function supabaseRowToParticipant(row: ShindokaSupabaseRow): ShindokaParticipant {
  const qrKey = normalizeQrKey(row.qr_key || row.nomor_ijazah);
  const extra =
    row.extra_columns && typeof row.extra_columns === 'object' ? row.extra_columns : {};
  const eventFolder = normalizeEventFolderName(extra[EVENT_FOLDER_EXTRA_KEY]);
  return {
    id: `shindoka_${qrKey}`,
    no: normalizeCellText(row.no),
    nomorIjazah: normalizeCellText(row.nomor_ijazah),
    qrKey,
    nama: normalizeCellText(row.nama),
    ttl: normalizeCellText(row.ttl),
    alamat: normalizeCellText(row.alamat),
    tanggalUjian: normalizeCellText(row.tanggal_ujian),
    pengcab: normalizeCellText(row.pengcab),
    sabuk: normalizeCellText(row.sabuk),
    kyu: normalizeCellText(row.kyu),
    tingkatSabuk:
      normalizeCellText(row.tingkat_sabuk) || formatTingkatSabuk(row.sabuk, row.kyu),
    dikeluarkan: normalizeCellText(row.dikeluarkan),
    padaTanggal: normalizeCellText(row.pada_tanggal),
    fotoDriveUrl: normalizeCellText(row.foto_drive_url),
    pdfDriveUrl: normalizeCellText(row.pdf_drive_url),
    extraColumns: extra,
    eventFolder: eventFolder || undefined,
    selected: false,
  };
}

export async function getSupabaseAdminSession(): Promise<{
  session: Session | null;
  user: User | null;
}> {
  const client = await getShindokaSupabaseClient();
  if (!client) return { session: null, user: null };
  const { data } = await client.auth.getSession();
  return { session: data.session ?? null, user: data.session?.user ?? null };
}

export async function getSupabaseAccessToken(): Promise<string | null> {
  const { session } = await getSupabaseAdminSession();
  return session?.access_token ?? null;
}

setExternalAuthTokenProvider(getSupabaseAccessToken);

export interface SupabaseSchemaStatus {
  configured: boolean;
  ijazahReady: boolean;
  ijazahPermissionDenied: boolean;
  settingsReady: boolean;
  ready: boolean;
}

export async function checkSupabaseDatabaseReady(): Promise<SupabaseSchemaStatus> {
  const cfg = await resolveSupabaseEnvConfig();
  if (!cfg) {
    return {
      configured: false,
      ijazahReady: false,
      ijazahPermissionDenied: false,
      settingsReady: false,
      ready: false,
    };
  }
  const baseHeaders: Record<string, string> = {
    apikey: cfg.anonKey,
    'Content-Type': 'application/json',
  };
  if (cfg.anonKey.startsWith('eyJ') && cfg.anonKey.split('.').length === 3) {
    baseHeaders.Authorization = `Bearer ${cfg.anonKey}`;
  }

  const [rpcIjazahRes, settingsRes] = await Promise.all([
    fetch(`${cfg.url}/rest/v1/rpc/forki_lookup_ijazah_by_code`, {
      method: 'POST',
      headers: baseHeaders,
      body: JSON.stringify({ p_code: '__SHINDOKA_READY_CHECK__' }),
    }).catch(() => null),
    fetch(`${cfg.url}/rest/v1/rpc/forki_get_certificate_settings`, {
      method: 'POST',
      headers: baseHeaders,
      body: '{}',
    }).catch(() => null),
  ]);

  let ijazahReady = Boolean(rpcIjazahRes && rpcIjazahRes.ok);
  let ijazahPermissionDenied = false;

  if (!ijazahReady && (!rpcIjazahRes || rpcIjazahRes.status === 404)) {
    const legacyIjazahRes = await fetch(`${cfg.url}/rest/v1/ijazah?select=qr_key&limit=1`, {
      method: 'GET',
      headers: baseHeaders,
    }).catch(() => null);
    ijazahReady = Boolean(legacyIjazahRes && legacyIjazahRes.ok);
    ijazahPermissionDenied = Boolean(
      legacyIjazahRes && (legacyIjazahRes.status === 401 || legacyIjazahRes.status === 403)
    );
  }

  const settingsReady = Boolean(settingsRes && settingsRes.ok);
  return {
    configured: true,
    ijazahReady,
    ijazahPermissionDenied,
    settingsReady,
    ready: ijazahReady && settingsReady,
  };
}

export async function subscribeSupabaseAuth(
  onChange: (user: User | null) => void
): Promise<() => void> {
  const client = await getShindokaSupabaseClient();
  if (!client) {
    onChange(null);
    return () => undefined;
  }
  const { data } = await client.auth.getSession();
  onChange(data.session?.user ?? null);

  const {
    data: { subscription },
  } = client.auth.onAuthStateChange((_event, session) => {
    onChange(session?.user ?? null);
  });

  return () => {
    subscription.unsubscribe();
  };
}

export async function signInSupabaseAdmin(email: string, password: string): Promise<User> {
  const client = await getShindokaSupabaseClient();
  if (!client) {
    throw new Error(
      'Koneksi Supabase belum dikonfigurasi (VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY).'
    );
  }
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error || !data.user) {
    throw new Error(error?.message || 'Gagal masuk ke Supabase Auth.');
  }
  return data.user;
}

export async function signOutSupabaseAdmin(): Promise<void> {
  const client = await getShindokaSupabaseClient();
  if (!client) return;
  await client.auth.signOut();
}

/**
 * Login tunggal otomatis ala FORKI:
 * 1. Mencoba login langsung ke tabel public.forki_admins via RPC forki_admin_login
 *    (langsung jalan cukup dengan config.json + skrip SQL, tanpa perlu setup Supabase Auth).
 * 2. Jika input berupa email dan belum terdaftar di forki_admins, otomatis mencoba Supabase Auth.
 */
export async function signInUnifiedAdmin(
  usernameOrEmail: string,
  password: string
): Promise<{ mode: 'rpc'; admin: SupabaseAdminSessionUser } | { mode: 'auth'; user: User }> {
  const cleanId = usernameOrEmail.trim();
  if (!cleanId || !password) {
    throw new Error('Username/Email dan Password wajib diisi.');
  }

  let rpcError: unknown = null;
  if (isSupabaseConfigured()) {
    try {
      const admin = await supabaseAdminLogin(cleanId, password);
      return { mode: 'rpc', admin };
    } catch (err) {
      rpcError = err;
    }
  }

  if (cleanId.includes('@')) {
    try {
      const user = await signInSupabaseAdmin(cleanId, password);
      return { mode: 'auth', user };
    } catch (authErr) {
      const rpcMsg = rpcError instanceof Error ? rpcError.message : '';
      const authMsg = authErr instanceof Error ? authErr.message : '';
      if (rpcMsg.toLowerCase().includes('could not find the function') || rpcMsg.toLowerCase().includes('pgrst202')) {
        throw new Error(
          'Tabel & fungsi database Supabase belum dibuat. Jalankan SKRIP_DATABASE_SUPABASE_SHINDOKA.txt di Supabase SQL Editor terlebih dahulu.'
        );
      }
      throw new Error(authMsg || rpcMsg || 'Username/Email atau password salah.');
    }
  }

  const rpcMsg = rpcError instanceof Error ? rpcError.message : '';
  if (rpcMsg.toLowerCase().includes('could not find the function') || rpcMsg.toLowerCase().includes('pgrst202')) {
    throw new Error(
      'Tabel & fungsi database Supabase belum dibuat. Jalankan SKRIP_DATABASE_SUPABASE_SHINDOKA.txt di Supabase SQL Editor terlebih dahulu.'
    );
  }
  throw new Error(rpcMsg || 'Username atau password Admin salah.');
}

function forkiCertRowToShindokaParticipant(
  row: Record<string, unknown>
): ShindokaParticipant {
  const certificateNumber = normalizeCellText(row.certificateNumber);
  const barcode = normalizeCellText(row.barcode);
  const barcodeKey = normalizeCellText(row.barcodeKey);
  const nomorIjazah = certificateNumber || barcode || barcodeKey;
  const qrKey = normalizeQrKey(nomorIjazah || barcodeKey);
  const sabuk = normalizeCellText(row.category);
  const kyu = normalizeCellText(row.award);

  return {
    id: `forki_${qrKey || barcodeKey}`,
    no: '',
    nomorIjazah,
    qrKey,
    nama: normalizeCellText(row.name),
    ttl: normalizeCellText(row.ttl),
    alamat: '',
    tanggalUjian: normalizeCellText(row.eventName),
    pengcab: normalizeCellText(row.institution),
    sabuk,
    kyu,
    tingkatSabuk: formatTingkatSabuk(sabuk, kyu),
    dikeluarkan: normalizeCellText(row.organizer),
    padaTanggal: '',
    fotoDriveUrl: '',
    pdfDriveUrl: '',
    extraColumns: {},
    selected: false,
  };
}

function isMissingRpcError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
  return (
    msg.includes('could not find the function') ||
    msg.includes('pgrst202') ||
    msg.includes('http 404') ||
    msg.includes('gagal (404)')
  );
}

async function callPublicSupabaseRpc<T>(
  functionName: string,
  params: Record<string, unknown>
): Promise<T> {
  if (isSupabaseConfigured()) {
    return callSupabaseRpc<T>(functionName, params);
  }
  const cfg = await resolveSupabaseEnvConfig();
  if (!cfg) {
    throw new Error(
      'Konfigurasi Supabase belum tersedia. Periksa VITE_SUPABASE_URL atau public/config.json.'
    );
  }
  const res = await fetch(`${cfg.url}/rest/v1/rpc/${encodeURIComponent(functionName)}`, {
    method: 'POST',
    headers: buildSupabaseRpcHeaders(cfg.anonKey),
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `RPC ${functionName} gagal (HTTP ${res.status}).`);
  }
  const text = await res.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

async function compressDataUrlForCloud(dataUrl: string, maxChars = 850_000): Promise<string> {
  if (dataUrl.length <= maxChars) return dataUrl;
  if (typeof document === 'undefined') {
    throw new Error('Kompresi template hanya tersedia di browser.');
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Gagal memproses gambar template untuk sinkronisasi cloud.'));
    el.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  const srcW = Math.max(1, img.naturalWidth || img.width);
  const srcH = Math.max(1, img.naturalHeight || img.height);

  for (const maxWidth of [1800, 1414, 1131, 900]) {
    const ratio = Math.min(1, maxWidth / srcW);
    const w = Math.max(400, Math.round(srcW * ratio));
    const h = Math.max(400, Math.round(srcH * ratio));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);

    for (const q of [0.88, 0.78, 0.68, 0.56]) {
      const encoded = canvas.toDataURL('image/jpeg', q);
      if (encoded.length <= maxChars) {
        return encoded;
      }
    }
  }

  throw new Error('Ukuran template terlalu besar untuk batas cloud Supabase (maks ~900 KB).');
}

export async function loadIjazahLayoutFromCloud(): Promise<{
  layout?: Partial<ShindokaLayoutConfig>;
  verifyBaseUrl?: string;
} | null> {
  const hasEnvConfig = Boolean(await resolveSupabaseEnvConfig()) || isSupabaseConfigured();
  if (!hasEnvConfig) return null;

  try {
    const result = await callPublicSupabaseRpc<{
      layout?: Partial<ShindokaLayoutConfig>;
      verifyBaseUrl?: string;
    } | null>('forki_get_ijazah_layout', {});
    if (!result || typeof result !== 'object') return null;
    return result;
  } catch {
    return null;
  }
}

export async function saveIjazahLayoutToCloud(
  layout: ShindokaLayoutConfig,
  verifyBaseUrl: string
): Promise<{ saved: boolean; needsSqlUpdate?: boolean }> {
  const hasEnvConfig = Boolean(await resolveSupabaseEnvConfig()) || isSupabaseConfigured();
  if (!hasEnvConfig) return { saved: false };

  let token = '';
  try {
    token = await resolveSupabaseAdminToken();
  } catch {
    return { saved: false };
  }

  try {
    await callPublicSupabaseRpc('forki_save_ijazah_layout', {
      p_token: token,
      p_payload: {
        layout,
        verifyBaseUrl: verifyBaseUrl.trim(),
      },
    });
    return { saved: true };
  } catch (err) {
    if (isMissingRpcError(err)) {
      return { saved: false, needsSqlUpdate: true };
    }
    throw err instanceof Error ? err : new Error('Gagal menyimpan tata letak ijazah ke Supabase.');
  }
}

export async function loadIjazahTemplateFromCloud(): Promise<string | null> {
  const hasEnvConfig = Boolean(await resolveSupabaseEnvConfig()) || isSupabaseConfigured();
  if (!hasEnvConfig) return null;

  try {
    const dataUrl = await callPublicSupabaseRpc<string | null>('forki_get_template_asset', {
      p_asset_id: 'ijazahTemplateBg',
    });
    return typeof dataUrl === 'string' && dataUrl.startsWith('data:image/') ? dataUrl : null;
  } catch {
    return null;
  }
}

export async function saveIjazahTemplateToCloud(dataUrl: string | null): Promise<boolean> {
  const hasEnvConfig = Boolean(await resolveSupabaseEnvConfig()) || isSupabaseConfigured();
  if (!hasEnvConfig) return false;

  let token = '';
  try {
    token = await resolveSupabaseAdminToken();
  } catch {
    return false;
  }

  if (!dataUrl) {
    await callPublicSupabaseRpc('forki_delete_template_asset', {
      p_token: token,
      p_asset_id: 'ijazahTemplateBg',
    });
    return true;
  }

  const compactUrl = await compressDataUrlForCloud(dataUrl, 850_000);
  await callPublicSupabaseRpc('forki_save_template_asset', {
    p_token: token,
    p_asset_id: 'ijazahTemplateBg',
    p_data_url: compactUrl,
  });
  return true;
}

/**
 * Mode Verifikasi Publik (?no=KODE):
 * Mencoba RPC terproteksi forki_lookup_ijazah_by_code terlebih dahulu,
 * otomatis fallback ke query public.ijazah (untuk DB lama) dan
 * ke RPC forki_lookup_certificate_by_code (tabel public.forki_certificates).
 */
export async function fetchIjazahByQrKey(rawNoParam: string): Promise<ShindokaParticipant | null> {
  const cleanRaw = normalizeCellText(rawNoParam);
  const normalizedKey = normalizeQrKey(rawNoParam);
  if (!cleanRaw && !normalizedKey) return null;

  const client = await getShindokaSupabaseClient();
  const hasEnvConfig = Boolean(await resolveSupabaseEnvConfig()) || isSupabaseConfigured();
  let ijazahError: Error | null = null;
  let rpcError: Error | null = null;
  let handledByIjazahRpc = false;

  if (hasEnvConfig) {
    try {
      const row = await callPublicSupabaseRpc<ShindokaSupabaseRow | null>(
        'forki_lookup_ijazah_by_code',
        { p_code: cleanRaw || normalizedKey }
      );
      handledByIjazahRpc = true;
      if (row) {
        return supabaseRowToParticipant(row);
      }
    } catch (err) {
      if (!isMissingRpcError(err)) {
        ijazahError =
          err instanceof Error ? err : new Error('Gagal memeriksa database ijazah.');
      }
    }
  }

  if (!handledByIjazahRpc && client) {
    try {
      const { data, error } = await client
        .from('ijazah')
        .select('*')
        .eq('qr_key', normalizedKey)
        .maybeSingle();

      if (error) {
        ijazahError = new Error(`Gagal memeriksa database ijazah: ${error.message}`);
      } else if (data) {
        return supabaseRowToParticipant(data as ShindokaSupabaseRow);
      } else if (cleanRaw && cleanRaw !== normalizedKey) {
        const { data: fallbackData, error: fallbackError } = await client
          .from('ijazah')
          .select('*')
          .eq('nomor_ijazah', cleanRaw)
          .maybeSingle();
        if (!fallbackError && fallbackData) {
          return supabaseRowToParticipant(fallbackData as ShindokaSupabaseRow);
        }
      }
    } catch (err) {
      ijazahError =
        err instanceof Error ? err : new Error('Gagal memeriksa tabel ijazah.');
    }
  } else if (!handledByIjazahRpc && !hasEnvConfig) {
    ijazahError = new Error(
      'Konfigurasi Supabase belum tersedia untuk verifikasi online. Periksa VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY.'
    );
  }

  if (hasEnvConfig) {
    try {
      const rpcRow = await callPublicSupabaseRpc<Record<string, unknown> | null>(
        'forki_lookup_certificate_by_code',
        { p_code: cleanRaw || normalizedKey }
      );
      if (rpcRow) {
        return forkiCertRowToShindokaParticipant(rpcRow);
      }

      if (normalizedKey && normalizedKey !== cleanRaw) {
        const rpcFallback = await callPublicSupabaseRpc<Record<string, unknown> | null>(
          'forki_lookup_certificate_by_code',
          { p_code: normalizedKey }
        );
        if (rpcFallback) {
          return forkiCertRowToShindokaParticipant(rpcFallback);
        }
      }
    } catch (err) {
      rpcError =
        err instanceof Error ? err : new Error('Gagal memeriksa database sertifikat.');
    }
  }

  if (ijazahError && (!hasEnvConfig || rpcError)) {
    throw rpcError || ijazahError;
  }

  return null;
}

export interface SearchIjazahOptions {
  pengcab?: string;
  wilayah?: string;
}

/**
 * Pencarian publik berdasarkan nama lengkap (serta filter opsional Perguruan/Pengcab & Kecamatan/Kabupaten)
 * pada Laman Umum. Menggabungkan hasil dari public.ijazah dan public.forki_certificates.
 */
export async function searchIjazahByName(
  rawName: string,
  options?: SearchIjazahOptions
): Promise<ShindokaParticipant[]> {
  const clean = normalizeCellText(rawName);
  if (clean.length < 3) return [];

  const cleanPengcab = normalizeCellText(options?.pengcab);
  const cleanWilayah = normalizeCellText(options?.wilayah);

  const client = await getShindokaSupabaseClient();
  const hasEnvConfig = Boolean(await resolveSupabaseEnvConfig()) || isSupabaseConfigured();
  let ijazahError: Error | null = null;
  let rpcError: Error | null = null;
  let handledByIjazahRpc = false;
  const mergedMap = new Map<string, ShindokaParticipant>();

  const addRecord = (item: ShindokaParticipant) => {
    const key = normalizeQrKey(
      item.qrKey || item.nomorIjazah || `${item.nama}-${item.pengcab}`
    );
    if (!key) return;
    if (!mergedMap.has(key)) {
      mergedMap.set(key, item);
    }
  };

  if (hasEnvConfig) {
    try {
      const ijazahRows = await callPublicSupabaseRpc<ShindokaSupabaseRow[]>(
        'forki_lookup_ijazah_by_name',
        {
          p_name: clean,
          p_pengcab: cleanPengcab,
        }
      );
      handledByIjazahRpc = true;
      for (const row of ijazahRows || []) {
        addRecord(supabaseRowToParticipant(row));
      }
    } catch (err) {
      if (!isMissingRpcError(err)) {
        ijazahError =
          err instanceof Error ? err : new Error('Gagal mencari data di database ijazah.');
      }
    }
  }

  if (!handledByIjazahRpc && client) {
    try {
      let query = client
        .from('ijazah')
        .select('*')
        .ilike('nama', `%${clean}%`);
      if (cleanPengcab) {
        query = query.ilike('pengcab', `%${cleanPengcab}%`);
      }
      const { data, error } = await query
        .order('updated_at', { ascending: false })
        .limit(25);

      if (error) {
        ijazahError = new Error(`Gagal mencari data ijazah: ${error.message}`);
      } else {
        for (const row of (data || []) as ShindokaSupabaseRow[]) {
          addRecord(supabaseRowToParticipant(row));
        }
      }
    } catch (err) {
      ijazahError =
        err instanceof Error ? err : new Error('Gagal mencari data di tabel ijazah.');
    }
  } else if (!handledByIjazahRpc && !hasEnvConfig) {
    ijazahError = new Error(
      'Konfigurasi Supabase belum tersedia untuk pencarian online. Periksa VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY.'
    );
  }

  if (hasEnvConfig) {
    try {
      const rpcRows = await callPublicSupabaseRpc<Array<Record<string, unknown>>>(
        'forki_lookup_certificates_by_name',
        {
          p_name: clean.toLowerCase(),
          p_institution: cleanPengcab.toLowerCase(),
        }
      );
      for (const row of rpcRows || []) {
        addRecord(forkiCertRowToShindokaParticipant(row));
      }
    } catch (err) {
      rpcError =
        err instanceof Error ? err : new Error('Gagal mencari data di database sertifikat.');
    }
  }

  if (mergedMap.size === 0 && ijazahError && (!hasEnvConfig || rpcError)) {
    throw rpcError || ijazahError;
  }

  let results = Array.from(mergedMap.values());
  if (cleanWilayah) {
    const wilayahLower = cleanWilayah.toLowerCase();
    results = results.filter((item) => {
      const haystack = `${item.pengcab} ${item.alamat} ${item.dikeluarkan}`.toLowerCase();
      return haystack.includes(wilayahLower);
    });
  }

  return results;
}

export async function fetchAllIjazahParticipants(): Promise<ShindokaParticipant[]> {
  const hasEnvConfig = Boolean(await resolveSupabaseEnvConfig()) || isSupabaseConfigured();
  if (hasEnvConfig) {
    try {
      const token = await resolveSupabaseAdminToken();
      const rows = await callPublicSupabaseRpc<ShindokaSupabaseRow[]>('forki_ijazah_list_all', {
        p_token: token,
      });
      return (rows || []).map(supabaseRowToParticipant);
    } catch (err) {
      if (!isMissingRpcError(err)) {
        const msg = err instanceof Error ? err.message : '';
        if (msg && !msg.includes('Silakan masuk sebagai Admin')) {
          throw err instanceof Error ? err : new Error('Gagal memuat data ijazah dari Supabase.');
        }
      }
    }
  }

  const client = await getShindokaSupabaseClient();
  if (!client) {
    throw new Error('Konfigurasi Supabase belum tersedia.');
  }

  const { data, error } = await client
    .from('ijazah')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(2000);

  if (error) {
    throw new Error(`Gagal memuat data dari Supabase: ${error.message}`);
  }

  return ((data || []) as ShindokaSupabaseRow[]).map(supabaseRowToParticipant);
}

/**
 * Sinkronkan peserta ke tabel public.ijazah (upsert berdasarkan qr_key).
 * Hanya menyimpan metadata teks dan link Google Drive (tidak menyimpan file biner).
 */
export async function upsertIjazahParticipants(
  participants: ShindokaParticipant[]
): Promise<{ count: number }> {
  // Deduplikasi berdasarkan qr_key agar upsert batch tidak gagal karena duplicate key dalam satu request
  const dedupedMap = new Map<string, ShindokaSupabaseRow>();
  for (const p of participants) {
    const row = participantToSupabaseRow(p);
    if (row.qr_key) {
      dedupedMap.set(row.qr_key, row);
    }
  }
  const rows = Array.from(dedupedMap.values());
  if (rows.length === 0) return { count: 0 };

  const rpcToken = getSupabaseSessionToken();
  if (rpcToken) {
    const chunkSize = 100;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const chunk = rows.slice(i, i + chunkSize);
      await callSupabaseRpc<number>('forki_ijazah_upsert_batch', {
        p_token: rpcToken,
        p_rows: chunk,
      });
    }
    return { count: rows.length };
  }

  const client = await getShindokaSupabaseClient();
  if (!client) {
    throw new Error('Konfigurasi Supabase belum tersedia.');
  }

  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session) {
    throw new Error('Silakan login Admin terlebih dahulu untuk menyimpan data.');
  }

  const chunkSize = 100;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { error } = await client.from('ijazah').upsert(chunk, {
      onConflict: 'qr_key',
    });
    if (error) {
      throw new Error(`Gagal menyimpan batch ke Supabase: ${error.message}`);
    }
  }

  return { count: rows.length };
}

export async function updateSingleParticipantSupabase(
  participant: ShindokaParticipant
): Promise<boolean> {
  const row = participantToSupabaseRow(participant);
  const rpcToken = getSupabaseSessionToken();
  if (rpcToken) {
    await callSupabaseRpc<number>('forki_ijazah_upsert_batch', {
      p_token: rpcToken,
      p_rows: [row],
    });
    return true;
  }

  const client = await getShindokaSupabaseClient();
  if (!client) return false;
  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session) return false;

  const { error } = await client.from('ijazah').upsert([row], {
    onConflict: 'qr_key',
  });
  if (error) {
    throw new Error(error.message);
  }
  return true;
}

export async function deleteIjazahParticipantSupabase(qrKey: string): Promise<boolean> {
  const normalizedKey = normalizeQrKey(qrKey);
  if (!normalizedKey) return false;

  const hasEnvConfig = Boolean(await resolveSupabaseEnvConfig()) || isSupabaseConfigured();
  if (hasEnvConfig) {
    try {
      const token = await resolveSupabaseAdminToken();
      await callPublicSupabaseRpc('forki_ijazah_delete_row', {
        p_token: token,
        p_qr_key: normalizedKey,
      });
      return true;
    } catch (err) {
      if (!isMissingRpcError(err)) {
        throw err instanceof Error ? err : new Error('Gagal menghapus data ijazah dari Supabase.');
      }
    }
  }

  const client = await getShindokaSupabaseClient();
  if (!client) return false;
  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session) return false;

  const { error } = await client.from('ijazah').delete().eq('qr_key', normalizedKey);
  if (error) {
    throw new Error(`Gagal menghapus baris dari Supabase: ${error.message}`);
  }
  return true;
}

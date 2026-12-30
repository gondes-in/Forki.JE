import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { ShindokaParticipant, ShindokaSupabaseRow } from '../types/shindoka';
import {
  formatTingkatSabuk,
  normalizeCellText,
  normalizeQrKey,
} from './shindokaNormalizer';
import {
  callSupabaseRpc,
  getSupabaseSessionToken,
  isSupabaseConfigured,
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
    extra_columns: p.extraColumns || {},
  };
}

export function supabaseRowToParticipant(row: ShindokaSupabaseRow): ShindokaParticipant {
  const qrKey = normalizeQrKey(row.qr_key || row.nomor_ijazah);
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
    extraColumns:
      row.extra_columns && typeof row.extra_columns === 'object' ? row.extra_columns : {},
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

  const [ijazahRes, settingsRes] = await Promise.all([
    fetch(`${cfg.url}/rest/v1/ijazah?select=qr_key&limit=1`, {
      method: 'GET',
      headers: baseHeaders,
    }).catch(() => null),
    fetch(`${cfg.url}/rest/v1/rpc/forki_get_certificate_settings`, {
      method: 'POST',
      headers: baseHeaders,
      body: '{}',
    }).catch(() => null),
  ]);

  const ijazahReady = Boolean(ijazahRes && ijazahRes.ok);
  const ijazahPermissionDenied = Boolean(
    ijazahRes && (ijazahRes.status === 401 || ijazahRes.status === 403)
  );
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

/**
 * Mode Verifikasi Publik (?no=KODE):
 * Mengambil satu baris dari public.ijazah tanpa perlu login menggunakan qr_key yang sudah dinormalisasi.
 */
export async function fetchIjazahByQrKey(rawNoParam: string): Promise<ShindokaParticipant | null> {
  const client = await getShindokaSupabaseClient();
  if (!client) {
    throw new Error(
      'Konfigurasi Supabase belum tersedia untuk verifikasi online. Periksa VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY.'
    );
  }

  const normalizedKey = normalizeQrKey(rawNoParam);
  if (!normalizedKey) return null;

  const { data, error } = await client
    .from('ijazah')
    .select('*')
    .eq('qr_key', normalizedKey)
    .maybeSingle();

  if (error) {
    throw new Error(`Gagal memeriksa database ijazah: ${error.message}`);
  }

  if (data) {
    return supabaseRowToParticipant(data as ShindokaSupabaseRow);
  }

  // Fallback jika URL parameter awalnya cocok langsung dengan kolom nomor_ijazah
  const cleanRaw = normalizeCellText(rawNoParam);
  if (cleanRaw && cleanRaw !== normalizedKey) {
    const { data: fallbackData, error: fallbackError } = await client
      .from('ijazah')
      .select('*')
      .eq('nomor_ijazah', cleanRaw)
      .maybeSingle();
    if (!fallbackError && fallbackData) {
      return supabaseRowToParticipant(fallbackData as ShindokaSupabaseRow);
    }
  }

  return null;
}

/**
 * Pencarian publik berdasarkan nama lengkap pada Laman Umum (tanpa perlu login).
 */
export async function searchIjazahByName(rawName: string): Promise<ShindokaParticipant[]> {
  const client = await getShindokaSupabaseClient();
  if (!client) {
    throw new Error(
      'Konfigurasi Supabase belum tersedia untuk pencarian online. Periksa VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY.'
    );
  }
  const clean = normalizeCellText(rawName);
  if (clean.length < 3) return [];

  const { data, error } = await client
    .from('ijazah')
    .select('*')
    .ilike('nama', `%${clean}%`)
    .order('updated_at', { ascending: false })
    .limit(20);

  if (error) {
    throw new Error(`Gagal mencari data ijazah: ${error.message}`);
  }

  return ((data || []) as ShindokaSupabaseRow[]).map(supabaseRowToParticipant);
}

export async function fetchAllIjazahParticipants(): Promise<ShindokaParticipant[]> {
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

import type { ShindokaLayoutConfig } from '../types/shindoka';

export const DEFAULT_SHINDOKA_TEMPLATE_URL =
  '/assets/aistudio/Ijazah_Karate_Shindoka_Jawa_Tengah_ed2b23cc.png';

export const SHINDOKA_DEFAULT_FONT_FAMILY =
  '"IBM Plex Sans", "Arimo", Arial, sans-serif';

export interface ShindokaLayoutFontOption {
  id: string;
  label: string;
  family: string;
}

export const SHINDOKA_LAYOUT_FONT_OPTIONS: ShindokaLayoutFontOption[] = [
  {
    id: 'ibm-plex-sans',
    label: 'IBM Plex Sans (Bawaan SHINDOKA)',
    family: '"IBM Plex Sans", "Arimo", Arial, sans-serif',
  },
  {
    id: 'rockwell-slab',
    label: 'Rockwell / Alfa Slab / Rokkitt (Tebal Resmi)',
    family: '"Rockwell Extra Bold", "Alfa Slab One", "Rokkitt", Georgia, serif',
  },
  {
    id: 'roboto-slab',
    label: 'Roboto Slab (Serif Ijazah)',
    family: '"Roboto Slab", "Noto Serif", Georgia, serif',
  },
  {
    id: 'noto-serif',
    label: 'Noto Serif (Klasik Formal)',
    family: '"Noto Serif", Georgia, serif',
  },
  {
    id: 'playfair',
    label: 'Playfair Display (Elegan)',
    family: '"Playfair Display", Georgia, serif',
  },
  {
    id: 'calibri-carlito',
    label: 'Calibri / Carlito (Sans Tegas)',
    family: 'Calibri, "Carlito", "IBM Plex Sans", sans-serif',
  },
  {
    id: 'arial-arimo',
    label: 'Arial / Arimo (Sans Bersih)',
    family: 'Arial, "Arimo", Helvetica, sans-serif',
  },
  {
    id: 'jetbrains-mono',
    label: 'JetBrains Mono (Nomor / Kode)',
    family: '"JetBrains Mono", "IBM Plex Mono", monospace',
  },
];

const STORAGE_LAYOUT_KEY = 'shindoka_layout_config_v2';
const STORAGE_BASE_URL_KEY = 'shindoka_verify_base_url_v1';
const STORAGE_DRIVE_FOLDER_KEY = 'shindoka_drive_folder_input_v1';
const STORAGE_EVENT_FOLDERS_KEY = 'shindoka_event_folders_v1';

const IDB_NAME = 'shindoka_template_store_v1';
const IDB_STORE = 'assets';
const IDB_TEMPLATE_KEY = 'active_template_dataurl';

export const DEFAULT_SHINDOKA_LAYOUT: ShindokaLayoutConfig = {
  pas_foto: {
    visible: true,
    centerX: 50.3,
    centerY: 42.6,
    width: 13.7,
    height: 13.3,
    fit: 'cover',
  },
  nomor_ijazah: {
    visible: true,
    centerX: 50,
    y: 35.0,
    maxWidth: 48,
    align: 'center',
    fontSizePct: 1.15,
    fontWeight: '600',
    fontFamily: SHINDOKA_DEFAULT_FONT_FAMILY,
    color: '#111111',
  },
  nama: {
    visible: true,
    x: 39.2,
    y: 58.1,
    maxWidth: 48,
    align: 'left',
    fontSizePct: 2.0,
    fontWeight: '700',
    fontFamily: SHINDOKA_DEFAULT_FONT_FAMILY,
    color: '#111111',
    autoShrink: true,
  },
  ttl: {
    visible: true,
    x: 39.2,
    y: 61.2,
    maxWidth: 46,
    align: 'left',
    fontSizePct: 1.85,
    fontWeight: '500',
    fontFamily: SHINDOKA_DEFAULT_FONT_FAMILY,
    color: '#111111',
    autoShrink: true,
  },
  pengcab: {
    visible: true,
    x: 39.2,
    y: 64.4,
    maxWidth: 46,
    align: 'left',
    fontSizePct: 1.85,
    fontWeight: '600',
    fontFamily: SHINDOKA_DEFAULT_FONT_FAMILY,
    color: '#111111',
    autoShrink: true,
  },
  ujian_info: {
    visible: true,
    x: 45.3,
    y: 69.3,
    width: 41.0,
    height: 2.2,
    maskBg: '#FFFFFF',
    maskOpacity: 0.96,
    align: 'left',
    fontSizePct: 1.65,
    fontWeight: '700',
    fontFamily: SHINDOKA_DEFAULT_FONT_FAMILY,
    color: '#111111',
    template: '{Tanggal Ujian} di {Dikeluarkan}',
  },
  tingkat_sabuk: {
    visible: true,
    x: 46.5,
    y: 71.5,
    maxWidth: 38,
    align: 'left',
    fontSizePct: 1.8,
    fontWeight: '700',
    fontFamily: SHINDOKA_DEFAULT_FONT_FAMILY,
    color: '#111111',
    autoShrink: true,
  },
  tanggal_terbit: {
    visible: true,
    x: 43.0,
    y: 74.9,
    width: 43.0,
    height: 2.2,
    maskBg: '#FFFFFF',
    maskOpacity: 0.96,
    align: 'left',
    fontSizePct: 1.55,
    fontWeight: '700',
    fontFamily: SHINDOKA_DEFAULT_FONT_FAMILY,
    color: '#111111',
    template: 'Dikeluarkan di {Dikeluarkan}, {Pada Tanggal}',
  },
  qr_code: {
    visible: true,
    centerX: 52.4,
    centerY: 85.0,
    width: 11.5,
    paddingPx: 6,
    borderRadiusPx: 4,
    bg: '#FFFFFF',
    errorCorrectionLevel: 'M',
  },
};

export function cloneDefaultShindokaLayout(): ShindokaLayoutConfig {
  return JSON.parse(JSON.stringify(DEFAULT_SHINDOKA_LAYOUT)) as ShindokaLayoutConfig;
}

export function mergeWithDefaultLayout(
  partial?: Partial<ShindokaLayoutConfig> | null
): ShindokaLayoutConfig {
  const base = cloneDefaultShindokaLayout();
  if (!partial || typeof partial !== 'object') return base;
  return {
    pas_foto: { ...base.pas_foto, ...(partial.pas_foto || {}) },
    nomor_ijazah: { ...base.nomor_ijazah, ...(partial.nomor_ijazah || {}) },
    nama: { ...base.nama, ...(partial.nama || {}) },
    ttl: { ...base.ttl, ...(partial.ttl || {}) },
    pengcab: { ...base.pengcab, ...(partial.pengcab || {}) },
    ujian_info: { ...base.ujian_info, ...(partial.ujian_info || {}) },
    tingkat_sabuk: { ...base.tingkat_sabuk, ...(partial.tingkat_sabuk || {}) },
    tanggal_terbit: { ...base.tanggal_terbit, ...(partial.tanggal_terbit || {}) },
    qr_code: { ...base.qr_code, ...(partial.qr_code || {}) },
  };
}

export function loadShindokaLayout(): ShindokaLayoutConfig {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return cloneDefaultShindokaLayout();
    }
    const raw = window.localStorage.getItem(STORAGE_LAYOUT_KEY);
    if (!raw) return cloneDefaultShindokaLayout();
    return mergeWithDefaultLayout(JSON.parse(raw) as Partial<ShindokaLayoutConfig>);
  } catch {
    return cloneDefaultShindokaLayout();
  }
}

export function saveShindokaLayout(layout: ShindokaLayoutConfig): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    // ignore storage quota errors
  }
}

export function getDefaultVerifyBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.origin}${window.location.pathname}`;
}

export function loadVerifyBaseUrl(): string {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    const saved = window.localStorage.getItem(STORAGE_BASE_URL_KEY);
    return saved && saved.trim() ? saved.trim() : getDefaultVerifyBaseUrl();
  } catch {
    return getDefaultVerifyBaseUrl();
  }
}

export function saveVerifyBaseUrl(url: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_BASE_URL_KEY, url.trim());
  } catch {
    // ignore
  }
}

export function loadDriveFolderInput(): string {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    return window.localStorage.getItem(STORAGE_DRIVE_FOLDER_KEY) || '';
  } catch {
    return '';
  }
}

export function saveDriveFolderInput(value: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_DRIVE_FOLDER_KEY, value.trim());
  } catch {
    // ignore
  }
}

export function loadEventFolders(): string[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(STORAGE_EVENT_FOLDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string')
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function saveEventFolders(folders: string[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_EVENT_FOLDERS_KEY, JSON.stringify(folders));
  } catch {
    // ignore
  }
}

function openAssetDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia.'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka IndexedDB.'));
  });
}

export async function saveTemplateDataUrl(dataUrl: string | null): Promise<void> {
  try {
    const db = await openAssetDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      if (dataUrl) {
        store.put(dataUrl, IDB_TEMPLATE_KEY);
      } else {
        store.delete(IDB_TEMPLATE_KEY);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore IDB fallback errors
  }
}

export async function loadTemplateDataUrl(): Promise<string | null> {
  try {
    const db = await openAssetDb();
    const val = await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_TEMPLATE_KEY);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return val;
  } catch {
    return null;
  }
}

import type { AppTab } from '../types';

export type TemplateSubTab = 'member' | 'certificate';
export type SettingsSubTab = 'qr' | 'admin' | 'database' | 'audit';

export interface SavedNavState {
  activeTab: AppTab;
  templateSubTab: TemplateSubTab;
  settingsSubTab: SettingsSubTab;
}

export interface NavStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const STORAGE_ACTIVE_NAV_STATE = 'forki_active_nav_state_v1';

const VALID_APP_TABS: readonly AppTab[] = [
  'members',
  'member-input',
  'queue',
  'scan',
  'participants',
  'template',
  'officers',
  'settings',
];
const VALID_TEMPLATE_SUB_TABS: readonly TemplateSubTab[] = ['member', 'certificate'];
const VALID_SETTINGS_SUB_TABS: readonly SettingsSubTab[] = ['qr', 'admin', 'database', 'audit'];
const ADMIN_ONLY_TABS: readonly AppTab[] = [
  'members',
  'member-input',
  'template',
  'officers',
  'settings',
];

function getDefaultSessionStorage(): NavStorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // ignore storage access restrictions
  }
  return null;
}

export function readSavedNavState(storage?: NavStorageLike | null): SavedNavState | null {
  const store = storage === undefined ? getDefaultSessionStorage() : storage;
  if (!store) return null;
  try {
    const raw = store.getItem(STORAGE_ACTIVE_NAV_STATE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedNavState> | null;
    if (!parsed || typeof parsed !== 'object') return null;

    const activeTab = VALID_APP_TABS.includes(parsed.activeTab as AppTab)
      ? (parsed.activeTab as AppTab)
      : null;
    if (!activeTab) return null;

    const templateSubTab = VALID_TEMPLATE_SUB_TABS.includes(
      parsed.templateSubTab as TemplateSubTab
    )
      ? (parsed.templateSubTab as TemplateSubTab)
      : 'member';
    const settingsSubTab = VALID_SETTINGS_SUB_TABS.includes(
      parsed.settingsSubTab as SettingsSubTab
    )
      ? (parsed.settingsSubTab as SettingsSubTab)
      : 'qr';

    return {
      activeTab,
      templateSubTab,
      settingsSubTab,
    };
  } catch {
    return null;
  }
}

export function writeSavedNavState(
  state: SavedNavState,
  storage?: NavStorageLike | null
): void {
  const store = storage === undefined ? getDefaultSessionStorage() : storage;
  if (!store) return;
  try {
    store.setItem(STORAGE_ACTIVE_NAV_STATE, JSON.stringify(state));
  } catch {
    // ignore quota / restricted storage errors
  }
}

export function clearSavedNavState(storage?: NavStorageLike | null): void {
  const store = storage === undefined ? getDefaultSessionStorage() : storage;
  if (!store) return;
  try {
    store.removeItem(STORAGE_ACTIVE_NAV_STATE);
  } catch {
    // ignore
  }
}

export function resolveTabForRole(
  saved: SavedNavState | null,
  role: 'admin' | 'panitia'
): AppTab {
  if (!saved) {
    return role === 'admin' ? 'members' : 'queue';
  }
  if (role !== 'admin' && ADMIN_ONLY_TABS.includes(saved.activeTab)) {
    return 'queue';
  }
  return saved.activeTab;
}

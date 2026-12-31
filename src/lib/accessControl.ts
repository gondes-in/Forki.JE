import type { AppTab } from '../types';

export type UserRole = 'admin' | 'panitia';

export interface RoleCapabilities {
  canManageMembers: boolean;
  canManageTemplates: boolean;
  canManageSettings: boolean;
  canManageOfficers: boolean;
  canViewAuditLogs: boolean;
  canMutateCertificates: boolean;
  canImportData: boolean;
  canExportBulk: boolean;
  canDeleteData: boolean;
  canResetPrintStatus: boolean;
  canManageQueue: boolean;
  canManageFolders: boolean;
  canPrintAndScan: boolean;
}

export const OPERATOR_ALLOWED_TABS: readonly AppTab[] = [
  'queue',
  'scan',
  'participants',
] as const;

export const ADMIN_ONLY_TABS: readonly AppTab[] = [
  'members',
  'member-input',
  'template',
  'officers',
  'settings',
] as const;

export function getRoleCapabilities(role?: UserRole | null): RoleCapabilities {
  const isAdmin = role === 'admin';
  return {
    canManageMembers: isAdmin,
    canManageTemplates: isAdmin,
    canManageSettings: isAdmin,
    canManageOfficers: isAdmin,
    canViewAuditLogs: isAdmin,
    canMutateCertificates: isAdmin,
    canImportData: isAdmin,
    canExportBulk: isAdmin,
    canDeleteData: isAdmin,
    canResetPrintStatus: isAdmin,
    canManageQueue: isAdmin,
    canManageFolders: isAdmin,
    canPrintAndScan: role === 'admin' || role === 'panitia',
  };
}

export function isTabAllowedForRole(tab: AppTab, role?: UserRole | null): boolean {
  if (role === 'admin') return true;
  if (role === 'panitia') {
    return OPERATOR_ALLOWED_TABS.includes(tab);
  }
  return false;
}

export function getDefaultTabForRole(role?: UserRole | null): AppTab {
  return role === 'admin' ? 'members' : 'queue';
}

export function isNavGroupAllowedForRole(
  group: 'FORKI JEPARA' | 'Sertifikat Lomba' | 'Template' | 'Pengaturan Sistem',
  role?: UserRole | null
): boolean {
  if (role === 'admin') return true;
  return group === 'Sertifikat Lomba';
}

import type { AuditActionType, AuditLogEntry } from '../types';

export type AuditActionCategory = 'all' | 'print' | 'data' | 'import' | 'delete' | 'system';

export interface AuditActionMeta {
  label: string;
  category: Exclude<AuditActionCategory, 'all'>;
  toneClass: string;
}

export const AUDIT_ACTION_META: Record<AuditActionType, AuditActionMeta> = {
  print: {
    label: 'Cetak Sertifikat',
    category: 'print',
    toneClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  print_reset: {
    label: 'Reset Status Cetak',
    category: 'delete',
    toneClass: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  participant_create: {
    label: 'Tambah Sertifikat',
    category: 'data',
    toneClass: 'border-sky-200 bg-sky-50 text-sky-800',
  },
  participant_update: {
    label: 'Edit Sertifikat',
    category: 'data',
    toneClass: 'border-[#1E3A5F]/20 bg-[#1E3A5F]/10 text-[#1E3A5F]',
  },
  participant_delete: {
    label: 'Hapus Sertifikat',
    category: 'delete',
    toneClass: 'border-red-200 bg-red-50 text-red-800',
  },
  import_batch: {
    label: 'Impor Sertifikat',
    category: 'import',
    toneClass: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  },
  queue_remove: {
    label: 'Hapus Antrian',
    category: 'delete',
    toneClass: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  template_update: {
    label: 'Ubah Template',
    category: 'system',
    toneClass: 'border-slate-300 bg-slate-100 text-slate-800',
  },
  member_create: {
    label: 'Tambah Anggota',
    category: 'data',
    toneClass: 'border-sky-200 bg-sky-50 text-sky-800',
  },
  member_update: {
    label: 'Edit Anggota',
    category: 'data',
    toneClass: 'border-[#1E3A5F]/20 bg-[#1E3A5F]/10 text-[#1E3A5F]',
  },
  member_delete: {
    label: 'Hapus Anggota',
    category: 'delete',
    toneClass: 'border-red-200 bg-red-50 text-red-800',
  },
  member_import: {
    label: 'Impor Anggota',
    category: 'import',
    toneClass: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  },
  settings_update: {
    label: 'Ubah Pengaturan',
    category: 'system',
    toneClass: 'border-slate-300 bg-slate-100 text-slate-800',
  },
  officer_update: {
    label: 'Kelola Petugas',
    category: 'system',
    toneClass: 'border-slate-300 bg-slate-100 text-slate-800',
  },
  auth_login: {
    label: 'Masuk Sesi',
    category: 'system',
    toneClass: 'border-slate-200 bg-slate-50 text-slate-700',
  },
};

export interface CreateAuditLogInput {
  eventId: string;
  action: AuditActionType;
  actorUid?: string;
  actorOfficerId?: string;
  actorName?: string;
  actorRole?: 'admin' | 'panitia';
  targetLabel?: string;
  targetId?: string;
  summary: string;
  metadata?: Record<string, string | number | boolean>;
  now?: Date;
}

export function formatAuditTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function createAuditLogEntry(input: CreateAuditLogInput): AuditLogEntry {
  const now = input.now || new Date();
  const rand = Math.random().toString(36).slice(2, 8);
  return {
    id: `log_${now.getTime()}_${rand}`,
    eventId: (input.eventId || 'default').trim() || 'default',
    action: input.action,
    actorUid: (input.actorUid || '').trim(),
    actorOfficerId: (input.actorOfficerId || '').trim().toUpperCase() || 'SYSTEM',
    actorName: (input.actorName || '').trim() || 'Sistem',
    actorRole: input.actorRole === 'panitia' ? 'panitia' : 'admin',
    targetLabel: (input.targetLabel || '').trim(),
    targetId: (input.targetId || '').trim(),
    summary: input.summary.trim().slice(0, 400),
    ...(input.metadata ? { metadata: input.metadata } : {}),
    createdAt: now.toISOString(),
    timestampLabel: formatAuditTimestamp(now),
  };
}

export function appendAuditLog(
  existing: readonly AuditLogEntry[],
  entry: AuditLogEntry,
  maxEntries = 500
): AuditLogEntry[] {
  const limit = Math.max(10, Math.floor(maxEntries) || 500);
  return [entry, ...existing.filter((item) => item.id !== entry.id)].slice(0, limit);
}

export interface AuditLogFilter {
  query?: string;
  category?: AuditActionCategory;
  actorRole?: 'all' | 'admin' | 'panitia';
}

export function filterAuditLogs(
  entries: readonly AuditLogEntry[],
  filter: AuditLogFilter
): AuditLogEntry[] {
  const category = filter.category || 'all';
  const role = filter.actorRole || 'all';
  const tokens = (filter.query || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  return entries.filter((entry) => {
    if (category !== 'all') {
      const meta = AUDIT_ACTION_META[entry.action];
      if (!meta || meta.category !== category) return false;
    }
    if (role !== 'all' && entry.actorRole !== role) {
      return false;
    }
    if (tokens.length > 0) {
      const metaLabel = AUDIT_ACTION_META[entry.action]?.label || entry.action;
      const hay = [
        entry.actorOfficerId,
        entry.actorName,
        entry.actorRole,
        entry.targetLabel,
        entry.targetId,
        entry.summary,
        metaLabel,
        entry.timestampLabel,
      ]
        .join(' ')
        .toLowerCase();
      if (!tokens.every((t) => hay.includes(t))) return false;
    }
    return true;
  });
}

export function summarizeAuditLogs(entries: readonly AuditLogEntry[]): {
  total: number;
  prints: number;
  importsAndEdits: number;
  deletesAndResets: number;
} {
  let prints = 0;
  let importsAndEdits = 0;
  let deletesAndResets = 0;

  for (const entry of entries) {
    const cat = AUDIT_ACTION_META[entry.action]?.category;
    if (cat === 'print') prints += 1;
    else if (cat === 'import' || cat === 'data') importsAndEdits += 1;
    else if (cat === 'delete') deletesAndResets += 1;
  }

  return {
    total: entries.length,
    prints,
    importsAndEdits,
    deletesAndResets,
  };
}

function escapeCsvCell(value: unknown): string {
  const s = String(value ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildAuditLogsCsv(entries: readonly AuditLogEntry[]): string {
  const header = [
    'Waktu',
    'Aksi',
    'Peran',
    'Kode Petugas',
    'Nama Petugas',
    'Target',
    'ID Target',
    'Ringkasan Aktivitas',
  ];
  const lines = [header.map(escapeCsvCell).join(',')];
  for (const entry of entries) {
    const metaLabel = AUDIT_ACTION_META[entry.action]?.label || entry.action;
    lines.push(
      [
        entry.timestampLabel,
        metaLabel,
        entry.actorRole === 'admin' ? 'Admin' : 'Operator/Panitia',
        entry.actorOfficerId,
        entry.actorName,
        entry.targetLabel,
        entry.targetId,
        entry.summary,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

import type { ForkiMember } from '../types';
import {
  extractKecamatan,
  getEffectiveForkiStatus,
  memberHasAnyPhoto,
} from './forkiMemberUtils';

export interface ForkiRecapGroupRow {
  label: string;
  total: number;
  active: number;
  inactive: number;
  withPhoto: number;
}

export interface ForkiRecapSummary {
  total: number;
  active: number;
  inactive: number;
  withPhoto: number;
  withoutPhoto: number;
  photoPct: number;
  perguruanRows: ForkiRecapGroupRow[];
  kecamatanRows: ForkiRecapGroupRow[];
}

export function buildForkiRecapSummary(members: ForkiMember[]): ForkiRecapSummary {
  let active = 0;
  let withPhoto = 0;
  const perguruanMap = new Map<string, ForkiRecapGroupRow>();
  const kecamatanMap = new Map<string, ForkiRecapGroupRow>();

  for (const m of members) {
    const hasAnyPhoto = memberHasAnyPhoto(m);
    const isActive = getEffectiveForkiStatus(m) === 'aktif';
    if (isActive) active += 1;
    if (hasAnyPhoto) withPhoto += 1;

    const pKey = (m.perguruan || 'BELUM DIISI').trim().toUpperCase() || 'BELUM DIISI';
    const pRow = perguruanMap.get(pKey) || {
      label: pKey,
      total: 0,
      active: 0,
      inactive: 0,
      withPhoto: 0,
    };
    pRow.total += 1;
    if (isActive) pRow.active += 1;
    else pRow.inactive += 1;
    if (hasAnyPhoto) pRow.withPhoto += 1;
    perguruanMap.set(pKey, pRow);

    const kKey = extractKecamatan(m.address);
    const kRow = kecamatanMap.get(kKey) || {
      label: kKey,
      total: 0,
      active: 0,
      inactive: 0,
      withPhoto: 0,
    };
    kRow.total += 1;
    if (isActive) kRow.active += 1;
    else kRow.inactive += 1;
    if (hasAnyPhoto) kRow.withPhoto += 1;
    kecamatanMap.set(kKey, kRow);
  }

  const sortRows = (rows: ForkiRecapGroupRow[]) =>
    rows.sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));

  const total = members.length;
  return {
    total,
    active,
    inactive: Math.max(0, total - active),
    withPhoto,
    withoutPhoto: Math.max(0, total - withPhoto),
    photoPct: total > 0 ? Math.round((withPhoto / total) * 100) : 0,
    perguruanRows: sortRows([...perguruanMap.values()]),
    kecamatanRows: sortRows([...kecamatanMap.values()]),
  };
}

export function escapeReportText(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatIndonesianReportDate(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function sortMembersForReport(members: ForkiMember[]): ForkiMember[] {
  return [...members].sort((a, b) => {
    const aNo = a.noUrut > 0 ? a.noUrut : Number.MAX_SAFE_INTEGER;
    const bNo = b.noUrut > 0 ? b.noUrut : Number.MAX_SAFE_INTEGER;
    if (aNo !== bNo) return aNo - bNo;
    return a.name.localeCompare(b.name);
  });
}

import type { ForkiMember, Participant } from '../types';
import {
  normalizePersonNameCanonical,
  normalizePersonNameKey,
} from './certificateUtils';
import {
  extractKecamatan,
  groupItemsByLabel,
  SPECIFIC_JEPARA_KECAMATAN,
} from './forkiMemberUtils';

export interface MemberLookupIndex {
  byKey: Map<string, ForkiMember>;
}

export function buildMemberLookupByName(
  members: readonly ForkiMember[]
): MemberLookupIndex {
  const byKey = new Map<string, ForkiMember>();
  for (const m of members) {
    const exact = normalizePersonNameKey(m.nameLower || m.name);
    if (exact && !byKey.has(exact)) {
      byKey.set(exact, m);
    }
    const canonical = normalizePersonNameCanonical(m.name || m.nameLower);
    if (canonical && !byKey.has(canonical)) {
      byKey.set(canonical, m);
    }
  }
  return { byKey };
}

export function findMemberForCertificate(
  cert: Pick<Participant, 'name' | 'nameLower'>,
  index: MemberLookupIndex
): ForkiMember | null {
  const exact = normalizePersonNameKey(cert.nameLower || cert.name);
  if (exact) {
    const hit = index.byKey.get(exact);
    if (hit) return hit;
  }
  const canonical = normalizePersonNameCanonical(cert.name || cert.nameLower);
  if (canonical) {
    const hit = index.byKey.get(canonical);
    if (hit) return hit;
  }
  return null;
}

const KNOWN_CITIES_AND_REGENCIES = [
  'KOTA TEGAL',
  'KAB. TEGAL',
  'KAB. JEPARA',
  'KAB. SUKOHARJO',
  'KAB. KUDUS',
  'KAB. PATI',
  'KAB. DEMAK',
  'KAB. REMBANG',
  'KAB. BLORA',
  'KAB. GROBOGAN',
  'KAB. SEMARANG',
  'KOTA SEMARANG',
  'KOTA SURAKARTA',
  'KOTA SOLO',
  'KOTA PEKALONGAN',
  'KAB. PEKALONGAN',
  'KAB. BREBES',
  'KAB. PEMALANG',
  'KAB. BATANG',
  'KAB. KENDAL',
  'KAB. BOYOLALI',
  'KAB. KARANGANYAR',
  'KAB. SRAGEN',
  'KAB. KLATEN',
  'KAB. WONOGIRI',
  'KAB. MAGELANG',
  'KOTA MAGELANG',
  'KAB. BANYUMAS',
  'KAB. CILACAP',
  'KAB. PURBALINGGA',
  'KAB. BANJARNEGARA',
  'KAB. KEBUMEN',
  'KAB. PURWOREJO',
  'KAB. TEMANGGUNG',
  'KAB. WONOSOBO',
  'KOTA SALATIGA',
] as const;

const BARE_REGENCY_NAMES = [
  'JEPARA',
  'SUKOHARJO',
  'KUDUS',
  'PATI',
  'DEMAK',
  'REMBANG',
  'BLORA',
  'GROBOGAN',
  'SEMARANG',
  'SURAKARTA',
  'PEKALONGAN',
  'BREBES',
  'PEMALANG',
  'BATANG',
  'KENDAL',
  'BOYOLALI',
  'KARANGANYAR',
  'SRAGEN',
  'KLATEN',
  'WONOGIRI',
  'MAGELANG',
  'BANYUMAS',
  'CILACAP',
  'PURBALINGGA',
  'BANJARNEGARA',
  'KEBUMEN',
  'PURWOREJO',
  'TEMANGGUNG',
  'WONOSOBO',
  'SALATIGA',
  'TEGAL',
] as const;

/**
 * Extract Kabupaten or Kota label from free-text address, institution, or organizer field.
 */
export function extractCertificateKabupaten(
  ...sources: Array<string | undefined | null>
): string {
  for (const src of sources) {
    const upper = String(src || '')
      .toUpperCase()
      .replace(/[,/]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!upper) continue;

    // 1. Explicit "KAB. X" / "KABUPATEN X" / "KOTA X"
    const kotaMatch = upper.match(/\bKOTA\s+([A-Z]+)\b/);
    if (kotaMatch?.[1] && kotaMatch[1] !== 'DAN' && kotaMatch[1] !== 'ADMINISTRASI') {
      return `KOTA ${kotaMatch[1]}`;
    }

    const kabMatch = upper.match(/\b(?:KABUPATEN|KAB)\.?\s*([A-Z]+)\b/);
    if (kabMatch?.[1] && kabMatch[1] !== 'JATENG' && kabMatch[1] !== 'JAWA') {
      return `KAB. ${kabMatch[1]}`;
    }

    // 2. Known explicit Kabupaten/Kota pairs
    for (const item of KNOWN_CITIES_AND_REGENCIES) {
      if (upper.includes(item)) return item;
    }

    // 3. Specific Jepara kecamatan in text -> Kabupaten Jepara
    for (const kec of SPECIFIC_JEPARA_KECAMATAN) {
      const pattern = new RegExp(`\\b${kec.replace(/\s+/g, '\\s*')}\\b`);
      if (pattern.test(upper)) {
        return 'KAB. JEPARA';
      }
    }

    // 4. Bare city/regency token (e.g., "SHINDOKA SUKOHARJO", "JEPARA, 8 Desember 2026")
    for (const regency of BARE_REGENCY_NAMES) {
      const pattern = new RegExp(`\\b${regency}\\b`);
      if (pattern.test(upper)) {
        if (regency === 'SALATIGA' || regency === 'SURAKARTA') return `KOTA ${regency}`;
        return `KAB. ${regency}`;
      }
    }
  }

  return '';
}

export const EMPTY_EVENT_FOLDER_LABEL = 'UMUM / TANPA EVENT';

export function normalizeCertificateEventLabel(raw?: string | null): string {
  const cleaned = String(raw ?? '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  return cleaned || EMPTY_EVENT_FOLDER_LABEL;
}

export function mergeCustomEventFolders(
  eventDetails: readonly CertificateEventDetail[],
  customFolderNames: readonly string[]
): CertificateEventDetail[] {
  const byLabel = new Map<string, CertificateEventDetail>();
  for (const item of eventDetails) {
    byLabel.set(item.label, item);
  }
  for (const rawName of customFolderNames) {
    const label = normalizeCertificateEventLabel(rawName);
    if (!label || label === EMPTY_EVENT_FOLDER_LABEL) continue;
    if (!byLabel.has(label)) {
      byLabel.set(label, {
        label,
        count: 0,
        printed: 0,
        pending: 0,
        downloaded: 0,
        withTtl: 0,
        perguruanBreakdown: [],
        items: [],
      });
    }
  }
  return [...byLabel.values()].sort((a, b) => {
    const aEmpty = a.label === EMPTY_EVENT_FOLDER_LABEL ? 1 : 0;
    const bEmpty = b.label === EMPTY_EVENT_FOLDER_LABEL ? 1 : 0;
    if (aEmpty !== bEmpty) return aEmpty - bEmpty;
    if (a.count === 0 && b.count > 0) return -1; // newly created custom empty folders stay visible at top/left
    if (b.count === 0 && a.count > 0) return 1;
    return b.count - a.count || a.label.localeCompare(b.label);
  });
}

export interface CertificateMemberContext {
  matchedMember: ForkiMember | null;
  ttl: string;
  perguruan: string;
  eventLabel: string;
  kecamatan: string;
  kabupaten: string;
  regionLabel: string;
}

export function resolveCertificateMemberContext(
  cert: Pick<Participant, 'name' | 'nameLower' | 'ttl' | 'institution' | 'organizer' | 'eventName'>,
  memberIndex: MemberLookupIndex
): CertificateMemberContext {
  const member = findMemberForCertificate(cert, memberIndex);
  const ttl = (cert.ttl || '').trim() || (member?.ttl || '').trim();

  const rawInst = (cert.institution || '').trim().toUpperCase();
  const memberPerguruan = (member?.perguruan || '').trim().toUpperCase();
  const perguruan = rawInst || memberPerguruan || 'BELUM DIISI';
  const eventLabel = normalizeCertificateEventLabel(cert.eventName);

  const memberKec = member?.address ? extractKecamatan(member.address) : '';
  const hasSpecificKec = Boolean(
    memberKec && memberKec !== 'BELUM DIISI' && memberKec !== 'LAINNYA'
  );
  const kabupaten =
    extractCertificateKabupaten(member?.address, cert.institution, cert.organizer) || '';

  let kecamatan = hasSpecificKec ? memberKec : '';
  if (!kecamatan && cert.institution) {
    const instKec = extractKecamatan(cert.institution);
    if (instKec !== 'BELUM DIISI' && instKec !== 'LAINNYA' && instKec !== 'JEPARA') {
      kecamatan = instKec;
    }
  }

  let regionLabel = 'BELUM DIISI';
  if (kecamatan && kabupaten) {
    regionLabel = `KEC. ${kecamatan}, ${kabupaten}`;
  } else if (kecamatan) {
    regionLabel = `KEC. ${kecamatan}`;
  } else if (kabupaten) {
    regionLabel = kabupaten;
  } else if (member?.address?.trim()) {
    regionLabel = 'LAINNYA';
  }

  return {
    matchedMember: member,
    ttl,
    perguruan,
    eventLabel,
    kecamatan,
    kabupaten,
    regionLabel,
  };
}

export interface CertificatePerguruanDetail {
  label: string;
  count: number;
  printed: number;
  pending: number;
  downloaded: number;
  withTtl: number;
  items: Participant[];
}

export interface CertificateRegionDetail {
  label: string;
  count: number;
  printed: number;
  pending: number;
  downloaded: number;
  perguruanBreakdown: Array<{ label: string; count: number }>;
  items: Participant[];
}

export interface CertificateEventDetail {
  label: string;
  count: number;
  printed: number;
  pending: number;
  downloaded: number;
  withTtl: number;
  perguruanBreakdown: Array<{ label: string; count: number }>;
  items: Participant[];
}

export interface CertificateSummary {
  total: number;
  printed: number;
  pending: number;
  downloaded: number;
  queue: number;
  withTtl: number;
  perguruanDetails: CertificatePerguruanDetail[];
  regionDetails: CertificateRegionDetail[];
  eventDetails: CertificateEventDetail[];
  contextByKey: Map<string, CertificateMemberContext>;
}

export function buildCertificateSummary(
  certs: readonly Participant[],
  members: readonly ForkiMember[]
): CertificateSummary {
  const memberIndex = buildMemberLookupByName(members);
  const contextByKey = new Map<string, CertificateMemberContext>();

  let printed = 0;
  let downloaded = 0;
  let queue = 0;
  let withTtl = 0;

  const perguruanMap = new Map<string, CertificatePerguruanDetail>();
  const regionMap = new Map<
    string,
    {
      label: string;
      count: number;
      printed: number;
      pending: number;
      downloaded: number;
      items: Participant[];
      perguruans: Map<string, number>;
    }
  >();

  const eventMap = new Map<
    string,
    {
      label: string;
      count: number;
      printed: number;
      pending: number;
      downloaded: number;
      withTtl: number;
      items: Participant[];
      perguruans: Map<string, number>;
    }
  >();

  for (const cert of certs) {
    const ctx = resolveCertificateMemberContext(cert, memberIndex);
    contextByKey.set(cert.barcodeKey, ctx);

    if (cert.isPrinted) printed += 1;
    if (cert.isDownloaded) downloaded += 1;
    if (cert.printQueueStatus === 'waiting') queue += 1;
    if (ctx.ttl) withTtl += 1;

    const pEntry = perguruanMap.get(ctx.perguruan) || {
      label: ctx.perguruan,
      count: 0,
      printed: 0,
      pending: 0,
      downloaded: 0,
      withTtl: 0,
      items: [],
    };
    pEntry.count += 1;
    if (cert.isPrinted) pEntry.printed += 1;
    else pEntry.pending += 1;
    if (cert.isDownloaded) pEntry.downloaded += 1;
    if (ctx.ttl) pEntry.withTtl += 1;
    pEntry.items.push(cert);
    perguruanMap.set(ctx.perguruan, pEntry);

    const rEntry = regionMap.get(ctx.regionLabel) || {
      label: ctx.regionLabel,
      count: 0,
      printed: 0,
      pending: 0,
      downloaded: 0,
      items: [],
      perguruans: new Map<string, number>(),
    };
    rEntry.count += 1;
    if (cert.isPrinted) rEntry.printed += 1;
    else rEntry.pending += 1;
    if (cert.isDownloaded) rEntry.downloaded += 1;
    rEntry.items.push(cert);
    rEntry.perguruans.set(ctx.perguruan, (rEntry.perguruans.get(ctx.perguruan) || 0) + 1);
    regionMap.set(ctx.regionLabel, rEntry);

    const eEntry = eventMap.get(ctx.eventLabel) || {
      label: ctx.eventLabel,
      count: 0,
      printed: 0,
      pending: 0,
      downloaded: 0,
      withTtl: 0,
      items: [],
      perguruans: new Map<string, number>(),
    };
    eEntry.count += 1;
    if (cert.isPrinted) eEntry.printed += 1;
    else eEntry.pending += 1;
    if (cert.isDownloaded) eEntry.downloaded += 1;
    if (ctx.ttl) eEntry.withTtl += 1;
    eEntry.items.push(cert);
    eEntry.perguruans.set(ctx.perguruan, (eEntry.perguruans.get(ctx.perguruan) || 0) + 1);
    eventMap.set(ctx.eventLabel, eEntry);
  }

  const perguruanDetails = [...perguruanMap.values()].sort(
    (a, b) => b.count - a.count || a.label.localeCompare(b.label)
  );

  const regionDetails: CertificateRegionDetail[] = [...regionMap.values()]
    .map((r) => ({
      label: r.label,
      count: r.count,
      printed: r.printed,
      pending: r.pending,
      downloaded: r.downloaded,
      items: r.items,
      perguruanBreakdown: [...r.perguruans.entries()]
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    }))
    .sort((a, b) => {
      const aEmpty = a.label === 'BELUM DIISI' || a.label === 'LAINNYA' ? 1 : 0;
      const bEmpty = b.label === 'BELUM DIISI' || b.label === 'LAINNYA' ? 1 : 0;
      if (aEmpty !== bEmpty) return aEmpty - bEmpty;
      return b.count - a.count || a.label.localeCompare(b.label);
    });

  const eventDetails: CertificateEventDetail[] = [...eventMap.values()]
    .map((e) => ({
      label: e.label,
      count: e.count,
      printed: e.printed,
      pending: e.pending,
      downloaded: e.downloaded,
      withTtl: e.withTtl,
      items: e.items,
      perguruanBreakdown: [...e.perguruans.entries()]
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    }))
    .sort((a, b) => {
      const aEmpty = a.label === EMPTY_EVENT_FOLDER_LABEL ? 1 : 0;
      const bEmpty = b.label === EMPTY_EVENT_FOLDER_LABEL ? 1 : 0;
      if (aEmpty !== bEmpty) return aEmpty - bEmpty;
      return b.count - a.count || a.label.localeCompare(b.label);
    });

  return {
    total: certs.length,
    printed,
    pending: Math.max(0, certs.length - printed),
    downloaded,
    queue,
    withTtl,
    perguruanDetails,
    regionDetails,
    eventDetails,
    contextByKey,
  };
}

export function groupCertificatesByLabel(
  certs: readonly Participant[],
  getLabel: (cert: Participant) => string
) {
  return groupItemsByLabel([...certs], getLabel);
}

import type { CsvForkiMemberInput, ForkiMemberInput, ForkiMemberStatus } from '../types';

export const FORKI_MAX_KEY_LEN = 64;
export const FORKI_MAX_ID_LEN = 64;
export const FORKI_MAX_NAME_LEN = 160;
export const FORKI_MAX_TTL_LEN = 160;
export const FORKI_MAX_ADDRESS_LEN = 240;
export const FORKI_MAX_PERGURUAN_LEN = 120;
export const FORKI_MAX_VALID_UNTIL_LEN = 80;
export const FORKI_MAX_PHOTO_CHARS = 300_000;
export const FORKI_MAX_PHOTO_URL_LEN = 500;
export const FORKI_MAX_NO_URUT = 999_999;
export const DEFAULT_FORKI_VALID_UNTIL = '30 DESEMBER 2028';

/**
 * 7-column export header structure matching FORKI Jepara spreadsheet + optional photo link.
 */
export const FORKI_EXPORT_HEADERS = [
  'No. Urut',
  'NAMA ATLET',
  'TEMPAT, TANGGAL LAHIR',
  'ALAMAT',
  'PERGURUAN',
  'No. Regestrasi',
  'Link Foto',
] as const;

/**
 * Initial 30 athlete rows supplied by Admin.
 * Only inserted into Firestore when Admin clicks the explicit import button.
 */
export const SAMPLE_FORKI_MEMBERS: CsvForkiMemberInput[] = [
  { noUrut: 1, name: 'ABID DAFFA PRADIPTA', ttl: 'JEPARA, 16 MEI 2013', address: 'SENDANG KALINYAMATAN JEPARA', perguruan: 'INKAI', memberId: 'A.2026120001' },
  { noUrut: 2, name: 'ABISEKA ASKA BRAMANTYA', ttl: 'JEPARA, 20 JULI 2020', address: 'JL. MAWAR INDAH NO.23 RT.005/RW.004, MULYOHAJO JEPARA', perguruan: 'INKAI', memberId: 'A.2026120002' },
  { noUrut: 3, name: 'ABIYYU HAMIZAN KURNIAWAN', ttl: 'JEPARA, 2 APRIL 2013', address: 'KALINYAMATAN', perguruan: 'INKAI', memberId: 'A.2026120003' },
  { noUrut: 4, name: 'ABQARY RASHEESARYA NARENDRA', ttl: 'JEPARA, 5 JULI 2015', address: 'BAWU 3/1 BATEALIT JEPARA', perguruan: 'INKANAS', memberId: 'A.2026120004' },
  { noUrut: 5, name: 'ABRISAM NUR FALAH', ttl: 'TANGERANG SELATAN, 02 AGUSTUS 2015', address: 'POTROYUDAN JEPARA, RT 002, RW 001 JEPARA', perguruan: 'LEMKARI', memberId: 'A.2026120005' },
  { noUrut: 6, name: 'ADAM NURIS SALAM', ttl: 'JEPARA, 5 APRIL 2011', address: 'KELET KELING JEPARA', perguruan: 'BKC', memberId: 'A.2026120006' },
  { noUrut: 7, name: 'ADEEVA AFSHEEN MYESHA', ttl: 'JEPARA, 14 DESEMBER 2015', address: 'PENGKOL RT 01/02 JEPARA', perguruan: 'INKANAS', memberId: 'A.2026120007' },
  { noUrut: 8, name: 'ADIBA KEYSHA ZAHRA YAHYA', ttl: 'JEPARA, 23 JANUARI 2016', address: 'DEMAAN RT 01 RW 03 JEPARA', perguruan: 'INKAI', memberId: 'A.2026120008' },
  { noUrut: 9, name: 'ADINDA SACHI ASHIBYAN', ttl: 'JEPARA, 19 DESEMBER 2016', address: 'MLONGGO, JEPARA', perguruan: 'INKAI', memberId: 'A.2026120009' },
  { noUrut: 10, name: 'ADISTY ALESHA PRAMONO', ttl: 'JEPARA, 18 AGUSTUS 2015', address: 'SENENAN RT 07 RW 03 TAHUNAN JEPARA', perguruan: 'INKAI', memberId: 'A.2026120010' },
  { noUrut: 11, name: 'ADZRA AYUDIA INARA', ttl: 'JEPARA, 22 OKTOBER 2016', address: 'KELET KELING JEPARA', perguruan: 'BKC', memberId: 'A.2026120011' },
  { noUrut: 12, name: 'AFITA ARSYA KHAIRANI', ttl: 'JEPARA, 3 SEPTEMBER 2015', address: 'MANTINGAN', perguruan: 'INKAI', memberId: 'A.2026120012' },
  { noUrut: 13, name: 'AFRIZAL NUR MAULANA', ttl: 'JEPARA, 10 MARET 2012', address: 'JL SEROJA 1 NO.22 RT 01 RW 06', perguruan: 'INKAI', memberId: 'A.2026120013' },
  { noUrut: 14, name: 'AHMAD KHALIFI AKBAR', ttl: 'JEPARA, 12 NOVEMBER 2015', address: 'KERSO, RT.10 RW.01', perguruan: 'INKANAS', memberId: 'A.2026120014' },
  { noUrut: 15, name: 'AHMAD LANANG MAULANA', ttl: 'JEPARA, 30 OKTOBER 2019', address: 'JERUKWANGI 03/07 BANGSRI JEPARA', perguruan: 'INKAI', memberId: 'A.2026120015' },
  { noUrut: 16, name: 'AHZA AIDAN AL ISLAMI', ttl: 'JEPARA, 9 DESEMBER 2016', address: 'DESA PEKALONGAN RT.01 RW.02 BATEALIT JEPARA', perguruan: 'INKANAS', memberId: 'A.2026120016' },
  { noUrut: 17, name: 'AIRIN RAMADHANI WIJAYANTO PUTRI', ttl: 'PATI, 22 JUNI 2017', address: 'DS.GELANG, RT 01 RW 02. KEC.KELING, KAB.JEPARA.JAWA TENGAH', perguruan: 'SHINDOKA', memberId: 'A.2026120017' },
  { noUrut: 18, name: 'AISABELLE GIOVANA MARANTI', ttl: 'JEPARA, 19 JANUARI 2014', address: 'JLN TAMAN SADEWA NO 314', perguruan: 'INKANAS', memberId: 'A.2026120018' },
  { noUrut: 19, name: 'AL CARROL DARBY AGRACIANO ADDAKHIL', ttl: 'JEPARA, 25 MARET 2010', address: 'BANGSRI, JEPARA', perguruan: 'INKAI', memberId: 'A.2026120019' },
  { noUrut: 20, name: 'ALAMGIR ABRISAM YAHYA', ttl: 'JEPARA, 24 OKTOBER 2015', address: 'MLONGGO', perguruan: 'INKANAS', memberId: 'A.2026120020' },
  { noUrut: 21, name: 'ALEX AURELIA AL FAIRUS', ttl: 'JEPARA, 13 APRIL 2010', address: 'KEDUNG LEPET RT02/04', perguruan: 'INKANAS', memberId: 'A.2026120021' },
  { noUrut: 22, name: 'ALIF KHOIRUDIN', ttl: 'JEPARA, 11 SEPTEMBER 2016', address: 'BRANTAK SEKARJATI RT 007 RW 001 KEC. WELAHAN KAB.JEPARA', perguruan: 'INKAI', memberId: 'A.2026120022' },
  { noUrut: 23, name: 'ALISHA AZAILA AZURA', ttl: 'JEPARA 20 APRIL 2015', address: 'BANGSRI RT 02 RW 17', perguruan: 'INKAI', memberId: 'A.2026120023' },
  { noUrut: 24, name: 'ALTHAF ARGANI PUTRA', ttl: '10 NOVEMBER 2016', address: 'KAUMAN JEPARA RT 0032 RW 002', perguruan: 'INKAI', memberId: 'A.2026120024' },
  { noUrut: 25, name: 'ALVARO DWI PRASETYA', ttl: 'JEPARA 5 NOVEMBER 2012', address: 'BANDENGAN RT 13 RW 04 JEPARA', perguruan: 'LEMKARI', memberId: 'A.2026120025' },
  { noUrut: 26, name: 'ALYA SAFITRI', ttl: 'JEPARA, 7 JANUARI 2010', address: 'DK. MLANGAN RT 02 RW 01 KEC. NALUMSARI KAB. JEPARA', perguruan: 'INKANAS', memberId: 'A.2026120026' },
  { noUrut: 27, name: 'AMIRA ZERINA FALISHA', ttl: 'JEPARA, 25 AGUSTUS 2015', address: 'KUWASEN RT 02 RW 01 JEPARA', perguruan: 'INKAI', memberId: 'A.2026120027' },
  { noUrut: 28, name: 'ANDELIN DINA PRAMESWARI', ttl: 'JEPARA, 2 AGUSTUS 2017', address: 'DS CLERING RT 02 / RW 01. KEC. DONOROJO. KAB. JEPARA', perguruan: 'LEMKARI', memberId: 'A.2026120028' },
  { noUrut: 29, name: 'ANGELINA ROHMA', ttl: 'JEPARA, 28 MARET 2014', address: 'KRASAK BANGSRI RT 004 RW 17', perguruan: 'INKAI', memberId: 'A.2026120029' },
  { noUrut: 30, name: 'ANINDYA DANU PUTRA', ttl: 'JEPARA, 28 JULI 2010', address: 'BONDO RT 03 RW 03', perguruan: 'INKAI', memberId: 'A.2026120030' },
];

export const SAMPLE_FORKI_MEMBER: CsvForkiMemberInput = SAMPLE_FORKI_MEMBERS[0];

/**
 * Normalize a raw No. Regestrasi / Kode ID (e.g. "A.2026120001") into a safe Firestore document key
 * matching `^[A-Z0-9_-]+$` while keeping the original `memberId` for display on the card.
 */
export function normalizeForkiMemberKey(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, FORKI_MAX_KEY_LEN);
}

/**
 * Clean display No. Regestrasi while preserving dots, dashes, and alphanumeric characters.
 */
export function normalizeForkiMemberDisplayId(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .slice(0, FORKI_MAX_ID_LEN);
}

export function normalizeNoUrut(raw: unknown, fallback = 0): number {
  const safeFallback = Number.isFinite(fallback)
    ? Math.max(0, Math.min(FORKI_MAX_NO_URUT, Math.floor(fallback)))
    : 0;

  if (raw === null || raw === undefined) return safeFallback;

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return safeFallback;
    return Math.min(FORKI_MAX_NO_URUT, Math.floor(raw));
  }

  const trimmed = String(raw).trim();
  if (!trimmed) return safeFallback;

  // Strip safe leading serial labels ("No. 7", "Nomor 12", "#5") and trailing dot ("7.")
  const cleaned = trimmed
    .replace(/^(?:no(?:mor|mer)?\.?\s*|#\s*)/i, '')
    .replace(/\.$/, '')
    .trim();

  if (!cleaned) return safeFallback;

  // Reject registration IDs or mixed alphanumeric codes (e.g. "A.2026120001")
  if (/[a-df-z_]/i.test(cleaned)) return safeFallback;

  // Thousands separator formatted integers ("1.000", "1,250", "12.345")
  if (/^\d{1,3}(?:\.\d{3})+$/.test(cleaned) || /^\d{1,3}(?:,\d{3})+$/.test(cleaned)) {
    const parsed = Number.parseInt(cleaned.replace(/[.,]/g, ''), 10);
    return Number.isFinite(parsed) && parsed >= 0
      ? Math.min(FORKI_MAX_NO_URUT, parsed)
      : safeFallback;
  }

  // Scientific notation or decimal floats from Excel ("1.0", "12.00", "1,0", "1e+1")
  const decimalCandidate = cleaned.replace(',', '.');
  if (/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(decimalCandidate)) {
    const num = Number(decimalCandidate);
    if (!Number.isFinite(num) || num < 0) return safeFallback;
    return Math.min(FORKI_MAX_NO_URUT, Math.floor(num));
  }

  // Strict pure integer fallback only if no letters/separators remain
  if (/^\d+$/.test(cleaned)) {
    const parsed = Number.parseInt(cleaned, 10);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return Math.min(FORKI_MAX_NO_URUT, parsed);
    }
  }

  return safeFallback;
}

/**
 * Detect legacy records whose sequence numbers were accidentally imported as multiples of 10
 * (e.g. 10, 20, 30, ... when old Excel float values like "1.0", "2.0" had dots stripped).
 */
export function isLikelyTenMultipliedSequence(items: Array<{ noUrut: number }>): boolean {
  const positives = items
    .map((item) => item.noUrut)
    .filter((n) => Number.isFinite(n) && n > 0);
  if (positives.length < 3) return false;
  return positives.every((n) => n % 10 === 0);
}

/**
 * Compute minimal sequential 1..N updates preserving the input list order.
 * Only items whose `noUrut` differs from `index + 1` are returned.
 */
export function computeSequentialNoUrutUpdates(
  items: Array<{ memberKey: string; noUrut: number }>
): Array<{ memberKey: string; nextNoUrut: number }> {
  const updates: Array<{ memberKey: string; nextNoUrut: number }> = [];
  for (let idx = 0; idx < items.length; idx += 1) {
    const target = Math.min(FORKI_MAX_NO_URUT, idx + 1);
    if (items[idx].noUrut !== target) {
      updates.push({ memberKey: items[idx].memberKey, nextNoUrut: target });
    }
  }
  return updates;
}

export function normalizeForkiStatus(raw: unknown): ForkiMemberStatus {
  const val = String(raw || '')
    .trim()
    .toLowerCase();
  if (val === 'nonaktif' || val === 'inactive' || val === 'tidak aktif' || val === '0') {
    return 'nonaktif';
  }
  return 'aktif';
}

const MONTH_NAME_MAP: Record<string, number> = {
  januari: 0,
  jan: 0,
  january: 0,
  februari: 1,
  pebruari: 1,
  feb: 1,
  february: 1,
  maret: 2,
  mar: 2,
  march: 2,
  april: 3,
  apr: 3,
  mei: 4,
  may: 4,
  juni: 5,
  jun: 5,
  june: 5,
  juli: 6,
  jul: 6,
  july: 6,
  agustus: 7,
  agu: 7,
  agt: 7,
  aug: 7,
  august: 7,
  september: 8,
  sep: 8,
  sept: 8,
  oktober: 9,
  okt: 9,
  oct: 9,
  october: 9,
  november: 10,
  nopember: 10,
  nov: 10,
  nop: 10,
  desember: 11,
  des: 11,
  dec: 11,
  december: 11,
};

function makeSafeEndOfDay(year: number, monthIndex: number, day: number): Date | null {
  if (!Number.isFinite(year) || year < 1900 || year > 2200) return null;
  if (!Number.isFinite(monthIndex) || monthIndex < 0 || monthIndex > 11) return null;
  const maxDay = new Date(year, monthIndex + 1, 0).getDate();
  if (!Number.isFinite(day) || day < 1 || day > maxDay) return null;
  return new Date(year, monthIndex, day, 23, 59, 59, 999);
}

/**
 * Parse MASA BERLAKU text (e.g. "30 DESEMBER 2028", "01 JANUARI 2025", "2026-12-31",
 * "31/12/2026", or "DESEMBER 2026") into a local Date set to end-of-day.
 */
export function parseForkiValidUntilDate(raw: unknown): Date | null {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!cleaned || cleaned === '-') return null;

  // 1. ISO YYYY-MM-DD (or YYYY/MM/DD)
  const isoMatch = cleaned.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:$|[\sT])/);
  if (isoMatch) {
    return makeSafeEndOfDay(
      Number(isoMatch[1]),
      Number(isoMatch[2]) - 1,
      Number(isoMatch[3])
    );
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY
  const dmyNumMatch = cleaned.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyNumMatch) {
    return makeSafeEndOfDay(
      Number(dmyNumMatch[3]),
      Number(dmyNumMatch[2]) - 1,
      Number(dmyNumMatch[1])
    );
  }

  // 3. "DD MONTH YYYY" (e.g. "30 DESEMBER 2028", "5 Mei 2024")
  const dmyTextMatch = cleaned.match(/^(\d{1,2})[\s.,-]+([A-Za-z]+)[\s.,-]+(\d{4})$/);
  if (dmyTextMatch) {
    const monthIndex = MONTH_NAME_MAP[dmyTextMatch[2].toLowerCase()];
    if (monthIndex !== undefined) {
      return makeSafeEndOfDay(Number(dmyTextMatch[3]), monthIndex, Number(dmyTextMatch[1]));
    }
  }

  // 4. "MONTH YYYY" (e.g. "DESEMBER 2025") -> last day of that month
  const myTextMatch = cleaned.match(/^([A-Za-z]+)[\s.,-]+(\d{4})$/);
  if (myTextMatch) {
    const monthIndex = MONTH_NAME_MAP[myTextMatch[1].toLowerCase()];
    if (monthIndex !== undefined) {
      const yr = Number(myTextMatch[2]);
      const lastDay = new Date(yr, monthIndex + 1, 0).getDate();
      return makeSafeEndOfDay(yr, monthIndex, lastDay);
    }
  }

  return null;
}

const INDONESIAN_MONTH_NAMES_UPPER = [
  'JANUARI',
  'FEBRUARI',
  'MARET',
  'APRIL',
  'MEI',
  'JUNI',
  'JULI',
  'AGUSTUS',
  'SEPTEMBER',
  'OKTOBER',
  'NOVEMBER',
  'DESEMBER',
] as const;

/**
 * Convert an HTML date input string ("YYYY-MM-DD") to official Indonesian uppercase format
 * (e.g. "2028-12-30" -> "30 DESEMBER 2028").
 */
export function formatForkiValidUntilFromIso(isoDate: string): string {
  const match = String(isoDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const validated = makeSafeEndOfDay(year, monthIdx, day);
  if (!validated) return '';
  const monthName = INDONESIAN_MONTH_NAMES_UPPER[monthIdx];
  return `${day} ${monthName} ${year}`;
}

/**
 * Convert any supported MASA BERLAKU text into "YYYY-MM-DD" for `<input type="date" />`.
 */
export function toIsoDateFromForkiValidUntil(raw: unknown): string {
  const parsed = parseForkiValidUntilDate(raw);
  if (!parsed) return '';
  const yyyy = String(parsed.getFullYear()).padStart(4, '0');
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Add `years` to an ISO date ("YYYY-MM-DD"), clamping Feb 29 cleanly to Feb 28 on non-leap years.
 */
export function addYearsToIsoDate(isoDate: string, years: number): string {
  const baseMatch = String(isoDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const now = new Date();
  const baseYear = baseMatch ? Number(baseMatch[1]) : now.getFullYear();
  const baseMonthIdx = baseMatch ? Number(baseMatch[2]) - 1 : now.getMonth();
  const baseDay = baseMatch ? Number(baseMatch[3]) : now.getDate();
  const targetYear = Math.min(2200, Math.max(1900, baseYear + Math.trunc(years)));
  const maxDay = new Date(targetYear, baseMonthIdx + 1, 0).getDate();
  const clampedDay = Math.min(baseDay, maxDay);
  return `${String(targetYear).padStart(4, '0')}-${String(baseMonthIdx + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

/**
 * Returns true strictly after the validUntil calendar day has passed relative to referenceDate.
 */
export function isForkiMemberExpired(
  validUntil: unknown,
  referenceDate: Date = new Date()
): boolean {
  const expiryEndOfDay = parseForkiValidUntilDate(validUntil);
  if (!expiryEndOfDay) return false;
  const refStartOfDay = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
    0,
    0,
    0,
    0
  );
  return expiryEndOfDay.getTime() < refStartOfDay.getTime();
}

export function getEffectiveForkiStatus(
  member: { status?: ForkiMemberStatus; validUntil?: string },
  referenceDate: Date = new Date()
): ForkiMemberStatus {
  if (member.status === 'nonaktif') return 'nonaktif';
  if (isForkiMemberExpired(member.validUntil, referenceDate)) return 'nonaktif';
  return 'aktif';
}

export interface ForkiStatusInfo {
  effectiveStatus: ForkiMemberStatus;
  isExpired: boolean;
  isManualInactive: boolean;
  shortLabel: 'Aktif' | 'Tidak Aktif';
  detailLabel: string;
}

export function getForkiStatusInfo(
  member: { status?: ForkiMemberStatus; validUntil?: string },
  referenceDate: Date = new Date()
): ForkiStatusInfo {
  const isExpired = isForkiMemberExpired(member.validUntil, referenceDate);
  const isManualInactive = member.status === 'nonaktif';
  if (!isExpired && !isManualInactive) {
    return {
      effectiveStatus: 'aktif',
      isExpired: false,
      isManualInactive: false,
      shortLabel: 'Aktif',
      detailLabel: 'Aktif',
    };
  }
  return {
    effectiveStatus: 'nonaktif',
    isExpired,
    isManualInactive,
    shortLabel: 'Tidak Aktif',
    detailLabel: isExpired
      ? 'Tidak Aktif (Masa berlaku habis)'
      : 'Tidak Aktif (Dinonaktifkan)',
  };
}

export function cleanTextSpaces(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Normalize and validate an optional external member photo URL.
 * Only allows http:// and https:// URLs (rejects javascript:, data:, etc.)
 * and automatically converts Google Drive share links to direct thumbnail URLs.
 */
export function normalizeForkiPhotoUrl(raw: unknown): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  if (/\s/.test(trimmed)) return '';

  // Auto-convert Google Drive sharing links to direct image thumbnail URL
  let candidate = trimmed;
  const driveFileMatch = candidate.match(
    /^https?:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{10,80})(?:[/?#]|$)/i
  );
  if (driveFileMatch?.[1]) {
    candidate = `https://drive.google.com/thumbnail?id=${driveFileMatch[1]}&sz=w600`;
  } else {
    const driveIdMatch = candidate.match(
      /^https?:\/\/drive\.google\.com\/(?:open|uc)\?[^#]*\bid=([A-Za-z0-9_-]{10,80})(?:&|$)/i
    );
    if (driveIdMatch?.[1]) {
      candidate = `https://drive.google.com/thumbnail?id=${driveIdMatch[1]}&sz=w600`;
    }
  }

  if (candidate.length > FORKI_MAX_PHOTO_URL_LEN) return '';
  if (!/^https?:\/\/[^\s]+$/i.test(candidate)) return '';

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (!parsed.hostname) return '';
  } catch {
    return '';
  }

  return candidate;
}

export function memberHasAnyPhoto(member: {
  hasPhoto?: boolean;
  photoUrl?: string;
  photoDataUrl?: string | null;
}): boolean {
  return Boolean(
    member.hasPhoto ||
      (member.photoDataUrl && member.photoDataUrl.length > 0) ||
      (member.photoUrl && normalizeForkiPhotoUrl(member.photoUrl))
  );
}

export interface NormalizedForkiMemberFields {
  noUrut: number;
  memberKey: string;
  memberId: string;
  name: string;
  nameLower: string;
  ttl: string;
  address: string;
  perguruan: string;
  validUntil: string;
  status: ForkiMemberStatus;
  photoUrl: string;
}

export function validateForkiMemberInput(input: ForkiMemberInput): {
  ok: boolean;
  error?: string;
  data?: NormalizedForkiMemberFields;
} {
  const noUrut = normalizeNoUrut(input.noUrut, 0);
  const memberId = normalizeForkiMemberDisplayId(input.memberId);
  const memberKey = normalizeForkiMemberKey(memberId);
  const name = cleanTextSpaces(input.name, FORKI_MAX_NAME_LEN).toUpperCase();
  const ttl = cleanTextSpaces(input.ttl, FORKI_MAX_TTL_LEN);
  const address = cleanTextSpaces(input.address, FORKI_MAX_ADDRESS_LEN);
  const perguruan = cleanTextSpaces(input.perguruan, FORKI_MAX_PERGURUAN_LEN).toUpperCase();
  const validUntil =
    cleanTextSpaces(input.validUntil, FORKI_MAX_VALID_UNTIL_LEN).toUpperCase() ||
    DEFAULT_FORKI_VALID_UNTIL;
  const status = input.status === 'nonaktif' ? 'nonaktif' : 'aktif';
  const rawPhotoUrl = String(input.photoUrl ?? '').trim();
  const photoUrl = rawPhotoUrl ? normalizeForkiPhotoUrl(rawPhotoUrl) : '';

  if (!memberId || !memberKey) {
    return { ok: false, error: 'No. Regestrasi / Kode ID wajib diisi (contoh: A.2026120001).' };
  }
  if (!/^[A-Z0-9_-]+$/.test(memberKey)) {
    return { ok: false, error: 'No. Regestrasi hanya boleh berisi huruf, angka, titik, atau garis.' };
  }
  if (!name) {
    return { ok: false, error: 'Nama Atlet wajib diisi.' };
  }
  if (rawPhotoUrl && !photoUrl) {
    return {
      ok: false,
      error: `Link Foto harus berupa URL http:// atau https:// yang valid (maks. ${FORKI_MAX_PHOTO_URL_LEN} karakter).`,
    };
  }
  if (input.photoDataUrl && input.photoDataUrl.length > FORKI_MAX_PHOTO_CHARS) {
    return { ok: false, error: 'Ukuran foto terlalu besar. Gunakan foto yang lebih kecil.' };
  }

  return {
    ok: true,
    data: {
      noUrut,
      memberKey,
      memberId,
      name,
      nameLower: name.toLowerCase(),
      ttl,
      address,
      perguruan,
      validUntil,
      status,
      photoUrl,
    },
  };
}

function normalizeHeaderKey(key: string): string {
  // Collapse multi-line Excel headers & drop parenthetical instructions / "Contoh : ..."
  const firstLine = key.split(/[\r\n]+/)[0] || key;
  return firstLine
    .replace(/\(.*?\)/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Map a flexible CSV/TSV object (supports exact multi-line FORKI Jepara Excel headers,
 * tab-separated paste, and both "No. Regestrasi" and "No. Registrasi").
 */
export function mapForkiCsvRow(
  rawRow: Record<string, unknown>,
  rowIndex = 0
): CsvForkiMemberInput | null {
  const normalized: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawRow)) {
    const cleanKey = normalizeHeaderKey(k);
    if (cleanKey && !(cleanKey in normalized)) {
      normalized[cleanKey] = String(v ?? '').trim();
    }
  }

  const pick = (keys: string[]): string => {
    for (const k of keys) {
      if (normalized[k]) return normalized[k];
    }
    for (const [nk, val] of Object.entries(normalized)) {
      if (val && keys.some((prefix) => nk.startsWith(prefix))) {
        return val;
      }
    }
    return '';
  };

  const NO_URUT_EXACT_KEYS = [
    'nourut',
    'nomorurut',
    'nomerurut',
    'urut',
    'no',
    'nomor',
    'nomer',
    'noatlet',
    'num',
    'number',
    'seq',
    'index',
  ];

  // Never prefix-match "no"/"nomor" because it would collide with "No. Regestrasi", "No. HP", etc.
  const pickNoUrutRaw = (): string => {
    for (const k of NO_URUT_EXACT_KEYS) {
      if (k in normalized) {
        return normalized[k];
      }
    }
    for (const [rawKey, val] of Object.entries(rawRow)) {
      const stripped = rawKey.split(/[\r\n]+/)[0].trim();
      if (stripped === '#' || stripped.toLowerCase() === 'no.#') {
        return String(val ?? '').trim();
      }
    }
    return '';
  };

  const memberId = pick([
    'noregestrasi',
    'noregistrasi',
    'regestrasi',
    'registrasi',
    'kodeid',
    'idanggota',
    'memberid',
    'noanggota',
    'barcode',
    'id',
    'kode',
  ]);
  const name = pick(['namaatlet', 'namalengkap', 'nama', 'name', 'fullname']);
  if (!memberId || !name) return null;

  const noUrutRaw = pickNoUrutRaw();

  const rawPhotoUrl = pick([
    'linkfoto',
    'urlfoto',
    'fotourl',
    'photourl',
    'linkphoto',
    'urlphoto',
    'linkgambar',
    'urlgambar',
    'foto',
    'photo',
    'gdrive',
  ]);
  const photoUrl = normalizeForkiPhotoUrl(rawPhotoUrl);

  const combinedMemberTtl = pick([
    'tempattanggallahir',
    'tempatlahirtanggallahir',
    'tempatlahirtgllahir',
    'tempatdantanggallahir',
    'tempattgllahir',
    'tmpttgllahir',
    'ttl',
    'birth',
  ]);
  const splitMemberPlace = pick(['tempatlahir', 'kotalahir', 'tempatkelahiran']);
  const splitMemberDate = pick(['tanggallahir', 'tgllahir', 'tglkelahiran', 'dob']);
  const rawMemberTtl =
    combinedMemberTtl || [splitMemberPlace, splitMemberDate].filter(Boolean).join(', ');

  return {
    noUrut: normalizeNoUrut(noUrutRaw, rowIndex + 1),
    memberId: normalizeForkiMemberDisplayId(memberId),
    name: cleanTextSpaces(name, FORKI_MAX_NAME_LEN).toUpperCase(),
    ttl: cleanTextSpaces(rawMemberTtl, FORKI_MAX_TTL_LEN),
    address: cleanTextSpaces(pick(['alamat', 'address', 'domisili']), FORKI_MAX_ADDRESS_LEN),
    perguruan: cleanTextSpaces(
      pick(['perguruan', 'dojo', 'aliran', 'klub', 'instansi']),
      FORKI_MAX_PERGURUAN_LEN
    ).toUpperCase(),
    validUntil:
      cleanTextSpaces(
        pick(['masaberlaku', 'berlakusampai', 'validuntil', 'expired', 'exp']),
        FORKI_MAX_VALID_UNTIL_LEN
      ).toUpperCase() || DEFAULT_FORKI_VALID_UNTIL,
    status: normalizeForkiStatus(pick(['status', 'keaktifan'])),
    ...(photoUrl ? { photoUrl } : {}),
  };
}

/**
 * Official 16 Kecamatan in Kabupaten Jepara (specific kecamatan checked before generic "JEPARA").
 */
export const SPECIFIC_JEPARA_KECAMATAN = [
  'KALINYAMATAN',
  'KARIMUNJAWA',
  'PAKIS AJI',
  'PECANGAAN',
  'NALUMSARI',
  'BATEALIT',
  'DONOROJO',
  'BANGSRI',
  'KEMBANG',
  'MLONGGO',
  'TAHUNAN',
  'WELAHAN',
  'KELING',
  'KEDUNG',
  'MAYONG',
] as const;

const DESA_TO_KECAMATAN: Array<[string, string]> = [
  ['MULYOHARJO', 'JEPARA'],
  ['MULYOHAJO', 'JEPARA'],
  ['POTROYUDAN', 'JEPARA'],
  ['PENGKOL', 'JEPARA'],
  ['DEMAAN', 'JEPARA'],
  ['KAUMAN', 'JEPARA'],
  ['KUWASEN', 'JEPARA'],
  ['BANDENGAN', 'JEPARA'],
  ['PANGGANG', 'JEPARA'],
  ['BAPANGAN', 'JEPARA'],
  ['SARIPAN', 'JEPARA'],
  ['UJUNGBATU', 'JEPARA'],
  ['JOBOKUTO', 'JEPARA'],
  ['SENENAN', 'TAHUNAN'],
  ['MANTINGAN', 'TAHUNAN'],
  ['PEKALONGAN', 'BATEALIT'],
  ['BAWU', 'BATEALIT'],
  ['JERUKWANGI', 'BANGSRI'],
  ['KRASAK', 'BANGSRI'],
  ['BONDO', 'BANGSRI'],
  ['SENDANG', 'KALINYAMATAN'],
  ['KELET', 'KELING'],
  ['GELANG', 'KELING'],
  ['CLERING', 'DONOROJO'],
  ['BRANTAK', 'WELAHAN'],
  ['MLANGAN', 'NALUMSARI'],
  ['KERSO', 'KEDUNG'],
  ['KEDUNG LEPET', 'KEDUNG'],
];

/**
 * Infer Kabupaten Jepara kecamatan (or region) from an athlete's free-text ALAMAT field.
 */
export function extractKecamatan(address: string): string {
  const upper = String(address || '')
    .toUpperCase()
    .replace(/[.,/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!upper) return 'BELUM DIISI';

  // 1. Explicit "KEC ..." or "KECAMATAN ..."
  const explicitMatch = upper.match(/\b(?:KECAMATAN|KEC)\s+([A-Z]+(?:\s+AJI)?)\b/);
  if (explicitMatch && explicitMatch[1]) {
    const candidate = explicitMatch[1].trim();
    if (candidate !== 'KAB' && candidate !== 'JAWA') {
      if (candidate === 'PAKIS') return 'PAKIS AJI';
      return candidate;
    }
  }

  // 2. Match specific Jepara kecamatan (before checking generic "JEPARA")
  for (const kec of SPECIFIC_JEPARA_KECAMATAN) {
    const pattern = new RegExp(`\\b${kec.replace(/\s+/g, '\\s*')}\\b`);
    if (pattern.test(upper)) {
      return kec;
    }
  }

  // 3. Match known desa / kelurahan names
  for (const [desa, kec] of DESA_TO_KECAMATAN) {
    if (upper.includes(desa)) {
      return kec;
    }
  }

  // 4. Generic Jepara (city center / Kec. Jepara)
  if (/\bJEPARA\b/.test(upper)) {
    return 'JEPARA';
  }

  return 'LAINNYA';
}

export interface MemberGroupBucket<T> {
  label: string;
  count: number;
  items: T[];
}

export function groupItemsByLabel<T>(
  items: T[],
  getLabel: (item: T) => string
): MemberGroupBucket<T>[] {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const raw = String(getLabel(item) || '').trim().toUpperCase();
    const label = raw || 'LAINNYA';
    const existing = map.get(label);
    if (existing) {
      existing.push(item);
    } else {
      map.set(label, [item]);
    }
  }
  return [...map.entries()]
    .map(([label, list]) => ({ label, count: list.length, items: list }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.label.localeCompare(b.label);
    });
}


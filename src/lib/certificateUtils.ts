import type { CsvParticipantInput, Participant } from '../types';

/**
 * 9-column header list for Data Sertifikat Excel/CSV export & import template,
 * aligned with database fields and uploaded UKT/Ijazah spreadsheets.
 */
export const CERTIFICATE_EXPORT_HEADERS = [
  'Nomor Sertifikat / Ijazah',
  'Nama Peserta',
  'Tempat / Tanggal Lahir',
  'Pengcab / Instansi',
  'Sabuk / Kategori',
  'Kyu / Predikat',
  'Tanggal Ujian / Event',
  'Dikeluarkan / Penyelenggara',
  'Kode / Barcode',
] as const;

export function normalizePersonNameKey(name?: string | null): string {
  return String(name ?? '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Punctuation-tolerant canonical name key for cross-matching Data Anggota & Data Sertifikat
 * even when spreadsheets differ by dots, commas, apostrophes, hyphens, zero-width chars, or multiple spaces.
 */
export function normalizePersonNameCanonical(name?: string | null): string {
  return String(name ?? '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .toLowerCase()
    .replace(/[.,'`’"_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildMemberTtlMap(
  members: Array<{ name?: string | null; nameLower?: string | null; ttl?: string | null }>
): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of members) {
    const cleanTtl = cleanCell(m.ttl, 160);
    if (!cleanTtl) continue;
    const rawName = m.name || m.nameLower || '';
    const key = normalizePersonNameKey(m.nameLower || m.name);
    if (key && !map.has(key)) {
      map.set(key, cleanTtl);
    }
    const canonical = normalizePersonNameCanonical(rawName);
    if (canonical && !map.has(canonical)) {
      map.set(canonical, cleanTtl);
    }
  }
  return map;
}

export function enrichParticipantWithMemberTtl<
  T extends { name?: string; nameLower?: string; ttl?: string }
>(
  item: T,
  ttlSource: ReadonlyMap<string, string> | Record<string, string>
): T {
  const existingTtl = cleanCell(item.ttl, 160);
  if (existingTtl) return item;
  const rawName = item.nameLower || item.name;
  const exactKey = normalizePersonNameKey(rawName);
  const canonicalKey = normalizePersonNameCanonical(item.name || item.nameLower);
  if (!exactKey && !canonicalKey) return item;
  const readMap = (k: string): string | undefined => {
    if (!k) return undefined;
    return typeof (ttlSource as ReadonlyMap<string, string>).get === 'function'
      ? (ttlSource as ReadonlyMap<string, string>).get(k)
      : (ttlSource as Record<string, string>)[k];
  };
  const memberTtl = readMap(exactKey) || readMap(canonicalKey);
  if (!memberTtl) return item;
  return {
    ...item,
    ttl: memberTtl,
  };
}

export function enrichParticipantsWithMemberTtl<
  T extends { name?: string; nameLower?: string; ttl?: string }
>(
  items: T[],
  ttlSource: ReadonlyMap<string, string> | Record<string, string>
): T[] {
  const hasEntries =
    typeof (ttlSource as ReadonlyMap<string, string>).get === 'function'
      ? (ttlSource as ReadonlyMap<string, string>).size > 0
      : Object.keys(ttlSource).length > 0;
  if (!hasEntries || items.length === 0) return items;
  return items.map((item) => enrichParticipantWithMemberTtl(item, ttlSource));
}

function normalizeCertHeaderKey(key: string): string {
  const firstLine = key.split(/[\r\n]+/)[0] || key;
  return firstLine
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\(.*?\)/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Collapses multi-line Excel headers (e.g. "Tempat /\nTanggal Lahir") into one key
 * while dropping example/instruction suffixes starting with "Contoh:" / "Misal:".
 */
function normalizeCertHeaderFullKey(key: string): string {
  const collapsed = key
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\b(?:contoh|example|misal|format)\s*[:=-].*$/i, '')
    .replace(/\(.*?\)/g, '');
  return collapsed.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function cleanCell(raw: unknown, maxLen = 240): string {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Resolve the effective barcode/QR value for a certificate record.
 * Prioritizes Certificate Number as requested ("Kode barcode sertifikat diambilkan dari Nomor sertifikat").
 */
export function resolveCertificateBarcodeValue(p: {
  certificateNumber?: string;
  barcode?: string;
  barcodeKey?: string;
}): string {
  return (
    cleanCell(p.certificateNumber, 160) ||
    cleanCell(p.barcode, 120) ||
    cleanCell(p.barcodeKey, 120)
  );
}

const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

/**
 * Converts Excel date serial numbers (e.g., 46364) or ISO dates (YYYY-MM-DD)
 * when found in explicit date columns. Leaves normal text dates ("8 Desember 2026") untouched.
 */
function formatExcelDateIfSerial(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // ISO date: 2014-05-15 or 2014-05-15T00:00:00
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[\sT])/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]) - 1;
    const day = Number(isoMatch[3]);
    if (year >= 1900 && year <= 2150 && month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return `${day} ${INDONESIAN_MONTHS[month]} ${year}`;
    }
  }

  if (!/^\d{1,5}(?:\.\d+)?$/.test(trimmed)) return trimmed;
  const serial = Number(trimmed);
  if (!Number.isFinite(serial) || serial < 1 || serial > 80000) return trimmed;
  // Require at least 4 digits so accidental small numbers aren't turned into 1900s dates
  if (serial < 1000) return trimmed;
  // Excel epoch (1899-12-30 UTC handles the 1900 leap-year bug)
  const utcMs = Math.round((serial - 25569) * 86400 * 1000);
  const d = new Date(utcMs);
  if (Number.isNaN(d.getTime())) return trimmed;
  return `${d.getUTCDate()} ${INDONESIAN_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/**
 * Normalizes a TTL cell value (e.g. "42908", "Tegal, 41774", "PATI, 2017-06-22", or "2014-05-15")
 * while keeping normal text like "JEPARA, 14 JUNI 2011" untouched.
 */
export function normalizeTtlValue(raw: string): string {
  const cleaned = cleanCell(raw, 160);
  if (!cleaned) return '';

  // Pure Excel serial (5 digits) or pure ISO date
  if (/^\d{5}(?:\.\d+)?$/.test(cleaned) || /^\d{4}-\d{1,2}-\d{1,2}(?:$|[\sT])/.test(cleaned)) {
    return formatExcelDateIfSerial(cleaned);
  }

  // "Kota, 41774" (strictly 5-digit serial after comma/separator so 4-digit years stay untouched)
  const trailingSerial = cleaned.match(/^(.+?)[,;/-]\s*(\d{5}(?:\.\d+)?)$/);
  if (trailingSerial) {
    const place = trailingSerial[1].trim();
    const num = Number(trailingSerial[2]);
    if (Number.isFinite(num) && num >= 20000 && num <= 80000) {
      return `${place}, ${formatExcelDateIfSerial(trailingSerial[2])}`;
    }
  }

  // "Kota, 2014-05-15"
  const trailingIso = cleaned.match(/^(.+?)[,;]\s*(\d{4}-\d{1,2}-\d{1,2})(?:$|[\sT].*)$/);
  if (trailingIso) {
    const place = trailingIso[1].trim();
    const formattedDate = formatExcelDateIfSerial(trailingIso[2]);
    if (formattedDate !== trailingIso[2]) {
      return `${place}, ${formattedDate}`;
    }
  }

  return cleaned;
}

/**
 * Flexible mapper for CSV/Excel certificate import rows.
 * Supports:
 * 1) Standard 9-column certificate/competition headers (Indonesian & English)
 * 2) UKT / Ijazah karate exam headers (No, Nomor Ijazah, Nama, Tempat Tanggal Lahir,
 *    Alamat, Tanggal Ujian, Pengcab, Sabuk, Kyu, Dikeluarkan, Pada Tanggal)
 * 3) Multi-line Excel headers (e.g. "Tempat /\nTanggal Lahir") and common abbreviations
 */
export function mapCertificateSpreadsheetRow(
  rawRow: Record<string, unknown>
): CsvParticipantInput | null {
  const normalized: Record<string, string> = {};
  const normalizedFull: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawRow)) {
    const val = cleanCell(v, 240);
    const fullKey = normalizeCertHeaderFullKey(k);
    if (fullKey && !(fullKey in normalizedFull)) {
      normalizedFull[fullKey] = val;
    }
    const cleanKey = normalizeCertHeaderKey(k);
    if (cleanKey && !(cleanKey in normalized)) {
      normalized[cleanKey] = val;
    }
  }

  const pickFrom = (
    dict: Record<string, string>,
    keys: string[],
    allowPrefix: boolean
  ): string => {
    for (const k of keys) {
      if (dict[k]) return dict[k];
    }
    if (!allowPrefix) return '';
    for (const [nk, val] of Object.entries(dict)) {
      if (val && keys.some((prefix) => nk.startsWith(prefix))) {
        return val;
      }
    }
    return '';
  };

  const pick = (keys: string[], allowPrefix = true): string => {
    return pickFrom(normalized, keys, allowPrefix) || pickFrom(normalizedFull, keys, allowPrefix);
  };

  const pickFullFirst = (keys: string[], allowPrefix = true): string => {
    return pickFrom(normalizedFull, keys, allowPrefix) || pickFrom(normalized, keys, allowPrefix);
  };

  const name = pick(['namapeserta', 'namalengkap', 'nama', 'name', 'fullname', 'participant']);
  const certificateNumber = pick([
    'nomorsertifikatijazah',
    'nomorsertifikat',
    'nosertifikat',
    'nomorijazah',
    'noijazah',
    'nomorpiagam',
    'nopiagam',
    'certificatenumber',
    'certnumber',
    'sertifikat',
    'ijazah',
    'piagam',
  ]);
  const rawBarcode = pick([
    'kodebarcode',
    'barcode',
    'kode',
    'code',
    'idpeserta',
    'barcodekey',
  ]);

  const barcode = rawBarcode || certificateNumber;
  if (!name || !barcode) return null;

  const combinedTtl = normalizeTtlValue(
    pickFullFirst([
      'tempattanggallahir',
      'tempatlahirtanggallahir',
      'tempatlahirtgllahir',
      'tempatdantanggallahir',
      'tempattgllahir',
      'tempattglahir',
      'tempattanggallhr',
      'tempatdantgllahir',
      'tempattgllhr',
      'tmpttanggallahir',
      'tmpttgllahir',
      'tmpttgllhr',
      'tmptanggallahir',
      'tmptgllahir',
      'tpttanggallahir',
      'tpttgllahir',
      'tpttgllhr',
      'kotatanggallahir',
      'kotatgllahir',
      'tempattgl',
      'ttgl',
      'ttl',
      'placeanddateofbirth',
      'placedateofbirth',
      'dateandplaceofbirth',
    ])
  );
  const splitBirthDate = normalizeTtlValue(
    pickFullFirst(
      [
        'tanggallahir',
        'tgllahir',
        'tanggallhr',
        'tgllhr',
        'tanggalkelahiran',
        'tglkelahiran',
        'birthdate',
        'dateofbirth',
        'dob',
        'tgllahiratlet',
        'tgllahirpeserta',
      ],
      false
    )
  );
  const splitBirthPlace = pickFullFirst(
    [
      'tempatlahir',
      'tempatlhr',
      'tmptlahir',
      'tmplahir',
      'tptlahir',
      'kotalahir',
      'tempatkelahiran',
      'kabupatenlahir',
      'birthplace',
      'placeofbirth',
      ...(splitBirthDate ? ['tempat'] : []),
    ],
    false
  );
  const fallbackBirthCol = normalizeTtlValue(
    pickFullFirst(['lahir', 'kelahiran'], false)
  );
  const ttl =
    combinedTtl ||
    [splitBirthPlace, splitBirthDate].filter(Boolean).join(', ') ||
    fallbackBirthCol;

  const rawPengcab = pick(['pengcab', 'pengda', 'pengprov', 'cabang'], false);
  const [pengcabPrefix, pengcabSuffix] = rawPengcab.includes('|')
    ? rawPengcab.split('|', 2).map((part) => part.trim())
    : [rawPengcab.trim(), ''];

  const rawAlamat = pick(['alamat', 'address'], false);
  const explicitInstitution = pick([
    'pengcabinstansi',
    'asalinstansi',
    'instansi',
    'perguruan',
    'dojo',
    'kontingen',
    'sekolah',
    'institution',
  ]);
  // When both Alamat ("SHINDOKA KOTA TEGAL") and Pengcab ("SHINDOKA") exist and Alamat
  // contains Pengcab, keep the richer Alamat value; otherwise prefer Pengcab over home street addresses.
  const uktInstitution =
    rawAlamat &&
    pengcabPrefix &&
    rawAlamat.toLowerCase().includes(pengcabPrefix.toLowerCase())
      ? rawAlamat
      : pengcabPrefix || rawAlamat;
  const institution = explicitInstitution || uktInstitution;

  const explicitCategory = pick([
    'sabukkategori',
    'kategorilomba',
    'kategori',
    'kelas',
    'cabor',
    'category',
  ]);
  const rawSabuk = pick(['sabuk', 'warnasabuk', 'tingkat', 'tingkatan'], false);
  const rawKyu = pick(['kyu', 'dan'], false);
  const rawTanggalUjian = formatExcelDateIfSerial(
    pick(['tanggalujian', 'tglujian', 'ujian'], false)
  );

  const normalizedSabuk =
    rawSabuk && /^\d+$/.test(rawSabuk) && pengcabSuffix ? pengcabSuffix : rawSabuk;
  const category =
    explicitCategory ||
    normalizedSabuk ||
    pengcabSuffix ||
    (rawTanggalUjian ? `Ujian ${rawTanggalUjian}` : '');

  const explicitAward = pick([
    'kyupredikat',
    'predikatjuara',
    'predikat',
    'juara',
    'peringkat',
    'prestasi',
    'hasil',
    'kelulusan',
    'lulus',
    'award',
  ]);
  const formattedKyu = rawKyu
    ? /^\d+$/.test(rawKyu)
      ? `Kyu ${rawKyu}`
      : rawKyu
    : '';
  const award = explicitAward || formattedKyu;

  const explicitEventName = pick([
    'tanggalujianevent',
    'eventkegiatan',
    'namaevent',
    'namakegiatan',
    'namakejuaraan',
    'event',
    'kegiatan',
    'kejuaraan',
    'turnamen',
    'lomba',
    'acara',
    'eventname',
  ]);
  const eventName = explicitEventName || (rawTanggalUjian ? `UKT ${rawTanggalUjian}` : '');

  const explicitOrganizer = pick([
    'dikeluarkanpenyelenggara',
    'penyelenggara',
    'panitia',
    'organizer',
  ]);
  const dikeluarkan = pick(['dikeluarkan', 'dikeluarkandi', 'tempatdikeluarkan', 'kota'], false);
  const padaTanggal = formatExcelDateIfSerial(
    pick(['padatanggal', 'tanggalterbit', 'tglterbit', 'tanggalijazah', 'tanggalcetak', 'tanggal'], false)
  );
  const issuedLine = [dikeluarkan, padaTanggal].filter(Boolean).join(', ');
  const organizer = explicitOrganizer || issuedLine;

  return {
    barcode: cleanCell(barcode, 80),
    name: cleanCell(name, 160),
    ...(ttl ? { ttl: cleanCell(ttl, 160) } : {}),
    institution: cleanCell(institution, 160),
    category: cleanCell(category, 120),
    award: cleanCell(award, 120),
    certificateNumber: cleanCell(certificateNumber || rawBarcode, 100),
    eventName: cleanCell(eventName, 160),
    organizer: cleanCell(organizer, 160),
  };
}

function escapeCsvField(value: unknown): string {
  const s = String(value ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Generates 9-column RFC-4180 CSV containing all certificate details aligned with the database & Excel template.
 */
export function buildCertificatesCsvText(participants: Participant[]): string {
  const lines = [CERTIFICATE_EXPORT_HEADERS.map(escapeCsvField).join(',')];
  for (const p of participants) {
    lines.push(
      [
        p.certificateNumber || resolveCertificateBarcodeValue(p),
        p.name || '',
        p.ttl || '',
        p.institution || '',
        p.category || '',
        p.award || '',
        p.eventName || '',
        p.organizer || '',
        resolveCertificateBarcodeValue(p),
      ]
        .map(escapeCsvField)
        .join(',')
    );
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

export function extractCleanCodeFromUrl(raw?: string | null): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  try {
    const fullUrl = trimmed.includes('://')
      ? trimmed
      : `https://dummy.local${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
    const urlObj = new URL(fullUrl);
    const codeVal =
      urlObj.searchParams.get('no') ||
      urlObj.searchParams.get('code') ||
      urlObj.searchParams.get('cert') ||
      urlObj.searchParams.get('barcode');
    if (codeVal) return codeVal.trim();
  } catch {
    // ignore parse errors
  }
  return trimmed;
}

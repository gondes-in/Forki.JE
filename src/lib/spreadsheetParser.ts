import Papa from 'papaparse';

export type SpreadsheetRow = Record<string, string>;

interface ZipEntry {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  localHeaderOffset: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const CD_SIGNATURE = 0x02014b50;
const LFH_SIGNATURE = 0x04034b50;
const MAX_XLSX_BYTES = 12 * 1024 * 1024;
const MAX_ENTRY_BYTES = 20 * 1024 * 1024;

function readUint16(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}

function readUint32(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function parseZipCentralDirectory(bytes: Uint8Array): Map<string, ZipEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minOffset = Math.max(0, bytes.byteLength - 65557);
  let eocdOffset = -1;

  for (let i = bytes.byteLength - 22; i >= minOffset; i -= 1) {
    if (readUint32(view, i) === EOCD_SIGNATURE) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('File Excel (.xlsx) tidak valid atau rusak (struktur ZIP tidak ditemukan).');
  }

  const totalEntries = readUint16(view, eocdOffset + 10);
  const cdOffset = readUint32(view, eocdOffset + 16);
  const entries = new Map<string, ZipEntry>();
  let pos = cdOffset;

  for (let i = 0; i < totalEntries; i += 1) {
    if (pos + 46 > bytes.byteLength || readUint32(view, pos) !== CD_SIGNATURE) {
      break;
    }
    const compressionMethod = readUint16(view, pos + 10);
    const compressedSize = readUint32(view, pos + 20);
    const fileNameLen = readUint16(view, pos + 28);
    const extraLen = readUint16(view, pos + 30);
    const commentLen = readUint16(view, pos + 32);
    const localHeaderOffset = readUint32(view, pos + 42);
    const nameBytes = bytes.subarray(pos + 46, pos + 46 + fileNameLen);
    const name = decodeUtf8(nameBytes);
    entries.set(name, { name, compressionMethod, compressedSize, localHeaderOffset });
    pos += 46 + fileNameLen + extraLen + commentLen;
  }

  return entries;
}

async function readZipEntryText(bytes: Uint8Array, entry: ZipEntry): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    entry.localHeaderOffset + 30 > bytes.byteLength ||
    readUint32(view, entry.localHeaderOffset) !== LFH_SIGNATURE
  ) {
    throw new Error(`Struktur internal Excel rusak pada bagian "${entry.name}".`);
  }

  const nameLen = readUint16(view, entry.localHeaderOffset + 26);
  const extraLen = readUint16(view, entry.localHeaderOffset + 28);
  const dataStart = entry.localHeaderOffset + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > bytes.byteLength) {
    throw new Error(`Data Excel terpotong pada bagian "${entry.name}".`);
  }

  const compressed = bytes.subarray(dataStart, dataEnd);
  if (entry.compressionMethod === 0) {
    if (compressed.byteLength > MAX_ENTRY_BYTES) {
      throw new Error('Ukuran lembar Excel terlalu besar.');
    }
    return decodeUtf8(compressed);
  }
  if (entry.compressionMethod === 8) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error(
        'Browser ini belum mendukung pembacaan .xlsx langsung. Simpan file sebagai CSV (.csv) lalu impor kembali.'
      );
    }
    const stream = new DecompressionStream('deflate-raw');
    const writer = stream.writable.getWriter();
    const copy = new Uint8Array(compressed.byteLength);
    copy.set(compressed);
    void writer.write(copy).then(() => writer.close());

    const reader = stream.readable.getReader();
    const chunks: Uint8Array[] = [];
    let totalLen = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalLen += value.byteLength;
      if (totalLen > MAX_ENTRY_BYTES) {
        throw new Error('Ukuran data Excel melebihi batas aman (20 MB).');
      }
      chunks.push(value);
    }
    const merged = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return decodeUtf8(merged);
  }

  throw new Error(
    'Format kompresi Excel tidak didukung. Simpan file Excel Anda sebagai CSV UTF-8 (.csv) lalu coba lagi.'
  );
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

function parseSharedStringsXml(xml: string): string[] {
  const strings: string[] = [];
  const siRegex = /<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/g;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    const inner = siMatch[1];
    // Strip phonetic reading tags <rPh>...</rPh> if present
    const cleaned = inner.replace(/<(?:\w+:)?rPh\b[^>]*>[\s\S]*?<\/(?:\w+:)?rPh>/g, '');
    const tRegex = /<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g;
    let text = '';
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(cleaned)) !== null) {
      text += decodeXmlEntities(tMatch[1]);
    }
    strings.push(text);
  }
  return strings;
}

function colRefToIndex(cellRef: string): number {
  const letters = cellRef.match(/^[A-Za-z]+/)?.[0]?.toUpperCase() || '';
  let idx = 0;
  for (let i = 0; i < letters.length; i += 1) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

function parseWorksheetXmlToMatrix(xml: string, sharedStrings: string[]): string[][] {
  const matrix: string[][] = [];
  const rowRegex = /<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRegex.exec(xml)) !== null) {
    const rowXml = rowMatch[1];
    const row: string[] = [];
    const cellRegex = /<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g;
    let cellMatch: RegExpExecArray | null;
    let fallbackCol = 0;

    while ((cellMatch = cellRegex.exec(rowXml)) !== null) {
      const attrs = cellMatch[1] || '';
      const body = cellMatch[2] || '';
      const refMatch = attrs.match(/\br="([A-Za-z]+\d+)"/);
      const colIdx = refMatch ? colRefToIndex(refMatch[1]) : fallbackCol;
      fallbackCol = colIdx + 1;

      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : '';

      let value = '';
      if (cellType === 'inlineStr') {
        const tRegex = /<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g;
        let tMatch: RegExpExecArray | null;
        while ((tMatch = tRegex.exec(body)) !== null) {
          value += decodeXmlEntities(tMatch[1]);
        }
      } else {
        const vMatch = body.match(/<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/);
        const rawV = vMatch ? decodeXmlEntities(vMatch[1]) : '';
        if (cellType === 's') {
          const sIdx = Number.parseInt(rawV, 10);
          value = Number.isFinite(sIdx) ? (sharedStrings[sIdx] ?? '') : '';
        } else if (
          (cellType === '' || cellType === 'n') &&
          /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(rawV.trim()) &&
          /[.eE]/.test(rawV)
        ) {
          const num = Number(rawV.trim());
          value = Number.isFinite(num) ? String(num) : rawV;
        } else {
          value = rawV;
        }
      }

      while (row.length <= colIdx) row.push('');
      row[colIdx] = value.trim();
    }

    if (row.some((cell) => cell !== '')) {
      matrix.push(row);
    }
  }

  return matrix;
}

const HEADER_HINT_TOKENS = [
  'nama',
  'ijazah',
  'sertifikat',
  'piagam',
  'ttl',
  'lahir',
  'tempat',
  'tanggal',
  'tgl',
  'pengcab',
  'perguruan',
  'alamat',
  'sabuk',
  'kyu',
  'barcode',
  'kode',
  'registrasi',
  'regestrasi',
  'member',
  'instansi',
  'dikeluarkan',
  'predikat',
  'juara',
  'kategori',
  'event',
  'kegiatan',
  'kejuaraan',
  'turnamen',
  'name',
  'birth',
];

function scoreHeaderRowCandidate(row: string[]): number {
  const nonEmpty = row.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length < 2) return -1;

  let keywordHits = 0;
  let hasIdentityHeader = false;
  for (const cell of nonEmpty) {
    if (cell.length > 60) continue;
    const lower = cell.toLowerCase().replace(/[\r\n]+/g, ' ').trim();
    if (
      /^no\.?$/i.test(lower) ||
      /^nomor\b/i.test(lower) ||
      HEADER_HINT_TOKENS.some((tok) => lower.includes(tok))
    ) {
      keywordHits += 1;
    }
    if (
      lower.includes('nama') ||
      lower.includes('name') ||
      lower.includes('ijazah') ||
      lower.includes('sertifikat') ||
      lower.includes('registrasi') ||
      lower.includes('regestrasi')
    ) {
      hasIdentityHeader = true;
    }
  }

  return (
    nonEmpty.length * 2 +
    keywordHits * 5 +
    (hasIdentityHeader ? 8 : 0) +
    (nonEmpty.length >= 4 ? 4 : 0)
  );
}

export function matrixToSpreadsheetRows(matrix: string[][]): SpreadsheetRow[] {
  if (matrix.length < 2) return [];

  const scanLimit = Math.min(matrix.length - 1, 20);
  let headerIdx = -1;
  let bestScore = -1;
  for (let i = 0; i < scanLimit; i += 1) {
    const score = scoreHeaderRowCandidate(matrix[i]);
    if (score > bestScore) {
      bestScore = score;
      headerIdx = i;
    }
  }

  if (headerIdx < 0 || headerIdx + 1 >= matrix.length) return [];

  const headers = matrix[headerIdx].map((h, idx) => h.trim() || `COL_${idx + 1}`);
  const rows: SpreadsheetRow[] = [];

  for (let i = headerIdx + 1; i < matrix.length; i += 1) {
    const rawRow = matrix[i];
    if (!rawRow.some((cell) => cell.trim() !== '')) continue;
    const obj: SpreadsheetRow = {};
    for (let c = 0; c < headers.length; c += 1) {
      obj[headers[c]] = String(rawRow[c] ?? '').trim();
    }
    rows.push(obj);
  }
  return rows;
}

function findZipEntryIgnoreCase(entries: Map<string, ZipEntry>, targetPath: string): ZipEntry | undefined {
  const exact = entries.get(targetPath);
  if (exact) return exact;
  const lower = targetPath.toLowerCase();
  for (const [k, v] of entries.entries()) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

/**
 * Parses an Excel `.xlsx` binary buffer purely client-side using native
 * DecompressionStream('deflate-raw') — zero extra npm packages required.
 */
export async function parseXlsxBuffer(buffer: ArrayBuffer | Uint8Array): Promise<SpreadsheetRow[]> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength === 0) {
    throw new Error('File Excel kosong.');
  }
  if (bytes.byteLength > MAX_XLSX_BYTES) {
    throw new Error('Ukuran file Excel maksimal 12 MB.');
  }

  const entries = parseZipCentralDirectory(bytes);
  let sharedStrings: string[] = [];

  const ssEntry = findZipEntryIgnoreCase(entries, 'xl/sharedStrings.xml');
  if (ssEntry) {
    const ssXml = await readZipEntryText(bytes, ssEntry);
    sharedStrings = parseSharedStringsXml(ssXml);
  }

  // Locate first worksheet (prefer sheet1.xml, otherwise first xl/worksheets/sheet*.xml)
  let sheetEntry = findZipEntryIgnoreCase(entries, 'xl/worksheets/sheet1.xml');
  if (!sheetEntry) {
    const sheetNames = [...entries.keys()]
      .filter((n) => /^xl\/worksheets\/[^/]+\.xml$/i.test(n))
      .sort();
    if (sheetNames.length > 0) {
      sheetEntry = entries.get(sheetNames[0]);
    }
  }
  if (!sheetEntry) {
    throw new Error('Tidak ditemukan lembar kerja (sheet) di dalam file Excel ini.');
  }

  const sheetXml = await readZipEntryText(bytes, sheetEntry);
  const matrix = parseWorksheetXmlToMatrix(sheetXml, sharedStrings);
  return matrixToSpreadsheetRows(matrix);
}

/**
 * Parses CSV / TSV text cleanly with auto-detected delimiter (`,`, `;`, or `\t`).
 */
export function parseDelimitedText(rawText: string): SpreadsheetRow[] {
  const cleaned = rawText.replace(/^\ufeff/, '');
  const sampleLines = cleaned.split(/\r?\n/).slice(0, 10).join('\n');
  const delimiter = sampleLines.includes('\t')
    ? '\t'
    : sampleLines.includes(';') && !sampleLines.includes(',')
      ? ';'
      : '';

  const parsed = Papa.parse<string[]>(cleaned, {
    header: false,
    skipEmptyLines: 'greedy',
    delimiter,
  });

  const matrix = (parsed.data || []).map((row) =>
    Array.isArray(row) ? row.map((cell) => String(cell ?? '').trim()) : []
  );
  return matrixToSpreadsheetRows(matrix);
}

/**
 * Parses legacy XML Spreadsheet 2003 (`.xls` saved as XML text).
 */
function parseLegacyXmlSpreadsheet(xml: string): SpreadsheetRow[] {
  const matrix: string[][] = [];
  const rowRegex = /<(?:\w+:)?Row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?Row>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(xml)) !== null) {
    const row: string[] = [];
    const cellRegex = /<(?:\w+:)?Cell\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?Cell>/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
      const attrs = cellMatch[1] || '';
      const body = cellMatch[2] || '';
      const idxMatch = attrs.match(/Index="(\d+)"/i);
      const dataMatch = body.match(/<(?:\w+:)?Data\b[^>]*>([\s\S]*?)<\/(?:\w+:)?Data>/i);
      const val = dataMatch ? decodeXmlEntities(dataMatch[1]).trim() : '';
      if (idxMatch) {
        const targetIdx = Math.max(0, Number.parseInt(idxMatch[1], 10) - 1);
        while (row.length < targetIdx) row.push('');
        row[targetIdx] = val;
      } else {
        row.push(val);
      }
    }
    if (row.some((c) => c !== '')) matrix.push(row);
  }
  return matrixToSpreadsheetRows(matrix);
}

/**
 * Parses an uploaded `.csv`, `.tsv`, `.txt`, `.xlsx`, or XML `.xls` file into
 * normalized row objects ready for `mapForkiCsvRow`.
 */
export async function parseSpreadsheetFile(file: File): Promise<SpreadsheetRow[]> {
  const name = file.name.toLowerCase();

  if (name.endsWith('.xlsx') || name.endsWith('.xlsm')) {
    const buf = await file.arrayBuffer();
    return parseXlsxBuffer(buf);
  }

  if (name.endsWith('.xls')) {
    const headBytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    // PK zip header means it's actually an xlsx renamed to .xls
    if (headBytes[0] === 0x50 && headBytes[1] === 0x4b) {
      return parseXlsxBuffer(await file.arrayBuffer());
    }
    const text = await file.text();
    if (text.includes('<Workbook') || text.includes('<Row')) {
      return parseLegacyXmlSpreadsheet(text);
    }
    // Fall back to delimited parser if it's a CSV renamed to .xls
    if (!text.includes('\u0000')) {
      return parseDelimitedText(text);
    }
    throw new Error(
      'Format .xls biner lama (Excel 97-2003) tidak didukung langsung. Buka di Excel lalu Save As ke .xlsx atau .csv.'
    );
  }

  return parseDelimitedText(await file.text());
}

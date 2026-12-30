import type { ForkiMember, Participant } from '../types';
import { FORKI_EXPORT_HEADERS, normalizeForkiPhotoUrl } from './forkiMemberUtils';
import { CERTIFICATE_EXPORT_HEADERS, resolveCertificateBarcodeValue } from './certificateUtils';
import { formatIndonesianReportDate } from './forkiReportSummary';

// Precomputed IEEE 802.3 CRC-32 lookup table for valid ZIP entries.
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const textEncoder = new TextEncoder();

interface ZipFileInput {
  name: string;
  content: string;
}

/**
 * Assemble a standards-compliant uncompressed (STORE) ZIP archive in pure TypeScript.
 * Works identically in browsers and Node.js with zero external dependencies.
 */
function buildZipBytes(files: ZipFileInput[]): Uint8Array {
  const encodedFiles = files.map((file) => {
    const nameBytes = textEncoder.encode(file.name);
    const dataBytes = textEncoder.encode(file.content);
    const checksum = crc32(dataBytes);
    return { nameBytes, dataBytes, checksum };
  });

  // Fixed MS-DOS timestamp (2026-01-01 00:00:00) for deterministic output.
  const dosTime = 0x0000;
  const dosDate = (2026 - 1980) << 9 | (1 << 5) | 1;

  let localTotal = 0;
  let cdTotal = 0;
  for (const f of encodedFiles) {
    localTotal += 30 + f.nameBytes.length + f.dataBytes.length;
    cdTotal += 46 + f.nameBytes.length;
  }

  const output = new Uint8Array(localTotal + cdTotal + 22);
  const view = new DataView(output.buffer);

  let offset = 0;
  const offsets: number[] = [];

  // Local file headers + payloads
  for (const f of encodedFiles) {
    offsets.push(offset);
    view.setUint32(offset, 0x04034b50, true); // Local file header sig
    view.setUint16(offset + 4, 20, true); // Version needed
    view.setUint16(offset + 6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(offset + 8, 0, true); // STORE (no compression)
    view.setUint16(offset + 10, dosTime, true);
    view.setUint16(offset + 12, dosDate, true);
    view.setUint32(offset + 14, f.checksum, true);
    view.setUint32(offset + 18, f.dataBytes.length, true); // Compressed size
    view.setUint32(offset + 22, f.dataBytes.length, true); // Uncompressed size
    view.setUint16(offset + 26, f.nameBytes.length, true);
    view.setUint16(offset + 28, 0, true); // Extra len
    offset += 30;
    output.set(f.nameBytes, offset);
    offset += f.nameBytes.length;
    output.set(f.dataBytes, offset);
    offset += f.dataBytes.length;
  }

  // Central directory headers
  const cdStart = offset;
  encodedFiles.forEach((f, idx) => {
    view.setUint32(offset, 0x02014b50, true); // CD sig
    view.setUint16(offset + 4, 20, true); // Version made by
    view.setUint16(offset + 6, 20, true); // Version needed
    view.setUint16(offset + 8, 0x0800, true); // UTF-8 flag
    view.setUint16(offset + 10, 0, true); // STORE
    view.setUint16(offset + 12, dosTime, true);
    view.setUint16(offset + 14, dosDate, true);
    view.setUint32(offset + 16, f.checksum, true);
    view.setUint32(offset + 20, f.dataBytes.length, true);
    view.setUint32(offset + 24, f.dataBytes.length, true);
    view.setUint16(offset + 28, f.nameBytes.length, true);
    view.setUint16(offset + 30, 0, true); // Extra len
    view.setUint16(offset + 32, 0, true); // Comment len
    view.setUint16(offset + 34, 0, true); // Disk start
    view.setUint16(offset + 36, 0, true); // Internal attrs
    view.setUint32(offset + 38, 0, true); // External attrs
    view.setUint32(offset + 42, offsets[idx], true); // Local header offset
    offset += 46;
    output.set(f.nameBytes, offset);
    offset += f.nameBytes.length;
  });

  // End of central directory record
  view.setUint32(offset, 0x06054b50, true); // EOCD sig
  view.setUint16(offset + 4, 0, true);
  view.setUint16(offset + 6, 0, true);
  view.setUint16(offset + 8, encodedFiles.length, true);
  view.setUint16(offset + 10, encodedFiles.length, true);
  view.setUint32(offset + 12, cdTotal, true);
  view.setUint32(offset + 16, cdStart, true);
  view.setUint16(offset + 20, 0, true); // Comment len

  return output;
}

function escapeXml(raw: unknown): string {
  // Remove illegal XML 1.0 control characters before escaping entities.
  const cleaned = String(raw ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  return cleaned
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function columnLetter(indexZeroBased: number): string {
  let n = indexZeroBased + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function estimateRowHeight(texts: string[], widths: number[]): number {
  let maxLines = 1;
  for (let i = 0; i < texts.length; i += 1) {
    const val = texts[i] || '';
    const charsPerLine = Math.max(8, Math.floor((widths[i] || 16) * 0.95));
    const lines = val
      .split(/\r?\n/)
      .reduce((acc, seg) => acc + Math.max(1, Math.ceil(seg.length / charsPerLine)), 0);
    if (lines > maxLines) maxLines = lines;
  }
  return Math.min(48, Math.max(20, 14 * maxLines + 6));
}

function makeInlineStrCell(ref: string, styleIdx: number, value: string): string {
  const preserveSpace = /^\s|\s$|\n/.test(value) ? ' xml:space="preserve"' : '';
  return `<c r="${ref}" s="${styleIdx}" t="inlineStr"><is><t${preserveSpace}>${escapeXml(value)}</t></is></c>`;
}

function makeNumberCell(ref: string, styleIdx: number, value: number): string {
  const safeNum = Number.isFinite(value) ? Math.round(value) : 0;
  return `<c r="${ref}" s="${styleIdx}"><v>${safeNum}</v></c>`;
}

const SHEET_STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="7">
    <font><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="13"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><i/><sz val="9.5"/><color rgb="FF334155"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF7D0606"/><name val="Consolas"/></font>
    <font><u/><sz val="9.5"/><color rgb="FF1D4ED8"/><name val="Calibri"/></font>
  </fonts>
  <fills count="6">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFFFFF"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="4">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FF1E3A5F"/></left>
      <right style="thin"><color rgb="FF1E3A5F"/></right>
      <top style="thin"><color rgb="FF1E3A5F"/></top>
      <bottom style="medium"><color rgb="FF7D0606"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left/><right/><top/>
      <bottom style="medium"><color rgb="FF7D0606"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="15">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <!-- 1: Title banner -->
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center" indent="1"/>
    </xf>
    <!-- 2: Subtitle bar with maroon bottom accent -->
    <xf numFmtId="0" fontId="2" fillId="3" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center" indent="1"/>
    </xf>
    <!-- 3: Table Header (center) -->
    <xf numFmtId="0" fontId="3" fillId="2" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center" wrapText="1"/>
    </xf>
    <!-- 4: Table Header (left) -->
    <xf numFmtId="0" fontId="3" fillId="2" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center" wrapText="1"/>
    </xf>
    <!-- 5: Even row text left -->
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center" wrapText="1"/>
    </xf>
    <!-- 6: Odd row text left -->
    <xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center" wrapText="1"/>
    </xf>
    <!-- 7: Even row center / number -->
    <xf numFmtId="1" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <!-- 8: Odd row center / number -->
    <xf numFmtId="1" fontId="0" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <!-- 9: Even row bold name -->
    <xf numFmtId="0" fontId="4" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center" wrapText="1"/>
    </xf>
    <!-- 10: Odd row bold name -->
    <xf numFmtId="0" fontId="4" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center" wrapText="1"/>
    </xf>
    <!-- 11: Even row registration ID (maroon monospace bold) -->
    <xf numFmtId="0" fontId="5" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <!-- 12: Odd row registration ID (maroon monospace bold) -->
    <xf numFmtId="0" fontId="5" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <!-- 13: Even row hyperlink -->
    <xf numFmtId="0" fontId="6" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center" wrapText="1"/>
    </xf>
    <!-- 14: Odd row hyperlink -->
    <xf numFmtId="0" fontId="6" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center" wrapText="1"/>
    </xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>`;

export interface ForkiXlsxExportOptions {
  title?: string;
  subtitle?: string;
  sheetName?: string;
  isTemplate?: boolean;
}

/**
 * Build a neatly formatted, standards-compliant Excel (.xlsx) workbook buffer
 * containing the 7 Forki.JE member columns (including clickable optional Link Foto),
 * styled Navy/Maroon header, zebra rows, borders, auto-filter, frozen header row,
 * and A4 Landscape print setup.
 */
export function buildForkiMembersXlsxBytes(
  members: ForkiMember[],
  options?: ForkiXlsxExportOptions
): Uint8Array {
  const colWidths = [10, 34, 28, 42, 16, 18, 42];
  const lastColLetter = columnLetter(FORKI_EXPORT_HEADERS.length - 1); // 'G'
  const headerRowNum = 3;
  const dateLabel = formatIndonesianReportDate(new Date());
  const title = options?.title || 'DATA ANGGOTA FORKI.JE — FORKI KABUPATEN JEPARA';
  const subtitle =
    options?.subtitle ||
    (options?.isTemplate
      ? 'Template impor 7 kolom  •  Kolom Link Foto bersifat opsional (mendukung URL gambar & tautan berbagi Google Drive)'
      : `Diekspor: ${dateLabel}  •  Total: ${members.length.toLocaleString('id-ID')} atlet`);
  const sheetName = (options?.sheetName || 'Data Anggota').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);

  const hyperlinks: Array<{ ref: string; rId: string; url: string }> = [];
  const rowsXml: string[] = [];

  // Row 1: Title banner (merged A1:G1)
  rowsXml.push(
    `<row r="1" ht="28" customHeight="1">${makeInlineStrCell('A1', 1, title)}${FORKI_EXPORT_HEADERS.slice(1)
      .map((_, i) => `<c r="${columnLetter(i + 1)}1" s="1"/>`)
      .join('')}</row>`
  );

  // Row 2: Subtitle bar with maroon bottom accent (merged A2:G2)
  rowsXml.push(
    `<row r="2" ht="20" customHeight="1">${makeInlineStrCell('A2', 2, subtitle)}${FORKI_EXPORT_HEADERS.slice(1)
      .map((_, i) => `<c r="${columnLetter(i + 1)}2" s="2"/>`)
      .join('')}</row>`
  );

  // Row 3: Column headers
  const headerCells = FORKI_EXPORT_HEADERS.map((label, idx) => {
    const style = idx === 0 || idx === 4 || idx === 5 ? 3 : 4;
    return makeInlineStrCell(`${columnLetter(idx)}${headerRowNum}`, style, label);
  }).join('');
  rowsXml.push(`<row r="${headerRowNum}" ht="24" customHeight="1">${headerCells}</row>`);

  // Data rows
  members.forEach((m, idx) => {
    const rowNum = headerRowNum + 1 + idx;
    const isOdd = idx % 2 === 1;
    const textStyle = isOdd ? 6 : 5;
    const centerStyle = isOdd ? 8 : 7;
    const nameStyle = isOdd ? 10 : 9;
    const idStyle = isOdd ? 12 : 11;
    const linkStyle = isOdd ? 14 : 13;

    const noUrut = m.noUrut > 0 ? m.noUrut : idx + 1;
    const name = String(m.name || '').toUpperCase();
    const ttl = String(m.ttl || '');
    const address = String(m.address || '');
    const perguruan = String(m.perguruan || '').toUpperCase();
    const memberId = String(m.memberId || '');
    const photoUrl = normalizeForkiPhotoUrl(m.photoUrl);

    const rowHeight = estimateRowHeight([String(noUrut), name, ttl, address, perguruan, memberId, photoUrl], colWidths);

    const linkCellRef = `G${rowNum}`;
    if (photoUrl) {
      hyperlinks.push({
        ref: linkCellRef,
        rId: `rId${hyperlinks.length + 1}`,
        url: photoUrl,
      });
    }

    const cells = [
      makeNumberCell(`A${rowNum}`, centerStyle, noUrut),
      makeInlineStrCell(`B${rowNum}`, nameStyle, name),
      makeInlineStrCell(`C${rowNum}`, textStyle, ttl),
      makeInlineStrCell(`D${rowNum}`, textStyle, address),
      makeInlineStrCell(`E${rowNum}`, centerStyle, perguruan),
      makeInlineStrCell(`F${rowNum}`, idStyle, memberId),
      makeInlineStrCell(linkCellRef, photoUrl ? linkStyle : textStyle, photoUrl),
    ].join('');

    rowsXml.push(`<row r="${rowNum}" ht="${rowHeight}" customHeight="1">${cells}</row>`);
  });

  const lastRowNum = Math.max(headerRowNum, headerRowNum + members.length);
  const colsXml = colWidths
    .map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`)
    .join('');

  const hyperlinksXml =
    hyperlinks.length > 0
      ? `<hyperlinks>${hyperlinks
          .map((h) => `<hyperlink ref="${h.ref}" r:id="${h.rId}"/>`)
          .join('')}</hyperlinks>`
      : '';

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <dimension ref="A1:${lastColLetter}${lastRowNum}"/>
  <sheetViews>
    <sheetView workbookViewId="0">
      <pane ySplit="${headerRowNum}" topLeftCell="A${headerRowNum + 1}" activePane="bottomLeft" state="frozen"/>
      <selection pane="bottomLeft" activeCell="A${headerRowNum + 1}" sqref="A${headerRowNum + 1}"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml.join('')}</sheetData>
  <autoFilter ref="A${headerRowNum}:${lastColLetter}${lastRowNum}"/>
  <mergeCells count="2">
    <mergeCell ref="A1:${lastColLetter}1"/>
    <mergeCell ref="A2:${lastColLetter}2"/>
  </mergeCells>
  ${hyperlinksXml}
  <pageMargins left="0.35" right="0.35" top="0.45" bottom="0.45" header="0.2" footer="0.2"/>
  <pageSetup orientation="landscape" paperSize="9" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;

  const sheetRelsXml =
    hyperlinks.length > 0
      ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${hyperlinks
  .map(
    (h) =>
      `  <Relationship Id="${h.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escapeXml(h.url)}" TargetMode="External"/>`
  )
  .join('\n')}
</Relationships>`
      : '';

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const safeSheetAttr = escapeXml(sheetName);
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${safeSheetAttr}" sheetId="1" r:id="rId1"/>
  </sheets>
  <definedNames>
    <definedName name="_xlnm.Print_Titles" localSheetId="0">'${safeSheetAttr.replace(/'/g, "''")}'!$${headerRowNum}:$${headerRowNum}</definedName>
  </definedNames>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const zipFiles: ZipFileInput[] = [
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: SHEET_STYLES_XML },
    { name: 'xl/worksheets/sheet1.xml', content: sheetXml },
  ];

  if (sheetRelsXml) {
    zipFiles.push({ name: 'xl/worksheets/_rels/sheet1.xml.rels', content: sheetRelsXml });
  }

  return buildZipBytes(zipFiles);
}

/**
 * Build a neatly formatted Excel (.xlsx) workbook containing ONLY the certificate list
 * (9 columns aligned with database & Excel template, including Tempat / Tanggal Lahir)
 * or an empty formatted import template.
 */
export function buildCertificatesXlsxBytes(
  participants: Participant[],
  options?: ForkiXlsxExportOptions
): Uint8Array {
  const colWidths = [28, 30, 26, 24, 22, 16, 24, 26, 26];
  const lastColLetter = columnLetter(CERTIFICATE_EXPORT_HEADERS.length - 1); // 'I'
  const headerRowNum = 3;
  const dateLabel = formatIndonesianReportDate(new Date());
  const title = options?.title || 'DAFTAR DATA SERTIFIKAT — FORKI KABUPATEN JEPARA';
  const subtitle =
    options?.subtitle ||
    (options?.isTemplate
      ? 'Template impor 9 kolom daftar sertifikat (Kolom Tempat / Tanggal Lahir otomatis terisi dari Data Anggota jika kosong)'
      : `Diekspor: ${dateLabel}  •  Total: ${participants.length.toLocaleString('id-ID')} sertifikat`);
  const sheetName = (options?.sheetName || 'Data Sertifikat').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);

  const rowsXml: string[] = [];

  rowsXml.push(
    `<row r="1" ht="28" customHeight="1">${makeInlineStrCell('A1', 1, title)}${CERTIFICATE_EXPORT_HEADERS.slice(1)
      .map((_, i) => `<c r="${columnLetter(i + 1)}1" s="1"/>`)
      .join('')}</row>`
  );

  rowsXml.push(
    `<row r="2" ht="20" customHeight="1">${makeInlineStrCell('A2', 2, subtitle)}${CERTIFICATE_EXPORT_HEADERS.slice(1)
      .map((_, i) => `<c r="${columnLetter(i + 1)}2" s="2"/>`)
      .join('')}</row>`
  );

  const headerCells = CERTIFICATE_EXPORT_HEADERS.map((label, idx) => {
    const style = idx === 0 || idx === 5 || idx === 8 ? 3 : 4;
    return makeInlineStrCell(`${columnLetter(idx)}${headerRowNum}`, style, label);
  }).join('');
  rowsXml.push(`<row r="${headerRowNum}" ht="24" customHeight="1">${headerCells}</row>`);

  participants.forEach((p, idx) => {
    const rowNum = headerRowNum + 1 + idx;
    const isOdd = idx % 2 === 1;
    const textStyle = isOdd ? 6 : 5;
    const centerStyle = isOdd ? 8 : 7;
    const nameStyle = isOdd ? 10 : 9;
    const idStyle = isOdd ? 12 : 11;

    const barcodeVal = resolveCertificateBarcodeValue(p);
    const certNumVal = String(p.certificateNumber || barcodeVal);
    const nameVal = String(p.name || '');
    const ttlVal = String(p.ttl || '');
    const instVal = String(p.institution || '');
    const catVal = String(p.category || '');
    const awardVal = String(p.award || '');
    const eventVal = String(p.eventName || '');
    const orgVal = String(p.organizer || '');

    const rowHeight = estimateRowHeight(
      [certNumVal, nameVal, ttlVal, instVal, catVal, awardVal, eventVal, orgVal, barcodeVal],
      colWidths
    );

    const cells = [
      makeInlineStrCell(`A${rowNum}`, idStyle, certNumVal),
      makeInlineStrCell(`B${rowNum}`, nameStyle, nameVal),
      makeInlineStrCell(`C${rowNum}`, textStyle, ttlVal),
      makeInlineStrCell(`D${rowNum}`, textStyle, instVal),
      makeInlineStrCell(`E${rowNum}`, textStyle, catVal),
      makeInlineStrCell(`F${rowNum}`, centerStyle, awardVal),
      makeInlineStrCell(`G${rowNum}`, textStyle, eventVal),
      makeInlineStrCell(`H${rowNum}`, textStyle, orgVal),
      makeInlineStrCell(`I${rowNum}`, idStyle, barcodeVal),
    ].join('');

    rowsXml.push(`<row r="${rowNum}" ht="${rowHeight}" customHeight="1">${cells}</row>`);
  });

  const lastRowNum = Math.max(headerRowNum, headerRowNum + participants.length);
  const colsXml = colWidths
    .map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`)
    .join('');

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <dimension ref="A1:${lastColLetter}${lastRowNum}"/>
  <sheetViews>
    <sheetView workbookViewId="0">
      <pane ySplit="${headerRowNum}" topLeftCell="A${headerRowNum + 1}" activePane="bottomLeft" state="frozen"/>
      <selection pane="bottomLeft" activeCell="A${headerRowNum + 1}" sqref="A${headerRowNum + 1}"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml.join('')}</sheetData>
  <autoFilter ref="A${headerRowNum}:${lastColLetter}${lastRowNum}"/>
  <mergeCells count="2">
    <mergeCell ref="A1:${lastColLetter}1"/>
    <mergeCell ref="A2:${lastColLetter}2"/>
  </mergeCells>
  <pageMargins left="0.35" right="0.35" top="0.45" bottom="0.45" header="0.2" footer="0.2"/>
  <pageSetup orientation="landscape" paperSize="9" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const safeSheetAttr = escapeXml(sheetName);
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${safeSheetAttr}" sheetId="1" r:id="rId1"/>
  </sheets>
  <definedNames>
    <definedName name="_xlnm.Print_Titles" localSheetId="0">'${safeSheetAttr.replace(/'/g, "''")}'!$${headerRowNum}:$${headerRowNum}</definedName>
  </definedNames>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return buildZipBytes([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: SHEET_STYLES_XML },
    { name: 'xl/worksheets/sheet1.xml', content: sheetXml },
  ]);
}

export function triggerXlsxDownload(bytes: Uint8Array, filename: string): void {
  const safeCopy = new Uint8Array(bytes.byteLength);
  safeCopy.set(bytes);
  const blob = new Blob([safeCopy], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

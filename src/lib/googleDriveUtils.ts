export type DriveFileCategory = 'images' | 'database' | 'all';

export const FORKI_DRIVE_APP_FOLDER_NAME = 'Forki.JE';
export const FORKI_DRIVE_APP_PROP_KEY = 'forkiApp';
export const FORKI_DRIVE_APP_PROP_VALUE = 'forki-je';

export function escapeDriveQueryString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

const DATABASE_MIME_TYPES = [
  'application/json',
  'text/json',
  'text/csv',
  'text/tab-separated-values',
  'application/sql',
  'text/x-sql',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/vnd.google-apps.spreadsheet',
] as const;

const DATABASE_EXTENSIONS = ['.json', '.sql', '.xlsx', '.xls', '.csv', '.tsv'] as const;

export function buildDriveFileQuery(options: {
  folderId?: string | null;
  search?: string;
  category?: DriveFileCategory;
}): string {
  const category = options.category || 'images';
  const parts: string[] = ['trashed = false'];

  if (category === 'images') {
    parts.push(`mimeType contains 'image/'`);
  } else if (category === 'database') {
    const mimeClauses = DATABASE_MIME_TYPES.map((m) => `mimeType = '${m}'`);
    const extClauses = DATABASE_EXTENSIONS.map((ext) => `name contains '${ext}'`);
    parts.push(`(${[...mimeClauses, ...extClauses].join(' or ')})`);
  } else {
    parts.push(`mimeType != 'application/vnd.google-apps.folder'`);
  }

  if (options.folderId) {
    parts.push(`'${escapeDriveQueryString(options.folderId)}' in parents`);
  }

  const search = options.search?.trim() || '';
  if (search) {
    parts.push(`name contains '${escapeDriveQueryString(search)}'`);
  }

  return parts.join(' and ');
}

export function isGoogleSpreadsheetMime(mimeType?: string): boolean {
  return mimeType === 'application/vnd.google-apps.spreadsheet';
}

export function resolveDownloadedDriveFilename(name: string, mimeType?: string): string {
  const clean = name.trim() || 'file-drive';
  if (isGoogleSpreadsheetMime(mimeType) && !/\.(xlsx|xls|csv)$/i.test(clean)) {
    return `${clean}.xlsx`;
  }
  return clean;
}

export function getDatabaseFileExtensionBadge(name: string, mimeType?: string): string {
  if (isGoogleSpreadsheetMime(mimeType)) return 'SHEET';
  const match = name.trim().toLowerCase().match(/\.([a-z0-9]+)$/);
  if (match?.[1]) return match[1].toUpperCase();
  if (mimeType?.includes('json')) return 'JSON';
  if (mimeType?.includes('csv')) return 'CSV';
  if (mimeType?.includes('spreadsheetml')) return 'XLSX';
  if (mimeType?.includes('ms-excel')) return 'XLS';
  if (mimeType?.includes('sql')) return 'SQL';
  return 'FILE';
}

export function buildMultipartRelatedPayload(options: {
  metadata: Record<string, unknown>;
  blob: Blob;
  mimeType: string;
  boundary?: string;
}): { body: Blob; contentType: string } {
  const boundary =
    options.boundary || `forki_je_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const metaJson = JSON.stringify(options.metadata);

  const preamble =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metaJson}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${options.mimeType || 'application/octet-stream'}\r\n\r\n`;

  const epilogue = `\r\n--${boundary}--`;

  return {
    body: new Blob([preamble, options.blob, epilogue], {
      type: `multipart/related; boundary=${boundary}`,
    }),
    contentType: `multipart/related; boundary=${boundary}`,
  };
}

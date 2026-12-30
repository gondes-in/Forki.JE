export const DEFAULT_SUPABASE_EVENT_ID = 'acara-utama';
export const PORTAL_QR_DARK_COLOR = '#0F1114';
export const PORTAL_QR_LIGHT_COLOR = '#FFFFFF';
export const PORTAL_QR_WIDTH = 640;
export const PORTAL_QR_MARGIN = 2;

export function resolvePortalEventId(eventId?: string, supabaseMode = false): string {
  const clean = (eventId || '').trim().toLowerCase();
  if (clean) return clean;
  return supabaseMode ? DEFAULT_SUPABASE_EVENT_ID : '';
}

export function normalizePortalQrCode(qrCode?: string, supabaseMode = false): string {
  const trimmed = (qrCode || '').trim().slice(0, 80);
  return supabaseMode ? trimmed.toUpperCase() : trimmed;
}

export function resolvePortalQrLabel(
  portalQrLabel?: string,
  eventTitle?: string,
  fallback = 'Scan Barcode Anggota'
): string {
  const raw = (portalQrLabel || '').trim() || (eventTitle || '').trim() || fallback;
  if (raw === 'Acara Sertifikat Utama') {
    return 'Scan Barcode Anggota';
  }
  return raw;
}

export interface BuildPortalQrUrlInput {
  origin: string;
  pathname: string;
  eventId?: string;
  qrCode?: string;
  supabaseMode?: boolean;
}

export function buildPortalQrUrl({
  origin,
  pathname,
  eventId,
  qrCode,
  supabaseMode = false,
}: BuildPortalQrUrlInput): string {
  const base = `${origin}${pathname}`;
  const params = new URLSearchParams();
  const cleanEventId = resolvePortalEventId(eventId, supabaseMode);
  const cleanQrCode = normalizePortalQrCode(qrCode, supabaseMode);

  if (cleanEventId) params.set('event', cleanEventId);
  if (cleanQrCode) params.set('qr', cleanQrCode);
  params.set('portal', '1');

  return `${base}?${params.toString()}`;
}

export function getPortalQrFilename(
  qrCode?: string,
  eventId?: string,
  supabaseMode = false
): string {
  const cleanQr = normalizePortalQrCode(qrCode, supabaseMode);
  const cleanEvent = resolvePortalEventId(eventId, supabaseMode);
  const slug = (cleanQr || cleanEvent || 'utama').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `Barcode_ForkiJE_${slug}.png`;
}

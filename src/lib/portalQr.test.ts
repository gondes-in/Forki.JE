import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPortalQrUrl,
  getPortalQrFilename,
  normalizePortalQrCode,
  resolvePortalEventId,
  resolvePortalQrLabel,
} from './portalQr';

test('Supabase mode resolves empty eventId to acara-utama consistently', () => {
  assert.equal(resolvePortalEventId('', true), 'acara-utama');
  assert.equal(resolvePortalEventId('  ', true), 'acara-utama');
  assert.equal(resolvePortalEventId('', false), '');
  assert.equal(resolvePortalEventId('KEJURKAB-2026', false), 'kejurkab-2026');
});

test('Landing and Settings produce identical portal URLs in Supabase mode', () => {
  const landingUrl = buildPortalQrUrl({
    origin: 'https://forkijepara.example.com',
    pathname: '/',
    eventId: '',
    qrCode: 'forki-jepara',
    supabaseMode: true,
  });

  const settingsUrl = buildPortalQrUrl({
    origin: 'https://forkijepara.example.com',
    pathname: '/',
    eventId: 'acara-utama',
    qrCode: 'FORKI-JEPARA',
    supabaseMode: true,
  });

  assert.equal(
    landingUrl,
    'https://forkijepara.example.com/?event=acara-utama&qr=FORKI-JEPARA&portal=1'
  );
  assert.equal(landingUrl, settingsUrl);
});

test('QR code normalization uppercases in Supabase mode and preserves trim in Firebase mode', () => {
  assert.equal(normalizePortalQrCode('  sesi-pagi-01 ', true), 'SESI-PAGI-01');
  assert.equal(normalizePortalQrCode('  Sesi-Pagi-01 ', false), 'Sesi-Pagi-01');
});

test('Label resolution preserves admin-entered label and normalizes legacy default', () => {
  assert.equal(resolvePortalQrLabel('Portal', 'FORKI JEPARA'), 'Portal');
  assert.equal(resolvePortalQrLabel('FORKI JEPARA', ''), 'FORKI JEPARA');
  assert.equal(resolvePortalQrLabel('Acara Sertifikat Utama', ''), 'Scan Barcode Anggota');
  assert.equal(resolvePortalQrLabel('', ''), 'Scan Barcode Anggota');
});

test('Filename generator matches across screens', () => {
  assert.equal(
    getPortalQrFilename('FORKI-JEPARA', 'acara-utama', true),
    'Barcode_ForkiJE_FORKI-JEPARA.png'
  );
  assert.equal(
    getPortalQrFilename('', '', true),
    'Barcode_ForkiJE_acara-utama.png'
  );
});

export type TextAlignMode = 'left' | 'center' | 'right';
export type FontWeightMode = '400' | '500' | '600' | '700' | '800';

export interface PasFotoElementConfig {
  visible?: boolean;
  centerX: number;
  centerY: number;
  width: number;
  height: number;
  fit: 'cover' | 'contain';
}

export interface NomorIjazahElementConfig {
  visible: boolean;
  centerX: number;
  y: number;
  maxWidth: number;
  align: TextAlignMode;
  fontSizePct: number;
  fontWeight: FontWeightMode;
  fontFamily?: string;
  color: string;
}

export interface AutoShrinkTextElementConfig {
  visible?: boolean;
  x: number;
  y: number;
  maxWidth: number;
  align: TextAlignMode;
  fontSizePct: number;
  fontWeight: FontWeightMode;
  fontFamily?: string;
  color: string;
  autoShrink: boolean;
}

export interface MaskedTemplateElementConfig {
  visible?: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  maskBg: string;
  maskOpacity: number;
  align: TextAlignMode;
  fontSizePct: number;
  fontWeight: FontWeightMode;
  fontFamily?: string;
  color: string;
  template: string;
}

export interface QrCodeElementConfig {
  visible?: boolean;
  centerX: number;
  centerY: number;
  width: number;
  paddingPx: number;
  borderRadiusPx: number;
  bg: string;
  errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H';
}

export interface ShindokaLayoutConfig {
  pas_foto: PasFotoElementConfig;
  nomor_ijazah: NomorIjazahElementConfig;
  nama: AutoShrinkTextElementConfig;
  ttl: AutoShrinkTextElementConfig;
  pengcab: AutoShrinkTextElementConfig;
  ujian_info: MaskedTemplateElementConfig;
  tingkat_sabuk: AutoShrinkTextElementConfig;
  tanggal_terbit: MaskedTemplateElementConfig;
  qr_code: QrCodeElementConfig;
}

export type ShindokaElementKey = keyof ShindokaLayoutConfig;

export interface ShindokaParticipant {
  id: string;
  no: string;
  nomorIjazah: string;
  qrKey: string;
  nama: string;
  ttl: string;
  alamat: string;
  tanggalUjian: string;
  pengcab: string;
  sabuk: string;
  kyu: string;
  tingkatSabuk: string;
  dikeluarkan: string;
  padaTanggal: string;
  fotoDriveUrl: string;
  pdfDriveUrl: string;
  extraColumns: Record<string, string>;
  eventFolder?: string;
  sourceSheet?: string;
  selected?: boolean;
}

export interface ShindokaSupabaseRow {
  qr_key: string;
  no: string;
  nomor_ijazah: string;
  nama: string;
  ttl: string;
  alamat: string;
  tanggal_ujian: string;
  pengcab: string;
  sabuk: string;
  kyu: string;
  tingkat_sabuk: string;
  dikeluarkan: string;
  pada_tanggal: string;
  foto_drive_url: string;
  pdf_drive_url: string;
  extra_columns: Record<string, string>;
  created_at?: string;
  updated_at?: string;
}

export interface DriveBatchItemResult {
  qrKey: string;
  nama: string;
  pdfFilename: string;
  status: 'uploaded' | 'skipped' | 'error';
  webViewLink?: string;
  errorMessage?: string;
}

export interface DriveBatchProgress {
  total: number;
  completed: number;
  uploadedCount: number;
  skippedCount: number;
  errorCount: number;
  currentName: string;
  running: boolean;
}

export type AppTab =
  | 'members'
  | 'member-input'
  | 'queue'
  | 'scan'
  | 'participants'
  | 'template'
  | 'officers'
  | 'settings';

export type PrintQueueStatus = 'none' | 'waiting' | 'printed';

export interface EventDoc {
  eventId: string;
  title: string;
  ownerId: string;
  totalParticipants: number;
  printedCount: number;
  downloadedCount: number;
  printQueueCount: number;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface AppConfigDoc {
  defaultEventId: string;
  defaultEventTitle: string;
  portalQrCode?: string;
  portalQrLabel?: string;
  showPortalButton?: boolean;
  showDownloadBarcode?: boolean;
  updatedBy: string;
  updatedAt: Date | null;
}

export interface OfficerDoc {
  eventId: string;
  officerId: string;
  displayName: string;
  role: 'panitia';
  active: boolean;
  tokenHash: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface CsvOfficerInput {
  officerId: string;
  displayName: string;
  pin: string;
  active?: boolean;
}

export interface MemberDoc {
  uid: string;
  officerId: string;
  displayName: string;
  email: string;
  role: 'admin' | 'panitia';
  active: boolean;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface Participant {
  barcodeKey: string; // Firestore document ID
  eventId: string;
  barcode: string;
  name: string;
  nameLower: string;
  ttl?: string;
  institution: string;
  category: string;
  award: string;
  certificateNumber: string;
  eventName?: string;
  organizer?: string;
  isPrinted: boolean;
  printCount: number;
  printedAt: string; // formatted Indonesian timestamp for UI
  printedAtDate: Date | null;
  printedByUid: string;
  printedByOfficerId: string;
  printedByName: string;
  printedBy: string; // display label e.g. "PAN01 (Budi)"
  isDownloaded: boolean;
  downloadCount: number;
  downloadedAt: string;
  downloadedAtDate: Date | null;
  isInPrintQueue: boolean;
  printQueueStatus: PrintQueueStatus;
  printQueuedAt: string;
  printQueuedAtDate: Date | null;
}

export interface PrintQueueItem {
  barcodeKey: string;
  eventId: string;
  barcode: string;
  name: string;
  institution: string;
  category: string;
  award: string;
  certificateNumber: string;
  status: 'waiting' | 'printed';
  requestedAt: string;
  requestedAtDate: Date | null;
  printedAt: string;
  printedByUid: string;
  printedByOfficerId: string;
  printedByName: string;
  printedBy: string;
}

export type CertificateThemeId = 'ijazah' | 'klasik' | 'modern' | 'akademik' | 'custom';

export type CertificateFieldKey =
  | 'certificateNumber'
  | 'name'
  | 'ttl'
  | 'institution'
  | 'examDate'
  | 'examCity'
  | 'award'
  | 'issuedAt';

export interface CertificateFieldPos {
  x: number;
  y: number;
}

export type CertificateFieldPositions = Partial<Record<CertificateFieldKey, CertificateFieldPos>>;

export interface CertificateConfig {
  theme: CertificateThemeId;
  eventName: string;
  organizer: string;
  heading: string;
  subtitle: string;
  bodyPrefix: string;
  cityAndDate: string;
  signatory1Name: string;
  signatory1Title: string;
  signatory2Name: string;
  signatory2Title: string;
  showQrCode: boolean;
  showCertificateNumber: boolean;
  showInstitution: boolean;
  showAward: boolean;
  showBuiltinTextOnCustom: boolean;
  customBgDataUrl: string | null;
  customBgBackDataUrl?: string | null;
  logoDataUrl: string | null;
  signature1DataUrl: string | null;
  signature2DataUrl: string | null;
  hasCustomBg: boolean;
  nameY: number;
  nameFontSize: number;
  nameColor: string;
  certificateNumberY?: number;
  certificateNumberFontSize?: number;
  institutionY: number;
  detailY: number;
  qrSize: number;
  qrX: number;
  qrY: number;
  fieldPositions?: CertificateFieldPositions;
}

export type TemplateAssetId =
  | 'templateBg'
  | 'templateBgBack'
  | 'logo'
  | 'signature1'
  | 'signature2'
  | 'memberCardFront'
  | 'memberCardBack';

export interface MemberCardTemplates {
  frontDataUrl: string | null;
  backDataUrl: string | null;
}

export interface ConfirmDialogState {
  isOpen: boolean;
  title: string;
  description: string;
  details?: string[];
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  requireText?: string;
  requireTextLabel?: string;
  onConfirm: () => Promise<void> | void;
}

export type PrintPayload =
  | {
      type: 'certificate';
      dataUrl: string;
      participantName: string;
      orientation?: 'portrait' | 'landscape';
    }
  | { type: 'cards'; participants: Participant[]; eventName: string; organizer: string };

export interface CsvParticipantInput {
  barcode: string;
  name: string;
  ttl?: string;
  institution: string;
  category: string;
  award: string;
  certificateNumber: string;
  eventName?: string;
  organizer?: string;
}

export type ForkiMemberStatus = 'aktif' | 'nonaktif';

export interface ForkiMember {
  noUrut: number; // No. Urut (1, 2, 3, ...)
  memberKey: string; // Firestore document ID (e.g. A_2026120001)
  memberId: string; // No. Regestrasi / Display ID (e.g. A.2026120001)
  name: string; // NAMA ATLET (huruf kapital)
  nameLower: string;
  ttl: string; // TEMPAT, TANGGAL LAHIR
  address: string; // ALAMAT
  perguruan: string; // PERGURUAN
  validUntil: string; // MASA BERLAKU
  status: ForkiMemberStatus;
  hasPhoto: boolean;
  photoUrl?: string;
  createdBy: string;
  createdAt: Date | null;
  updatedAt: Date | null;
  photoDataUrl?: string | null;
}

export interface ForkiMemberInput {
  noUrut?: number;
  memberId: string;
  name: string;
  ttl: string;
  address: string;
  perguruan: string;
  validUntil?: string;
  status?: ForkiMemberStatus;
  photoUrl?: string;
  photoDataUrl?: string | null;
  removePhoto?: boolean;
}

export interface CsvForkiMemberInput {
  noUrut?: number;
  memberId: string;
  name: string;
  ttl: string;
  address: string;
  perguruan: string;
  validUntil?: string;
  status?: ForkiMemberStatus;
  photoUrl?: string;
}

export type AuditActionType =
  | 'print'
  | 'print_reset'
  | 'participant_create'
  | 'participant_update'
  | 'participant_delete'
  | 'import_batch'
  | 'queue_remove'
  | 'template_update'
  | 'member_create'
  | 'member_update'
  | 'member_delete'
  | 'member_import'
  | 'settings_update'
  | 'officer_update'
  | 'auth_login';

export interface AuditLogEntry {
  id: string;
  eventId: string;
  action: AuditActionType;
  actorUid: string;
  actorOfficerId: string;
  actorName: string;
  actorRole: 'admin' | 'panitia';
  targetLabel: string;
  targetId: string;
  summary: string;
  metadata?: Record<string, string | number | boolean>;
  createdAt: string;
  timestampLabel: string;
}


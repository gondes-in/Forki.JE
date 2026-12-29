import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Download,
  IdCard,
  Loader2,
  Printer,
  Search,
} from 'lucide-react';
import type { CertificateConfig, EventDoc, ForkiMember, Participant, PrintQueueItem } from '../types';
import { lookupForkiMemberById } from '../lib/forkiMemberService';
import { isSupabaseMode } from '../lib/firebase';
import { resolveCertificateBarcodeValue } from '../lib/certificateUtils';
import { ForkiMemberCard } from './ForkiMemberCard';
import {
  getEventDoc,
  loadCertificateSettings,
  loadTemplateAsset,
  lookupCertificatesByName,
  lookupParticipantByBarcode,
  recordParticipantDownload,
  requestParticipantPrintQueue,
  sanitizeEventSlug,
  subscribeMyPrintTicket,
} from '../lib/firestoreService';
import {
  DEFAULT_CERT_CONFIG,
  downloadCertificatePdf,
  generateCertificateDataUrl,
} from '../lib/certificateRenderer';

interface ParticipantPortalProps {
  initialEventId: string;
  initialCode?: string;
  autoStartCamera?: boolean;
  portalQrLabel?: string;
  onGoToCommitteeLogin: () => void;
}

const SUPPORTED_FORMATS = [
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.ITF,
];

export const ParticipantPortal: React.FC<ParticipantPortalProps> = ({
  initialEventId,
  initialCode = '',
  autoStartCamera = false,
  portalQrLabel = '',
  onGoToCommitteeLogin,
}) => {
  const [portalService, setPortalService] = useState<'member' | 'certificate'>('member');
  const [memberIdInput, setMemberIdInput] = useState(initialCode);
  const [foundMember, setFoundMember] = useState<ForkiMember | null>(null);
  const [isLookingUpMember, setIsLookingUpMember] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);

  const [eventInput, setEventInput] = useState(initialEventId);
  const [activeEventId, setActiveEventId] = useState(initialEventId);
  const [eventDoc, setEventDoc] = useState<EventDoc | null>(null);
  const [certConfig, setCertConfig] = useState<CertificateConfig>(DEFAULT_CERT_CONFIG);
  const [memberCardTemplates, setMemberCardTemplates] = useState<{
    frontDataUrl: string | null;
    backDataUrl: string | null;
  }>({ frontDataUrl: null, backDataUrl: null });
  const [isLoadingEvent, setIsLoadingEvent] = useState(false);

  const [certSearchMode, setCertSearchMode] = useState<'name' | 'code'>(
    initialCode ? 'code' : 'name'
  );
  const [nameInput, setNameInput] = useState('');
  const [institutionFilter, setInstitutionFilter] = useState('');
  const [matchedParticipants, setMatchedParticipants] = useState<Participant[]>([]);
  const [codeInput, setCodeInput] = useState(initialCode);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [participant, setParticipant] = useState<Participant | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [isRendering, setIsRendering] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isQueueing, setIsQueueing] = useState(false);
  const [ticket, setTicket] = useState<PrintQueueItem | null>(null);

  // Camera scanner state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const qrRef = useRef<Html5Qrcode | null>(null);
  const loadedEventRef = useRef<string>('');

  const loadPublicEventAndTemplate = useCallback(async (rawSlug: string) => {
    const slug = sanitizeEventSlug(rawSlug);
    if (!slug) {
      setEventDoc(null);
      return null;
    }
    if (loadedEventRef.current === slug && eventDoc?.eventId === slug) {
      return eventDoc;
    }
    setIsLoadingEvent(true);
    setErrorMsg(null);
    try {
      let ev: EventDoc | null = null;
      if (!isSupabaseMode()) {
        ev = await getEventDoc(slug);
        if (!ev) {
          setEventDoc(null);
          setErrorMsg(`Kode acara "${slug}" tidak ditemukan. Periksa kembali tautan dari panitia.`);
          return null;
        }
        setEventDoc(ev);
      }
      setActiveEventId(slug);
      loadedEventRef.current = slug;

      const [settings, bg, bgBack, logo, sig1, sig2, cardFront, cardBack] = await Promise.all([
        loadCertificateSettings(slug).catch(() => null),
        loadTemplateAsset(slug, 'templateBg').catch(() => null),
        loadTemplateAsset(slug, 'templateBgBack').catch(() => null),
        loadTemplateAsset(slug, 'logo').catch(() => null),
        loadTemplateAsset(slug, 'signature1').catch(() => null),
        loadTemplateAsset(slug, 'signature2').catch(() => null),
        loadTemplateAsset(slug, 'memberCardFront').catch(() => null),
        loadTemplateAsset(slug, 'memberCardBack').catch(() => null),
      ]);
      setCertConfig({
        ...DEFAULT_CERT_CONFIG,
        ...(settings || {}),
        customBgDataUrl: bg,
        customBgBackDataUrl: bgBack,
        logoDataUrl: logo,
        signature1DataUrl: sig1,
        signature2DataUrl: sig2,
        hasCustomBg: Boolean(bg || settings?.hasCustomBg),
      });
      setMemberCardTemplates({
        frontDataUrl: cardFront,
        backDataUrl: cardBack,
      });
      return ev || ({
        eventId: slug,
        title: portalQrLabel || 'FORKI JEPARA',
        ownerId: '',
        totalParticipants: 0,
        printedCount: 0,
        downloadedCount: 0,
        printQueueCount: 0,
        createdAt: null,
        updatedAt: null,
      } satisfies EventDoc);
    } catch {
      setErrorMsg('Gagal memuat data acara. Periksa koneksi internet Anda.');
      return null;
    } finally {
      setIsLoadingEvent(false);
    }
  }, [eventDoc]);

  useEffect(() => {
    if (initialEventId) {
      setEventInput(initialEventId);
      setActiveEventId(initialEventId);
      void loadPublicEventAndTemplate(initialEventId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialEventId]);

  // Real-time ticket subscription once participant is loaded
  useEffect(() => {
    if (!activeEventId || !participant?.barcodeKey) {
      setTicket(null);
      return;
    }
    const unsub = subscribeMyPrintTicket(activeEventId, participant.barcodeKey, (updated) => {
      setTicket(updated);
    });
    return unsub;
  }, [activeEventId, participant?.barcodeKey]);

  // Render preview when participant or template changes
  useEffect(() => {
    if (!participant) {
      setPreviewDataUrl(null);
      return;
    }
    let cancelled = false;
    setIsRendering(true);
    void (async () => {
      try {
        const url = await generateCertificateDataUrl(certConfig, participant);
        if (!cancelled) {
          setPreviewDataUrl(url);
        }
      } catch {
        if (!cancelled) setErrorMsg('Gagal menampilkan pratinjau sertifikat.');
      } finally {
        if (!cancelled) setIsRendering(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [participant, certConfig]);

  const stopCamera = useCallback(async () => {
    const instance = qrRef.current;
    if (!instance) {
      setCameraOpen(false);
      return;
    }
    try {
      if (instance.isScanning) await instance.stop();
      instance.clear();
    } catch {
      // ignore
    }
    qrRef.current = null;
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, [stopCamera]);

  const handleLookup = useCallback(
    async (rawCode: string, slugOverride?: string) => {
      const slug = sanitizeEventSlug(slugOverride || eventInput || activeEventId || 'acara-utama');
      const cleaned = rawCode.trim();
      if (!isSupabaseMode() && !slug) {
        setErrorMsg('Masukkan Kode Acara dari panitia terlebih dahulu.');
        return;
      }
      if (!cleaned) {
        setErrorMsg('Masukkan kode atau nomor sertifikat Anda.');
        return;
      }
      setErrorMsg(null);
      setNoticeMsg(null);
      setMatchedParticipants([]);
      setIsLookingUp(true);
      try {
        if (!isSupabaseMode()) {
          const ev = await loadPublicEventAndTemplate(slug);
          if (!ev) return;
        } else {
          await loadPublicEventAndTemplate(slug);
        }
        const found = await lookupParticipantByBarcode(slug, cleaned);
        if (!found) {
          setParticipant(null);
          setErrorMsg(
            `Kode atau nomor sertifikat "${cleaned}" tidak ditemukan. Periksa kembali penulisan atau coba cari lewat Nama Lengkap.`
          );
          return;
        }
        setParticipant(found);
        await stopCamera();
      } catch (err) {
        setErrorMsg(
          err instanceof Error && err.message
            ? err.message
            : 'Gagal mencari data sertifikat. Silakan coba lagi.'
        );
      } finally {
        setIsLookingUp(false);
      }
    },
    [eventInput, activeEventId, loadPublicEventAndTemplate, stopCamera]
  );

  const handleLookupByName = useCallback(
    async (rawName: string, rawInst: string) => {
      const slug = sanitizeEventSlug(eventInput || activeEventId || 'acara-utama');
      const cleanedName = rawName.trim().replace(/\s+/g, ' ');
      if (!isSupabaseMode() && !slug) {
        setErrorMsg('Masukkan Kode Acara dari panitia terlebih dahulu.');
        return;
      }
      if (cleanedName.length < 3) {
        setErrorMsg('Masukkan minimal 3 karakter Nama Lengkap.');
        return;
      }
      setErrorMsg(null);
      setNoticeMsg(null);
      setParticipant(null);
      setMatchedParticipants([]);
      setIsLookingUp(true);
      try {
        if (!isSupabaseMode()) {
          const ev = await loadPublicEventAndTemplate(slug);
          if (!ev) return;
        } else {
          await loadPublicEventAndTemplate(slug);
        }
        const results = await lookupCertificatesByName(slug, cleanedName, rawInst);
        if (results.length === 0) {
          setErrorMsg(
            rawInst.trim()
              ? `Sertifikat atas nama "${cleanedName}" dari "${rawInst.trim()}" tidak ditemukan.`
              : `Sertifikat atas nama "${cleanedName}" tidak ditemukan. Periksa ejaan nama lengkap Anda.`
          );
          return;
        }
        if (results.length === 1) {
          setParticipant(results[0]);
        } else {
          setMatchedParticipants(results);
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error && err.message
            ? err.message
            : 'Gagal mencari sertifikat berdasarkan nama. Pastikan SQL sertifikat Supabase sudah dijalankan.'
        );
      } finally {
        setIsLookingUp(false);
      }
    },
    [eventInput, activeEventId, loadPublicEventAndTemplate]
  );

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setCameraOpen(true);
    setTimeout(async () => {
      try {
        const available = await Html5Qrcode.getCameras();
        if (!available.length) {
          setCameraError('Kamera tidak terdeteksi di perangkat ini.');
          setCameraOpen(false);
          return;
        }
        const rear = available.find((c) => /back|rear|belakang|environment/i.test(c.label));
        const cameraId = rear?.id || available[0].id;
        const scanner = new Html5Qrcode('portal-qr-region', {
          formatsToSupport: SUPPORTED_FORMATS,
          verbose: false,
        });
        qrRef.current = scanner;
        await scanner.start(
          cameraId,
          { fps: 10, qrbox: { width: 220, height: 180 } },
          (decoded) => {
            const val = decoded.trim();
            if (!val) return;
            setCodeInput(val);
            void handleLookup(val);
          },
          () => {}
        );
      } catch {
        setCameraError('Izin kamera ditolak. Ketik kode peserta secara manual.');
        setCameraOpen(false);
      }
    }, 120);
  }, [handleLookup]);

  const didAutoRunRef = useRef(false);
  useEffect(() => {
    if (didAutoRunRef.current) return;
    didAutoRunRef.current = true;
    if (initialCode && initialEventId) {
      void handleLookup(initialCode, initialEventId);
    } else if (autoStartCamera) {
      void startCamera();
    }
  }, [initialCode, initialEventId, autoStartCamera, handleLookup, startCamera]);

  const handleDownloadPdf = async () => {
    if (!participant || !activeEventId) return;
    setIsDownloading(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await downloadCertificatePdf(certConfig, participant);
      const updated = await recordParticipantDownload(activeEventId, participant);
      setParticipant(updated);
      setNoticeMsg('Sertifikat PDF berhasil diunduh ke perangkat Anda.');
    } catch {
      setErrorMsg('Gagal mengunduh PDF. Pastikan koneksi internet stabil dan coba lagi.');
    } finally {
      setIsDownloading(false);
    }
  };

  const handleEnqueuePrint = async () => {
    if (!participant || !activeEventId) return;
    setIsQueueing(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const created = await requestParticipantPrintQueue(activeEventId, participant);
      setTicket(created);
      setParticipant((prev) =>
        prev
          ? {
              ...prev,
              isInPrintQueue: true,
              printQueueStatus: 'waiting',
            }
          : prev
      );
      setNoticeMsg(
        'Berhasil masuk ke Antrian Cetak Panitia! Tunggu status berubah menjadi Sudah Dicetak.'
      );
    } catch {
      setErrorMsg('Gagal mengirim permintaan cetak ke panitia. Silakan coba lagi.');
    } finally {
      setIsQueueing(false);
    }
  };

  const handleResetLookup = () => {
    setParticipant(null);
    setTicket(null);
    setPreviewDataUrl(null);
    setMatchedParticipants([]);
    setNoticeMsg(null);
    setErrorMsg(null);
  };

  const isWaiting = ticket
    ? ticket.status === 'waiting'
    : participant?.printQueueStatus === 'waiting';
  const isAlreadyPrinted = ticket?.status === 'printed' || Boolean(participant?.isPrinted);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Dedicated Participant Mobile-First Navy Header */}
      <header className="sticky top-0 z-20 bg-[#1E3A5F] text-white shadow-sm">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src="/assets/aistudio/1000000352_bf104512.png"
              alt="Logo FORKI JEPARA"
              className="h-9 w-auto shrink-0 object-contain"
            />
            <div className="min-w-0 leading-tight">
              <p className="forki-wordmark-on-dark truncate font-[family-name:var(--font-brand)] text-base font-extrabold tracking-[0.05em]">
                FORKI JEPARA
              </p>
              <p className="mt-0.5 truncate text-[11px] font-medium text-white/80">
                {(() => {
                  const rawSub = (eventDoc?.title || portalQrLabel || '').trim();
                  if (
                    !rawSub ||
                    rawSub === 'Acara Sertifikat Utama' ||
                    /^forki\.?je(?:\s*[-–—]\s*kabupaten jepara)?$/i.test(rawSub) ||
                    /^forki\s+jepara$/i.test(rawSub)
                  ) {
                    return 'Portal Peserta · Kabupaten Jepara';
                  }
                  return `Portal Peserta · ${rawSub.replace(/^forki\.?je\s*[-–—]\s*/i, '').trim()}`;
                })()}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onGoToCommitteeLogin}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3 text-xs font-medium text-white transition-colors hover:bg-white/20 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Kembali
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
        {/* Clean Mode Switcher: Kartu Anggota Forki.JE (default) vs Sertifikat Lomba */}
        <div
          className="mx-auto grid max-w-md grid-cols-2 rounded-xl border border-slate-200 bg-slate-100 p-1"
          role="tablist"
          aria-label="Pilih layanan FORKI JEPARA"
        >
          <button
            type="button"
            role="tab"
            aria-selected={portalService === 'member'}
            onClick={() => {
              setPortalService('member');
              setErrorMsg(null);
            }}
            className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors ${
              portalService === 'member'
                ? 'bg-white text-[#7D0606] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <IdCard className="h-3.5 w-3.5" aria-hidden="true" />
            Kartu Anggota
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={portalService === 'certificate'}
            onClick={() => {
              setPortalService('certificate');
              setMemberError(null);
            }}
            className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors ${
              portalService === 'certificate'
                ? 'bg-white text-[#1E3A5F] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Sertifikat Lomba
          </button>
        </div>

        {portalService === 'member' ? (
          !foundMember ? (
            <div className="mx-auto max-w-lg space-y-5">
              <div className="grid grid-cols-3 gap-2 text-center text-[11px] text-slate-600">
                {[
                  { n: '1.', label: 'Scan Barcode' },
                  { n: '2.', label: 'Isi No. Regestrasi' },
                  { n: '3.', label: 'Kartu Anggota' },
                ].map((step, idx) => (
                  <motion.div
                    key={step.n}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35, delay: idx * 0.06, ease: [0.16, 1, 0.3, 1] }}
                    whileHover={{ y: -2 }}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-2.5 shadow-2xs transition-shadow hover:shadow-sm"
                  >
                    <span className="font-mono font-bold text-[#7D0606]">{step.n}</span> {step.label}
                  </motion.div>
                ))}
              </div>

              <motion.section
                initial={{ opacity: 0, y: 16, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.4, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
                className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-shadow duration-300 hover:shadow-md sm:p-8"
              >
                <p className="text-xs font-semibold tracking-wider text-[#7D0606]">
                  FORKI Kabupaten Jepara
                </p>
                <h1 className="mt-1.5 font-serif text-2xl font-bold text-slate-900 sm:text-3xl">
                  Cek Kartu Anggota
                </h1>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  Masukkan <strong>No. Regestrasi</strong> Anda (contoh:{' '}
                  <span className="font-mono font-semibold text-slate-800">A.2026120001</span>) untuk
                  menampilkan dan mengunduh <strong>Kartu Anggota</strong> digital.
                </p>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = memberIdInput.trim();
                    if (!trimmed) {
                      setMemberError('Masukkan No. Regestrasi terlebih dahulu.');
                      return;
                    }
                    setMemberError(null);
                    setIsLookingUpMember(true);
                    void lookupForkiMemberById(trimmed)
                      .then((res) => {
                        if (!res) {
                          setFoundMember(null);
                          setMemberError(
                            `No. Regestrasi "${trimmed}" tidak ditemukan di database FORKI JEPARA. Periksa huruf, titik, dan angka pada kartu Anda.`
                          );
                          return;
                        }
                        setFoundMember(res);
                      })
                      .catch(() => {
                        setMemberError('Gagal mencari data anggota. Periksa koneksi internet Anda.');
                      })
                      .finally(() => setIsLookingUpMember(false));
                  }}
                  className="mt-6 space-y-4"
                >
                  <div>
                    <label
                      htmlFor="forki-member-id-lookup"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      No. Regestrasi / Kode ID
                    </label>
                    <input
                      id="forki-member-id-lookup"
                      type="text"
                      value={memberIdInput}
                      onChange={(e) => setMemberIdInput(e.target.value.toUpperCase())}
                      placeholder="Contoh: A.2026120001"
                      autoComplete="off"
                      required
                      className="mt-1.5 h-12 w-full rounded-lg border border-slate-300 bg-white px-4 font-mono text-base uppercase tracking-wider text-slate-900 placeholder:font-sans placeholder:text-sm placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400 focus:border-[#7D0606] focus:outline-none focus:ring-2 focus:ring-[#7D0606]/15"
                    />
                  </div>

                  {memberError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                      <span>{memberError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isLookingUpMember || !memberIdInput.trim()}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#7D0606] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#5C0404] disabled:opacity-55"
                  >
                    {isLookingUpMember ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Search className="h-4 w-4" aria-hidden="true" />
                    )}
                    Tampilkan Kartu Anggota
                  </button>
                </form>
              </motion.section>
            </div>
          ) : (
            <div className="mx-auto w-full min-w-0 max-w-2xl space-y-4">
              <button
                type="button"
                onClick={() => {
                  setFoundMember(null);
                  setMemberError(null);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#7D0606] hover:underline"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Cek No. Regestrasi Lain
              </button>

              <ForkiMemberCard
                member={foundMember}
                frontTemplateUrl={memberCardTemplates.frontDataUrl}
                backTemplateUrl={memberCardTemplates.backDataUrl}
                fitViewport
              />
            </div>
          )
        ) : !participant ? (
          <div className="mx-auto max-w-lg space-y-5">
            {/* Compact 3-step participant flow indicator */}
            <div className="grid grid-cols-3 gap-2 text-center text-[11px] text-slate-600">
              <div className="rounded-lg border border-slate-200 bg-white px-2 py-2.5">
                <span className="font-mono font-bold text-[#1E3A5F]">1.</span>{' '}
                {certSearchMode === 'name' ? 'Isi Nama Lengkap' : 'Scan / Isi Kode'}
              </div>
              <div className="rounded-lg border border-slate-200 bg-white px-2 py-2.5">
                <span className="font-mono font-bold text-[#1E3A5F]">2.</span> Pilih Sertifikat
              </div>
              <div className="rounded-lg border border-slate-200 bg-white px-2 py-2.5">
                <span className="font-mono font-bold text-[#1E3A5F]">3.</span> Unduh PDF
              </div>
            </div>

            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
              <p className="text-xs font-semibold tracking-wider text-[#9A742B]">
                Layanan Peserta Lomba
              </p>
              <h1 className="mt-1.5 font-serif text-2xl font-bold text-slate-900 sm:text-3xl">
                Cek &amp; Ambil Sertifikat
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                {certSearchMode === 'name'
                  ? 'Masukkan Nama Lengkap Anda (opsional: tambah asal instansi/perguruan jika ada nama yang sama) untuk mengunduh sertifikat PDF.'
                  : 'Masukkan kode peserta atau nomor sertifikat, atau scan barcode/QR pada kartu peserta Anda.'}
              </p>

              {/* Mode Switcher: Nama Lengkap (default) vs Kode / No. Sertifikat */}
              <div
                className="mt-5 grid grid-cols-2 rounded-lg border border-slate-200 bg-slate-100 p-0.5"
                role="tablist"
                aria-label="Pilih metode pencarian sertifikat"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={certSearchMode === 'name'}
                  onClick={() => {
                    setCertSearchMode('name');
                    setErrorMsg(null);
                    setMatchedParticipants([]);
                    void stopCamera();
                  }}
                  className={`h-8 rounded-md text-xs font-semibold transition-colors ${
                    certSearchMode === 'name'
                      ? 'bg-white text-[#1E3A5F] shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Nama Lengkap
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={certSearchMode === 'code'}
                  onClick={() => {
                    setCertSearchMode('code');
                    setErrorMsg(null);
                    setMatchedParticipants([]);
                  }}
                  className={`h-8 rounded-md text-xs font-semibold transition-colors ${
                    certSearchMode === 'code'
                      ? 'bg-white text-[#1E3A5F] shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Kode / No. Sertifikat
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (certSearchMode === 'name') {
                    void handleLookupByName(nameInput, institutionFilter);
                  } else {
                    void handleLookup(codeInput);
                  }
                }}
                className="mt-5 space-y-4"
              >
                {!initialEventId && !isSupabaseMode() && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Kode Acara Lomba
                    </label>
                    <input
                      type="text"
                      value={eventInput}
                      onChange={(e) => setEventInput(e.target.value)}
                      placeholder="Contoh: lomba-sains-2026"
                      required
                      className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                    />
                  </div>
                )}

                {certSearchMode === 'name' ? (
                  <>
                    <div>
                      <label
                        htmlFor="cert-name-lookup"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Nama Lengkap Peserta
                      </label>
                      <input
                        id="cert-name-lookup"
                        type="text"
                        value={nameInput}
                        onChange={(e) => setNameInput(e.target.value)}
                        placeholder="Ketik nama lengkap Anda…"
                        autoComplete="name"
                        required
                        className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="cert-inst-lookup"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Asal Instansi / Perguruan{' '}
                        <span className="font-normal text-slate-400">(Opsional)</span>
                      </label>
                      <input
                        id="cert-inst-lookup"
                        type="text"
                        value={institutionFilter}
                        onChange={(e) => setInstitutionFilter(e.target.value)}
                        placeholder="Contoh: INKAI / SDN 1 Jepara"
                        autoComplete="organization"
                        className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                      />
                      <p className="mt-1 text-[11px] text-slate-500">
                        Membantu menyaring hasil jika terdapat nama peserta yang sama.
                      </p>
                    </div>
                  </>
                ) : (
                  <div>
                    <label
                      htmlFor="cert-code-lookup"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Kode Peserta / Nomor Sertifikat
                    </label>
                    <div className="mt-1.5 flex gap-2">
                      <input
                        id="cert-code-lookup"
                        type="text"
                        value={codeInput}
                        onChange={(e) => setCodeInput(e.target.value)}
                        placeholder="Contoh: 001/SERT/2026 atau PSR-0001"
                        autoComplete="off"
                        required
                        className="h-11 flex-1 rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                      />
                      <button
                        type="button"
                        onClick={() => (cameraOpen ? void stopCamera() : void startCamera())}
                        className="inline-flex h-11 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                        title={cameraOpen ? 'Tutup kamera' : 'Scan dengan kamera HP'}
                      >
                        {cameraOpen ? (
                          <>
                            <CameraOff className="h-4 w-4 text-red-700" aria-hidden="true" />
                            Tutup
                          </>
                        ) : (
                          <>
                            <Camera className="h-4 w-4 text-[#1E3A5F]" aria-hidden="true" />
                            Scan
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {cameraOpen && certSearchMode === 'code' && (
                  <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-900/5 p-2">
                    <div id="portal-qr-region" className="mx-auto w-full max-w-[320px]" />
                    <p className="mt-2 text-center text-xs text-slate-600">
                      Arahkan kamera ke barcode atau QR Code kartu peserta Anda.
                    </p>
                  </div>
                )}

                {cameraError && (
                  <p className="text-xs text-red-700">{cameraError}</p>
                )}

                {errorMsg && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    isLookingUp ||
                    isLoadingEvent ||
                    (certSearchMode === 'name'
                      ? nameInput.trim().length < 3
                      : !codeInput.trim())
                  }
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-5 text-sm font-semibold text-white hover:bg-[#162C49] disabled:opacity-55"
                >
                  {isLookingUp || isLoadingEvent ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Search className="h-4 w-4" aria-hidden="true" />
                  )}
                  Cek Sertifikat Saya
                </button>
              </form>

              {matchedParticipants.length > 1 && (
                <div className="mt-6 space-y-2.5 border-t border-slate-100 pt-5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-900">
                      Ditemukan {matchedParticipants.length} sertifikat — pilih milik Anda:
                    </p>
                  </div>
                  <div className="space-y-2">
                    {matchedParticipants.map((item) => (
                      <button
                        key={item.barcodeKey}
                        type="button"
                        onClick={() => setParticipant(item)}
                        className="flex w-full items-start justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-left transition-colors hover:border-[#1E3A5F] hover:bg-[#1E3A5F]/5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">
                            {item.name}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-600">
                            {[item.institution, item.category, item.award]
                              .filter(Boolean)
                              .join(' · ') || 'Peserta'}
                          </p>
                          {item.eventName && (
                            <p className="mt-0.5 truncate text-[11px] text-slate-500">
                              {item.eventName}
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 rounded-md bg-white px-2 py-1 font-mono text-[10px] font-semibold text-[#1E3A5F] ring-1 ring-slate-200">
                          {item.certificateNumber || item.barcode}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-4">
              {matchedParticipants.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setParticipant(null);
                    setPreviewDataUrl(null);
                    setNoticeMsg(null);
                    setErrorMsg(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E3A5F] hover:underline"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Kembali ke Daftar ({matchedParticipants.length})
                </button>
              )}
              <button
                type="button"
                onClick={handleResetLookup}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#1E3A5F] hover:underline"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Cek Sertifikat Lain
              </button>
            </div>

            {noticeMsg && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                <span>{noticeMsg}</span>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Live print queue status banner */}
            {isWaiting ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-5">
                <div className="flex items-start gap-3">
                  <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
                  <div>
                    <h2 className="text-sm font-bold text-amber-900">
                      Dalam Antrian Cetak Panitia
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-amber-800">
                      Permintaan cetak Anda sedang menunggu giliran di printer meja panitia. Halaman
                      ini akan otomatis berubah ketika sertifikat selesai dicetak.
                    </p>
                    {ticket?.requestedAt && (
                      <p className="mt-1.5 font-mono text-[11px] text-amber-800 tabular-nums">
                        Masuk antrian: {ticket.requestedAt}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ) : isAlreadyPrinted ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
                  <div>
                    <h2 className="text-sm font-bold text-emerald-900">
                      Sertifikat Sudah Dicetak — Silakan Ambil di Meja Panitia
                    </h2>
                    <p className="mt-1 text-xs text-emerald-800">
                      Tunjukkan kode{' '}
                      <span className="font-mono font-semibold">
                        {resolveCertificateBarcodeValue(participant)}
                      </span>{' '}
                      saat mengambil sertifikat fisik Anda.
                    </p>
                  </div>
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Preview */}
              <div className="lg:col-span-7">
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white p-3">
                  <div className="relative aspect-[1.414/1] w-full overflow-hidden rounded-lg bg-slate-100">
                    {isRendering || !previewDataUrl ? (
                      <div className="flex h-full items-center justify-center gap-2 text-xs text-slate-500">
                        <Loader2 className="h-4 w-4 animate-spin text-[#1E3A5F]" />
                        Menyiapkan pratinjau sertifikat…
                      </div>
                    ) : (
                      <img
                        src={previewDataUrl}
                        alt={`Pratinjau sertifikat ${participant.name}`}
                        className="h-full w-full object-contain"
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Actions & identity */}
              <div className="flex flex-col justify-between gap-5 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
                <div className="space-y-3">
                  <div>
                    <p className="font-mono text-xs font-medium text-[#9A742B]">
                      {resolveCertificateBarcodeValue(participant)}
                    </p>
                    <h2 className="mt-1 text-xl font-bold text-slate-900">{participant.name}</h2>
                  </div>

                  <dl className="space-y-2 border-t border-slate-100 pt-3 text-xs">
                    {participant.institution && (
                      <div className="flex justify-between gap-3">
                        <dt className="text-slate-500">Instansi</dt>
                        <dd className="text-right font-medium text-slate-800">
                          {participant.institution}
                        </dd>
                      </div>
                    )}
                    {participant.category && (
                      <div className="flex justify-between gap-3">
                        <dt className="text-slate-500">Kategori</dt>
                        <dd className="text-right font-medium text-slate-800">
                          {participant.category}
                        </dd>
                      </div>
                    )}
                    {participant.award && (
                      <div className="flex justify-between gap-3">
                        <dt className="text-slate-500">Predikat</dt>
                        <dd className="text-right font-semibold text-slate-900">
                          {participant.award}
                        </dd>
                      </div>
                    )}
                    {participant.eventName && (
                      <div className="flex justify-between gap-3">
                        <dt className="text-slate-500">Event</dt>
                        <dd className="text-right font-medium text-slate-800">
                          {participant.eventName}
                        </dd>
                      </div>
                    )}
                    {participant.organizer && (
                      <div className="flex justify-between gap-3">
                        <dt className="text-slate-500">Penyelenggara</dt>
                        <dd className="text-right font-medium text-slate-800">
                          {participant.organizer}
                        </dd>
                      </div>
                    )}
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">Unduh PDF</dt>
                      <dd className="font-mono text-slate-700 tabular-nums">
                        {participant.isDownloaded
                          ? `Sudah (${participant.downloadCount}x)`
                          : 'Belum'}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="space-y-2.5 border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    onClick={() => void handleDownloadPdf()}
                    disabled={isDownloading || isRendering}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-4 text-sm font-semibold text-white hover:bg-[#162C49] disabled:opacity-55"
                  >
                    {isDownloading ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="h-4 w-4" aria-hidden="true" />
                    )}
                    Unduh PDF ke Perangkat
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleEnqueuePrint()}
                    disabled={isQueueing || isWaiting}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-[#1E3A5F] bg-white px-4 text-sm font-semibold text-[#1E3A5F] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isQueueing ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Printer className="h-4 w-4" aria-hidden="true" />
                    )}
                    {isWaiting
                      ? 'Sudah di Antrian Cetak'
                      : isAlreadyPrinted
                        ? 'Minta Cetak Ulang ke Panitia'
                        : 'Masuk Antrian Cetak Panitia'}
                  </button>

                  <p className="pt-1 text-center text-[11px] leading-relaxed text-slate-500">
                    Ingin dicetak fisik? Pilih <strong>Masuk Antrian Cetak Panitia</strong> agar
                    langsung tampil di printer meja panitia.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

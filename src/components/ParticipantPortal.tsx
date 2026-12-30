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
import {
  buildMemberTtlMap,
  enrichParticipantWithMemberTtl,
  enrichParticipantsWithMemberTtl,
  extractCleanCodeFromUrl,
  normalizePersonNameKey,
  resolveCertificateBarcodeValue,
} from '../lib/certificateUtils';
import { usePhoneViewportMetrics } from '../lib/phoneLayout';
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
  type CertificateOrientation,
  DEFAULT_CERT_CONFIG,
  downloadCertificatePdf,
  generateCertificateDataUrl,
  resolveCertificateOrientation,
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
  const { forceMobile, zoom, minHeightPx } = usePhoneViewportMetrics();
  const [portalService, setPortalService] = useState<'member' | 'certificate'>('member');
  const [memberIdInput, setMemberIdInput] = useState(initialCode);
  const [foundMember, setFoundMember] = useState<ForkiMember | null>(null);
  const [isLookingUpMember, setIsLookingUpMember] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [memberCertificates, setMemberCertificates] = useState<Participant[]>([]);
  const [isLoadingMemberCerts, setIsLoadingMemberCerts] = useState(false);
  const [memberCertError, setMemberCertError] = useState(false);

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
  const [previewOrientation, setPreviewOrientation] = useState<CertificateOrientation>('portrait');
  const [isRendering, setIsRendering] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isQueueing, setIsQueueing] = useState(false);
  const [ticket, setTicket] = useState<PrintQueueItem | null>(null);

  // Camera scanner state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const qrRef = useRef<Html5Qrcode | null>(null);
  const loadedEventRef = useRef<string>('');
  const knownMemberTtlRef = useRef<Map<string, string>>(new Map());

  const applyKnownMemberTtl = useCallback(
    (item: Participant, overrideMember?: ForkiMember | null): Participant => {
      const ttlMap = new Map(knownMemberTtlRef.current);
      if (overrideMember?.ttl?.trim()) {
        for (const [k, v] of buildMemberTtlMap([overrideMember]).entries()) {
          if (!ttlMap.has(k)) ttlMap.set(k, v);
        }
      }
      return enrichParticipantWithMemberTtl(item, ttlMap);
    },
    []
  );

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
  }, [eventDoc, portalQrLabel]);

  // Automatically check certificates/ijazah linked by full name whenever a KTA is found
  useEffect(() => {
    if (!foundMember) {
      setMemberCertificates([]);
      setIsLoadingMemberCerts(false);
      setMemberCertError(false);
      return;
    }
    if (foundMember.ttl?.trim()) {
      for (const [k, v] of buildMemberTtlMap([foundMember]).entries()) {
        knownMemberTtlRef.current.set(k, v);
      }
    }
    const cleanName = foundMember.name.trim().replace(/\s+/g, ' ');
    if (cleanName.length < 3) {
      setMemberCertificates([]);
      setIsLoadingMemberCerts(false);
      setMemberCertError(false);
      return;
    }
    const slug = sanitizeEventSlug(eventInput || activeEventId || 'acara-utama');
    let active = true;
    setIsLoadingMemberCerts(true);
    setMemberCertError(false);
    setMemberCertificates([]);

    void (async () => {
      try {
        if (!isSupabaseMode() && !slug) return;
        const results = await lookupCertificatesByName(slug, cleanName, '');
        if (!active) return;
        const enriched = enrichParticipantsWithMemberTtl(
          results,
          buildMemberTtlMap([foundMember])
        );
        setMemberCertificates(enriched);
        if (enriched.length > 0) {
          void loadPublicEventAndTemplate(slug);
        }
      } catch {
        if (active) setMemberCertError(true);
      } finally {
        if (active) setIsLoadingMemberCerts(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [foundMember, eventInput, activeEventId, loadPublicEventAndTemplate]);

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
        const [orientation, url] = await Promise.all([
          resolveCertificateOrientation(certConfig),
          generateCertificateDataUrl(certConfig, participant),
        ]);
        if (!cancelled) {
          setPreviewOrientation(orientation);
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
        setParticipant(applyKnownMemberTtl(found, foundMember));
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
    [eventInput, activeEventId, loadPublicEventAndTemplate, stopCamera, applyKnownMemberTtl, foundMember]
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
        const enriched = results.map((r) => applyKnownMemberTtl(r, foundMember));
        if (enriched.length === 1) {
          setParticipant(enriched[0]);
        } else {
          setMatchedParticipants(enriched);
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
    [eventInput, activeEventId, loadPublicEventAndTemplate, applyKnownMemberTtl, foundMember]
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
    const cleanedCode = extractCleanCodeFromUrl(initialCode);
    if (cleanedCode) {
      setPortalService('certificate');
      setCertSearchMode('code');
      setCodeInput(cleanedCode);
      void handleLookup(cleanedCode, initialEventId || 'acara-utama');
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
      const targetParticipant = applyKnownMemberTtl(participant, foundMember);
      await downloadCertificatePdf(certConfig, targetParticipant);
      const updated = await recordParticipantDownload(activeEventId, targetParticipant);
      setParticipant({
        ...updated,
        ttl: updated.ttl || targetParticipant.ttl || '',
      });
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
    <div className="min-h-dvh w-full overflow-x-hidden bg-white text-neutral-950">
      <div
        className={`flex flex-col bg-white ${minHeightPx ? '' : 'min-h-dvh'}`}
        style={
          zoom > 1
            ? { zoom, minHeight: minHeightPx ? `${minHeightPx}px` : undefined }
            : undefined
        }
      >
        {/* Calm White Top Bar matching AuthLanding */}
        <header className="sticky top-0 z-20 border-b border-neutral-200/80 bg-white">
          <div
            className={`mx-auto flex h-[68px] items-center justify-between gap-4 ${
              forceMobile ? 'px-5' : 'max-w-5xl px-5 sm:px-8'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <img
                src="/assets/aistudio/1000000352_bf104512.png"
                alt="Logo FORKI JEPARA"
                className="h-9 w-auto shrink-0 object-contain"
              />
              <span className="forki-wordmark font-[family-name:var(--font-brand)] text-[17px] font-extrabold tracking-[0.05em] whitespace-nowrap shrink-0">
                FORKI JEPARA
              </span>
            </div>
            <button
              type="button"
              onClick={onGoToCommitteeLogin}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3.5 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-400 hover:text-neutral-950 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Kembali
            </button>
          </div>
        </header>

        {/* Clean Underline Service Navigation */}
        <div className="border-b border-neutral-200 bg-white">
          <div
            className={`mx-auto flex items-center gap-7 ${
              forceMobile ? 'px-5' : 'max-w-5xl px-5 sm:px-8'
            }`}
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
              className={`inline-flex h-12 items-center border-b-2 text-sm font-medium transition-colors whitespace-nowrap ${
                portalService === 'member'
                  ? 'border-neutral-950 text-neutral-950'
                  : 'border-transparent text-neutral-500 hover:text-neutral-950'
              }`}
            >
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
              className={`inline-flex h-12 items-center border-b-2 text-sm font-medium transition-colors whitespace-nowrap ${
                portalService === 'certificate'
                  ? 'border-neutral-950 text-neutral-950'
                  : 'border-transparent text-neutral-500 hover:text-neutral-950'
              }`}
            >
              Sertifikat Lomba
            </button>
          </div>
        </div>

        <main
          className={`mx-auto w-full flex-1 ${
            forceMobile ? 'px-5 py-10' : 'max-w-5xl px-5 py-10 sm:px-8 sm:py-14'
          }`}
        >
          {portalService === 'member' ? (
            !foundMember ? (
              <motion.section
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.16 }}
                className="mx-auto max-w-md"
              >
                <h1
                  className={`font-[family-name:var(--font-display)] text-2xl font-bold tracking-[-0.02em] text-neutral-950 ${
                    forceMobile ? '' : 'sm:text-3xl'
                  }`}
                >
                  Cek Kartu Anggota
                </h1>
              <p className="mt-2 text-sm leading-relaxed text-neutral-600">
                Masukkan No. Registrasi pada kartu atlet untuk melihat status dan mengunduh KTA
                digital.
              </p>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = memberIdInput.trim();
                  if (!trimmed) {
                    setMemberError('Masukkan No. Registrasi terlebih dahulu.');
                    return;
                  }
                  setMemberError(null);
                  setIsLookingUpMember(true);
                  void lookupForkiMemberById(trimmed)
                    .then((res) => {
                      if (!res) {
                        setFoundMember(null);
                        setMemberError(
                          `No. Registrasi "${trimmed}" tidak ditemukan di database FORKI JEPARA. Periksa huruf, titik, dan angka pada kartu Anda.`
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
                className="mt-7 space-y-4"
              >
                <div>
                  <label
                    htmlFor="forki-member-id-lookup"
                    className="block text-xs font-medium text-neutral-700"
                  >
                    No. Registrasi
                  </label>
                  <input
                    id="forki-member-id-lookup"
                    type="text"
                    value={memberIdInput}
                    onChange={(e) => setMemberIdInput(e.target.value.toUpperCase())}
                    placeholder="Contoh: A.2026120001"
                    autoComplete="off"
                    required
                    className="mt-1.5 h-11 w-full rounded-md border border-neutral-300 bg-white px-3.5 font-mono text-sm uppercase tracking-wider text-neutral-950 placeholder:font-sans placeholder:normal-case placeholder:tracking-normal placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                  />
                </div>

                {memberError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-900"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                    <span>{memberError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isLookingUpMember}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-neutral-950 px-5 text-sm font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-60"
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
          ) : (
            <div className="mx-auto w-full min-w-0 max-w-2xl space-y-4">
              <button
                type="button"
                onClick={() => {
                  setFoundMember(null);
                  setMemberError(null);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 hover:text-neutral-950 hover:underline"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Cek No. Registrasi Lain
              </button>

              <ForkiMemberCard
                member={foundMember}
                frontTemplateUrl={memberCardTemplates.frontDataUrl}
                backTemplateUrl={memberCardTemplates.backDataUrl}
                fitViewport
                forceMobile={forceMobile}
              />

              {/* Linked Certificates & Ijazah auto-checked by member full name */}
              <section className="mt-8 border-t border-neutral-200 pt-6">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="font-[family-name:var(--font-display)] text-base font-semibold text-neutral-950">
                    Sertifikat &amp; Ijazah
                  </h2>
                  {!isLoadingMemberCerts && !memberCertError && memberCertificates.length > 0 && (
                    <span className="text-xs font-medium text-neutral-500 tabular-nums">
                      {memberCertificates.length} ditemukan
                    </span>
                  )}
                </div>

                {isLoadingMemberCerts ? (
                  <div className="mt-3 flex items-center gap-2 text-xs text-neutral-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Memeriksa sertifikat atas nama {foundMember.name}…
                  </div>
                ) : memberCertError ? (
                  <p className="mt-2 text-xs text-neutral-500">
                    Gagal memeriksa data sertifikat saat ini. Silakan coba lewat tab Sertifikat
                    Lomba.
                  </p>
                ) : memberCertificates.length === 0 ? (
                  <p className="mt-2 text-xs text-neutral-500">
                    Belum ada sertifikat atau ijazah tercatat atas nama ini.
                  </p>
                ) : (
                  <ul className="mt-3 divide-y divide-neutral-200 border-y border-neutral-200">
                    {memberCertificates.map((item) => (
                      <li key={item.barcodeKey}>
                        <button
                          type="button"
                          onClick={() => {
                            const slug = sanitizeEventSlug(
                              eventInput || activeEventId || 'acara-utama'
                            );
                            if (slug) void loadPublicEventAndTemplate(slug);
                            setErrorMsg(null);
                            setNoticeMsg(null);
                            setMatchedParticipants(memberCertificates);
                            setParticipant(item);
                            setPortalService('certificate');
                          }}
                          className="flex w-full items-center justify-between gap-4 py-3.5 text-left transition-colors hover:bg-neutral-50"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-neutral-950">
                              {item.eventName || item.award || item.category || 'Sertifikat'}
                            </p>
                            <p className="mt-0.5 truncate text-xs text-neutral-500">
                              {[item.institution, item.category, item.award]
                                .filter(Boolean)
                                .join(' · ') || item.name}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-3">
                            <span
                              className={`font-mono text-[11px] text-neutral-500 tabular-nums ${
                                forceMobile ? 'hidden' : 'hidden sm:inline'
                              }`}
                            >
                              {item.certificateNumber || item.barcode}
                            </span>
                            <span className="text-xs font-medium text-neutral-950 whitespace-nowrap">
                              Lihat →
                            </span>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )
        ) : isLookingUp ? (
          <div className="flex flex-col items-center justify-center py-28 text-center">
            <Loader2 className="h-10 w-10 animate-spin text-neutral-950" />
            <p className="mt-3 text-sm font-semibold text-neutral-900">
              Memuat data sertifikat...
            </p>
            <p className="mt-1 text-xs text-neutral-500">
              Mohon tunggu sebentar sementara sistem memverifikasi nomor sertifikat Anda.
            </p>
          </div>
        ) : !participant ? (
          <section className="mx-auto max-w-md">
            <h1
              className={`font-[family-name:var(--font-display)] text-2xl font-bold tracking-[-0.02em] text-neutral-950 ${
                forceMobile ? '' : 'sm:text-3xl'
              }`}
            >
              Cek Sertifikat
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-neutral-600">
              {certSearchMode === 'name'
                ? 'Masukkan nama lengkap peserta untuk mengunduh sertifikat PDF atau ijazah UKT.'
                : 'Masukkan kode peserta atau nomor sertifikat, atau pindai QR pada kartu Anda.'}
            </p>

            <div className="mt-6">
              {/* Hairline underline mode switcher: Nama Lengkap vs Kode / No. Sertifikat */}
              <div
                className="flex items-center gap-6 border-b border-neutral-200"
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
                  className={`border-b-2 pb-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    certSearchMode === 'name'
                      ? 'border-neutral-950 text-neutral-950'
                      : 'border-transparent text-neutral-500 hover:text-neutral-950'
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
                  className={`border-b-2 pb-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    certSearchMode === 'code'
                      ? 'border-neutral-950 text-neutral-950'
                      : 'border-transparent text-neutral-500 hover:text-neutral-950'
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
                className="mt-6 space-y-4"
              >
                {!initialEventId && !isSupabaseMode() && (
                  <div>
                    <label className="block text-xs font-medium text-neutral-700">
                      Kode Acara Lomba
                    </label>
                    <input
                      type="text"
                      value={eventInput}
                      onChange={(e) => setEventInput(e.target.value)}
                      placeholder="Contoh: lomba-sains-2026"
                      required
                      className="mt-1.5 h-11 w-full rounded-md border border-neutral-300 bg-white px-3.5 font-mono text-sm text-neutral-950 placeholder:font-sans placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                    />
                  </div>
                )}

                {certSearchMode === 'name' ? (
                  <>
                    <div>
                      <label
                        htmlFor="cert-name-lookup"
                        className="block text-xs font-medium text-neutral-700"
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
                        className="mt-1.5 h-11 w-full rounded-md border border-neutral-300 bg-white px-3.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="cert-inst-lookup"
                        className="block text-xs font-medium text-neutral-700"
                      >
                        Asal Instansi / Perguruan{' '}
                        <span className="font-normal text-neutral-400">(opsional)</span>
                      </label>
                      <input
                        id="cert-inst-lookup"
                        type="text"
                        value={institutionFilter}
                        onChange={(e) => setInstitutionFilter(e.target.value)}
                        placeholder="Contoh: INKAI / SDN 1 Jepara"
                        autoComplete="organization"
                        className="mt-1.5 h-11 w-full rounded-md border border-neutral-300 bg-white px-3.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                      />
                    </div>
                  </>
                ) : (
                  <div>
                    <label
                      htmlFor="cert-code-lookup"
                      className="block text-xs font-medium text-neutral-700"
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
                        className="h-11 flex-1 rounded-md border border-neutral-300 bg-white px-3.5 font-mono text-sm text-neutral-950 placeholder:font-sans placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                      />
                      <button
                        type="button"
                        onClick={() => (cameraOpen ? void stopCamera() : void startCamera())}
                        className="inline-flex h-11 items-center justify-center gap-1.5 rounded-md border border-neutral-300 bg-white px-3 text-xs font-medium text-neutral-800 hover:border-neutral-900 hover:bg-neutral-50 whitespace-nowrap shrink-0"
                        title={cameraOpen ? 'Tutup kamera' : 'Scan dengan kamera HP'}
                      >
                        {cameraOpen ? (
                          <>
                            <CameraOff className="h-4 w-4 text-red-700" aria-hidden="true" />
                            Tutup
                          </>
                        ) : (
                          <>
                            <Camera className="h-4 w-4" aria-hidden="true" />
                            Scan
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {cameraOpen && certSearchMode === 'code' && (
                  <div className="overflow-hidden rounded-lg border border-neutral-200 bg-neutral-50 p-2">
                    <div id="portal-qr-region" className="mx-auto w-full max-w-[320px]" />
                    <p className="mt-2 text-center text-xs text-neutral-600">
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
                    className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-900"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isLookingUp || isLoadingEvent}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-neutral-950 px-5 text-sm font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-60"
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
                <div className="mt-6 space-y-2.5 border-t border-neutral-200 pt-5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#0F1114]">
                      Ditemukan {matchedParticipants.length} sertifikat — pilih milik Anda:
                    </p>
                  </div>
                  <div className="space-y-2">
                    {matchedParticipants.map((item) => (
                      <button
                        key={item.barcodeKey}
                        type="button"
                        onClick={() => setParticipant(applyKnownMemberTtl(item, foundMember))}
                        className="flex w-full items-start justify-between gap-3 rounded border border-neutral-300 bg-white p-3.5 text-left transition-colors hover:border-[#0F1114] hover:bg-neutral-50"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[#0F1114]">
                            {item.name}
                          </p>
                          {item.ttl && (
                            <p className="mt-0.5 truncate text-[11px] font-medium text-neutral-600">
                              TTL: {item.ttl}
                            </p>
                          )}
                          <p className="mt-0.5 text-xs text-neutral-600">
                            {[item.institution, item.category, item.award]
                              .filter(Boolean)
                              .join(' · ') || 'Peserta'}
                          </p>
                          {(item.eventName || item.organizer) && (
                            <p className="mt-0.5 truncate text-[11px] text-neutral-500">
                              {[item.eventName, item.organizer].filter(Boolean).join(' · ')}
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 rounded border border-neutral-300 bg-[#FAFAFB] px-2 py-1 font-mono text-[10px] font-semibold text-[#0F1114]">
                          {item.certificateNumber || item.barcode}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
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
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F1114] hover:underline"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Kembali ke Daftar ({matchedParticipants.length})
                </button>
              )}
              <button
                type="button"
                onClick={handleResetLookup}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600 hover:text-[#0F1114] hover:underline"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Cek Sertifikat Lain
              </button>
            </div>

            {noticeMsg && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-950"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                <span>{noticeMsg}</span>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Live print queue status banner */}
            {isWaiting ? (
              <div className="rounded border border-amber-300 bg-amber-50 p-5">
                <div className="flex items-start gap-3">
                  <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" aria-hidden="true" />
                  <div>
                    <h2 className="text-sm font-bold text-amber-950">
                      Dalam Antrian Cetak Panitia
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-amber-900">
                      Permintaan cetak Anda sedang menunggu giliran di printer meja panitia. Halaman
                      ini akan otomatis berubah ketika sertifikat selesai dicetak.
                    </p>
                    {ticket?.requestedAt && (
                      <p className="mt-1.5 font-mono text-[11px] text-amber-900 tabular-nums">
                        Masuk antrian: {ticket.requestedAt}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ) : isAlreadyPrinted ? (
              <div className="rounded border border-emerald-300 bg-emerald-50 p-5">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
                  <div>
                    <h2 className="text-sm font-bold text-emerald-950">
                      Sertifikat Sudah Dicetak — Silakan Ambil di Meja Panitia
                    </h2>
                    <p className="mt-1 text-xs text-emerald-900">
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

            <div className={`grid grid-cols-1 gap-6 ${forceMobile ? '' : 'lg:grid-cols-12'}`}>
              {/* Preview */}
              <div className={forceMobile ? '' : 'lg:col-span-7'}>
                <div className="overflow-hidden border border-neutral-300 bg-white p-3">
                  <div
                    className={`relative w-full overflow-hidden bg-neutral-100 ${
                      previewOrientation === 'portrait'
                        ? 'mx-auto aspect-[210/297] max-w-[480px]'
                        : 'aspect-[297/210]'
                    }`}
                  >
                    {isRendering || !previewDataUrl ? (
                      <div className="flex h-full items-center justify-center gap-2 text-xs text-neutral-500">
                        <Loader2 className="h-4 w-4 animate-spin text-[#0F1114]" />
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
              <div
                className={`flex flex-col justify-between gap-5 border border-neutral-300 bg-white p-6 ${
                  forceMobile ? '' : 'lg:col-span-5'
                }`}
              >
                <div className="space-y-3">
                  <div>
                    <p className="font-mono text-xs font-semibold text-[#8F6000]">
                      {resolveCertificateBarcodeValue(participant)}
                    </p>
                    <h2 className="mt-1 font-[family-name:var(--font-display)] text-xl font-bold text-[#0F1114]">
                      {participant.name}
                    </h2>
                  </div>

                  <dl className="space-y-2 border-t border-neutral-200 pt-3 text-xs">
                    <div className="flex justify-between gap-3">
                      <dt className="shrink-0 text-neutral-500">Nomor Sertifikat</dt>
                      <dd className="text-right font-mono font-medium text-[#0F1114]">
                        {participant.certificateNumber || resolveCertificateBarcodeValue(participant) || '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="shrink-0 text-neutral-500">Tempat / Tanggal Lahir</dt>
                      <dd className="text-right font-medium text-[#0F1114]">
                        {participant.ttl || '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="shrink-0 text-neutral-500">Pengcab / Instansi</dt>
                      <dd className="text-right font-medium text-[#0F1114]">
                        {participant.institution || '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="shrink-0 text-neutral-500">Sabuk / Kategori</dt>
                      <dd className="text-right font-medium text-[#0F1114]">
                        {participant.category || '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="shrink-0 text-neutral-500">Kyu / Predikat</dt>
                      <dd className="text-right font-semibold text-[#0F1114]">
                        {participant.award || '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="shrink-0 text-neutral-500">Tanggal Ujian / Event</dt>
                      <dd className="text-right font-medium text-[#0F1114]">
                        {participant.eventName || '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="shrink-0 text-neutral-500">Dikeluarkan</dt>
                      <dd className="text-right font-medium text-[#0F1114]">
                        {participant.organizer || '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="shrink-0 text-neutral-500">Unduh PDF</dt>
                      <dd className="font-mono text-neutral-700 tabular-nums">
                        {participant.isDownloaded
                          ? `Sudah (${participant.downloadCount}x)`
                          : 'Belum'}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="space-y-2.5 border-t border-neutral-200 pt-4">
                  <button
                    type="button"
                    onClick={() => void handleDownloadPdf()}
                    disabled={isDownloading || isRendering}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded bg-[#0F1114] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#23272D] disabled:opacity-55"
                  >
                    {isDownloading ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="h-4 w-4 text-[#EAB308]" aria-hidden="true" />
                    )}
                    Unduh PDF ke Perangkat
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleEnqueuePrint()}
                    disabled={isQueueing || isWaiting}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded border border-[#0F1114] bg-white px-4 text-sm font-semibold text-[#0F1114] transition-colors hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-60"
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

                  <p className="pt-1 text-center text-[11px] leading-relaxed text-neutral-500">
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
    </div>
  );
};

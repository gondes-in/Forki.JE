import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  UserRound,
} from 'lucide-react';
import type { ForkiMember, ForkiMemberInput, ForkiMemberStatus } from '../types';
import { lookupForkiMemberById, upsertForkiMember } from '../lib/forkiMemberService';
import {
  DEFAULT_FORKI_VALID_UNTIL,
  FORKI_MAX_ADDRESS_LEN,
  FORKI_MAX_ID_LEN,
  FORKI_MAX_NAME_LEN,
  FORKI_MAX_PERGURUAN_LEN,
  FORKI_MAX_PHOTO_CHARS,
  FORKI_MAX_PHOTO_URL_LEN,
  FORKI_MAX_TTL_LEN,
  FORKI_MAX_VALID_UNTIL_LEN,
  normalizeForkiMemberKey,
  normalizeForkiPhotoUrl,
} from '../lib/forkiMemberUtils';
import { loadOrientedPhotoDataUrl } from '../lib/imageCompress';
import { FORKI_CARD_TEMPLATE_URL, ForkiMemberCard } from './ForkiMemberCard';
import { ForkiPhotoCropModal } from './ForkiPhotoCropModal';

interface ForkiCardEditorProps {
  isAdmin: boolean;
  frontTemplateUrl?: string | null;
  backTemplateUrl?: string | null;
}

const DEFAULT_DRAFT: ForkiMemberInput = {
  noUrut: 1,
  memberId: 'A.2026120001',
  name: 'RATU BILQIS CAMILLA ADDAKHIL',
  ttl: 'JEPARA, 12 SEPTEMBER 2021',
  address: 'BANGSRI, RT 002 RW 017',
  perguruan: 'INKANAS',
  validUntil: DEFAULT_FORKI_VALID_UNTIL,
  status: 'aktif',
  photoUrl: '',
  photoDataUrl: null,
  removePhoto: false,
};

export const ForkiCardEditor: React.FC<ForkiCardEditorProps> = ({
  isAdmin,
  frontTemplateUrl,
  backTemplateUrl,
}) => {
  const [draft, setDraft] = useState<ForkiMemberInput>(DEFAULT_DRAFT);
  const [lookupInput, setLookupInput] = useState('');
  const [loadingLookup, setLoadingLookup] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [rawUploadedPhotoUrl, setRawUploadedPhotoUrl] = useState<string | null>(null);
  const [cropSourceUrl, setCropSourceUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const previewMember = useMemo<ForkiMember>(() => {
    const cleanId = draft.memberId.trim().toUpperCase() || 'A.2026120001';
    const cleanName = draft.name.trim().toUpperCase() || 'NAMA ATLET';
    return {
      noUrut: draft.noUrut ?? 1,
      memberKey: normalizeForkiMemberKey(cleanId) || 'A_2026120001',
      memberId: cleanId,
      name: cleanName,
      nameLower: cleanName.toLowerCase(),
      ttl: draft.ttl.trim().toUpperCase(),
      address: draft.address.trim().toUpperCase(),
      perguruan: draft.perguruan.trim().toUpperCase(),
      validUntil: (draft.validUntil || '').trim().toUpperCase() || DEFAULT_FORKI_VALID_UNTIL,
      status: draft.status === 'nonaktif' ? 'nonaktif' : 'aktif',
      hasPhoto: Boolean(draft.photoDataUrl),
      photoUrl: normalizeForkiPhotoUrl(draft.photoUrl),
      photoDataUrl: draft.photoDataUrl || null,
      createdBy: 'preview',
      createdAt: null,
      updatedAt: null,
    };
  }, [draft]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setUploadingPhoto(true);
    try {
      const oriented = await loadOrientedPhotoDataUrl(file);
      setCropSourceUrl(oriented);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memproses foto. Gunakan file JPG atau PNG.'
      );
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleLoadFromDb = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = lookupInput.trim();
    if (!trimmed) {
      setErrorMsg('Masukkan No. Regestrasi yang ingin dimuat.');
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoadingLookup(true);
    try {
      const found = await lookupForkiMemberById(trimmed);
      if (!found) {
        setErrorMsg(`Data anggota "${trimmed}" tidak ditemukan di database.`);
        return;
      }
      setDraft({
        noUrut: found.noUrut || 1,
        memberId: found.memberId,
        name: found.name,
        ttl: found.ttl,
        address: found.address,
        perguruan: found.perguruan,
        validUntil: found.validUntil || DEFAULT_FORKI_VALID_UNTIL,
        status: found.status,
        photoUrl: found.photoUrl || '',
        photoDataUrl: found.photoDataUrl || null,
        removePhoto: false,
      });
      setRawUploadedPhotoUrl(null);
      setCropSourceUrl(null);
      setSuccessMsg(`Data ${found.name} (${found.memberId}) berhasil dimuat.`);
    } catch {
      setErrorMsg('Gagal memuat data anggota dari database.');
    } finally {
      setLoadingLookup(false);
    }
  };

  const handleSaveToDb = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setSaving(true);
    try {
      const saved = await upsertForkiMember(draft);
      setSuccessMsg(
        `Kartu anggota ${saved.name} (${saved.memberId}) berhasil disimpan ke database FORKI JEPARA.`
      );
    } catch (err) {
      let friendly = 'Gagal menyimpan data kartu anggota ke database.';
      if (err instanceof Error) {
        try {
          const parsed = JSON.parse(err.message) as { error?: string };
          friendly = parsed.error || friendly;
        } catch {
          friendly = err.message || friendly;
        }
      }
      setErrorMsg(friendly);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setDraft(DEFAULT_DRAFT);
    setRawUploadedPhotoUrl(null);
    setCropSourceUrl(null);
    setLookupInput('');
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Manual Input Form + Photo Upload */}
        <div className="min-w-0 space-y-5 xl:col-span-5">
          {/* Quick Load Existing Athlete from Database */}
          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <h2 className="text-sm font-semibold text-slate-900">Muat dari Database (Opsional)</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Ambil data atlet yang sudah tersimpan untuk mengedit data atau mengunggah foto.
            </p>
            <form onSubmit={(e) => void handleLoadFromDb(e)} className="mt-3 flex gap-2">
              <input
                type="text"
                value={lookupInput}
                onChange={(e) => setLookupInput(e.target.value.toUpperCase())}
                placeholder="Contoh: A.2026120001"
                className="h-10 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs uppercase tracking-wider text-slate-900 placeholder:font-sans placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400 focus:border-[#7D0606] focus:outline-none focus:ring-2 focus:ring-[#7D0606]/15"
              />
              <button
                type="submit"
                disabled={loadingLookup || !lookupInput.trim()}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-55 whitespace-nowrap shrink-0"
              >
                {loadingLookup ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Muat
              </button>
            </form>
          </section>

          {/* Manual Card Input + Photo Upload */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Input Manual Data &amp; Foto Anggota
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Isi data di bawah ini untuk pratinjau langsung, unduh PNG, atau simpan ke database.
              </p>
            </div>

            {/* Photo Upload Row */}
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center gap-4">
                <div className="flex h-20 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-[#7D0606] bg-white">
                  {draft.photoDataUrl || normalizeForkiPhotoUrl(draft.photoUrl) ? (
                    <img
                      src={draft.photoDataUrl || normalizeForkiPhotoUrl(draft.photoUrl)}
                      alt="Foto anggota"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover object-[50%_22%]"
                    />
                  ) : (
                    <UserRound className="h-7 w-7 text-slate-400" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="text-xs font-semibold text-slate-800">Foto Kartu Anggota</p>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handlePhotoUpload(e)}
                    className="sr-only"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={uploadingPhoto}
                      onClick={() => photoInputRef.current?.click()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#7D0606] px-3 text-xs font-semibold text-white hover:bg-[#5C0404] disabled:opacity-60"
                    >
                      {uploadingPhoto ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {draft.photoDataUrl ? 'Ganti Foto' : 'Upload Foto'}
                    </button>
                    {draft.photoDataUrl && (
                      <button
                        type="button"
                        onClick={() => setCropSourceUrl(rawUploadedPhotoUrl || draft.photoDataUrl || null)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5 text-[#7D0606]" aria-hidden="true" />
                        Atur Foto
                      </button>
                    )}
                    {(draft.photoDataUrl || draft.photoUrl) && (
                      <button
                        type="button"
                        onClick={() => {
                          setRawUploadedPhotoUrl(null);
                          setDraft((prev) => ({
                            ...prev,
                            photoUrl: '',
                            photoDataUrl: null,
                            removePhoto: true,
                          }));
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
                        Hapus
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Klik Upload Foto untuk memilih lalu atur posisi &amp; zoom di bingkai 4:5, atau tempel link foto di bawah.
                  </p>
                </div>
              </div>

              <div>
                <label
                  htmlFor="card-draft-photo-url"
                  className="block text-[11px] font-semibold text-slate-700"
                >
                  Link Foto (URL / Google Drive, opsional)
                </label>
                <input
                  id="card-draft-photo-url"
                  type="url"
                  maxLength={FORKI_MAX_PHOTO_URL_LEN}
                  value={draft.photoUrl || ''}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, photoUrl: e.target.value }))
                  }
                  placeholder="https://drive.google.com/file/d/... atau https://.../foto.jpg"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#7D0606] focus:outline-none focus:ring-2 focus:ring-[#7D0606]/15"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="card-draft-no-urut"
                  className="block text-xs font-semibold text-slate-700"
                >
                  No. Urut
                </label>
                <input
                  id="card-draft-no-urut"
                  type="number"
                  min={1}
                  max={999999}
                  value={draft.noUrut ?? 1}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      noUrut: Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                    }))
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs tabular-nums text-slate-900 focus:border-[#7D0606] focus:outline-none focus:ring-2 focus:ring-[#7D0606]/15"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="card-draft-id"
                  className="block text-xs font-semibold text-slate-700"
                >
                  No. Regestrasi / ID
                </label>
                <input
                  id="card-draft-id"
                  type="text"
                  maxLength={FORKI_MAX_ID_LEN}
                  value={draft.memberId}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, memberId: e.target.value.toUpperCase() }))
                  }
                  placeholder="A.2026120001"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs uppercase tracking-wider text-slate-900 focus:border-[#7D0606] focus:outline-none focus:ring-2 focus:ring-[#7D0606]/15"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="card-draft-name"
                className="block text-xs font-semibold text-slate-700"
              >
                NAMA ATLET
              </label>
              <input
                id="card-draft-name"
                type="text"
                maxLength={FORKI_MAX_NAME_LEN}
                value={draft.name}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, name: e.target.value.toUpperCase() }))
                }
                placeholder="RAFAEL AGHAYEV"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs uppercase text-slate-900 focus:border-[#7D0606] focus:outline-none focus:ring-2 focus:ring-[#7D0606]/15"
              />
            </div>

            <div>
              <label
                htmlFor="card-draft-ttl"
                className="block text-xs font-semibold text-slate-700"
              >
                TEMPAT, TANGGAL LAHIR (T.T.L)
              </label>
              <input
                id="card-draft-ttl"
                type="text"
                maxLength={FORKI_MAX_TTL_LEN}
                value={draft.ttl}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, ttl: e.target.value.toUpperCase() }))
                }
                placeholder="JEPARA, 3 NOVEMBER 2000"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs uppercase text-slate-900 focus:border-[#7D0606] focus:outline-none focus:ring-2 focus:ring-[#7D0606]/15"
              />
            </div>

            <div>
              <label
                htmlFor="card-draft-address"
                className="block text-xs font-semibold text-slate-700"
              >
                ALAMAT
              </label>
              <input
                id="card-draft-address"
                type="text"
                maxLength={FORKI_MAX_ADDRESS_LEN}
                value={draft.address}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, address: e.target.value.toUpperCase() }))
                }
                placeholder="BANGSRI, RT 002 RW 017"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs uppercase text-slate-900 focus:border-[#7D0606] focus:outline-none focus:ring-2 focus:ring-[#7D0606]/15"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="card-draft-perguruan"
                  className="block text-xs font-semibold text-slate-700"
                >
                  PERGURUAN
                </label>
                <input
                  id="card-draft-perguruan"
                  type="text"
                  maxLength={FORKI_MAX_PERGURUAN_LEN}
                  value={draft.perguruan}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, perguruan: e.target.value.toUpperCase() }))
                  }
                  placeholder="INKANAS"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs uppercase text-slate-900 focus:border-[#7D0606] focus:outline-none focus:ring-2 focus:ring-[#7D0606]/15"
                />
              </div>

              <div>
                <label
                  htmlFor="card-draft-valid"
                  className="block text-xs font-semibold text-slate-700"
                >
                  MASA BERLAKU
                </label>
                <input
                  id="card-draft-valid"
                  type="text"
                  maxLength={FORKI_MAX_VALID_UNTIL_LEN}
                  value={draft.validUntil}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, validUntil: e.target.value.toUpperCase() }))
                  }
                  placeholder={DEFAULT_FORKI_VALID_UNTIL}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs uppercase text-slate-900 focus:border-[#7D0606] focus:outline-none focus:ring-2 focus:ring-[#7D0606]/15"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="card-draft-status"
                className="block text-xs font-semibold text-slate-700"
              >
                Status Anggota
              </label>
              <select
                id="card-draft-status"
                value={draft.status}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    status: e.target.value as ForkiMemberStatus,
                  }))
                }
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#7D0606] focus:outline-none focus:ring-2 focus:ring-[#7D0606]/15"
              >
                <option value="aktif">Aktif</option>
                <option value="nonaktif">Nonaktif</option>
              </select>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-700" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900"
              >
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
                <span>{successMsg}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              {isAdmin && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveToDb()}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-[#7D0606] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#5C0404] disabled:opacity-60"
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-4 w-4" aria-hidden="true" />
                  )}
                  Simpan ke Database Anggota
                </button>
              )}
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reset Contoh
              </button>
            </div>
          </section>
        </div>

        {/* Right: Live Dynamic Preview + Original Reference Template Photo */}
        <div className="min-w-0 space-y-5 xl:col-span-7">
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Pratinjau Langsung Kartu Anggota
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Berubah otomatis saat Anda mengetik data atau mengunggah foto di samping.
                </p>
              </div>
              <span className="rounded-md bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700">
                Live
              </span>
            </div>
            <ForkiMemberCard
              member={previewMember}
              frontTemplateUrl={frontTemplateUrl}
              backTemplateUrl={backTemplateUrl}
              showDownloadButton={true}
              showStatusCaption={true}
              fitViewport
            />
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Foto Template Depan (Aktif)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Resolusi 1600 × 1011 px · Diatur melalui menu Template.
                </p>
              </div>
            </div>
            <div className="overflow-hidden rounded-xl border border-slate-300 bg-slate-100 shadow-sm">
              <img
                src={frontTemplateUrl || FORKI_CARD_TEMPLATE_URL}
                alt="Foto Template Aktif Kartu Anggota FORKI Kabupaten Jepara"
                className="block h-auto w-full object-cover"
              />
            </div>
          </section>
        </div>
      </div>

      {cropSourceUrl && (
        <ForkiPhotoCropModal
          sourceDataUrl={cropSourceUrl}
          maxChars={FORKI_MAX_PHOTO_CHARS - 20_000}
          targetWidth={480}
          onCancel={() => setCropSourceUrl(null)}
          onConfirm={(cropped) => {
            setRawUploadedPhotoUrl(cropSourceUrl);
            setDraft((prev) => ({
              ...prev,
              photoDataUrl: cropped,
              removePhoto: false,
            }));
            setCropSourceUrl(null);
          }}
        />
      )}
    </div>
  );
};

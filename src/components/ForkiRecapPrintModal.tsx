import React, { useMemo, useState } from 'react';
import { Download, Loader2, Printer, X } from 'lucide-react';
import type { ForkiMember } from '../types';
import { extractKecamatan, getForkiStatusInfo } from '../lib/forkiMemberUtils';
import {
  downloadForkiRecapPdf,
  printForkiRecapViaIframe,
} from '../lib/forkiReportPdf';
import {
  buildForkiRecapSummary,
  formatIndonesianReportDate,
  sortMembersForReport,
} from '../lib/forkiReportSummary';

interface ForkiRecapPrintModalProps {
  allMembers: ForkiMember[];
  filteredMembers: ForkiMember[];
  hasActiveFilter: boolean;
  filterDescription: string;
  onClose: () => void;
  onStatusMessage: (msg: string) => void;
}

export const ForkiRecapPrintModal: React.FC<ForkiRecapPrintModalProps> = ({
  allMembers,
  filteredMembers,
  hasActiveFilter,
  filterDescription,
  onClose,
  onStatusMessage,
}) => {
  const [scope, setScope] = useState<'filtered' | 'all'>(hasActiveFilter ? 'filtered' : 'all');
  const [includeBreakdown, setIncludeBreakdown] = useState(true);
  const [includeSignatures, setIncludeSignatures] = useState(true);
  const [chairmanName, setChairmanName] = useState('');
  const [secretaryName, setSecretaryName] = useState('');
  const [downloading, setDownloading] = useState(false);

  const reportMembers = useMemo(
    () => sortMembersForReport(scope === 'filtered' ? filteredMembers : allMembers),
    [scope, filteredMembers, allMembers]
  );

  const summary = useMemo(() => buildForkiRecapSummary(reportMembers), [reportMembers]);
  const reportDate = useMemo(() => formatIndonesianReportDate(new Date()), []);
  const filterLabel = scope === 'filtered' && hasActiveFilter ? filterDescription : 'Semua Anggota';
  const previewRows = reportMembers.slice(0, 15);

  const handleDownloadPdf = () => {
    setDownloading(true);
    try {
      downloadForkiRecapPdf({
        members: reportMembers,
        filterLabel,
        includeBreakdown,
        includeSignatures,
        chairmanName,
        secretaryName,
      });
      onStatusMessage(
        `Laporan PDF rekapitulasi (${reportMembers.length.toLocaleString('id-ID')} anggota) berhasil diunduh.`
      );
    } finally {
      setDownloading(false);
    }
  };

  const handlePrintNow = () => {
    printForkiRecapViaIframe({
      members: reportMembers,
      filterLabel,
      includeBreakdown,
      includeSignatures,
      chairmanName,
      secretaryName,
    });
    onStatusMessage(
      `Menyiapkan pratinjau cetak laporan (${reportMembers.length.toLocaleString('id-ID')} anggota).`
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cetak Laporan Rekapitulasi Anggota FORKI JEPARA"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-5"
    >
      <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Printer className="h-5 w-5 text-[#7D0606]" aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Cetak Laporan Rekapitulasi Anggota
              </h2>
              <p className="text-xs text-slate-500">
                Format tabel ringkas A4 Landscape untuk keperluan arsip pengurus FORKI Jepara.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela cetak laporan"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Options Bar */}
        <div className="space-y-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {hasActiveFilter && (
              <div className="flex items-center gap-3">
                <span className="font-semibold text-slate-700">Cakupan:</span>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
                  <input
                    type="radio"
                    name="report-scope"
                    checked={scope === 'filtered'}
                    onChange={() => setScope('filtered')}
                    className="h-3.5 w-3.5 accent-[#7D0606]"
                  />
                  Sesuai filter ({filteredMembers.length})
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
                  <input
                    type="radio"
                    name="report-scope"
                    checked={scope === 'all'}
                    onChange={() => setScope('all')}
                    className="h-3.5 w-3.5 accent-[#7D0606]"
                  />
                  Semua anggota ({allMembers.length})
                </label>
              </div>
            )}

            <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                checked={includeBreakdown}
                onChange={(e) => setIncludeBreakdown(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-[#7D0606]"
              />
              Sertakan ringkasan per Perguruan &amp; Kecamatan
            </label>

            <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                checked={includeSignatures}
                onChange={(e) => setIncludeSignatures(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-[#7D0606]"
              />
              Kolom tanda tangan pengurus
            </label>
          </div>

          {includeSignatures && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                value={chairmanName}
                onChange={(e) => setChairmanName(e.target.value)}
                placeholder="Nama Ketua FORKI (opsional, kosongkan untuk tulis tangan)"
                className="h-8 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-[#1E3A5F] focus:outline-none"
              />
              <input
                type="text"
                value={secretaryName}
                onChange={(e) => setSecretaryName(e.target.value)}
                placeholder="Nama Sekretaris / Admin Pendataan (opsional)"
                className="h-8 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-[#1E3A5F] focus:outline-none"
              />
            </div>
          )}
        </div>

        {/* Live Compact A4 Preview */}
        <div className="flex-1 overflow-y-auto bg-slate-200/70 p-4 sm:p-5">
          <div className="mx-auto max-w-4xl rounded-lg border border-slate-300 bg-white p-5 shadow-sm">
            {/* Banner */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border-b-4 border-[#7D0606] bg-[#1E3A5F] px-4 py-3 text-white">
              <div>
                <h3 className="text-sm font-bold tracking-wide">
                  LAPORAN REKAPITULASI DATA ANGGOTA FORKI.JE
                </h3>
                <p className="text-[11px] text-slate-200">
                  FORKI Kabupaten Jepara &bull; Cakupan: {filterLabel}
                </p>
              </div>
              <div className="text-right text-[11px] text-slate-200">
                Tanggal Cetak: <strong className="text-white">{reportDate}</strong>
              </div>
            </div>

            {/* KPIs */}
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase text-slate-500">Total Anggota</p>
                <p className="font-mono text-base font-bold text-slate-900 tabular-nums">
                  {summary.total}
                </p>
                <p className="text-[10px] text-slate-500 tabular-nums">
                  {summary.active} aktif · {summary.inactive} nonaktif
                </p>
              </div>
              <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase text-slate-500">Perguruan</p>
                <p className="font-mono text-base font-bold text-[#7D0606] tabular-nums">
                  {summary.perguruanRows.length}
                </p>
                <p className="text-[10px] text-slate-500">terdaftar</p>
              </div>
              <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase text-slate-500">Kecamatan</p>
                <p className="font-mono text-base font-bold text-[#1E3A5F] tabular-nums">
                  {summary.kecamatanRows.length}
                </p>
                <p className="text-[10px] text-slate-500">asal wilayah</p>
              </div>
              <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase text-slate-500">Foto</p>
                <p className="font-mono text-base font-bold text-slate-900 tabular-nums">
                  {summary.withPhoto}/{summary.total}
                </p>
                <p className="text-[10px] text-slate-500 tabular-nums">{summary.photoPct}% berfoto</p>
              </div>
            </div>

            {/* Optional Mini Breakdown Preview */}
            {includeBreakdown && (summary.perguruanRows.length > 0 || summary.kecamatanRows.length > 0) && (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <p className="mb-1 text-[11px] font-bold text-[#1E3A5F]">
                    Ringkasan per Perguruan
                  </p>
                  <table className="w-full border-collapse text-[10px]">
                    <thead>
                      <tr className="bg-slate-100 text-slate-600">
                        <th className="border border-slate-200 px-2 py-1 text-left">Perguruan</th>
                        <th className="border border-slate-200 px-2 py-1 text-right">Total</th>
                        <th className="border border-slate-200 px-2 py-1 text-right">Aktif</th>
                        <th className="border border-slate-200 px-2 py-1 text-right">Foto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.perguruanRows.slice(0, 6).map((r) => (
                        <tr key={r.label}>
                          <td className="border border-slate-200 px-2 py-1 font-medium">{r.label}</td>
                          <td className="border border-slate-200 px-2 py-1 text-right font-mono tabular-nums">{r.total}</td>
                          <td className="border border-slate-200 px-2 py-1 text-right font-mono tabular-nums">{r.active}</td>
                          <td className="border border-slate-200 px-2 py-1 text-right font-mono tabular-nums">{r.withPhoto}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div>
                  <p className="mb-1 text-[11px] font-bold text-[#1E3A5F]">
                    Ringkasan per Kecamatan / Daerah
                  </p>
                  <table className="w-full border-collapse text-[10px]">
                    <thead>
                      <tr className="bg-slate-100 text-slate-600">
                        <th className="border border-slate-200 px-2 py-1 text-left">Kecamatan</th>
                        <th className="border border-slate-200 px-2 py-1 text-right">Total</th>
                        <th className="border border-slate-200 px-2 py-1 text-right">Aktif</th>
                        <th className="border border-slate-200 px-2 py-1 text-right">Foto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.kecamatanRows.slice(0, 6).map((r) => (
                        <tr key={r.label}>
                          <td className="border border-slate-200 px-2 py-1 font-medium">{r.label}</td>
                          <td className="border border-slate-200 px-2 py-1 text-right font-mono tabular-nums">{r.total}</td>
                          <td className="border border-slate-200 px-2 py-1 text-right font-mono tabular-nums">{r.active}</td>
                          <td className="border border-slate-200 px-2 py-1 text-right font-mono tabular-nums">{r.withPhoto}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Compact Table Preview */}
            <div className="mt-4">
              <p className="mb-1.5 text-[11px] font-bold text-[#1E3A5F]">
                Daftar Anggota ({reportMembers.length} atlet)
              </p>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-[10px]">
                  <thead>
                    <tr className="bg-[#1E3A5F] text-white">
                      <th className="border border-[#1E3A5F] px-1.5 py-1 text-center">No</th>
                      <th className="border border-[#1E3A5F] px-1.5 py-1 text-left">No. Registrasi</th>
                      <th className="border border-[#1E3A5F] px-1.5 py-1 text-left">Nama Atlet</th>
                      <th className="border border-[#1E3A5F] px-1.5 py-1 text-left">TTL</th>
                      <th className="border border-[#1E3A5F] px-1.5 py-1 text-left">Kecamatan</th>
                      <th className="border border-[#1E3A5F] px-1.5 py-1 text-left">Perguruan</th>
                      <th className="border border-[#1E3A5F] px-1.5 py-1 text-center">Foto</th>
                      <th className="border border-[#1E3A5F] px-1.5 py-1 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map((m, idx) => {
                      const statusInfo = getForkiStatusInfo(m);
                      return (
                      <tr key={m.memberKey} className={idx % 2 === 1 ? 'bg-slate-50' : 'bg-white'}>
                        <td className="border border-slate-200 px-1.5 py-1 text-center font-mono tabular-nums">
                          {m.noUrut > 0 ? m.noUrut : idx + 1}
                        </td>
                        <td className="border border-slate-200 px-1.5 py-1 font-mono font-semibold text-[#7D0606] whitespace-nowrap">
                          {m.memberId}
                        </td>
                        <td className="border border-slate-200 px-1.5 py-1 font-semibold text-slate-900">
                          {m.name}
                        </td>
                        <td className="border border-slate-200 px-1.5 py-1 text-slate-700">
                          {m.ttl || '-'}
                        </td>
                        <td className="border border-slate-200 px-1.5 py-1 text-slate-700">
                          {extractKecamatan(m.address)}
                        </td>
                        <td className="border border-slate-200 px-1.5 py-1 text-slate-800">
                          {m.perguruan || '-'}
                        </td>
                        <td className="border border-slate-200 px-1.5 py-1 text-center text-slate-600">
                          {m.hasPhoto ? 'Ada' : '-'}
                        </td>
                        <td className="border border-slate-200 px-1.5 py-1 text-center text-slate-700">
                          <span
                            className={
                              statusInfo.effectiveStatus === 'aktif'
                                ? 'font-semibold text-emerald-700'
                                : 'font-semibold text-red-700'
                            }
                          >
                            {statusInfo.detailLabel}
                          </span>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {reportMembers.length > previewRows.length && (
                <p className="mt-1.5 text-[10px] italic text-slate-500">
                  Pratinjau menampilkan {previewRows.length} dari {reportMembers.length} baris. File
                  PDF &amp; hasil cetak memuat seluruh {reportMembers.length} anggota lengkap dengan
                  alamat.
                </p>
              )}
            </div>

            {includeSignatures && (
              <div className="mt-5 grid grid-cols-2 gap-6 px-6 pt-2 text-center text-[11px] text-slate-700">
                <div>
                  <p>Mengetahui,</p>
                  <p className="font-bold text-slate-900">Ketua FORKI Kabupaten Jepara</p>
                  <div className="h-10" />
                  <p className="mx-auto max-w-[200px] border-t border-slate-400 pt-1 font-bold text-slate-900">
                    {chairmanName.trim() || '______________________'}
                  </p>
                </div>
                <div>
                  <p>Jepara, {reportDate}</p>
                  <p className="font-bold text-slate-900">Sekretaris / Admin Pendataan</p>
                  <div className="h-10" />
                  <p className="mx-auto max-w-[200px] border-t border-slate-400 pt-1 font-bold text-slate-900">
                    {secretaryName.trim() || '______________________'}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-5 py-3.5">
          <p className="text-xs text-slate-500 tabular-nums">
            Total yang akan dicetak: <strong className="text-slate-900">{reportMembers.length}</strong>{' '}
            anggota
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={reportMembers.length === 0}
              onClick={handlePrintNow}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Cetak Langsung
            </button>
            <button
              type="button"
              disabled={downloading || reportMembers.length === 0}
              onClick={handleDownloadPdf}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#7D0606] px-4 text-xs font-semibold text-white hover:bg-[#5C0404] disabled:opacity-50"
            >
              {downloading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Unduh PDF (A4)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

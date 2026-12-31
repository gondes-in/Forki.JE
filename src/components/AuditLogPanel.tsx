import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Download,
  History,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type { AuditLogEntry } from '../types';
import {
  AUDIT_ACTION_META,
  type AuditActionCategory,
  buildAuditLogsCsv,
  filterAuditLogs,
  summarizeAuditLogs,
} from '../lib/auditLogUtils';
import { clearAuditLogs, subscribeAuditLogs } from '../lib/auditLogService';
import { useVirtualList } from '../lib/useVirtualList';

interface AuditLogPanelProps {
  eventId: string;
  eventTitle: string;
  onConfirmClear: (onConfirmed: () => void) => void;
  onStatusMessage?: (msg: string) => void;
}

const CATEGORY_OPTIONS: Array<{ value: AuditActionCategory; label: string }> = [
  { value: 'all', label: 'Semua Aksi' },
  { value: 'print', label: 'Cetak' },
  { value: 'import', label: 'Impor Massal' },
  { value: 'data', label: 'Tambah / Edit Data' },
  { value: 'delete', label: 'Hapus / Reset' },
  { value: 'system', label: 'Pengaturan / Template' },
];

export const AuditLogPanel: React.FC<AuditLogPanelProps> = ({
  eventId,
  eventTitle,
  onConfirmClear,
  onStatusMessage,
}) => {
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<AuditActionCategory>('all');
  const [actorRole, setActorRole] = useState<'all' | 'admin' | 'panitia'>('all');

  useEffect(() => {
    const unsub = subscribeAuditLogs(eventId, (latest) => {
      setEntries(latest);
    });
    return unsub;
  }, [eventId]);

  const stats = useMemo(() => summarizeAuditLogs(entries), [entries]);

  const filtered = useMemo(
    () => filterAuditLogs(entries, { query, category, actorRole }),
    [entries, query, category, actorRole]
  );

  const desktopVirtual = useVirtualList({
    totalCount: filtered.length,
    itemHeight: 62,
    overscan: 8,
    threshold: 20,
    defaultViewportHeight: 540,
  });

  const mobileVirtual = useVirtualList({
    totalCount: filtered.length,
    itemHeight: 132,
    overscan: 5,
    threshold: 16,
    defaultViewportHeight: 520,
  });

  const visibleDesktop = useMemo(
    () => filtered.slice(desktopVirtual.window.startIndex, desktopVirtual.window.endIndex),
    [filtered, desktopVirtual.window.startIndex, desktopVirtual.window.endIndex]
  );

  const visibleMobile = useMemo(
    () => filtered.slice(mobileVirtual.window.startIndex, mobileVirtual.window.endIndex),
    [filtered, mobileVirtual.window.startIndex, mobileVirtual.window.endIndex]
  );

  const hasFilter = query.trim().length > 0 || category !== 'all' || actorRole !== 'all';

  const handleExportCsv = () => {
    const csv = buildAuditLogsCsv(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeSlug = (eventId || 'event').replace(/[^a-zA-Z0-9_-]/g, '_');
    a.download = `Log_Aktivitas_${safeSlug}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onStatusMessage?.(`Berhasil mengekspor ${filtered.length.toLocaleString('id-ID')} log aktivitas.`);
  };

  const handleClearLogs = () => {
    onConfirmClear(() => {
      clearAuditLogs(eventId);
      onStatusMessage?.('Seluruh riwayat log aktivitas pada acara ini telah dibersihkan.');
    });
  };

  return (
    <div className="space-y-5">
      {/* Summary Strip */}
      <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Total Aktivitas</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.total.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Cetak Sertifikat</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
            {stats.prints.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Impor &amp; Edit Data</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#1E3A5F] tabular-nums">
            {stats.importsAndEdits.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Hapus &amp; Reset</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-red-700 tabular-nums">
            {stats.deletesAndResets.toLocaleString('id-ID')}
          </p>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative min-w-[220px] flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari petugas, nama peserta, kode, atau aktivitas…"
              aria-label="Cari log aktivitas"
              className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Hapus pencarian log"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as AuditActionCategory)}
            aria-label="Filter jenis aktivitas"
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 focus:border-[#1E3A5F] focus:outline-none"
          >
            {CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={actorRole}
            onChange={(e) => setActorRole(e.target.value as 'all' | 'admin' | 'panitia')}
            aria-label="Filter peran petugas"
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 focus:border-[#1E3A5F] focus:outline-none"
          >
            <option value="all">Semua Peran</option>
            <option value="admin">Admin</option>
            <option value="panitia">Operator / Panitia</option>
          </select>

          {hasFilter && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setCategory('all');
                setActorRole('all');
              }}
              className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Reset
            </button>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleExportCsv}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Ekspor CSV
          </button>
          <button
            type="button"
            disabled={entries.length === 0}
            onClick={handleClearLogs}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Bersihkan Log
          </button>
        </div>
      </div>

      {/* Log List */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-[#1E3A5F]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">
              Riwayat Aksi Admin &amp; Operator ({filtered.length.toLocaleString('id-ID')})
            </h2>
          </div>
          <p className="text-[11px] text-slate-500">
            Acara: <span className="font-semibold text-slate-700">{eventTitle}</span> · Tersinkron
            otomatis antar tab
          </p>
        </div>

        {filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Activity className="mx-auto h-9 w-9 text-slate-300" aria-hidden="true" />
            <p className="mt-3 text-sm font-semibold text-slate-700">
              {entries.length === 0
                ? 'Belum ada aktivitas yang tercatat.'
                : 'Tidak ada log yang cocok dengan filter pencarian.'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Setiap aksi cetak sertifikat, impor data, tambah/edit/hapus peserta, maupun perubahan
              pengaturan akan tercatat otomatis di sini beserta waktu dan nama petugasnya.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Cards (virtualized when > 16 items) */}
            <div
              ref={mobileVirtual.containerRef}
              onScroll={mobileVirtual.onScroll}
              className={`lg:hidden ${
                mobileVirtual.isVirtualized ? 'max-h-[65vh] overflow-y-auto overscroll-contain' : ''
              }`}
            >
              <div
                style={
                  mobileVirtual.isVirtualized
                    ? {
                        paddingTop: mobileVirtual.window.offsetTop,
                        paddingBottom: mobileVirtual.window.offsetBottom,
                      }
                    : undefined
                }
                className="divide-y divide-slate-100"
              >
                {visibleMobile.map((entry) => {
                  const meta = AUDIT_ACTION_META[entry.action] || {
                    label: entry.action,
                    toneClass: 'border-slate-200 bg-slate-50 text-slate-700',
                  };
                  return (
                    <article key={entry.id} className="space-y-1.5 p-3.5 hover:bg-slate-50/70">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-semibold ${meta.toneClass}`}
                        >
                          {meta.label}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {entry.timestampLabel}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-slate-900 break-words">
                        {entry.summary}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                        <span className="inline-flex items-center gap-1 font-semibold">
                          {entry.actorRole === 'admin' ? (
                            <ShieldCheck className="h-3 w-3 text-[#1E3A5F]" aria-hidden="true" />
                          ) : (
                            <UserCheck className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                          )}
                          {entry.actorOfficerId} · {entry.actorName}
                        </span>
                        {entry.targetId && (
                          <span className="font-mono text-slate-500">({entry.targetId})</span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>

            {/* Desktop Table (virtualized when > 20 items) */}
            <div
              ref={desktopVirtual.containerRef}
              onScroll={desktopVirtual.onScroll}
              className={`hidden lg:block ${
                desktopVirtual.isVirtualized
                  ? 'max-h-[600px] overflow-y-auto overscroll-contain'
                  : ''
              }`}
            >
              <table className="w-full table-fixed border-collapse text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-100 text-[11px] font-bold uppercase tracking-wide text-slate-700">
                  <tr>
                    <th className="w-[16%] px-3 py-3">Waktu</th>
                    <th className="w-[16%] px-3 py-3">Jenis Aksi</th>
                    <th className="w-[20%] px-3 py-3">Petugas &amp; Peran</th>
                    <th className="w-[18%] px-3 py-3">Target</th>
                    <th className="w-[30%] px-3 py-3">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {desktopVirtual.isVirtualized && desktopVirtual.window.offsetTop > 0 && (
                    <tr aria-hidden="true">
                      <td
                        colSpan={5}
                        style={{ height: desktopVirtual.window.offsetTop, padding: 0, border: 0 }}
                      />
                    </tr>
                  )}
                  {visibleDesktop.map((entry) => {
                    const meta = AUDIT_ACTION_META[entry.action] || {
                      label: entry.action,
                      toneClass: 'border-slate-200 bg-slate-50 text-slate-700',
                    };
                    return (
                      <tr
                        key={entry.id}
                        className="align-top odd:bg-white even:bg-slate-50/50 hover:bg-slate-100/70"
                      >
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600 tabular-nums">
                          {entry.timestampLabel}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${meta.toneClass}`}
                          >
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 break-words">
                          <p className="font-semibold text-slate-900">{entry.actorName}</p>
                          <p className="mt-0.5 flex items-center gap-1 font-mono text-[10px] text-slate-500">
                            {entry.actorOfficerId} ·{' '}
                            {entry.actorRole === 'admin' ? 'Admin' : 'Operator'}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 break-words">
                          <p className="font-medium text-slate-800">{entry.targetLabel || '—'}</p>
                          {entry.targetId && (
                            <p className="mt-0.5 font-mono text-[10px] text-slate-500 break-all">
                              {entry.targetId}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-slate-700 break-words">{entry.summary}</td>
                      </tr>
                    );
                  })}
                  {desktopVirtual.isVirtualized && desktopVirtual.window.offsetBottom > 0 && (
                    <tr aria-hidden="true">
                      <td
                        colSpan={5}
                        style={{ height: desktopVirtual.window.offsetBottom, padding: 0, border: 0 }}
                      />
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
};

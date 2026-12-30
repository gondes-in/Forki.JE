import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CloudUpload,
  Copy,
  Database,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  FolderPlus,
  Loader2,
  Shield,
  Upload,
} from 'lucide-react';
import firestoreRulesRaw from '../../firestore.rules?raw';
import {
  activeFirebaseConfig,
  activeSupabaseConfig,
  auth,
  DEFAULT_BOOTSTRAPPED_ADMIN_EMAIL,
  isSupabaseMode,
  runtimeConfigSource,
} from '../lib/firebase';
import {
  buildForkiBackupPayload,
  parseForkiBackupJson,
  parseForkiSqlInsertDump,
  type ParsedForkiBackupResult,
} from '../lib/forkiBackupUtils';
import {
  exportForkiDatabaseMembers,
  exportForkiMembersCsv,
  exportForkiMembersXlsx,
  importForkiBackupMembers,
} from '../lib/forkiMemberService';
import { mapForkiCsvRow } from '../lib/forkiMemberUtils';
import {
  buildSelfHostFirestoreRules,
  buildSupabaseConfigJsonTemplate,
} from '../lib/runtimeConfig';
import { parseSpreadsheetFile } from '../lib/spreadsheetParser';
import { useGoogleDriveSession } from '../lib/useGoogleDriveSession';
import { triggerXlsxDownload } from '../lib/xlsxExporter';
import { GoogleDriveAccountModal } from './GoogleDriveAccountModal';
import { GoogleDriveTemplatePickerModal } from './GoogleDriveTemplatePickerModal';
import {
  GoogleDriveUploadConfirmModal,
  type DriveUploadOption,
} from './GoogleDriveUploadConfirmModal';

interface FirebaseDatabasePanelProps {
  onStatusMessage: (msg: string) => void;
  onCreateNewWorkspace: () => void;
}

export const FirebaseDatabasePanel: React.FC<FirebaseDatabasePanelProps> = ({
  onStatusMessage,
  onCreateNewWorkspace,
}) => {
  const supabaseActive = isSupabaseMode();
  const [includePhotos, setIncludePhotos] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<{ done: number; total: number } | null>(null);

  const [parsedBackup, setParsedBackup] = useState<ParsedForkiBackupResult | null>(null);
  const [backupFileName, setBackupFileName] = useState('');
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);

  const [copiedInfo, setCopiedInfo] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [copiedRules, setCopiedRules] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const driveSession = useGoogleDriveSession();
  const [driveAccountModalOpen, setDriveAccountModalOpen] = useState(false);
  const [driveImportPickerOpen, setDriveImportPickerOpen] = useState(false);
  const [driveUploadModalOpen, setDriveUploadModalOpen] = useState(false);

  const activeEmail = auth?.currentUser?.email || (supabaseActive ? 'admin (Supabase)' : '-');
  const activeDbLabel = supabaseActive
    ? activeSupabaseConfig?.supabaseUrl || 'Supabase'
    : activeFirebaseConfig.projectId;
  const activeDbId = supabaseActive
    ? 'PostgreSQL (schema.sql)'
    : activeFirebaseConfig.firestoreDatabaseId || '(default)';
  const sourceLabel =
    runtimeConfigSource === 'supabase-external'
      ? 'config.json (Supabase)'
      : runtimeConfigSource === 'firebase-external'
        ? 'config.json (Firebase)'
        : 'Bawaan Aplikasi';

  const triggerTextDownload = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadSupabaseConfig = () => {
    triggerTextDownload(
      buildSupabaseConfigJsonTemplate(),
      'config.json',
      'application/json;charset=utf-8'
    );
    onStatusMessage('Template config.json (Supabase) berhasil diunduh.');
  };

  const handleCopySql = async () => {
    try {
      const resp = await fetch('./SKRIP_DATABASE_SUPABASE_SHINDOKA.txt', { cache: 'no-store' });
      if (!resp.ok) throw new Error('File skrip SQL tidak ditemukan.');
      const sql = await resp.text();
      await navigator.clipboard.writeText(sql);
      setCopiedSql(true);
      onStatusMessage('Skrip SQL lengkap (.txt) berhasil disalin ke clipboard.');
      setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      setErrorMsg('Gagal menyalin skrip SQL. Gunakan tombol Unduh Skrip Lengkap (.txt).');
    }
  };

  const handleCopyRulesTemplate = async () => {
    const rules = buildSelfHostFirestoreRules(
      firestoreRulesRaw,
      DEFAULT_BOOTSTRAPPED_ADMIN_EMAIL,
      'emailanda@gmail.com'
    );
    try {
      await navigator.clipboard.writeText(rules);
      setCopiedRules(true);
      onStatusMessage('Aturan firestore.rules berhasil disalin.');
      setTimeout(() => setCopiedRules(false), 2000);
    } catch {
      setErrorMsg('Gagal menyalin aturan ke clipboard.');
    }
  };

  const handleCopyDbInfo = async () => {
    const info = [
      `Aplikasi: SHINDOKA`,
      `Mode Backend: ${supabaseActive ? 'Supabase (SQL)' : 'Firebase Firestore'}`,
      `${supabaseActive ? 'Supabase URL' : 'Project ID'}: ${activeDbLabel}`,
      `Database: ${activeDbId}`,
      `Sumber Konfigurasi: ${sourceLabel}`,
      `Akun Aktif: ${activeEmail}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(info);
      setCopiedInfo(true);
      setTimeout(() => setCopiedInfo(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleExportJson = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setExporting(true);
    setExportProgress(null);
    try {
      const members = await exportForkiDatabaseMembers({
        includePhotos,
        onProgress: (done, total) => setExportProgress({ done, total }),
      });
      const payload = buildForkiBackupPayload(members, {
        projectId: activeDbLabel,
        databaseId: activeDbId,
      });
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const dateStr = new Date().toISOString().slice(0, 10);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ForkiJE_Backup_${dateStr}.json`;
      a.click();
      URL.revokeObjectURL(url);
      const msg = `Backup JSON berhasil diunduh (${payload.totalMembers.toLocaleString('id-ID')} anggota).`;
      setSuccessMsg(msg);
      onStatusMessage(msg);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mengekspor database ke file JSON.'
      );
    } finally {
      setExporting(false);
      setExportProgress(null);
    }
  };

  const handleExportXlsx = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setExporting(true);
    try {
      const bytes = await exportForkiMembersXlsx();
      const dateStr = new Date().toISOString().slice(0, 10);
      triggerXlsxDownload(bytes, `ForkiJE_Anggota_${dateStr}.xlsx`);
      const msg = 'Data anggota format Excel (.xlsx) rapi berhasil diunduh.';
      setSuccessMsg(msg);
      onStatusMessage(msg);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mengekspor data anggota ke Excel (.xlsx).'
      );
    } finally {
      setExporting(false);
    }
  };

  const handleExportCsv = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setExporting(true);
    try {
      const csv = await exportForkiMembersCsv();
      const dateStr = new Date().toISOString().slice(0, 10);
      triggerTextDownload(`\ufeff${csv}`, `ForkiJE_Anggota_${dateStr}.csv`, 'text/csv;charset=utf-8');
      const msg = 'Data anggota format CSV berhasil diunduh.';
      setSuccessMsg(msg);
      onStatusMessage(msg);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mengekspor data anggota ke CSV.'
      );
    } finally {
      setExporting(false);
    }
  };

  const processSelectedBackupFile = async (file: File) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setParsedBackup(null);
    setBackupFileName(file.name);
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.json')) {
        const text = await file.text();
        const parsed = parseForkiBackupJson(text);
        if (!parsed.ok) {
          setErrorMsg(parsed.error || 'File backup JSON tidak valid.');
          return;
        }
        setParsedBackup(parsed);
        return;
      }

      if (lower.endsWith('.sql')) {
        const text = await file.text();
        const parsed = parseForkiSqlInsertDump(text);
        if (!parsed.ok) {
          setErrorMsg(parsed.error || 'File backup SQL tidak valid.');
          return;
        }
        setParsedBackup(parsed);
        return;
      }

      // Spreadsheet mode: .xlsx / .xls / .csv / .tsv / .txt
      const rawRows = await parseSpreadsheetFile(file);
      const validMembers = [];
      let skippedCount = 0;
      for (let i = 0; i < rawRows.length; i += 1) {
        const mapped = mapForkiCsvRow(rawRows[i], i);
        if (mapped) {
          validMembers.push(mapped);
        } else {
          skippedCount += 1;
        }
      }
      if (validMembers.length === 0) {
        setErrorMsg(
          'Tidak ada baris valid di file Excel/CSV. Pastikan kolom header memuat: No. Urut, NAMA ATLET, TEMPAT TANGGAL LAHIR, ALAMAT, PERGURUAN, No. Registrasi (dan opsional Link Foto).'
        );
        return;
      }
      const withLinksCount = validMembers.filter((m) => Boolean(m.photoUrl)).length;
      setParsedBackup({
        ok: true,
        validMembers,
        withPhotosCount: withLinksCount,
        skippedCount,
        sourceDatabaseId: lower.endsWith('.xlsx') || lower.endsWith('.xls') ? 'File Excel' : 'File CSV / TSV',
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal membaca file backup JSON / CSV / Excel.'
      );
    }
  };

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processSelectedBackupFile(file);
  };

  const buildDriveBackupOptions = (): DriveUploadOption[] => {
    const dateStr = new Date().toISOString().slice(0, 10);
    return [
      {
        id: 'json',
        label: 'Backup (.JSON)',
        filename: `ForkiJE_Backup_${dateStr}.json`,
        mimeType: 'application/json',
        buildBlob: async () => {
          const members = await exportForkiDatabaseMembers({ includePhotos });
          const payload = buildForkiBackupPayload(members, {
            projectId: activeDbLabel,
            databaseId: activeDbId,
          });
          return new Blob([JSON.stringify(payload, null, 2)], {
            type: 'application/json;charset=utf-8',
          });
        },
      },
      {
        id: 'xlsx',
        label: 'Excel (.xlsx)',
        filename: `ForkiJE_Anggota_${dateStr}.xlsx`,
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buildBlob: async () => {
          const bytes = await exportForkiMembersXlsx();
          return new Blob([new Uint8Array(bytes)], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          });
        },
      },
      {
        id: 'csv',
        label: 'CSV (.csv)',
        filename: `ForkiJE_Anggota_${dateStr}.csv`,
        mimeType: 'text/csv',
        buildBlob: async () => {
          const csv = await exportForkiMembersCsv();
          return new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' });
        },
      },
    ];
  };

  const handleRunImport = async () => {
    if (!parsedBackup || !parsedBackup.ok) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setImporting(true);
    setImportProgress({ done: 0, total: parsedBackup.validMembers.length });
    try {
      const res = await importForkiBackupMembers(parsedBackup.validMembers, (done, total) => {
        setImportProgress({ done, total });
      });
      const targetName = supabaseActive ? 'Supabase' : 'Firebase';
      const extras: string[] = [];
      if (res.skipped > 0) extras.push(`${res.skipped} dilewati`);
      if (res.photosSkipped > 0) extras.push(`${res.photosSkipped} foto dilewati karena terlalu besar`);
      if (res.failed > 0) extras.push(`${res.failed} gagal dikirim`);
      const msg = `Berhasil mengimpor ${res.imported.toLocaleString('id-ID')} anggota${
        res.photosImported > 0 ? ` dan ${res.photosImported} foto` : ''
      } ke ${targetName}${extras.length > 0 ? ` (${extras.join(', ')})` : ''}.`;
      setSuccessMsg(msg);
      if (res.failed > 0 && res.firstError) {
        setErrorMsg(`Sebagian baris gagal diimpor: ${res.firstError}`);
      }
      onStatusMessage(msg);
      setParsedBackup(null);
      setBackupFileName('');
    } catch (err) {
      let friendly = 'Gagal mengimpor backup JSON.';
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
      setImporting(false);
      setImportProgress(null);
    }
  };

  return (
    <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Database className="h-5 w-5 text-[#7D0606]" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">
              Database, Backup &amp; Paket Instalasi Mandiri
            </h2>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Unduh paket siap pakai lengkap dengan <code className="font-mono">schema_shindoka_ijazah.sql</code>,{' '}
            <code className="font-mono">schema.sql</code>, <code className="font-mono">config.json</code>, dan panduan PDF agar siapa pun bisa
            memasang SHINDOKA menggunakan akun Supabase &amp; Vercel/Cloudflare Pages masing-masing.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleCopyDbInfo()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          {copiedInfo ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              Tersalin
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Salin Info Database
            </>
          )}
        </button>
      </div>

      {/* Active Connection Info */}
      <dl className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <div className="min-w-0">
          <dt className="text-slate-500">{supabaseActive ? 'Supabase URL' : 'Project ID'}</dt>
          <dd className="mt-0.5 truncate font-mono font-semibold text-slate-900">
            {activeDbLabel}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-slate-500">Database</dt>
          <dd className="mt-0.5 truncate font-mono font-semibold text-slate-900">{activeDbId}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-slate-500">Sumber Koneksi</dt>
          <dd className="mt-0.5 truncate font-semibold text-slate-900">{sourceLabel}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-slate-500">Akun Admin Aktif</dt>
          <dd className="mt-0.5 truncate font-mono font-semibold text-slate-900">{activeEmail}</dd>
        </div>
      </dl>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Self-Host Supabase Installation Kit (matching dist/ package layout) */}
      <div className="space-y-4 rounded-lg border border-[#1E3A5F]/25 bg-[#1E3A5F]/[0.03] p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Paket Siap Instal (Supabase SQL + Cloudflare Pages)
            </h3>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600">
              Jalankan <code className="font-mono">schema.sql</code> di Supabase SQL Editor untuk
              otomatis membuat tabel, fungsi keamanan RLS/RPC, akun Admin default (
              <strong className="font-mono">admin</strong> /{' '}
              <strong className="font-mono">admin123</strong>), dan 30 contoh atlet. Lalu isi{' '}
              <code className="font-mono">config.json</code> dan unggah folder{' '}
              <code className="font-mono">dist/</code> ke Cloudflare Pages.
            </p>
          </div>
          <a
            href="./PANDUAN_INSTALASI.pdf"
            download="PANDUAN_INSTALASI.pdf"
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#7D0606] px-3.5 text-xs font-semibold text-white hover:bg-[#5C0404] whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            Unduh PANDUAN_INSTALASI.pdf
          </a>
        </div>

        <div className="flex flex-wrap gap-2 border-t border-[#1E3A5F]/15 pt-4">
          <a
            href="./SKRIP_DATABASE_SUPABASE_SHINDOKA.txt"
            download="SKRIP_DATABASE_SUPABASE_SHINDOKA.txt"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#7D0606] px-3.5 text-xs font-semibold text-white hover:bg-[#5C0404] whitespace-nowrap"
          >
            <Database className="h-3.5 w-3.5" aria-hidden="true" />
            Unduh Skrip SQL Lengkap (.txt)
          </a>
          <button
            type="button"
            onClick={() => void handleCopySql()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 text-xs font-semibold text-white hover:bg-[#162C49] whitespace-nowrap"
          >
            {copiedSql ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                SQL Tersalin
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Salin Semua SQL (.txt)
              </>
            )}
          </button>
          <a
            href="./schema_shindoka_ijazah.sql"
            download="schema_shindoka_ijazah.sql"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
          >
            <Database className="h-3.5 w-3.5 text-[#7D0606]" aria-hidden="true" />
            Unduh schema_shindoka_ijazah.sql
          </a>
          <a
            href="./schema.sql"
            download="schema.sql"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
          >
            <Database className="h-3.5 w-3.5 text-[#1E3A5F]" aria-hidden="true" />
            Unduh schema.sql
          </a>
          <button
            type="button"
            onClick={handleDownloadSupabaseConfig}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
          >
            <FileCode2 className="h-3.5 w-3.5 text-[#1E3A5F]" aria-hidden="true" />
            Unduh config.json
          </button>
          <a
            href="./contoh-anggota.csv"
            download="contoh-anggota.csv"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            contoh-anggota.csv
          </a>
          {!supabaseActive && (
            <button
              type="button"
              onClick={() => void handleCopyRulesTemplate()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              {copiedRules ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  Rules Tersalin
                </>
              ) : (
                <>
                  <Shield className="h-3.5 w-3.5 text-[#7D0606]" aria-hidden="true" />
                  Salin firestore.rules
                </>
              )}
            </button>
          )}
        </div>

        <p className="text-[11px] leading-relaxed text-slate-500">
          Isi paket di dalam folder <code className="font-mono">dist/</code>:{' '}
          <code className="font-mono">assets/</code>,{' '}
          <code className="font-mono">index.html</code>,{' '}
          <code className="font-mono">config.json</code>,{' '}
          <code className="font-mono">schema.sql</code>,{' '}
          <code className="font-mono">contoh-anggota.csv</code>, dan{' '}
          <code className="font-mono">PANDUAN_INSTALASI.pdf</code>.
        </p>
      </div>

      {/* Google Drive Account Bar */}
      <div className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
            <FolderOpen className="h-4 w-4 text-[#1E3A5F]" aria-hidden="true" />
            Integrasi Akun Gmail / Google Drive
          </p>
          <p className="mt-0.5 truncate text-xs text-slate-600">
            {driveSession
              ? `Terhubung sebagai ${driveSession.email || 'Akun Google'} · siap ambil data & unggah backup.`
              : 'Belum terhubung. Login dengan akun Google agar mudah mengambil file data atau menyimpan backup ke Drive.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDriveAccountModalOpen(true)}
          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 text-xs font-semibold text-white hover:bg-[#162C49] whitespace-nowrap"
        >
          <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
          {driveSession ? 'Ganti Akun Google' : 'Login Google Drive'}
        </button>
      </div>

      {/* Backup & Import (JSON / CSV / Excel) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="flex flex-col justify-between gap-4 rounded-lg border border-slate-200 p-4">
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">
              1. Ekspor Database (JSON / Excel / CSV)
            </h3>
            <p className="text-xs leading-relaxed text-slate-600">
              Simpan cadangan lengkap beserta foto ke format <strong>JSON</strong>, atau unduh tabel
              7 kolom rapi (termasuk <strong>Link Foto</strong> opsional) dalam format{' '}
              <strong>Excel (.xlsx)</strong> maupun <strong>CSV</strong>.
            </p>
            <label className="inline-flex cursor-pointer items-center gap-2 pt-1 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={includePhotos}
                onChange={(e) => setIncludePhotos(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#7D0606] focus:ring-[#7D0606]"
              />
              Sertakan foto anggota pada backup JSON
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExportJson()}
                className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
              >
                {exporting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="h-4 w-4 text-[#1E3A5F]" aria-hidden="true" />
                )}
                {exportProgress && exportProgress.total > 0
                  ? `Foto ${exportProgress.done}/${exportProgress.total}…`
                  : 'Backup (.JSON)'}
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExportXlsx()}
                className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-emerald-700/30 bg-emerald-50 px-3 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-60 whitespace-nowrap"
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                Excel (.xlsx)
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExportCsv()}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
              >
                CSV
              </button>
            </div>
            <button
              type="button"
              disabled={exporting}
              onClick={() => setDriveUploadModalOpen(true)}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-[#1E3A5F]/30 bg-[#1E3A5F]/8 px-3.5 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F]/15 disabled:opacity-60 whitespace-nowrap"
            >
              <CloudUpload className="h-4 w-4" aria-hidden="true" />
              Simpan Backup ke Google Drive
            </button>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-4 rounded-lg border border-slate-200 p-4">
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">
              2. Impor Database (JSON / SQL / CSV / Excel) ke {supabaseActive ? 'Supabase' : 'Firebase'}
            </h3>
            <p className="text-xs leading-relaxed text-slate-600">
              Mendukung file backup <span className="font-mono">.json</span>, backup data{' '}
              <span className="font-mono">.sql</span> (<span className="font-mono">INSERT INTO forki_members</span>{' '}
              &amp; foto), spreadsheet <span className="font-mono">.xlsx</span> /{' '}
              <span className="font-mono">.xls</span>, maupun <span className="font-mono">.csv</span> /{' '}
              <span className="font-mono">.tsv</span>.
            </p>

            {parsedBackup && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950">
                <p className="font-semibold">{backupFileName}</p>
                <p className="mt-0.5 tabular-nums">
                  {parsedBackup.validMembers.length.toLocaleString('id-ID')} anggota valid ·{' '}
                  {parsedBackup.withPhotosCount} foto
                  {parsedBackup.skippedCount > 0 ? ` · ${parsedBackup.skippedCount} dilewati` : ''}
                  {typeof parsedBackup.totalRawRows === 'number' &&
                  parsedBackup.totalRawRows > parsedBackup.validMembers.length
                    ? ` (dari ${parsedBackup.totalRawRows.toLocaleString('id-ID')} baris)`
                    : ''}
                </p>
                {parsedBackup.skippedReasons &&
                  (parsedBackup.skippedReasons.duplicateId > 0 ||
                    parsedBackup.skippedReasons.invalidOrMissing > 0 ||
                    parsedBackup.skippedReasons.oversizedPhotoDropped > 0) && (
                    <p className="mt-1 text-[11px] text-amber-800">
                      Catatan:{' '}
                      {[
                        parsedBackup.skippedReasons.duplicateId > 0
                          ? `${parsedBackup.skippedReasons.duplicateId} duplikat No. Registrasi`
                          : '',
                        parsedBackup.skippedReasons.invalidOrMissing > 0
                          ? `${parsedBackup.skippedReasons.invalidOrMissing} tanpa ID/nama atau format salah`
                          : '',
                        parsedBackup.skippedReasons.oversizedPhotoDropped > 0
                          ? `${parsedBackup.skippedReasons.oversizedPhotoDropped} foto melebihi 440 KB dilepas agar data anggota tetap masuk`
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                {parsedBackup.sourceDatabaseId && (
                  <p className="mt-0.5 truncate font-mono text-[11px] text-emerald-800">
                    Sumber: {parsedBackup.sourceDatabaseId}
                  </p>
                )}
              </div>
            )}

            {importProgress && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-slate-700 tabular-nums">
                  <span>Mengimpor data…</span>
                  <span>
                    {importProgress.done}/{importProgress.total}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full bg-[#7D0606] transition-all"
                    style={{
                      width: `${Math.round(
                        (importProgress.done / Math.max(1, importProgress.total)) * 100
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.sql,.xlsx,.xls,.csv,.tsv"
            onChange={(e) => void handleSelectBackupFile(e)}
            className="hidden"
          />

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
            >
              <Upload className="h-4 w-4 text-[#7D0606]" aria-hidden="true" />
              {parsedBackup ? 'Ganti File Lokal' : 'Pilih JSON / SQL / Excel / CSV'}
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={() => setDriveImportPickerOpen(true)}
              className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-[#1E3A5F]/30 bg-[#1E3A5F]/8 px-3.5 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F]/15 disabled:opacity-60 whitespace-nowrap"
            >
              <FolderOpen className="h-4 w-4" aria-hidden="true" />
              Ambil dari Google Drive
            </button>
            {parsedBackup && (
              <button
                type="button"
                disabled={importing}
                onClick={() => void handleRunImport()}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#7D0606] px-4 text-xs font-semibold text-white hover:bg-[#5C0404] disabled:opacity-60"
              >
                {importing && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                Mulai Impor Data
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Extra workspace button for Firebase mode */}
      {!supabaseActive && (
        <div className="flex flex-col justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center">
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold text-slate-900">
              Ruang Acara Sertifikat Tambahan
            </h3>
            <p className="text-xs text-slate-600">
              Buat ruang acara sertifikat lomba terpisah di project Firebase aktif ini.
            </p>
          </div>
          <button
            type="button"
            onClick={onCreateNewWorkspace}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 text-xs font-semibold text-white hover:bg-[#162C49] whitespace-nowrap"
          >
            <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
            Buat Ruang Acara Baru
          </button>
        </div>
      )}
      {driveAccountModalOpen && (
        <GoogleDriveAccountModal
          onClose={() => setDriveAccountModalOpen(false)}
          onStatusMessage={(msg) => onStatusMessage(msg)}
        />
      )}

      {driveImportPickerOpen && (
        <GoogleDriveTemplatePickerModal
          title="Ambil File Backup / Data dari Google Drive"
          targetLabel="Impor Database Anggota (JSON / SQL / Excel / CSV / Sheets)"
          fileCategory="database"
          onSelectFile={processSelectedBackupFile}
          onClose={() => setDriveImportPickerOpen(false)}
        />
      )}

      {driveUploadModalOpen && (
        <GoogleDriveUploadConfirmModal
          title="Simpan Backup Database ke Google Drive?"
          description="File cadangan data anggota akan diunggah ke folder Forki.JE pada akun Google Drive aktif Anda."
          options={buildDriveBackupOptions()}
          onSuccess={(uploaded) => {
            const msg = `File "${uploaded.name}" berhasil disimpan ke Google Drive (${uploaded.folderName}).`;
            setSuccessMsg(msg);
            onStatusMessage(msg);
          }}
          onClose={() => setDriveUploadModalOpen(false)}
        />
      )}
    </section>
  );
};

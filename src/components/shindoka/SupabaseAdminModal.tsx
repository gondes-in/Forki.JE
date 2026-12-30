import React, { useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { Check, Copy, Database, KeyRound, LogIn, LogOut, X } from 'lucide-react';
import { signInUnifiedAdmin, signOutSupabaseAdmin } from '../../lib/shindokaSupabase';
import { supabaseAdminLogout, type SupabaseAdminSessionUser } from '../../lib/supabaseClient';

interface SupabaseAdminModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  rpcAdmin?: SupabaseAdminSessionUser | null;
  supabaseConfigured: boolean;
}

const SQL_PREVIEW = `CREATE TABLE IF NOT EXISTS public.ijazah (
  qr_key TEXT PRIMARY KEY,
  no TEXT NOT NULL DEFAULT '',
  nomor_ijazah TEXT NOT NULL DEFAULT '',
  nama TEXT NOT NULL DEFAULT '',
  ttl TEXT NOT NULL DEFAULT '',
  alamat TEXT NOT NULL DEFAULT '',
  tanggal_ujian TEXT NOT NULL DEFAULT '',
  pengcab TEXT NOT NULL DEFAULT '',
  sabuk TEXT NOT NULL DEFAULT '',
  kyu TEXT NOT NULL DEFAULT '',
  tingkat_sabuk TEXT NOT NULL DEFAULT '',
  dikeluarkan TEXT NOT NULL DEFAULT '',
  pada_tanggal TEXT NOT NULL DEFAULT '',
  foto_drive_url TEXT NOT NULL DEFAULT '',
  pdf_drive_url TEXT NOT NULL DEFAULT '',
  extra_columns JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`;

export const SupabaseAdminModal: React.FC<SupabaseAdminModalProps> = ({
  open,
  onClose,
  user,
  rpcAdmin = null,
  supabaseConfigured,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);
  const [showSchema, setShowSchema] = useState(false);

  if (!open) return null;

  const activeSessionLabel =
    rpcAdmin?.displayName || rpcAdmin?.email || user?.email || user?.id || null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await signInUnifiedAdmin(email, password);
      setPassword('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke Supabase.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    setLoading(true);
    setError(null);
    try {
      await Promise.allSettled([supabaseAdminLogout(), signOutSupabaseAdmin()]);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal keluar sesi Admin.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopySql = async () => {
    try {
      const res = await fetch('/SKRIP_DATABASE_SUPABASE_SHINDOKA.txt');
      const fullSql = res.ok ? await res.text() : SQL_PREVIEW;
      await navigator.clipboard.writeText(fullSql);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      await navigator.clipboard.writeText(SQL_PREVIEW).catch(() => undefined);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 2000);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-neutral-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-neutral-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-5 w-5 text-red-800" />
            <h2 id="admin-modal-title" className="text-base font-bold text-[#0F1114]">
              Autentikasi Admin Supabase
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-950"
            aria-label="Tutup dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          {!supabaseConfigured && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-950">
              Variabel environment <code className="font-mono font-semibold">VITE_SUPABASE_URL</code> dan{' '}
              <code className="font-mono font-semibold">VITE_SUPABASE_ANON_KEY</code> belum diatur. Tambahkan di{' '}
              <code className="font-mono">.env</code> atau Vercel Environment Variables agar sinkronisasi Supabase aktif.
            </div>
          )}

          {activeSessionLabel ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                  Sesi Admin Supabase Aktif
                </p>
                <p className="mt-1 font-mono text-sm font-semibold text-neutral-950">
                  {activeSessionLabel}
                </p>
                <p className="mt-1 text-xs text-neutral-600">
                  Anda memiliki izin penuh untuk menyimpan data ijazah, Template Sertifikat, dan Template KTA ke Supabase.
                </p>
              </div>

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-10 rounded-lg border border-neutral-300 bg-white px-4 text-sm font-semibold text-neutral-700 hover:bg-neutral-50"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={loading}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#0F1114] px-4 text-sm font-semibold text-white hover:bg-neutral-800 disabled:opacity-50"
                >
                  <LogOut className="h-4 w-4" />
                  Keluar Admin
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs leading-relaxed text-slate-700">
                <p className="font-semibold text-slate-900">Cara pakai otomatis ala FORKI:</p>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                  <li>Salin <strong>SQL Lengkap</strong> di bawah, tempel di Supabase → <strong>SQL Editor</strong> → klik <strong>RUN</strong>.</li>
                  <li>Login langsung memakai <code className="font-mono font-semibold text-slate-900">admin</code> / <code className="font-mono font-semibold text-slate-900">admin123</code> (atau email <code className="font-mono font-semibold text-slate-900">leptop.b480@gmail.com</code> jika sudah dibuat di Authentication).</li>
                </ol>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-neutral-700">
                  Username / Email Admin
                </label>
                <input
                  type="text"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin atau leptop.b480@gmail.com"
                  className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3.5 text-sm text-neutral-950 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-neutral-700">
                  Password
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan password akun Supabase Auth"
                  className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3.5 text-sm text-neutral-950 focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                />
              </div>

              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-10 rounded-lg border border-neutral-300 bg-white px-4 text-sm font-semibold text-neutral-700 hover:bg-neutral-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={loading || !supabaseConfigured}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-red-800 px-4 text-sm font-semibold text-white hover:bg-red-900 disabled:opacity-50"
                >
                  <LogIn className="h-4 w-4" />
                  {loading ? 'Memeriksa...' : 'Masuk Admin'}
                </button>
              </div>
            </form>
          )}

          <div className="border-t border-neutral-200 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowSchema((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-700 hover:text-neutral-950"
              >
                <Database className="h-3.5 w-3.5" />
                {showSchema ? 'Sembunyikan Skema SQL' : 'Lihat Skema SQL'}
              </button>
              <div className="flex items-center gap-2">
                <a
                  href="/SKRIP_DATABASE_SUPABASE_SHINDOKA.txt"
                  download="SKRIP_DATABASE_SUPABASE_SHINDOKA.txt"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-2.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
                >
                  Unduh .TXT
                </a>
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-2.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
                >
                  {copiedSql ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedSql ? 'Tersalin' : 'Salin SQL Lengkap'}
                </button>
              </div>
            </div>
            {showSchema && (
              <pre className="mt-3 max-h-44 overflow-auto rounded-xl border border-neutral-200 bg-neutral-950 p-3 font-mono text-[11px] leading-relaxed text-neutral-100">
                {SQL_PREVIEW}
              </pre>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

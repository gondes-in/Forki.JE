import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  changeCurrentAdminPassword,
  isPasswordProviderUser,
  isSupabaseMode,
  PASSWORD_ADMIN_EMAILS,
} from '../lib/firebase';
import {
  createRegisteredAdminAccount,
  deleteRegisteredAdminRecord,
  listRegisteredAdmins,
  toggleRegisteredAdminActive,
  type RegisteredAdminAccount,
} from '../lib/adminAccountService';

interface AdminAccountsPanelProps {
  currentUser: User;
  isRootAdmin: boolean;
  refreshKey?: number;
  onStatusMessage: (msg: string) => void;
  onConfirmDelete: (account: RegisteredAdminAccount, onConfirmed: () => Promise<void>) => void;
}

export const AdminAccountsPanel: React.FC<AdminAccountsPanelProps> = ({
  currentUser,
  isRootAdmin,
  refreshKey = 0,
  onStatusMessage,
  onConfirmDelete,
}) => {
  // Change own password state
  const isPasswordAccount = isPasswordProviderUser(currentUser);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPwd, setShowCurrentPwd] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [changingPwd, setChangingPwd] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdSuccess, setPwdSuccess] = useState<string | null>(null);

  // Add / manage extra Admin accounts (Root Admin only)
  const [admins, setAdmins] = useState<RegisteredAdminAccount[]>([]);
  const [loadingAdmins, setLoadingAdmins] = useState(false);
  const [adminUsername, setAdminUsername] = useState('');
  const [adminDisplayName, setAdminDisplayName] = useState('');
  const [adminInitialPwd, setAdminInitialPwd] = useState('');
  const [showAdminPwd, setShowAdminPwd] = useState(false);
  const [creatingAdmin, setCreatingAdmin] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [adminSuccess, setAdminSuccess] = useState<string | null>(null);

  const loadAdmins = useCallback(async () => {
    if (!isRootAdmin) return;
    setLoadingAdmins(true);
    try {
      const list = await listRegisteredAdmins();
      setAdmins(list);
      setAdminError(null);
    } catch (err) {
      setAdminError(
        err instanceof Error && err.message
          ? err.message
          : 'Gagal memuat daftar akun Admin tambahan.'
      );
    } finally {
      setLoadingAdmins(false);
    }
  }, [isRootAdmin]);

  useEffect(() => {
    void loadAdmins();
  }, [loadAdmins, refreshKey]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    setPwdSuccess(null);

    if (newPassword.length < 6) {
      setPwdError('Password baru minimal 6 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('Konfirmasi password baru tidak sama.');
      return;
    }

    setChangingPwd(true);
    try {
      await changeCurrentAdminPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      const msg = 'Password akun Admin Anda berhasil diperbarui.';
      setPwdSuccess(msg);
      onStatusMessage(msg);
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : 'Gagal mengganti password.');
    } finally {
      setChangingPwd(false);
    }
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError(null);
    setAdminSuccess(null);

    if (!adminUsername.trim()) {
      setAdminError('Masukkan ID Admin (username).');
      return;
    }
    if (!adminDisplayName.trim()) {
      setAdminError('Masukkan nama lengkap Admin.');
      return;
    }
    if (adminInitialPwd.length < 6) {
      setAdminError('Password awal minimal 6 karakter.');
      return;
    }

    setCreatingAdmin(true);
    try {
      const created = await createRegisteredAdminAccount({
        usernameOrEmail: adminUsername,
        displayName: adminDisplayName,
        password: adminInitialPwd,
      });
      setAdminUsername('');
      setAdminDisplayName('');
      setAdminInitialPwd('');
      const msg = `Akun Admin "${created.email}" berhasil ditambahkan dan langsung aktif.`;
      setAdminSuccess(msg);
      onStatusMessage(msg);
      await loadAdmins();
    } catch (err) {
      let friendly = 'Gagal menambahkan akun Admin baru.';
      if (err instanceof Error) {
        try {
          const parsed = JSON.parse(err.message) as { error?: string };
          friendly = parsed.error || friendly;
        } catch {
          friendly = err.message || friendly;
        }
      }
      setAdminError(friendly);
    } finally {
      setCreatingAdmin(false);
    }
  };

  const handleToggleActive = async (account: RegisteredAdminAccount) => {
    setAdminError(null);
    try {
      await toggleRegisteredAdminActive(account.uid, !account.active);
      setAdmins((prev) =>
        prev.map((a) => (a.uid === account.uid ? { ...a, active: !account.active } : a))
      );
      onStatusMessage(
        `Akses Admin ${account.email} ${!account.active ? 'diaktifkan kembali' : 'dinonaktifkan'}.`
      );
    } catch {
      setAdminError('Gagal mengubah status akun Admin.');
    }
  };

  return (
    <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-6">
      <div>
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 text-[#1E3A5F]" aria-hidden="true" />
          <h2 className="text-base font-semibold text-slate-900">
            Akun Admin &amp; Ganti Password
          </h2>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          Ganti password akun Admin Anda sendiri atau tambahkan akun Admin baru untuk mengelola
          SHINDOKA Jawa Tengah tanpa membagikan password utama.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Card 1: Change Own Password */}
        <div className="rounded-lg border border-slate-200 p-4 space-y-4">
          <div className="flex items-center gap-3">
            <img
              src="/assets/admin-avatar.svg"
              alt="Foto profil admin"
              className="h-12 w-12 shrink-0 rounded-full border border-slate-200 bg-slate-100 object-cover"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[#1E3A5F]" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-slate-900">Ganti Password Akun Saya</h3>
              </div>
              <p className="mt-1 truncate text-xs text-slate-500">
                Akun aktif: <span className="font-mono font-semibold text-slate-800">{currentUser.email}</span>
              </p>
            </div>
          </div>

          {!isPasswordAccount ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600">
              {isSupabaseMode() ? (
                <>
                  Anda masuk menggunakan akun eksternal (Supabase Auth). Penggantian password akun
                  ini dilakukan langsung melalui menu <strong>Authentication → Users</strong> di
                  dashboard Supabase.
                </>
              ) : (
                <>
                  Anda masuk menggunakan akun <strong>Google</strong>. Untuk mengganti password akun
                  Google, silakan lakukan langsung melalui pengaturan keamanan Akun Google Anda.
                </>
              )}
            </div>
          ) : (
            <form onSubmit={(e) => void handleChangePassword(e)} className="space-y-3">
              <div>
                <label
                  htmlFor="admin-current-password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Password Saat Ini
                </label>
                <div className="relative mt-1">
                  <input
                    id="admin-current-password"
                    type={showCurrentPwd ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Masukkan password saat ini"
                    autoComplete="current-password"
                    required
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-3 pr-10 text-xs text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPwd((v) => !v)}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700"
                    aria-label={showCurrentPwd ? 'Sembunyikan password' : 'Lihat password'}
                  >
                    {showCurrentPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-new-password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Password Baru
                </label>
                <div className="relative mt-1">
                  <input
                    id="admin-new-password"
                    type={showNewPwd ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    autoComplete="new-password"
                    minLength={6}
                    required
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-3 pr-10 text-xs text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPwd((v) => !v)}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700"
                    aria-label={showNewPwd ? 'Sembunyikan password' : 'Lihat password'}
                  >
                    {showNewPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-confirm-password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Konfirmasi Password Baru
                </label>
                <input
                  id="admin-confirm-password"
                  type={showNewPwd ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Ulangi password baru"
                  autoComplete="new-password"
                  minLength={6}
                  required
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                />
              </div>

              {pwdError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-700" />
                  <span>{pwdError}</span>
                </div>
              )}

              {pwdSuccess && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900"
                >
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                  <span>{pwdSuccess}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={changingPwd}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-4 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-60 sm:h-10 sm:min-h-0"
              >
                {changingPwd && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                Simpan Password Baru
              </button>
            </form>
          )}
        </div>

        {/* Card 2: Add New Admin Account */}
        <div className="rounded-lg border border-slate-200 p-4 space-y-4">
          <div>
            <div className="flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-[#7D0606]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-900">
                Tambah Akun Admin Baru (Tanpa Email)
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {isSupabaseMode() ? (
                <>
                  Cukup isi <strong>ID Admin / username</strong> singkat (contoh:{' '}
                  <span className="font-mono">admin2</span> atau{' '}
                  <span className="font-mono">budi</span>) tanpa perlu email. Admin baru langsung
                  bisa masuk lewat halaman <strong>Masuk Admin</strong>.
                </>
              ) : (
                <>
                  Cukup ketik ID singkat tanpa email (contoh:{' '}
                  <span className="font-mono">admin2</span>) — atau email lengkap bila perlu.
                  Login tetap memakai ID tersebut di halaman <strong>Masuk Admin</strong>.
                </>
              )}
            </p>
          </div>

          {!isRootAdmin ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600">
              Hanya <strong>Admin Utama</strong> yang dapat menambah, menonaktifkan, atau menghapus
              akun Admin lain.
            </div>
          ) : (
            <form onSubmit={(e) => void handleCreateAdmin(e)} className="space-y-3">
              <div>
                <label
                  htmlFor="new-admin-username"
                  className="block text-xs font-semibold text-slate-700"
                >
                  {isSupabaseMode() ? 'ID Admin / Username' : 'ID Admin (tanpa email wajib)'}
                </label>
                <input
                  id="new-admin-username"
                  type="text"
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  placeholder="Contoh: admin2 atau budi"
                  autoComplete="off"
                  required
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#7D0606] focus:outline-none focus:ring-2 focus:ring-[#7D0606]/15"
                />
              </div>

              <div>
                <label
                  htmlFor="new-admin-display-name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Nama Lengkap Admin
                </label>
                <input
                  id="new-admin-display-name"
                  type="text"
                  maxLength={80}
                  value={adminDisplayName}
                  onChange={(e) => setAdminDisplayName(e.target.value)}
                  placeholder="Contoh: Budi Santoso"
                  required
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#7D0606] focus:outline-none focus:ring-2 focus:ring-[#7D0606]/15"
                />
              </div>

              <div>
                <label
                  htmlFor="new-admin-password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Password Awal
                </label>
                <div className="relative mt-1">
                  <input
                    id="new-admin-password"
                    type={showAdminPwd ? 'text' : 'password'}
                    value={adminInitialPwd}
                    onChange={(e) => setAdminInitialPwd(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    autoComplete="new-password"
                    minLength={6}
                    required
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-3 pr-10 text-xs text-slate-900 focus:border-[#7D0606] focus:outline-none focus:ring-2 focus:ring-[#7D0606]/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPwd((v) => !v)}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700"
                    aria-label={showAdminPwd ? 'Sembunyikan password' : 'Lihat password'}
                  >
                    {showAdminPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {adminError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-700" />
                  <span>{adminError}</span>
                </div>
              )}

              {adminSuccess && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900"
                >
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                  <span>{adminSuccess}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={creatingAdmin}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#7D0606] px-4 text-xs font-semibold text-white hover:bg-[#5C0404] disabled:opacity-60 sm:h-10 sm:min-h-0"
              >
                {creatingAdmin ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                )}
                Buat Akun Admin
              </button>
              <p className="text-[11px] leading-relaxed text-slate-500">
                Pembuatan akun tidak akan mengeluarkan sesi login Anda saat ini. Admin baru bisa
                langsung masuk lewat halaman <strong>Masuk Admin</strong> dan mengganti password sendiri.
              </p>
            </form>
          )}
        </div>
      </div>

      {/* Registered Admins List (Root Admin only) */}
      {isRootAdmin && (
        <div className="space-y-2.5 border-t border-slate-100 pt-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Daftar Akun Admin
            </h3>
            {loadingAdmins && <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />}
          </div>

          {/* Mobile (< md): stacked cards, zero horizontal scroll */}
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white md:hidden">
            {!isSupabaseMode() &&
              [BOOTSTRAPPED_ADMIN_EMAIL, ...PASSWORD_ADMIN_EMAILS].map((email) => (
                <div key={email} className="flex items-center justify-between gap-3 p-3.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <img
                      src="/assets/admin-avatar.svg"
                      alt=""
                      className="h-8 w-8 shrink-0 rounded-full border border-slate-200 bg-slate-100 object-cover"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-900">Admin Utama</p>
                      <p className="truncate font-mono text-[11px] text-slate-500">{email}</p>
                      <p className="text-[11px] font-semibold text-emerald-700">Aktif (Utama)</p>
                    </div>
                  </div>
                  <span className="shrink-0 text-[11px] text-slate-400">Default</span>
                </div>
              ))}

            {admins.map((acc) => (
              <div key={acc.uid} className="space-y-2.5 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <img
                      src="/assets/admin-avatar.svg"
                      alt=""
                      className="h-8 w-8 shrink-0 rounded-full border border-slate-200 bg-slate-100 object-cover"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-900">
                        {acc.displayName}
                      </p>
                      <p className="truncate font-mono text-[11px] text-slate-500">{acc.email}</p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 text-[11px] font-semibold ${
                      acc.active ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {acc.active ? (acc.isRoot ? 'Aktif (Utama)' : 'Aktif') : 'Nonaktif'}
                  </span>
                </div>
                {acc.isRoot ? (
                  <p className="text-[11px] text-slate-400">Akun default</p>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(acc)}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {acc.active ? 'Nonaktifkan' : 'Aktifkan'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onConfirmDelete(acc, async () => {
                          await deleteRegisteredAdminRecord(acc.uid);
                          setAdmins((prev) => prev.filter((item) => item.uid !== acc.uid));
                          onStatusMessage(`Akses Admin ${acc.email} dihapus.`);
                        })
                      }
                      className="inline-flex items-center rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                      aria-label={`Hapus akses Admin ${acc.email}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Desktop (>= md): full-width table, zero horizontal scroll */}
          <div className="hidden rounded-lg border border-slate-200 md:block">
            <table className="w-full table-fixed text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr className="border-b border-slate-200">
                  <th className="w-[26%] px-3 py-2 font-semibold">Nama</th>
                  <th className="w-[36%] px-3 py-2 font-semibold">
                    {isSupabaseMode() ? 'ID Admin / Username' : 'ID Login / Email'}
                  </th>
                  <th className="w-[18%] px-3 py-2 font-semibold">Status</th>
                  <th className="w-[20%] px-3 py-2 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {/* Built-in Root Admins (Firebase mode only) */}
                {!isSupabaseMode() &&
                  [BOOTSTRAPPED_ADMIN_EMAIL, ...PASSWORD_ADMIN_EMAILS].map((email) => (
                    <tr key={email} className="bg-white">
                      <td className="px-3 py-2 font-medium text-slate-800">
                        <div className="flex items-center gap-2">
                          <img
                            src="/assets/admin-avatar.svg"
                            alt=""
                            className="h-7 w-7 shrink-0 rounded-full border border-slate-200 bg-slate-100 object-cover"
                          />
                          <span>Admin Utama</span>
                        </div>
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-700 break-all">{email}</td>
                      <td className="px-3 py-2">
                        <span className="font-semibold text-emerald-700">Aktif (Utama)</span>
                      </td>
                      <td className="px-3 py-2 text-right text-[11px] text-slate-400">Default</td>
                    </tr>
                  ))}

                {/* Registered Admins from Firestore /admins or Supabase forki_admins */}
                {admins.map((acc) => (
                  <tr key={acc.uid} className="bg-white">
                    <td className="px-3 py-2 font-medium text-slate-900">
                      <div className="flex items-center gap-2">
                        <img
                          src="/assets/admin-avatar.svg"
                          alt=""
                          className="h-7 w-7 shrink-0 rounded-full border border-slate-200 bg-slate-100 object-cover"
                        />
                        <span className="break-words">{acc.displayName}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-700 break-all">{acc.email}</td>
                    <td className="px-3 py-2">
                      <span
                        className={`font-semibold ${
                          acc.active ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {acc.active ? (acc.isRoot ? 'Aktif (Utama)' : 'Aktif') : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {acc.isRoot ? (
                        <span className="text-[11px] text-slate-400">Default</span>
                      ) : (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleToggleActive(acc)}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {acc.active ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onConfirmDelete(acc, async () => {
                              await deleteRegisteredAdminRecord(acc.uid);
                              setAdmins((prev) => prev.filter((item) => item.uid !== acc.uid));
                              onStatusMessage(`Akses Admin ${acc.email} dihapus.`);
                            })
                          }
                          className="inline-flex items-center rounded border border-red-200 bg-red-50 p-1 text-red-700 hover:bg-red-100"
                          aria-label={`Hapus akses Admin ${acc.email}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};

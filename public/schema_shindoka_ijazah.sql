-- =====================================================================
-- Skema Database SHINDOKA — Generator Ijazah & Verifikasi QR Code
-- Jalankan SQL ini di Supabase Dashboard -> SQL Editor -> New query
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.ijazah (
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
);

CREATE INDEX IF NOT EXISTS idx_ijazah_nomor_ijazah
  ON public.ijazah (nomor_ijazah);

CREATE INDEX IF NOT EXISTS idx_ijazah_pengcab_sabuk
  ON public.ijazah (pengcab, sabuk);

CREATE OR REPLACE FUNCTION public.set_ijazah_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ijazah_updated_at ON public.ijazah;
CREATE TRIGGER trg_ijazah_updated_at
  BEFORE UPDATE ON public.ijazah
  FOR EACH ROW
  EXECUTE FUNCTION public.set_ijazah_updated_at();

ALTER TABLE public.ijazah ENABLE ROW LEVEL SECURITY;

-- Akses langsung ke public.ijazah dibatasi untuk pengguna terautentikasi;
-- halaman verifikasi publik (?no=...) disarankan memakai RPC forki_lookup_ijazah_by_code & forki_lookup_ijazah_by_name dari SKRIP_DATABASE_SUPABASE_SHINDOKA.txt
DROP POLICY IF EXISTS "ijazah_public_select" ON public.ijazah;
CREATE POLICY "ijazah_public_select"
  ON public.ijazah
  FOR SELECT
  TO authenticated
  USING (auth.uid() IS NOT NULL);

-- Hanya Admin yang login via Supabase Auth (atau RPC admin terverifikasi) yang boleh menulis/mengubah
DROP POLICY IF EXISTS "ijazah_admin_insert" ON public.ijazah;
CREATE POLICY "ijazah_admin_insert"
  ON public.ijazah
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "ijazah_admin_update" ON public.ijazah;
CREATE POLICY "ijazah_admin_update"
  ON public.ijazah
  FOR UPDATE
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "ijazah_admin_delete" ON public.ijazah;
CREATE POLICY "ijazah_admin_delete"
  ON public.ijazah
  FOR DELETE
  TO authenticated
  USING (auth.uid() IS NOT NULL);

-- =============================================================================
-- FORKI JEPARA — SKEMA TAMBAHAN SERTIFIKAT (AMAN UNTUK DATABASE YANG SUDAH ADA)
-- Jalankan skrip ini di Supabase → SQL Editor.
-- Tidak mengubah/menghapus tabel forki_members, forki_admins, forki_settings,
-- atau data anggota yang sudah tersimpan.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. TABEL BARU: SERTIFIKAT & ASET TEMPLATE
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.forki_certificates (
  barcode_key TEXT PRIMARY KEY CHECK (char_length(barcode_key) BETWEEN 1 AND 80),
  barcode TEXT NOT NULL,
  name TEXT NOT NULL,
  name_lower TEXT NOT NULL,
  institution TEXT NOT NULL DEFAULT '',
  institution_lower TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  award TEXT NOT NULL DEFAULT '',
  certificate_number TEXT NOT NULL DEFAULT '',
  certificate_number_lower TEXT NOT NULL DEFAULT '',
  event_name TEXT NOT NULL DEFAULT '',
  organizer TEXT NOT NULL DEFAULT '',
  is_downloaded BOOLEAN NOT NULL DEFAULT FALSE,
  download_count INTEGER NOT NULL DEFAULT 0,
  downloaded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_forki_certificates_name_lower
  ON public.forki_certificates (name_lower);

CREATE INDEX IF NOT EXISTS idx_forki_certificates_institution_lower
  ON public.forki_certificates (institution_lower);

CREATE INDEX IF NOT EXISTS idx_forki_certificates_number_lower
  ON public.forki_certificates (certificate_number_lower);

CREATE TABLE IF NOT EXISTS public.forki_certificate_assets (
  asset_id TEXT PRIMARY KEY CHECK (char_length(asset_id) BETWEEN 1 AND 40),
  data_url TEXT NOT NULL CHECK (char_length(data_url) <= 950000 AND data_url LIKE 'data:image/%'),
  updated_by TEXT NOT NULL DEFAULT 'admin',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 2. ROW LEVEL SECURITY (RLS) — Sama seperti tabel FORKI lainnya
-- -----------------------------------------------------------------------------

ALTER TABLE public.forki_certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forki_certificate_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS deny_direct_forki_certificates ON public.forki_certificates;
CREATE POLICY deny_direct_forki_certificates
  ON public.forki_certificates FOR ALL USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS deny_direct_forki_cert_assets ON public.forki_certificate_assets;
CREATE POLICY deny_direct_forki_cert_assets
  ON public.forki_certificate_assets FOR ALL USING (FALSE) WITH CHECK (FALSE);

-- -----------------------------------------------------------------------------
-- 3. RPC PUBLIK: PENCARIAN SERTIFIKAT (NAMA LENGKAP + OPSIONAL INSTANSI / KODE)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.forki_lookup_certificates_by_name(
  p_name TEXT,
  p_institution TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name TEXT := lower(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'));
  v_inst TEXT := lower(regexp_replace(trim(coalesce(p_institution, '')), '\s+', ' ', 'g'));
  v_result JSONB;
BEGIN
  IF char_length(v_name) < 3 THEN
    RAISE EXCEPTION 'Masukkan minimal 3 karakter Nama Lengkap.';
  END IF;

  SELECT coalesce(jsonb_agg(item), '[]'::jsonb)
  INTO v_result
  FROM (
    SELECT jsonb_build_object(
      'barcodeKey', c.barcode_key,
      'eventId', 'acara-utama',
      'barcode', c.barcode,
      'name', c.name,
      'nameLower', c.name_lower,
      'institution', c.institution,
      'category', c.category,
      'award', c.award,
      'certificateNumber', c.certificate_number,
      'eventName', c.event_name,
      'organizer', c.organizer,
      'isPrinted', FALSE,
      'printCount', 0,
      'isDownloaded', c.is_downloaded,
      'downloadCount', c.download_count,
      'downloadedAt', c.downloaded_at,
      'isInPrintQueue', FALSE,
      'printQueueStatus', 'none'
    ) AS item
    FROM public.forki_certificates c
    WHERE (
      c.name_lower = v_name
      OR c.name_lower LIKE '%' || v_name || '%'
    )
    AND (
      v_inst = ''
      OR c.institution_lower LIKE '%' || v_inst || '%'
    )
    ORDER BY
      CASE WHEN c.name_lower = v_name THEN 0 ELSE 1 END,
      c.name_lower ASC,
      c.certificate_number ASC
    LIMIT 25
  ) sub;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_lookup_certificate_by_code(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_raw TEXT := trim(coalesce(p_code, ''));
  v_key TEXT := public._forki_normalize_key(v_raw);
  v_lower TEXT := lower(v_raw);
  v_row public.forki_certificates;
BEGIN
  IF v_raw = '' THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_row
  FROM public.forki_certificates c
  WHERE c.barcode_key = v_key
     OR (v_lower <> '' AND c.certificate_number_lower = v_lower)
     OR lower(c.barcode) = v_lower
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'barcodeKey', v_row.barcode_key,
    'eventId', 'acara-utama',
    'barcode', v_row.barcode,
    'name', v_row.name,
    'nameLower', v_row.name_lower,
    'institution', v_row.institution,
    'category', v_row.category,
    'award', v_row.award,
    'certificateNumber', v_row.certificate_number,
    'eventName', v_row.event_name,
    'organizer', v_row.organizer,
    'isPrinted', FALSE,
    'printCount', 0,
    'isDownloaded', v_row.is_downloaded,
    'downloadCount', v_row.download_count,
    'downloadedAt', v_row.downloaded_at,
    'isInPrintQueue', FALSE,
    'printQueueStatus', 'none'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_record_certificate_download(p_barcode_key TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key TEXT := public._forki_normalize_key(p_barcode_key);
  v_row public.forki_certificates;
BEGIN
  UPDATE public.forki_certificates
  SET is_downloaded = TRUE,
      download_count = download_count + 1,
      downloaded_at = NOW(),
      updated_at = NOW()
  WHERE barcode_key = v_key
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'barcodeKey', v_row.barcode_key,
    'eventId', 'acara-utama',
    'barcode', v_row.barcode,
    'name', v_row.name,
    'nameLower', v_row.name_lower,
    'institution', v_row.institution,
    'category', v_row.category,
    'award', v_row.award,
    'certificateNumber', v_row.certificate_number,
    'eventName', v_row.event_name,
    'organizer', v_row.organizer,
    'isPrinted', FALSE,
    'printCount', 0,
    'isDownloaded', v_row.is_downloaded,
    'downloadCount', v_row.download_count,
    'downloadedAt', v_row.downloaded_at,
    'isInPrintQueue', FALSE,
    'printQueueStatus', 'none'
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. RPC PENGATURAN & ASET TEMPLATE SERTIFIKAT (MENUMPANG DI forki_settings)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.forki_get_certificate_settings()
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    (SELECT value FROM public.forki_settings WHERE key = 'certificate' LIMIT 1),
    NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.forki_save_certificate_settings(
  p_token TEXT,
  p_settings JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  PERFORM public._forki_require_admin(p_token);
  INSERT INTO public.forki_settings (key, value, updated_at)
  VALUES ('certificate', coalesce(p_settings, '{}'::jsonb), NOW())
  ON CONFLICT (key) DO UPDATE
  SET value = EXCLUDED.value,
      updated_at = NOW();
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_get_template_asset(p_asset_id TEXT)
RETURNS TEXT
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT data_url FROM public.forki_certificate_assets WHERE asset_id = trim(coalesce(p_asset_id, '')) LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.forki_save_template_asset(
  p_token TEXT,
  p_asset_id TEXT,
  p_data_url TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_admin public.forki_admins;
BEGIN
  v_admin := public._forki_require_admin(p_token);
  INSERT INTO public.forki_certificate_assets (asset_id, data_url, updated_by, updated_at)
  VALUES (trim(p_asset_id), p_data_url, v_admin.username, NOW())
  ON CONFLICT (asset_id) DO UPDATE
  SET data_url = EXCLUDED.data_url,
      updated_by = EXCLUDED.updated_by,
      updated_at = NOW();
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_delete_template_asset(
  p_token TEXT,
  p_asset_id TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  PERFORM public._forki_require_admin(p_token);
  DELETE FROM public.forki_certificate_assets WHERE asset_id = trim(coalesce(p_asset_id, ''));
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. RPC KELOLA DATA SERTIFIKAT (ADMIN ONLY)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.forki_certificates_upsert(
  p_token TEXT,
  p_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_barcode TEXT := trim(coalesce(p_payload->>'barcode', ''));
  v_key TEXT := public._forki_normalize_key(coalesce(p_payload->>'barcodeKey', v_barcode));
  v_name TEXT := regexp_replace(trim(coalesce(p_payload->>'name', '')), '\s+', ' ', 'g');
  v_inst TEXT := trim(coalesce(p_payload->>'institution', ''));
  v_number TEXT := trim(coalesce(p_payload->>'certificateNumber', ''));
  v_row public.forki_certificates;
BEGIN
  PERFORM public._forki_require_admin(p_token);

  IF v_key = '' OR v_name = '' THEN
    RAISE EXCEPTION 'Kode peserta dan nama lengkap wajib diisi.';
  END IF;

  INSERT INTO public.forki_certificates (
    barcode_key, barcode, name, name_lower,
    institution, institution_lower, category, award,
    certificate_number, certificate_number_lower,
    event_name, organizer, updated_at
  )
  VALUES (
    v_key,
    CASE WHEN v_barcode <> '' THEN v_barcode ELSE v_key END,
    v_name,
    lower(v_name),
    v_inst,
    lower(v_inst),
    trim(coalesce(p_payload->>'category', '')),
    trim(coalesce(p_payload->>'award', '')),
    v_number,
    lower(v_number),
    trim(coalesce(p_payload->>'eventName', '')),
    trim(coalesce(p_payload->>'organizer', '')),
    NOW()
  )
  ON CONFLICT (barcode_key) DO UPDATE
  SET barcode = EXCLUDED.barcode,
      name = EXCLUDED.name,
      name_lower = EXCLUDED.name_lower,
      institution = EXCLUDED.institution,
      institution_lower = EXCLUDED.institution_lower,
      category = EXCLUDED.category,
      award = EXCLUDED.award,
      certificate_number = EXCLUDED.certificate_number,
      certificate_number_lower = EXCLUDED.certificate_number_lower,
      event_name = EXCLUDED.event_name,
      organizer = EXCLUDED.organizer,
      updated_at = NOW()
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'barcodeKey', v_row.barcode_key,
    'barcode', v_row.barcode,
    'name', v_row.name,
    'institution', v_row.institution,
    'category', v_row.category,
    'award', v_row.award,
    'certificateNumber', v_row.certificate_number,
    'eventName', v_row.event_name,
    'organizer', v_row.organizer
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_certificates_delete(
  p_token TEXT,
  p_barcode_key TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  PERFORM public._forki_require_admin(p_token);
  DELETE FROM public.forki_certificates WHERE barcode_key = public._forki_normalize_key(p_barcode_key);
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. HAK AKSES RPC
-- -----------------------------------------------------------------------------

GRANT EXECUTE ON FUNCTION public.forki_lookup_certificates_by_name(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_lookup_certificate_by_code(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_record_certificate_download(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_get_certificate_settings() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_save_certificate_settings(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_get_template_asset(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_save_template_asset(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_delete_template_asset(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_certificates_upsert(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_certificates_delete(TEXT, TEXT) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 7. RPC TAMPILAN TOMBOL HALAMAN UTAMA (MENUMPANG DI forki_settings -> 'portal')
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.forki_save_portal_display_options(
  p_token TEXT,
  p_show_portal_button BOOLEAN DEFAULT TRUE,
  p_show_download_barcode BOOLEAN DEFAULT TRUE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  PERFORM public._forki_require_admin(p_token);
  INSERT INTO public.forki_settings (key, value, updated_at)
  VALUES (
    'portal',
    jsonb_build_object(
      'portalQrCode', 'FORKI-JEPARA',
      'portalQrLabel', 'FORKI JEPARA',
      'showPortalButton', coalesce(p_show_portal_button, TRUE),
      'showDownloadBarcode', coalesce(p_show_download_barcode, TRUE)
    ),
    NOW()
  )
  ON CONFLICT (key) DO UPDATE
  SET value = coalesce(public.forki_settings.value, '{}'::jsonb) || jsonb_build_object(
    'showPortalButton', coalesce(p_show_portal_button, TRUE),
    'showDownloadBarcode', coalesce(p_show_download_barcode, TRUE)
  ),
  updated_at = NOW();
END;
$$;

GRANT EXECUTE ON FUNCTION public.forki_save_portal_display_options(TEXT, BOOLEAN, BOOLEAN) TO anon, authenticated;

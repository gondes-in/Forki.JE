-- =============================================================================
-- FORKI JEPARA — SKEMA TAMBAHAN SERTIFIKAT (AMAN UNTUK DATABASE YANG SUDAH ADA)
-- Jalankan skrip ini di Supabase → SQL Editor.
-- Tidak mengubah/menghapus tabel forki_members, forki_admins, forki_settings,
-- atau data anggota yang sudah tersimpan.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. TABEL BARU: SERTIFIKAT & ASET TEMPLATE (+ KOLOM ANTRIAN CETAK PANITIA)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.forki_certificates (
  barcode_key TEXT PRIMARY KEY CHECK (char_length(barcode_key) BETWEEN 1 AND 80),
  barcode TEXT NOT NULL,
  name TEXT NOT NULL,
  name_lower TEXT NOT NULL,
  ttl TEXT NOT NULL DEFAULT '',
  institution TEXT NOT NULL DEFAULT '',
  institution_lower TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  award TEXT NOT NULL DEFAULT '',
  certificate_number TEXT NOT NULL DEFAULT '',
  certificate_number_lower TEXT NOT NULL DEFAULT '',
  event_name TEXT NOT NULL DEFAULT '',
  organizer TEXT NOT NULL DEFAULT '',
  is_printed BOOLEAN NOT NULL DEFAULT FALSE,
  print_count INTEGER NOT NULL DEFAULT 0,
  printed_at TIMESTAMPTZ,
  printed_by_uid TEXT NOT NULL DEFAULT '',
  printed_by_officer_id TEXT NOT NULL DEFAULT '',
  printed_by_name TEXT NOT NULL DEFAULT '',
  is_downloaded BOOLEAN NOT NULL DEFAULT FALSE,
  download_count INTEGER NOT NULL DEFAULT 0,
  downloaded_at TIMESTAMPTZ,
  is_in_print_queue BOOLEAN NOT NULL DEFAULT FALSE,
  print_queue_status TEXT NOT NULL DEFAULT 'none',
  print_queued_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Pastikan kolom baru juga ditambahkan secara idempotent untuk database versi sebelumnya
ALTER TABLE public.forki_certificates ADD COLUMN IF NOT EXISTS ttl TEXT NOT NULL DEFAULT '';
ALTER TABLE public.forki_certificates ADD COLUMN IF NOT EXISTS is_printed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.forki_certificates ADD COLUMN IF NOT EXISTS print_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.forki_certificates ADD COLUMN IF NOT EXISTS printed_at TIMESTAMPTZ;
ALTER TABLE public.forki_certificates ADD COLUMN IF NOT EXISTS printed_by_uid TEXT NOT NULL DEFAULT '';
ALTER TABLE public.forki_certificates ADD COLUMN IF NOT EXISTS printed_by_officer_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.forki_certificates ADD COLUMN IF NOT EXISTS printed_by_name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.forki_certificates ADD COLUMN IF NOT EXISTS is_in_print_queue BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.forki_certificates ADD COLUMN IF NOT EXISTS print_queue_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE public.forki_certificates ADD COLUMN IF NOT EXISTS print_queued_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_forki_certificates_name_lower
  ON public.forki_certificates (name_lower);

CREATE INDEX IF NOT EXISTS idx_forki_certificates_institution_lower
  ON public.forki_certificates (institution_lower);

CREATE INDEX IF NOT EXISTS idx_forki_certificates_number_lower
  ON public.forki_certificates (certificate_number_lower);

CREATE INDEX IF NOT EXISTS idx_forki_certificates_queue_status
  ON public.forki_certificates (print_queue_status, print_queued_at);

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

-- Helper normalisasi nama (tahan spasi ganda, titik, koma, tanda hubung, & apostrof)
CREATE OR REPLACE FUNCTION public._forki_normalize_person_name(p_name TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT trim(
    regexp_replace(
      regexp_replace(lower(coalesce(p_name, '')), '[.,''`"_-]+', ' ', 'g'),
      '\s+',
      ' ',
      'g'
    )
  );
$$;

-- Lengkapi otomatis kolom Tempat / Tanggal Lahir sertifikat yang masih kosong dari database anggota
UPDATE public.forki_certificates c
SET ttl = m.ttl,
    updated_at = NOW()
FROM public.forki_members m
WHERE coalesce(trim(c.ttl), '') = ''
  AND (
    c.name_lower = m.name_lower
    OR public._forki_normalize_person_name(c.name) = public._forki_normalize_person_name(m.name)
  )
  AND coalesce(trim(m.ttl), '') <> '';

-- -----------------------------------------------------------------------------
-- 3. HELPER KONVERSI & RPC PUBLIK (PENCARIAN, UNDUH PDF, & ANTRIAN CETAK)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public._forki_certificate_to_json(c public.forki_certificates)
RETURNS JSONB
LANGUAGE sql
STABLE
AS $$
  SELECT jsonb_build_object(
    'barcodeKey', c.barcode_key,
    'eventId', 'acara-utama',
    'barcode', c.barcode,
    'name', c.name,
    'nameLower', c.name_lower,
    'ttl', coalesce(
      nullif(trim(coalesce(c.ttl, '')), ''),
      (
        SELECT m.ttl
        FROM public.forki_members m
        WHERE m.name_lower = c.name_lower
          AND trim(coalesce(m.ttl, '')) <> ''
        ORDER BY m.no_urut ASC
        LIMIT 1
      ),
      (
        SELECT m.ttl
        FROM public.forki_members m
        WHERE public._forki_normalize_person_name(m.name) = public._forki_normalize_person_name(c.name)
          AND trim(coalesce(m.ttl, '')) <> ''
        ORDER BY m.no_urut ASC
        LIMIT 1
      ),
      ''
    ),
    'institution', c.institution,
    'category', c.category,
    'award', c.award,
    'certificateNumber', c.certificate_number,
    'eventName', c.event_name,
    'organizer', c.organizer,
    'isPrinted', coalesce(c.is_printed, FALSE),
    'printCount', coalesce(c.print_count, 0),
    'printedAt', c.printed_at,
    'printedByUid', coalesce(c.printed_by_uid, ''),
    'printedByOfficerId', coalesce(c.printed_by_officer_id, ''),
    'printedByName', coalesce(c.printed_by_name, ''),
    'isDownloaded', coalesce(c.is_downloaded, FALSE),
    'downloadCount', coalesce(c.download_count, 0),
    'downloadedAt', c.downloaded_at,
    'isInPrintQueue', coalesce(c.is_in_print_queue, FALSE),
    'printQueueStatus', coalesce(nullif(c.print_queue_status, ''), 'none'),
    'printQueuedAt', c.print_queued_at
  );
$$;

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
    SELECT public._forki_certificate_to_json(c) AS item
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

  RETURN public._forki_certificate_to_json(v_row);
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

  RETURN public._forki_certificate_to_json(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_request_certificate_print(p_barcode_key TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key TEXT := public._forki_normalize_key(p_barcode_key);
  v_row public.forki_certificates;
BEGIN
  SELECT * INTO v_row
  FROM public.forki_certificates
  WHERE barcode_key = v_key
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data sertifikat tidak ditemukan.';
  END IF;

  IF v_row.print_queue_status <> 'waiting' THEN
    UPDATE public.forki_certificates
    SET is_in_print_queue = TRUE,
        print_queue_status = 'waiting',
        print_queued_at = NOW(),
        updated_at = NOW()
    WHERE barcode_key = v_key
    RETURNING * INTO v_row;
  END IF;

  RETURN jsonb_build_object(
    'barcodeKey', v_row.barcode_key,
    'eventId', 'acara-utama',
    'barcode', v_row.barcode,
    'name', v_row.name,
    'institution', v_row.institution,
    'category', v_row.category,
    'award', v_row.award,
    'certificateNumber', v_row.certificate_number,
    'status', CASE WHEN v_row.print_queue_status = 'printed' THEN 'printed' ELSE 'waiting' END,
    'requestedAt', v_row.print_queued_at,
    'printedAt', v_row.printed_at,
    'printedByUid', coalesce(v_row.printed_by_uid, ''),
    'printedByOfficerId', coalesce(v_row.printed_by_officer_id, ''),
    'printedByName', coalesce(v_row.printed_by_name, '')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_get_certificate_print_ticket(p_barcode_key TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key TEXT := public._forki_normalize_key(p_barcode_key);
  v_row public.forki_certificates;
BEGIN
  SELECT * INTO v_row
  FROM public.forki_certificates
  WHERE barcode_key = v_key
  LIMIT 1;

  IF NOT FOUND OR v_row.print_queue_status NOT IN ('waiting', 'printed') THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'barcodeKey', v_row.barcode_key,
    'eventId', 'acara-utama',
    'barcode', v_row.barcode,
    'name', v_row.name,
    'institution', v_row.institution,
    'category', v_row.category,
    'award', v_row.award,
    'certificateNumber', v_row.certificate_number,
    'status', CASE WHEN v_row.print_queue_status = 'printed' THEN 'printed' ELSE 'waiting' END,
    'requestedAt', v_row.print_queued_at,
    'printedAt', v_row.printed_at,
    'printedByUid', coalesce(v_row.printed_by_uid, ''),
    'printedByOfficerId', coalesce(v_row.printed_by_officer_id, ''),
    'printedByName', coalesce(v_row.printed_by_name, '')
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
-- 5. RPC KELOLA DATA SERTIFIKAT & ANTRIAN CETAK (ADMIN ONLY)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.forki_certificates_stats(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_total INTEGER := 0;
  v_printed INTEGER := 0;
  v_downloaded INTEGER := 0;
  v_queue INTEGER := 0;
BEGIN
  PERFORM public._forki_require_admin(p_token);

  SELECT
    count(*)::integer,
    count(*) FILTER (WHERE is_printed = TRUE)::integer,
    count(*) FILTER (WHERE is_downloaded = TRUE)::integer,
    count(*) FILTER (WHERE print_queue_status = 'waiting')::integer
  INTO v_total, v_printed, v_downloaded, v_queue
  FROM public.forki_certificates;

  RETURN jsonb_build_object(
    'totalParticipants', v_total,
    'printedCount', v_printed,
    'downloadedCount', v_downloaded,
    'printQueueCount', v_queue
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_certificates_list(
  p_token TEXT,
  p_filter TEXT DEFAULT 'all',
  p_limit INTEGER DEFAULT 50,
  p_offset INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_filter TEXT := lower(trim(coalesce(p_filter, 'all')));
  v_limit INTEGER := greatest(1, least(coalesce(p_limit, 50), 500));
  v_offset INTEGER := greatest(0, coalesce(p_offset, 0));
  v_items JSONB;
  v_total INTEGER := 0;
BEGIN
  PERFORM public._forki_require_admin(p_token);

  SELECT count(*)::integer
  INTO v_total
  FROM public.forki_certificates c
  WHERE (
    v_filter = 'all'
    OR (v_filter = 'printed' AND c.is_printed = TRUE)
    OR (v_filter = 'pending' AND c.is_printed = FALSE)
    OR (v_filter = 'downloaded' AND c.is_downloaded = TRUE)
    OR (v_filter = 'queue' AND c.print_queue_status = 'waiting')
  );

  SELECT coalesce(jsonb_agg(item), '[]'::jsonb)
  INTO v_items
  FROM (
    SELECT public._forki_certificate_to_json(c) AS item
    FROM public.forki_certificates c
    WHERE (
      v_filter = 'all'
      OR (v_filter = 'printed' AND c.is_printed = TRUE)
      OR (v_filter = 'pending' AND c.is_printed = FALSE)
      OR (v_filter = 'downloaded' AND c.is_downloaded = TRUE)
      OR (v_filter = 'queue' AND c.print_queue_status = 'waiting')
    )
    ORDER BY c.name_lower ASC, c.barcode_key ASC
    LIMIT v_limit
    OFFSET v_offset
  ) sub;

  RETURN jsonb_build_object(
    'items', v_items,
    'hasMore', (v_offset + v_limit) < v_total,
    'total', v_total
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_certificates_search(
  p_token TEXT,
  p_search TEXT,
  p_limit INTEGER DEFAULT 50
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_raw TEXT := lower(regexp_replace(trim(coalesce(p_search, '')), '\s+', ' ', 'g'));
  v_limit INTEGER := greatest(1, least(coalesce(p_limit, 50), 200));
  v_items JSONB;
BEGIN
  PERFORM public._forki_require_admin(p_token);
  IF v_raw = '' THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT coalesce(jsonb_agg(item), '[]'::jsonb)
  INTO v_items
  FROM (
    SELECT public._forki_certificate_to_json(c) AS item
    FROM public.forki_certificates c
    WHERE c.name_lower LIKE '%' || v_raw || '%'
       OR lower(c.barcode) LIKE '%' || v_raw || '%'
       OR c.certificate_number_lower LIKE '%' || v_raw || '%'
       OR c.institution_lower LIKE '%' || v_raw || '%'
       OR lower(coalesce(c.ttl, '')) LIKE '%' || v_raw || '%'
       OR lower(coalesce(c.category, '')) LIKE '%' || v_raw || '%'
       OR lower(coalesce(c.award, '')) LIKE '%' || v_raw || '%'
       OR lower(coalesce(c.event_name, '')) LIKE '%' || v_raw || '%'
    ORDER BY c.name_lower ASC, c.barcode_key ASC
    LIMIT v_limit
  ) sub;

  RETURN v_items;
END;
$$;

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
  v_number TEXT := trim(coalesce(p_payload->>'certificateNumber', ''));
  v_effective_barcode TEXT := CASE WHEN v_barcode <> '' THEN v_barcode ELSE v_number END;
  v_key TEXT := public._forki_normalize_key(coalesce(p_payload->>'barcodeKey', v_effective_barcode));
  v_name TEXT := regexp_replace(trim(coalesce(p_payload->>'name', '')), '\s+', ' ', 'g');
  v_ttl TEXT := trim(coalesce(p_payload->>'ttl', ''));
  v_inst TEXT := trim(coalesce(p_payload->>'institution', ''));
  v_row public.forki_certificates;
BEGIN
  PERFORM public._forki_require_admin(p_token);

  IF v_key = '' OR v_name = '' THEN
    RAISE EXCEPTION 'Kode peserta dan nama lengkap wajib diisi.';
  END IF;

  IF v_ttl = '' THEN
    SELECT coalesce(m.ttl, '')
    INTO v_ttl
    FROM public.forki_members m
    WHERE (
      m.name_lower = lower(v_name)
      OR public._forki_normalize_person_name(m.name) = public._forki_normalize_person_name(v_name)
    )
      AND trim(coalesce(m.ttl, '')) <> ''
    ORDER BY CASE WHEN m.name_lower = lower(v_name) THEN 0 ELSE 1 END, m.no_urut ASC
    LIMIT 1;
    v_ttl := coalesce(v_ttl, '');
  END IF;

  INSERT INTO public.forki_certificates (
    barcode_key, barcode, name, name_lower, ttl,
    institution, institution_lower, category, award,
    certificate_number, certificate_number_lower,
    event_name, organizer, updated_at
  )
  VALUES (
    v_key,
    CASE WHEN v_effective_barcode <> '' THEN v_effective_barcode ELSE v_key END,
    v_name,
    lower(v_name),
    left(v_ttl, 160),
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
      ttl = CASE WHEN EXCLUDED.ttl <> '' THEN EXCLUDED.ttl ELSE public.forki_certificates.ttl END,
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

  RETURN public._forki_certificate_to_json(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_certificates_import_batch(
  p_token TEXT,
  p_rows JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_item JSONB;
  v_barcode TEXT;
  v_number TEXT;
  v_effective_barcode TEXT;
  v_key TEXT;
  v_name TEXT;
  v_ttl TEXT;
  v_inst TEXT;
  v_imported INTEGER := 0;
  v_skipped INTEGER := 0;
  v_stats JSONB;
BEGIN
  PERFORM public._forki_require_admin(p_token);

  IF jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'Data impor sertifikat harus berupa daftar baris (array).';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_rows)
  LOOP
    v_barcode := trim(coalesce(v_item->>'barcode', ''));
    v_number := trim(coalesce(v_item->>'certificateNumber', ''));
    v_effective_barcode := CASE WHEN v_barcode <> '' THEN v_barcode ELSE v_number END;
    v_key := public._forki_normalize_key(coalesce(v_item->>'barcodeKey', v_effective_barcode));
    v_name := regexp_replace(trim(coalesce(v_item->>'name', '')), '\s+', ' ', 'g');
    v_ttl := trim(coalesce(v_item->>'ttl', ''));
    v_inst := trim(coalesce(v_item->>'institution', ''));

    IF v_key = '' OR v_name = '' THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    IF v_ttl = '' THEN
      SELECT coalesce(m.ttl, '')
      INTO v_ttl
      FROM public.forki_members m
      WHERE (
        m.name_lower = lower(left(v_name, 160))
        OR public._forki_normalize_person_name(m.name) = public._forki_normalize_person_name(left(v_name, 160))
      )
        AND trim(coalesce(m.ttl, '')) <> ''
      ORDER BY CASE WHEN m.name_lower = lower(left(v_name, 160)) THEN 0 ELSE 1 END, m.no_urut ASC
      LIMIT 1;
      v_ttl := coalesce(v_ttl, '');
    END IF;

    INSERT INTO public.forki_certificates (
      barcode_key, barcode, name, name_lower, ttl,
      institution, institution_lower, category, award,
      certificate_number, certificate_number_lower,
      event_name, organizer, updated_at
    )
    VALUES (
      v_key,
      CASE WHEN v_effective_barcode <> '' THEN left(v_effective_barcode, 80) ELSE v_key END,
      left(v_name, 160),
      lower(left(v_name, 160)),
      left(v_ttl, 160),
      left(v_inst, 160),
      lower(left(v_inst, 160)),
      left(trim(coalesce(v_item->>'category', '')), 120),
      left(trim(coalesce(v_item->>'award', '')), 120),
      left(v_number, 100),
      lower(left(v_number, 100)),
      left(trim(coalesce(v_item->>'eventName', '')), 160),
      left(trim(coalesce(v_item->>'organizer', '')), 160),
      NOW()
    )
    ON CONFLICT (barcode_key) DO UPDATE
    SET barcode = EXCLUDED.barcode,
        name = EXCLUDED.name,
        name_lower = EXCLUDED.name_lower,
        ttl = CASE WHEN EXCLUDED.ttl <> '' THEN EXCLUDED.ttl ELSE public.forki_certificates.ttl END,
        institution = EXCLUDED.institution,
        institution_lower = EXCLUDED.institution_lower,
        category = EXCLUDED.category,
        award = EXCLUDED.award,
        certificate_number = EXCLUDED.certificate_number,
        certificate_number_lower = EXCLUDED.certificate_number_lower,
        event_name = EXCLUDED.event_name,
        organizer = EXCLUDED.organizer,
        updated_at = NOW();

    v_imported := v_imported + 1;
  END LOOP;

  v_stats := public.forki_certificates_stats(p_token);

  RETURN jsonb_build_object(
    'imported', v_imported,
    'skipped', v_skipped,
    'totalParticipants', coalesce((v_stats->>'totalParticipants')::integer, 0),
    'printedCount', coalesce((v_stats->>'printedCount')::integer, 0),
    'downloadedCount', coalesce((v_stats->>'downloadedCount')::integer, 0),
    'printQueueCount', coalesce((v_stats->>'printQueueCount')::integer, 0)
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

CREATE OR REPLACE FUNCTION public.forki_certificates_queue_list(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_items JSONB;
BEGIN
  PERFORM public._forki_require_admin(p_token);

  SELECT coalesce(jsonb_agg(item), '[]'::jsonb)
  INTO v_items
  FROM (
    SELECT jsonb_build_object(
      'barcodeKey', c.barcode_key,
      'eventId', 'acara-utama',
      'barcode', c.barcode,
      'name', c.name,
      'institution', c.institution,
      'category', c.category,
      'award', c.award,
      'certificateNumber', c.certificate_number,
      'status', 'waiting',
      'requestedAt', c.print_queued_at,
      'printedAt', c.printed_at,
      'printedByUid', coalesce(c.printed_by_uid, ''),
      'printedByOfficerId', coalesce(c.printed_by_officer_id, ''),
      'printedByName', coalesce(c.printed_by_name, '')
    ) AS item
    FROM public.forki_certificates c
    WHERE c.print_queue_status = 'waiting'
    ORDER BY c.print_queued_at ASC NULLS LAST, c.updated_at ASC
    LIMIT 200
  ) sub;

  RETURN v_items;
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_certificates_mark_printed(
  p_token TEXT,
  p_barcode_key TEXT,
  p_officer_id TEXT DEFAULT 'ADMIN',
  p_officer_name TEXT DEFAULT 'Admin'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_admin public.forki_admins;
  v_key TEXT := public._forki_normalize_key(p_barcode_key);
  v_row public.forki_certificates;
BEGIN
  v_admin := public._forki_require_admin(p_token);

  UPDATE public.forki_certificates
  SET is_printed = TRUE,
      print_count = print_count + 1,
      printed_at = NOW(),
      printed_by_uid = coalesce(v_admin.username, 'admin'),
      printed_by_officer_id = left(coalesce(nullif(trim(p_officer_id), ''), 'ADMIN'), 24),
      printed_by_name = left(coalesce(nullif(trim(p_officer_name), ''), v_admin.display_name, 'Admin'), 80),
      is_in_print_queue = FALSE,
      print_queue_status = CASE WHEN print_queue_status = 'waiting' THEN 'printed' ELSE print_queue_status END,
      updated_at = NOW()
  WHERE barcode_key = v_key
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data sertifikat tidak ditemukan.';
  END IF;

  RETURN public._forki_certificate_to_json(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_certificates_queue_remove(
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
  UPDATE public.forki_certificates
  SET is_in_print_queue = FALSE,
      print_queue_status = 'none',
      updated_at = NOW()
  WHERE barcode_key = public._forki_normalize_key(p_barcode_key);
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_certificates_reset_print(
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
  UPDATE public.forki_certificates
  SET is_printed = FALSE,
      printed_at = NULL,
      printed_by_uid = '',
      printed_by_officer_id = '',
      printed_by_name = '',
      is_in_print_queue = FALSE,
      print_queue_status = 'none',
      updated_at = NOW()
  WHERE barcode_key = public._forki_normalize_key(p_barcode_key);
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. HAK AKSES RPC
-- -----------------------------------------------------------------------------

GRANT EXECUTE ON FUNCTION public.forki_lookup_certificates_by_name(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_lookup_certificate_by_code(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_record_certificate_download(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_request_certificate_print(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_get_certificate_print_ticket(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_get_certificate_settings() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_save_certificate_settings(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_get_template_asset(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_save_template_asset(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_delete_template_asset(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_certificates_stats(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_certificates_list(TEXT, TEXT, INTEGER, INTEGER) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_certificates_search(TEXT, TEXT, INTEGER) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_certificates_upsert(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_certificates_import_batch(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_certificates_delete(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_certificates_queue_list(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_certificates_mark_printed(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_certificates_queue_remove(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_certificates_reset_print(TEXT, TEXT) TO anon, authenticated;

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

-- Segarkan cache skema Supabase agar fungsi RPC langsung terbaca oleh aplikasi
NOTIFY pgrst, 'reload schema';

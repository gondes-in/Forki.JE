-- =============================================================================
-- FORKI JEPARA — Skrip Database Lengkap untuk Supabase (PostgreSQL + RLS + RPC)
-- =============================================================================
-- Cara Pakai:
-- 1. Buka Supabase Dashboard -> SQL Editor -> New query
-- 2. Tempel (Ctrl + V) seluruh isi file schema.sql ini
-- 3. Klik Run (pastikan muncul status: Success)
--
-- Akun Admin Default:
--   Username : admin
--   Password : admin123
-- PENTING: Segera ganti password default setelah login pertama kali
--          lewat Menu -> Pengaturan Sistem -> Akun Admin & Password.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. TABEL UTAMA
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.forki_admins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL UNIQUE CHECK (char_length(username) BETWEEN 3 AND 120),
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
  password_hash TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  is_root BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.forki_admin_sessions (
  token_hash TEXT PRIMARY KEY,
  admin_id UUID NOT NULL REFERENCES public.forki_admins(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.forki_members (
  member_key TEXT PRIMARY KEY CHECK (member_key ~ '^[A-Z0-9_-]{2,64}$'),
  no_urut INTEGER NOT NULL DEFAULT 0 CHECK (no_urut >= 0 AND no_urut <= 999999),
  member_id TEXT NOT NULL UNIQUE CHECK (char_length(member_id) BETWEEN 2 AND 64),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  name_lower TEXT NOT NULL,
  ttl TEXT NOT NULL DEFAULT '' CHECK (char_length(ttl) <= 120),
  address TEXT NOT NULL DEFAULT '' CHECK (char_length(address) <= 220),
  perguruan TEXT NOT NULL DEFAULT '' CHECK (char_length(perguruan) <= 100),
  valid_until TEXT NOT NULL DEFAULT '30 DESEMBER 2028' CHECK (char_length(valid_until) <= 60),
  status TEXT NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif', 'nonaktif')),
  has_photo BOOLEAN NOT NULL DEFAULT FALSE,
  photo_url TEXT NOT NULL DEFAULT '' CHECK (char_length(photo_url) <= 500 AND (photo_url = '' OR photo_url ~ '^https?://[^[:space:]]+$')),
  created_by TEXT NOT NULL DEFAULT 'admin',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Migrasi aman untuk database lama yang belum memiliki kolom photo_url
ALTER TABLE public.forki_members
  ADD COLUMN IF NOT EXISTS photo_url TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_forki_members_name_lower ON public.forki_members(name_lower);
CREATE INDEX IF NOT EXISTS idx_forki_members_no_urut ON public.forki_members(no_urut);
CREATE INDEX IF NOT EXISTS idx_forki_members_perguruan ON public.forki_members(perguruan);

CREATE TABLE IF NOT EXISTS public.forki_member_photos (
  member_key TEXT PRIMARY KEY REFERENCES public.forki_members(member_key) ON DELETE CASCADE,
  photo_data_url TEXT NOT NULL CHECK (char_length(photo_data_url) <= 450000 AND photo_data_url LIKE 'data:image/%'),
  updated_by TEXT NOT NULL DEFAULT 'admin',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.forki_settings (
  key TEXT PRIMARY KEY CHECK (char_length(key) BETWEEN 1 AND 64),
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 2. ROW LEVEL SECURITY (RLS) — Kunci akses langsung dari browser publik
-- -----------------------------------------------------------------------------

ALTER TABLE public.forki_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forki_admin_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forki_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forki_member_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forki_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS deny_direct_forki_admins ON public.forki_admins;
CREATE POLICY deny_direct_forki_admins ON public.forki_admins FOR ALL USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS deny_direct_forki_sessions ON public.forki_admin_sessions;
CREATE POLICY deny_direct_forki_sessions ON public.forki_admin_sessions FOR ALL USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS deny_direct_forki_members ON public.forki_members;
CREATE POLICY deny_direct_forki_members ON public.forki_members FOR ALL USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS deny_direct_forki_photos ON public.forki_member_photos;
CREATE POLICY deny_direct_forki_photos ON public.forki_member_photos FOR ALL USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS deny_direct_forki_settings ON public.forki_settings;
CREATE POLICY deny_direct_forki_settings ON public.forki_settings FOR ALL USING (FALSE) WITH CHECK (FALSE);

-- -----------------------------------------------------------------------------
-- 3. FUNGSI HELPER INTERNAL
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public._forki_require_admin(p_token TEXT)
RETURNS public.forki_admins
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_hash TEXT;
  v_admin public.forki_admins;
BEGIN
  IF p_token IS NULL OR char_length(trim(p_token)) < 16 THEN
    RAISE EXCEPTION 'Sesi Admin tidak valid. Silakan masuk kembali.' USING ERRCODE = '28000';
  END IF;

  DELETE FROM public.forki_admin_sessions WHERE expires_at < NOW();

  v_hash := encode(digest(trim(p_token), 'sha256'), 'hex');
  SELECT a.* INTO v_admin
  FROM public.forki_admin_sessions s
  JOIN public.forki_admins a ON a.id = s.admin_id
  WHERE s.token_hash = v_hash
    AND s.expires_at > NOW()
    AND a.active = TRUE
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sesi Admin telah berakhir. Silakan login ulang.' USING ERRCODE = '28000';
  END IF;

  RETURN v_admin;
END;
$$;

CREATE OR REPLACE FUNCTION public._forki_normalize_key(p_raw TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT regexp_replace(
    regexp_replace(upper(trim(coalesce(p_raw, ''))), '[^A-Z0-9_-]+', '_', 'g'),
    '^_+|_+$',
    '',
    'g'
  );
$$;

-- -----------------------------------------------------------------------------
-- 4. RPC AUTENTIKASI & MANAJEMEN AKUN ADMIN
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.forki_admin_login(p_username TEXT, p_password TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_username TEXT := lower(trim(coalesce(p_username, '')));
  v_admin public.forki_admins;
  v_token TEXT;
  v_token_hash TEXT;
BEGIN
  IF v_username = '' OR coalesce(p_password, '') = '' THEN
    RAISE EXCEPTION 'Username dan password wajib diisi.';
  END IF;

  SELECT * INTO v_admin
  FROM public.forki_admins
  WHERE lower(username) = v_username
  LIMIT 1;

  IF NOT FOUND OR v_admin.active = FALSE OR v_admin.password_hash <> crypt(p_password, v_admin.password_hash) THEN
    RAISE EXCEPTION 'Username atau password Admin salah.';
  END IF;

  v_token := encode(gen_random_bytes(32), 'hex');
  v_token_hash := encode(digest(v_token, 'sha256'), 'hex');

  DELETE FROM public.forki_admin_sessions WHERE expires_at < NOW();

  INSERT INTO public.forki_admin_sessions (token_hash, admin_id, expires_at)
  VALUES (v_token_hash, v_admin.id, NOW() + INTERVAL '7 days');

  RETURN jsonb_build_object(
    'token', v_token,
    'admin', jsonb_build_object(
      'uid', v_admin.id::text,
      'email', v_admin.username,
      'displayName', v_admin.display_name,
      'active', v_admin.active,
      'isRoot', v_admin.is_root
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_admin_logout(p_token TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF p_token IS NOT NULL AND char_length(trim(p_token)) > 0 THEN
    DELETE FROM public.forki_admin_sessions
    WHERE token_hash = encode(digest(trim(p_token), 'sha256'), 'hex');
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_admin_change_password(
  p_token TEXT,
  p_current_password TEXT,
  p_new_password TEXT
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

  IF coalesce(p_current_password, '') = '' THEN
    RAISE EXCEPTION 'Masukkan password saat ini terlebih dahulu.';
  END IF;

  IF char_length(coalesce(p_new_password, '')) < 6 THEN
    RAISE EXCEPTION 'Password baru minimal 6 karakter.';
  END IF;

  IF v_admin.password_hash <> crypt(p_current_password, v_admin.password_hash) THEN
    RAISE EXCEPTION 'Password saat ini salah.';
  END IF;

  UPDATE public.forki_admins
  SET password_hash = crypt(p_new_password, gen_salt('bf')),
      updated_at = NOW()
  WHERE id = v_admin.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_admin_list(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  PERFORM public._forki_require_admin(p_token);
  RETURN COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'uid', a.id::text,
          'email', a.username,
          'displayName', a.display_name,
          'active', a.active,
          'isRoot', a.is_root,
          'createdBy', CASE WHEN a.is_root THEN 'system' ELSE 'admin' END,
          'createdAt', a.created_at,
          'updatedAt', a.updated_at
        )
        ORDER BY a.is_root DESC, a.active DESC, a.username ASC
      )
      FROM public.forki_admins a
    ),
    '[]'::jsonb
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_admin_create(
  p_token TEXT,
  p_username TEXT,
  p_display_name TEXT,
  p_password TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_username TEXT := lower(trim(coalesce(p_username, '')));
  v_name TEXT := left(trim(coalesce(p_display_name, '')), 80);
  v_row public.forki_admins;
BEGIN
  PERFORM public._forki_require_admin(p_token);

  IF char_length(v_username) < 3 THEN
    RAISE EXCEPTION 'Username atau email Admin minimal 3 karakter.';
  END IF;
  IF v_name = '' THEN
    RAISE EXCEPTION 'Nama lengkap Admin wajib diisi.';
  END IF;
  IF char_length(coalesce(p_password, '')) < 6 THEN
    RAISE EXCEPTION 'Password awal minimal 6 karakter.';
  END IF;

  INSERT INTO public.forki_admins (username, display_name, password_hash, active, is_root)
  VALUES (v_username, v_name, crypt(p_password, gen_salt('bf')), TRUE, FALSE)
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'uid', v_row.id::text,
    'email', v_row.username,
    'displayName', v_row.display_name,
    'active', v_row.active,
    'isRoot', v_row.is_root,
    'createdBy', 'admin',
    'createdAt', v_row.created_at,
    'updatedAt', v_row.updated_at
  );
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'Username atau email Admin tersebut sudah terdaftar.';
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_admin_toggle(
  p_token TEXT,
  p_admin_id UUID,
  p_active BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_caller public.forki_admins;
BEGIN
  v_caller := public._forki_require_admin(p_token);
  IF v_caller.id = p_admin_id AND p_active = FALSE THEN
    RAISE EXCEPTION 'Tidak dapat menonaktifkan akun Anda sendiri yang sedang login.';
  END IF;

  UPDATE public.forki_admins
  SET active = COALESCE(p_active, TRUE),
      updated_at = NOW()
  WHERE id = p_admin_id AND is_root = FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_admin_delete(p_token TEXT, p_admin_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_caller public.forki_admins;
BEGIN
  v_caller := public._forki_require_admin(p_token);
  IF v_caller.id = p_admin_id THEN
    RAISE EXCEPTION 'Tidak dapat menghapus akun yang sedang login.';
  END IF;

  DELETE FROM public.forki_admins WHERE id = p_admin_id AND is_root = FALSE;
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. RPC PUBLIK (HANYA 1 DATA BERDASARKAN NO. REGESTRASI + QR PORTAL)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.forki_lookup_member(p_member_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_key TEXT := public._forki_normalize_key(p_member_id);
  v_member public.forki_members;
  v_photo TEXT;
BEGIN
  IF v_key = '' THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_member
  FROM public.forki_members
  WHERE member_key = v_key
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_member.has_photo THEN
    SELECT photo_data_url INTO v_photo
    FROM public.forki_member_photos
    WHERE member_key = v_key
    LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'noUrut', v_member.no_urut,
    'memberKey', v_member.member_key,
    'memberId', v_member.member_id,
    'name', v_member.name,
    'nameLower', v_member.name_lower,
    'ttl', v_member.ttl,
    'address', v_member.address,
    'perguruan', v_member.perguruan,
    'validUntil', v_member.valid_until,
    'status', v_member.status,
    'hasPhoto', v_member.has_photo,
    'photoUrl', v_member.photo_url,
    'createdBy', v_member.created_by,
    'createdAt', v_member.created_at,
    'updatedAt', v_member.updated_at,
    'photoDataUrl', v_photo
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_get_portal_config()
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT COALESCE(
    (SELECT value FROM public.forki_settings WHERE key = 'portal' LIMIT 1),
    jsonb_build_object('portalQrCode', 'FORKI-JEPARA', 'portalQrLabel', 'Kabupaten Jepara')
  );
$$;

CREATE OR REPLACE FUNCTION public.forki_save_portal_config(
  p_token TEXT,
  p_qr_code TEXT,
  p_qr_label TEXT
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
      'portalQrCode', upper(trim(coalesce(p_qr_code, 'FORKI-JEPARA'))),
      'portalQrLabel', left(trim(coalesce(p_qr_label, 'Kabupaten Jepara')), 120)
    ),
    NOW()
  )
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. RPC DATA ANGGOTA (KHUSUS ADMIN)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.forki_members_count(p_token TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  PERFORM public._forki_require_admin(p_token);
  RETURN (SELECT COUNT(*)::INTEGER FROM public.forki_members);
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_members_list(
  p_token TEXT,
  p_limit INTEGER DEFAULT 500,
  p_offset INTEGER DEFAULT 0,
  p_status TEXT DEFAULT 'all',
  p_search TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 500), 1), 2000);
  v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
  v_search TEXT := lower(trim(coalesce(p_search, '')));
BEGIN
  PERFORM public._forki_require_admin(p_token);

  RETURN COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'noUrut', m.no_urut,
          'memberKey', m.member_key,
          'memberId', m.member_id,
          'name', m.name,
          'nameLower', m.name_lower,
          'ttl', m.ttl,
          'address', m.address,
          'perguruan', m.perguruan,
          'validUntil', m.valid_until,
          'status', m.status,
          'hasPhoto', m.has_photo,
          'photoUrl', m.photo_url,
          'createdBy', m.created_by,
          'createdAt', m.created_at,
          'updatedAt', m.updated_at
        )
      )
      FROM (
        SELECT *
        FROM public.forki_members
        WHERE (p_status IS NULL OR p_status = 'all' OR status = p_status)
          AND (
            v_search = ''
            OR name_lower LIKE '%' || v_search || '%'
            OR lower(member_id) LIKE '%' || v_search || '%'
            OR lower(perguruan) LIKE '%' || v_search || '%'
          )
        ORDER BY CASE WHEN no_urut > 0 THEN no_urut ELSE 999999 END ASC, name_lower ASC
        LIMIT v_limit OFFSET v_offset
      ) m
    ),
    '[]'::jsonb
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_member_photo_get(p_token TEXT, p_member_key TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_key TEXT := public._forki_normalize_key(p_member_key);
BEGIN
  PERFORM public._forki_require_admin(p_token);
  RETURN (SELECT photo_data_url FROM public.forki_member_photos WHERE member_key = v_key LIMIT 1);
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_members_upsert(p_token TEXT, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_admin public.forki_admins;
  v_key TEXT;
  v_member_id TEXT;
  v_name TEXT;
  v_photo TEXT;
  v_photo_url TEXT;
  v_remove_photo BOOLEAN;
  v_has_photo BOOLEAN;
  v_prev_has_photo BOOLEAN := FALSE;
  v_prev_photo_url TEXT := '';
  v_row public.forki_members;
BEGIN
  v_admin := public._forki_require_admin(p_token);

  v_member_id := upper(trim(coalesce(p_payload->>'memberId', '')));
  v_key := public._forki_normalize_key(coalesce(p_payload->>'memberKey', v_member_id));
  v_name := upper(trim(coalesce(p_payload->>'name', '')));
  v_photo := p_payload->>'photoDataUrl';
  v_remove_photo := COALESCE((p_payload->>'removePhoto')::BOOLEAN, FALSE);

  SELECT has_photo, photo_url INTO v_prev_has_photo, v_prev_photo_url FROM public.forki_members WHERE member_key = v_key;
  v_prev_has_photo := COALESCE(v_prev_has_photo, FALSE);
  v_prev_photo_url := COALESCE(v_prev_photo_url, '');

  IF p_payload ? 'photoUrl' THEN
    v_photo_url := trim(coalesce(p_payload->>'photoUrl', ''));
    IF v_photo_url <> '' AND (char_length(v_photo_url) > 500 OR v_photo_url !~ '^https?://[^[:space:]]+$') THEN
      v_photo_url := '';
    END IF;
  ELSE
    v_photo_url := v_prev_photo_url;
  END IF;

  IF v_key = '' OR v_name = '' THEN
    RAISE EXCEPTION 'No. Regestrasi dan Nama Atlet wajib diisi.';
  END IF;

  IF v_photo IS NOT NULL AND v_photo LIKE 'data:image/%' THEN
    v_has_photo := TRUE;
  ELSIF v_remove_photo THEN
    v_has_photo := FALSE;
  ELSE
    v_has_photo := v_prev_has_photo;
  END IF;

  INSERT INTO public.forki_members (
    member_key, no_urut, member_id, name, name_lower, ttl, address, perguruan,
    valid_until, status, has_photo, photo_url, created_by, updated_at
  )
  VALUES (
    v_key,
    GREATEST(COALESCE((p_payload->>'noUrut')::INTEGER, 0), 0),
    v_member_id,
    left(v_name, 120),
    lower(left(v_name, 120)),
    left(upper(trim(coalesce(p_payload->>'ttl', ''))), 120),
    left(upper(trim(coalesce(p_payload->>'address', ''))), 220),
    left(upper(trim(coalesce(p_payload->>'perguruan', ''))), 100),
    left(upper(trim(coalesce(NULLIF(p_payload->>'validUntil', ''), '30 DESEMBER 2028'))), 60),
    CASE WHEN (p_payload->>'status') = 'nonaktif' THEN 'nonaktif' ELSE 'aktif' END,
    v_has_photo,
    v_photo_url,
    v_admin.username,
    NOW()
  )
  ON CONFLICT (member_key) DO UPDATE SET
    no_urut = EXCLUDED.no_urut,
    member_id = EXCLUDED.member_id,
    name = EXCLUDED.name,
    name_lower = EXCLUDED.name_lower,
    ttl = EXCLUDED.ttl,
    address = EXCLUDED.address,
    perguruan = EXCLUDED.perguruan,
    valid_until = EXCLUDED.valid_until,
    status = EXCLUDED.status,
    has_photo = v_has_photo,
    photo_url = v_photo_url,
    updated_at = NOW()
  RETURNING * INTO v_row;

  IF v_photo IS NOT NULL AND v_photo LIKE 'data:image/%' THEN
    INSERT INTO public.forki_member_photos (member_key, photo_data_url, updated_by, updated_at)
    VALUES (v_key, v_photo, v_admin.username, NOW())
    ON CONFLICT (member_key) DO UPDATE SET
      photo_data_url = EXCLUDED.photo_data_url,
      updated_by = EXCLUDED.updated_by,
      updated_at = NOW();
  ELSIF v_remove_photo THEN
    DELETE FROM public.forki_member_photos WHERE member_key = v_key;
  END IF;

  RETURN jsonb_build_object(
    'noUrut', v_row.no_urut,
    'memberKey', v_row.member_key,
    'memberId', v_row.member_id,
    'name', v_row.name,
    'nameLower', v_row.name_lower,
    'ttl', v_row.ttl,
    'address', v_row.address,
    'perguruan', v_row.perguruan,
    'validUntil', v_row.valid_until,
    'status', v_row.status,
    'hasPhoto', v_row.has_photo,
    'photoUrl', v_row.photo_url,
    'createdBy', v_row.created_by,
    'createdAt', v_row.created_at,
    'updatedAt', v_row.updated_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_members_import_batch(p_token TEXT, p_items JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_item JSONB;
  v_imported INTEGER := 0;
  v_photos INTEGER := 0;
  v_skipped INTEGER := 0;
BEGIN
  PERFORM public._forki_require_admin(p_token);

  IF jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Format data impor harus berupa array JSON.';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    BEGIN
      PERFORM public.forki_members_upsert(p_token, v_item);
      v_imported := v_imported + 1;
      IF (v_item->>'photoDataUrl') LIKE 'data:image/%'
        OR coalesce(v_item->>'photoUrl', '') ~ '^https?://[^[:space:]]+$' THEN
        v_photos := v_photos + 1;
      END IF;
    EXCEPTION
      WHEN OTHERS THEN
        v_skipped := v_skipped + 1;
    END;
  END LOOP;

  RETURN jsonb_build_object(
    'imported', v_imported,
    'photosImported', v_photos,
    'skipped', v_skipped
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.forki_members_delete(p_token TEXT, p_member_key TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_key TEXT := public._forki_normalize_key(p_member_key);
BEGIN
  PERFORM public._forki_require_admin(p_token);
  DELETE FROM public.forki_member_photos WHERE member_key = v_key;
  DELETE FROM public.forki_members WHERE member_key = v_key;
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. HAK AKSES RPC (Batasi fungsi internal)
-- -----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public._forki_require_admin(TEXT) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.forki_admin_login(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_admin_logout(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_admin_change_password(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_admin_list(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_admin_create(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_admin_toggle(TEXT, UUID, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_admin_delete(TEXT, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_lookup_member(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_get_portal_config() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_save_portal_config(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_members_count(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_members_list(TEXT, INTEGER, INTEGER, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_member_photo_get(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_members_upsert(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_members_import_batch(TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forki_members_delete(TEXT, TEXT) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 8. DATA AWAL (ADMIN DEFAULT + 30 CONTOH ANGGOTA)
-- -----------------------------------------------------------------------------

INSERT INTO public.forki_admins (username, display_name, password_hash, active, is_root)
VALUES ('admin', 'Administrator Utama', crypt('admin123', gen_salt('bf')), TRUE, TRUE)
ON CONFLICT (username) DO NOTHING;

INSERT INTO public.forki_settings (key, value)
VALUES (
  'portal',
  jsonb_build_object('portalQrCode', 'FORKI-JEPARA', 'portalQrLabel', 'Kabupaten Jepara')
)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.forki_members (member_key, no_urut, member_id, name, name_lower, ttl, address, perguruan, valid_until, status, has_photo, photo_url, created_by)
VALUES
  ('A_2026120001', 1, 'A.2026120001', 'ABID DAFFA PRADIPTA', 'abid daffa pradipta', 'JEPARA, 16 MEI 2013', 'SENDANG KALINYAMATAN JEPARA', 'INKAI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120002', 2, 'A.2026120002', 'ABISEKA ASKA BRAMANTYA', 'abiseka aska bramantya', 'JEPARA, 20 JULI 2020', 'JL. MAWAR INDAH NO.23 RT.005/RW.004, MULYOHAJO JEPARA', 'INKAI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120003', 3, 'A.2026120003', 'ABIYYU HAMIZAN KURNIAWAN', 'abiyyu hamizan kurniawan', 'JEPARA, 2 APRIL 2013', 'KALINYAMATAN', 'INKAI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120004', 4, 'A.2026120004', 'ABQARY RASHEESARYA NARENDRA', 'abqary rasheesarya narendra', 'JEPARA, 5 JULI 2015', 'BAWU 3/1 BATEALIT JEPARA', 'INKANAS', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120005', 5, 'A.2026120005', 'ABRISAM NUR FALAH', 'abrisam nur falah', 'TANGERANG SELATAN, 02 AGUSTUS 2015', 'POTROYUDAN JEPARA, RT 002, RW 001 JEPARA', 'LEMKARI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120006', 6, 'A.2026120006', 'ADAM NURIS SALAM', 'adam nuris salam', 'JEPARA, 5 APRIL 2011', 'KELET KELING JEPARA', 'BKC', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120007', 7, 'A.2026120007', 'ADEEVA AFSHEEN MYESHA', 'adeeva afsheen myesha', 'JEPARA, 14 DESEMBER 2015', 'PENGKOL RT 01/02 JEPARA', 'INKANAS', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120008', 8, 'A.2026120008', 'ADIBA KEYSHA ZAHRA YAHYA', 'adiba keysha zahra yahya', 'JEPARA, 23 JANUARI 2016', 'DEMAAN RT 01 RW 03 JEPARA', 'INKAI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120009', 9, 'A.2026120009', 'ADINDA SACHI ASHIBYAN', 'adinda sachi ashibyan', 'JEPARA, 19 DESEMBER 2016', 'MLONGGO, JEPARA', 'INKAI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120010', 10, 'A.2026120010', 'ADISTY ALESHA PRAMONO', 'adisty alesha pramono', 'JEPARA, 18 AGUSTUS 2015', 'SENENAN RT 07 RW 03 TAHUNAN JEPARA', 'INKAI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120011', 11, 'A.2026120011', 'ADZRA AYUDIA INARA', 'adzra ayudia inara', 'JEPARA, 22 OKTOBER 2016', 'KELET KELING JEPARA', 'BKC', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120012', 12, 'A.2026120012', 'AFITA ARSYA KHAIRANI', 'afita arsya khairani', 'JEPARA, 3 SEPTEMBER 2015', 'MANTINGAN', 'INKAI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120013', 13, 'A.2026120013', 'AFRIZAL NUR MAULANA', 'afrizal nur maulana', 'JEPARA, 10 MARET 2012', 'JL SEROJA 1 NO.22 RT 01 RW 06', 'INKAI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120014', 14, 'A.2026120014', 'AHMAD KHALIFI AKBAR', 'ahmad khalifi akbar', 'JEPARA, 12 NOVEMBER 2015', 'KERSO, RT.10 RW.01', 'INKANAS', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120015', 15, 'A.2026120015', 'AHMAD LANANG MAULANA', 'ahmad lanang maulana', 'JEPARA, 30 OKTOBER 2019', 'JERUKWANGI 03/07 BANGSRI JEPARA', 'INKAI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120016', 16, 'A.2026120016', 'AHZA AIDAN AL ISLAMI', 'ahza aidan al islami', 'JEPARA, 9 DESEMBER 2016', 'DESA PEKALONGAN RT.01 RW.02 BATEALIT JEPARA', 'INKANAS', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120017', 17, 'A.2026120017', 'AIRIN RAMADHANI WIJAYANTO PUTRI', 'airin ramadhani wijayanto putri', 'PATI, 22 JUNI 2017', 'DS.GELANG, RT 01 RW 02. KEC.KELING, KAB.JEPARA.JAWA TENGAH', 'SHINDOKA', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120018', 18, 'A.2026120018', 'AISABELLE GIOVANA MARANTI', 'aisabelle giovana maranti', 'JEPARA, 19 JANUARI 2014', 'JLN TAMAN SADEWA NO 314', 'INKANAS', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120019', 19, 'A.2026120019', 'AL CARROL DARBY AGRACIANO ADDAKHIL', 'al carrol darby agraciano addakhil', 'JEPARA, 25 MARET 2010', 'BANGSRI, JEPARA', 'INKAI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120020', 20, 'A.2026120020', 'ALAMGIR ABRISAM YAHYA', 'alamgir abrisam yahya', 'JEPARA, 24 OKTOBER 2015', 'MLONGGO', 'INKANAS', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120021', 21, 'A.2026120021', 'ALEX AURELIA AL FAIRUS', 'alex aurelia al fairus', 'JEPARA, 13 APRIL 2010', 'KEDUNG LEPET RT02/04', 'INKANAS', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120022', 22, 'A.2026120022', 'ALIF KHOIRUDIN', 'alif khoirudin', 'JEPARA, 11 SEPTEMBER 2016', 'BRANTAK SEKARJATI RT 007 RW 001 KEC. WELAHAN KAB.JEPARA', 'INKAI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120023', 23, 'A.2026120023', 'ALISHA AZAILA AZURA', 'alisha azaila azura', 'JEPARA 20 APRIL 2015', 'BANGSRI RT 02 RW 17', 'INKAI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120024', 24, 'A.2026120024', 'ALTHAF ARGANI PUTRA', 'althaf argani putra', '10 NOVEMBER 2016', 'KAUMAN JEPARA RT 0032 RW 002', 'INKAI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120025', 25, 'A.2026120025', 'ALVARO DWI PRASETYA', 'alvaro dwi prasetya', 'JEPARA 5 NOVEMBER 2012', 'BANDENGAN RT 13 RW 04 JEPARA', 'LEMKARI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120026', 26, 'A.2026120026', 'ALYA SAFITRI', 'alya safitri', 'JEPARA, 7 JANUARI 2010', 'DK. MLANGAN RT 02 RW 01 KEC. NALUMSARI KAB. JEPARA', 'INKANAS', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120027', 27, 'A.2026120027', 'AMIRA ZERINA FALISHA', 'amira zerina falisha', 'JEPARA, 25 AGUSTUS 2015', 'KUWASEN RT 02 RW 01 JEPARA', 'INKAI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120028', 28, 'A.2026120028', 'ANDELIN DINA PRAMESWARI', 'andelin dina prameswari', 'JEPARA, 2 AGUSTUS 2017', 'DS CLERING RT 02 / RW 01. KEC. DONOROJO. KAB. JEPARA', 'LEMKARI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120029', 29, 'A.2026120029', 'ANGELINA ROHMA', 'angelina rohma', 'JEPARA, 28 MARET 2014', 'KRASAK BANGSRI RT 004 RW 17', 'INKAI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin'),
  ('A_2026120030', 30, 'A.2026120030', 'ANINDYA DANU PUTRA', 'anindya danu putra', 'JEPARA, 28 JULI 2010', 'BONDO RT 03 RW 03', 'INKAI', '30 DESEMBER 2028', 'aktif', FALSE, '', 'admin')
ON CONFLICT (member_key) DO NOTHING;

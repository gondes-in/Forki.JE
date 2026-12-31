import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import Papa from 'papaparse';
import { auth, db, handleFirestoreError, isSupabaseMode, OperationType } from './firebase';
import { callSupabaseRpc, requireSupabaseAdminToken } from './supabaseClient';
import type { CsvForkiMemberInput, ForkiMember, ForkiMemberInput } from '../types';
import {
  computeSequentialNoUrutUpdates,
  DEFAULT_FORKI_VALID_UNTIL,
  FORKI_EXPORT_HEADERS,
  FORKI_MAX_PHOTO_CHARS,
  normalizeForkiMemberKey,
  normalizeForkiPhotoUrl,
  normalizeNoUrut,
  SAMPLE_FORKI_MEMBERS,
  validateForkiMemberInput,
} from './forkiMemberUtils';
import { chunkItemsByPayloadBudget, FORKI_IMPORT_MAX_PHOTO_CHARS } from './forkiBackupUtils';
import { buildForkiMembersXlsxBytes } from './xlsxExporter';

export const FORKI_MEMBERS_COLLECTION = 'forkiMembers';
export const FORKI_MEMBER_PHOTOS_COLLECTION = 'forkiMemberPhotos';

function toDate(val: unknown): Date | null {
  if (val instanceof Timestamp) return val.toDate();
  if (val instanceof Date) return val;
  if (typeof val === 'string' && val) {
    const parsed = new Date(val);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function mapForkiMemberDoc(id: string, data: Record<string, unknown>): ForkiMember {
  return {
    noUrut: normalizeNoUrut(data.noUrut, 0),
    memberKey: String(data.memberKey || id),
    memberId: String(data.memberId || id),
    name: String(data.name || 'TANPA NAMA').toUpperCase(),
    nameLower: String(data.nameLower || '').toLowerCase(),
    ttl: String(data.ttl || ''),
    address: String(data.address || ''),
    perguruan: String(data.perguruan || ''),
    validUntil: String(data.validUntil || DEFAULT_FORKI_VALID_UNTIL),
    status: data.status === 'nonaktif' ? 'nonaktif' : 'aktif',
    hasPhoto: Boolean(data.hasPhoto),
    photoUrl: normalizeForkiPhotoUrl(data.photoUrl),
    createdBy: String(data.createdBy || ''),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
    ...(typeof data.photoDataUrl === 'string' ? { photoDataUrl: data.photoDataUrl } : {}),
  };
}

function sortByNoUrut(items: ForkiMember[]): ForkiMember[] {
  return [...items].sort((a, b) => {
    const aNo = a.noUrut > 0 ? a.noUrut : Number.MAX_SAFE_INTEGER;
    const bNo = b.noUrut > 0 ? b.noUrut : Number.MAX_SAFE_INTEGER;
    if (aNo !== bNo) return aNo - bNo;
    return a.nameLower.localeCompare(b.nameLower);
  });
}

/**
 * Public single-document lookup by exact No. Regestrasi / Kode ID (e.g. "A.2026120001").
 * Also loads the separated compressed photo document if `hasPhoto` is true.
 */
export async function lookupForkiMemberById(rawId: string): Promise<ForkiMember | null> {
  const memberKey = normalizeForkiMemberKey(rawId);
  if (!memberKey) return null;

  if (isSupabaseMode()) {
    const row = await callSupabaseRpc<Record<string, unknown> | null>('forki_lookup_member', {
      p_member_id: rawId.trim(),
    });
    if (!row) return null;
    return mapForkiMemberDoc(String(row.memberKey || memberKey), row);
  }

  const path = `${FORKI_MEMBERS_COLLECTION}/${memberKey}`;
  try {
    const snap = await getDoc(doc(db, FORKI_MEMBERS_COLLECTION, memberKey));
    if (!snap.exists()) return null;
    const member = mapForkiMemberDoc(snap.id, snap.data() as Record<string, unknown>);
    if (member.hasPhoto) {
      member.photoDataUrl = await loadForkiMemberPhoto(memberKey).catch(() => null);
    } else {
      member.photoDataUrl = null;
    }
    return member;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function loadForkiMemberPhoto(memberKey: string): Promise<string | null> {
  const key = normalizeForkiMemberKey(memberKey);
  if (!key) return null;

  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    const photo = await callSupabaseRpc<string | null>('forki_member_photo_get', {
      p_token: token,
      p_member_key: key,
    });
    return typeof photo === 'string' && photo ? photo : null;
  }

  const path = `${FORKI_MEMBER_PHOTOS_COLLECTION}/${key}`;
  try {
    const snap = await getDoc(doc(db, FORKI_MEMBER_PHOTOS_COLLECTION, key));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return typeof data.photoDataUrl === 'string' && data.photoDataUrl ? data.photoDataUrl : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function fetchForkiMembersCount(): Promise<number> {
  if (isSupabaseMode()) {
    try {
      const token = requireSupabaseAdminToken();
      return (await callSupabaseRpc<number>('forki_members_count', { p_token: token })) ?? 0;
    } catch {
      return 0;
    }
  }
  try {
    const snap = await getCountFromServer(collection(db, FORKI_MEMBERS_COLLECTION));
    return snap.data().count;
  } catch {
    return 0;
  }
}

export async function fetchForkiMembersPage(options: {
  pageSize?: number;
  cursor?: QueryDocumentSnapshot | null;
  statusFilter?: 'all' | 'aktif' | 'nonaktif';
}): Promise<{
  items: ForkiMember[];
  lastDoc: QueryDocumentSnapshot | null;
  hasMore: boolean;
}> {
  const pageSize = Math.min(Math.max(options.pageSize ?? 50, 1), 100);

  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    const rows = await callSupabaseRpc<Array<Record<string, unknown>>>('forki_members_list', {
      p_token: token,
      p_limit: pageSize,
      p_offset: 0,
      p_status: options.statusFilter || 'all',
      p_search: '',
    });
    return {
      items: (rows || []).map((r) => mapForkiMemberDoc(String(r.memberKey || ''), r)),
      lastDoc: null,
      hasMore: false,
    };
  }

  const path = FORKI_MEMBERS_COLLECTION;
  try {
    const constraints: QueryConstraint[] = [];
    if (options.statusFilter === 'aktif' || options.statusFilter === 'nonaktif') {
      constraints.push(where('status', '==', options.statusFilter));
    }
    constraints.push(orderBy('nameLower', 'asc'), orderBy(documentId(), 'asc'));
    if (options.cursor) {
      constraints.push(startAfter(options.cursor));
    }
    constraints.push(limit(pageSize + 1));

    const snap: QuerySnapshot = await getDocs(query(collection(db, path), ...constraints));
    const hasMore = snap.docs.length > pageSize;
    const slice = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    const mapped = slice.map((d) => mapForkiMemberDoc(d.id, d.data() as Record<string, unknown>));
    return {
      items: sortByNoUrut(mapped),
      lastDoc: slice.length ? slice[slice.length - 1] : null,
      hasMore,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function searchForkiMembersByName(prefix: string): Promise<ForkiMember[]> {
  const cleaned = prefix.trim().toLowerCase();
  if (!cleaned) return [];

  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    const rows = await callSupabaseRpc<Array<Record<string, unknown>>>('forki_members_list', {
      p_token: token,
      p_limit: 50,
      p_offset: 0,
      p_status: 'all',
      p_search: cleaned,
    });
    return sortByNoUrut((rows || []).map((r) => mapForkiMemberDoc(String(r.memberKey || ''), r)));
  }

  const path = FORKI_MEMBERS_COLLECTION;
  try {
    const snap = await getDocs(
      query(
        collection(db, path),
        where('nameLower', '>=', cleaned),
        where('nameLower', '<=', `${cleaned}\uf8ff`),
        orderBy('nameLower', 'asc'),
        limit(30)
      )
    );
    return sortByNoUrut(
      snap.docs.map((d) => mapForkiMemberDoc(d.id, d.data() as Record<string, unknown>))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function upsertForkiMember(input: ForkiMemberInput): Promise<ForkiMember> {
  const validated = validateForkiMemberInput(input);
  if (!validated.ok || !validated.data) {
    throw new Error(validated.error || 'Data atlet tidak valid.');
  }
  const fields = validated.data;

  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    const saved = await callSupabaseRpc<Record<string, unknown>>('forki_members_upsert', {
      p_token: token,
      p_payload: {
        noUrut: fields.noUrut,
        memberKey: fields.memberKey,
        memberId: fields.memberId,
        name: fields.name,
        ttl: fields.ttl,
        address: fields.address,
        perguruan: fields.perguruan,
        validUntil: fields.validUntil,
        status: fields.status,
        photoUrl: fields.photoUrl,
        photoDataUrl: input.photoDataUrl || null,
        removePhoto: Boolean(input.removePhoto),
      },
    });
    return {
      ...mapForkiMemberDoc(fields.memberKey, saved),
      photoDataUrl: input.photoDataUrl ? input.photoDataUrl : input.removePhoto ? null : undefined,
    };
  }

  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Silakan masuk sebagai Admin terlebih dahulu.');
  }

  const memberRef = doc(db, FORKI_MEMBERS_COLLECTION, fields.memberKey);
  const photoRef = doc(db, FORKI_MEMBER_PHOTOS_COLLECTION, fields.memberKey);
  const path = `${FORKI_MEMBERS_COLLECTION}/${fields.memberKey}`;

  try {
    const existingSnap = await getDoc(memberRef);
    const hasNewPhoto = Boolean(input.photoDataUrl && input.photoDataUrl.length > 0);
    const removePhoto = Boolean(input.removePhoto);
    const prevHasPhoto = existingSnap.exists() ? Boolean(existingSnap.data().hasPhoto) : false;
    const nextHasPhoto = hasNewPhoto ? true : removePhoto ? false : prevHasPhoto;

    if (existingSnap.exists()) {
      await updateDoc(memberRef, {
        noUrut: fields.noUrut,
        memberId: fields.memberId,
        name: fields.name,
        nameLower: fields.nameLower,
        ttl: fields.ttl,
        address: fields.address,
        perguruan: fields.perguruan,
        validUntil: fields.validUntil,
        status: fields.status,
        hasPhoto: nextHasPhoto,
        photoUrl: fields.photoUrl,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(memberRef, {
        noUrut: fields.noUrut,
        memberKey: fields.memberKey,
        memberId: fields.memberId,
        name: fields.name,
        nameLower: fields.nameLower,
        ttl: fields.ttl,
        address: fields.address,
        perguruan: fields.perguruan,
        validUntil: fields.validUntil,
        status: fields.status,
        hasPhoto: hasNewPhoto,
        photoUrl: fields.photoUrl,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (hasNewPhoto && input.photoDataUrl) {
      await setDoc(photoRef, {
        memberKey: fields.memberKey,
        photoDataUrl: input.photoDataUrl,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    } else if (removePhoto) {
      await deleteDoc(photoRef).catch(() => undefined);
    }

    return {
      ...fields,
      hasPhoto: nextHasPhoto,
      createdBy: existingSnap.exists() ? String(existingSnap.data().createdBy || uid) : uid,
      createdAt: existingSnap.exists() ? toDate(existingSnap.data().createdAt) : new Date(),
      updatedAt: new Date(),
      photoDataUrl: hasNewPhoto ? input.photoDataUrl || null : removePhoto ? null : undefined,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteForkiMember(memberKey: string): Promise<void> {
  const key = normalizeForkiMemberKey(memberKey);
  if (!key) return;

  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    await callSupabaseRpc('forki_members_delete', {
      p_token: token,
      p_member_key: key,
    });
    return;
  }

  const path = `${FORKI_MEMBERS_COLLECTION}/${key}`;
  try {
    await deleteDoc(doc(db, FORKI_MEMBER_PHOTOS_COLLECTION, key)).catch(() => undefined);
    await deleteDoc(doc(db, FORKI_MEMBERS_COLLECTION, key));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteForkiMembersBatch(
  memberKeys: string[],
  onProgress?: (done: number, total: number) => void
): Promise<{ deleted: number; failed: number }> {
  const uniqueKeys = [
    ...new Set(memberKeys.map((k) => normalizeForkiMemberKey(k)).filter(Boolean)),
  ];
  if (uniqueKeys.length === 0) return { deleted: 0, failed: 0 };

  let deleted = 0;
  let failed = 0;
  let processed = 0;

  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    const concurrency = 8;
    for (let i = 0; i < uniqueKeys.length; i += concurrency) {
      const slice = uniqueKeys.slice(i, i + concurrency);
      const results = await Promise.allSettled(
        slice.map((key) =>
          callSupabaseRpc('forki_members_delete', {
            p_token: token,
            p_member_key: key,
          })
        )
      );
      for (const r of results) {
        if (r.status === 'fulfilled') deleted += 1;
        else failed += 1;
        processed += 1;
      }
      onProgress?.(processed, uniqueKeys.length);
    }
    return { deleted, failed };
  }

  const concurrency = 8;
  for (let i = 0; i < uniqueKeys.length; i += concurrency) {
    const slice = uniqueKeys.slice(i, i + concurrency);
    const results = await Promise.allSettled(
      slice.map(async (key) => {
        await deleteDoc(doc(db, FORKI_MEMBER_PHOTOS_COLLECTION, key)).catch(() => undefined);
        await deleteDoc(doc(db, FORKI_MEMBERS_COLLECTION, key));
      })
    );
    for (const r of results) {
      if (r.status === 'fulfilled') deleted += 1;
      else failed += 1;
      processed += 1;
    }
    onProgress?.(processed, uniqueKeys.length);
  }

  return { deleted, failed };
}

export async function renameForkiPerguruanBatch(
  members: ForkiMember[],
  newPerguruanName: string,
  onProgress?: (done: number, total: number) => void
): Promise<{ updated: number; failed: number }> {
  const cleanPerguruan = newPerguruanName.trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 120);
  if (!cleanPerguruan) {
    throw new Error('Nama perguruan baru wajib diisi.');
  }
  const uniqueMap = new Map<string, ForkiMember>();
  for (const m of members) {
    const key = normalizeForkiMemberKey(m.memberKey || m.memberId);
    if (key && !uniqueMap.has(key)) uniqueMap.set(key, { ...m, memberKey: key });
  }
  const targets = [...uniqueMap.values()];
  if (targets.length === 0) return { updated: 0, failed: 0 };

  let updated = 0;
  let failed = 0;
  let processed = 0;

  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    const concurrency = 8;
    for (let i = 0; i < targets.length; i += concurrency) {
      const slice = targets.slice(i, i + concurrency);
      const results = await Promise.allSettled(
        slice.map((m) =>
          callSupabaseRpc('forki_members_upsert', {
            p_token: token,
            p_payload: {
              noUrut: m.noUrut || 0,
              memberKey: m.memberKey,
              memberId: m.memberId,
              name: m.name,
              ttl: m.ttl || '',
              address: m.address || '',
              perguruan: cleanPerguruan,
              validUntil: m.validUntil || DEFAULT_FORKI_VALID_UNTIL,
              status: m.status || 'aktif',
              photoUrl: m.photoUrl || '',
              photoDataUrl: null,
              removePhoto: false,
            },
          })
        )
      );
      for (const r of results) {
        if (r.status === 'fulfilled') updated += 1;
        else failed += 1;
        processed += 1;
      }
      onProgress?.(processed, targets.length);
    }
    return { updated, failed };
  }

  const chunkSize = 350;
  for (let i = 0; i < targets.length; i += chunkSize) {
    const slice = targets.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const m of slice) {
      batch.update(doc(db, FORKI_MEMBERS_COLLECTION, m.memberKey), {
        perguruan: cleanPerguruan,
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      updated += slice.length;
    } catch {
      for (const m of slice) {
        try {
          await updateDoc(doc(db, FORKI_MEMBERS_COLLECTION, m.memberKey), {
            perguruan: cleanPerguruan,
            updatedAt: serverTimestamp(),
          });
          updated += 1;
        } catch {
          failed += 1;
        }
      }
    }
    processed += slice.length;
    onProgress?.(Math.min(processed, targets.length), targets.length);
  }

  return { updated, failed };
}

export async function extendForkiMembersValidityBatch(
  members: ForkiMember[],
  newValidUntil: string,
  options?: { reactivateStatus?: boolean },
  onProgress?: (done: number, total: number) => void
): Promise<{ updated: number; failed: number }> {
  const cleanValidUntil = newValidUntil.trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 80);
  if (!cleanValidUntil) {
    throw new Error('Tanggal masa berlaku baru wajib diisi.');
  }
  const reactivate = options?.reactivateStatus !== false;
  const uniqueMap = new Map<string, ForkiMember>();
  for (const m of members) {
    const key = normalizeForkiMemberKey(m.memberKey || m.memberId);
    if (key && !uniqueMap.has(key)) uniqueMap.set(key, { ...m, memberKey: key });
  }
  const targets = [...uniqueMap.values()];
  if (targets.length === 0) return { updated: 0, failed: 0 };

  let updated = 0;
  let failed = 0;
  let processed = 0;

  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    const concurrency = 8;
    for (let i = 0; i < targets.length; i += concurrency) {
      const slice = targets.slice(i, i + concurrency);
      const results = await Promise.allSettled(
        slice.map((m) =>
          callSupabaseRpc('forki_members_upsert', {
            p_token: token,
            p_payload: {
              noUrut: m.noUrut || 0,
              memberKey: m.memberKey,
              memberId: m.memberId,
              name: m.name,
              ttl: m.ttl || '',
              address: m.address || '',
              perguruan: m.perguruan || '',
              validUntil: cleanValidUntil,
              status: reactivate ? 'aktif' : m.status || 'aktif',
              photoUrl: m.photoUrl || '',
              photoDataUrl: null,
              removePhoto: false,
            },
          })
        )
      );
      for (const r of results) {
        if (r.status === 'fulfilled') updated += 1;
        else failed += 1;
        processed += 1;
      }
      onProgress?.(processed, targets.length);
    }
    return { updated, failed };
  }

  const chunkSize = 350;
  for (let i = 0; i < targets.length; i += chunkSize) {
    const slice = targets.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const m of slice) {
      batch.update(doc(db, FORKI_MEMBERS_COLLECTION, m.memberKey), {
        validUntil: cleanValidUntil,
        ...(reactivate ? { status: 'aktif' } : {}),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      updated += slice.length;
    } catch {
      for (const m of slice) {
        try {
          await updateDoc(doc(db, FORKI_MEMBERS_COLLECTION, m.memberKey), {
            validUntil: cleanValidUntil,
            ...(reactivate ? { status: 'aktif' } : {}),
            updatedAt: serverTimestamp(),
          });
          updated += 1;
        } catch {
          failed += 1;
        }
      }
    }
    processed += slice.length;
    onProgress?.(Math.min(processed, targets.length), targets.length);
  }

  return { updated, failed };
}

export async function importForkiMembersBatch(
  rows: CsvForkiMemberInput[],
  onProgress?: (done: number, total: number) => void
): Promise<{ imported: number; skipped: number }> {
  let imported = 0;
  let skipped = 0;
  const validRows: Array<NonNullable<ReturnType<typeof validateForkiMemberInput>['data']>> = [];

  for (let idx = 0; idx < rows.length; idx += 1) {
    const row = rows[idx];
    const res = validateForkiMemberInput({
      ...row,
      noUrut: row.noUrut && row.noUrut > 0 ? row.noUrut : idx + 1,
    });
    if (res.ok && res.data) {
      validRows.push(res.data);
    } else {
      skipped += 1;
    }
  }

  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    const chunks = chunkItemsByPayloadBudget(validRows, { maxItems: 50, maxChars: 240_000 });
    let processed = 0;
    const sendBatch = async (batchItems: typeof validRows): Promise<void> => {
      try {
        const res = await callSupabaseRpc<{ imported: number; skipped: number }>(
          'forki_members_import_batch',
          { p_token: token, p_items: batchItems }
        );
        imported += res?.imported ?? 0;
        skipped += res?.skipped ?? 0;
        processed += batchItems.length;
        onProgress?.(Math.min(processed, validRows.length), validRows.length);
      } catch (err) {
        if (batchItems.length <= 1) {
          skipped += 1;
          processed += 1;
          onProgress?.(Math.min(processed, validRows.length), validRows.length);
          return;
        }
        const mid = Math.ceil(batchItems.length / 2);
        await sendBatch(batchItems.slice(0, mid));
        await sendBatch(batchItems.slice(mid));
      }
    };
    for (const chunk of chunks) {
      await sendBatch(chunk);
    }
    return { imported, skipped };
  }

  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Silakan masuk sebagai Admin terlebih dahulu.');
  }

  const chunkSize = 120;
  for (let i = 0; i < validRows.length; i += chunkSize) {
    const chunk = validRows.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const item of chunk) {
      const ref = doc(db, FORKI_MEMBERS_COLLECTION, item.memberKey);
      batch.set(ref, {
        noUrut: item.noUrut,
        memberKey: item.memberKey,
        memberId: item.memberId,
        name: item.name,
        nameLower: item.nameLower,
        ttl: item.ttl,
        address: item.address,
        perguruan: item.perguruan,
        validUntil: item.validUntil,
        status: item.status,
        hasPhoto: false,
        photoUrl: item.photoUrl,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      imported += chunk.length;
      onProgress?.(Math.min(i + chunk.length, validRows.length), validRows.length);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, FORKI_MEMBERS_COLLECTION);
    }
  }

  return { imported, skipped };
}

export async function seedSampleForkiMembers(): Promise<{ imported: number; skipped: number }> {
  return importForkiMembersBatch(SAMPLE_FORKI_MEMBERS);
}

/**
 * Safely renumber existing Forki.JE records sequentially (1, 2, 3, ...) in their current
 * `noUrut` order without overwriting photos or any other field.
 * Only rows whose `noUrut` actually changes are written.
 */
export async function renumberForkiMembersSequential(
  members: ForkiMember[],
  onProgress?: (done: number, total: number) => void
): Promise<{ updated: number; total: number }> {
  const sorted = sortByNoUrut(members);
  const updates = computeSequentialNoUrutUpdates(sorted);
  if (updates.length === 0) {
    return { updated: 0, total: sorted.length };
  }

  const updateMap = new Map(updates.map((u) => [u.memberKey, u.nextNoUrut]));

  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    const payloadItems = sorted
      .filter((m) => updateMap.has(m.memberKey))
      .map((m) => ({
        memberKey: m.memberKey,
        memberId: m.memberId,
        name: m.name,
        nameLower: m.nameLower || m.name.toLowerCase(),
        ttl: m.ttl,
        address: m.address,
        perguruan: m.perguruan,
        validUntil: m.validUntil || DEFAULT_FORKI_VALID_UNTIL,
        status: m.status,
        photoUrl: m.photoUrl || '',
        noUrut: updateMap.get(m.memberKey)!,
      }));

    const chunkSize = 100;
    let updated = 0;
    for (let i = 0; i < payloadItems.length; i += chunkSize) {
      const chunk = payloadItems.slice(i, i + chunkSize);
      const res = await callSupabaseRpc<{ imported: number; skipped: number }>(
        'forki_members_import_batch',
        { p_token: token, p_items: chunk }
      );
      updated += res?.imported ?? 0;
      onProgress?.(Math.min(i + chunk.length, payloadItems.length), payloadItems.length);
    }
    return { updated, total: sorted.length };
  }

  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Silakan masuk sebagai Admin terlebih dahulu.');
  }

  const chunkSize = 200;
  let updated = 0;
  for (let i = 0; i < updates.length; i += chunkSize) {
    const chunk = updates.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const item of chunk) {
      const ref = doc(db, FORKI_MEMBERS_COLLECTION, item.memberKey);
      batch.update(ref, {
        noUrut: item.nextNoUrut,
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      updated += chunk.length;
      onProgress?.(Math.min(i + chunk.length, updates.length), updates.length);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, FORKI_MEMBERS_COLLECTION);
    }
  }

  return { updated, total: sorted.length };
}

/**
 * Generate a downloadable blank CSV template using the 7-column structure (optional Link Foto).
 */
export function buildForkiTemplateCsv(): string {
  return Papa.unparse({
    fields: [...FORKI_EXPORT_HEADERS],
    data: [
      [
        1,
        'RAFAEL AGHAYEV',
        'JEPARA, 3 NOVEMBER 2000',
        'BANGSRI, RT 002 RW 017',
        'INKAI',
        'A.2026120001',
        '',
      ],
    ],
  });
}

/**
 * Generate a neatly styled Excel (.xlsx) import template with 7 columns and optional Link Foto.
 */
export function buildForkiTemplateXlsx(): Uint8Array {
  const exampleMember: ForkiMember = {
    noUrut: 1,
    memberKey: 'A_2026120001',
    memberId: 'A.2026120001',
    name: 'RAFAEL AGHAYEV',
    nameLower: 'rafael aghayev',
    ttl: 'JEPARA, 3 NOVEMBER 2000',
    address: 'BANGSRI, RT 002 RW 017',
    perguruan: 'INKAI',
    validUntil: DEFAULT_FORKI_VALID_UNTIL,
    status: 'aktif',
    hasPhoto: false,
    photoUrl: '',
    createdBy: 'template',
    createdAt: null,
    updatedAt: null,
  };
  return buildForkiMembersXlsxBytes([exampleMember], {
    title: 'TEMPLATE IMPOR DATA ANGGOTA FORKI.JE',
    sheetName: 'Template Anggota',
    isTemplate: true,
  });
}

/**
 * Fetch up to `maxDocs` Forki.JE athlete records sorted by No. Urut
 * for accurate Per Perguruan and Per Kecamatan breakdowns.
 */
export async function fetchAllForkiMembers(maxDocs = 10000): Promise<ForkiMember[]> {
  if (isSupabaseMode()) {
    const token = requireSupabaseAdminToken();
    const PAGE_CHUNK = 500;
    const allRows: Array<Record<string, unknown>> = [];
    let offset = 0;

    while (allRows.length < maxDocs) {
      const limitChunk = Math.min(PAGE_CHUNK, maxDocs - allRows.length);
      const rows = await callSupabaseRpc<Array<Record<string, unknown>>>('forki_members_list', {
        p_token: token,
        p_limit: limitChunk,
        p_offset: offset,
        p_status: 'all',
        p_search: '',
      });
      const batch = rows || [];
      allRows.push(...batch);
      if (batch.length === 0) break;
      if (batch.length < limitChunk && batch.length % 100 !== 0) break;
      offset += batch.length;
    }

    return sortByNoUrut(allRows.map((r) => mapForkiMemberDoc(String(r.memberKey || ''), r)));
  }

  const path = FORKI_MEMBERS_COLLECTION;
  const members: ForkiMember[] = [];
  let cursor: QueryDocumentSnapshot | null = null;
  let hasMore = true;

  try {
    while (hasMore && members.length < maxDocs) {
      const batchLimit = Math.min(500, maxDocs - members.length);
      const constraints: QueryConstraint[] = [
        orderBy('nameLower', 'asc'),
        orderBy(documentId(), 'asc'),
      ];
      if (cursor) {
        constraints.push(startAfter(cursor));
      }
      constraints.push(limit(batchLimit));
      const snap: QuerySnapshot = await getDocs(query(collection(db, path), ...constraints));
      for (const d of snap.docs) {
        members.push(mapForkiMemberDoc(d.id, d.data() as Record<string, unknown>));
      }
      hasMore = snap.docs.length === batchLimit;
      cursor = snap.docs.length ? snap.docs[snap.docs.length - 1] : null;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }

  return sortByNoUrut(members);
}

/**
 * Export all (or filtered) Forki.JE athlete records as a neatly styled Excel (.xlsx) workbook.
 */
export async function exportForkiMembersXlsx(
  subset?: ForkiMember[],
  options?: { subtitle?: string }
): Promise<Uint8Array> {
  const members = subset ? sortByNoUrut(subset) : await fetchAllForkiMembers(2000);
  return buildForkiMembersXlsxBytes(members, { subtitle: options?.subtitle });
}

/**
 * Export all (or filtered) Forki.JE athlete records with the 7-column structure (including optional Link Foto) sorted by No. Urut.
 */
export async function exportForkiMembersCsv(subset?: ForkiMember[]): Promise<string> {
  const members = subset ? sortByNoUrut(subset) : await fetchAllForkiMembers(2000);
  return Papa.unparse({
    fields: [...FORKI_EXPORT_HEADERS],
    data: members.map((m, idx) => [
      m.noUrut > 0 ? m.noUrut : idx + 1,
      m.name.toUpperCase(),
      m.ttl,
      m.address,
      m.perguruan,
      m.memberId,
      m.photoUrl || '',
    ]),
  });
}

/**
 * Load all Forki.JE member documents (and optionally compressed photos for members with hasPhoto=true)
 * so the database can be exported as a portable JSON backup file.
 */
export async function exportForkiDatabaseMembers(options?: {
  includePhotos?: boolean;
  onProgress?: (done: number, total: number) => void;
}): Promise<ForkiMember[]> {
  const members = await fetchAllForkiMembers(2000);
  if (!options?.includePhotos) {
    options?.onProgress?.(members.length, members.length);
    return members;
  }

  const withPhotos = members.filter((m) => m.hasPhoto);
  let done = 0;
  const chunkSize = 5;
  for (let i = 0; i < withPhotos.length; i += chunkSize) {
    const chunk = withPhotos.slice(i, i + chunkSize);
    await Promise.all(
      chunk.map(async (m) => {
        m.photoDataUrl = await loadForkiMemberPhoto(m.memberKey).catch(() => null);
        done += 1;
        options.onProgress?.(done, withPhotos.length);
      })
    );
  }
  return members;
}

/**
 * Import validated member backup records (and optional photos) directly into the active backend.
 */
export async function importForkiBackupMembers(
  items: ForkiMemberInput[],
  onProgress?: (done: number, total: number) => void
): Promise<{
  imported: number;
  photosImported: number;
  skipped: number;
  photosSkipped: number;
  failed: number;
  firstError?: string;
}> {
  const supabaseActive = isSupabaseMode();
  const maxPhotoChars = supabaseActive ? FORKI_IMPORT_MAX_PHOTO_CHARS : FORKI_MAX_PHOTO_CHARS;
  const validItems: Array<{
    validated: NonNullable<ReturnType<typeof validateForkiMemberInput>['data']>;
    photoDataUrl: string | null;
  }> = [];
  let skipped = 0;
  let photosSkipped = 0;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const res = validateForkiMemberInput({
      ...item,
      noUrut: item.noUrut && item.noUrut > 0 ? item.noUrut : i + 1,
      photoDataUrl: null, // check photo separately so oversized photo never drops the member row
    });
    if (!res.ok || !res.data) {
      skipped += 1;
      continue;
    }
    let safePhoto: string | null = null;
    if (typeof item.photoDataUrl === 'string' && item.photoDataUrl.startsWith('data:image/')) {
      if (item.photoDataUrl.length <= maxPhotoChars) {
        safePhoto = item.photoDataUrl;
      } else {
        photosSkipped += 1;
      }
    }
    validItems.push({ validated: res.data, photoDataUrl: safePhoto });
  }

  if (supabaseActive) {
    const token = requireSupabaseAdminToken();
    let imported = 0;
    let photosImported = 0;
    let failed = 0;
    let processed = 0;
    let firstError: string | undefined;

    const payloadRows = validItems.map((e) => ({
      ...e.validated,
      photoDataUrl: e.photoDataUrl,
    }));

    // Keep each HTTP RPC payload <= ~280 KB (single large-photo member goes alone)
    const chunks = chunkItemsByPayloadBudget(payloadRows, { maxItems: 25, maxChars: 280_000 });

    const sendSupabaseChunk = async (chunk: typeof payloadRows): Promise<void> => {
      try {
        const res = await callSupabaseRpc<{
          imported: number;
          photosImported: number;
          skipped: number;
        }>('forki_members_import_batch', {
          p_token: token,
          p_items: chunk,
        });
        imported += res?.imported ?? 0;
        photosImported += res?.photosImported ?? 0;
        skipped += res?.skipped ?? 0;
        processed += chunk.length;
        onProgress?.(Math.min(processed, payloadRows.length), payloadRows.length);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal mengirim batch ke Supabase.';
        const lower = msg.toLowerCase();
        // If session itself is invalid, stop immediately so user can log back in.
        if (lower.includes('sesi admin') || lower.includes('api key') || lower.includes('tidak valid')) {
          throw err;
        }
        if (chunk.length > 1) {
          const mid = Math.ceil(chunk.length / 2);
          await sendSupabaseChunk(chunk.slice(0, mid));
          await sendSupabaseChunk(chunk.slice(mid));
          return;
        }
        // Single-item failure: if it had a photo, retry without photo so the member row still enters.
        const single = chunk[0];
        if (single.photoDataUrl) {
          try {
            const retryRes = await callSupabaseRpc<{
              imported: number;
              photosImported: number;
              skipped: number;
            }>('forki_members_import_batch', {
              p_token: token,
              p_items: [{ ...single, photoDataUrl: null }],
            });
            imported += retryRes?.imported ?? 0;
            photosImported += retryRes?.photosImported ?? 0;
            skipped += retryRes?.skipped ?? 0;
            photosSkipped += 1;
            processed += 1;
            if (!firstError) firstError = `Sebagian foto gagal masuk: ${msg}`;
            onProgress?.(Math.min(processed, payloadRows.length), payloadRows.length);
            return;
          } catch (retryErr) {
            if (!firstError) {
              firstError = retryErr instanceof Error ? retryErr.message : msg;
            }
          }
        } else if (!firstError) {
          firstError = msg;
        }
        failed += 1;
        processed += 1;
        onProgress?.(Math.min(processed, payloadRows.length), payloadRows.length);
      }
    };

    for (const chunk of chunks) {
      await sendSupabaseChunk(chunk);
    }
    return { imported, photosImported, skipped, photosSkipped, failed, firstError };
  }

  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Silakan masuk sebagai Admin terlebih dahulu.');
  }

  let imported = 0;
  let photosImported = 0;
  const totalWork = validItems.length;
  const chunkSize = 100;

  for (let i = 0; i < validItems.length; i += chunkSize) {
    const chunk = validItems.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const entry of chunk) {
      const m = entry.validated;
      const memberRef = doc(db, FORKI_MEMBERS_COLLECTION, m.memberKey);
      batch.set(memberRef, {
        noUrut: m.noUrut,
        memberKey: m.memberKey,
        memberId: m.memberId,
        name: m.name,
        nameLower: m.nameLower,
        ttl: m.ttl,
        address: m.address,
        perguruan: m.perguruan,
        validUntil: m.validUntil,
        status: m.status,
        hasPhoto: Boolean(entry.photoDataUrl),
        photoUrl: m.photoUrl,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      imported += chunk.length;
      onProgress?.(imported, totalWork);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, FORKI_MEMBERS_COLLECTION);
    }

    const photosInChunk = chunk.filter((entry) => Boolean(entry.photoDataUrl));
    const linkOnlyPhotos = chunk.filter(
      (entry) => !entry.photoDataUrl && Boolean(entry.validated.photoUrl)
    );
    photosImported += linkOnlyPhotos.length;
    const photoBatchSize = 5;
    for (let j = 0; j < photosInChunk.length; j += photoBatchSize) {
      const pChunk = photosInChunk.slice(j, j + photoBatchSize);
      await Promise.all(
        pChunk.map(async (entry) => {
          if (!entry.photoDataUrl) return;
          const photoRef = doc(db, FORKI_MEMBER_PHOTOS_COLLECTION, entry.validated.memberKey);
          try {
            await setDoc(photoRef, {
              memberKey: entry.validated.memberKey,
              photoDataUrl: entry.photoDataUrl,
              updatedBy: uid,
              updatedAt: serverTimestamp(),
            });
            photosImported += 1;
          } catch (err) {
            handleFirestoreError(
              err,
              OperationType.WRITE,
              `${FORKI_MEMBER_PHOTOS_COLLECTION}/${entry.validated.memberKey}`
            );
          }
        })
      );
    }
  }

  return { imported, photosImported, skipped, photosSkipped, failed: 0 };
}

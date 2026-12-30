import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  createAdminAuthAccount,
  db,
  handleFirestoreError,
  isSupabaseMode,
  OperationType,
} from './firebase';
import { callSupabaseRpc, resolveSupabaseAdminToken } from './supabaseClient';

export const ADMINS_COLLECTION = 'admins';

export interface RegisteredAdminAccount {
  uid: string;
  email: string;
  displayName: string;
  active: boolean;
  isRoot?: boolean;
  createdBy: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

function toDate(val: unknown): Date | null {
  if (val instanceof Timestamp) return val.toDate();
  if (val instanceof Date) return val;
  if (typeof val === 'string' && val) {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function mapAdminDoc(id: string, data: Record<string, unknown>): RegisteredAdminAccount {
  return {
    uid: String(data.uid || id),
    email: String(data.email || ''),
    displayName: String(data.displayName || 'Admin'),
    active: Boolean(data.active),
    isRoot: Boolean(data.isRoot),
    createdBy: String(data.createdBy || ''),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

export async function isActiveRegisteredAdmin(uid?: string | null): Promise<boolean> {
  if (isSupabaseMode()) return Boolean(uid);
  if (!uid) return false;
  try {
    const snap = await getDoc(doc(db, ADMINS_COLLECTION, uid));
    return snap.exists() && snap.data().active === true;
  } catch {
    return false;
  }
}

export async function listRegisteredAdmins(): Promise<RegisteredAdminAccount[]> {
  if (isSupabaseMode()) {
    const token = await resolveSupabaseAdminToken();
    const rows = await callSupabaseRpc<Array<Record<string, unknown>>>('forki_admin_list', {
      p_token: token,
    });
    return (rows || []).map((r) => mapAdminDoc(String(r.uid || ''), r));
  }

  const path = ADMINS_COLLECTION;
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((d) => mapAdminDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => Number(b.active) - Number(a.active) || a.email.localeCompare(b.email));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createRegisteredAdminAccount(input: {
  usernameOrEmail: string;
  displayName: string;
  password: string;
}): Promise<RegisteredAdminAccount> {
  const cleanName = input.displayName.trim().slice(0, 80);
  if (!cleanName) {
    throw new Error('Nama lengkap Admin wajib diisi.');
  }

  if (isSupabaseMode()) {
    const token = await resolveSupabaseAdminToken();
    const created = await callSupabaseRpc<Record<string, unknown>>('forki_admin_create', {
      p_token: token,
      p_username: input.usernameOrEmail.trim().toLowerCase(),
      p_display_name: cleanName,
      p_password: input.password,
    });
    return mapAdminDoc(String(created.uid || ''), created);
  }

  const creatorUid = auth.currentUser?.uid;
  if (!creatorUid) {
    throw new Error('Silakan masuk sebagai Admin Utama terlebih dahulu.');
  }

  const created = await createAdminAuthAccount(input.usernameOrEmail, input.password);
  const path = `${ADMINS_COLLECTION}/${created.uid}`;
  try {
    await setDoc(doc(db, ADMINS_COLLECTION, created.uid), {
      uid: created.uid,
      email: created.email,
      displayName: cleanName,
      active: true,
      createdBy: creatorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  return {
    uid: created.uid,
    email: created.email,
    displayName: cleanName,
    active: true,
    createdBy: creatorUid,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

export async function toggleRegisteredAdminActive(uid: string, active: boolean): Promise<void> {
  if (isSupabaseMode()) {
    const token = await resolveSupabaseAdminToken();
    await callSupabaseRpc('forki_admin_toggle', {
      p_token: token,
      p_admin_id: uid,
      p_active: active,
    });
    return;
  }

  const path = `${ADMINS_COLLECTION}/${uid}`;
  try {
    await updateDoc(doc(db, ADMINS_COLLECTION, uid), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteRegisteredAdminRecord(uid: string): Promise<void> {
  if (isSupabaseMode()) {
    const token = await resolveSupabaseAdminToken();
    await callSupabaseRpc('forki_admin_delete', {
      p_token: token,
      p_admin_id: uid,
    });
    return;
  }

  const path = `${ADMINS_COLLECTION}/${uid}`;
  try {
    await deleteDoc(doc(db, ADMINS_COLLECTION, uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

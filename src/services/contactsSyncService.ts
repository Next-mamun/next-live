import { supabase } from '@/lib/supabase';
import { localDB } from '@/lib/dexie';
import { safeLocalGet, safeLocalSet } from '@/lib/utils';
import { db, auth } from '@/lib/firebase';
import { doc, updateDoc } from 'firebase/firestore';

export type ContactsPermissionStatus = 'not_asked' | 'granted' | 'denied' | 'skipped';
export type ContactsBridgeMode = 'android_bridge' | 'web_picker' | 'unsupported';

export interface HashedContactEntry {
  phone_hash: string;
  contact_name_encrypted?: string;
}

export interface ContactFriendSuggestion {
  id: string;
  display_name: string;
  username: string;
  avatar_url?: string;
  is_verified?: boolean;
  phone_hash?: string;
  is_pending?: boolean;
  friendship_id?: string | null;
}

export interface ContactsSyncMeta {
  status: ContactsPermissionStatus;
  lastSyncedAt: number;
  syncedCount: number;
  countryCode: string;
}

interface AndroidContactsBridge {
  hasContactPermission?: () => boolean;
  hasContactsPermission?: () => boolean;
  checkContactPermission?: () => boolean;
  checkContactsPermission?: () => boolean;
  requestContactPermission?: () => void;
  requestContactsPermission?: () => void;
  requestReadContactsPermission?: () => void;
  syncContactsAsync?: (userId: string, defaultCountryCode: string) => void;
  getHashedContacts?: (userId?: string, defaultCountryCode?: string) => string;
  getContacts?: () => string;
  readContacts?: () => string;
  fetchContacts?: () => string;
}

const CONTACT_SEAL_PREFIX = 'next-contact-seal-v1:';
const META_KEY_PREFIX = 'next_contacts_meta_v1_';
const HASHES_META_PREFIX = 'contacts_hashes_v1_';
const OWN_PHONE_FLAG_PREFIX = 'next_own_phone_linked_v1_';
const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;
export const CONTACTS_AUTO_SYNC_COOLDOWN_MS = 12 * 60 * 60 * 1000; // 12 hours

const getAndroidBridge = (): AndroidContactsBridge | null => {
  if (typeof window === 'undefined') return null;
  const bridge = (window as any).AndroidApp as AndroidContactsBridge | undefined;
  return bridge && typeof bridge === 'object' ? bridge : null;
};

const getHasContactPermFn = (bridge: AndroidContactsBridge | null): (() => boolean) | null => {
  if (!bridge) return null;
  if (typeof bridge.hasContactPermission === 'function') return () => Boolean(bridge.hasContactPermission!());
  if (typeof bridge.hasContactsPermission === 'function') return () => Boolean(bridge.hasContactsPermission!());
  if (typeof bridge.checkContactPermission === 'function') return () => Boolean(bridge.checkContactPermission!());
  if (typeof bridge.checkContactsPermission === 'function') return () => Boolean(bridge.checkContactsPermission!());
  return null;
};

const getReqContactPermFn = (bridge: AndroidContactsBridge | null): (() => void) | null => {
  if (!bridge) return null;
  if (typeof bridge.requestContactPermission === 'function') return () => bridge.requestContactPermission!();
  if (typeof bridge.requestContactsPermission === 'function') return () => bridge.requestContactsPermission!();
  if (typeof bridge.requestReadContactsPermission === 'function') return () => bridge.requestReadContactsPermission!();
  return null;
};

export const isAndroidWebViewEnv = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  return Boolean(getAndroidBridge()) || /; wv\)/i.test(navigator.userAgent || '');
};

export const detectContactSyncEnvironment = (): ContactsBridgeMode => {
  const bridge = getAndroidBridge();
  if (bridge) {
    const hasPermReq = Boolean(getReqContactPermFn(bridge) || getHasContactPermFn(bridge));
    const hasSyncMethod = Boolean(
      typeof bridge.syncContactsAsync === 'function' ||
      typeof bridge.getHashedContacts === 'function' ||
      typeof bridge.getContacts === 'function' ||
      typeof bridge.readContacts === 'function' ||
      typeof bridge.fetchContacts === 'function'
    );
    if (hasPermReq || hasSyncMethod) {
      return 'android_bridge';
    }
  }
  if (typeof navigator !== 'undefined' && 'contacts' in navigator && 'ContactsManager' in window) {
    return 'web_picker';
  }
  return 'unsupported';
};

export const detectDefaultCountryDialCode = (): string => {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const lang = (navigator.language || '').toLowerCase();
    if (tz.includes('Dhaka') || lang.startsWith('bn')) return '+880';
    if (tz.includes('Kolkata') || tz.includes('Calcutta') || lang.includes('en-in') || lang.startsWith('hi')) return '+91';
    if (tz.includes('Karachi') || lang.startsWith('ur')) return '+92';
    if (tz.includes('Riyadh')) return '+966';
    if (tz.includes('Dubai')) return '+971';
    if (tz.includes('Kuala_Lumpur')) return '+60';
    if (tz.includes('Singapore')) return '+65';
    if (tz.includes('London') || lang === 'en-gb') return '+44';
    if (tz.startsWith('America/') || lang === 'en-us' || lang === 'en-ca') return '+1';
  } catch {}
  return '+880';
};

export const normalizeCountryDialCode = (raw?: string | null): string => {
  const digits = String(raw || detectDefaultCountryDialCode()).replace(/[^0-9]/g, '');
  return digits ? `+${digits}` : '+880';
};

export const hasAndroidContactPermission = (): boolean => {
  try {
    const fn = getHasContactPermFn(getAndroidBridge());
    return Boolean(fn && fn());
  } catch {
    return false;
  }
};

/**
 * Normalizes a phone number into canonical E.164 format matching Kotlin ContactsBridge.
 */
export const normalizePhoneNumber = (raw?: string | null, defaultCountryCode = '+880'): string | null => {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return null;

  const cc = normalizeCountryDialCode(defaultCountryCode);
  const ccDigits = cc.slice(1);
  let withPlus = '';

  if (cleaned.startsWith('+')) {
    withPlus = `+${cleaned.slice(1).replace(/[^0-9]/g, '')}`;
  } else if (cleaned.startsWith('00')) {
    withPlus = `+${cleaned.slice(2).replace(/[^0-9]/g, '')}`;
  } else {
    const digitsOnly = cleaned.replace(/[^0-9]/g, '');
    if (digitsOnly.length < 7) return null;
    if (digitsOnly.startsWith(ccDigits) && digitsOnly.length >= ccDigits.length + 7) {
      withPlus = `+${digitsOnly}`;
    } else if (digitsOnly.startsWith('0')) {
      withPlus = `+${ccDigits}${digitsOnly.slice(1)}`;
    } else {
      withPlus = `+${ccDigits}${digitsOnly}`;
    }
  }

  const finalDigits = withPlus.slice(1);
  if (finalDigits.length < 7 || finalDigits.length > 15) return null;
  return `+${finalDigits}`;
};

export const sha256Hex = async (value: string): Promise<string> => {
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined;
  if (!subtle) {
    throw new Error('Secure Web Crypto API is unavailable in this context.');
  }
  const encoded = new TextEncoder().encode(value);
  const hashBuffer = await subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
};

const deriveContactAesKey = async (userId: string): Promise<CryptoKey | null> => {
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined;
  if (!subtle || !userId) return null;
  try {
    const keyBytes = await subtle.digest(
      'SHA-256',
      new TextEncoder().encode(`${CONTACT_SEAL_PREFIX}${userId}`)
    );
    return await subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  } catch {
    return null;
  }
};

export const encryptContactName = async (plainName: string, userId: string): Promise<string> => {
  const clean = plainName.trim().slice(0, 80);
  if (!clean || !userId) return '';
  const key = await deriveContactAesKey(userId);
  if (!key) return '';
  try {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipherBuf = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      new TextEncoder().encode(clean)
    );
    const cipherBytes = new Uint8Array(cipherBuf);
    const combined = new Uint8Array(iv.length + cipherBytes.length);
    combined.set(iv, 0);
    combined.set(cipherBytes, iv.length);

    let binary = '';
    for (let i = 0; i < combined.length; i++) {
      binary += String.fromCharCode(combined[i]);
    }
    return btoa(binary);
  } catch {
    return '';
  }
};

export const getContactsSyncMeta = (userId?: string | null): ContactsSyncMeta => {
  const fallback: ContactsSyncMeta = {
    status: 'not_asked',
    lastSyncedAt: 0,
    syncedCount: 0,
    countryCode: detectDefaultCountryDialCode(),
  };
  if (!userId) return fallback;
  try {
    const raw = safeLocalGet(`${META_KEY_PREFIX}${userId}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      status: ['not_asked', 'granted', 'denied', 'skipped'].includes(parsed?.status)
        ? parsed.status
        : 'not_asked',
      lastSyncedAt: typeof parsed?.lastSyncedAt === 'number' ? parsed.lastSyncedAt : 0,
      syncedCount: typeof parsed?.syncedCount === 'number' ? parsed.syncedCount : 0,
      countryCode: normalizeCountryDialCode(parsed?.countryCode),
    };
  } catch {
    return fallback;
  }
};

export const saveContactsSyncMeta = (userId: string, partial: Partial<ContactsSyncMeta>): ContactsSyncMeta => {
  const current = getContactsSyncMeta(userId);
  const next: ContactsSyncMeta = {
    ...current,
    ...partial,
    countryCode: normalizeCountryDialCode(partial.countryCode ?? current.countryCode),
  };
  if (userId) {
    safeLocalSet(`${META_KEY_PREFIX}${userId}`, JSON.stringify(next));
  }
  return next;
};

export const isOwnPhoneLinkedLocally = (userId?: string | null): boolean => {
  if (!userId) return false;
  return safeLocalGet(`${OWN_PHONE_FLAG_PREFIX}${userId}`) === '1';
};

export const getCachedContactHashes = async (userId?: string | null): Promise<string[]> => {
  if (!userId) return [];
  try {
    const row = await localDB.app_meta.get(`${HASHES_META_PREFIX}${userId}`);
    if (Array.isArray(row?.value)) {
      return row.value.filter((h: unknown) => typeof h === 'string' && SHA256_HEX_REGEX.test(h));
    }
  } catch {}
  return [];
};

const saveCachedContactHashes = async (userId: string, hashes: string[]): Promise<void> => {
  if (!userId) return;
  try {
    await localDB.app_meta.put({
      key: `${HASHES_META_PREFIX}${userId}`,
      value: hashes.slice(0, 1500),
    });
  } catch {}
};

export const requestAndroidContactsPermission = (): Promise<{
  granted: boolean;
  permanentlyDenied?: boolean;
}> => {
  return new Promise((resolve) => {
    const bridge = getAndroidBridge();
    const hasPermFn = getHasContactPermFn(bridge);
    const reqPermFn = getReqContactPermFn(bridge);

    if (!bridge || !reqPermFn) {
      resolve({ granted: hasPermFn ? hasPermFn() : false });
      return;
    }

    try {
      if (hasPermFn && hasPermFn()) {
        resolve({ granted: true, permanentlyDenied: false });
        return;
      }
    } catch {}

    let settled = false;
    let pollId: ReturnType<typeof setInterval> | null = null;
    const finish = (res: { granted: boolean; permanentlyDenied?: boolean }) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('next_contacts_permission_result', onResult as EventListener);
      window.removeEventListener('next_media_permission_result', onMediaEvent as EventListener);
      clearTimeout(timer);
      if (pollId) clearInterval(pollId);
      resolve(res);
    };

    const onResult = (ev: CustomEvent<{ granted?: boolean; permanentlyDenied?: boolean }>) => {
      finish({
        granted: Boolean(ev?.detail?.granted),
        permanentlyDenied: Boolean(ev?.detail?.permanentlyDenied),
      });
    };

    const onMediaEvent = (ev: CustomEvent<{ kind?: string; permission?: string; granted?: boolean; permanentlyDenied?: boolean }>) => {
      const evKind = String(ev?.detail?.kind || ev?.detail?.permission || '').toLowerCase();
      if (evKind !== 'contacts' && evKind !== 'read_contacts') return;
      finish({
        granted: Boolean(ev?.detail?.granted),
        permanentlyDenied: Boolean(ev?.detail?.permanentlyDenied),
      });
    };

    const timer = setTimeout(() => {
      try {
        if (hasPermFn) {
          finish({ granted: hasPermFn() });
          return;
        }
      } catch {}
      finish({ granted: false });
    }, hasPermFn ? 35_000 : 3_000);

    if (hasPermFn) {
      pollId = setInterval(() => {
        try {
          if (hasPermFn()) {
            finish({ granted: true, permanentlyDenied: false });
          }
        } catch {}
      }, 200);
    }

    window.addEventListener('next_contacts_permission_result', onResult as EventListener);
    window.addEventListener('next_media_permission_result', onMediaEvent as EventListener);
    try {
      reqPermFn();
    } catch {
      finish({ granted: false });
    }
  });
};

const sanitizeHashedEntries = (rawList: any[]): HashedContactEntry[] => {
  const seen = new Set<string>();
  const clean: HashedContactEntry[] = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const hash = String(item.phone_hash || '').trim().toLowerCase();
    if (!SHA256_HEX_REGEX.test(hash) || seen.has(hash)) continue;
    seen.add(hash);

    const encName =
      typeof item.contact_name_encrypted === 'string' && item.contact_name_encrypted.trim()
        ? item.contact_name_encrypted.trim().slice(0, 512)
        : undefined;

    clean.push({
      phone_hash: hash,
      ...(encName ? { contact_name_encrypted: encName } : {}),
    });
    if (clean.length >= 1500) break;
  }

  return clean;
};

const hashRawContactsList = async (
  rawList: any[],
  userId: string,
  defaultCountryCode: string
): Promise<HashedContactEntry[]> => {
  const cc = normalizeCountryDialCode(defaultCountryCode);
  const seen = new Set<string>();
  const entries: HashedContactEntry[] = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    if (typeof item.phone_hash === 'string' && SHA256_HEX_REGEX.test(item.phone_hash.trim().toLowerCase())) {
      const hash = item.phone_hash.trim().toLowerCase();
      if (seen.has(hash)) continue;
      seen.add(hash);
      entries.push({
        phone_hash: hash,
        ...(typeof item.contact_name_encrypted === 'string' && item.contact_name_encrypted.trim()
          ? { contact_name_encrypted: item.contact_name_encrypted.trim().slice(0, 512) }
          : {}),
      });
      if (entries.length >= 1500) break;
      continue;
    }

    const rawPhone = String(item.phone || item.number || item.phoneNumber || item.tel || '').trim();
    const rawName = String(item.name || item.displayName || item.display_name || '').trim();
    const normalized = normalizePhoneNumber(rawPhone, cc);
    if (!normalized) continue;

    const phoneHash = await sha256Hex(normalized);
    if (seen.has(phoneHash)) continue;
    seen.add(phoneHash);

    const encryptedName = rawName ? await encryptContactName(rawName, userId) : '';
    entries.push({
      phone_hash: phoneHash,
      ...(encryptedName ? { contact_name_encrypted: encryptedName } : {}),
    });
    if (entries.length >= 1500) break;
  }

  return entries;
};

export const readContactsViaAndroidBridge = (
  userId: string,
  defaultCountryCode = '+880'
): Promise<HashedContactEntry[]> => {
  return new Promise((resolve, reject) => {
    const bridge = getAndroidBridge();
    if (!bridge) {
      reject(new Error('Android contacts bridge is not available.'));
      return;
    }

    const cc = normalizeCountryDialCode(defaultCountryCode);

    if (typeof bridge.syncContactsAsync === 'function') {
      let settled = false;
      const cleanup = () => {
        window.removeEventListener('next_contacts_sync_result', onSyncResult as EventListener);
        clearTimeout(timer);
      };

      const onSyncResult = async (
        ev: CustomEvent<{ ok?: boolean; contacts?: any[]; error?: string }>
      ) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (!ev?.detail?.ok) {
          const rawErr = ev?.detail?.error || '';
          if (rawErr === 'permission_denied') {
            reject(new Error('Contacts permission is required. Tap Sync Contacts and allow access.'));
          } else {
            reject(new Error(rawErr || 'Could not read contacts from device.'));
          }
          return;
        }
        const list = Array.isArray(ev.detail.contacts) ? ev.detail.contacts : [];
        try {
          resolve(await hashRawContactsList(list, userId, cc));
        } catch (err) {
          reject(err);
        }
      };

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('Contact sync timed out. Please try again.'));
      }, 25_000);

      window.addEventListener('next_contacts_sync_result', onSyncResult as EventListener);
      try {
        bridge.syncContactsAsync(userId, cc);
      } catch (err) {
        settled = true;
        cleanup();
        reject(err);
      }
      return;
    }

    if (typeof bridge.getHashedContacts === 'function') {
      try {
        const rawJson = bridge.getHashedContacts(userId, cc);
        const parsed = JSON.parse(rawJson || '[]');
        resolve(sanitizeHashedEntries(Array.isArray(parsed) ? parsed : []));
      } catch (err) {
        reject(err);
      }
      return;
    }

    const rawReader =
      typeof bridge.getContacts === 'function'
        ? () => bridge.getContacts!()
        : typeof bridge.readContacts === 'function'
          ? () => bridge.readContacts!()
          : typeof bridge.fetchContacts === 'function'
            ? () => bridge.fetchContacts!()
            : null;

    if (rawReader) {
      try {
        const rawJson = rawReader();
        const parsed = JSON.parse(rawJson || '[]');
        hashRawContactsList(Array.isArray(parsed) ? parsed : [], userId, cc)
          .then(resolve)
          .catch(reject);
      } catch (err) {
        reject(err);
      }
      return;
    }

    reject(new Error('Your Android app needs the ContactsBridge contact-reader method (syncContactsAsync) to sync contacts.'));
  });
};

export const pickContactsViaWebApi = async (
  userId: string,
  defaultCountryCode = '+880'
): Promise<HashedContactEntry[]> => {
  const nav = navigator as any;
  if (!nav?.contacts?.select) {
    throw new Error('Contact Picker API is not supported in this browser.');
  }

  const picked = await nav.contacts.select(['name', 'tel'], { multiple: true });
  if (!Array.isArray(picked) || picked.length === 0) {
    return [];
  }

  const cc = normalizeCountryDialCode(defaultCountryCode);
  const seen = new Set<string>();
  const entries: HashedContactEntry[] = [];

  for (const person of picked) {
    const rawName = Array.isArray(person?.name) ? String(person.name[0] || '') : '';
    const tels: string[] = Array.isArray(person?.tel) ? person.tel : [];

    for (const rawTel of tels) {
      const normalized = normalizePhoneNumber(rawTel, cc);
      if (!normalized) continue;
      const phoneHash = await sha256Hex(normalized);
      if (seen.has(phoneHash)) continue;
      seen.add(phoneHash);

      const encryptedName = rawName ? await encryptContactName(rawName, userId) : '';
      entries.push({
        phone_hash: phoneHash,
        ...(encryptedName ? { contact_name_encrypted: encryptedName } : {}),
      });
      if (entries.length >= 1500) break;
    }
    if (entries.length >= 1500) break;
  }

  return entries;
};

export const upsertHashedContactsToSupabase = async (
  userId: string,
  contacts: HashedContactEntry[]
): Promise<number> => {
  if (!userId || contacts.length === 0) return 0;

  const clean = sanitizeHashedEntries(contacts);
  if (clean.length === 0) return 0;

  // Prefer atomic SECURITY DEFINER RPC first
  try {
    const { data, error } = await supabase.rpc('upsert_user_contacts', {
      p_user_id: userId,
      p_contacts: clean,
    });
    if (!error) {
      return typeof data === 'number' ? data : clean.length;
    }
  } catch {}

  // Direct table upsert fallback
  let savedTotal = 0;
  for (let i = 0; i < clean.length; i += 200) {
    const chunk = clean.slice(i, i + 200).map((c) => ({
      user_id: userId,
      phone_hash: c.phone_hash,
      contact_name_encrypted: c.contact_name_encrypted || null,
      updated_at: new Date().toISOString(),
    }));
    const { error } = await supabase
      .from('user_contacts')
      .upsert(chunk, { onConflict: 'user_id,phone_hash' });
    if (error) {
      throw new Error(error.message || 'Could not save synced contacts.');
    }
    savedTotal += chunk.length;
  }

  return savedTotal;
};

export const findMatchingFriendsFromHashes = async (
  currentUserId: string,
  phoneHashes: string[],
  excludeUserIds: Iterable<string> = []
): Promise<ContactFriendSuggestion[]> => {
  if (!currentUserId || !Array.isArray(phoneHashes) || phoneHashes.length === 0) {
    return [];
  }

  const validHashes = Array.from(
    new Set(
      phoneHashes
        .map((h) => String(h || '').trim().toLowerCase())
        .filter((h) => SHA256_HEX_REGEX.test(h))
    )
  ).slice(0, 1500);

  if (validHashes.length === 0) return [];

  const excluded = new Set<string>([currentUserId, ...excludeUserIds]);
  const deduped = new Map<string, ContactFriendSuggestion>();

  // 1. Prefer secure RPC that already filters friendships server-side
  try {
    const { data, error } = await supabase.rpc('match_contact_friends', {
      p_user_id: currentUserId,
      p_phone_hashes: validHashes,
    });
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        if (!row?.id || excluded.has(row.id) || deduped.has(row.id)) continue;
        deduped.set(row.id, {
          id: row.id,
          display_name: row.display_name || row.username || 'Next User',
          username: row.username || '',
          avatar_url: row.avatar_url || '',
          is_verified: Boolean(row.is_verified),
          phone_hash: row.phone_hash,
        });
      }
      return Array.from(deduped.values());
    }
  } catch {}

  // 2. Fallback query directly against profiles.phone_hash (chunked)
  for (let i = 0; i < validHashes.length; i += 100) {
    const chunk = validHashes.slice(i, i + 100);
    let { data, error } = await supabase
      .from('profiles')
      .select('id,display_name,username,avatar_url,is_verified,is_group,discoverable_by_phone,phone_hash')
      .in('phone_hash', chunk)
      .neq('id', currentUserId)
      .limit(100);

    if (error && (error.message || '').toLowerCase().includes('discoverable_by_phone')) {
      const retry = await supabase
        .from('profiles')
        .select('id,display_name,username,avatar_url,is_verified,is_group,phone_hash')
        .in('phone_hash', chunk)
        .neq('id', currentUserId)
        .limit(100);
      data = retry.data as any;
      error = retry.error;
    }

    if (error) {
      const msg = (error.message || '').toLowerCase();
      if (msg.includes('does not exist') || msg.includes('phone_hash')) {
        return [];
      }
      throw new Error(error.message || 'Could not match contact suggestions.');
    }

    for (const row of data || []) {
      if (
        !row?.id ||
        row.is_group ||
        String(row.id).startsWith('group_') ||
        row.discoverable_by_phone === false ||
        excluded.has(row.id) ||
        deduped.has(row.id)
      ) {
        continue;
      }
      deduped.set(row.id, {
        id: row.id,
        display_name: row.display_name || row.username || 'Next User',
        username: row.username || '',
        avatar_url: row.avatar_url || '',
        is_verified: Boolean(row.is_verified),
        phone_hash: row.phone_hash,
      });
    }
  }

  return Array.from(deduped.values());
};

export const syncAndMatchContacts = async (params: {
  userId: string;
  defaultCountryCode?: string;
  excludeUserIds?: Iterable<string>;
  forceDeviceRead?: boolean;
}): Promise<{
  suggestions: ContactFriendSuggestion[];
  syncedCount: number;
  mode: ContactsBridgeMode;
}> => {
  const { userId, defaultCountryCode = '+880', excludeUserIds = [], forceDeviceRead = false } = params;
  if (!userId) {
    return { suggestions: [], syncedCount: 0, mode: 'unsupported' };
  }

  const mode = detectContactSyncEnvironment();
  const meta = getContactsSyncMeta(userId);
  const cc = normalizeCountryDialCode(defaultCountryCode || meta.countryCode);

  let hashes: string[] = [];

  if (!forceDeviceRead) {
    const cachedHashes = await getCachedContactHashes(userId);
    const isFresh =
      cachedHashes.length > 0 && Date.now() - meta.lastSyncedAt < CONTACTS_AUTO_SYNC_COOLDOWN_MS;
    if (isFresh) {
      hashes = cachedHashes;
    }
  }

  if (hashes.length === 0) {
    let entries: HashedContactEntry[] = [];
    if (mode === 'android_bridge') {
      entries = await readContactsViaAndroidBridge(userId, cc);
    } else if (mode === 'web_picker') {
      entries = await pickContactsViaWebApi(userId, cc);
    } else {
      entries = [];
    }

    if (entries.length > 0) {
      hashes = entries.map((e) => e.phone_hash);
      await saveCachedContactHashes(userId, hashes);
      // Persist hashed/encrypted records to Supabase in background-safe await
      await upsertHashedContactsToSupabase(userId, entries).catch(() => {});
    }

    saveContactsSyncMeta(userId, {
      status: 'granted',
      lastSyncedAt: Date.now(),
      syncedCount: entries.length,
      countryCode: cc,
    });
  }

  if (hashes.length === 0) {
    return { suggestions: [], syncedCount: meta.syncedCount, mode };
  }

  const suggestions = await findMatchingFriendsFromHashes(userId, hashes, excludeUserIds);
  return {
    suggestions,
    syncedCount: hashes.length,
    mode,
  };
};

export const linkOwnPhoneNumber = async (
  userId: string,
  rawPhone: string,
  defaultCountryCode = '+880',
  discoverable = true
): Promise<string> => {
  if (!userId) throw new Error('You must be signed in.');
  const normalized = normalizePhoneNumber(rawPhone, defaultCountryCode);
  if (!normalized) {
    throw new Error('Please enter a valid phone number (with country or local digits).');
  }

  const phoneHash = await sha256Hex(normalized);

  const { error } = await supabase
    .from('profiles')
    .update({
      phone_hash: phoneHash,
      discoverable_by_phone: discoverable,
      updated_at: new Date().toISOString(),
    })
    .eq('id', userId);

  if (error) {
    throw new Error(error.message || 'Could not update your phone discovery setting.');
  }

  if (auth.currentUser?.uid === userId) {
    updateDoc(doc(db, 'profiles', userId), {
      phone_hash: phoneHash,
      discoverable_by_phone: discoverable,
    }).catch(() => {});
  }

  safeLocalSet(`${OWN_PHONE_FLAG_PREFIX}${userId}`, '1');
  return phoneHash;
};

export const setPhoneDiscoverable = async (
  userId: string,
  discoverable: boolean
): Promise<void> => {
  if (!userId) return;
  const { error } = await supabase
    .from('profiles')
    .update({
      discoverable_by_phone: discoverable,
      updated_at: new Date().toISOString(),
    })
    .eq('id', userId);

  if (error) {
    throw new Error(error.message || 'Failed to update discoverability preference.');
  }

  if (auth.currentUser?.uid === userId) {
    updateDoc(doc(db, 'profiles', userId), {
      discoverable_by_phone: discoverable,
    }).catch(() => {});
  }
};


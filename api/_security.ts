import admin from 'firebase-admin';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export function safeConstantTimeEqual(a: unknown, b: unknown): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface VerifiedCaller {
  uid: string;
  email?: string;
  name?: string;
  picture?: string;
}

const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

const DEFAULT_FIREBASE_PROJECT_ID = 'next-489515';

export function getExpectedFirebaseProjectId(): string {
  const envProj =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID;
  if (typeof envProj === 'string' && envProj.trim()) {
    return envProj.trim();
  }

  try {
    const cfgPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (typeof parsed?.projectId === 'string' && parsed.projectId.trim()) {
        return parsed.projectId.trim();
      }
    }
  } catch {
    // Ignore config read errors
  }

  return DEFAULT_FIREBASE_PROJECT_ID;
}

export function ensureFirebaseAdmin(): admin.app.App | null {
  const existingDefault = admin.apps.find((a) => a?.name === '[DEFAULT]');
  if (existingDefault) {
    return existingDefault;
  }

  const projectId = getExpectedFirebaseProjectId();

  let serviceAccount: any = null;
  const serviceAccountVar = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (serviceAccountVar) {
    try {
      serviceAccount = JSON.parse(serviceAccountVar);
    } catch (e) {
      console.error('Failed to parse FIREBASE_SERVICE_ACCOUNT env var:', e);
    }
  } else {
    try {
      const saPath = path.join(process.cwd(), 'service-account.json');
      if (fs.existsSync(saPath)) {
        serviceAccount = JSON.parse(fs.readFileSync(saPath, 'utf8'));
      }
    } catch (e) {
      console.error('Failed to read service-account.json:', e);
    }
  }

  try {
    if (serviceAccount) {
      return admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId,
      });
    }
    return admin.initializeApp({ projectId });
  } catch (e) {
    console.error('Firebase Admin init warning:', e);
    return admin.apps.length > 0 ? admin.app() : null;
  }
}

function getTokenVerifierApp(): admin.app.App | null {
  const verifierName = 'next-token-verifier';
  const existing = admin.apps.find((a) => a?.name === verifierName);
  if (existing) return existing;

  const projectId = getExpectedFirebaseProjectId();
  try {
    return admin.initializeApp({ projectId }, verifierName);
  } catch {
    return admin.apps.find((a) => a?.name === verifierName) || ensureFirebaseAdmin();
  }
}

export function getClientIp(req: any): string {
  if (process.env.VERCEL === '1') {
    const vercelFwd = req?.headers?.['x-vercel-forwarded-for'];
    if (typeof vercelFwd === 'string' && vercelFwd.trim()) {
      return vercelFwd.split(',')[0].trim().slice(0, 64);
    }
    const realIp = req?.headers?.['x-real-ip'];
    if (typeof realIp === 'string' && realIp.trim()) {
      return realIp.trim().slice(0, 64);
    }
  }
  const realIp = req?.headers?.['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim().slice(0, 64);
  }
  const fwd = req?.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return String(req?.socket?.remoteAddress || req?.ip || 'unknown').slice(0, 64);
}

export function checkRateLimit(bucketKey: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const existing = rateLimitStore.get(bucketKey);

  if (!existing || now > existing.resetAt) {
    rateLimitStore.set(bucketKey, { count: 1, resetAt: now + windowMs });
    if (rateLimitStore.size > 5000) {
      for (const [k, v] of rateLimitStore.entries()) {
        if (now > v.resetAt) rateLimitStore.delete(k);
      }
    }
    return true;
  }

  if (existing.count >= maxRequests) {
    return false;
  }

  existing.count += 1;
  return true;
}

export async function verifyFirebaseCaller(req: any, customHeaderName?: string): Promise<VerifiedCaller | null> {
  let token = '';

  if (customHeaderName) {
    const rawCustom = req?.headers?.[customHeaderName];
    if (typeof rawCustom === 'string' && rawCustom.trim()) {
      token = rawCustom.trim();
    }
  }

  if (!token) {
    const authHeader = req?.headers?.authorization || req?.headers?.Authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    }
  }

  if (!token || token.length < 20 || token.length > 8192) {
    return null;
  }

  const app = getTokenVerifierApp() || ensureFirebaseAdmin();
  if (!app) return null;

  try {
    const decoded = await admin.auth(app).verifyIdToken(token);
    if (!decoded?.uid) return null;
    return {
      uid: decoded.uid,
      email: typeof decoded.email === 'string' ? decoded.email : undefined,
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
      picture: typeof decoded.picture === 'string' ? decoded.picture : undefined,
    };
  } catch (err: any) {
    console.warn('[auth] verifyIdToken rejected caller:', err?.code || err?.message || 'invalid_token');
    return null;
  }
}

const ALLOWED_ROUTE_PREFIXES = [
  '/',
  '/messages',
  '/friends',
  '/post/',
  '/reels',
  '/profile/',
  '/notifications',
  '/cinema',
  '/meet',
  '/lab',
  '/islamic',
  '/file-opener',
  '/nexto',
  '/features',
  '/about',
  '/child-safety',
  '/privacy-policy',
  '/settings',
  '/sso',
  '/sso/',
  '/oauth/',
  '/auth/',
  '/authorize',
];

function isApprovedPreviewHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === 'next-nexto.vercel.app' ||
    host === 'nextoai.vercel.app' ||
    host === 'localhost' ||
    host === '127.0.0.1'
  ) {
    return true;
  }
  if ((host.startsWith('ais-dev-') || host.startsWith('ais-pre-')) && host.endsWith('.run.app')) {
    return true;
  }
  const extraHosts = String(process.env.NEXT_APP_ALLOWED_ORIGINS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return extraHosts.some((entry) => {
    try {
      const parsed = entry.includes('://') ? new URL(entry).hostname.toLowerCase() : entry;
      return parsed === host;
    } catch {
      return false;
    }
  });
}

export function sanitizeInternalAppUrl(rawUrl: unknown, fallback = '/'): string {
  if (typeof rawUrl !== 'string') return fallback;
  const trimmed = rawUrl.trim();
  if (!trimmed) return fallback;

  let pathAndQuery = trimmed;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    try {
      const parsed = new URL(trimmed);
      if (!isApprovedPreviewHost(parsed.hostname)) {
        return fallback;
      }
      pathAndQuery = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
      return fallback;
    }
  }

  if (!pathAndQuery.startsWith('/') || pathAndQuery.startsWith('//') || pathAndQuery.includes('\\')) {
    return fallback;
  }

  const lower = pathAndQuery.toLowerCase();
  if (lower.includes('javascript:') || lower.includes('data:') || lower.includes('vbscript:')) {
    return fallback;
  }

  const isAllowed = ALLOWED_ROUTE_PREFIXES.some((prefix) =>
    prefix === '/' ? pathAndQuery === '/' : pathAndQuery.startsWith(prefix)
  );
  return isAllowed ? pathAndQuery.slice(0, 500) : fallback;
}

export function isSafeSupabaseProxyPath(rawPath: string): boolean {
  if (!rawPath || typeof rawPath !== 'string') return false;
  if (rawPath.length > 2048) return false;

  const allowedPrefixes = ['/rest/v1/', '/auth/v1/', '/storage/v1/'];
  if (!allowedPrefixes.some((prefix) => rawPath.startsWith(prefix))) {
    return false;
  }

  // Never expose Supabase Admin Auth or Storage bucket management endpoints through the proxy
  if (rawPath.startsWith('/auth/v1/admin') || rawPath.startsWith('/storage/v1/bucket')) {
    return false;
  }

  let decoded = rawPath;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return false;
  }

  const rawPathOnly = rawPath.split('?')[0];
  const decodedPathOnly = decoded.split('?')[0];
  const checkPath = `${rawPathOnly} ${decodedPathOnly}`.toLowerCase();
  const checkFull = `${rawPath} ${decoded}`.toLowerCase();

  if (
    checkPath.includes('..') ||
    checkPath.includes('//') ||
    checkFull.includes('\\') ||
    checkFull.includes('\0') ||
    /[\r\n]/.test(checkFull)
  ) {
    return false;
  }

  return true;
}

const ALLOWED_SUPABASE_RPC_FUNCTIONS = new Set([
  'upsert_user_contacts',
  'match_contact_friends',
  'delete_user_contacts',
  'mark_messages_deleted_for_user',
  'mark_chat_deleted_for_user',
]);

export interface ProxyGuardResult {
  allowed: boolean;
  status?: number;
  error?: string;
  bodyBuffer?: Buffer;
}

export function validateAndSanitizeSupabaseProxyRequest(
  method: string,
  rawPath: string,
  bodyBuffer: Buffer | undefined,
  callerUid: string | null
): ProxyGuardResult {
  const upperMethod = String(method || 'GET').toUpperCase();
  const qIdx = rawPath.indexOf('?');
  const pathOnly = (qIdx >= 0 ? rawPath.slice(0, qIdx) : rawPath).toLowerCase();
  const queryStr = qIdx >= 0 ? rawPath.slice(qIdx + 1) : '';
  const searchParams = new URLSearchParams(queryStr);

  // Parse JSON body safely if present on mutations
  let parsedBody: any = null;
  let bodyModified = false;
  if (
    bodyBuffer &&
    bodyBuffer.length > 0 &&
    (upperMethod === 'POST' || upperMethod === 'PUT' || upperMethod === 'PATCH')
  ) {
    const trimmed = bodyBuffer.toString('utf8').trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        parsedBody = JSON.parse(trimmed);
      } catch {
        return { allowed: false, status: 400, error: 'Invalid JSON payload' };
      }
    }
  }

  // Enforce strict allowlist & caller identity binding on RPC calls
  if (pathOnly.startsWith('/rest/v1/rpc/')) {
    if (!callerUid) {
      return { allowed: false, status: 401, error: 'Authentication required' };
    }
    const fnName = pathOnly.slice('/rest/v1/rpc/'.length).replace(/\/+$/, '');
    if (!ALLOWED_SUPABASE_RPC_FUNCTIONS.has(fnName)) {
      return { allowed: false, status: 403, error: 'RPC function not permitted' };
    }
    if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
      return { allowed: false, status: 400, error: 'Invalid RPC arguments' };
    }
    if (
      fnName === 'upsert_user_contacts' ||
      fnName === 'match_contact_friends' ||
      fnName === 'delete_user_contacts'
    ) {
      if (parsedBody.p_user_id !== callerUid) {
        return { allowed: false, status: 403, error: 'Caller mismatch on contacts RPC' };
      }
    }
    if (fnName === 'mark_messages_deleted_for_user' || fnName === 'mark_chat_deleted_for_user') {
      if (parsedBody.uid !== callerUid) {
        return { allowed: false, status: 403, error: 'Caller mismatch on messages RPC' };
      }
    }
    return { allowed: true, bodyBuffer };
  }

  // User contacts: strict owner isolation for GET and all mutations
  if (pathOnly === '/rest/v1/user_contacts') {
    if (!callerUid) {
      return { allowed: false, status: 401, error: 'Authentication required' };
    }
    if (upperMethod === 'GET' || upperMethod === 'HEAD' || upperMethod === 'DELETE') {
      const uidFilter = searchParams.get('user_id') || '';
      if (uidFilter !== `eq.${callerUid}`) {
        return { allowed: false, status: 403, error: 'Contacts access restricted to owner' };
      }
    } else if (parsedBody) {
      const rows = Array.isArray(parsedBody) ? parsedBody : [parsedBody];
      for (const row of rows) {
        if (!row || typeof row !== 'object' || row.user_id !== callerUid) {
          return { allowed: false, status: 403, error: 'Contacts write restricted to owner' };
        }
      }
    }
    return { allowed: true, bodyBuffer };
  }

  // Storage proxy: block bucket admin calls & arbitrary deletes; only allow scoped object/render operations
  if (pathOnly.startsWith('/storage/v1/')) {
    const isObjectRead =
      (upperMethod === 'GET' || upperMethod === 'HEAD') &&
      (pathOnly.startsWith('/storage/v1/object/') || pathOnly.startsWith('/storage/v1/render/image/'));
    const isObjectUpload =
      (upperMethod === 'POST' || upperMethod === 'PUT') &&
      pathOnly.startsWith('/storage/v1/object/');
    if (!isObjectRead && !isObjectUpload) {
      return { allowed: false, status: 403, error: 'Storage operation not permitted through proxy' };
    }
    if (isObjectUpload && !callerUid) {
      return { allowed: false, status: 401, error: 'Authentication required' };
    }
    return { allowed: true, bodyBuffer };
  }

  // Messages: strict caller identity on inserts/updates/deletes & participant scope on reads
  if (pathOnly === '/rest/v1/messages') {
    if (!callerUid) {
      return { allowed: false, status: 401, error: 'Authentication required' };
    }
    if (upperMethod === 'GET' || upperMethod === 'HEAD') {
      const idParam = searchParams.get('id') || '';
      const senderParam = searchParams.get('sender_id') || '';
      const receiverParam = searchParams.get('receiver_id') || '';
      const orParam = searchParams.get('or') || '';
      const isParticipantOrFilter = orParam.includes(callerUid);
      const isDirectParticipant =
        senderParam === `eq.${callerUid}` ||
        receiverParam === `eq.${callerUid}`;
      const isGroupReceiver =
        receiverParam.startsWith('eq.group_') ||
        receiverParam.includes('group_');
      const isExplicitIdLookup = Boolean(idParam);
      if (!isParticipantOrFilter && !isDirectParticipant && !isGroupReceiver && !isExplicitIdLookup) {
        return { allowed: false, status: 403, error: 'Message query must be scoped to participant or room' };
      }
    } else if (upperMethod === 'POST' && parsedBody) {
      const rows = Array.isArray(parsedBody) ? parsedBody : [parsedBody];
      for (const row of rows) {
        if (!row || typeof row !== 'object') {
          return { allowed: false, status: 400, error: 'Invalid message payload' };
        }
        // Allow normal sends by caller; only allow migration upsert with ignore-duplicates if caller is sender or receiver
        const isSender = row.sender_id === callerUid;
        const isParticipantMigration =
          (searchParams.get('on_conflict') === 'id' || rows.length > 1) &&
          (row.sender_id === callerUid || row.receiver_id === callerUid);
        if (!isSender && !isParticipantMigration) {
          return { allowed: false, status: 403, error: 'Sender identity mismatch' };
        }
      }
    } else if (upperMethod === 'PATCH' && parsedBody && typeof parsedBody === 'object' && !Array.isArray(parsedBody)) {
      if ('sender_id' in parsedBody || 'receiver_id' in parsedBody || 'chat_id' in parsedBody) {
        return { allowed: false, status: 403, error: 'Cannot reassign message ownership' };
      }
      const hasScopedFilter = Boolean(searchParams.get('id') || searchParams.get('sender_id') || searchParams.get('receiver_id'));
      if (!hasScopedFilter) {
        return { allowed: false, status: 403, error: 'Unscoped message update rejected' };
      }
      const allowedPatchKeys = new Set(['is_read', 'deleted_for', 'deleted_for_everyone', 'content', 'text', 'updated_at']);
      for (const k of Object.keys(parsedBody)) {
        if (!allowedPatchKeys.has(k)) {
          return { allowed: false, status: 403, error: `Cannot update restricted field: ${k}` };
        }
      }
    } else if (upperMethod === 'DELETE') {
      const idFilter = searchParams.get('id') || '';
      const senderFilter = searchParams.get('sender_id') || '';
      if (senderFilter && senderFilter !== `eq.${callerUid}`) {
        return { allowed: false, status: 403, error: 'Cannot delete messages belonging to another user' };
      }
      if (!idFilter && !senderFilter) {
        return { allowed: false, status: 403, error: 'Unscoped message delete rejected' };
      }
    }
    return { allowed: true, bodyBuffer };
  }

  // Friendships: enforce participant identity on reads, writes, and deletes
  if (pathOnly === '/rest/v1/friendships') {
    if (!callerUid) {
      return { allowed: false, status: 401, error: 'Authentication required' };
    }
    if (upperMethod === 'GET' || upperMethod === 'HEAD') {
      const senderParam = searchParams.get('sender_id') || '';
      const receiverParam = searchParams.get('receiver_id') || '';
      const orParam = searchParams.get('or') || '';
      const mentionsCaller =
        senderParam === `eq.${callerUid}` ||
        receiverParam === `eq.${callerUid}` ||
        orParam.includes(callerUid);
      if (!mentionsCaller) {
        return { allowed: false, status: 403, error: 'Friendships query must be scoped to caller' };
      }
    } else if (upperMethod === 'POST' && parsedBody) {
      const rows = Array.isArray(parsedBody) ? parsedBody : [parsedBody];
      for (const row of rows) {
        if (!row || typeof row !== 'object' || row.sender_id !== callerUid || !row.receiver_id || row.receiver_id === callerUid) {
          return { allowed: false, status: 403, error: 'Invalid friendship sender' };
        }
      }
    } else if (upperMethod === 'PATCH' && parsedBody && typeof parsedBody === 'object' && !Array.isArray(parsedBody)) {
      const allowedPatchKeys = new Set(['status', 'sender_id', 'receiver_id', 'updated_at']);
      for (const k of Object.keys(parsedBody)) {
        if (!allowedPatchKeys.has(k)) {
          return { allowed: false, status: 403, error: `Cannot update restricted friendship field: ${k}` };
        }
      }
      if (
        'status' in parsedBody &&
        parsedBody.status !== 'pending' &&
        parsedBody.status !== 'accepted' &&
        parsedBody.status !== 'blocked'
      ) {
        return { allowed: false, status: 400, error: 'Invalid friendship status' };
      }
      if (parsedBody.sender_id && parsedBody.receiver_id && parsedBody.sender_id !== callerUid && parsedBody.receiver_id !== callerUid) {
        return { allowed: false, status: 403, error: 'Friendship participant mismatch' };
      }
      const hasScope = Boolean(
        searchParams.get('id') ||
          searchParams.get('or')?.includes(callerUid) ||
          searchParams.get('sender_id') === `eq.${callerUid}` ||
          searchParams.get('receiver_id') === `eq.${callerUid}`
      );
      if (!hasScope) {
        return { allowed: false, status: 403, error: 'Unscoped friendship update rejected' };
      }
    } else if (upperMethod === 'DELETE') {
      const hasScope = Boolean(
        searchParams.get('id') ||
          searchParams.get('sender_id') === `eq.${callerUid}` ||
          searchParams.get('receiver_id') === `eq.${callerUid}` ||
          searchParams.get('or')?.includes(callerUid)
      );
      if (!hasScope) {
        return { allowed: false, status: 403, error: 'Unscoped friendship delete rejected' };
      }
    }
    return { allowed: true, bodyBuffer };
  }

  // Profiles: prevent overwriting other users' profiles or forging is_verified badge
  if (pathOnly === '/rest/v1/profiles') {
    if (upperMethod !== 'GET' && upperMethod !== 'HEAD') {
      if (!callerUid) {
        return { allowed: false, status: 401, error: 'Authentication required' };
      }
      if (upperMethod === 'DELETE') {
        const idFilter = searchParams.get('id') || '';
        if (idFilter !== `eq.${callerUid}`) {
          return { allowed: false, status: 403, error: 'Profile delete restricted to owner' };
        }
      } else if (parsedBody) {
        const rows = Array.isArray(parsedBody) ? parsedBody : [parsedBody];
        for (const row of rows) {
          if (!row || typeof row !== 'object') {
            return { allowed: false, status: 400, error: 'Invalid profile payload' };
          }
          // Strip privileged fields so no modded client can forge verification badges or passwords
          if ('is_verified' in row) {
            delete row.is_verified;
            bodyModified = true;
          }
          if ('password' in row) {
            delete row.password;
            bodyModified = true;
          }
          if (upperMethod === 'POST' || upperMethod === 'PUT') {
            const isOwn = row.id === callerUid;
            const isOwnGroup = Boolean(
              typeof row.id === 'string' &&
                row.id.startsWith('group_') &&
                row.is_group === true &&
                row.admin_id === callerUid
            );
            if (!isOwn && !isOwnGroup) {
              return { allowed: false, status: 403, error: 'Profile write restricted to owner' };
            }
          } else if (upperMethod === 'PATCH') {
            const idFilter = searchParams.get('id') || '';
            const isOwnPatch = idFilter === `eq.${callerUid}`;
            const isGroupPatch = idFilter.startsWith('eq.group_');
            if (!isOwnPatch && !isGroupPatch) {
              return { allowed: false, status: 403, error: 'Profile update restricted to owner' };
            }
            if ('admin_id' in row && isOwnPatch) {
              delete row.admin_id;
              bodyModified = true;
            }
          }
        }
      }
    }
    return {
      allowed: true,
      bodyBuffer: bodyModified && parsedBody ? Buffer.from(JSON.stringify(parsedBody), 'utf8') : bodyBuffer,
    };
  }

  // Posts & Reels: enforce author identity and prevent ownership tampering
  if (pathOnly === '/rest/v1/posts' || pathOnly === '/rest/v1/reels') {
    if (upperMethod !== 'GET' && upperMethod !== 'HEAD') {
      if (!callerUid) {
        return { allowed: false, status: 401, error: 'Authentication required' };
      }
      if (upperMethod === 'POST' && parsedBody) {
        const rows = Array.isArray(parsedBody) ? parsedBody : [parsedBody];
        for (const row of rows) {
          if (!row || typeof row !== 'object' || row.user_id !== callerUid) {
            return { allowed: false, status: 403, error: 'Post author mismatch' };
          }
        }
      } else if (upperMethod === 'PATCH' && parsedBody && typeof parsedBody === 'object' && !Array.isArray(parsedBody)) {
        if ('user_id' in parsedBody && parsedBody.user_id !== callerUid) {
          return { allowed: false, status: 403, error: 'Cannot reassign post author' };
        }
        const hasFilter = Boolean(searchParams.get('id') || searchParams.get('user_id'));
        if (!hasFilter) {
          return { allowed: false, status: 403, error: 'Unscoped update rejected' };
        }
      } else if (upperMethod === 'DELETE') {
        const userFilter = searchParams.get('user_id') || '';
        if (userFilter && userFilter !== `eq.${callerUid}`) {
          return { allowed: false, status: 403, error: 'Cannot delete posts belonging to another user' };
        }
        const hasFilter = Boolean(searchParams.get('id') || userFilter);
        if (!hasFilter) {
          return { allowed: false, status: 403, error: 'Unscoped delete rejected' };
        }
      }
    }
    return { allowed: true, bodyBuffer };
  }

  return { allowed: true, bodyBuffer };
}

export function sanitizeSupabaseProxyResponse(
  rawPath: string,
  responseBuf: Buffer,
  callerUid: string | null
): Buffer {
  const qIdx = rawPath.indexOf('?');
  const pathOnly = (qIdx >= 0 ? rawPath.slice(0, qIdx) : rawPath).toLowerCase();
  if (pathOnly !== '/rest/v1/profiles') {
    return responseBuf;
  }

  // Strip sensitive fields on profile responses; preserve email only for own profile or single-row login lookup.
  try {
    const text = responseBuf.toString('utf8').trim();
    if (!text.startsWith('[') && !text.startsWith('{')) return responseBuf;
    const data = JSON.parse(text);
    const queryStr = qIdx >= 0 ? rawPath.slice(qIdx + 1) : '';
    const isSingleUsernameLookup = queryStr.includes('username=') && queryStr.includes('limit=1');

    const scrubRow = (row: any) => {
      if (!row || typeof row !== 'object') return row;
      const copy = { ...row };
      delete copy.password;
      if (!callerUid) {
        delete copy.fcm_token;
        delete copy.phone_hash;
        if (!isSingleUsernameLookup) {
          delete copy.email;
        }
      } else if (copy.id && copy.id !== callerUid) {
        delete copy.email;
      }
      return copy;
    };

    const sanitized = Array.isArray(data) ? data.map(scrubRow) : scrubRow(data);
    return Buffer.from(JSON.stringify(sanitized), 'utf8');
  } catch {
    return responseBuf;
  }
}

export function getAllowedCorsOrigin(req: any): string | null {
  const origin = req?.headers?.origin;
  if (typeof origin !== 'string' || !origin) return null;

  try {
    const parsed = new URL(origin);
    const reqHost = String(req?.headers?.host || '').split(':')[0].toLowerCase();
    const originHost = parsed.hostname.toLowerCase();

    if (originHost === reqHost || isApprovedPreviewHost(originHost)) {
      return origin;
    }
  } catch {
    return null;
  }

  return null;
}

function isEmbeddableAuthRequest(req?: any): boolean {
  const rawUrl = String(req?.originalUrl || req?.url || '').split('?')[0].toLowerCase();
  if (!rawUrl) return false;
  return /^\/(?:sso|authorize|oauth|auth|login|register)(?:\/|$)|^\/api\/(?:sso|auth)\/authorize(?:\/|$)/.test(
    rawUrl
  );
}

export function buildContentSecurityPolicy(req?: any): string {
  const embeddableAuth = isEmbeddableAuthRequest(req);
  const frameAncestors = embeddableAuth
    ? "frame-ancestors 'self' https://next-nexto.vercel.app https://nextoai.vercel.app https://aistudio.google.com"
    : process.env.VERCEL === '1'
    ? "frame-ancestors 'self'"
    : "frame-ancestors 'self' https://aistudio.google.com";

  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https://www.gstatic.com https://apis.google.com https://accounts.google.com https://www.youtube.com https://s.ytimg.com https://cdn.jsdelivr.net",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' data: blob: https:",
    "connect-src 'self' blob: data: https: wss:",
    "frame-src 'self' https://nextoai.vercel.app https://next-ielts.vercel.app https://drive.google.com https://www.youtube.com https://www.youtube-nocookie.com https://accounts.google.com https://next-489515.firebaseapp.com",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://accounts.google.com",
    frameAncestors,
  ].join('; ');
}

export function applySecurityHeaders(res: any, req?: any): void {
  const embeddableAuth = isEmbeddableAuthRequest(req);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Permissions-Policy',
    'camera=*, microphone=*, geolocation=(self), payment=(), usb=()'
  );
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  if (process.env.VERCEL === '1' && !embeddableAuth) {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  }
  res.setHeader('Content-Security-Policy', buildContentSecurityPolicy(req));
}

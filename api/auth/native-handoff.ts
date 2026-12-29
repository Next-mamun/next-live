import crypto from 'crypto';
import {
  applySecurityHeaders,
  checkRateLimit,
  ensureFirebaseAdmin,
  getAllowedCorsOrigin,
  getClientIp,
} from '../_security.js';

interface StoredHandoff {
  uid: string;
  customToken: string;
  oauthIdToken: string;
  oauthAccessToken: string;
  email: string;
  displayName: string;
  state: string;
  code: string;
  exp: number;
}

const EPHEMERAL_HANDOFF_KEY = crypto.randomBytes(32);
const HANDOFF_TTL_MS = 5 * 60 * 1000;
const MAX_STORE_ENTRIES = 1000;

function getHandoffStore(): Map<string, StoredHandoff> {
  const g = globalThis as any;
  if (!g.__nextNativeHandoffStore) {
    g.__nextNativeHandoffStore = new Map<string, StoredHandoff>();
  }
  return g.__nextNativeHandoffStore as Map<string, StoredHandoff>;
}

function pruneHandoffStore(store: Map<string, StoredHandoff>) {
  const now = Date.now();
  for (const [k, v] of store.entries()) {
    if (!v || now > v.exp) {
      store.delete(k);
    }
  }
  if (store.size > MAX_STORE_ENTRIES) {
    const excess = store.size - MAX_STORE_ENTRIES;
    let removed = 0;
    for (const k of store.keys()) {
      store.delete(k);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

function getHandoffKey(): Buffer {
  const rawSecret =
    process.env.NEXT_SSO_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.FIREBASE_SERVICE_ACCOUNT ||
    '';

  if (rawSecret.trim()) {
    return crypto
      .createHash('sha256')
      .update(`next-native-google-handoff:${rawSecret}`)
      .digest();
  }

  // Fallback for single-process dev environments without secrets
  return EPHEMERAL_HANDOFF_KEY;
}

function hasStableServerSecret(): boolean {
  return Boolean(
    (process.env.NEXT_SSO_SECRET || '').trim() ||
      (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim() ||
      (process.env.FIREBASE_SERVICE_ACCOUNT || '').trim()
  );
}

function sealPayload(payload: Record<string, any>): string {
  const key = getHandoffKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const json = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(json), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted])
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function unsealPayload(code: string): Record<string, any> | null {
  try {
    let b64 = code.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4 !== 0) b64 += '=';
    const buf = Buffer.from(b64, 'base64');
    if (buf.length < 29) return null;
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const data = buf.subarray(28);
    const key = getHandoffKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export default async function handler(req: any, res: any) {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  const allowedOrigin = getAllowedCorsOrigin(req);
  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
  }

  if (req.method === 'OPTIONS') {
    if (!allowedOrigin && req.headers?.origin) {
      return res.status(403).json({ error: 'Origin not allowed' });
    }
    res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'content-type,authorization,x-firebase-token');
    return res.status(204).end();
  }

  if (req.headers?.origin && !allowedOrigin) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const ip = getClientIp(req);
    if (!checkRateLimit(`native-handoff:${ip}`, 60, 60_000)) {
      return res.status(429).json({ error: 'Too many authentication attempts' });
    }

    let body: any = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        return res.status(400).json({ error: 'Invalid JSON body' });
      }
    }

    const action = String(body?.action || 'create').trim();
    const store = getHandoffStore();
    pruneHandoffStore(store);

    // 1. Poll by cryptographic state (catches manual Custom Tab close / blocked intent:// redirect!)
    if (action === 'poll') {
      const state = typeof body?.state === 'string' ? body.state.trim() : '';
      if (!state || state.length < 16 || state.length > 128) {
        return res.status(400).json({ ok: false, error: 'Invalid poll state' });
      }
      const entry = store.get(`state:${state}`);
      if (!entry || Date.now() > entry.exp) {
        if (entry) store.delete(`state:${state}`);
        return res.status(200).json({ ok: true, ready: false });
      }
      // Single-use consume
      store.delete(`state:${state}`);
      if (entry.code) store.delete(`code:${entry.code}`);
      return res.status(200).json({
        ok: true,
        ready: true,
        uid: entry.uid,
        customToken: entry.customToken,
        oauthIdToken: entry.oauthIdToken,
        oauthAccessToken: entry.oauthAccessToken,
        email: entry.email,
        displayName: entry.displayName,
      });
    }

    // 2. Exchange short-lived handoff code
    if (action === 'exchange') {
      const code = typeof body?.code === 'string' ? body.code.trim() : '';
      const expectedState = typeof body?.state === 'string' ? body.state.trim() : '';
      if (!code || code.length > 4096) {
        return res.status(400).json({ error: 'Invalid handoff code' });
      }

      // Check in-memory store first (works on single-instance warm hits)
      const memEntry = store.get(`code:${code}`);
      if (memEntry && Date.now() <= memEntry.exp) {
        if (memEntry.state && expectedState && memEntry.state !== expectedState) {
          return res.status(403).json({ error: 'Authentication state mismatch' });
        }
        store.delete(`code:${code}`);
        if (memEntry.state) store.delete(`state:${memEntry.state}`);
        return res.status(200).json({
          ok: true,
          uid: memEntry.uid,
          customToken: memEntry.customToken,
          oauthIdToken: memEntry.oauthIdToken,
          oauthAccessToken: memEntry.oauthAccessToken,
          email: memEntry.email,
          displayName: memEntry.displayName,
        });
      }

      // Fallback: stateless AES-256-GCM decrypt (works across serverless instances when secret env is configured)
      const unsealed = unsealPayload(code);
      if (!unsealed) {
        return res.status(400).json({
          error: hasStableServerSecret()
            ? 'Expired or invalid handoff code'
            : 'Session expired across server instances. Please try signing in again.',
        });
      }
      if (typeof unsealed.exp !== 'number' || Date.now() > unsealed.exp) {
        return res.status(400).json({ error: 'Authentication handoff expired. Please try again.' });
      }
      if (unsealed.state && expectedState && unsealed.state !== expectedState) {
        return res.status(403).json({ error: 'Authentication state mismatch' });
      }

      if (unsealed.state) store.delete(`state:${unsealed.state}`);
      return res.status(200).json({
        ok: true,
        uid: unsealed.uid || '',
        customToken: unsealed.customToken || '',
        oauthIdToken: unsealed.oauthIdToken || '',
        oauthAccessToken: unsealed.oauthAccessToken || '',
        email: unsealed.email || '',
        displayName: unsealed.displayName || '',
      });
    }

    // 3. Create handoff session after browser completes Google Sign-In
    const idToken = typeof body?.idToken === 'string' ? body.idToken.trim() : '';
    const oauthIdToken = typeof body?.oauthIdToken === 'string' ? body.oauthIdToken.trim() : '';
    const oauthAccessToken = typeof body?.oauthAccessToken === 'string' ? body.oauthAccessToken.trim() : '';
    const state = typeof body?.state === 'string' ? body.state.trim().slice(0, 128) : '';

    if (!idToken || idToken.length > 8192) {
      return res.status(400).json({ error: 'Missing Firebase idToken' });
    }

    const app = ensureFirebaseAdmin();
    if (!app) {
      return res.status(503).json({
        ok: false,
        canFallbackE2EE: Boolean(oauthIdToken || oauthAccessToken),
        error: 'Authentication service unavailable',
      });
    }

    let decoded: any;
    try {
      decoded = await app.auth().verifyIdToken(idToken);
    } catch {
      return res.status(401).json({ error: 'Invalid Firebase idToken' });
    }

    let customToken = '';
    try {
      customToken = await app.auth().createCustomToken(decoded.uid);
    } catch {
      // Service account private key may not be configured in all deployments;
      // oauthIdToken / oauthAccessToken fallback still completes signInWithCredential.
    }

    if (!customToken && !oauthIdToken && !oauthAccessToken) {
      return res.status(503).json({
        ok: false,
        canFallbackE2EE: false,
        error: 'Unable to mint handoff token. Ensure FIREBASE_SERVICE_ACCOUNT or Google OAuth credential is available.',
      });
    }

    const exp = Date.now() + HANDOFF_TTL_MS;
    const payload = {
      uid: decoded.uid,
      customToken,
      oauthIdToken: oauthIdToken.slice(0, 4096),
      oauthAccessToken: oauthAccessToken.slice(0, 4096),
      email: String(decoded.email || '').slice(0, 200),
      displayName: String(decoded.name || '').slice(0, 120),
      state,
      exp,
    };

    const code = hasStableServerSecret()
      ? sealPayload(payload)
      : `nx_${crypto.randomBytes(24).toString('base64url')}`;

    const stored: StoredHandoff = { ...payload, code };
    store.set(`code:${code}`, stored);
    if (state.length >= 16) {
      store.set(`state:${state}`, stored);
    }

    return res.status(200).json({
      ok: true,
      code,
      stateless: hasStableServerSecret(),
      hasCustomToken: Boolean(customToken),
    });
  } catch (err: any) {
    console.error('native-handoff error:', err?.message || err);
    return res.status(500).json({ error: 'Internal authentication handoff error' });
  }
}

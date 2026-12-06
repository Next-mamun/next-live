import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import {
  applySecurityHeaders,
  checkRateLimit,
  getAllowedCorsOrigin,
  getClientIp,
  verifyFirebaseCaller,
} from './_security.js';

export const DEFAULT_NEXTO_ALLOWED_ORIGINS = ['https://nexto-done.vercel.app'];
export const SSO_TOKEN_TTL_SECONDS = 240; // 4 minutes (within 3-5 minute window)

export interface NextSsoTokenPayload {
  uid: string;
  sub: string;
  username: string;
  name: string;
  email: string;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
}

function getAllowedNextoOrigins(): Set<string> {
  const allowed = new Set<string>(DEFAULT_NEXTO_ALLOWED_ORIGINS);
  const rawExtra =
    process.env.NEXT_SSO_ALLOWED_REDIRECT_ORIGINS ||
    process.env.VITE_NEXTO_ALLOWED_ORIGINS ||
    '';

  if (typeof rawExtra === 'string' && rawExtra.trim()) {
    for (const entry of rawExtra.split(',')) {
      const candidate = entry.trim();
      if (!candidate) continue;
      try {
        const parsed = new URL(candidate);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          allowed.add(parsed.origin.toLowerCase());
        }
      } catch {
        // Ignore malformed configured origins
      }
    }
  }
  return allowed;
}

export function validateNextoRedirectUri(
  rawRedirectUri: unknown
): { valid: true; url: URL } | { valid: false; error: string } {
  if (typeof rawRedirectUri !== 'string' || !rawRedirectUri.trim()) {
    return { valid: false, error: 'Missing redirect_uri parameter.' };
  }

  const trimmed = rawRedirectUri.trim();
  if (trimmed.length > 1024 || /[\r\n\0\\]/.test(trimmed)) {
    return { valid: false, error: 'Invalid redirect_uri format.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Malformed redirect_uri URL.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Credentials are not allowed in redirect_uri.' };
  }

  const isDevLocalhost =
    process.env.NODE_ENV !== 'production' &&
    process.env.VERCEL !== '1' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');

  if (parsed.protocol !== 'https:' && !(isDevLocalhost && parsed.protocol === 'http:')) {
    return { valid: false, error: 'redirect_uri must use HTTPS.' };
  }

  const originLower = parsed.origin.toLowerCase();
  const allowedOrigins = getAllowedNextoOrigins();
  if (!allowedOrigins.has(originLower) && !isDevLocalhost) {
    return { valid: false, error: 'Unauthorized redirect_uri domain for Nexto AI.' };
  }

  return { valid: true, url: parsed };
}

function sanitizeUsernameSlug(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_.]/g, '')
    .replace(/^[._]+|[._]+$/g, '')
    .slice(0, 40);
}

export function deriveSsoUsername(params: {
  profileUsername?: unknown;
  displayName?: unknown;
  email?: unknown;
  uid: string;
}): string {
  const fromProfile = sanitizeUsernameSlug(params.profileUsername);
  if (fromProfile.length >= 2) return fromProfile;

  const fromName = sanitizeUsernameSlug(params.displayName);
  if (fromName.length >= 2) return fromName;

  if (typeof params.email === 'string' && params.email.includes('@')) {
    const emailLocal = sanitizeUsernameSlug(params.email.split('@')[0]);
    if (emailLocal.length >= 2) return emailLocal;
  }

  const cleanUid = String(params.uid || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 8);
  return `user_${cleanUid || 'next'}`;
}

function deriveSsoDisplayName(params: {
  profileDisplayName?: unknown;
  tokenName?: unknown;
  email?: unknown;
  username: string;
}): string {
  const candidates = [params.profileDisplayName, params.tokenName];
  for (const cand of candidates) {
    if (typeof cand === 'string') {
      const cleaned = cand.trim().replace(/[\r\n\0]/g, '').slice(0, 80);
      if (cleaned) return cleaned;
    }
  }
  if (typeof params.email === 'string' && params.email.includes('@')) {
    const local = params.email.split('@')[0]?.trim().slice(0, 60);
    if (local) return local;
  }
  return params.username;
}

async function fetchSupabaseProfileByUid(
  uid: string
): Promise<{ username?: string; display_name?: string; email?: string } | null> {
  const supabaseUrl = (
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    'https://zdrubxtuxotqyasmsuqz.supabase.co'
  ).trim();
  const supabaseKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (!supabaseUrl || !supabaseKey || !uid) return null;

  try {
    const client = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const queryPromise = client
      .from('profiles')
      .select('username,display_name,email')
      .eq('id', uid)
      .limit(1)
      .maybeSingle();

    const timeoutPromise = new Promise<{ data: null; error: Error }>((resolve) =>
      setTimeout(() => resolve({ data: null, error: new Error('timeout') }), 2500)
    );

    const { data, error } = await Promise.race([queryPromise, timeoutPromise]);
    if (error || !data) return null;
    return data as { username?: string; display_name?: string; email?: string };
  } catch {
    return null;
  }
}

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

export function signNextSsoJwt(
  claims: Omit<NextSsoTokenPayload, 'sub' | 'iss' | 'aud' | 'iat' | 'exp'>,
  secret: string,
  ttlSeconds = SSO_TOKEN_TTL_SECONDS
): { token: string; payload: NextSsoTokenPayload } {
  const nowSec = Math.floor(Date.now() / 1000);
  const clampedTtl = Math.min(Math.max(ttlSeconds, 180), 300);

  const header = {
    alg: 'HS256',
    typ: 'JWT',
  };

  const payload: NextSsoTokenPayload = {
    uid: claims.uid,
    sub: claims.uid,
    username: claims.username,
    name: claims.name,
    email: claims.email,
    iss: 'next-app',
    aud: 'nexto-ai',
    iat: nowSec,
    exp: nowSec + clampedTtl,
  };

  const encodedHeader = toBase64Url(JSON.stringify(header));
  const encodedPayload = toBase64Url(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const signature = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest();

  return {
    token: `${signingInput}.${toBase64Url(signature)}`,
    payload,
  };
}

export function verifyNextSsoJwt(
  token: string,
  secret: string
): NextSsoTokenPayload | null {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [encodedHeader, encodedPayload, encodedSig] = parts;
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const expectedSig = toBase64Url(
    crypto.createHmac('sha256', secret).update(signingInput).digest()
  );

  const sigBuf = Buffer.from(encodedSig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encodedPayload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
    ) as NextSsoTokenPayload;

    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload?.uid || typeof payload.exp !== 'number' || payload.exp < nowSec) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export async function handleSsoAuthorizeRequest(req: any, res: any) {
  applySecurityHeaders(res, req);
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
    res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type,x-firebase-token');
    return res.status(204).end();
  }

  if (req.method === 'GET') {
    const rawUrl = typeof req.url === 'string' ? req.url : '';
    const qIndex = rawUrl.indexOf('?');
    const rawQuery = qIndex >= 0 ? rawUrl.slice(qIndex) : '';
    const incomingParams = new URLSearchParams(rawQuery);
    const forwardParams = new URLSearchParams();

    const redirectUri = incomingParams.get('redirect_uri') || incomingParams.get('redirectUri');
    const state = incomingParams.get('state');
    const prompt = incomingParams.get('prompt');

    if (redirectUri) forwardParams.set('redirect_uri', redirectUri.slice(0, 1024));
    if (state) forwardParams.set('state', state.slice(0, 512));
    if (prompt) forwardParams.set('prompt', prompt.slice(0, 64));

    const qs = forwardParams.toString();
    const target = `/sso/authorize${qs ? `?${qs}` : ''}`;
    res.setHeader('Location', target);
    return res.status(302).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const caller = await verifyFirebaseCaller(req, 'x-firebase-token');
  if (!caller) {
    return res.status(401).json({ error: 'Firebase authentication required.' });
  }

  const ip = getClientIp(req);
  if (!checkRateLimit(`sso-auth:${caller.uid}:${ip}`, 30, 60_000)) {
    return res.status(429).json({ error: 'Too many SSO requests. Please wait a moment.' });
  }

  let body: any = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body || '{}');
    } catch {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
  }
  if (!body || typeof body !== 'object') {
    return res.status(400).json({ error: 'Invalid request body.' });
  }

  const rawRedirectUri = body.redirect_uri ?? body.redirectUri;
  let redirectCheck: { valid: true; url: URL } | { valid: false; error: string };

  if (rawRedirectUri) {
    redirectCheck = validateNextoRedirectUri(rawRedirectUri);
  } else if (typeof body.origin === 'string' && body.origin.trim()) {
    const cleanOrigin = body.origin.trim().replace(/\/+$/, '');
    redirectCheck = validateNextoRedirectUri(`${cleanOrigin}/api/auth/next/callback`);
  } else {
    redirectCheck = { valid: false, error: 'Missing redirect_uri parameter.' };
  }

  if (redirectCheck.valid === false) {
    return res.status(400).json({ error: redirectCheck.error });
  }

  const rawState = body.state;
  let cleanState = '';
  if (rawState !== undefined && rawState !== null) {
    if (typeof rawState !== 'string' || rawState.length > 512 || /[\r\n\0]/.test(rawState)) {
      return res.status(400).json({ error: 'Invalid state parameter.' });
    }
    cleanState = rawState.trim();
  }

  const ssoSecret = (process.env.NEXT_SSO_SECRET || '').trim();
  if (!ssoSecret) {
    return res.status(503).json({
      error: 'SSO signing key (NEXT_SSO_SECRET) is not configured on the Next server.',
      code: 'SSO_SECRET_MISSING',
    });
  }

  const supaProfile = await fetchSupabaseProfileByUid(caller.uid);

  const clientUsernameHint =
    typeof body.username_hint === 'string' ? body.username_hint.trim().slice(0, 64) : undefined;
  const clientNameHint =
    typeof body.name_hint === 'string' ? body.name_hint.trim().slice(0, 80) : undefined;

  const resolvedEmail = String(caller.email || supaProfile?.email || '').trim().slice(0, 160);
  const resolvedName = deriveSsoDisplayName({
    profileDisplayName: supaProfile?.display_name || clientNameHint,
    tokenName: caller.name,
    email: resolvedEmail,
    username: sanitizeUsernameSlug(supaProfile?.username || clientUsernameHint) || 'Next User',
  });
  const resolvedUsername = deriveSsoUsername({
    profileUsername: supaProfile?.username || clientUsernameHint,
    displayName: resolvedName,
    email: resolvedEmail,
    uid: caller.uid,
  });

  const { token, payload } = signNextSsoJwt(
    {
      uid: caller.uid,
      username: resolvedUsername,
      name: resolvedName,
      email: resolvedEmail,
    },
    ssoSecret,
    SSO_TOKEN_TTL_SECONDS
  );

  const targetUrl = new URL(redirectCheck.url.toString());
  targetUrl.searchParams.set('token', token);
  if (cleanState) {
    targetUrl.searchParams.set('state', cleanState);
  }

  return res.status(200).json({
    success: true,
    token,
    state: cleanState,
    redirectUrl: targetUrl.toString(),
    expiresIn: SSO_TOKEN_TTL_SECONDS,
    user: {
      uid: payload.uid,
      username: payload.username,
      name: payload.name,
      email: payload.email,
    },
  });
}

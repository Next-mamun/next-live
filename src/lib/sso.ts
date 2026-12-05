import { auth, db } from '@/lib/firebase';
import { doc, getDoc } from 'firebase/firestore';
import { getAuthHeaders, getFirebaseIdToken } from '@/lib/clientAuth';
import type { UserProfile } from '@/types';

export const DEFAULT_NEXTO_ALLOWED_ORIGINS = ['https://nexto-done.vercel.app'];

export function getClientAllowedNextoOrigins(): Set<string> {
  const allowed = new Set<string>(DEFAULT_NEXTO_ALLOWED_ORIGINS);
  const rawExtra = String((import.meta as any).env?.VITE_NEXTO_ALLOWED_ORIGINS || '').trim();
  if (rawExtra) {
    for (const item of rawExtra.split(',')) {
      const candidate = item.trim();
      if (!candidate) continue;
      try {
        const parsed = new URL(candidate);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          allowed.add(parsed.origin.toLowerCase());
        }
      } catch {
        // Ignore invalid configured entries
      }
    }
  }
  return allowed;
}

export function isAllowedNextoOrigin(rawOrigin?: string | null): boolean {
  if (!rawOrigin || typeof rawOrigin !== 'string') return false;
  try {
    const parsed = new URL(rawOrigin.trim());
    const isDevLocalhost =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');

    if (parsed.protocol !== 'https:' && !(isDevLocalhost && parsed.protocol === 'http:')) {
      return false;
    }

    const allowed = getClientAllowedNextoOrigins();
    return allowed.has(parsed.origin.toLowerCase()) || isDevLocalhost;
  } catch {
    return false;
  }
}

export function validateNextoRedirectUriClient(
  rawRedirectUri?: string | null
): { valid: true; url: URL } | { valid: false; error: string } {
  if (!rawRedirectUri || typeof rawRedirectUri !== 'string' || !rawRedirectUri.trim()) {
    return {
      valid: false,
      error: 'Missing redirect_uri parameter from Nexto AI.',
    };
  }

  const trimmed = rawRedirectUri.trim();
  if (trimmed.length > 1024 || /[\r\n\0\\]/.test(trimmed)) {
    return { valid: false, error: 'Invalid redirect_uri format.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Invalid redirect_uri URL.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Credentials are not allowed in redirect_uri.' };
  }

  const isLocalHost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');

  if (parsed.protocol !== 'https:' && !(isLocalHost && parsed.protocol === 'http:')) {
    return { valid: false, error: 'redirect_uri must use HTTPS.' };
  }

  const allowedOrigins = getClientAllowedNextoOrigins();
  if (!allowedOrigins.has(parsed.origin.toLowerCase()) && !isLocalHost) {
    return {
      valid: false,
      error: `Unauthorized domain (${parsed.origin}). Only approved Nexto AI domains are allowed.`,
    };
  }

  return { valid: true, url: parsed };
}

export function deriveClientUsername(
  profileUsername?: string | null,
  displayName?: string | null,
  email?: string | null,
  uid?: string | null
): string {
  const cleanSlug = (val?: string | null) =>
    String(val || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_')
      .replace(/[^a-z0-9_.]/g, '')
      .replace(/^[._]+|[._]+$/g, '')
      .slice(0, 40);

  const fromProfile = cleanSlug(profileUsername);
  if (fromProfile.length >= 2) return fromProfile;

  const fromName = cleanSlug(displayName);
  if (fromName.length >= 2) return fromName;

  if (email && email.includes('@')) {
    const fromEmail = cleanSlug(email.split('@')[0]);
    if (fromEmail.length >= 2) return fromEmail;
  }

  const cleanUid = String(uid || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 8);
  return `user_${cleanUid || 'next'}`;
}

export interface IframeSsoTokenResult {
  authenticated: boolean;
  token?: string;
  state?: string;
  redirectUrl?: string;
  expiresIn?: number;
  user?: {
    uid: string;
    username: string;
    name: string;
    email: string;
  };
  error?: string;
}

export async function requestNextSsoTokenForIframe(params: {
  origin: string;
  redirectUri?: string | null;
  state?: string | null;
  currentUser?: UserProfile | null;
}): Promise<IframeSsoTokenResult> {
  if (!isAllowedNextoOrigin(params.origin)) {
    return { authenticated: false, error: 'Unauthorized Nexto AI origin.' };
  }

  const idToken = await getFirebaseIdToken(4500, false);
  const firebaseUser = auth.currentUser;
  if (!idToken || !firebaseUser) {
    return { authenticated: false };
  }

  const ctxUser = params.currentUser;
  let profileUsername = ctxUser?.id === firebaseUser.uid ? ctxUser.username : undefined;
  let profileDisplayName = ctxUser?.id === firebaseUser.uid ? ctxUser.display_name : undefined;
  let profileEmail =
    ctxUser?.id === firebaseUser.uid ? ((ctxUser as any)?.email as string | undefined) : undefined;

  if (!profileUsername || !profileDisplayName) {
    try {
      const snap = await Promise.race([
        getDoc(doc(db, 'profiles', firebaseUser.uid)),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
      ]);
      if (snap && snap.exists()) {
        const pdata = snap.data() as any;
        profileUsername = profileUsername || pdata?.username;
        profileDisplayName = profileDisplayName || pdata?.display_name;
        profileEmail = profileEmail || pdata?.email;
      }
    } catch {
      // Fallback cleanly to Firebase Auth claims
    }
  }

  const resolvedEmail = firebaseUser.email || profileEmail || '';
  const resolvedName =
    profileDisplayName ||
    firebaseUser.displayName ||
    (resolvedEmail ? resolvedEmail.split('@')[0] : '') ||
    'Next User';
  const resolvedUsername = deriveClientUsername(
    profileUsername,
    resolvedName,
    resolvedEmail,
    firebaseUser.uid
  );

  const validRedirect =
    params.redirectUri && validateNextoRedirectUriClient(params.redirectUri).valid
      ? params.redirectUri
      : `${params.origin.replace(/\/+$/, '')}/api/auth/next/callback`;

  const payload = JSON.stringify({
    origin: params.origin,
    redirect_uri: validRedirect,
    state: typeof params.state === 'string' ? params.state.slice(0, 512) : '',
    username_hint: resolvedUsername,
    name_hint: resolvedName,
  });

  try {
    let headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, 4000, false);
    let resp = await fetch('/api/sso/authorize', {
      method: 'POST',
      headers,
      body: payload,
    });

    if (resp.status === 401) {
      headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, 4000, true);
      if (!headers['Authorization']) {
        return { authenticated: false };
      }
      resp = await fetch('/api/sso/authorize', {
        method: 'POST',
        headers,
        body: payload,
      });
    }

    if (resp.status === 401) {
      return { authenticated: false };
    }

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.token) {
      return {
        authenticated: true,
        error: data?.error || 'Could not issue Next SSO token.',
      };
    }

    return {
      authenticated: true,
      token: data.token,
      state: data.state || (typeof params.state === 'string' ? params.state : ''),
      redirectUrl: data.redirectUrl,
      expiresIn: data.expiresIn,
      user: data.user,
    };
  } catch (err: any) {
    return {
      authenticated: true,
      error: err?.message || 'Network error issuing Next SSO token.',
    };
  }
}

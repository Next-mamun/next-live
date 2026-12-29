import { auth, db } from '@/lib/firebase';
import {
  GoogleAuthProvider,
  signInWithCredential,
  signInWithCustomToken,
  signInWithPopup,
  signInWithRedirect,
  User as FirebaseUser,
  UserCredential,
} from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  cacheUserInDexie,
  ensureUniqueUsername,
  fetchProfileSmart,
  syncProfileToSupabase,
} from '@/lib/profileSync';
import type { UserProfile } from '@/types';

export interface SmartGoogleAuthResult {
  user: UserProfile | null;
  redirected?: boolean;
  cancelled?: boolean;
  returnTo?: string;
  error?: string;
}

interface NativeGoogleEventDetail {
  ok?: boolean;
  cancelled?: boolean;
  method?: string;
  idToken?: string;
  code?: string;
  ecode?: string;
  state?: string;
  hk?: string;
  returnTo?: string;
  error?: string;
}

const PENDING_RETURN_URL_KEY = 'next_pending_google_return_url_v1';
const PENDING_HK_KEY = 'next_pending_google_hk_v1';
const PENDING_STATE_KEY = 'next_pending_google_state_v1';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlToBytes(b64u: string): Uint8Array {
  let b64 = b64u.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function generateHandoffKeyBase64Url(): string {
  try {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    }
  } catch {}
  return '';
}

async function decryptHandoffPayload(
  ecode: string,
  hkBase64Url: string
): Promise<{
  oauthIdToken?: string;
  oauthAccessToken?: string;
  state?: string;
  exp?: number;
} | null> {
  try {
    if (!ecode || !hkBase64Url || typeof crypto === 'undefined' || !crypto.subtle) return null;
    const rawKey = base64UrlToBytes(hkBase64Url);
    if (rawKey.length !== 32) return null;
    const combined = base64UrlToBytes(ecode);
    if (combined.length < 13) return null;
    const iv = combined.slice(0, 12);
    const cipherBytes = combined.slice(12);
    const keyBuf = new ArrayBuffer(rawKey.byteLength);
    new Uint8Array(keyBuf).set(rawKey);
    const ivBuf = new ArrayBuffer(iv.byteLength);
    new Uint8Array(ivBuf).set(iv);
    const cipherBuf = new ArrayBuffer(cipherBytes.byteLength);
    new Uint8Array(cipherBuf).set(cipherBytes);
    const key = await crypto.subtle.importKey('raw', keyBuf, { name: 'AES-GCM' }, false, ['decrypt']);
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBuf }, key, cipherBuf);
    const parsed = JSON.parse(new TextDecoder().decode(plainBuf));
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.exp === 'number' && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function savePendingGoogleReturnUrl(route?: string | null) {
  try {
    if (!route || typeof route !== 'string') return;
    const clean = route.trim();
    if (clean.startsWith('/') && !clean.startsWith('//') && !clean.startsWith('/login') && !clean.startsWith('/register')) {
      localStorage.setItem(PENDING_RETURN_URL_KEY, clean);
    }
  } catch {}
}

export function consumeSavedGoogleReturnUrl(fallback?: string): string {
  try {
    const saved = localStorage.getItem(PENDING_RETURN_URL_KEY) || '';
    localStorage.removeItem(PENDING_RETURN_URL_KEY);
    if (saved && saved.startsWith('/') && !saved.startsWith('//')) {
      return saved;
    }
  } catch {}
  return fallback && fallback.startsWith('/') ? fallback : '';
}

function getCurrentAppReturnRoute(): string {
  if (typeof window === 'undefined') return '/';
  try {
    const sp = new URLSearchParams(window.location.search);
    const explicitReturn = sp.get('returnUrl') || '';
    if (explicitReturn.startsWith('/') && !explicitReturn.startsWith('//')) {
      return explicitReturn;
    }
    const cur = `${window.location.pathname || '/'}${window.location.search || ''}`;
    if (cur.startsWith('/login') || cur.startsWith('/register')) return '/';
    return cur;
  } catch {
    return '/';
  }
}

function savePendingHk(hk: string) {
  try {
    if (hk) localStorage.setItem(PENDING_HK_KEY, hk);
  } catch {}
}

function readPendingHk(): string {
  try {
    return localStorage.getItem(PENDING_HK_KEY) || '';
  } catch {
    return '';
  }
}

function savePendingState(state: string) {
  try {
    if (state) localStorage.setItem(PENDING_STATE_KEY, state);
  } catch {}
}

function clearPendingAuthMeta() {
  try {
    localStorage.removeItem(PENDING_HK_KEY);
    localStorage.removeItem(PENDING_STATE_KEY);
  } catch {}
}

export function isAndroidNativeGoogleAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = (window as any).AndroidApp;
  return Boolean(bridge && typeof bridge.startGoogleSignIn === 'function');
}

let activeInlineGoogleAuthPromise = false;
let lastHandledGoogleAuthKey = '';
let globalPollInFlight = false;

async function fetchRemoteGoogleConfig(): Promise<{
  webClientId: string;
  authBridgeUrl: string;
}> {
  const envClientId = String(
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_GOOGLE_WEB_CLIENT_ID) || ''
  ).trim();
  const origin =
    typeof window !== 'undefined' && window.location.origin.startsWith('https://')
      ? window.location.origin
      : 'https://next-nexto.vercel.app';

  const fallback = {
    webClientId: envClientId,
    authBridgeUrl: `${origin}/auth/native-google`,
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1600);
    const res = await fetch('/api/app-config', { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return fallback;
    const json = await res.json();
    const remoteClientId = String(json?.googleAuth?.webClientId || '').trim();
    const remoteBridgeUrl = String(json?.googleAuth?.authBridgeUrl || '').trim();
    return {
      webClientId: remoteClientId || envClientId,
      authBridgeUrl: remoteBridgeUrl.startsWith('https://') ? remoteBridgeUrl : fallback.authBridgeUrl,
    };
  } catch {
    return fallback;
  }
}

export async function ensureSignedInProfile(
  fbUser: FirebaseUser,
  setCurrentUser: (user: UserProfile | null) => void,
  extraFields?: Record<string, any>
): Promise<UserProfile> {
  const uid = fbUser.uid;
  let resolvedProfile: any = null;

  try {
    const userDoc = await getDoc(doc(db, 'profiles', uid));
    if (!userDoc.exists()) {
      const emailBase = fbUser.email?.split('@')[0] || uid.substring(0, 8);
      const uniqueUsername = await ensureUniqueUsername(emailBase, uid);
      let bio = 'Hello! I am using Next.';
      try {
        const { generateBio } = await import('@/services/geminiService');
        bio = await generateBio(uniqueUsername);
      } catch {}

      const newProfile = {
        id: uid,
        username: uniqueUsername,
        display_name: fbUser.displayName || uniqueUsername,
        email: fbUser.email,
        bio,
        avatar_url:
          fbUser.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${uniqueUsername}`,
        ...(extraFields || {}),
        created_at: new Date().toISOString(),
      };
      try {
        await setDoc(doc(db, 'profiles', uid), newProfile);
      } catch {}
      resolvedProfile = newProfile;
    } else {
      resolvedProfile = { id: userDoc.id, ...userDoc.data() };
    }
  } catch {
    const existingSupa = await fetchProfileSmart(uid).catch(() => null);
    if (existingSupa) {
      resolvedProfile = existingSupa;
    } else {
      const emailBase = fbUser.email?.split('@')[0] || uid.substring(0, 8);
      const uniqueUsername = await ensureUniqueUsername(emailBase, uid);
      resolvedProfile = {
        id: uid,
        username: uniqueUsername,
        email: fbUser.email,
        display_name: fbUser.displayName || uniqueUsername,
        avatar_url:
          fbUser.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${uniqueUsername}`,
        ...(extraFields || {}),
        created_at: new Date().toISOString(),
      };
    }
  }

  syncProfileToSupabase(resolvedProfile).catch(() => {});
  cacheUserInDexie(resolvedProfile).catch(() => {});
  setCurrentUser(resolvedProfile as UserProfile);
  return resolvedProfile as UserProfile;
}

function ackNativeAuthEvent() {
  try {
    const bridge = (window as any)?.AndroidApp;
    if (bridge && typeof bridge.ackGoogleAuthEvent === 'function') {
      bridge.ackGoogleAuthEvent();
    }
  } catch {}
}

async function signInFromServerResponse(data: any): Promise<UserCredential | null> {
  if (data?.customToken) {
    return await signInWithCustomToken(auth, data.customToken);
  }
  if (data?.oauthIdToken || data?.oauthAccessToken) {
    const cred = GoogleAuthProvider.credential(
      data.oauthIdToken || null,
      data.oauthAccessToken || null
    );
    return await signInWithCredential(auth, cred);
  }
  return null;
}

async function completeNativeGoogleResult(detail: NativeGoogleEventDetail): Promise<UserCredential> {
  if (detail.idToken) {
    const cred = GoogleAuthProvider.credential(detail.idToken);
    return await signInWithCredential(auth, cred);
  }

  let serverError = '';

  // 1. Try server-sealed handoff code exchange first
  if (detail.code) {
    try {
      const res = await fetch('/api/auth/native-handoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'exchange',
          code: detail.code,
          state: detail.state || '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) {
        const userCred = await signInFromServerResponse(data);
        if (userCred) return userCred;
      } else {
        serverError = data?.error || '';
      }
    } catch (err: any) {
      serverError = err?.message || '';
    }
  }

  // 2. Fallback: E2EE per-attempt AES-256-GCM decrypted Google OAuth credential (works with ZERO server secrets!)
  const hk = detail.hk || readPendingHk();
  if (detail.ecode && hk) {
    const decrypted = await decryptHandoffPayload(detail.ecode, hk);
    if (decrypted && (decrypted.oauthIdToken || decrypted.oauthAccessToken)) {
      if (decrypted.state && detail.state && decrypted.state !== detail.state) {
        throw new Error('Authentication state mismatch.');
      }
      const cred = GoogleAuthProvider.credential(
        decrypted.oauthIdToken || null,
        decrypted.oauthAccessToken || null
      );
      return await signInWithCredential(auth, cred);
    }
  }

  // 3. Final fallback: poll by state in case the code hit a different Lambda instance
  if (detail.state && detail.state.length >= 16) {
    try {
      const res = await fetch('/api/auth/native-handoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'poll', state: detail.state }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok && data?.ready) {
        const userCred = await signInFromServerResponse(data);
        if (userCred) return userCred;
      }
    } catch {}
  }

  throw new Error(serverError || detail.error || 'Could not complete Google authentication handoff.');
}

async function pollServerByState(state: string): Promise<UserCredential | null> {
  if (!state || state.length < 16 || globalPollInFlight) return null;
  globalPollInFlight = true;
  try {
    const res = await fetch('/api/auth/native-handoff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'poll', state }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok && data?.ready) {
      return await signInFromServerResponse(data);
    }
  } catch {} finally {
    globalPollInFlight = false;
  }
  return null;
}

async function performAndroidNativeGoogleSignIn(returnTo: string): Promise<
  { ok: true; credential: UserCredential; returnTo?: string } | { ok: false; cancelled?: boolean; error: string }
> {
  const bridge = (window as any).AndroidApp;
  const cfg = await fetchRemoteGoogleConfig();
  const hk = generateHandoffKeyBase64Url();

  savePendingGoogleReturnUrl(returnTo);
  if (hk) savePendingHk(hk);

  return new Promise((resolve) => {
    let settled = false;
    activeInlineGoogleAuthPromise = true;
    const cleanup = () => {
      activeInlineGoogleAuthPromise = false;
      window.removeEventListener('next_google_signin_result', onEvent as EventListener);
      window.removeEventListener('next_google_auth_resumed', onResumed as EventListener);
      document.removeEventListener('visibilitychange', onVisibility);
      clearTimeout(timer);
    };

    const finish = (
      res:
        | { ok: true; credential: UserCredential; returnTo?: string }
        | { ok: false; cancelled?: boolean; error: string }
    ) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (res.ok) {
        clearPendingAuthMeta();
        ackNativeAuthEvent();
      }
      resolve(res);
    };

    const onEvent = async (ev: CustomEvent<NativeGoogleEventDetail>) => {
      const detail = ev?.detail || {};
      const dedupKey = `${detail.code || ''}:${detail.ecode?.slice(-12) || ''}:${detail.idToken?.slice(-12) || ''}:${detail.state || ''}`;
      if (dedupKey !== ':::') lastHandledGoogleAuthKey = dedupKey;
      ackNativeAuthEvent();
      if (detail.state) savePendingState(detail.state);

      if (detail.cancelled) {
        clearPendingAuthMeta();
        finish({ ok: false, cancelled: true, error: 'Google sign-in was cancelled.' });
        return;
      }
      if (!detail.ok) {
        finish({ ok: false, error: detail.error || 'Google sign-in failed on device.' });
        return;
      }
      try {
        const userCred = await completeNativeGoogleResult(detail);
        finish({ ok: true, credential: userCred, returnTo: detail.returnTo || returnTo });
      } catch (err: any) {
        finish({ ok: false, error: err?.message || 'Failed to sign in with Google token.' });
      }
    };

    const checkResumePoll = async (stateHint?: string) => {
      if (settled) return;
      const stateToPoll = stateHint || (() => {
        try { return localStorage.getItem(PENDING_STATE_KEY) || ''; } catch { return ''; }
      })();
      if (!stateToPoll) return;
      const polled = await pollServerByState(stateToPoll);
      if (polled && !settled) {
        finish({ ok: true, credential: polled, returnTo });
      }
    };

    const onResumed = (ev: CustomEvent<{ state?: string }>) => {
      const st = ev?.detail?.state || '';
      if (st) savePendingState(st);
      // Poll immediately and once more after 900ms in case browser handoff POST is finishing
      checkResumePoll(st).catch(() => {});
      setTimeout(() => checkResumePoll(st).catch(() => {}), 900);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkResumePoll().catch(() => {});
      }
    };

    const onStarted = (ev: CustomEvent<{ state?: string }>) => {
      const st = ev?.detail?.state || '';
      if (st) savePendingState(st);
    };

    const timer = setTimeout(() => {
      finish({ ok: false, error: 'Google sign-in timed out. Please try again.' });
    }, 180_000);

    window.addEventListener('next_google_signin_result', onEvent as EventListener);
    window.addEventListener('next_google_auth_started', onStarted as EventListener);
    window.addEventListener('next_google_auth_resumed', onResumed as EventListener);
    document.addEventListener('visibilitychange', onVisibility);

    try {
      // Prefer unambiguous 4-arg bridge method so returnUrl & E2EE hash key always reach Android
      if (typeof bridge.startGoogleSignInWithReturn === 'function') {
        bridge.startGoogleSignInWithReturn(cfg.webClientId, cfg.authBridgeUrl, returnTo, hk);
      } else {
        bridge.startGoogleSignIn(cfg.webClientId, cfg.authBridgeUrl);
      }
    } catch {
      try {
        bridge.startGoogleSignIn(cfg.webClientId, cfg.authBridgeUrl);
      } catch (err: any) {
        finish({ ok: false, error: err?.message || 'Could not start native Google sign-in.' });
      }
    }
  });
}

/**
 * Global safety net for Android WebView cold restarts & manual Custom Tab closes:
 * - Pulls any buffered callback via AndroidApp.consumePendingGoogleAuth() immediately on mount
 * - Listens for next_google_signin_result events (deduplicated & acknowledged)
 * - Listens for next_google_auth_resumed (MainActivity.onResume) to poll server state
 * - Passes the exact returnTo route back so the user lands right on the same page
 */
export function installGlobalNativeGoogleAuthListener(
  setCurrentUser: (user: UserProfile | null) => void,
  onSignedIn?: (user: UserProfile, returnTo?: string) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleDetail = async (detail: NativeGoogleEventDetail) => {
    if (!detail || !detail.ok || (!detail.code && !detail.ecode && !detail.idToken)) return;
    const dedupKey = `${detail.code || ''}:${detail.ecode?.slice(-12) || ''}:${detail.idToken?.slice(-12) || ''}:${detail.state || ''}`;
    if (dedupKey !== ':::' && lastHandledGoogleAuthKey === dedupKey) return;
    lastHandledGoogleAuthKey = dedupKey;
    ackNativeAuthEvent();
    try {
      const userCred = await completeNativeGoogleResult(detail);
      const profile = await ensureSignedInProfile(userCred.user, setCurrentUser);
      const resolvedReturn = detail.returnTo || consumeSavedGoogleReturnUrl('/') || '/';
      clearPendingAuthMeta();
      onSignedIn?.(profile, resolvedReturn);
    } catch (err) {
      console.error('Global native Google auth completion error:', err);
    }
  };

  const onGlobalEvent = (ev: Event) => {
    if (activeInlineGoogleAuthPromise) return;
    const detail = ((ev as CustomEvent<NativeGoogleEventDetail>)?.detail || {}) as NativeGoogleEventDetail;
    handleDetail(detail).catch(() => {});
  };

  const onGlobalResumed = async (ev: Event) => {
    if (activeInlineGoogleAuthPromise || auth.currentUser) return;
    const state = ((ev as CustomEvent<{ state?: string }>)?.detail?.state || '').trim();
    if (!state) return;
    savePendingState(state);
    const polled = await pollServerByState(state);
    if (polled) {
      const profile = await ensureSignedInProfile(polled.user, setCurrentUser);
      const resolvedReturn = consumeSavedGoogleReturnUrl('/') || '/';
      clearPendingAuthMeta();
      ackNativeAuthEvent();
      onSignedIn?.(profile, resolvedReturn);
    }
  };

  // Pull any callback that arrived before React mounted (zero lost callbacks on cold restart!)
  try {
    const bridge = (window as any)?.AndroidApp;
    if (bridge && typeof bridge.consumePendingGoogleAuth === 'function') {
      const rawPending = String(bridge.consumePendingGoogleAuth() || '').trim();
      if (rawPending) {
        const parsed = JSON.parse(rawPending) as NativeGoogleEventDetail;
        handleDetail(parsed).catch(() => {});
      }
    }
  } catch {}

  window.addEventListener('next_google_signin_result', onGlobalEvent);
  window.addEventListener('next_google_auth_resumed', onGlobalResumed);
  return () => {
    window.removeEventListener('next_google_signin_result', onGlobalEvent);
    window.removeEventListener('next_google_auth_resumed', onGlobalResumed);
  };
}

/**
 * Smart Google Auth that uses 1-tap Native Credential Manager / Chrome Custom Tab OAuth
 * inside the Next Android WebView app (returning straight to the exact same page), and
 * standard Firebase Popup/Redirect flow on desktop/mobile web browsers.
 */
export async function signInWithGoogleSmart(
  setCurrentUser: (user: UserProfile | null) => void,
  options?: { extraProfileFields?: Record<string, any>; mode?: 'login' | 'register'; returnTo?: string }
): Promise<SmartGoogleAuthResult> {
  const returnTo = options?.returnTo || getCurrentAppReturnRoute();

  if (isAndroidNativeGoogleAvailable()) {
    const nativeRes = await performAndroidNativeGoogleSignIn(returnTo);
    if (nativeRes.ok !== true || !('credential' in nativeRes)) {
      const failed = nativeRes as { ok: false; cancelled?: boolean; error: string };
      if (failed.cancelled) {
        return { user: null, cancelled: true };
      }
      return { user: null, error: failed.error };
    }
    const profile = await ensureSignedInProfile(
      nativeRes.credential.user,
      setCurrentUser,
      options?.extraProfileFields
    );
    return { user: profile, returnTo: nativeRes.returnTo || consumeSavedGoogleReturnUrl(returnTo) || returnTo };
  }

  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    const isStandalone =
      typeof window !== 'undefined' &&
      (window.matchMedia('(display-mode: standalone)').matches || (window.navigator as any).standalone);
    const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

    if (isStandalone && !isInIframe) {
      savePendingGoogleReturnUrl(returnTo);
      await signInWithRedirect(auth, provider);
      return { user: null, redirected: true };
    }

    const result = await signInWithPopup(auth, provider);
    const profile = await ensureSignedInProfile(
      result.user,
      setCurrentUser,
      options?.extraProfileFields
    );
    return { user: profile, returnTo };
  } catch (error: any) {
    const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
    if (!isInIframe && (error?.code === 'auth/popup-blocked' || error?.code === 'auth/operation-not-supported-in-this-environment')) {
      try {
        savePendingGoogleReturnUrl(returnTo);
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        await signInWithRedirect(auth, provider);
        return { user: null, redirected: true };
      } catch (reErr: any) {
        return { user: null, error: reErr?.message || 'Google sign-in redirect failed.' };
      }
    }
    if (
      isInIframe &&
      (error?.code === 'auth/popup-blocked' || error?.code === 'auth/operation-not-supported-in-this-environment')
    ) {
      try {
        window.top?.postMessage(
          { type: 'NEXT_IFRAME_AUTH_HANDOFF', provider: 'google', mode: options?.mode || 'login' },
          window.location.origin
        );
      } catch {}
      return {
        user: null,
        error: 'Popup was blocked inside this frame. Continue using Google Sign In at the top bar or log in below.',
      };
    }
    if (error?.code === 'auth/popup-closed-by-user') {
      return { user: null, cancelled: true, error: 'Google sign-in popup was closed before completing.' };
    }
    return { user: null, error: error?.message || 'Google sign-in failed.' };
  }
}

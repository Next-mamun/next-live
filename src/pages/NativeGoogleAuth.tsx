import React, { useEffect, useRef, useState } from 'react';
import { auth } from '@/lib/firebase';
import {
  GoogleAuthProvider,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';

const STORAGE_STATE_KEY = 'next_native_google_state_v1';
const STORAGE_HK_KEY = 'next_native_google_hk_v1';
const STORAGE_RETURN_TO_KEY = 'next_native_google_return_to_v1';
const STORAGE_DID_REDIRECT_KEY = 'next_native_google_did_redirect_v1';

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

async function encryptPayloadWithHashKey(
  payload: Record<string, any>,
  hkBase64Url: string
): Promise<string | null> {
  try {
    if (!hkBase64Url || typeof crypto === 'undefined' || !crypto.subtle) return null;
    const rawKey = base64UrlToBytes(hkBase64Url);
    if (rawKey.length !== 32) return null;
    const keyBuf = new ArrayBuffer(rawKey.byteLength);
    new Uint8Array(keyBuf).set(rawKey);
    const key = await crypto.subtle.importKey('raw', keyBuf, { name: 'AES-GCM' }, false, ['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify(payload));
    const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
    const cipherBytes = new Uint8Array(cipherBuf);
    const combined = new Uint8Array(iv.length + cipherBytes.length);
    combined.set(iv, 0);
    combined.set(cipherBytes, iv.length);
    return bytesToBase64Url(combined);
  } catch {
    return null;
  }
}

function readParamWithPersistence(name: string, storageKey: string): string {
  try {
    const sp = new URLSearchParams(window.location.search);
    const fromUrl = sp.get(name) || '';
    if (fromUrl) {
      sessionStorage.setItem(storageKey, fromUrl);
      localStorage.setItem(storageKey, fromUrl);
      return fromUrl;
    }
    return sessionStorage.getItem(storageKey) || localStorage.getItem(storageKey) || '';
  } catch {
    return '';
  }
}

function readHashKeyWithPersistence(): string {
  try {
    const rawHash = (window.location.hash || '').replace(/^#/, '');
    if (rawHash) {
      const hp = new URLSearchParams(rawHash);
      const fromHash = hp.get('hk') || '';
      if (fromHash) {
        sessionStorage.setItem(STORAGE_HK_KEY, fromHash);
        localStorage.setItem(STORAGE_HK_KEY, fromHash);
        return fromHash;
      }
    }
    return sessionStorage.getItem(STORAGE_HK_KEY) || localStorage.getItem(STORAGE_HK_KEY) || '';
  } catch {
    return '';
  }
}

function clearSavedBridgeSession() {
  try {
    sessionStorage.removeItem(STORAGE_DID_REDIRECT_KEY);
    sessionStorage.removeItem(STORAGE_STATE_KEY);
    sessionStorage.removeItem(STORAGE_HK_KEY);
    sessionStorage.removeItem(STORAGE_RETURN_TO_KEY);
    localStorage.removeItem(STORAGE_STATE_KEY);
    localStorage.removeItem(STORAGE_HK_KEY);
    localStorage.removeItem(STORAGE_RETURN_TO_KEY);
  } catch {}
}

const NativeGoogleAuth: React.FC = () => {
  const [status, setStatus] = useState<'checking' | 'signing_in' | 'completing' | 'returning' | 'error' | 'ready'>('checking');
  const [errorMsg, setErrorMsg] = useState('');
  const [signedInUser, setSignedInUser] = useState<User | null>(null);
  const [returnCallbackUrl, setReturnCallbackUrl] = useState('');
  const [returnIntentUrl, setReturnIntentUrl] = useState('');
  const [cachedOAuthCred, setCachedOAuthCred] = useState<{ idToken?: string | null; accessToken?: string | null } | null>(null);
  const startedRef = useRef(false);

  const handoffBackToAndroidApp = async (
    fbUser: User,
    oauthCred?: { idToken?: string | null; accessToken?: string | null } | null
  ) => {
    setStatus('completing');
    setErrorMsg('');
    try {
      const idToken = await fbUser.getIdToken(true);
      const state = readParamWithPersistence('state', STORAGE_STATE_KEY);
      const hk = readHashKeyWithPersistence();
      const returnTo = readParamWithPersistence('returnTo', STORAGE_RETURN_TO_KEY) || '/';
      const finalOAuthCred = oauthCred || cachedOAuthCred;

      let serverCode = '';
      let serverStateless = false;
      let serverError = '';

      // 1. Always post to /api/auth/native-handoff so server-side polling works even if browser blocks intent://
      try {
        const res = await fetch('/api/auth/native-handoff', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'create',
            idToken,
            oauthIdToken: finalOAuthCred?.idToken || '',
            oauthAccessToken: finalOAuthCred?.accessToken || '',
            state,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (res.ok && json?.ok && json?.code) {
          serverCode = String(json.code);
          serverStateless = Boolean(json.stateless);
        } else {
          serverError = json?.error || '';
        }
      } catch (fetchErr: any) {
        serverError = fetchErr?.message || '';
      }

      // 2. Also build a per-attempt E2EE encrypted payload using the fragment hash key (`hk`)
      //    so sign-in succeeds 100% even across serverless cold starts or when FIREBASE_SERVICE_ACCOUNT is unset!
      let ecode = '';
      if (hk && (finalOAuthCred?.idToken || finalOAuthCred?.accessToken)) {
        const sealed = await encryptPayloadWithHashKey(
          {
            oauthIdToken: finalOAuthCred?.idToken || '',
            oauthAccessToken: finalOAuthCred?.accessToken || '',
            email: fbUser.email || '',
            displayName: fbUser.displayName || '',
            state,
            exp: Date.now() + 5 * 60 * 1000,
          },
          hk
        );
        if (sealed) ecode = sealed;
      }

      if (!serverCode && !ecode) {
        throw new Error(
          serverError ||
            'Could not secure your Google session for return. Please tap "Use another Google account" or "Continue with Google" to try again.'
        );
      }

      const params = new URLSearchParams();
      if (serverCode) params.set('code', serverCode);
      // Include ecode whenever server code isn't guaranteed stateless across Lambda instances
      if (ecode && (!serverCode || !serverStateless)) {
        params.set('ecode', ecode);
      }
      if (state) params.set('state', state);
      if (returnTo && returnTo.startsWith('/')) params.set('returnTo', returnTo);

      const queryString = params.toString();
      const callbackUrl = `next://auth-callback?${queryString}`;
      const intentUrl = `intent://auth-callback?${queryString}#Intent;scheme=next;package=next.isbest;end`;

      setReturnCallbackUrl(callbackUrl);
      setReturnIntentUrl(intentUrl);
      setSignedInUser(fbUser);
      setStatus('returning');
      clearSavedBridgeSession();

      // Auto-launch the Next app using intent:// (strongest support in Chrome Custom Tabs)
      setTimeout(() => {
        try {
          window.location.href = intentUrl;
        } catch {
          try {
            window.location.href = callbackUrl;
          } catch {}
        }
      }, 120);
    } catch (err: any) {
      setStatus('error');
      setErrorMsg(err?.message || 'Failed to return sign-in to app.');
    }
  };

  const triggerGoogleLogin = async (usePopupFirst = true, switchAccount = false) => {
    setStatus('signing_in');
    setErrorMsg('');

    try {
      if (switchAccount && auth.currentUser) {
        await signOut(auth).catch(() => {});
        setSignedInUser(null);
        setCachedOAuthCred(null);
      }
    } catch {}

    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    if (usePopupFirst) {
      try {
        const res = await signInWithPopup(auth, provider);
        const cred = GoogleAuthProvider.credentialFromResult(res);
        setCachedOAuthCred(cred);
        await handoffBackToAndroidApp(res.user, cred);
        return;
      } catch (err: any) {
        if (err?.code === 'auth/popup-closed-by-user') {
          setStatus('ready');
          return;
        }
        // Only fall back to redirect when popup is blocked or unsupported in this browser
        const code = String(err?.code || '');
        if (
          code !== 'auth/popup-blocked' &&
          code !== 'auth/operation-not-supported-in-this-environment' &&
          code !== 'auth/cancelled-popup-request'
        ) {
          setStatus('error');
          setErrorMsg(err?.message || 'Google sign-in failed. Please try again.');
          return;
        }
      }
    }

    try {
      try {
        sessionStorage.setItem(STORAGE_DID_REDIRECT_KEY, '1');
      } catch {}
      await signInWithRedirect(auth, provider);
    } catch (err: any) {
      setStatus('error');
      setErrorMsg(err?.message || 'Unable to launch Google sign-in.');
    }
  };

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    // Persist bridge params from URL before any redirect wipes query/hash
    readParamWithPersistence('state', STORAGE_STATE_KEY);
    readParamWithPersistence('returnTo', STORAGE_RETURN_TO_KEY);
    readHashKeyWithPersistence();

    (async () => {
      let hadRedirectAttempt = false;
      try {
        hadRedirectAttempt = sessionStorage.getItem(STORAGE_DID_REDIRECT_KEY) === '1';
      } catch {}

      try {
        const redirectRes = await getRedirectResult(auth);
        if (redirectRes?.user) {
          try {
            sessionStorage.removeItem(STORAGE_DID_REDIRECT_KEY);
          } catch {}
          const oauthCred = GoogleAuthProvider.credentialFromResult(redirectRes);
          setCachedOAuthCred(oauthCred);
          await handoffBackToAndroidApp(redirectRes.user, oauthCred);
          return;
        }
      } catch (err: any) {
        try {
          sessionStorage.removeItem(STORAGE_DID_REDIRECT_KEY);
        } catch {}
        setStatus('error');
        setErrorMsg(err?.message || 'Google sign-in did not complete.');
        return;
      }

      try {
        if (typeof (auth as any).authStateReady === 'function') {
          await (auth as any).authStateReady();
        }
      } catch {}

      if (auth.currentUser) {
        setSignedInUser(auth.currentUser);
        if (hadRedirectAttempt) {
          try {
            sessionStorage.removeItem(STORAGE_DID_REDIRECT_KEY);
          } catch {}
          await handoffBackToAndroidApp(auth.currentUser);
          return;
        }
        setStatus('ready');
        return;
      }

      // Do NOT auto-fire signInWithRedirect on load (breaks Chrome storage partitioning in an infinite loop!).
      // Show an instant 1-tap "Continue with Google" button so signInWithPopup runs on a genuine user gesture.
      if (hadRedirectAttempt) {
        try {
          sessionStorage.removeItem(STORAGE_DID_REDIRECT_KEY);
        } catch {}
        setStatus('error');
        setErrorMsg('Browser blocked redirect session. Tap "Continue with Google" below for instant login.');
        return;
      }
      setStatus('ready');
    })();
  }, []);

  return (
    <div className="min-h-screen bg-[#0b1120] text-white flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-sm bg-white/10 border border-white/15 rounded-3xl p-7 text-center backdrop-blur-xl shadow-2xl">
        <img
          src="/Next-AppLogo.jpg"
          alt="Next"
          className="w-16 h-16 rounded-2xl mx-auto mb-4 object-cover shadow-lg"
        />
        <h1 className="text-xl font-extrabold tracking-tight mb-1">Sign in to Next</h1>
        <p className="text-xs text-gray-300 mb-4">
          Sign in securely with Google and return directly to where you left off in Next.
        </p>

        {status === 'checking' || status === 'signing_in' || status === 'completing' ? (
          <div className="py-5 flex flex-col items-center gap-3">
            <div className="w-9 h-9 border-4 border-[#1877F2] border-t-transparent rounded-full animate-spin" />
            <p className="text-sm text-gray-200 font-semibold">
              {status === 'completing'
                ? 'Completing sign-in and returning to the app...'
                : 'Connecting to your Google account...'}
            </p>
          </div>
        ) : null}

        {status === 'returning' && returnCallbackUrl && (
          <div className="mt-2 space-y-3">
            <div className="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-400/30">
              <p className="text-sm text-emerald-300 font-extrabold">
                ✓ Sign-in complete!
              </p>
              {signedInUser && (
                <p className="text-xs text-emerald-100/90 mt-1 truncate">
                  {signedInUser.email || signedInUser.displayName}
                </p>
              )}
            </div>
            <p className="text-xs text-gray-300 leading-relaxed">
              If the Next app does not open automatically, tap the button below.
            </p>
            <a
              href={returnIntentUrl || returnCallbackUrl}
              className="block w-full py-3.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-sm shadow-lg transition-all active:scale-[0.98]"
            >
              Open Next App (Finish Login)
            </a>
            <a
              href={returnCallbackUrl}
              className="block w-full py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-gray-200 font-semibold text-xs transition-all"
            >
              Try Direct App Link
            </a>
          </div>
        )}

        {status === 'error' && (
          <div className="mt-3 mb-4 p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-red-200 text-xs leading-relaxed">
            {errorMsg}
          </div>
        )}

        {signedInUser && status === 'ready' && (
          <div className="mt-2 space-y-3">
            <p className="text-xs text-gray-300">
              Signed in as{' '}
              <span className="font-bold text-white">{signedInUser.email || signedInUser.displayName}</span>
            </p>
            <button
              type="button"
              onClick={() => triggerGoogleLogin(true, false)}
              className="w-full py-3.5 px-4 rounded-xl bg-[#1877F2] hover:bg-blue-600 text-white font-bold text-sm transition-all active:scale-[0.98]"
            >
              Continue as {signedInUser.displayName || signedInUser.email}
            </button>
            <button
              type="button"
              onClick={() => triggerGoogleLogin(true, true)}
              className="w-full py-3 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-gray-200 font-semibold text-xs transition-all"
            >
              Use another Google account
            </button>
          </div>
        )}

        {(!signedInUser || status === 'error') && status !== 'completing' && status !== 'returning' && status !== 'signing_in' && status !== 'checking' && (
          <button
            type="button"
            onClick={() => triggerGoogleLogin(true, false)}
            className="mt-2 w-full py-3.5 px-4 rounded-xl bg-white text-gray-900 font-bold text-sm flex items-center justify-center gap-2.5 hover:bg-gray-100 transition-all active:scale-[0.98] shadow-lg"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
            </svg>
            Continue with Google
          </button>
        )}

        <a
          href="intent://auth-callback?cancelled=1#Intent;scheme=next;package=next.isbest;end"
          className="inline-block mt-5 text-xs text-gray-400 hover:text-white underline"
        >
          Back to Next App
        </a>
      </div>
    </div>
  );
};

export default NativeGoogleAuth;

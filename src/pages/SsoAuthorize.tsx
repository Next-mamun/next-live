import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ShieldAlert, ArrowRight, RefreshCw, LogOut, CheckCircle2, Lock } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { auth, db } from '@/lib/firebase';
import { signOut } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { getAuthHeaders, getFirebaseIdToken } from '@/lib/clientAuth';
import { deriveClientUsername, validateNextoRedirectUriClient } from '@/lib/sso';
import { ProfileAvatar } from '@/components/ProfileAvatar';

type AuthorizeStage =
  | 'checking_auth'
  | 'ready_consent'
  | 'authorizing'
  | 'redirecting'
  | 'error';

interface ResolvedSsoIdentity {
  uid: string;
  username: string;
  name: string;
  email: string;
  avatar_url?: string;
}

const SsoAuthorize: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { currentUser, setCurrentUser } = useAuth();

  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const rawRedirectUri = searchParams.get('redirect_uri') || searchParams.get('redirectUri') || '';
  const stateParam = searchParams.get('state') || '';
  const requiresExplicitConsent = searchParams.get('prompt') === 'consent';

  const redirectCheck = useMemo(
    () => validateNextoRedirectUriClient(rawRedirectUri),
    [rawRedirectUri]
  );

  const [stage, setStage] = useState<AuthorizeStage>('checking_auth');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [identity, setIdentity] = useState<ResolvedSsoIdentity | null>(null);
  const [switchingAccount, setSwitchingAccount] = useState(false);

  const hasInitiatedFlowRef = useRef(false);
  const authorizeInFlightRef = useRef(false);

  const buildLoginRedirectUrl = useCallback(() => {
    const currentAuthorizePath = `${location.pathname}${location.search}`;
    return `/login?returnUrl=${encodeURIComponent(currentAuthorizePath)}&sso_reauth=1`;
  }, [location.pathname, location.search]);

  const sendToLogin = useCallback(() => {
    try {
      localStorage.removeItem('next_media_user');
    } catch {}
    setCurrentUser(null);
    navigate(buildLoginRedirectUrl(), { replace: true });
  }, [buildLoginRedirectUrl, navigate, setCurrentUser]);

  const issueSsoTokenAndRedirect = useCallback(
    async (resolved: ResolvedSsoIdentity) => {
      if (redirectCheck.valid === false || authorizeInFlightRef.current) return;
      authorizeInFlightRef.current = true;
      setStage('authorizing');
      setErrorMessage('');

      const requestPayload = JSON.stringify({
        redirect_uri: redirectCheck.url.toString(),
        state: stateParam,
        username_hint: resolved.username,
        name_hint: resolved.name,
      });

      try {
        let headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, 4000, false);
        let resp = await fetch('/api/sso/authorize', {
          method: 'POST',
          headers,
          body: requestPayload,
        });

        if (resp.status === 401) {
          headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, 4000, true);
          if (!headers['Authorization']) {
            authorizeInFlightRef.current = false;
            sendToLogin();
            return;
          }
          resp = await fetch('/api/sso/authorize', {
            method: 'POST',
            headers,
            body: requestPayload,
          });
        }

        const data = await resp.json().catch(() => ({}));

        if (resp.status === 401) {
          authorizeInFlightRef.current = false;
          sendToLogin();
          return;
        }

        if (!resp.ok || !data?.redirectUrl) {
          setErrorMessage(
            data?.error || 'Could not complete Nexto AI authorization. Please try again.'
          );
          setStage('error');
          authorizeInFlightRef.current = false;
          return;
        }

        // Defense-in-depth check that returned redirect URL stays on the validated origin
        let finalTarget: URL;
        try {
          finalTarget = new URL(data.redirectUrl);
          if (finalTarget.origin !== redirectCheck.url.origin) {
            throw new Error('Origin mismatch');
          }
        } catch {
          setErrorMessage('Invalid authorization redirect URL received.');
          setStage('error');
          authorizeInFlightRef.current = false;
          return;
        }

        setStage('redirecting');
        window.location.replace(finalTarget.toString());
      } catch (err: any) {
        setErrorMessage(
          err?.message || 'Network error while connecting to Next SSO. Please retry.'
        );
        setStage('error');
        authorizeInFlightRef.current = false;
      }
    },
    [redirectCheck, sendToLogin, stateParam]
  );

  useEffect(() => {
    if (redirectCheck.valid === false) {
      setErrorMessage(redirectCheck.error);
      setStage('error');
      return;
    }

    if (hasInitiatedFlowRef.current) return;
    hasInitiatedFlowRef.current = true;

    let cancelled = false;

    const resolveSessionAndAuthorize = async () => {
      try {
        setStage('checking_auth');
        const idToken = await getFirebaseIdToken(4500, false);
        if (cancelled) return;

        const firebaseUser = auth.currentUser;
        if (!idToken || !firebaseUser) {
          sendToLogin();
          return;
        }

        let profileUsername =
          currentUser?.id === firebaseUser.uid ? currentUser.username : undefined;
        let profileDisplayName =
          currentUser?.id === firebaseUser.uid ? currentUser.display_name : undefined;
        let profileAvatar =
          currentUser?.id === firebaseUser.uid ? currentUser.avatar_url : undefined;
        let profileEmail: string | undefined =
          currentUser?.id === firebaseUser.uid ? (currentUser as any)?.email : undefined;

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
              profileAvatar = profileAvatar || pdata?.avatar_url;
              profileEmail = profileEmail || pdata?.email;
            }
          } catch {
            // Firestore quota/offline fallback handled smoothly below
          }
        }

        if (cancelled) return;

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

        const resolvedIdentity: ResolvedSsoIdentity = {
          uid: firebaseUser.uid,
          username: resolvedUsername,
          name: resolvedName,
          email: resolvedEmail,
          avatar_url: profileAvatar || firebaseUser.photoURL || undefined,
        };

        setIdentity(resolvedIdentity);

        if (requiresExplicitConsent) {
          setStage('ready_consent');
          return;
        }

        await issueSsoTokenAndRedirect(resolvedIdentity);
      } catch {
        if (!cancelled) {
          sendToLogin();
        }
      }
    };

    resolveSessionAndAuthorize();

    return () => {
      cancelled = true;
    };
  }, [
    currentUser?.avatar_url,
    currentUser?.display_name,
    currentUser?.id,
    currentUser?.username,
    issueSsoTokenAndRedirect,
    redirectCheck,
    requiresExplicitConsent,
    sendToLogin,
  ]);

  const handleSwitchAccount = async () => {
    setSwitchingAccount(true);
    try {
      await signOut(auth);
    } catch {}
    sendToLogin();
  };

  const handleCancelReturn = () => {
    const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
    if (isInIframe && redirectCheck.valid) {
      window.location.replace(redirectCheck.url.origin);
      return;
    }
    navigate('/', { replace: true });
  };

  const targetHostLabel =
    redirectCheck.valid ? redirectCheck.url.host : 'Nexto AI';

  return (
    <div className="min-h-screen w-full flex items-center justify-center p-4 bg-gradient-to-br from-gray-900 via-black to-gray-900 text-white">
      <div className="w-full max-w-[440px] bg-white/10 border border-white/15 backdrop-blur-xl rounded-3xl shadow-2xl p-7 sm:p-8">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="flex items-center gap-3 mb-4">
            <img
              src="/Next-AppLogo.jpg"
              alt="Next"
              className="w-12 h-12 rounded-2xl object-cover shadow-md border border-white/20"
            />
            <ArrowRight className="w-5 h-5 text-blue-400" />
            <div className="w-12 h-12 rounded-2xl bg-[#1877F2]/20 border border-[#1877F2]/40 flex items-center justify-center font-black text-blue-300 text-sm">
              AI
            </div>
          </div>
          <h1 className="text-2xl font-black tracking-tight text-white">
            Continue with Next
          </h1>
          <p className="text-sm text-gray-300 mt-1">
            Signing in to <span className="font-bold text-blue-300">{targetHostLabel}</span>
          </p>
        </div>

        {redirectCheck.valid === false || stage === 'error' ? (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-red-500/15 border border-red-400/30 flex items-start gap-3 text-left">
              <ShieldAlert className="w-5 h-5 text-red-300 shrink-0 mt-0.5" />
              <div className="text-sm text-red-100 leading-relaxed">
                {errorMessage || 'Unable to authorize this request.'}
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              {redirectCheck.valid && identity && (
                <button
                  type="button"
                  onClick={() => issueSsoTokenAndRedirect(identity)}
                  className="w-full py-3.5 rounded-xl bg-[#1877F2] hover:bg-blue-600 text-white font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Try Again</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleCancelReturn}
                className="w-full py-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white font-bold text-sm transition-colors"
              >
                {typeof window !== 'undefined' && window.self !== window.top && redirectCheck.valid
                  ? 'Back to Nexto AI'
                  : 'Back to Next'}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {identity && (
              <div className="p-4 rounded-2xl bg-white/5 border border-white/10 flex items-center gap-3.5">
                <ProfileAvatar
                  userId={identity.uid}
                  defaultAvatar={identity.avatar_url}
                  name={identity.name}
                  className="w-12 h-12 rounded-full object-cover border border-white/20 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-white truncate">{identity.name}</p>
                  <p className="text-xs text-blue-300 font-semibold truncate">
                    @{identity.username}
                  </p>
                  {identity.email && (
                    <p className="text-xs text-gray-400 truncate mt-0.5">{identity.email}</p>
                  )}
                </div>
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
              </div>
            )}

            <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 flex items-center gap-2.5 text-xs text-gray-300">
              <Lock className="w-4 h-4 text-blue-400 shrink-0" />
              <span>
                Next will share your UID, username, display name, and email via a short-lived signed token.
              </span>
            </div>

            {stage === 'ready_consent' && identity ? (
              <button
                type="button"
                onClick={() => issueSsoTokenAndRedirect(identity)}
                className="w-full py-3.5 rounded-xl bg-[#1877F2] hover:bg-blue-600 text-white font-bold flex items-center justify-center gap-2 shadow-lg transition-all"
              >
                <span>Continue as {identity.name}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <div className="py-3 flex flex-col items-center gap-2.5">
                <div className="w-7 h-7 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                <p className="text-sm font-semibold text-gray-200">
                  {stage === 'checking_auth' && 'Verifying your Next session...'}
                  {stage === 'authorizing' && 'Creating signed Nexto AI token...'}
                  {stage === 'redirecting' && 'Redirecting back to Nexto AI...'}
                </p>
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={switchingAccount || stage === 'redirecting'}
                onClick={handleSwitchAccount}
                className="text-xs font-bold text-gray-300 hover:text-white flex items-center gap-1.5 disabled:opacity-50"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{switchingAccount ? 'Signing out...' : 'Use another account'}</span>
              </button>
              <button
                type="button"
                onClick={handleCancelReturn}
                className="text-xs font-bold text-gray-400 hover:text-white"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default SsoAuthorize;

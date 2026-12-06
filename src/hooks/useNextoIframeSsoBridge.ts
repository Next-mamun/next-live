import { useCallback, useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { auth } from '@/lib/firebase';
import {
  DEFAULT_NEXTO_ALLOWED_ORIGINS,
  isAllowedNextoOrigin,
  requestNextSsoTokenForIframe,
  validateNextoRedirectUriClient,
} from '@/lib/sso';

const NEXTO_PING_MESSAGE_TYPES = new Set([
  'NEXTO_AUTH_PING',
  'NEXT_AUTH_PING',
  'NEXTO_CHECK_AUTH',
  'CHECK_AUTH',
  'NEXTO_PING',
  'PING',
]);

export interface NextoPendingAuthRequest {
  origin: string;
  state?: string;
  redirectUri?: string;
  prompt?: string;
}

interface UseNextoIframeSsoBridgeOptions {
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  enabled?: boolean;
  onAuthRequired?: (req: NextoPendingAuthRequest) => void;
  onGoogleHandoff?: (mode?: 'login' | 'register') => void;
}

function parseSsoParamsFromAuthorizeUrl(
  rawUrl: string | undefined,
  fallbackOrigin: string
): {
  parsedUrl: URL | null;
  state?: string;
  redirectUri?: string;
  prompt?: string;
} {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { parsedUrl: null };
  }
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { parsedUrl: null };
    }
    const rawRedirect =
      parsed.searchParams.get('redirect_uri') ||
      parsed.searchParams.get('redirectUri') ||
      undefined;
    const validRedirect =
      rawRedirect && validateNextoRedirectUriClient(rawRedirect).valid
        ? rawRedirect
        : `${fallbackOrigin.replace(/\/+$/, '')}/api/auth/next/callback`;
    const state = parsed.searchParams.get('state') || undefined;
    const prompt = parsed.searchParams.get('prompt') || undefined;
    return {
      parsedUrl: parsed,
      state,
      redirectUri: validRedirect,
      prompt,
    };
  } catch {
    return { parsedUrl: null };
  }
}

/**
 * Coordinates seamless SSO & Signup/Login between Next (parent) and the embedded Nexto AI iframe:
 * - Responds to NEXTO_AUTH_READY and auth ping messages with signed HS256 SSO tokens
 * - Intercepts NEXTO_AUTH_REQUEST to prevent cross-origin storage partitioning blockers
 * - Handles NEXT_IFRAME_AUTH_HANDOFF from Next's /login & /register if iframe Google popups are blocked
 * - Auto-completes pending Nexto SSO sign-in as soon as the user authenticates on Next
 */
export function useNextoIframeSsoBridge({
  iframeRef,
  enabled = true,
  onAuthRequired,
  onGoogleHandoff,
}: UseNextoIframeSsoBridgeOptions) {
  const { currentUser } = useAuth();
  const requestSeqRef = useRef(0);
  const lastReadyPayloadRef = useRef<{
    origin: string;
    state?: string;
    redirectUri?: string;
    authenticated?: boolean;
  } | null>(null);
  const pendingAuthRequestRef = useRef<NextoPendingAuthRequest | null>(null);

  const navigateIframeSafe = useCallback(
    (url: string) => {
      const iframe = iframeRef.current;
      if (!iframe) return;
      try {
        iframe.src = url;
      } catch {}
    },
    [iframeRef]
  );

  const respondWithSsoStatus = useCallback(
    async (
      targetWindow: Window | null,
      targetOrigin: string,
      opts?: { redirectUri?: string; state?: string; navigateOnToken?: boolean }
    ) => {
      if (!isAllowedNextoOrigin(targetOrigin)) return;
      const mySeq = ++requestSeqRef.current;

      const result = await requestNextSsoTokenForIframe({
        origin: targetOrigin,
        redirectUri: opts?.redirectUri,
        state: opts?.state,
        currentUser,
      });

      if (mySeq !== requestSeqRef.current) return;

      if (!result.authenticated) {
        if (targetWindow) {
          try {
            targetWindow.postMessage(
              {
                type: 'NEXT_AUTH_STATE',
                authenticated: false,
              },
              targetOrigin
            );
          } catch {}
        }
        return;
      }

      if (result.token) {
        if (targetWindow) {
          try {
            targetWindow.postMessage(
              {
                type: 'NEXT_SSO_TOKEN',
                authenticated: true,
                token: result.token,
                state: result.state || opts?.state || '',
                redirectUrl: result.redirectUrl,
                expiresIn: result.expiresIn,
                user: result.user,
              },
              targetOrigin
            );
          } catch {}
        }

        if (opts?.navigateOnToken && result.redirectUrl) {
          navigateIframeSafe(result.redirectUrl);
        }
        return;
      }

      if (targetWindow) {
        try {
          targetWindow.postMessage(
            {
              type: 'NEXT_SSO_ERROR',
              authenticated: true,
              error: result.error || 'Failed to issue Next SSO token.',
            },
            targetOrigin
          );
        } catch {}
      }
    },
    [currentUser, navigateIframeSafe]
  );

  useEffect(() => {
    if (!enabled) return;

    const handleMessage = (event: MessageEvent) => {
      const frameWindow = iframeRef.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;

      const raw = event.data;
      const msgType =
        typeof raw === 'string'
          ? raw
          : raw && typeof raw === 'object' && typeof raw.type === 'string'
          ? raw.type
          : '';

      if (!msgType) return;

      // 1. Handoff from Next's own /login or /register page running inside the iframe
      if (msgType === 'NEXT_IFRAME_AUTH_HANDOFF') {
        if (event.origin !== window.location.origin) return;
        const provider = raw && typeof raw === 'object' ? raw.provider : undefined;
        const mode = raw && typeof raw === 'object' ? raw.mode : undefined;
        if (!pendingAuthRequestRef.current) {
          const fallbackOrigin =
            lastReadyPayloadRef.current?.origin || DEFAULT_NEXTO_ALLOWED_ORIGINS[0];
          pendingAuthRequestRef.current = {
            origin: fallbackOrigin,
            state: lastReadyPayloadRef.current?.state,
            redirectUri:
              lastReadyPayloadRef.current?.redirectUri ||
              `${fallbackOrigin}/api/auth/next/callback`,
          };
        }
        if (provider === 'google') {
          onGoogleHandoff?.(mode === 'register' ? 'register' : 'login');
        } else if (pendingAuthRequestRef.current) {
          onAuthRequired?.(pendingAuthRequestRef.current);
        }
        return;
      }

      // All Nexto AI protocol messages must come strictly from an allowed Nexto AI origin
      if (!isAllowedNextoOrigin(event.origin)) return;

      const rawState =
        raw && typeof raw === 'object' && typeof raw.state === 'string'
          ? raw.state
          : undefined;
      const rawRedirectUri =
        raw && typeof raw === 'object'
          ? typeof raw.redirect_uri === 'string'
            ? raw.redirect_uri
            : typeof raw.redirectUri === 'string'
            ? raw.redirectUri
            : undefined
          : undefined;

      // 2. NEXTO_AUTH_READY or explicit ping check
      if (msgType === 'NEXTO_AUTH_READY' || NEXTO_PING_MESSAGE_TYPES.has(msgType)) {
        const isAlreadyAuthedInNexto = Boolean(
          raw && typeof raw === 'object' && raw.authenticated === true
        );
        lastReadyPayloadRef.current = {
          origin: event.origin,
          state: rawState,
          redirectUri: rawRedirectUri,
          authenticated: isAlreadyAuthedInNexto,
        };

        if (isAlreadyAuthedInNexto) {
          pendingAuthRequestRef.current = null;
          return;
        }

        respondWithSsoStatus(frameWindow, event.origin, {
          state: rawState,
          redirectUri: rawRedirectUri,
        }).catch(() => {});
        return;
      }

      // 3. NEXTO_AUTH_REQUEST (triggered when user clicks Continue / Log In / Sign Up / Switch inside Nexto)
      if (msgType === 'NEXTO_AUTH_REQUEST') {
        const rawUrl =
          raw && typeof raw === 'object' && typeof raw.url === 'string' ? raw.url : undefined;
        const { parsedUrl, state, redirectUri, prompt } = parseSsoParamsFromAuthorizeUrl(
          rawUrl,
          event.origin
        );
        const resolvedState = state || rawState;
        const resolvedRedirect =
          redirectUri ||
          rawRedirectUri ||
          `${event.origin.replace(/\/+$/, '')}/api/auth/next/callback`;

        const requestInfo: NextoPendingAuthRequest = {
          origin: event.origin,
          state: resolvedState,
          redirectUri: resolvedRedirect,
          prompt,
        };
        pendingAuthRequestRef.current = requestInfo;

        const isSignedInParent = Boolean(currentUser?.id && auth.currentUser);
        const isSwitchingAccount =
          Boolean(lastReadyPayloadRef.current?.authenticated) ||
          prompt === 'consent' ||
          prompt === 'select_account';

        if (isSignedInParent && !isSwitchingAccount) {
          respondWithSsoStatus(frameWindow, event.origin, {
            state: resolvedState,
            redirectUri: resolvedRedirect,
            navigateOnToken: true,
          }).catch(() => {});
          return;
        }

        if (!isSignedInParent) {
          onAuthRequired?.(requestInfo);
        }

        // Keep /sso/authorize on the active app host when running on preview/localhost or switching accounts
        if (parsedUrl) {
          const needsSameOriginRewrite = parsedUrl.origin !== window.location.origin;
          const needsConsentPrompt = isSignedInParent && isSwitchingAccount && prompt !== 'consent';
          if (needsSameOriginRewrite || needsConsentPrompt) {
            const target = new URL('/sso/authorize', window.location.origin);
            parsedUrl.searchParams.forEach((v, k) => target.searchParams.set(k, v));
            if (needsConsentPrompt) {
              target.searchParams.set('prompt', 'consent');
            }
            navigateIframeSafe(target.toString());
          }
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [enabled, iframeRef, currentUser?.id, respondWithSsoStatus, navigateIframeSafe, onAuthRequired, onGoogleHandoff]);

  // Automatically complete Nexto SSO login once the user signs in or signs up on Next
  useEffect(() => {
    if (!enabled || !currentUser?.id) return;

    const pending = pendingAuthRequestRef.current;
    const ready = lastReadyPayloadRef.current;
    const target = pending || (ready && !ready.authenticated ? ready : null);
    if (!target) return;

    const frameWindow = iframeRef.current?.contentWindow || null;
    pendingAuthRequestRef.current = null;

    respondWithSsoStatus(frameWindow, target.origin, {
      state: target.state,
      redirectUri: target.redirectUri,
      navigateOnToken: Boolean(pending),
    }).catch(() => {});
  }, [enabled, currentUser?.id, iframeRef, respondWithSsoStatus]);

  const resetReadyState = useCallback(() => {
    lastReadyPayloadRef.current = null;
    pendingAuthRequestRef.current = null;
  }, []);

  return { resetReadyState };
}

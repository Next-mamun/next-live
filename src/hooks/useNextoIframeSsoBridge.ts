import { useCallback, useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { isAllowedNextoOrigin, requestNextSsoTokenForIframe } from '@/lib/sso';

interface UseNextoIframeSsoBridgeOptions {
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  enabled?: boolean;
}

/**
 * Listens for NEXTO_AUTH_READY postMessage events from an embedded Nexto AI iframe,
 * checks live Firebase login state on Next, fetches a short-lived signed SSO token
 * from /api/sso/authorize, and posts it strictly back to the verified iframe origin.
 */
export function useNextoIframeSsoBridge({
  iframeRef,
  enabled = true,
}: UseNextoIframeSsoBridgeOptions) {
  const { currentUser } = useAuth();
  const inFlightRef = useRef(false);
  const lastReadyPayloadRef = useRef<{
    origin: string;
    state?: string;
    redirectUri?: string;
  } | null>(null);

  const respondWithSsoStatus = useCallback(
    async (
      targetWindow: Window,
      targetOrigin: string,
      opts?: { redirectUri?: string; state?: string }
    ) => {
      if (!isAllowedNextoOrigin(targetOrigin) || inFlightRef.current) return;
      inFlightRef.current = true;
      try {
        const result = await requestNextSsoTokenForIframe({
          origin: targetOrigin,
          redirectUri: opts?.redirectUri,
          state: opts?.state,
          currentUser,
        });

        if (!result.authenticated) {
          targetWindow.postMessage(
            {
              type: 'NEXT_AUTH_STATE',
              authenticated: false,
            },
            targetOrigin
          );
          return;
        }

        if (result.token) {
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
          return;
        }

        targetWindow.postMessage(
          {
            type: 'NEXT_SSO_ERROR',
            authenticated: true,
            error: result.error || 'Failed to issue Next SSO token.',
          },
          targetOrigin
        );
      } finally {
        inFlightRef.current = false;
      }
    },
    [currentUser]
  );

  useEffect(() => {
    if (!enabled) return;

    const handleMessage = (event: MessageEvent) => {
      if (!isAllowedNextoOrigin(event.origin)) return;

      const frameWindow = iframeRef.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;

      const raw = event.data;
      const msgType =
        typeof raw === 'string'
          ? raw
          : raw && typeof raw === 'object' && typeof raw.type === 'string'
          ? raw.type
          : '';

      if (msgType !== 'NEXTO_AUTH_READY') return;

      const state =
        raw && typeof raw === 'object' && typeof raw.state === 'string'
          ? raw.state
          : undefined;
      const redirectUri =
        raw && typeof raw === 'object'
          ? typeof raw.redirect_uri === 'string'
            ? raw.redirect_uri
            : typeof raw.redirectUri === 'string'
            ? raw.redirectUri
            : undefined
          : undefined;

      lastReadyPayloadRef.current = {
        origin: event.origin,
        state,
        redirectUri,
      };

      respondWithSsoStatus(frameWindow, event.origin, { state, redirectUri }).catch(() => {});
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [enabled, iframeRef, respondWithSsoStatus]);

  // If Nexto AI iframe signaled NEXTO_AUTH_READY earlier while user was logged out,
  // automatically send the signed SSO token once the user signs in on Next.
  useEffect(() => {
    if (!enabled || !currentUser?.id) return;
    const ready = lastReadyPayloadRef.current;
    const frameWindow = iframeRef.current?.contentWindow;
    if (!ready || !frameWindow) return;

    respondWithSsoStatus(frameWindow, ready.origin, {
      state: ready.state,
      redirectUri: ready.redirectUri,
    }).catch(() => {});
  }, [enabled, currentUser?.id, iframeRef, respondWithSsoStatus]);

  const resetReadyState = useCallback(() => {
    lastReadyPayloadRef.current = null;
  }, []);

  return { resetReadyState };
}

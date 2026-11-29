import React, { useEffect, useRef, useCallback, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { normalizeAppRoute } from '@/lib/utils';
import { safeSessionGet, safeSessionSet } from '@/lib/safeStorage';

interface DeepLinkRouterGuardProps {
  children: React.ReactNode;
}

const DEEP_LINK_PREFIXES = ['/post/', '/reels', '/profile', '/messages', '/cinema', '/meet'];

const shouldOfferAndroidAppOpen = (pathname: string): boolean => {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (safeSessionGet('next_dismiss_open_app') === '1') return false;
  const ua = navigator.userAgent || '';
  const isAndroid = /\bAndroid\b/i.test(ua);
  const isWebView =
    Boolean((window as any).AndroidApp) ||
    /\bNextAndroid\b/i.test(ua) ||
    /;\s*wv\b/i.test(ua) ||
    /\bwv\b/i.test(ua) ||
    document.referrer.includes('android-app://');
  const isStandalone =
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    Boolean((window.navigator as any).standalone);
  if (!isAndroid || isWebView || isStandalone) return false;
  return DEEP_LINK_PREFIXES.some((p) => pathname.startsWith(p));
};

const extractChatUserIdFromRoute = (route: string): string | null => {
  try {
    const parsed = new URL(route, 'https://next-nexto.vercel.app');
    if (parsed.pathname.startsWith('/messages')) {
      const qUser = parsed.searchParams.get('user') || parsed.searchParams.get('userId') || parsed.searchParams.get('chatId');
      if (qUser) return qUser;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && parts[0] === 'messages') {
        return parts[1];
      }
    }
  } catch (_) {}
  return null;
};

const resolveInitialDeepLink = (): string | null => {
  try {
    const url = new URL(window.location.href);
    const paramTarget =
      url.searchParams.get('deepLink') ||
      url.searchParams.get('deeplink') ||
      url.searchParams.get('route') ||
      url.searchParams.get('path') ||
      url.searchParams.get('url') ||
      url.searchParams.get('link');

    if (paramTarget) {
      return normalizeAppRoute(paramTarget);
    }

    const rawPath = url.pathname === '/index.html' ? '/' : (url.pathname || '/');
    return normalizeAppRoute(`${rawPath}${url.search}${url.hash}`);
  } catch {
    return null;
  }
};

/**
 * DeepLinkRouterGuard
 *
 * Ensures reliable cold-start & warm-start deep linking across Web, PWA, and Android WebView/App:
 * 1. Captures initial window.location (pathname, query params, hash) and syncs React Router cleanly.
 * 2. Flushes any deep links sent by Android native WebView before React finished mounting.
 * 3. Exposes global native-to-web deep link bridges (window.__handleDeepLink / window.handleDeepLink / next_deep_link).
 * 4. On Android browsers visiting shared deep-link sub-routes, offers a non-blocking user-gesture Open in App pill.
 */
export const DeepLinkRouterGuard: React.FC<DeepLinkRouterGuardProps> = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const hasResolvedRef = useRef(false);
  const [showOpenAppBanner, setShowOpenAppBanner] = useState(false);

  const routeDeepLink = useCallback((rawUrl: string) => {
    const targetRoute = normalizeAppRoute(rawUrl);
    if (!targetRoute) return;
    const currentRoute = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (targetRoute !== currentRoute) {
      navigate(targetRoute);
    }
    const chatUserId = extractChatUserIdFromRoute(targetRoute);
    if (chatUserId) {
      window.dispatchEvent(new CustomEvent('open_chat_direct', {
        detail: { userId: chatUserId, liveProposal: targetRoute.includes('liveProposal=1') }
      }));
    }
  }, [navigate]);

  // Register global warm-start deep link handlers & flush early native deep links queued in index.html
  useEffect(() => {
    const handleCustomEvent = (e: Event) => {
      const custom = e as CustomEvent;
      const url = typeof custom?.detail === 'string' ? custom.detail : custom?.detail?.url;
      if (url) routeDeepLink(url);
    };

    (window as any).__handleDeepLink = routeDeepLink;
    (window as any).handleDeepLink = routeDeepLink;
    window.addEventListener('next_deep_link', handleCustomEvent);

    if (Array.isArray((window as any).__PENDING_DEEP_LINKS) && (window as any).__PENDING_DEEP_LINKS.length > 0) {
      const lastPending = (window as any).__PENDING_DEEP_LINKS.pop();
      (window as any).__PENDING_DEEP_LINKS.length = 0;
      if (lastPending && typeof lastPending === 'string') {
        routeDeepLink(lastPending);
      }
    }

    return () => {
      delete (window as any).__handleDeepLink;
      delete (window as any).handleDeepLink;
      window.removeEventListener('next_deep_link', handleCustomEvent);
    };
  }, [routeDeepLink]);

  useEffect(() => {
    if (hasResolvedRef.current) return;
    hasResolvedRef.current = true;
    try {
      const fullTarget = resolveInitialDeepLink();
      const currentRouterTarget = `${location.pathname}${location.search}${location.hash}`;

      if (fullTarget && fullTarget !== currentRouterTarget) {
        navigate(fullTarget, { replace: true });
      }
    } catch (err) {
      console.warn('[DeepLinkRouterGuard] Error normalizing initial route:', err);
    }
  }, [navigate, location.pathname, location.search, location.hash]);

  useEffect(() => {
    setShowOpenAppBanner(shouldOfferAndroidAppOpen(location.pathname));
  }, [location.pathname]);

  const currentHost = typeof window !== 'undefined' ? window.location.host : 'next-nexto.vercel.app';
  const currentRelative = `${location.pathname}${location.search}${location.hash}`;
  const fallbackHttps = `https://${currentHost}${currentRelative}${currentRelative.includes('?') ? '&' : '?'}fallback=1`;
  const intentHref = `intent://${currentHost}${currentRelative}#Intent;scheme=https;package=next.isbest;S.browser_fallback_url=${encodeURIComponent(fallbackHttps)};end`;

  return (
    <>
      {children}
      {showOpenAppBanner && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[115] flex items-center gap-2 bg-white/95 dark:bg-zinc-900/95 border border-blue-200 dark:border-blue-800/60 shadow-lg rounded-full pl-3 pr-2 py-1.5 backdrop-blur-md">
          <a
            href={intentHref}
            className="text-xs font-bold text-[#1877F2] hover:underline whitespace-nowrap"
          >
            Open in Next App
          </a>
          <button
            type="button"
            onClick={() => {
              safeSessionSet('next_dismiss_open_app', '1');
              setShowOpenAppBanner(false);
            }}
            aria-label="Dismiss"
            className="w-5 h-5 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 text-xs font-bold"
          >
            ×
          </button>
        </div>
      )}
    </>
  );
};

export default DeepLinkRouterGuard;

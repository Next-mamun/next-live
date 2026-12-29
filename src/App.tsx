
import React, { useState, useEffect, Suspense, lazy, useRef } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import Navbar from '@/components/Navbar';
import BottomNav from '@/components/BottomNav';
import {
  AnyNextoEmoteId,
  DEFAULT_ROBOT_BRIGHTNESS,
  DEFAULT_ROBOT_EMOTE,
  DEFAULT_ROBOT_MODE,
  isValidNextoEmote,
  MAX_ROBOT_BRIGHTNESS,
  MIN_ROBOT_BRIGHTNESS,
  NextoRobotMode,
} from '@/lib/nextoEmotes';
import OTAUpdateBanner from '@/components/OTAUpdateBanner';
import { RemoteConfigOverlay } from '@/components/RemoteConfigOverlay';
import { UserProfile as User } from '@/types';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { getCachedNextoPosterSync } from '@/lib/nextoConfig';
import { normalizeAppRoute, isChatMuted } from '@/lib/utils';
import {
  AUTO_LOGIN_REINSTALL_KEY,
  consumePendingReinstallLogout,
  enforceFreshLoginAfterReinstall,
  isAutoLoginOnReinstallEnabled,
  isStandaloneMode,
  markPwaInstalled,
  setAutoLoginOnReinstallEnabled,
} from '@/lib/pwaInstallAuth';

const safeLocalGet = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch (_) {
    return null;
  }
};

const safeLocalSet = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch (_) {}
};

const safeSessionGet = (key: string): string | null => {
  try {
    return sessionStorage.getItem(key);
  } catch (_) {
    return null;
  }
};

const safeSessionSet = (key: string, value: string): void => {
  try {
    sessionStorage.setItem(key, value);
  } catch (_) {}
};

const safeGetStoredUser = (): User | null => {
  try {
    const saved = safeLocalGet('next_media_user');
    if (!saved || saved === 'undefined' || saved === 'null') return null;
    const parsed = JSON.parse(saved);
    if (!parsed || typeof parsed !== 'object' || !parsed.id) return null;
    if ('password' in parsed) {
      const { password: _removed, ...clean } = parsed;
      safeLocalSet('next_media_user', JSON.stringify(clean));
      return clean as User;
    }
    return parsed as User;
  } catch (_) {
    try { localStorage.removeItem('next_media_user'); } catch {}
    return null;
  }
};

const withTimeout = <T,>(promise: Promise<T>, ms: number, fallback: T): Promise<T> => {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
};

const extractChatUserIdFromTarget = (route: string): string | null => {
  try {
    const parsed = new URL(route, 'https://next-nexto.vercel.app');
    if (parsed.pathname.startsWith('/messages')) {
      const qUser = parsed.searchParams.get('user') || parsed.searchParams.get('userId') || parsed.searchParams.get('chatId');
      if (qUser) return qUser;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && parts[0] === 'messages') return parts[1];
    }
  } catch (_) {}
  return null;
};

const AuthRouteRedirect: React.FC = () => {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const rawReturn = params.get('returnUrl');
  const target = rawReturn ? normalizeAppRoute(rawReturn) : '/';
  const safeTarget = (target.startsWith('/login') || target.startsWith('/register')) ? '/' : target;
  return <Navigate to={safeTarget} replace />;
};

// Note: Chunk loading recovery is handled safely in src/index.tsx with external script & protected-route guards.

// Keep only the ultra-lightweight App shell (Navbar + BottomNav + Route skeleton) eager;
// lazy-load Feed and all secondary routes so first-time visitors render the UI page immediately without waiting for backend SDKs
import DeepLinkRouterGuard from '@/components/DeepLinkRouterGuard';
import { GuestLockedView } from '@/components/GuestLockedView';
import { OfflineBanner } from '@/components/OfflineBanner';

const safeLazy = (importFn: () => Promise<any>) =>
  lazy(async () => {
    try {
      return await importFn();
    } catch (err: any) {
      console.warn('⚠️ [SafeLazy] Chunk loading failed, auto-cleaning cache and reloading...', err);
      if (typeof window !== 'undefined' && 'caches' in window && window.caches) {
        try {
          const names = await caches.keys();
          await Promise.all(names.map(n => caches.delete(n)));
        } catch (_) {}
      }
      const reloadKey = 'safe_lazy_reload_' + window.location.pathname;
      const lastReload = Number(safeSessionGet(reloadKey) || '0');
      if (Date.now() - lastReload > 10000) {
        safeSessionSet(reloadKey, String(Date.now()));
        window.location.reload();
        return new Promise(() => {});
      }
      throw err;
    }
  });

const Feed = safeLazy(() => import('@/pages/Feed'));
const Sidebar = safeLazy(() => import('@/components/Sidebar'));
const AuthBottomSheet = safeLazy(() =>
  import('@/components/AuthBottomSheet').then((m) => ({ default: m.AuthBottomSheet }))
);
const NextoRobot = safeLazy(() => import('@/components/NextoRobot'));
const NextoRobot3D = safeLazy(() => import('@/components/NextoRobot3D'));
const IncomingCallOverlay = safeLazy(() => import('@/components/IncomingCallOverlay'));
const Messages = safeLazy(() => import('@/pages/Messages'));
const Friends = safeLazy(() => import('@/pages/Friends'));
const Profile = safeLazy(() => import('@/pages/Profile'));
const Notifications = safeLazy(() => import('@/pages/Notifications'));
const CreatePost = safeLazy(() => import('@/pages/CreatePost'));
const Lab = safeLazy(() => import('@/pages/Lab'));
const Cinema = safeLazy(() => import('@/pages/Cinema'));
const Settings = safeLazy(() => import('@/pages/Settings'));
const Login = safeLazy(() => import('@/pages/Login'));
const Register = safeLazy(() => import('@/pages/Register'));
const Reels = safeLazy(() => import('@/pages/Reels'));
const Meet = safeLazy(() => import('@/pages/Meet'));
const ChildSafety = safeLazy(() => import('@/pages/ChildSafety'));
const Features = safeLazy(() => import('@/pages/Features'));
const PrivacyPolicy = safeLazy(() => import('@/pages/PrivacyPolicy'));
const SsoAuthorize = safeLazy(() => import('@/pages/SsoAuthorize'));
const NativeGoogleAuth = safeLazy(() => import('@/pages/NativeGoogleAuth'));
const FileOpener = safeLazy(() => import('@/pages/FileOpener'));

const InitialPageSkeleton: React.FC = () => (
  <div className="max-w-2xl mx-auto px-3 sm:px-4 pt-3 pb-10 space-y-4">
    <div className="bg-white dark:bg-[#1c1c1e] rounded-2xl p-4 shadow-sm border border-gray-100 dark:border-gray-800 animate-pulse">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-gray-800 shrink-0" />
        <div className="h-10 flex-1 rounded-full bg-gray-100 dark:bg-gray-800/80" />
      </div>
      <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-800 flex gap-2">
        <div className="h-8 flex-1 rounded-xl bg-gray-100 dark:bg-gray-800/70" />
        <div className="h-8 flex-1 rounded-xl bg-gray-100 dark:bg-gray-800/70" />
        <div className="h-8 flex-1 rounded-xl bg-gray-100 dark:bg-gray-800/70" />
      </div>
    </div>
    {[0, 1].map((idx) => (
      <div
        key={idx}
        className="bg-white dark:bg-[#1c1c1e] rounded-2xl p-4 shadow-sm border border-gray-100 dark:border-gray-800 space-y-3 animate-pulse"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-gray-800" />
          <div className="space-y-2 flex-1">
            <div className="h-3.5 w-32 rounded bg-gray-200 dark:bg-gray-800" />
            <div className="h-2.5 w-20 rounded bg-gray-100 dark:bg-gray-800/70" />
          </div>
        </div>
        <div className="space-y-2">
          <div className="h-3 w-full rounded bg-gray-100 dark:bg-gray-800/70" />
          <div className="h-3 w-4/5 rounded bg-gray-100 dark:bg-gray-800/70" />
        </div>
        <div className="h-52 w-full rounded-xl bg-gray-100 dark:bg-gray-800/60" />
      </div>
    ))}
  </div>
);

// Preload helper for secondary lazy routes on hover/pointer-down
export const preloadAppRoute = (route: string) => {
  const clean = route.replace(/^\//, '').split('/')[0];
  switch (clean) {
    case 'messages': import('@/pages/Messages'); break;
    case 'friends': import('@/pages/Friends'); break;
    case 'profile': import('@/pages/Profile'); break;
    case 'notifications': import('@/pages/Notifications'); break;
    case 'create-post': import('@/pages/CreatePost'); break;
    case 'lab': import('@/pages/Lab'); break;
    case 'cinema': import('@/pages/Cinema'); break;
    case 'settings': import('@/pages/Settings'); break;
    case 'login': import('@/pages/Login'); break;
    case 'register': import('@/pages/Register'); break;
    case 'reels': import('@/pages/Reels'); break;
    case 'meet': import('@/pages/Meet'); break;
    case 'features':
    case 'nexto':
    case 'about':
      import('@/pages/Features');
      break;
    case 'child-safety': import('@/pages/ChildSafety'); break;
    case 'privacy-policy': import('@/pages/PrivacyPolicy'); break;
    case 'file-opener': import('@/pages/FileOpener'); break;
  }
};
if (typeof window !== 'undefined') {
  (window as any).__preloadAppRoute = preloadAppRoute;
}

const ROUTE_SEO_META: Array<{
  match: (path: string) => boolean;
  title: string;
  description: string;
  canonicalPath: (path: string) => string;
}> = [
  {
    match: (p) => p === '/',
    title: 'Next (Nexto) – High-Tech Social Media, Lab, Cinema & Meet',
    description: 'Official Next (Nexto) platform at next-nexto.vercel.app. Explore Lab, Nexto AI, Friends, Inbox, Cinema watch parties, and encrypted P2P Meet 100% free.',
    canonicalPath: () => '/',
  },
  {
    match: (p) => p.startsWith('/islamic') || p.startsWith('/lab/islamic'),
    title: 'Islamic Companion | Next Lab',
    description: 'Ad-free 5 daily prayer times, Azan alerts, Qibla direction, and daily prayer completion tracker.',
    canonicalPath: () => '/lab/islamic',
  },
  {
    match: (p) => p.startsWith('/lab'),
    title: 'Lab | Next – Code Runner, Free E-Books & Studio',
    description: 'Explore Next Lab: offline HTML/CSS/JS code runner, free Bangladesh e-books library, camera studio with filters, and board results.',
    canonicalPath: () => '/lab',
  },
  {
    match: (p) => p.startsWith('/features') || p.startsWith('/nexto') || p.startsWith('/about'),
    title: 'Nexto AI & Core Features | Next',
    description: 'Discover Nexto AI, Sylheti AI, synchronized Cinema watch parties, encrypted Meet, real-time Messenger, and 100% free Cambridge IELTS on Next.',
    canonicalPath: () => '/features',
  },
  {
    match: (p) => p.startsWith('/friends'),
    title: 'Friends | Next',
    description: 'Find and connect with friends, creators, and communities across the Next social network.',
    canonicalPath: () => '/friends',
  },
  {
    match: (p) => p.startsWith('/messages'),
    title: 'Inbox | Next Messenger',
    description: 'Chat in real time with live keystroke typing, voice messages, and view-once private notes on Next Inbox.',
    canonicalPath: () => '/messages',
  },
  {
    match: (p) => p.startsWith('/cinema'),
    title: 'Cinema | Next Watch Party',
    description: 'Watch YouTube videos and movies together in real-time sync with integrated voice and video calls on Next Cinema.',
    canonicalPath: () => '/cinema',
  },
  {
    match: (p) => p.startsWith('/meet'),
    title: 'Meet | Next Encrypted Video Calls',
    description: 'Start or join private peer-to-peer encrypted audio and video meetings with zero central server storage on Next Meet.',
    canonicalPath: () => '/meet',
  },
  {
    match: (p) => p.startsWith('/reels'),
    title: 'Reels | Next',
    description: 'Watch and share short vertical videos and reels on Next.',
    canonicalPath: () => '/reels',
  },
  {
    match: (p) => p.startsWith('/child-safety'),
    title: 'Child Safety Policy | Next',
    description: 'Learn about Next child safety standards, anti-NSFW AI protection, and community moderation policies.',
    canonicalPath: () => '/child-safety',
  },
  {
    match: (p) => p === '/login',
    title: 'Log In | Next',
    description: 'Sign in to your Next account to access your feed, Inbox, Friends, Cinema, Meet, and Lab.',
    canonicalPath: () => '/login',
  },
  {
    match: (p) => p === '/register',
    title: 'Create Account | Next',
    description: 'Join Next for free to connect with friends, watch Cinema together, and use Nexto AI.',
    canonicalPath: () => '/register',
  },
  {
    match: (p) => p.startsWith('/sso/') || p === '/oauth/authorize' || p === '/authorize',
    title: 'Continue with Next | SSO Authorize',
    description: 'Sign in with your Next account to authorize Nexto AI.',
    canonicalPath: () => '/sso/authorize',
  },
  {
    match: (p) => p.startsWith('/file-opener'),
    title: 'Universal File Opener | Next',
    description: 'Open MKV, MP4, audio, ZIP archives, CSV spreadsheets, JSON, code, logs, PDFs, and images offline inside Next.',
    canonicalPath: () => '/file-opener',
  },
];

const RouteSeo: React.FC = () => {
  const { pathname } = useLocation();

  useEffect(() => {
    const base = 'https://next-nexto.vercel.app';
    const matched = ROUTE_SEO_META.find((r) => r.match(pathname));
    const title = matched ? matched.title : 'Next (Nexto) – High-Tech Social Media, Lab, Cinema & Meet';
    const description = matched
      ? matched.description
      : 'Official Next (Nexto) platform at next-nexto.vercel.app. Explore Lab, Nexto AI, Friends, Inbox, Cinema watch parties, and encrypted P2P Meet 100% free.';
    const canonicalUrl = `${base}${matched ? matched.canonicalPath(pathname) : (pathname || '/')}`;

    document.title = title;

    const setMeta = (selector: string, attr: 'name' | 'property', key: string, content: string) => {
      let el = document.querySelector(selector) as HTMLMetaElement | null;
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
    };

    setMeta('meta[name="title"]', 'name', 'title', title);
    setMeta('meta[name="description"]', 'name', 'description', description);
    setMeta('meta[property="og:title"]', 'property', 'og:title', title);
    setMeta('meta[property="og:description"]', 'property', 'og:description', description);
    setMeta('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
    setMeta('meta[name="twitter:title"]', 'name', 'twitter:title', title);
    setMeta('meta[name="twitter:description"]', 'name', 'twitter:description', description);

    let canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', canonicalUrl);
  }, [pathname]);

  return null;
};

import { useGlobalStore } from '@/store/useGlobalStore';
import { AuthContext, AuthContextType, ThemeContext, ThemeContextType, useAuth, useTheme } from '@/contexts/AuthContext';

const AppLayout: React.FC = () => {
  const { currentUser, setCurrentUser } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const isSsoPage =
    location.pathname === '/sso' ||
    location.pathname.startsWith('/sso/') ||
    location.pathname === '/oauth/authorize' ||
    location.pathname === '/auth/authorize' ||
    location.pathname === '/auth/sso' ||
    location.pathname === '/authorize';
  const isAuthPage =
    location.pathname === '/login' ||
    location.pathname === '/register' ||
    location.pathname === '/auth/native-google' ||
    isSsoPage;
  const isMessages = location.pathname.startsWith('/messages');
  const isCinema = location.pathname.startsWith('/cinema');
  const isMeet = location.pathname.startsWith('/meet');
  const isLockedViewportPage = isMessages || isCinema || isMeet;
  const isChatOpen = useGlobalStore(state => state.isChatOpen);
  const setIsChatOpen = useGlobalStore(state => state.setIsChatOpen);
  const isAuthModalOpen = useGlobalStore(state => state.isAuthModalOpen);

  useEffect(() => {
    if (isAuthPage) {
      useGlobalStore.getState().closeAuthModal();
    }
    if (typeof window !== 'undefined' && (window as any).AndroidApp) {
      const keepOn = ['/meet', '/reels', '/cinema'].some((p) => location.pathname.startsWith(p));
      const isReels = location.pathname.startsWith('/reels');
      const isFileOpener = location.pathname.startsWith('/file-opener');
      const isIslamicRoute = location.pathname.startsWith('/islamic') || location.pathname.startsWith('/lab/islamic');
      const isDark = document.documentElement.classList.contains('dark');
      import('@/services/androidNativeBridge').then(({ setAndroidSystemUi, setAndroidPipEligible, setAndroidAdContext }) => {
        setAndroidSystemUi({
          statusBarColor: isCinema || isMeet ? '#000000' : isDark ? '#0b0f19' : '#FFFFFF',
          darkIcons: !isDark && !isCinema && !isMeet,
          keepScreenOn: keepOn,
        });
        setAndroidPipEligible(Boolean(isCinema || isMeet));
        setAndroidAdContext({
          route: location.pathname,
          isTyping: isAuthPage,
          isMediaPlaying: isReels || isCinema,
          isCallActive: isMeet,
          suppressBanner: isIslamicRoute || isMessages || isReels || isCinema || isMeet || isFileOpener || isAuthPage,
          suppressFullscreenAds: isIslamicRoute || isMessages || isReels || isCinema || isMeet || isFileOpener || isAuthPage,
        });
      }).catch(() => {});
    }
  }, [isAuthPage, location.pathname, isMessages, isCinema, isMeet]);

  // Catch Chrome/browser Google OAuth callbacks even if Android killed the WebView in the background
  useEffect(() => {
    if (typeof window === 'undefined' || !(window as any).AndroidApp) return;
    let dispose: (() => void) | undefined;
    let cancelled = false;
    import('@/lib/nativeGoogleAuth')
      .then(({ installGlobalNativeGoogleAuthListener }) => {
        if (cancelled) return;
        dispose = installGlobalNativeGoogleAuthListener(setCurrentUser, (signedInUser, returnTo) => {
          toast.success(`Signed in successfully! Welcome, ${signedInUser.display_name || signedInUser.username || 'friend'}`);
          const target = returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '';
          if (target && (location.pathname === '/login' || location.pathname === '/register' || target !== `${location.pathname}${location.search}`)) {
            navigate(target, { replace: true });
          } else if (location.pathname === '/login' || location.pathname === '/register') {
            navigate('/', { replace: true });
          }
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [setCurrentUser, navigate, location.pathname]);

  // Global keyboard / input focus guard so AdMob banner & fullscreen ads never interrupt typing anywhere
  useEffect(() => {
    if (typeof window === 'undefined' || !(window as any).AndroidApp) return;
    let blurTimer: number | null = null;
    const isEditable = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable;
    };
    const pushFocusState = (typing: boolean) => {
      const isIslamicRoute = location.pathname.startsWith('/islamic') || location.pathname.startsWith('/lab/islamic');
      import('@/services/androidNativeBridge').then(({ setAndroidAdContext }) => {
        setAndroidAdContext({
          route: location.pathname,
          isTyping: typing,
          isMediaPlaying: location.pathname.startsWith('/reels') || location.pathname.startsWith('/cinema'),
          isCallActive: location.pathname.startsWith('/meet'),
          suppressBanner: isIslamicRoute || typing || isMessages || isCinema || isMeet,
          suppressFullscreenAds: isIslamicRoute || typing || isMessages || isCinema || isMeet,
        });
      }).catch(() => {});
    };
    const onFocusIn = (e: FocusEvent) => {
      if (isEditable(e.target)) {
        if (blurTimer) { clearTimeout(blurTimer); blurTimer = null; }
        pushFocusState(true);
      }
    };
    const onFocusOut = () => {
      if (blurTimer) clearTimeout(blurTimer);
      blurTimer = window.setTimeout(() => {
        if (!isEditable(document.activeElement)) {
          pushFocusState(false);
        }
      }, 450);
    };
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    return () => {
      if (blurTimer) clearTimeout(blurTimer);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
    };
  }, [location.pathname, isMessages, isCinema, isMeet]);

  useEffect(() => {
    const onShared = () => {
      if (!location.pathname.startsWith('/create-post')) {
        navigate('/create-post');
      }
    };
    const onOpenedFile = () => {
      if (!location.pathname.startsWith('/file-opener')) {
        navigate('/file-opener');
      }
    };
    window.addEventListener('next_shared_content', onShared);
    window.addEventListener('next_opened_file', onOpenedFile);
    return () => {
      window.removeEventListener('next_shared_content', onShared);
      window.removeEventListener('next_opened_file', onOpenedFile);
    };
  }, [location.pathname, navigate]);

  // Progressive on-device warm-up AFTER initial UI paints: silently preloads core tabs (Friends, Inbox, Notifications, Profile)
  // so once downloaded once they stay in SW Cache Storage and open instantaneously without blocking first paint.
  useEffect(() => {
    if (typeof window === 'undefined' || isAuthPage) return;
    const conn = (navigator as any).connection;
    if (conn?.saveData || safeLocalGet('next_media_savedata') === 'true') return;

    let cancelled = false;
    const timers: number[] = [];

    const warmQueue = currentUser?.id
      ? [
          ...(window.innerWidth >= 1024 ? ['sidebar'] : []),
          'friends',
          'messages',
          'notifications',
          'profile',
        ]
      : ['features', 'lab'];

    const startWarmup = () => {
      warmQueue.forEach((target, idx) => {
        const t = window.setTimeout(() => {
          if (cancelled) return;
          if (target === 'sidebar') {
            import('@/components/Sidebar').catch(() => {});
          } else {
            preloadAppRoute(target);
          }
        }, idx * 350);
        timers.push(t);
      });
    };

    const kickoff = window.setTimeout(() => {
      if (cancelled) return;
      if ('requestIdleCallback' in window) {
        (window as any).requestIdleCallback(() => {
          if (!cancelled) startWarmup();
        }, { timeout: 2000 });
      } else {
        startWarmup();
      }
    }, 1800);

    return () => {
      cancelled = true;
      clearTimeout(kickoff);
      timers.forEach((t) => clearTimeout(t));
    };
  }, [currentUser?.id, isAuthPage]);

  // Global navigator for push notification clicks & Android native bridge
  useEffect(() => {
    const navigateToAppUrl = (rawUrl: string) => {
      const target = normalizeAppRoute(rawUrl);
      const chatUid = extractChatUserIdFromTarget(target);
      const hasLiveProposal = target.includes('liveProposal=1');
      if (chatUid && hasLiveProposal) {
        useGlobalStore.getState().setPendingLiveProposal({
          senderId: chatUid,
          senderName: 'Friend',
          timestamp: Date.now()
        });
      }
      navigate(target);
      if (chatUid) {
        window.dispatchEvent(new CustomEvent('open_chat_direct', { detail: { userId: chatUid, liveProposal: hasLiveProposal } }));
      }
    };
    (window as any).__appNavigate = navigateToAppUrl;
    return () => {
      delete (window as any).__appNavigate;
    };
  }, [navigate]);

  // Handle messages from service worker (e.g. notificationclick navigation)
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      const handleSwMsg = (event: MessageEvent) => {
        if (event.data?.type === 'NAVIGATE' && event.data?.url) {
          const target = normalizeAppRoute(event.data.url);
          const chatUid = extractChatUserIdFromTarget(target);
          const hasLiveProposal = target.includes('liveProposal=1');
          if (chatUid && hasLiveProposal) {
            useGlobalStore.getState().setPendingLiveProposal({
              senderId: chatUid,
              senderName: 'Friend',
              timestamp: Date.now()
            });
          }
          navigate(target);
          if (chatUid) {
            window.dispatchEvent(new CustomEvent('open_chat_direct', { detail: { userId: chatUid, liveProposal: hasLiveProposal } }));
          }
        }
      };
      navigator.serviceWorker.addEventListener('message', handleSwMsg);
      return () => {
        navigator.serviceWorker.removeEventListener('message', handleSwMsg);
      };
    }
  }, [navigate]);

  // Foreground FCM message listener (deferred after initial UI render)
  useEffect(() => {
    let unsubForeground: any;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      import('@/services/notificationService').then(({
        listenForegroundMessages,
        playNotificationSound,
        showInAppNotificationToast,
        isMessageAlertsEnabled,
        isMentionAlertsEnabled,
      }) => {
        if (cancelled) return;
        listenForegroundMessages((payload) => {
          const senderId = payload.data?.sender_id;
          const msgType = payload.data?.type;
          if (msgType === 'message' && (!isMessageAlertsEnabled() || (senderId && isChatMuted(senderId)))) return;
          if (msgType === 'mention' && !isMentionAlertsEnabled()) return;

          if (msgType === 'cancel_call') {
            const cancelCode = payload.data?.room_code || '';
            useGlobalStore.getState().clearIncomingCallPopup(cancelCode || undefined);
            import('@/services/androidNativeBridge').then(({ dismissAndroidIncomingCall }) => {
              dismissAndroidIncomingCall();
            }).catch(() => {});
            window.dispatchEvent(new CustomEvent('NEXT_CALL_SIGNAL', {
              detail: { type: 'CANCEL_CALL', room_code: cancelCode, sender_id: senderId }
            }));
            return;
          }

          if (msgType === 'incoming_call' && payload.data?.room_code) {
            const roomCode = String(payload.data.room_code);
            const callType: 'AUDIO' | 'VIDEO' = payload.data?.call_type === 'VIDEO' ? 'VIDEO' : 'AUDIO';
            const callerName = String(payload.data?.sender_name || payload.notification?.title || payload.data?.title || 'Incoming Call');
            const callerAvatar = String(payload.data?.sender_avatar || '');
            const callUrl = `/meet?code=${encodeURIComponent(roomCode)}&autoAccept=1&call=${callType}${
              senderId ? `&caller=${encodeURIComponent(senderId)}` : ''
            }${callerName ? `&callerName=${encodeURIComponent(callerName)}` : ''}`;

            safeSessionSet(`meet_call_target_${roomCode}`, JSON.stringify({
              id: senderId || '',
              name: callerName,
              avatar: callerAvatar,
            }));

            import('@/services/androidNativeBridge').then(({ triggerAndroidIncomingCall }) => {
              triggerAndroidIncomingCall({
                callerId: senderId || '',
                callerName,
                callType,
                callerAvatar,
                roomUrl: callUrl,
                roomCode,
              });
            }).catch(() => {});

            const alreadyInMeetRoom =
              typeof window !== 'undefined' &&
              window.location.pathname.startsWith('/meet') &&
              window.location.search.toUpperCase().includes(roomCode.toUpperCase());

            if (!alreadyInMeetRoom) {
              useGlobalStore.getState().setIncomingCallPopup({
                roomCode,
                callerId: senderId || '',
                callerName,
                callerAvatar,
                callType,
                url: callUrl,
                timestamp: Date.now(),
              });
            }
            return;
          }

          const isLiveProposal = msgType === 'live_proposal' || payload.data?.action === 'LIVE_PROPOSAL_REQUEST';
          if (isLiveProposal && senderId) {
            useGlobalStore.getState().setPendingLiveProposal({
              senderId,
              senderName: payload.data?.sender_name || 'Friend',
              senderAvatar: payload.data?.sender_avatar,
              timestamp: Date.now()
            });
            window.dispatchEvent(new CustomEvent('P2P_SIGNAL', {
              detail: {
                peerId: senderId,
                data: {
                  type: 'LIVE_PROPOSAL_REQUEST',
                  sender_id: senderId,
                  sender_name: payload.data?.sender_name,
                  sender_avatar: payload.data?.sender_avatar
                }
              }
            }));
          }

          const defaultMsgUrl = senderId
            ? (isLiveProposal ? `/messages?user=${senderId}&liveProposal=1` : `/messages?user=${senderId}`)
            : '/';
          const targetUrl = normalizeAppRoute(
            payload.data?.url || (msgType === 'message' || isLiveProposal ? defaultMsgUrl : '/')
          );
          const title = payload.notification?.title || payload.data?.title || 'New Notification';
          const body = payload.notification?.body || payload.data?.body || 'You have a new message';

          const { isChatOpen, activeChatId } = useGlobalStore.getState();
          if ((msgType === 'message' || isLiveProposal) && isChatOpen && activeChatId === senderId) {
            playNotificationSound();
            return;
          }

          const dedupeKey = isLiveProposal && senderId
            ? `live_prop_${senderId}`
            : payload.data?.notif_id
            ? `msg_${payload.data.notif_id}`
            : (senderId ? `msg_fc_${senderId}_${body}` : undefined);

          showInAppNotificationToast({
            title,
            body,
            avatar: payload.data?.sender_avatar,
            url: targetUrl,
            type: msgType,
            senderId,
            dedupeKey
          });
        }).then(unsub => {
          if (cancelled && typeof unsub === 'function') {
            unsub();
          } else {
            unsubForeground = unsub;
          }
        });
      }).catch(() => {});
    }, 900);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (typeof unsubForeground === 'function') {
        unsubForeground();
      }
    };
  }, []);

  // Instant In-App Realtime Notification Listener (Sub-100ms delivery)
  useEffect(() => {
    if (!currentUser?.id) return;
    let channel: any;
    let cancelled = false;
    Promise.all([
      import('@/lib/supabase'),
      import('@/services/notificationService'),
    ]).then(([{ supabase }, notifSvc]) => {
      if (cancelled) return;
      channel = supabase.channel(`user_notifications_${currentUser.id}`)
        .on('broadcast', { event: 'IN_APP_NOTIFICATION' }, (event) => {
          const payload = event.payload;
          if (!payload) return;
          const { isChatOpen, activeChatId } = useGlobalStore.getState();
          const senderId = payload.data?.sender_id;
          const msgType = payload.data?.type;
          if (msgType === 'message' && (!notifSvc.isMessageAlertsEnabled() || (senderId && isChatMuted(senderId)))) return;
          if (msgType === 'mention' && !notifSvc.isMentionAlertsEnabled()) return;

          if (msgType === 'cancel_call') {
            const cancelCode = payload.data?.room_code || '';
            useGlobalStore.getState().clearIncomingCallPopup(cancelCode || undefined);
            import('@/services/androidNativeBridge').then(({ dismissAndroidIncomingCall }) => {
              dismissAndroidIncomingCall();
            }).catch(() => {});
            window.dispatchEvent(new CustomEvent('NEXT_CALL_SIGNAL', {
              detail: { type: 'CANCEL_CALL', room_code: cancelCode, sender_id: senderId }
            }));
            return;
          }

          if (msgType === 'incoming_call' && payload.data?.room_code) {
            const roomCode = String(payload.data.room_code);
            const callType: 'AUDIO' | 'VIDEO' = payload.data?.call_type === 'VIDEO' ? 'VIDEO' : 'AUDIO';
            const callerName = String(payload.data?.sender_name || payload.title || 'Incoming Call');
            const callerAvatar = String(payload.data?.sender_avatar || '');
            const callUrl = `/meet?code=${encodeURIComponent(roomCode)}&autoAccept=1&call=${callType}${
              senderId ? `&caller=${encodeURIComponent(senderId)}` : ''
            }${callerName ? `&callerName=${encodeURIComponent(callerName)}` : ''}`;

            safeSessionSet(`meet_call_target_${roomCode}`, JSON.stringify({
              id: senderId || '',
              name: callerName,
              avatar: callerAvatar,
            }));

            import('@/services/androidNativeBridge').then(({ triggerAndroidIncomingCall }) => {
              triggerAndroidIncomingCall({
                callerId: senderId || '',
                callerName,
                callType,
                callerAvatar,
                roomUrl: callUrl,
                roomCode,
              });
            }).catch(() => {});

            const alreadyInMeetRoom =
              typeof window !== 'undefined' &&
              window.location.pathname.startsWith('/meet') &&
              window.location.search.toUpperCase().includes(roomCode.toUpperCase());

            if (!alreadyInMeetRoom) {
              useGlobalStore.getState().setIncomingCallPopup({
                roomCode,
                callerId: senderId || '',
                callerName,
                callerAvatar,
                callType,
                url: callUrl,
                timestamp: Date.now(),
              });
            }
            return;
          }

          const isLiveProposal = msgType === 'live_proposal' || payload.data?.action === 'LIVE_PROPOSAL_REQUEST';
          if (isLiveProposal && senderId) {
            useGlobalStore.getState().setPendingLiveProposal({
              senderId,
              senderName: payload.data?.sender_name || 'Friend',
              senderAvatar: payload.data?.sender_avatar,
              timestamp: Date.now()
            });
            window.dispatchEvent(new CustomEvent('P2P_SIGNAL', {
              detail: {
                peerId: senderId,
                data: {
                  type: 'LIVE_PROPOSAL_REQUEST',
                  sender_id: senderId,
                  sender_name: payload.data?.sender_name,
                  sender_avatar: payload.data?.sender_avatar
                }
              }
            }));
          }

          if ((msgType === 'message' || isLiveProposal) && isChatOpen && activeChatId === senderId) {
            notifSvc.playNotificationSound();
            return;
          }
          const defaultUrl = senderId
            ? (isLiveProposal ? `/messages?user=${senderId}&liveProposal=1` : `/messages?user=${senderId}`)
            : '/';
          const targetUrl = normalizeAppRoute(payload.data?.url || defaultUrl);
          const dedupeKey = isLiveProposal && senderId
            ? `live_prop_${senderId}`
            : payload.data?.notif_id
            ? `msg_${payload.data.notif_id}`
            : (senderId ? `msg_bc_${senderId}_${payload.body || ''}` : undefined);

          notifSvc.showInAppNotificationToast({
            title: payload.title || 'New Notification',
            body: payload.body || 'You received a notification',
            avatar: payload.data?.sender_avatar,
            url: targetUrl,
            type: msgType,
            senderId,
            dedupeKey
          });
        })
        .on('broadcast', { event: 'LIVE_PROPOSAL_SIGNAL' }, (event) => {
          const payload = event.payload;
          if (!payload || !payload.sender_id) return;

          if (payload.type === 'LIVE_PROPOSAL_REQUEST') {
            useGlobalStore.getState().setPendingLiveProposal({
              senderId: payload.sender_id,
              senderName: payload.sender_name || 'Friend',
              senderAvatar: payload.sender_avatar,
              timestamp: Date.now()
            });
          } else if (
            payload.type === 'LIVE_PROPOSAL_CANCEL' ||
            payload.type === 'LIVE_PROPOSAL_REJECTED' ||
            payload.type === 'LIVE_PROPOSAL_ACCEPTED' ||
            payload.type === 'LIVE_STOP'
          ) {
            useGlobalStore.getState().clearPendingLiveProposal(payload.sender_id);
          }

          // Dispatch locally so Messages.tsx immediately catches the proposal / cancel / accept / reject
          window.dispatchEvent(new CustomEvent('P2P_SIGNAL', {
            detail: { peerId: payload.sender_id, data: payload }
          }));

          if (payload.type === 'LIVE_PROPOSAL_REQUEST') {
            const { isChatOpen, activeChatId } = useGlobalStore.getState();
            if (!isChatOpen || activeChatId !== payload.sender_id) {
              notifSvc.showInAppNotificationToast({
                title: '⚡ Live Typing Request',
                body: `${payload.sender_name || 'A friend'} wants to start Live Typing! Tap to accept.`,
                avatar: payload.sender_avatar,
                url: `/messages?user=${payload.sender_id}&liveProposal=1`,
                type: 'live_proposal',
                senderId: payload.sender_id,
                dedupeKey: `live_prop_${payload.sender_id}`
              });
            }
          }
        })
        .on('broadcast', { event: 'CALL_SIGNAL' }, (event) => {
          const payload = event.payload;
          if (!payload) return;
          if (payload.type === 'CANCEL_CALL') {
            useGlobalStore.getState().clearIncomingCallPopup(payload.room_code || undefined);
            import('@/services/androidNativeBridge').then(({ dismissAndroidIncomingCall }) => {
              dismissAndroidIncomingCall();
            }).catch(() => {});
          }
          window.dispatchEvent(new CustomEvent('NEXT_CALL_SIGNAL', { detail: payload }));
        })
        .subscribe();
    }).catch(() => {});

    return () => {
      cancelled = true;
      if (channel) {
        import('@/lib/supabase').then(({ supabase }) => {
          supabase.removeChannel(channel);
        }).catch(() => {});
      }
    };
  }, [currentUser?.id]);

  // Automatically reset isChatOpen if user navigates away from messages
  useEffect(() => {
    if (!isMessages && isChatOpen) {
      setIsChatOpen(false);
    }
  }, [isMessages, isChatOpen, setIsChatOpen]);

  // Hide bottom controls ONLY when inside messages AND an active conversation is open
  const shouldHideBottomNav = isMessages && isChatOpen;

  const [touchStart, setTouchStart] = useState<{ x: number, y: number } | null>(null);

  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const [viewportHeight, setViewportHeight] = useState<string | number>('100dvh');

  useEffect(() => {
    const initialHeight = window.innerHeight;
    
    const handleResize = () => {
      let keyboardOpen = false;
      
      if (window.visualViewport) {
        setViewportHeight(window.visualViewport.height);
      } else {
        setViewportHeight(window.innerHeight);
      }
      
      // Check window shrink (Android)
      if (window.innerHeight < initialHeight * 0.8) {
        keyboardOpen = true;
      }
      
      // Check visual viewport (iOS)
      if (window.visualViewport) {
        const offset = Math.max(0, window.innerHeight - window.visualViewport.height - window.visualViewport.pageTop);
        if (offset > 50) {
          keyboardOpen = true;
        }
      }
      
      setIsKeyboardOpen(keyboardOpen);
    };
    
    handleResize();
    
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', handleResize);
      window.visualViewport.addEventListener('scroll', handleResize);
    }
    window.addEventListener('resize', handleResize);
    
    return () => {
      if (window.visualViewport) {
        window.visualViewport.removeEventListener('resize', handleResize);
        window.visualViewport.removeEventListener('scroll', handleResize);
      }
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  const queryClient = useQueryClient();
  const mainRef = useRef<HTMLElement>(null);
  const [pullProgress, setPullProgress] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const pullProgressRef = useRef(0);

  const onTouchStart = (e: React.TouchEvent) => {
    const el = e.target as HTMLElement | null;
    if (el && el.closest('nav, aside, a, button, input, textarea, select, [role="button"]')) {
      setTouchStart(null);
      return;
    }
    setTouchStart({ x: e.touches[0].clientX, y: e.touches[0].clientY });
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (!touchStart || isRefreshing || isCinema || isMeet) return;
    
    let target = e.target as HTMLElement | null;
    let hasScrolledParent = false;
    let inChatArea = false;
    
    while (target && target !== document.body) {
      if (target.id === 'chat-messages' || target.id === 'cinema-chat-container') {
        inChatArea = true;
      }
      if (target.scrollTop > 0) {
        hasScrolledParent = true;
      }
      target = target.parentElement;
    }

    if (inChatArea || hasScrolledParent) return;

    // For non-locked pages, also check mainEl
    const mainEl = mainRef.current;
    if (!isLockedViewportPage && (!mainEl || mainEl.scrollTop > 0)) return;

    const currentX = e.touches[0].clientX;
    const currentY = e.touches[0].clientY;
    const distanceY = currentY - touchStart.y;
    const distanceX = Math.abs(currentX - touchStart.x);
    
    // Engage pull-to-refresh only on deliberate vertical downward drag (prevents jitter & per-frame re-renders during scroll)
    if (distanceY > 24 && distanceY > distanceX * 1.5) {
      const raw = Math.min((distanceY - 24) / 130, 1);
      const quantized = Math.round(raw * 10) / 10;
      if (quantized !== pullProgressRef.current) {
        pullProgressRef.current = quantized;
        setPullProgress(quantized);
      }
    } else if (pullProgressRef.current !== 0) {
      pullProgressRef.current = 0;
      setPullProgress(0);
    }
  };

  const onTouchEnd = async (e: React.TouchEvent) => {
    if (!touchStart) return;
    
    const touchEnd = { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
    const distanceX = touchStart.x - touchEnd.x;
    const distanceY = Math.abs(touchStart.y - touchEnd.y);

    // Pull to refresh trigger
    if (pullProgressRef.current > 0.8 && !isRefreshing) {
      setIsRefreshing(true);
      try {
        await queryClient.refetchQueries();
      } finally {
        setIsRefreshing(false);
        pullProgressRef.current = 0;
        setPullProgress(0);
      }
    } else if (pullProgressRef.current !== 0) {
      pullProgressRef.current = 0;
      setPullProgress(0);
    }

    // Swipe sensitivity thresholds - stricter to avoid accidental swipes when scrolling down
    const isHorizontalSwipe = Math.abs(distanceX) > 120 && distanceY < 40;
    
    if (isHorizontalSwipe) {
      handleSwipe(distanceX > 0 ? 'left' : 'right');
    }
    setTouchStart(null);
  };

  // The order of swipeable tabs
  const tabs = ['/', '/friends', '/reels', '/notifications', '/messages'];

  const handleSwipe = (direction: 'left' | 'right') => {
     // Ignore swipe navigation inside messages/cinema/meet to avoid conflicts with chat & room controls
     const currentPath = location.pathname;
     if (currentPath.startsWith('/messages') || currentPath.startsWith('/cinema') || currentPath.startsWith('/meet')) return;

     let currentIndex = tabs.findIndex(tab => currentPath === tab || (tab !== '/' && currentPath.startsWith(tab)));
     
     if (currentIndex === -1) {
       if (currentPath === '/') currentIndex = 0;
       else return;
     }

     if (direction === 'left' && currentIndex < tabs.length - 1) { // Swipe Left -> Next Tab
        navigate(tabs[currentIndex + 1]);
     } else if (direction === 'right' && currentIndex > 0) { // Swipe Right -> Prev Tab
        navigate(tabs[currentIndex - 1]);
     }
  };

  return (
    <div 
      className="app-viewport-shell w-full bg-[#f0f2f5] dark:bg-[#000000] flex flex-col transition-colors duration-300 overflow-hidden" 
      style={isKeyboardOpen && typeof viewportHeight === 'number' ? { height: `${viewportHeight}px`, maxHeight: `${viewportHeight}px`, bottom: 'auto', paddingBottom: '0px' } : { paddingBottom: '0px' }}
    >
      <div 
        className="app-inner-shell flex w-full flex-1 min-h-0 max-h-full max-w-[1920px] mx-auto overflow-hidden relative"
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
      >
        {!isAuthPage && <Navbar />}
        {!isAuthPage && currentUser && (
          <div className="hidden lg:block xl:min-w-[300px] shrink-0 sticky top-14 h-[calc(100vh-3.5rem)] overflow-y-auto">
            <Suspense fallback={null}>
              <Sidebar />
            </Suspense>
          </div>
        )}
        <main 
          ref={mainRef}
          className={`h-full max-h-full min-h-0 w-full flex-1 min-w-0 relative ${!isAuthPage ? 'pt-14' : ''} ${
            isLockedViewportPage
              ? `flex flex-col overflow-hidden ${isCinema || isMeet ? 'bg-black' : 'bg-white dark:bg-black'} ${!isKeyboardOpen ? (!shouldHideBottomNav ? 'pb-16 lg:pb-0' : 'md:pb-16 lg:pb-0') : ''}`
              : 'block overflow-x-hidden overflow-y-auto scroll-container px-0 md:p-4 pb-24 lg:pb-6'
          }`}
        >
          {/* Pull to Refresh Indicator */}
          {(pullProgress > 0 || isRefreshing) && (
            <div 
              className="absolute top-14 left-0 w-full flex justify-center z-50 pointer-events-none transition-transform"
              style={{ transform: `translateY(${Math.min(pullProgress * 50, 50)}px)` }}
            >
              <div className="bg-white dark:bg-gray-800 rounded-full shadow-md p-2 flex items-center justify-center">
                {isRefreshing ? (
                   <Loader2 className="w-6 h-6 text-[#1877F2] animate-spin" />
                ) : (
                   <div 
                     className="w-6 h-6 border-2 border-[#1877F2] border-t-transparent rounded-full" 
                     style={{ transform: `rotate(${pullProgress * 360}deg)` }}
                   />
                )}
              </div>
            </div>
          )}

          <div className={isLockedViewportPage ? 'flex-1 w-full flex flex-col min-h-0 max-h-full overflow-hidden' : 'w-full'}>
          <Suspense fallback={<InitialPageSkeleton />}>
            <Routes>
              {/* Public & Guest-accessible Routes */}
              <Route path="/" element={<Feed />} />
              <Route path="/post/:id" element={<Feed />} />
              <Route path="/reels" element={<Reels />} />
              <Route path="/reels/:id" element={<Reels />} />
              <Route path="/lab" element={<Lab />} />
              <Route path="/lab/islamic" element={<Lab initialTab="islamic" />} />
              <Route path="/islamic" element={<Lab initialTab="islamic" />} />
              <Route path="/file-opener" element={<FileOpener />} />
              <Route path="/features" element={<Features />} />
              <Route path="/nexto" element={<Features />} />
              <Route path="/about" element={<Features />} />
              <Route path="/child-safety" element={<ChildSafety />} />
              <Route path="/privacy-policy" element={<PrivacyPolicy />} />
              <Route
                path="/profile"
                element={
                  currentUser ? (
                    <Navigate to={`/profile/${currentUser.username || currentUser.id}`} replace />
                  ) : (
                    <GuestLockedView
                      title="Your Profile"
                      description="Sign in or create an account to view your profile, posts, and friends."
                    />
                  )
                }
              />
              <Route path="/profile/:username" element={<Profile />} />

              {/* Auth & SSO Pages */}
              <Route
                path="/login"
                element={
                  !currentUser || location.search.includes('sso_reauth=1') ? (
                    <Login />
                  ) : (
                    <AuthRouteRedirect />
                  )
                }
              />
              <Route
                path="/register"
                element={
                  !currentUser || location.search.includes('sso_reauth=1') ? (
                    <Register />
                  ) : (
                    <AuthRouteRedirect />
                  )
                }
              />
              <Route path="/sso" element={<SsoAuthorize />} />
              <Route path="/sso/authorize" element={<SsoAuthorize />} />
              <Route path="/oauth/authorize" element={<SsoAuthorize />} />
              <Route path="/auth/authorize" element={<SsoAuthorize />} />
              <Route path="/auth/sso" element={<SsoAuthorize />} />
              <Route path="/authorize" element={<SsoAuthorize />} />
              <Route path="/auth/native-google" element={<NativeGoogleAuth />} />

              {/* Protected Features with Guest Locked View */}
              <Route 
                path="/messages" 
                element={currentUser ? <Messages /> : <GuestLockedView title="Next Messenger" description="Sign in to chat in real-time, connect with friends, and receive push notifications." />} 
              />
              <Route 
                path="/messages/:id" 
                element={currentUser ? <Messages /> : <GuestLockedView title="Next Messenger" description="Sign in to chat in real-time, connect with friends, and receive push notifications." />} 
              />
              <Route 
                path="/friends" 
                element={currentUser ? <Friends /> : <GuestLockedView title="Friends Network" description="Sign in to connect with friends, follow creators, and discover people." />} 
              />
              <Route 
                path="/notifications" 
                element={currentUser ? <Notifications /> : <GuestLockedView title="Notifications" description="Sign in to view likes, comments, and interactions on your posts." />} 
              />
              <Route 
                path="/create-post" 
                element={currentUser ? <CreatePost /> : <GuestLockedView title="Create Post" description="Sign in to publish posts, upload reels, and share your ideas." />} 
              />
              <Route 
                path="/cinema" 
                element={currentUser ? <Cinema /> : <GuestLockedView title="Next Cinema" description="Sign in to watch movies and YouTube videos together with friends." />} 
              />
              <Route 
                path="/cinema/:id" 
                element={currentUser ? <Cinema /> : <GuestLockedView title="Next Cinema" description="Sign in to watch movies and YouTube videos together with friends." />} 
              />
              <Route 
                path="/meet" 
                element={currentUser ? <Meet /> : <GuestLockedView title="Next Meet" description="Sign in to start or join voice and video meeting rooms." />} 
              />
              <Route 
                path="/meet/:id" 
                element={currentUser ? <Meet /> : <GuestLockedView title="Next Meet" description="Sign in to start or join voice and video meeting rooms." />} 
              />
              <Route path="/settings" element={currentUser ? <Settings /> : <Navigate to="/login" />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
          </div>
        </main>
      </div>
      {!isAuthPage && !isKeyboardOpen && (
        <div className={`fixed bottom-0 left-0 right-0 z-[100] lg:hidden ${shouldHideBottomNav ? 'hidden md:block' : ''}`}>
          <BottomNav />
        </div>
      )}
      {isAuthModalOpen && (
        <Suspense fallback={null}>
          <AuthBottomSheet />
        </Suspense>
      )}
      {currentUser && (
        <Suspense fallback={null}>
          <IncomingCallOverlay />
        </Suspense>
      )}
    </div>
  );
};

const App: React.FC = () => {
  useEffect(() => {
    let cleanupWakeLock: (() => void) | undefined;
    import('@/hooks/useWakeLock').then(({ useWakeLock: _ignored }) => {}).catch(() => {});
    const requestWake = async () => {
      try {
        const nav = navigator as any;
        if ('wakeLock' in nav) {
          const lock = await nav.wakeLock.request('screen');
          cleanupWakeLock = () => { try { lock?.release?.(); } catch (_) {} };
        }
      } catch (_) {}
    };
    const t = setTimeout(requestWake, 1500);
    return () => {
      clearTimeout(t);
      if (cleanupWakeLock) cleanupWakeLock();
    };
  }, []);

  useEffect(() => {
    // 1. STATIC BUILD VERSION TRACKING & SILENT STALE CACHE CLEANUP (already on fresh bundle, no extra reload needed)
    const isProd = Boolean((import.meta as any).env?.PROD);
    const currentVersion = String((import.meta as any).env?.VITE_BUILD_TIME || '');
    if (isProd && typeof window !== 'undefined' && currentVersion) {
      const storedVersion = safeLocalGet('app_build_version');
      if (storedVersion !== currentVersion) {
        safeLocalSet('app_build_version', currentVersion);
        if ('caches' in window && (window as any).caches) {
          (window as any).caches.keys().then((names: string[]) => {
            names.forEach((name) => {
              const isStaleVersionCache =
                (name.startsWith('next-html-shell-') || name.startsWith('next-assets-')) &&
                !name.endsWith(currentVersion);
              if (isStaleVersionCache || name.includes('precache') || name.includes('workbox')) {
                (window as any).caches.delete(name).catch(() => {});
              }
            });
          }).catch(() => {});
        }
        // Clear only transient feed snapshot on version upgrade while preserving user messages, conversations, friends, & auth
        if (storedVersion) {
          import('@/lib/dexie').then(({ localDB }) => {
            localDB.posts.clear().catch(() => {});
            localDB.feed_videos.clear().catch(() => {});
          }).catch(() => {});
        }
      }
    }
    if (isStandaloneMode()) {
      markPwaInstalled();
    }
  }, []);

  const reinstallLogoutPendingRef = useRef<boolean>(consumePendingReinstallLogout());

  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    if (reinstallLogoutPendingRef.current) return null;
    return safeGetStoredUser();
  });
  const [loadingAuth, setLoadingAuth] = useState(() => {
    if (reinstallLogoutPendingRef.current) return false;
    if (safeGetStoredUser()) return false;
    // Never block guests with a loading screen on public/auth/locked routes; only hold briefly on /settings redirect
    const initialPath = typeof window !== 'undefined' ? window.location.pathname : '/';
    return initialPath.startsWith('/settings');
  });

  const [robotBootReady, setRobotBootReady] = useState(false);

  const [darkMode, setDarkMode] = useState(() => {
    return safeLocalGet('next_media_theme') === 'dark';
  });

  const [desktopMode, setDesktopMode] = useState(() => {
    return safeLocalGet('next_media_desktop') === 'true';
  });

  const [nextoEnabled, setNextoEnabled] = useState(() => {
    const saved = safeLocalGet('next_media_nexto');
    return saved === null ? true : saved === 'true';
  });

  const [robotMode, setRobotModeState] = useState<NextoRobotMode>(() => {
    const saved = safeLocalGet('next_media_robot_mode');
    return saved === '2d' ? '2d' : DEFAULT_ROBOT_MODE;
  });

  const setRobotMode = (mode: NextoRobotMode) => {
    setRobotModeState(mode);
    safeLocalSet('next_media_robot_mode', mode);
  };

  const [robotSize, setRobotSizeState] = useState(() => {
    const saved = safeLocalGet('next_media_robot_size');
    return saved ? parseInt(saved, 10) : 80;
  });

  const setRobotSize = (size: number) => {
    setRobotSizeState(size);
    safeLocalSet('next_media_robot_size', String(size));
  };

  const [robotBrightness, setRobotBrightnessState] = useState(() => {
    const versionKey = 'next_media_robot_brightness_v3';
    const migrated = safeLocalGet(versionKey);
    const saved = safeLocalGet('next_media_robot_brightness');
    if (!migrated) {
      safeLocalSet(versionKey, '1');
      if (!saved || saved === '155') {
        safeLocalSet('next_media_robot_brightness', String(DEFAULT_ROBOT_BRIGHTNESS));
        return DEFAULT_ROBOT_BRIGHTNESS;
      }
    }
    const parsed = saved ? parseInt(saved, 10) : NaN;
    return Number.isFinite(parsed)
      ? Math.min(MAX_ROBOT_BRIGHTNESS, Math.max(MIN_ROBOT_BRIGHTNESS, parsed))
      : DEFAULT_ROBOT_BRIGHTNESS;
  });

  const setRobotBrightness = (brightness: number) => {
    const clamped = Math.min(MAX_ROBOT_BRIGHTNESS, Math.max(MIN_ROBOT_BRIGHTNESS, brightness));
    setRobotBrightnessState(clamped);
    safeLocalSet('next_media_robot_brightness', String(clamped));
    safeLocalSet('next_media_robot_brightness_v3', '1');
  };

  const [robotEmote, setRobotEmoteState] = useState<AnyNextoEmoteId>(() => {
    const saved = safeLocalGet('next_media_robot_emote');
    return isValidNextoEmote(saved) ? saved : DEFAULT_ROBOT_EMOTE;
  });

  const setRobotEmote = (emote: AnyNextoEmoteId) => {
    setRobotEmoteState(emote);
    safeLocalSet('next_media_robot_emote', emote);
  };

  const [robotEmoteEnabled, setRobotEmoteEnabledState] = useState(() => {
    const saved = safeLocalGet('next_media_robot_emote_enabled');
    return saved === null ? true : saved === 'true';
  });

  const setRobotEmoteEnabled = (enabled: boolean) => {
    setRobotEmoteEnabledState(enabled);
    safeLocalSet('next_media_robot_emote_enabled', String(enabled));
  };

  const [robotEmoteNonce, setRobotEmoteNonce] = useState(0);
  const triggerRobotEmote = () => setRobotEmoteNonce((n) => n + 1);

  const [bottomBarSize, setBottomBarSizeState] = useState<'small'|'medium'|'large'>(() => {
    return (safeLocalGet('next_media_bottombarsize') as 'small'|'medium'|'large') || 'medium';
  });
  const setBottomBarSize = (size: 'small'|'medium'|'large') => {
    setBottomBarSizeState(size);
    safeLocalSet('next_media_bottombarsize', size);
  };

  const [iconColor, setIconColorState] = useState(() => {
    return safeLocalGet('next_media_iconcolor') || '#1877F2';
  });
  const setIconColor = (color: string) => {
    setIconColorState(color);
    safeLocalSet('next_media_iconcolor', color);
  };

  const [autoplayVideos, setAutoplayVideosState] = useState(() => {
    const saved = safeLocalGet('next_media_autoplay');
    return saved === null ? true : saved === 'true';
  });
  const setAutoplayVideos = (val: boolean) => {
    setAutoplayVideosState(val);
    safeLocalSet('next_media_autoplay', String(val));
  };

  const [saveDataMode, setSaveDataModeState] = useState(() => {
    const saved = safeLocalGet('next_media_savedata');
    return saved === 'true';
  });
  const setSaveDataMode = (val: boolean) => {
    setSaveDataModeState(val);
    safeLocalSet('next_media_savedata', String(val));
  };

  const [highContrastMode, setHighContrastModeState] = useState(() => {
    const saved = safeLocalGet('next_media_highcontrast');
    return saved === 'true';
  });
  const setHighContrastMode = (val: boolean) => {
    setHighContrastModeState(val);
    safeLocalSet('next_media_highcontrast', String(val));
  };

  const [hapticFeedback, setHapticFeedbackState] = useState(() => {
    const saved = safeLocalGet('next_media_haptic');
    return saved === null ? true : saved === 'true';
  });
  const setHapticFeedback = (val: boolean) => {
    setHapticFeedbackState(val);
    safeLocalSet('next_media_haptic', String(val));
  };

  const [animationsEnabled, setAnimationsEnabledState] = useState(() => {
    const saved = safeLocalGet('next_media_animations');
    return saved === null ? true : saved === 'true';
  });
  const setAnimationsEnabled = (val: boolean) => {
    setAnimationsEnabledState(val);
    safeLocalSet('next_media_animations', String(val));
  };

  const [incognitoMode, setIncognitoModeState] = useState(() => {
    const saved = safeLocalGet('next_media_incognito');
    return saved === 'true';
  });
  const setIncognitoMode = (val: boolean) => {
    setIncognitoModeState(val);
    safeLocalSet('next_media_incognito', String(val));
  };

  const [soundEffects, setSoundEffectsState] = useState(() => {
    const saved = safeLocalGet('next_media_sound');
    return saved === 'true';
  });
  const setSoundEffects = (val: boolean) => {
    setSoundEffectsState(val);
    safeLocalSet('next_media_sound', String(val));
  };

  const [compactFeed, setCompactFeedState] = useState(() => {
    const saved = safeLocalGet('next_media_compactfeed');
    return saved === 'true';
  });
  const setCompactFeed = (val: boolean) => {
    setCompactFeedState(val);
    safeLocalSet('next_media_compactfeed', String(val));
  };

  const [showAllReels, setShowAllReelsState] = useState(() => {
    const saved = safeLocalGet('next_media_showallreels');
    return saved === 'true'; // Default is false to show only uploaded
  });
  const setShowAllReels = (val: boolean) => {
    setShowAllReelsState(val);
    safeLocalSet('next_media_showallreels', String(val));
  };

  const [autoLoginOnReinstall, setAutoLoginOnReinstallState] = useState<boolean>(() => {
    return isAutoLoginOnReinstallEnabled(); // Default is false (OFF)
  });
  const setAutoLoginOnReinstall = (val: boolean) => {
    setAutoLoginOnReinstallState(val);
    setAutoLoginOnReinstallEnabled(val);
  };

  const [textSize, setTextSizeState] = useState<'normal' | 'large' | 'extra-large'>(() => {
    const saved = safeLocalGet('next_media_textsize');
    return (saved === 'large' || saved === 'extra-large') ? saved : 'normal';
  });
  const setTextSize = (size: 'normal' | 'large' | 'extra-large') => {
    setTextSizeState(size);
    safeLocalSet('next_media_textsize', size);
  };

  const [messageAlerts, setMessageAlertsState] = useState<boolean>(() => {
    return safeLocalGet('next_media_msg_alerts') !== 'false';
  });
  const setMessageAlerts = (val: boolean) => {
    setMessageAlertsState(val);
    safeLocalSet('next_media_msg_alerts', String(val));
  };

  const [mentionAlerts, setMentionAlertsState] = useState<boolean>(() => {
    return safeLocalGet('next_media_mention_alerts') !== 'false';
  });
  const setMentionAlerts = (val: boolean) => {
    setMentionAlertsState(val);
    safeLocalSet('next_media_mention_alerts', String(val));
  };

  // Defer 3D Nexto Robot hydration until after initial interactive render so mobile/slow browsers load instantly
  useEffect(() => {
    if (!nextoEnabled) return;
    let cancelled = false;
    const enableRobot = () => {
      if (!cancelled) setRobotBootReady(true);
    };
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      const idleId = (window as any).requestIdleCallback(enableRobot, { timeout: 1200 });
      return () => {
        cancelled = true;
        if ('cancelIdleCallback' in window) {
          (window as any).cancelIdleCallback(idleId);
        }
      };
    }
    const timer = setTimeout(enableRobot, 900);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [nextoEnabled]);

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
      safeLocalSet('next_media_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      safeLocalSet('next_media_theme', 'light');
    }
    if (typeof window !== 'undefined' && (window as any).AndroidApp) {
      const p = window.location.pathname || '/';
      const keepOn = ['/meet', '/reels', '/cinema'].some((r) => p.startsWith(r));
      const forceBlack = p.startsWith('/cinema') || p.startsWith('/meet');
      import('@/services/androidNativeBridge').then(({ setAndroidSystemUi }) => {
        setAndroidSystemUi({
          statusBarColor: forceBlack ? '#000000' : darkMode ? '#0b0f19' : '#FFFFFF',
          darkIcons: !darkMode && !forceBlack,
          keepScreenOn: keepOn,
        });
      }).catch(() => {});
    }
  }, [darkMode]);

  useEffect(() => {
    document.documentElement.style.fontSize =
      textSize === 'extra-large' ? '19px' : textSize === 'large' ? '17.5px' : '16px';
  }, [textSize]);

  useEffect(() => {
    if (highContrastMode) {
      document.body.classList.add('high-contrast');
    } else {
      document.body.classList.remove('high-contrast');
    }
  }, [highContrastMode]);

  useEffect(() => {
    if (!animationsEnabled) {
      document.body.classList.add('no-animations');
    } else {
      document.body.classList.remove('no-animations');
    }
  }, [animationsEnabled]);

  useEffect(() => {
    let viewportMeta = document.querySelector('meta[name="viewport"]');
    if (!viewportMeta) {
      viewportMeta = document.createElement('meta');
      viewportMeta.setAttribute('name', 'viewport');
      document.head.appendChild(viewportMeta);
    }
    
    if (desktopMode) {
      viewportMeta.setAttribute('content', 'width=1024');
      safeLocalSet('next_media_desktop', 'true');
    } else {
      viewportMeta.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, interactive-widget=resizes-content');
      safeLocalSet('next_media_desktop', 'false');
    }
  }, [desktopMode]);

  const toggleDarkMode = () => {
    const newVal = !darkMode;
    setDarkMode(newVal);
    safeLocalSet('next_media_theme', newVal ? 'dark' : 'light');
    if (newVal) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  };

  const toggleDesktopMode = () => {
    const newVal = !desktopMode;
    setDesktopMode(newVal);
    safeLocalSet('next_media_desktop', String(newVal));
  };
  const toggleNexto = () => {
    const newVal = !nextoEnabled;
    setNextoEnabled(newVal);
    safeLocalSet('next_media_nexto', String(newVal));
  };

  const logout = async () => {
    try {
      const { clearAndroidNativeSession } = await import('@/services/androidNativeBridge');
      clearAndroidNativeSession();
    } catch {}
    try {
      const [{ auth }, { signOut }] = await Promise.all([
        import('@/lib/firebase'),
        import('firebase/auth'),
      ]);
      await signOut(auth);
    } catch (e) {
      console.error(e);
    }
    
    // Clear React Query cache
    const qc = (window as any).queryClient;
    if (qc) {
      qc.clear();
    }

    // Clear IndexedDB completely to remove all cached query data
    try {
      const idb = await import('idb-keyval');
      await idb.clear();
    } catch (err) {
      console.error("Error clearing idb:", err);
    }

    // Preserve critical settings and saved accounts safely
    const savedAccounts = safeLocalGet('next_saved_accounts');
    const theme = safeLocalGet('next_media_theme');
    const desktop = safeLocalGet('next_media_desktop');
    const nexto = safeLocalGet('next_media_nexto');
    const robotModeSaved = safeLocalGet('next_media_robot_mode');
    const robotSizeSaved = safeLocalGet('next_media_robot_size');
    const robotBrightnessSaved = safeLocalGet('next_media_robot_brightness');
    const robotEmoteSaved = safeLocalGet('next_media_robot_emote');
    const robotEmoteEnabledSaved = safeLocalGet('next_media_robot_emote_enabled');
    const keyboardHeight = safeLocalGet('saved_keyboard_height');
    const autoLoginReinstall = safeLocalGet(AUTO_LOGIN_REINSTALL_KEY);
    const pwaInstalled = safeLocalGet('next_pwa_installed');
    const savedTextSize = safeLocalGet('next_media_textsize');
    const savedMsgAlerts = safeLocalGet('next_media_msg_alerts');
    const savedMentionAlerts = safeLocalGet('next_media_mention_alerts');

    // Clear local storage and session storage
    try { localStorage.clear(); } catch (_) {}
    try { sessionStorage.clear(); } catch (_) {}

    // Restore preserved values
    if (savedAccounts) safeLocalSet('next_saved_accounts', savedAccounts);
    if (theme) safeLocalSet('next_media_theme', theme);
    if (desktop) safeLocalSet('next_media_desktop', desktop);
    if (nexto) safeLocalSet('next_media_nexto', nexto);
    if (robotModeSaved) safeLocalSet('next_media_robot_mode', robotModeSaved);
    if (robotSizeSaved) safeLocalSet('next_media_robot_size', robotSizeSaved);
    if (robotBrightnessSaved) safeLocalSet('next_media_robot_brightness', robotBrightnessSaved);
    if (robotEmoteSaved) safeLocalSet('next_media_robot_emote', robotEmoteSaved);
    if (robotEmoteEnabledSaved) safeLocalSet('next_media_robot_emote_enabled', robotEmoteEnabledSaved);
    if (keyboardHeight) safeLocalSet('saved_keyboard_height', keyboardHeight);
    if (autoLoginReinstall !== null) safeLocalSet(AUTO_LOGIN_REINSTALL_KEY, autoLoginReinstall);
    if (pwaInstalled !== null) safeLocalSet('next_pwa_installed', pwaInstalled);
    if (savedTextSize) safeLocalSet('next_media_textsize', savedTextSize);
    if (savedMsgAlerts !== null) safeLocalSet('next_media_msg_alerts', savedMsgAlerts);
    if (savedMentionAlerts !== null) safeLocalSet('next_media_mention_alerts', savedMentionAlerts);

    setCurrentUser(null);
    window.location.href = '/login';
  };

  useEffect(() => {
    if (!currentUser?.id) return;
    const { password: _removedPwd, ...cleanCurrentUser } = currentUser as any;
    safeLocalSet('next_media_user', JSON.stringify(cleanCurrentUser));
    useGlobalStore.getState().setCurrentUser(cleanCurrentUser);

    import('@/services/androidNativeBridge').then(({ syncAndroidWidgetUserProfile, syncAndroidAuthSession }) => {
      syncAndroidWidgetUserProfile(cleanCurrentUser);
      Promise.all([
        import('@/lib/clientAuth'),
        import('@/lib/firebase'),
      ]).then(([{ getFirebaseIdToken }, { auth, app }]) => {
        getFirebaseIdToken(2000, false).then((tok) => {
          if (tok) {
            syncAndroidAuthSession(tok, cleanCurrentUser, {
              refreshToken: auth.currentUser?.refreshToken || '',
              firebaseApiKey: String((app.options as any)?.apiKey || ''),
            });
          }
        }).catch(() => {});
      }).catch(() => {});
    }).catch(() => {});

    let cancelled = false;
    let backfillTimer: any;
    let unsubMessages: any;
    let unsubNotifs: any;

    // Defer push permissions, profile backfill, and realtime socket listeners until after initial UI paint
    const bootTimer = setTimeout(async () => {
      if (cancelled) return;
      try {
        const notifSvc = await import('@/services/notificationService');
        if (cancelled) return;
        notifSvc.flushPendingFCMToken(currentUser.id).catch(() => {});

        if ((window as any).AndroidApp && (typeof (window as any).AndroidApp.requestPushPermission === 'function' || typeof (window as any).AndroidApp.requestNotificationPermission === 'function')) {
          notifSvc.requestNotificationPermission();
        } else if (typeof window !== 'undefined' && 'Notification' in window) {
          if (Notification.permission === 'default') {
            setTimeout(() => {
              if (cancelled || Notification.permission !== 'default') return;
              toast('Enable Push Notifications', {
                description: 'Get real-time alerts for new messages and notifications.',
                action: {
                  label: 'Allow',
                  onClick: async () => {
                    await notifSvc.requestNotificationPermission();
                  }
                },
                duration: Infinity,
                id: 'notif-prompt'
              });
            }, 1500);
          } else if (Notification.permission === 'granted') {
            notifSvc.requestNotificationPermission();
          }
        }
      } catch (_) {}

      const syncKey = `supa_self_synced_${currentUser.id}`;
      if (!safeSessionGet(syncKey)) {
        safeSessionSet(syncKey, '1');
        backfillTimer = setTimeout(() => {
          import('@/lib/profileSync').then(({ syncProfileToSupabase, backfillPublicProfilesOnce }) => {
            syncProfileToSupabase(currentUser).catch(() => {});
            backfillPublicProfilesOnce().catch(() => {});
          }).catch(() => {});
        }, 3500);
      }

      import('@/lib/dexie').then(({ localDB }) => {
        localDB.open().then(() => {
          if (cancelled) return;
          unsubMessages = useGlobalStore.getState().initMessageListener(currentUser.id);
          unsubNotifs = useGlobalStore.getState().initNotificationListener(currentUser.id);

          if ((window as any).AndroidApp) {
            import('@/services/androidNativeBridge').then(({ syncAndroidWidgetChats, syncAndroidWidgetReels }) => {
              localDB.conversations.toArray().then((convs) => {
                if (Array.isArray(convs) && convs.length > 0) {
                  const sorted = [...convs]
                    .sort((a: any, b: any) => Number(b.updated_at || 0) - Number(a.updated_at || 0))
                    .map((c: any) => ({
                      ...c,
                      lastMessage: c.last_message || (c.last_message_text ? { content: c.last_message_text } : undefined),
                    }));
                  syncAndroidWidgetChats(sorted, {}, currentUser.id);
                }
              }).catch(() => {});

              localDB.feed_videos.limit(10).toArray().then((vids) => {
                if (Array.isArray(vids) && vids.length > 0) {
                  syncAndroidWidgetReels(vids);
                }
              }).catch(() => {});
            }).catch(() => {});
          }
        }).catch(console.warn);
      }).catch(() => {});
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(bootTimer);
      if (backfillTimer) clearTimeout(backfillTimer);
      if (unsubMessages) unsubMessages();
      if (unsubNotifs) unsubNotifs();
    };
  }, [currentUser?.id]);

  // Re-ask for notification permission on interactive feature routes if user ignored/forgot earlier (stops once granted)
  useEffect(() => {
    if (!currentUser?.id) return;
    const needsNotifRoute = ['/messages', '/friends', '/notifications', '/cinema', '/meet'].some((p) =>
      location.pathname.startsWith(p)
    );
    if (!needsNotifRoute) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      if (cancelled) return;
      try {
        const notifSvc = await import('@/services/notificationService');
        if (cancelled || notifSvc.hasNotificationPermissionGranted()) return;

        const bridge = (window as any).AndroidApp;
        if (bridge && (typeof bridge.requestPushPermission === 'function' || typeof bridge.requestNotificationPermission === 'function')) {
          await notifSvc.requestNotificationPermission();
          return;
        }

        if ('Notification' in window && Notification.permission === 'default') {
          toast('Enable Push Notifications', {
            description: 'Allow notifications so you never miss messages or calls.',
            action: {
              label: 'Allow',
              onClick: async () => {
                await notifSvc.requestNotificationPermission();
              }
            },
            duration: 12000,
            id: 'notif-prompt'
          });
        }
      } catch {}
    }, 600);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [currentUser?.id, location.pathname]);

  useEffect(() => {
    let unmounted = false;
    let unsubscribeAuth: (() => void) | null = null;
    (window as any).__NEXT_APP_MOUNTED = true;

    if (typeof window !== 'undefined' && (window as any).AndroidApp) {
      import('@/services/androidNativeBridge').then((bridge) => {
        (window as any).__nextNativeBridge = bridge;
        bridge.syncRemoteConfigToAndroid().catch(() => {});
      }).catch(() => {});
    }

    // Hard failsafe: never keep the router blocked on Loading Next... for more than 1.5s on slow BD carriers
    const authUnlockTimer = setTimeout(() => {
      if (!unmounted) {
        setLoadingAuth(false);
      }
    }, 1500);

    const handleReinstallForceLogout = () => {
      reinstallLogoutPendingRef.current = false;
      setCurrentUser(null);
      setLoadingAuth(false);
    };
    window.addEventListener('next_force_logout_reinstall', handleReinstallForceLogout);

    if (reinstallLogoutPendingRef.current && !isAutoLoginOnReinstallEnabled()) {
      enforceFreshLoginAfterReinstall().catch(() => {});
    }

    // Defer Firebase Auth SDK download until AFTER first UI page paints on cold guest visits!
    const storedUserExists = Boolean(safeGetStoredUser());
    const currentPath = typeof window !== 'undefined' ? window.location.pathname : '/';
    const needsAuthPromptly = storedUserExists || ['/login', '/register', '/settings', '/messages', '/cinema', '/meet', '/sso', '/oauth', '/auth', '/authorize'].some((p) => currentPath.startsWith(p));
    const authBootDelay = needsAuthPromptly ? 40 : 650;

    const authBootTimer = setTimeout(async () => {
      if (unmounted) return;
      try {
        const [{ auth, db }, { onAuthStateChanged, getRedirectResult }, { doc, getDoc, setDoc }] = await Promise.all([
          import('@/lib/firebase'),
          import('firebase/auth'),
          import('firebase/firestore'),
        ]);
        if (unmounted) return;

        const handleRedirectResult = async () => {
          try {
            const result = await withTimeout(getRedirectResult(auth), 4000, null as any);
            if (result && result.user) {
              const userDoc = await withTimeout(getDoc(doc(db, 'profiles', result.user.uid)), 3500, null as any);
              const { syncProfileToSupabase, ensureUniqueUsername, cacheUserInDexie } = await import('@/lib/profileSync');
              if (!userDoc || !userDoc.exists()) {
                const emailBase = result.user.email?.split('@')[0] || result.user.uid.substring(0, 8);
                const uniqueUsername = await withTimeout(ensureUniqueUsername(emailBase, result.user.uid), 2500, emailBase);
                const { generateBio } = await import('@/services/geminiService');
                const bio = await withTimeout(generateBio(uniqueUsername), 2500, 'Exploring Next.');
                const newProfile = {
                   username: uniqueUsername,
                   display_name: result.user.displayName || uniqueUsername,
                   email: result.user.email,
                   bio: bio,
                   avatar_url: result.user.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${uniqueUsername}`,
                   created_at: new Date().toISOString()
                };
                try {
                  await withTimeout(setDoc(doc(db, 'profiles', result.user.uid), newProfile), 3000, undefined as any);
                } catch (_) {}
                const fullProfile = { id: result.user.uid, ...newProfile };
                syncProfileToSupabase(fullProfile).catch(() => {});
                cacheUserInDexie(fullProfile).catch(() => {});
                if (!unmounted) setCurrentUser(fullProfile as any);
              } else {
                const existingProfile = { id: userDoc.id, ...userDoc.data() };
                syncProfileToSupabase(existingProfile).catch(() => {});
                cacheUserInDexie(existingProfile).catch(() => {});
                if (!unmounted) setCurrentUser(existingProfile as any);
              }
            }
          } catch (err) {
            console.error("Redirect auth error:", err);
          }
        };

        handleRedirectResult();

        unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
          if (reinstallLogoutPendingRef.current && !isAutoLoginOnReinstallEnabled()) {
             reinstallLogoutPendingRef.current = false;
             await enforceFreshLoginAfterReinstall();
             if (!unmounted) {
               setCurrentUser(null);
               setLoadingAuth(false);
             }
             return;
          }

          if (user) {
             fetchUserProfile(user.uid);
             user.getIdToken().then((tok) => {
               Promise.all([
                 import('@/services/androidNativeBridge'),
                 import('@/lib/firebase'),
               ]).then(([{ syncAndroidAuthSession }, { app }]) => {
                 syncAndroidAuthSession(tok, safeGetStoredUser() || { id: user.uid }, {
                   refreshToken: user.refreshToken || '',
                   firebaseApiKey: String((app.options as any)?.apiKey || ''),
                 });
               }).catch(() => {});
             }).catch(() => {});
          } else {
             const savedUser = safeGetStoredUser();
             if (savedUser) {
               setCurrentUser(savedUser);
             } else {
               setCurrentUser(null);
             }
             setLoadingAuth(false);
          }
        });
      } catch (err) {
        console.warn('Deferred Firebase Auth boot skipped/failed:', err);
        if (!unmounted) setLoadingAuth(false);
      }
    }, authBootDelay);

    if (typeof window !== 'undefined' && (window as any).AndroidApp) {
      import('@/services/androidNativeBridge').then(({ syncRemoteConfigToAndroid }) => {
        syncRemoteConfigToAndroid().catch(() => {});
      }).catch(() => {});
    }

    return () => {
      unmounted = true;
      clearTimeout(authUnlockTimer);
      clearTimeout(authBootTimer);
      window.removeEventListener('next_force_logout_reinstall', handleReinstallForceLogout);
      if (unsubscribeAuth) unsubscribeAuth();
    };
  }, []);

  const fetchUserProfile = async (userId: string) => {
    try {
      const [{ localDB, getBase64Image }, { syncProfileToSupabase, ensureUniqueUsername, fetchProfileSmart, cacheUserInDexie }] = await Promise.all([
        import('@/lib/dexie'),
        import('@/lib/profileSync'),
      ]);

      // 1. Strict Local-Lock Rule: Check Dexie first (with 1.5s safety timeout)
      const localUser = await withTimeout(localDB.users.get(userId), 1500, undefined);
      if (localUser) {
        console.log("Local-Lock: Loaded user from Dexie, blocking Firebase request.");
        setCurrentUser(localUser as any);
        setLoadingAuth(false);
        const syncKey = `supa_self_synced_${userId}`;
        if (!safeSessionGet(syncKey)) {
          safeSessionSet(syncKey, '1');
          syncProfileToSupabase(localUser).catch(() => {});
        }
        return;
      }

      // Immediately prefer Supabase smart fetch (backed by resilient proxy fallback!) first if Firestore stalls
      let data: any = await withTimeout(fetchProfileSmart(userId), 4500, null);

      const [{ auth, db }, { doc, getDoc }] = await Promise.all([
        import('@/lib/firebase'),
        import('firebase/firestore'),
      ]);

      if (!data) {
        for (let attempts = 0; attempts < 2; attempts++) {
          try {
            const userDoc = await withTimeout(getDoc(doc(db, 'profiles', userId)), 3000, null as any);
            if (userDoc && userDoc.exists()) {
              data = { id: userDoc.id, ...userDoc.data() };
              break;
            }
          } catch (dbErr) {
            console.warn("Firestore error during profile fetch:", dbErr);
            break;
          }
          await new Promise(resolve => setTimeout(resolve, 400));
        }
      }
        
      if (data) {
        syncProfileToSupabase(data).catch(() => {});

        const { password: _removedPwd, ...cachedCopy } = { ...data };
        if (typeof data.avatar_url === 'string' && data.avatar_url.startsWith('https://')) {
           (cachedCopy as any).remote_avatar_url = data.avatar_url;
        }
        if (cachedCopy.avatar_url) {
           cachedCopy.avatar_url = await withTimeout(getBase64Image(cachedCopy.avatar_url), 2500, cachedCopy.avatar_url);
        }
        
        cacheUserInDexie(cachedCopy).catch(() => {});

        setCurrentUser(cachedCopy as User);
        safeLocalSet('next_media_user', JSON.stringify(cachedCopy));
      } else {
        console.warn("Profile not found or DB unreachable. Falling back to local/auth data.");
        const parsedSaved = safeGetStoredUser();
        if (parsedSaved && parsedSaved.id === userId) {
          syncProfileToSupabase(parsedSaved).catch(() => {});
          setCurrentUser(parsedSaved);
          return;
        }
        if (auth.currentUser) {
          const emailBase = auth.currentUser.email?.split('@')[0] || userId.substring(0, 8);
          const uniqueUsername = await ensureUniqueUsername(emailBase, userId);
          const authFallback = {
            id: userId,
            username: uniqueUsername,
            email: auth.currentUser.email,
            display_name: auth.currentUser.displayName || uniqueUsername,
            avatar_url: auth.currentUser.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${uniqueUsername}`,
            created_at: new Date().toISOString()
          };
          syncProfileToSupabase(authFallback).catch(() => {});
          cacheUserInDexie(authFallback).catch(() => {});
          setCurrentUser(authFallback as User);
        }
      }
    } catch (err) {
      console.error("Failed to fetch user profile:", err);
      const savedUser = safeGetStoredUser();
      if (savedUser) setCurrentUser(savedUser);
    } finally {
      setLoadingAuth(false);
    }
  };

  return (
    <AuthContext.Provider value={{ currentUser, setCurrentUser, logout }}>
      <ThemeContext.Provider value={{ 
        darkMode, toggleDarkMode, 
        desktopMode, toggleDesktopMode, 
        nextoEnabled, toggleNexto,
        robotMode, setRobotMode,
        robotSize, setRobotSize,
        robotBrightness, setRobotBrightness,
        robotEmote, setRobotEmote,
        robotEmoteEnabled, setRobotEmoteEnabled,
        robotEmoteNonce, triggerRobotEmote,
        bottomBarSize, setBottomBarSize,
        iconColor, setIconColor,
        autoplayVideos, setAutoplayVideos,
        saveDataMode, setSaveDataMode,
        highContrastMode, setHighContrastMode,
        hapticFeedback, setHapticFeedback,
        animationsEnabled, setAnimationsEnabled,
        incognitoMode, setIncognitoMode,
        soundEffects, setSoundEffects,
        compactFeed, setCompactFeed,
        showAllReels, setShowAllReels,
        autoLoginOnReinstall, setAutoLoginOnReinstall,
        textSize, setTextSize,
        messageAlerts, setMessageAlerts,
        mentionAlerts, setMentionAlerts
      }}>
        {loadingAuth ? (
          <div className="min-h-screen bg-[#f0f2f5] dark:bg-[#000000] flex items-center justify-center">
            <div className="flex flex-col items-center gap-3">
              <div className="w-[148px] h-[148px] flex items-center justify-center">
                <Suspense
                  fallback={
                    getCachedNextoPosterSync() ? (
                      <img src={getCachedNextoPosterSync() || ''} alt="Nexto" className="w-[132px] h-[132px] object-contain animate-pulse" />
                    ) : (
                      <Loader2 className="w-10 h-10 text-[#1877F2] animate-spin" />
                    )
                  }
                >
                  <NextoRobot3D size={148} emote="wave" loopEmote />
                </Suspense>
              </div>
              <p className="text-gray-600 dark:text-gray-300 font-bold text-sm tracking-wide">Nexto is waking up...</p>
            </div>
          </div>
        ) : (
          <BrowserRouter>
            <RouteSeo />
            <DeepLinkRouterGuard>
              <AppLayout />
              <OfflineBanner />
              <OTAUpdateBanner />
              <RemoteConfigOverlay />
            </DeepLinkRouterGuard>
          </BrowserRouter>
        )}
        {nextoEnabled && robotBootReady && (
          <Suspense fallback={null}>
            <NextoRobot />
          </Suspense>
        )}
      </ThemeContext.Provider>
    </AuthContext.Provider>
  );
};

export default App;


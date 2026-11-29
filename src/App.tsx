
import React, { useState, useEffect, createContext, useContext, Suspense, lazy, useRef } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import Navbar from '@/components/Navbar';
import Sidebar from '@/components/Sidebar';
import BottomNav from '@/components/BottomNav';
import NextoRobot from '@/components/NextoRobot';
import OTAUpdateBanner from '@/components/OTAUpdateBanner';
import { UserProfile as User } from '@/types';
import { auth, db } from '@/lib/firebase';
import { generateBio } from '@/services/geminiService';
import { onAuthStateChanged, signOut, getRedirectResult } from 'firebase/auth';
import { doc, getDoc, setDoc, onSnapshot, collection, query, where } from 'firebase/firestore';
import { localDB, getBase64Image } from '@/lib/dexie';
import { useWakeLock } from '@/hooks/useWakeLock';
import { requestNotificationPermission } from '@/services/notificationService';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import ErrorBoundary from '@/components/ErrorBoundary';

// Robust dynamic import and chunk loading failure handler (Prevents White Screen of Death on updates)
const handleDynamicImportError = async (err: any) => {
  const msg = String(err?.message || err?.reason?.message || err || '');
  const isChunkErr =
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('Loading chunk') ||
    msg.includes('Importing a module script failed');

  if (isChunkErr) {
    console.warn("⚠️ [Next Deploy Recovery] Chunk hash mismatch detected. Refreshing cache...", msg);
    const key = 'chunk_reload_lock_' + window.location.pathname;
    const lastReload = Number(sessionStorage.getItem(key) || '0');
    if (Date.now() - lastReload > 8000) {
      sessionStorage.setItem(key, String(Date.now()));
      if ('caches' in window) {
        try {
          const names = await caches.keys();
          await Promise.all(names.map(n => caches.delete(n)));
        } catch (_) {}
      }
      window.location.reload();
    }
  }
};

window.addEventListener('error', (e) => handleDynamicImportError(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => handleDynamicImportError(e.reason));

// Primary pages imported directly for instant loading
import Feed from '@/pages/Feed';
import Messages from '@/pages/Messages';
import Friends from '@/pages/Friends';
import Profile from '@/pages/Profile';
import Notifications from '@/pages/Notifications';
import Reels from '@/pages/Reels';
import CreatePost from '@/pages/CreatePost';
import Lab from '@/pages/Lab';
import Cinema from '@/pages/Cinema';
import Meet from '@/pages/Meet';
import DeepLinkRouterGuard from '@/components/DeepLinkRouterGuard';
import { AuthBottomSheet } from '@/components/AuthBottomSheet';
import { GuestLockedView } from '@/components/GuestLockedView';

// Safe lazy loader that gracefully retries after clearing stale chunk caches
const safeLazy = (importFn: () => Promise<any>) =>
  lazy(async () => {
    try {
      return await importFn();
    } catch (err: any) {
      console.warn('⚠️ [SafeLazy] Chunk loading failed, auto-cleaning cache and reloading...', err);
      if ('caches' in window) {
        try {
          const names = await caches.keys();
          await Promise.all(names.map(n => caches.delete(n)));
        } catch (_) {}
      }
      const reloadKey = 'safe_lazy_reload_' + window.location.pathname;
      if (!sessionStorage.getItem(reloadKey)) {
        sessionStorage.setItem(reloadKey, 'true');
        window.location.reload();
        return new Promise(() => {}); // Hold execution until reload
      }
      throw err;
    }
  });

// Secondary pages with safe lazy loading
const Login = safeLazy(() => import('@/pages/Login'));
const Register = safeLazy(() => import('@/pages/Register'));
const Settings = safeLazy(() => import('@/pages/Settings'));
const ChildSafety = safeLazy(() => import('@/pages/ChildSafety'));
const Features = safeLazy(() => import('@/pages/Features'));

import { useGlobalStore } from '@/store/useGlobalStore';
import { AuthContext, AuthContextType, ThemeContext, ThemeContextType, useAuth, useTheme } from '@/contexts/AuthContext';
import { playNotificationSound, showInAppNotificationToast, listenForegroundMessages } from '@/services/notificationService';
import { useNetworkReconciliation } from '@/hooks/useNetworkReconciliation';

const AppLayout: React.FC = () => {
  const { currentUser } = useAuth();
  useNetworkReconciliation(currentUser?.id);
  const location = useLocation();
  const navigate = useNavigate();
  const isAuthPage = location.pathname === '/login' || location.pathname === '/register';
  const isMessages = location.pathname.startsWith('/messages');
  const isChatOpen = useGlobalStore(state => state.isChatOpen);
  const setIsChatOpen = useGlobalStore(state => state.setIsChatOpen);

  // Global navigator for push notification clicks
  useEffect(() => {
    (window as any).__appNavigate = (url: string) => {
      navigate(url);
    };
    return () => {
      delete (window as any).__appNavigate;
    };
  }, [navigate]);

  // Handle messages from service worker (e.g. notificationclick navigation)
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      const handleSwMsg = (event: MessageEvent) => {
        if (event.data?.type === 'NAVIGATE' && event.data?.url) {
          navigate(event.data.url);
        }
      };
      navigator.serviceWorker.addEventListener('message', handleSwMsg);
      return () => {
        navigator.serviceWorker.removeEventListener('message', handleSwMsg);
      };
    }
  }, [navigate]);

  // Foreground FCM message listener
  useEffect(() => {
    let unsubForeground: any;
    listenForegroundMessages((payload) => {
      if (localStorage.getItem('next_media_notif_messages') === 'false' && payload.data?.type === 'message') {
        return;
      }
      const senderId = payload.data?.sender_id;
      const targetUrl = payload.data?.url || (payload.data?.type === 'message' && senderId ? `/messages?user=${senderId}` : '/');
      const title = payload.notification?.title || payload.data?.title || 'New Notification';
      const body = payload.notification?.body || payload.data?.body || 'You have a new message';

      const { isChatOpen, activeChatId } = useGlobalStore.getState();
      if (payload.data?.type === 'message' && isChatOpen && activeChatId === senderId) {
        playNotificationSound();
        return;
      }

      playNotificationSound();
      showInAppNotificationToast({
        title,
        body,
        avatar: payload.data?.sender_avatar,
        url: targetUrl,
        type: payload.data?.type,
        senderId
      });
    }).then(unsub => {
      unsubForeground = unsub;
    });

    return () => {
      if (typeof unsubForeground === 'function') {
        unsubForeground();
      }
    };
  }, []);

  // Instant In-App Realtime Notification Listener (Sub-100ms delivery)
  useEffect(() => {
    if (!currentUser?.id) return;
    let isMounted = true;
    let channel: any = null;

    import('@/lib/supabase').then(({ supabase }) => {
      if (!isMounted) return;
      channel = supabase.channel(`user_notifications_${currentUser.id}`)
        .on('broadcast', { event: 'IN_APP_NOTIFICATION' }, (event) => {
          const payload = event.payload;
          if (!payload) return;
          if (localStorage.getItem('next_media_notif_messages') === 'false' && payload.data?.type === 'message') {
            return;
          }
          const { isChatOpen, activeChatId } = useGlobalStore.getState();
          const senderId = payload.data?.sender_id;
          if (payload.data?.type === 'message' && isChatOpen && activeChatId === senderId) {
            playNotificationSound();
            return;
          }
          const targetUrl = payload.data?.url || (senderId ? `/messages?user=${senderId}` : '/');
          showInAppNotificationToast({
            title: payload.title || 'New Notification',
            body: payload.body || 'You received a notification',
            avatar: payload.data?.sender_avatar,
            url: targetUrl,
            type: payload.data?.type,
            senderId
          });
        })
        .subscribe();

      if (!isMounted && channel) {
        supabase.removeChannel(channel);
        channel = null;
      }
    });

    return () => {
      isMounted = false;
      if (channel) {
        import('@/lib/supabase').then(({ supabase }) => {
          if (channel) supabase.removeChannel(channel);
        });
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
  
  useEffect(() => {
    // Force refresh data on browser reload (app mount)
    queryClient.invalidateQueries();
    useGlobalStore.getState().fetchHomeFeed(false, true);
  }, []);
  const [pullProgress, setPullProgress] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const onTouchStart = (e: React.TouchEvent) => {
    // DO NOT prevent default here or scrolling will break
    setTouchStart({ x: e.touches[0].clientX, y: e.touches[0].clientY });
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (!touchStart || isRefreshing) return;
    
    let target = e.target as HTMLElement | null;
    let hasScrolledParent = false;
    let inChatArea = false;
    
    while (target && target !== document.body) {
      if (target.id === 'chat-messages') {
        inChatArea = true;
      }
      if (target.scrollTop > 0) {
        hasScrolledParent = true;
      }
      target = target.parentElement;
    }

    if (inChatArea) return; // Never pull-to-refresh inside active chat area
    if (hasScrolledParent) return;

    // For non-messages pages, also check mainEl
    const mainEl = mainRef.current;
    if (!isMessages && (!mainEl || mainEl.scrollTop > 0)) return;

    const currentY = e.touches[0].clientY;
    const distanceY = currentY - touchStart.y;
    
    // If pulling down
    if (distanceY > 0) {
      const progress = Math.min(distanceY / 150, 1);
      setPullProgress(progress);
    } else {
      setPullProgress(0);
    }
  };

  const onTouchEnd = async (e: React.TouchEvent) => {
    if (!touchStart) return;
    
    const touchEnd = { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
    const distanceX = touchStart.x - touchEnd.x;
    const distanceY = Math.abs(touchStart.y - touchEnd.y);

    // Pull to refresh trigger
    if (pullProgress > 0.8 && !isRefreshing) {
      setIsRefreshing(true);
      try {
        await queryClient.refetchQueries();
      } finally {
        setIsRefreshing(false);
        setPullProgress(0);
      }
    } else {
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
     // Ignore swipe navigation inside messages completely to avoid conflicts with message touch functionality
     const currentPath = location.pathname;
     if (currentPath.startsWith('/messages')) return;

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
      className="w-full bg-[#f0f2f5] dark:bg-[#000000] flex flex-col transition-colors duration-300 overflow-hidden" 
      style={{ height: typeof viewportHeight === 'number' ? `${viewportHeight}px` : viewportHeight, paddingBottom: '0px' }}
    >
      <div 
        className="flex w-full flex-1 min-h-0 max-w-[1920px] mx-auto overflow-hidden relative"
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
      >
        {!isAuthPage && <Navbar />}
        {currentUser && <div className="hidden md:block xl:min-w-[300px] shrink-0 sticky top-14 h-[calc(100vh-3.5rem)] overflow-y-auto"><Sidebar /></div>}
        <main 
          ref={mainRef}
          className={`w-full flex-1 flex flex-col min-w-0 ${!isAuthPage ? 'pt-14' : ''} md:pb-0 ${isMessages ? 'overflow-hidden bg-white dark:bg-black' : 'overflow-x-hidden overflow-y-auto px-0 md:p-4'} relative`}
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

          <div className="flex-1 w-full flex flex-col min-h-0">
          <ErrorBoundary>
          <Suspense fallback={
            <div className="h-full flex items-center justify-center min-h-[50vh]">
              <div className="fast-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-[#1877F2]"></div>
            </div>
          }>
            <Routes>
              {/* Public & Guest-accessible Routes */}
              <Route path="/" element={<Feed />} />
              <Route path="/post/:id" element={<Feed />} />
              <Route path="/reels" element={<Reels />} />
              <Route path="/reels/:id" element={<Reels />} />
              <Route path="/lab" element={<Lab />} />
              <Route path="/features" element={<Features />} />
              <Route path="/about" element={<Features />} />
              <Route path="/child-safety" element={<ChildSafety />} />
              <Route path="/profile/:username" element={<Profile />} />

              {/* Auth Pages */}
              <Route path="/login" element={!currentUser ? <Login /> : <Navigate to="/" />} />
              <Route path="/register" element={!currentUser ? <Register /> : <Navigate to="/" />} />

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
          </ErrorBoundary>
          </div>
        </main>
      </div>
      {!isAuthPage && !shouldHideBottomNav && (
        <div className="z-[100] relative w-full shrink-0 md:hidden">
          <BottomNav />
        </div>
      )}
      <AuthBottomSheet />
    </div>
  );
};

const App: React.FC = () => {
  useWakeLock();

  useEffect(() => {
    // 1. STATIC BUILD VERSION TRACKING & CACHE INVALIDATION
    const currentVersion = (import.meta as any).env?.VITE_BUILD_TIME;
    if (typeof window !== 'undefined' && currentVersion) {
      const storedVersion = localStorage.getItem('app_build_version');
      if (storedVersion && storedVersion !== currentVersion) {
        console.log('New build detected, purging caches and reloading...');
        localStorage.setItem('app_build_version', currentVersion);
        if ('caches' in window && (window as any).caches) {
          (window as any).caches.keys().then((names: string[]) => {
            Promise.all(names.map(name => (window as any).caches.delete(name)))
              .then(() => {
                window.location.reload();
              });
          });
        } else {
          window.location.reload();
        }
      } else if (!storedVersion) {
        localStorage.setItem('app_build_version', currentVersion);
      }
    }
  }, []);

  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    const saved = localStorage.getItem('next_media_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [loadingAuth, setLoadingAuth] = useState(() => {
    return localStorage.getItem('next_media_user') ? false : true;
  });

  const [darkMode, setDarkMode] = useState(() => {
    return localStorage.getItem('next_media_theme') === 'dark';
  });

  const [desktopMode, setDesktopMode] = useState(() => {
    return localStorage.getItem('next_media_desktop') === 'true';
  });

  const [nextoEnabled, setNextoEnabled] = useState(() => {
    const saved = localStorage.getItem('next_media_nexto');
    return saved === null ? true : saved === 'true';
  });

  const [robotSize, setRobotSizeState] = useState(() => {
    const saved = localStorage.getItem('next_media_robot_size');
    return saved ? parseInt(saved, 10) : 80;
  });

  const setRobotSize = (size: number) => {
    setRobotSizeState(size);
    localStorage.setItem('next_media_robot_size', String(size));
  };

  const [bottomBarSize, setBottomBarSizeState] = useState<'small'|'medium'|'large'>(() => {
    return (localStorage.getItem('next_media_bottombarsize') as 'small'|'medium'|'large') || 'medium';
  });
  const setBottomBarSize = (size: 'small'|'medium'|'large') => {
    setBottomBarSizeState(size);
    localStorage.setItem('next_media_bottombarsize', size);
  };

  const [iconColor, setIconColorState] = useState(() => {
    return localStorage.getItem('next_media_iconcolor') || '#1877F2';
  });
  const setIconColor = (color: string) => {
    setIconColorState(color);
    localStorage.setItem('next_media_iconcolor', color);
  };

  const [autoplayVideos, setAutoplayVideosState] = useState(() => {
    const saved = localStorage.getItem('next_media_autoplay');
    return saved === null ? true : saved === 'true';
  });
  const setAutoplayVideos = (val: boolean) => {
    setAutoplayVideosState(val);
    localStorage.setItem('next_media_autoplay', String(val));
  };

  const [saveDataMode, setSaveDataModeState] = useState(() => {
    const saved = localStorage.getItem('next_media_savedata');
    return saved === 'true';
  });
  const setSaveDataMode = (val: boolean) => {
    setSaveDataModeState(val);
    localStorage.setItem('next_media_savedata', String(val));
  };

  const [highContrastMode, setHighContrastModeState] = useState(() => {
    const saved = localStorage.getItem('next_media_highcontrast');
    return saved === 'true';
  });
  const setHighContrastMode = (val: boolean) => {
    setHighContrastModeState(val);
    localStorage.setItem('next_media_highcontrast', String(val));
  };

  const [hapticFeedback, setHapticFeedbackState] = useState(() => {
    const saved = localStorage.getItem('next_media_haptic');
    return saved === null ? true : saved === 'true';
  });
  const setHapticFeedback = (val: boolean) => {
    setHapticFeedbackState(val);
    localStorage.setItem('next_media_haptic', String(val));
  };

  const [animationsEnabled, setAnimationsEnabledState] = useState(() => {
    const saved = localStorage.getItem('next_media_animations');
    return saved === null ? true : saved === 'true';
  });
  const setAnimationsEnabled = (val: boolean) => {
    setAnimationsEnabledState(val);
    localStorage.setItem('next_media_animations', String(val));
  };

  const [incognitoMode, setIncognitoModeState] = useState(() => {
    const saved = localStorage.getItem('next_media_incognito');
    return saved === 'true';
  });
  const setIncognitoMode = (val: boolean) => {
    setIncognitoModeState(val);
    localStorage.setItem('next_media_incognito', String(val));
  };

  const [soundEffects, setSoundEffectsState] = useState(() => {
    const saved = localStorage.getItem('next_media_sound');
    return saved === 'true';
  });
  const setSoundEffects = (val: boolean) => {
    setSoundEffectsState(val);
    localStorage.setItem('next_media_sound', String(val));
  };

  const [compactFeed, setCompactFeedState] = useState(() => {
    const saved = localStorage.getItem('next_media_compactfeed');
    return saved === 'true';
  });
  const setCompactFeed = (val: boolean) => {
    setCompactFeedState(val);
    localStorage.setItem('next_media_compactfeed', String(val));
  };

  const [showAllReels, setShowAllReelsState] = useState(() => {
    const saved = localStorage.getItem('next_media_showallreels');
    return saved === 'true'; // Default is false to show only uploaded
  });
  const setShowAllReels = (val: boolean) => {
    setShowAllReelsState(val);
    localStorage.setItem('next_media_showallreels', String(val));
  };

  useEffect(() => {
    const savedSize = (localStorage.getItem('next_media_textsize') as 'normal' | 'large' | 'extra-large') || 'normal';
    document.documentElement.classList.remove('text-sm', 'text-base', 'text-lg');
    if (savedSize === 'normal') document.documentElement.classList.add('text-sm');
    else if (savedSize === 'large') document.documentElement.classList.add('text-base');
    else if (savedSize === 'extra-large') document.documentElement.classList.add('text-lg');
  }, []);

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('next_media_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('next_media_theme', 'light');
    }
  }, [darkMode]);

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
      localStorage.setItem('next_media_desktop', 'true');
    } else {
      viewportMeta.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, interactive-widget=resizes-content');
      localStorage.setItem('next_media_desktop', 'false');
    }
  }, [desktopMode]);

  const toggleDarkMode = () => {
    const newVal = !darkMode;
    setDarkMode(newVal);
    localStorage.setItem('next_media_theme', newVal ? 'dark' : 'light');
    if (newVal) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  };

  const toggleDesktopMode = () => {
    const newVal = !desktopMode;
    setDesktopMode(newVal);
    localStorage.setItem('next_media_desktop', String(newVal));
  };
  const toggleNexto = () => {
    const newVal = !nextoEnabled;
    setNextoEnabled(newVal);
    localStorage.setItem('next_media_nexto', String(newVal));
  };

  const logout = async () => {
    try {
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

    // Preserve critical settings and saved accounts
    const savedAccounts = localStorage.getItem('next_saved_accounts');
    const theme = localStorage.getItem('next_media_theme');
    const desktop = localStorage.getItem('next_media_desktop');
    const nexto = localStorage.getItem('next_media_nexto');
    const keyboardHeight = localStorage.getItem('saved_keyboard_height');

    // Clear local storage and session storage
    localStorage.clear();
    sessionStorage.clear();

    // Restore preserved values
    if (savedAccounts) localStorage.setItem('next_saved_accounts', savedAccounts);
    if (theme) localStorage.setItem('next_media_theme', theme);
    if (desktop) localStorage.setItem('next_media_desktop', desktop);
    if (nexto) localStorage.setItem('next_media_nexto', nexto);
    if (keyboardHeight) localStorage.setItem('saved_keyboard_height', keyboardHeight);

    setCurrentUser(null);
    window.location.href = '/login';
  };

  useEffect(() => {
    if (currentUser) {
      localStorage.setItem('next_media_user', JSON.stringify(currentUser));
      useGlobalStore.getState().setCurrentUser(currentUser);
      
      // Request notification on explicit user gesture
      if (typeof window !== 'undefined' && 'Notification' in window) {
        if (Notification.permission === 'default') {
           setTimeout(() => {
             toast('Enable Push Notifications', {
                description: 'Get real-time alerts for new messages.',
                action: {
                  label: 'Allow',
                  onClick: async () => {
                    await requestNotificationPermission();
                  }
                },
                duration: Infinity,
                id: 'notif-prompt'
             });
           }, 2000);
        } else if (Notification.permission === 'granted') {
           requestNotificationPermission(); // Gets FCM token silently
        }
      }

      // Initialize global listeners via Zustand Store after UI mounts and Dexie hydrates,
      // with Capacitor & Browser visibility lifecycle management to prevent background battery drain / ANR.
      let cancelled = false;
      let unsubMessages: (() => void) | null = null;
      let unsubNotifs: (() => void) | null = null;
      let capAppHandle: any = null;

      const startListeners = () => {
        if (cancelled) return;
        if (!unsubMessages) {
          unsubMessages = useGlobalStore.getState().initMessageListener(currentUser.id);
        }
        if (!unsubNotifs) {
          unsubNotifs = useGlobalStore.getState().initNotificationListener(currentUser.id);
        }
      };

      const stopListeners = () => {
        if (unsubMessages) {
          try { unsubMessages(); } catch (_) {}
          unsubMessages = null;
        }
        if (unsubNotifs) {
          try { unsubNotifs(); } catch (_) {}
          unsubNotifs = null;
        }
      };

      const handleVisibilityChange = () => {
        if (document.visibilityState === 'hidden') {
          stopListeners();
        } else if (document.visibilityState === 'visible') {
          startListeners();
        }
      };

      localDB.open().then(() => {
        if (cancelled) return;
        if (document.visibilityState !== 'hidden') {
          startListeners();
        }
      }).catch(console.warn);

      document.addEventListener('visibilitychange', handleVisibilityChange);
      window.addEventListener('pagehide', stopListeners);
      window.addEventListener('pageshow', startListeners);

      // Attach native Capacitor App lifecycle listener if running inside Capacitor WebView
      const capAppPlugin = (window as any)?.Capacitor?.Plugins?.App;
      if (capAppPlugin && typeof capAppPlugin.addListener === 'function') {
        capAppHandle = capAppPlugin.addListener('appStateChange', (state: { isActive: boolean }) => {
          if (state?.isActive) {
            startListeners();
          } else {
            stopListeners();
          }
        });
      }

      return () => {
        cancelled = true;
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        window.removeEventListener('pagehide', stopListeners);
        window.removeEventListener('pageshow', startListeners);
        if (capAppHandle && typeof capAppHandle.remove === 'function') {
          capAppHandle.remove();
        } else if (capAppHandle && typeof capAppHandle.then === 'function') {
          capAppHandle.then((h: any) => h?.remove?.()).catch(() => {});
        }
        stopListeners();
      };
    }
  }, [currentUser?.id]);

  useEffect(() => {
    let unmounted = false;

    const handleRedirectResult = async () => {
      try {
        const result = await getRedirectResult(auth);
        if (result && result.user) {
          const userDoc = await getDoc(doc(db, 'profiles', result.user.uid));
          if (!userDoc.exists()) {
            const emailUser = result.user.email?.split('@')[0] || result.user.uid.substring(0, 8);
            const bio = await generateBio(emailUser);
            const newProfile = {
               username: emailUser,
               display_name: result.user.displayName || emailUser,
               email: result.user.email,
               bio: bio,
               avatar_url: result.user.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${emailUser}`,
               created_at: new Date().toISOString()
            };
            await setDoc(doc(db, 'profiles', result.user.uid), newProfile);
            if (!unmounted) setCurrentUser({ id: result.user.uid, ...newProfile } as any);
          }
        }
      } catch (err) {
        console.error("Redirect auth error:", err);
      }
    };
    
    handleRedirectResult();

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
         fetchUserProfile(user.uid);
      } else {
         const saved = localStorage.getItem('next_media_user');
         if (saved) {
           setCurrentUser(JSON.parse(saved));
         } else {
           setCurrentUser(null);
         }
         setLoadingAuth(false);
      }
    });

    return () => {
      unmounted = true;
      unsubscribe();
    };
  }, []);

  const fetchUserProfile = async (userId: string) => {
    try {
      // 1. Hydrate immediately from Dexie cache for 0ms startup, then sync fresh profile in background
      let hadLocal = false;
      const localUser = await localDB.users.get(userId).catch(() => null);
      if (localUser) {
        hadLocal = true;
        const normalizedLocal: any = {
          ...localUser,
          id: localUser.id,
          display_name: localUser.display_name || localUser.name || localUser.username || 'User',
          avatar_url: localUser.avatar_url || localUser.avatar || '',
        };
        setCurrentUser(normalizedLocal);
        setLoadingAuth(false);
      }

      // 2. Stale-while-revalidate: Fetch authoritative profile from Firestore
      let data: any = null;
      try {
        const userDoc = await getDoc(doc(db, 'profiles', userId));
        if (userDoc.exists()) {
          data = { id: userDoc.id, ...userDoc.data() };
          delete data.password;
        }
      } catch (dbErr) {
        console.warn("Firestore profile sync skipped (offline/quota):", dbErr);
      }

      if (data) {
        await localDB.users.put({
          id: data.id,
          name: data.display_name || data.name || '',
          display_name: data.display_name || data.name || '',
          username: data.username || '',
          avatar: data.avatar_url || data.avatar || '',
          avatar_url: data.avatar_url || data.avatar || '',
          email: data.email || '',
          is_verified: !!data.is_verified,
        }).catch(() => {});

        setCurrentUser(data as User);
        localStorage.setItem('next_media_user', JSON.stringify(data));
      } else if (!hadLocal) {
        const saved = localStorage.getItem('next_media_user');
        if (saved) {
          const parsedSaved = JSON.parse(saved);
          if (parsedSaved.id === userId) {
            setCurrentUser(parsedSaved);
            return;
          }
        }
        if (auth.currentUser) {
          const emailUser = auth.currentUser.email?.split('@')[0] || userId.substring(0, 8);
          setCurrentUser({
            id: userId,
            username: emailUser,
            email: auth.currentUser.email,
            display_name: auth.currentUser.displayName || emailUser,
            avatar_url: auth.currentUser.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${emailUser}`,
            created_at: new Date().toISOString()
          } as User);
        }
      }
    } catch (err) {
      console.error("Failed to fetch user profile:", err);
      const saved = localStorage.getItem('next_media_user');
      if (saved) setCurrentUser(JSON.parse(saved));
    } finally {
      setLoadingAuth(false);
    }
  };

  if (loadingAuth) {
    return (
      <div className="min-h-screen bg-[#f0f2f5] dark:bg-[#000000] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="fast-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-[#1877F2]"></div>
          <p className="text-gray-500 dark:text-gray-400 font-bold animate-pulse">Loading Next...</p>
        </div>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ currentUser, setCurrentUser, logout }}>
      <ThemeContext.Provider value={{ 
        darkMode, toggleDarkMode, 
        desktopMode, toggleDesktopMode, 
        nextoEnabled, toggleNexto,
        robotSize, setRobotSize,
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
        showAllReels, setShowAllReels
      }}>
        <ErrorBoundary>
          <BrowserRouter>
            <DeepLinkRouterGuard>
              <AppLayout />
              {nextoEnabled && <NextoRobot />}
              <OTAUpdateBanner />
            </DeepLinkRouterGuard>
          </BrowserRouter>
        </ErrorBoundary>
      </ThemeContext.Provider>
    </AuthContext.Provider>
  );
};

export default App;


import React, { useState, useRef, Suspense, lazy, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Maximize2, Minimize2, RefreshCw, Loader2, LogIn } from 'lucide-react';
import { useAuth, useTheme } from '@/contexts/AuthContext';
import Draggable from 'react-draggable';
import NextoRobotStatic, { NextoRobot2DSvg } from './NextoRobotStatic';
import { useNextoIframeSsoBridge } from '@/hooks/useNextoIframeSsoBridge';
import { performTopLevelGoogleAuth } from '@/lib/topLevelGoogleAuth';
import { toast } from 'sonner';

const NextoRobot3D = lazy(() => import('./NextoRobot3D'));

const NextoRobot: React.FC = () => {
  const { currentUser, setCurrentUser } = useAuth();
  const {
    robotMode,
    robotSize,
    robotBrightness,
    robotEmote,
    robotEmoteEnabled,
    robotEmoteNonce,
    animationsEnabled,
  } = useTheme();
  const [showWindow, setShowWindow] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [hasOpenedOnce, setHasOpenedOnce] = useState(false);
  const [googleSigningIn, setGoogleSigningIn] = useState(false);
  const [lookTarget, setLookTarget] = useState<{ x: number; y: number } | null>(null);
  const nodeRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const dragStartPos = useRef({ x: 0, y: 0 });

  const targetUrl = 'https://nexto-done.vercel.app';

  const handleTopGoogleAuth = useCallback(async () => {
    if (googleSigningIn) return;
    setGoogleSigningIn(true);
    try {
      const res = await performTopLevelGoogleAuth(setCurrentUser);
      if (res.error) {
        toast.error(res.error);
      } else if (res.user) {
        toast.success(`Signed in as ${res.user.display_name || res.user.username}`);
      }
    } finally {
      setGoogleSigningIn(false);
    }
  }, [googleSigningIn, setCurrentUser]);

  const { resetReadyState } = useNextoIframeSsoBridge({
    iframeRef,
    enabled: showWindow,
    onGoogleHandoff: () => {
      handleTopGoogleAuth().catch(() => {});
    },
  });

  const handleRobotClick = () => {
    setShowWindow(true);
    if (!hasOpenedOnce) {
      setHasOpenedOnce(true);
    }
  };

  const handleOpenTopAuth = (mode: 'login' | 'register') => {
    const returnTarget = encodeURIComponent(
      `${window.location.pathname}${window.location.search}` || '/'
    );
    setShowWindow(false);
    setIsFullScreen(false);
    window.location.assign(`/${mode}?returnUrl=${returnTarget}`);
  };

  return (
    <>
      {/* Draggable Robot */}
      <Draggable
        nodeRef={nodeRef}
        onStart={(_e, data) => {
          setIsDragging(false);
          setLookTarget(null);
          dragStartPos.current = { x: data.x, y: data.y };
          document.body.style.overflow = 'hidden';
        }}
        onDrag={() => {
          setIsDragging(true);
        }}
        onStop={(_e, data) => {
          document.body.style.overflow = '';
          const distance = Math.sqrt(
            Math.pow(data.x - dragStartPos.current.x, 2) +
            Math.pow(data.y - dragStartPos.current.y, 2)
          );

          if (distance < 5) {
            handleRobotClick();
          }

          setTimeout(() => setIsDragging(false), 50);
        }}
      >
        <div
          ref={nodeRef}
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-3 md:bottom-8 md:right-6 z-[9999] touch-none select-none"
          onMouseMove={(e) => {
            if (isDragging) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const nx = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
            const ny = ((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 - 1;
            setLookTarget({ x: nx, y: ny });
          }}
          onMouseLeave={() => setLookTarget(null)}
        >
          <motion.div
            whileHover={{ scale: 1.08 }}
            whileTap={{ scale: 0.92 }}
          >
            {robotMode === '2d' ? (
              <NextoRobot2DSvg
                size={robotSize}
                animated={true}
                className="drop-shadow-lg cursor-pointer active:cursor-grabbing"
              />
            ) : (
              <Suspense fallback={<NextoRobotStatic size={robotSize} />}>
                <NextoRobot3D
                  size={robotSize}
                  brightness={robotBrightness}
                  emote={robotEmote}
                  emoteEnabled={robotEmoteEnabled}
                  emoteNonce={robotEmoteNonce}
                  animationsEnabled={animationsEnabled}
                  lookTarget={lookTarget}
                />
              </Suspense>
            )}
          </motion.div>
        </div>
      </Draggable>

      {/* In-App Window (Iframe Modal) */}
      <AnimatePresence>
        {showWindow && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className={`fixed inset-0 z-[10000] flex items-center justify-center ${isFullScreen ? 'p-0' : 'p-4 md:p-8'} bg-black/60 backdrop-blur-sm`}
          >
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className={`bg-white dark:bg-gray-900 w-full ${isFullScreen ? 'h-full max-w-none rounded-none' : 'max-w-[95vw] md:max-w-3xl h-fit max-h-[90vh] rounded-3xl'} overflow-hidden shadow-2xl flex flex-col border border-white/20 transition-all duration-300`}
            >
              {/* Header */}
              <div className="bg-gray-100 dark:bg-gray-800 p-2 flex items-center justify-between border-b border-gray-200 dark:border-gray-700 gap-2">
                <div className="flex items-center gap-1.5 px-2">
                  <NextoRobotStatic size={22} />
                  <span className="text-xs font-bold text-gray-500 dark:text-gray-300 uppercase tracking-widest">Nexto</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {!currentUser && (
                    <button
                      type="button"
                      onClick={handleTopGoogleAuth}
                      disabled={googleSigningIn}
                      className="px-2.5 py-1.5 rounded-lg bg-[#1877F2] hover:bg-blue-600 text-white text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-60"
                    >
                      <LogIn size={14} />
                      <span>{googleSigningIn ? 'Signing in...' : 'Google Sign In'}</span>
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setIsLoading(true);
                      resetReadyState();
                      if (iframeRef.current) {
                        iframeRef.current.src = targetUrl;
                      }
                    }}
                    className="p-2 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-lg text-gray-500 transition-colors"
                    title="Refresh"
                  >
                    <RefreshCw size={18} />
                  </button>
                  <button
                    onClick={() => setIsFullScreen(!isFullScreen)}
                    className="p-2 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-lg text-gray-500 transition-colors"
                    title={isFullScreen ? 'Exit Full Screen' : 'Full Screen'}
                  >
                    {isFullScreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
                  </button>
                  <button
                    onClick={() => {
                      setShowWindow(false);
                      setIsFullScreen(false);
                    }}
                    className="p-2 hover:bg-red-100 dark:hover:bg-red-900/30 rounded-lg text-gray-500 hover:text-red-600 transition-colors"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {!currentUser && (
                <div className="bg-blue-50 dark:bg-blue-950/40 border-b border-blue-100 dark:border-blue-900/60 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-blue-900 dark:text-blue-200 font-semibold">
                    Sign in or create a Next account to unlock Nexto AI seamlessly
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleOpenTopAuth('login')}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-100 font-bold hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                    >
                      Log In
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenTopAuth('register')}
                      className="px-2.5 py-1 rounded-lg bg-[#1877F2] text-white font-bold hover:bg-blue-600 transition-colors"
                    >
                      Sign Up
                    </button>
                  </div>
                </div>
              )}

              {/* Content (Iframe) */}
              <div className="flex-1 relative bg-white dark:bg-gray-800 overflow-auto min-h-[300px]">
                {isLoading && (
                  <div className="absolute inset-0 flex items-center justify-center bg-white dark:bg-gray-900 z-10">
                    <Loader2 className="animate-spin text-[#1877F2]" size={40} />
                  </div>
                )}
                <iframe
                  ref={iframeRef}
                  src={targetUrl}
                  className="w-full h-full border-none min-h-[600px]"
                  title="Nexto Window"
                  referrerPolicy="strict-origin-when-cross-origin"
                  onLoad={() => setIsLoading(false)}
                  allow="microphone *; camera *; display-capture *; geolocation *; autoplay *; encrypted-media *; clipboard-read *; clipboard-write *"
                />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export default NextoRobot;

import React, { useCallback, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Sparkles, Bot, Globe, MessageSquare, ArrowRight, ExternalLink, Loader2, BookOpen, Tv, Users, MessageCircle } from 'lucide-react';
import NextoRobotStatic from '@/components/NextoRobotStatic';
import { useNextoIframeSsoBridge } from '@/hooks/useNextoIframeSsoBridge';
import { useAuth } from '@/contexts/AuthContext';
import { performTopLevelGoogleAuth } from '@/lib/topLevelGoogleAuth';
import { toast } from 'sonner';

const NEXTO_APP_URL = 'https://nextoai.vercel.app';

const Nexto: React.FC = () => {
  const { currentUser, setCurrentUser } = useAuth();
  const navigate = useNavigate();
  const [launched, setLaunched] = useState(() => {
    try {
      return sessionStorage.getItem('next_nexto_workspace_open_v1') === '1';
    } catch {
      return false;
    }
  });
  const [iframeLoading, setIframeLoading] = useState(true);
  const [googleSigningIn, setGoogleSigningIn] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const handleTopGoogleAuth = useCallback(async () => {
    if (googleSigningIn) return;
    setGoogleSigningIn(true);
    try {
      try { sessionStorage.setItem('next_nexto_workspace_open_v1', '1'); } catch {}
      const res = await performTopLevelGoogleAuth(setCurrentUser, '/nexto');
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
    enabled: launched,
    onGoogleHandoff: () => {
      handleTopGoogleAuth().catch(() => {});
    },
  });

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 pb-24 space-y-6">
      <div className="bg-white dark:bg-black rounded-2xl border border-gray-200 dark:border-gray-800 shadow-sm p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row items-center gap-6">
          <div className="w-24 h-24 rounded-3xl bg-blue-50 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900/50 flex items-center justify-center shrink-0">
            <NextoRobotStatic size={72} />
          </div>
          <div className="flex-1 text-center sm:text-left">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 text-[#1877F2] text-xs font-bold mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              Nexto AI &amp; Sylheti AI
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight">
              Nexto AI Companion
            </h1>
            <p className="text-sm sm:text-base text-gray-600 dark:text-gray-300 mt-2 leading-relaxed">
              Your interactive 3D floating AI assistant on Next. Practice spoken English, chat with the world&apos;s first Sylheti language AI, or get instant help anywhere inside the app.
            </p>
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3 mt-4">
              <button
                type="button"
                onClick={() => {
                  setIframeLoading(true);
                  resetReadyState();
                  if (launched && iframeRef.current) {
                    iframeRef.current.src = NEXTO_APP_URL;
                  } else {
                    try { sessionStorage.setItem('next_nexto_workspace_open_v1', '1'); } catch {}
                    setLaunched(true);
                  }
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1877F2] hover:bg-[#166fe5] text-white font-bold text-sm shadow-md shadow-blue-500/20 transition-all active:scale-95 cursor-pointer"
              >
                <Bot className="w-4 h-4" />
                {launched ? 'Reload Nexto AI' : 'Open Nexto AI'}
              </button>
              <a
                href={NEXTO_APP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-800 dark:text-gray-200 font-bold text-sm transition-colors"
              >
                Open Full View
                <ExternalLink className="w-4 h-4" />
              </a>
            </div>
          </div>
        </div>

        {launched && (
          <div className="mt-6 rounded-2xl overflow-hidden border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900">
            {!currentUser && (
              <div className="bg-blue-50 dark:bg-blue-950/40 border-b border-blue-100 dark:border-blue-900/60 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-blue-900 dark:text-blue-200 font-semibold">
                  Sign in or create a Next account to log into Nexto AI automatically
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleTopGoogleAuth}
                    disabled={googleSigningIn}
                    className="px-3 py-1 rounded-lg bg-[#1877F2] text-white font-bold hover:bg-blue-600 transition-colors disabled:opacity-60"
                  >
                    {googleSigningIn ? 'Signing in...' : 'Continue with Google'}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/login?returnUrl=%2Fnexto')}
                    className="px-3 py-1 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-100 font-bold hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                  >
                    Log In
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/register?returnUrl=%2Fnexto')}
                    className="px-3 py-1 rounded-lg bg-gray-900 dark:bg-white text-white dark:text-gray-900 font-bold transition-colors"
                  >
                    Sign Up
                  </button>
                </div>
              </div>
            )}
            <div className="relative h-[560px]">
              {iframeLoading && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/90 dark:bg-gray-900/90 z-10">
                  <Loader2 className="w-8 h-8 text-[#1877F2] animate-spin" />
                  <span className="text-xs font-bold text-gray-500">Connecting to Nexto AI...</span>
                </div>
              )}
              <iframe
                ref={iframeRef}
                src={NEXTO_APP_URL}
                title="Nexto AI Workspace"
                className="w-full h-full border-none"
                referrerPolicy="strict-origin-when-cross-origin"
                onLoad={() => setIframeLoading(false)}
                allow="microphone *; camera *; autoplay *; encrypted-media *; clipboard-read *; clipboard-write *"
              />
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-black rounded-2xl border border-gray-200 dark:border-gray-800 p-5">
          <Bot className="w-6 h-6 text-[#1877F2] mb-2" />
          <h2 className="font-bold text-gray-900 dark:text-white">3D Floating Robot</h2>
          <p className="text-xs text-gray-600 dark:text-gray-400 mt-1 leading-relaxed">
            Customizable 3D companion with live emotes, brightness control, and instant access on every page.
          </p>
        </div>
        <div className="bg-white dark:bg-black rounded-2xl border border-gray-200 dark:border-gray-800 p-5">
          <Globe className="w-6 h-6 text-emerald-500 mb-2" />
          <h2 className="font-bold text-gray-900 dark:text-white">Sylheti AI</h2>
          <p className="text-xs text-gray-600 dark:text-gray-400 mt-1 leading-relaxed">
            Regional Sylheti language dialect AI assistant supporting natural text and voice guidance.
          </p>
        </div>
        <div className="bg-white dark:bg-black rounded-2xl border border-gray-200 dark:border-gray-800 p-5">
          <MessageSquare className="w-6 h-6 text-purple-500 mb-2" />
          <h2 className="font-bold text-gray-900 dark:text-white">Voice Tutor</h2>
          <p className="text-xs text-gray-600 dark:text-gray-400 mt-1 leading-relaxed">
            Practice spoken English and get quick explanations 100% free with zero subscriptions.
          </p>
        </div>
      </div>

      <div className="bg-white dark:bg-black rounded-2xl border border-gray-200 dark:border-gray-800 p-5">
        <h2 className="text-sm font-bold text-gray-900 dark:text-white mb-3">Explore Next</h2>
        <div className="flex flex-wrap gap-2">
          <Link to="/" className="px-3.5 py-2 rounded-xl bg-gray-100 dark:bg-gray-800 text-xs font-bold text-gray-800 dark:text-gray-200 hover:bg-blue-50 hover:text-[#1877F2] transition-colors flex items-center gap-1.5">
            Home <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <Link to="/lab" className="px-3.5 py-2 rounded-xl bg-gray-100 dark:bg-gray-800 text-xs font-bold text-gray-800 dark:text-gray-200 hover:bg-blue-50 hover:text-[#1877F2] transition-colors flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5" /> Lab
          </Link>
          <Link to="/friends" className="px-3.5 py-2 rounded-xl bg-gray-100 dark:bg-gray-800 text-xs font-bold text-gray-800 dark:text-gray-200 hover:bg-blue-50 hover:text-[#1877F2] transition-colors flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" /> Friends
          </Link>
          <Link to="/messages" className="px-3.5 py-2 rounded-xl bg-gray-100 dark:bg-gray-800 text-xs font-bold text-gray-800 dark:text-gray-200 hover:bg-blue-50 hover:text-[#1877F2] transition-colors flex items-center gap-1.5">
            <MessageCircle className="w-3.5 h-3.5" /> Inbox
          </Link>
          <Link to="/cinema" className="px-3.5 py-2 rounded-xl bg-gray-100 dark:bg-gray-800 text-xs font-bold text-gray-800 dark:text-gray-200 hover:bg-blue-50 hover:text-[#1877F2] transition-colors flex items-center gap-1.5">
            <Tv className="w-3.5 h-3.5" /> Cinema
          </Link>
          <Link to="/meet" className="px-3.5 py-2 rounded-xl bg-gray-100 dark:bg-gray-800 text-xs font-bold text-gray-800 dark:text-gray-200 hover:bg-blue-50 hover:text-[#1877F2] transition-colors flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" /> Meet
          </Link>
        </div>
      </div>
    </div>
  );
};

export default Nexto;

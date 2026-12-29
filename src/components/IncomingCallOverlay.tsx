import React, { useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Phone, PhoneOff, Video, Lock } from 'lucide-react';
import { useGlobalStore } from '@/store/useGlobalStore';
import { useAuth } from '@/contexts/AuthContext';
import { ProfileAvatar } from '@/components/ProfileAvatar';
import { dismissAndroidIncomingCall } from '@/services/androidNativeBridge';

export const IncomingCallOverlay: React.FC = () => {
  const incomingCall = useGlobalStore((s) => s.incomingCallPopup);
  const clearIncomingCallPopup = useGlobalStore((s) => s.clearIncomingCallPopup);
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const ringTimerRef = useRef<number | null>(null);
  const ringAudioCtxRef = useRef<AudioContext | null>(null);

  // Auto-clear popup if user already navigated into this call room
  useEffect(() => {
    if (!incomingCall) return;
    if (location.pathname.startsWith('/meet')) {
      const params = new URLSearchParams(location.search);
      const code = params.get('code') || '';
      if (!code || code.toUpperCase() === incomingCall.roomCode.toUpperCase()) {
        clearIncomingCallPopup();
      }
    }
  }, [location.pathname, location.search, incomingCall, clearIncomingCallPopup]);

  // Soft WhatsApp-style incoming ring chime + vibration + 45s safety auto-dismiss
  useEffect(() => {
    if (!incomingCall) return;

    const playChime = () => {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = ringAudioCtxRef.current || new AudioCtx();
          ringAudioCtxRef.current = ctx;
          if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
          }
          const now = ctx.currentTime;
          const playPulse = (startOffset: number, freq1: number, freq2: number) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq1, now + startOffset);
            osc.frequency.setValueAtTime(freq2, now + startOffset + 0.14);
            gain.gain.setValueAtTime(0.001, now + startOffset);
            gain.gain.linearRampToValueAtTime(0.18, now + startOffset + 0.03);
            gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + 0.34);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + startOffset);
            osc.stop(now + startOffset + 0.36);
          };
          playPulse(0, 659.25, 880);
          playPulse(0.42, 659.25, 987.77);
        }
      } catch {}

      try {
        if ('vibrate' in navigator) {
          navigator.vibrate([260, 180, 260]);
        }
      } catch {}
    };

    playChime();
    ringTimerRef.current = window.setInterval(playChime, 2400);

    const expireTimer = window.setTimeout(() => {
      dismissAndroidIncomingCall();
      clearIncomingCallPopup(incomingCall.roomCode);
    }, 45000);

    return () => {
      if (ringTimerRef.current) {
        clearInterval(ringTimerRef.current);
        ringTimerRef.current = null;
      }
      clearTimeout(expireTimer);
      try {
        if ('vibrate' in navigator) navigator.vibrate(0);
      } catch {}
      if (ringAudioCtxRef.current) {
        try {
          ringAudioCtxRef.current.close();
        } catch {}
        ringAudioCtxRef.current = null;
      }
    };
  }, [incomingCall?.roomCode, clearIncomingCallPopup]);

  if (!incomingCall) return null;

  const isVideo = incomingCall.callType === 'VIDEO';

  const handleDecline = async () => {
    const callerId = incomingCall.callerId;
    const roomCode = incomingCall.roomCode;
    dismissAndroidIncomingCall();
    clearIncomingCallPopup();

    if (callerId) {
      try {
        const { supabase } = await import('@/lib/supabase');
        const ch: any = supabase.channel(`user_notifications_${callerId}`);
        const sigPayload = {
          type: 'DECLINE_CALL',
          room_code: roomCode,
          sender_id: currentUser?.id || '',
          sender_name: currentUser?.display_name || currentUser?.username || 'User',
          timestamp: Date.now(),
        };
        if (typeof ch.httpSend === 'function') {
          ch.httpSend('CALL_SIGNAL', sigPayload).catch(() => {});
        } else {
          ch.send({ type: 'broadcast', event: 'CALL_SIGNAL', payload: sigPayload }).catch(() => {});
        }
      } catch {}
    }
  };

  const handleAccept = () => {
    const { roomCode, callerId, callerName, callerAvatar, callType } = incomingCall;
    try {
      sessionStorage.setItem(
        `meet_call_target_${roomCode}`,
        JSON.stringify({
          id: callerId,
          name: callerName,
          avatar: callerAvatar || '',
        })
      );
    } catch {}
    dismissAndroidIncomingCall();
    clearIncomingCallPopup();
    const targetUrl = `/meet?code=${encodeURIComponent(roomCode)}&autoAccept=1&call=${callType}${
      callerId ? `&caller=${encodeURIComponent(callerId)}` : ''
    }${callerName ? `&callerName=${encodeURIComponent(callerName)}` : ''}`;
    navigate(targetUrl);
  };

  return (
    <div
      className="fixed inset-0 z-[500] flex items-center justify-center bg-[#0b141a]/95 backdrop-blur-xl px-5 py-8 select-none animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label="Incoming call"
    >
      {/* Subtle radial WhatsApp-inspired dark teal glow */}
      <div
        className="pointer-events-none absolute inset-0 opacity-45"
        style={{
          background:
            'radial-gradient(circle at 50% 34%, rgba(37, 211, 102, 0.22), rgba(11, 20, 26, 0) 65%)',
        }}
      />

      <div className="relative z-10 flex w-full max-w-sm flex-col items-center justify-between min-h-[78vh] max-h-[640px] py-4 text-center">
        {/* Top Security Badge */}
        <div className="flex flex-col items-center gap-1.5">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/10 text-[11px] font-semibold tracking-wide text-emerald-300">
            <Lock size={12} />
            <span>End-to-end encrypted P2P</span>
          </div>
          <p className="text-xs font-medium tracking-wide text-slate-300 uppercase mt-1">
            {isVideo ? 'Next Video Call' : 'Next Voice Call'}
          </p>
        </div>

        {/* Center Caller Avatar & Name */}
        <div className="flex flex-col items-center my-auto">
          <div className="relative flex items-center justify-center mb-6">
            <span className="absolute w-36 h-36 rounded-full bg-[#25D366]/20 animate-ping" />
            <span className="absolute w-32 h-32 rounded-full border-2 border-[#25D366]/50 animate-pulse" />
            <ProfileAvatar
              userId={incomingCall.callerId}
              defaultAvatar={incomingCall.callerAvatar}
              name={incomingCall.callerName}
              className="relative z-10 w-28 h-28 rounded-full object-cover shadow-2xl border-2 border-white/25"
            />
          </div>

          <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight max-w-[280px] truncate">
            {incomingCall.callerName || 'Next User'}
          </h2>
          <p className="text-sm text-emerald-300/90 font-medium mt-1.5">
            {isVideo ? 'Incoming video call...' : 'Incoming voice call...'}
          </p>
        </div>

        {/* Bottom WhatsApp-style Decline / Answer Actions (>=44px touch targets) */}
        <div className="flex items-center justify-center gap-14 w-full pb-2">
          <button
            type="button"
            onClick={handleDecline}
            className="flex flex-col items-center gap-2.5 group focus:outline-none"
          >
            <div className="w-16 h-16 rounded-full bg-red-500 group-hover:bg-red-600 flex items-center justify-center shadow-xl shadow-red-600/35 transition-transform active:scale-90">
              <PhoneOff size={26} className="text-white" />
            </div>
            <span className="text-xs font-semibold tracking-wide text-slate-300">Decline</span>
          </button>

          <button
            type="button"
            onClick={handleAccept}
            className="flex flex-col items-center gap-2.5 group focus:outline-none"
          >
            <div className="w-16 h-16 rounded-full bg-[#25D366] group-hover:bg-[#1ebe5d] flex items-center justify-center shadow-xl shadow-[#25D366]/40 transition-transform active:scale-90 animate-bounce">
              {isVideo ? <Video size={26} className="text-white" /> : <Phone size={26} className="text-white" />}
            </div>
            <span className="text-xs font-semibold tracking-wide text-emerald-300">Accept</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default IncomingCallOverlay;

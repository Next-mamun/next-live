import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useNavigate, useSearchParams, useParams } from 'react-router-dom';
import { Peer, DataConnection, MediaConnection } from 'peerjs';
import {
  Mic, MicOff, Video, VideoOff,
  Users, LogOut, Send, Trash2, Image as ImageIcon,
  Phone, PhoneOff, Square, Copy, Check,
  X, Volume2, VolumeX, RefreshCw, Lock
} from 'lucide-react';
import { toast } from 'sonner';
import { VideoStreamPlayer } from '@/components/VideoStreamPlayer';
import { RemoteAudioStream } from '@/components/RemoteAudioStream';
import { ProfileAvatar } from '@/components/ProfileAvatar';
import { getDynamicIceConfig } from '@/lib/webrtcConfig';
import { useContentFilter } from '@/hooks/useContentFilter';
import {
  createSafeAudioRecorder,
  getMediaPermissionErrorMessage,
  requestAudioStream,
  requestCallMediaStream,
  requestCameraStream,
} from '@/services/permissionsService';
import { triggerNotification, resolveSyncHttpsAvatar } from '@/services/notificationService';
import {
  triggerAndroidIncomingCall,
  dismissAndroidIncomingCall,
  setAndroidCallAudioRoute,
} from '@/services/androidNativeBridge';
import { fetchProfileSmart } from '@/lib/profileSync';
import { useGlobalStore } from '@/store/useGlobalStore';

interface UserProfile {
  id: string;
  name: string;
  username: string;
  avatar: string;
}

interface ChatMessage {
  id: string;
  sender: UserProfile;
  text: string;
  timestamp: number;
  imageUrl?: string;
  audioUrl?: string;
  type: 'TEXT' | 'IMAGE' | 'VOICE';
  isViewOnce?: boolean;
}

interface PeerInfo {
  id: string;
  profile?: UserProfile;
  conn: DataConnection;
  joinedAt: number;
  isTyping?: boolean;
}

interface Participant {
  id: string;
  name: string;
  username?: string;
  avatar?: string;
  isHost: boolean;
}

const Meet: React.FC = () => {
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const { scanFile } = useContentFilter();
  const [searchParams] = useSearchParams();
  const params = useParams();
  const urlRoomCode = searchParams.get('code') || params.id || '';
  const urlIsHost = searchParams.get('host') === 'true';
  const urlCallType = searchParams.get('call') as 'AUDIO' | 'VIDEO' | null;
  const urlCalleeId = searchParams.get('callee') || '';
  const urlCalleeName = searchParams.get('calleeName') || '';
  const urlCallerId = searchParams.get('caller') || '';
  const urlCallerName = searchParams.get('callerName') || '';
  const urlAutoAccept = searchParams.get('autoAccept') === '1';

  const [roomCode, setRoomCode] = useState(urlRoomCode);
  const [joinCode, setJoinCode] = useState(urlRoomCode);
  const [isHost, setIsHost] = useState(urlIsHost);
  const [view, setView] = useState<'ENTRY' | 'LOBBY' | 'ROOM'>(() => {
    if (urlRoomCode) return urlIsHost && !urlCallType ? 'LOBBY' : 'ROOM';
    try {
      const savedType = sessionStorage.getItem('active_room_type');
      const savedCode = sessionStorage.getItem('active_room_code');
      if (savedType === 'meet' && savedCode) return 'ROOM';
    } catch (_) {}
    return 'ENTRY';
  });
  const [isCopied, setIsCopied] = useState(false);

  // Target 1:1 call participant metadata (for WhatsApp Calling / Ringing UI)
  const directTargetId = urlCalleeId || urlCallerId || '';
  const [targetPeerProfile, setTargetPeerProfile] = useState<{ id: string; name: string; avatar: string } | null>(() => {
    if (urlRoomCode) {
      try {
        const raw = sessionStorage.getItem(`meet_call_target_${urlRoomCode}`);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.name || parsed?.id) return parsed;
        }
      } catch {}
    }
    if (directTargetId || urlCalleeName || urlCallerName) {
      return {
        id: directTargetId,
        name: urlCalleeName || urlCallerName || 'Friend',
        avatar: '',
      };
    }
    return null;
  });

  // P2P State
  const peerRef = useRef<Peer | null>(null);
  const dataConnsRef = useRef<Record<string, DataConnection>>({});
  const activeMediaCallsRef = useRef<Record<string, MediaConnection>>({});
  const pendingIncomingCallsRef = useRef<MediaConnection[]>([]);
  const [peers, setPeers] = useState<Record<string, PeerInfo>>({});
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [showParticipants, setShowParticipants] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');

  // Media Streams & Call State
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [callType, setCallType] = useState<'AUDIO' | 'VIDEO' | null>(null);
  const [callPhase, setCallPhase] = useState<'IDLE' | 'CALLING' | 'CONNECTED'>('IDLE');
  const [incomingCall, setIncomingCall] = useState<{ callerId: string; callerName: string; callType: 'AUDIO' | 'VIDEO'; profile?: UserProfile } | null>(null);
  const [callDuration, setCallDuration] = useState(0);
  const [micEnabled, setMicEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [speakerEnabled, setSpeakerEnabled] = useState(true);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [remoteVideoPrompt, setRemoteVideoPrompt] = useState(false);

  const callTimerRef = useRef<any>(null);
  const ringtoneRef = useRef<HTMLAudioElement | null>(null);
  const ringbackTimerRef = useRef<any>(null);
  const ringbackAudioCtxRef = useRef<AudioContext | null>(null);
  const isSwitchingModeRef = useRef(false);

  // Voice Recording UX
  const [recordState, setRecordState] = useState<'IDLE' | 'RECORDING' | 'PREVIEW'>('IDLE');
  const [recordingDuration, setRecordingDuration] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const [previewAudioUrl, setPreviewAudioUrl] = useState<string | null>(null);
  const recordingTimerRef = useRef<any>(null);

  // Image Preview & View Once
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [isViewOnce, setIsViewOnce] = useState(false);
  const [viewedMessages, setViewedMessages] = useState<Set<string>>(new Set());
  const [viewingOnceMedia, setViewingOnceMedia] = useState<ChatMessage | null>(null);

  // Keep-alive & Background timers
  const pingIntervalRef = useRef<any>(null);
  const audioContextRef = useRef<AudioContext | null>(null);

  // Fresh Refs for callbacks (no stale closures!)
  const amIInCallRef = useRef(false);
  const localStreamRef = useRef<MediaStream | null>(null);
  const callTypeRef = useRef<'AUDIO' | 'VIDEO' | null>(null);
  const callPhaseRef = useRef<'IDLE' | 'CALLING' | 'CONNECTED'>('IDLE');
  const currentUserRef = useRef(currentUser);
  const urlAutoAcceptRef = useRef(urlAutoAccept);
  const urlCallTypeRef = useRef(urlCallType);
  const urlCalleeIdRef = useRef(urlCalleeId);
  const directTargetIdRef = useRef(directTargetId);
  const peersRef = useRef(peers);
  const isHostRef = useRef(isHost);
  const roomCodeRef = useRef(roomCode);

  useEffect(() => { peersRef.current = peers; }, [peers]);
  useEffect(() => { isHostRef.current = isHost; }, [isHost]);
  useEffect(() => { roomCodeRef.current = roomCode; }, [roomCode]);
  useEffect(() => { currentUserRef.current = currentUser; }, [currentUser]);
  useEffect(() => { urlAutoAcceptRef.current = urlAutoAccept; }, [urlAutoAccept]);
  useEffect(() => { urlCallTypeRef.current = urlCallType; }, [urlCallType]);
  useEffect(() => { urlCalleeIdRef.current = urlCalleeId; }, [urlCalleeId]);
  useEffect(() => { directTargetIdRef.current = directTargetId; }, [directTargetId]);

  // Resolve target user avatar/name from Supabase/Firestore if missing
  useEffect(() => {
    if (!directTargetId) return;
    if (targetPeerProfile?.avatar && targetPeerProfile?.name && targetPeerProfile.name !== 'Friend') return;
    let cancelled = false;
    fetchProfileSmart(directTargetId)
      .then((prof) => {
        if (cancelled || !prof) return;
        const resolved = {
          id: prof.id || directTargetId,
          name: prof.display_name || prof.name || prof.username || targetPeerProfile?.name || 'Friend',
          avatar: prof.avatar_url || prof.avatar || targetPeerProfile?.avatar || '',
        };
        setTargetPeerProfile(resolved);
        if (urlRoomCode) {
          try {
            sessionStorage.setItem(`meet_call_target_${urlRoomCode}`, JSON.stringify(resolved));
          } catch {}
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [directTargetId, urlRoomCode]);

  // Audio Context Keep-Alive for Mobile
  const initAudioContext = () => {
    if (!audioContextRef.current) {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new AudioCtx();
        audioContextRef.current = ctx;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        gain.gain.value = 0.0001;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
      } catch (e) {}
    }
  };

  useEffect(() => {
    try {
      ringtoneRef.current = new Audio('https://actions.google.com/sounds/v1/alarms/phone_ringing.ogg');
      ringtoneRef.current.loop = true;
    } catch (e) {
      console.warn('Audio ringtone warning:', e);
    }
  }, []);

  const stopRingbackTone = useCallback(() => {
    if (ringbackTimerRef.current) {
      clearInterval(ringbackTimerRef.current);
      ringbackTimerRef.current = null;
    }
    if (ringbackAudioCtxRef.current) {
      try { ringbackAudioCtxRef.current.close(); } catch {}
      ringbackAudioCtxRef.current = null;
    }
  }, []);

  const startRingbackTone = useCallback(() => {
    stopRingbackTone();
    const pulse = () => {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = ringbackAudioCtxRef.current || new AudioCtx();
        ringbackAudioCtxRef.current = ctx;
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(440, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.08, now + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.9);
      } catch {}
    };
    pulse();
    ringbackTimerRef.current = setInterval(pulse, 3200);
  }, [stopRingbackTone]);

  // --------------------------------------------------------------------------
  // BROADCAST HELPER
  // --------------------------------------------------------------------------
  const broadcast = useCallback((data: any) => {
    Object.values(dataConnsRef.current).forEach((conn) => {
      if (conn && conn.open) {
        try {
          conn.send(data);
        } catch (e) {
          console.warn('Meet broadcast error:', e);
        }
      }
    });
  }, []);

  const syncPeerIdentity = useCallback((conn: DataConnection) => {
    const u = currentUserRef.current;
    if (!u || !conn?.open) return;
    try {
      conn.send({
        type: 'PEER_IDENTITY',
        user: {
          id: u.id,
          name: u.display_name || (u as any).name || u.username || 'Next User',
          username: u.username || '',
          avatar: resolveSyncHttpsAvatar(u) || u.avatar_url || '',
        },
      });
    } catch {}
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    Object.values(dataConnsRef.current).forEach((conn) => {
      if (conn?.open) syncPeerIdentity(conn);
    });
  }, [currentUser, syncPeerIdentity]);

  // --------------------------------------------------------------------------
  // MEDIA CALL ATTACHMENT & DURATION SYNC
  // --------------------------------------------------------------------------
  const markCallConnected = useCallback((remoteStream: MediaStream) => {
    stopRingbackTone();
    if (ringtoneRef.current) {
      try {
        ringtoneRef.current.pause();
        ringtoneRef.current.currentTime = 0;
      } catch {}
    }
    if (callPhaseRef.current !== 'CONNECTED') {
      callPhaseRef.current = 'CONNECTED';
      setCallPhase('CONNECTED');
      setCallDuration(0);
      clearInterval(callTimerRef.current);
      callTimerRef.current = setInterval(() => setCallDuration((p) => p + 1), 1000);
    }
    // If remote stream brings live video tracks while we were in AUDIO mode, switch layout cleanly
    const hasRemoteVideo = remoteStream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled);
    if (hasRemoteVideo && callTypeRef.current === 'AUDIO') {
      callTypeRef.current = 'VIDEO';
      setCallType('VIDEO');
      if (!localStreamRef.current?.getVideoTracks().length) {
        setRemoteVideoPrompt(true);
      }
    }
  }, [stopRingbackTone]);

  const attachMediaCallListeners = useCallback((call: MediaConnection) => {
    const prevCall = activeMediaCallsRef.current[call.peer];
    activeMediaCallsRef.current[call.peer] = call;

    call.on('stream', (remoteStream) => {
      setRemoteStreams((prev) => ({ ...prev, [call.peer]: remoteStream }));
      markCallConnected(remoteStream);
      // Close old replaced MediaConnection only after new stream is live
      if (prevCall && prevCall !== call) {
        setTimeout(() => {
          try { prevCall.close(); } catch {}
        }, 400);
      }
    });

    call.on('close', () => {
      if (activeMediaCallsRef.current[call.peer] === call) {
        delete activeMediaCallsRef.current[call.peer];
        setRemoteStreams((prev) => {
          const next = { ...prev };
          delete next[call.peer];
          return next;
        });
      }
    });

    call.on('error', () => {
      if (activeMediaCallsRef.current[call.peer] === call) {
        delete activeMediaCallsRef.current[call.peer];
      }
    });
  }, [markCallConnected]);

  const initiatePeerMediaCall = useCallback((peerId: string, stream: MediaStream, type: 'AUDIO' | 'VIDEO', isUpgrade = false) => {
    if (!peerRef.current || peerRef.current.destroyed || !stream) return;
    try {
      const call = peerRef.current.call(peerId, stream, { metadata: { type, isUpgrade } });
      if (call) {
        attachMediaCallListeners(call);
      }
    } catch (e) {
      console.warn('[Meet] peer.call warning:', e);
    }
  }, [attachMediaCallListeners]);

  // --------------------------------------------------------------------------
  // MODULE 1: PREDICTABLE DIRECT MATCHMAKING & RECONNECT
  // --------------------------------------------------------------------------
  const getHostPeerId = (code: string) => `next-room-${code.trim().toLowerCase()}`;
  const getGuestPeerId = (code: string) => `next-room-${code.trim().toLowerCase()}-guest-${Math.random().toString(36).slice(2, 8)}`;

  const handlePeerDisconnect = useCallback((peerId: string) => {
    delete dataConnsRef.current[peerId];
    if (activeMediaCallsRef.current[peerId]) {
      try { activeMediaCallsRef.current[peerId].close(); } catch {}
      delete activeMediaCallsRef.current[peerId];
    }
    setPeers((prev) => {
      const updated = { ...prev };
      delete updated[peerId];
      return updated;
    });
    setRemoteStreams((prev) => {
      const updated = { ...prev };
      delete updated[peerId];
      return updated;
    });
  }, []);

  // Forward declaration via ref for peer data handler
  const acceptCallFromSignalRef = useRef<(incomingType: 'AUDIO' | 'VIDEO', callerPeerId?: string, callerName?: string, callerProfile?: UserProfile) => void>(() => {});

  const handlePeerData = useCallback((data: any, peerId: string) => {
    switch (data.type) {
      case 'PING':
        try {
          dataConnsRef.current[peerId]?.send({ type: 'PONG' });
        } catch (e) {}
        break;

      case 'PONG':
        break;

      case 'PEER_IDENTITY':
        setPeers((prev) => {
          const existing = prev[peerId];
          const conn = existing?.conn || dataConnsRef.current[peerId];
          if (!conn) return prev;
          return {
            ...prev,
            [peerId]: {
              id: peerId,
              conn,
              joinedAt: existing?.joinedAt || Date.now(),
              isTyping: false,
              profile: data.user,
            },
          };
        });
        if (data.user?.name) {
          setTargetPeerProfile((prev) => ({
            id: data.user.id || prev?.id || peerId,
            name: data.user.name || prev?.name || 'Friend',
            avatar: data.user.avatar || prev?.avatar || '',
          }));
        }
        break;

      case 'SYNC_PARTICIPANTS':
        if (!isHostRef.current && Array.isArray(data.participants)) {
          setParticipants(data.participants);
        }
        break;

      case 'CHAT_MESSAGE':
        setChatMessages((prev) => [...prev, data.message]);
        scrollToBottom();
        break;

      case 'TYPING':
        if (data.user) {
          window.dispatchEvent(new CustomEvent('P2P_SIGNAL', { detail: { data, peerId } }));
        }
        setPeers((prev) => {
          if (!prev[peerId]) return prev;
          return { ...prev, [peerId]: { ...prev[peerId], isTyping: data.isTyping } };
        });
        break;

      case 'SEEN':
        window.dispatchEvent(new CustomEvent('P2P_SIGNAL', { detail: { data, peerId } }));
        break;

      case 'DELETE_MESSAGE':
        setChatMessages((prev) => prev.filter((m) => m.id !== data.messageId));
        break;

      case 'RINGING':
        if (data.profile?.name || data.callerName) {
          setTargetPeerProfile((prev) => ({
            id: data.profile?.id || prev?.id || peerId,
            name: data.callerName || data.profile?.name || prev?.name || 'Friend',
            avatar: data.profile?.avatar || prev?.avatar || '',
          }));
        }
        if (!amIInCallRef.current) {
          const incomingType: 'AUDIO' | 'VIDEO' = data.callType === 'VIDEO' ? 'VIDEO' : 'AUDIO';
          if (urlAutoAcceptRef.current) {
            acceptCallFromSignalRef.current(incomingType, peerId, data.callerName, data.profile);
          } else {
            setIncomingCall({
              callerId: peerId,
              callerName: data.callerName || 'Incoming Call',
              callType: incomingType,
              profile: data.profile,
            });
            ringtoneRef.current?.play().catch(() => {});
            triggerAndroidIncomingCall({
              callerId: data.profile?.id || peerId,
              callerName: data.callerName || 'Incoming Call',
              callType: incomingType,
              callerAvatar: data.profile?.avatar || '',
              roomUrl: `/meet?code=${encodeURIComponent(roomCodeRef.current)}&autoAccept=1&call=${incomingType}`,
              roomCode: roomCodeRef.current,
            });
          }
        }
        break;

      case 'CANCEL_RING':
        setIncomingCall(null);
        dismissAndroidIncomingCall();
        useGlobalStore.getState().clearIncomingCallPopup(roomCodeRef.current);
        ringtoneRef.current?.pause();
        if (ringtoneRef.current) ringtoneRef.current.currentTime = 0;
        if (amIInCallRef.current && callPhaseRef.current === 'CALLING') {
          toast.info('Call ended');
          endCallRef.current(false);
        }
        break;

      case 'JOINED_CALL':
        stopRingbackTone();
        if (localStreamRef.current && amIInCallRef.current && !activeMediaCallsRef.current[peerId]) {
          initiatePeerMediaCall(peerId, localStreamRef.current, callTypeRef.current || 'AUDIO');
        }
        break;

      case 'CALL_MODE_SWITCH': {
        const nextMode: 'AUDIO' | 'VIDEO' = data.mode === 'VIDEO' ? 'VIDEO' : 'AUDIO';
        callTypeRef.current = nextMode;
        setCallType(nextMode);
        if (nextMode === 'VIDEO') {
          setAndroidCallAudioRoute(true, true);
          setSpeakerEnabled(true);
          const hasLocalVideo = Boolean(localStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live'));
          if (!hasLocalVideo) {
            setRemoteVideoPrompt(true);
            toast.info(`${data.fromName || targetPeerProfile?.name || 'Friend'} switched to video`);
          }
        } else {
          setRemoteVideoPrompt(false);
        }
        break;
      }

      case 'MEDIA_VIEWED':
        setViewedMessages((prev) => new Set(prev).add(data.messageId));
        break;
    }
  }, [initiatePeerMediaCall, stopRingbackTone, targetPeerProfile?.name]);

  const setupDataConnection = useCallback((conn: DataConnection, hostMode: boolean, cleanCode: string) => {
    dataConnsRef.current[conn.peer] = conn;

    conn.on('open', () => {
      console.log(`[Meet] Data connection opened with: ${conn.peer}`);
      syncPeerIdentity(conn);

      setPeers((prev) => ({
        ...prev,
        [conn.peer]: {
          id: conn.peer,
          conn,
          joinedAt: Date.now(),
          isTyping: false,
        },
      }));

      // Host actively notifies & calls newly connected peer (fixes race condition when callee opens /meet after host)
      if (hostMode && amIInCallRef.current) {
        const u = currentUserRef.current;
        const activeType = callTypeRef.current || 'AUDIO';
        try {
          conn.send({
            type: 'RINGING',
            callerName: u?.display_name || u?.username || 'Someone',
            callType: activeType,
            profile: u
              ? {
                  id: u.id,
                  name: u.display_name || u.username || 'Next User',
                  username: u.username || '',
                  avatar: resolveSyncHttpsAvatar(u) || u.avatar_url || '',
                }
              : undefined,
          });
        } catch {}
        if (localStreamRef.current) {
          initiatePeerMediaCall(conn.peer, localStreamRef.current, activeType);
        }
      }

      if (!hostMode) {
        setView('ROOM');
        sessionStorage.setItem('active_room_code', cleanCode);
        sessionStorage.setItem('active_room_type', 'meet');
        sessionStorage.setItem('active_room_is_host', 'false');
        if (amIInCallRef.current && localStreamRef.current) {
          try {
            conn.send({ type: 'JOINED_CALL', callType: callTypeRef.current || urlCallTypeRef.current || 'AUDIO' });
          } catch {}
          initiatePeerMediaCall(conn.peer, localStreamRef.current, callTypeRef.current || urlCallTypeRef.current || 'AUDIO');
        }
      }
    });

    conn.on('data', (data: any) => {
      handlePeerData(data, conn.peer);
    });

    conn.on('close', () => handlePeerDisconnect(conn.peer));
    conn.on('error', () => handlePeerDisconnect(conn.peer));
  }, [handlePeerData, handlePeerDisconnect, initiatePeerMediaCall, syncPeerIdentity]);

  const connectToHost = useCallback((peer: Peer, cleanCode: string) => {
    if (!peer || peer.destroyed) return;
    const hostId = getHostPeerId(cleanCode);
    const conn = peer.connect(hostId, { reliable: true });
    setupDataConnection(conn, false, cleanCode);
  }, [setupDataConnection]);

  const initPeerJS = useCallback((activeCode: string, hostMode: boolean) => {
    if (peerRef.current) {
      try { peerRef.current.destroy(); } catch (e) {}
      peerRef.current = null;
    }

    initAudioContext();
    const cleanCode = activeCode.trim().toUpperCase();
    const targetPeerId = hostMode ? getHostPeerId(cleanCode) : getGuestPeerId(cleanCode);

    console.log(`[Meet] Initializing PeerJS: ${targetPeerId} (Host: ${hostMode})`);

    const peer = new Peer(targetPeerId, {
      config: getDynamicIceConfig(),
    });

    peer.on('open', (id) => {
      console.log('[Meet] Peer open with ID:', id);

      if (!hostMode) {
        connectToHost(peer, cleanCode);
      }

      if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = setInterval(() => {
        broadcast({ type: 'PING', timestamp: Date.now() });
      }, 2500);
    });

    peer.on('connection', (conn) => {
      setupDataConnection(conn, hostMode, cleanCode);
    });

    peer.on('call', (call) => {
      const stream = localStreamRef.current || (window as any).meetLocalStream;
      if (amIInCallRef.current && stream) {
        call.answer(stream);
        attachMediaCallListeners(call);
      } else if (urlAutoAcceptRef.current || amIInCallRef.current) {
        // Callee media stream is still initializing — queue and answer immediately once resolved
        pendingIncomingCallsRef.current.push(call);
      } else {
        // Fallback: store call in case user taps Accept within a few seconds
        pendingIncomingCallsRef.current.push(call);
      }
    });

    let retryCount = 0;
    const maxRetries = 6;

    peer.on('error', (err: any) => {
      const errType = err?.type;
      if (errType === 'unavailable-id' && hostMode) {
        setTimeout(() => {
          if (peerRef.current && !peerRef.current.destroyed) {
            initPeerJS(cleanCode, true);
          }
        }, 1200);
      } else if (errType === 'peer-unavailable' && !hostMode) {
        if (retryCount < maxRetries) {
          retryCount++;
          setTimeout(() => {
            if (peerRef.current && !peerRef.current.destroyed) {
              connectToHost(peerRef.current, cleanCode);
            }
          }, 1500);
        } else {
          toast.error(`Meet #${cleanCode} host is currently offline.`);
        }
      } else {
        console.warn('[Meet] Peer notice:', err?.message || err);
      }
    });

    peerRef.current = peer;
  }, [attachMediaCallListeners, broadcast, connectToHost, setupDataConnection]);

  // --------------------------------------------------------------------------
  // PARTICIPANT SYNC & LOBBY SYNC
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (isHost && currentUser) {
      const hostUser: Participant = {
        id: currentUser.id,
        name: currentUser.display_name || (currentUser as any)?.name || currentUser.username || (currentUser as any)?.email?.split('@')[0] || 'Host',
        username: currentUser.username || '',
        avatar: currentUser.avatar_url || '',
        isHost: true,
      };

      const guestUsers: Participant[] = Object.values(peers).map((p) => ({
        id: p.profile?.id || p.id,
        name: p.profile?.name || 'Guest',
        username: p.profile?.username || '',
        avatar: p.profile?.avatar || '',
        isHost: false,
      }));

      const uniqueMap = new Map<string, Participant>();
      [hostUser, ...guestUsers].forEach((item) => {
        if (item?.id && !uniqueMap.has(item.id)) {
          uniqueMap.set(item.id, item);
        }
      });

      const allParticipants = Array.from(uniqueMap.values());
      setParticipants(allParticipants);
      broadcast({ type: 'SYNC_PARTICIPANTS', participants: allParticipants });
    } else if (!isHost && currentUser && participants.length === 0) {
      setParticipants([
        {
          id: currentUser.id,
          name: currentUser.display_name || (currentUser as any)?.name || currentUser.username || (currentUser as any)?.email?.split('@')[0] || 'Guest',
          username: currentUser.username || '',
          avatar: currentUser.avatar_url || '',
          isHost: false,
        },
      ]);
    }
  }, [peers, isHost, currentUser, broadcast]);

  // --------------------------------------------------------------------------
  // CALL ENGINE (WHATSAPP CALLING, AUTO-ACCEPT & LIVE VOICE <-> VIDEO SWITCH)
  // --------------------------------------------------------------------------
  const getMediaStreamWithHDAudio = async (type: 'AUDIO' | 'VIDEO') => {
    return await requestCallMediaStream(type);
  };

  const flushPendingIncomingCalls = useCallback((stream: MediaStream) => {
    if (pendingIncomingCallsRef.current.length === 0) return;
    const queued = [...pendingIncomingCallsRef.current];
    pendingIncomingCallsRef.current = [];
    queued.forEach((call) => {
      try {
        call.answer(stream);
        attachMediaCallListeners(call);
      } catch {}
    });
  }, [attachMediaCallListeners]);

  const startCall = async (type: 'AUDIO' | 'VIDEO') => {
    try {
      const stream = await getMediaStreamWithHDAudio(type);
      localStreamRef.current = stream;
      setLocalStream(stream);
      (window as any).meetLocalStream = stream;

      callTypeRef.current = type;
      setCallType(type);
      setMicEnabled(true);
      setVideoEnabled(type === 'VIDEO');
      setRemoteVideoPrompt(false);
      amIInCallRef.current = true;

      const defaultSpeaker = type === 'VIDEO';
      setSpeakerEnabled(defaultSpeaker);
      setAndroidCallAudioRoute(defaultSpeaker, true);

      const hasRemoteAlready = Object.keys(remoteStreams).length > 0;
      callPhaseRef.current = hasRemoteAlready ? 'CONNECTED' : 'CALLING';
      setCallPhase(hasRemoteAlready ? 'CONNECTED' : 'CALLING');

      if (!hasRemoteAlready) {
        startRingbackTone();
      } else {
        setCallDuration(0);
        clearInterval(callTimerRef.current);
        callTimerRef.current = setInterval(() => setCallDuration((p) => p + 1), 1000);
      }

      flushPendingIncomingCalls(stream);

      const u = currentUserRef.current;
      broadcast({
        type: 'RINGING',
        callerName: u?.display_name || u?.username || 'Someone',
        callType: type,
        profile: u
          ? {
              id: u.id,
              name: u.display_name || u.username || 'Next User',
              username: u.username || '',
              avatar: resolveSyncHttpsAvatar(u) || u.avatar_url || '',
            }
          : undefined,
      });

      const notifiedPeerIds = new Set<string>();
      Object.values(peersRef.current).forEach((p) => {
        if (p.profile?.id) notifiedPeerIds.add(p.profile.id);
        initiatePeerMediaCall(p.id, stream, type);
      });

      // Only send a push from Meet.tsx if NOT already launched from Messages.tsx (avoid double call push)
      if (!urlCalleeIdRef.current) {
        const senderName = u?.display_name || u?.username || 'Someone';
        const senderAvatar = resolveSyncHttpsAvatar(u);
        notifiedPeerIds.forEach((uid) => {
          if (!uid || uid === u?.id) return;
          triggerNotification(
            uid,
            `${type === 'VIDEO' ? '🎥' : '📞'} ${senderName}`,
            `Incoming ${type === 'VIDEO' ? 'Video' : 'Voice'} Call — Tap to answer`,
            {
              type: 'incoming_call',
              call_type: type,
              room_code: roomCodeRef.current,
              sender_id: u?.id || '',
              sender_name: senderName,
              sender_avatar: senderAvatar,
              url: `/meet?code=${roomCodeRef.current}&autoAccept=1&call=${type}&caller=${encodeURIComponent(u?.id || '')}&callerName=${encodeURIComponent(senderName)}`,
              notif_id: `call_${roomCodeRef.current}`,
            }
          );
        });
      }
    } catch (err) {
      toast.error(
        getMediaPermissionErrorMessage(
          err,
          type === 'VIDEO' ? 'Camera or Mic access denied.' : 'Mic access denied.'
        )
      );
    }
  };

  const acceptCallWithMode = useCallback(async (
    type: 'AUDIO' | 'VIDEO',
    _callerPeerId?: string,
    callerName?: string,
    callerProfile?: UserProfile
  ) => {
    if (amIInCallRef.current && localStreamRef.current) return;
    ringtoneRef.current?.pause();
    if (ringtoneRef.current) ringtoneRef.current.currentTime = 0;
    dismissAndroidIncomingCall();
    useGlobalStore.getState().clearIncomingCallPopup(roomCodeRef.current);
    setIncomingCall(null);

    if (callerName || callerProfile) {
      setTargetPeerProfile((prev) => ({
        id: callerProfile?.id || prev?.id || '',
        name: callerName || callerProfile?.name || prev?.name || 'Friend',
        avatar: callerProfile?.avatar || prev?.avatar || '',
      }));
    }

    try {
      const stream = await getMediaStreamWithHDAudio(type);
      localStreamRef.current = stream;
      setLocalStream(stream);
      (window as any).meetLocalStream = stream;

      callTypeRef.current = type;
      setCallType(type);
      setMicEnabled(true);
      setVideoEnabled(type === 'VIDEO');
      setRemoteVideoPrompt(false);
      amIInCallRef.current = true;

      const defaultSpeaker = type === 'VIDEO';
      setSpeakerEnabled(defaultSpeaker);
      setAndroidCallAudioRoute(defaultSpeaker, true);

      callPhaseRef.current = 'CALLING';
      setCallPhase('CALLING');

      flushPendingIncomingCalls(stream);
      broadcast({ type: 'JOINED_CALL', callType: type });

      Object.keys(dataConnsRef.current).forEach((peerId) => {
        if (!activeMediaCallsRef.current[peerId]) {
          initiatePeerMediaCall(peerId, stream, type);
        }
      });
    } catch (err) {
      toast.error(getMediaPermissionErrorMessage(err, 'Media access denied.'));
    }
  }, [broadcast, flushPendingIncomingCalls, initiatePeerMediaCall]);

  useEffect(() => {
    acceptCallFromSignalRef.current = acceptCallWithMode;
  }, [acceptCallWithMode]);

  const acceptCall = async () => {
    if (!incomingCall) return;
    await acceptCallWithMode(
      incomingCall.callType,
      incomingCall.callerId,
      incomingCall.callerName,
      incomingCall.profile
    );
  };

  const endCall = useCallback((notifyRemote = true) => {
    const wasUnanswered = Object.keys(remoteStreams).length === 0;
    stopRingbackTone();
    ringtoneRef.current?.pause();
    if (ringtoneRef.current) ringtoneRef.current.currentTime = 0;
    dismissAndroidIncomingCall();
    useGlobalStore.getState().clearIncomingCallPopup(roomCodeRef.current);
    setAndroidCallAudioRoute(false, false);

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setLocalStream(null);
    if ((window as any).meetLocalStream) {
      (window as any).meetLocalStream.getTracks().forEach((t: MediaStreamTrack) => t.stop());
      (window as any).meetLocalStream = null;
    }

    Object.values(activeMediaCallsRef.current).forEach((mc) => {
      try { mc.close(); } catch {}
    });
    activeMediaCallsRef.current = {};
    pendingIncomingCallsRef.current = [];

    setRemoteStreams({});
    setCallType(null);
    callTypeRef.current = null;
    setCallPhase('IDLE');
    callPhaseRef.current = 'IDLE';
    setRemoteVideoPrompt(false);
    amIInCallRef.current = false;
    clearInterval(callTimerRef.current);

    if (notifyRemote) {
      broadcast({ type: 'CANCEL_RING' });
      const targetUid = directTargetIdRef.current;
      if (wasUnanswered && isHostRef.current && targetUid && roomCodeRef.current) {
        triggerNotification(
          targetUid,
          'Missed Call',
          `${currentUserRef.current?.display_name || 'Someone'} tried calling you`,
          {
            type: 'cancel_call',
            room_code: roomCodeRef.current,
            sender_id: currentUserRef.current?.id || '',
            sender_name: currentUserRef.current?.display_name || '',
            notif_id: `cancel_${roomCodeRef.current}`,
          }
        );
        import('@/lib/supabase').then(({ supabase }) => {
          const ch: any = supabase.channel(`user_notifications_${targetUid}`);
          const payload = {
            type: 'CANCEL_CALL',
            room_code: roomCodeRef.current,
            sender_id: currentUserRef.current?.id || '',
          };
          if (typeof ch.httpSend === 'function') {
            ch.httpSend('CALL_SIGNAL', payload).catch(() => {});
          } else {
            ch.send({ type: 'broadcast', event: 'CALL_SIGNAL', payload }).catch(() => {});
          }
        }).catch(() => {});
      }
    }

    // If launched directly from a 1:1 chat call button, clean up and return to that chat
    if (directTargetIdRef.current) {
      sessionStorage.removeItem('active_room_code');
      sessionStorage.removeItem('active_room_type');
      sessionStorage.removeItem('active_room_is_host');
      navigate(`/messages?user=${encodeURIComponent(directTargetIdRef.current)}`, { replace: true });
    }
  }, [broadcast, navigate, remoteStreams, stopRingbackTone]);

  const endCallRef = useRef(endCall);
  useEffect(() => { endCallRef.current = endCall; }, [endCall]);

  const declineCall = () => {
    const callerUid = incomingCall?.profile?.id || directTargetIdRef.current;
    setIncomingCall(null);
    dismissAndroidIncomingCall();
    ringtoneRef.current?.pause();
    if (callerUid) {
      import('@/lib/supabase').then(({ supabase }) => {
        const ch: any = supabase.channel(`user_notifications_${callerUid}`);
        const sigPayload = {
          type: 'DECLINE_CALL',
          room_code: roomCodeRef.current,
          sender_id: currentUserRef.current?.id || '',
        };
        if (typeof ch.httpSend === 'function') {
          ch.httpSend('CALL_SIGNAL', sigPayload).catch(() => {});
        } else {
          ch.send({ type: 'broadcast', event: 'CALL_SIGNAL', payload: sigPayload }).catch(() => {});
        }
      }).catch(() => {});
    }
  };

  // Live Switch: Voice <-> Video (keeps mic audio uninterrupted on Android WebView!)
  const switchCallMode = async (targetMode: 'AUDIO' | 'VIDEO') => {
    if (isSwitchingModeRef.current || !amIInCallRef.current) return;
    isSwitchingModeRef.current = true;
    try {
      const existing = localStreamRef.current;
      if (!existing) return;
      const existingAudioTracks = existing.getAudioTracks();

      if (targetMode === 'VIDEO') {
        const liveVideo = existing.getVideoTracks().filter((t) => t.readyState === 'live');
        let nextStream = existing;

        if (liveVideo.length > 0) {
          liveVideo.forEach((t) => { t.enabled = true; });
        } else {
          const { stream: camOnlyStream } = await requestCameraStream({
            facingMode: cameraFacing,
            withAudio: false,
            preferHD: true,
          });
          const newVideoTracks = camOnlyStream.getVideoTracks();
          nextStream = new MediaStream([...existingAudioTracks, ...newVideoTracks]);
          localStreamRef.current = nextStream;
          setLocalStream(nextStream);
          (window as any).meetLocalStream = nextStream;
        }

        callTypeRef.current = 'VIDEO';
        setCallType('VIDEO');
        setVideoEnabled(true);
        setRemoteVideoPrompt(false);
        setSpeakerEnabled(true);
        setAndroidCallAudioRoute(true, true);

        broadcast({
          type: 'CALL_MODE_SWITCH',
          mode: 'VIDEO',
          fromName: currentUserRef.current?.display_name || currentUserRef.current?.username || 'Friend',
        });

        Object.keys(dataConnsRef.current).forEach((peerId) => {
          initiatePeerMediaCall(peerId, nextStream, 'VIDEO', true);
        });
        toast.success('Switched to Video Call');
      } else {
        existing.getVideoTracks().forEach((t) => {
          try { t.stop(); } catch {}
        });
        const audioOnlyStream = new MediaStream(existingAudioTracks);
        localStreamRef.current = audioOnlyStream;
        setLocalStream(audioOnlyStream);
        (window as any).meetLocalStream = audioOnlyStream;

        callTypeRef.current = 'AUDIO';
        setCallType('AUDIO');
        setVideoEnabled(false);
        setRemoteVideoPrompt(false);

        broadcast({
          type: 'CALL_MODE_SWITCH',
          mode: 'AUDIO',
          fromName: currentUserRef.current?.display_name || currentUserRef.current?.username || 'Friend',
        });

        Object.keys(dataConnsRef.current).forEach((peerId) => {
          initiatePeerMediaCall(peerId, audioOnlyStream, 'AUDIO', true);
        });
        toast.info('Switched to Voice Call');
      }
    } catch (err) {
      toast.error(getMediaPermissionErrorMessage(err, 'Could not switch camera mode.'));
    } finally {
      isSwitchingModeRef.current = false;
    }
  };

  const flipCamera = async () => {
    if (callTypeRef.current !== 'VIDEO' || !localStreamRef.current || isSwitchingModeRef.current) return;
    isSwitchingModeRef.current = true;
    const nextFacing: 'user' | 'environment' = cameraFacing === 'user' ? 'environment' : 'user';
    try {
      const existing = localStreamRef.current;
      const existingAudio = existing.getAudioTracks();
      existing.getVideoTracks().forEach((t) => { try { t.stop(); } catch {} });

      const { stream: camStream } = await requestCameraStream({
        facingMode: nextFacing,
        withAudio: false,
        preferHD: true,
      });
      const combined = new MediaStream([...existingAudio, ...camStream.getVideoTracks()]);
      localStreamRef.current = combined;
      setLocalStream(combined);
      (window as any).meetLocalStream = combined;
      setCameraFacing(nextFacing);
      setVideoEnabled(true);

      Object.keys(dataConnsRef.current).forEach((peerId) => {
        initiatePeerMediaCall(peerId, combined, 'VIDEO', true);
      });
    } catch (err) {
      toast.error(getMediaPermissionErrorMessage(err, 'Could not flip camera.'));
    } finally {
      isSwitchingModeRef.current = false;
    }
  };

  const toggleMic = () => {
    const next = !micEnabled;
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => { t.enabled = next; });
    }
    setMicEnabled(next);
  };

  const toggleVideo = () => {
    if (!localStreamRef.current || localStreamRef.current.getVideoTracks().length === 0) {
      switchCallMode('VIDEO');
      return;
    }
    const next = !videoEnabled;
    localStreamRef.current.getVideoTracks().forEach((t) => { t.enabled = next; });
    setVideoEnabled(next);
  };

  const toggleSpeaker = () => {
    const next = !speakerEnabled;
    setSpeakerEnabled(next);
    setAndroidCallAudioRoute(next, true);
  };

  // Listen for out-of-band Decline / Cancel signals from App.tsx Supabase listener
  useEffect(() => {
    const onCallSignal = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (!detail) return;
      if (detail.room_code && roomCodeRef.current && detail.room_code.toUpperCase() !== roomCodeRef.current.toUpperCase()) {
        return;
      }
      if (detail.type === 'DECLINE_CALL') {
        toast.info('Call declined');
        endCallRef.current(false);
      } else if (detail.type === 'CANCEL_CALL') {
        setIncomingCall(null);
        dismissAndroidIncomingCall();
        ringtoneRef.current?.pause();
        if (amIInCallRef.current && callPhaseRef.current === 'CALLING') {
          toast.info('Call cancelled');
          endCallRef.current(false);
        }
      }
    };
    window.addEventListener('NEXT_CALL_SIGNAL', onCallSignal);
    return () => window.removeEventListener('NEXT_CALL_SIGNAL', onCallSignal);
  }, []);

  // --------------------------------------------------------------------------
  // INITIALIZATION & REHYDRATION
  // --------------------------------------------------------------------------
  useEffect(() => {
    const savedCode = sessionStorage.getItem('active_room_code');
    const savedType = sessionStorage.getItem('active_room_type');
    const savedHost = sessionStorage.getItem('active_room_is_host') === 'true';

    const effectiveCode = urlRoomCode || (savedType === 'meet' ? savedCode : '');
    const effectiveHost = urlRoomCode ? urlIsHost : savedHost;

    if (!effectiveCode) {
      setView('ENTRY');
      return;
    }

    setRoomCode(effectiveCode);
    roomCodeRef.current = effectiveCode;
    setJoinCode(effectiveCode);
    setIsHost(effectiveHost);
    isHostRef.current = effectiveHost;
    setView(effectiveHost && !urlCallType ? 'LOBBY' : 'ROOM');

    sessionStorage.setItem('active_room_code', effectiveCode);
    sessionStorage.setItem('active_room_type', 'meet');
    sessionStorage.setItem('active_room_is_host', String(effectiveHost));

    dismissAndroidIncomingCall();
    useGlobalStore.getState().clearIncomingCallPopup(effectiveCode);

    initPeerJS(effectiveCode, effectiveHost);

    // Caller started call from Chat box
    if (effectiveHost && (urlCallType === 'AUDIO' || urlCallType === 'VIDEO')) {
      setTimeout(() => {
        if (!amIInCallRef.current) {
          startCall(urlCallType);
        }
      }, 250);
    }

    // Callee tapped Answer from Notification / Lockscreen / WhatsApp Overlay
    if (!effectiveHost && urlAutoAccept) {
      const initialType: 'AUDIO' | 'VIDEO' = urlCallType === 'VIDEO' ? 'VIDEO' : 'AUDIO';
      setTimeout(() => {
        if (!amIInCallRef.current) {
          acceptCallWithMode(initialType, urlCallerId, urlCallerName);
        }
      }, 150);
    }

    return () => {
      stopRingbackTone();
      setAndroidCallAudioRoute(false, false);
      if (pingIntervalRef.current) {
        clearInterval(pingIntervalRef.current);
        pingIntervalRef.current = null;
      }
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      if (callTimerRef.current) {
        clearInterval(callTimerRef.current);
        callTimerRef.current = null;
      }
      Object.values(activeMediaCallsRef.current).forEach((mc) => {
        try { mc.close(); } catch {}
      });
      activeMediaCallsRef.current = {};
      if (peerRef.current) {
        try { peerRef.current.destroy(); } catch (_) {}
        peerRef.current = null;
      }
      dataConnsRef.current = {};
      if (localStreamRef.current) {
        try { localStreamRef.current.getTracks().forEach((t) => t.stop()); } catch (_) {}
        localStreamRef.current = null;
      }
      if ((window as any).meetLocalStream) {
        try { (window as any).meetLocalStream.getTracks().forEach((t: MediaStreamTrack) => t.stop()); } catch (_) {}
        (window as any).meetLocalStream = null;
      }
      if (audioContextRef.current) {
        try { audioContextRef.current.close(); } catch (_) {}
        audioContextRef.current = null;
      }
      if (ringtoneRef.current) {
        try { ringtoneRef.current.pause(); } catch (_) {}
      }
    };
  }, [urlRoomCode, urlIsHost, urlCallType, urlAutoAccept]);

  const enterRoom = () => {
    setView('ROOM');
  };

  const handleCreateMeetRoom = () => {
    const randomDigits = Math.floor(1000 + Math.random() * 9000).toString();
    const code = `M${randomDigits}`;
    navigate(`/meet?code=${code}&host=true`);
  };

  const handleJoinMeetRoom = () => {
    const trimmed = joinCode.trim().toUpperCase();
    if (!trimmed) {
      toast.error('Please enter a Meet room code');
      return;
    }
    const normalized = /^\d{4}$/.test(trimmed) ? `M${trimmed}` : trimmed;
    if (normalized.startsWith('C')) {
      navigate(`/cinema?code=${normalized}`);
      return;
    }
    navigate(`/meet?code=${normalized}`);
  };

  // MODULE 4: Surgical Cleanup
  const handleLeave = () => {
    stopRingbackTone();
    setAndroidCallAudioRoute(false, false);
    if (pingIntervalRef.current) {
      clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = null;
    }
    clearInterval(recordingTimerRef.current);
    clearInterval(callTimerRef.current);

    if (peerRef.current) {
      try { peerRef.current.destroy(); } catch (e) {}
      peerRef.current = null;
    }
    dataConnsRef.current = {};
    activeMediaCallsRef.current = {};

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setLocalStream(null);
    if ((window as any).meetLocalStream) {
      (window as any).meetLocalStream.getTracks().forEach((t: MediaStreamTrack) => t.stop());
      (window as any).meetLocalStream = null;
    }

    sessionStorage.removeItem('active_room_code');
    sessionStorage.removeItem('active_room_type');
    sessionStorage.removeItem('active_room_is_host');

    setPeers({});
    setParticipants([]);
    setChatMessages([]);
    setRemoteStreams({});
    amIInCallRef.current = false;
    callTypeRef.current = null;
    setCallType(null);
    setCallPhase('IDLE');
    setView('ENTRY');

    toast.info('Left the Meet room');
    navigate('/meet', { replace: true });
  };

  // --------------------------------------------------------------------------
  // CHAT & VOICE RECORDING
  // --------------------------------------------------------------------------
  const handleChatInputChange = (val: string) => {
    setChatInput(val);
    broadcast({ type: 'TYPING', isTyping: val.length > 0, user: currentUser?.display_name });
  };

  const scrollToBottom = () => {
    setTimeout(() => {
      const anchor = document.getElementById('chat-bottom-anchor');
      if (anchor) anchor.scrollIntoView({ behavior: 'smooth' });
    }, 100);
  };

  const sendMessage = () => {
    if (!chatInput.trim() || !currentUser) return;
    const msg: ChatMessage = {
      id: Date.now().toString(),
      sender: {
        id: currentUser.id,
        name: currentUser.display_name,
        username: currentUser.username,
        avatar: currentUser.avatar_url,
      },
      text: chatInput.trim(),
      timestamp: Date.now(),
      type: 'TEXT',
    };

    broadcast({ type: 'CHAT_MESSAGE', message: msg });
    setChatMessages((prev) => [...prev, msg]);
    setChatInput('');
    broadcast({ type: 'TYPING', isTyping: false });
    scrollToBottom();
  };

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const inputEl = e.target;
    if (!file) return;

    const isSafe = await scanFile(file, inputEl);
    if (!isSafe) {
      setPreviewImageUrl(null);
      return;
    }

    const reader = new FileReader();
    reader.onload = (ev) => {
      setPreviewImageUrl(ev.target?.result as string);
      setIsViewOnce(false);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const cancelImagePreview = () => {
    setPreviewImageUrl(null);
    setIsViewOnce(false);
  };

  const sendImageMessage = () => {
    if (!previewImageUrl || !currentUser) return;
    const msg: ChatMessage = {
      id: Date.now().toString(),
      sender: {
        id: currentUser.id,
        name: currentUser.display_name,
        username: currentUser.username,
        avatar: currentUser.avatar_url,
      },
      text: '',
      timestamp: Date.now(),
      imageUrl: previewImageUrl,
      type: 'IMAGE',
      isViewOnce,
    };
    broadcast({ type: 'CHAT_MESSAGE', message: msg });
    setChatMessages((prev) => [...prev, msg]);
    setPreviewImageUrl(null);
    setIsViewOnce(false);
    scrollToBottom();
  };

  const startRecording = async () => {
    let stream: MediaStream | null = null;
    try {
      stream = await requestAudioStream({ highQuality: false });
      const { recorder, mimeType } = createSafeAudioRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      const activeStream = stream;
      recorder.onstop = () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.readAsDataURL(audioBlob);
        reader.onloadend = () => {
          setPreviewAudioUrl(reader.result as string);
          setRecordState('PREVIEW');
          setIsViewOnce(false);
        };
        activeStream.getTracks().forEach((track) => track.stop());
      };

      recorder.start();
      setRecordState('RECORDING');
      setRecordingDuration(0);

      recordingTimerRef.current = setInterval(() => {
        setRecordingDuration((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      if (stream) {
        try {
          stream.getTracks().forEach((track) => track.stop());
        } catch {}
      }
      toast.error(getMediaPermissionErrorMessage(err, 'Microphone access denied.'));
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && recordState === 'RECORDING') {
      mediaRecorderRef.current.stop();
      clearInterval(recordingTimerRef.current);
    }
  };

  const cancelRecording = () => {
    setRecordState('IDLE');
    setPreviewAudioUrl(null);
    setRecordingDuration(0);
    setIsViewOnce(false);
  };

  const sendVoiceMessage = () => {
    if (!previewAudioUrl || !currentUser) return;
    const msg: ChatMessage = {
      id: Date.now().toString(),
      sender: {
        id: currentUser.id,
        name: currentUser.display_name,
        username: currentUser.username,
        avatar: currentUser.avatar_url,
      },
      text: '',
      timestamp: Date.now(),
      audioUrl: previewAudioUrl,
      type: 'VOICE',
      isViewOnce,
    };
    broadcast({ type: 'CHAT_MESSAGE', message: msg });
    setChatMessages((prev) => [...prev, msg]);
    cancelRecording();
    scrollToBottom();
  };

  const formatDuration = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const deleteMessage = (id: string) => {
    broadcast({ type: 'DELETE_MESSAGE', messageId: id });
    setChatMessages((prev) => prev.filter((m) => m.id !== id));
  };

  const handleOpenViewOnce = (msg: ChatMessage) => {
    setViewingOnceMedia(msg);
    setViewedMessages((prev) => new Set(prev).add(msg.id));
    broadcast({ type: 'MEDIA_VIEWED', messageId: msg.id });
  };

  const closeViewOnce = () => {
    setViewingOnceMedia(null);
  };

  // --------------------------------------------------------------------------
  // VIEW: ENTRY (Standalone Meet Hub)
  // --------------------------------------------------------------------------
  if (view === 'ENTRY') {
    return (
      <div className="flex flex-col items-center justify-center flex-1 h-full w-full p-4 bg-gray-50 dark:bg-black">
        <div className="w-full max-w-md bg-white dark:bg-gray-900 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-gray-800">
          <div className="text-center mb-6">
            <h1 className="text-2xl font-black text-gray-900 dark:text-white">Next Meet</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Instant HD voice, video calls &amp; live encrypted messaging</p>
          </div>

          <div className="space-y-5">
            <button
              onClick={handleCreateMeetRoom}
              className="w-full bg-[#1877F2] text-white rounded-2xl py-4 px-4 font-bold text-base hover:bg-blue-600 transition-all active:scale-95 shadow-lg shadow-blue-500/25 flex items-center justify-center gap-2"
            >
              <Video size={22} />
              <span>Create Meet Room</span>
            </button>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-gray-200 dark:border-gray-700" />
              <span className="flex-shrink-0 mx-4 text-gray-400 font-semibold text-xs uppercase tracking-wider">OR JOIN WITH CODE</span>
              <div className="flex-grow border-t border-gray-200 dark:border-gray-700" />
            </div>

            <div>
              <input
                type="text"
                placeholder="Enter Meet Code (e.g. M3737)"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleJoinMeetRoom()}
                className="w-full bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl py-3.5 px-4 text-center font-bold text-gray-900 dark:text-white focus:ring-2 focus:ring-[#1877F2] mb-3 outline-none uppercase tracking-wider"
              />
              <button
                onClick={handleJoinMeetRoom}
                className="w-full bg-gray-900 dark:bg-white dark:text-black text-white rounded-2xl py-3.5 font-bold text-base hover:opacity-90 transition-all active:scale-95 shadow-md"
              >
                Join Meet Room
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --------------------------------------------------------------------------
  // VIEW: LOBBY (Host Only)
  // --------------------------------------------------------------------------
  if (view === 'LOBBY') {
    return (
      <div className="flex flex-col items-center justify-center flex-1 h-full w-full p-4 bg-black text-white">
        <div className="max-w-md w-full text-center space-y-8 animate-in fade-in zoom-in duration-500">
          <div className="bg-gray-900 border border-gray-800 p-8 rounded-3xl shadow-2xl">
            <h2 className="text-2xl font-bold mb-2">Meet Room Code</h2>
            <div className="flex items-center justify-between text-3xl font-black text-[#1877F2] tracking-widest bg-black py-4 px-6 rounded-xl border border-[#1877F2]/30">
              <span>{roomCode}</span>
              <button onClick={() => {
                navigator.clipboard.writeText(roomCode);
                setIsCopied(true);
                setTimeout(() => setIsCopied(false), 2000);
                toast.success('Code copied to clipboard!');
              }} className="text-gray-400 hover:text-white transition-colors">
                {isCopied ? <Check size={28} className="text-blue-500" /> : <Copy size={28} />}
              </button>
            </div>
            <p className="text-gray-400 mt-4 text-sm">Share this code with friends. They will join instantly.</p>

            <div className="mt-6 pt-6 border-t border-gray-800">
              <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Connected in Lobby</h4>
              <div className="flex flex-wrap gap-2 justify-center">
                {participants.map((p) => (
                  <div key={p.id} className="flex items-center gap-2 bg-black/60 px-3 py-1.5 rounded-full border border-gray-800 animate-in zoom-in-95">
                    {p.avatar ? (
                      <ProfileAvatar userId={p.id} defaultAvatar={p.avatar} name={p.name} className="w-6 h-6 rounded-full object-cover" />
                    ) : (
                      <div className="w-6 h-6 rounded-full bg-green-600 text-xs flex items-center justify-center font-bold">
                        {((p?.name || 'U')[0] || 'U').toUpperCase()}
                      </div>
                    )}
                    <span className="text-xs font-bold text-white">{p.name || 'Friend'}</span>
                    {p.isHost && <span className="text-[9px] bg-green-500/20 text-green-400 px-1 rounded">Host</span>}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <button
            onClick={enterRoom}
            className="w-full bg-[#1877F2] text-white rounded-2xl py-5 font-black text-xl hover:bg-blue-600 transition-transform active:scale-95 shadow-2xl shadow-blue-500/20"
          >
            Enter Meet Session
          </button>
        </div>
      </div>
    );
  }

  // --------------------------------------------------------------------------
  // VIEW: ACTIVE MEET ROOM
  // --------------------------------------------------------------------------
  const remoteStreamEntries = Object.entries(remoteStreams);
  const firstPeerEntry = Object.values(peers)[0];
  const partnerId = firstPeerEntry?.profile?.id || targetPeerProfile?.id || '';
  const partnerName = firstPeerEntry?.profile?.name || targetPeerProfile?.name || 'Friend';
  const partnerAvatar = firstPeerEntry?.profile?.avatar || targetPeerProfile?.avatar || '';
  const totalCallUsers = (localStream ? 1 : 0) + remoteStreamEntries.length;
  const isOneOnOneConnected = totalCallUsers === 2 && remoteStreamEntries.length === 1;
  const isRingingOrConnecting = remoteStreamEntries.length === 0;
  const callStatusLabel = isRingingOrConnecting
    ? (Object.keys(peers).length > 0 ? 'Ringing...' : (urlAutoAccept ? 'Connecting...' : 'Calling...'))
    : formatDuration(callDuration);
  const hasLocalVideo = Boolean(videoEnabled && callType === 'VIDEO' && localStream?.getVideoTracks().some((t) => t.readyState === 'live'));

  return (
    <div className="flex flex-col flex-1 h-full w-full bg-black text-white overflow-hidden relative">

      {/* Background Remote Audio Streams - Ensures voice is heard uninterrupted */}
      {remoteStreamEntries.map(([peerId, stream]) => (
        <RemoteAudioStream key={`meet-audio-${peerId}`} stream={stream} isMuted={false} />
      ))}

      {/* Header */}
      <div className="bg-black border-b border-gray-800 p-3 flex items-center justify-between shrink-0 z-30">
        <div className="flex items-center gap-3">
          <button onClick={handleLeave} className="p-2 text-gray-400 hover:text-white rounded-full transition-colors" title="Exit Meet">
            <LogOut size={20} />
          </button>
          <div>
            <h1 className="font-bold text-lg leading-tight">Meet</h1>
            <button
              onClick={() => setShowParticipants(true)}
              className="text-xs text-blue-500 font-semibold cursor-pointer hover:underline flex items-center gap-1 mt-0.5 text-left"
              title="Click to view all participants"
            >
              <span>#{roomCode}</span>
              <span>•</span>
              <span>{participants.length > 0 ? participants.length : (Object.keys(peers).length + 1)} online</span>
            </button>
          </div>
        </div>
        <div className="flex gap-2 items-center">
          <button onClick={() => startCall('AUDIO')} className={`p-2.5 rounded-full transition-colors ${callType === 'AUDIO' ? 'bg-red-500 text-white' : 'text-[#1877F2] hover:bg-gray-800'}`} title="Start Voice Call">
            {callType === 'AUDIO' ? <PhoneOff size={20} /> : <Phone size={20} />}
          </button>
          <button onClick={() => startCall('VIDEO')} className={`p-2.5 rounded-full transition-colors ${callType === 'VIDEO' ? 'bg-red-500 text-white' : 'text-[#1877F2] hover:bg-gray-800'}`} title="Start Video Call">
            {callType === 'VIDEO' ? <PhoneOff size={20} /> : <Video size={20} />}
          </button>
        </div>
      </div>

      {/* PARTICIPANTS MODAL POPUP */}
      {showParticipants && (
        <div className="fixed inset-0 z-[300] bg-black/80 backdrop-blur-md flex items-center justify-center p-4" onClick={() => setShowParticipants(false)}>
          <div className="bg-gray-900 border border-gray-800 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>
            <div className="p-4 border-b border-gray-800 flex items-center justify-between bg-black/40">
              <div>
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <Users size={18} className="text-[#1877F2]" />
                  Participants ({participants.length > 0 ? participants.length : 1})
                </h3>
                <p className="text-xs text-gray-400">Room: #{roomCode}</p>
              </div>
              <button onClick={() => setShowParticipants(false)} className="p-1.5 text-gray-400 hover:text-white rounded-full hover:bg-white/10 transition-colors">
                <X size={20} />
              </button>
            </div>

            <div className="max-h-72 overflow-y-auto p-3 space-y-2">
              {participants.map((p, i) => (
                <div key={p.id || i} className="flex items-center justify-between p-3 rounded-2xl bg-black/50 border border-gray-800/80 hover:border-gray-700 transition-colors">
                  <div className="flex items-center gap-3 min-w-0">
                    {p.avatar ? (
                      <ProfileAvatar userId={p.id} defaultAvatar={p.avatar} name={p.name} className="w-10 h-10 rounded-full object-cover border border-gray-700 shrink-0" />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-blue-500/20 flex items-center justify-center text-blue-400 font-bold shrink-0">
                        {((p?.name || 'U')[0] || 'U').toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="font-bold text-white text-sm truncate flex items-center gap-1.5">
                        {p.name || 'Guest'}
                        {p.id === currentUser?.id && <span className="text-[10px] bg-blue-500/20 text-blue-400 px-1.5 py-0.5 rounded font-normal">You</span>}
                      </p>
                      <p className="text-[11px] text-gray-400 truncate">ID: {p.id}</p>
                    </div>
                  </div>
                  <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider shrink-0 ${p.isHost ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30' : 'bg-gray-800 text-gray-300'}`}>
                    {p.isHost ? 'Host' : 'Guest'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* WHATSAPP-STYLE CALL OVERLAY (VOICE, VIDEO & LIVE SWITCHING) */}
      {callType && (
        <div className="fixed inset-0 z-[200] bg-[#0b141a] flex flex-col justify-between overflow-hidden animate-in fade-in duration-300">

          {/* Top Bar: Encrypted badge, Partner Name & Live Timer */}
          <div className="absolute top-0 left-0 right-0 z-40 pt-safe">
            <div className="flex items-center justify-between px-4 pt-3 pb-2 bg-gradient-to-b from-black/75 via-black/40 to-transparent">
              <div className="flex items-center gap-2 text-emerald-400 text-[11px] font-semibold">
                <Lock size={12} />
                <span>End-to-end encrypted</span>
              </div>
              {callType === 'VIDEO' ? (
                <button
                  type="button"
                  onClick={() => switchCallMode('AUDIO')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white border border-white/10 transition-colors"
                >
                  <Phone size={13} />
                  <span>Audio Only</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => switchCallMode('VIDEO')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#25D366]/20 hover:bg-[#25D366]/30 text-xs font-semibold text-emerald-300 border border-[#25D366]/30 transition-colors"
                >
                  <Video size={13} />
                  <span>Video Call</span>
                </button>
              )}
            </div>

            {isOneOnOneConnected && (
              <div className="flex flex-col items-center pointer-events-none mt-0.5">
                <h2 className="text-base font-bold text-white drop-shadow">{partnerName}</h2>
                <p className="text-xs text-emerald-300 font-semibold tabular-nums drop-shadow">
                  {callStatusLabel}
                </p>
              </div>
            )}
          </div>

          {/* Banner if remote user switched to video while our camera is off */}
          {remoteVideoPrompt && callType === 'VIDEO' && !hasLocalVideo && (
            <div className="absolute top-20 left-1/2 -translate-x-1/2 z-50 w-[90%] max-w-sm bg-[#111b21]/95 border border-[#25D366]/40 rounded-2xl px-4 py-3 shadow-2xl flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">{partnerName} turned on video</p>
                <p className="text-[11px] text-slate-300">Share your camera too?</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setRemoteVideoPrompt(false)}
                  className="px-2.5 py-2 text-xs font-semibold text-slate-300 hover:text-white"
                >
                  Later
                </button>
                <button
                  type="button"
                  onClick={() => switchCallMode('VIDEO')}
                  className="px-3.5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-xs font-bold text-white shadow"
                >
                  Turn On
                </button>
              </div>
            </div>
          )}

          {/* Video / Calling Container */}
          <div className="flex-1 w-full h-full relative flex items-center justify-center overflow-hidden">

            {/* Case A: Ringing / Calling (or 1-on-1 Voice Call) WhatsApp Avatar Screen */}
            {isRingingOrConnecting ? (
              <div className="relative w-full h-full flex flex-col items-center justify-center px-6">
                {hasLocalVideo && localStream ? (
                  <>
                    <VideoStreamPlayer
                      stream={localStream}
                      isMuted={true}
                      isMirrored={cameraFacing === 'user'}
                      className="absolute inset-0 w-full h-full object-cover opacity-55"
                    />
                    <div className="absolute inset-0 bg-black/45" />
                  </>
                ) : (
                  <div
                    className="absolute inset-0 opacity-45"
                    style={{
                      background:
                        'radial-gradient(circle at 50% 42%, rgba(37, 211, 102, 0.18), rgba(11, 20, 26, 0) 65%)',
                    }}
                  />
                )}

                <div className="relative z-10 flex flex-col items-center text-center">
                  <div className="relative flex items-center justify-center mb-6">
                    <span className="absolute w-36 h-36 rounded-full bg-[#25D366]/15 animate-ping" />
                    <ProfileAvatar
                      userId={partnerId}
                      defaultAvatar={partnerAvatar}
                      name={partnerName}
                      className="w-28 h-28 rounded-full object-cover shadow-2xl border-2 border-white/25"
                    />
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight max-w-[280px] truncate">
                    {partnerName}
                  </h2>
                  <p className="text-sm font-medium text-emerald-300 mt-1.5 tabular-nums">
                    {callStatusLabel}
                  </p>
                </div>
              </div>
            ) : isOneOnOneConnected ? (
              <>
                {/* Remote 1-on-1 Stream */}
                <div className="absolute inset-0 w-full h-full bg-[#0b141a]">
                  {remoteStreamEntries[0][1].getVideoTracks().some((t) => t.enabled && t.readyState === 'live') ? (
                    <VideoStreamPlayer
                      stream={remoteStreamEntries[0][1]}
                      isMuted={true}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-[#0b141a] px-6">
                      <ProfileAvatar
                        userId={peers[remoteStreamEntries[0][0]]?.profile?.id || partnerId}
                        defaultAvatar={peers[remoteStreamEntries[0][0]]?.profile?.avatar || partnerAvatar}
                        name={peers[remoteStreamEntries[0][0]]?.profile?.name || partnerName}
                        className="w-32 h-32 rounded-full object-cover shadow-2xl border-2 border-[#25D366]/40 mb-5"
                      />
                      <span className="text-2xl font-bold text-white">
                        {peers[remoteStreamEntries[0][0]]?.profile?.name || partnerName}
                      </span>
                      <span className="text-sm text-emerald-300 mt-1.5 tabular-nums font-medium">
                        {callStatusLabel}
                      </span>
                    </div>
                  )}
                </div>

                {/* Local PiP Preview (Only visible when Video is active) */}
                {localStream && hasLocalVideo && (
                  <div className="absolute bottom-28 right-4 w-28 h-40 sm:w-40 sm:h-56 rounded-2xl overflow-hidden shadow-2xl border-2 border-white/25 z-50 bg-gray-900">
                    <VideoStreamPlayer
                      stream={localStream}
                      isMuted={true}
                      isMirrored={cameraFacing === 'user'}
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute bottom-2 left-2 bg-black/60 px-2 py-0.5 rounded text-[10px] font-bold text-white">
                      You
                    </span>
                  </div>
                )}
              </>
            ) : (
              /* Multi-User Grid Layout */
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 p-4 pt-16 pb-28 w-full h-full max-w-6xl mx-auto items-center justify-center auto-rows-fr">
                {localStream && (
                  <div className="relative w-full h-full min-h-[160px] max-h-[400px] bg-gray-900 rounded-3xl overflow-hidden shadow-2xl border border-gray-800">
                    {hasLocalVideo ? (
                      <VideoStreamPlayer
                        stream={localStream}
                        isMuted={true}
                        isMirrored={cameraFacing === 'user'}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-[#111b21]">
                        <Mic size={32} className={micEnabled ? 'text-[#25D366]' : 'text-red-500'} />
                        <span className="text-gray-300 font-medium mt-2">You {!micEnabled && '(Muted)'}</span>
                      </div>
                    )}
                    <div className="absolute bottom-3 left-3 bg-black/60 backdrop-blur px-3 py-1 rounded-full text-xs font-bold text-white">
                      You
                    </div>
                  </div>
                )}

                {remoteStreamEntries.map(([peerId, stream]) => (
                  <div key={peerId} className="relative w-full h-full min-h-[160px] max-h-[400px] bg-gray-900 rounded-3xl overflow-hidden shadow-2xl border border-gray-800">
                    {stream.getVideoTracks().some((t) => t.enabled && t.readyState === 'live') ? (
                      <VideoStreamPlayer
                        stream={stream}
                        isMuted={true}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-[#111b21]">
                        <ProfileAvatar
                          userId={peers[peerId]?.profile?.id || ''}
                          defaultAvatar={peers[peerId]?.profile?.avatar}
                          name={peers[peerId]?.profile?.name || 'Guest'}
                          className="w-20 h-20 rounded-full object-cover mb-2"
                        />
                        <span className="text-gray-300 font-medium">{peers[peerId]?.profile?.name || 'Guest'}</span>
                      </div>
                    )}
                    <div className="absolute bottom-3 left-3 bg-black/60 backdrop-blur px-3 py-1 rounded-full text-xs font-bold text-white max-w-[80%] truncate">
                      {peers[peerId]?.profile?.name || 'Guest'}
                    </div>
                  </div>
                ))}
              </div>
            )}

          </div>

          {/* WhatsApp-Style Floating Control Bar */}
          <div className="absolute bottom-5 left-0 right-0 z-50 flex items-center justify-center px-4 pb-safe pointer-events-none">
            <div className="flex items-center gap-3.5 sm:gap-5 bg-[#1f2c34]/95 backdrop-blur-xl px-5 py-3.5 rounded-full border border-white/10 shadow-2xl pointer-events-auto">
              <button
                type="button"
                onClick={toggleSpeaker}
                className={`w-12 h-12 rounded-full flex items-center justify-center transition-transform active:scale-90 ${
                  speakerEnabled ? 'bg-white text-[#0b141a]' : 'bg-white/10 text-white hover:bg-white/20'
                }`}
                title={speakerEnabled ? 'Speaker On' : 'Earpiece'}
              >
                {speakerEnabled ? <Volume2 size={21} /> : <VolumeX size={21} />}
              </button>

              {callType === 'AUDIO' ? (
                <button
                  type="button"
                  onClick={() => switchCallMode('VIDEO')}
                  className="w-12 h-12 rounded-full bg-white/10 hover:bg-[#25D366] text-white flex items-center justify-center transition-all active:scale-90"
                  title="Switch to Video Call"
                >
                  <Video size={21} />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={flipCamera}
                    className="w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-transform active:scale-90"
                    title="Flip Camera"
                  >
                    <RefreshCw size={20} />
                  </button>
                  <button
                    type="button"
                    onClick={toggleVideo}
                    className={`w-12 h-12 rounded-full flex items-center justify-center transition-transform active:scale-90 ${
                      videoEnabled ? 'bg-white/10 hover:bg-white/20 text-white' : 'bg-red-500 text-white'
                    }`}
                    title={videoEnabled ? 'Pause Camera' : 'Resume Camera'}
                  >
                    {videoEnabled ? <Video size={21} /> : <VideoOff size={21} />}
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={toggleMic}
                className={`w-12 h-12 rounded-full flex items-center justify-center transition-transform active:scale-90 ${
                  micEnabled ? 'bg-white/10 hover:bg-white/20 text-white' : 'bg-red-500 text-white shadow-lg shadow-red-500/30'
                }`}
                title={micEnabled ? 'Mute' : 'Unmute'}
              >
                {micEnabled ? <Mic size={21} /> : <MicOff size={21} />}
              </button>

              <button
                type="button"
                onClick={() => endCall(true)}
                className="w-14 h-12 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center transition-transform active:scale-90 shadow-lg shadow-red-600/35"
                title="End Call"
              >
                <PhoneOff size={22} />
              </button>
            </div>
          </div>

        </div>
      )}

      {/* Room-Scoped Incoming Call Popup */}
      {incomingCall && !callType && (
        <div className="fixed inset-0 z-[200] bg-[#0b141a]/95 backdrop-blur-md flex flex-col items-center justify-center p-6 animate-in fade-in duration-300">
          <div className="bg-[#111b21] p-8 rounded-3xl shadow-2xl border border-white/10 flex flex-col items-center max-w-sm w-full text-center animate-in zoom-in-95 duration-500">
            <ProfileAvatar
              userId={incomingCall.profile?.id || incomingCall.callerId}
              defaultAvatar={incomingCall.profile?.avatar}
              name={incomingCall.callerName}
              className="w-24 h-24 rounded-full object-cover mb-4 shadow-lg ring-4 ring-[#25D366]/40 animate-pulse"
            />
            <h3 className="text-2xl font-bold text-white mb-2">{incomingCall.callerName}</h3>
            <p className="text-emerald-300 mb-8 font-medium">Incoming {incomingCall.callType === 'VIDEO' ? 'Video' : 'Voice'} Call...</p>

            <div className="flex items-center gap-8 w-full justify-center">
              <button onClick={declineCall} className="flex flex-col items-center gap-2">
                <div className="w-16 h-16 rounded-full bg-red-500 flex items-center justify-center hover:bg-red-600 transition-colors active:scale-95 shadow-lg shadow-red-500/30">
                  <PhoneOff size={28} className="text-white" />
                </div>
                <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Decline</span>
              </button>
              <button onClick={acceptCall} className="flex flex-col items-center gap-2">
                <div className="w-16 h-16 rounded-full bg-[#25D366] flex items-center justify-center hover:bg-[#1ebe5d] transition-colors active:scale-95 shadow-lg shadow-[#25D366]/30 animate-bounce">
                  {incomingCall.callType === 'VIDEO' ? <Video size={28} className="text-white" /> : <Phone size={28} className="text-white" />}
                </div>
                <span className="text-xs font-bold text-emerald-300 uppercase tracking-wider">Accept</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Chat Messages Feed */}
      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3 scroll-smooth">
        {chatMessages.map((msg) => {
          const isMe = msg.sender.id === currentUser?.id;
          const isViewOnceMsg = msg.isViewOnce;
          const isViewed = viewedMessages.has(msg.id);

          return (
            <div key={msg.id} className={`flex items-start gap-2 max-w-[85%] group ${isMe ? 'self-end flex-row-reverse' : 'self-start'}`}>
              <ProfileAvatar userId={msg.sender.id || ''} defaultAvatar={msg.sender.avatar || `https://api.dicebear.com/7.x/bottts/svg?seed=${msg.sender.name}`} name={msg.sender.name} className="w-8 h-8 rounded-full border border-gray-800 shrink-0 mt-1" />

              <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                {!isMe && <span className="text-[11px] font-bold text-gray-400 ml-2 mb-0.5">{msg.sender.name}</span>}

                <div className={`p-3 rounded-2xl relative ${isMe ? 'bg-[#1877F2] text-white rounded-tr-none' : 'bg-gray-900 text-white rounded-tl-none border border-gray-800'}`}>
                  {isViewOnceMsg ? (
                    <div
                      onClick={() => !isViewed && handleOpenViewOnce(msg)}
                      className={`flex items-center gap-2 px-3 py-2 rounded-xl cursor-pointer select-none transition-transform active:scale-95 ${isViewed ? 'bg-black/30 opacity-60' : 'bg-black/40 hover:bg-black/60'}`}
                    >
                      <div className="w-7 h-7 rounded-full border-2 border-dashed border-white/60 flex items-center justify-center text-xs font-black">
                        1
                      </div>
                      <span className="text-sm font-semibold">
                        {isViewed ? 'Opened' : (msg.type === 'IMAGE' ? 'Photo' : 'Voice message')}
                      </span>
                    </div>
                  ) : (
                    <>
                      {msg.type === 'IMAGE' && msg.imageUrl && (
                        <img src={msg.imageUrl} className="rounded-xl max-w-full max-h-60 object-cover border border-white/10 mb-1" alt="Chat attachment" />
                      )}

                      {msg.type === 'VOICE' && msg.audioUrl && (
                        <audio controls src={msg.audioUrl} className="max-w-[220px] sm:max-w-[280px] h-10" />
                      )}

                      {msg.type === 'TEXT' && (
                        <p className="text-sm break-words whitespace-pre-wrap">{msg.text}</p>
                      )}
                    </>
                  )}

                  <span className="text-[9px] opacity-60 mt-1 block text-right">
                    {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              </div>

              {isMe && (
                <button onClick={() => deleteMessage(msg.id)} className="opacity-0 group-hover:opacity-100 p-2 text-gray-500 hover:text-red-500 transition-all self-center shrink-0">
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          );
        })}
        <div id="chat-bottom-anchor" />
      </div>

      {/* View Once Media Modal */}
      {viewingOnceMedia && (
        <div className="fixed inset-0 z-[300] bg-black/95 flex flex-col items-center justify-center p-4">
          <button onClick={closeViewOnce} className="absolute top-6 right-6 p-3 bg-white/10 hover:bg-white/20 rounded-full text-white">
            <X size={24} />
          </button>
          <div className="max-w-md w-full flex flex-col items-center">
            {viewingOnceMedia.type === 'IMAGE' && (
              <img src={viewingOnceMedia.imageUrl} className="max-h-[75vh] max-w-full object-contain rounded-2xl shadow-2xl" alt="View Once" />
            )}
            {viewingOnceMedia.type === 'VOICE' && (
              <div className="p-8 bg-gray-900 border border-gray-800 rounded-3xl flex flex-col items-center gap-4">
                <audio autoPlay controls src={viewingOnceMedia.audioUrl} className="w-full" />
                <p className="text-sm text-gray-400">View-Once Audio Playing</p>
              </div>
            )}
            <p className="text-gray-400 text-xs mt-4">This media will disappear once closed</p>
          </div>
        </div>
      )}

      {/* Image Preview Overlay */}
      {previewImageUrl && (
        <div className="absolute inset-0 z-50 bg-black/90 backdrop-blur flex flex-col p-4">
          <div className="flex items-center justify-between p-2">
            <button onClick={cancelImagePreview} className="text-gray-400 hover:text-white p-2">
              <X size={24} />
            </button>
            <button
              onClick={() => setIsViewOnce(!isViewOnce)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-bold transition-all ${isViewOnce ? 'bg-[#1877F2] border-blue-400 text-white' : 'border-gray-700 text-gray-400 hover:text-white'}`}
            >
              <span className="w-4 h-4 rounded-full border border-dashed border-current flex items-center justify-center text-[10px]">1</span>
              View Once
            </button>
          </div>

          <div className="flex-1 flex items-center justify-center p-4">
            <img src={previewImageUrl} className="max-h-[60vh] max-w-full object-contain rounded-2xl shadow-2xl" alt="Preview" />
          </div>

          <div className="p-4 flex items-center justify-end">
            <button onClick={sendImageMessage} className="bg-[#1877F2] text-white p-4 rounded-full shadow-xl hover:bg-blue-600 transition-transform active:scale-95">
              <Send size={24} />
            </button>
          </div>
        </div>
      )}

      {/* Bottom Bar: Chat Input or Voice Recording UX */}
      <div className="shrink-0 bg-gray-900 border-t border-gray-800 p-2.5 pb-safe">
        {recordState === 'RECORDING' ? (
          <div className="flex items-center justify-between bg-black/80 rounded-full px-4 py-2 border border-red-500/30 animate-pulse">
            <div className="flex items-center gap-2 text-red-500">
              <span className="w-3 h-3 rounded-full bg-red-500 animate-ping"></span>
              <span className="text-sm font-bold">{formatDuration(recordingDuration)}</span>
            </div>
            <p className="text-xs text-gray-400">Recording audio...</p>
            <div className="flex items-center gap-2">
              <button onClick={cancelRecording} className="p-2 text-gray-400 hover:text-white">
                <Trash2 size={20} />
              </button>
              <button onClick={stopRecording} className="p-2 bg-red-500 text-white rounded-full">
                <Square size={18} />
              </button>
            </div>
          </div>
        ) : recordState === 'PREVIEW' ? (
          <div className="flex items-center gap-2 bg-black/80 rounded-full px-4 py-2 border border-blue-500/30">
            <button onClick={cancelRecording} className="p-2 text-gray-400 hover:text-white">
              <Trash2 size={20} />
            </button>
            <audio controls src={previewAudioUrl || ''} className="flex-1 h-8" />
            <button
              onClick={() => setIsViewOnce(!isViewOnce)}
              className={`p-2 rounded-full border text-xs font-bold ${isViewOnce ? 'bg-[#1877F2] border-blue-400 text-white' : 'border-gray-700 text-gray-400'}`}
              title="Toggle View Once"
            >
              <span className="w-4 h-4 rounded-full border border-dashed border-current flex items-center justify-center text-[10px]">1</span>
            </button>
            <button onClick={sendVoiceMessage} className="p-2.5 bg-[#1877F2] text-white rounded-full hover:bg-blue-600 transition-transform active:scale-95">
              <Send size={18} />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <div className="flex-1 relative flex items-center">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => handleChatInputChange(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
                placeholder="Type a message..."
                className="w-full bg-black border border-gray-700 rounded-full pl-4 pr-24 py-2.5 text-sm focus:border-white outline-none text-white"
              />
              <div className="absolute right-1 top-1 flex items-center gap-1">
                <label className="p-1.5 text-gray-400 hover:text-white hover:bg-white/10 rounded-full transition-colors cursor-pointer" title="Send Image">
                  <ImageIcon size={18} />
                  <input type="file" accept="image/*" className="hidden" onChange={handleImageSelect} />
                </label>
                {chatInput.trim() ? (
                  <button onClick={sendMessage} className="p-1.5 text-[#1877F2] bg-blue-500/10 rounded-full hover:bg-blue-500/20 transition-colors">
                    <Send size={16} />
                  </button>
                ) : (
                  <button onClick={startRecording} className="p-1.5 text-gray-400 hover:text-[#1877F2] rounded-full hover:bg-white/10 transition-colors" title="Record Voice">
                    <Mic size={18} />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      <style>{`
        .pb-safe {
          padding-bottom: env(safe-area-inset-bottom);
        }
        .pt-safe {
          padding-top: env(safe-area-inset-top);
        }
      `}</style>
    </div>
  );
};

export default Meet;

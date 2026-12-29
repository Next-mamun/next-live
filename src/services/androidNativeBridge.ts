export interface AndroidBridgeInterface {
  syncWidgetUserProfile?: (json: string) => void;
  syncWidgetRecentChats?: (json: string) => void;
  syncWidgetReels?: (json: string) => void;
  syncAuthSession?: (json: string) => void;
  clearNativeSession?: () => void;
  triggerIncomingCall?: (
    callerId: string,
    callerName: string,
    callType: string,
    callerAvatar: string,
    roomUrl: string,
    roomCode: string
  ) => void;
  dismissIncomingCall?: () => void;
  setCallAudioRoute?: (speakerOn: boolean, active: boolean) => void;
  isBatteryOptimizationIgnored?: () => boolean;
  requestBatteryOptimizationExemption?: () => void;
  startGoogleSignIn?: (webClientId: string, authBridgeUrl: string) => void;
  applyRemoteConfig?: (configJson: string) => void;
  setSystemUi?: (statusBarColor: string, darkIcons: boolean, keepScreenOn: boolean) => void;
  hasPermission?: (permissionName: string) => boolean;
  hasPermissions?: (permissionsJson: string) => boolean;
  requestPermissions?: (permissionsJson: string) => void;
  executeCommand?: (command: string, payloadJson?: string) => string;
  getCapabilities?: () => string;
  openCustomTab?: (url: string) => void;
  // Picture-in-Picture
  setPipEligible?: (eligible: boolean) => void;
  enterPipMode?: () => void;
  // Biometric Lock
  hasBiometricSupport?: () => boolean;
  isAppLockEnabled?: () => boolean;
  setAppLockEnabled?: (enabled: boolean) => void;
  authenticateBiometric?: (title: string, subtitle: string) => void;
  // Phone-wide Floating Nexto Robot Overlay
  canDrawOverlays?: () => boolean;
  requestOverlayPermission?: () => void;
  isFloatingNextoRunning?: () => boolean;
  startFloatingNexto?: () => void;
  stopFloatingNexto?: () => void;
  // Quick File Share, Gallery Saver & Share-to-Next receiver
  shareFile?: (url: string, title: string, text: string, mimeType: string) => void;
  saveMediaToGallery?: (url: string, mimeType: string, fileName: string) => void;
  consumePendingSharedContent?: () => string;
  // Website-Controlled AdMob & Anti-Tamper Report
  setAdContext?: (contextJson: string) => void;
  getSecurityReport?: () => string;
  // Persistent OS-Level Background Upload & Download
  beginUploadSession?: (metadataJson: string) => string;
  appendUploadChunk?: (sessionId: string, base64Chunk: string) => boolean;
  commitUploadSession?: (sessionId: string, finalMetadataJson: string) => string;
  cancelBackgroundUpload?: (jobId: string) => boolean;
  getTransferStatus?: () => string;
  enqueueBackgroundDownload?: (url: string, fileName: string, mimeType: string, saveToGallery: boolean) => string;
  // Islamic Azan Scheduler & Home Screen Widget Sync
  syncIslamicPrayerConfig?: (configJson: string) => void;
  markPrayerCompleted?: (prayerKey: string, completed: boolean, dateKey: string) => void;
  syncTasbihState?: (label: string, count: number, target: number) => void;
  triggerTestAzanNotification?: () => void;
  peekPendingOpenedFile?: () => string;
  consumePendingOpenedFile?: () => string;
}

const getBridge = (): AndroidBridgeInterface | null => {
  if (typeof window === 'undefined') return null;
  const b = (window as any).AndroidApp;
  return b && typeof b === 'object' ? b : null;
};

export const isInsideAndroidApp = (): boolean => Boolean(getBridge());

export const getAndroidCapabilities = (): Record<string, any> | null => {
  const bridge = getBridge();
  if (!bridge?.getCapabilities) return null;
  try {
    return JSON.parse(bridge.getCapabilities() || '{}');
  } catch {
    return null;
  }
};

export const syncRemoteConfigToAndroid = async (): Promise<Record<string, any> | null> => {
  const bridge = getBridge();
  try {
    const res = await fetch('/api/app-config');
    if (!res.ok) return null;
    const cfg = await res.json();
    if (bridge?.applyRemoteConfig) {
      bridge.applyRemoteConfig(JSON.stringify(cfg));
    }
    return cfg;
  } catch {
    return null;
  }
};

export const setAndroidSystemUi = (params: {
  statusBarColor: string;
  darkIcons: boolean;
  keepScreenOn?: boolean;
}) => {
  const bridge = getBridge();
  if (!bridge?.setSystemUi) return;
  try {
    bridge.setSystemUi(
      params.statusBarColor,
      Boolean(params.darkIcons),
      Boolean(params.keepScreenOn)
    );
  } catch {}
};

export const setAndroidPipEligible = (eligible: boolean) => {
  const bridge = getBridge();
  if (!bridge?.setPipEligible) return;
  try {
    bridge.setPipEligible(Boolean(eligible));
  } catch {}
};

export const enterAndroidPipMode = () => {
  const bridge = getBridge();
  if (!bridge?.enterPipMode) return;
  try {
    bridge.enterPipMode();
  } catch {}
};

export const hasAndroidBiometricSupport = (): boolean => {
  try {
    return Boolean(getBridge()?.hasBiometricSupport?.());
  } catch {
    return false;
  }
};

export const isAndroidAppLockEnabled = (): boolean => {
  try {
    return Boolean(getBridge()?.isAppLockEnabled?.());
  } catch {
    return false;
  }
};

export const setAndroidAppLockEnabled = (enabled: boolean) => {
  try {
    getBridge()?.setAppLockEnabled?.(Boolean(enabled));
  } catch {}
};

export const authenticateAndroidBiometric = (
  title = 'Unlock Next',
  subtitle = 'Verify your fingerprint or face to continue'
): Promise<{ success: boolean; error?: string }> => {
  const bridge = getBridge();
  if (!bridge?.authenticateBiometric) {
    return Promise.resolve({ success: false, error: 'Biometric prompt unavailable' });
  }
  return new Promise((resolve) => {
    let settled = false;
    const cleanup = () => {
      window.removeEventListener('next_biometric_result', onRes as EventListener);
      clearTimeout(timer);
    };
    const onRes = (ev: CustomEvent<{ success?: boolean; error?: string }>) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        success: Boolean(ev?.detail?.success),
        error: ev?.detail?.error,
      });
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ success: false, error: 'Biometric authentication timed out' });
    }, 45_000);

    window.addEventListener('next_biometric_result', onRes as EventListener);
    try {
      bridge.authenticateBiometric!(title, subtitle);
    } catch (e: any) {
      settled = true;
      cleanup();
      resolve({ success: false, error: e?.message || 'Biometric failed' });
    }
  });
};

export const canDrawAndroidOverlays = (): boolean => {
  try {
    return Boolean(getBridge()?.canDrawOverlays?.());
  } catch {
    return false;
  }
};

export const requestAndroidOverlayPermission = () => {
  try {
    getBridge()?.requestOverlayPermission?.();
  } catch {}
};

export const isFloatingNextoRunning = (): boolean => {
  try {
    return Boolean(getBridge()?.isFloatingNextoRunning?.());
  } catch {
    return false;
  }
};

export const startFloatingNexto = () => {
  try {
    getBridge()?.startFloatingNexto?.();
  } catch {}
};

export const stopFloatingNexto = () => {
  try {
    getBridge()?.stopFloatingNexto?.();
  } catch {}
};

export const shareFileViaAndroid = (
  url: string,
  title = 'Shared from Next',
  text = '',
  mimeType = '*/*'
): boolean => {
  const bridge = getBridge();
  if (!bridge?.shareFile) return false;
  try {
    bridge.shareFile(url, title, text, mimeType);
    return true;
  } catch {
    return false;
  }
};

export const saveMediaToAndroidGallery = (
  url: string,
  mimeType = 'image/jpeg',
  fileName = ''
): boolean => {
  const bridge = getBridge();
  if (!bridge?.saveMediaToGallery) return false;
  try {
    bridge.saveMediaToGallery(url, mimeType, fileName);
    return true;
  } catch {
    return false;
  }
};

export interface AndroidSharedContentPayload {
  target?: 'create_post' | 'messages' | 'file_opener' | string;
  token?: string;
  title?: string;
  text?: string;
  url?: string;
  mimeType?: string;
  fileName?: string;
  sizeBytes?: number;
  localFetchUrl?: string;
  dataUrl?: string;
}

export const consumeAndroidPendingSharedContent = (): AndroidSharedContentPayload | null => {
  const bridge = getBridge();
  if (!bridge?.consumePendingSharedContent) return null;
  try {
    const raw = bridge.consumePendingSharedContent();
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
};

export const loadSharedPayloadFile = async (
  payload: AndroidSharedContentPayload | null | undefined
): Promise<File | null> => {
  if (!payload) return null;
  try {
    let blob: Blob | null = null;
    if (payload.localFetchUrl && payload.localFetchUrl.startsWith('/__local_file/')) {
      const resp = await fetch(payload.localFetchUrl, { cache: 'no-store' });
      if (resp.ok) blob = await resp.blob();
    } else if (payload.dataUrl && payload.dataUrl.startsWith('data:')) {
      const resp = await fetch(payload.dataUrl);
      if (resp.ok) blob = await resp.blob();
    }
    if (!blob || blob.size === 0) return null;
    const mime = payload.mimeType || blob.type || 'application/octet-stream';
    const ext = mime.includes('video') ? 'mp4' : mime.includes('image') ? 'jpg' : 'bin';
    const fileName = payload.fileName || `shared_next_${Date.now()}.${ext}`;
    return new File([blob], fileName, { type: mime });
  } catch {
    return null;
  }
};

export const requestNativePermissions = (
  permissions: string[]
): Promise<{ grantedAll: boolean; results: Record<string, boolean> }> => {
  const bridge = getBridge();
  if (!bridge?.requestPermissions) {
    return Promise.resolve({ grantedAll: false, results: {} });
  }
  return new Promise((resolve) => {
    let settled = false;
    const cleanup = () => {
      window.removeEventListener('next_native_permission_result', onRes as EventListener);
      clearTimeout(timer);
    };
    const onRes = (ev: CustomEvent<{ grantedAll?: boolean; results?: Record<string, boolean> }>) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        grantedAll: Boolean(ev?.detail?.grantedAll),
        results: ev?.detail?.results || {},
      });
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ grantedAll: false, results: {} });
    }, 35_000);
    window.addEventListener('next_native_permission_result', onRes as EventListener);
    try {
      bridge.requestPermissions!(JSON.stringify(permissions));
    } catch {
      settled = true;
      cleanup();
      resolve({ grantedAll: false, results: {} });
    }
  });
};

export const executeAndroidCommand = (command: string, payload?: Record<string, any>): any => {
  const bridge = getBridge();
  if (!bridge?.executeCommand) return null;
  try {
    const raw = bridge.executeCommand(command, JSON.stringify(payload || {}));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const syncAndroidWidgetUserProfile = (user: any) => {
  const bridge = getBridge();
  if (!bridge?.syncWidgetUserProfile || !user?.id) return;
  try {
    const payload = {
      id: String(user.id || ''),
      display_name: String(user.display_name || user.name || user.username || 'Next User').slice(0, 64),
      username: String(user.username || '').slice(0, 48),
      avatar_url: String(user.avatar_url || user.avatar || '').startsWith('https://')
        ? String(user.avatar_url || user.avatar)
        : '',
      bio: String(user.bio || '').slice(0, 120),
      is_verified: Boolean(user.is_verified),
    };
    bridge.syncWidgetUserProfile(JSON.stringify(payload));
  } catch {}
};

export interface AndroidOpenedFilePayload {
  token?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  localFetchUrl?: string;
  dataUrl?: string;
  textPreview?: string;
}

export const peekAndroidPendingOpenedFile = (): AndroidOpenedFilePayload | null => {
  const bridge = getBridge();
  if (!bridge?.peekPendingOpenedFile) return null;
  try {
    const raw = bridge.peekPendingOpenedFile();
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
};

export const consumeAndroidPendingOpenedFile = (): AndroidOpenedFilePayload | null => {
  const bridge = getBridge();
  if (!bridge?.consumePendingOpenedFile) return null;
  try {
    const raw = bridge.consumePendingOpenedFile();
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
};

export const syncAndroidAuthSession = (
  authToken: string | null,
  user?: any,
  extras?: { refreshToken?: string | null; firebaseApiKey?: string | null }
) => {
  const bridge = getBridge();
  if (!bridge?.syncAuthSession || !authToken) return;
  try {
    const origin =
      typeof window !== 'undefined' && window.location.origin.startsWith('https://')
        ? window.location.origin
        : 'https://next-nexto.vercel.app';
    bridge.syncAuthSession(
      JSON.stringify({
        authToken,
        refreshToken: String(extras?.refreshToken || ''),
        firebaseApiKey: String(extras?.firebaseApiKey || ''),
        userId: String(user?.id || ''),
        displayName: String(user?.display_name || user?.name || user?.username || 'Next User').slice(0, 64),
        username: String(user?.username || '').slice(0, 48),
        avatarUrl: String(user?.avatar_url || '').startsWith('https://') ? String(user.avatar_url) : '',
        apiOrigin: origin,
        replyEndpoint: '/api/messages/quick-reply',
        aiAskEndpoint: '/api/ai/nexto-ask',
        publishBackgroundEndpoint: '/api/posts/publish-background',
      })
    );
  } catch {}
};

export const clearAndroidNativeSession = () => {
  const bridge = getBridge();
  if (!bridge?.clearNativeSession) return;
  try {
    bridge.clearNativeSession();
  } catch {}
};

export const syncAndroidWidgetChats = (
  contacts: any[],
  unreadCounts: Record<string, number>,
  currentUserId?: string
) => {
  const bridge = getBridge();
  if (!bridge?.syncWidgetRecentChats || !Array.isArray(contacts)) return;
  try {
    const items = contacts
      .filter((c) => c && c.id && !c.isNewFriend && c.id !== currentUserId)
      .slice(0, 8)
      .map((c) => {
        const rawLast = c.lastMessage?.content || c.lastMessage?.text || '';
        const preview =
          c.lastMessage?.is_view_once
            ? '🔒 View Once message'
            : rawLast || (c.lastMessage?.media_url ? '📎 Media attachment' : 'Tap to send message');
        return {
          id: String(c.id),
          name: String(c.display_name || c.name || c.username || 'User').slice(0, 48),
          username: String(c.username || '').slice(0, 32),
          avatar: String(c.avatar_url || c.avatar || '').startsWith('https://')
            ? String(c.avatar_url || c.avatar)
            : '',
          lastMessage: String(preview).slice(0, 90),
          lastTime: String(c.last_message_time || c.lastMessage?.created_at || ''),
          unreadCount: Number(unreadCounts?.[c.id] || c.unreadCount || 0),
          isGroup: Boolean(c.is_group || String(c.id).startsWith('group_')),
        };
      });
    bridge.syncWidgetRecentChats(JSON.stringify(items));
  } catch {}
};

export const syncAndroidWidgetReels = (reels: any[]) => {
  const bridge = getBridge();
  if (!bridge?.syncWidgetReels || !Array.isArray(reels)) return;
  try {
    const items = reels.slice(0, 10).map((r) => {
      const videoUrl = String(r.video_url || r.media_url || '');
      let thumb = String(r.thumbnail_url || r.poster_url || '');
      if (!thumb && videoUrl.includes('cloudinary.com') && videoUrl.includes('/video/upload/')) {
        thumb = videoUrl.replace(/\.[^/.]+$/, '.jpg');
      }
      return {
        id: String(r.id || ''),
        caption: String(r.content || r.caption || 'Watch on Next Reels').slice(0, 100),
        authorName: String(r.author?.display_name || r.author_name || r.display_name || 'Next Creator').slice(0, 48),
        authorUsername: String(r.author?.username || r.username || '').slice(0, 32),
        thumbnailUrl: thumb.startsWith('https://') ? thumb : '',
        likesCount: Number(r.likes_count || (Array.isArray(r.likes) ? r.likes.length : 0) || 0),
      };
    });
    if (items.length > 0) {
      bridge.syncWidgetReels(JSON.stringify(items));
    }
  } catch {}
};

export const triggerAndroidIncomingCall = (params: {
  callerId: string;
  callerName: string;
  callType: 'AUDIO' | 'VIDEO';
  callerAvatar?: string;
  roomUrl: string;
  roomCode?: string;
}): boolean => {
  const bridge = getBridge();
  if (!bridge?.triggerIncomingCall) return false;
  try {
    bridge.triggerIncomingCall(
      params.callerId,
      params.callerName,
      params.callType,
      params.callerAvatar || '',
      params.roomUrl,
      params.roomCode || ''
    );
    return true;
  } catch {
    return false;
  }
};

export const dismissAndroidIncomingCall = () => {
  const bridge = getBridge();
  if (!bridge?.dismissIncomingCall) return;
  try {
    bridge.dismissIncomingCall();
  } catch {}
};

export const setAndroidCallAudioRoute = (speakerOn: boolean, active: boolean) => {
  const bridge = getBridge();
  if (!bridge?.setCallAudioRoute) return;
  try {
    bridge.setCallAudioRoute(Boolean(speakerOn), Boolean(active));
  } catch {}
};

export interface AndroidAdContextPayload {
  route?: string;
  isTyping?: boolean;
  isLiveTyping?: boolean;
  isMediaPlaying?: boolean;
  isCallActive?: boolean;
  suppressBanner?: boolean;
  suppressFullscreenAds?: boolean;
}

export const setAndroidAdContext = (ctx: AndroidAdContextPayload) => {
  const bridge = getBridge();
  if (!bridge?.setAdContext) return;
  try {
    bridge.setAdContext(
      JSON.stringify({
        route: String(ctx.route || (typeof window !== 'undefined' ? window.location.pathname : '/')),
        isTyping: Boolean(ctx.isTyping),
        isLiveTyping: Boolean(ctx.isLiveTyping),
        isMediaPlaying: Boolean(ctx.isMediaPlaying),
        isCallActive: Boolean(ctx.isCallActive),
        suppressBanner: Boolean(ctx.suppressBanner),
        suppressFullscreenAds: Boolean(ctx.suppressFullscreenAds),
      })
    );
  } catch {}
};

export const setAndroidScreenSecure = (enabled: boolean) => {
  executeAndroidCommand('set_secure_screen', { enabled: Boolean(enabled) });
};

export const getAndroidSecurityReport = (): Record<string, any> | null => {
  const bridge = getBridge();
  if (!bridge?.getSecurityReport) return null;
  try {
    const raw = bridge.getSecurityReport();
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const isAndroidBackgroundUploadSupported = (): boolean => {
  const bridge = getBridge();
  return Boolean(
    bridge?.beginUploadSession &&
      bridge?.appendUploadChunk &&
      bridge?.commitUploadSession
  );
};

export const enqueueAndroidBackgroundUpload = async (
  file: File,
  metadata: {
    jobId: string;
    type: 'post' | 'reel';
    userId: string;
    content: string;
    mediaType: 'video' | 'image' | 'audio' | 'document';
    category?: string;
    thumbnailUrl?: string;
  },
  onStageProgress?: (pct: number) => void
): Promise<{ ok: boolean; jobId?: string; error?: string }> => {
  const bridge = getBridge();
  if (!bridge?.beginUploadSession || !bridge?.appendUploadChunk || !bridge?.commitUploadSession) {
    return { ok: false, error: 'Native background transfer unavailable' };
  }

  try {
    const beginRaw = bridge.beginUploadSession(
      JSON.stringify({
        jobId: metadata.jobId,
        fileName: file.name || `next_upload_${Date.now()}.mp4`,
        mimeType: file.type || (metadata.mediaType === 'video' ? 'video/mp4' : 'application/octet-stream'),
        totalBytes: file.size,
        type: metadata.type,
        mediaType: metadata.mediaType,
      })
    );
    const beginRes = JSON.parse(beginRaw || '{}');
    if (!beginRes?.ok || !beginRes?.sessionId) {
      return { ok: false, error: beginRes?.error || 'Could not initialize native upload file' };
    }

    const sessionId: string = beginRes.sessionId;
    const chunkSize = 512 * 1024; // 512 KB binary chunks to keep WebView memory ultra-low
    let offset = 0;

    while (offset < file.size) {
      const slice = file.slice(offset, Math.min(offset + chunkSize, file.size));
      const buf = await slice.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      const step = 0x8000;
      for (let i = 0; i < bytes.length; i += step) {
        binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + step, bytes.length)));
      }
      const b64 = btoa(binary);
      const appended = bridge.appendUploadChunk(sessionId, b64);
      if (!appended) {
        return { ok: false, error: 'Failed writing chunk to device queue' };
      }
      offset += slice.size;
      if (onStageProgress && file.size > 0) {
        onStageProgress(Math.min(5, (offset / file.size) * 5));
      }
    }

    const commitRaw = bridge.commitUploadSession(sessionId, JSON.stringify(metadata));
    const commitRes = JSON.parse(commitRaw || '{}');
    if (!commitRes?.ok) {
      return { ok: false, error: commitRes?.error || 'Failed to schedule background upload' };
    }
    return { ok: true, jobId: commitRes.jobId || metadata.jobId };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Background upload handoff error' };
  }
};

export const enqueueAndroidBackgroundDownload = (params: {
  url: string;
  fileName?: string;
  mimeType?: string;
  saveToGallery?: boolean;
}): { ok: boolean; downloadId?: string; error?: string } => {
  const bridge = getBridge();
  if (!bridge?.enqueueBackgroundDownload) {
    return { ok: false, error: 'Background download unavailable' };
  }
  try {
    const raw = bridge.enqueueBackgroundDownload(
      params.url,
      params.fileName || '',
      params.mimeType || 'video/mp4',
      params.saveToGallery !== false
    );
    const parsed = JSON.parse(raw || '{}');
    return { ok: Boolean(parsed?.ok), downloadId: parsed?.downloadId, error: parsed?.error };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Download enqueue error' };
  }
};

export const syncAndroidIslamicConfig = (payload: Record<string, any>) => {
  const bridge = getBridge();
  if (!bridge?.syncIslamicPrayerConfig) return;
  try {
    bridge.syncIslamicPrayerConfig(JSON.stringify(payload));
  } catch {}
};

export const markAndroidPrayerCompleted = (prayerKey: string, completed: boolean, dateKey: string) => {
  const bridge = getBridge();
  if (!bridge?.markPrayerCompleted) return;
  try {
    bridge.markPrayerCompleted(prayerKey, Boolean(completed), dateKey);
  } catch {}
};

export const syncAndroidTasbihState = (label: string, count: number, target: number) => {
  const bridge = getBridge();
  if (!bridge?.syncTasbihState) return;
  try {
    bridge.syncTasbihState(label, Math.max(0, Math.round(count)), Math.max(1, Math.round(target)));
  } catch {}
};

export const testAndroidAzanNotification = (): boolean => {
  const bridge = getBridge();
  if (!bridge?.triggerTestAzanNotification) return false;
  try {
    bridge.triggerTestAzanNotification();
    return true;
  } catch {
    return false;
  }
};

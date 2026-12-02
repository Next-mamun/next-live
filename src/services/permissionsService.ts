export type MediaPermissionKind = 'microphone' | 'camera';

export type MediaPermissionErrorCode =
  | 'denied'
  | 'permanently_denied'
  | 'busy'
  | 'not_found'
  | 'insecure_context'
  | 'unsupported'
  | 'unknown';

export class MediaPermissionError extends Error {
  code: MediaPermissionErrorCode;
  userMessage: string;

  constructor(code: MediaPermissionErrorCode, userMessage: string, causeMessage?: string) {
    super(causeMessage || userMessage);
    this.name = 'MediaPermissionError';
    this.code = code;
    this.userMessage = userMessage;
  }
}

interface AndroidMediaBridge {
  hasMicPermission?: () => boolean;
  requestMicPermission?: () => void;
  hasAudioPermission?: () => boolean;
  requestAudioPermission?: () => void;
  hasMicrophonePermission?: () => boolean;
  requestMicrophonePermission?: () => void;
  hasCameraPermission?: () => boolean;
  requestCameraPermission?: () => void;
  hasMediaPermissions?: (audio: boolean, video: boolean) => boolean;
  requestMediaPermissions?: (audio: boolean, video: boolean) => void;
  openAppSettings?: () => void;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const getAndroidBridge = (): AndroidMediaBridge | undefined => {
  if (typeof window === 'undefined') return undefined;
  return (window as any).AndroidApp as AndroidMediaBridge | undefined;
};

export const openAndroidAppSettings = (): boolean => {
  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.openAppSettings === 'function') {
    try {
      bridge.openAppSettings();
      return true;
    } catch {}
  }
  return false;
};

const getNativePermissionState = (kind: MediaPermissionKind): boolean | null => {
  const bridge = getAndroidBridge();
  if (!bridge) return null;
  try {
    if (kind === 'microphone') {
      if (typeof bridge.hasMicPermission === 'function') return Boolean(bridge.hasMicPermission());
      if (typeof bridge.hasAudioPermission === 'function') return Boolean(bridge.hasAudioPermission());
      if (typeof bridge.hasMicrophonePermission === 'function') return Boolean(bridge.hasMicrophonePermission());
      if (typeof bridge.hasMediaPermissions === 'function') return Boolean(bridge.hasMediaPermissions(true, false));
    } else {
      if (typeof bridge.hasCameraPermission === 'function') return Boolean(bridge.hasCameraPermission());
      if (typeof bridge.hasMediaPermissions === 'function') return Boolean(bridge.hasMediaPermissions(false, true));
    }
  } catch {}
  return null;
};

const triggerNativePermissionPrompt = (kind: MediaPermissionKind): boolean => {
  const bridge = getAndroidBridge();
  if (!bridge) return false;
  try {
    if (kind === 'microphone') {
      if (typeof bridge.requestMicPermission === 'function') {
        bridge.requestMicPermission();
        return true;
      }
      if (typeof bridge.requestAudioPermission === 'function') {
        bridge.requestAudioPermission();
        return true;
      }
      if (typeof bridge.requestMicrophonePermission === 'function') {
        bridge.requestMicrophonePermission();
        return true;
      }
      if (typeof bridge.requestMediaPermissions === 'function') {
        bridge.requestMediaPermissions(true, false);
        return true;
      }
    } else {
      if (typeof bridge.requestCameraPermission === 'function') {
        bridge.requestCameraPermission();
        return true;
      }
      if (typeof bridge.requestMediaPermissions === 'function') {
        bridge.requestMediaPermissions(false, true);
        return true;
      }
    }
  } catch {}
  return false;
};

/**
 * Ensures Android OS runtime permission is requested cleanly BEFORE WebView calls getUserMedia,
 * preventing the race where WebView rejects while the native Android dialog is still open.
 */
export const ensureAndroidRuntimeMediaPermission = async (
  kinds: MediaPermissionKind[]
): Promise<{ granted: boolean; permanentlyDenied?: boolean }> => {
  const uniqueKinds = Array.from(new Set(kinds));
  for (const kind of uniqueKinds) {
    const initialState = getNativePermissionState(kind);
    if (initialState === true) continue;

    const bridge = getAndroidBridge();
    if (!bridge) continue;

    // Wait if bridge exposes explicit request function for this kind
    const prompted = triggerNativePermissionPrompt(kind);
    if (!prompted) continue;

    const result = await new Promise<{ granted: boolean; permanentlyDenied?: boolean }>((resolve) => {
      let settled = false;
      let pollId: ReturnType<typeof setInterval> | null = null;
      let timeoutId: ReturnType<typeof setTimeout> | null = null;

      const finish = (res: { granted: boolean; permanentlyDenied?: boolean }) => {
        if (settled) return;
        settled = true;
        window.removeEventListener('next_media_permission_result', onEvent as EventListener);
        window.removeEventListener('next_permission_result', onEvent as EventListener);
        if (pollId) clearInterval(pollId);
        if (timeoutId) clearTimeout(timeoutId);
        resolve(res);
      };

      const onEvent = (ev: CustomEvent<{ kind?: string; permission?: string; granted?: boolean; permanentlyDenied?: boolean }>) => {
        const evKind = String(ev?.detail?.kind || ev?.detail?.permission || '').toLowerCase();
        if (evKind && evKind !== kind && evKind !== 'all' && evKind !== 'media') {
          return;
        }
        finish({
          granted: Boolean(ev?.detail?.granted),
          permanentlyDenied: Boolean(ev?.detail?.permanentlyDenied),
        });
      };

      window.addEventListener('next_media_permission_result', onEvent as EventListener);
      window.addEventListener('next_permission_result', onEvent as EventListener);

      // Polling fallback in case host Android bridge does not dispatch custom events
      pollId = setInterval(() => {
        const now = getNativePermissionState(kind);
        if (now === true) {
          finish({ granted: true, permanentlyDenied: false });
        }
      }, 250);

      timeoutId = setTimeout(() => {
        const now = getNativePermissionState(kind);
        finish({ granted: now === true });
      }, 25000);
    });

    if (!result.granted) {
      return result;
    }
  }

  return { granted: true };
};

export const queryBrowserPermissionState = async (
  name: 'microphone' | 'camera'
): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> => {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'unknown';
  }
  try {
    const status = await navigator.permissions.query({ name: name as PermissionName });
    return status.state;
  } catch {
    return 'unknown';
  }
};

const getRawGetUserMedia = ():
  | ((constraints: MediaStreamConstraints) => Promise<MediaStream>)
  | null => {
  if (typeof navigator === 'undefined') return null;

  if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
    return (constraints) => navigator.mediaDevices.getUserMedia(constraints);
  }

  const legacy =
    (navigator as any).webkitGetUserMedia ||
    (navigator as any).mozGetUserMedia ||
    (navigator as any).getUserMedia;

  if (typeof legacy === 'function') {
    return (constraints) =>
      new Promise<MediaStream>((resolve, reject) => {
        legacy.call(navigator, constraints, resolve, reject);
      });
  }

  return null;
};

const classifyMediaError = async (
  err: any,
  kinds: MediaPermissionKind[]
): Promise<MediaPermissionError> => {
  if (err instanceof MediaPermissionError) return err;

  const rawName = String(err?.name || '');
  const rawMsg = String(err?.message || '');
  const lowerMsg = rawMsg.toLowerCase();

  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return new MediaPermissionError(
      'insecure_context',
      'Camera & microphone require a secure HTTPS connection.',
      rawMsg
    );
  }

  if (
    rawName === 'NotFoundError' ||
    rawName === 'DevicesNotFoundError' ||
    lowerMsg.includes('requested device not found')
  ) {
    const needsCam = kinds.includes('camera');
    const needsMic = kinds.includes('microphone');
    const label =
      needsCam && needsMic
        ? 'No working camera or microphone was detected on this device.'
        : needsCam
          ? 'No camera was detected on this device.'
          : 'No microphone was detected on this device.';
    return new MediaPermissionError('not_found', label, rawMsg);
  }

  if (
    rawName === 'NotReadableError' ||
    rawName === 'TrackStartError' ||
    rawName === 'AbortError' ||
    lowerMsg.includes('could not start') ||
    lowerMsg.includes('hardware error') ||
    lowerMsg.includes('in use')
  ) {
    return new MediaPermissionError(
      'busy',
      'Microphone or camera is currently busy in another app or tab. Close other apps/calls and try again.',
      rawMsg
    );
  }

  if (
    rawName === 'NotAllowedError' ||
    rawName === 'PermissionDeniedError' ||
    rawName === 'SecurityError' ||
    lowerMsg.includes('permission denied') ||
    lowerMsg.includes('not allowed')
  ) {
    // Check if permission actually IS granted in browser or Android — if so, treat as transient/hardware lock rather than lying about permission!
    const states = await Promise.all(kinds.map((k) => queryBrowserPermissionState(k)));
    const nativeStates = kinds.map((k) => getNativePermissionState(k));
    const browserSaysGranted = states.some((s) => s === 'granted');
    const nativeSaysGranted = nativeStates.some((s) => s === true);

    if (browserSaysGranted || nativeSaysGranted) {
      return new MediaPermissionError(
        'busy',
        'Permission is enabled, but the device microphone/camera could not initialize cleanly. Tap Retry or reload once.',
        rawMsg
      );
    }

    const label = kinds.includes('camera') && kinds.includes('microphone')
      ? 'Camera or microphone permission is blocked. Please allow access in App Settings or browser site settings.'
      : kinds.includes('camera')
        ? 'Camera permission is blocked. Please allow camera access in App Settings or browser site settings.'
        : 'Microphone permission is blocked. Please allow microphone access in App Settings or browser site settings.';

    return new MediaPermissionError('denied', label, rawMsg);
  }

  return new MediaPermissionError(
    'unknown',
    rawMsg || 'Could not access microphone/camera on this device.',
    rawMsg
  );
};

export const getMediaPermissionErrorMessage = (err: unknown, fallback?: string): string => {
  if (err instanceof MediaPermissionError) return err.userMessage;
  const msg = String((err as any)?.message || '').trim();
  return msg || fallback || 'Could not access device media.';
};

const acquireStreamWithFallback = async (
  attempts: MediaStreamConstraints[],
  kinds: MediaPermissionKind[]
): Promise<MediaStream> => {
  const rawGetUserMedia = getRawGetUserMedia();
  if (!rawGetUserMedia) {
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      throw new MediaPermissionError(
        'insecure_context',
        'Microphone and camera require a secure HTTPS connection.'
      );
    }
    throw new MediaPermissionError(
      'unsupported',
      'Microphone and camera capture are not supported in this browser or WebView.'
    );
  }

  // Coordinate native Android runtime permission first when AndroidApp bridge exposes it
  const nativeCheck = await ensureAndroidRuntimeMediaPermission(kinds);
  if (!nativeCheck.granted) {
    throw new MediaPermissionError(
      nativeCheck.permanentlyDenied ? 'permanently_denied' : 'denied',
      nativeCheck.permanentlyDenied
        ? 'Permission is blocked in Android Settings. Open App Settings -> Permissions to allow access.'
        : 'Permission was denied. Tap Allow when prompted to continue.'
    );
  }

  let lastError: any = null;

  for (let i = 0; i < attempts.length; i++) {
    const constraints = attempts[i];
    try {
      return await rawGetUserMedia(constraints);
    } catch (err: any) {
      lastError = err;
      const name = String(err?.name || '');

      // OverconstrainedError / TypeError -> try next simpler constraint immediately
      if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError' || name === 'TypeError') {
        continue;
      }

      // On Android WebView, granting OS permission inside WebChromeClient.onPermissionRequest can race with the first getUserMedia call,
      // OR switching/re-opening mic/camera can briefly trigger NotReadableError/AbortError while audio focus releases.
      if (name === 'NotReadableError' || name === 'AbortError' || name === 'TrackStartError') {
        await sleep(220);
        try {
          return await rawGetUserMedia(constraints);
        } catch (retryErr: any) {
          lastError = retryErr;
          continue;
        }
      }

      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        // Wait briefly and check if permission just settled to 'granted' (common Android WebView timing race)
        await sleep(240);
        const states = await Promise.all(kinds.map((k) => queryBrowserPermissionState(k)));
        const nativeGranted = kinds.every((k) => getNativePermissionState(k) !== false);
        const hasGrantedState =
          states.some((s) => s === 'granted') ||
          kinds.some((k) => getNativePermissionState(k) === true);

        if (hasGrantedState && nativeGranted) {
          try {
            return await rawGetUserMedia(attempts[attempts.length - 1]);
          } catch (retryErr: any) {
            lastError = retryErr;
          }
        }

        // Stop trying more strict constraints when truly denied
        break;
      }
    }
  }

  throw await classifyMediaError(lastError, kinds);
};

export const requestAudioStream = async (options?: {
  highQuality?: boolean;
}): Promise<MediaStream> => {
  const highQuality = options?.highQuality ?? false;
  const attempts: MediaStreamConstraints[] = highQuality
    ? [
        {
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            sampleRate: 48000,
          },
        },
        {
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        },
        { audio: true },
      ]
    : [
        { audio: true },
        {
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
          },
        },
      ];

  return acquireStreamWithFallback(attempts, ['microphone']);
};

export const requestCameraStream = async (options?: {
  facingMode?: 'user' | 'environment';
  withAudio?: boolean;
  preferHD?: boolean;
}): Promise<{ stream: MediaStream; audioIncluded: boolean }> => {
  const facingMode = options?.facingMode || 'user';
  const withAudio = options?.withAudio ?? true;
  const preferHD = options?.preferHD ?? true;

  if (withAudio) {
    const comboAttempts: MediaStreamConstraints[] = preferHD
      ? [
          {
            video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: true,
          },
          { video: { facingMode }, audio: true },
          { video: true, audio: true },
        ]
      : [
          { video: { facingMode }, audio: true },
          { video: true, audio: true },
        ];

    try {
      const stream = await acquireStreamWithFallback(comboAttempts, ['camera', 'microphone']);
      return { stream, audioIncluded: stream.getAudioTracks().length > 0 };
    } catch (comboErr) {
      // Fallback to video-only if camera works without mic (e.g. photo capture)
      const videoAttempts: MediaStreamConstraints[] = [
        { video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } } },
        { video: { facingMode } },
        { video: true },
      ];
      try {
        const videoStream = await acquireStreamWithFallback(videoAttempts, ['camera']);
        return { stream: videoStream, audioIncluded: false };
      } catch {
        throw comboErr;
      }
    }
  }

  const videoAttempts: MediaStreamConstraints[] = preferHD
    ? [
        { video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } } },
        { video: { facingMode } },
        { video: true },
      ]
    : [{ video: { facingMode } }, { video: true }];

  const stream = await acquireStreamWithFallback(videoAttempts, ['camera']);
  return { stream, audioIncluded: false };
};

export const requestCallMediaStream = async (
  type: 'AUDIO' | 'VIDEO'
): Promise<MediaStream> => {
  if (type === 'AUDIO') {
    return requestAudioStream({ highQuality: true });
  }

  const attempts: MediaStreamConstraints[] = [
    {
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        sampleRate: 48000,
      },
      video: { facingMode: 'user' },
    },
    {
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: { facingMode: 'user' },
    },
    { audio: true, video: true },
  ];

  return acquireStreamWithFallback(attempts, ['microphone', 'camera']);
};

export const createSafeAudioRecorder = (
  stream: MediaStream
): { recorder: MediaRecorder; mimeType: string } => {
  if (typeof MediaRecorder === 'undefined') {
    throw new MediaPermissionError(
      'unsupported',
      'Voice recording is not supported on this device or browser.'
    );
  }

  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];

  const supported =
    typeof MediaRecorder.isTypeSupported === 'function'
      ? candidates.filter((m) => {
          try {
            return MediaRecorder.isTypeSupported(m);
          } catch {
            return false;
          }
        })
      : [];

  for (const mime of supported) {
    try {
      const rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 128000 });
      return { recorder: rec, mimeType: rec.mimeType || mime };
    } catch {}
    try {
      const rec = new MediaRecorder(stream, { mimeType: mime });
      return { recorder: rec, mimeType: rec.mimeType || mime };
    } catch {}
  }

  const fallbackRecorder = new MediaRecorder(stream);
  return {
    recorder: fallbackRecorder,
    mimeType: fallbackRecorder.mimeType || 'audio/webm',
  };
};

export const createSafeVideoRecorder = (
  stream: MediaStream
): { recorder: MediaRecorder; mimeType: string } => {
  if (typeof MediaRecorder === 'undefined') {
    throw new MediaPermissionError(
      'unsupported',
      'Video recording is not supported on this device or browser.'
    );
  }

  const candidates = [
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm',
    'video/mp4',
  ];

  const supported =
    typeof MediaRecorder.isTypeSupported === 'function'
      ? candidates.filter((m) => {
          try {
            return MediaRecorder.isTypeSupported(m);
          } catch {
            return false;
          }
        })
      : [];

  for (const mime of supported) {
    try {
      const rec = new MediaRecorder(stream, { mimeType: mime });
      return { recorder: rec, mimeType: rec.mimeType || mime };
    } catch {}
  }

  const fallbackRecorder = new MediaRecorder(stream);
  return {
    recorder: fallbackRecorder,
    mimeType: fallbackRecorder.mimeType || 'video/webm',
  };
};

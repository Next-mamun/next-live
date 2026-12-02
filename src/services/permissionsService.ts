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
  hasRecordAudioPermission?: () => boolean;
  requestRecordAudioPermission?: () => void;
  hasCameraPermission?: () => boolean;
  requestCameraPermission?: () => void;
  hasCamPermission?: () => boolean;
  requestCamPermission?: () => void;
  hasMediaPermissions?: (audio: boolean, video: boolean) => boolean;
  requestMediaPermissions?: (audio: boolean, video: boolean) => void;
  openAppSettings?: () => void;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const getAndroidBridge = (): AndroidMediaBridge | undefined => {
  if (typeof window === 'undefined') return undefined;
  return (window as any).AndroidApp as AndroidMediaBridge | undefined;
};

const isAndroidWebView = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  return Boolean(getAndroidBridge()) || /; wv\)/i.test(navigator.userAgent || '');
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
      if (typeof bridge.hasRecordAudioPermission === 'function') return Boolean(bridge.hasRecordAudioPermission());
      if (typeof bridge.hasMediaPermissions === 'function') return Boolean(bridge.hasMediaPermissions(true, false));
    } else {
      if (typeof bridge.hasCameraPermission === 'function') return Boolean(bridge.hasCameraPermission());
      if (typeof bridge.hasCamPermission === 'function') return Boolean(bridge.hasCamPermission());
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
      if (typeof bridge.requestRecordAudioPermission === 'function') {
        bridge.requestRecordAudioPermission();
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
      if (typeof bridge.requestCamPermission === 'function') {
        bridge.requestCamPermission();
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
 * Coordinates Android OS runtime permission BEFORE WebView calls getUserMedia.
 * Important:
 *  - If native exposes `has*Permission()` and returns `false`, we prompt every time needed until granted.
 *  - If native does NOT expose `has*Permission()`, we NEVER falsely fail after a timeout; we allow
 *    `getUserMedia()` to proceed so `WebChromeClient.onPermissionRequest` still works.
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

    const prompted = triggerNativePermissionPrompt(kind);
    if (!prompted) continue;

    const hasExplicitCheck = initialState !== null;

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

      const onEvent = (
        ev: CustomEvent<{ kind?: string; permission?: string; granted?: boolean; permanentlyDenied?: boolean }>
      ) => {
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

      if (hasExplicitCheck) {
        pollId = setInterval(() => {
          const now = getNativePermissionState(kind);
          if (now === true) {
            finish({ granted: true, permanentlyDenied: false });
          }
        }, 200);
      }

      // If bridge doesn't expose has*Permission(), don't stall for 25s or reject blindly —
      // let getUserMedia() run so WebChromeClient.onPermissionRequest handles the grant cleanly.
      timeoutId = setTimeout(() => {
        if (hasExplicitCheck) {
          const now = getNativePermissionState(kind);
          finish({ granted: now === true });
        } else {
          finish({ granted: true });
        }
      }, hasExplicitCheck ? 20000 : 1200);
    });

    if (!result.granted) {
      return result;
    }

    // Give Android audio/camera hardware a brief moment after OS grant before opening stream
    if (initialState === false) {
      await sleep(150);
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
    const states = await Promise.all(kinds.map((k) => queryBrowserPermissionState(k)));
    const nativeStates = kinds.map((k) => getNativePermissionState(k));
    const browserSaysGranted = states.some((s) => s === 'granted');
    const nativeSaysGranted = nativeStates.some((s) => s === true);
    const anyBrowserPrompt = states.some((s) => s === 'prompt');

    if (browserSaysGranted || nativeSaysGranted) {
      return new MediaPermissionError(
        'busy',
        'Permission is allowed, wait a moment and tap Retry to activate your microphone/camera.',
        rawMsg
      );
    }

    if (anyBrowserPrompt || isAndroidWebView()) {
      const target =
        kinds.includes('camera') && kinds.includes('microphone')
          ? 'camera and microphone'
          : kinds.includes('camera')
            ? 'camera'
            : 'microphone';
      return new MediaPermissionError(
        'denied',
        `Please allow ${target} access when prompted to continue.`,
        rawMsg
      );
    }

    const label =
      kinds.includes('camera') && kinds.includes('microphone')
        ? 'Camera or microphone permission is blocked. Please allow access in your browser or app settings and try again.'
        : kinds.includes('camera')
          ? 'Camera permission is blocked. Please allow camera access in your browser or app settings and try again.'
          : 'Microphone permission is blocked. Please allow microphone access in your browser or app settings and try again.';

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

  // Coordinate native Android runtime permission first when AndroidApp exposes it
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

      if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError' || name === 'TypeError') {
        continue;
      }

      if (name === 'NotReadableError' || name === 'AbortError' || name === 'TrackStartError') {
        await sleep(250);
        try {
          return await rawGetUserMedia(constraints);
        } catch (retryErr: any) {
          lastError = retryErr;
          continue;
        }
      }

      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        // On Android WebView, granting OS permission inside onPermissionRequest can finish just after
        // the first getUserMedia call rejects, OR an OEM WebView rejects constrained calls.
        const inWebView = isAndroidWebView();
        await sleep(inWebView ? 400 : 180);

        const states = await Promise.all(kinds.map((k) => queryBrowserPermissionState(k)));
        const nativeNotFalse = kinds.every((k) => getNativePermissionState(k) !== false);
        const hasGrantedState =
          states.some((s) => s === 'granted') ||
          kinds.some((k) => getNativePermissionState(k) === true);

        if ((hasGrantedState && nativeNotFalse) || inWebView) {
          try {
            return await rawGetUserMedia(attempts[attempts.length - 1]);
          } catch (retryErr: any) {
            lastError = retryErr;
          }
        }

        // Still allow simpler fallback constraint (e.g. { audio: true } / { video: true }) if not yet tried
        if (i < attempts.length - 1 && !states.every((s) => s === 'denied')) {
          continue;
        }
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
      // Fallback to video-only if camera works without mic (e.g. photo capture or mic denied)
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
      },
      video: { facingMode: 'user' },
    },
    { audio: true, video: { facingMode: 'user' } },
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

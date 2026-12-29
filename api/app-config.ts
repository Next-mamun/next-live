import fs from 'fs';
import path from 'path';
import { applySecurityHeaders, getAllowedCorsOrigin } from './_security.js';
import {
  clampInt,
  deepMergeConfig,
  fetchLiveFirestoreAppConfig,
  isPlainObject,
  sanitizeHexColor,
  sanitizeHttpsUrl,
  sanitizeRouteList,
} from './_remoteConfig.js';

function readLiveSiteBuildId(): string {
  const envVer =
    process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ||
    process.env.VERCEL_DEPLOYMENT_ID ||
    '';
  if (envVer) return envVer;

  for (const rel of ['dist/version.json', 'public/version.json']) {
    try {
      const p = path.join(process.cwd(), rel);
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (parsed?.buildTime || parsed?.version) {
          return String(parsed.buildTime || parsed.version);
        }
      }
    } catch {}
  }
  return 'v24';
}

function parseBoolEnv(name: string, defaultVal: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === null || raw.trim() === '') return defaultVal;
  const normalized = raw.trim().toLowerCase();
  if (['0', 'false', 'off', 'no'].includes(normalized)) return false;
  if (['1', 'true', 'on', 'yes'].includes(normalized)) return true;
  return defaultVal;
}

function parseIntEnv(name: string, defaultVal: number, min: number, max: number): number {
  const raw = process.env[name];
  if (!raw || !raw.trim()) return defaultVal;
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed)) return defaultVal;
  return Math.min(Math.max(Math.round(parsed), min), max);
}

function parseRouteListEnv(name: string, defaults: string[]): string[] {
  const raw = process.env[name];
  if (!raw || !raw.trim()) return defaults;
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((r) => r.trim().toLowerCase())
        .filter((r) => r.startsWith('/'))
    )
  );
}

export function buildBaseAppConfigPayload() {
  const extraHostsRaw = process.env.NEXT_APP_ALLOWED_HOSTS || '';
  const extraHosts = extraHostsRaw
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);

  const primaryStartUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://next-nexto.vercel.app/').trim();
  const mirrorRaw = process.env.NEXT_APP_MIRROR_URLS || '';
  const fallbackUrls = mirrorRaw
    .split(',')
    .map((u) => u.trim())
    .filter((u) => u.startsWith('https://'));

  const extraMirrorHosts = fallbackUrls
    .map((u) => {
      try {
        return new URL(u).hostname.toLowerCase();
      } catch {
        return '';
      }
    })
    .filter(Boolean);

  const allowedInAppHosts = Array.from(
    new Set([
      'next-nexto.vercel.app',
      'nextoai.vercel.app',
      'next-489515.firebaseapp.com',
      'next-489515.web.app',
      ...extraHosts,
      ...extraMirrorHosts,
    ])
  );

  const webClientId = (
    process.env.GOOGLE_WEB_CLIENT_ID ||
    process.env.VITE_GOOGLE_WEB_CLIENT_ID ||
    ''
  ).trim();

  const minVersion = Number(process.env.NEXT_ANDROID_MIN_VERSION_CODE || '1');
  const latestVersion = Number(process.env.NEXT_ANDROID_LATEST_VERSION_CODE || '24');
  const origin = primaryStartUrl.replace(/\/+$/, '');

  const hiddenBannerRoutes = parseRouteListEnv('NEXT_ADS_HIDDEN_BANNER_ROUTES', [
    '/islamic',
    '/lab/islamic',
    '/messages',
    '/reels',
    '/meet',
    '/cinema',
    '/file-opener',
    '/login',
    '/register',
    '/auth',
    '/sso',
  ]);
  const pausedAdRoutes = parseRouteListEnv('NEXT_ADS_PAUSED_ROUTES', [
    '/islamic',
    '/lab/islamic',
    '/messages',
    '/reels',
    '/meet',
    '/cinema',
    '/file-opener',
    '/login',
    '/register',
    '/auth',
    '/sso',
  ]);

  const allowedCertSha256 = (process.env.NEXT_ANDROID_SIGNING_SHA256 || '')
    .split(',')
    .map((s) => s.replace(/:/g, '').trim().toUpperCase())
    .filter((s) => /^[A-F0-9]{64}$/.test(s));

  const enforceReleaseIntegrity = parseBoolEnv(
    'NEXT_ENFORCE_RELEASE_INTEGRITY',
    allowedCertSha256.length > 0
  );

  return {
    version: 5,
    revision: 0,
    siteBuildId: readLiveSiteBuildId(),
    startUrl: primaryStartUrl,
    fallbackUrls,
    allowedInAppHosts,
    endpoints: {
      quickReply: '/api/messages/quick-reply',
      aiAsk: '/api/ai/nexto-ask',
      integrity: '/api/app-integrity',
      publishBackground: '/api/posts/publish-background',
      authBridge: `${origin}/auth/native-google`,
    },
    ads: {
      enabled: parseBoolEnv('NEXT_ADS_ENABLED', true),
      bannerEnabled: parseBoolEnv('NEXT_ADS_BANNER_ENABLED', true),
      bannerAdUnitId: (
        process.env.NEXT_ADS_BANNER_UNIT_ID || 'ca-app-pub-1044610166642937/9482940713'
      ).trim(),
      rewardedEnabled: parseBoolEnv('NEXT_ADS_REWARDED_ENABLED', true),
      rewardedAdUnitId: (
        process.env.NEXT_ADS_REWARDED_UNIT_ID || 'ca-app-pub-1044610166642937/2881873349'
      ).trim(),
      rewardedInitialDelaySec: parseIntEnv('NEXT_ADS_REWARDED_INITIAL_DELAY_SEC', 600, 30, 7200),
      rewardedCooldownSec: parseIntEnv('NEXT_ADS_REWARDED_COOLDOWN_SEC', 900, 60, 7200),
      maxRewardedPerSession: parseIntEnv('NEXT_ADS_MAX_REWARDED_PER_SESSION', 4, 0, 50),
      resumeCooldownAfterTypingSec: parseIntEnv('NEXT_ADS_RESUME_AFTER_TYPING_SEC', 20, 5, 300),
      adDurationSec: parseIntEnv('NEXT_ADS_DURATION_SEC', 15, 5, 120),
      bannerRefreshSec: parseIntEnv('NEXT_ADS_BANNER_REFRESH_SEC', 60, 15, 600),
      adFrequencyMode: (process.env.NEXT_ADS_FREQUENCY_MODE || 'balanced').trim().toLowerCase(),
      disableWidgetAds: parseBoolEnv('NEXT_ADS_DISABLE_WIDGETS', true),
      blockAdsWhileTyping: parseBoolEnv('NEXT_ADS_BLOCK_WHILE_TYPING', true),
      blockAdsWhileVideoPlaying: parseBoolEnv('NEXT_ADS_BLOCK_WHILE_VIDEO', true),
      hideBannerWhenKeyboardOpen: parseBoolEnv('NEXT_ADS_HIDE_BANNER_ON_KEYBOARD', true),
      hiddenBannerRoutes,
      pausedAdRoutes,
    },
    security: {
      expectedPackageName: 'next.isbest',
      enforceSignatureCheck: enforceReleaseIntegrity,
      allowedCertSha256,
      blockDebugBuilds: enforceReleaseIntegrity,
      blockRootedDevices: parseBoolEnv('NEXT_SECURITY_BLOCK_ROOT', false),
      blockFridaAndHooks: parseBoolEnv('NEXT_SECURITY_BLOCK_HOOKS', true),
      enforcePlayStoreInstaller: parseBoolEnv('NEXT_SECURITY_REQUIRE_PLAY_STORE', false),
      integrityEndpoint: '/api/app-integrity',
    },
    googleAuth: {
      useNativeOneTap: true,
      useCustomTabFallback: true,
      webClientId,
      authBridgeUrl: `${origin}/auth/native-google`,
    },
    ui: {
      statusBarColor: '#0F172A',
      darkStatusBarIcons: false,
      pullToRefreshEnabled: false,
      keepScreenOnRoutes: ['/meet', '/reels', '/cinema'],
      accentColor: '#1877F2',
      secondaryAccentColor: '#38BDF8',
      surfaceRadius: 'balanced',
      fontScale: 'normal',
      compactFeedDefault: false,
      brandTagline: '',
      welcomeBannerText: '',
      hiddenNavTabs: [] as string[],
    },
    features: {
      contactsSync: true,
      incomingCalls: true,
      customTabExternalLinks: true,
      geolocation: true,
      mediaPermissions: true,
      bluetoothAudio: true,
      offlineFileOpener: true,
      backgroundTransfer: true,
      islamicPrayerTracker: true,
      calendar: true,
      remoteWidgets: true,
      customIncomingCallScreen: true,
      nextoRobot: true,
      reels: true,
      cinema: true,
      meet: true,
      aiAssistant: true,
      stories: true,
    },
    widgets: {
      quickReply: {
        enabled: parseBoolEnv('NEXT_WIDGET_QR_ENABLED', true),
        title: (process.env.NEXT_WIDGET_QR_TITLE || 'Next Chats').trim(),
        quickReplyButtonLabel: (process.env.NEXT_WIDGET_QR_BTN || 'Quick Reply').trim(),
        replyButtonLabel: (process.env.NEXT_WIDGET_QR_REPLY_BTN || 'Reply').trim(),
        emptyTitle: (process.env.NEXT_WIDGET_QR_EMPTY_TITLE || 'Open Next to sync chats').trim(),
        emptySubtitle: (
          process.env.NEXT_WIDGET_QR_EMPTY_SUBTITLE || 'Your latest chats appear here for instant reply'
        ).trim(),
        inboxRoute: (process.env.NEXT_WIDGET_QR_ROUTE || '/messages').trim(),
        showSecondRow: parseBoolEnv('NEXT_WIDGET_QR_SHOW_SECOND_ROW', true),
        bgColor: (process.env.NEXT_WIDGET_QR_BG || '').trim(),
        titleColor: (process.env.NEXT_WIDGET_QR_TITLE_COLOR || '').trim(),
      },
      reels: {
        enabled: parseBoolEnv('NEXT_WIDGET_REELS_ENABLED', true),
        title: (process.env.NEXT_WIDGET_REELS_TITLE || 'Next Mini Reels').trim(),
        emptyTitle: (process.env.NEXT_WIDGET_REELS_EMPTY_TITLE || 'Next Reels').trim(),
        emptySubtitle: (
          process.env.NEXT_WIDGET_REELS_EMPTY_SUBTITLE || 'Open Reels in Next to sync mini feed'
        ).trim(),
        reelsRoute: (process.env.NEXT_WIDGET_REELS_ROUTE || '/reels').trim(),
        showNavButtons: parseBoolEnv('NEXT_WIDGET_REELS_NAV', true),
        bgColor: (process.env.NEXT_WIDGET_REELS_BG || '').trim(),
        authorColor: (process.env.NEXT_WIDGET_REELS_AUTHOR_COLOR || '').trim(),
      },
      profile: {
        enabled: parseBoolEnv('NEXT_WIDGET_PROFILE_ENABLED', true),
        signedOutTitle: (process.env.NEXT_WIDGET_PROFILE_TITLE || 'Next Profile').trim(),
        signedOutSubtitle: (
          process.env.NEXT_WIDGET_PROFILE_SUBTITLE || 'Sign in on Next to sync'
        ).trim(),
        signedOutBio: (
          process.env.NEXT_WIDGET_PROFILE_BIO || 'Tap any shortcut below to launch'
        ).trim(),
        bgColor: (process.env.NEXT_WIDGET_PROFILE_BG || '').trim(),
        shortcuts: [
          {
            label: (process.env.NEXT_WIDGET_SHORTCUT_1_LABEL || 'Profile').trim(),
            route: (process.env.NEXT_WIDGET_SHORTCUT_1_ROUTE || '/profile').trim(),
          },
          {
            label: (process.env.NEXT_WIDGET_SHORTCUT_2_LABEL || 'Inbox').trim(),
            route: (process.env.NEXT_WIDGET_SHORTCUT_2_ROUTE || '/messages').trim(),
          },
          {
            label: (process.env.NEXT_WIDGET_SHORTCUT_3_LABEL || 'Reels').trim(),
            route: (process.env.NEXT_WIDGET_SHORTCUT_3_ROUTE || '/reels').trim(),
          },
          {
            label: (process.env.NEXT_WIDGET_SHORTCUT_4_LABEL || 'Nexto').trim(),
            route: (process.env.NEXT_WIDGET_SHORTCUT_4_ROUTE || '/nexto').trim(),
          },
        ],
      },
      islamic: {
        enabled: parseBoolEnv('NEXT_WIDGET_ISLAMIC_ENABLED', true),
        route: (process.env.NEXT_WIDGET_ISLAMIC_ROUTE || '/lab/islamic').trim(),
        bgColor: (process.env.NEXT_WIDGET_ISLAMIC_BG || '').trim(),
        accentColor: (process.env.NEXT_WIDGET_ISLAMIC_ACCENT || '').trim(),
      },
    },
    incomingCallScreen: {
      enabled: parseBoolEnv('NEXT_CALL_SCREEN_ENABLED', true),
      voiceTitle: (process.env.NEXT_CALL_VOICE_TITLE || 'Next Voice Call').trim(),
      videoTitle: (process.env.NEXT_CALL_VIDEO_TITLE || 'Next Video Call').trim(),
      subtitle: (process.env.NEXT_CALL_SUBTITLE || 'End-to-end encrypted').trim(),
      ringingText: (process.env.NEXT_CALL_RINGING_TEXT || 'Ringing...').trim(),
      answerLabel: (process.env.NEXT_CALL_ANSWER_LABEL || 'Answer').trim(),
      declineLabel: (process.env.NEXT_CALL_DECLINE_LABEL || 'Decline').trim(),
      backgroundTopColor: (process.env.NEXT_CALL_BG_TOP || '#0B141A').trim(),
      backgroundMidColor: (process.env.NEXT_CALL_BG_MID || '#0F2027').trim(),
      backgroundBottomColor: (process.env.NEXT_CALL_BG_BOTTOM || '#091116').trim(),
      accentColor: (process.env.NEXT_CALL_ACCENT_COLOR || '#25D366').trim(),
      answerColor: (process.env.NEXT_CALL_ANSWER_COLOR || '#22C55E').trim(),
      declineColor: (process.env.NEXT_CALL_DECLINE_COLOR || '#EF4444').trim(),
      timeoutSec: parseIntEnv('NEXT_CALL_TIMEOUT_SEC', 45, 15, 120),
      playRingtone: parseBoolEnv('NEXT_CALL_PLAY_RINGTONE', true),
      vibrate: parseBoolEnv('NEXT_CALL_VIBRATE', true),
      showPulseRing: parseBoolEnv('NEXT_CALL_SHOW_PULSE', true),
      showAvatarBorder: parseBoolEnv('NEXT_CALL_SHOW_BORDER', true),
      declineEndpoint: (process.env.NEXT_CALL_DECLINE_ENDPOINT || '').trim(),
    },
    islamicWidget: {
      showHadith: parseBoolEnv('NEXT_ISLAMIC_SHOW_HADITH', true),
      showAyah: parseBoolEnv('NEXT_ISLAMIC_SHOW_AYAH', true),
      showTasbih: parseBoolEnv('NEXT_ISLAMIC_SHOW_TASBIH', true),
      announcement: (process.env.NEXT_ISLAMIC_ANNOUNCEMENT || '').trim(),
      dailyAyah: {
        ar: (process.env.NEXT_ISLAMIC_AYAH_AR || 'فَإِنَّ مَعَ الْعُسْرِ يُسْرًا').trim(),
        bn: (
          process.env.NEXT_ISLAMIC_AYAH_BN ||
          'Verily, with hardship comes ease.'
        ).trim(),
        surah: (process.env.NEXT_ISLAMIC_AYAH_SURAH || 'Surah Ash-Sharh (94:6)').trim(),
      },
      dailyHadith: {
        ar: (process.env.NEXT_ISLAMIC_HADITH_AR || 'خَيْرُكُمْ مَنْ تَعَلَّمَ الْقُرْآنَ وَعَلَّمَهُ').trim(),
        bn: (
          process.env.NEXT_ISLAMIC_HADITH_BN ||
          'The best among you are those who learn the Quran and teach it.'
        ).trim(),
        source: (process.env.NEXT_ISLAMIC_HADITH_SOURCE || 'Sahih al-Bukhari 5027').trim(),
      },
      tasbihOptions: [
        { label: 'SubhanAllah', ar: 'سُبْحَانَ اللّٰهِ', target: 33 },
        { label: 'Alhamdulillah', ar: 'الْحَمْدُ لِلّٰهِ', target: 33 },
        { label: 'Allahu Akbar', ar: 'اللّٰهُ أَكْبَرُ', target: 34 },
        { label: 'Astaghfirullah', ar: 'أَسْتَغْفِرُ اللّٰهَ', target: 100 },
      ],
    },
    maintenance: {
      enabled: false,
      title: 'Scheduled Maintenance',
      message: 'We are upgrading Next services right now. Please check back shortly.',
      eta: '',
      allowFileOpener: true,
    },
    announcement: {
      enabled: false,
      severity: 'info',
      message: '',
      ctaLabel: '',
      ctaUrl: '',
      dismissible: true,
    },
    cacheControl: {
      cacheEpoch: 0,
      clearWebViewCache: true,
      clearServiceWorker: true,
      clearStorageOnBump: false,
      clearCookiesOnBump: false,
      lastClearedAt: '',
      note: '',
    },
    fileOpener: {
      enabled: true,
      maxTextPreviewKb: 512,
      maxArchiveEntries: 300,
      allowHexInspector: true,
      allowExport: true,
      allowShareBackToNext: true,
    },
    shareSheet: {
      enabled: true,
      allowUploadPost: true,
      allowSendToChat: true,
      allowOpenInFileOpener: true,
      uploadLabel: 'Upload Post',
      chatLabel: 'Send to Chat / Inbox',
      fileOpenerLabel: 'Open Offline',
    },
    killSwitches: {
      readOnlyMode: false,
      disableSignups: false,
      disablePosting: false,
      disableComments: false,
      disableCalls: false,
      disableUploads: false,
    },
    limits: {
      maxUploadMb: 50,
      maxPostLength: 5000,
      aiRequestsPerMin: 15,
    },
    minSupportedVersionCode: Number.isFinite(minVersion) ? minVersion : 1,
    latestVersionCode: Number.isFinite(latestVersion) ? latestVersion : 24,
    forceUpdate: false,
    updateMessage: '',
    publicStatusNotice: '',
    updateUrl: 'https://play.google.com/store/apps/details?id=next.isbest',
    updatedAt: new Date().toISOString(),
    configSource: 'env_defaults',
  };
}

export async function buildLiveAppConfigPayload(options?: { bypassCache?: boolean }) {
  const base = buildBaseAppConfigPayload();
  const remote = await fetchLiveFirestoreAppConfig(options);
  if (!remote) return base;

  const merged = deepMergeConfig(base, remote);

  // Strict server-side sanitization of live Firestore overrides
  merged.startUrl = sanitizeHttpsUrl(merged.startUrl, base.startUrl);
  const startOrigin = merged.startUrl.replace(/\/+$/, '');
  const startHost = (() => {
    try {
      return new URL(merged.startUrl).hostname.toLowerCase();
    } catch {
      return '';
    }
  })();

  merged.fallbackUrls = Array.isArray(merged.fallbackUrls)
    ? Array.from(
        new Set(
          merged.fallbackUrls
            .map((u: unknown) => sanitizeHttpsUrl(u, ''))
            .filter(Boolean)
        )
      ).slice(0, 20)
    : base.fallbackUrls;

  const extraHosts = Array.isArray(merged.allowedInAppHosts)
    ? merged.allowedInAppHosts
        .filter((h: unknown): h is string => typeof h === 'string')
        .map((h) => h.trim().toLowerCase())
        .filter((h) => Boolean(h) && !h.includes(' ') && /^[a-z0-9.-]+$/.test(h))
    : [];

  const mirrorHosts = merged.fallbackUrls
    .map((u: string) => {
      try {
        return new URL(u).hostname.toLowerCase();
      } catch {
        return '';
      }
    })
    .filter(Boolean);

  merged.allowedInAppHosts = Array.from(
    new Set([
      ...base.allowedInAppHosts,
      ...(startHost ? [startHost] : []),
      ...mirrorHosts,
      ...extraHosts,
    ])
  ).slice(0, 50);

  // Keep auth bridge aligned with active startUrl unless explicitly overridden with HTTPS
  if (merged.googleAuth && isPlainObject(merged.googleAuth)) {
    merged.googleAuth.authBridgeUrl = sanitizeHttpsUrl(
      remote?.googleAuth?.authBridgeUrl,
      `${startOrigin}/auth/native-google`
    );
  }
  if (merged.endpoints && isPlainObject(merged.endpoints)) {
    merged.endpoints.authBridge = sanitizeHttpsUrl(
      remote?.endpoints?.authBridge,
      `${startOrigin}/auth/native-google`
    );
  }

  // Clamp AdMob timings & normalize routes
  if (merged.ads && isPlainObject(merged.ads)) {
    merged.ads.rewardedInitialDelaySec = clampInt(
      merged.ads.rewardedInitialDelaySec,
      base.ads.rewardedInitialDelaySec,
      30,
      7200
    );
    merged.ads.rewardedCooldownSec = clampInt(
      merged.ads.rewardedCooldownSec,
      base.ads.rewardedCooldownSec,
      60,
      7200
    );
    merged.ads.maxRewardedPerSession = clampInt(
      merged.ads.maxRewardedPerSession,
      base.ads.maxRewardedPerSession,
      0,
      50
    );
    merged.ads.resumeCooldownAfterTypingSec = clampInt(
      merged.ads.resumeCooldownAfterTypingSec,
      base.ads.resumeCooldownAfterTypingSec,
      5,
      300
    );
    merged.ads.adDurationSec = clampInt(
      merged.ads.adDurationSec,
      base.ads.adDurationSec,
      5,
      120
    );
    merged.ads.bannerRefreshSec = clampInt(
      merged.ads.bannerRefreshSec,
      base.ads.bannerRefreshSec,
      15,
      600
    );
    const freqMode = String(merged.ads.adFrequencyMode || 'balanced').toLowerCase();
    merged.ads.adFrequencyMode = ['light', 'balanced', 'aggressive', 'custom'].includes(freqMode)
      ? freqMode
      : 'balanced';
    merged.ads.hiddenBannerRoutes = sanitizeRouteList(
      merged.ads.hiddenBannerRoutes,
      base.ads.hiddenBannerRoutes
    );
    merged.ads.pausedAdRoutes = sanitizeRouteList(
      merged.ads.pausedAdRoutes,
      base.ads.pausedAdRoutes
    );
  }

  if (merged.cacheControl && isPlainObject(merged.cacheControl)) {
    merged.cacheControl.cacheEpoch = clampInt(merged.cacheControl.cacheEpoch, 0, 0, 1_000_000);
    merged.cacheControl.clearWebViewCache = Boolean(merged.cacheControl.clearWebViewCache !== false);
    merged.cacheControl.clearServiceWorker = Boolean(merged.cacheControl.clearServiceWorker !== false);
    merged.cacheControl.clearStorageOnBump = Boolean(merged.cacheControl.clearStorageOnBump === true);
    merged.cacheControl.clearCookiesOnBump = Boolean(merged.cacheControl.clearCookiesOnBump === true);
  }

  if (merged.fileOpener && isPlainObject(merged.fileOpener)) {
    merged.fileOpener.maxTextPreviewKb = clampInt(merged.fileOpener.maxTextPreviewKb, 512, 64, 4096);
    merged.fileOpener.maxArchiveEntries = clampInt(merged.fileOpener.maxArchiveEntries, 300, 50, 2000);
  }

  if (merged.limits && isPlainObject(merged.limits)) {
    merged.limits.maxUploadMb = clampInt(merged.limits.maxUploadMb, 50, 5, 500);
    merged.limits.maxPostLength = clampInt(merged.limits.maxPostLength, 5000, 200, 20000);
    merged.limits.aiRequestsPerMin = clampInt(merged.limits.aiRequestsPerMin, 15, 1, 120);
  }

  // Clamp Call screen colors & timeout
  if (merged.incomingCallScreen && isPlainObject(merged.incomingCallScreen)) {
    merged.incomingCallScreen.timeoutSec = clampInt(
      merged.incomingCallScreen.timeoutSec,
      base.incomingCallScreen.timeoutSec,
      15,
      120
    );
    merged.incomingCallScreen.backgroundTopColor = sanitizeHexColor(
      merged.incomingCallScreen.backgroundTopColor,
      base.incomingCallScreen.backgroundTopColor
    );
    merged.incomingCallScreen.backgroundMidColor = sanitizeHexColor(
      merged.incomingCallScreen.backgroundMidColor,
      base.incomingCallScreen.backgroundMidColor
    );
    merged.incomingCallScreen.backgroundBottomColor = sanitizeHexColor(
      merged.incomingCallScreen.backgroundBottomColor,
      base.incomingCallScreen.backgroundBottomColor
    );
    merged.incomingCallScreen.accentColor = sanitizeHexColor(
      merged.incomingCallScreen.accentColor,
      base.incomingCallScreen.accentColor
    );
    merged.incomingCallScreen.answerColor = sanitizeHexColor(
      merged.incomingCallScreen.answerColor,
      base.incomingCallScreen.answerColor
    );
    merged.incomingCallScreen.declineColor = sanitizeHexColor(
      merged.incomingCallScreen.declineColor,
      base.incomingCallScreen.declineColor
    );
    if (merged.incomingCallScreen.declineEndpoint) {
      merged.incomingCallScreen.declineEndpoint = sanitizeHttpsUrl(
        merged.incomingCallScreen.declineEndpoint,
        ''
      );
    }
  }

  // Sanitize UI theme colors
  if (merged.ui && isPlainObject(merged.ui)) {
    merged.ui.statusBarColor = sanitizeHexColor(merged.ui.statusBarColor, base.ui.statusBarColor);
    merged.ui.accentColor = sanitizeHexColor(merged.ui.accentColor, base.ui.accentColor);
    merged.ui.secondaryAccentColor = sanitizeHexColor(
      merged.ui.secondaryAccentColor,
      base.ui.secondaryAccentColor
    );
    merged.ui.keepScreenOnRoutes = sanitizeRouteList(
      merged.ui.keepScreenOnRoutes,
      base.ui.keepScreenOnRoutes
    );
  }

  // Merge server env SHA-256 certs so live Firestore can tighten but never erase env-pinned certs
  if (merged.security && isPlainObject(merged.security)) {
    const remoteCerts = Array.isArray(merged.security.allowedCertSha256)
      ? merged.security.allowedCertSha256
          .filter((s: unknown): s is string => typeof s === 'string')
          .map((s) => s.replace(/:/g, '').trim().toUpperCase())
          .filter((s) => /^[A-F0-9]{64}$/.test(s))
      : [];
    const combinedCerts = Array.from(new Set([...base.security.allowedCertSha256, ...remoteCerts]));
    merged.security.allowedCertSha256 = combinedCerts;
    merged.security.enforceSignatureCheck =
      Boolean(base.security.enforceSignatureCheck) ||
      Boolean(merged.security.enforceSignatureCheck) ||
      combinedCerts.length > 0;
    merged.security.expectedPackageName = 'next.isbest';
  }

  merged.updateUrl = sanitizeHttpsUrl(merged.updateUrl, base.updateUrl);
  merged.siteBuildId = readLiveSiteBuildId();
  merged.configSource = 'firestore_live';
  return merged;
}

export default async function handler(req: any, res: any) {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');

  const allowedOrigin = getAllowedCorsOrigin(req);
  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
  }

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    return res.status(204).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const bypassCache = req.query?.fresh === '1';
  const payload = await buildLiveAppConfigPayload({ bypassCache });
  return res.status(200).json(payload);
}

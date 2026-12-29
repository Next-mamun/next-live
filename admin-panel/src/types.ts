export interface TasbihOption {
  label: string;
  ar: string;
  target: number;
}

export interface WidgetShortcut {
  label: string;
  route: string;
}

export interface RemoteAppConfig {
  version: number;
  revision: number;
  siteBuildId?: string;
  startUrl: string;
  fallbackUrls: string[];
  allowedInAppHosts: string[];
  updateUrl: string;
  minSupportedVersionCode: number;
  latestVersionCode: number;
  forceUpdate: boolean;
  updateMessage: string;
  publicStatusNotice: string;
  endpoints: {
    quickReply: string;
    aiAsk: string;
    integrity: string;
    publishBackground: string;
    authBridge: string;
  };
  ads: {
    enabled: boolean;
    bannerEnabled: boolean;
    bannerAdUnitId: string;
    rewardedEnabled: boolean;
    rewardedAdUnitId: string;
    rewardedInitialDelaySec: number;
    rewardedCooldownSec: number;
    maxRewardedPerSession: number;
    resumeCooldownAfterTypingSec: number;
    adDurationSec: number;
    bannerRefreshSec: number;
    adFrequencyMode: 'light' | 'balanced' | 'aggressive' | 'custom';
    disableWidgetAds: boolean;
    blockAdsWhileTyping: boolean;
    blockAdsWhileVideoPlaying: boolean;
    hideBannerWhenKeyboardOpen: boolean;
    hiddenBannerRoutes: string[];
    pausedAdRoutes: string[];
  };
  security: {
    expectedPackageName: string;
    enforceSignatureCheck: boolean;
    allowedCertSha256: string[];
    blockDebugBuilds: boolean;
    blockRootedDevices: boolean;
    blockFridaAndHooks: boolean;
    enforcePlayStoreInstaller: boolean;
    integrityEndpoint: string;
  };
  googleAuth: {
    useNativeOneTap: boolean;
    useCustomTabFallback: boolean;
    webClientId: string;
    authBridgeUrl: string;
  };
  ui: {
    statusBarColor: string;
    darkStatusBarIcons: boolean;
    pullToRefreshEnabled: boolean;
    keepScreenOnRoutes: string[];
    accentColor: string;
    secondaryAccentColor: string;
    surfaceRadius: 'sharp' | 'balanced' | 'rounded';
    fontScale: 'compact' | 'normal' | 'large';
    compactFeedDefault: boolean;
    brandTagline: string;
    welcomeBannerText: string;
    hiddenNavTabs: string[];
  };
  features: {
    contactsSync: boolean;
    incomingCalls: boolean;
    customTabExternalLinks: boolean;
    geolocation: boolean;
    mediaPermissions: boolean;
    bluetoothAudio: boolean;
    offlineFileOpener: boolean;
    backgroundTransfer: boolean;
    islamicPrayerTracker: boolean;
    calendar: boolean;
    remoteWidgets: boolean;
    customIncomingCallScreen: boolean;
    nextoRobot: boolean;
    reels: boolean;
    cinema: boolean;
    meet: boolean;
    aiAssistant: boolean;
    stories: boolean;
  };
  widgets: {
    quickReply: {
      enabled: boolean;
      title: string;
      quickReplyButtonLabel: string;
      replyButtonLabel: string;
      emptyTitle: string;
      emptySubtitle: string;
      inboxRoute: string;
      showSecondRow: boolean;
      bgColor: string;
      titleColor: string;
    };
    reels: {
      enabled: boolean;
      title: string;
      emptyTitle: string;
      emptySubtitle: string;
      reelsRoute: string;
      showNavButtons: boolean;
      bgColor: string;
      authorColor: string;
    };
    profile: {
      enabled: boolean;
      signedOutTitle: string;
      signedOutSubtitle: string;
      signedOutBio: string;
      bgColor: string;
      shortcuts: WidgetShortcut[];
    };
    islamic: {
      enabled: boolean;
      route: string;
      bgColor: string;
      accentColor: string;
    };
  };
  incomingCallScreen: {
    enabled: boolean;
    voiceTitle: string;
    videoTitle: string;
    subtitle: string;
    ringingText: string;
    answerLabel: string;
    declineLabel: string;
    backgroundTopColor: string;
    backgroundMidColor: string;
    backgroundBottomColor: string;
    accentColor: string;
    answerColor: string;
    declineColor: string;
    timeoutSec: number;
    playRingtone: boolean;
    vibrate: boolean;
    showPulseRing: boolean;
    showAvatarBorder: boolean;
    declineEndpoint: string;
  };
  islamicWidget: {
    showHadith: boolean;
    showAyah: boolean;
    showTasbih: boolean;
    announcement: string;
    dailyAyah: { ar: string; bn: string; surah: string };
    dailyHadith: { ar: string; bn: string; source: string };
    tasbihOptions: TasbihOption[];
  };
  maintenance: {
    enabled: boolean;
    title: string;
    message: string;
    eta: string;
    allowFileOpener: boolean;
  };
  announcement: {
    enabled: boolean;
    severity: 'info' | 'warning' | 'promo' | 'critical';
    message: string;
    ctaLabel: string;
    ctaUrl: string;
    dismissible: boolean;
  };
  cacheControl: {
    cacheEpoch: number;
    clearWebViewCache: boolean;
    clearServiceWorker: boolean;
    clearStorageOnBump: boolean;
    clearCookiesOnBump: boolean;
    lastClearedAt: string;
    note: string;
  };
  fileOpener: {
    enabled: boolean;
    maxTextPreviewKb: number;
    maxArchiveEntries: number;
    allowHexInspector: boolean;
    allowExport: boolean;
    allowShareBackToNext: boolean;
  };
  shareSheet: {
    enabled: boolean;
    allowUploadPost: boolean;
    allowSendToChat: boolean;
    allowOpenInFileOpener: boolean;
    uploadLabel: string;
    chatLabel: string;
    fileOpenerLabel: string;
  };
  killSwitches: {
    readOnlyMode: boolean;
    disableSignups: boolean;
    disablePosting: boolean;
    disableComments: boolean;
    disableCalls: boolean;
    disableUploads: boolean;
  };
  limits: {
    maxUploadMb: number;
    maxPostLength: number;
    aiRequestsPerMin: number;
  };
  updatedAt: string;
  updatedBy?: string;
}

export interface AdminMember {
  uid: string;
  email: string;
  role: 'super_admin' | 'admin' | 'editor';
  displayName?: string;
  addedAt: string;
  addedBy?: string;
}

export interface ConfigHistoryItem {
  id: string;
  revision: number;
  note?: string;
  snapshot: RemoteAppConfig;
  createdAt: string;
  createdBy: string;
}

export const KNOWN_APP_ROUTES: { route: string; label: string; note?: string }[] = [
  { route: '/', label: 'Home Feed' },
  { route: '/islamic', label: 'Islamic Page', note: 'Recommended ad-free' },
  { route: '/lab/islamic', label: 'Islamic Companion', note: 'Recommended ad-free' },
  { route: '/messages', label: 'Messages / Chat' },
  { route: '/reels', label: 'Reels' },
  { route: '/meet', label: 'Calls / Meet' },
  { route: '/cinema', label: 'Cinema' },
  { route: '/file-opener', label: 'Offline File Opener', note: 'Recommended ad-free' },
  { route: '/widgets', label: 'Home-Screen Widgets', note: 'Recommended ad-free' },
  { route: '/share-sheet', label: 'Share-to-Next Chooser', note: 'Recommended ad-free' },
  { route: '/friends', label: 'Friends' },
  { route: '/profile', label: 'Profile' },
  { route: '/nexto', label: 'Nexto Robot' },
  { route: '/notifications', label: 'Notifications' },
  { route: '/settings', label: 'Settings' },
  { route: '/login', label: 'Login' },
  { route: '/register', label: 'Register' },
  { route: '/auth', label: 'Auth Bridge' },
  { route: '/sso', label: 'SSO Authorize' },
];

export const NAV_TAB_OPTIONS: { id: string; label: string }[] = [
  { id: 'feed', label: 'Home Feed' },
  { id: 'friends', label: 'Friends' },
  { id: 'reels', label: 'Reels' },
  { id: 'messages', label: 'Messages' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'profile', label: 'Profile' },
];

export const FEATURE_LIST: {
  key: keyof RemoteAppConfig['features'];
  label: string;
  description: string;
}[] = [
  { key: 'contactsSync', label: 'Contacts Sync', description: 'Find friends from phone contacts' },
  { key: 'incomingCalls', label: 'Incoming Calls', description: 'Full-screen call alerts and actions' },
  { key: 'customIncomingCallScreen', label: 'Custom Call UI', description: 'Apply live theme & labels to call popup' },
  { key: 'customTabExternalLinks', label: 'Custom Tabs', description: 'Open external links in Chrome Custom Tabs' },
  { key: 'geolocation', label: 'Geolocation', description: 'Prayer times and location services' },
  { key: 'mediaPermissions', label: 'Camera & Mic', description: 'Voice, video calls, and uploads' },
  { key: 'bluetoothAudio', label: 'Bluetooth Audio', description: 'Route calls to headsets and speakers' },
  { key: 'offlineFileOpener', label: 'Offline File Opener', description: 'Open documents without internet access' },
  { key: 'backgroundTransfer', label: 'Background Transfer', description: 'OS-level uploads and downloads' },
  { key: 'islamicPrayerTracker', label: 'Prayer Tracker', description: 'Daily azan reminders and prayer logs' },
  { key: 'calendar', label: 'Calendar Bridge', description: 'Read and schedule events via Android bridge' },
  { key: 'remoteWidgets', label: 'Remote Widgets', description: 'Push live titles, colors, and routes to widgets' },
  { key: 'nextoRobot', label: 'Nexto 3D Robot', description: 'Show interactive Nexto companion' },
  { key: 'reels', label: 'Reels', description: 'Enable short-video feed across web and app' },
  { key: 'cinema', label: 'Cinema', description: 'Enable watch-together room' },
  { key: 'meet', label: 'Meet', description: 'Enable audio and video meeting rooms' },
  { key: 'aiAssistant', label: 'AI Assistant', description: 'Enable smart writing and Q&A helpers' },
  { key: 'stories', label: 'Stories', description: 'Enable 24h stories bar on feed' },
];

export const DEFAULT_CONFIG: RemoteAppConfig = {
  version: 5,
  revision: 1,
  startUrl: 'https://next-nexto.vercel.app/',
  fallbackUrls: ['https://nextoai.vercel.app/'],
  allowedInAppHosts: [
    'next-nexto.vercel.app',
    'nextoai.vercel.app',
    'next-489515.firebaseapp.com',
    'next-489515.web.app',
  ],
  updateUrl: 'https://play.google.com/store/apps/details?id=next.isbest',
  minSupportedVersionCode: 1,
  latestVersionCode: 24,
  forceUpdate: false,
  updateMessage: '',
  publicStatusNotice: '',
  endpoints: {
    quickReply: '/api/messages/quick-reply',
    aiAsk: '/api/ai/nexto-ask',
    integrity: '/api/app-integrity',
    publishBackground: '/api/posts/publish-background',
    authBridge: 'https://next-nexto.vercel.app/auth/native-google',
  },
  ads: {
    enabled: true,
    bannerEnabled: true,
    bannerAdUnitId: 'ca-app-pub-1044610166642937/9482940713',
    rewardedEnabled: true,
    rewardedAdUnitId: 'ca-app-pub-1044610166642937/2881873349',
    rewardedInitialDelaySec: 600,
    rewardedCooldownSec: 900,
    maxRewardedPerSession: 4,
    resumeCooldownAfterTypingSec: 20,
    adDurationSec: 15,
    bannerRefreshSec: 60,
    adFrequencyMode: 'balanced',
    disableWidgetAds: true,
    blockAdsWhileTyping: true,
    blockAdsWhileVideoPlaying: true,
    hideBannerWhenKeyboardOpen: true,
    hiddenBannerRoutes: [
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
    ],
    pausedAdRoutes: [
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
    ],
  },
  security: {
    expectedPackageName: 'next.isbest',
    enforceSignatureCheck: false,
    allowedCertSha256: [],
    blockDebugBuilds: false,
    blockRootedDevices: false,
    blockFridaAndHooks: true,
    enforcePlayStoreInstaller: false,
    integrityEndpoint: '/api/app-integrity',
  },
  googleAuth: {
    useNativeOneTap: true,
    useCustomTabFallback: true,
    webClientId: '',
    authBridgeUrl: 'https://next-nexto.vercel.app/auth/native-google',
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
    hiddenNavTabs: [],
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
      enabled: true,
      title: 'Next Chats',
      quickReplyButtonLabel: 'Quick Reply',
      replyButtonLabel: 'Reply',
      emptyTitle: 'Open Next to sync chats',
      emptySubtitle: 'Your latest chats appear here for instant reply',
      inboxRoute: '/messages',
      showSecondRow: true,
      bgColor: '',
      titleColor: '',
    },
    reels: {
      enabled: true,
      title: 'Next Mini Reels',
      emptyTitle: 'Next Reels',
      emptySubtitle: 'Open Reels in Next to sync mini feed',
      reelsRoute: '/reels',
      showNavButtons: true,
      bgColor: '',
      authorColor: '',
    },
    profile: {
      enabled: true,
      signedOutTitle: 'Next Profile',
      signedOutSubtitle: 'Sign in on Next to sync',
      signedOutBio: 'Tap any shortcut below to launch',
      bgColor: '',
      shortcuts: [
        { label: 'Profile', route: '/profile' },
        { label: 'Inbox', route: '/messages' },
        { label: 'Reels', route: '/reels' },
        { label: 'Nexto', route: '/nexto' },
      ],
    },
    islamic: {
      enabled: true,
      route: '/lab/islamic',
      bgColor: '',
      accentColor: '',
    },
  },
  incomingCallScreen: {
    enabled: true,
    voiceTitle: 'Next Voice Call',
    videoTitle: 'Next Video Call',
    subtitle: 'End-to-end encrypted',
    ringingText: 'Ringing...',
    answerLabel: 'Answer',
    declineLabel: 'Decline',
    backgroundTopColor: '#0B141A',
    backgroundMidColor: '#0F2027',
    backgroundBottomColor: '#091116',
    accentColor: '#25D366',
    answerColor: '#22C55E',
    declineColor: '#EF4444',
    timeoutSec: 45,
    playRingtone: true,
    vibrate: true,
    showPulseRing: true,
    showAvatarBorder: true,
    declineEndpoint: '',
  },
  islamicWidget: {
    showHadith: true,
    showAyah: true,
    showTasbih: true,
    announcement: '',
    dailyAyah: {
      ar: 'فَإِنَّ مَعَ الْعُسْرِ يُسْرًا',
      bn: 'Verily, with hardship comes ease.',
      surah: 'Surah Ash-Sharh (94:6)',
    },
    dailyHadith: {
      ar: 'خَيْرُكُمْ مَنْ تَعَلَّمَ الْقُرْآنَ وَعَلَّمَهُ',
      bn: 'The best among you are those who learn the Quran and teach it.',
      source: 'Sahih al-Bukhari 5027',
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
  updatedAt: new Date().toISOString(),
};

export function mergeWithDefaults(partial: Partial<RemoteAppConfig> | null | undefined): RemoteAppConfig {
  if (!partial || typeof partial !== 'object') return structuredClone(DEFAULT_CONFIG);
  const base = structuredClone(DEFAULT_CONFIG);
  return {
    ...base,
    ...partial,
    endpoints: { ...base.endpoints, ...(partial.endpoints || {}) },
    ads: { ...base.ads, ...(partial.ads || {}) },
    security: { ...base.security, ...(partial.security || {}) },
    googleAuth: { ...base.googleAuth, ...(partial.googleAuth || {}) },
    ui: { ...base.ui, ...(partial.ui || {}) },
    features: { ...base.features, ...(partial.features || {}) },
    widgets: {
      quickReply: { ...base.widgets.quickReply, ...(partial.widgets?.quickReply || {}) },
      reels: { ...base.widgets.reels, ...(partial.widgets?.reels || {}) },
      profile: {
        ...base.widgets.profile,
        ...(partial.widgets?.profile || {}),
        shortcuts:
          Array.isArray(partial.widgets?.profile?.shortcuts) &&
          partial.widgets.profile.shortcuts.length > 0
            ? partial.widgets.profile.shortcuts.slice(0, 4)
            : base.widgets.profile.shortcuts,
      },
      islamic: { ...base.widgets.islamic, ...(partial.widgets?.islamic || {}) },
    },
    incomingCallScreen: {
      ...base.incomingCallScreen,
      ...(partial.incomingCallScreen || {}),
    },
    islamicWidget: {
      ...base.islamicWidget,
      ...(partial.islamicWidget || {}),
      dailyAyah: {
        ...base.islamicWidget.dailyAyah,
        ...(partial.islamicWidget?.dailyAyah || {}),
      },
      dailyHadith: {
        ...base.islamicWidget.dailyHadith,
        ...(partial.islamicWidget?.dailyHadith || {}),
      },
      tasbihOptions:
        Array.isArray(partial.islamicWidget?.tasbihOptions) &&
        partial.islamicWidget.tasbihOptions.length > 0
          ? partial.islamicWidget.tasbihOptions
          : base.islamicWidget.tasbihOptions,
    },
    maintenance: { ...base.maintenance, ...(partial.maintenance || {}) },
    announcement: { ...base.announcement, ...(partial.announcement || {}) },
    cacheControl: { ...base.cacheControl, ...(partial.cacheControl || {}) },
    fileOpener: { ...base.fileOpener, ...(partial.fileOpener || {}) },
    shareSheet: { ...base.shareSheet, ...(partial.shareSheet || {}) },
    killSwitches: { ...base.killSwitches, ...(partial.killSwitches || {}) },
    limits: { ...base.limits, ...(partial.limits || {}) },
  };
}

export function validateConfigBeforePublish(cfg: RemoteAppConfig): string[] {
  const errors: string[] = [];
  if (!cfg.startUrl.startsWith('https://')) {
    errors.push('Primary app URL (startUrl) must start with https://');
  }
  try {
    new URL(cfg.startUrl);
  } catch {
    errors.push('Primary app URL (startUrl) is not a valid URL');
  }
  for (const m of cfg.fallbackUrls) {
    if (!m.startsWith('https://')) {
      errors.push(`Fallback mirror URL must start with https://: ${m}`);
    }
  }
  if (cfg.updateUrl && !cfg.updateUrl.startsWith('https://')) {
    errors.push('Update URL must start with https://');
  }
  if (cfg.incomingCallScreen.declineEndpoint && !cfg.incomingCallScreen.declineEndpoint.startsWith('https://')) {
    errors.push('Call decline endpoint must start with https:// (or be left empty)');
  }
  for (const rawSha of cfg.security.allowedCertSha256) {
    const clean = rawSha.replace(/:/g, '').trim().toUpperCase();
    if (!/^[A-F0-9]{64}$/.test(clean)) {
      errors.push(`Invalid SHA-256 certificate fingerprint: ${rawSha}`);
    }
  }
  if (cfg.ads.rewardedInitialDelaySec < 30 || cfg.ads.rewardedInitialDelaySec > 7200) {
    errors.push('Initial ad delay must be between 30 and 7200 seconds');
  }
  if (cfg.ads.rewardedCooldownSec < 60 || cfg.ads.rewardedCooldownSec > 7200) {
    errors.push('Ad cooldown must be between 60 and 7200 seconds');
  }
  if (cfg.ads.maxRewardedPerSession < 0 || cfg.ads.maxRewardedPerSession > 50) {
    errors.push('Max fullscreen ads per session must be between 0 and 50');
  }
  if (cfg.incomingCallScreen.timeoutSec < 15 || cfg.incomingCallScreen.timeoutSec > 120) {
    errors.push('Incoming call timeout must be between 15 and 120 seconds');
  }
  if (cfg.ads.bannerRefreshSec < 15 || cfg.ads.bannerRefreshSec > 600) {
    errors.push('Banner refresh interval must be between 15 and 600 seconds');
  }
  if (cfg.limits.maxUploadMb < 5 || cfg.limits.maxUploadMb > 500) {
    errors.push('Max upload size must be between 5 and 500 MB');
  }
  return errors;
}

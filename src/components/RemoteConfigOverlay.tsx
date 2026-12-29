import React, { useEffect, useState } from 'react';
import { AlertTriangle, Info, Megaphone, Wrench, X, ExternalLink, FolderOpen } from 'lucide-react';
import { isInsideAndroidApp } from '@/services/androidNativeBridge';

export interface LiveRemoteConfig {
  version?: number;
  revision?: number;
  startUrl?: string;
  ui?: {
    statusBarColor?: string;
    darkStatusBarIcons?: boolean;
    accentColor?: string;
    secondaryAccentColor?: string;
    surfaceRadius?: 'sharp' | 'balanced' | 'rounded' | string;
    fontScale?: 'compact' | 'normal' | 'large' | string;
    compactFeedDefault?: boolean;
    brandTagline?: string;
    welcomeBannerText?: string;
    hiddenNavTabs?: string[];
  };
  features?: Record<string, boolean>;
  ads?: Record<string, any>;
  maintenance?: {
    enabled?: boolean;
    title?: string;
    message?: string;
    eta?: string;
    allowFileOpener?: boolean;
  };
  announcement?: {
    enabled?: boolean;
    severity?: 'info' | 'warning' | 'promo' | 'critical' | string;
    message?: string;
    ctaLabel?: string;
    ctaUrl?: string;
    dismissible?: boolean;
  };
  cacheControl?: {
    cacheEpoch?: number;
    clearWebViewCache?: boolean;
    clearServiceWorker?: boolean;
    clearStorageOnBump?: boolean;
    clearCookiesOnBump?: boolean;
    lastClearedAt?: string;
    note?: string;
  };
  killSwitches?: {
    readOnlyMode?: boolean;
    disableSignups?: boolean;
    disablePosting?: boolean;
    disableComments?: boolean;
    disableCalls?: boolean;
    disableUploads?: boolean;
  };
  limits?: {
    maxUploadMb?: number;
    maxPostLength?: number;
    aiRequestsPerMin?: number;
  };
  updateUrl?: string;
  minSupportedVersionCode?: number;
  latestVersionCode?: number;
  forceUpdate?: boolean;
  updateMessage?: string;
}

const CACHE_EPOCH_STORAGE_KEY = 'next_cache_epoch';

async function runGlobalCacheFlush(cc: NonNullable<LiveRemoteConfig['cacheControl']>, targetEpoch: number) {
  try {
    localStorage.setItem(CACHE_EPOCH_STORAGE_KEY, String(targetEpoch));
  } catch {}
  try {
    if (cc.clearServiceWorker !== false && typeof window !== 'undefined') {
      if ('caches' in window) {
        const names = await window.caches.keys();
        await Promise.all(names.map((n) => window.caches.delete(n).catch(() => false)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
      }
    }
  } catch {}
  try {
    if (cc.clearStorageOnBump === true) {
      sessionStorage.clear();
    }
  } catch {}
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get('_cv') !== String(targetEpoch)) {
      url.searchParams.set('_cv', String(targetEpoch));
      window.location.replace(url.toString());
    }
  } catch {
    window.location.reload();
  }
}

function isSafeLink(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    return null;
  }
  return null;
}

function applyUiThemeTuning(ui?: LiveRemoteConfig['ui']) {
  if (!ui || typeof document === 'undefined') return;
  const root = document.documentElement;
  if (typeof ui.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(ui.accentColor)) {
    root.style.setProperty('--next-accent', ui.accentColor);
  }
  if (
    typeof ui.secondaryAccentColor === 'string' &&
    /^#[0-9a-fA-F]{6}$/.test(ui.secondaryAccentColor)
  ) {
    root.style.setProperty('--next-accent-secondary', ui.secondaryAccentColor);
  }
  if (ui.surfaceRadius === 'sharp') {
    root.style.setProperty('--next-radius-scale', '0.375rem');
  } else if (ui.surfaceRadius === 'rounded') {
    root.style.setProperty('--next-radius-scale', '1.25rem');
  } else {
    root.style.setProperty('--next-radius-scale', '0.875rem');
  }
  if (ui.fontScale === 'compact') {
    root.style.setProperty('font-size', '15px');
  } else if (ui.fontScale === 'large') {
    root.style.setProperty('font-size', '17px');
  } else {
    root.style.removeProperty('font-size');
  }
}

export const RemoteConfigOverlay: React.FC = () => {
  const [config, setConfig] = useState<LiveRemoteConfig | null>(() => {
    try {
      const cached = sessionStorage.getItem('next_live_remote_config');
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });
  const [dismissedMsg, setDismissedMsg] = useState<string>('');

  useEffect(() => {
    let active = true;
    fetch('/api/app-config', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: LiveRemoteConfig | null) => {
        if (!active || !data) return;
        setConfig(data);
        applyUiThemeTuning(data.ui);
        try {
          sessionStorage.setItem('next_live_remote_config', JSON.stringify(data));
          (window as any).__NEXT_REMOTE_CONFIG__ = data;
          window.dispatchEvent(new CustomEvent('next_remote_config_loaded', { detail: data }));
        } catch {}
        if (isInsideAndroidApp()) {
          try {
            (window as any).AndroidApp?.applyRemoteConfig?.(JSON.stringify(data));
          } catch {}
        }
        const remoteEpoch = Number(data.cacheControl?.cacheEpoch || 0);
        if (Number.isFinite(remoteEpoch) && remoteEpoch > 0) {
          let localEpoch = 0;
          try {
            localEpoch = Number(localStorage.getItem(CACHE_EPOCH_STORAGE_KEY) || 0) || 0;
          } catch {}
          if (remoteEpoch > localEpoch) {
            void runGlobalCacheFlush(data.cacheControl || {}, remoteEpoch);
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (config?.ui) applyUiThemeTuning(config.ui);
  }, [config]);

  const maintenance = config?.maintenance;
  const currentPath = typeof window !== 'undefined' ? window.location.pathname : '/';
  const allowFileOpenerBypass =
    maintenance?.allowFileOpener !== false && currentPath.startsWith('/file-opener');

  if (maintenance?.enabled && !allowFileOpenerBypass) {
    return (
      <div className="fixed inset-0 z-[9999] bg-[#0B1220] text-slate-100 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl bg-[#111A2E] border border-slate-800 p-7 text-center shadow-2xl">
          <div className="w-12 h-12 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center mx-auto mb-4">
            <Wrench className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-white mb-2">
            {maintenance.title || 'Scheduled Maintenance'}
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed mb-4">
            {maintenance.message ||
              'We are upgrading Next services right now. Please check back shortly.'}
          </p>
          {maintenance.eta ? (
            <p className="text-xs text-slate-400 mb-5">Estimated return: {maintenance.eta}</p>
          ) : null}
          {maintenance.allowFileOpener !== false ? (
            <a
              href="/file-opener"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm transition-colors"
            >
              <FolderOpen className="w-4 h-4" />
              Open Offline File Opener
            </a>
          ) : null}
        </div>
      </div>
    );
  }

  const ann = config?.announcement;
  const readOnlyActive = Boolean(config?.killSwitches?.readOnlyMode);
  if (
    (!ann?.enabled || !ann.message?.trim() || dismissedMsg === ann.message.trim()) &&
    !readOnlyActive
  ) {
    return null;
  }

  if (readOnlyActive && (!ann?.enabled || !ann.message?.trim() || dismissedMsg === ann.message.trim())) {
    return (
      <div
        className="fixed top-0 left-0 right-0 z-[1200] px-4 py-2 text-xs sm:text-sm font-medium flex items-center justify-center gap-2 bg-amber-500 text-slate-950 shadow-sm"
        role="status"
      >
        <AlertTriangle className="w-4 h-4 shrink-0" />
        <span>Next is temporarily in read-only mode. Browsing works normally while writes are paused.</span>
      </div>
    );
  }

  const severityStyles: Record<string, string> = {
    info: 'bg-sky-600 text-white',
    warning: 'bg-amber-500 text-slate-950',
    promo: 'bg-emerald-600 text-white',
    critical: 'bg-red-600 text-white',
  };
  const cls = severityStyles[String(ann.severity || 'info')] || severityStyles.info;
  const IconComp =
    ann.severity === 'warning' || ann.severity === 'critical'
      ? AlertTriangle
      : ann.severity === 'promo'
      ? Megaphone
      : Info;
  const safeCtaUrl = isSafeLink(ann.ctaUrl);

  return (
    <div
      className={`fixed top-0 left-0 right-0 z-[1200] px-4 py-2 text-xs sm:text-sm font-medium flex items-center justify-center gap-3 shadow-sm ${cls}`}
      role="status"
    >
      <IconComp className="w-4 h-4 shrink-0" />
      <span className="truncate max-w-[70vw]">{ann.message}</span>
      {safeCtaUrl && ann.ctaLabel ? (
        <a
          href={safeCtaUrl}
          target={safeCtaUrl.startsWith('http') ? '_blank' : undefined}
          rel={safeCtaUrl.startsWith('http') ? 'noopener noreferrer' : undefined}
          className="underline underline-offset-2 font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
        >
          {ann.ctaLabel}
          {safeCtaUrl.startsWith('http') ? <ExternalLink className="w-3 h-3" /> : null}
        </a>
      ) : null}
      {ann.dismissible !== false ? (
        <button
          type="button"
          onClick={() => setDismissedMsg(ann.message!.trim())}
          aria-label="Dismiss announcement"
          className="ml-1 p-1 rounded hover:bg-black/15 transition-colors shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      ) : null}
    </div>
  );
};

import { safeLocalGet, safeLocalRemove, safeLocalSet } from '@/lib/utils';

export const AUTO_LOGIN_REINSTALL_KEY = 'next_auto_login_reinstall';
const PWA_INSTALLED_KEY = 'next_pwa_installed';
const PWA_WAS_UNINSTALLED_KEY = 'next_pwa_was_uninstalled';
const PENDING_REINSTALL_LOGOUT_KEY = 'next_pending_reinstall_logout';

export const isStandaloneMode = (): boolean => {
  if (typeof window === 'undefined') return false;
  return (
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    Boolean((window.navigator as any).standalone) ||
    Boolean(document.referrer && document.referrer.includes('android-app://'))
  );
};

export const isAutoLoginOnReinstallEnabled = (): boolean => {
  if (typeof window === 'undefined') return false;
  return safeLocalGet(AUTO_LOGIN_REINSTALL_KEY) === 'true';
};

export const setAutoLoginOnReinstallEnabled = (enabled: boolean): void => {
  if (typeof window === 'undefined') return;
  safeLocalSet(AUTO_LOGIN_REINSTALL_KEY, String(Boolean(enabled)));
  if (enabled) {
    safeLocalRemove(PENDING_REINSTALL_LOGOUT_KEY);
  }
};

export const markPwaInstalled = (): void => {
  if (typeof window === 'undefined') return;
  safeLocalSet(PWA_INSTALLED_KEY, '1');
  safeLocalRemove(PWA_WAS_UNINSTALLED_KEY);
};

export const consumePendingReinstallLogout = (): boolean => {
  if (typeof window === 'undefined') return false;
  if (isAutoLoginOnReinstallEnabled()) {
    safeLocalRemove(PENDING_REINSTALL_LOGOUT_KEY);
    return false;
  }
  const pending = safeLocalGet(PENDING_REINSTALL_LOGOUT_KEY) === '1';
  if (pending) {
    safeLocalRemove(PENDING_REINSTALL_LOGOUT_KEY);
    safeLocalRemove('next_media_user');
    return true;
  }
  return false;
};

export const enforceFreshLoginAfterReinstall = async (): Promise<void> => {
  if (typeof window === 'undefined') return;
  if (isAutoLoginOnReinstallEnabled()) return;

  safeLocalRemove('next_media_user');
  safeLocalRemove(PENDING_REINSTALL_LOGOUT_KEY);

  try {
    const [{ auth }, { signOut }] = await Promise.all([
      import('@/lib/firebase'),
      import('firebase/auth'),
    ]);
    await signOut(auth);
  } catch (_) {}

  try {
    window.dispatchEvent(new CustomEvent('next_force_logout_reinstall'));
  } catch (_) {}
};

/**
 * Chrome/Android/Edge only fire `beforeinstallprompt` when the PWA is NOT currently installed.
 * If we previously recorded `next_pwa_installed === '1'`, the user uninstalled the PWA.
 */
export const handleBeforeInstallPromptForReinstallCheck = async (): Promise<void> => {
  if (typeof window === 'undefined' || isStandaloneMode()) return;
  try {
    const wasInstalled = safeLocalGet(PWA_INSTALLED_KEY) === '1';
    if (!wasInstalled) return;

    safeLocalSet(PWA_WAS_UNINSTALLED_KEY, '1');
    safeLocalSet(PWA_INSTALLED_KEY, '0');

    if (!isAutoLoginOnReinstallEnabled()) {
      safeLocalSet(PENDING_REINSTALL_LOGOUT_KEY, '1');
      await enforceFreshLoginAfterReinstall();
    }
  } catch (_) {}
};

/**
 * Fires when the PWA is installed (or reinstalled after uninstall).
 */
export const handleAppInstalledForReinstallCheck = async (): Promise<void> => {
  if (typeof window === 'undefined') return;
  try {
    const wasUninstalled = safeLocalGet(PWA_WAS_UNINSTALLED_KEY) === '1';
    const wasPreviouslyInstalled = safeLocalGet(PWA_INSTALLED_KEY) === '1';

    if ((wasUninstalled || wasPreviouslyInstalled) && !isAutoLoginOnReinstallEnabled()) {
      safeLocalSet(PENDING_REINSTALL_LOGOUT_KEY, '1');
      await enforceFreshLoginAfterReinstall();
    }

    safeLocalSet(PWA_INSTALLED_KEY, '1');
    safeLocalRemove(PWA_WAS_UNINSTALLED_KEY);
  } catch (_) {}
};

/**
 * Uses Chrome's getInstalledRelatedApps API (when supported) in browser tab mode
 * to detect if a previously installed PWA was uninstalled.
 */
export const checkRelatedAppsForUninstall = async (): Promise<void> => {
  if (typeof window === 'undefined' || isStandaloneMode()) return;
  try {
    const wasInstalled = safeLocalGet(PWA_INSTALLED_KEY) === '1';
    if (!wasInstalled) return;

    const nav = navigator as any;
    if (typeof nav.getInstalledRelatedApps !== 'function') return;

    const related = await nav.getInstalledRelatedApps();
    if (Array.isArray(related) && related.length === 0) {
      safeLocalSet(PWA_WAS_UNINSTALLED_KEY, '1');
      safeLocalSet(PWA_INSTALLED_KEY, '0');

      if (!isAutoLoginOnReinstallEnabled()) {
        safeLocalSet(PENDING_REINSTALL_LOGOUT_KEY, '1');
        await enforceFreshLoginAfterReinstall();
      }
    }
  } catch (_) {}
};

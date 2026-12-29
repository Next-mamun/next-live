const OFFICIAL_HOSTS = new Set([
  'next-nexto.vercel.app',
  'localhost',
  '127.0.0.1',
]);

const TRUSTED_FRAME_PARENTS = [
  'https://next-nexto.vercel.app',
  'https://nextoai.vercel.app',
  'https://next-ielts.vercel.app',
  'https://aistudio.google.com',
];

function isApprovedHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (OFFICIAL_HOSTS.has(host)) return true;
  if ((host.startsWith('ais-dev-') || host.startsWith('ais-pre-')) && host.endsWith('.run.app')) {
    return true;
  }

  const configured = String((import.meta as any).env?.VITE_ALLOWED_APP_HOSTS || '');
  if (configured) {
    const allowedExtras = configured
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);
    if (allowedExtras.includes(host)) return true;
  }

  return false;
}

function isApprovedAncestorOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    if (TRUSTED_FRAME_PARENTS.includes(parsed.origin.toLowerCase())) return true;
    if (isApprovedHost(parsed.hostname)) return true;
  } catch {
    return false;
  }
  return false;
}

function isTrustedParentOrigin(): boolean {
  if (typeof window === 'undefined') return true;
  if (window.self === window.top) return true;

  // Never block preview environments
  const host = window.location.hostname.toLowerCase();
  if (host !== 'next-nexto.vercel.app') return true;

  // Verify full Chromium ancestor chain when available (handles A -> B -> A Nexto iframe nesting)
  try {
    const ancestors = (window.location as any).ancestorOrigins;
    if (ancestors && typeof ancestors.length === 'number' && ancestors.length > 0) {
      let allApproved = true;
      for (let i = 0; i < ancestors.length; i++) {
        if (!isApprovedAncestorOrigin(String(ancestors[i] || ''))) {
          allApproved = false;
          break;
        }
      }
      if (allApproved) return true;
    }
  } catch {
    // Fallback to path and referrer checks below
  }

  // SSO and SSO-initiated login/register routes intentionally support Nexto AI iframe embedding
  const path = window.location.pathname.toLowerCase();
  const search = window.location.search.toLowerCase();
  if (
    path.startsWith('/sso') ||
    path.startsWith('/authorize') ||
    path.startsWith('/oauth') ||
    path.startsWith('/auth') ||
    ((path === '/login' || path === '/register') &&
      (search.includes('sso_reauth=1') || search.includes('returnurl=%2fsso') || search.includes('returnurl=%2fauthorize')))
  ) {
    return true;
  }

  try {
    const ref = document.referrer;
    if (ref && isApprovedAncestorOrigin(ref)) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

function renderBlockedNotice(title: string, message: string) {
  if (typeof document === 'undefined') return;
  const root = document.getElementById('root');
  if (!root) return;

  root.replaceChildren();
  const wrapper = document.createElement('div');
  wrapper.className = 'min-h-screen flex items-center justify-center bg-slate-950 text-white p-6 text-center font-sans';

  const card = document.createElement('div');
  card.className = 'max-w-md w-full bg-slate-900 border border-red-500/40 rounded-2xl p-6 shadow-2xl space-y-4';

  const heading = document.createElement('h1');
  heading.className = 'text-xl font-bold text-red-400';
  heading.textContent = title;

  const desc = document.createElement('p');
  desc.className = 'text-sm text-slate-300 leading-relaxed';
  desc.textContent = message;

  const link = document.createElement('a');
  link.href = 'https://next-nexto.vercel.app';
  link.className = 'inline-block px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold';
  link.textContent = 'Open Official Next App';

  card.appendChild(heading);
  card.appendChild(desc);
  card.appendChild(link);
  wrapper.appendChild(card);
  root.appendChild(wrapper);
}

/**
 * Verifies runtime domain integrity, native bridge tamper signals, and unsafe third-party framing.
 * Returns false when execution should halt cleanly to protect user sessions from clone/mod builds.
 */
export function enforceAppIntegrity(): boolean {
  if (typeof window === 'undefined') return true;

  const hostname = window.location.hostname || '';
  if (window.location.protocol === 'file:' || !isApprovedHost(hostname)) {
    try {
      Object.defineProperty(window, '__NEXT_INTEGRITY_BLOCKED', {
        value: true,
        writable: false,
        configurable: false,
      });
    } catch {
      // Ignore defineProperty failures
    }
    renderBlockedNotice(
      'Unofficial App Domain Blocked',
      'For your account safety, Next only runs on its verified official domain. Please continue on https://next-nexto.vercel.app.'
    );
    return false;
  }

  // Verify native Android APK integrity bridge if exposed by the APK wrapper
  try {
    const androidBridge = (window as any).AndroidApp;
    if (androidBridge && typeof androidBridge.isIntegrityVerified === 'function') {
      const ok = Boolean(androidBridge.isIntegrityVerified());
      if (!ok) {
        renderBlockedNotice(
          'Modified App Detected',
          'This Android build failed signature integrity verification. Please install the official Next app.'
        );
        return false;
      }
    }
    if (androidBridge && typeof androidBridge.getSecurityReport === 'function') {
      const rawReport = androidBridge.getSecurityReport();
      if (rawReport) {
        const parsed = JSON.parse(rawReport);
        if (parsed?.enforced === true && parsed?.tampered === true) {
          renderBlockedNotice(
            'Security Verification Failed',
            'This device or modified APK failed runtime integrity protection. Please use the official Next app.'
          );
          return false;
        }
      }
    }
  } catch {
    // Do not break web sessions if bridge throws
  }

  if (!isTrustedParentOrigin()) {
    try {
      if (window.top) {
        window.top.location.href = window.location.href;
      }
    } catch {
      renderBlockedNotice(
        'Embedded Frame Blocked',
        'Embedding Next inside an unverified third-party frame is blocked for your security.'
      );
      return false;
    }
  }

  Object.freeze(OFFICIAL_HOSTS);
  Object.freeze(TRUSTED_FRAME_PARENTS);
  return true;
}

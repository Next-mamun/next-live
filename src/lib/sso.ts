export const DEFAULT_NEXTO_ALLOWED_ORIGINS = ['https://nexto-done.vercel.app'];

function getClientAllowedNextoOrigins(): Set<string> {
  const allowed = new Set<string>(DEFAULT_NEXTO_ALLOWED_ORIGINS);
  const rawExtra = String((import.meta as any).env?.VITE_NEXTO_ALLOWED_ORIGINS || '').trim();
  if (rawExtra) {
    for (const item of rawExtra.split(',')) {
      const candidate = item.trim();
      if (!candidate) continue;
      try {
        const parsed = new URL(candidate);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          allowed.add(parsed.origin.toLowerCase());
        }
      } catch {
        // Ignore invalid configured entries
      }
    }
  }
  return allowed;
}

export function validateNextoRedirectUriClient(
  rawRedirectUri?: string | null
): { valid: true; url: URL } | { valid: false; error: string } {
  if (!rawRedirectUri || typeof rawRedirectUri !== 'string' || !rawRedirectUri.trim()) {
    return {
      valid: false,
      error: 'Missing redirect_uri parameter from Nexto AI.',
    };
  }

  const trimmed = rawRedirectUri.trim();
  if (trimmed.length > 1024 || /[\r\n\0\\]/.test(trimmed)) {
    return { valid: false, error: 'Invalid redirect_uri format.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Invalid redirect_uri URL.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Credentials are not allowed in redirect_uri.' };
  }

  const isLocalHost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');

  if (parsed.protocol !== 'https:' && !(isLocalHost && parsed.protocol === 'http:')) {
    return { valid: false, error: 'redirect_uri must use HTTPS.' };
  }

  const allowedOrigins = getClientAllowedNextoOrigins();
  if (!allowedOrigins.has(parsed.origin.toLowerCase()) && !isLocalHost) {
    return {
      valid: false,
      error: `Unauthorized domain (${parsed.origin}). Only approved Nexto AI domains are allowed.`,
    };
  }

  return { valid: true, url: parsed };
}

export function deriveClientUsername(
  profileUsername?: string | null,
  displayName?: string | null,
  email?: string | null,
  uid?: string | null
): string {
  const cleanSlug = (val?: string | null) =>
    String(val || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_')
      .replace(/[^a-z0-9_.]/g, '')
      .replace(/^[._]+|[._]+$/g, '')
      .slice(0, 40);

  const fromProfile = cleanSlug(profileUsername);
  if (fromProfile.length >= 2) return fromProfile;

  const fromName = cleanSlug(displayName);
  if (fromName.length >= 2) return fromName;

  if (email && email.includes('@')) {
    const fromEmail = cleanSlug(email.split('@')[0]);
    if (fromEmail.length >= 2) return fromEmail;
  }

  const cleanUid = String(uid || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 8);
  return `user_${cleanUid || 'next'}`;
}

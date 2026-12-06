export interface SanitizeUrlOptions {
  allowBlob?: boolean;
  allowDataImage?: boolean;
  fallback?: string;
}

/**
 * Validates and sanitizes user-provided or dynamic URLs before rendering them
 * in clickable <a href> attributes or media download anchors.
 * Blocks javascript:, vbscript:, arbitrary data:, and malformed scheme URLs.
 */
export function sanitizeExternalUrl(rawUrl: unknown, options: SanitizeUrlOptions = {}): string {
  const fallback = options.fallback ?? '#';
  if (typeof rawUrl !== 'string') return fallback;

  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 8192) return fallback;

  // Reject control characters and embedded newlines/null bytes
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return fallback;

  // Safe relative app path
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.includes('\\')) {
    return trimmed;
  }

  // Optional blob URLs (e.g. local Camera Studio recordings)
  if (options.allowBlob && trimmed.startsWith('blob:')) {
    return trimmed;
  }

  // Optional base64 image data URLs ONLY (never SVG/HTML)
  if (
    options.allowDataImage &&
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)
  ) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
  } catch {
    return fallback;
  }

  return fallback;
}

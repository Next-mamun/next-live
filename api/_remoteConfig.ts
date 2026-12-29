import fs from 'fs';
import path from 'path';

const CACHE_TTL_MS = 15_000;

let cachedDoc: { data: Record<string, any> | null; fetchedAt: number } = {
  data: null,
  fetchedAt: 0,
};

function getFirebaseTarget(): { projectId: string; databaseId: string } {
  const envProject =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    '';
  const envDb =
    process.env.FIREBASE_DATABASE_ID ||
    process.env.VITE_FIREBASE_DATABASE_ID ||
    '';

  let fileProject = '';
  let fileDb = '';
  try {
    const cfgPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (typeof parsed?.projectId === 'string') fileProject = parsed.projectId.trim();
      if (typeof parsed?.firestoreDatabaseId === 'string') fileDb = parsed.firestoreDatabaseId.trim();
    }
  } catch {
    // Ignore missing config file
  }

  return {
    projectId: envProject.trim() || fileProject || 'next-489515',
    databaseId: envDb.trim() || fileDb || '(default)',
  };
}

function decodeFirestoreValue(value: any): any {
  if (!value || typeof value !== 'object') return undefined;
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return Boolean(value.booleanValue);
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('stringValue' in value) return String(value.stringValue);
  if ('timestampValue' in value) return String(value.timestampValue);
  if ('arrayValue' in value) {
    const vals = Array.isArray(value.arrayValue?.values) ? value.arrayValue.values : [];
    return vals.map(decodeFirestoreValue).filter((v: any) => v !== undefined);
  }
  if ('mapValue' in value) {
    const fields = value.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      const decoded = decodeFirestoreValue(v);
      if (decoded !== undefined) out[k] = decoded;
    }
    return out;
  }
  return undefined;
}

export async function fetchLiveFirestoreAppConfig(
  options?: { bypassCache?: boolean }
): Promise<Record<string, any> | null> {
  const now = Date.now();
  if (!options?.bypassCache && now - cachedDoc.fetchedAt < CACHE_TTL_MS) {
    return cachedDoc.data;
  }

  const { projectId, databaseId } = getFirebaseTarget();
  const safeDb = encodeURIComponent(databaseId || '(default)');
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${safeDb}/documents/app_config/live`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);

  try {
    const resp = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (resp.status === 404) {
      cachedDoc = { data: null, fetchedAt: now };
      return null;
    }

    if (!resp.ok) {
      return cachedDoc.data;
    }

    const json = await resp.json();
    const fields = json?.fields;
    if (!fields || typeof fields !== 'object') {
      cachedDoc = { data: null, fetchedAt: now };
      return null;
    }

    const decoded: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      const val = decodeFirestoreValue(v);
      if (val !== undefined) decoded[k] = val;
    }

    cachedDoc = { data: decoded, fetchedAt: now };
    return decoded;
  } catch {
    return cachedDoc.data;
  } finally {
    clearTimeout(timeout);
  }
}

export function isPlainObject(v: unknown): v is Record<string, any> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

export function deepMergeConfig<T extends Record<string, any>>(
  base: T,
  override: Record<string, any> | null | undefined
): T {
  if (!override || !isPlainObject(override)) return base;
  const result: Record<string, any> = { ...base };
  for (const [key, val] of Object.entries(override)) {
    if (val === undefined || val === null) continue;
    if (Array.isArray(val)) {
      result[key] = val;
    } else if (isPlainObject(val) && isPlainObject(base[key])) {
      result[key] = deepMergeConfig(base[key], val);
    } else {
      result[key] = val;
    }
  }
  return result as T;
}

export function sanitizeHttpsUrl(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return fallback;
    return parsed.toString();
  } catch {
    return fallback;
  }
}

export function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(trimmed)) return trimmed;
  return fallback;
}

export function sanitizeRouteList(raw: unknown, fallback: string[]): string[] {
  if (!Array.isArray(raw)) return fallback;
  const out = Array.from(
    new Set(
      raw
        .filter((item): item is string => typeof item === 'string')
        .map((r) => r.trim().toLowerCase())
        .filter((r) => r.startsWith('/') && r.length <= 120)
    )
  ).slice(0, 60);
  return out;
}

export function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(Math.round(n), min), max);
}

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Redis } from '@upstash/redis';
import {
  applySecurityHeaders,
  checkRateLimit,
  getAllowedCorsOrigin,
  getClientIp,
  getExpectedFirebaseProjectId,
  verifyFirebaseCaller,
} from '../_security.js';

function getFirebaseDatabaseId(): string {
  const envDb =
    process.env.FIREBASE_FIRESTORE_DATABASE_ID ||
    process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID;
  if (typeof envDb === 'string' && envDb.trim()) {
    return envDb.trim();
  }
  try {
    const cfgPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (cfg.firestoreDatabaseId && typeof cfg.firestoreDatabaseId === 'string') {
        return cfg.firestoreDatabaseId.trim();
      }
    }
  } catch {}
  return '(default)';
}

function getSupabaseUrl(): string {
  const raw = (
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    'https://zdrubxtuxotqyasmsuqz.supabase.co'
  ).trim();
  return raw.replace(/\/+$/, '');
}

function getSupabaseKey(): string {
  return (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();
}

function extractCallerBearerToken(req: any): string {
  const rawCustom = req?.headers?.['x-firebase-token'];
  if (typeof rawCustom === 'string' && rawCustom.trim()) {
    return rawCustom.trim();
  }
  const authHeader = req?.headers?.authorization || req?.headers?.Authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

function isValidHttpsMediaUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export default async function handler(req: any, res: any) {
  applySecurityHeaders(res, req);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  const allowedOrigin = getAllowedCorsOrigin(req);
  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
  }

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'content-type,authorization,x-firebase-token,x-auth-token'
    );
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const caller = await verifyFirebaseCaller(req, 'x-firebase-token');
  const callerToken = extractCallerBearerToken(req);
  if (!caller || !callerToken) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const ip = getClientIp(req);
  if (!checkRateLimit(`bg-publish:${caller.uid}:${ip}`, 25, 60_000)) {
    return res.status(429).json({ error: 'Too many background publish requests' });
  }

  const body = req.body || {};
  const rawJobId = typeof body.jobId === 'string' ? body.jobId.trim() : '';
  const sanitizedJobId = rawJobId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 96);
  const docId = sanitizedJobId.length >= 6 ? `bg_${sanitizedJobId}` : `bg_${crypto.randomUUID().replace(/-/g, '')}`;

  const kind = body.type === 'reel' ? 'reel' : 'post';
  const mediaUrl = typeof body.mediaUrl === 'string' ? body.mediaUrl.trim() : '';
  if (!isValidHttpsMediaUrl(mediaUrl)) {
    return res.status(400).json({ error: 'Valid https mediaUrl is required' });
  }

  const rawMediaType = typeof body.mediaType === 'string' ? body.mediaType.trim().toLowerCase() : 'video';
  const mediaType = ['video', 'image', 'audio', 'document'].includes(rawMediaType) ? rawMediaType : 'video';
  const content = typeof body.content === 'string' ? body.content.trim().slice(0, 5000) : '';
  const category =
    typeof body.category === 'string' && body.category.trim()
      ? body.category.trim().slice(0, 64)
      : undefined;
  const thumbnailUrl = isValidHttpsMediaUrl(body.thumbnailUrl) ? body.thumbnailUrl.trim() : undefined;
  const nowIso = new Date().toISOString();

  let firestoreOk = false;
  let supabaseOk = false;

  // 1. Write idempotently to Firestore using caller's verified Firebase ID token (honors firestore.rules)
  try {
    const projectId = getExpectedFirebaseProjectId();
    const databaseId = getFirebaseDatabaseId();
    const encodedDb = encodeURIComponent(databaseId);
    const encodedDoc = encodeURIComponent(docId);

    const fields: Record<string, any> = {
      user_id: { stringValue: caller.uid },
      content: { stringValue: content },
      media_url: { stringValue: mediaUrl },
      media_type: { stringValue: kind === 'reel' ? 'video' : mediaType },
      views: { integerValue: '0' },
      created_at: { timestampValue: nowIso },
      upload_mode: { stringValue: 'android_background' },
    };
    if (category) {
      fields.category = { stringValue: category };
    }
    if (kind === 'reel') {
      fields.source_type = { stringValue: 'local' };
    }
    if (thumbnailUrl) {
      fields.thumbnail_url = { stringValue: thumbnailUrl };
    }

    const fsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodedDb}/documents/posts/${encodedDoc}`;

    const fsResp = await fetch(fsUrl, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${callerToken}`,
      },
      body: JSON.stringify({ fields }),
    });

    if (fsResp.ok) {
      firestoreOk = true;
    } else {
      const errTxt = await fsResp.text().catch(() => '');
      console.warn('[publish-background] Firestore REST write status:', fsResp.status, errTxt.slice(0, 200));
    }
  } catch (err: any) {
    console.warn('[publish-background] Firestore REST error:', err?.message || err);
  }

  // 2. Write idempotently to Supabase backup table `posts`
  const supaKey = getSupabaseKey();
  if (supaKey) {
    try {
      const supaUrl = getSupabaseUrl();
      const supaPayload: Record<string, any> = {
        id: docId,
        user_id: caller.uid,
        content,
        media_url: mediaUrl,
        media_type: kind === 'reel' ? 'video' : mediaType,
        created_at: nowIso,
      };
      if (category) {
        supaPayload.category = category;
      }

      const doUpsert = async (payload: Record<string, any>) =>
        fetch(`${supaUrl}/rest/v1/posts?on_conflict=id`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: supaKey,
            Authorization: `Bearer ${supaKey}`,
            Prefer: 'resolution=merge-duplicates,return=minimal',
          },
          body: JSON.stringify(payload),
        });

      let supaResp = await doUpsert(supaPayload);
      if (!supaResp.ok && category) {
        delete supaPayload.category;
        supaResp = await doUpsert(supaPayload);
      }
      supabaseOk = supaResp.ok;
    } catch (err: any) {
      console.warn('[publish-background] Supabase write warning:', err?.message || err);
    }
  }

  // 3. Invalidate Upstash Redis feed caches so new video shows up immediately
  try {
    const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
    const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
    if (redisUrl && redisToken) {
      const redis = new Redis({ url: redisUrl, token: redisToken });
      const matched = await redis.keys('posts_cache_*');
      if (matched.length > 0) {
        await redis.del(...matched);
      }
    }
  } catch {}

  if (!firestoreOk && !supabaseOk) {
    return res.status(502).json({ error: 'Failed to publish background post to database' });
  }

  return res.status(200).json({
    ok: true,
    id: docId,
    type: kind,
    mediaUrl,
    firestoreOk,
    supabaseOk,
    createdAt: nowIso,
  });
}

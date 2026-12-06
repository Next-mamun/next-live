import { Redis } from '@upstash/redis';
import {
  applySecurityHeaders,
  checkRateLimit,
  ensureFirebaseAdmin,
  getAllowedCorsOrigin,
  getClientIp,
  verifyFirebaseCaller,
} from './_security.js';

ensureFirebaseAdmin();

const ALLOWED_PUBLIC_CACHE_PREFIXES = ['posts_cache_', 'reels_cache_', 'feed_cache_'];
const ALLOWED_AUTH_CACHE_PREFIXES = [
  'posts_cache_',
  'reels_cache_',
  'feed_cache_',
  'messages_cache_',
  'friends_cache_',
  'user_cache_',
];

function getServerRedis(): Redis | null {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!redisUrl || !redisToken) {
    return null;
  }
  return new Redis({ url: redisUrl, token: redisToken });
}

function isSafeCacheKey(key: unknown, prefixes: string[]): key is string {
  if (typeof key !== 'string' || key.length === 0 || key.length > 160) return false;
  if (!/^[a-zA-Z0-9_\-:]+$/.test(key)) return false;
  return prefixes.some((p) => key.startsWith(p));
}

function isCallerAllowedCacheKey(key: string, callerUid: string): boolean {
  if (ALLOWED_PUBLIC_CACHE_PREFIXES.some((p) => key.startsWith(p))) {
    return true;
  }
  if (key.startsWith('messages_cache_')) {
    const suffix = key.slice('messages_cache_'.length);
    return (
      suffix.startsWith('group_') ||
      suffix === callerUid ||
      suffix.startsWith(`${callerUid}_`) ||
      suffix.endsWith(`_${callerUid}`)
    );
  }
  if (key.startsWith('friends_cache_')) {
    const suffix = key.slice('friends_cache_'.length);
    return suffix === callerUid || suffix.startsWith(`${callerUid}_`);
  }
  if (key.startsWith('user_cache_')) {
    const suffix = key.slice('user_cache_'.length);
    return suffix === callerUid || suffix.startsWith(`${callerUid}_`);
  }
  return false;
}

export default async function handler(req: any, res: any) {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  const allowedOrigin = getAllowedCorsOrigin(req);
  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
  }
  if (req.headers?.origin && !allowedOrigin) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const ip = getClientIp(req);
  if (!checkRateLimit(`cache:${ip}`, 120, 60_000)) {
    return res.status(429).json({ error: 'Too many cache requests' });
  }

  let body: any = {};
  if (typeof req.body === 'string') {
    try {
      body = JSON.parse(req.body || '{}');
    } catch {
      return res.status(400).json({ error: 'Invalid JSON body' });
    }
  } else if (req.body && typeof req.body === 'object') {
    body = req.body;
  }
  const { action, key, keys, value, ttl } = body;
  const redis = getServerRedis();
  if (!redis) {
    return res.status(200).json({ result: null, success: false });
  }

  try {
    if (action === 'get') {
      if (isSafeCacheKey(key, ALLOWED_PUBLIC_CACHE_PREFIXES)) {
        const result = await redis.get(key);
        return res.status(200).json({ result });
      }
      const caller = await verifyFirebaseCaller(req, 'x-firebase-token');
      if (!caller || !isSafeCacheKey(key, ALLOWED_AUTH_CACHE_PREFIXES) || !isCallerAllowedCacheKey(key, caller.uid)) {
        return res.status(403).json({ error: 'Access denied for cache key' });
      }
      const result = await redis.get(key);
      return res.status(200).json({ result });
    }

    const caller = await verifyFirebaseCaller(req, 'x-firebase-token');
    if (!caller) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    if (action === 'set' || action === 'setex') {
      if (!isSafeCacheKey(key, ALLOWED_AUTH_CACHE_PREFIXES) || !isCallerAllowedCacheKey(key, caller.uid)) {
        return res.status(403).json({ error: 'Invalid or unauthorized cache key' });
      }
      const serializedSize = JSON.stringify(value ?? null).length;
      if (serializedSize > 512 * 1024) {
        return res.status(413).json({ error: 'Cache payload too large' });
      }
      const boundedTtl = Math.min(Math.max(Number(ttl) || 60, 5), 3600);
      await redis.setex(key, boundedTtl, value);
      return res.status(200).json({ success: true });
    }

    if (action === 'del') {
      const rawList = Array.isArray(keys) ? keys.slice(0, 20) : typeof key === 'string' ? [key] : [];
      const targetKeys = rawList.filter(
        (k) => isSafeCacheKey(k, ALLOWED_AUTH_CACHE_PREFIXES) && isCallerAllowedCacheKey(k, caller.uid)
      );
      if (rawList.length > 0 && targetKeys.length === 0) {
        return res.status(403).json({ error: 'Unauthorized cache key deletion' });
      }
      if (targetKeys.length > 0) {
        await redis.del(...targetKeys);
      }
      return res.status(200).json({ success: true });
    }

    if (action === 'invalidate-posts') {
      if (!checkRateLimit(`cache-inval:${caller.uid}`, 6, 60_000)) {
        return res.status(429).json({ error: 'Too many invalidation requests' });
      }
      const matched = await redis.keys('posts_cache_*');
      if (matched.length > 0) {
        await redis.del(...matched);
      }
      return res.status(200).json({ success: true, cleared: matched.length });
    }

    return res.status(400).json({ error: 'Invalid cache action' });
  } catch (err: any) {
    console.warn('Cache proxy error:', err?.message || err);
    return res.status(200).json({ result: null, success: false });
  }
}

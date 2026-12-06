import { getMessaging } from 'firebase-admin/messaging';
import {
  applySecurityHeaders,
  checkRateLimit,
  ensureFirebaseAdmin,
  getAllowedCorsOrigin,
  getClientIp,
  sanitizeInternalAppUrl,
  verifyFirebaseCaller,
} from './_security.js';

export default async function handler(req: any, res: any) {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  const allowedOrigin = getAllowedCorsOrigin(req);
  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
  }

  if (req.method === 'OPTIONS') {
    if (!allowedOrigin && req.headers?.origin) {
      return res.status(403).json({ error: 'Origin not allowed' });
    }
    res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type,x-firebase-token');
    return res.status(204).end();
  }

  if (req.headers?.origin && !allowedOrigin) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const app = ensureFirebaseAdmin();
    if (!app) {
      return res.status(503).json({ success: false, error: 'Push service unavailable' });
    }

    const caller = await verifyFirebaseCaller(req, 'x-firebase-token');
    if (!caller) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const ip = getClientIp(req);
    if (!checkRateLimit(`notif:${caller.uid}:${ip}`, 40, 60_000)) {
      return res.status(429).json({ error: 'Too many notification requests' });
    }

    let parsedBody: any = req.body;
    if (typeof parsedBody === 'string') {
      try {
        parsedBody = JSON.parse(parsedBody);
      } catch {
        return res.status(400).json({ error: 'Invalid JSON body' });
      }
    }

    const { token, title, body, data } = parsedBody || {};

    if (!token || typeof token !== 'string' || token.length < 20 || token.length > 4096 || /[\s\r\n\0]/.test(token)) {
      return res.status(400).json({ error: 'Valid FCM token is required' });
    }

    const stringData: Record<string, string> = {};
    if (data && typeof data === 'object') {
      for (const [key, val] of Object.entries(data)) {
        if (val !== undefined && val !== null) {
          const strVal = typeof val === 'string' ? val : String(val);
          if (key === 'sender_avatar' && (strVal.startsWith('data:') || strVal.length > 512)) {
            continue;
          }
          stringData[key] = strVal.slice(0, 1000);
        }
      }
    }

    if (stringData.sender_id && stringData.sender_id !== caller.uid) {
      return res.status(403).json({ error: 'Sender identity mismatch' });
    }
    if (!stringData.sender_id) {
      stringData.sender_id = caller.uid;
    }

    const notifTitle = String(title || stringData.title || 'New Notification').slice(0, 120);
    const notifBody = String(body || stringData.body || '').slice(0, 300);
    const fallbackRoute = stringData.sender_id ? `/messages?user=${encodeURIComponent(stringData.sender_id)}` : '/messages';
    const safeRelativeUrl = sanitizeInternalAppUrl(stringData.url, fallbackRoute);

    stringData.url = safeRelativeUrl;
    stringData.title = notifTitle;
    stringData.body = notifBody;

    const safeOrigin =
      allowedOrigin && allowedOrigin.startsWith('https://')
        ? allowedOrigin
        : 'https://next-nexto.vercel.app';
    const absoluteHttpsLink = `${safeOrigin}${safeRelativeUrl}`;

    const safeIcon =
      stringData.sender_avatar && stringData.sender_avatar.startsWith('https://')
        ? stringData.sender_avatar
        : '/favicon.ico';

    const response = await getMessaging(app).send({
      token,
      notification: {
        title: notifTitle,
        body: notifBody,
      },
      data: stringData,
      android: {
        priority: 'high',
        notification: {
          title: notifTitle,
          body: notifBody,
          sound: 'default',
          priority: 'max',
          channelId: 'high_importance_channel',
          defaultSound: true,
          defaultVibrateTimings: true,
          clickAction: 'FLUTTER_NOTIFICATION_CLICK',
        },
      },
      webpush: {
        headers: {
          Urgency: 'high',
        },
        notification: {
          title: notifTitle,
          body: notifBody,
          requireInteraction: true,
          icon: safeIcon,
          badge: '/favicon.ico',
          tag: stringData.chat_id || stringData.sender_id || 'next_notification',
          renotify: true,
          data: stringData,
        },
        fcmOptions: {
          link: absoluteHttpsLink,
        },
      },
    });
    return res.status(200).json({ success: true, messageId: response });
  } catch (error: any) {
    const isNotRegistered =
      error?.errorInfo?.code === 'messaging/registration-token-not-registered' ||
      error?.code === 'messaging/registration-token-not-registered' ||
      error?.code === 'messaging/invalid-registration-token' ||
      (typeof error?.message === 'string' &&
        (error.message.includes('NotRegistered') ||
          error.message.includes('registration-token-not-registered') ||
          error.message.includes('invalid-registration-token')));

    if (isNotRegistered) {
      return res.status(200).json({ success: false, notRegistered: true, message: 'FCM token not registered or expired' });
    }
    console.error('Error sending message:', error?.message || error);
    return res.status(200).json({ success: false, error: 'Failed to send notification' });
  }
}

import { getMessaging } from 'firebase-admin/messaging';
import { getFirestore } from 'firebase-admin/firestore';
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

    const { token: rawToken, receiverId, title, body, data } = parsedBody || {};
    let token = typeof rawToken === 'string' ? rawToken.trim() : '';

    if (!token && typeof receiverId === 'string' && receiverId.trim()) {
      try {
        const cleanReceiver = receiverId.trim();
        const profSnap = await getFirestore(app).collection('profiles').doc(cleanReceiver).get();
        const fbTok = profSnap.exists ? profSnap.data()?.fcm_token : '';
        if (typeof fbTok === 'string' && fbTok.trim().length >= 20) {
          token = fbTok.trim();
        }
      } catch {}
    }

    if (!token || token.length < 20 || token.length > 4096 || /[\s\r\n\0]/.test(token)) {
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

    // If caller avatar was base64-cached on client or omitted, fetch real HTTPS avatar URL on server
    if (!stringData.sender_avatar || !stringData.sender_avatar.startsWith('https://')) {
      try {
        const senderSnap = await getFirestore(app).collection('profiles').doc(caller.uid).get();
        const senderDocAvatar = senderSnap.exists ? senderSnap.data()?.avatar_url || senderSnap.data()?.avatar : '';
        if (typeof senderDocAvatar === 'string' && senderDocAvatar.startsWith('https://')) {
          stringData.sender_avatar = senderDocAvatar.slice(0, 512);
        } else if (typeof (caller as any)?.picture === 'string' && (caller as any).picture.startsWith('https://')) {
          stringData.sender_avatar = String((caller as any).picture).slice(0, 512);
        }
      } catch {}
    }

    const notifTitle = String(title || stringData.title || 'New Notification').slice(0, 120);
    const notifBody = String(body || stringData.body || '').slice(0, 300);
    const isIncomingCall = stringData.type === 'incoming_call';
    const isCancelCall = stringData.type === 'cancel_call';
    const isLiveProposal = stringData.type === 'live_proposal';
    const callMode = stringData.call_type === 'VIDEO' ? 'VIDEO' : 'AUDIO';
    const fallbackRoute = isIncomingCall && stringData.room_code
      ? `/meet?code=${encodeURIComponent(stringData.room_code)}&autoAccept=1&call=${callMode}`
      : stringData.group_id
      ? `/messages?user=${encodeURIComponent(stringData.group_id)}`
      : stringData.sender_id
      ? `/messages?user=${encodeURIComponent(stringData.sender_id)}`
      : '/messages';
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

    // Keep Android payload in `data` with `priority: 'high'` + `directBootOk: true` (omitting `notification` at top-level)
    // so MyFirebaseMessagingService.onMessageReceived ALWAYS wakes up even when phone screen is off or app is killed,
    // while webpush/apns still render native notifications for browsers & iOS.
    const response = await getMessaging(app).send({
      token,
      data: stringData,
      android: {
        priority: 'high',
        ttl: isIncomingCall || isCancelCall || isLiveProposal ? 60_000 : 2_419_200_000,
        directBootOk: true,
        collapseKey: isIncomingCall || isCancelCall
          ? `call_${stringData.room_code || stringData.sender_id}`
          : undefined,
      },
      apns: {
        headers: {
          'apns-priority': '10',
        },
        payload: {
          aps: {
            alert: {
              title: notifTitle,
              body: notifBody,
            },
            sound: 'default',
            badge: 1,
          },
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

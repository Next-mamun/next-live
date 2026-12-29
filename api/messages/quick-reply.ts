import crypto from 'crypto';
import admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  applySecurityHeaders,
  checkRateLimit,
  ensureFirebaseAdmin,
  getAllowedCorsOrigin,
  getClientIp,
  verifyFirebaseCaller,
} from '../_security.js';

function getSupabaseUrl(): string {
  const raw = (
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    'https://zdrubxtuxotqyasmsuqz.supabase.co'
  ).trim();
  return raw.replace(/\/+$/, '');
}

function getSupabaseAnonKey(): string {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();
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
    res.setHeader('Access-Control-Allow-Headers', 'content-type,authorization,x-firebase-token,x-auth-token');
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const ip = getClientIp(req);
  if (!checkRateLimit(`quick-reply:${caller.uid}:${ip}`, 40, 60_000)) {
    return res.status(429).json({ error: 'Too many quick replies sent' });
  }

  const body = req.body || {};
  const targetChatId = typeof body.targetChatId === 'string' ? body.targetChatId.trim() : '';
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 2000) : '';
  const senderName = typeof body.senderName === 'string' ? body.senderName.trim().slice(0, 64) : (caller.name || 'Next User');
  const senderUsername = typeof body.senderUsername === 'string' ? body.senderUsername.trim().slice(0, 48) : '';
  const senderAvatar = typeof body.senderAvatar === 'string' && body.senderAvatar.startsWith('https://') ? body.senderAvatar.slice(0, 512) : '';

  if (!targetChatId || !text) {
    return res.status(400).json({ error: 'targetChatId and text are required' });
  }

  const isGroup = targetChatId.startsWith('group_');
  const msgId = typeof body.msgId === 'string' && body.msgId.trim() ? body.msgId.trim().slice(0, 64) : crypto.randomUUID();
  const chatId = isGroup ? targetChatId : [caller.uid, targetChatId].sort().join('_');
  const createdAt = new Date().toISOString();

  const supaUrl = getSupabaseUrl();
  const supaKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || getSupabaseAnonKey()).trim();

  try {
    if (supaKey) {
      const wrappedContent = JSON.stringify({ __type: 'JSON_PAYLOAD', text });
      const msgResp = await fetch(`${supaUrl}/rest/v1/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supaKey,
          Authorization: `Bearer ${supaKey}`,
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({
          id: msgId,
          sender_id: caller.uid,
          receiver_id: targetChatId,
          text,
          content: wrappedContent,
          chat_id: chatId,
          is_read: false,
          deleted_for: [],
          deleted_for_everyone: false,
          created_at: createdAt,
        }),
      });

      if (!msgResp.ok) {
        return res.status(msgResp.status >= 400 && msgResp.status < 500 ? msgResp.status : 502).json({
          error: `Message storage failed (${msgResp.status})`,
        });
      }
    }

    // Best-effort push notification for 1-to-1 chats
    if (!isGroup) {
      try {
        ensureFirebaseAdmin();
        const db = getFirestore(admin.app());
        const snap = await db.collection('profiles').doc(targetChatId).get();
        const fcmTok = snap.exists ? snap.data()?.fcm_token : '';
        if (typeof fcmTok === 'string' && fcmTok.trim().length >= 20) {
          const senderTag = senderUsername ? ` (@${senderUsername})` : '';
          await admin.messaging().send({
            token: fcmTok.trim(),
            data: {
              type: 'message',
              notif_id: msgId,
              sender_id: caller.uid,
              sender_name: senderName,
              sender_username: senderUsername,
              sender_avatar: senderAvatar,
              chat_id: targetChatId,
              title: `${senderName}${senderTag}`.slice(0, 120),
              body: text.slice(0, 300),
              url: `/messages?user=${encodeURIComponent(caller.uid)}`,
            },
            android: {
              priority: 'high',
              directBootOk: true,
            },
          });
        }
      } catch {}
    }

    return res.status(200).json({ ok: true, id: msgId, createdAt });
  } catch (err: any) {
    console.error('[quick-reply] error:', err?.message || err);
    return res.status(500).json({ error: 'Unable to deliver quick reply' });
  }
}

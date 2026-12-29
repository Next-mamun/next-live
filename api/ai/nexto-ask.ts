import { GoogleGenAI } from '@google/genai';
import {
  applySecurityHeaders,
  checkRateLimit,
  getAllowedCorsOrigin,
  getClientIp,
  verifyFirebaseCaller,
} from '../_security.js';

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
    res.setHeader('Access-Control-Allow-Headers', 'content-type,authorization,x-firebase-token');
    return res.status(204).end();
  }

  if (req.headers?.origin && !allowedOrigin) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const caller = await verifyFirebaseCaller(req, 'x-firebase-token').catch(() => null);
    const ip = getClientIp(req);
    const rateKey = caller ? `nexto-ask:${caller.uid}` : `nexto-ask:ip:${ip}`;
    if (!checkRateLimit(rateKey, caller ? 30 : 12, 60_000)) {
      return res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
    }

    let body: any = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        return res.status(400).json({ error: 'Invalid JSON body' });
      }
    }

    const rawQuestion = typeof body?.question === 'string' ? body.question.trim() : '';
    const langHint = typeof body?.lang === 'string' ? body.lang.trim().slice(0, 20) : '';
    if (!rawQuestion) {
      return res.status(400).json({ error: 'Question is required' });
    }
    const question = rawQuestion.slice(0, 1500);

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      return res.status(200).json({
        ok: true,
        answer: 'Nexto AI is ready on the web! Tap "Open Full Nexto" below to continue your chat.',
      });
    }

    const ai = new GoogleGenAI({ apiKey });
    const prompt = [
      'You are Nexto AI, the helpful, friendly built-in floating assistant for the Next app.',
      'Give a clear, accurate, concise answer suitable for reading quickly in a mobile floating card (2-5 sentences unless more detail is explicitly needed).',
      'Reply in the exact language of the user question (e.g., Bengali if asked in Bengali, English if asked in English).',
      langHint ? `Language hint: ${langHint}.` : '',
      `\nUser question: ${question}`,
    ]
      .filter(Boolean)
      .join(' ');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
    });

    const answer = (response.text || '').trim().slice(0, 2500);
    return res.status(200).json({
      ok: true,
      answer: answer || 'I could not generate an answer right now. Please try again.',
    });
  } catch (err: any) {
    console.error('nexto-ask error:', err?.message || err);
    return res.status(500).json({ error: 'Nexto AI is temporarily busy. Please try again.' });
  }
}

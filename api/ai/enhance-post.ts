import { GoogleGenAI } from '@google/genai';
import {
  applySecurityHeaders,
  checkRateLimit,
  ensureFirebaseAdmin,
  getClientIp,
  verifyFirebaseCaller,
} from '../_security';

ensureFirebaseAdmin();

function getServerAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export default async function handler(req: any, res: any) {
  applySecurityHeaders(res);

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const ip = getClientIp(req);
  if (!checkRateLimit(`ai-enhance:${caller.uid}:${ip}`, 15, 60_000)) {
    return res.status(429).json({ error: 'Too many AI requests' });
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
  const { text } = body;
  if (!text || typeof text !== 'string') {
    return res.status(400).json({ error: 'text is required' });
  }

  const trimmedText = text.trim().slice(0, 2000);
  if (!trimmedText) {
    return res.status(400).json({ error: 'text is required' });
  }

  const ai = getServerAiClient();
  if (!ai) {
    return res.status(200).json({ text: trimmedText });
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Enhance the following social media post to make it more engaging and friendly, keeping it concise. Return only the improved post text without extra commentary.\n\nPost:\n${trimmedText}`,
    });
    return res.status(200).json({ text: response.text || trimmedText });
  } catch (error: any) {
    console.error('Gemini enhance-post error:', error?.message || error);
    return res.status(200).json({ text: trimmedText });
  }
}

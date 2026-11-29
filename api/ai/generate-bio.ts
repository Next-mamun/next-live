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
  if (!checkRateLimit(`ai-bio:${caller.uid}:${ip}`, 10, 60_000)) {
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
  const { username } = body;
  const safeName =
    typeof username === 'string' && username.trim()
      ? username.trim().replace(/[^a-zA-Z0-9._\s-]/g, '').slice(0, 40) || 'friend'
      : 'friend';

  const ai = getServerAiClient();
  if (!ai) {
    return res.status(200).json({ bio: 'Just joined Next!' });
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Create a funny and creative one-sentence bio for a social media user handle "${safeName}" for an app called Next. Output only one short sentence.`,
    });
    return res.status(200).json({ bio: (response.text || 'Just joined Next!').slice(0, 220) });
  } catch (error: any) {
    console.error('Gemini generate-bio error:', error?.message || error);
    return res.status(200).json({ bio: 'Exploring the world of Next.' });
  }
}

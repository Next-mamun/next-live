import crypto from 'crypto';
import {
  applySecurityHeaders,
  checkRateLimit,
  getAllowedCorsOrigin,
  getClientIp,
  safeConstantTimeEqual,
} from './_security.js';
import { fetchLiveFirestoreAppConfig } from './_remoteConfig.js';

const EPHEMERAL_INTEGRITY_SECRET = crypto.randomBytes(32).toString('hex');

function getIntegritySecret(): string {
  const configured = (process.env.NEXT_INTEGRITY_SECRET || '').trim();
  return configured.length >= 16 ? configured : EPHEMERAL_INTEGRITY_SECRET;
}

function normalizeSha256(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/:/g, '').trim().toUpperCase();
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
    if (!allowedOrigin && req.headers?.origin) {
      return res.status(403).json({ error: 'Origin not allowed' });
    }
    res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (req.headers?.origin && !allowedOrigin) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }

  const ip = getClientIp(req);
  if (!checkRateLimit(`integrity:${ip}`, 40, 60_000)) {
    return res.status(429).json({ error: 'Too many verification requests' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const packageName = typeof body.packageName === 'string' ? body.packageName.trim() : '';
  const certSha256 = normalizeSha256(body.certSha256);
  const installerPackage =
    typeof body.installerPackage === 'string' ? body.installerPackage.trim() : '';
  const isDebuggable = Boolean(body.isDebuggable);
  const isRooted = Boolean(body.isRooted);
  const isHookDetected = Boolean(body.isHookDetected);
  const appVersionCode = Number(body.appVersionCode || 0);

  const remoteCfg = await fetchLiveFirestoreAppConfig();
  const remoteSec = (remoteCfg && typeof remoteCfg.security === 'object' && remoteCfg.security) || {};

  const envCerts = (process.env.NEXT_ANDROID_SIGNING_SHA256 || '')
    .split(',')
    .map((s) => normalizeSha256(s))
    .filter((s) => /^[A-F0-9]{64}$/.test(s));

  const remoteCerts = Array.isArray(remoteSec.allowedCertSha256)
    ? remoteSec.allowedCertSha256
        .map((s: unknown) => normalizeSha256(s))
        .filter((s: string) => /^[A-F0-9]{64}$/.test(s))
    : [];

  const allowedCerts = Array.from(new Set([...envCerts, ...remoteCerts]));

  const enforceRelease =
    (process.env.NEXT_ENFORCE_RELEASE_INTEGRITY || '').trim().toLowerCase() === 'true' ||
    Boolean(remoteSec.enforceSignatureCheck) ||
    allowedCerts.length > 0;

  const blockHooks =
    remoteSec.blockFridaAndHooks === undefined ? true : Boolean(remoteSec.blockFridaAndHooks);
  const blockRoot =
    (process.env.NEXT_SECURITY_BLOCK_ROOT || '').trim().toLowerCase() === 'true' ||
    Boolean(remoteSec.blockRootedDevices);
  const requirePlayStore =
    (process.env.NEXT_SECURITY_REQUIRE_PLAY_STORE || '').trim().toLowerCase() === 'true' ||
    Boolean(remoteSec.enforcePlayStoreInstaller);

  let trusted = true;
  let blockReason = '';

  if (packageName !== 'next.isbest') {
    trusted = false;
    blockReason = 'package_mismatch';
  } else if (blockHooks && isHookDetected) {
    trusted = false;
    blockReason = 'hook_framework_detected';
  } else if (enforceRelease && isDebuggable) {
    trusted = false;
    blockReason = 'debug_build_not_allowed';
  } else if (allowedCerts.length > 0) {
    const matched = Boolean(
      certSha256 && allowedCerts.some((expected) => safeConstantTimeEqual(certSha256, expected))
    );
    if (!matched) {
      trusted = false;
      blockReason = 'signing_certificate_mismatch';
    }
  } else if (blockRoot && isRooted) {
    trusted = false;
    blockReason = 'rooted_environment';
  } else if (requirePlayStore && installerPackage !== 'com.android.vending') {
    trusted = false;
    blockReason = 'unofficial_installer';
  }

  const issuedAt = Date.now();
  const payload = JSON.stringify({
    pkg: packageName,
    ver: Number.isFinite(appVersionCode) ? appVersionCode : 0,
    trusted,
    reason: blockReason || 'ok',
    iat: issuedAt,
  });

  const sig = crypto
    .createHmac('sha256', getIntegritySecret())
    .update(payload)
    .digest('hex');

  return res.status(trusted ? 200 : 403).json({
    trusted,
    reason: blockReason || 'ok',
    attestation: `${Buffer.from(payload, 'utf8').toString('base64url')}.${sig}`,
    serverTime: new Date(issuedAt).toISOString(),
  });
}

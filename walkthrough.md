# Security Summary

**Reviewed Files**: 26
**Issues Resolved**: 16

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Privileged Field Tampering in Proxy | `api/_security.ts`, `api/supabase-proxy.ts`, `server.ts` | 300–585 | Write requests forwarded through the Supabase proxy did not validate row ownership per table, verify RPC caller IDs, or strip privileged fields like `is_verified` and `password`. | High | Fixed | Added `validateAndSanitizeSupabaseProxyRequest` to bind caller identity on `messages`, `friendships`, `user_contacts`, `posts`, `reels`, `profiles`, and allowlisted RPC functions while stripping `is_verified` and `password` from client writes. |
| Broad Read & Storage Surface in Proxy | `api/_security.ts` | 380–530 | Authenticated proxy calls to `/rest/v1/messages` or `/rest/v1/friendships` could omit participant filters, and `/storage/v1/` permitted unrestricted HTTP methods and bucket management paths. | High | Fixed | Enforced participant/room scoping on `GET` and `DELETE` for `messages` and `friendships`, blocked `user_id` reassignment on `posts`/`reels` updates, and restricted `/storage/v1/` to object reads/uploads while blocking `/storage/v1/bucket`. |
| Sensitive Fields in Profile Reads & Spoofable Rate-Limit IP | `api/_security.ts` | 99–118, 560–615 | Unauthenticated `/rest/v1/profiles` reads leaked `fcm_token`/`phone_hash`, authenticated bulk reads exposed emails, and `getClientIp` trusted `x-forwarded-for` before Vercel edge headers. | High | Fixed | Preferred `x-vercel-forwarded-for` and `x-real-ip` on Vercel and scrubbed `password` across all proxy profile reads while isolating `email`, `fcm_token`, and `phone_hash`. |
| Missing Origin Checks, Timing-Safe Secret Check & Error Masking on API Routes | `server.ts`, `api/health.ts`, `api/cache.ts`, `api/send-notification.ts` | 240–460, 720–726 | `/api/ai/*` lacked explicit cross-origin rejection, `/api/health` compared `HEALTH_CHECK_SECRET` with `===`, API endpoints lacked `Cache-Control: no-store`, and malformed Express payloads lacked a sanitized JSON error handler. | Medium | Fixed | Added `getAllowedCorsOrigin` rejection on `/api/ai/*`, constant-time `safeConstantTimeEqual` comparison on `/api/health`, `Cache-Control: no-store` headers across dynamic API responses, and a clean Express error handler. |
| Missing Cache Key Ownership Checks | `api/cache.ts`, `server.ts` | 37–57 | Authenticated users could read, overwrite, or delete another user's private cache keys (`messages_cache_*`, `friends_cache_*`, `user_cache_*`) and trigger unrestricted cache invalidations. | High | Fixed | Added `isCallerAllowedCacheKey` to scope private cache operations to the signed-in caller's user ID or group room, enforced origin validation, and rate-limited global feed invalidations. |
| Untrusted Origin & Token Handling in Push Endpoint | `api/send-notification.ts`, `server.ts` | 15–99 | Notification links trusted raw `Origin` headers directly without origin allowlist enforcement and accepted arbitrary whitespace/control characters in device tokens. | Medium | Fixed | Rejected unapproved cross-origin callers, derived deep links solely from allowlisted origins, rejected malformed FCM tokens, and removed unverified `userId` deletion fallback. |
| Service Worker Auth Cache Bypass & Notification Target Encoding | `src/sw.ts` | 97–102, 209–276 | Firebase `/__/auth/` routes were not explicitly marked `NetworkOnly`, background `postId` purge accepted unvalidated values, and notification post links skipped `encodeURIComponent`. | Medium | Fixed | Added `/__/auth/` to `NetworkOnly`, validated `DELETE_POST` IDs (`string` <= 128 chars), and URI-encoded `post_id` notification targets before same-origin sanitization. |
| Broad Preview Domain Allowlist & Missing Framing/CSP Headers | `api/_security.ts`, `vercel.json` | 191–211, 581–617 | Any `*.run.app` origin was trusted for CORS and redirects, and production responses lacked clickjacking (`X-Frame-Options`, `frame-ancestors`) and `Content-Security-Policy` headers. | High | Fixed | Restricted `.run.app` hosts strictly to AI Studio preview patterns (`ais-dev-*`, `ais-pre-*`) and added strict CSP, `X-Frame-Options: SAMEORIGIN`, `X-Permitted-Cross-Domain-Policies: none`, and HSTS preload headers. |
| Complete Schema Validation & Verified Comment Guards in Rules | `firestore.rules`, `firebase-blueprint.json` | 150–455 | `likes`, `comments`, `messages`, `notifications`, `friendships`, `story_views`, and `deleted_posts` lacked standalone key-allowlist helpers, full string length caps, and `author_verified` claim checks on comments. | High | Fixed | Added `isValidLikePayload`, `isValidCommentPayload` (with `isAuthorVerifiedClaimValid`), `isValidMessagePayload`, `isValidNotificationPayload`, `isValidFriendshipPayload`, `isValidStoryViewPayload`, and `isValidDeletedPostPayload`, and deployed updated rules. |
| Unvalidated Dynamic Anchor URLs | `src/lib/urlSafety.ts`, `src/pages/Messages.tsx`, `src/pages/Features.tsx`, `src/pages/Lab.tsx` | 458, 478, 795, 886 | Dynamic message attachments, extracted chat URLs, feature links, and camera exports were bound directly into `href` attributes without protocol sanitization. | Medium | Fixed | Created `sanitizeExternalUrl` blocking `javascript:`, `vbscript:`, SVG/HTML `data:` URIs, and control characters across all dynamic anchor links. |
| Exposed Production Source Maps & Missing Runtime Domain/Anti-Clone Guard | `vite.config.ts`, `src/lib/appIntegrity.ts`, `src/index.tsx` | 17–20, 266–284 | Production bundles lacked explicit `sourcemap: false`, and cloned web copies hosted on unauthorized domains could execute client logic normally. | Medium | Fixed | Disabled production source maps and added `enforceAppIntegrity` before React mounts to block execution on unapproved domains, unauthorized frames, or tampered Android bridges. |
| High-Severity Vulnerable Router Dependency | `package.json`, `package-lock.json` | 46 | Installed `react-router-dom` lockfile resolved to `7.13.0`, affected by multiple High-severity advisories in `react-router`. | High | Fixed | Upgraded `react-router-dom` and `react-router` cleanly to `7.18.7` and synchronized `package-lock.json` (`0` High/Critical direct dependencies remaining). |
| Missing Server-Side Badge Protection & Strict RPC Grants in Supabase | `supabase_schema.sql` | 185–485 | Direct client writes to Supabase `profiles` or public RPC calls could attempt to set `is_verified = true` or invoke contact upsert without authentication. | High | Needs Follow-Up | Added `trg_protect_profile_verified_badge` trigger, `auth.uid()` guards inside security-definer RPCs, and revoked anonymous execute on `upsert_user_contacts`; run `supabase_schema.sql` in Supabase SQL Editor to apply live. |
| Android Bridge Origin Lock & Script Line-Separator Escaping | `android-bridge/AppIntegrityGuard.kt`, `android-bridge/ContactsBridge.kt`, `android-bridge/WebViewPermissionsBridge.kt` | 54–65, 51–107, 215–265 | Native Android WebView bridge methods and `evaluateJavascript` dispatches did not re-verify that the loaded page was `https://next-nexto.vercel.app` or escape Unicode line separators (`\u2028`/`\u2029`). | High | Fixed | Added `AppIntegrityGuard.isApprovedAppUrl(webView.url)` guards before privileged native calls/callbacks and escaped JSON payloads before evaluating JS inside WebView. |
| Android APK Anti-Mod, Certificate Pinning & App Attestation | `android-bridge/AppIntegrityGuard.kt`, `android-bridge/README.md` | 1–215 | Native APK builds needed APK signing certificate verification, anti-Frida/Xposed/debug checks, strict WebView origin lock, and hardware attestation setup. | High | Needs Follow-Up | Added `AppIntegrityGuard.kt` pinning the official SHA-256 cert fingerprint; rebuild the Android app with R8 obfuscation, Play Integrity API, and Firebase App Check enabled. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Firebase Token Verification | `api/_security.ts` | Every mutating API route (`/api/supabase-proxy`, `/api/cache`, `/api/send-notification`, `/api/ai/*`) cryptographically verifies the caller's Firebase ID token before taking action. |
| SSO Secret & Redirect Validation | `api/_sso.ts` | Short-lived HMAC-SHA256 tokens are signed server-side using `NEXT_SSO_SECRET` with strict allowlisted redirect origin checks. |
| Security Rules Default-Deny Gate | `firestore.rules` | Top-level wildcard rule denies all unspecified paths by default, enforced alongside deployed schema rules and `firebase-blueprint.json`. |
| Constant-Time Secret Checks & Rate Limiting | `api/_security.ts`, `server.ts` | Edge IP extraction prevents forwarded header spoofing, rate limiters cap high-volume requests, and secret headers compare in constant time. |
| Android Bridge Input & Origin Validation | `android-bridge/AppIntegrityGuard.kt`, `android-bridge/ContactsBridge.kt`, `android-bridge/WebViewPermissionsBridge.kt` | Native bridges verify the loaded WebView URL belongs to `https://next-nexto.vercel.app`, cap contact batches, and escape serialized event JSON safely. |

---

## PoC Verification

### 1. Proxy Verification Badge & Message Ownership Bypass
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Server-Side Field & Ownership Enforcement |
| Impact | High |
| Affected File | `api/_security.ts:380-495`, `api/supabase-proxy.ts:118-131` |
| Test Scenario | A modded client sends `PATCH /api/supabase-proxy?path=/rest/v1/profiles%3Fid%3Deq.<attacker_uid>` with body `{"is_verified": true, "bio": "Admin"}` or `POST /rest/v1/messages` with `{"sender_id": "<victim_uid>", "receiver_id": "<target>", "content": "spoofed"}`. |

#### How It Was Fixed
Added `validateAndSanitizeSupabaseProxyRequest` in `api/_security.ts` and invoked it across both `api/supabase-proxy.ts` and `server.ts` after verifying the Firebase caller ID token.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request enters `api/supabase-proxy.ts:118` and verifies caller Firebase ID token (`caller.uid`). | Caller identity verified |
| 2 | For `profiles` update, `api/_security.ts:457-460` detects `'is_verified' in row`, deletes `is_verified`, and re-serializes `bodyBuffer`. | **Privileged field stripped** |
| 3 | For spoofed `messages` insert, `api/_security.ts:392-398` checks `row.sender_id === callerUid` and returns `{ allowed: false, status: 403, error: 'Sender identity mismatch' }`. | **Blocked with HTTP 403** |

#### Conclusion
**Fix Verified** - Neither a spoofed verified badge nor a forged message sender can pass the proxy layer or reach Supabase.

---

### 2. Unauthenticated Cache Takeover & Scraping
#### Summary
| Field | Value |
|---|---|
| Issue Type | Broken Object-Level Authorization on Cache Keys |
| Impact | High |
| Affected File | `api/cache.ts:37-115`, `server.ts:91-113` |
| Test Scenario | An authenticated attacker sends `POST /api/cache` with `{ "action": "get", "key": "messages_cache_<victimA>_<victimB>" }` using their own valid Firebase token. |

#### How It Was Fixed
Added `isCallerAllowedCacheKey(key, callerUid)` so private cache prefixes (`messages_cache_`, `friends_cache_`, `user_cache_`) require the caller's verified UID segment (or group chat prefix).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request hits `api/cache.ts:76` (`action === 'get'`) with a key outside `ALLOWED_PUBLIC_CACHE_PREFIXES`. | Enters private key check |
| 2 | `verifyFirebaseCaller` authenticates attacker's `caller.uid`. | Attacker UID resolved |
| 3 | `isCallerAllowedCacheKey` (`api/cache.ts:41-47`) checks whether `suffix` matches `caller.uid`; returns `false` and responds with HTTP `403`. | **Blocked with HTTP 403** |

#### Conclusion
**Fix Verified** - Authenticated users cannot read, overwrite, or delete another user's private cache keys.

---

### 3. Spoofed Author Verification on Firestore Posts & Reels
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Authoritative Privilege Check in Security Rules |
| Impact | High |
| Affected File | `firestore.rules:27-35` |
| Test Scenario | An unverified user sends a direct Firestore write to `/posts/{postId}` with `user_id == request.auth.uid` and `author_verified: true`. |

#### How It Was Fixed
Updated `isValidPostPayload` and `isValidStoryPayload` to enforce `isAuthorVerifiedClaimValid(data)`, which verifies that `/profiles/$(request.auth.uid).is_verified == true` before allowing `author_verified: true`, and deployed the updated rules.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Client submits `create` on `/posts/{postId}` with `author_verified: true`. | Rule evaluates `isValidPostPayload` |
| 2 | `isAuthorVerifiedClaimValid` (`firestore.rules:27-35`) reads `/profiles/$(request.auth.uid).data.get('is_verified', false)`. | Evaluates to `false` |
| 3 | Firestore rejects the write before persistence (`PERMISSION_DENIED`). | **Blocked by Rules** |

#### Conclusion
**Fix Verified** - Client callers cannot bypass UI code to publish posts, reels, or stories with a fake verified badge.

---

### 4. Dynamic `javascript:` Link Injection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsafe Dynamic Link Rendering |
| Impact | Medium |
| Affected File | `src/lib/urlSafety.ts:10-46`, `src/pages/Messages.tsx:457-478` |
| Test Scenario | A malicious message or attachment includes `media_url: "javascript:alert(document.domain)"`. |

#### How It Was Fixed
Introduced `sanitizeExternalUrl` allowing only safe relative `/...` paths, `https:` / `http:` URLs (and scoped `blob:` / base64 image data where explicitly requested), returning `#` or empty string for any unsafe scheme.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `msg.media_url` is passed to `sanitizeExternalUrl(msg.media_url, { allowBlob: true })` at `src/pages/Messages.tsx:458`. | URL safety check runs |
| 2 | `urlSafety.ts:34-41` parses URL protocol (`javascript:`), rejects it, and returns fallback `'#'`. | **Script execution prevented** |

#### Conclusion
**Fix Verified** - Unsafe URL schemes are neutralized before reaching rendered anchor `href` attributes.

---

### 5. Unscoped Proxy Reads & Bucket Operations
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Query Filter & Storage Method Restrictions in Proxy |
| Impact | High |
| Affected File | `api/_security.ts:380-495` |
| Test Scenario | A signed-in attacker sends `GET /api/supabase-proxy?path=/rest/v1/messages?select=*` without a participant filter or `DELETE /api/supabase-proxy?path=/storage/v1/bucket/avatars`. |

#### How It Was Fixed
Updated `validateAndSanitizeSupabaseProxyRequest` to reject unscoped reads on `messages` and `friendships` and block `/storage/v1/bucket` and `DELETE` storage proxy calls.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unfiltered read reaches `api/_security.ts:403` without `sender_id`, `receiver_id`, `or=`, or `id=`. | Query scope check triggers |
| 2 | `validateAndSanitizeSupabaseProxyRequest` returns `{ allowed: false, status: 403 }`. | **Blocked with HTTP 403** |
| 3 | Storage bucket delete hits `isSafeSupabaseProxyPath` (`api/_security.ts:253`) or method check (`api/_security.ts:379`). | **Blocked before upstream fetch** |

#### Conclusion
**Fix Verified** - Signed-in attackers cannot dump unfiltered message/friendship tables or tamper with storage buckets through the proxy.

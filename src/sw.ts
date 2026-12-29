/// <reference lib="webworker" />
import { precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching';
import { clientsClaim } from 'workbox-core';
import { registerRoute } from 'workbox-routing';
import { NetworkFirst, NetworkOnly, CacheFirst, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';

declare let self: ServiceWorkerGlobalScope;

const SW_VERSION = (import.meta as any).env?.VITE_BUILD_TIME || 'v4';
const HTML_SHELL_CACHE = `next-html-shell-${SW_VERSION}`;
const ASSETS_CACHE = `next-assets-${SW_VERSION}`;
const SW_META_CACHE = 'next-sw-meta';

self.skipWaiting();
clientsClaim();

// Clean up any outdated Workbox precaches from prior versions
cleanupOutdatedCaches();

// Precache lightweight PWA assets (icons & manifest)
precacheAndRoute((self as any).__WB_MANIFEST || []);

// Seed offline HTML shell on install with generous timeout so slow SIM carriers still complete cleanly
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(HTML_SHELL_CACHE);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      try {
        const resp = await fetch('/', { cache: 'no-store', signal: controller.signal });
        if (resp && resp.ok) {
          const ct = String(resp.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('text/html')) {
            await cache.put('/', resp.clone());
            await cache.put('/index.html', resp);
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch (_) {}
  })());
});

// Purge stale precaches and old build caches on update while keeping current build shell & assets intact
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const metaCache = await caches.open(SW_META_CACHE);
      const prevVerResp = await metaCache.match('/__sw_version');
      const prevVer = prevVerResp ? await prevVerResp.text() : null;

      const allKeys = await caches.keys();
      let hadLegacyPrecache = false;
      await Promise.all(
        allKeys.map((key) => {
          if (key.includes('workbox-precache') || key.includes('precache-v')) {
            hadLegacyPrecache = true;
            return caches.delete(key);
          }
          if (
            key !== HTML_SHELL_CACHE &&
            key !== ASSETS_CACHE &&
            key !== SW_META_CACHE &&
            !key.startsWith('workbox-')
          ) {
            return caches.delete(key);
          }
          return Promise.resolve(false);
        })
      );

      await metaCache.put('/__sw_version', new Response(SW_VERSION));
      await self.clients.claim();

      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clients) {
        try {
          const isProtectedClient =
            client.url.includes('/cinema') ||
            client.url.includes('/meet') ||
            client.url.includes('/messages') ||
            client.url.includes('/file-opener');
          if (!prevVer && hadLegacyPrecache && !isProtectedClient && 'navigate' in client) {
            await (client as WindowClient).navigate(client.url).catch(() => {});
          } else {
            client.postMessage({ type: 'SW_UPDATED', version: SW_VERSION });
          }
        } catch (_) {}
      }
    } catch (_) {}
  })());
});

// Never intercept API routes, version manifest, Firebase auth handlers, or Android local file stream proxy
registerRoute(
  ({ url }) =>
    url.pathname === '/version.json' ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/__/auth/') ||
    url.pathname.startsWith('/__local_file/'),
  new NetworkOnly()
);

// Explicit cache-bust navigations (Admin cacheEpoch bump or manual retry) always fetch fresh HTML
registerRoute(
  ({ request, url }) =>
    request.mode === 'navigate' &&
    (url.searchParams.has('_cv') || url.searchParams.has('_bust')),
  new NetworkFirst({
    cacheName: HTML_SHELL_CACHE,
    networkTimeoutSeconds: 10,
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      {
        requestWillFetch: async ({ request }) =>
          new Request(request.url, {
            method: request.method,
            headers: request.headers,
            cache: 'no-store',
          }),
        cacheKeyWillBeUsed: async () => new Request(`${self.location.origin}/`),
        cacheWillUpdate: async ({ response }) => {
          if (!response || response.status !== 200) return null;
          const ct = String(response.headers.get('content-type') || '').toLowerCase();
          return ct.includes('text/html') ? response : null;
        },
      },
    ],
  })
);

// Auth / SSO / Login navigations stay NetworkFirst so sessions and OAuth callbacks are always fresh
registerRoute(
  ({ request, url }) =>
    request.mode === 'navigate' &&
    (/^\/(auth|sso|login|register)(\/|$)/i.test(url.pathname) ||
      url.pathname.startsWith('/__/auth/')),
  new NetworkFirst({
    cacheName: HTML_SHELL_CACHE,
    networkTimeoutSeconds: 8,
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      {
        cacheKeyWillBeUsed: async () => new Request(`${self.location.origin}/`),
        cacheWillUpdate: async ({ response }) => {
          if (!response || response.status !== 200) return null;
          const ct = String(response.headers.get('content-type') || '').toLowerCase();
          return ct.includes('text/html') ? response : null;
        },
        handlerDidError: async () => {
          const shellCache = await caches.open(HTML_SHELL_CACHE);
          return (
            (await shellCache.match('/')) ||
            (await shellCache.match('/index.html')) ||
            (await caches.match('/')) ||
            Response.error()
          );
        },
      },
    ],
  })
);

// Normal SPA navigations use StaleWhileRevalidate normalized to '/' so repeat opens load instantaneously
// while silently updating the cached HTML shell in the background for the next launch.
registerRoute(
  ({ request, url }) =>
    request.mode === 'navigate' &&
    !/\.(?:xml|txt|json|png|jpe?g|ico|svg|webp|glb|js|css)$/i.test(url.pathname) &&
    !/^\/google[a-z0-9]+\.html$/i.test(url.pathname),
  new StaleWhileRevalidate({
    cacheName: HTML_SHELL_CACHE,
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      {
        cacheKeyWillBeUsed: async () => new Request(`${self.location.origin}/`),
        cacheWillUpdate: async ({ response }) => {
          if (!response || response.status !== 200) return null;
          const ct = String(response.headers.get('content-type') || '').toLowerCase();
          return ct.includes('text/html') ? response : null;
        },
        handlerDidError: async () => {
          const shellCache = await caches.open(HTML_SHELL_CACHE);
          return (
            (await shellCache.match('/')) ||
            (await shellCache.match('/index.html')) ||
            (await caches.match('/')) ||
            (await caches.match('/index.html')) ||
            Response.error()
          );
        },
      },
    ],
  })
);

// Cache content-hashed JS/CSS/font assets ONLY when response is genuine asset (never cache HTML 404 fallback pages!)
registerRoute(
  ({ url, request }) =>
    url.pathname.startsWith('/assets/') &&
    (request.destination === 'script' ||
      request.destination === 'style' ||
      request.destination === 'font' ||
      /\.(js|css|woff2?|svg|png|webp)$/i.test(url.pathname)) &&
    !url.pathname.includes('group1-shard'),
  new CacheFirst({
    cacheName: ASSETS_CACHE,
    plugins: [
      {
        cacheWillUpdate: async ({ response }) => {
          if (!response || response.status !== 200) return null;
          const ct = String(response.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('text/html')) return null;
          return response;
        },
      },
      new ExpirationPlugin({
        maxEntries: 220,
        maxAgeSeconds: 30 * 24 * 60 * 60,
      }),
    ],
  })
);

// Cache 3D Nexto GLB model so the floating 3D robot loads instantaneously on repeat opens & offline
registerRoute(
  ({ url }) => url.pathname.endsWith('.glb'),
  new CacheFirst({
    cacheName: ASSETS_CACHE,
    plugins: [
      {
        cacheWillUpdate: async ({ response }) => {
          if (!response || response.status !== 200) return null;
          const ct = String(response.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('text/html')) return null;
          return response;
        },
      },
      new ExpirationPlugin({
        maxEntries: 6,
        maxAgeSeconds: 30 * 24 * 60 * 60,
      }),
    ],
  })
);

// Cache boot script & public static images/icons/fonts with StaleWhileRevalidate for zero-wait repeat opens
registerRoute(
  ({ url }) =>
    url.origin === self.location.origin &&
    !url.pathname.startsWith('/assets/') &&
    (url.pathname === '/nexto-boot.js' ||
      /\.(?:png|jpe?g|webp|svg|ico|woff2?|ttf)$/i.test(url.pathname)),
  new StaleWhileRevalidate({
    cacheName: ASSETS_CACHE,
    plugins: [
      {
        cacheWillUpdate: async ({ response }) => {
          if (!response || response.status !== 200) return null;
          const ct = String(response.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('text/html')) return null;
          return response;
        },
      },
      new ExpirationPlugin({
        maxEntries: 120,
        maxAgeSeconds: 30 * 24 * 60 * 60,
      }),
    ],
  })
);

// Warm-cache active JS/CSS URLs on boot so full offline startup always succeeds cleanly
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (event.data && event.data.type === 'CACHE_ACTIVE_SHELL_URLS' && Array.isArray(event.data.urls)) {
    const urls: string[] = event.data.urls
      .filter((u: unknown) => typeof u === 'string' && u.startsWith(self.location.origin))
      .slice(0, 40);

    event.waitUntil((async () => {
      try {
        const assetCache = await caches.open(ASSETS_CACHE);
        const shellCache = await caches.open(HTML_SHELL_CACHE);

        const homeResp = await fetch('/', { cache: 'no-store' }).catch(() => null);
        if (homeResp && homeResp.ok && String(homeResp.headers.get('content-type') || '').includes('text/html')) {
          await shellCache.put('/', homeResp.clone());
          await shellCache.put('/index.html', homeResp);
        }

        await Promise.all(
          urls.map(async (u) => {
            try {
              const existing = await assetCache.match(u);
              if (existing) return;
              const resp = await fetch(u);
              if (resp && resp.ok && !String(resp.headers.get('content-type') || '').includes('text/html')) {
                await assetCache.put(u, resp);
              }
            } catch (_) {}
          })
        );
      } catch (_) {}
    })());
  }
});

declare const importScripts: (...urls: string[]) => void;

const firebaseConfig = {
  projectId: "next-489515",
  appId: "1:947258146571:web:2dd66aa09474e5f7d22c0e",
  apiKey: "AIzaSyAiczfp6lTr57-VrZyJXZKWbHKx32kBBtg",
  authDomain: "next-489515.firebaseapp.com",
  storageBucket: "next-489515.firebasestorage.app",
  messagingSenderId: "947258146571"
};

try {
  importScripts('https://www.gstatic.com/firebasejs/10.7.1/firebase-app-compat.js');
  importScripts('https://www.gstatic.com/firebasejs/10.7.1/firebase-messaging-compat.js');
  (self as any).firebase.initializeApp(firebaseConfig);
  const messaging = (self as any).firebase.messaging();

  messaging.onBackgroundMessage((payload: any) => {
    console.log('[sw.ts] Received background message ', payload);

    if (
      payload.data &&
      payload.data.action === 'DELETE_POST' &&
      typeof payload.data.postId === 'string' &&
      payload.data.postId.length > 0 &&
      payload.data.postId.length <= 128
    ) {
      const targetId = payload.data.postId;
      try {
        const req = indexedDB.open('NextAppDB');
        req.onsuccess = () => {
          const idb = req.result;
          try {
            const storesToClean = ['feed_videos', 'posts'].filter((name) => idb.objectStoreNames.contains(name));
            if (storesToClean.length > 0) {
              const tx = idb.transaction(storesToClean, 'readwrite');
              storesToClean.forEach((storeName) => {
                tx.objectStore(storeName).delete(targetId);
              });
            }
          } catch (txErr) {
            console.warn('[sw.ts] IndexedDB purge error:', txErr);
          } finally {
            idb.close();
          }
        };
      } catch (err) {
        console.warn('[sw.ts] IndexedDB open failed:', err);
      }
      return;
    }

    const notificationTitle = payload.notification?.title || payload.data?.title || 'New Message';
    const safeIcon = (payload.data?.sender_avatar && String(payload.data.sender_avatar).startsWith('https://'))
      ? payload.data.sender_avatar
      : '/favicon.ico';
    const notificationOptions: NotificationOptions & { renotify?: boolean } = {
      body: payload.notification?.body || payload.data?.body || 'You have a new notification',
      icon: safeIcon,
      badge: '/favicon.ico',
      tag: payload.data?.chat_id || payload.data?.sender_id || 'next_notification',
      renotify: true,
      data: payload.data || {}
    };

    self.registration.showNotification(notificationTitle, notificationOptions);
  });
} catch(e) {
  console.log('Firebase messaging not initialized in sw.ts');
}

self.addEventListener('notificationclick', (event: any) => {
  event.notification.close();

  let urlToOpen = '/';
  const data = event.notification.data;

  if (data) {
    if (data.url) {
      urlToOpen = data.url;
    } else if (data.type === 'incoming_call' && data.room_code) {
      urlToOpen = `/meet?code=${encodeURIComponent(String(data.room_code))}`;
    } else if (data.type === 'message' && data.group_id) {
      urlToOpen = `/messages?user=${encodeURIComponent(String(data.group_id))}`;
    } else if (data.type === 'message' && data.sender_id) {
      urlToOpen = `/messages?user=${encodeURIComponent(String(data.sender_id))}`;
    } else if (data.post_id) {
      urlToOpen = `/post/${encodeURIComponent(String(data.post_id))}`;
    } else if (data.type === 'friend_request' || data.type === 'friend_accept') {
      urlToOpen = '/friends';
    }
  }

  try {
    if (typeof urlToOpen !== 'string') {
      urlToOpen = '/';
    } else {
      const trimmed = urlToOpen.trim();
      if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        const parsed = new URL(trimmed);
        if (parsed.origin === self.location.origin) {
          urlToOpen = parsed.pathname + parsed.search + parsed.hash;
        } else {
          urlToOpen = '/';
        }
      } else {
        urlToOpen = trimmed;
      }
      if (!urlToOpen.startsWith('/') || urlToOpen.startsWith('//') || urlToOpen.includes('\\')) {
        urlToOpen = '/';
      }
      const lower = urlToOpen.toLowerCase();
      if (lower.includes('javascript:') || lower.includes('data:')) {
        urlToOpen = '/';
      }
    }
  } catch (_) {
    urlToOpen = '/';
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients: any) => {
      if (windowClients && windowClients.length > 0) {
        const client = windowClients[0];
        try {
          client.postMessage({ type: 'NAVIGATE', url: urlToOpen });
        } catch (e) {}
        if ('focus' in client) {
          return client.focus();
        }
        return client;
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(urlToOpen);
      }
    })
  );
});

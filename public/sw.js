const CACHE_NAME = 'calflow-pwa-cache-v2';
const OFFLINE_URL = '/offline';

const PRECACHE_ASSETS = [
  OFFLINE_URL,
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(PRECACHE_ASSETS);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  // Only handle GET requests
  if (event.request.method !== 'GET') return;

  // Skip API requests and Supabase requests entirely
  const url = new URL(event.request.url);
  if (url.pathname.startsWith('/api') || url.hostname.includes('supabase.co')) {
    return;
  }

  event.respondWith(
    fetch(event.request)
      .catch(async (error) => {
        // If the request is a navigation request, serve the offline page
        if (event.request.mode === 'navigate') {
          const cache = await caches.open(CACHE_NAME);
          const cachedResponse = await cache.match(OFFLINE_URL);
          if (cachedResponse) {
            return cachedResponse;
          }
        }

        // Otherwise just throw the error
        throw error;
      })
  );
});

self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title = payload.title || 'Time to drink water';
  const options = {
    body: payload.body || 'Have a glass of water and log it in CalFlow.',
    icon: payload.icon || '/icon-192x192.png',
    badge: payload.badge || '/icon-192x192.png',
    tag: payload.tag || 'calflow-water-reminder',
    renotify: true,
    data: { url: payload.url || '/dashboard' },
    actions: Array.isArray(payload.actions)
      ? payload.actions
      : [
          { action: 'log-water-250', title: '+250 ml' },
          { action: 'open-app', title: 'Open CalFlow' },
        ],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

async function openOrFocusUrl(targetUrl) {
  const fullUrl = new URL(targetUrl || '/dashboard', self.location.origin).href;
  const windowClients = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });

  for (const client of windowClients) {
    if (client.url.startsWith(self.location.origin) && 'focus' in client) {
      await client.focus();
      if ('navigate' in client && new URL(client.url).pathname !== new URL(fullUrl).pathname) {
        await client.navigate(fullUrl);
      }
      return;
    }
  }

  if (self.clients.openWindow) {
    await self.clients.openWindow(fullUrl);
  }
}

function getLocalDateStr() {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  if (event.action === 'log-water-250') {
    const localDate = getLocalDateStr();
    event.waitUntil(
      (async () => {
        try {
          const res = await fetch('/api/water', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ amount_ml: 250, date: localDate }),
          });
          if (res.ok) {
            const windowClients = await self.clients.matchAll({
              type: 'window',
              includeUncontrolled: true,
            });
            for (const client of windowClients) {
              client.postMessage({ type: 'WATER_LOGGED', amount_ml: 250, date: localDate });
            }
            await self.registration.showNotification('Water logged (+250 ml)', {
              body: "Added 250 ml to today's hydration.",
              icon: '/icon-192x192.png',
              badge: '/icon-192x192.png',
              tag: 'calflow-water-logged',
              data: { url: '/dashboard' },
            });
            return;
          }
        } catch {
          // Fall back to opening dashboard
        }
        await openOrFocusUrl('/dashboard');
      })()
    );
    return;
  }

  const targetUrl = event.notification?.data?.url || '/dashboard';
  event.waitUntil(openOrFocusUrl(targetUrl));
});

// Guarda los archivos de la app para que abra rápido. Los datos siempre vienen de Supabase.
const CACHE = 'favoritos-v28';
const SHELL = ['/', '/app.css', '/app.js', '/icons.js', '/config.js', '/manifest.webmanifest', '/icons/icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Primero la red (para recibir cambios al tiro); si no hay señal, lo guardado.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then(r => {
        if (r.ok && r.status === 200) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {}); }
        return r;
      })
      .catch(() => caches.match(e.request).then(r => r || (e.request.mode === 'navigate' ? caches.match('/') : Response.error())))
  );
});

// Avisos al celular: mostrar el que llega y, al tocarlo, abrir la app en la sección que corresponde.
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.titulo || 'Los Favoritos', {
    body: d.cuerpo || '', tag: d.tag || 'favoritos', renotify: true, icon: '/icons/icon-192.png', lang: 'es-CL', data: { ver: d.ver || '' },
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const ver = e.notification.data?.ver || '';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    if (cs[0]) { cs[0].postMessage({ ver }); return cs[0].focus(); }
    return self.clients.openWindow('/' + (ver ? '?ver=' + encodeURIComponent(ver) : ''));
  }));
});

// Service worker mínimo — necessário para o navegador considerar o site "instalável".
// Não faz cache agressivo por enquanto: sempre busca a versão mais recente da rede.
self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  // Let the browser handle API calls and writes directly, including PDF uploads.
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request)));
});
